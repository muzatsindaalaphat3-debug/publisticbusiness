// ============================================
// SUBSCRIPTIONS ROUTES - plans, quotas, invoices
// Payment for a plan comes from the verified wallet balance (which is only
// credited by a signed Paypack webhook or an admin-verified deposit).
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');
const { listPlans, getPlan, getQuotaSnapshot, ensureDefaultPlans } = require('../services/plans');
const { activateSubscription, listInvoices } = require('../services/subscriptions');
const { audit } = require('../utils/audit');
const { emitToUser } = require('../socket/hub');

const prisma = require('../prisma');

// GET /api/subscriptions/plans - public pricing table
router.get('/plans', async (req, res) => {
  try {
    await ensureDefaultPlans();
    const plans = await listPlans({ activeOnly: true });
    res.json({ success: true, plans });
  } catch (error) {
    console.error('[SUBSCRIPTIONS] plans failed:', error.message);
    res.status(500).json({ error: 'Failed to load plans' });
  }
});

router.use(authMiddleware, sellerMiddleware);

// GET /api/subscriptions/me - current plan, quotas and recent invoices
router.get('/me', async (req, res) => {
  try {
    const snapshot = await getQuotaSnapshot(req.userId);
    const invoices = await listInvoices(req.userId, 20);
    res.json({ success: true, ...snapshot, invoices });
  } catch (error) {
    console.error('[SUBSCRIPTIONS] me failed:', error.message);
    res.status(500).json({ error: 'Failed to load subscription' });
  }
});

// POST /api/subscriptions/subscribe - buy/renew a plan from wallet balance
router.post('/subscribe', async (req, res) => {
  try {
    const planCode = String(req.body.planCode || req.body.plan || '').toUpperCase();
    const plan = await getPlan(planCode);

    if (!plan || plan.code !== planCode) {
      return res.status(400).json({ error: 'Unknown plan. Choose FREE, STARTER, GROWTH, PRO or BUSINESS.' });
    }
    if (plan.priceRwf <= 0) {
      return res.status(400).json({ error: 'The Free plan is active by default and does not need a purchase.' });
    }

    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, walletBalance: true, role: true }
    });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.role === 'ADMIN') {
      return res.status(400).json({ error: 'Admins do not need a subscription.' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const debited = await tx.user.updateMany({
        where: { id: req.userId, walletBalance: { gte: plan.priceRwf }, deletedAt: null },
        data: { walletBalance: { decrement: plan.priceRwf } }
      });

      if (debited.count === 0) {
        const err = new Error(`Insufficient wallet balance. Need ${plan.priceRwf} RWF. Please top up your wallet first.`);
        err.status = 400;
        err.code = 'INSUFFICIENT_BALANCE';
        throw err;
      }

      const transaction = await tx.transaction.create({
        data: {
          userId: req.userId,
          amount: plan.priceRwf,
          type: 'subscription',
          description: `${plan.name} plan - ${plan.intervalDays} days`,
          status: 'completed',
          provider: 'wallet',
          metadata: JSON.stringify({ planCode: plan.code })
        }
      });

      const activation = await activateSubscription({
        userId: req.userId,
        planCode: plan.code,
        pricePaid: plan.priceRwf,
        transactionId: transaction.id,
        tx,
        req
      });

      return { transaction, ...activation };
    });

    await audit({
      actorId: req.userId,
      action: 'subscription.activated',
      targetType: 'Subscription',
      targetId: result.subscription.id,
      metadata: { planCode: plan.code, amount: plan.priceRwf },
      req
    });

    emitToUser(req.userId, 'wallet:changed', {
      reason: 'plan_purchase',
      amount: plan.priceRwf,
      at: new Date().toISOString()
    });
    emitToUser(req.userId, 'subscription:changed', {
      plan: plan.code,
      endsAt: result.subscription.endsAt,
      at: new Date().toISOString()
    });

    res.json({
      success: true,
      message: `${plan.name} plan activated until ${result.subscription.endsAt.toLocaleDateString()}.`,
      plan: {
        code: plan.code,
        name: plan.name,
        priceRwf: plan.priceRwf,
        endsAt: result.subscription.endsAt
      },
      invoice: result.invoice,
      subscription: result.subscription
    });
  } catch (error) {
    if (error.status && error.status < 500) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('[SUBSCRIPTIONS] subscribe failed:', error);
    res.status(500).json({ error: 'Failed to activate subscription' });
  }
});

// GET /api/subscriptions/invoices - receipts
router.get('/invoices', async (req, res) => {
  try {
    const invoices = await listInvoices(req.userId, 100);
    res.json({ success: true, invoices });
  } catch (error) {
    res.status(500).json({ error: 'Failed to load invoices' });
  }
});

module.exports = router;
