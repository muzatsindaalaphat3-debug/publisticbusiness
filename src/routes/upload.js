// ============================================
// UPLOAD ROUTES - Avatar + chat files (ifoto/video/ijwi)
// Stores files on local disk.
// ============================================
const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { authMiddleware } = require('../middleware/auth');
const {
  resolveSafeExtension,
  safeFilename,
  hasValidSignature,
  removeFileQuietly
} = require('../utils/uploads');

const AVATAR_DIR = path.join(__dirname, '..', '..', 'public', 'uploads', 'avatars');
const CHAT_DIR = path.join(__dirname, '..', '..', 'public', 'uploads', 'chat');

for (const dir of [AVATAR_DIR, CHAT_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const ALLOWED_AVATAR_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const ALLOWED_CHAT_MIME = [
  // images
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  // videos
  'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime',
  // audio / voice notes
  'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-m4a', 'audio/mp3',
  // documents
  'application/pdf'
];

const avatarStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, AVATAR_DIR),
  filename: (req, file, cb) => {
    // Extension comes from the validated MIME type, never the filename.
    cb(null, safeFilename('avatar', file.safeExt));
  }
});

const upload = multer({
  storage: avatarStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    try {
      file.safeExt = resolveSafeExtension(file, ALLOWED_AVATAR_MIME);
      cb(null, true);
    } catch (err) {
      cb(err);
    }
  }
});

const chatStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, CHAT_DIR),
  filename: (req, file, cb) => {
    cb(null, safeFilename('chat', file.safeExt));
  }
});

const chatUpload = multer({
  storage: chatStorage,
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    try {
      file.safeExt = resolveSafeExtension(file, ALLOWED_CHAT_MIME);
      cb(null, true);
    } catch (err) {
      cb(err);
    }
  }
});

function attachmentTypeFromMime(mime) {
  if (/^image\//.test(mime)) return 'image';
  if (/^video\//.test(mime)) return 'video';
  if (/^audio\//.test(mime)) return 'audio';
  if (/^application\/pdf/.test(mime)) return 'file';
  return null;
}

// POST /api/upload/avatar - Gushyiraho ifoto ya profile
router.post('/avatar', authMiddleware, upload.single('avatar'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Ntafoto watanze' });
    }
    if (!hasValidSignature(req.file.path, req.file.mimetype)) {
      removeFileQuietly(req.file.path);
      return res.status(400).json({ error: 'Ifoto ntibyemewe: ibirimo ntibihuye n' + "'" + 'ubwoko bwayo.' });
    }
    const url = `/uploads/avatars/${req.file.filename}`;
    res.json({ success: true, url });
  } catch (error) {
    console.error('Avatar upload error:', error);
    res.status(500).json({ error: 'Ntabasha gupakira ifoto' });
  }
});

// POST /api/upload/chat - Chat attachment (ifoto / video / ijwi)
router.post('/chat', authMiddleware, chatUpload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Nta dosiye watanze' });
    }
    if (!hasValidSignature(req.file.path, req.file.mimetype)) {
      removeFileQuietly(req.file.path);
      return res.status(400).json({ error: 'Dosiye ntibyemewe: ibirimo ntibihuye n' + "'" + 'ubwoko bwayo.' });
    }
    const type = attachmentTypeFromMime(req.file.mimetype);
    if (!type) {
      return res.status(400).json({ error: 'Ubwoko bw' + 'a dosiye ntibemewe muri chat' });
    }
    const url = `/uploads/chat/${req.file.filename}`;
    res.json({ success: true, url, type });
  } catch (error) {
    console.error('Chat upload error:', error);
    const msg = error && error.message ? error.message : 'Ntabasha gupakira';
    res.status(400).json({ error: msg });
  }
});

// Multer errors (wrong type / too large) -> clean 400 response
router.use((err, req, res, next) => {
  if (err) {
    return res.status(400).json({ error: (err && err.message) || 'Upload ntibyakunze' });
  }
  next();
});

module.exports = router;