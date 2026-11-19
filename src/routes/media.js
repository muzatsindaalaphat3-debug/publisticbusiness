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
const { searchTradingVideos, getVideoDetails } = require('../services/youtube');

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
