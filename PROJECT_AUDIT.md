# Publistic Business — Project Audit

> Audit performed before changes. This document separates what is genuinely
> working from what is incomplete, broken, or unsafe. It is deliberately
> honest: a feature is only called "working" when a real request path exists.

## 1. Stack & architecture (as found)

| Layer | Reality |
|---|---|
| Server | Node.js + Express 4 (`src/index.js`) |
| Views | Static HTML served from `views/`, plain JS in `public/js/` |
| Styling | Tailwind build + large custom `public/css/style.css` |
| Database | **SQLite** (`prisma/dev.db`) via Prisma 5 |
| Auth | bcrypt password hashing + JWT in an httpOnly cookie / Bearer header |
| Uploads | Local disk (`public/uploads`) via multer, MIME + magic-byte checks |
| Real-time | Socket.io chat (`src/socket/index.js`) |
| AI | Groq (optional key) → Pollinations free fallback → local caption template |
| Payments | Paypack cash-in/cash-out + HMAC webhook (MTN MoMo & Airtel Money) |
| Media cloud | Cloudinary keys exist but uploads are written to local disk only |
| Deployment | Render (web service), SQLite file on local disk |

### Critical architecture finding
The README and task brief describe PostgreSQL, but the Prisma datasource is
**SQLite with a hard-coded `file:./dev.db`**. The `DATABASE_URL` in `.env` is
also a `file:` URL. This matters because:

- `src/routes/payments.js` calls PostgreSQL-only
  `SELECT pg_advisory_xact_lock(...)` inside the Paypack webhook. On SQLite
  this throws, so **no real Paypack deposit could ever be credited**.
- Render web services have ephemeral storage unless a persistent disk is
  attached, so the SQLite file (and uploaded files) can be lost on redeploy.

This audit keeps SQLite working (so the live app does not break) but removes
all PostgreSQL-only SQL. A documented PostgreSQL migration path is provided
in `DEPLOYMENT.md`.

## 2. What works

- Registration, login, logout, password reset (token-based), profile update.
- JWT auth middleware with fail-fast secret validation (no default secret).
- Roles: `ADMIN`, `SELLER`, `CLIENT`, enforced on the main route groups.
- Post CRUD, media upload with real MIME/magic-byte validation.
- Real Facebook Page photo/Reel publishing, Instagram Reels/image publishing,
  TikTok direct post (when a valid user OAuth token is supplied).
- Publishing never pretends a simulated post succeeded; simulated results do
  not store fake post IDs and do not charge the 50 RWF fee.
- Scheduled publishing cron (`src/services/autoPoster.js`) with balance check
  and post-publish charging.
- Paypack cash-in initiation and signature-verified webhook (apart from the
  SQLite bug above).
- Wallet balance, transaction history, daily subscription expiry cron.
- Product CRUD, public marketplace listing, seller directory, orders.
- Poster/banner creator with canvas, upload, save, PNG download.
- Social features: likes, comments, reposts, feed, friends, notifications.
- Live chat (Socket.io) with persisted messages and file attachments.
- Admin panel: users, transactions, posts, products, media, orders, settings,
  chat moderation, help messages, free access grants, revenue summary.
- AI caption generation with graceful local fallback.
- Basic dark/light theme and Kinyarwanda/English/French strings.

## 3. What is incomplete

| Feature | State |
|---|---|
| AI assistant | Only caption + translate + generic prompt. No hashtags, campaign ideas, content calendar, rewrite, CTA, or posting-time suggestions as dedicated features. |
| Subscription plans | Old wallet/hour tiers (`half_day` 50 RWF … `monthly` 1500 RWF). The requested FREE/STARTER/GROWTH/PRO plans (5 000/10 000/20 000 RWF) do not exist. No plan quotas or feature restrictions. |
| Invoices/receipts | No invoice or receipt model/endpoint. |
| Referrals | No referral codes, tracking, rewards, or fraud checks. |
| Product catalog | Single image only, no stock count, no unique slug, no public mini-store URL, no product-level WhatsApp order link (seller-level WhatsApp only). |
| Social OAuth | No OAuth start/callback routes. The UI asks the seller to type an account ID manually and cannot store a per-user token; publishing falls back to env credentials. |
| Admin | No UI/API for plans, referrals, AI usage, audit logs, or system health beyond the read-only API status route. |
| Support | Help messages exist but no ticket status UI for merchants and no email notification on admin reply. |
| Analytics | In-app likes/comments/reposts are real; reach, followers and some engagement numbers are **invented from a hash** (see §5). |
| Banner creator | One fixed template/colour/font. No logo upload, promo text, template presets (fashion/restaurant/electronics/beauty/general) or JPG export. |
| Tests | No test script, no tests. |
| Docs | No `.env.example`, no `DEPLOYMENT.md`; README still instructs SQLite and old tiers. |

## 4. Broken / high-risk defects

1. **Paypack webhook crash on SQLite** — `pg_advisory_xact_lock` is
   PostgreSQL-only. Real deposits never credit the wallet.
2. **Analytics data is fabricated** — `src/routes/analytics.js` generates
   followers, reach and engagement from `hashStr(...)`. This violates the
   "never invent analytics" rule and misleads merchants.
3. **No rate limiting** on login, registration, AI, uploads or payment
   endpoints. Brute-force and cost-abuse are trivial.
4. **No security headers** (no HSTS, frame protection, referrer policy,
   permissions policy, nosniff on API responses).
5. **CORS is fully open** (`cors()` with no allow-list).
6. **Session cookie** lacks `sameSite` and is never `secure` in production.
7. **No `trust proxy`**, so secure cookies / rate limits behind Render's proxy
   are unreliable.
8. **`/api/admin/ensure-admin`** creates `admin@publistic.rw / admin123` if no
   admin exists. It is behind admin auth today, but the hard-coded credential
   is still a bad pattern.
9. **Input validation is ad-hoc.** Negative prices, absurd amounts, non-array
   `platforms`, and arbitrary setting values are accepted in several routes.
10. **Banner `data`** is stored/parsed loosely; large JSON bodies are accepted
    (50 MB JSON limit) which is a DoS vector.
11. **Stale role in JWT** — authorization trusts the role embedded at login;
    changing a user's role does not invalidate existing tokens.
12. **No real engagement API ingestion** — even where platform APIs provide
    reach/impressions, nothing fetches them.

## 5. Analytics honesty (important)

`src/routes/analytics.js` currently:

- invents `followers` from a hash of the user ID,
- invents a 14-day `reach` series from followers,
- invents per-platform reach,
- invents top-post reach,
- labels these as if they were measured.

Only `PostLike`, `PostComment`, `PostRepost`, post counts, orders and
connected accounts are real. The fix in this iteration removes every invented
number and returns `null` + an availability flag for metrics that require a
platform API that is not connected.

## 6. Security review summary

Working protections already present:
- bcrypt (cost 12), JWT secret validation, httpOnly cookie.
- Upload MIME allow-list, extension derived from MIME, magic-byte check,
  `nosniff` + restrictive CSP on `/uploads`.
- Paypack HMAC-SHA256 signature verification with timing-safe compare.
- Ownership checks on product/post/media/banner mutations.
- Public settings allow-list (does not leak admin phone or internal keys).
- Password reset responses do not reveal whether an account exists.

Gaps addressed in this iteration:
- rate limiting, security headers, CORS allow-list, cookie hardening,
  `trust proxy`, body-size limits, structured input validation, admin audit
  log, payment idempotency that works on SQLite and PostgreSQL.

Remaining gaps (documented, not silently ignored):
- JWT role freshness (tokens last 7 days).
- No CSRF token; mitigated by `SameSite=Lax` + Bearer header usage, but a
  full CSRF token is recommended before accepting cross-site state changes.
- No automated database backup (must be configured on Render/Postgres).
- Facebook/WhatsApp tokens in `.env` are expired; real publishing requires
  refreshed credentials and platform app review.

## 7. What was prioritised next

1. Remove the payment webhook crash and make idempotency provider-agnostic.
2. Add subscriptions/plans/quotas/invoices and referral system.
3. Make analytics truthful.
4. Harden the server and validate inputs.
5. Expand the AI assistant with quotas.
6. Add product slugs, multi-images, stock and a public mini-store.
7. Add admin management for plans/referrals/AI usage/audit logs.
8. Add tests, `.env.example`, `DEPLOYMENT.md` and update the README.

Platform limitations are reported to the user instead of being faked:
Facebook/Instagram need valid, unexpired page tokens and app permissions;
TikTok needs a per-user OAuth token with video publish scope; WhatsApp
Business is text/media only and is offered as a manual share link.

## 8. Post-audit implementation status

Implemented after the audit:

- Paypack webhook no longer uses PostgreSQL advisory locks; it verifies the raw
  body HMAC, records `PaymentEvent` idempotency, and credits the wallet or
  activates the pending plan only after verification.
- Five monthly plans (FREE/STARTER/GROWTH/PRO/BUSINESS) with quotas, invoices,
  wallet purchases and admin plan editing.
- Referral codes, pending/qualified/reward tracking and admin referral list.
- Support ticket list/create/detail plus admin reply status.
- Truthful analytics: follower/reach/platform-engagement values are `null` with
  an explicit note instead of hash-generated numbers.
- AI endpoints now enforce per-plan quotas and expose `/api/ai/usage`.
- Product slugs, multi-images, stock, quota limits and public `/store/<slug>`
  pages with per-product WhatsApp links.
- Startup backfill for store slugs, referral codes and product slugs.
- Expired trials/plans fall back to FREE instead of pausing sellers; legacy
  daily wallet charges are disabled unless `LEGACY_DAILY_DEDUCTION=true`.
- Admin bootstrap requires `ADMIN_BOOTSTRAP_SECRET`; hardcoded `admin123` was
  removed from documentation. The demo seed generates a random admin password
  unless `ADMIN_PASSWORD` is set.
- Security headers, CORS allow-list, rate limits, secure cookies, health checks,
  `.env.example`, `DEPLOYMENT.md` and updated README.

Still external/blocked:

- Real Facebook/WhatsApp credentials are rejected by the platform (verified at
  startup); TikTok publishing needs a per-user OAuth token.
- `PAYPACK_WEBHOOK_SIGN_KEY` must be configured separately from
  `PAYPACK_SECRET` before webhook verification can succeed.
- Cloudinary is not wired to uploads yet; local disk remains the default.
- Automated tests are still pending.
