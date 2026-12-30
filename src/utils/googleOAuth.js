const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const { getPublicBaseUrl } = require('./publicUrl');

const OAUTH_FLOW_TTL_MS = 10 * 60 * 1000;
const SIGNUP_TTL_MS = 10 * 60 * 1000;

function googleOAuthConfig(req) {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) return null;

  const callbackUrl = String(process.env.GOOGLE_CALLBACK_URL || '').trim() ||
    `${getPublicBaseUrl(req).replace(/\/$/, '')}/api/auth/google/callback`;

  return { clientId, clientSecret, callbackUrl };
}

function createGoogleOAuthClient(config) {
  return new OAuth2Client(config.clientId, config.clientSecret, config.callbackUrl);
}

function signGoogleState(value, purpose) {
  const secret = String(process.env.JWT_SECRET || '');
  if (!secret) throw new Error('[google] JWT_SECRET is required');

  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  const signature = crypto.createHmac('sha256', secret)
    .update(`${purpose}.${payload}`)
    .digest('base64url');
  return `${payload}.${signature}`;
}

function readGoogleState(token, purpose) {
  try {
    const secret = String(process.env.JWT_SECRET || '');
    if (!secret) return null;

    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;

    const expected = crypto.createHmac('sha256', secret)
      .update(`${purpose}.${parts[0]}`)
      .digest('base64url');
    const provided = Buffer.from(parts[1]);
    const expectedBuffer = Buffer.from(expected);
    if (provided.length !== expectedBuffer.length || !crypto.timingSafeEqual(provided, expectedBuffer)) return null;

    const value = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!value || typeof value !== 'object' || !Number.isFinite(value.exp) || value.exp < Date.now()) return null;
    return value;
  } catch (error) {
    return null;
  }
}

module.exports = {
  OAUTH_FLOW_TTL_MS,
  SIGNUP_TTL_MS,
  googleOAuthConfig,
  createGoogleOAuthClient,
  signGoogleState,
  readGoogleState
};
