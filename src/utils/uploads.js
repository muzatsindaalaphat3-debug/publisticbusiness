// ============================================
// UPLOAD SECURITY HELPERS
//
// Stored-XSS defence:
//   1. The saved extension is ALWAYS derived from the validated MIME type,
//      never from the user-supplied filename.
//   2. The original extension must belong to that MIME type.
//   3. Dangerous extensions (.html, .svg, .js, ...) are always rejected.
//   4. The file signature (magic bytes) is checked after writing, so a
//      renamed HTML/SVG/executable cannot be stored as an image.
// ============================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// MIME -> allowed extensions. The first entry is the canonical extension used
// when saving; the rest are accepted from the client (e.g. .jpeg vs .jpg).
const MIME_EXTENSIONS = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
  'video/mp4': ['.mp4'],
  'video/webm': ['.webm'],
  'video/quicktime': ['.mov'],
  'video/ogg': ['.ogv'],
  'audio/webm': ['.weba', '.webm'],
  'audio/ogg': ['.oga', '.ogg'],
  'audio/mp4': ['.m4a', '.mp4'],
  'audio/x-m4a': ['.m4a'],
  'audio/mpeg': ['.mp3'],
  'audio/mp3': ['.mp3'],
  'audio/wav': ['.wav'],
  'audio/x-wav': ['.wav'],
  'application/pdf': ['.pdf']
};

const BLOCKED_EXTENSIONS = new Set([
  '.html', '.htm', '.xhtml', '.shtml', '.svg', '.svgz', '.xml',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx',
  '.php', '.phtml', '.asp', '.aspx', '.jsp', '.cgi', '.pl',
  '.exe', '.dll', '.bat', '.cmd', '.com', '.sh', '.ps1', '.jar', '.msi'
]);

function canonicalExtension(mime) {
  const list = MIME_EXTENSIONS[String(mime || '').toLowerCase()];
  return list ? list[0] : null;
}

/**
 * Validate a multer file and return the safe extension to save it with.
 * Throws an Error (surfaced as HTTP 400 by the route) when the file is unsafe.
 *
 * @param {{mimetype:string, originalname:string}} file
 * @param {string[]} allowedMimes
 * @returns {string} canonical extension including the leading dot
 */
function resolveSafeExtension(file, allowedMimes) {
  const mime = String((file && file.mimetype) || '').toLowerCase();
  if (!allowedMimes.includes(mime)) {
    throw new Error('File type not supported.');
  }

  const allowedExts = MIME_EXTENSIONS[mime];
  if (!allowedExts) {
    throw new Error('File type not supported.');
  }

  const originalExt = path.extname(String((file && file.originalname) || '')).toLowerCase();

  if (originalExt && BLOCKED_EXTENSIONS.has(originalExt)) {
    throw new Error(`The "${originalExt}" file extension is not allowed.`);
  }
  if (originalExt && !allowedExts.includes(originalExt)) {
    throw new Error(`File extension "${originalExt}" does not match its content type (${mime}).`);
  }

  return allowedExts[0];
}

function safeFilename(prefix, ext) {
  return `${prefix}-${Date.now()}-${crypto.randomUUID()}${ext}`;
}

/**
 * Check the first bytes of a file against its declared MIME type.
 * Returns true when the signature matches (or when no signature is known).
 */
function hasValidSignature(filePath, mime) {
  const type = String(mime || '').toLowerCase();
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const bytes = fs.readSync(fd, buf, 0, 16, 0);
    const head = buf.subarray(0, bytes);
    const ascii = head.toString('latin1');

    switch (type) {
      case 'image/jpeg':
        return head.length >= 3 && head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF;
      case 'image/png':
        return head.length >= 8 && head.subarray(0, 8).equals(
          Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
        );
      case 'image/gif':
        return ascii.startsWith('GIF87a') || ascii.startsWith('GIF89a');
      case 'image/webp':
        return ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP';
      case 'video/mp4':
      case 'video/quicktime':
      case 'audio/mp4':
      case 'audio/x-m4a':
        return ascii.slice(4, 8) === 'ftyp';
      case 'video/webm':
      case 'audio/webm':
        return head.length >= 4 && head.subarray(0, 4).equals(Buffer.from([0x1A, 0x45, 0xDF, 0xA3]));
      case 'video/ogg':
      case 'audio/ogg':
        return ascii.startsWith('OggS');
      case 'audio/mpeg':
      case 'audio/mp3':
        return ascii.startsWith('ID3') || (head.length >= 2 && head[0] === 0xFF && (head[1] & 0xE0) === 0xE0);
      case 'audio/wav':
      case 'audio/x-wav':
        return ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WAVE';
      case 'application/pdf':
        return ascii.startsWith('%PDF');
      default:
        // Unknown type: do not block, but the MIME allow-list already applied.
        return true;
    }
  } catch (err) {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (err) { /* ignore */ }
    }
  }
}

// Delete a file that failed post-write validation.
function removeFileQuietly(filePath) {
  if (!filePath) return;
  try { fs.unlinkSync(filePath); } catch (err) { /* ignore */ }
}

module.exports = {
  MIME_EXTENSIONS,
  BLOCKED_EXTENSIONS,
  canonicalExtension,
  resolveSafeExtension,
  safeFilename,
  hasValidSignature,
  removeFileQuietly
};
