// ============================================
// AUTH MIDDLEWARE - Kubungabunga amakuru y'abakoresha
// ============================================
const jwt = require('jsonwebtoken');
const prisma = require('../prisma');
const { isJobScopedUser } = require('../utils/roles');

// SECURITY: never fall back to a hard-coded secret. A predictable JWT secret
// allows anyone to forge an ADMIN token. Fail fast at startup if the secret is
// missing, too short, or one of the old insecure defaults.
const INSECURE_JWT_SECRETS = new Set([
  'publistic-secret-key',
  'publistic-secret',
  'secret',
  'jwt-secret',
  'changeme',
  'change-me'
]);

function requireJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (typeof secret !== 'string' || secret.trim() === '') {
    throw new Error(
      '[auth] JWT_SECRET is required. Generate a strong secret (32+ characters) and add it to .env before starting the server.'
    );
  }
  if (INSECURE_JWT_SECRETS.has(secret.trim().toLowerCase()) || secret.length < 32) {
    throw new Error(
      '[auth] JWT_SECRET is insecure. Use a random secret of at least 32 characters (not a fallback/default value).'
    );
  }
  return secret;
}

const JWT_SECRET = requireJwtSecret();
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function isApiRequest(req) {
  const url = (req.originalUrl || req.url || req.path || '').toLowerCase();
  const accept = (req.headers.accept || '').toLowerCase();
  const xRequestedWith = (req.headers['x-requested-with'] || '').toLowerCase();

  const isApiPath = url.startsWith('/api/') || url.includes('/api/');
  const wantsJson = accept.includes('application/json') || accept.includes('+json');

  return isApiPath || wantsJson || xRequestedWith === 'xmlhttprequest';
}

function authCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PRODUCTION,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/'
  };
}

function setAuthCookie(res, token) {
  res.cookie('token', token, authCookieOptions());
}

function clearAuthCookie(res) {
  res.clearCookie('token', { ...authCookieOptions(), maxAge: undefined });
}

// Middleware: uburind bw'urubuga -umenye icyo ukoresha.
// The role is re-read from the database on every request so a role change,
// deactivation or soft-delete takes effect immediately (the JWT role alone
// could otherwise stay stale for up to 7 days).
async function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '') || req.cookies.token;

  if (!token) {
    if (isApiRequest(req)) {
      return res.status(401).json({ error: 'Please login first' });
    }
    return res.redirect('/login');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch (error) {
    if (isApiRequest(req)) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    return res.redirect('/login');
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { id: true, role: true, isActive: true, deletedAt: true, businessType: true }
    });

    if (!user || user.deletedAt || !user.isActive) {
      if (isApiRequest(req)) {
        return res.status(401).json({ error: 'Account is inactive or no longer exists' });
      }
      return res.redirect('/login');
    }

    if (isJobScopedUser(user)) {
      if (isApiRequest(req)) {
        return res.status(403).json({ error: 'This account is for JobLog only.' });
      }
      return res.redirect('/joblog?notice=job-only');
    }

    req.userId = user.id;
    req.userRole = user.role;
    return next();
  } catch (error) {
    console.error('[auth] session lookup failed:', error.message);
    if (isApiRequest(req)) {
      return res.status(503).json({ error: 'Unable to verify session right now' });
    }
    return res.redirect('/login');
  }
}

// Middleware: admin gusa
function adminMiddleware(req, res, next) {
  if (req.userRole !== 'ADMIN') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

// Middleware: role yihariye gusa (ADMIN | SELLER | CLIENT)
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.userRole || !roles.includes(req.userRole)) {
      return res.status(403).json({ error: 'You are not authorized to access this resource' });
    }
    next();
  };
}

// Middleware: seller cyangwa admin gusa (for dashboard/seller views)
const sellerMiddleware = requireRole('SELLER', 'ADMIN');

// Helper: Generate JWT token
function generateToken(user) {
  return jwt.sign(
    { userId: user.id, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

module.exports = {
  authMiddleware,
  adminMiddleware,
  requireRole,
  sellerMiddleware,
  generateToken,
  JWT_SECRET,
  setAuthCookie,
  clearAuthCookie,
  authCookieOptions,
  isJobScopedUser
};
