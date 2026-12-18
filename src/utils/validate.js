// ============================================
// INPUT VALIDATION HELPERS
// Small, dependency-free validators used by routes.
// ============================================

function isNonEmptyString(value, maxLength = 2000) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

function isEmail(value) {
  if (typeof value !== 'string') return false;
  const email = value.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function normalizeRwPhone(value) {
  let digits = String(value == null ? '' : value).replace(/\D/g, '');
  if (digits.startsWith('250')) digits = digits.slice(3);
  if (digits.length === 9 && !digits.startsWith('0')) digits = '0' + digits;
  return digits;
}

function isRwPhone(value) {
  return /^0[0-9]{9}$/.test(normalizeRwPhone(value));
}

const RW_MOBILE_PREFIXES = ['078', '079', '072', '073'];

// Placeholder numbers are syntactically valid but are never real subscribers.
function isObviousFakeRwPhone(phone) {
  const subscriber = phone.slice(3);
  for (const period of [1, 2, 3]) {
    if (subscriber.length >= period * 3 && subscriber.split('').every((digit, i) => digit === subscriber[i % period])) {
      return true;
    }
  }
  if (subscriber.length >= 6) {
    let ascending = true;
    let descending = true;
    for (let i = 1; i < subscriber.length; i += 1) {
      const step = Number(subscriber[i]) - Number(subscriber[i - 1]);
      if (step !== 1) ascending = false;
      if (step !== -1) descending = false;
    }
    if (ascending || descending) return true;
  }
  return false;
}

// Strict validator for registration and profile updates: 10 digits starting
// with 078, 079, 072 or 073 (+250/250 and simple separators are accepted),
// with obvious repeated or sequential placeholders rejected. No SMS is used.
function isRealRwPhone(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  const raw = String(value).trim();
  if (!raw || !/^\+?[0-9\s\-().]+$/.test(raw)) return false;
  const phone = normalizeRwPhone(raw);
  if (!/^\d{10}$/.test(phone) || !RW_MOBILE_PREFIXES.includes(phone.slice(0, 3))) return false;
  return !isObviousFakeRwPhone(phone);
}

function toNumber(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toPositiveNumber(value) {
  const n = toNumber(value, null);
  return n !== null && n > 0 ? n : null;
}

function toInt(value, fallback = null) {
  const n = toNumber(value, fallback);
  return n === null ? null : Math.trunc(n);
}

function toStringArray(value, maxItems = 20, maxLength = 500) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item.length <= maxLength)
    .slice(0, maxItems);
}

function sanitizeText(value, maxLength = 5000) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function isSafeMediaReference(value) {
  if (typeof value !== 'string') return false;
  const raw = value.trim();
  if (!raw) return false;
  if (raw.startsWith('/uploads/')) return true;
  return /^https?:\/\/[^\s]+$/i.test(raw) && raw.length <= 2048;
}

function isSlug(value) {
  return typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 80;
}

function isValidPlanCode(value) {
  return typeof value === 'string' && /^[A-Z][A-Z0-9_]{1,30}$/.test(value);
}

module.exports = {
  isNonEmptyString,
  isEmail,
  normalizeRwPhone,
  isRwPhone,
  isRealRwPhone,
  RW_MOBILE_PREFIXES,
  toNumber,
  toPositiveNumber,
  toInt,
  toStringArray,
  sanitizeText,
  isSafeMediaReference,
  isSlug,
  isValidPlanCode
};
