# Admin Account Credential Change

## Updated Admin Account Details
- **Email**: `publisticbusiness@gmail.com` (changed from `admin@publistic.rw`)
- **Password**: `200800@1` (new, will be hashed by bcrypt)

## Files Modified

### 1. `prisma/seed.js` (line 61, 65)
- Changed `where: { email: 'admin@publistic.rw' }` → `where: { email: 'publisticbusiness@gmail.com' }`
- Changed `email: 'admin@publistic.rw'` → `email: 'publisticbusiness@gmail.com'`

### 2. `.env` (new line added)
- Added: `ADMIN_PASSWORD="200800@1"`

## How It Works
- The `ADMIN_PASSWORD` environment variable is read by `prisma/seed.js` line 58
- If set, it uses the specified password; otherwise generates a random one
- The password is hashed using bcrypt (12 salt rounds) during database seeding
- The admin account will be created/updated when `prisma db push` or `prisma migrate dev` runs

## To Apply Changes
1. Ensure `ADMIN_PASSWORD="200800@1"` is in your `.env` file ✅ (already added)
2. Run database migration: `npx prisma db push --accept-data-loss`
3. Restart the server: `npm run dev`
4. Admin can login with: `publisticbusiness@gmail.com` / `200800@1`

## Note
The previous admin account (`admin@publistic.rw`) will remain in the database unless manually deleted. The seed script uses `upsert` which will update the existing record if the email matches, or create a new one if it doesn't exist.