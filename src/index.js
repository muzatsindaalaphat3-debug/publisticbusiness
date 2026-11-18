// ============================================
// PUBLICTIC BUSINESS - Main Server
// ============================================
const path = require('path');
const dns = require('dns');
require('dotenv').config();

// Force IPv4-first DNS resolution for hosts that publish AAAA first on
// networks without IPv6 connectivity.
dns.setDefaultResultOrder('ipv4first');

const express = require('express');
const http = require('http');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const cors = require('cors');

const { securityHeaders, createRateLimiter, corsOptionsDelegate } = require('./middleware/security');
const { authMiddleware, requireRole } = require('./middleware/auth');
const { ensureDefaultPlans } = require('./services/plans');
const prisma = require('./prisma');

const app = express();
const server = http.createServer(app);
const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Behind Render/nginx the real client IP is in X-Forwarded-For.
if (IS_PRODUCTION) app.set('trust proxy', 1);

// --- Security & parsing middleware ---
app.use(securityHeaders);
app.use(cors(corsOptionsDelegate));

app.use(express.json({
  limit: '15mb',
  verify: (req, res, buf) => { req.rawBody = buf; } // Paypack webhook signature
}));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(cookieParser());

const sessionSecret = process.env.SESSION_SECRET || process.env.JWT_SECRET;
if (!sessionSecret || sessionSecret.length < 32) {
  throw new Error('[session] SESSION_SECRET (or JWT_SECRET) must be at least 32 characters.');
}

app.use(session({
  name: 'publistic.sid',
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  proxy: IS_PRODUCTION,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PRODUCTION,
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

// --- Rate limits ---
app.use('/api/auth', createRateLimiter({ name: 'auth', windowMs: 60 * 1000, max: 30 }));
app.use('/api/ai', createRateLimiter({ name: 'ai', windowMs: 60 * 1000, max: 40 }));
app.use('/api/payments', createRateLimiter({ name: 'payments', windowMs: 60 * 1000, max: 60 }));
app.use('/api', createRateLimiter({ name: 'api', windowMs: 60 * 1000, max: 300 }));

// --- Health checks (no auth, no throttling) ---
app.get('/healthz', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
  } catch (error) {
    res.status(503).json({ status: 'degraded', database: 'unavailable' });
  }
});

app.get('/api/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: 'ok',
      service: 'publistic-business',
      version: process.env.npm_package_version || null,
      environment: process.env.NODE_ENV || 'development',
      uptime: Math.round(process.uptime()),
      database: 'ok',
      time: new Date().toISOString()
    });
  } catch (error) {
    console.error('[HEALTH] database check failed:', error.message);
    res.status(503).json({ status: 'degraded', database: 'unavailable', time: new Date().toISOString() });
  }
});

// --- Static files ---
// Uploaded files are user-controlled: force safe headers and never execute
// anything inside them. Registered before the general public folder.
app.use('/uploads', express.static(path.join(__dirname, '..', 'public', 'uploads'), {
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'");
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  }
}));
app.use(express.static(path.join(__dirname, '..', 'public')));

// --- View engine ---
app.set('view engine', 'html');
app.set('views', path.join(__dirname, '..', 'views'));
app.engine('html', require('ejs').renderFile);

// --- API routes ---
app.use('/api/auth', require('./routes/auth'));
app.use('/api/posts', require('./routes/posts'));
app.use('/api/media', require('./routes/media'));
app.use('/api/youtube', require('./routes/youtube'));
app.use('/api/social', require('./routes/social'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/paypack', require('./routes/paypack'));
app.use('/api/subscriptions', require('./routes/subscriptions'));
app.use('/api/referrals', require('./routes/referrals'));
app.use('/api/support', require('./routes/support'));
app.use('/api/store', require('./routes/store'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/banners', require('./routes/banners'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/products', require('./routes/products'));
app.use('/api/client', require('./routes/client'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/upload', require('./routes/upload'));
app.use('/api/friends', require('./routes/friends'));
app.use('/api/interactions', require('./routes/interactions'));
app.use('/api/system', require('./routes/status'));

// --- Page routes ---
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'index.html'));
});

app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'login.html'));
});

app.get('/forgot-password', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'forgot-password.html'));
});

app.get('/reset-password', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'reset-password.html'));
});

app.get('/register', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'register.html'));
});

app.get('/pricing', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'index.html'));
});

// Clients cannot use the seller dashboard; send them to the marketplace
// instead of showing a bare 403 page.
function redirectClientsToMarketplace(req, res, next) {
  if (req.userRole === 'CLIENT') return res.redirect('/client');
  next();
}

app.get('/dashboard', authMiddleware, redirectClientsToMarketplace, requireRole('SELLER', 'ADMIN'), (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'dashboard.html'));
});

app.get('/dashboard/*', authMiddleware, redirectClientsToMarketplace, requireRole('SELLER', 'ADMIN'), (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'dashboard.html'));
});

app.get('/seller/dashboard.html', (req, res) => {
  res.redirect('/dashboard');
});

app.get('/client', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'client.html'));
});

app.get('/client/index.html', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'client.html'));
});

// Buyer home: a separate, live page (kept apart from the Help Center).
app.get('/client/hub', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'client-hub.html'));
});

app.get('/client/home', (req, res) => {
  res.redirect('/client/hub');
});

app.get('/videos', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'videos.html'));
});

app.get('/videos/:id', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'videos.html'));
});

app.get('/spotlight', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'spotlight.html'));
});

app.get('/store/:slug', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'store.html'));
});

app.get('/store/:slug/p/:productSlug', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'store.html'));
});

app.get('/help', (req, res) => {
  res.redirect('/client#help');
});

app.get('/marketplace', (req, res) => {
  res.redirect('/client');
});

app.get('/admin', authMiddleware, requireRole('ADMIN'), (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'views', 'admin.html'));
});

app.get('/admin/dashboard.html', (req, res) => {
  res.redirect('/admin');
});

// --- API 404 ---
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// --- Error handler ---
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  console.error('Server Error:', err);
  if (req.path.startsWith('/api/')) {
    return res.status(err.status || 500).json({
      error: IS_PRODUCTION ? 'Internal server error' : (err.message || 'Internal server error')
    });
  }
  res.status(500).send('Internal server error');
});

async function startServer(port = PORT) {
  try {
    await prisma.ensureMarketplaceSchema();
    console.log('[SCHEMA] Marketplace social tables ready');
  } catch (error) {
    console.error('[SCHEMA] Failed to ensure marketplace tables:', error.message);
  }

  try {
    await ensureDefaultPlans();
    console.log('[PLANS] Default subscription plans ready');
  } catch (error) {
    console.error('[PLANS] Failed to ensure default plans:', error.message);
  }

  try {
    const { runStartupBackfill } = require('./services/backfill');
    await runStartupBackfill();
  } catch (error) {
    console.error('[BACKFILL] Failed to backfill identifiers:', error.message);
  }

  server.listen(port, () => {
    console.log(`\n[START] Publistic Business server running at http://localhost:${port}`);
    console.log(`[ENV] Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log('[DB] Prisma database connection configured via DATABASE_URL\n');
  });

  const { setupSocket } = require('./socket');
  setupSocket(server);

  const { startDailyCron } = require('./services/dailyDeduction');
  startDailyCron();

  const { startBillingRenewalCron } = require('./services/billingRenewal');
  startBillingRenewalCron();

  const { startAutoPoster } = require('./services/autoPoster');
  startAutoPoster();

  setTimeout(() => {
    const { logApiStatus } = require('./services/apiStatus');
    logApiStatus().catch((err) => {
      console.error('[API-STATUS] Startup check failed:', err.message);
    });
  }, 1500);

  return server;
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error('[START] Fatal startup error:', error);
    process.exit(1);
  });
}

module.exports = { app, server, startServer };
