const express = require('express');
const {
  listPlatforms, getPlatform, createPlatform, updatePlatform, deletePlatform,
  logEvent,
} = require('../utils/db');
const {
  getStripeForKey, fetchPlatformAccount, fetchConnectedAccount, summarizeAccount, maskKey,
} = require('../utils/stripe');

const router = express.Router();

function publicPlatform(p) {
  if (!p) return null;
  return {
    id: p.id,
    name: p.name,
    platform_account_id: p.platform_account_id,
    connected_account_id: p.connected_account_id,
    connected_account_slug: p.connected_account_slug,
    connected_account_name: p.connected_account_name,
    commission_percent: p.commission_percent,
    refund_mode: p.refund_mode,
    use_source_transaction: Boolean(p.use_source_transaction),
    masked_secret_key: maskKey(p.secret_key),
    masked_webhook_secret: maskKey(p.webhook_secret),
    api_key: p.api_key,
    created_at: p.created_at,
  };
}

router.get('/', (_req, res) => {
  res.json({ items: listPlatforms().map(publicPlatform) });
});

router.get('/:id', async (req, res) => {
  const p = getPlatform(req.params.id);
  if (!p) return res.status(404).json({ error: 'Platform not found' });

  const publicUrl = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4242}`;
  const out = {
    platform: publicPlatform(p),
    public_url: publicUrl,
    webhook_url: `${publicUrl}/webhook/${p.id}`,
    checkout_url: `${publicUrl}/checkout/create-payment-intent`,
    accounts: { platform: null, connected: null },
  };
  try {
    const stripe = getStripeForKey(p.secret_key);
    out.accounts.platform = summarizeAccount(await fetchPlatformAccount(stripe));
  } catch (err) {
    out.accounts.platform = { error: err.message };
  }
  try {
    const stripe = getStripeForKey(p.secret_key);
    out.accounts.connected = summarizeAccount(await fetchConnectedAccount(stripe, p.connected_account_id));
  } catch (err) {
    out.accounts.connected = { error: err.message };
  }
  res.json(out);
});

router.post('/validate', async (req, res) => {
  const { secret_key, connected_account_id } = req.body || {};
  if (!secret_key || !secret_key.startsWith('sk_')) {
    return res.status(400).json({ error: 'Platform secret key must start with sk_' });
  }
  if (!connected_account_id || !connected_account_id.startsWith('acct_')) {
    return res.status(400).json({ error: 'connected_account_id must start with acct_' });
  }
  try {
    const stripe = getStripeForKey(secret_key);
    const platform = await fetchPlatformAccount(stripe);
    const connected = await fetchConnectedAccount(stripe, connected_account_id);
    res.json({
      ok: true,
      platform: summarizeAccount(platform),
      connected: summarizeAccount(connected),
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.post('/', async (req, res) => {
  const {
    name, secret_key, webhook_secret, connected_account_id,
    connected_account_slug, commission_percent, refund_mode, use_source_transaction,
  } = req.body || {};

  if (!name || typeof name !== 'string') return res.status(400).json({ error: 'name is required' });
  if (!secret_key || !secret_key.startsWith('sk_')) {
    return res.status(400).json({ error: 'Invalid platform secret key' });
  }
  if (!webhook_secret || !webhook_secret.startsWith('whsec_')) {
    return res.status(400).json({ error: 'Invalid webhook secret (must start with whsec_)' });
  }
  if (!connected_account_id || !connected_account_id.startsWith('acct_')) {
    return res.status(400).json({ error: 'Invalid connected account id' });
  }
  if (refund_mode && !['reverse', 'absorb'].includes(refund_mode)) {
    return res.status(400).json({ error: 'refund_mode must be "reverse" or "absorb"' });
  }
  const pct = commission_percent == null ? 0 : Number(commission_percent);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    return res.status(400).json({ error: 'commission_percent must be 0-100' });
  }

  let platformAcct, connectedAcct;
  try {
    const stripe = getStripeForKey(secret_key);
    platformAcct = await fetchPlatformAccount(stripe);
    connectedAcct = await fetchConnectedAccount(stripe, connected_account_id);
  } catch (err) {
    return res.status(400).json({ error: `Stripe validation failed: ${err.message}` });
  }

  const slug = (connected_account_slug || '')
    .toLowerCase().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || null;

  try {
    const created = createPlatform({
      name,
      secret_key,
      webhook_secret,
      platform_account_id: platformAcct.id,
      connected_account_id,
      connected_account_slug: slug,
      connected_account_name: summarizeAccount(connectedAcct).name,
      commission_percent: pct,
      refund_mode: refund_mode || 'reverse',
      use_source_transaction: use_source_transaction !== false,
    });
    logEvent('success', `Platform "${name}" created`, {
      platform_id: created.id, connected: connected_account_id,
    }, created.id);
    res.json({ ok: true, platform: publicPlatform(created) });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'A platform with that API key already exists' });
    }
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id', async (req, res) => {
  const existing = getPlatform(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Platform not found' });

  const patch = { ...req.body };

  if (patch.refund_mode && !['reverse', 'absorb'].includes(patch.refund_mode)) {
    return res.status(400).json({ error: 'refund_mode must be "reverse" or "absorb"' });
  }
  if (patch.commission_percent != null) {
    const pct = Number(patch.commission_percent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      return res.status(400).json({ error: 'commission_percent must be 0-100' });
    }
    patch.commission_percent = pct;
  }
  if (patch.secret_key && !String(patch.secret_key).startsWith('sk_')) {
    return res.status(400).json({ error: 'Invalid secret key' });
  }
  if (patch.webhook_secret && !String(patch.webhook_secret).startsWith('whsec_')) {
    return res.status(400).json({ error: 'Invalid webhook secret' });
  }
  if (patch.connected_account_id && !String(patch.connected_account_id).startsWith('acct_')) {
    return res.status(400).json({ error: 'Invalid connected account id' });
  }
  if (patch.connected_account_slug != null) {
    patch.connected_account_slug = String(patch.connected_account_slug)
      .toLowerCase().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || null;
  }

  if (patch.secret_key || patch.connected_account_id) {
    const sk = patch.secret_key || existing.secret_key;
    const acct = patch.connected_account_id || existing.connected_account_id;
    try {
      const stripe = getStripeForKey(sk);
      await fetchPlatformAccount(stripe);
      const connected = await fetchConnectedAccount(stripe, acct);
      patch.connected_account_name = summarizeAccount(connected).name;
    } catch (err) {
      return res.status(400).json({ error: `Stripe validation failed: ${err.message}` });
    }
  }

  const updated = updatePlatform(req.params.id, patch);
  logEvent('info', `Platform "${updated.name}" updated`, { changed: Object.keys(req.body || {}) }, updated.id);
  res.json({ ok: true, platform: publicPlatform(updated) });
});

router.delete('/:id', (req, res) => {
  const p = getPlatform(req.params.id);
  if (!p) return res.status(404).json({ error: 'Platform not found' });
  deletePlatform(req.params.id);
  logEvent('warn', `Platform "${p.name}" deleted`, { platform_id: p.id });
  res.json({ ok: true });
});

module.exports = router;
