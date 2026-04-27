const express = require('express');
const { getPlatformByApiKey, listPlatforms, logEvent } = require('../utils/db');
const { getStripeForPlatform } = require('../utils/stripe');

const router = express.Router();

function authPlatform(req, res, next) {
  const apiKey = req.header('X-API-Key') || req.header('x-api-key');
  if (!apiKey) return res.status(401).json({ error: 'X-API-Key header required' });
  const platform = getPlatformByApiKey(apiKey);
  if (!platform) return res.status(403).json({ error: 'Invalid API key' });
  req.platform = platform;
  next();
}

function resolveConnectedAccount(platform, requested) {
  if (!requested) return platform.connected_account_id;
  if (requested.startsWith('acct_')) {
    if (requested === platform.connected_account_id) return requested;
    return null;
  }
  const slug = String(requested).toLowerCase();
  const all = listPlatforms().filter((p) => p.connected_account_slug === slug);
  if (all.length === 1) return all[0].connected_account_id;
  if (platform.connected_account_slug === slug) return platform.connected_account_id;
  return null;
}

router.post('/create-payment-intent', authPlatform, async (req, res) => {
  const { amount, currency, connected_account, metadata, description, receipt_email } = req.body || {};

  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    return res.status(400).json({ error: 'amount must be a positive integer (smallest currency unit)' });
  }
  if (!currency || typeof currency !== 'string') {
    return res.status(400).json({ error: 'currency is required (e.g. "usd")' });
  }

  const dest = resolveConnectedAccount(req.platform, connected_account);
  if (!dest) {
    return res.status(400).json({
      error: `connected_account "${connected_account}" not allowed for this API key`,
    });
  }

  try {
    const stripe = getStripeForPlatform(req.platform);
    const intent = await stripe.paymentIntents.create({
      amount: Math.round(amt),
      currency: String(currency).toLowerCase(),
      automatic_payment_methods: { enabled: true },
      transfer_group: `tg_${Date.now()}`,
      description: description || undefined,
      receipt_email: receipt_email || undefined,
      metadata: {
        ...(metadata || {}),
        connected_account: dest,
        platform_id: req.platform.id,
      },
    });

    logEvent('info', `PaymentIntent created ${intent.id}`, {
      payment_intent: intent.id,
      amount: intent.amount,
      currency: intent.currency,
      destination: dest,
    }, req.platform.id);

    res.json({
      ok: true,
      client_secret: intent.client_secret,
      payment_intent_id: intent.id,
      amount: intent.amount,
      currency: intent.currency,
      destination: dest,
    });
  } catch (err) {
    logEvent('error', `PaymentIntent creation failed: ${err.message}`, {
      error: err.message, code: err.code,
    }, req.platform.id);
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.get('/whoami', authPlatform, (req, res) => {
  res.json({
    ok: true,
    platform: {
      id: req.platform.id,
      name: req.platform.name,
      connected_account_id: req.platform.connected_account_id,
      connected_account_slug: req.platform.connected_account_slug,
      commission_percent: req.platform.commission_percent,
      refund_mode: req.platform.refund_mode,
    },
  });
});

module.exports = router;
