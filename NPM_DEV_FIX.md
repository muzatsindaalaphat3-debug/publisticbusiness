# Fix for npm run dev SQLite "unsupported file format" Error

## Problem
Running `npm run dev` resulted in repeated SQLite errors:
```
[SCHEMA] Failed to ensure marketplace tables: 
Invalid prisma.$executeRawUnsafe() invocation:
Raw query failed. Code: `1`. Message: `unsupported file format`
```

This occurred across multiple modules (plans, backfill, auth, auto-post) and prevented the database from initializing.

## Root Cause
The `DATABASE_URL` in `.env` was set to `file:./dev.db` (relative path). Prisma's SQLite connector has compatibility issues with relative paths in the `file:` protocol format, causing the "unsupported file format" error when trying to describe/read the database.

## Solution
Changed the DATABASE_URL in `.env` from:
```
DATABASE_URL="file:./dev.db"
```
to:
```
DATABASE_URL="file:C:/Users/hp/OneDrive/Desktop/publistic-business/dev.db"
```

The absolute path resolves the SQLite format detection issue, allowing Prisma to properly create and access the database file.

## Verification
After the fix, `npm run dev` outputs:
- `[SCHEMA] Marketplace social tables ready`
- `[PLANS] Default subscription plans ready`
- Daily subscription maintenance cron scheduled
- Billing automatic renewal cron scheduled
- Auto-poster running (checks every minute)
- `[START] Publistic Business server running on port 3000`
- `[DB] Prisma database connection configured via DATABASE_URL`

No code modifications were required beyond the .env configuration change.