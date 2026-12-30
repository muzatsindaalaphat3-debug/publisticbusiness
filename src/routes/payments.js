// ============================================
// PAYMENTS ROUTES - Wallet, Paypack, subscriptions
// Money only enters a wallet through a signature-verified Paypack webhook or
// an admin-verified credit. The frontend can never credit a wallet.
// ============================================
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { authMiddleware, requireRole } = require('../middleware/auth');
const paypack = require('../services/paypack');
const { checkoutFromWallet, recordPendingCashin, safeMetadata } = require('../services/checkout');
const { isRwandanPhone, normalizeRwandanPhone } = require('../utils/phone');
const { getPlan, ensureDefaultPlans } = require('../services/plans');
const { activateSubscription, activateDailySubscription, purchaseWithWallet } = require('../services/subscriptions');
const { getDailyRate, daysCoveredByAmount } = require('../services/dailyDeduction');
const { increaseMerchantBalance } = require('../services/merchantBalance');
const { audit } = require('../utils/audit');
const { emitToUser } = require('../socket/hub');
const { recordIncomingWarning } = require('../utils/incomingWarnings');

const prisma = require('../prisma');

const MAX_TOPUP_RWF = 5000000;
const MIN_TOPUP_RWF = 100;
const KNOWN_PAYPACK_STATUSES = new Set([
  'successful', 'success', 'failed', 'failure', 'pending', 'cancelled', 'canceled', 'reversed', 'expired'
]);
// Live Paypack cash-in: the USSD/mobile-money prompt is sent by Paypack
// immediately, without ever redirecting the user off Publistic Business.
const PAYPACK_CASHIN_ENVIRONMENT = paypack.PAYPACK_ENV;

// Legacy day pass tiers kept for existing customers. New customers use the
// monthly plans in /api/subscriptions.
const LEGACY_TIERS = {
  half_day: { price: 50, hours: 12, label: '12 Hours' },
  full_day: { price: 100, hours: 24, label: 'Full Day' },
  weekly: { price: 500, hours: 168, label: '7 Days' },
  monthly: { price: 1500, hours: 720, label: '30 Days' }
};

function normalizeRwPhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('250')) digits = digits.slice(3);
  if (digits.length === 9 && !digits.startsWith('0')) digits = '0' + digits;
  return digits;
}

function httpError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

// Paypack rejects Idempotency-Key values longer than 32 characters.
function shortReference(prefix) {
  return `${prefix}-${crypto.randomBytes(12).toString('hex')}`;
}

function isDailyPurpose(value) {
  const purpose = String(value || '').toLowerCase();
  return purpose === 'daily' || purpose === 'daily_subscription' || purpose === 'daily-access';
}

/**
 * A cash-in prompt must go to a real, active account phone. Paypack does not
 * expose a validation endpoint, so activity is enforced from the database and
 * number format is checked locally before spending an idempotency key.
 */
async function resolveActivePaymentPhone({ userId, requestedPhone, isAdmin, requireRequested }) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, phone: true, isActive: true, deletedAt: true }
  });

  if (!user || user.deletedAt) throw httpError('User not found', 404, 'USER_NOT_FOUND');
  if (!user.isActive) throw httpError('This account is not active. Contact support before paying.', 403, 'ACCOUNT_INACTIVE');
  if (requireRequested && !String(requestedPhone || '').trim()) {
    throw httpError('Enter the Rwandan phone number that should receive the payment prompt.', 400, 'PHONE_REQUIRED');
  }

  const normalized = normalizeRwPhone(requestedPhone || user.phone);
  if (!isRwandanPhone(normalized)) {
    throw httpError(
      'A valid Rwandan phone number is required (078, 079, 072 or 073, 10 digits)',
      400,
      'INVALID_PHONE'
    );
  }

  const saved = normalizeRwPhone(user.phone);
  if (!isAdmin && saved && normalized !== saved) {
    throw httpError(
      'The phone number must match the number saved on your account so the payment can credit your wallet.',
      400,
      'PHONE_MISMATCH'
    );
  }

  return normalized;
}

function parseAmount(value, { min = 1, max = MAX_TOPUP_RWF } = {}) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < min || amount > max) return null;
  return Math.round(amount * 100) / 100;
}

// Real customer-facing steps for a Paypack cash-in. Returned by every endpoint
// that starts a mobile money payment so the UI can explain what happens next.
function paymentSteps(phone, amount, reference) {
  const ref = reference ? ` Your reference is ${reference}.` : '';
  return [
    `You will receive a Paypack payment prompt on ${phone} (MTN MoMo or Airtel Money).`,
    `Approve the request of ${amount} RWF with your mobile money PIN. Do not share your PIN with anyone.`,
    'Wait a few seconds. Paypack sends a signed confirmation to Publistic automatically.',
    `Your wallet and access update as soon as that confirmation arrives.${ref}`
  ];
}

async function notify(userId, title, message, type = 'system', link = '/dashboard#wallet') {
  try {
    await prisma.notification.create({ data: { userId, title, message, type, link } });
  } catch (error) {
    console.error('[PAYMENTS] notification failed:', error.message);
  }
}

/**
 * POST /api/payments/checkout
 * Two mutually exclusive flows:
 *  - deposit: atomic wallet debit + ledger + entitlement activation
 *  - momo: Paypack cash-in with a pending ledger row and idempotency key
 */
router.post('/checkout', authMiddleware, async (req, res) => {
  const { userId, amount, paymentMethod, phone, planCode, service, description } = req.body || {};

  if (userId != null && String(userId) !== String(req.userId) && req.userRole !== 'ADMIN') {
    return res.status(400).json({ error: 'userId must match the authenticated user' });
  }
  const numericAmount = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > MAX_TOPUP_RWF) {
    return res.status(400).json({ error: 'amount must be greater than 0 and within the allowed limit' });
  }
  if (!['deposit', 'momo'].includes(paymentMethod)) {
    return res.status(400).json({ error: "paymentMethod must be 'momo' or 'deposit'" });
  }

  const targetUserId = req.userRole === 'ADMIN' && userId ? String(userId) : String(req.userId);
  const metadata = {
    paymentMethod,
    planCode: planCode ? String(planCode).trim().toUpperCase() : null,
    service: service ? String(service).slice(0, 120) : null,
    source: 'checkout'
  };

  if (paymentMethod === 'deposit') {
    try {
      const result = await checkoutFromWallet({
        userId: targetUserId,
        amount: numericAmount,
        planCode: metadata.planCode,
        service: metadata.service,
        description: description || 'Wallet-funded checkout',
        reference: `CHK-${crypto.randomUUID()}`
      });
      await notify(targetUserId, 'Payment received', `${numericAmount} RWF checkout completed.`, 'system', '/dashboard#wallet');
      return res.status(201).json({
        success: true,
        paymentMethod: 'deposit',
        transaction: result.transaction,
        walletBalance: result.walletBalance,
        provisioning: result.provisioning
      });
    } catch (err) {
      if (err.code === 'INSUFFICIENT_BALANCE' || err.code === 'INVALID_PLAN' || err.code === 'INSUFFICIENT_PAYMENT') {
        return res.status(err.status || 400).json({ error: err.message, code: err.code });
      }
      console.error('[PAYMENTS] deposit checkout failed:', err);
      return res.status(500).json({ error: 'Deposit checkout failed' });
    }
  }

  let normalizedPhone;
  try {
    normalizedPhone = await resolveActivePaymentPhone({
      userId: targetUserId,
      requestedPhone: phone,
      isAdmin: req.userRole === 'ADMIN',
      requireRequested: true
    });
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message, code: err.code });
  }
  if (!paypack.isConfigured()) {
    const err = paypack.setupRequiredError();
    return res.status(err.status).json({ error: err.message, code: err.code });
  }

  const checkoutReference = String(req.body.idempotencyKey || shortReference('CHK')).slice(0, 32);

  let paypackResult;
  try {
    paypackResult = await paypack.cashin({
      number: normalizedPhone,
      amount: numericAmount,
      environment: PAYPACK_CASHIN_ENVIRONMENT,
      reference: checkoutReference
    });
  } catch (err) {
    console.error('[PAYMENTS] Paypack cash-in failed:', err.message);
    const actionable = ['PAYPACK_NUMBER_NOT_APPROVED', 'PAYPACK_MERCHANT_BALANCE', 'PAYPACK_AUTH_FAILED'];
    return res.status(err.status || 502).json({
      error: actionable.includes(err.code) ? err.message : 'Mobile money request failed. No money was charged.',
      code: err.code || 'PAYPACK_CASHIN_FAILED'
    });
  }

  const paypackReference = paypackResult.reference || paypackResult.ref || checkoutReference;
  try {
    await audit({
      actorId: req.userId,
      action: 'payment.cashin_initiated',
      targetType: 'Transaction',
      targetId: paypackReference,
      metadata: { amount: numericAmount, reference: checkoutReference, phone: normalizedPhone }
    });
  } catch (err) {
    console.error('[PAYMENTS] cash-in audit failed:', err.message);
  }
  try {
    const transaction = await recordPendingCashin({
      userId: targetUserId,
      amount: numericAmount,
      reference: paypackReference,
      metadata: { ...metadata, phone: normalizedPhone, checkoutReference }
    });
    await audit({
      actorId: req.userId,
      action: 'payment.cashin_recorded',
      targetType: 'Transaction',
      targetId: transaction.id,
      metadata: { reference: paypackReference, amount: numericAmount, userId: targetUserId }
    });
    return res.status(201).json({
      success: true,
      paymentMethod: 'momo',
      reference: paypackReference,
      checkoutReference,
      providerResponse: paypackResult,
      transaction,
      paymentInstructions: paymentSteps(normalizedPhone, numericAmount, paypackReference),
      message: 'Confirm the payment on your phone. Access is granted automatically after Paypack confirms it.'
    });
  } catch (err) {
    console.error('[PAYMENTS] CRITICAL: cash-in accepted but ledger write failed:', {
      reference: paypackReference,
      userId: targetUserId,
      error: err.message
    });
    return res.status(503).json({
      error: 'Payment was initiated but could not be recorded. Contact support with the reference.',
      code: 'PAYMENT_RECORD_PENDING',
      reference: paypackReference
    });
  }
});

// GET /api/payments/wallet - balance, plan and recent transactions
router.get('/wallet', authMiddleware, requireRole('SELLER', 'ADMIN'), async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: {
        walletBalance: true,
        subscriptionTier: true,
        subscriptionExpiry: true,
        continuousActiveDays: true,
        freeTrialExpiry: true,
        planSubscription: { select: { planCode: true, status: true, endsAt: true } }
      }
    });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const transactions = await prisma.transaction.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' },
      take: 25
    });

    const now = new Date();
    const isSubscribed = user.subscriptionExpiry && new Date(user.subscriptionExpiry) > now;
    const subRemaining = isSubscribed
      ? Math.max(0, Math.round((new Date(user.subscriptionExpiry) - now) / (1000 * 60 * 60)))
      : 0;
    const inFreeTrial = user.freeTrialExpiry && new Date(user.freeTrialExpiry) > now;
    const trialRemainingDays = inFreeTrial
      ? Math.max(0, Math.ceil((new Date(user.freeTrialExpiry) - now) / (1000 * 60 * 60 * 24)))
      : 0;
    const dailyRate = await getDailyRate();

    res.json({
      success: true,
      wallet: {
        balance: user.walletBalance,
        dailyRate,
        daysFromBalance: dailyRate > 0 ? Math.floor(Number(user.walletBalance || 0) / dailyRate) : 0,
        subscriptionTier: user.subscriptionTier,
        subscriptionExpiry: user.subscriptionExpiry,
        isSubscribed,
        subRemainingHours: subRemaining,
        continuousActiveDays: user.continuousActiveDays,
        freeTrialExpiry: user.freeTrialExpiry,
        inFreeTrial,
        trialRemainingDays,
        plan: user.planSubscription
      },
      transactions
    });
  } catch (error) {
    console.error('Wallet error:', error);
    res.status(500).json({ error: 'Failed to fetch wallet' });
  }
});

// GET /api/payments/daily-plan - current admin rate and days preview
router.get('/daily-plan', authMiddleware, requireRole('SELLER', 'ADMIN'), async (req, res) => {
  try {
    const dailyRate = await getDailyRate();
    const amount = Number(req.query.amount);
    res.json({
      success: true,
      dailyRate,
      minDeposit: dailyRate,
      days: Number.isFinite(amount) ? daysCoveredByAmount(amount, dailyRate) : null
    });
  } catch (error) {
    console.error('Daily plan error:', error);
    res.status(500).json({ error: 'Failed to load daily rate' });
  }
});

// POST /api/payments/topup - start a real Paypack cash-in
router.post('/topup', authMiddleware, requireRole('SELLER', 'ADMIN'), async (req, res) => {
  try {
    const amount = parseAmount(req.body.amount, { min: MIN_TOPUP_RWF });
    if (!amount) {
      return res.status(400).json({ error: `Amount must be between ${MIN_TOPUP_RWF} and ${MAX_TOPUP_RWF} RWF` });
    }

    const daily = isDailyPurpose(req.body.purpose);
    const dailyRate = daily ? await getDailyRate() : null;
    const days = daily ? daysCoveredByAmount(amount, dailyRate) : 0;
    if (daily && days < 1) {
      return res.status(400).json({
        error: `Deposit at least ${dailyRate} RWF to buy one day of access (current rate: ${dailyRate} RWF/day).`,
        code: 'MIN_DAILY_DEPOSIT',
        dailyRate,
        minDeposit: dailyRate
      });
    }

    const phone = await resolveActivePaymentPhone({
      userId: req.userId,
      requestedPhone: req.body.phone,
      isAdmin: req.userRole === 'ADMIN',
      requireRequested: false
    });

    if (!paypack.isConfigured()) {
      const setupError = paypack.setupRequiredError();
      return res.status(setupError.status).json({ error: setupError.message, code: setupError.code });
    }

    const topupReference = String(req.body.idempotencyKey || shortReference(daily ? 'DLY' : 'TOP')).slice(0, 32);
    const result = await paypack.cashin({
      number: phone,
      amount,
      environment: PAYPACK_CASHIN_ENVIRONMENT,
      reference: topupReference
    });
    const reference = result?.ref || result?.reference || result?.data?.ref || topupReference;

    const request = await prisma.transaction.create({
      data: {
        userId: req.userId,
        amount,
        type: daily ? 'subscription' : 'topup',
        description: daily
          ? `Daily access deposit of ${amount} RWF for ${days} day(s) at ${dailyRate} RWF/day - pending confirmation`
          : `Paypack deposit of ${amount} RWF to ${phone} - pending confirmation`,
        status: 'pending',
        provider: 'paypack',
        reference,
        metadata: safeMetadata(daily
          ? { paymentMethod: 'momo', source: 'daily_deposit', dailyRate, days }
          : { paymentMethod: 'momo', source: 'wallet_topup' })
      }
    });

    await audit({
      actorId: req.userId,
      action: daily ? 'payment.daily_deposit_initiated' : 'payment.topup_initiated',
      targetType: 'Transaction',
      targetId: request.id,
      metadata: { amount, phone, reference, provider: 'paypack', dailyRate, days },
      req
    });

    res.json({
      success: true,
      message: daily
        ? `A ${amount} RWF payment request was sent to ${phone}. After Paypack confirms it, ${days} day(s) of access will be added at ${dailyRate} RWF/day.`
        : `A ${amount} RWF payment request was sent to ${phone}. Confirm it on your phone. Your wallet is credited only after Paypack confirms the payment.`,
      requestId: request.id,
      reference,
      provider: 'paypack',
      pending: true,
      purpose: daily ? 'daily' : 'wallet',
      dailyRate: daily ? dailyRate : undefined,
      days: daily ? days : undefined,
      paymentInstructions: paymentSteps(phone, amount, reference)
    });
  } catch (error) {
    console.error('Topup / mobile money error:', error.message);
    if (error.code === 'PAYMENT_SETUP_REQUIRED') {
      return res.status(503).json({ error: error.message, code: error.code });
    }
    if (error.status && error.status < 500) {
      return res.status(error.status).json({ error: error.message, code: error.code || 'PAYPACK_REQUEST_REJECTED' });
    }
    res.status(502).json({ error: 'Could not reach the mobile money provider. Please try again.' });
  }
});

// POST /api/payments/admin/credit - ADMIN ONLY, after verifying a real deposit
router.post('/admin/credit', authMiddleware, requireRole('ADMIN'), async (req, res) => {
  try {
    const { userId, description, reference } = req.body;
    const amount = parseAmount(req.body.amount, { min: 1, max: 100000000 });
    if (!userId || !amount) {
      return res.status(400).json({ error: 'userId and a valid amount are required' });
    }

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) return res.status(404).json({ error: 'User not found' });

    const idempotencyRef = reference
      ? String(reference).trim().slice(0, 200)
      : `admin-credit-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    let outcome;
    try {
      outcome = await prisma.$transaction(async (tx) => {
        await tx.paymentEvent.create({
          data: {
            provider: 'admin-credit',
            reference: idempotencyRef,
            eventType: 'ADMIN_CREDIT',
            amount,
            status: 'completed'
          }
        });

        const updated = await tx.user.update({
          where: { id: userId },
          data: { walletBalance: { increment: amount } }
        });

        await tx.transaction.create({
          data: {
            userId,
            amount,
            type: 'topup',
            description: description || `Deposit verified and credited by admin (${amount} RWF)`,
            status: 'completed',
            provider: 'admin',
            reference: idempotencyRef
          }
        });

        if (updated.isPaused && updated.walletBalance > 0) {
          await tx.user.update({ where: { id: userId }, data: { isPaused: false, isActive: true } });
          await tx.product.updateMany({ where: { userId, isAvailable: false }, data: { isAvailable: true } });
        }

        return { walletBalance: updated.walletBalance };
      });
    } catch (error) {
      if (error.code === 'P2002') {
        return res.json({ success: true, duplicate: true, message: 'This reference was already credited.' });
      }
      throw error;
    }

    await audit({
      actorId: req.userId,
      action: 'wallet.admin_credit',
      targetType: 'User',
      targetId: userId,
      metadata: { amount, reference: idempotencyRef },
      req
    });
    await notify(userId, 'Wallet credited', `${amount} RWF was added to your wallet by support.`, 'system', '/dashboard#wallet');
    emitToUser(userId, 'wallet:changed', {
      reason: 'admin_credit',
      amount,
      balance: outcome.walletBalance,
      at: new Date().toISOString()
    });

    res.json({
      success: true,
      message: `Credited ${amount} RWF to ${target.name || target.email}`,
      walletBalance: outcome.walletBalance
    });
  } catch (error) {
    console.error('Admin credit error:', error);
    res.status(500).json({ error: 'Failed to credit wallet' });
  }
});

// POST /api/payments/admin/debit - ADMIN ONLY
router.post('/admin/debit', authMiddleware, requireRole('ADMIN'), async (req, res) => {
  try {
    const { userId, description, reference } = req.body;
    const amount = parseAmount(req.body.amount, { min: 1, max: 100000000 });
    if (!userId || !amount) {
      return res.status(400).json({ error: 'userId and a valid amount are required' });
    }

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target.walletBalance < amount) return res.status(400).json({ error: 'Insufficient balance' });

    const outcome = await prisma.$transaction(async (tx) => {
      const debited = await tx.user.updateMany({
        where: { id: userId, walletBalance: { gte: amount }, deletedAt: null },
        data: { walletBalance: { decrement: amount } }
      });
      if (debited.count === 0) {
        const err = new Error('Insufficient balance');
        err.status = 400;
        throw err;
      }

      await tx.transaction.create({
        data: {
          userId,
          amount,
          type: 'deduction',
          description: description || `Adjustment by admin (${amount} RWF)`,
          status: 'completed',
          provider: 'admin',
          reference: reference ? String(reference).trim().slice(0, 200) : null
        }
      });

      return tx.user.findUnique({ where: { id: userId }, select: { walletBalance: true } });
    });

    await audit({
      actorId: req.userId,
      action: 'wallet.admin_debit',
      targetType: 'User',
      targetId: userId,
      metadata: { amount, reference: reference || null },
      req
    });

    emitToUser(userId, 'wallet:changed', {
      reason: 'admin_debit',
      amount,
      balance: outcome.walletBalance,
      at: new Date().toISOString()
    });

    res.json({
      success: true,
      message: `Debited ${amount} RWF from ${target.name || target.email}`,
      walletBalance: outcome.walletBalance
    });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    console.error('Admin debit error:', error);
    res.status(500).json({ error: 'Failed to debit wallet' });
  }
});

// POST /api/payments/subscribe-plan
// New monthly plans. Wallet purchase activates instantly; Paypack creates a
// pending transaction and activation happens in the verified webhook.
router.post('/subscribe-plan', authMiddleware, requireRole('SELLER', 'ADMIN'), async (req, res) => {
  try {
    const planCode = String(req.body.planCode || req.body.plan || '').toUpperCase();
    const method = String(req.body.method || 'wallet').toLowerCase();
    const plan = await getPlan(planCode);

    if (!plan || plan.code !== planCode) {
      return res.status(400).json({ error: 'Unknown plan. Choose STARTER, GROWTH, PRO or BUSINESS.' });
    }
    if (plan.priceRwf <= 0) {
      return res.status(400).json({ error: 'The Free plan is active by default and does not need a purchase.' });
    }

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.role === 'ADMIN') return res.status(400).json({ error: 'Admins do not need a subscription.' });

    if (method === 'wallet') {
      const result = await purchaseWithWallet(req.userId, planCode, req);
      await audit({
        actorId: req.userId,
        action: 'subscription.activated',
        targetType: 'Subscription',
        targetId: result.subscription.id,
        metadata: { planCode, amount: plan.priceRwf, method: 'wallet' },
        req
      });
      await notify(
        req.userId,
        'Plan activated',
        `${plan.name} is active until ${result.subscription.endsAt.toLocaleDateString()}.`,
        'system',
        '/dashboard#wallet'
      );

      return res.json({
        success: true,
        message: `${plan.name} plan activated until ${result.subscription.endsAt.toLocaleDateString()}.`,
        plan: { code: plan.code, name: plan.name, priceRwf: plan.priceRwf, endsAt: result.subscription.endsAt },
        subscription: result.subscription,
        invoice: result.invoice
      });
    }

    if (['momo', 'paypack'].includes(method)) {
      const phone = await resolveActivePaymentPhone({
        userId: req.userId,
        requestedPhone: req.body.phone || user.phone,
        isAdmin: req.userRole === 'ADMIN',
        requireRequested: false
      });
      if (!paypack.isConfigured()) {
        const setupError = paypack.setupRequiredError();
        return res.status(setupError.status).json({ error: setupError.message, code: setupError.code });
      }

      const planReference = String(req.body.idempotencyKey || shortReference('PLAN')).slice(0, 32);
      const result = await paypack.cashin({
        number: phone,
        amount: plan.priceRwf,
        environment: PAYPACK_CASHIN_ENVIRONMENT,
        reference: planReference
      });
      const reference = result?.ref || result?.reference || result?.data?.ref || planReference;

      const pending = await prisma.transaction.create({
        data: {
          userId: req.userId,
          amount: plan.priceRwf,
          type: 'subscription',
          description: `${plan.name} plan payment to ${phone} - pending confirmation`,
          status: 'pending',
          provider: 'paypack',
          reference,
          metadata: JSON.stringify({ planCode: plan.code })
        }
      });

      await audit({
        actorId: req.userId,
        action: 'subscription.payment_initiated',
        targetType: 'Transaction',
        targetId: pending.id,
        metadata: { planCode: plan.code, amount: plan.priceRwf, phone, reference },
        req
      });

      return res.json({
        success: true,
        pending: true,
        message: `A ${plan.priceRwf} RWF payment request was sent to ${phone}. Your plan activates after Paypack confirms the payment.`,
        requestId: pending.id,
        reference,
        planCode: plan.code,
        paymentInstructions: paymentSteps(phone, plan.priceRwf, reference)
      });
    }

    return res.status(400).json({ error: 'Payment method must be wallet, momo or paypack.' });
  } catch (error) {
    if (error.status && error.status < 500) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Subscribe plan error:', error);
    res.status(502).json({ error: 'Failed to process subscription payment.' });
  }
});

// POST /api/payments/subscribe - legacy day passes (kept for existing users)
router.post('/subscribe', authMiddleware, requireRole('SELLER', 'ADMIN'), async (req, res) => {
  try {
    const { tier } = req.body;
    if (!tier || !LEGACY_TIERS[tier]) {
      return res.status(400).json({
        error: 'Invalid legacy tier. Choose half_day, full_day, weekly or monthly. New plans are at /api/subscriptions/plans.'
      });
    }

    const tierInfo = LEGACY_TIERS[tier];
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.role === 'ADMIN') return res.status(400).json({ error: 'Admins do not need a subscription.' });

    const expiry = new Date(Date.now() + tierInfo.hours * 60 * 60 * 1000);

    const transaction = await prisma.$transaction(async (tx) => {
      const debited = await tx.user.updateMany({
        where: { id: req.userId, walletBalance: { gte: tierInfo.price }, deletedAt: null },
        data: {
          walletBalance: { decrement: tierInfo.price },
          subscriptionTier: tier,
          subscriptionExpiry: expiry,
          subscribedAt: new Date(),
          freeTrialExpiry: null,
          isPaused: false,
          isActive: true
        }
      });

      if (debited.count === 0) {
        const err = new Error(`Insufficient wallet balance. Need ${tierInfo.price} RWF. Please top up first.`);
        err.status = 400;
        err.code = 'INSUFFICIENT_BALANCE';
        throw err;
      }

      await tx.product.updateMany({
        where: { userId: req.userId, isAvailable: false },
        data: { isAvailable: true }
      });

      return tx.transaction.create({
        data: {
          userId: req.userId,
          amount: tierInfo.price,
          type: 'subscription',
          description: `${tierInfo.label} legacy subscription - ${tierInfo.price} RWF`,
          status: 'completed',
          provider: 'wallet',
          metadata: JSON.stringify({ tier })
        }
      });
    });

    await audit({
      actorId: req.userId,
      action: 'subscription.legacy_activated',
      targetType: 'User',
      targetId: req.userId,
      metadata: { tier, price: tierInfo.price },
      req
    });

    emitToUser(req.userId, 'wallet:changed', {
      reason: 'legacy_subscription',
      amount: tierInfo.price,
      at: new Date().toISOString()
    });
    emitToUser(req.userId, 'subscription:changed', {
      plan: tier,
      endsAt: expiry,
      at: new Date().toISOString()
    });

    res.json({
      success: true,
      message: `Legacy ${tierInfo.label} access activated until ${expiry.toLocaleString()}. Consider moving to a monthly plan.`,
      subscription: {
        tier,
        price: tierInfo.price,
        label: tierInfo.label,
        expiresAt: expiry,
        hoursRemaining: tierInfo.hours
      },
      transaction
    });
  } catch (error) {
    if (error.status === 400) {
      return res.status(400).json({ error: error.message, code: error.code || 'PAYMENT_REJECTED' });
    }
    console.error('Legacy subscribe error:', error);
    res.status(500).json({ error: 'Failed to process subscription' });
  }
});

// GET /api/payments/subscription-tiers - legacy day passes
router.get('/subscription-tiers', (req, res) => {
  res.json({
    success: true,
    deprecated: true,
    message: 'Use /api/subscriptions/plans for monthly plans.',
    tiers: Object.entries(LEGACY_TIERS).map(([key, val]) => ({
      id: key,
      price: val.price,
      hours: val.hours,
      label: val.label
    }))
  });
});

// Paypack pings the webhook with HEAD before enabling it.
router.head('/paypack-webhook', (req, res) => res.status(200).end());

// POST /api/payments/paypack-webhook
// Signature-verified, idempotent wallet credit and subscription activation.
router.post('/paypack-webhook', async (req, res) => {
  try {
    const signature = req.get('X-Paypack-Signature');
    if (!signature) {
      await recordIncomingWarning({ req, source: 'paypack-legacy', reason: 'missing_signature' });
      return res.status(400).json({ error: 'Missing signature' });
    }

    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    let valid = false;
    try {
      valid = paypack.verifySignature(rawBody, signature);
    } catch (error) {
      if (error.code === 'PAYMENT_SETUP_REQUIRED') {
        console.error('[PAYPACK] webhook key missing - rejecting webhook');
        return res.status(503).json({ error: 'Webhook signing key not configured' });
      }
      throw error;
    }
    if (!valid) {
      await recordIncomingWarning({ req, source: 'paypack-legacy', reason: 'invalid_signature' });
      console.error('[PAYPACK] webhook signature mismatch - rejected');
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const data = (req.body && req.body.data) || {};
    if (data.kind !== 'CASHIN') {
      await recordIncomingWarning({
        req,
        source: 'paypack-legacy',
        reason: data.kind ? 'unknown_event' : 'malformed_payload'
      });
      return res.json({ status: 'ignored', reason: 'not a CASHIN' });
    }
    if (data.status !== 'successful') {
      if (!KNOWN_PAYPACK_STATUSES.has(String(data.status || '').toLowerCase())) {
        await recordIncomingWarning({ req, source: 'paypack-legacy', reason: 'unknown_status' });
      }
      return res.json({ status: 'ignored', reason: 'transaction not successful' });
    }

    const amount = Number(data.amount);
    const phone = normalizeRwPhone(data.client);
    const ref = paypack.normalizeReference(data.ref);

    if (!Number.isFinite(amount) || amount <= 0 || !/^0[0-9]{9}$/.test(phone) || !ref) {
      await recordIncomingWarning({ req, source: 'paypack-legacy', reason: 'malformed_payload' });
      return res.status(400).json({ error: 'Invalid webhook payload' });
    }

    // Exact phone match only.
    let user = await prisma.user.findUnique({ where: { phone } });
    if (!user && phone.startsWith('0')) {
      user = await prisma.user.findUnique({ where: { phone: phone.replace(/^0/, '250') } });
    }
    if (!user) {
      await recordIncomingWarning({ req, source: 'paypack-legacy', reason: 'unknown_recipient' });
      console.error(`[PAYPACK] no user for phone ${phone}`);
      return res.json({ status: 'ignored', reason: 'unknown user' });
    }

    await ensureDefaultPlans();

    let pending = await prisma.transaction.findFirst({
      where: { provider: 'paypack', reference: ref, userId: user.id, status: 'pending' },
      orderBy: { createdAt: 'desc' }
    });

    // A fast webhook can arrive before /topup or /subscribe-plan stores the
    // Paypack reference. Fall back to a recent matching pending payment so a
    // plan purchase is still activated instead of being treated as a top-up.
    if (!pending) {
      pending = await prisma.transaction.findFirst({
        where: {
          provider: 'paypack',
          userId: user.id,
          status: 'pending',
          amount,
          createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) }
        },
        orderBy: { createdAt: 'desc' }
      });
    }

    let pendingMetadata = {};
    if (pending?.metadata) {
      try {
        pendingMetadata = JSON.parse(pending.metadata) || {};
      } catch (err) {
        // Ignore malformed metadata and treat it as a normal top-up.
      }
    }
    const pendingPlanCode = pendingMetadata.planCode
      ? String(pendingMetadata.planCode).toUpperCase()
      : null;
    const isDailyDeposit = pendingMetadata.source === 'daily_deposit';
    const dailyRate = isDailyDeposit
      ? Math.max(1, Math.round(Number(pendingMetadata.dailyRate) || 0) || await getDailyRate())
      : 0;
    const dailyDays = isDailyDeposit ? daysCoveredByAmount(amount, dailyRate) : 0;
    const dailyCharge = dailyDays * dailyRate;

    const plan = pendingPlanCode ? await getPlan(pendingPlanCode) : null;
    const shouldActivate = Boolean(plan && plan.code === pendingPlanCode && amount >= plan.priceRwf);

    let outcome;
    try {
      outcome = await prisma.$transaction(async (tx) => {
        // Unique (provider, reference) is the idempotency guard. A duplicate
        // insert aborts the whole transaction before any money moves.
        await tx.paymentEvent.create({
          data: {
            provider: 'paypack',
            reference: ref,
            eventType: data.kind,
            amount,
            status: data.status
          }
        });
        await audit({
          actorId: user.id,
          action: 'payment.event.created',
          targetType: 'PaymentEvent',
          targetId: ref,
          metadata: { provider: 'paypack', eventType: data.kind, amount, status: data.status }
        });

        // Real money is now held by Paypack on the platform's behalf.
// Real money is now held by Paypack on the platform's behalf.
  const balanceChange = await increaseMerchantBalance(tx, amount);
  await audit({
    actorId: user.id,
    action: 'payment.merchant_balance.incremented',
    targetType: 'User',
    targetId: user.id,
    metadata: { amount, previousBalance: balanceChange.previousBalance, newBalance: balanceChange.newBalance }
  });

        let creditAmount = amount;
        let description;

          if (isDailyDeposit && dailyDays > 0) {
            const extra = amount - dailyCharge;
            description = `Daily access - ${dailyDays} day(s) at ${dailyRate} RWF/day (${phone})`;
            const metadata = safeMetadata({
              ...pendingMetadata,
              source: 'daily_deposit',
              planCode: 'DAILY',
              days: dailyDays,
              dailyRate
            });

            if (pending) {
              await tx.transaction.update({
                where: { id: pending.id },
                data: { amount: dailyCharge, type: 'subscription', status: 'completed', description, metadata }
              });
              await audit({
                actorId: user.id,
                action: 'payment.transaction.updated',
                targetType: 'Transaction',
                targetId: pending.id,
                metadata: { reference: ref, amount: dailyCharge, type: 'subscription', status: 'completed' }
              });
            } else {
              await tx.transaction.create({
                data: {
                  userId: user.id,
                  amount: dailyCharge,
                  type: 'subscription',
                  description,
                  status: 'completed',
                  provider: 'paypack',
                  reference: ref,
                  metadata
                }
              });
              await audit({
                actorId: user.id,
                action: 'payment.transaction.created',
                targetType: 'Transaction',
                targetId: ref,
                metadata: { reference: ref, amount: dailyCharge, type: 'subscription', status: 'completed' }
              });
            }

            if (extra > 0) {
              await tx.user.update({ where: { id: user.id }, data: { walletBalance: { increment: extra } } });
              await tx.transaction.create({
                data: {
                  userId: user.id,
                  amount: extra,
                  type: 'topup',
                  description: `Extra amount from daily deposit - ${extra} RWF (${phone})`,
                  status: 'completed',
                  provider: 'paypack',
                  reference: `${ref}-extra`
                }
              });
              await audit({
                actorId: user.id,
                action: 'payment.transaction.created',
                targetType: 'Transaction',
                targetId: `${ref}-extra`,
                metadata: { reference: `${ref}-extra`, amount: extra, type: 'topup', status: 'completed' }
              });
            }

            const activation = await activateDailySubscription({
            userId: user.id,
            days: dailyDays,
            pricePaid: dailyCharge,
            dailyRate,
            transactionId: pending?.id || null,
            tx
          });

          return {
            duplicate: false,
            daily: true,
            days: dailyDays,
            dailyRate,
            subscription: activation.subscription,
            plan: { code: 'DAILY', name: 'Daily' },
            creditAmount: extra,
            extra
          };
        }

          if (shouldActivate) {
            const extra = amount - plan.priceRwf;
            description = `Paypack ${plan.name} plan payment confirmed - ${plan.priceRwf} RWF (${phone})`;

            if (extra > 0) {
              // Overpayment goes to the wallet instead of being lost.
              await tx.user.update({ where: { id: user.id }, data: { walletBalance: { increment: extra } } });
              creditAmount = extra;
            }

            if (pending) {
              await tx.transaction.update({
                where: { id: pending.id },
                data: { amount: plan.priceRwf, status: 'completed', description }
              });
              await audit({
                actorId: user.id,
                action: 'payment.transaction.updated',
                targetType: 'Transaction',
                targetId: pending.id,
                metadata: { reference: ref, amount: plan.priceRwf, type: 'subscription', status: 'completed' }
              });
            }

            const activation = await activateSubscription({
              userId: user.id,
              planCode: plan.code,
              pricePaid: plan.priceRwf,
              transactionId: pending?.id || null,
              tx
            });

            if (extra > 0) {
              await tx.transaction.create({
                data: {
                  userId: user.id,
                  amount: extra,
                  type: 'topup',
                  description: `Extra amount from plan payment - ${extra} RWF (${phone})`,
                  status: 'completed',
                  provider: 'paypack',
                  reference: `${ref}-overpay`
                }
              });
              await audit({
                actorId: user.id,
                action: 'payment.transaction.created',
                targetType: 'Transaction',
                targetId: `${ref}-overpay`,
                metadata: { reference: `${ref}-overpay`, amount: extra, type: 'topup', status: 'completed' }
              });
            }

            return { duplicate: false, subscription: activation.subscription, plan, creditAmount, extra };
          }

        // Normal top-up (or plan payment that was too small).
        const updated = await tx.user.update({
          where: { id: user.id },
          data: { walletBalance: { increment: amount } }
        });

        description = pendingPlanCode
          ? `Deposit too small for ${plan?.name || pendingPlanCode} plan - credited to wallet (${amount} RWF, ${phone})`
          : `Paypack deposit confirmed - ${amount} RWF (${phone})`;

        if (pending) {
          await tx.transaction.update({
            where: { id: pending.id },
            data: { status: 'completed', description, ...(pendingPlanCode && { type: 'topup' }) }
          });
          await audit({
            actorId: user.id,
            action: 'payment.transaction.updated',
            targetType: 'Transaction',
            targetId: pending.id,
            metadata: { reference: ref, amount, type: pendingPlanCode ? 'topup_small' : 'topup', status: 'completed' }
          });
        } else {
          await tx.transaction.create({
            data: {
              userId: user.id,
              amount,
              type: 'topup',
              description,
              status: 'completed',
              provider: 'paypack',
              reference: ref
            }
          });
          await audit({
            actorId: user.id,
            action: 'payment.transaction.created',
            targetType: 'Transaction',
            targetId: ref,
            metadata: { reference: ref, amount, type: pendingPlanCode ? 'topup_small' : 'topup', status: 'completed' }
          });
        }

        return {
          duplicate: false,
          isPaused: updated.isPaused,
          walletBalance: updated.walletBalance,
          creditAmount: amount,
          extra: 0
        };
      });
    } catch (error) {
      if (error.code === 'P2002') {
        return res.json({ status: 'duplicate' });
      }
      throw error;
    }

    // Reactivate a paused seller after a top-up.
    if (outcome.walletBalance && outcome.walletBalance > 0) {
      const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { isPaused: true } });
      if (fresh?.isPaused) {
        await prisma.user.update({ where: { id: user.id }, data: { isPaused: false, isActive: true } });
        await prisma.product.updateMany({ where: { userId: user.id, isAvailable: false }, data: { isAvailable: true } });
      }
    }

    if (outcome.daily) {
      await notify(
        user.id,
        'Daily access activated',
        `${outcome.days} day(s) added at ${outcome.dailyRate} RWF/day. Access is active until ${outcome.subscription.endsAt.toLocaleDateString()}.`,
        'system',
        '/dashboard#wallet'
      );
      console.log(`[PAYPACK] Added ${outcome.days} daily day(s) for user ${user.id}`);
    } else if (outcome.subscription) {
      await notify(
        user.id,
        'Plan activated',
        `${outcome.plan.name} is active until ${outcome.subscription.endsAt.toLocaleDateString()}.`,
        'system',
        '/dashboard#wallet'
      );
      console.log(`[PAYPACK] Activated ${outcome.plan.code} for user ${user.id}`);
    } else {
      await notify(user.id, 'Wallet credited', `${amount} RWF was added to your wallet.`, 'system', '/dashboard#wallet');
      console.log(`[PAYPACK] Credited ${amount} RWF to user ${user.id} (${phone})`);
    }
    emitToUser(user.id, 'wallet:changed', {
      reason: outcome.daily ? 'daily_deposit' : (outcome.subscription ? 'plan_payment' : 'topup'),
      amount,
      creditAmount: outcome.creditAmount,
      at: new Date().toISOString()
    });
    if (outcome.subscription) {
      emitToUser(user.id, 'subscription:changed', {
        plan: outcome.plan?.code,
        endsAt: outcome.subscription.endsAt,
        at: new Date().toISOString()
      });
    }

    res.json({ status: 'received' });
  } catch (error) {
    console.error('[PAYPACK] webhook error:', error);
    res.status(500).json({ status: 'error' });
  }
});

module.exports = router;
module.exports.paymentSteps = paymentSteps;
