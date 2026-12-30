// ============================================
// AUTOMATED BILLING / RENEWAL SERVICE
// Sweeps expired paid subscriptions, prefers an atomic wallet deduction and
// falls back to a Paypack cash-in from the phone number saved on the account.
// Every attempt is idempotent per billing period and auditable.
// ============================================
const crypto = require('crypto');
const prisma = require('../prisma');
const paypack = require('./paypack');
const { activateSubscription } = require('./subscriptions');
const { isRwandanPhone, normalizeRwandanPhone } = require('../utils/phone');
const { redact } = require('../utils/audit');
const { emitToUser } = require('../socket/hub');

const RENEWAL_PROVIDER = 'billing-renewal';
const MAX_DUE_PER_RUN = 100;
let running = false;

/**
 * Stable idempotency key for one billing period. Paypack limits
 * Idempotency-Key to 32 characters, so a short SHA-256 digest is used.
 */
function renewalReference(subscription, planCode) {
  const seed = [
    subscription.id || subscription.userId,
    subscription.userId,
    planCode,
    subscription.endsAt ? new Date(subscription.endsAt).toISOString() : 'no-end'
  ].join('|');
  return 'RN-' + crypto.createHash('sha256').update(seed).digest('hex').slice(0, 24);
}

function auditData(entry) {
  return JSON.stringify(redact(entry));
}

async function findRenewalEvent(reference) {
  return prisma.paymentEvent.findFirst({
    where: { provider: RENEWAL_PROVIDER, reference }
  });
}

async function findDueRenewals(now = new Date()) {
  return prisma.subscription.findMany({
    where: {
      status: 'active',
      endsAt: { lte: now },
      plan: { isActive: true, priceRwf: { gt: 0 } },
      user: { deletedAt: null, isActive: true }
    },
    include: {
      plan: true,
      user: {
        select: {
          id: true,
          phone: true,
          walletBalance: true,
          isActive: true,
          isPaused: true,
          deletedAt: true
        }
      }
    },
    orderBy: { endsAt: 'asc' },
    take: MAX_DUE_PER_RUN
  });
}

/**
 * Defensive expiry. Another renewal/webhook may have succeeded while this
 * attempt was in flight; the guarded update makes this a no-op in that case.
 */
async function expireAfterFailedRenewal(subscription, user, reason, reference, now = new Date()) {
  return prisma.$transaction(async (tx) => {
    const expired = await tx.subscription.updateMany({
      where: { id: subscription.id, status: 'active', endsAt: { lte: now } },
      data: { status: 'expired' }
    });
    if (expired.count === 0) return { expired: false };

    await tx.user.updateMany({
      where: { id: user.id },
      data: {
        subscriptionTier: 'free',
        subscriptionExpiry: null,
        dailyDeduction: 0,
        isPaused: true,
        isActive: false
      }
    });
    await tx.product.updateMany({ where: { userId: user.id }, data: { isAvailable: false } });

    await tx.auditLog.create({
      data: {
        actorId: null,
        action: 'billing.auto_renew_expired',
        targetType: 'Subscription',
        targetId: subscription.id,
        metadata: auditData({
          userId: user.id,
          planCode: subscription.planCode,
          reference,
          reason,
          at: now.toISOString()
        })
      }
    });

    await tx.notification.create({
      data: {
        userId: user.id,
        title: 'Plan expired',
        message: `Your ${subscription.planCode} plan expired and could not be renewed automatically (${reason}). Top up your wallet or update your mobile money number, then choose a plan again.`,
        type: 'subscription_end',
        link: '/dashboard#wallet'
      }
    });

    return { expired: true };
  });
}

/**
 * Renew from the wallet. Balance guard, debit, ledger, entitlement and audit
 * are committed together; any failure rolls the entire period back.
 */
async function renewWithWallet(subscription, user, plan, now = new Date()) {
  const reference = renewalReference(subscription, plan.code);

  return prisma.$transaction(async (tx) => {
    await tx.paymentEvent.create({
      data: {
        provider: RENEWAL_PROVIDER,
        reference,
        eventType: 'RENEWAL_WALLET',
        amount: plan.priceRwf,
        status: 'pending'
      }
    });

    const debit = await tx.user.updateMany({
      where: { id: user.id, walletBalance: { gte: plan.priceRwf }, deletedAt: null },
      data: { walletBalance: { decrement: plan.priceRwf } }
    });
    if (debit.count === 0) {
      const err = new Error(`Insufficient wallet balance. Need ${plan.priceRwf} RWF.`);
      err.code = 'INSUFFICIENT_BALANCE';
      err.status = 400;
      throw err;
    }

    const transaction = await tx.transaction.create({
      data: {
        userId: user.id,
        amount: plan.priceRwf,
        type: 'subscription',
        description: `${plan.name} plan - automatic wallet renewal`,
        status: 'completed',
        provider: 'wallet_renewal',
        reference,
        metadata: JSON.stringify({
          planCode: plan.code,
          source: 'auto_renew_wallet',
          subscriptionId: subscription.id,
          renewedPeriodEnd: subscription.endsAt ? subscription.endsAt.toISOString() : null
        })
      }
    });

    const activation = await activateSubscription({
      userId: user.id,
      planCode: plan.code,
      pricePaid: plan.priceRwf,
      transactionId: transaction.id,
      source: 'auto_renew_wallet',
      tx
    });

    await tx.paymentEvent.updateMany({
      where: { provider: RENEWAL_PROVIDER, reference },
      data: { status: 'successful' }
    });

    await tx.auditLog.create({
      data: {
        actorId: null,
        action: 'billing.auto_renew_wallet',
        targetType: 'Subscription',
        targetId: subscription.id,
        metadata: auditData({
          userId: user.id,
          planCode: plan.code,
          amount: plan.priceRwf,
          reference,
          endsAt: activation.subscription.endsAt
        })
      }
    });

    await tx.notification.create({
      data: {
        userId: user.id,
        title: 'Plan renewed',
        message: `Your ${plan.name} plan was renewed automatically for ${plan.priceRwf} RWF from your wallet.`,
        type: 'subscription_end',
        link: '/dashboard#wallet'
      }
    });

    return { transaction, activation, reference };
  });
}

/**
 * Paypack fallback. The provider call cannot live inside a DB transaction, so
 * an idempotency reservation is committed first; the webhook later settles
 * the pending ledger row through the canonical completeCashin() path.
 */
async function renewWithPaypack(subscription, user, plan, now = new Date()) {
  const reference = renewalReference(subscription, plan.code);

  if (!isRwandanPhone(user.phone)) {
    await expireAfterFailedRenewal(subscription, user, 'invalid_saved_phone', reference, now);
    return { failed: true, reason: 'invalid_saved_phone' };
  }
  if (!paypack.isConfigured()) {
    await expireAfterFailedRenewal(subscription, user, 'paypack_not_configured', reference, now);
    return { failed: true, reason: 'paypack_not_configured' };
  }

  try {
    await prisma.paymentEvent.create({
      data: {
        provider: RENEWAL_PROVIDER,
        reference,
        eventType: 'RENEWAL_CASHIN',
        amount: plan.priceRwf,
        status: 'pending'
      }
    });
  } catch (err) {
    if (err.code === 'P2002') return { skipped: true, reason: 'already_attempted' };
    throw err;
  }

  let providerResponse;
  try {
    providerResponse = await paypack.cashin({
      number: normalizeRwandanPhone(user.phone),
      amount: plan.priceRwf,
      environment: paypack.PAYPACK_ENV,
      reference
    });
  } catch (err) {
    await prisma.$transaction(async (tx) => {
      await tx.paymentEvent.updateMany({
        where: { provider: RENEWAL_PROVIDER, reference },
        data: { status: 'failed' }
      });
      await tx.auditLog.create({
        data: {
          actorId: null,
          action: 'billing.auto_renew_cashin_failed',
          targetType: 'Subscription',
          targetId: subscription.id,
          metadata: auditData({
            userId: user.id,
            planCode: plan.code,
            amount: plan.priceRwf,
            reference,
            error: err.code || err.message
          })
        }
      });
    });
    const expired = await expireAfterFailedRenewal(subscription, user, err.code || err.message, reference, now);
    emitToUser(user.id, 'subscription:changed', {
      plan: plan.code,
      status: 'expired',
      paused: expired.expired,
      at: now.toISOString()
    });
    return { failed: true, reason: err.code || err.message };
  }

  const providerReference = providerResponse?.reference || providerResponse?.ref || reference;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.transaction.create({
        data: {
          userId: user.id,
          amount: plan.priceRwf,
          type: 'subscription',
          description: `${plan.name} plan - automatic Paypack renewal awaiting confirmation`,
          status: 'pending',
          provider: 'paypack',
          reference: providerReference,
          metadata: JSON.stringify({
            planCode: plan.code,
            source: 'auto_renew_cashin',
            renewalReference: reference,
            subscriptionId: subscription.id,
            phone: normalizeRwandanPhone(user.phone)
          })
        }
      });

      await tx.paymentEvent.updateMany({
        where: { provider: RENEWAL_PROVIDER, reference },
        data: { status: 'awaiting_webhook' }
      });

      await tx.auditLog.create({
        data: {
          actorId: null,
          action: 'billing.auto_renew_cashin_initiated',
          targetType: 'Subscription',
          targetId: subscription.id,
          metadata: auditData({
            userId: user.id,
            planCode: plan.code,
            amount: plan.priceRwf,
            reference,
            providerReference,
            phone: normalizeRwandanPhone(user.phone)
          })
        }
      });

      await tx.notification.create({
        data: {
          userId: user.id,
          title: 'Confirm your renewal',
          message: `Approve the ${plan.priceRwf} RWF Paypack request on ${normalizeRwandanPhone(user.phone)} to renew your ${plan.name} plan.`,
          type: 'subscription_end',
          link: '/dashboard#wallet'
        }
      });
    });
  } catch (err) {
    console.error('[BILLING] CRITICAL: cash-in accepted but renewal ledger write failed', {
      reference,
      providerReference,
      userId: user.id,
      error: err.message
    });
  }

  return { pending: true, reference: providerReference };
}

/**
 * One sweep. Safe to call from both the five-minute cron and the midnight
 * maintenance job; the in-memory guard prevents overlapping local runs.
 */
async function processDueRenewals(now = new Date()) {
  if (running) return { skipped: true, reason: 'overlap' };
  running = true;

  const stats = { due: 0, wallet: 0, cashin: 0, skipped: 0, failed: 0 };
  try {
    const due = await findDueRenewals(now);
    stats.due = due.length;

    for (const subscription of due) {
      const plan = subscription.plan;
      const user = subscription.user;
      if (!plan || !user) {
        stats.skipped += 1;
        continue;
      }

      const reference = renewalReference(subscription, plan.code);
      if (await findRenewalEvent(reference)) {
        stats.skipped += 1;
        continue;
      }

      try {
        const result = await renewWithWallet(subscription, user, plan, now);
        stats.wallet += 1;
        emitToUser(user.id, 'subscription:changed', {
          plan: plan.code,
          status: 'active',
          endsAt: result.activation.subscription.endsAt,
          source: 'auto_renew_wallet',
          at: now.toISOString()
        });
        emitToUser(user.id, 'wallet:changed', {
          reason: 'auto_renew_wallet',
          amount: plan.priceRwf,
          at: now.toISOString()
        });
      } catch (err) {
        if (err.code === 'P2002') {
          stats.skipped += 1;
          continue;
        }
        if (err.code !== 'INSUFFICIENT_BALANCE') {
          console.error('[BILLING] Wallet renewal failed:', {
            subscriptionId: subscription.id,
            userId: user.id,
            error: err.message
          });
          stats.failed += 1;
          continue;
        }

        const fallback = await renewWithPaypack(subscription, user, plan, now);
        if (fallback.pending) stats.cashin += 1;
        else if (fallback.skipped) stats.skipped += 1;
        else stats.failed += 1;
      }
    }
  } catch (error) {
    console.error('[BILLING] renewal sweep failed:', error.message);
    stats.failed += 1;
  } finally {
    running = false;
  }
  return stats;
}

function startBillingRenewalCron() {
  const cron = require('node-cron');
  const task = cron.schedule('*/5 * * * *', () => {
    processDueRenewals().catch((err) => {
      console.error('[BILLING] cron error:', err.message);
    });
  }, { name: 'billing-renewal', timezone: 'Africa/Kigali' });
  console.log('[BILLING] Automatic renewal cron scheduled (every 5 minutes, Africa/Kigali)');
  return task;
}

module.exports = {
  RENEWAL_PROVIDER,
  renewalReference,
  findDueRenewals,
  renewWithWallet,
  renewWithPaypack,
  expireAfterFailedRenewal,
  processDueRenewals,
  startBillingRenewalCron
};
