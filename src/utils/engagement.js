// ============================================
// PRODUCT ENGAGEMENT - real views & shares
// The two counters are small append-only tables. They are created lazily so
// the marketplace keeps working on databases created before they were added
// (and so local dev is not blocked when the Prisma CLI cannot run).
// ============================================
const crypto = require('crypto');
const prisma = require('../prisma');

let tablesReady = null;

function ensureEngagementTables() {
  if (tablesReady) return tablesReady;

  tablesReady = (async () => {
    await prisma.$executeRawUnsafe(
      `CREATE TABLE IF NOT EXISTS "ProductView" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "productId" TEXT NOT NULL,
        "userId" TEXT,
        "location" TEXT,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`
    );
    await prisma.$executeRawUnsafe(
      'CREATE INDEX IF NOT EXISTS "ProductView_productId_createdAt_idx" ON "ProductView" ("productId", "createdAt")'
    );
    await prisma.$executeRawUnsafe(
      'CREATE INDEX IF NOT EXISTS "ProductView_location_createdAt_idx" ON "ProductView" ("location", "createdAt")'
    );
    await prisma.$executeRawUnsafe(
      `CREATE TABLE IF NOT EXISTS "ProductShare" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "productId" TEXT NOT NULL,
        "userId" TEXT,
        "channel" TEXT,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`
    );
    await prisma.$executeRawUnsafe(
      'CREATE INDEX IF NOT EXISTS "ProductShare_productId_createdAt_idx" ON "ProductShare" ("productId", "createdAt")'
    );
    return true;
  })().catch((error) => {
    tablesReady = null;
    throw error;
  });

  return tablesReady;
}

function countsToMap(rows) {
  const map = {};
  (rows || []).forEach((row) => { map[row.productId] = Number(row.count || 0); });
  return map;
}

async function countRows(table, productIds) {
  const ids = [...new Set((productIds || []).filter(Boolean))];
  if (!ids.length) return {};
  await ensureEngagementTables();
  const placeholders = ids.map(() => '?').join(',');
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "productId" AS productId, COUNT(*) AS count FROM "${table}"
      WHERE "productId" IN (${placeholders}) GROUP BY "productId"`,
    ...ids
  );
  return countsToMap(rows);
}

async function viewCountsFor(productIds) {
  try {
    return await countRows('ProductView', productIds);
  } catch (error) {
    console.error('[ENGAGEMENT] view counts failed:', error.message);
    return {};
  }
}

async function shareCountsFor(productIds) {
  try {
    return await countRows('ProductShare', productIds);
  } catch (error) {
    console.error('[ENGAGEMENT] share counts failed:', error.message);
    return {};
  }
}

async function recordProductView({ productId, userId, location }) {
  await ensureEngagementTables();
  const id = crypto.randomUUID();
  await prisma.$executeRawUnsafe(
    'INSERT INTO "ProductView" ("id", "productId", "userId", "location", "createdAt") VALUES (?, ?, ?, ?, ?)',
    id,
    productId,
    userId || null,
    location || null,
    new Date().toISOString()
  );
  const rows = await prisma.$queryRawUnsafe(
    'SELECT COUNT(*) AS count FROM "ProductView" WHERE "productId" = ?',
    productId
  );
  return { id, count: rows.length ? Number(rows[0].count) : 0 };
}

async function recordProductShare({ productId, userId, channel }) {
  await ensureEngagementTables();
  const id = crypto.randomUUID();
  await prisma.$executeRawUnsafe(
    'INSERT INTO "ProductShare" ("id", "productId", "userId", "channel", "createdAt") VALUES (?, ?, ?, ?, ?)',
    id,
    productId,
    userId || null,
    channel || null,
    new Date().toISOString()
  );
  const rows = await prisma.$queryRawUnsafe(
    'SELECT COUNT(*) AS count FROM "ProductShare" WHERE "productId" = ?',
    productId
  );
  return { id, count: rows.length ? Number(rows[0].count) : 0 };
}

module.exports = {
  ensureEngagementTables,
  viewCountsFor,
  shareCountsFor,
  recordProductView,
  recordProductShare
};
