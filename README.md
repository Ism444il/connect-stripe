# Stripe Connect Transfer Platform

A self-hosted dashboard + API that:

- Manages **multiple Stripe platform accounts**, each paired 1:1 with one **connected (Standard) account**.
- Auto-transfers funds from each platform balance to its connected account on `payment_intent.succeeded`, using **`source_transaction`** so the money moves as soon as the charge clears (no rolling-balance wait).
- Reverses transfers on `charge.refunded` (or absorbs the refund — configurable per platform).
- Exposes a **`/checkout/create-payment-intent`** endpoint your storefronts (Shopify, BigCommerce, WooCommerce, custom checkouts) can call directly with an API key — no plugin required.
- Tracks every transfer, retries failures with exponential backoff and idempotency keys, and streams a live activity feed via SSE.

Inspired by — and a successor to — the URSUS gateway pattern, but multi-tenant and dashboard-driven.

---

## Architecture

```
┌──────────────────────┐       ┌────────────────────────────┐       ┌──────────────────────┐
│ Storefront / Webhook │──────▶│ Backend (Express + SQLite) │──────▶│ Stripe API           │
│ (per-platform URL)   │       │  • /webhook/:platform_id   │       │  transfers.create    │
│                      │       │  • /checkout/...           │       │  source_transaction  │
└──────────────────────┘       │  • /platforms (CRUD)       │       └──────────────────────┘
                               │  • /api/* (stats/txns/SSE) │
                               └─────────────┬──────────────┘
                                             │
                                  ┌──────────▼──────────┐
                                  │ Next.js Dashboard   │
                                  │  /                  │  Overview
                                  │  /platforms         │  list / add / edit / delete
                                  │  /platforms/:id     │  stats · txns · settings
                                  │  /transactions      │  global filterable view
                                  └─────────────────────┘
```

- **Backend**: Node 18+ / Express. Per-platform Stripe clients (cached). SQLite (`better-sqlite3`) at `backend/data/app.db`. Basic-auth (single shared `DASHBOARD_PASSWORD`) on dashboard endpoints. The `/checkout/*` endpoint authenticates with a per-platform API key.
- **Frontend**: Next.js 14 (App Router) + Tailwind. Uses fetch with `credentials: 'include'` so the browser's basic-auth prompt is reused for all dashboard calls.

---

## Quickstart

```bash
# 1) install
npm install                    # root: installs concurrently
cd backend && npm install
cd ../frontend && npm install

# 2) configure backend
cp backend/.env.example backend/.env
# edit DASHBOARD_PASSWORD

# 3) run both
cd ..
npm run dev                    # frontend on :3000, backend on :4242
```

Open [http://localhost:3000](http://localhost:3000) and click **+ Add platform**.

When the browser prompts for credentials, log in as `admin` / your `DASHBOARD_PASSWORD`.

---

## Environment

`backend/.env`:

```
DASHBOARD_PASSWORD=change-me-please    # basic-auth password (user is always "admin")
PORT=4242
PUBLIC_URL=https://your-tunnel.example.com   # used in webhook URL display
```

Leaving `DASHBOARD_PASSWORD` empty disables basic auth — for local development only.

---

## Adding a platform

The wizard at `/platforms/new` walks through:

1. **Stripe keys**
   - **Display name** — anything ("Acme Storefront")
   - **Platform secret key** (`sk_live_...` or `sk_test_...`) — Stripe → Developers → API keys
   - **Connected account ID** (`acct_...`) — the Standard Connect account that will receive funds

2. **Confirm + webhook**
   - Backend hits `accounts.retrieve()` for both accounts and surfaces charges/payouts status
   - Paste the **webhook signing secret** (`whsec_...`) you'll get after creating the webhook in Stripe (see below)

3. **Settings**
   - **Slug** (optional) — lets storefronts pass `connected_account: "acme-shop"` instead of the long `acct_...`
   - **Commission %** — kept on the platform balance from each transfer
   - **Refund mode** — `reverse` (pull funds back from connected account) or `absorb` (platform takes the loss)
   - **Use `source_transaction`** — recommended. Avoids the platform-balance pending hold

After creation, the platform detail page shows:

- **Webhook URL** — `${PUBLIC_URL}/webhook/<platform_id>` — paste this into Stripe
- **API key** — `usk_...` — generated for you. Use it in `X-API-Key`

### Configuring the Stripe webhook

In Stripe Dashboard → **Developers → Webhooks → Add endpoint**:

- **Endpoint URL**: copy the Webhook URL from the platform detail page
- **Listen to**: `payment_intent.succeeded`, `charge.succeeded`, `charge.refunded`
- After saving, copy the signing secret (`whsec_...`) and either paste it during the wizard, or rotate it later from the platform's Settings tab

For local dev, run a tunnel:

```bash
cloudflared tunnel --url http://localhost:4242
# or
stripe listen --forward-to localhost:4242/webhook/<platform_id>
```

---

## Storefront integration

From any storefront, create a payment intent against a specific platform's API key:

```bash
curl -X POST https://your-tunnel.example.com/checkout/create-payment-intent \
  -H "X-API-Key: usk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{
    "amount": 2500,
    "currency": "usd",
    "description": "Order #1234",
    "receipt_email": "buyer@example.com"
  }'
```

Response:

```json
{
  "ok": true,
  "client_secret": "pi_..._secret_...",
  "payment_intent_id": "pi_...",
  "amount": 2500,
  "currency": "usd",
  "destination": "acct_..."
}
```

Use the `client_secret` in Stripe.js / Stripe Elements on your checkout page. When the customer completes payment, Stripe sends `payment_intent.succeeded` to your platform's webhook URL — the backend then immediately calls `transfers.create({ source_transaction: charge_id, ... })`, moving the funds to the connected account without waiting for the rolling balance.

You can override the destination per request (within what the API key is allowed to use):

```json
{ "amount": 2500, "currency": "usd", "connected_account": "acme-shop" }
```

---

## How transfers work

For each `payment_intent.succeeded`:

```
amount             = paymentIntent.amount_received
commission         = floor(amount * commission_percent / 100)
transferred_amount = amount - commission

stripe.transfers.create({
  amount:             transferred_amount,
  currency:           paymentIntent.currency,
  destination:        platform.connected_account_id,
  source_transaction: paymentIntent.latest_charge,   // if enabled
  transfer_group:     paymentIntent.id,
}, { idempotencyKey: `transfer_${platform_id}_${pi_id}_${attempt}` })
```

- Up to **3 attempts** with linear backoff (1.5s, 3s)
- Idempotency keys per attempt — Stripe will never double-create
- `(platform_id, payment_intent_id)` is UNIQUE in the DB; replays of the same event are no-ops once succeeded

For each `charge.refunded`:

- If `refund_mode = 'reverse'` → call `stripe.transfers.createReversal(...)` for the refunded portion
- If `refund_mode = 'absorb'` → log only; the platform absorbs the refund (the connected account keeps the original transfer)

---

## API reference (dashboard)

All require basic auth (`admin` / `DASHBOARD_PASSWORD`).

| Method | Path                       | Notes                                        |
| ------ | -------------------------- | -------------------------------------------- |
| GET    | `/platforms`               | List platforms                               |
| GET    | `/platforms/:id`           | Detail + live Stripe account status          |
| POST   | `/platforms`               | Create (validates against Stripe first)      |
| POST   | `/platforms/validate`      | Pre-flight check secret_key + connected acct |
| PATCH  | `/platforms/:id`           | Update name/slug/commission/refund/keys      |
| DELETE | `/platforms/:id`           | Removes from DB only (Stripe data preserved) |
| GET    | `/api/stats?platform_id=`  | Today/month totals, counts                   |
| GET    | `/api/transactions?...`    | Filter by `platform_id,status,currency,...`  |
| GET    | `/api/events?platform_id=` | Recent log entries                           |
| GET    | `/api/stream?platform_id=` | Server-Sent Events (live transfers + logs)   |
| POST   | `/api/transfer`            | Manual transfer (`{platform_id, amount, currency, destination?}`) |

## API reference (storefront)

API-key auth via `X-API-Key`.

| Method | Path                                | Notes                       |
| ------ | ----------------------------------- | --------------------------- |
| POST   | `/checkout/create-payment-intent`   | Creates PI on the platform  |
| GET    | `/checkout/whoami`                  | Returns the platform info   |

## Webhook

| Method | Path                       |
| ------ | -------------------------- |
| POST   | `/webhook/:platform_id`    |

Signature verified against that platform's `webhook_secret`.

---

## Database

SQLite file at `backend/data/app.db`. Three tables:

- `platforms` — one row per platform/connected pairing
- `transfers` — every transfer, with status / commission / reversal
- `events` — log entries (auto-pruned to last 5000)

To inspect:

```bash
sqlite3 backend/data/app.db ".tables"
sqlite3 backend/data/app.db "SELECT id, name, connected_account_id FROM platforms"
```

To wipe and start over:

```bash
rm backend/data/app.db*
```

---

## Production notes

- Run behind HTTPS (basic auth over plain HTTP leaks the password). `app.set('trust proxy', 1)` is enabled for X-Forwarded-* headers.
- The `DASHBOARD_PASSWORD` is shared by all dashboard users. For multi-user, swap `utils/auth.js` for a real auth provider.
- Stripe rate limits apply per-platform-account; the backend caches a Stripe client per secret key.
- SQLite WAL mode is enabled; one process at a time. Use `pm2`/`systemd` to keep it up.
- Backups: snapshot `backend/data/app.db` periodically.

---

## Project layout

```
backend/
  server.js                  # Express bootstrap
  routes/
    platforms.js             # Dashboard CRUD for platforms
    api.js                   # Stats, transactions, events, SSE, manual transfer
    checkout.js              # Storefront /create-payment-intent + /whoami
  utils/
    db.js                    # SQLite layer (platforms, transfers, events)
    stripe.js                # Per-platform cached Stripe clients
    transfer.js              # performTransfer / reverseTransferForRefund / manualTransfer
    auth.js                  # Basic-auth middleware
  data/app.db                # SQLite database (gitignored)

frontend/
  app/
    page.tsx                 # Overview (aggregate stats + platform cards)
    platforms/page.tsx       # List
    platforms/new/page.tsx   # Add platform wizard
    platforms/[id]/page.tsx  # Detail (stats, transactions, settings, integration)
    transactions/page.tsx    # Global transactions with platform filter
  components/
    Header.tsx
    StatsRow.tsx
    TransactionsTable.tsx
    ManualTransferPanel.tsx
    ActivityFeed.tsx
  lib/api.ts                 # Typed fetch client
```
