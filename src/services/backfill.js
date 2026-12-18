// ============================================
// STARTUP BACKFILL
// Existing rows created before slugs/referrals were introduced still need
// public identifiers. This runs idempotently on every boot and never deletes data.
// ============================================
const prisma = require('../prisma');
const { uniqueSlug, referralCode } = require('../utils/slug');
const { RWANDA_LOCATIONS } = require('../utils/locations');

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

async function clearAreaCentroidCoordinates() {
  let cleared = 0;

  for (const location of RWANDA_LOCATIONS) {
    const latitude = Number(location.lat);
    const longitude = Number(location.lng);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;

    try {
      const result = await prisma.$executeRawUnsafe(
        'UPDATE "User" SET "latitude" = NULL, "longitude" = NULL WHERE ABS("latitude" - ?) < 0.000001 AND ABS("longitude" - ?) < 0.000001',
        latitude,
        longitude
      );
      cleared += Number(result || 0);
    } catch (error) {
      console.error(`[BACKFILL] fake coordinates for ${location.name} failed:`, error.message);
    }
  }

  return cleared;
}

async function runStartupBackfill() {
  const sellers = await ensureSellerIdentifiers();
  const products = await ensureProductSlugs();
  const cleared = await clearAreaCentroidCoordinates();
  if (sellers || products || cleared) {
    console.log(`[BACKFILL] ${sellers} sellers and ${products} products received public identifiers, ${cleared} area-centroid GPS fixes cleared`);
  }
}

module.exports = {
  ensureSellerIdentifiers,
  ensureProductSlugs,
  clearAreaCentroidCoordinates,
  runStartupBackfill
};
