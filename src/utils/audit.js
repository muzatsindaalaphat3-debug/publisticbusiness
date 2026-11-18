// ============================================
// AUDIT LOG HELPER
// Writes a best-effort audit entry. Audit failures never break the request.
// ============================================

const prisma = require('../prisma');

const SENSITIVE_KEYS = /(password|secret|token|api[_-]?key|authorization|signature)/i;

function redact(value, depth = 0) {
  if (depth > 3) return '[deep]';
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redact(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = SENSITIVE_KEYS.test(key) ? '[redacted]' : redact(item, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 500) return value.slice(0, 500) + '…';
  return value;
}

/**
 * @param {{actorId?:string, action:string, targetType?:string, targetId?:string, metadata?:object, req?:object}} entry
 */
async function audit(entry) {
  try {
    const metadata = entry.metadata ? JSON.stringify(redact(entry.metadata)) : null;
    const ip = entry.req
      ? String(entry.req.ip || entry.req.connection?.remoteAddress || '').slice(0, 100) || null
      : null;

    await prisma.auditLog.create({
      data: {
        actorId: entry.actorId || null,
        action: String(entry.action || 'unknown').slice(0, 100),
        targetType: entry.targetType ? String(entry.targetType).slice(0, 50) : null,
        targetId: entry.targetId ? String(entry.targetId).slice(0, 100) : null,
        metadata,
        ip
      }
    });
  } catch (err) {
    console.error('[AUDIT] Failed to write audit log:', err.message);
  }
}

module.exports = { audit, redact };
