// ============================================
// MERCHANT BALANCE SERVICE
// Tracks the platform's Paypack merchant balance. Every verified cash-in
// increases it; every accepted cash-out reserves/decrements it. All changes
// are performed with the caller's Prisma transaction so money can never be
// partially synchronized.
// ============================================
const prisma = require('../prisma');

const MERCHANT_BALANCE_KEY = 'PAYPACK_MERCHANT_BALANCE';
const DESCRIPTION = 'Paypack merchant balance available for admin cash-out';

function toAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0;
}

async function getMerchantBalance(db = prisma) {
  const setting = await db.systemSetting.findUnique({ where: { key: MERCHANT_BALANCE_KEY } });
  return toAmount(setting ? setting.value : 0);
}

async function increaseMerchantBalance(db, amount) {
  const value = toAmount(amount);
  if (value <= 0) return getMerchantBalance(db);

  const current = await getMerchantBalance(db);
  const next = Math.round((current + value) * 100) / 100;
  await db.systemSetting.upsert({
    where: { key: MERCHANT_BALANCE_KEY },
    update: { value: String(next), description: DESCRIPTION },
    create: { key: MERCHANT_BALANCE_KEY, value: String(next), description: DESCRIPTION }
  });
  return { previousBalance: current, newBalance: next };
}

async function reserveMerchantBalance(db, amount) {
  const value = toAmount(amount);
  if (value <= 0) {
    const err = new Error('A valid payout amount is required');
    err.code = 'INVALID_AMOUNT';
    err.status = 400;
    throw err;
  }

  const current = await getMerchantBalance(db);
  if (current < value) {
    const err = new Error(`Insufficient Paypack merchant balance. Available: ${current} RWF.`);
    err.code = 'INSUFFICIENT_MERCHANT_BALANCE';
    err.status = 400;
    throw err;
  }

  const next = Math.round((current - value) * 100) / 100;
  await db.systemSetting.upsert({
    where: { key: MERCHANT_BALANCE_KEY },
    update: { value: String(next), description: DESCRIPTION },
    create: { key: MERCHANT_BALANCE_KEY, value: String(next), description: DESCRIPTION }
  });
  return { current, next };
}

async function releaseMerchantBalance(db, amount) {
  return increaseMerchantBalance(db, amount);
}

module.exports = {
  MERCHANT_BALANCE_KEY,
  getMerchantBalance,
  increaseMerchantBalance,
  reserveMerchantBalance,
  releaseMerchantBalance
};
