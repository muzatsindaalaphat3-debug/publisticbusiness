// ============================================
// YOUTUBE PUBLISH ROUTES - authenticated real uploads only
// Accepted multipart fields: video, thumbnail (or cover).
// Local files are temporary and removed after the YouTube API call.
// ============================================
const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const prisma = require('../prisma');
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');
const { emitToUser } = require('../socket/hub');
const {
  resolveSafeExtension,
  safeFilename,
  hasValidSignature,
  removeFileQuietly
} = require('../utils/uploads');
const {
  publishVideoWithThumbnail,
  publishThumbnail,
  MAX_THUMBNAIL_BYTES
} = require('../services/youtubePublish');

const VIDEO_MIMES = ['video/mp4', 'video/webm', 'video/quicktime'];
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const UPLOAD_DIR = path.join(__dirname, '..', '..', 'public', 'uploads', 'youtube');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, safeFilename('yt', file.safeExt))
});

const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024, files: 2 },
  fileFilter: (req, file, cb) => {
    try {
      const allowed = file.fieldname === 'video' ? VIDEO_MIMES : IMAGE_MIMES;
      file.safeExt = resolveSafeExtension(file, allowed);
      cb(null, true);
    } catch (err) {
      cb(err);
    }
  }
}).fields([
  { name: 'video', maxCount: 1 },
  { name: 'thumbnail', maxCount: 1 },
  { name: 'cover', maxCount: 1 }
]);

function statusFor(err) {
  if (err && err.status) return err.status;
  if (err && err.code === 'YOUTUBE_AUTH_REQUIRED') return 503;
  if (err && err.code === 'YOUTUBE_QUOTA_EXCEED') return 403;
  if (err && ['INVALID_VIDEO', 'VIDEO_TOO_LARGE', 'INVALID_VIDEO_ID', 'INVALID_THUMBNAIL', 'INVALID_THUMBNAIL_URL', 'THUMBNAIL_TOO_LARGE'].includes(err.code)) return 400;
  return 502;
}

async function notify(userId, title, message, link) {
  try {
    await prisma.notification.create({ data: { userId, title, message, type: 'system', link } });
  } catch (err) {
    console.error('[YOUTUBE] notification failed:', err.message);
  }
}

function files(req) {
  return {
    videoFile: req.files && req.files.video && req.files.video[0],
    thumbnailFile: (req.files && req.files.thumbnail && req.files.thumbnail[0]) ||
      (req.files && req.files.cover && req.files.cover[0])
  };
}

router.use(authMiddleware, sellerMiddleware);

/**
 * POST /api/youtube/publish
 * Publishes a video and immediately attempts the custom thumbnail request.
 */
router.post('/publish', upload, async (req, res) => {
  const { videoFile, thumbnailFile } = files(req);
  const localFiles = [videoFile, thumbnailFile].filter(Boolean).map((file) => file.path);

  try {
    if (!videoFile) {
      return res.status(400).json({ error: 'A video file is required (multipart field "video").' });
    }
    if (!hasValidSignature(videoFile.path, videoFile.mimetype)) {
      return res.status(400).json({ error: 'Video content does not match its declared type.' });
    }
    if (thumbnailFile && !hasValidSignature(thumbnailFile.path, thumbnailFile.mimetype)) {
      return res.status(400).json({ error: 'Thumbnail content does not match its declared type.' });
    }
    if (thumbnailFile && thumbnailFile.size > MAX_THUMBNAIL_BYTES) {
      return res.status(400).json({ error: 'Thumbnail must be 2MB or smaller.' });
    }

    const videoBuffer = await fs.promises.readFile(videoFile.path);
    const thumbnailBuffer = thumbnailFile ? await fs.promises.readFile(thumbnailFile.path) : null;
    const title = String(req.body.title || '').trim() ||
      path.basename(videoFile.originalname, path.extname(videoFile.originalname));

    const result = await publishVideoWithThumbnail({
      userId: req.userId,
      videoBuffer,
      mimeType: videoFile.mimetype,
      thumbnailBuffer,
      thumbnailMimeType: thumbnailFile ? thumbnailFile.mimetype : null,
      thumbnailUrl: req.body.thumbnailUrl,
      title,
      description: req.body.description,
      tags: req.body.tags,
      privacyStatus: req.body.privacyStatus,
      categoryId: req.body.categoryId,
      madeForKids: String(req.body.madeForKids || '').toLowerCase() === 'true'
    });

    await notify(req.userId, 'Video published', `Your video is live on YouTube: ${title}`, '/videos');
    emitToUser(req.userId, 'youtube:published', {
      videoId: result.videoId,
      url: result.url,
      thumbnail: result.thumbnail,
      at: new Date().toISOString()
    });

    return res.status(201).json({ success: true, ...result });
  } catch (err) {
    console.error('[YOUTUBE] publish failed:', err.message);
    return res.status(statusFor(err)).json({
      error: err.message || 'YouTube publish failed',
      code: err.code || 'YOUTUBE_PUBLISH_FAILED'
    });
  } finally {
    localFiles.forEach(removeFileQuietly);
  }
});

/**
 * POST /api/youtube/thumbnail
 * Retry or set a thumbnail on an already published video.
 */
router.post('/thumbnail', upload, async (req, res) => {
  const { thumbnailFile } = files(req);
  const localFiles = thumbnailFile ? [thumbnailFile.path] : [];
  const videoId = String(req.body.videoId || '').trim();

  try {
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return res.status(400).json({ error: 'A valid YouTube videoId is required.' });
    }
    if (!thumbnailFile && !req.body.thumbnailUrl) {
      return res.status(400).json({ error: 'Provide a thumbnail file or thumbnailUrl.' });
    }
    if (thumbnailFile && !hasValidSignature(thumbnailFile.path, thumbnailFile.mimetype)) {
      return res.status(400).json({ error: 'Thumbnail content does not match its declared type.' });
    }
    if (thumbnailFile && thumbnailFile.size > MAX_THUMBNAIL_BYTES) {
      return res.status(400).json({ error: 'Thumbnail must be 2MB or smaller.' });
    }

    const thumbnailBuffer = thumbnailFile ? await fs.promises.readFile(thumbnailFile.path) : null;
    const result = await publishThumbnail({
      userId: req.userId,
      videoId,
      thumbnailBuffer,
      thumbnailMimeType: thumbnailFile ? thumbnailFile.mimetype : null,
      thumbnailUrl: req.body.thumbnailUrl
    });

    emitToUser(req.userId, 'youtube:thumbnail', { videoId, ...result, at: new Date().toISOString() });
    return res.json({ success: true, videoId, ...result });
  } catch (err) {
    console.error('[YOUTUBE] thumbnail publish failed:', err.message);
    return res.status(statusFor(err)).json({
      error: err.message || 'Thumbnail upload failed',
      code: err.code || 'YOUTUBE_THUMBNAIL_FAILED'
    });
  } finally {
    localFiles.forEach(removeFileQuietly);
  }
});

module.exports = router;
