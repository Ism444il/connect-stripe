const express = require('express');
const {
  listPlatforms, getPlatform,
  filterTransfers, statsForPlatform, countsForPlatform,
  listEvents, subscribeEvents,
} = require('../utils/db');
const { manualTransfer } = require('../utils/transfer');

const router = express.Router();

function startOfDayISO(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
}
function startOfMonthISO(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString();
}

function aggregateStats(platformId) {
  const today = startOfDayISO();
  const month = startOfMonthISO();
  const counts = countsForPlatform(platformId);
  return {
    today: statsForPlatform(platformId, today),
    month: statsForPlatform(platformId, month),
    transactions_count: counts.total || 0,
    failed_count: counts.failed || 0,
    succeeded_count: counts.succeeded || 0,
  };
}

router.get('/stats', (req, res) => {
  const { platform_id } = req.query;
  if (platform_id) {
    if (!getPlatform(platform_id)) return res.status(404).json({ error: 'Platform not found' });
    return res.json(aggregateStats(platform_id));
  }
  res.json(aggregateStats(null));
});

router.get('/transactions', (req, res) => {
  const { platform_id, status, currency, start, end, min, max } = req.query;
  if (platform_id && !getPlatform(platform_id)) {
    return res.status(404).json({ error: 'Platform not found' });
  }
  const items = filterTransfers({
    platform_id: platform_id || null,
    status: status || null,
    currency: currency || null,
    start: start || null,
    end: end || null,
    min: min == null || min === '' ? null : Number(min) * 100,
    max: max == null || max === '' ? null : Number(max) * 100,
  });
  res.json({ items });
});

router.get('/events', (req, res) => {
  const limit = Math.min(500, Number(req.query.limit) || 100);
  const platform_id = req.query.platform_id || null;
  res.json({ items: listEvents({ platform_id, limit }) });
});

router.get('/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const platformId = req.query.platform_id || null;
  const send = (obj) => {
    if (platformId && obj?.data?.platform_id && obj.data.platform_id !== platformId) return;
    try { res.write(`data: ${JSON.stringify(obj)}\n\n`); } catch {}
  };

  send({ type: 'hello', data: { ts: Date.now() } });
  const heartbeat = setInterval(() => send({ type: 'ping', data: { ts: Date.now() } }), 25_000);
  const unsub = subscribeEvents(send);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsub();
  });
});

router.post('/transfer', async (req, res) => {
  const { platform_id, amount, currency, destination } = req.body || {};
  if (!platform_id) return res.status(400).json({ error: 'platform_id is required' });
  const platform = getPlatform(platform_id);
  if (!platform) return res.status(404).json({ error: 'Platform not found' });

  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    return res.status(400).json({ error: 'amount must be a positive integer (smallest currency unit)' });
  }
  if (!currency || typeof currency !== 'string') {
    return res.status(400).json({ error: 'currency is required' });
  }

  try {
    const transfer = await manualTransfer({
      platform, amount: amt, currency,
      destination: destination || platform.connected_account_id,
    });
    res.json({ ok: true, transfer });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.get('/summary', (_req, res) => {
  const platforms = listPlatforms();
  res.json({
    platforms_count: platforms.length,
    overall: aggregateStats(null),
  });
});

module.exports = router;
