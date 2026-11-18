// ============================================
// TOKEN ENCRYPTION AT REST
// Social access/refresh tokens must never be stored as plaintext. We use
// AES-256-GCM with a key derived from JWT_SECRET. Values are stored as
// "enc:v1:<iv>:<tag>:<ciphertext>" (all base64url). Plain legacy values are
// returned unchanged so existing rows keep working.
// ============================================
const crypto = require('crypto');

const PREFIX = 'enc:v1:';

function key() {
  const secret = process.env.TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!secret || String(secret).length < 16) {
    throw new Error('[tokens] TOKEN_ENCRYPTION_KEY or JWT_SECRET must be configured before storing social tokens.');
  }
  return crypto.createHash('sha256').update(String(secret)).digest();
}

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

function encryptToken(value) {
  if (value === null || value === undefined) return value;
  const plain = String(value);
  if (!plain) return plain;
  if (isEncrypted(plain)) return plain;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return PREFIX + [
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url')
  ].join(':');
}

function decryptToken(value) {
  if (value === null || value === undefined) return value;
  const stored = String(value);
  if (!stored || !isEncrypted(stored)) return stored;

  try {
    const parts = stored.slice(PREFIX.length).split(':');
    if (parts.length !== 3) throw new Error('malformed token payload');
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const ciphertext = Buffer.from(parts[2], 'base64url');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch (error) {
    console.error('[tokens] failed to decrypt a stored token; treating it as disconnected.');
    return null;
  }
}

module.exports = { encryptToken, decryptToken, isEncrypted };
