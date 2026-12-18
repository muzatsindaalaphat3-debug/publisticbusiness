// ============================================
// DAILY SUBSCRIPTION MAINTENANCE
// The monthly plan model replaced per-day wallet charges. This cron now:
//   1. marks expired paid subscriptions as expired
//   2. moves expired trials/legacy plans to the FREE plan instead of pausing
//   3. tracks continuous active days (no money is created)
// Legacy daily charges only run when LEGACY_DAILY_DEDUCTION=true is set.
// ============================================
const prisma = require('../prisma');

const LEGACY_DAILY_DEDUCTION = String(process.env.LEGACY_DAILY_DEDUCTION || 'false').toLowerCase() === 'true';

async function getDailyRate({ fallback = 200 } = {}) {
  const setting = await prisma.systemSetting.findUnique({ where: { key: 'DAILY_SUBSCRIPTION_RATE' } });
  const value = parseInt(setting ? setting.value : fallback, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * How many full subscription days a deposit buys at the configured rate.
 * A partial day is not granted, so the remainder can stay in the wallet.
 */
function daysCoveredByAmount(amount, dailyRate) {
  const value = Number(amount);
  const rate = Number(dailyRate);
  if (!Number.isFinite(value) || !Number.isFinite(rate) || value <= 0 || rate <= 0) return 0;
  return Math.floor(value / rate);
}

async function notifySubscriptionEnded(userId) {
  try {
    await prisma.notification.create({
      data: {
        userId,
        title: 'Subscription ended',
        message: 'Your paid access has ended. Top up again or choose a plan to continue selling.',
        type: 'system',
        link: '/dashboard#wallet'
      }
    });
  } catch (err) {
    console.error(`[DailyDeduction] notification failed for ${userId}:`, err.message);
  }
}

async function pauseSeller(userId) {
  await prisma.user.update({
    where: { id: userId },
    data: { isPaused: true, isActive: false }
  });

  await prisma.product.updateMany({
    where: { userId },
    data: { isAvailable: false }
  });

  console.log(`Seller ${userId} paused by admin/system`);
}

async function activateSeller(userId) {
  await prisma.user.update({
    where: { id: userId },
    data: { isPaused: false, isActive: true, dailyDeduction: 0 }
  });

  await prisma.product.updateMany({
    where: { userId },
    data: { isAvailable: true }
  });

  console.log(`Seller ${userId} active on the FREE plan`);
}

async function expireSubscriptionRecords(now) {
  const result = await prisma.subscription.updateMany({
    where: { status: 'active', endsAt: { lt: now } },
    data: { status: 'expired' }
  });
  return result.count;
}

// Users whose paid plan or legacy subscription ended go back to FREE, not paused.
async function fallbackExpiredPaidPlans(now) {
  const sellers = await prisma.user.findMany({
    where: {
      role: 'SELLER',
      deletedAt: null,
      subscriptionExpiry: { not: null, lt: now },
      OR: [
        { freeTrialExpiry: null },
        { freeTrialExpiry: { lt: now } }
      ]
    },
    select: { id: true, subscriptionTier: true, planSubscription: { select: { status: true, endsAt: true } } }
  });

  let moved = 0;
  for (const seller of sellers) {
    const stillPaid = seller.planSubscription
      && seller.planSubscription.status === 'active'
      && seller.planSubscription.endsAt
      && new Date(seller.planSubscription.endsAt) > now;
    if (stillPaid) continue;

    if (seller.subscriptionTier && seller.subscriptionTier !== 'free') {
      await notifySubscriptionEnded(seller.id);
    }

    await prisma.user.update({
      where: { id: seller.id },
      data: {
        subscriptionTier: 'free',
        subscriptionExpiry: null,
        dailyDeduction: 0
      }
    });

    if (await prisma.user.findUnique({ where: { id: seller.id }, select: { isPaused: true } }).then((u) => u?.isPaused)) {
      await activateSeller(seller.id);
    }
    moved += 1;
  }
  return moved;
}

async function expireFreeTrials(now = new Date()) {
  const sellers = await prisma.user.findMany({
    where: {
      role: 'SELLER',
      deletedAt: null,
      freeTrialExpiry: { not: null, lt: now },
      subscriptionTier: { not: 'free' },
      OR: [
        { subscriptionExpiry: null },
        { subscriptionExpiry: { lt: now } }
      ]
    },
    select: { id: true, isPaused: true, subscriptionTier: true, planSubscription: { select: { status: true, endsAt: true } } }
  });

  let moved = 0;
  for (const seller of sellers) {
    const stillPaid = seller.planSubscription
      && seller.planSubscription.status === 'active'
      && seller.planSubscription.endsAt
      && new Date(seller.planSubscription.endsAt) > now;
    if (stillPaid) continue;

    if (seller.subscriptionTier && seller.subscriptionTier !== 'free') {
      await notifySubscriptionEnded(seller.id);
    }

    await prisma.user.update({
      where: { id: seller.id },
      data: {
        subscriptionTier: 'free',
        dailyDeduction: 0
      }
    });
    if (seller.isPaused) await activateSeller(seller.id);
    moved += 1;
  }
  return moved;
}

async function enforceSubscriptionExpiry() {
  const now = new Date();
  await expireSubscriptionRecords(now);
  return fallbackExpiredPaidPlans(now);
}

async function trackContinuousActivity() {
  const sellers = await prisma.user.findMany({
    where: { role: 'SELLER', isActive: true, isPaused: false, deletedAt: null }
  });

  let activeTracked = 0;
  for (const seller of sellers) {
    const newDays = (seller.continuousActiveDays || 0) + 1;
    await prisma.user.update({
      where: { id: seller.id },
      data: { continuousActiveDays: newDays >= 30 ? 0 : newDays }
    });
    activeTracked += 1;
  }
  return activeTracked;
}

async function runLegacyDailyCharges() {
  if (!LEGACY_DAILY_DEDUCTION) return 0;
  const now = new Date();
  const activeSellers = await prisma.user.findMany({
    where: {
      role: 'SELLER',
      isActive: true,
      isPaused: false,
      deletedAt: null,
      subscriptionTier: null,
      OR: [
        { freeTrialExpiry: null },
        { freeTrialExpiry: { lt: now } }
      ]
    }
  });

  const dailyRate = await getDailyRate();
  if (dailyRate <= 0) return 0;

  const today = now.toISOString().slice(0, 10);
  let charged = 0;
  for (const seller of activeSellers) {
    try {
      // The per-day marker, guarded balance debit and ledger write commit
      // together: a retry or a second cron run cannot charge the same day
      // twice, and a failed ledger insert cannot leave an unrecorded debit.
      await prisma.$transaction(async (tx) => {
        await tx.paymentEvent.create({
          data: {
            provider: 'daily-deduction',
            reference: `${seller.id}-${today}`,
            eventType: 'DAILY_DEDUCTION',
            amount: dailyRate,
            status: 'completed'
          }
        });

        const debited = await tx.user.updateMany({
          where: { id: seller.id, walletBalance: { gte: dailyRate }, deletedAt: null },
          data: { walletBalance: { decrement: dailyRate } }
        });
        if (debited.count === 0) {
          const err = new Error('Insufficient balance for legacy daily charge');
          err.code = 'INSUFFICIENT_BALANCE';
          throw err;
        }

        await tx.transaction.create({
          data: {
            userId: seller.id,
            amount: dailyRate,
            type: 'deduction',
            description: `Legacy daily subscription charge - ${dailyRate} RWF`,
            status: 'completed',
            provider: 'system',
            reference: `daily-deduction-${today}`
          }
        });
      });
      charged += 1;
    } catch (err) {
      if (err.code === 'P2002' || err.code === 'INSUFFICIENT_BALANCE') continue;
      console.error(`[DailyDeduction] Failed for seller ${seller.id}:`, err.message);
    }
  }
  return charged;
}

async function runDailyDeduction() {
  console.log('--- Starting daily subscription maintenance ---');
  const now = new Date();
  try {
    // Give due paid plans their automatic renewal chance before any expiry
    // sweep flips them to expired/FREE.
    const { processDueRenewals } = require('./billingRenewal');
    const renewed = await processDueRenewals(now);
    console.log(`Automatic renewals: ${renewed.wallet || 0} wallet, ${renewed.cashin || 0} Paypack pending`);

    const expiredRecords = await expireSubscriptionRecords(now);
    console.log(`${expiredRecords} subscription records marked expired`);

    const fallback = await fallbackExpiredPaidPlans(now);
    console.log(`${fallback} sellers moved to the FREE plan`);

    const trialFallback = await expireFreeTrials(now);
    console.log(`${trialFallback} expired trials moved to the FREE plan`);

    const charged = await runLegacyDailyCharges();
    if (LEGACY_DAILY_DEDUCTION) console.log(`${charged} legacy sellers charged`);

    const tracked = await trackContinuousActivity();
    console.log(`Tracked continuous activity for ${tracked} sellers`);
    console.log('--- Daily subscription maintenance complete ---');
  } catch (error) {
    console.error('Daily subscription maintenance error:', error);
  }
}

function startDailyCron() {
  const cron = require('node-cron');
  cron.schedule('0 0 * * *', () => {
    runDailyDeduction();
  }, { timezone: 'Africa/Kigali' });
  console.log('Daily subscription maintenance cron scheduled (midnight Africa/Kigali)');
}

module.exports = {
  getDailyRate,
  daysCoveredByAmount,
  pauseSeller,
  activateSeller,
  runDailyDeduction,
  startDailyCron,
  enforceSubscriptionExpiry,
  expireFreeTrials,
  trackContinuousActivity,
  LEGACY_DAILY_DEDUCTION,
  SUBSCRIPTION_TIERS: {
    half_day: { price: 50, hours: 12 },
    full_day: { price: 100, hours: 24 },
    weekly: { price: 500, hours: 168 },
    monthly: { price: 1500, hours: 720 }
  }
};
