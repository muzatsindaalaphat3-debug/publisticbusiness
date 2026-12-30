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
const cors = require('cors');
const jwt = require('jsonwebtoken');

const { securityHeaders, createRateLimiter, corsOptionsDelegate, csrfOriginGuard } = require('./middleware/security');
const compression = require('./middleware/compression');
const { authMiddleware, requireRole, JWT_SECRET } = require('./middleware/auth');
const { ensureDefaultPlans } = require('./services/plans');
const { getVideoDetails } = require('./services/youtube');
const { getPublicBaseUrl } = require('./utils/publicUrl');
const posterCreatorRouter = require('./routes/posterCreator');
const voiceOverRouter = require('./routes/voiceOver');
const onboardingRouter = require('./routes/onboarding');
const trendingRouter = require('./routes/trending');
const notificationsRouter = require('./routes/notifications');
const {
  build: buildSeo,
  text: seoText,
  firstImage: seoFirstImage,
  softwareApplicationJsonLd,
  breadcrumbJsonLd,
  storeJsonLd,
  productJsonLd,
  videoJsonLd
} = require('./utils/seo');
const prisma = require('./prisma');

const app = express();
app.disable('x-powered-by');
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
app.use(compression);

// --- Rate limits ---
app.use('/api/auth', createRateLimiter({ name: 'auth', windowMs: 60 * 1000, max: 30 }));
app.use('/api/ai', createRateLimiter({ name: 'ai', windowMs: 60 * 1000, max: 40 }));
app.use('/api/payments', createRateLimiter({ name: 'payments', windowMs: 60 * 1000, max: 60 }));
app.use('/api/upload', createRateLimiter({ name: 'upload', windowMs: 60 * 1000, max: 40 }));
app.use('/api/youtube', createRateLimiter({ name: 'youtube', windowMs: 60 * 1000, max: 60 }));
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

function staticCacheHeaders(res, filePath) {
  if (/\.(?:js|css|map)$/i.test(filePath)) {
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  } else if (/\.(?:png|jpe?g|gif|webp|svg|ico|woff2?|ttf|mp4|webm)$/i.test(filePath)) {
    res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400, immutable');
  } else if (/\.html?$/i.test(filePath)) {
    res.setHeader('Cache-Control', 'no-cache');
  }
}

// --- Static files ---
// Uploaded files are user-controlled: force safe headers and never execute
// anything inside them. Registered before the general public folder.
app.use('/uploads', express.static(path.join(__dirname, '..', 'public', 'uploads'), {
  setHeaders: (res, filePath) => {
    staticCacheHeaders(res, filePath);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'");
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  }
}));
app.use(express.static(path.join(__dirname, '..', 'public'), { setHeaders: staticCacheHeaders }));

// --- View engine ---
app.set('view engine', 'html');
app.set('views', path.join(__dirname, '..', 'views'));
app.engine('html', require('ejs').renderFile);

// --- API routes ---
app.use('/api/auth', require('./routes/auth'));
app.use('/api/joblog', require('./routes/joblog'));

app.use(function joblogBoundary(req, res, next) {
  const requestPath = req.path || '';
  if (requestPath.startsWith('/joblog') || requestPath.startsWith('/api/joblog') ||
      requestPath.startsWith('/healthz') || requestPath.startsWith('/api/health')) {
    return next();
  }

  const token = req.cookies?.token || req.headers.authorization?.replace('Bearer ', '');
  if (!token) return next();

  let decoded;
  try { decoded = jwt.verify(token, JWT_SECRET); } catch (error) { return next(); }
  if (!decoded || !decoded.jobOnly) return next();

  if (requestPath.startsWith('/api/')) {
    return res.status(403).json({ error: 'This account is for JobLog only.' });
  }
  return res.redirect('/joblog?notice=job-only');
});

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
app.use('/api/poster-creator', posterCreatorRouter);
app.use('/api/voice-over', voiceOverRouter);
app.use('/api/onboarding', onboardingRouter);
app.use('/api/trending', trendingRouter);
app.use('/api/notifications', notificationsRouter);

// --- Page routes ---
app.use('/', require('./routes/seo'));

function renderSeoPage(req, res, view, options) {
  return res.render(view, { seo: buildSeo(req, options) });
}

function sellerName(seller) {
  return seoText((seller && (seller.businessName || seller.name)) || 'Publistic Business seller', 120);
}

app.get('/', (req, res) => {
  const canonical = `${getPublicBaseUrl(req)}/`;
  renderSeoPage(req, res, 'index', {
    canonical,
    jsonLd: softwareApplicationJsonLd(req, canonical)
  });
});

app.get('/login', (req, res) => {
  renderSeoPage(req, res, 'login', {
    title: 'Kwinjira - Publistic Business',
    description: 'Injira muri Publistic Business kugurisha no kugura ibicuruzwa byawe.',
    canonical: `${getPublicBaseUrl(req)}/login`
  });
});

app.get('/forgot-password', (req, res) => {
  renderSeoPage(req, res, 'forgot-password', {
    title: 'Subiriza Ijambobanga - Publistic Business',
    description: 'Subiriza ijambobanga rya konto yawe ya Publistic Business kugirango usubire kubona ibicuruzwa n\'abacuruzi.',
    canonical: `${getPublicBaseUrl(req)}/forgot-password`,
    robots: 'noindex, follow'
  });
});

app.get('/reset-password', (req, res) => {
  renderSeoPage(req, res, 'reset-password', {
    title: 'Shyiraho Ijambobanga Rishya - Publistic Business',
    description: 'Shyiraho ijambobanga rishya rya konto yawe ya Publistic Business.',
    canonical: `${getPublicBaseUrl(req)}/reset-password`,
    robots: 'noindex, follow'
  });
});

app.get('/register', (req, res) => {
  renderSeoPage(req, res, 'register', {
    title: 'Iyandikishe - Publistic Business',
    description: 'Fungura konte kuri Publistic Business ugurishe cyangwa ugure ibicuruzwa byawe.',
    canonical: `${getPublicBaseUrl(req)}/register`
  });
});

app.get('/register/google', (req, res) => {
  renderSeoPage(req, res, 'google-register', {
    title: 'Google Registration - Publistic Business',
    description: 'Finish your verified Google registration.',
    canonical: `${getPublicBaseUrl(req)}/register/google`,
    robots: 'noindex, follow'
  });
});

app.get('/pricing', (req, res) => {
  const canonical = `${getPublicBaseUrl(req)}/pricing`;
  renderSeoPage(req, res, 'index', {
    title: 'Ibiciro bya Publistic Business - Plans & Pricing',
    description: 'Reba ibiciro bya Publistic Business kubacuruzi b\'u Rwanda: kureka gucuruza kuri interineti, AI, no kohereza ibicuruzwa kuri social media.',
    canonical,
    jsonLd: softwareApplicationJsonLd(req, canonical)
  });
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
  renderSeoPage(req, res, 'client', {
    title: 'Marketplace - Publistic Business',
    description: 'Marketplace ya Publistic Business - Sura ibicuruzwa n\'abacuruzi b\'u Rwanda, ugure ukoresheje WhatsApp cyangwa mobile money.',
    canonical: `${getPublicBaseUrl(req)}/client`
  });
});

app.get('/profile/:id', (req, res) => {
  res.render('client', {
    seo: buildSeo(req, {
      title: 'Profile - Publistic Business',
      description: 'View a full Publistic Business profile with photos, contact details and products.',
      canonical: `${getPublicBaseUrl(req)}/profile/${encodeURIComponent(req.params.id)}`
    }),
    profileId: String(req.params.id || '').trim()
  });
});

app.get('/client/index.html', (req, res) => {
  res.redirect('/client');
});

// Buyer home: a separate, live page (kept apart from the Help Center).
app.get('/client/hub', (req, res) => {
  renderSeoPage(req, res, 'client-hub', {
    title: 'Client Hub - Publistic Business',
    description: 'Client Hub - trend products, most seen products near you, like, comment and share on Publistic Business.',
    canonical: `${getPublicBaseUrl(req)}/client/hub`
  });
});

app.get('/client/home', (req, res) => {
  res.redirect('/client/hub');
});

app.get('/videos', (req, res) => {
  renderSeoPage(req, res, 'videos', {
    title: 'Trading Videos - Publistic Business',
    description: 'Real trading and business videos from YouTube, curated for Publistic Business sellers and buyers in Rwanda.',
    canonical: `${getPublicBaseUrl(req)}/videos`
  });
});

app.get('/videos/:id', async (req, res) => {
  const canonical = `${getPublicBaseUrl(req)}/videos/${encodeURIComponent(req.params.id)}`;
  let video = null;

  try {
    video = await getVideoDetails(req.params.id);
  } catch (error) {
    video = null;
  }

  if (!video) {
    renderSeoPage(req, res, 'videos', {
      title: 'Video - Publistic Business',
      description: 'This trading video is not available on Publistic Business.',
      canonical,
      robots: 'noindex, follow'
    });
    return;
  }

  renderSeoPage(req, res, 'videos', {
    title: `${seoText(video.title, 100)} - Publistic Business Videos`,
    description: seoText(video.description, 320) || `${seoText(video.title, 100)} trading video from ${seoText(video.channelTitle, 80)} on Publistic Business.`,
    canonical,
    image: video.thumbnail,
    type: 'video',
    jsonLd: videoJsonLd(video, canonical, req)
  });
});

app.get('/spotlight', (req, res) => {
  renderSeoPage(req, res, 'spotlight', {
    title: 'Spotlight - Publistic Business',
    description: 'A real product, its owner and real trading videos in one focused Publistic Business spotlight.',
    canonical: `${getPublicBaseUrl(req)}/spotlight`
  });
});

app.get('/store', (req, res) => {
  renderSeoPage(req, res, 'client', {
    title: 'Stores - Publistic Business',
    description: 'Discover verified Rwandan merchants and shop directly from their Publistic Business online stores.',
    canonical: `${getPublicBaseUrl(req)}/store`
  });
});

app.get('/store/:slug', async (req, res) => {
  const canonical = `${getPublicBaseUrl(req)}/store/${encodeURIComponent(req.params.slug)}`;
  let seller = null;

  try {
    seller = await prisma.user.findFirst({
      where: {
        storeSlug: req.params.slug,
        role: 'SELLER',
        deletedAt: null,
        isActive: true,
        isPaused: false
      },
      select: {
        id: true,
        name: true,
        businessName: true,
        businessType: true,
        location: true,
        avatar: true,
        phone: true,
        storeSlug: true
      }
    });
  } catch (error) {
    seller = null;
  }

  let socials = [];
  if (seller) {
    try {
      const accounts = await prisma.socialAccount.findMany({
        where: { userId: seller.id, isConnected: true, profileUrl: { not: null } },
        select: { platform: true, profileUrl: true }
      });
      const allowed = new Set(['facebook', 'instagram', 'tiktok', 'youtube', 'whatsapp', 'twitter']);
      socials = accounts.filter((account) => account.profileUrl && allowed.has(account.platform));
    } catch (error) {
      socials = [];
    }
  }

  if (!seller) {
    renderSeoPage(req, res, 'store', {
      title: 'Store Not Found - Publistic Business',
      description: 'This Publistic Business store is not available.',
      canonical,
      robots: 'noindex, follow'
    });
    return;
  }

  const name = sellerName(seller);
  const description = seoText(`Shop ${name} on Publistic Business. Browse products, ask questions and buy directly through WhatsApp.`) || `Shop ${name} on Publistic Business.`;

  renderSeoPage(req, res, 'store', {
    title: `${name} - Publistic Business Store`,
    description,
    canonical,
    image: seoFirstImage(seller.avatar, req),
    jsonLd: [
      breadcrumbJsonLd([
        { name: 'Home', item: `${getPublicBaseUrl(req)}/` },
        { name: 'Stores', item: `${getPublicBaseUrl(req)}/store` },
        { name, item: canonical }
      ]),
      storeJsonLd({
        name,
        description,
        image: seller.avatar,
        telephone: seller.phone,
        location: seller.location,
        socials
      }, canonical, req)
    ]
  });
});

app.get('/store/:slug/p/:productSlug', async (req, res) => {
  const canonical = `${getPublicBaseUrl(req)}/store/${encodeURIComponent(req.params.slug)}/p/${encodeURIComponent(req.params.productSlug)}`;
  let product = null;

  try {
    product = await prisma.product.findFirst({
      where: {
        slug: req.params.productSlug,
        isAvailable: true,
        user: {
          storeSlug: req.params.slug,
          role: 'SELLER',
          deletedAt: null,
          isActive: true,
          isPaused: false
        }
      },
      select: {
        id: true,
        name: true,
        description: true,
        price: true,
        currency: true,
        stock: true,
        imageUrl: true,
        images: true,
        slug: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            businessName: true,
            avatar: true,
            phone: true,
            location: true,
            storeSlug: true
          }
        }
      }
    });
  } catch (error) {
    product = null;
  }

  if (!product) {
    renderSeoPage(req, res, 'store', {
      title: 'Product Not Found - Publistic Business',
      description: 'This Publistic Business product is not available.',
      canonical,
      robots: 'noindex, follow'
    });
    return;
  }

  const name = seoText(product.name, 120);
  const seller = sellerName(product.user);
  const description = seoText(product.description, 320) || `${name} sold by ${seller} on Publistic Business in Rwanda.`;

  renderSeoPage(req, res, 'store', {
    title: `${name} - ${seller} | Publistic Business`,
    description,
    canonical,
    image: seoFirstImage(product, req),
    type: 'product',
    jsonLd: [
      breadcrumbJsonLd([
        { name: 'Home', item: `${getPublicBaseUrl(req)}/` },
        { name: seller, item: `${getPublicBaseUrl(req)}/store/${encodeURIComponent(req.params.slug)}` },
        { name, item: canonical }
      ]),
      productJsonLd(product, product.user, canonical, req)
    ]
  });
});

const joblogPage = (file) => (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'joblog', file));
app.get('/joblog', joblogPage('index.html'));
app.get('/joblog/login', joblogPage('login.html'));
app.get('/joblog/register', joblogPage('register.html'));
app.get('/joblog/jobs', joblogPage('jobs.html'));
app.get('/joblog/employers', joblogPage('employers.html'));
app.get('/joblog/dashboard', joblogPage('dashboard.html'));
app.get('/joblog/profile', joblogPage('profile.html'));
app.get('/joblog/notifications', joblogPage('notifications.html'));
app.get('/joblog/chat', joblogPage('chat.html'));
app.get('/joblog/post-job', joblogPage('post-job.html'));
app.get('/joblog/applications', joblogPage('applications.html'));
app.get('/joblog/employees', joblogPage('employees.html'));
app.get('/joblog/publishers', joblogPage('publishers.html'));

app.get('/help', (req, res) => {
  renderSeoPage(req, res, 'help', {
    title: 'Help Center - Publistic Business',
    description: 'Publistic Business Help Center - FAQs, support guides, tickets and contact details.',
    canonical: `${getPublicBaseUrl(req)}/help`
  });
});

app.get('/help/index.html', (req, res) => {
  res.redirect('/help');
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

  
server.listen(port, '0.0.0.0', () => {
  console.log(
    `\n[START] Publistic Business server running on port ${port}`
  );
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
