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
  toNumber,
  toPositiveNumber,
  toInt,
  toStringArray,
  sanitizeText,
  isSafeMediaReference,
  isSlug,
  isValidPlanCode
};
