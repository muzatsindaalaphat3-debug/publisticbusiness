const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('node:fs');
const path = require('node:path');

const { slugify, referralCode, invoiceNumber } = require('../src/utils/slug');
const {
  isEmail,
  normalizeRwPhone,
  isRwPhone,
  isRealRwPhone,
  isSafeMediaReference,
  isSlug,
  isValidPlanCode
} = require('../src/utils/validate');
const { DEFAULT_PLANS } = require('../src/services/plans');
const { daysCoveredByAmount } = require('../src/services/dailyDeduction');
const { activateDailySubscription } = require('../src/services/subscriptions');
const paypack = require('../src/services/paypack');
const { verifySignature, classifyProviderError, normalizeReference } = paypack;
const { isRwandanPhone, normalizeRwandanPhone } = require('../src/utils/phone');
const { paymentSteps } = require('../src/routes/payments');
const { buildVerificationEmail } = require('../src/services/mailer');
const { renewalReference } = require('../src/services/billingRenewal');
const { encryptToken, decryptToken, isEncrypted } = require('../src/utils/tokens');
const {
  roleMeta,
  publicRole,
  publicRoles,
  isJobOnlyUser,
  isJobPublisher,
  canUseJobLog,
  jobRole
} = require('../src/utils/roles');
const { buildIncomingWarning, REASON_MESSAGES } = require('../src/utils/incomingWarnings');
const { signGoogleState, readGoogleState } = require('../src/utils/googleOAuth');

const {
  RWANDA_LOCATIONS,
  haversineKm,
  isValidCoordinate,
  findLocation,
  locationCoordinates,
  nearestLocation,
  normalizeRadiusKm
} = require('../src/utils/locations');
const ai = require('../src/services/ai');

// Temporarily set environment variables for a test, then restore them.
function withEnv(vars, fn) {
  const saved = {};
  for (const key of Object.keys(vars)) {
    saved[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(vars)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test('slugify creates URL-safe slugs', () => {
  assert.equal(slugify('Updated Shop'), 'updated-shop');
  assert.equal(slugify('  Café & Mode  '), 'cafe-mode');
  assert.equal(slugify('!!!'), 'shop');
});

test('referralCode is uppercase and bounded', () => {
  const code = referralCode('Demo Shop');
  assert.match(code, /^[A-Z0-9]{3,16}$/);
  assert.ok(code.startsWith('DEMOSH'));
});

test('invoiceNumber has the expected shape', () => {
  assert.match(invoiceNumber(), /^INV-\d{8}-[A-F0-9]{8}$/);
});

test('email validation rejects malformed addresses', () => {
  assert.equal(isEmail('owner@example.rw'), true);
  assert.equal(isEmail('not-an-email'), false);
  assert.equal(isEmail('a@b'), false);
});

test('Rwanda phone normalization accepts local and international forms', () => {
  assert.equal(normalizeRwPhone('0788 111 111'), '0788111111');
  assert.equal(normalizeRwPhone('+250788111111'), '0788111111');
  assert.equal(isRwPhone('250788111111'), true);
  assert.equal(isRwPhone('07881111'), false);
});

test('media references only allow uploads paths or http(s) URLs', () => {
  assert.equal(isSafeMediaReference('/uploads/avatars/x.png'), true);
  assert.equal(isSafeMediaReference('https://example.com/x.png'), true);
  assert.equal(isSafeMediaReference('javascript:alert(1)'), false);
  assert.equal(isSafeMediaReference('data:image/png;base64,abc'), false);
});

test('slug and plan code validators work', () => {
  assert.equal(isSlug('demo-shop'), true);
  assert.equal(isSlug('Demo Shop'), false);
  assert.equal(isValidPlanCode('STARTER'), true);
  assert.equal(isValidPlanCode('starter'), false);
});

test('default plans have expected codes and prices', () => {
  const expected = {
    FREE: 0,
    DAILY: 0,
    STARTER: 3000,
    GROWTH: 5000,
    PRO: 10000,
    BUSINESS: 20000
  };
  assert.equal(DEFAULT_PLANS.length, 6);
  for (const plan of DEFAULT_PLANS) {
    assert.equal(plan.priceRwf, expected[plan.code]);
    assert.ok(plan.quotas.aiRequests > 0);
  }
});

test('daily deposits convert whole days at the admin rate', () => {
  assert.equal(daysCoveredByAmount(2000, 200), 10);
  assert.equal(daysCoveredByAmount(1999, 200), 9);
  assert.equal(daysCoveredByAmount(200, 200), 1);
  assert.equal(daysCoveredByAmount(199, 200), 0);
  assert.equal(daysCoveredByAmount(0, 200), 0);
  assert.equal(daysCoveredByAmount(2000, 0), 0);
  assert.equal(daysCoveredByAmount('1500', '500'), 3);
});

function fakeSubscriptionDb(existing, plans) {
  const calls = { upsert: null, user: null };
  return {
    calls,
    subscriptionPlan: {
      findUnique: async ({ where }) => plans[where.code] || null
    },
    subscription: {
      findUnique: async () => existing,
      upsert: async (args) => {
        calls.upsert = args;
        return { id: 'sub-1', ...(args.create || args.update) };
      }
    },
    invoice: {
      create: async (args) => ({ id: 'inv-1', ...args.data })
    },
    user: {
      update: async (args) => {
        calls.user = args;
        return { id: args.where.id };
      }
    },
    product: {
      updateMany: async () => ({ count: 0 })
    }
  };
}

const dailyPlan = {
  code: 'DAILY',
  name: 'Daily',
  priceRwf: 0,
  intervalDays: 1,
  features: [],
  quotas: { aiRequests: 10, products: 5, scheduledPosts: 5, socialAccounts: 1 }
};

test('daily deposits stack days onto an active daily subscription', async () => {
  const startsAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const endsAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const db = fakeSubscriptionDb(
    { userId: 'u1', planCode: 'DAILY', status: 'active', startsAt, endsAt },
    { DAILY: dailyPlan }
  );

  const result = await activateDailySubscription({
    userId: 'u1', days: 3, pricePaid: 600, dailyRate: 200, transactionId: 'tx-1', tx: db
  });

  assert.equal(result.plan, 'DAILY');
  assert.equal(db.calls.upsert.update.planCode, 'DAILY');
  assert.equal(db.calls.upsert.update.startsAt, startsAt);
  assert.equal(
    Math.round((db.calls.upsert.update.endsAt - endsAt) / (24 * 60 * 60 * 1000)),
    3
  );
  assert.equal(db.calls.user.data.subscriptionTier, 'daily');
  assert.equal(db.calls.user.data.dailyDeduction, 200);
});

test('daily deposits keep an active paid plan tier', async () => {
  const startsAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const endsAt = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
  const starterPlan = { ...dailyPlan, code: 'STARTER', name: 'Starter', priceRwf: 3000 };
  const db = fakeSubscriptionDb(
    { userId: 'u2', planCode: 'STARTER', status: 'active', startsAt, endsAt },
    { STARTER: starterPlan }
  );

  const result = await activateDailySubscription({
    userId: 'u2', days: 2, pricePaid: 400, dailyRate: 200, tx: db
  });

  assert.equal(result.plan, 'STARTER');
  assert.equal(db.calls.upsert.update.planCode, 'STARTER');
  assert.equal(
    Math.round((db.calls.upsert.update.endsAt - endsAt) / (24 * 60 * 60 * 1000)),
    2
  );
  assert.equal(db.calls.user.data.subscriptionTier, 'starter');
});

test('Paypack signature verification accepts only the correct HMAC', () => {
  const previous = process.env.PAYPACK_WEBHOOK_SIGN_KEY;
  process.env.PAYPACK_WEBHOOK_SIGN_KEY = 'test-webhook-secret';
  const body = JSON.stringify({ event: 'transaction:success', amount: 1000 });
  const signature = crypto.createHmac('sha256', process.env.PAYPACK_WEBHOOK_SIGN_KEY).update(body).digest('base64');

  assert.equal(verifySignature(body, signature), true);
  assert.equal(verifySignature(body, 'wrong-signature'), false);
  assert.equal(verifySignature(body, ''), false);
  assert.equal(verifySignature(body + ' ', signature), false);

  if (previous === undefined) delete process.env.PAYPACK_WEBHOOK_SIGN_KEY;
  else process.env.PAYPACK_WEBHOOK_SIGN_KEY = previous;
});

test('social tokens are encrypted at rest and round-trip safely', () => {
  withEnv({ TOKEN_ENCRYPTION_KEY: 'test-encryption-key-with-enough-length' }, () => {
    const plain = 'EAAG-super-secret-page-token-1234567890';
    const encrypted = encryptToken(plain);

    assert.notEqual(encrypted, plain);
    assert.equal(encrypted.includes(plain), false);
    assert.equal(isEncrypted(encrypted), true);
    assert.equal(decryptToken(encrypted), plain);
    assert.equal(decryptToken(plain), plain);
    assert.equal(decryptToken(null), null);
    assert.equal(encryptToken(''), '');
  });
});

test('tampered social tokens fail closed instead of returning garbage', () => {
  withEnv({ TOKEN_ENCRYPTION_KEY: 'test-encryption-key-with-enough-length' }, () => {
    const encrypted = encryptToken('token-to-tamper');
    const parts = encrypted.split(':');
    parts[3] = parts[3].slice(0, -2) + 'AA';
    assert.equal(decryptToken(parts.join(':')), null);
  });
});

test('Paypack accepts only valid Rwandan mobile money numbers', () => {
  for (const phone of ['0788123456', '0798123456', '0728123456', '0738123456']) {
    assert.equal(isRwandanPhone(phone), true, phone);
  }
  assert.equal(isRwandanPhone('0778123456'), false);
  assert.equal(isRwandanPhone('07881234'), false);
  assert.equal(isRwandanPhone('07881234567'), false);
  assert.equal(isRwandanPhone(''), false);
  assert.equal(normalizeRwandanPhone('+250 788 123 456'), '0788123456');
  assert.equal(normalizeRwandanPhone('250788123456'), '0788123456');
});

test('Paypack configuration requires key and secret', () => {
  withEnv({ PAYPACK_API_KEY: undefined, PAYPACK_SECRET: undefined }, () => {
    assert.equal(paypack.isConfigured(), false);
    const err = paypack.setupRequiredError();
    assert.equal(err.code, 'PAYMENT_SETUP_REQUIRED');
    assert.equal(err.status, 503);
  });

  withEnv({ PAYPACK_API_KEY: 'key', PAYPACK_SECRET: 'secret' }, () => {
    assert.equal(paypack.isConfigured(), true);
  });
});

test('Paypack webhook signature rejects tampered bodies and buffers', () => {
  withEnv({ PAYPACK_WEBHOOK_SIGN_KEY: 'test-webhook-secret' }, () => {
    const body = Buffer.from(JSON.stringify({ event: 'transaction:success', amount: 1000 }));
    const signature = crypto.createHmac('sha256', 'test-webhook-secret').update(body).digest('base64');
    assert.equal(verifySignature(body, signature), true);
    assert.equal(verifySignature(body, 'wrong-signature'), false);
    assert.equal(verifySignature(Buffer.concat([body, Buffer.from(' ')]), signature), false);
  });
});

test('Paypack maps an unapproved testing number to an actionable error', () => {
  const err = classifyProviderError(
    'Paypack cashin failed: number not found for testing mode',
    400,
    { message: 'number not found for testing mode' }
  );
  assert.equal(err.code, 'PAYPACK_NUMBER_NOT_APPROVED');
  assert.equal(err.status, 400);
  assert.match(err.message, /Approved numbers/);
  assert.match(err.message, /No money was charged/);
});

test('Paypack keeps unknown provider errors generic', () => {
  const err = classifyProviderError('Paypack cashin failed: gateway timeout', 504, null);
  assert.equal(err.code, 'PAYPACK_ERROR');
  assert.equal(err.status, 504);
  assert.equal(err.providerData, null);
});

test('payment instructions explain the real mobile money confirmation flow', () => {
  const steps = paymentSteps('0788123456', 1500, 'CHK-123');
  assert.equal(steps.length, 4);
  assert.match(steps[0], /0788123456/);
  assert.match(steps[1], /1500 RWF/);
  assert.match(steps[1], /PIN/);
  assert.match(steps[3], /CHK-123/);
});

test('renewal idempotency keys are stable per billing period and Paypack-safe', () => {
  const periodEnd = new Date('2026-12-01T00:00:00.000Z');
  const subscription = { id: 'sub-1', userId: 'user-1', endsAt: periodEnd };
  const first = renewalReference(subscription, 'STARTER');
  const again = renewalReference({ ...subscription }, 'STARTER');

  assert.equal(first, again);
  assert.ok(first.startsWith('RN-'));
  assert.ok(first.length <= 32);
  assert.notEqual(first, renewalReference(subscription, 'PRO'));
  assert.notEqual(first, renewalReference({ ...subscription, endsAt: new Date(periodEnd.getTime() + 1) }, 'STARTER'));
});

test('AI provider resolution prefers xAI, then Groq, then the free fallback', () => {
  const xaiKey = 'xai-' + 'a'.repeat(30);
  const groqKey = 'gsk_' + 'b'.repeat(30);

  withEnv({
    XAI_API_KEY: xaiKey,
    GROQ_API_KEY: undefined,
    GROK_API_KEY: undefined,
    FREE_AI_FALLBACK: 'false'
  }, () => {
    assert.equal(ai.resolveXai().configured, true);
    assert.equal(ai.resolveProvider().id, 'xai');
    assert.equal(ai.getAIConfig().provider, 'xai');
    assert.equal(ai.getAIConfig().xaiKeyPresent, true);
  });

  withEnv({
    XAI_API_KEY: undefined,
    GROQ_API_KEY: groqKey,
    GROK_API_KEY: undefined,
    FREE_AI_FALLBACK: 'false'
  }, () => {
    assert.equal(ai.resolveXai().configured, false);
    assert.equal(ai.resolveProvider().id, 'groq');
  });

  withEnv({
    XAI_API_KEY: undefined,
    GROQ_API_KEY: undefined,
    GROK_API_KEY: undefined,
    FREE_AI_FALLBACK: 'true'
  }, () => {
    assert.equal(ai.resolveProvider().id, 'pollinations');
    assert.equal(ai.isAIConfigured(), true);
  });

  withEnv({
    XAI_API_KEY: undefined,
    GROQ_API_KEY: undefined,
    GROK_API_KEY: undefined,
    FREE_AI_FALLBACK: 'false'
  }, () => {
    assert.equal(ai.isAIConfigured(), false);
  });
});

test('legacy GROK_API_KEY is routed by key prefix', () => {
  withEnv({
    XAI_API_KEY: undefined,
    GROQ_API_KEY: undefined,
    GROK_API_KEY: 'xai-' + 'c'.repeat(30),
    FREE_AI_FALLBACK: 'false'
  }, () => {
    assert.equal(ai.resolveProvider().id, 'xai');
  });

  withEnv({
    XAI_API_KEY: undefined,
    GROQ_API_KEY: undefined,
    GROK_API_KEY: 'gsk_' + 'd'.repeat(30),
    FREE_AI_FALLBACK: 'false'
  }, () => {
    assert.equal(ai.resolveProvider().id, 'groq');
  });
});

test('distance between two points is computed with the haversine formula', () => {
  const kigali = findLocation('Kigali');
  const gasabo = findLocation('Gasabo');
  assert.ok(kigali && gasabo);

  const km = haversineKm(kigali.lat, kigali.lng, gasabo.lat, gasabo.lng);
  assert.ok(km > 40 && km < 60, `unexpected distance: ${km}`);

  // The same point is zero kilometres away, and a missing point is unknown.
  assert.equal(haversineKm(kigali.lat, kigali.lng, kigali.lat, kigali.lng), 0);
  assert.equal(haversineKm(null, kigali.lng, gasabo.lat, gasabo.lng), null);
});

test('coordinate validation rejects impossible positions', () => {
  assert.equal(isValidCoordinate(-1.94, 30.06), true);
  assert.equal(isValidCoordinate('abc', 30.06), false);
  assert.equal(isValidCoordinate(200, 30.06), false);
  assert.equal(isValidCoordinate(-1.94, null), false);
});

test('known areas resolve to coordinates and unknown ones do not', () => {
  const coords = locationCoordinates('Gasabo');
  assert.ok(coords);
  assert.ok(Math.abs(coords.latitude + 1.4546) < 0.001);
  assert.equal(locationCoordinates('Atlantis'), null);
  assert.equal(findLocation('kigali').name, 'Kigali');
});

test('a GPS fix is matched to the closest Rwandan area', () => {
  const near = nearestLocation(-1.95, 30.06);
  assert.ok(near);
  assert.equal(near.name, 'Kigali');
  assert.ok(near.distanceKm < 5);
  assert.equal(nearestLocation(null, null), null);
});

test('the nearby radius is clamped to a sane range', () => {
  assert.equal(normalizeRadiusKm(undefined), 25);
  assert.equal(normalizeRadiusKm('10'), 10);
  assert.equal(normalizeRadiusKm('0'), 25);
  assert.equal(normalizeRadiusKm('-5'), 25);
  assert.equal(normalizeRadiusKm('100000'), 500);
});

test('every listed area has usable coordinates', () => {
  assert.ok(RWANDA_LOCATIONS.length > 15);
  for (const loc of RWANDA_LOCATIONS) {
    assert.equal(isValidCoordinate(loc.lat, loc.lng), true, loc.name);
    assert.ok(loc.name && typeof loc.name === 'string');
  }
});

test('role metadata is canonical and descriptive', () => {
  assert.equal(roleMeta('seller').role, 'SELLER');
  assert.equal(roleMeta('seller').label, 'Seller');
  assert.match(roleMeta('SELLER').description, /Business owner/);
  assert.equal(roleMeta('admin').label, 'Admin');
  assert.equal(roleMeta('client').label, 'Client');
  assert.equal(roleMeta(undefined).role, 'UNKNOWN');
  assert.match(roleMeta(null).description, /role information is not available/);
});

test('public role payloads never inherit a raw role value', () => {
  const seller = publicRole('SELLER', { id: 'u1', role: 'seller', businessType: 'Fashion' });
  assert.equal(seller.role, 'SELLER');
  assert.equal(seller.roleLabel, 'Seller');
  assert.equal(seller.businessType, 'Fashion');
  assert.ok(seller.roleDescription);

  const listed = publicRoles([{ id: 'u2', role: 'ADMIN' }, { id: 'u3', role: 'garbage' }]);
  assert.equal(listed[0].roleLabel, 'Admin');
  assert.equal(listed[1].role, 'UNKNOWN');
  assert.equal(listed[1].roleLabel, 'Member');
});

test('JobLog access is limited to job-only employees and Publistic publishers', () => {
  const employee = { id: 'u1', role: 'CLIENT', businessType: 'JOBLOG_SEEKER' };
  const seller = { id: 'u2', role: 'SELLER', businessType: null };
  const admin = { id: 'u3', role: 'ADMIN', businessType: null };
  const buyer = { id: 'u4', role: 'CLIENT', businessType: null };

  assert.equal(isJobOnlyUser(employee), true);
  assert.equal(isJobOnlyUser(seller), false);
  assert.equal(isJobPublisher(seller), true);
  assert.equal(isJobPublisher(admin), true);
  assert.equal(isJobPublisher(employee), false);

  assert.equal(canUseJobLog(employee), true);
  assert.equal(canUseJobLog(seller), true);
  assert.equal(canUseJobLog(admin), true);
  assert.equal(canUseJobLog(buyer), false);
  assert.equal(canUseJobLog(null), false);

  assert.equal(jobRole(employee), 'seeker');
  assert.equal(jobRole(seller), 'employer');
  assert.equal(jobRole(buyer), 'seeker');
});

test('webhook references normalize identically for idempotency', () => {
  assert.equal(normalizeReference('  PAY-123  '), 'PAY-123');
  assert.equal(normalizeReference(null), '');
  assert.equal(normalizeReference('a'.repeat(200)).length, 180);
  assert.equal(normalizeReference('  PAY-123  '), normalizeReference('PAY-123'));
});

test('registration accepts only real 078/079/072/073 mobile numbers', () => {
  for (const phone of ['0788123456', '0798123456', '0728123456', '0738123456', '+250788123456']) {
    assert.equal(isRealRwPhone(phone), true, phone);
  }
  for (const phone of [
    '0778123456', '0748123456', '07881234', '07881234567',
    '078abc1234', '078-abc-1234', '0780000000', '0781111111',
    '0781234567', '0789876543', '0781212121', ''
  ]) {
    assert.equal(isRealRwPhone(phone), false, phone);
  }
});

test('verification email carries both the code and the single-use link', () => {
  withEnv({ BASE_URL: 'https://example.rw', APP_URL: undefined }, () => {
    const token = 'a'.repeat(64);
    const mail = buildVerificationEmail({ name: 'Jane', email: 'jane@example.rw' }, '482913', token);
    assert.match(mail.subject, /Emeza imeri/);
    assert.ok(mail.html.includes('482913'));
    assert.ok(mail.html.includes(token));
    assert.equal(mail.verifyUrl, `https://example.rw/api/auth/verify-email?token=${token}`);
  });
});

test('no SMS gateway service is part of account verification', () => {
  assert.throws(() => require('../src/services/sms'), /Cannot find module/);
});

test('Google OAuth state is signed, purpose-bound and expiring', () => {
  withEnv({ JWT_SECRET: 'test-jwt-secret-long-enough-1234567890' }, () => {
    const token = signGoogleState({ state: 'nonce', codeVerifier: 'verifier', exp: Date.now() + 60000 }, 'google-oauth-flow');
    const parsed = readGoogleState(token, 'google-oauth-flow');
    assert.equal(parsed.state, 'nonce');
    assert.equal(parsed.codeVerifier, 'verifier');
    assert.equal(readGoogleState(token, 'google-signup'), null);
    assert.equal(readGoogleState(token.slice(0, -1) + 'x', 'google-oauth-flow'), null);
  });
});

test('email code confirmation rejects incorrect codes and only activates on match', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../src/routes/auth.js'), 'utf8');
  assert.match(src, /hashVerificationValue\(code, 'email-code'\)/);
  assert.match(src, /safeEqual\(pending\.code, suppliedHash\)/);
  assert.match(src, /confirmationCode: hashVerificationValue\(emailToken, 'email-link'\)/);
  assert.match(src, /resetToken: hashVerificationValue\(token, 'password-reset'\)/);
  assert.match(src, /const \{ activated, user: current \} = await activateIfVerified\(user\.id\);/);
  assert.match(src, /response\.activated = true;/);
});

test('incoming warnings use fixed, non-sensitive explanations', () => {
  const warning = buildIncomingWarning({ source: 'paypack', reason: 'invalid_signature' });
  assert.equal(warning.type, 'warning');
  assert.equal(warning.title, 'Unrecognized information received');
  assert.match(warning.message, /Paypack: The sender could not be verified\. No changes were made\./);
  assert.equal(warning.link, '/dashboard#notifications');
  for (const message of Object.values(REASON_MESSAGES)) {
    assert.ok(!/(token|secret|password|signature value|raw payload)/i.test(message), message);
  }
});

test('unknown incoming reasons never echo raw values back to users', () => {
  const warning = buildIncomingWarning({
    source: '<script>alert(1)</script>',
    reason: 'SECRET_TOKEN_abc123'
  });
  assert.equal(warning.message, 'An external service: The incoming information was not recognized. No changes were made.');
  assert.ok(!warning.message.includes('SECRET'));
  assert.ok(!warning.message.includes('script'));
  assert.ok(!warning.message.includes('abc123'));
});

