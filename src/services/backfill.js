// ============================================
// STARTUP BACKFILL
// Existing rows created before slugs/referrals were introduced still need
// public identifiers. This runs idempotently on every boot and never deletes data.
// ============================================
const prisma = require('../prisma');
const { uniqueSlug, referralCode } = require('../utils/slug');
const { locationCoordinates } = require('../utils/locations');

async function ensureSellerIdentifiers() {
  const sellers = await prisma.user.findMany({
    where: {
      role: 'SELLER',
      deletedAt: null,
      OR: [{ storeSlug: null }, { referralCode: null }]
    },
    select: { id: true, name: true, businessName: true, storeSlug: true, referralCode: true }
  });

  let updated = 0;
  for (const seller of sellers) {
    const data = {};
    const displayName = seller.businessName || seller.name || 'shop';

    if (!seller.storeSlug) {
      data.storeSlug = await uniqueSlug(prisma, 'user', displayName, 'storeSlug');
    }

    if (!seller.referralCode) {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const code = referralCode(displayName);
        const existing = await prisma.user.findUnique({ where: { referralCode: code }, select: { id: true } });
        if (!existing) {
          data.referralCode = code;
          break;
        }
      }
      if (!data.referralCode) {
        data.referralCode = `PUB${seller.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
      }
    }

    if (Object.keys(data).length === 0) continue;

    try {
      await prisma.user.update({ where: { id: seller.id }, data });
      updated += 1;
    } catch (error) {
      console.error(`[BACKFILL] seller ${seller.id} failed:`, error.message);
    }
  }

  return updated;
}

async function ensureProductSlugs() {
  const products = await prisma.product.findMany({
    where: { slug: null },
    select: { id: true, name: true }
  });

  let updated = 0;
  for (const product of products) {
    try {
      const slug = await uniqueSlug(prisma, 'product', product.name || 'product', 'slug');
      await prisma.product.update({ where: { id: product.id }, data: { slug } });
      updated += 1;
    } catch (error) {
      console.error(`[BACKFILL] product ${product.id} failed:`, error.message);
    }
  }

  return updated;
}

// Older accounts saved their area as free text only. Give them the
// coordinates of that area so the "nearby" filters can measure a distance.
async function ensureUserCoordinates() {
  let updated = 0;

  try {
    const rows = await prisma.$queryRawUnsafe(
      'SELECT "id" AS id, "location" AS location FROM "User" WHERE "location" IS NOT NULL AND "location" != \'\' AND "latitude" IS NULL'
    );

    for (const row of rows) {
      const coords = locationCoordinates(row.location);
      if (!coords) continue;
      try {
        await prisma.$executeRawUnsafe(
          'UPDATE "User" SET "latitude" = ?, "longitude" = ? WHERE "id" = ?',
          coords.latitude,
          coords.longitude,
          row.id
        );
        updated += 1;
      } catch (error) {
        console.error(`[BACKFILL] coordinates for ${row.id} failed:`, error.message);
      }
    }
  } catch (error) {
    console.error('[BACKFILL] coordinate backfill failed:', error.message);
  }

  return updated;
}

async function runStartupBackfill() {
  const sellers = await ensureSellerIdentifiers();
  const products = await ensureProductSlugs();
  const located = await ensureUserCoordinates();
  if (sellers || products || located) {
    console.log(`[BACKFILL] ${sellers} sellers and ${products} products received public identifiers, ${located} users located on the map`);
  }
}

module.exports = {
  ensureSellerIdentifiers,
  ensureProductSlugs,
  ensureUserCoordinates,
  runStartupBackfill
};
