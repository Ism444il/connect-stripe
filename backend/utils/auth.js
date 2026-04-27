const basicAuth = require('basic-auth');
const crypto = require('crypto');

function getPassword() {
  return process.env.DASHBOARD_PASSWORD || '';
}

function safeEq(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function requireDashboardAuth(req, res, next) {
  const password = getPassword();
  if (!password) return next();

  const creds = basicAuth(req);
  if (creds && creds.name === 'admin' && safeEq(creds.pass, password)) {
    return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Stripe Connect Transfer"');
  return res.status(401).json({ error: 'Authentication required' });
}

module.exports = { requireDashboardAuth, getPassword };
