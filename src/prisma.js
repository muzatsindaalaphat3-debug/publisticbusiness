// ============================================
// SHARED PRISMA CLIENT (singleton)
// One client / one connection pool for the whole
// process. Using a fresh PrismaClient in every
// route/module exhausts Neon's pooled connections
// (P1001 / P2024 timeouts) and is a slow-wake
// bottleneck. Everything imports this instance.
// ============================================
const { PrismaClient } = require('@prisma/client');
const { emitToUser } = require('./socket/hub');

const prisma = new PrismaClient();

// SQLite has no native array / JSON column types. The schema stores these
// fields as TEXT, so transparently serialize them on write and parse them on
// read. This keeps the rest of the app working with real arrays / objects
// (the frontend expects e.g. post.platforms to be an array), regardless of
// which database provider is configured.
const JSON_FIELDS = {
  Post: ['platforms'],
  ScheduledPost: ['platforms'],
  Banner: ['data'],
  Product: ['images'],
  SubscriptionPlan: ['features', 'quotas']
};

function serializeFields(model, data) {
  const fields = JSON_FIELDS[model];
  if (!fields || !data || typeof data !== 'object') return;

  for (const field of fields) {
    if (data[field] === undefined) continue;
    const value = data[field];

    // Prisma update wrappers such as { set: [...] }
    if (value && typeof value === 'object' && !Array.isArray(value) && 'set' in value) {
      data[field] = {
        set: typeof value.set === 'string' ? value.set : JSON.stringify(value.set)
      };
      continue;
    }

    data[field] = typeof value === 'string' ? value : JSON.stringify(value);
  }
}

function deserializeFields(model, result) {
  const fields = JSON_FIELDS[model];
  if (!fields || !result || typeof result !== 'object') return result;

  for (const field of fields) {
    if (typeof result[field] !== 'string') continue;
    try {
      result[field] = JSON.parse(result[field]);
    } catch (err) {
      // Leave malformed legacy values untouched instead of crashing.
    }
  }

  return result;
}

prisma.$use(async (params, next) => {
  const fields = params.model && JSON_FIELDS[params.model];

  if (fields && params.args && params.args.data) {
    const rows = Array.isArray(params.args.data) ? params.args.data : [params.args.data];
    rows.forEach((row) => serializeFields(params.model, row));
  }
  if (fields && params.args && params.args.create) {
    serializeFields(params.model, params.args.create);
  }
  if (fields && params.args && params.args.update) {
    serializeFields(params.model, params.args.update);
  }

  const result = await next(params);

  // Real-time notifications: whenever a notification row is created, push it to
  // that user's live socket room so the bell updates instantly (no polling lag).
  if (params.model === 'Notification' && params.action === 'create' && result && result.userId) {
    emitToUser(result.userId, 'notification:new', result);
  }

  if (fields) {
    if (Array.isArray(result)) {
      return result.map((row) => deserializeFields(params.model, row));
    }
    if (result && typeof result === 'object') {
      return deserializeFields(params.model, result);
    }
  }

  return result;
});

// The marketplace social features (product comments, seller follows, order
// intent) are newer than some already-generated Prisma clients in this repo.
// Ensure their tables/columns exist so routes work even when `prisma generate`
// cannot run in the current environment. SQL matches prisma/schema.prisma, so
// a future `prisma db push` remains safe.
async function ensureMarketplaceSchema() {
  const statements = [
    `CREATE TABLE IF NOT EXISTS "ProductComment" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "productId" TEXT NOT NULL,
      "text" TEXT NOT NULL,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ProductComment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "ProductComment_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE
    )`,
    'CREATE INDEX IF NOT EXISTS "ProductComment_productId_createdAt_idx" ON "ProductComment"("productId", "createdAt")',
    `CREATE TABLE IF NOT EXISTS "SellerFollow" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "followerId" TEXT NOT NULL,
      "sellerId" TEXT NOT NULL,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "SellerFollow_followerId_fkey" FOREIGN KEY ("followerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "SellerFollow_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
    )`,
    'CREATE UNIQUE INDEX IF NOT EXISTS "SellerFollow_followerId_sellerId_key" ON "SellerFollow"("followerId", "sellerId")',
    'CREATE INDEX IF NOT EXISTS "SellerFollow_sellerId_createdAt_idx" ON "SellerFollow"("sellerId", "createdAt")'
  ];

  for (const sql of statements) {
    await prisma.$executeRawUnsafe(sql);
  }

  const orderColumns = await prisma.$queryRawUnsafe('PRAGMA table_info("Order")');
  const names = orderColumns.map((column) => column.name);
  if (!names.includes('intent')) {
    await prisma.$executeRawUnsafe('ALTER TABLE "Order" ADD COLUMN "intent" TEXT NOT NULL DEFAULT \'apply\'');
  }
  if (!names.includes('quantity')) {
    await prisma.$executeRawUnsafe('ALTER TABLE "Order" ADD COLUMN "quantity" INTEGER');
  }

  // GPS coordinates power the real "nearby" filters. The columns are added at
  // runtime as well so the marketplace works even when `prisma generate` cannot
  // run in the current environment.
  const userColumns = await prisma.$queryRawUnsafe('PRAGMA table_info("User")');
  const userColumnNames = userColumns.map((column) => column.name);
  if (!userColumnNames.includes('latitude')) {
    await prisma.$executeRawUnsafe('ALTER TABLE "User" ADD COLUMN "latitude" REAL');
  }
  if (!userColumnNames.includes('longitude')) {
    await prisma.$executeRawUnsafe('ALTER TABLE "User" ADD COLUMN "longitude" REAL');
  }
}

prisma.ensureMarketplaceSchema = ensureMarketplaceSchema;

module.exports = prisma;
