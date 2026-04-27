const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const DATA_DIR = path.resolve(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'app.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS platforms (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    secret_key TEXT NOT NULL,
    webhook_secret TEXT NOT NULL,
    api_key TEXT NOT NULL UNIQUE,
    platform_account_id TEXT,
    connected_account_id TEXT NOT NULL,
    connected_account_slug TEXT,
    connected_account_name TEXT,
    commission_percent REAL NOT NULL DEFAULT 0,
    refund_mode TEXT NOT NULL DEFAULT 'reverse',
    use_source_transaction INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform_id TEXT NOT NULL,
    payment_intent_id TEXT NOT NULL,
    charge_id TEXT,
    transfer_id TEXT,
    reversal_id TEXT,
    amount INTEGER NOT NULL,
    transferred_amount INTEGER,
    commission_amount INTEGER DEFAULT 0,
    currency TEXT NOT NULL,
    customer TEXT,
    destination TEXT NOT NULL,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    manual INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (platform_id) REFERENCES platforms(id) ON DELETE CASCADE,
    UNIQUE (platform_id, payment_intent_id)
  );

  CREATE INDEX IF NOT EXISTS idx_transfers_platform ON transfers(platform_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_transfers_status   ON transfers(status);

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform_id TEXT,
    level TEXT NOT NULL,
    message TEXT NOT NULL,
    meta TEXT,
    timestamp TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_events_platform ON events(platform_id, timestamp DESC);
  CREATE INDEX IF NOT EXISTS idx_events_time     ON events(timestamp DESC);
`);

const randId = (prefix, n = 12) =>
  `${prefix}_${crypto.randomBytes(Math.ceil(n / 2)).toString('hex').slice(0, n)}`;

function genPlatformId() { return randId('plat', 16); }
function genApiKey()     { return `usk_${crypto.randomBytes(24).toString('hex')}`; }

const stmts = {
  insertPlatform: db.prepare(`
    INSERT INTO platforms (
      id, name, secret_key, webhook_secret, api_key,
      platform_account_id, connected_account_id, connected_account_slug, connected_account_name,
      commission_percent, refund_mode, use_source_transaction
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  updatePlatform: db.prepare(`
    UPDATE platforms SET
      name = COALESCE(?, name),
      secret_key = COALESCE(?, secret_key),
      webhook_secret = COALESCE(?, webhook_secret),
      platform_account_id = COALESCE(?, platform_account_id),
      connected_account_id = COALESCE(?, connected_account_id),
      connected_account_slug = COALESCE(?, connected_account_slug),
      connected_account_name = COALESCE(?, connected_account_name),
      commission_percent = COALESCE(?, commission_percent),
      refund_mode = COALESCE(?, refund_mode),
      use_source_transaction = COALESCE(?, use_source_transaction)
    WHERE id = ?
  `),
  deletePlatform: db.prepare('DELETE FROM platforms WHERE id = ?'),
  getPlatformById: db.prepare('SELECT * FROM platforms WHERE id = ?'),
  getPlatformByApiKey: db.prepare('SELECT * FROM platforms WHERE api_key = ?'),
  listPlatforms: db.prepare('SELECT * FROM platforms ORDER BY created_at ASC'),
};

function listPlatforms()        { return stmts.listPlatforms.all(); }
function getPlatform(id)        { return stmts.getPlatformById.get(id); }
function getPlatformByApiKey(k) { return stmts.getPlatformByApiKey.get(k); }

function createPlatform(input) {
  const id = genPlatformId();
  const apiKey = genApiKey();
  stmts.insertPlatform.run(
    id,
    input.name,
    input.secret_key,
    input.webhook_secret,
    apiKey,
    input.platform_account_id || null,
    input.connected_account_id,
    input.connected_account_slug || null,
    input.connected_account_name || null,
    input.commission_percent ?? 0,
    input.refund_mode || 'reverse',
    input.use_source_transaction === false ? 0 : 1
  );
  return getPlatform(id);
}

function updatePlatform(id, patch) {
  stmts.updatePlatform.run(
    patch.name ?? null,
    patch.secret_key ?? null,
    patch.webhook_secret ?? null,
    patch.platform_account_id ?? null,
    patch.connected_account_id ?? null,
    patch.connected_account_slug ?? null,
    patch.connected_account_name ?? null,
    patch.commission_percent ?? null,
    patch.refund_mode ?? null,
    patch.use_source_transaction == null ? null : (patch.use_source_transaction ? 1 : 0),
    id
  );
  return getPlatform(id);
}

function deletePlatform(id) { stmts.deletePlatform.run(id); }

const transferStmts = {
  upsert: db.prepare(`
    INSERT INTO transfers (
      platform_id, payment_intent_id, charge_id, transfer_id, reversal_id,
      amount, transferred_amount, commission_amount, currency, customer, destination,
      status, attempts, error, manual
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (platform_id, payment_intent_id) DO UPDATE SET
      charge_id          = COALESCE(excluded.charge_id, transfers.charge_id),
      transfer_id        = COALESCE(excluded.transfer_id, transfers.transfer_id),
      reversal_id        = COALESCE(excluded.reversal_id, transfers.reversal_id),
      amount             = excluded.amount,
      transferred_amount = COALESCE(excluded.transferred_amount, transfers.transferred_amount),
      commission_amount  = COALESCE(excluded.commission_amount, transfers.commission_amount),
      currency           = excluded.currency,
      customer           = COALESCE(excluded.customer, transfers.customer),
      destination        = excluded.destination,
      status             = excluded.status,
      attempts           = MAX(excluded.attempts, transfers.attempts),
      error              = excluded.error,
      manual             = excluded.manual,
      updated_at         = datetime('now')
  `),
  byPlatform: db.prepare('SELECT * FROM transfers WHERE platform_id = ? ORDER BY created_at DESC LIMIT ?'),
  all: db.prepare('SELECT * FROM transfers ORDER BY created_at DESC LIMIT ?'),
  byPaymentIntent: db.prepare('SELECT * FROM transfers WHERE platform_id = ? AND payment_intent_id = ?'),
  filter: db.prepare(`
    SELECT * FROM transfers
    WHERE (? IS NULL OR platform_id = ?)
      AND (? IS NULL OR status = ?)
      AND (? IS NULL OR LOWER(currency) = LOWER(?))
      AND (? IS NULL OR created_at >= ?)
      AND (? IS NULL OR created_at <= ?)
      AND (? IS NULL OR amount >= ?)
      AND (? IS NULL OR amount <= ?)
    ORDER BY created_at DESC
    LIMIT 500
  `),
  statsByPlatform: db.prepare(`
    SELECT currency, SUM(transferred_amount) AS total
    FROM transfers
    WHERE status = 'succeeded' AND created_at >= ?
      AND (? IS NULL OR platform_id = ?)
    GROUP BY currency
  `),
  countByPlatform: db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) AS succeeded
    FROM transfers
    WHERE (? IS NULL OR platform_id = ?)
  `),
};

function recordTransfer(row) {
  transferStmts.upsert.run(
    row.platform_id,
    row.payment_intent_id,
    row.charge_id ?? null,
    row.transfer_id ?? null,
    row.reversal_id ?? null,
    row.amount,
    row.transferred_amount ?? null,
    row.commission_amount ?? 0,
    row.currency,
    row.customer ?? null,
    row.destination,
    row.status,
    row.attempts ?? 0,
    row.error ?? null,
    row.manual ? 1 : 0
  );
  return transferStmts.byPaymentIntent.get(row.platform_id, row.payment_intent_id);
}

function getTransferByPI(platformId, piId) {
  return transferStmts.byPaymentIntent.get(platformId, piId);
}

function listTransfers({ platform_id, limit = 200 } = {}) {
  return platform_id
    ? transferStmts.byPlatform.all(platform_id, limit)
    : transferStmts.all.all(limit);
}

function filterTransfers(f = {}) {
  return transferStmts.filter.all(
    f.platform_id || null, f.platform_id || null,
    f.status || null, f.status || null,
    f.currency || null, f.currency || null,
    f.start || null, f.start || null,
    f.end || null, f.end || null,
    f.min == null ? null : f.min, f.min == null ? null : f.min,
    f.max == null ? null : f.max, f.max == null ? null : f.max
  );
}

function statsForPlatform(platformId, sinceISO) {
  const rows = transferStmts.statsByPlatform.all(sinceISO, platformId, platformId);
  const out = {};
  for (const r of rows) out[r.currency] = r.total || 0;
  return out;
}
function countsForPlatform(platformId) {
  return transferStmts.countByPlatform.get(platformId, platformId);
}

const eventStmts = {
  insert: db.prepare('INSERT INTO events (platform_id, level, message, meta) VALUES (?, ?, ?, ?)'),
  list:   db.prepare('SELECT * FROM events WHERE (? IS NULL OR platform_id = ?) ORDER BY id DESC LIMIT ?'),
  prune:  db.prepare("DELETE FROM events WHERE id < (SELECT MAX(id) - 5000 FROM events)"),
};

const eventSubscribers = new Set();
function subscribeEvents(fn) {
  eventSubscribers.add(fn);
  return () => eventSubscribers.delete(fn);
}

function logEvent(level, message, meta = {}, platformId = null) {
  const metaStr = meta && Object.keys(meta).length ? JSON.stringify(meta) : null;
  const info = eventStmts.insert.run(platformId, level, message, metaStr);
  const entry = {
    id: info.lastInsertRowid,
    platform_id: platformId,
    level, message,
    meta: meta || {},
    timestamp: new Date().toISOString(),
  };
  if ((entry.id % 1000) === 0) eventStmts.prune.run();
  for (const fn of eventSubscribers) {
    try { fn({ type: 'event', data: entry }); } catch {}
  }
  const tag = level === 'error' ? '❌' : level === 'warn' ? '⚠️ ' : level === 'success' ? '✅' : 'ℹ️ ';
  console.log(`${tag} [${entry.timestamp}] ${platformId ? `[${platformId}] ` : ''}${message}`,
    Object.keys(meta).length ? meta : '');
  return entry;
}

function listEvents({ platform_id, limit = 100 } = {}) {
  const rows = eventStmts.list.all(platform_id || null, platform_id || null, limit);
  return rows.map((r) => ({
    ...r,
    meta: r.meta ? safeJSON(r.meta) : {},
  }));
}

function broadcastTransfer(transfer) {
  for (const fn of eventSubscribers) {
    try { fn({ type: 'transfer', data: transfer }); } catch {}
  }
}

function safeJSON(s) { try { return JSON.parse(s); } catch { return {}; } }

module.exports = {
  db,
  listPlatforms, getPlatform, getPlatformByApiKey, createPlatform, updatePlatform, deletePlatform,
  recordTransfer, getTransferByPI, listTransfers, filterTransfers,
  statsForPlatform, countsForPlatform,
  logEvent, listEvents, subscribeEvents, broadcastTransfer,
};
