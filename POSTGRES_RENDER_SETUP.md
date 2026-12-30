# PostgreSQL Render Deployment Setup

This document prepares the Publistic Business project for PostgreSQL deployment on Render.com.

## Changes Made

### 1. Prisma Schema (`prisma/schema.prisma`)
- Changed datasource provider from `sqlite` to `postgresql`
- The `DATABASE_URL` is now read from environment variable

### 2. Environment Configuration (`.env`)
```env
DATABASE_URL="postgresql://postgres:password@localhost:5432/publistic_prod?sslmode=disable"
```
- Replace the placeholder with your actual Render PostgreSQL connection string
- Render will provide the correct connection string when you add a PostgreSQL service

### 3. Render.yaml (`render.yaml`)
- Updated DATABASE_URL to PostgreSQL format
- Removed persistent disk dependency (PostgreSQL is managed by Render)

## Render Dashboard Setup Steps

### Step 1: Add PostgreSQL Service
1. Go to [Render Dashboard](https://render.com)
2. New → PostgreSQL Service
3. Name: `publistic-db` (or any name)
4. Plan: Free (startup) or Starter/Basic
5. Region: Choose closest to your users (e.g., us-east-1)

### Step 2: Configure Environment Variables
In the Render dashboard for your web service, add these env vars:
- `DATABASE_URL` - Will be auto-filled by Render once PostgreSQL service is linked
- `JWT_SECRET` - Generate 32+ character secret
- `SESSION_SECRET` - Optional, falls back to JWT_SECRET
- All other `.env` variables (marked `sync: false` in render.yaml)

### Step 3: Link Services
1. In your Web service settings, go to "Linked Services"
2. Add the PostgreSQL service you created
3. Render will automatically populate `DATABASE_URL`

### Step 4: Run Migrations
After deployment, run Prisma migrations:
```bash
# In Render console or local terminal
npx prisma migrate dev --name init
npx prisma migrate deploy
npx prisma generate
```

## Migration Commands

```bash
# Create initial migration
npx prisma migrate dev --name init

# Deploy migrations
npx prisma migrate deploy

# Generate Prisma Client
npx prisma generate
```

## Database URL Formats

### Render Auto-Injected (recommended)
When you link the PostgreSQL service, Render automatically sets:
```
postgresql://postgres:password@db.internal:5432/render_db_name
```
Use this value directly in your `DATABASE_URL`.

### Custom Connection String
If you need a custom URL:
```
postgresql://username:password@hostname:port/database?sslmode=require
```

## Paypack Webhook Note

The Paypack webhook works with both SQLite and PostgreSQL since the PostgreSQL-only `pg_advisory_xact_lock` was removed. The `PaymentEvent` table provides idempotency on both platforms.

## Uploads and Files

- **SQLite**: Required persistent disk on Render for upload persistence
- **PostgreSQL**: Not needed for database, but Cloudinary still handles media storage
- Uploads go to Cloudinary (configured via `CLOUDINARY_*` env vars)

## Secrets to Set in Render

Mark these as `sync: false` in render.yaml (already configured):
- `PAYPACK_API_KEY`
- `PAYPACK_SECRET`
- `PAYPACK_WEBHOOK_SIGN_KEY`
- `XAI_API_KEY`
- `XAI_MODEL`
- `GROQ_API_KEY`
- `FACEBOOK_APP_ID`
- `FACEBOOK_APP_SECRET`
- `FACEBOOK_REDIRECT_URI`
- `TIKTOK_CLIENT_KEY`
- `TIKTOK_CLIENT_SECRET`
- `TIKTOK_REDIRECT_URI`
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `PUBLIC_BASE_URL`
- `ADMIN_BOOTSTRAP_SECRET`
- `EMAIL_USER`, `EMAIL_PASS` (sensitive email credentials)

## Verification

After setup, verify:
1. `GET /api/health` shows `[OK] Database (Prisma) connected`
2. Admin account can login with `publisticbusiness@gmail.com` / `200800@1`
3. API endpoints function correctly with PostgreSQL backend

## Rollback to SQLite (if needed)

To revert to SQLite:
1. Change `provider` back to `sqlite` in `prisma/schema.prisma`
2. Update `DATABASE_URL` to `file:/data/prod.db`
3. Remove PostgreSQL linked service in Render
4. Add persistent disk `publistic-data` mount at `/data`
5. Run `npx prisma db push`

---
*Setup completed: Prisma schema, .env, and render.yaml updated for PostgreSQL readiness.*