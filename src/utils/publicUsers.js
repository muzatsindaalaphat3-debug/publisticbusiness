// ============================================
// PUBLIC USER FILTERS
// Keeps obvious developer/test accounts out of
// the public marketplace without deleting them.
// ============================================

const TEST_EMAIL_DOMAINS = ['@test.rw', '@example.com', '@example.org', '@localhost'];
const TEST_EMAIL_PREFIXES = ['demo@', 'test@', 'apiclient@', 'apiseller@'];
const TEST_NAME_PATTERNS = [/\btest\b/i, /\bdemo\b/i, /\bapi test\b/i, /marketplace tester/i];

function isTestAccount(user) {
  if (!user) return false;

  const email = String(user.email || '').trim().toLowerCase();
  if (email) {
    if (TEST_EMAIL_DOMAINS.some((domain) => email.endsWith(domain))) return true;
    if (TEST_EMAIL_PREFIXES.some((prefix) => email.startsWith(prefix))) return true;
  }

  const name = `${user.name || ''} ${user.businessName || ''}`.trim();
  if (name && TEST_NAME_PATTERNS.some((pattern) => pattern.test(name))) return true;

  return false;
}

function filterPublicUsers(users) {
  return (Array.isArray(users) ? users : []).filter((user) => !isTestAccount(user));
}

module.exports = { isTestAccount, filterPublicUsers };
