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
 *
 * Resolve what the payment bought BEFORE moving any money: a bad plan code or
 * a short payment becomes a plain wallet credit instead of throwing after the
 * provider has already taken the customer's money. One ledger row represents
 * the cash-in, and only the unused part is credited to the wallet.
 */
async function completeCashin(input) {
  const reference = input.reference;
  if (!reference) return { duplicate: false, transaction: null, reason: 'no_reference' };
  const amount = Number(input.amount || 0);

  return prisma.$transaction(async (tx) => {
    await tx.paymentEvent.create({
      data: {
        provider: 'paypack',
        reference,
        eventType: 'CASHIN',
        amount,
        status: 'successful'
      }
    });

    const pending = await tx.transaction.findFirst({
      where: { provider: 'paypack', reference },
      orderBy: { createdAt: 'desc' }
    });
    const metadata = parseMetadata(pending ? pending.metadata : null);

    let plan = null;
    let dailyRate = 0;
    let days = 0;
    let charge = 0;

    if (metadata.source === 'daily_deposit') {
      const configuredRate = Math.round(Number(metadata.dailyRate || 0));
      dailyRate = configuredRate > 0 ? configuredRate : await getDailyRate();
      days = daysCoveredByAmount(amount, dailyRate);
      charge = days * dailyRate;
    } else {
      const planCode = String(metadata.planCode || '').trim().toUpperCase();
      if (planCode) {
        const found = await getPlan(planCode);
        if (found && found.code === planCode && found.priceRwf > 0 && amount >= found.priceRwf) {
          plan = found;
          charge = found.priceRwf;
        }
      }
    }

    const purchased = Boolean(plan || days > 0);
    const creditAmount = amount - charge;

    const ledger = purchased
      ? {
          amount: charge,
          type: 'subscription',
          description: plan
            ? `Paypack ${plan.name} plan payment confirmed - ${charge} RWF`
            : `Daily access - ${days} day(s) at ${dailyRate} RWF/day`,
          metadata: safeMetadata({
            ...metadata,
            ...(plan
              ? { planCode: plan.code }
              : { source: 'daily_deposit', planCode: 'DAILY', days, dailyRate })
          })
        }
      : {
          amount,
          type: 'topup',
          description: input.description || pending?.description || 'Paypack cash-in confirmed',
          metadata: safeMetadata({ ...metadata, source: 'wallet_topup' })
        };

    // Reuse the pending row so a single cash-in produces a single primary
    // ledger entry instead of a pending and a completed credit for the same
    // money. A webhook that arrives first still creates that one row.
    const transaction = pending
      ? await tx.transaction.update({
          where: { id: pending.id },
          data: { ...ledger, status: 'completed' }
        })
      : await tx.transaction.create({
          data: { userId: input.userId, provider: 'paypack', reference, status: 'completed', ...ledger }
        });

    if (creditAmount > 0) {
      const credited = await tx.user.updateMany({
        where: { id: input.userId, deletedAt: null },
        data: { walletBalance: { increment: creditAmount } }
      });
      if (credited.count === 0) throw new Error('User not found while crediting wallet');

      // A plain top-up already has its credit row above. A purchase needs a
      // separate row for the part that was not spent (overpay / partial day).
      if (purchased) {
        await tx.transaction.create({
          data: {
            userId: input.userId,
            amount: creditAmount,
            type: 'topup',
            description: plan
              ? `Overpayment from ${plan.name} plan kept in wallet - ${creditAmount} RWF`
              : `Unused daily deposit amount kept in wallet - ${creditAmount} RWF`,
            status: 'completed',
            provider: 'paypack',
            reference: `credit-${reference}`
          }
        });
      }
    }

    // Real money is now held by Paypack on the platform's behalf.
    await increaseMerchantBalance(tx, amount);

    let provisioning = { provisioned: false, reason: 'wallet_topup_only' };
    if (plan) {
      const activation = await activateSubscription({
        userId: input.userId,
        planCode: plan.code,
        pricePaid: plan.priceRwf,
        transactionId: transaction.id,
        tx
      });
      provisioning = { provisioned: true, plan: activation.plan.code, subscription: activation.subscription };

      // The renewal was paid by this cash-in; close its renewal marker.
      if (metadata.source === 'auto_renew_cashin' && metadata.renewalReference) {
        await tx.paymentEvent.updateMany({
          where: { provider: 'billing-renewal', reference: String(metadata.renewalReference) },
          data: { status: 'successful' }
        });
      }
    } else if (days > 0) {
      const activation = await activateDailySubscription({
        userId: input.userId,
        days,
        pricePaid: charge,
        dailyRate,
        transactionId: transaction.id,
        tx
      });
      provisioning = {
        provisioned: true,
        plan: 'DAILY',
        subscription: activation.subscription,
        days,
        dailyRate,
        charged: charge,
        remainder: creditAmount
      };
    }

    return { duplicate: false, transaction, provisioning, creditAmount, charged: charge };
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
