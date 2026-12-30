const express = require('express');
const prisma = require('../prisma');
const { getPublicBaseUrl, DEFAULT_PUBLIC_BASE_URL } = require('../utils/publicUrl');

const router = express.Router();
let sitemapCache = null;

const STATIC_PAGES = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/client', changefreq: 'daily', priority: '0.9' },
  { path: '/client/hub', changefreq: 'daily', priority: '0.8' },
  { path: '/store', changefreq: 'weekly', priority: '0.8' },
  { path: '/videos', changefreq: 'daily', priority: '0.7' },
  { path: '/spotlight', changefreq: 'weekly', priority: '0.6' },
  { path: '/help', changefreq: 'weekly', priority: '0.6' },
  { path: '/pricing', changefreq: 'monthly', priority: '0.6' },
  { path: '/login', changefreq: 'monthly', priority: '0.3' },
  { path: '/register', changefreq: 'monthly', priority: '0.5' }
];

function escapeXml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function dateOnly(value) {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString().slice(0, 10);
  } catch (error) {
    return '';
  }
}

function absolute(base, path) {
  return `${base}${String(path || '').startsWith('/') ? '' : '/'}${path || ''}`;
}

function urlEntry(base, entry) {
  const loc = absolute(base, entry.path);
  const lastmod = dateOnly(entry.lastmod);
  return [
    '  <url>',
    `    <loc>${escapeXml(loc)}</loc>`,
    lastmod ? `    <lastmod>${lastmod}</lastmod>` : '',
    entry.changefreq ? `    <changefreq>${entry.changefreq}</changefreq>` : '',
    entry.priority ? `    <priority>${entry.priority}</priority>` : '',
    '  </url>'
  ].filter(Boolean).join('\n');
}

router.get('/ads.txt', (req, res) => {
  const base = getPublicBaseUrl(req) || DEFAULT_PUBLIC_BASE_URL;
  if (process.env.ADSENSE_ENABLED && process.env.ADSENSE_ENABLED === 'true' && process.env.ADSENSE_CLIENT_ID) {
    // Only output ads.txt when AdSense is explicitly configured with a valid publisher ID
    // Do not invent or fabricate publisher IDs or Google seller information
    const adsTxt = [
      `google.com, ${process.env.ADSENSE_CLIENT_ID}, DIRECT`
    ].join('\n');
    res.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=86400');
    res.status(200).type('text/plain').send(adsTxt);
  } else {
    // When AdSense is not configured, return empty ads.txt
    // Do not invent publisher ID or Google seller information
    res.status(200).type('text/plain').send('');
  }
});

router.get('/robots.txt', (req, res) => {
  const base = getPublicBaseUrl(req) || DEFAULT_PUBLIC_BASE_URL;
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Allow: /client',
    'Allow: /client/hub',
    'Allow: /store/',
    'Allow: /videos',
    'Allow: /help',
    'Allow: /spotlight',
    'Allow: /login',
    'Allow: /register',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /dashboard',
    'Disallow: /dashboard/',
    `Sitemap: ${absolute(base, '/sitemap.xml')}`,
    ''
  ];
  res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.status(200).type('text/plain').send(lines.join('\n'));
});

router.get('/sitemap.xml', async (req, res) => {
  const base = getPublicBaseUrl(req) || DEFAULT_PUBLIC_BASE_URL;
  if (sitemapCache && sitemapCache.base === base && Date.now() - sitemapCache.at < 300000) {
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    res.status(200).type('application/xml').send(sitemapCache.xml);
    return;
  }

  const entries = STATIC_PAGES.slice();

  try {
    const stores = await prisma.user.findMany({
      where: {
        role: 'SELLER',
        deletedAt: null,
        isActive: true,
        isPaused: false,
        storeSlug: { not: null }
      },
      select: { storeSlug: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' }
    });

    stores.forEach((store) => {
      if (!store.storeSlug) return;
      entries.push({
        path: `/store/${encodeURIComponent(store.storeSlug)}`,
        lastmod: store.updatedAt,
        changefreq: 'weekly',
        priority: '0.8'
      });
    });

    const products = await prisma.product.findMany({
      where: {
        isAvailable: true,
        slug: { not: null },
        user: {
          role: 'SELLER',
          deletedAt: null,
          isActive: true,
          isPaused: false,
          storeSlug: { not: null }
        }
      },
      select: {
        slug: true,
        updatedAt: true,
        user: { select: { storeSlug: true } }
      },
      orderBy: { updatedAt: 'desc' }
    });

    products.forEach((product) => {
      if (!product.slug || !product.user || !product.user.storeSlug) return;
      entries.push({
        path: `/store/${encodeURIComponent(product.user.storeSlug)}/p/${encodeURIComponent(product.slug)}`,
        lastmod: product.updatedAt,
        changefreq: 'weekly',
        priority: '0.9'
      });
    });
  } catch (error) {
    console.error('[SEO] sitemap query failed:', error && error.message ? error.message : error);
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    entries.map((entry) => urlEntry(base, entry)).join('\n'),
    '</urlset>',
    ''
  ].join('\n');

  sitemapCache = { base, at: Date.now(), xml };
  res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  res.status(200).type('application/xml').send(xml);
});

module.exports = router;
