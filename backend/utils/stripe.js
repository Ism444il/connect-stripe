const Stripe = require('stripe');

const cache = new Map();

function getStripeForKey(secretKey) {
  if (!secretKey) return null;
  if (cache.has(secretKey)) return cache.get(secretKey);
  const client = new Stripe(secretKey, { apiVersion: '2024-06-20' });
  cache.set(secretKey, client);
  return client;
}

function getStripeForPlatform(platform) {
  if (!platform) return null;
  return getStripeForKey(platform.secret_key);
}

async function fetchPlatformAccount(stripe) {
  return stripe.accounts.retrieve();
}
async function fetchConnectedAccount(stripe, accountId) {
  return stripe.accounts.retrieve(accountId);
}

function summarizeAccount(acct) {
  if (!acct) return null;
  return {
    id: acct.id,
    name:
      acct.business_profile?.name ||
      acct.settings?.dashboard?.display_name ||
      acct.company?.name ||
      acct.email ||
      acct.id,
    email: acct.email || null,
    country: acct.country || null,
    default_currency: acct.default_currency || null,
    charges_enabled: Boolean(acct.charges_enabled),
    payouts_enabled: Boolean(acct.payouts_enabled),
    details_submitted: Boolean(acct.details_submitted),
    type: acct.type || null,
  };
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '•'.repeat(key.length);
  const prefix = key.split('_').slice(0, 2).join('_');
  return `${prefix}_••••••••${key.slice(-4)}`;
}

module.exports = {
  getStripeForKey, getStripeForPlatform,
  fetchPlatformAccount, fetchConnectedAccount,
  summarizeAccount, maskKey,
};
