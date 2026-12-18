// ============================================
// PAYPACK CLIENT - the ONLY mobile-money gateway
// Handles cash-in, cash-out and signed webhooks with timeouts,
// idempotency keys and a short-lived access-token cache.
// ============================================
const crypto = require('crypto');
const fetch = require('node-fetch');

const PAYPACK_BASE_URL = 'https://payments.paypack.rw/api';
// This value is sent as X-Webhook-Mode and MUST match the mode of the webhook
// registered in the Paypack dashboard (development or production).
const configuredMode = String(process.env.PAYPACK_ENV || 'production').trim().toLowerCase();
const PAYPACK_ENV = configuredMode === 'development' ? 'development' : 'production';
const REQUEST_TIMEOUT_MS = 20000;
const TOKEN_CACHE_MS = 55 * 60 * 1000;

let cachedToken = null;
let cachedTokenExpiresAt = 0;

function isConfigured() {
  return Boolean(
    String(process.env.PAYPACK_API_KEY || '').trim() &&
    String(process.env.PAYPACK_SECRET || '').trim()
  );
}

function setupRequiredError() {
  const err = new Error(
    'Paypack is not configured. Add PAYPACK_API_KEY and PAYPACK_SECRET to the server environment.'
  );
  err.code = 'PAYMENT_SETUP_REQUIRED';
  err.status = 503;
  return err;
}

// Both webhook handlers must derive the same idempotency key from a provider
// reference. Otherwise one cash-in can produce two PaymentEvent rows and be
// credited twice.
function normalizeReference(value) {
  return String(value == null ? '' : value).trim().slice(0, 180);
}

function providerError(message, status, data, code) {
  const err = new Error(message);
  err.code = code || 'PAYPACK_ERROR';
  err.status = status || 502;
  err.providerData = data || null;
  return err;
}

/**
 * Translate provider messages into actionable errors. An unverified Paypack
 * account only accepts up to three numbers from the "Approved numbers" tab;
 * every other number is rejected with "number not found for testing mode".
 */
function classifyProviderError(message, status, data) {
  const value = String(message || '').toLowerCase();
  if (/number not found|not found for testing|not found for production|approved number|unverified account|not registered/i.test(value)) {
    return providerError(
      'Paypack rejected this phone number. Unverified Paypack accounts may only use phone numbers listed in the Paypack dashboard under "Approved numbers" (maximum 3). Add this number there, or verify your Paypack account to accept any MTN MoMo or Airtel Money number. No money was charged.',
      status && status < 500 ? status : 400,
      data,
      'PAYPACK_NUMBER_NOT_APPROVED'
    );
  }
  if (/insufficient balance|not enough (balance|funds)|low balance/i.test(value)) {
    return providerError('The Paypack merchant balance is too low to complete this request.', status || 400, data, 'PAYPACK_MERCHANT_BALANCE');
  }
  if (/invalid.*(client|credentials|application)|unauthorized/i.test(value)) {
    return providerError('Paypack rejected the application credentials. Check PAYPACK_API_KEY and PAYPACK_SECRET.', status || 401, data, 'PAYPACK_AUTH_FAILED');
  }
  return providerError(message, status, data);
}

async function readResponse(response) {
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch (err) {
    data = { raw: text };
  }
  return { text, data };
}

async function authenticate(forceRefresh) {
  if (!isConfigured()) throw setupRequiredError();
  if (!forceRefresh && cachedToken && Date.now() < cachedTokenExpiresAt) return cachedToken;

  const response = await fetch(`${PAYPACK_BASE_URL}/auth/agents/authorize`, {
    method: 'POST',
    timeout: REQUEST_TIMEOUT_MS,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: String(process.env.PAYPACK_API_KEY).trim(),
      client_secret: String(process.env.PAYPACK_SECRET).trim()
    })
  }).catch((err) => {
    throw providerError('Paypack authentication network failure: ' + err.message, 503);
  });

  const { text, data } = await readResponse(response);
  if (!response.ok) {
    throw providerError('Paypack authentication failed: ' + text.slice(0, 300), response.status, data);
  }

  const token = data.access_token || data.access || data.token;
  if (!token) throw providerError('Paypack authentication returned no access token', 502, data);
  cachedToken = String(token);
  cachedTokenExpiresAt = Date.now() + TOKEN_CACHE_MS;
  return cachedToken;
}

function transactionOptions(input, legacyPhone, legacyAmount, legacyKey) {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    return {
      number: String(input.number || input.phone || '').trim(),
      amount: Number(input.amount),
      environment: String(input.environment || PAYPACK_ENV),
      reference: input.reference || input.idempotencyKey || null
    };
  }
  return {
    number: String(legacyPhone || '').trim(),
    amount: Number(legacyAmount),
    environment: PAYPACK_ENV,
    reference: legacyKey || null
  };
}

async function postTransaction(path, input, legacyPhone, legacyAmount, legacyKey) {
  const options = transactionOptions(input, legacyPhone, legacyAmount, legacyKey);
  if (!options.number || !Number.isFinite(options.amount) || options.amount <= 0) {
    throw providerError('A valid phone number and amount are required', 400);
  }

  const idempotencyKey = options.reference || crypto.randomBytes(16).toString('hex');
  let token = await authenticate();
  let response;
  let payload;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    payload = {
      amount: options.amount,
      number: options.number
    };
    response = await fetch(`${PAYPACK_BASE_URL}/transactions/${path}`, {
      method: 'POST',
      timeout: REQUEST_TIMEOUT_MS,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Webhook-Mode': options.environment,
        'Idempotency-Key': idempotencyKey
      },
      body: JSON.stringify(payload)
    }).catch((err) => {
      throw providerError('Paypack ' + path + ' network failure: ' + err.message, 503);
    });

    if (response.status !== 401 && response.status !== 403) break;
    if (attempt === 1) break;
    token = await authenticate(true);
  }

  const { text, data } = await readResponse(response);
  if (!response.ok) {
    const detail = data.message || data.error || text.slice(0, 300);
    throw classifyProviderError('Paypack ' + path + ' failed: ' + detail, response.status, data);
  }
  return { ...data, reference: data.ref || data.reference || idempotencyKey };
}

// Backwards compatible with cashin(phone, amount, key) and the object form
// required by the checkout route: cashin({ number, amount, environment }).
function cashin(input, legacyPhone, legacyAmount, legacyKey) {
  return postTransaction('cashin', input, legacyPhone, legacyAmount, legacyKey);
}

function cashout(input, legacyPhone, legacyAmount, legacyKey) {
  return postTransaction('cashout', input, legacyPhone, legacyAmount, legacyKey);
}

/**
 * Verify the X-Paypack-Signature header. Paypack signs the RAW request body
 * with HMAC-SHA256 using the webhook signing key and base64-encodes it.
 */
function verifySignature(rawBody, signature) {
  const secret = process.env.PAYPACK_WEBHOOK_SIGN_KEY;
  if (!secret) {
    const err = new Error('PAYPACK_WEBHOOK_SIGN_KEY is not configured');
    err.code = 'PAYMENT_SETUP_REQUIRED';
    err.status = 503;
    throw err;
  }
  if (!signature) return false;

  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody || '');
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64');
  const expectedBuf = Buffer.from(expected);
  const providedBuf = Buffer.from(String(signature).trim());
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function resetTokenCache() {
  cachedToken = null;
  cachedTokenExpiresAt = 0;
}

module.exports = {
  isConfigured,
  authenticate,
  cashin,
  cashout,
  verifySignature,
  setupRequiredError,
  normalizeReference,
  resetTokenCache,
  classifyProviderError,
  PAYPACK_ENV
};
