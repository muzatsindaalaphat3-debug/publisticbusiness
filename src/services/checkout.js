// ============================================
// CHECKOUT SERVICE
// Shared, idempotent provisioning logic used by both the wallet
// (deposit) checkout and the Paypack cash-in webhook.
// ============================================
const prisma = require('../prisma');
const { activateSubscription, activateDailySubscription } = require('./subscriptions');
const { getPlan } = require('./plans');
const { daysCoveredByAmount, getDailyRate } = require('./dailyDeduction');
const { increaseMerchantBalance } = require('./merchantBalance');
const { emitToUser } = require('../socket/hub');

function safeMetadata(value) {
  try {
    return JSON.stringify(value || {});
  } catch (err) {
    return '{}';
  }
}

function parseMetadata(value) {
  try {
    return JSON.parse(value || '{}');
  } catch (err) {
    return {};
  }
}

/**
 * Grant what the payment bought. Runs INSIDE prisma.$transaction so a
 * failure in plan activation rolls the wallet/transaction write back.
 */
async function provisionService(tx, options) {
  if (options.dailyDeposit) {
    const amount = Number(options.amount || 0);
    const configuredRate = Math.round(Number(options.dailyDeposit.dailyRate || 0));
    const dailyRate = configuredRate > 0 ? configuredRate : await getDailyRate();
    const days = daysCoveredByAmount(amount, dailyRate);
    if (days < 1) {
      const err = new Error(`Deposit must cover at least one day at ${dailyRate} RWF/day`);
      err.code = 'MIN_DAILY_DEPOSIT';
      err.status = 400;
      throw err;
    }

    // The verified cash-in was already credited in full. Charge only the
    // whole days purchased so any partial-day remainder stays in the wallet.
    const charged = days * dailyRate;
    const debit = await tx.user.updateMany({
      where: { id: options.userId, walletBalance: { gte: charged }, deletedAt: null },
      data: { walletBalance: { decrement: charged } }
    });
    if (debit.count === 0) {
      const err = new Error('Insufficient balance for the daily subscription');
      err.code = 'INSUFFICIENT_BALANCE';
      err.status = 400;
      throw err;
    }

    const chargeData = {
      amount: charged,
      type: 'subscription',
      description: `Daily access - ${days} day(s) at ${dailyRate} RWF/day`,
      status: 'completed',
      metadata: safeMetadata({ source: 'daily_deposit', planCode: 'DAILY', days, dailyRate })
    };
    // Reuse the deposit transaction when available so the ledger shows one
    // subscription charge instead of a deposit plus a duplicate charge.
    const chargeTransaction = options.transactionId
      ? await tx.transaction.update({ where: { id: options.transactionId }, data: chargeData })
      : await tx.transaction.create({
          data: {
            userId: options.userId,
            provider: 'wallet',
            reference: `daily-${Date.now()}`,
            ...chargeData
          }
        });

    const activation = await activateDailySubscription({
      userId: options.userId,
      days,
      pricePaid: charged,
      dailyRate,
      transactionId: options.transactionId || chargeTransaction.id,
      tx
    });

    return {
      provisioned: true,
      plan: activation.plan,
      subscription: activation.subscription,
      invoice: activation.invoice,
      days,
      dailyRate,
      charged,
      remainder: amount - charged
    };
  }

  const planCode = String(options.planCode || '').trim().toUpperCase();
  if (!planCode) return { provisioned: false, reason: 'wallet_topup_only' };

  const plan = await getPlan(planCode);
  if (!plan || plan.code !== planCode) {
    const err = new Error('Unknown plan in checkout metadata: ' + planCode);
    err.code = 'INVALID_PLAN';
    err.status = 400;
    throw err;
  }
  if (plan.priceRwf > 0 && Number(options.amount || 0) < plan.priceRwf) {
    const err = new Error('Payment amount is below the price of ' + plan.name);
    err.code = 'INSUFFICIENT_PAYMENT';
    err.status = 400;
    throw err;
  }

  const activation = await activateSubscription({
    userId: options.userId,
    planCode,
    pricePaid: Number(options.amount || 0),
    transactionId: options.transactionId,
    tx
  });
  return { provisioned: true, plan: activation.plan.code, subscription: activation.subscription };
}

/**
 * Wallet-funded checkout. The balance check, debit, ledger write and
 * entitlement activation all happen in one interactive transaction.
 */
async function checkoutFromWallet(input) {
  const amount = Number(input.amount);
  const planCode = String(input.planCode || '').trim().toUpperCase();

  const result = await prisma.$transaction(async (tx) => {
    // updateMany is atomic: it only succeeds when the balance is still enough.
    const debit = await tx.user.updateMany({
      where: { id: input.userId, walletBalance: { gte: amount }, deletedAt: null },
      data: { walletBalance: { decrement: amount } }
    });
    if (debit.count === 0) {
      const err = new Error('Insufficient wallet balance');
      err.code = 'INSUFFICIENT_BALANCE';
      err.status = 400;
      throw err;
    }

    const transaction = await tx.transaction.create({
      data: {
        userId: input.userId,
        amount,
        type: 'deposit',
        description: input.description || 'Wallet-funded checkout',
        status: 'successful',
        provider: 'wallet',
        reference: input.reference,
        metadata: safeMetadata({
          paymentMethod: 'deposit',
          planCode: planCode || null,
          service: input.service || null,
          source: 'checkout'
        })
      }
    });

    const provisioning = await provisionService(tx, {
      userId: input.userId,
      planCode,
      amount,
      transactionId: transaction.id
    });

    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { walletBalance: true }
    });

    return { transaction, provisioning, walletBalance: user ? user.walletBalance : 0 };
  });

  emitToUser(input.userId, 'wallet:changed', {
    reason: 'checkout_deposit',
    amount,
    balance: result.walletBalance,
    at: new Date().toISOString()
  });
  if (result.provisioning.provisioned) {
    emitToUser(input.userId, 'subscription:changed', {
      plan: result.provisioning.plan,
      at: new Date().toISOString()
    });
  }
  return result;
}

/**
 * Record the pending cash-in after Paypack accepts the request. Retries the
 * short DB write so a transient database error cannot orphan a real payment.
 */
async function recordPendingCashin(input) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        // Fast payments can confirm before this write lands. Reuse the
        // already-settled row instead of leaving a stale pending duplicate.
        const settled = await tx.transaction.findFirst({
          where: {
            provider: 'paypack',
            reference: input.reference,
            status: { in: ['successful', 'completed'] }
          },
          orderBy: { createdAt: 'desc' }
        });
        if (settled) return settled;

        return tx.transaction.create({
          data: {
            userId: input.userId,
            amount: input.amount,
            type: 'deposit',
            description: input.description || 'Paypack cash-in checkout',
            status: 'pending',
            provider: 'paypack',
            reference: input.reference,
            metadata: safeMetadata(input.metadata || { paymentMethod: 'momo' })
          }
        });
      });
    } catch (err) {
      lastError = err;
      if (err.code !== 'P2034' && err.code !== 'P1008') break;
      await new Promise((resolve) => setTimeout(resolve, 75 * (attempt + 1)));
    }
  }
  throw lastError;
}

/**
 * Complete a verified Paypack cash-in once. The unique PaymentEvent row is
 * the idempotency guard; a duplicate webhook becomes a harmless no-op.
 */
async function completeCashin(input) {
  const reference = input.reference;
  if (!reference) return { duplicate: false, transaction: null, reason: 'no_reference' };

  return prisma.$transaction(async (tx) => {
    await tx.paymentEvent.create({
      data: {
        provider: 'paypack',
        reference,
        eventType: 'CASHIN',
        amount: input.amount,
        status: 'successful'
      }
    });

    const pending = await tx.transaction.findFirst({
      where: { provider: 'paypack', reference },
      orderBy: { createdAt: 'desc' }
    });

    let transaction;
    if (pending) {
      transaction = await tx.transaction.update({
        where: { id: pending.id },
        data: { status: 'successful', description: input.description || pending.description }
      });
    } else {
      transaction = await tx.transaction.create({
        data: {
          userId: input.userId,
          amount: input.amount,
          type: 'deposit',
          description: input.description || 'Paypack cash-in confirmed',
          status: 'successful',
          provider: 'paypack',
          reference,
          metadata: safeMetadata({ paymentMethod: 'momo', recoveredFromWebhook: true })
        }
      });
    }

    const metadata = parseMetadata(pending ? pending.metadata : null);

    // Credit the wallet only once, tracked by a unique reference.
    const credit = await tx.user.updateMany({
      where: { id: input.userId, deletedAt: null },
      data: { walletBalance: { increment: input.amount } }
    });
    if (credit.count === 0) throw new Error('User not found while crediting wallet');

    await tx.transaction.create({
      data: {
        userId: input.userId,
        amount: input.amount,
        type: 'topup',
        description: 'Wallet credit from Paypack cash-in',
        status: 'completed',
        provider: 'paypack',
        reference: `credit-${reference}`
      }
    });

    // Real money is now held by Paypack on the platform's behalf.
    await increaseMerchantBalance(tx, input.amount);

    // An automatic renewal credits and immediately re-debits the same amount,
    // so the ledger shows a real charge while the wallet net stays unchanged.
    if (metadata.source === 'auto_renew_cashin') {
      const renewalDebit = await tx.user.updateMany({
        where: { id: input.userId, walletBalance: { gte: input.amount } },
        data: { walletBalance: { decrement: input.amount } }
      });
      if (renewalDebit.count === 0) throw new Error('Renewal debit failed after Paypack credit');

      await tx.transaction.create({
        data: {
          userId: input.userId,
          amount: input.amount,
          type: 'subscription',
          description: 'Automatic plan renewal paid by Paypack cash-in',
          status: 'completed',
          provider: 'paypack',
          reference: `renewal-charge-${reference}`,
          metadata: JSON.stringify({
            planCode: metadata.planCode || null,
            source: 'auto_renew_cashin',
            renewalReference: metadata.renewalReference || null
          })
        }
      });

      if (metadata.renewalReference) {
        await tx.paymentEvent.updateMany({
          where: { provider: 'billing-renewal', reference: String(metadata.renewalReference) },
          data: { status: 'successful' }
        });
      }
    }

    const provisioning = await provisionService(tx, {
      userId: input.userId,
      planCode: metadata.source === 'daily_deposit' ? null : metadata.planCode,
      dailyDeposit: metadata.source === 'daily_deposit'
        ? { dailyRate: metadata.dailyRate, days: metadata.days }
        : null,
      amount: input.amount,
      transactionId: transaction.id
    });

    return { duplicate: false, transaction, provisioning };
  });
}

module.exports = {
  checkoutFromWallet,
  recordPendingCashin,
  completeCashin,
  provisionService,
  safeMetadata,
  parseMetadata
};
