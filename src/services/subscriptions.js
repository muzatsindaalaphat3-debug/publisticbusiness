// ============================================
// SUBSCRIPTION SERVICE
// Single place that activates a plan, creates the invoice, keeps the
// legacy subscription fields in sync and qualifies referrals.
// Works with an existing interactive transaction (Paypack webhook) or
// with the global Prisma client.
// ============================================
const prisma = require('../prisma');
const { getPlan, ensureDefaultPlans } = require('./plans');
const { invoiceNumber } = require('../utils/slug');

const DAY_MS = 24 * 60 * 60 * 1000;

function referralRewardFor(amount) {
  const configured = Number(process.env.REFERRAL_REWARD_RWF);
  if (Number.isFinite(configured) && configured >= 0) return configured;
  // Default: 20% of the first paid plan, capped at 2 000 RWF.
  return Math.min(2000, Math.max(0, Math.round(Number(amount || 0) * 0.2)));
}

/**
 * Activate or renew a subscription.
 * @param {{userId:string, planCode:string, pricePaid?:number, transactionId?:string,
 *          source?:string, tx?:any, req?:any}} opts
 */
async function activateSubscription(opts) {
  const db = opts.tx || prisma;
  const plan = await getPlan(opts.planCode, db);
  if (!plan) throw new Error('Unknown plan');

  const now = new Date();
  const existing = await db.subscription.findUnique({ where: { userId: opts.userId } });
  const amount = opts.pricePaid === undefined || opts.pricePaid === null
    ? plan.priceRwf
    : Number(opts.pricePaid);

  // Renewal of the same active plan extends from the current end date.
  let base = now;
  if (
    existing &&
    existing.status === 'active' &&
    existing.planCode === plan.code &&
    existing.endsAt &&
    new Date(existing.endsAt) > now
  ) {
    base = new Date(existing.endsAt);
  }

  const endsAt = new Date(base.getTime() + (plan.intervalDays || 30) * DAY_MS);

  const subscription = await db.subscription.upsert({
    where: { userId: opts.userId },
    update: {
      planCode: plan.code,
      status: 'active',
      startsAt: existing && existing.status === 'active' ? existing.startsAt : now,
      endsAt,
      pricePaid: amount,
      transactionId: opts.transactionId || existing?.transactionId || null
    },
    create: {
      userId: opts.userId,
      planCode: plan.code,
      status: 'active',
      startsAt: now,
      endsAt,
      pricePaid: amount,
      transactionId: opts.transactionId || null
    }
  });

  const invoice = await db.invoice.create({
    data: {
      userId: opts.userId,
      number: invoiceNumber(),
      amount,
      description: `${plan.name} plan - ${plan.intervalDays || 30} days`,
      status: 'paid',
      planCode: plan.code,
      transactionId: opts.transactionId || null
    }
  });

  // Keep the legacy fields used by the existing dashboard in sync.
  await db.user.update({
    where: { id: opts.userId },
    data: {
      subscriptionTier: plan.code.toLowerCase(),
      subscriptionExpiry: endsAt,
      subscribedAt: now,
      freeTrialExpiry: null,
      isPaused: false,
      isActive: true
    }
  });

  if (amount > 0) {
    await qualifyReferral(opts.userId, amount, opts.tx, opts.req).catch((err) => {
      console.error('[REFERRAL] qualification failed:', err.message);
    });
  }

  return { plan, subscription, invoice };
}

async function activateDailySubscription(opts) {
  const db = opts.tx || prisma;

  const now = new Date();
  const days = Math.max(1, Math.floor(Number(opts.days || 0)));
  const pricePaid = Number(opts.pricePaid || 0);
  const dailyRate = Number(opts.dailyRate || 0);
  const existing = await db.subscription.findUnique({ where: { userId: opts.userId } });

  const activeExisting = existing
    && existing.status === 'active'
    && existing.endsAt
    && new Date(existing.endsAt) > now;
  const keepPlan = activeExisting && existing.planCode !== 'DAILY';
  const planCode = keepPlan ? existing.planCode : 'DAILY';
  let plan = await getPlan(planCode, db);
  if (!plan || plan.code !== planCode) {
    await ensureDefaultPlans(db);
    plan = await getPlan(planCode, db);
  }
  // Paid plans keep their tier; extra days stack onto the current end date so
  // a seller never loses time by depositing again.
  const base = activeExisting ? new Date(existing.endsAt) : now;
  const endsAt = new Date(base.getTime() + days * DAY_MS);

  const subscription = await db.subscription.upsert({
    where: { userId: opts.userId },
    update: {
      planCode: plan.code,
      status: 'active',
      startsAt: activeExisting ? existing.startsAt : now,
      endsAt,
      pricePaid,
      transactionId: opts.transactionId || existing?.transactionId || null
    },
    create: {
      userId: opts.userId,
      planCode: plan.code,
      status: 'active',
      startsAt: now,
      endsAt,
      pricePaid,
      transactionId: opts.transactionId || null
    }
  });

  const invoice = await db.invoice.create({
    data: {
      userId: opts.userId,
      number: invoiceNumber(),
      amount: pricePaid,
      description: `Daily access - ${days} day(s) at ${dailyRate} RWF/day`,
      status: 'paid',
      planCode: plan.code,
      transactionId: opts.transactionId || null
    }
  });

  await db.user.update({
    where: { id: opts.userId },
    data: {
      subscriptionTier: plan.code.toLowerCase(),
      subscriptionExpiry: endsAt,
      subscribedAt: now,
      freeTrialExpiry: null,
      dailyDeduction: dailyRate,
      isPaused: false,
      isActive: true
    }
  });

  await db.product.updateMany({
    where: { userId: opts.userId, isAvailable: false },
    data: { isAvailable: true }
  });

  return { provisioned: true, plan: plan.code, subscription, invoice, days, pricePaid };
}

/**
 * A referral becomes "qualified" after the referred merchant pays for a plan.
 * The reward is credited once, to the referrer's wallet, and recorded in the
 * transaction history so it is auditable.
 */
async function qualifyReferral(userId, amount, tx, req) {
  const db = tx || prisma;
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, referredById: true }
  });
  if (!user || !user.referredById) return null;

  const referral = await db.referral.findUnique({ where: { refereeId: user.id } });
  if (!referral || referral.status !== 'pending') return null;

  const rewardAmount = referralRewardFor(amount);

  const updated = await db.referral.update({
    where: { id: referral.id },
    data: {
      status: rewardAmount > 0 ? 'rewarded' : 'qualified',
      qualifiedAt: new Date(),
      rewardedAt: rewardAmount > 0 ? new Date() : null,
      rewardAmount
    }
  });

  if (rewardAmount > 0) {
    await db.user.update({
      where: { id: referral.referrerId },
      data: { walletBalance: { increment: rewardAmount } }
    });
    await db.transaction.create({
      data: {
        userId: referral.referrerId,
        amount: rewardAmount,
        type: 'referral_reward',
        description: `Referral reward for ${user.id}`,
        status: 'completed',
        provider: 'system',
        reference: `REF-${referral.id}`
      }
    });
    await db.notification.create({
      data: {
        userId: referral.referrerId,
        title: 'Referral reward received',
        message: `You earned ${rewardAmount} RWF because a merchant you referred paid for a plan.`,
        type: 'system',
        link: '/dashboard#referrals'
      }
    });
  }

  return updated;
}

async function listInvoices(userId, take = 50) {
  return prisma.invoice.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take
  });
}

/**
 * Buy/renew a plan using the verified wallet balance. The balance guard and
 * the debit happen inside one transaction with activation + invoice.
 */
async function purchaseWithWallet(userId, planCode, req) {
  const plan = await getPlan(planCode);
  if (!plan || plan.code !== String(planCode || '').toUpperCase()) {
    const err = new Error('Unknown plan');
    err.status = 400;
    throw err;
  }
  if (plan.priceRwf <= 0) {
    const err = new Error('The Free plan is active by default and does not need a purchase.');
    err.status = 400;
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    const debited = await tx.user.updateMany({
      where: { id: userId, walletBalance: { gte: plan.priceRwf }, deletedAt: null },
      data: { walletBalance: { decrement: plan.priceRwf } }
    });

    if (debited.count === 0) {
      const err = new Error(`Insufficient balance. Need ${plan.priceRwf} RWF. Please top up your wallet first.`);
      err.status = 400;
      err.code = 'INSUFFICIENT_BALANCE';
      throw err;
    }

    const transaction = await tx.transaction.create({
      data: {
        userId,
        amount: plan.priceRwf,
        type: 'subscription',
        description: `${plan.name} plan - ${plan.intervalDays} days`,
        status: 'completed',
        provider: 'wallet',
        metadata: JSON.stringify({ planCode: plan.code })
      }
    });

    const activation = await activateSubscription({
      userId,
      planCode: plan.code,
      pricePaid: plan.priceRwf,
      transactionId: transaction.id,
      tx,
      req
    });

    return { plan, transaction, ...activation };
  });
}

module.exports = {
  activateSubscription,
  activateDailySubscription,
  qualifyReferral,
  listInvoices,
  referralRewardFor,
  purchaseWithWallet
};
