// ============================================
// YOUTUBE SERVICE - real Data API v3 lookups
// Uses the YouTube Data API v3. Every result is
// fetched live from Google; nothing is invented.
// ============================================
const fetch = require('node-fetch');

const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map();

function apiKey() {
  return String(process.env.YOUTUBE_API_KEY || '').trim();
}

let cachedAccessToken = null;
let tokenExpiresAt = 0;

function cleanEnv(name) {
  return String(process.env[name] || '').trim();
}

async function oauthAccessToken() {
  const clientId = cleanEnv('YOUTUBE_CLIENT_ID');
  const clientSecret = cleanEnv('YOUTUBE_CLIENT_SECRET');
  // Accept the historical misspelled local key as an alias so existing
  // installations keep working after the variable name is corrected.
  const refreshToken = cleanEnv('YOUTUBE_REFRESH_TOKEN') || cleanEnv('YOUTUBE_REFRESHk_TOKEN');
  if (!clientId || !clientSecret || !refreshToken) return null;
  if (cachedAccessToken && Date.now() < tokenExpiresAt - 60000) return cachedAccessToken;

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    timeout: 15000
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data.access_token) return null;
  cachedAccessToken = data.access_token;
  tokenExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
  return cachedAccessToken;
}

function isConfigured() {
  const key = apiKey();
  const oauth = cleanEnv('YOUTUBE_CLIENT_ID') && cleanEnv('YOUTUBE_CLIENT_SECRET') &&
    (cleanEnv('YOUTUBE_REFRESH_TOKEN') || cleanEnv('YOUTUBE_REFRESHk_TOKEN'));
  return (Boolean(key) && key.length >= 20) || Boolean(oauth);
}

function cacheGet(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function cacheSet(key, value) {
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  if (cache.size > 200) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  return value;
}

function notConfiguredError() {
  const err = new Error('YOUTUBE_API_KEY is not configured');
  err.code = 'NOT_CONFIGURED';
  return err;
}

async function youtubeGet(path, params) {
  if (!isConfigured()) throw notConfiguredError();
  const token = await oauthAccessToken();
  const search = new URLSearchParams(params || {});
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  else search.set('key', apiKey());
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${search.toString()}`, { headers });
  let data = null;
  try {
    data = await res.json();
  } catch (err) {
    data = null;
  }
  if (!res.ok || (data && data.error)) {
    const message = (data && data.error && data.error.message) || `YouTube HTTP ${res.status}`;
    const err = new Error(message);
    err.code = 'YOUTUBE_API_ERROR';
    err.status = res.status;
    throw err;
  }
  return data || {};
}

function normalizeVideo(item) {
  if (!item || !item.id) return null;
  const snippet = item.snippet || {};
  const stats = item.statistics || {};
  return {
    id: String(item.id),
    title: snippet.title || '',
    description: snippet.description || '',
    channelTitle: snippet.channelTitle || '',
    channelId: snippet.channelId || '',
    publishedAt: snippet.publishedAt || null,
    thumbnail: (snippet.thumbnails && (snippet.thumbnails.high || snippet.thumbnails.medium || snippet.thumbnails.default)) || null,
    viewCount: stats.viewCount != null ? Number(stats.viewCount) : null,
    likeCount: stats.likeCount != null ? Number(stats.likeCount) : null,
    url: `https://www.youtube.com/watch?v=${item.id}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${item.id}`
  };
}

async function searchTradingVideos(query, maxResults) {
  const q = String(query || 'trading').trim().slice(0, 100) || 'trading';
  const limit = Math.min(Math.max(Number(maxResults) || 8, 1), 25);
  const cacheKey = `search:${q.toLowerCase()}:${limit}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const data = await youtubeGet('search', {
    part: 'snippet',
    q,
    type: 'video',
    maxResults: String(limit),
    order: 'relevance'
  });

  const items = Array.isArray(data.items) ? data.items : [];
  const videos = items
    .map((item) => normalizeVideo({
      id: item.id && item.id.videoId,
      snippet: item.snippet,
      statistics: null
    }))
    .filter((video) => video && video.id);

  return cacheSet(cacheKey, videos);
}

async function searchChannelVideos(channelId, maxResults) {
  const id = String(channelId || '').trim();
  if (!id) return [];
  const limit = Math.min(Math.max(Number(maxResults) || 6, 1), 25);
  const cacheKey = `channel:${id}:${limit}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const data = await youtubeGet('search', {
    part: 'snippet',
    channelId: id,
    type: 'video',
    maxResults: String(limit),
    order: 'date'
  });

  const items = Array.isArray(data.items) ? data.items : [];
  const videos = items
    .map((item) => normalizeVideo({
      id: item.id && item.id.videoId,
      snippet: item.snippet,
      statistics: null
    }))
    .filter((video) => video && video.id);

  return cacheSet(cacheKey, videos);
}

async function getVideoDetails(videoId) {
  const id = String(videoId || '').trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
    const err = new Error('Invalid YouTube video id');
    err.code = 'INVALID_VIDEO_ID';
    throw err;
  }
  const cacheKey = `video:${id}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const data = await youtubeGet('videos', {
    part: 'snippet,statistics',
    id
  });

  const item = Array.isArray(data.items) ? data.items[0] : null;
  if (!item) {
    const err = new Error('YouTube video not found');
    err.code = 'VIDEO_NOT_FOUND';
    throw err;
  }

  return cacheSet(cacheKey, normalizeVideo(item));
}

async function checkYouTube() {
  if (!isConfigured()) return { status: 'not_configured', message: 'YOUTUBE_API_KEY missing or placeholder' };
  try {
    const videos = await searchTradingVideos('trading', 1);
    return { status: 'ok', message: `search ok (${videos.length} result)` };
  } catch (e) {
    return { status: 'fail', message: String(e.message || e).slice(0, 160) };
  }
}

module.exports = {
  isConfigured,
  oauthAccessToken,
  searchTradingVideos,
  searchChannelVideos,
  getVideoDetails,
  checkYouTube
};
