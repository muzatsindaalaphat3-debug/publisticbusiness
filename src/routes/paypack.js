// ============================================
// PAYPACK WEBHOOK - signed, idempotent cash-in confirmation
// Mounted at /api/paypack/webhook. Only Paypack can trigger wallet credit.
// ============================================
const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const paypack = require('../services/paypack');
const { completeCashin } = require('../services/checkout');
const { isRwandanPhone, normalizeRwandanPhone } = require('../utils/phone');
const { emitToUser } = require('../socket/hub');
const { recordIncomingWarning } = require('../utils/incomingWarnings');

function pick(source, names) {
  for (const name of names) {
    if (source && source[name] !== undefined && source[name] !== null && source[name] !== '') {
      return source[name];
    }
  }
  return null;
}

function isSuccessful(status, event) {
  const value = String(status || event || '').toLowerCase();
  return value === 'successful' || value === 'success' || value === 'transaction:success';
}

const RECOGNIZED_STATUSES = new Set([
  'successful',
  'success',
  'transaction:success',
  'failed',
  'failure',
  'pending',
  'cancelled',
  'canceled',
  'reversed',
  'expired'
]);

// A deterministic fallback keeps redelivered webhooks idempotent. Never use a
// timestamp here: a retry with the same payload must map to the same reference.
function fallbackReference(event) {
  return paypack.normalizeReference(`paypack-${event.phone || 'unknown'}-${event.amount}`);
}

function normalizeWebhook(body) {
  const data = body && (body.data || body.payload || body.event || body) || {};
  const status = pick(data, ['status', 'state', 'result']);
  const event = pick(body || {}, ['event', 'eventType', 'type']);
  const rawPhone = pick(data, ['client', 'phone', 'number', 'msisdn', 'account_number']);
  const reference = pick(data, ['ref', 'reference', 'transactionRef', 'transaction_id', 'id']);
  const amount = Number(pick(data, ['amount', 'value', 'total']));
  const phone = isRwandanPhone(rawPhone) ? normalizeRwandanPhone(rawPhone) : null;

  return {
    successful: isSuccessful(status, event),
    recognizedStatus: RECOGNIZED_STATUSES.has(String(status || '').toLowerCase()) ||
      String(event || '').toLowerCase() === 'transaction:success',
    reference: reference ? paypack.normalizeReference(reference) : null,
    amount: Number.isFinite(amount) && amount > 0 ? amount : null,
    phone,
    eventType: event ? String(event).slice(0, 80) : null,
    raw: data
  };
}

async function findUserIdForEvent(event) {
  try {
    if (event.phone) {
      const user = await prisma.user.findFirst({
        where: { phone: event.phone, deletedAt: null },
        select: { id: true }
      });
      if (user) return user.id;
    }
    if (event.reference) {
      const pending = await prisma.transaction.findFirst({
        where: { provider: 'paypack', reference: event.reference },
        select: { userId: true },
        orderBy: { createdAt: 'desc' }
      });
      if (pending) return pending.userId;
    }
  } catch (err) {
    console.error('[PAYPACK] warning recipient lookup failed:', err.message);
  }
  return null;
}

async function notify(userId, title, message) {
  try {
    await prisma.notification.create({
      data: { userId, title, message, type: 'system', link: '/dashboard#wallet' }
    });
  } catch (err) {
    console.error('[PAYPACK] webhook notification failed:', err.message);
  }
}

// Paypack uses HEAD requests to verify the endpoint before sending events.
router.head('/webhook', (req, res) => res.status(200).end());

router.post('/webhook', async (req, res) => {
  const signature = pick(req.headers, ['x-paypack-signature', 'x-paypack-signature-256', 'x-signature']);
  let verified = false;
  try {
    verified = paypack.verifySignature(req.rawBody || '', signature);
  } catch (err) {
    return res.status(err.status || 503).json({ error: err.message, code: err.code || 'WEBHOOK_SETUP_REQUIRED' });
  }
  if (!verified) {
    await recordIncomingWarning({ req, source: 'paypack', reason: 'invalid_signature' });
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  const event = normalizeWebhook(req.body);
  if (!event.amount) {
    await recordIncomingWarning({
      req,
      userId: await findUserIdForEvent(event),
      source: 'paypack',
      reason: 'malformed_payload'
    });
    return res.status(400).json({ error: 'Webhook payload has no valid amount' });
  }
  if (!event.successful) {
    if (!event.recognizedStatus) {
      await recordIncomingWarning({ req, source: 'paypack', reason: 'unknown_status' });
    }
    return res.status(200).json({ status: 'ignored', reason: 'not_successful' });
  }

  const reference = event.reference || fallbackReference(event);

  let pending = null;
  try {
    pending = await prisma.transaction.findFirst({
      where: { provider: 'paypack', reference },
      orderBy: { createdAt: 'desc' }
    });
  } catch (err) {
    console.error('[PAYPACK] pending lookup failed:', err.message);
    return res.status(503).json({ error: 'Could not verify transaction state', code: 'WEBHOOK_DB_UNAVAILABLE' });
  }

  // Never credit more than the pending request asked for, even if a signed
  // payload carries an unexpected amount.
  if (pending && Number(pending.amount) !== event.amount) {
    await recordIncomingWarning({
      req,
      userId: pending.userId,
      source: 'paypack',
      reason: 'amount_mismatch'
    });
    console.error('[PAYPACK] amount mismatch for reference', reference, {
      expected: pending.amount,
      received: event.amount
    });
    return res.status(409).json({ error: 'Webhook amount does not match the pending transaction' });
  }

  let userId = pending ? pending.userId : null;
  if (!userId && event.phone) {
    try {
      const user = await prisma.user.findFirst({
        where: { phone: event.phone, deletedAt: null },
        select: { id: true }
      });
      userId = user ? user.id : null;
    } catch (err) {
      console.error('[PAYPACK] user lookup failed:', err.message);
      return res.status(503).json({ error: 'Could not resolve payment recipient', code: 'WEBHOOK_DB_UNAVAILABLE' });
    }
  }
  if (!userId && req.body && req.body.userId) {
    userId = String(req.body.userId);
    await recordIncomingWarning({
      req,
      userId,
      source: 'paypack',
      reason: 'unverified_recipient'
    });
  }
  if (!userId) {
    await recordIncomingWarning({ req, source: 'paypack', reason: 'unknown_recipient' });
    console.error('[PAYPACK] no user for webhook reference', reference);
    return res.status(200).json({ status: 'ignored', reason: 'user_not_found' });
  }

  try {
    const result = await completeCashin({
      userId,
      amount: event.amount,
      reference,
      description: event.eventType ? `Paypack cash-in confirmed (${event.eventType})` : 'Paypack cash-in confirmed'
    });

    const provisioning = result.provisioning || {};
    const daily = provisioning.provisioned && provisioning.plan === 'DAILY';
    const plan = provisioning.provisioned && !daily ? provisioning.plan : null;
    const credited = Number(result.creditAmount || 0);
    let title = 'Payment received';
    let message = `${credited} RWF was credited to your wallet.`;
    if (daily) {
      title = 'Daily access activated';
      message = `${provisioning.days} day(s) added at ${provisioning.dailyRate} RWF/day.` +
        (credited > 0 ? ` ${credited} RWF remains in your wallet.` : '');
    } else if (plan) {
      title = 'Plan activated';
      message = `${plan} plan activated with your ${event.amount} RWF payment.` +
        (credited > 0 ? ` ${credited} RWF overpayment was credited to your wallet.` : '');
    }
    await notify(userId, title, message);
    emitToUser(userId, 'wallet:changed', {
      reason: daily ? 'daily_deposit' : (plan ? 'plan_payment' : 'paypack_webhook'),
      amount: event.amount,
      creditAmount: credited,
      reference,
      at: new Date().toISOString()
    });
    if (result.provisioning && result.provisioning.provisioned) {
      emitToUser(userId, 'subscription:changed', {
        plan: result.provisioning.plan,
        at: new Date().toISOString()
      });
    }
    return res.status(200).json({ status: 'received', reference, transactionId: result.transaction?.id || null });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(200).json({ status: 'duplicate', reference });
    }
    console.error('[PAYPACK] webhook processing failed:', err);
    return res.status(500).json({ error: 'Webhook processing failed', code: err.code || 'WEBHOOK_PROCESSING_FAILED' });
  }
});

module.exports = router;
