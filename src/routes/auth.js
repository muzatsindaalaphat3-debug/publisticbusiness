// ============================================
// AUTH ROUTES - Kwiyandikisha no Kwinjira
// ============================================
const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { generateToken, authMiddleware, setAuthCookie, clearAuthCookie } = require('../middleware/auth');
const { sendPasswordResetEmail, sendConfirmationCodeEmail } = require('../services/mailer');
const { uniqueSlug, referralCode: makeReferralCode } = require('../utils/slug');
const { isEmail, isRwPhone, normalizeRwPhone, isNonEmptyString, isSafeMediaReference } = require('../utils/validate');
const { isValidCoordinate, locationCoordinates } = require('../utils/locations');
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

// Cryptographically secure 6-digit OTP. Math.random() is predictable and
// must never be used for confirmation/login codes.
function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

// POST /api/auth/register - Kwiyandikisha
router.post('/register', async (req, res) => {
  try {
    const { name, email, phone, password, businessName, businessType, location, interests, role, referralCode } = req.body;

    // Check required fields
    if (!isNonEmptyString(name, 120) || !isEmail(email) || !isRwPhone(phone) || typeof password !== 'string') {
      return res.status(400).json({ error: 'A valid name, email, Rwandan phone number and password are required' });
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

    // Email confirmation code (24h expiry)
    const confirmationCode = generateOtp();
    const confirmationExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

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
        confirmationCode,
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

    // Give the new account a position on the map so the marketplace can show
    // nearby sellers straight away.
    if (isValidCoordinate(req.body.latitude, req.body.longitude)) {
      await setUserCoordinates(user.id, Number(req.body.latitude), Number(req.body.longitude));
    } else {
      const derived = locationCoordinates(user.location);
      if (derived) await setUserCoordinates(user.id, derived.latitude, derived.longitude);
    }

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

    // Send the confirmation email in the background. Signup must never wait
    // on SMTP (an unreachable mail server used to leave the form "loading").
    const devCode = process.env.NODE_ENV !== 'production' ? confirmationCode : null;
    sendConfirmationCodeEmail(user, confirmationCode).catch(() => {});

    // Generate token
    const token = generateToken(user);

    setAuthCookie(res, token);

    const responsePayload = {
      success: true,
      message: isSeller
        ? 'Account created! You now have 7 days of free trial. Welcome to Publistic Business.'
        : 'Account created! Welcome to the Publistic marketplace.',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        businessName: user.businessName,
        walletBalance: user.walletBalance,
        freeTrialExpiry: user.freeTrialExpiry,
        storeSlug: user.storeSlug,
        referralCode: user.referralCode
      }
    };
    if (devCode) responsePayload.devCode = devCode;
    res.json(responsePayload);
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

    if (!user.isActive) {
      return res.status(401).json({ error: 'Account is deactivated. Please contact support.' });
    }

    // Check password
    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Generate token
    const token = generateToken(user);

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
        role: user.role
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

// POST /api/auth/confirm-email -emeza imeri
router.post('/confirm-email', async (req, res) => {
  try {
    const { email, code } = req.body;
    if (!email || !code) return res.status(400).json({ error: 'Email and confirmation code are required' });

    const user = await prisma.user.findFirst({ where: { OR: [{ email: email.toLowerCase() }, { phone: email }] } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.emailConfirmed) return res.json({ success: true, message: 'Email already confirmed' });
    if (!user.confirmationCode || !user.confirmationExpiry) {
      return res.status(400).json({ error: 'No confirmation pending. Please request a new code.' });
    }
    if (user.confirmationExpiry < new Date()) {
      return res.status(400).json({ error: 'Confirmation code expired. Please resend.' });
    }
    if (String(user.confirmationCode) !== String(code)) {
      return res.status(400).json({ error: 'Invalid confirmation code' });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { emailConfirmed: true, confirmationCode: null, confirmationExpiry: null }
    });
    res.json({ success: true, message: 'Email confirmed!' });
  } catch (error) {
    console.error('Confirm email error:', error);
    res.status(500).json({ error: 'Failed to confirm email' });
  }
});

// POST /api/auth/resend-confirmation - ohereza code n'ubwo
router.post('/resend-confirmation', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const normalizedEmail = email.toLowerCase();
    const user = await prisma.user.findFirst({ where: { OR: [{ email: normalizedEmail }, { phone: email }] } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.emailConfirmed) return res.json({ success: true, message: 'Email is already confirmed' });

    const code = generateOtp();
    await prisma.user.update({
      where: { id: user.id },
      data: { confirmationCode: code, confirmationExpiry: new Date(Date.now() + 24 * 60 * 60 * 1000) }
    });

    const devCode = process.env.NODE_ENV !== 'production' ? code : null;
    sendConfirmationCodeEmail(user, code).catch(() => {});
    const resp = { success: true, message: 'Confirmation code resent' };
    if (devCode) resp.devCode = devCode;
    res.json(resp);
  } catch (error) {
    console.error('Resend confirmation error:', error);
    res.status(500).json({ error: 'Failed to resend confirmation' });
  }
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
    const { name, businessName, businessType, location, language, avatar } = req.body;
    const hasFix = req.body.latitude !== undefined || req.body.longitude !== undefined;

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

    const user = await prisma.user.update({
      where: { id: req.userId },
      data: {
        ...(name && { name: name.trim() }),
        ...(businessName !== undefined && { businessName: String(businessName).trim().slice(0, 160) }),
        ...(businessType !== undefined && { businessType: String(businessType).trim().slice(0, 80) }),
        ...(location !== undefined && { location: String(location).trim().slice(0, 120) }),
        ...(language && { language }),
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

    // Store the GPS fix so buyers can find this seller by distance. When the
    // seller only picked a known area, its coordinates are used instead.
    let coordinates = null;
    if (hasFix) {
      coordinates = { latitude: Number(req.body.latitude), longitude: Number(req.body.longitude) };
    } else if (location !== undefined) {
      const derived = locationCoordinates(user.location);
      if (derived) {
        coordinates = derived;
      } else if (!user.location) {
        // The seller cleared their area: drop the old position too.
        await clearUserCoordinates(req.userId);
      }
    }
    if (coordinates) {
      await setUserCoordinates(req.userId, coordinates.latitude, coordinates.longitude);
    }

    res.json({ success: true, user: { ...user, ...(coordinates ? { coordinates } : {}) } });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

module.exports = router;
