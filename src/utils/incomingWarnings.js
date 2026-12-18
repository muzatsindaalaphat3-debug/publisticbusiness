const REASON_MESSAGES = Object.freeze({
  unknown: 'The incoming information was not recognized.',
  invalid_signature: 'The sender could not be verified.',
  missing_signature: 'The sender did not provide verification details.',
  malformed_payload: 'The incoming information was incomplete or unreadable.',
  unknown_event: 'The event type was not recognized.',
  unknown_status: 'The event status was not recognized.',
  unknown_recipient: 'The information could not be matched to an account.',
  unverified_recipient: 'The account in the information could not be independently confirmed.',
  amount_mismatch: 'The reported amount did not match the pending request.',
  unverified_connection: 'The external connection could not be verified.'
});

const SOURCE_LABELS = Object.freeze({
  paypack: 'Paypack',
  'paypack-legacy': 'Paypack',
  facebook: 'Facebook',
  tiktok: 'TikTok'
});

const WARNING_THROTTLE_MS = 5 * 60 * 1000;
const MAX_THROTTLE_KEYS = 200;
const recentlyWarned = new Map();

function shortKey(value) {
  const key = String(value == null ? '' : value)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 60);
  return key || 'unknown';
}

function buildIncomingWarning(input) {
  const details = input && typeof input === 'object' ? input : {};
  const source = shortKey(details.source);
  const reason = shortKey(details.reason);
  const sourceLabel = SOURCE_LABELS[source] || 'An external service';
  const explanation = REASON_MESSAGES[reason] || REASON_MESSAGES.unknown;

  return {
    type: 'warning',
    title: 'Unrecognized information received',
    message: `${sourceLabel}: ${explanation} No changes were made.`,
    link: '/dashboard#notifications',
    source,
    reason
  };
}

function claimThrottle(key) {
  const now = Date.now();
  const last = recentlyWarned.get(key);
  if (last && now - last < WARNING_THROTTLE_MS) return false;
  recentlyWarned.set(key, now);
  if (recentlyWarned.size > MAX_THROTTLE_KEYS) {
    const oldest = recentlyWarned.entries().next().value;
    if (oldest) recentlyWarned.delete(oldest[0]);
  }
  return true;
}

function clearIncomingWarningThrottle() {
  recentlyWarned.clear();
}

async function adminRecipients() {
  const prisma = require('../prisma');
  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN', isActive: true, deletedAt: null },
    select: { id: true },
    take: 10
  });
  return admins.map((admin) => admin.id).filter(Boolean);
}

async function recordIncomingWarning(input) {
  const details = input && typeof input === 'object' ? input : {};
  const warning = buildIncomingWarning(details);
  const req = details.req && typeof details.req === 'object' ? details.req : null;
  const actorId = String(details.userId || (req && req.userId) || '').trim() || null;
  const throttleKey = [warning.source, warning.reason, actorId || (req && req.ip) || 'anonymous'].join(':');

  try {
    const { audit } = require('./audit');
    await audit({
      actorId,
      action: 'incoming:warning',
      targetType: warning.source,
      targetId: warning.reason,
      metadata: { source: warning.source, reason: warning.reason },
      req
    });
  } catch (err) {
    console.error('[INCOMING] audit failed:', err.message);
  }

  if (!claimThrottle(throttleKey)) return false;

  let recipients = [];
  if (actorId) {
    recipients = [actorId];
  } else {
    try {
      recipients = await adminRecipients();
    } catch (err) {
      console.error('[INCOMING] admin lookup failed:', err.message);
      return false;
    }
  }

  if (!recipients.length) return false;

  const prisma = require('../prisma');
  let delivered = 0;
  for (const userId of recipients.slice(0, 10)) {
    try {
      await prisma.notification.create({
        data: {
          userId,
          title: warning.title,
          message: warning.message,
          type: warning.type,
          link: warning.link
        }
      });
      delivered += 1;
    } catch (err) {
      console.error('[INCOMING] warning notification failed:', err.message);
    }
  }
  return delivered > 0;
}

module.exports = {
  REASON_MESSAGES,
  buildIncomingWarning,
  recordIncomingWarning,
  clearIncomingWarningThrottle
};
