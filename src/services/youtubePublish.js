// ============================================
// YOUTUBE PUBLISH SERVICE
// Uploads a real video with the Data API v3, then attaches a custom
// thumbnail in a separate authenticated request. Quota, auth and
// transient network failures are mapped to stable error codes.
// ============================================
const fetch = require('node-fetch');
const prisma = require('../prisma');
const { decryptToken } = require('../utils/tokens');
const { oauthAccessToken } = require('./youtube');

const UPLOAD_URL = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status';
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

function clean(value) {
  return String(value == null ? '' : value).trim();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorWithCode(message, code, status) {
  const err = new Error(message);
  err.code = code;
  if (status) err.status = status;
  return err;
}

/** Resolve an OAuth token without ever logging or storing it in the DB. */
async function resolveAccessToken({ userId, accessToken } = {}) {
  const explicit = clean(accessToken);
  if (explicit) return explicit;

  const fromEnv = clean(process.env.YOUTUBE_ACCESS_TOKEN);
  if (fromEnv) return fromEnv;

  if (userId) {
    const account = await prisma.socialAccount.findUnique({
      where: { userId_platform: { userId: String(userId), platform: 'youtube' } },
      select: { accessToken: true, isConnected: true }
    });
    if (account && account.isConnected && account.accessToken) {
      const decrypted = decryptToken(account.accessToken);
      if (decrypted && clean(decrypted)) return clean(decrypted);
    }
  }

  const refreshed = await oauthAccessToken();
  if (refreshed) return refreshed;

  throw errorWithCode(
    'YouTube is not connected. Add YOUTUBE_ACCESS_TOKEN or connect a YouTube account first.',
    'YOUTUBE_AUTH_REQUIRED',
    503
  );
}

/** Classify Google API failures so callers can react without parsing text. */
function apiError(status, message) {
  const value = String(message || '').toLowerCase();
  if (status === 401 || value.includes('invalid credentials') || value.includes('invalid access token')) {
    return errorWithCode('YouTube access token is invalid or expired.', 'YOUTUBE_AUTH_REQUIRED', 401);
  }
  if (
    value.includes('quotaexceeded') ||
    value.includes('dailylimitexceeded') ||
    value.includes('quota') ||
    value.includes('upload limit')
  ) {
    return errorWithCode('YouTube API quota or upload limit reached. Retry later.', 'YOUTUBE_QUOTA_EXCEED', 403);
  }
  if (status === 429 || value.includes('ratelimitexceeded')) {
    return errorWithCode('YouTube is rate limiting this account. Retry shortly.', 'YOUTUBE_RATE_LIMIT', 429);
  }
  return errorWithCode(message || `YouTube request failed (HTTP ${status})`, 'YOUTUBE_API_ERROR', status || 502);
}

/** Shared fetch wrapper with bounded retries for transient failures only. */
async function youtubeRequest(url, options, retries = 2) {
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    let response = null;
    try {
      response = await fetch(url, { ...options, timeout: options.timeout || 60000 });
    } catch (err) {
      lastError = errorWithCode(`YouTube request failed: ${err.message}`, 'YOUTUBE_NETWORK_ERROR', 502);
      if (attempt < retries) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      throw lastError;
    }

    let data = null;
    let raw = '';
    try {
      raw = await response.text();
      data = raw ? JSON.parse(raw) : null;
    } catch (err) {
      data = null;
    }

    if (response.ok && !(data && data.error)) return data || {};

    const message = (data && data.error && data.error.message) || raw.slice(0, 300) || `YouTube HTTP ${response.status}`;
    const err = apiError(response.status, message);
    if (err.code === 'YOUTUBE_RATE_LIMIT' || err.code === 'YOUTUBE_NETWORK_ERROR' ||
        (err.code === 'YOUTUBE_API_ERROR' && response.status >= 500)) {
      lastError = err;
      if (attempt < retries) {
        await sleep(750 * (attempt + 1));
        continue;
      }
    }
    throw err;
  }
  throw lastError || errorWithCode('YouTube request failed', 'YOUTUBE_API_ERROR', 502);
}

function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

function parseTags(value) {
  if (Array.isArray(value)) return value.map((tag) => clean(tag)).filter(Boolean).slice(0, 30);
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map((tag) => clean(tag)).filter(Boolean).slice(0, 30);
  } catch (err) {
    // Fall through to comma-separated parsing.
  }
  return String(value).split(',').map((tag) => clean(tag)).filter(Boolean).slice(0, 30);
}

/** Upload the video bytes and return the real YouTube video id. */
async function uploadVideo(options) {
  const token = options.accessToken;
  const videoBuffer = options.videoBuffer;
  if (!Buffer.isBuffer(videoBuffer) || videoBuffer.length === 0) {
    throw errorWithCode('Video file is empty.', 'INVALID_VIDEO', 400);
  }
  if (videoBuffer.length > MAX_VIDEO_BYTES) {
    throw errorWithCode('Video must be 200MB or smaller.', 'VIDEO_TOO_LARGE', 400);
  }

  const privacyStatus = ['private', 'unlisted', 'public'].includes(options.privacyStatus)
    ? options.privacyStatus
    : 'private';
  const metadata = JSON.stringify({
    snippet: {
      title: clean(options.title).slice(0, 100) || 'Untitled video',
      description: clean(options.description).slice(0, 5000),
      tags: parseTags(options.tags),
      categoryId: clean(options.categoryId) || '22'
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: options.madeForKids === true
    }
  });

  const boundary = `publistic-youtube-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`, 'utf8'),
    Buffer.from(`--${boundary}\r\nContent-Type: ${clean(options.mimeType) || 'video/mp4'}\r\n\r\n`, 'utf8'),
    videoBuffer,
    Buffer.from(`\r\n--${boundary}--`, 'utf8')
  ]);

  const data = await youtubeRequest(UPLOAD_URL, {
    method: 'POST',
    headers: {
      ...authHeaders(token),
      'Content-Type': `multipart/related; boundary=${boundary}`,
      'Content-Length': String(body.length)
    },
    body
  });

  const videoId = data && data.id ? String(data.id) : null;
  if (!videoId) {
    throw errorWithCode('YouTube accepted the upload but returned no video id.', 'YOUTUBE_NO_VIDEO_ID', 502);
  }
  return {
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    privacyStatus,
    response: { title: data.snippet?.title || null, state: data.status?.uploadStatus || null }
  };
}

/** Download a cover URL when the caller supplies one instead of a file. */
async function thumbnailFromUrl(url) {
  const publicUrl = clean(url);
  if (!/^https:\/\//i.test(publicUrl)) {
    throw errorWithCode('Thumbnail URL must use https.', 'INVALID_THUMBNAIL_URL', 400);
  }
  const response = await fetch(publicUrl, { timeout: 20000 });
  if (!response.ok) throw errorWithCode(`Could not download thumbnail (HTTP ${response.status})`, 'THUMBNAIL_DOWNLOAD_FAILED', 502);
  const buffer = await response.buffer();
  if (!buffer.length) throw errorWithCode('Thumbnail URL returned an empty file.', 'INVALID_THUMBNAIL', 400);
  if (buffer.length > MAX_THUMBNAIL_BYTES) {
    throw errorWithCode('Thumbnail must be 2MB or smaller.', 'THUMBNAIL_TOO_LARGE', 400);
  }
  const mime = clean(response.headers.get('content-type')).split(';')[0];
  return { buffer, mimeType: IMAGE_MIMES.includes(mime) ? mime : 'image/jpeg' };
}

/** Attach a custom thumbnail after the video is already on YouTube. */
async function setThumbnail({ videoId, accessToken, thumbnailBuffer, thumbnailUrl, thumbnailMimeType }) {
  const id = clean(videoId);
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
    throw errorWithCode('A valid YouTube videoId is required for the thumbnail.', 'INVALID_VIDEO_ID', 400);
  }

  let buffer = thumbnailBuffer;
  let mimeType = clean(thumbnailMimeType);

  if (!buffer && thumbnailUrl) {
    const downloaded = await thumbnailFromUrl(thumbnailUrl);
    buffer = downloaded.buffer;
    mimeType = downloaded.mimeType;
  }
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    return { status: 'skipped', reason: 'no_thumbnail_provided' };
  }
  if (buffer.length > MAX_THUMBNAIL_BYTES) {
    throw errorWithCode('Thumbnail must be 2MB or smaller.', 'THUMBNAIL_TOO_LARGE', 400);
  }
  if (!IMAGE_MIMES.includes(mimeType)) {
    throw errorWithCode('Thumbnail must be a JPEG, PNG, GIF or WebP image.', 'INVALID_THUMBNAIL', 400);
  }

  await youtubeRequest(
    `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(id)}`,
    {
      method: 'POST',
      headers: {
        ...authHeaders(accessToken),
        'Content-Type': mimeType,
        'Content-Length': String(buffer.length)
      },
      body: buffer
    }
  );

  return { status: 'uploaded', url: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg` };
}

/**
 * Full publish flow. A thumbnail failure is reported but does not erase a
 * successful video upload, so the caller never retries a duplicate upload.
 */
async function publishVideoWithThumbnail(options) {
  const accessToken = await resolveAccessToken(options);
  const upload = await uploadVideo({ ...options, accessToken });

  let thumbnail = { status: 'skipped', reason: 'no_thumbnail_provided' };
  try {
    thumbnail = await setThumbnail({
      videoId: upload.videoId,
      accessToken,
      thumbnailBuffer: options.thumbnailBuffer,
      thumbnailUrl: options.thumbnailUrl,
      thumbnailMimeType: options.thumbnailMimeType
    });
  } catch (err) {
    console.error('[YOUTUBE] thumbnail upload failed after video publish:', err.message);
    thumbnail = { status: 'failed', code: err.code || 'THUMBNAIL_FAILED', error: err.message };
  }

  return {
    status: 'published',
    platform: 'youtube',
    videoId: upload.videoId,
    url: upload.url,
    privacyStatus: upload.privacyStatus,
    thumbnail,
    warning: thumbnail.status === 'failed'
      ? 'Video published, but the thumbnail could not be set. You can retry the thumbnail separately.'
      : null
  };
}

/** Retry only the thumbnail step for an already published video. */
async function publishThumbnail(options) {
  const accessToken = await resolveAccessToken(options);
  return setThumbnail({ ...options, accessToken });
}

module.exports = {
  resolveAccessToken,
  uploadVideo,
  setThumbnail,
  publishVideoWithThumbnail,
  publishThumbnail,
  MAX_THUMBNAIL_BYTES,
  MAX_VIDEO_BYTES
};
