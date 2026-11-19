const express = require('express');
const fetch = require('node-fetch');
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');
const { deleteUploadedFile } = require('../utils/files');
const {
  isNonEmptyString,
  sanitizeText,
  isSafeMediaReference,
  toStringArray
} = require('../utils/validate');

const prisma = require('../prisma');

const router = express.Router();
const TEMPLATES = new Set(['midnight', 'aurora', 'ember', 'market', 'minimal']);
const MAX_DATA_JSON = 20000;
const MAX_PROXY_BYTES = 12 * 1024 * 1024;

router.use(authMiddleware, sellerMiddleware);

function publicHttpUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch (error) {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null;

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host === '0.0.0.0' || host === '::1' || host.endsWith('.localhost')) return null;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return null;
  if (/^172\.(1[6-9]|2[0-9]|3[01])\./.test(host)) return null;
  if (/^169\.254\./.test(host) || /^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\./.test(host)) return null;
  if (host.includes('%') || host.includes('@')) return null;
  return parsed.toString();
}

router.get('/', async (req, res) => {
  try {
    const banners = await prisma.banner.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, banners });
  } catch (error) {
    console.error('[BANNERS] list failed:', error.message);
    res.status(500).json({ error: 'Failed to fetch banners' });
  }
});

router.get('/brand', async (req, res) => {
  try {
    const [user, socialAccounts] = await Promise.all([
      prisma.user.findUnique({
        where: { id: req.userId },
        select: {
          name: true,
          businessName: true,
          phone: true,
          avatar: true,
          location: true,
          storeSlug: true
        }
      }),
      prisma.socialAccount.findMany({
        where: { userId: req.userId, isConnected: true },
        select: { platform: true, accountName: true, profileUrl: true },
        orderBy: { platform: 'asc' }
      })
    ]);

    res.json({
      success: true,
      brand: {
        businessName: user && user.businessName ? user.businessName : (user && user.name) || '',
        phone: user && user.phone ? user.phone : '',
        avatar: user && user.avatar ? user.avatar : '',
        location: user && user.location ? user.location : '',
        storeUrl: user && user.storeSlug ? '/store/' + user.storeSlug : '',
        socialAccounts
      }
    });
  } catch (error) {
    console.error('[BANNERS] brand failed:', error.message);
    res.status(500).json({ error: 'Failed to load poster brand details' });
  }
});

router.get('/image', async (req, res) => {
  const target = publicHttpUrl(req.query.url);
  if (!target) return res.status(400).json({ error: 'Invalid image URL' });

  try {
    const response = await fetch(target, {
      timeout: 8000,
      redirect: 'follow',
      headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/*' }
    });
    if (!response.ok) return res.status(502).json({ error: 'Image could not be loaded' });

    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    if (!/^image\/(png|jpe?g|webp|gif|avif)/.test(contentType)) {
      return res.status(415).json({ error: 'Only image files are allowed' });
    }
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_PROXY_BYTES) return res.status(413).json({ error: 'Image is too large' });

    const buffer = await response.buffer();
    if (!buffer.length || buffer.length > MAX_PROXY_BYTES) {
      return res.status(413).json({ error: 'Image is too large' });
    }

    res.set('Content-Type', contentType.split(';')[0]);
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.send(buffer);
  } catch (error) {
    console.error('[BANNERS] image proxy failed:', error.message);
    return res.status(502).json({ error: 'Image could not be loaded' });
  }
});

router.post('/create', async (req, res) => {
  try {
    const { title, template, data, imageUrl, productId, productIds } = req.body;

    if (!isNonEmptyString(title, 140)) {
      return res.status(400).json({ error: 'Banner title is required (max 140 characters)' });
    }
    if (imageUrl && !isSafeMediaReference(imageUrl)) {
      return res.status(400).json({ error: 'Invalid banner image URL' });
    }
    if (template !== undefined && (typeof template !== 'string' || !TEMPLATES.has(template))) {
      return res.status(400).json({ error: 'Invalid poster template' });
    }

    let renderData = data === undefined || data === null ? {} : data;
    if (typeof renderData !== 'object' || Array.isArray(renderData)) {
      return res.status(400).json({ error: 'Invalid poster data' });
    }
    try {
      if (JSON.stringify(renderData).length > MAX_DATA_JSON) {
        return res.status(400).json({ error: 'Poster data is too large' });
      }
    } catch (error) {
      return res.status(400).json({ error: 'Invalid poster data' });
    }

    const requestedIds = toStringArray(
      Array.isArray(productIds) ? productIds : (productId ? [productId] : []),
      3,
      80
    );
    let linkedProducts = [];
    if (requestedIds.length) {
      linkedProducts = await prisma.product.findMany({
        where: { id: { in: requestedIds }, userId: req.userId },
        select: { id: true, imageUrl: true }
      });
      if (linkedProducts.length !== requestedIds.length) {
        return res.status(404).json({ error: 'One or more products were not found' });
      }
    }

    let finalImageUrl = imageUrl || '';
    if (!finalImageUrl && linkedProducts.length && linkedProducts[0].imageUrl) {
      finalImageUrl = linkedProducts[0].imageUrl;
    }

    const banner = await prisma.banner.create({
      data: {
        userId: req.userId,
        title: sanitizeText(title, 140),
        imageUrl: finalImageUrl,
        template: TEMPLATES.has(template) ? template : 'midnight',
        data: {
          ...renderData,
          productIds: linkedProducts.map((product) => product.id)
        },
        productId: linkedProducts.length ? linkedProducts[0].id : null
      }
    });

    res.json({ success: true, banner });
  } catch (error) {
    console.error('[BANNERS] create failed:', error.message);
    res.status(500).json({ error: 'Failed to create banner' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const banner = await prisma.banner.findFirst({
      where: { id: req.params.id, userId: req.userId }
    });

    if (!banner) {
      return res.status(404).json({ error: 'Banner not found' });
    }

    await prisma.banner.delete({ where: { id: req.params.id } });

    if (banner.imageUrl && banner.imageUrl.startsWith('/uploads/')) {
      const productsUsingImage = await prisma.product.count({
        where: {
          OR: [
            { imageUrl: banner.imageUrl },
            { images: { contains: banner.imageUrl } }
          ]
        }
      });
      if (productsUsingImage === 0) deleteUploadedFile(banner.imageUrl);
    }

    res.json({ success: true, message: 'Banner deleted' });
  } catch (error) {
    console.error('[BANNERS] delete failed:', error.message);
    res.status(500).json({ error: 'Failed to delete banner' });
  }
});

module.exports = router;
