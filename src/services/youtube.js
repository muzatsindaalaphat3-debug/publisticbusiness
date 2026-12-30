// ============================================
// YOUTUBE SERVICE - Data API v3 lookups with quota-safe fallbacks
// Search results are cached for 8 hours; quota failures serve cached or
// curated videos instead of an error screen.
// ============================================
const fetch = require('node-fetch');

const CACHE_TTL_MS = 5 * 60 * 1000;
const SEARCH_CACHE_TTL_MS = 8 * 60 * 60 * 1000;
const cache = new Map();

function curatedVideo(id, title, channelTitle, description, tags) {
  return {
    id,
    title,
    description,
    channelTitle,
    channelId: '',
    publishedAt: null,
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    viewCount: null,
    likeCount: null,
    url: `https://www.youtube.com/watch?v=${id}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
    tags
  };
}

const CURATED_VIDEOS = [
  curatedVideo(
    '8LRQIDAzyv8',
    'Trading Explained For Complete Beginners',
    'Jason Graystone',
    'A beginner-friendly explanation of how trading works, how markets move and how risk is managed.',
    ['trading', 'trade', 'beginner', 'market', 'forex', 'risk']
  ),
  curatedVideo(
    'yiuFUp0kFz8',
    'How To Start Day Trading: Full Tutorial',
    'TJR',
    'A step-by-step introduction to starting day trading and building a simple routine.',
    ['trading', 'trade', 'day', 'beginner', 'strategy', 'market']
  ),
  curatedVideo(
    'R2pgcqHApJM',
    'Trading Course Day 1: Learn Trading From Scratch',
    'Neeraj joshi',
    'The first lesson in a trading course covering the basics and important trading terms.',
    ['trading', 'trade', 'course', 'lesson', 'beginner', 'learn']
  ),
  curatedVideo(
    '8liEuoJA_gc',
    'Learn Trading From Zero In 90 Minutes',
    'Umar Punjabi',
    'A full beginner course that walks through trading ideas from the ground up.',
    ['trading', 'trade', 'course', 'beginner', 'learn', 'zero']
  ),
  curatedVideo(
    '_OqVDO99YVM',
    'How To Start Trading For Beginners',
    'Neeraj joshi',
    'A practical beginner guide to starting trading and avoiding common early mistakes.',
    ['trading', 'trade', 'beginner', 'start', 'mistakes', 'market']
  )
];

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

function cachePeek(key) {
  const entry = cache.get(key);
  return entry ? entry.value : null;
}

function cacheSet(key, value, ttlMs) {
  cache.set(key, { value, expiresAt: Date.now() + (Number(ttlMs) || CACHE_TTL_MS) });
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

function classifyYoutubeError(message, reason, status) {
  const text = `${message || ''} ${reason || ''}`;
  if (/quotaexceeded|dailylimitexceeded/i.test(text)) return 'YOUTUBE_QUOTA_EXCEED';
  if (status === 403 && /quota|ratelimitexceeded/i.test(text)) return 'YOUTUBE_QUOTA_EXCEED';
  if (/ratelimitexceeded/i.test(text)) return 'YOUTUBE_RATE_LIMIT';
  return 'YOUTUBE_API_ERROR';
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
    const error = (data && data.error) || {};
    const errors = Array.isArray(error.errors) ? error.errors : [];
    const reason = errors.map((entry) => entry && entry.reason).filter(Boolean).join(' ');
    const message = error.message || `YouTube HTTP ${res.status}`;
    const err = new Error(message);
    err.code = classifyYoutubeError(message, reason, res.status);
    err.status = res.status;
    err.reason = reason;
    throw err;
  }
  return data || {};
}

function thumbnailUrl(thumbnails) {
  const thumb = thumbnails && (thumbnails.high || thumbnails.medium || thumbnails.default || thumbnails.standard);
  return thumb && thumb.url ? String(thumb.url) : null;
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
    thumbnail: thumbnailUrl(snippet.thumbnails),
    viewCount: stats.viewCount != null ? Number(stats.viewCount) : null,
    likeCount: stats.likeCount != null ? Number(stats.likeCount) : null,
    url: `https://www.youtube.com/watch?v=${item.id}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${item.id}`
  };
}

function normalizeKeyword(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 100) || 'trading';
}

function taggedVideos(videos, source) {
  const list = Array.isArray(videos) ? videos.slice(0) : [];
  list.source = source;
  list.degraded = source === 'cache_fallback' || source === 'curated_fallback';
  return list;
}

function selectCuratedVideos(query, maxResults) {
  const keyword = normalizeKeyword(query);
  const words = keyword.split(/\s+/).filter(Boolean);
  const matches = CURATED_VIDEOS.filter((video) => video.tags.some((tag) => keyword.includes(tag) || words.includes(tag)));
  const pool = matches.length ? matches : CURATED_VIDEOS;
  return pool.slice(0, maxResults).map((video) => {
    const item = Object.assign({}, video);
    delete item.tags;
    return item;
  });
}

async function searchTradingVideos(query, maxResults) {
  const q = normalizeKeyword(query);
  const limit = Math.min(Math.max(Number(maxResults) || 8, 1), 25);
  const cacheKey = `search:${q}`;
  const cached = cacheGet(cacheKey);
  if (cached !== null) return taggedVideos(cached.slice(0, limit), 'cache');

  try {
    const data = await youtubeGet('search', {
      part: 'snippet',
      q,
      type: 'video',
      maxResults: '25',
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

    cacheSet(cacheKey, videos, SEARCH_CACHE_TTL_MS);
    return taggedVideos(videos.slice(0, limit), 'youtube_data_api');
  } catch (error) {
    if (error && (error.code === 'YOUTUBE_QUOTA_EXCEED' || error.code === 'YOUTUBE_RATE_LIMIT')) {
      const stale = cachePeek(cacheKey);
      if (Array.isArray(stale) && stale.length) return taggedVideos(stale.slice(0, limit), 'cache_fallback');
      return taggedVideos(selectCuratedVideos(q, limit), 'curated_fallback');
    }
    throw error;
  }
}

async function videoStatistics(ids) {
  const map = {};
  if (!Array.isArray(ids) || !ids.length) return map;
  try {
    const data = await youtubeGet('videos', { part: 'statistics', id: ids.join(',') });
    for (const item of (Array.isArray(data.items) ? data.items : [])) {
      if (item && item.id) map[item.id] = item.statistics || {};
    }
  } catch (err) {
    return map;
  }
  return map;
}

async function searchRwandaVideos(query, options = {}) {
  const q = normalizeKeyword(query);
  const limit = Math.min(Math.max(Number(options.limit) || 12, 1), 25);
  const regionCode = /^[A-Z]{2}$/.test(String(options.regionCode || 'RW')) ? String(options.regionCode) : 'RW';
  const cacheKey = `rwanda:${regionCode}:${q}`;
  const cached = cacheGet(cacheKey);
  if (cached !== null) return taggedVideos(cached.slice(0, limit), 'cache');

  try {
    const data = await youtubeGet('search', {
      part: 'snippet',
      q,
      type: 'video',
      maxResults: '25',
      order: 'relevance',
      regionCode,
      safeSearch: 'moderate'
    });
    const items = Array.isArray(data.items) ? data.items : [];
    const ids = items.map((item) => item && item.id && item.id.videoId).filter(Boolean);
    const stats = await videoStatistics(ids);
    const videos = items
      .map((item) => normalizeVideo({
        id: item.id && item.id.videoId,
        snippet: item.snippet,
        statistics: stats[item.id && item.id.videoId] || null
      }))
      .filter((video) => video && video.id);

    cacheSet(cacheKey, videos, SEARCH_CACHE_TTL_MS);
    return taggedVideos(videos.slice(0, limit), 'youtube_data_api');
  } catch (error) {
    if (error && (error.code === 'YOUTUBE_QUOTA_EXCEED' || error.code === 'YOUTUBE_RATE_LIMIT')) {
      const stale = cachePeek(cacheKey);
      if (Array.isArray(stale) && stale.length) return taggedVideos(stale.slice(0, limit), 'cache_fallback');
    }
    const source = error && error.code === 'NOT_CONFIGURED' ? 'not_configured' : 'api_unavailable';
    const result = taggedVideos([], source);
    result.degraded = true;
    result.message = error && error.code === 'NOT_CONFIGURED'
      ? 'YouTube Data API is not configured. Add YOUTUBE_API_KEY to enable live Rwanda trend discovery.'
      : 'YouTube could not be reached right now. Try again later or use your own uploads for inspiration.';
    return result;
  }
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
    if (videos.degraded) return { status: 'fail', message: `quota fallback active (${videos.source})` };
    return { status: 'ok', message: `search ok (${videos.length} result)` };
  } catch (e) {
    return { status: 'fail', message: String(e.message || e).slice(0, 160) };
  }
}

module.exports = {
  isConfigured,
  oauthAccessToken,
  searchTradingVideos,
  searchRwandaVideos,
  searchChannelVideos,
  getVideoDetails,
  checkYouTube,
  normalizeKeyword,
  selectCuratedVideos,
  classifyYoutubeError,
  cacheGet,
  cachePeek,
  cacheSet
};
