const { getStripeForPlatform } = require('./stripe');
const {
  recordTransfer, getTransferByPI, logEvent, broadcastTransfer,
} = require('./db');

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1500;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const failureCounters = new Map();
function bumpFailures(platformId) {
  const n = (failureCounters.get(platformId) || 0) + 1;
  failureCounters.set(platformId, n);
  return n;
}
function clearFailures(platformId) { failureCounters.set(platformId, 0); }

function commissionFor(platform, amount) {
  const pct = Number(platform.commission_percent || 0);
  if (!pct) return 0;
  return Math.floor(amount * (pct / 100));
}

function chargeIdFromPI(paymentIntent) {
  if (paymentIntent.latest_charge && typeof paymentIntent.latest_charge === 'string') {
    return paymentIntent.latest_charge;
  }
  if (paymentIntent.latest_charge && paymentIntent.latest_charge.id) {
    return paymentIntent.latest_charge.id;
  }
  const charges = paymentIntent.charges?.data;
  if (Array.isArray(charges) && charges.length) return charges[0].id;
  return null;
}

async function performTransfer({ platform, paymentIntent, charge }) {
  if (!platform) throw new Error('Platform required');
  const stripe = getStripeForPlatform(platform);
  if (!stripe) throw new Error(`Stripe not configured for platform ${platform.id}`);

  const amount = paymentIntent.amount_received || paymentIntent.amount;
  const currency = paymentIntent.currency;
  const commission = commissionFor(platform, amount);
  const transferAmount = amount - commission;
  const chargeId = (charge && charge.id) || chargeIdFromPI(paymentIntent);

  const baseRow = {
    platform_id: platform.id,
    payment_intent_id: paymentIntent.id,
    charge_id: chargeId,
    amount,
    commission_amount: commission,
    currency,
    customer: paymentIntent.customer || paymentIntent.receipt_email || null,
    destination: platform.connected_account_id,
  };

  const existing = getTransferByPI(platform.id, paymentIntent.id);
  if (existing && existing.transfer_id && existing.status === 'succeeded') {
    logEvent('info', `Transfer already completed for ${paymentIntent.id} — skipping`, {
      payment_intent: paymentIntent.id,
      transfer_id: existing.transfer_id,
    }, platform.id);
    return existing;
  }

  recordTransfer({ ...baseRow, status: 'pending', attempts: 0 });

  let lastError = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const params = {
        amount: transferAmount,
        currency,
        destination: platform.connected_account_id,
        transfer_group: paymentIntent.id,
      };
      if (platform.use_source_transaction && chargeId) {
        params.source_transaction = chargeId;
      }

      const transfer = await stripe.transfers.create(params, {
        idempotencyKey: `transfer_${platform.id}_${paymentIntent.id}_${attempt}`,
      });

      const row = recordTransfer({
        ...baseRow,
        transfer_id: transfer.id,
        transferred_amount: transferAmount,
        status: 'succeeded',
        attempts: attempt,
        error: null,
      });

      logEvent('success', `Transfer succeeded for ${paymentIntent.id}`, {
        payment_intent: paymentIntent.id,
        transfer_id: transfer.id,
        amount: transferAmount,
        commission,
        currency,
        attempt,
        source_transaction: params.source_transaction || null,
      }, platform.id);

      broadcastTransfer(row);
      clearFailures(platform.id);
      return transfer;
    } catch (err) {
      lastError = err;
      logEvent('warn', `Transfer attempt ${attempt} failed for ${paymentIntent.id}: ${err.message}`, {
        payment_intent: paymentIntent.id,
        attempt,
        code: err.code,
        type: err.type,
      }, platform.id);

      recordTransfer({
        ...baseRow,
        status: attempt === MAX_ATTEMPTS ? 'failed' : 'retrying',
        attempts: attempt,
        error: err.message,
      });

      if (attempt < MAX_ATTEMPTS) {
        await sleep(RETRY_DELAY_MS * attempt);
      }
    }
  }

  const fails = bumpFailures(platform.id);
  logEvent('error', `Transfer FAILED after ${MAX_ATTEMPTS} attempts for ${paymentIntent.id}: ${lastError?.message}`, {
    payment_intent: paymentIntent.id,
    error: lastError?.message,
  }, platform.id);

  if (fails >= 3) {
    console.error(`\n🚨 ALERT: ${fails} consecutive transfer failures on platform ${platform.id} — check Stripe configuration.\n`);
    logEvent('error', `ALERT: ${fails} consecutive transfer failures on platform ${platform.id}`, {
      consecutiveFailures: fails,
    }, platform.id);
  }

  throw lastError;
}

async function manualTransfer({ platform, amount, currency, destination }) {
  if (!platform) throw new Error('Platform required');
  const stripe = getStripeForPlatform(platform);
  if (!stripe) throw new Error(`Stripe not configured for platform ${platform.id}`);

  const dest = destination || platform.connected_account_id;
  const amt = Math.round(Number(amount));
  const cur = String(currency).toLowerCase();

  const transfer = await stripe.transfers.create({
    amount: amt, currency: cur, destination: dest,
  });

  const row = recordTransfer({
    platform_id: platform.id,
    payment_intent_id: `manual_${transfer.id}`,
    transfer_id: transfer.id,
    amount: amt,
    transferred_amount: amt,
    commission_amount: 0,
    currency: cur,
    customer: 'manual',
    destination: dest,
    status: 'succeeded',
    attempts: 1,
    manual: true,
  });

  logEvent('success', `Manual transfer created ${transfer.id}`, {
    transfer_id: transfer.id,
    amount: transfer.amount,
    currency: transfer.currency,
    destination: dest,
  }, platform.id);

  broadcastTransfer(row);
  return transfer;
}

async function reverseTransferForRefund({ platform, charge }) {
  if (!platform) throw new Error('Platform required');
  const stripe = getStripeForPlatform(platform);
  if (!stripe) throw new Error(`Stripe not configured for platform ${platform.id}`);

  const paymentIntentId = charge.payment_intent;
  if (!paymentIntentId) {
    logEvent('warn', `Refund on charge ${charge.id} has no payment_intent — skipping`, {
      charge_id: charge.id,
    }, platform.id);
    return null;
  }

  const existing = getTransferByPI(platform.id, paymentIntentId);
  if (!existing || !existing.transfer_id) {
    logEvent('warn', `Refund on ${paymentIntentId} but no prior transfer recorded — skipping`, {
      charge_id: charge.id,
      payment_intent: paymentIntentId,
    }, platform.id);
    return null;
  }

  if (platform.refund_mode !== 'reverse') {
    logEvent('info', `Refund on ${paymentIntentId} — platform absorbs (refund_mode=${platform.refund_mode})`, {
      charge_id: charge.id,
      payment_intent: paymentIntentId,
      refunded_amount: charge.amount_refunded,
    }, platform.id);
    return null;
  }

  const refundedAmount = charge.amount_refunded || 0;
  const transferredAmount = existing.transferred_amount || existing.amount || 0;
  const reversalAmount = Math.min(refundedAmount, transferredAmount);

  if (reversalAmount <= 0) {
    logEvent('warn', `Refund on ${paymentIntentId} has zero reversible amount — skipping`, {}, platform.id);
    return null;
  }

  try {
    const reversal = await stripe.transfers.createReversal(
      existing.transfer_id,
      { amount: reversalAmount },
      { idempotencyKey: `reversal_${existing.transfer_id}_${refundedAmount}` }
    );

    const isFullRefund = refundedAmount >= (existing.amount || 0);

    const row = recordTransfer({
      platform_id: platform.id,
      payment_intent_id: paymentIntentId,
      charge_id: existing.charge_id || charge.id,
      transfer_id: existing.transfer_id,
      reversal_id: reversal.id,
      amount: existing.amount,
      transferred_amount: existing.transferred_amount,
      commission_amount: existing.commission_amount,
      currency: existing.currency,
      customer: existing.customer,
      destination: existing.destination,
      status: isFullRefund ? 'refunded' : 'partially_refunded',
      attempts: existing.attempts,
      error: null,
    });

    logEvent('success', `Transfer reversed for refund on ${paymentIntentId}`, {
      payment_intent: paymentIntentId,
      transfer_id: existing.transfer_id,
      reversal_id: reversal.id,
      reversed_amount: reversalAmount,
      currency: existing.currency,
      partial: !isFullRefund,
    }, platform.id);

    broadcastTransfer(row);
    return reversal;
  } catch (err) {
    logEvent('error', `Transfer reversal FAILED for ${paymentIntentId}: ${err.message}`, {
      payment_intent: paymentIntentId,
      transfer_id: existing.transfer_id,
      error: err.message,
    }, platform.id);
    throw err;
  }
}

module.exports = { performTransfer, manualTransfer, reverseTransferForRefund };
