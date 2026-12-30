// ============================================
// MEDIA ROUTES - Gupulodisha Amafoto n'Amashusho
// ============================================
const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');
const { deleteUploadedFile } = require('../utils/files');
const {
  resolveSafeExtension,
  safeFilename,
  hasValidSignature,
  removeFileQuietly
} = require('../utils/uploads');

const prisma = require('../prisma');
const { emitToUser } = require('../socket/hub');
const { searchTradingVideos, searchRwandaVideos, getVideoDetails } = require('../services/youtube');

// Public YouTube routes. These are intentionally registered before the
// seller-only middleware so buyers, sellers and admins all see real videos.
router.get('/youtube-trading', async (req, res) => {
  try {
    const q = String(req.query.q || 'trading').slice(0, 100);
    const limit = Math.min(Math.max(Number(req.query.limit) || 8, 1), 25);
    const videos = await searchTradingVideos(q, limit);
    const source = videos.source || 'youtube_data_api';
    res.set('Cache-Control', source === 'youtube_data_api' ? 'public, max-age=120, stale-while-revalidate=300' : 'public, max-age=60');
    res.json({
      success: true,
      videos,
      count: videos.length,
      source,
      degraded: Boolean(videos.degraded)
    });
  } catch (error) {
    const code = error && error.code ? error.code : null;
    const status = code === 'NOT_CONFIGURED' ? 503 : code === 'YOUTUBE_QUOTA_EXCEED' ? 403 : 502;
    res.status(status).json({
      error: error.message || 'Failed to pull YouTube videos',
      code
    });
  }
});

router.get('/youtube-video/:id', async (req, res) => {
  try {
    const video = await getVideoDetails(req.params.id);
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    res.json({ success: true, video, source: 'youtube_data_api' });
  } catch (error) {
    const code = error && error.code ? error.code : null;
    const status = code === 'NOT_CONFIGURED' ? 503 : code === 'INVALID_VIDEO_ID' ? 400 : code === 'VIDEO_NOT_FOUND' ? 404 : 502;
    res.status(status).json({ error: error.message || 'Failed to load YouTube video', code });
  }
});

// ALL routes below require seller/admin role
router.use(authMiddleware, sellerMiddleware);

const CATEGORY_KEYWORDS = {
  clothing: 'fashion boutique clothing style',
  fashion: 'fashion boutique clothing style',
  apparel: 'fashion boutique clothing style',
  electronics: 'electronics gadgets tech reviews',
  technology: 'electronics gadgets tech reviews',
  cosmetics: 'beauty skincare makeup',
  beauty: 'beauty skincare makeup',
  food: 'Rwandan food cooking local recipes',
  grocery: 'Rwandan food cooking local recipes',
  agriculture: 'Rwanda farming agriculture',
  furniture: 'home decor furniture interior',
  crafts: 'handmade crafts Rwanda artisans',
  general: 'Rwanda small business marketing'
};

function categoryFor(value) {
  const raw = String(value || '').toLowerCase().trim();
  if (!raw) return 'general';
  for (const [key, words] of Object.entries(CATEGORY_KEYWORDS)) {
    if (key !== 'general' && raw.includes(key)) return words;
  }
  return raw.split(/[^a-z0-9]+/).filter(Boolean).slice(0, 3).join(' ') || CATEGORY_KEYWORDS.general;
}

function buildTrendingQuery(user, products, requestedCategory, requestedQuery) {
  const explicit = String(requestedQuery || '').trim().slice(0, 100);
  if (explicit) return explicit;

  const category = String(requestedCategory || '').trim().toLowerCase();
  const categoryMap = {
    fashion: CATEGORY_KEYWORDS.fashion,
    electronics: CATEGORY_KEYWORDS.electronics,
    beauty: CATEGORY_KEYWORDS.beauty,
    food: CATEGORY_KEYWORDS.food,
    general: CATEGORY_KEYWORDS.general
  };
  const categoryTerm = categoryMap[category] || categoryFor(user && user.businessType);

  const seen = new Set();
  const productTerms = (products || [])
    .map((p) => String(p.name || '').trim())
    .filter((name) => {
      const key = name.toLowerCase();
      if (!name || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 2);

  const parts = [categoryTerm];
  if (productTerms.length) parts.push(productTerms.join(' '));
  parts.push('Rwanda');
  if (user && user.location && /kigali/i.test(String(user.location))) parts.push('Kigali');

  return parts.join(' ').replace(/\s+/g, ' ').slice(0, 100);
}

router.get('/trending-rwanda', async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { businessType: true, location: true, businessName: true }
    });
    const products = await prisma.product.findMany({
      where: { userId: req.userId, isAvailable: true },
      orderBy: { createdAt: 'desc' },
      take: 6,
      select: { name: true, category: true }
    });
    const limit = Math.min(Math.max(Number(req.query.limit) || 12, 1), 25);
    const query = buildTrendingQuery(user, products, req.query.category, req.query.q);
    const videos = await searchRwandaVideos(query, { regionCode: 'RW', limit });
    const source = videos.source || 'youtube_data_api';
    res.set('Cache-Control', 'private, max-age=60');
    res.json({
      success: true,
      query,
      platform: 'YouTube',
      regionCode: 'RW',
      personalizedFor: {
        businessName: (user && user.businessName) || null,
        businessType: (user && user.businessType) || null,
        location: (user && user.location) || null,
        productTerms: products.slice(0, 3).map((p) => p.name)
      },
      videos,
      count: videos.length,
      source,
      degraded: Boolean(videos.degraded),
      message: videos.message || null
    });
  } catch (error) {
    const code = error && error.code ? error.code : null;
    const status = code === 'NOT_CONFIGURED' ? 503 : code === 'YOUTUBE_QUOTA_EXCEED' ? 403 : 502;
    res.status(status).json({ error: error.message || 'Failed to load trending content', code });
  }
});

const ALLOWED_MEDIA_MIME = [
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'video/mp4', 'video/webm', 'video/quicktime'
];

// Multer config - file upload settings
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, '..', '..', 'public', 'uploads'));
  },
  filename: (req, file, cb) => {
    // The extension is derived from the validated MIME type, never from the
    // client-supplied filename.
    cb(null, safeFilename('media', file.safeExt));
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max
  fileFilter: (req, file, cb) => {
    try {
      file.safeExt = resolveSafeExtension(file, ALLOWED_MEDIA_MIME);
      cb(null, true);
    } catch (err) {
      cb(err);
    }
  }
});

// GET /api/media - Amafile yose y'umukoresha
router.get('/', async (req, res) => {
  try {
    const media = await prisma.media.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, media });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch media' });
  }
});

// POST /api/media/upload - Gupulodisha ifoto cyangwa video
router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const file = req.file;

    // Verify the real file signature (magic bytes) after writing. This blocks
    // HTML/SVG/executables renamed to .jpg with a spoofed MIME type.
    if (!hasValidSignature(file.path, file.mimetype)) {
      removeFileQuietly(file.path);
      return res.status(400).json({ error: 'File content does not match its declared type.' });
    }

    const mediaType = file.mimetype.startsWith('video/') ? 'video' : 'image';
    const url = `/uploads/${file.filename}`;

    const media = await prisma.media.create({
      data: {
        userId: req.userId,
        filename: file.filename,
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        url,
        mediaType,
        thumbnailUrl: mediaType === 'image' ? url : null
      }
    });

    emitToUser(req.userId, 'media:uploaded', {
      id: media.id,
      mediaType: media.mediaType,
      originalName: media.originalName,
      at: media.createdAt.toISOString()
    });
    res.json({ success: true, media });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Failed to upload file' });
  }
});

// DELETE /api/media/:id - Gusiba ifoto cyangwa video
router.delete('/:id', async (req, res) => {
  try {
    const media = await prisma.media.findFirst({
      where: { id: req.params.id, userId: req.userId }
    });

    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    await prisma.media.delete({ where: { id: req.params.id } });

    // Remove the physical file from disk too (cleanup).
    deleteUploadedFile(media.url);
    emitToUser(req.userId, 'media:deleted', { id: media.id, at: new Date().toISOString() });

    res.json({ success: true, message: 'Media deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete media' });
  }
});

// Multer errors (unsupported type / too large) -> clean 400 response
router.use((err, req, res, next) => {
  if (err) {
    return res.status(400).json({ error: (err && err.message) || 'Upload failed' });
  }
  next();
});

module.exports = router;
