# Deployment Guide

## 1. Environment

Copy `.env.example` to `.env` and set at minimum:

- `DATABASE_URL`
- `JWT_SECRET` (32+ random characters)
- `SESSION_SECRET` (optional, falls back to `JWT_SECRET`)
- `PUBLIC_BASE_URL` or `APP_URL` (used in store and referral links)
- `ADMIN_BOOTSTRAP_SECRET` (16+ characters) if you need to create the first admin
- `PAYPACK_API_KEY`, `PAYPACK_SECRET`, `PAYPACK_WEBHOOK_SIGN_KEY` for real payments

Never commit `.env` or real keys.

## 2. Database

The current default is SQLite:

```bash
npx prisma db push
npx prisma generate
```

SQLite is fine for a single instance with a persistent disk. On Render, attach a
persistent disk and keep `DATABASE_URL=file:/data/prod.db`. Without a disk the
database is lost on redeploy.

For PostgreSQL, change the datasource provider in `prisma/schema.prisma` to
`postgresql`, set `DATABASE_URL` to the PostgreSQL connection string, then run:

```bash
npx prisma migrate dev --name init
npx prisma migrate deploy
npx prisma generate
```

The webhook no longer uses PostgreSQL advisory locks, so both databases are
supported. Use `PaymentEvent` idempotency instead.

## 3. Start

```bash
npm ci
npm start
```

Health checks:

- `GET /healthz` - liveness
- `GET /api/health` - liveness + database check

## 4. Paypack webhook

Set the webhook URL in the Paypack dashboard to the canonical listener:

```
https://<your-domain>/api/paypack/webhook
```

(The legacy `/api/payments/paypack-webhook` path remains available for existing
dashboard configurations.)

Requirements:

- `PAYPACK_WEBHOOK_SIGN_KEY` must match the signing key shown in Paypack. It can
  differ from `PAYPACK_SECRET`.
- `PAYPACK_ENV` must match the **Mode** of that webhook (`development` or
  `production`). The value is sent as the `X-Webhook-Mode` header; a mismatch
  means Paypack never calls your listener and wallets stay uncredited.
- Before live payments, verify the Paypack account. An unverified account may
  only cash in from up to three numbers listed under **Approved numbers** in the
  Paypack dashboard; every other number fails with
  `number not found for testing mode`.
- Live cash-in requests are sent with `environment: 'production'`. Register the
  webhook in production Mode and keep `PAYPACK_ENV=production` so the signed
  confirmation reaches this server.
- The route verifies `X-Paypack-Signature` as base64 HMAC-SHA256 over the raw
  request body.
- Duplicate callbacks are ignored via the `PaymentEvent` table.
- A wallet can only be credited by a verified webhook, an admin credit, or a
  plan purchase that debits the existing balance. The frontend never credits a
  wallet directly.

## 5. First admin

When no admin exists, call:

```bash
curl -X POST https://<your-domain>/api/admin/bootstrap \
  -H "Content-Type: application/json" \
  -d '{"secret":"<ADMIN_BOOTSTRAP_SECRET>","name":"Owner","email":"owner@example.com","phone":"0780000000","password":"<strong-password>"}'
```

The bootstrap route is disabled automatically once an active admin exists.

## 6. Plans and quotas

Default plans are created on boot:

| Code | Price (RWF/month) |
|---|---:|
| FREE | 0 |
| STARTER | 3,000 |
| GROWTH | 5,000 |
| PRO | 10,000 |
| BUSINESS | 20,000 |

FREE has no daily charge. Expired trials and paid plans fall back to FREE instead
of pausing the seller. Legacy per-day wallet charges run only when
`LEGACY_DAILY_DEDUCTION=true`.

## 7. Uploads

Uploads currently go to `public/uploads` on local disk. On Render, mount the
same persistent disk used for SQLite, or wire Cloudinary with the existing
`CLOUDINARY_*` variables before relying on uploads in production.

## 8. Social publishing

Facebook, Instagram and TikTok require real OAuth tokens. If tokens are missing
or expired, the API returns a setup-required error and never records a fake
successful post.

Access tokens are encrypted at rest with AES-256-GCM (prefix `enc:v1:`). The key
comes from `TOKEN_ENCRYPTION_KEY`, falling back to `JWT_SECRET`, so changing
either invalidates stored tokens and sellers must reconnect.

Register the OAuth callback URLs in the Meta and TikTok developer consoles:

```
https://<your-domain>/api/social/oauth/facebook/callback
https://<your-domain>/api/social/oauth/tiktok/callback
```

Override them with `FACEBOOK_REDIRECT_URI` / `TIKTOK_REDIRECT_URI` when the
public URL differs from `PUBLIC_BASE_URL`/`APP_URL`. WhatsApp is connected
manually with the seller's phone number.

## 9. Mobile money networks

Paypack is the only mobile money gateway. It handles cash-in and cash-out for
both MTN MoMo and Airtel Money, so no direct network API credentials or
callbacks are configured in this application. See section 4 for the single
signed webhook endpoint.

### Real payment steps (customers)

1. Sign in, open **Wallet**, choose an amount and tap **Top Up**.
2. Paypack sends a request to the phone number on your account (MTN MoMo or
   Airtel Money). A dialog in Publistic lists these same steps after the request
   is created.
3. Approve the debit with your own mobile money PIN on your phone. Never share
   the PIN with anyone, including support.
4. Keep the SMS receipt. Paypack sends a signed `transaction:processed`
   webhook; the wallet balance and any purchased plan update automatically
   within seconds.
5. If the number is rejected, the Paypack account is still unverified. The
   admin must add that number under **Approved numbers** (max 3) or complete
   Paypack account verification, then the customer can retry.

### Fixing `number not found for testing mode`

This is a Paypack account restriction, not a code bug. In the Paypack dashboard:

1. Open **Applications** → your application → check the webhook **Mode** and
   make sure it equals `PAYPACK_ENV`.
2. Open **Approved numbers** and add every phone number used for testing, or
   complete account verification to allow any MTN MoMo / Airtel Money number.
3. Retry the top-up. The API now returns the actionable
    `PAYPACK_NUMBER_NOT_APPROVED` error with this guidance instead of a generic
    failure.

### Automated renewals and payouts

The `billing-renewal` cron runs every 5 minutes in Africa/Kigali and is also
called during the midnight maintenance job. It renews due paid plans from the
wallet first, falls back to a Paypack cash-in to the saved account phone, and
records each billing period once via a stable `PaymentEvent` key. Failed
renewals expire and pause the service with a subscription-end notification.

Admin cash-outs are idempotent per `Idempotency-Key`. They reserve the tracked
Paypack merchant balance (`PAYPACK_MERCHANT_BALANCE` system setting) before the
provider call, release it only on a definitive failure, and mark network or 5xx
outcomes `needs_reconciliation` instead of risking a duplicate payout.

## 10. AI providers


The AI service tries providers in this order:

1. xAI Grok (`XAI_API_KEY`, `XAI_MODEL`, optional `XAI_BASE_URL`)
2. Groq (`GROQ_API_KEY`)
3. Pollinations free endpoint
4. Local template (disable with `AI_LOCAL_FALLBACK=false`)

`GET /api/ai/status` reports which providers are configured. Without keys the
app still works using the free/local fallbacks.

## 11. Render blueprint

`render.yaml` in the repository root defines a Node web service with:

- build: `npm ci && npx prisma db push --skip-generate`
- start: `npm start`
- health check: `/healthz`
- persistent disk `publistic-data` mounted at `/data`
- `DATABASE_URL=file:/data/prod.db`
- generated `JWT_SECRET`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`

Secrets (Paypack, xAI, Facebook, TikTok, Cloudinary, `PUBLIC_BASE_URL`,
`ADMIN_BOOTSTRAP_SECRET`) are marked `sync: false` and must be entered in the
Render dashboard. A persistent disk requires a paid instance type; the free plan
does not keep SQLite or uploads across deploys.
