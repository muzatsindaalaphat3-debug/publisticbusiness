// ============================================
// FILE HELPERS - safe deletion of uploaded files
// Prevents orphan files accumulating on disk when
// DB records are deleted.
// ============================================
const fs = require('fs');
const path = require('path');

const UPLOADS_DIR = path.join(__dirname, '..', '..', 'public', 'uploads');

// Resolve a stored URL (e.g. "/uploads/abc.jpg") to an absolute path.
// Returns null if the value is not an upload path we manage.
function resolveUploadPath(urlOrPath) {
  if (!urlOrPath || typeof urlOrPath !== 'string') return null;

  // Trim leading segments. Accept "/uploads/x", "/uploads/avatars/x", "uploads/x", "/public/uploads/x".
  let normalized = urlOrPath.replace(/\\/g, '/');
  if (normalized.startsWith('/public/')) normalized = normalized.replace('/public/', '');
  if (!normalized.startsWith('uploads/') && !normalized.startsWith('/uploads/')) return null;

  const rel = normalized.replace(/^\/+/, '').replace(/^uploads\//, '');
  if (!rel || rel.includes('..')) return null;

  return path.join(UPLOADS_DIR, rel);
}

// Safely delete an uploaded file (no error thrown if missing).
function deleteUploadedFile(urlOrPath) {
  const abs = resolveUploadPath(urlOrPath);
  if (!abs) return false;
  try {
    if (fs.existsSync(abs)) {
      fs.unlinkSync(abs);
      return true;
    }
  } catch (err) {
    console.error('[Files] Failed to delete uploaded file:', err.message);
  }
  return false;
}

module.exports = { deleteUploadedFile, resolveUploadPath, UPLOADS_DIR };