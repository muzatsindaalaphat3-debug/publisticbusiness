// ============================================
// SLUG / CODE GENERATION
// ============================================

const crypto = require('crypto');

function slugify(value, fallback = 'shop') {
  const base = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || fallback;
}

function randomSuffix(length = 4) {
  return crypto.randomBytes(8).toString('base64url').replace(/[^a-z0-9]/gi, '').slice(0, length).toLowerCase();
}

/**
 * Generate a slug that is not already used by `model`.
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {'user'|'product'} model
 * @param {string} value
 * @param {string} field
 */
async function uniqueSlug(prisma, model, value, field) {
  const base = slugify(value);
  let candidate = base;

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const existing = await prisma[model].findUnique({ where: { [field]: candidate }, select: { id: true } });
    if (!existing) return candidate;
    candidate = `${base}-${randomSuffix(attempt < 8 ? 4 : 6)}`;
  }

  return `${base}-${Date.now().toString(36)}`;
}

function referralCode(name) {
  const prefix = slugify(name, 'PUB').replace(/-/g, '').slice(0, 6).toUpperCase() || 'PUB';
  return `${prefix}${randomSuffix(5).toUpperCase()}`;
}

function invoiceNumber() {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `INV-${date}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

module.exports = {
  slugify,
  uniqueSlug,
  referralCode,
  invoiceNumber
};
