// ============================================
// AUTH ROUTES - Kwiyandikisha no Kwinjira
// ============================================
const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { generateToken, authMiddleware, setAuthCookie, clearAuthCookie } = require('../middleware/auth');
const { isJobScopedUser } = require('../utils/roles');
const {
  sendPasswordResetEmail,
  sendVerificationEmail,
  emailConfigured
} = require('../services/mailer');
const { uniqueSlug, referralCode: makeReferralCode } = require('../utils/slug');
const {
  isEmail,
  isRealRwPhone,
  normalizeRwPhone,
  isNonEmptyString,
  isSafeMediaReference
} = require('../utils/validate');
const { isValidCoordinate } = require('../utils/locations');
const { setUserCoordinates, clearUserCoordinates } = require('../services/location');

const prisma = require('../prisma');

async function generateUniqueReferralCode(name) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = makeReferralCode(name);
    const existing = await prisma.user.findUnique({ where: { referralCode: code }, select: { id: true } });
    if (!existing) return code;
  }
  return `PUB${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

const EMAIL_CODE_TTL_MS = 30 * 60 * 1000;
const EMAIL_LINK_TTL_MS = 24 * 60 * 60 * 1000;

// Cryptographically secure 6-digit OTP. Math.random() is predictable and
// must never be used for confirmation codes.
function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function generateEmailToken() {
  return crypto.randomBytes(32).toString('hex');
}

async function saveEmailCode(userId, code, expiry) {
  await prisma.$executeRawUnsafe(
    'UPDATE "User" SET "emailCode" = ?, "emailCodeExpiry" = ? WHERE "id" = ?',
    code,
    expiry,
    userId
  );
}

async function readEmailCode(userId) {
  const rows = await prisma.$queryRawUnsafe(
    'SELECT "emailCode" AS code, "emailCodeExpiry" AS expiry FROM "User" WHERE "id" = ?',
    userId
  );
  return rows.length ? rows[0] : null;
}

async function clearEmailCode(userId) {
  await prisma.$executeRawUnsafe(
    'UPDATE "User" SET "emailCode" = NULL, "emailCodeExpiry" = NULL WHERE "id" = ?',
    userId
  );
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    status: user.status,
    emailConfirmed: user.emailConfirmed,
    businessName: user.businessName,
    walletBalance: user.walletBalance,
    freeTrialExpiry: user.freeTrialExpiry,
    storeSlug: user.storeSlug,
    referralCode: user.referralCode
  };
}

// Admins are alerted in the notification feed only after email verification.
async function notifyAdminsOfNewAccount(user) {
  try {
    const admins = await prisma.user.findMany({
      where: { role: 'ADMIN', deletedAt: null },
      select: { id: true }
    });
    if (!admins.length) return;
    const registeredAt = user.createdAt
      ? new Date(user.createdAt).toISOString()
      : new Date().toISOString();
    const message = `New account verified: ${user.name || 'Unnamed user'} | role: ${user.role || 'SELLER'} | email: ${user.email} | phone: ${user.phone || 'not provided'} | registered: ${registeredAt} UTC. Review in the admin panel.`;
    await prisma.notification.createMany({
      data: admins.map((admin) => ({
        userId: admin.id,
        title: 'New account verified',
        message,
        type: 'system',
        link: '/admin?tab=users'
      }))
    });
  } catch (error) {
    console.error('[ADMIN NOTIFY] new account alert failed:', error.message);
  }
}

async function activateIfVerified(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.status !== 'UNVERIFIED' || !user.emailConfirmed) {
    return { activated: false, user };
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      status: 'VERIFIED',
      isActive: true,
      confirmationCode: null,
      confirmationExpiry: null
    }
  });
  await clearEmailCode(userId);
  await notifyAdminsOfNewAccount(updated);
  return { activated: true, user: updated };
}

// POST /api/auth/register - Kwiyandikisha
router.post('/register', async (req, res) => {
  try {
    const { name, email, phone, password, businessName, businessType, location, interests, role, referralCode } = req.body;

    // Phone numbers must be real-looking Rwandan mobile numbers; no SMS is sent.
    if (!isNonEmptyString(name, 120) || !isEmail(email) || !isRealRwPhone(phone) || typeof password !== 'string') {
      return res.status(400).json({ error: 'A valid name, email, Rwandan phone number (078/079/072/073) and password are required' });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }
    if (password.length > 128) {
      return res.status(400).json({ error: 'Password is too long' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPhone = normalizeRwPhone(phone);

    // Account type: SELLER (default) or CLIENT
    const accountRole = role === 'CLIENT' ? 'CLIENT' : 'SELLER';
    const isSeller = accountRole === 'SELLER';

    // Check if email or phone already exists
    const existingEmail = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingEmail) {
      return res.status(400).json({ error: 'Email is already registered' });
    }

    const existingPhone = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
    if (existingPhone) {
      return res.status(400).json({ error: 'Phone number is already registered' });
    }

    // Resolve the referrer before creating the account (silently ignored when
    // the code is unknown, so registration never leaks which codes exist).
    let referrer = null;
    if (isSeller && typeof referralCode === 'string' && referralCode.trim()) {
      referrer = await prisma.user.findFirst({
        where: { referralCode: referralCode.trim().toUpperCase(), role: 'SELLER', deletedAt: null },
        select: { id: true }
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Email-only verification: a strong 6-digit code (30 min) and a random
    // single-use link (24h) are delivered together to the user's own inbox.
    const isProduction = process.env.NODE_ENV === 'production';
    const canEmail = emailConfigured();
    if (isProduction && !canEmail) {
      return res.status(503).json({
        error: 'Email verification is not configured. Set EMAIL_HOST, EMAIL_USER and EMAIL_PASS.'
      });
    }

    const emailToken = generateEmailToken();
    const emailCode = generateOtp();
    const confirmationExpiry = new Date(Date.now() + EMAIL_LINK_TTL_MS);
    const emailCodeExpiry = new Date(Date.now() + EMAIL_CODE_TTL_MS);

    const sent = canEmail
      ? await sendVerificationEmail({ name, email: normalizedEmail }, emailCode, emailToken)
      : { ok: false };
    if (isProduction && !sent.ok) {
      return res.status(502).json({ error: 'Could not send the verification email. Please try again.' });
    }

    // 7-day free trial - SELLER accounts get full posting access automatically.
    // CLIENT accounts only browse the marketplace (no trial needed).
    const freeTrialExpiry = isSeller ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) : null;

    const storeSlug = isSeller
      ? await uniqueSlug(prisma, 'user', businessName || name, 'storeSlug')
      : null;
    const ownReferralCode = isSeller ? await generateUniqueReferralCode(businessName || name) : null;

    // Create user
    const user = await prisma.user.create({
      data: {
        name: name.trim().slice(0, 120),
        email: normalizedEmail,
        phone: normalizedPhone,
        password: hashedPassword,
        role: accountRole,
        businessName: (businessName || '').toString().trim().slice(0, 160),
        businessType: (businessType || '').toString().trim().slice(0, 80),
        location: (location || '').toString().trim().slice(0, 120),
        interests: (interests || '').toString().trim().slice(0, 500),
        walletBalance: 0,
        dailyDeduction: 0,
        freeTrialExpiry,
        status: 'UNVERIFIED',
        confirmationCode: emailToken,
        confirmationExpiry,
        emailConfirmed: false,
        storeSlug,
        referralCode: ownReferralCode,
        referredById: referrer ? referrer.id : null
      }
    });

    if (referrer) {
      await prisma.referral.create({
        data: {
          referrerId: referrer.id,
          refereeId: user.id,
          code: referralCode.trim().toUpperCase(),
          status: 'pending'
        }
      }).catch((err) => console.error('[REFERRAL] create failed:', err.message));
    }

    // Only a real browser GPS fix may place the account on the map. A typed
    // area name is never converted into fake coordinates.
    if (isValidCoordinate(req.body.latitude, req.body.longitude)) {
      await setUserCoordinates(user.id, Number(req.body.latitude), Number(req.body.longitude));
    }
    await saveEmailCode(user.id, emailCode, emailCodeExpiry);

    // Create initial transaction (free trial - sellers only)
    if (isSeller) {
      await prisma.transaction.create({
        data: {
          userId: user.id,
          amount: 0,
          type: 'bonus',
          description: '7-day free trial activated - full access without subscription',
          status: 'completed',
          provider: 'system'
        }
      });
    }

    // No session is issued until the email code or link is confirmed.
    // devCode/devLink exist only outside production for local tests.
    const devCode = isProduction ? null : emailCode;
    const devLink = isProduction
      ? null
      : `${(process.env.BASE_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')}/api/auth/verify-email?token=${emailToken}`;

    res.status(202).json({
      success: true,
      pendingVerification: true,
      message: 'Account created. Use the code or the single-use link sent to your email to activate it.',
      user: publicUser(user),
      verification: {
        email: normalizedEmail,
        emailSent: canEmail,
        devCode,
        devLink
      }
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Failed to create account' });
  }
});

// POST /api/auth/login - Kwinjira
router.post('/login', async (req, res) => {
  try {
    const loginValue = typeof req.body.email === 'string' ? req.body.email.trim() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!loginValue || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const normalizedEmail = loginValue.toLowerCase();

    // Find user by email or phone
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: normalizedEmail },
          { phone: loginValue }
        ]
      }
    });

    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (user.status === 'UNVERIFIED') {
      return res.status(403).json({
        error: 'Confirm your email with the code or link we sent before logging in.',
        verificationRequired: true,
        email: user.email
      });
    }

    if (!user.isActive) {
      return res.status(401).json({ error: 'Account is deactivated. Please contact support.' });
    }

    // Check password
    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (isJobScopedUser(user)) {
      return res.status(403).json({ error: 'This is a JobLog employee account. Sign in from JobLog, not Publistic.' });
    }

    // Generate token
    const token = generateToken(user);
    const activeNow = new Date();
    await prisma.user.update({ where: { id: user.id }, data: { updatedAt: activeNow } }).catch(() => {});

    setAuthCookie(res, token);

    res.json({
      success: true,
      message: 'Welcome back, ' + user.name + '!',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        businessName: user.businessName,
        walletBalance: user.walletBalance,
        role: user.role,
        updatedAt: activeNow.toISOString()
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Unable to login right now. Please try again.' });
  }
});

// POST /api/auth/logout - Gusohoka
router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ success: true, message: 'Logged out' });
});

// GET /api/auth/verify-email - single-use link that activates a new account.
router.get('/verify-email', async (req, res) => {
  const fail = (message) => res.status(400).send(`<p style="font-family:system-ui;padding:32px">${message} <a href="/register">Back to registration</a></p>`);
  try {
    const token = String(req.query.token || '').trim();
    if (!/^[a-f0-9]{64}$/.test(token)) return fail('Invalid verification link.');

    const user = await prisma.user.findFirst({ where: { confirmationCode: token } });
    if (!user) return fail('Verification link is no longer valid. Request a new one.');
    if (user.confirmationExpiry && user.confirmationExpiry < new Date()) {
      return fail('Verification link expired. Request a new one.');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { emailConfirmed: true, confirmationCode: null, confirmationExpiry: null }
    });
    const { activated } = await activateIfVerified(user.id);
    return res.redirect(activated
      ? '/login?verified=1'
      : `/register?emailVerified=1&email=${encodeURIComponent(user.email || '')}`);
  } catch (error) {
    console.error('Verify email error:', error);
    return fail('Could not verify your email. Please try again.');
  }
});

// POST /api/auth/confirm-email - confirm with the 6-digit code from the email.
router.post('/confirm-email', async (req, res) => {
  try {
    const identifier = String(req.body.email || req.body.phone || '').trim();
    const code = String(req.body.code || '').trim();
    if (!identifier || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Email and the 6-digit confirmation code are required' });
    }

    const user = await prisma.user.findFirst({
      where: { OR: [{ email: identifier.toLowerCase() }, { phone: identifier }] }
    });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.emailConfirmed) return res.json({ success: true, message: 'Email already confirmed', activated: user.status !== 'UNVERIFIED' });

    const pending = await readEmailCode(user.id);
    if (!pending || !pending.code || !pending.expiry) {
      return res.status(400).json({ error: 'No confirmation pending. Please request a new one.' });
    }
    if (new Date(pending.expiry) < new Date()) {
      return res.status(400).json({ error: 'Code expired. Request a new one.' });
    }
    if (String(pending.code) !== code) {
      return res.status(400).json({ error: 'Your code is incorrect' });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { emailConfirmed: true, confirmationCode: null, confirmationExpiry: null }
    });
    const { activated, user: current } = await activateIfVerified(user.id);
    const response = { success: true, message: 'Email confirmed!' };
    if (activated) {
      const token = generateToken(current);
      setAuthCookie(res, token);
      response.activated = true;
      response.token = token;
      response.user = publicUser(current);
      response.redirect = current.role === 'CLIENT' ? '/client' : '/dashboard';
    }
    res.json(response);
  } catch (error) {
    console.error('Confirm email error:', error);
    res.status(500).json({ error: 'Failed to confirm email' });
  }
});

// POST /api/auth/resend-verification - resend the email code and link.
async function resendVerification(req, res) {
  try {
    const identifier = String(req.body.email || req.body.phone || '').trim();
    if (!identifier) return res.status(400).json({ error: 'Email is required' });
    const user = await prisma.user.findFirst({
      where: { OR: [{ email: identifier.toLowerCase() }, { phone: normalizeRwPhone(identifier) }] }
    });
    if (!user) return res.status(404).json({ error: 'Account not found' });
    if (user.status !== 'UNVERIFIED') return res.json({ success: true, message: 'Account already verified' });

    const isProduction = process.env.NODE_ENV === 'production';
    const canEmail = emailConfigured();
    if (isProduction && !canEmail) {
      return res.status(503).json({ error: 'Email verification is not configured.' });
    }

    const emailToken = generateEmailToken();
    const emailCode = generateOtp();
    await prisma.user.update({
      where: { id: user.id },
      data: { confirmationCode: emailToken, confirmationExpiry: new Date(Date.now() + EMAIL_LINK_TTL_MS) }
    });
    await saveEmailCode(user.id, emailCode, new Date(Date.now() + EMAIL_CODE_TTL_MS));

    if (canEmail) {
      const sent = await sendVerificationEmail(user, emailCode, emailToken);
      if (isProduction && !sent.ok) return res.status(502).json({ error: 'Could not resend the verification email.' });
    }

    const response = { success: true, message: 'Verification code and link resent to your email' };
    if (!isProduction) {
      response.devCode = emailCode;
      response.devLink = `${(process.env.BASE_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')}/api/auth/verify-email?token=${emailToken}`;
    }
    res.json(response);
  } catch (error) {
    console.error('Resend verification error:', error);
    res.status(500).json({ error: 'Failed to resend verification' });
  }
}

router.post('/resend-verification', resendVerification);
router.post('/resend-confirmation', (req, res) => {
  req.body.email = req.body.email || req.body.phone;
  return resendVerification(req, res);
});

// POST /api/auth/forgot-password - Yibagiwe ijambobanga
router.post('/forgot-password', async (req, res) => {
  try {
    const loginValue = typeof req.body.email === 'string' ? req.body.email.trim() : '';

    if (!loginValue) {
      return res.status(400).json({ error: 'Email ni ya ngombwa' });
    }

    const normalizedEmail = loginValue.toLowerCase();
    const user = await prisma.user.findFirst({
      where: { OR: [{ email: normalizedEmail }, { phone: loginValue }] }
    });

    // Always respond the same way to avoid leaking which emails exist.
    if (!user) {
      return res.json({ success: true, message: 'Niba iyo imeri ibaho, turamutwohereje ijambobanga rishya.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await prisma.user.update({
      where: { id: user.id },
      data: { resetToken: token, resetTokenExpiry: expiry }
    });

    // Respond immediately and send the email in the background so an
    // unreachable SMTP server can never leave the button spinning.
    const baseUrl = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
    const devLink = process.env.NODE_ENV !== 'production'
      ? `${baseUrl}/reset-password?token=${token}`
      : null;
    sendPasswordResetEmail(user, token).catch(() => {});

    const response = {
      success: true,
      message: 'Twabonye ibyo wasabye: kanda kuri link twayohereje kuri email yawe ugahindura ijambobanga.'
    };
    if (devLink) response.devLink = devLink;
    return res.json(response);
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Ntabasha gushyiraho ijambobanga rishya. Ongera ugerageze.' });
  }
});

// POST /api/auth/reset-password - Gushyiraho ijambobanga rishya
router.post('/reset-password', async (req, res) => {
  try {
    const token = typeof req.body.token === 'string' ? req.body.token : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!token) return res.status(400).json({ error: 'Token ni ya ngombwa' });
    if (!password || password.length < 6) {
      return res.status(400).json({ error: 'Ijambobanga rigomba kuba 6 nibura' });
    }

    const user = await prisma.user.findFirst({ where: { resetToken: token } });

    if (!user || !user.resetTokenExpiry || user.resetTokenExpiry < new Date()) {
      return res.status(400).json({ error: 'Iyi link irwaye cyangwa yarangiye. Saba indi.' });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    await prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword, resetToken: null, resetTokenExpiry: null }
    });

    res.json({ success: true, message: 'Ijambobanga ryahinduwe neza! Kwinjira.' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Ntabasha kuhindura ijambobanga. Ongera ugerageze.' });
  }
});

// GET /api/auth/me - Umucoresha uriho
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        businessName: true,
        businessType: true,
        location: true,
        avatar: true,
        role: true,
        walletBalance: true,
        dailyDeduction: true,
        subscriptionTier: true,
        subscriptionExpiry: true,
        freeTrialExpiry: true,
        language: true,
        createdAt: true,
        updatedAt: true,
        emailConfirmed: true,
        status: true,
        isActive: true,
        isPaused: true,
        interests: true,
        storeSlug: true,
        referralCode: true,
        referredById: true
      }
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

// PUT /api/auth/profile - Guhindura profile
router.put('/profile', authMiddleware, async (req, res) => {
  try {
    const { name, phone, businessName, businessType, location, language, avatar } = req.body;
    const hasFix = req.body.latitude !== undefined || req.body.longitude !== undefined;
    let normalizedPhone = null;

    if (name !== undefined && !isNonEmptyString(name, 120)) {
      return res.status(400).json({ error: 'Name must be between 1 and 120 characters' });
    }
    if (language !== undefined && !['rw', 'en', 'fr'].includes(language)) {
      return res.status(400).json({ error: 'Language must be rw, en or fr' });
    }
    if (avatar !== undefined && avatar !== null && avatar !== '' && !isSafeMediaReference(avatar)) {
      return res.status(400).json({ error: 'Avatar must be an uploaded file or a valid URL' });
    }
    if (hasFix && !isValidCoordinate(req.body.latitude, req.body.longitude)) {
      return res.status(400).json({ error: 'Invalid coordinates' });
    }
    if (phone !== undefined) {
      if (!isRealRwPhone(phone)) {
        return res.status(400).json({ error: 'Enter a valid Rwandan phone number (07xxxxxxxx).' });
      }
      normalizedPhone = normalizeRwPhone(phone);
      const taken = await prisma.user.findFirst({
        where: { phone: normalizedPhone, id: { not: req.userId } },
        select: { id: true }
      });
      if (taken) return res.status(400).json({ error: 'Phone number is already registered' });
    }

    const current = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { phone: true, location: true }
    });

    const user = await prisma.user.update({
      where: { id: req.userId },
      data: {
        ...(name && { name: name.trim() }),
        ...(businessName !== undefined && { businessName: String(businessName).trim().slice(0, 160) }),
        ...(businessType !== undefined && { businessType: String(businessType).trim().slice(0, 80) }),
        ...(location !== undefined && { location: String(location).trim().slice(0, 120) }),
        ...(language && { language }),
        ...(normalizedPhone && normalizedPhone !== current.phone
          ? { phone: normalizedPhone, phoneConfirmed: false }
          : {}),
        ...(avatar !== undefined && { avatar: avatar || null })
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        businessName: true,
        businessType: true,
        location: true,
        avatar: true,
        language: true,
        walletBalance: true,
        storeSlug: true,
        referralCode: true
      }
    });

    // Only a real GPS fix sets a map position. Changing the typed area without
    // a fresh fix removes stale coordinates instead of inventing new ones.
    let coordinates = null;
    if (hasFix) {
      coordinates = { latitude: Number(req.body.latitude), longitude: Number(req.body.longitude) };
      await setUserCoordinates(req.userId, coordinates.latitude, coordinates.longitude);
    } else if (location !== undefined && location !== current.location) {
      await clearUserCoordinates(req.userId);
    }

    res.json({ success: true, user: { ...user, ...(coordinates ? { coordinates } : {}) } });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

module.exports = router;
