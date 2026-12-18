# 📱 Publistic Business

> AI-powered social media automation platform for Rwandan small businesses

## Overview

Publistic Business ni urubuga rw'ikoranabuhanga rufasha abacuruzi mu Rwanda kohereza kuri social media no kumenyekanisha ibicuruzwa byabo ku mbuga nkoranyambaga (Facebook, Instagram, TikTok, WhatsApp, youtube) mu buryo bw'ikoranabuhanga.

## Account access rules

Job publishers use their Publistic seller/admin account in JobLog. Job seekers
(umukozi) create a JobLog employee account that is limited to JobLog and cannot
reach Publistic. A login is required before any job data is visible or any action
is allowed. See `REQUIREMENTS.md` for the functional and non-functional
requirements.

## Features

- **AI Content Generator** - Generate captions in Kinyarwanda & English
- **Auto-Post to Social Media** - Post to Facebook, Instagram, TikTok, WhatsApp with one click
- **Photo & Video Upload** - Upload and manage your media
- **One-Click Banner Creator** - Create posters with logo, phone, and price
- **Mobile Money Payments** - Top up and withdraw via Paypack (MTN MoMo & Airtel Money)
- **Dashboard** - Easy-to-use dashboard for managing posts, media, and wallet

## Tech Stack

- **Frontend:** HTML, Tailwind CSS, JavaScript
- **Backend:** Node.js, Express.js
- **Database:** SQLite by default (PostgreSQL supported via Prisma; see `DEPLOYMENT.md`)
- **Cloud:** Cloudinary keys supported; local disk is the current default
- **AI:** xAI Grok (primary), Groq, Pollinations free fallback, then a local template fallback
- **Payments:** Paypack cash-in/cash-out (MTN MoMo & Airtel Money) with signed webhooks
- **Plans:** FREE, STARTER 3,000, GROWTH 5,000, PRO 10,000, BUSINESS 20,000 RWF/month

## Setup Instructions (How to Install)

### Prerequisites
- Node.js (v18 or higher) - Download from https://nodejs.org
- Git
- No separate database required for local development (SQLite is used by default)

### Step 1: Clone/Download the project

```bash
cd Desktop
# If you have git:
git clone https://github.com/yourusername/publistic-business.git
# Or just copy the folder manually
cd publistic-business
```

### Step 2: Install dependencies

```bash
npm install
```

### Step 3: Setup Environment Variables

Copy the `.env.example` or edit `.env` file:

```bash
# Edit .env file with your settings
nano .env
```

Copy `.env.example` to `.env`.

**Required settings:**
- `DATABASE_URL` - `file:./dev.db` for SQLite, or a PostgreSQL URL
- `JWT_SECRET` - at least 32 random characters
- `SESSION_SECRET` - at least 32 random characters (optional, falls back to `JWT_SECRET`)
- `APP_URL` - public site origin used for SEO canonical URLs and share links (defaults to `https://DOMAIN-YAWE.com`)

**Optional (for full features):**
- AI: `XAI_API_KEY` (primary, `XAI_MODEL` defaults to `grok-3-mini`), `GROQ_API_KEY` (fallback)
- Paypack: `PAYPACK_API_KEY`, `PAYPACK_SECRET`, `PAYPACK_WEBHOOK_SIGN_KEY`
- `TOKEN_ENCRYPTION_KEY` (encrypts stored social tokens; defaults to `JWT_SECRET`)
- Cloudinary keys (cloud media storage)
- Facebook/Instagram/TikTok keys (auto-posting)
- SMTP keys for account verification (6-digit code + single-use link, email only — no SMS gateway) and password resets

See `DEPLOYMENT.md` for the full production checklist.

### Step 4: Setup Database

```bash
# Create database tables
npx prisma db push

# Generate Prisma client
npx prisma generate

# Seed demo data
node prisma/seed.js
```

### Step 5: Start the Server

```bash
# Development mode (auto-restart)
npm run dev

# OR production mode
npm start
```

### Step 6: Open in Browser

Go to: **http://localhost:3000**

## Demo Login

| Account | Email | Password |
|---------|-------|----------|
| Seller | demo@publistic.rw | demo123 |
| Admin | admin@publistic.rw | Set `ADMIN_PASSWORD` before running the seed, or use the generated password printed once by `node prisma/seed.js` |

In production, create the first admin through `POST /api/admin/bootstrap` using
`ADMIN_BOOTSTRAP_SECRET` instead of running the demo seed.

## Project Structure

```
publistic-business/
├── prisma/
│   ├── schema.prisma     # Database schema
│   └── seed.js           # Demo data seeder
├── src/
│   ├── index.js          # Main server
│   ├── middleware/
│   │   └── auth.js       # Authentication middleware
│   └── routes/
│       ├── auth.js       # Login/Register
│       ├── posts.js      # Posts CRUD
│       ├── media.js      # File uploads
│       ├── social.js     # Social media integration
│       ├── payments.js   # MoMo/Paypack payments
│       ├── ai.js         # AI content generator
│       ├── banners.js    # Poster creator
│       └── dashboard.js  # Dashboard data
├── public/
│   ├── css/style.css     # Custom styles
│   ├── js/
│   │   ├── app.js        # Landing page JS
│   │   └── dashboard.js  # Dashboard JS
│   └── uploads/          # Uploaded files
├── views/
│   ├── index.html        # Landing page
│   ├── login.html        # Login page
│   ├── register.html     # Register page
│   └── dashboard.html    # Main dashboard
├── .env                  # Environment variables
├── package.json          # Dependencies
└── README.md
```

## How to Add Real Features

### 1. AI Content
Set `XAI_API_KEY` for xAI Grok (primary), or `GROQ_API_KEY` as a fallback. The
client lives in `src/services/ai.js` and falls back to the free Pollinations
endpoint, then a local template (`src/services/captionFallback.js`). Set
`AI_LOCAL_FALLBACK=false` to return an error instead of using local templates.
`GET /api/ai/status` reports which providers are configured.

Dedicated endpoints: caption, translation, hashtags, campaign ideas, content
calendar and usage/quota (`/api/ai/usage`).

### 2. Social Media Posting
Facebook, Instagram and TikTok publish through the real Graph/TikTok APIs after
the seller completes OAuth. Register these redirect URIs in each developer
console (or override with `FACEBOOK_REDIRECT_URI` / `TIKTOK_REDIRECT_URI`):

```
https://<your-domain>/api/social/oauth/facebook/callback
https://<your-domain>/api/social/oauth/tiktok/callback
```

Access tokens are stored encrypted (`enc:v1:` AES-256-GCM). Without valid tokens
the API returns a setup-required error and never stores a fake successful post.
WhatsApp is connected manually with the seller's number.

### 3. Payments
Paypack is the only mobile money gateway: it handles MTN MoMo and Airtel Money
cash-in/cash-out. Wallets are credited by the signature-verified
`POST /api/paypack/webhook`, by an atomic wallet-funded checkout, or by admin
credit. Top-ups are initiated with `POST /api/payments/checkout` (or
`POST /api/payments/topup`) and access is granted only after Paypack confirms
the payment. The frontend never credits a wallet directly.

To actually pay: sign in → **Wallet** → choose an amount → **Top Up** → approve
the Paypack prompt on your phone with your own PIN → wait for the confirmation.
The wallet updates automatically; keep the SMS receipt. Each payment response
returns `paymentInstructions` so the UI can show these steps.

Expired paid plans are swept by the `billing-renewal` cron every 5 minutes
(`Africa/Kigali`). Each due period first attempts an atomic wallet deduction;
if the wallet is short, Paypack cash-in is sent to the phone saved on the
account. The provider call uses a stable per-period idempotency key, the webhook
settles the pending ledger inside one transaction, and failed renewals pause the
service with an audit entry.

Admin withdrawals (`POST /api/admin/withdraw`) reserve the Paypack merchant
balance, log the payout before calling Paypack, release the reservation only on
definitive failure, and flag ambiguous timeouts for reconciliation. Verified
cash-ins increase that merchant balance in the same transaction as the wallet
credit.

`PAYPACK_ENV` must match the Mode of the webhook registered in Paypack. An
unverified Paypack account only accepts up to 3 phone numbers listed under
**Approved numbers**; other numbers fail with `number not found for testing
mode`. Verify the account or approve the test number before accepting live
payments. See `DEPLOYMENT.md` for the full checklist.

### 4. Plans and Public Stores
Plans are monthly: FREE, STARTER, GROWTH, PRO, BUSINESS. Every seller gets a
public store at `/store/<store-slug>` with WhatsApp order links per product.

## License

MIT License - Free to use and modify

---

Built with ❤️ for Rwandan Small Businesses
website link : https://DOMAIN-YAWE.com
#   p u b l i s t i c b u s i n e s s  
 