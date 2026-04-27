require('dotenv').config();
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');

const { getPlatform, logEvent } = require('./utils/db');
const { getStripeForPlatform } = require('./utils/stripe');
const { performTransfer, reverseTransferForRefund } = require('./utils/transfer');
const { requireDashboardAuth, getPassword } = require('./utils/auth');

const platformsRoutes = require('./routes/platforms');
const apiRoutes = require('./routes/api');
const checkoutRoutes = require('./routes/checkout');

const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: true, credentials: true }));

const webhookLimiter = rateLimit({
  windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false,
});
const checkoutLimiter = rateLimit({
  windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
});

app.post(
  '/webhook/:platform_id',
  webhookLimiter,
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    const platform = getPlatform(req.params.platform_id);
    if (!platform) {
      return res.status(404).send('Platform not found');
    }

    const signature = req.headers['stripe-signature'];
    if (!signature) {
      logEvent('warn', 'Webhook missing stripe-signature header', {}, platform.id);
      return res.status(400).send('Missing signature');
    }

    let event;
    try {
      const stripe = getStripeForPlatform(platform);
      event = stripe.webhooks.constructEvent(req.body, signature, platform.webhook_secret);
    } catch (err) {
      logEvent('error', `Webhook signature verification failed: ${err.message}`, {
        error: err.message,
      }, platform.id);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    logEvent('info', `Webhook received: ${event.type}`, { id: event.id, type: event.type }, platform.id);

    res.json({ received: true });

    try {
      switch (event.type) {
        case 'payment_intent.succeeded': {
          await performTransfer({ platform, paymentIntent: event.data.object });
          break;
        }
        case 'charge.succeeded': {
          const charge = event.data.object;
          logEvent('info', `Charge succeeded ${charge.id}`, {
            charge_id: charge.id,
            payment_intent: charge.payment_intent,
            amount: charge.amount,
            currency: charge.currency,
          }, platform.id);
          break;
        }
        case 'charge.refunded': {
          await reverseTransferForRefund({ platform, charge: event.data.object });
          break;
        }
        default:
          break;
      }
    } catch {
      // errors already logged in handlers
    }
  }
);

app.use('/checkout', checkoutLimiter, express.json({ limit: '256kb' }), checkoutRoutes);

app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, ts: Date.now(), auth_enabled: Boolean(getPassword()) });
});

app.use('/platforms', requireDashboardAuth, platformsRoutes);
app.use('/api', requireDashboardAuth, apiRoutes);

app.use((err, _req, res, _next) => {
  console.error(err);
  logEvent('error', `Server error: ${err.message}`);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

const PORT = Number(process.env.PORT) || 4242;
app.listen(PORT, () => {
  const publicUrl = process.env.PUBLIC_URL || `http://localhost:${PORT}`;
  console.log(`\n🚀 Stripe Connect backend listening on http://localhost:${PORT}`);
  console.log(`   • Per-platform webhook: POST ${publicUrl}/webhook/:platform_id`);
  console.log(`   • Checkout API:         POST ${publicUrl}/checkout/create-payment-intent`);
  console.log(`   • Dashboard auth:       ${getPassword() ? 'enabled (basic, user "admin")' : 'DISABLED — set DASHBOARD_PASSWORD'}`);
  console.log('');
  logEvent('info', 'Backend server started', { port: PORT });
});
