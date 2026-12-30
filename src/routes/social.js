// ============================================
// SOCIAL ROUTES - account connections & publishing
//
// Connections:
//   - Facebook / Instagram: OAuth via the Meta Graph API
//   - TikTok: OAuth via the TikTok Open API
//   - WhatsApp: manual link (share links only, no auto-publish)
// Tokens are encrypted at rest and are NEVER returned to the browser.
// Manual "connect" without a token is rejected so the dashboard can no longer
// show a fake connected account that cannot actually publish.
// ============================================
const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const fetch = require('node-fetch');
const router = express.Router();
const { authMiddleware, sellerMiddleware, JWT_SECRET } = require('../middleware/auth');
const { checkQuota } = require('../services/plans');
const { publishToPlatform, isPublished } = require('../services/socialPublisher');
const { encryptToken, decryptToken } = require('../utils/tokens');
const { isNonEmptyString, sanitizeText, isSafeMediaReference } = require('../utils/validate');
const { recordIncomingWarning } = require('../utils/incomingWarnings');

const prisma = require('../prisma');

const GRAPH = 'https://graph.facebook.com/v21.0';
const TIKTOK_TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const TIKTOK_USER_URL = 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url';
const PLATFORMS = new Set(['facebook', 'instagram', 'tiktok', 'whatsapp', 'youtube']);
const MANUAL_ONLY = new Set(['whatsapp', 'youtube']);

const STATS_CACHE = new Map();
const STATS_TTL = 30000; // 30 seconds

function safeYouTubeImage(value) {
  const url = String(value || '').trim();
  if (!url || url.length > 2000) return null;
  if (/^\/uploads\//.test(url)) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    if (!/(^|\.)(yt3\.ggpht\.com|yt3\.googleusercontent\.com|i\.ytimg\.com)$/i.test(parsed.hostname)) return null;
    return url;
  } catch (err) {
    return null;
  }
}

function youtubeHandle(account) {
  const value = String((account && account.profileUrl) || '').trim();
  const match = value.match(/youtube\.com\/@([^/?#]+)/i) || value.match(/^@([^/?#]+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

// ALL routes require seller/admin role
router.use(authMiddleware, sellerMiddleware);

function publicBaseUrl(req) {
  const configured = String(
    process.env.PUBLIC_BASE_URL || process.env.APP_URL || process.env.BASE_URL || ''
  ).trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = req.secure ? 'https' : 'http';
  return `${proto}://${req.get('host')}`;
}

function redirectUri(req, provider) {
  const configured = provider === 'facebook'
    ? process.env.FACEBOOK_REDIRECT_URI
    : process.env.TIKTOK_REDIRECT_URI;
  if (configured && String(configured).trim()) return String(configured).trim();
  return `${publicBaseUrl(req)}/api/social/oauth/${provider}/callback`;
}

function signState(req, provider) {
  return jwt.sign(
    { sub: req.userId, provider, purpose: 'social-oauth' },
    JWT_SECRET,
    { expiresIn: '10m' }
  );
}

function verifyState(req, provider, state) {
  try {
    const decoded = jwt.verify(String(state || ''), JWT_SECRET);
    if (decoded.purpose !== 'social-oauth') return false;
    if (decoded.provider !== provider) return false;
    return decoded.sub === req.userId;
  } catch (error) {
    return false;
  }
}

function providerConfig(provider) {
  if (provider === 'facebook') {
    const missing = [];
    if (!process.env.FACEBOOK_APP_ID) missing.push('FACEBOOK_APP_ID');
    if (!process.env.FACEBOOK_APP_SECRET) missing.push('FACEBOOK_APP_SECRET');
    return { configured: missing.length === 0, missing };
  }
  if (provider === 'tiktok') {
    const missing = [];
    if (!process.env.TIKTOK_CLIENT_KEY) missing.push('TIKTOK_CLIENT_KEY');
    if (!process.env.TIKTOK_CLIENT_SECRET) missing.push('TIKTOK_CLIENT_SECRET');
    return { configured: missing.length === 0, missing };
  }
  if (provider === 'whatsapp') {
    return { configured: true, missing: [] };
  }
  if (provider === 'youtube') {
    const missing = [];
    if (!process.env.YOUTUBE_CLIENT_ID) missing.push('YOUTUBE_CLIENT_ID');
    if (!process.env.YOUTUBE_CLIENT_SECRET) missing.push('YOUTUBE_CLIENT_SECRET');
    if (missing.length === 0) return { configured: true, missing: [] };
    if (process.env.YOUTUBE_API_KEY) return { configured: true, missing: [] };
    return { configured: false, missing: ['YOUTUBE_API_KEY or YOUTUBE_CLIENT_ID/SECRET'] };
  }
  return { configured: false, missing: [] };
}

async function canConnectPlatform(userId, platform) {
  const existing = await prisma.socialAccount.findUnique({
    where: { userId_platform: { userId, platform } }
  });
  if (existing && existing.isConnected) return { allowed: true, existing: true };

  const quota = await checkQuota(userId, 'socialAccounts');
  return {
    allowed: quota.allowed,
    quota,
    message: quota.allowed
      ? null
      : `Your ${quota.planCode} plan allows ${quota.limit} social accounts. Disconnect one or upgrade to add another.`
  };
}

async function saveAccount({ userId, platform, accountId, accountName, accessToken, refreshToken, expiresAt, profileUrl, profilePic }) {
  return prisma.socialAccount.upsert({
    where: { userId_platform: { userId, platform } },
    update: {
      accountId: String(accountId).slice(0, 200),
      accountName: String(accountName || platform).slice(0, 200),
      accessToken: accessToken ? encryptToken(accessToken) : null,
      refreshToken: refreshToken ? encryptToken(refreshToken) : null,
      expiresAt: expiresAt || null,
      isConnected: true,
      profileUrl: profileUrl || null,
      profilePic: profilePic || null
    },
    create: {
      userId,
      platform,
      accountId: String(accountId).slice(0, 200),
      accountName: String(accountName || platform).slice(0, 200),
      accessToken: accessToken ? encryptToken(accessToken) : null,
      refreshToken: refreshToken ? encryptToken(refreshToken) : null,
      expiresAt: expiresAt || null,
      isConnected: true,
      profileUrl: profileUrl || null,
      profilePic: profilePic || null
    }
  });
}

// GET /api/social/status - which connections are available (no secrets)
router.get('/status', (req, res) => {
  const facebook = providerConfig('facebook');
  const tiktok = providerConfig('tiktok');
  const youtube = providerConfig('youtube');
  const whatsappMissing = [];
  if (!process.env.WHATSAPP_TOKEN) whatsappMissing.push('WHATSAPP_TOKEN');
  if (!process.env.WHATSAPP_PHONE_NUMBER_ID) whatsappMissing.push('WHATSAPP_PHONE_NUMBER_ID');
  res.json({
    success: true,
    providers: {
      facebook: { ...facebook, oauth: true, label: 'Facebook / Instagram' },
      instagram: { ...facebook, oauth: true, label: 'Instagram' },
      tiktok: { ...tiktok, oauth: true, label: 'TikTok' },
      whatsapp: { configured: whatsappMissing.length === 0, missing: whatsappMissing, oauth: false, label: 'WhatsApp (share link)' },
      youtube: {
        ...youtube,
        oauth: false,
        publishConfigured: Boolean(process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET),
        label: 'YouTube (channel link)'
      }
    }
  });
});

// GET /api/social/accounts - safe account list (never includes tokens)
router.get('/accounts', async (req, res) => {
  try {
    const accounts = await prisma.socialAccount.findMany({
      where: { userId: req.userId },
      select: {
        id: true,
        platform: true,
        accountId: true,
        accountName: true,
        isConnected: true,
        profileUrl: true,
        profilePic: true,
        expiresAt: true,
        accessToken: true,
        updatedAt: true
      }
    });

    res.json({
      success: true,
      accounts: accounts.map((account) => ({
        id: account.id,
        platform: account.platform,
        accountId: account.accountId,
        accountName: account.accountName,
        isConnected: account.isConnected,
        profileUrl: account.profileUrl,
        profilePic: account.profilePic,
        expiresAt: account.expiresAt,
        hasToken: Boolean(account.accessToken),
        updatedAt: account.updatedAt
      }))
    });
  } catch (error) {
    console.error('[SOCIAL] accounts failed:', error.message);
    res.status(500).json({ error: 'Failed to fetch social accounts' });
  }
});

// PATCH /api/social/accounts/:id - channel image/link/name (no secrets returned)
router.patch('/accounts/:id', async (req, res) => {
  try {
    const account = await prisma.socialAccount.findFirst({
      where: { id: req.params.id, userId: req.userId }
    });
    if (!account) return res.status(404).json({ error: 'Social account not found' });

    const body = req.body || {};
    const data = {};

    if (Object.prototype.hasOwnProperty.call(body, 'accountName')) {
      const name = sanitizeText(body.accountName, 200);
      if (!name) return res.status(400).json({ error: 'Account name cannot be empty' });
      data.accountName = name;
    }

    if (Object.prototype.hasOwnProperty.call(body, 'profileUrl')) {
      const raw = body.profileUrl;
      if (raw === null || raw === '') {
        data.profileUrl = null;
      } else {
        const url = String(raw).trim();
        if (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 2000) {
          return res.status(400).json({ error: 'Channel link must be a valid http(s) URL' });
        }
        data.profileUrl = url;
      }
    }

    if (Object.prototype.hasOwnProperty.call(body, 'profilePic')) {
      const raw = body.profilePic;
      if (raw === null || raw === '') {
        data.profilePic = null;
      } else if (!isSafeMediaReference(raw)) {
        return res.status(400).json({ error: 'Channel image must be an uploaded file or a valid URL' });
      } else {
        data.profilePic = String(raw).trim();
      }
    }

    if (!Object.keys(data).length) {
      return res.status(400).json({ error: 'Nothing to update' });
    }

    const updated = await prisma.socialAccount.update({
      where: { id: account.id },
      data
    });

    res.json({
      success: true,
      account: {
        id: updated.id,
        platform: updated.platform,
        accountId: updated.accountId,
        accountName: updated.accountName,
        isConnected: updated.isConnected,
        profileUrl: updated.profileUrl,
        profilePic: updated.profilePic,
        hasToken: Boolean(updated.accessToken),
        updatedAt: updated.updatedAt
      }
    });
  } catch (error) {
    console.error('[SOCIAL] update failed:', error.message);
    res.status(500).json({ error: 'Failed to update social account' });
  }
});

// GET /api/social/oauth/:provider/start - returns the provider auth URL
router.get('/oauth/:provider/start', (req, res) => {
  const provider = String(req.params.provider || '').toLowerCase();
  if (!['facebook', 'tiktok'].includes(provider)) {
    return res.status(400).json({ error: 'Unsupported OAuth provider' });
  }

  const config = providerConfig(provider);
  if (!config.configured) {
    return res.status(503).json({
      error: `${provider} OAuth is not configured. Add ${config.missing.join(' and ')} to the server environment.`,
      code: 'OAUTH_SETUP_REQUIRED',
      missing: config.missing
    });
  }

  const state = signState(req, provider);
  const redirect = redirectUri(req, provider);

  let url;
  if (provider === 'facebook') {
    const params = new URLSearchParams({
      client_id: process.env.FACEBOOK_APP_ID,
      redirect_uri: redirect,
      state,
      response_type: 'code',
      scope: [
        'pages_show_list',
        'pages_read_engagement',
        'pages_manage_posts',
        'instagram_basic',
        'instagram_content_publish'
      ].join(',')
    });
    url = `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`;
  } else {
    const params = new URLSearchParams({
      client_key: process.env.TIKTOK_CLIENT_KEY,
      redirect_uri: redirect,
      state,
      response_type: 'code',
      scope: 'user.info.basic,video.publish,video.upload'
    });
    url = `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
  }

  res.json({ success: true, url, redirectUri: redirect });
});

// GET /api/social/oauth/facebook/callback
router.get('/oauth/facebook/callback', async (req, res) => {
  const fail = (message) => res.redirect(`/dashboard?socialError=${encodeURIComponent(message)}#social`);

  try {
    if (req.query.error) {
      await recordIncomingWarning({ req, userId: req.userId, source: 'facebook', reason: 'unverified_connection' });
      return fail(String(req.query.error_description || req.query.error).slice(0, 200));
    }
    if (!verifyState(req, 'facebook', req.query.state)) {
      await recordIncomingWarning({ req, userId: req.userId, source: 'facebook', reason: 'unverified_connection' });
      return fail('Invalid or expired Facebook login state. Please try again.');
    }
    if (!providerConfig('facebook').configured) {
      return fail('Facebook OAuth is not configured on this server.');
    }
    if (!req.query.code) {
      await recordIncomingWarning({ req, userId: req.userId, source: 'facebook', reason: 'malformed_payload' });
      return fail('Facebook did not return a login code.');
    }

    const redirect = redirectUri(req, 'facebook');
    const tokenParams = new URLSearchParams({
      client_id: process.env.FACEBOOK_APP_ID,
      client_secret: process.env.FACEBOOK_APP_SECRET,
      redirect_uri: redirect,
      code: String(req.query.code)
    });
    const tokenRes = await fetch(`${GRAPH}/oauth/access_token?${tokenParams.toString()}`);
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      await recordIncomingWarning({ req, userId: req.userId, source: 'facebook', reason: 'unverified_connection' });
      return fail(tokenData.error?.message || 'Facebook token exchange failed.');
    }

    const pagesParams = new URLSearchParams({
      fields: 'id,name,access_token,instagram_business_account{id,username,profile_picture_url}',
      limit: '100',
      access_token: tokenData.access_token
    });
    const pagesRes = await fetch(`${GRAPH}/me/accounts?${pagesParams.toString()}`);
    const pagesData = await pagesRes.json();
    if (!pagesRes.ok || pagesData.error) {
      await recordIncomingWarning({ req, userId: req.userId, source: 'facebook', reason: 'unverified_connection' });
      return fail(pagesData.error?.message || 'Could not load Facebook pages.');
    }

    const pages = Array.isArray(pagesData.data) ? pagesData.data : [];
    if (pages.length === 0) {
      return fail('No Facebook Page was found for this account. You need to be a Page admin.');
    }

    const preferredPageId = String(process.env.FACEBOOK_PAGE_ID || '').trim();
    const page = pages.find((item) => item.id === preferredPageId) || pages[0];
    if (!page.access_token) {
      return fail('Facebook did not return a Page access token. Check your Page permissions.');
    }

    const connectionResults = [];

    const fbQuota = await canConnectPlatform(req.userId, 'facebook');
    if (!fbQuota.allowed) {
      connectionResults.push('facebook: plan limit reached');
    } else {
      await saveAccount({
        userId: req.userId,
        platform: 'facebook',
        accountId: page.id,
        accountName: page.name,
        accessToken: page.access_token,
        profileUrl: `https://www.facebook.com/${page.id}`
      });
      connectionResults.push('facebook: connected');
    }

    if (page.instagram_business_account && page.instagram_business_account.id) {
      const igQuota = await canConnectPlatform(req.userId, 'instagram');
      if (!igQuota.allowed) {
        connectionResults.push('instagram: plan limit reached');
      } else {
        await saveAccount({
          userId: req.userId,
          platform: 'instagram',
          accountId: page.instagram_business_account.id,
          accountName: page.instagram_business_account.username || page.name,
          accessToken: page.access_token,
          profileUrl: page.instagram_business_account.username
            ? `https://www.instagram.com/${page.instagram_business_account.username}`
            : null,
          profilePic: page.instagram_business_account.profile_picture_url || null
        });
        connectionResults.push('instagram: connected');
      }
    }

    const connected = connectionResults.filter((item) => item.endsWith(': connected'));
    if (connected.length === 0) {
      return fail(connectionResults.join('; ') || 'No Facebook or Instagram account was connected.');
    }
    return res.redirect(`/dashboard?social=connected&details=${encodeURIComponent(connectionResults.join('; '))}#social`);
  } catch (error) {
    console.error('[SOCIAL] Facebook OAuth error:', error.message);
    return fail('Facebook connection failed. Please try again.');
  }
});

// GET /api/social/oauth/tiktok/callback
router.get('/oauth/tiktok/callback', async (req, res) => {
  const fail = (message) => res.redirect(`/dashboard?socialError=${encodeURIComponent(message)}#social`);

  try {
    if (req.query.error) {
      await recordIncomingWarning({ req, userId: req.userId, source: 'tiktok', reason: 'unverified_connection' });
      return fail(String(req.query.error_description || req.query.error).slice(0, 200));
    }
    if (!verifyState(req, 'tiktok', req.query.state)) {
      await recordIncomingWarning({ req, userId: req.userId, source: 'tiktok', reason: 'unverified_connection' });
      return fail('Invalid or expired TikTok login state. Please try again.');
    }
    if (!providerConfig('tiktok').configured) {
      return fail('TikTok OAuth is not configured on this server.');
    }
    if (!req.query.code) {
      await recordIncomingWarning({ req, userId: req.userId, source: 'tiktok', reason: 'malformed_payload' });
      return fail('TikTok did not return a login code.');
    }

    const quota = await canConnectPlatform(req.userId, 'tiktok');
    if (!quota.allowed) return fail(quota.message);

    const tokenRes = await fetch(TIKTOK_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: new URLSearchParams({
        client_key: process.env.TIKTOK_CLIENT_KEY,
        client_secret: process.env.TIKTOK_CLIENT_SECRET,
        code: String(req.query.code),
        grant_type: 'authorization_code',
        redirect_uri: redirectUri(req, 'tiktok')
      }).toString()
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      await recordIncomingWarning({ req, userId: req.userId, source: 'tiktok', reason: 'unverified_connection' });
      return fail(tokenData.error_description || tokenData.error || 'TikTok token exchange failed.');
    }

    let userName = 'TikTok account';
    let avatar = null;
    try {
      const infoRes = await fetch(TIKTOK_USER_URL, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      const info = await infoRes.json();
      if (info?.data?.user) {
        userName = info.data.user.display_name || userName;
        avatar = info.data.user.avatar_url || null;
      }
    } catch (infoError) {
      console.warn('[SOCIAL] TikTok profile lookup failed:', infoError.message);
    }

    const expiresAt = tokenData.expires_in
      ? new Date(Date.now() + Number(tokenData.expires_in) * 1000)
      : null;

    await saveAccount({
      userId: req.userId,
      platform: 'tiktok',
      accountId: tokenData.open_id || crypto.randomUUID(),
      accountName: userName,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || null,
      expiresAt,
      profilePic: avatar
    });

    return res.redirect('/dashboard?social=connected#social');
  } catch (error) {
    console.error('[SOCIAL] TikTok OAuth error:', error.message);
    return fail('TikTok connection failed. Please try again.');
  }
});

// POST /api/social/connect - manual/token connection (WhatsApp or advanced)
router.post('/connect', async (req, res) => {
  try {
    const platform = String(req.body.platform || '').toLowerCase();
    const accountName = sanitizeText(req.body.accountName, 200);
    const accountId = sanitizeText(req.body.accountId, 200);
    const accessToken = isNonEmptyString(req.body.accessToken, 4000) ? req.body.accessToken : null;
    const profileUrl = isNonEmptyString(req.body.profileUrl, 2000) ? req.body.profileUrl.trim() : null;
    const profilePic = isSafeMediaReference(req.body.profilePic) ? String(req.body.profilePic).trim() : null;

    if (!PLATFORMS.has(platform)) {
      return res.status(400).json({ error: 'Platform must be facebook, instagram, tiktok, whatsapp or youtube' });
    }
    if (!accountId || !accountName) {
      return res.status(400).json({ error: 'Account ID and name are required' });
    }

    const quota = await canConnectPlatform(req.userId, platform);
    if (!quota.allowed) {
      return res.status(403).json({ error: quota.message, code: 'PLAN_LIMIT', quota: quota.quota });
    }

    // Facebook, Instagram and TikTok need a real token to publish. Without one
    // the dashboard must use OAuth instead of pretending the account works.
    if (!MANUAL_ONLY.has(platform) && !accessToken) {
      const config = providerConfig(platform === 'instagram' ? 'facebook' : platform);
      if (!config.configured) {
        return res.status(503).json({
          error: `${platform} OAuth is not configured. Add ${config.missing.join(' and ')} to the server environment, or connect with an access token.`,
          code: 'OAUTH_SETUP_REQUIRED'
        });
      }
      return res.status(400).json({
        error: `Use "Connect with ${platform === 'tiktok' ? 'TikTok' : (platform === 'youtube' ? 'YouTube' : 'Facebook')}" to authorize this account. A name and ID alone cannot publish.`,
        code: 'OAUTH_REQUIRED',
        oauthUrl: `/api/social/oauth/${platform === 'instagram' ? 'facebook' : platform}/start`
      });
    }

    const account = await saveAccount({
      userId: req.userId,
      platform,
      accountId,
      accountName,
      accessToken,
      profilePic,
      profileUrl: platform === 'whatsapp'
        ? `https://wa.me/${accountId.replace(/\D/g, '')}`
        : (platform === 'youtube' ? (profileUrl || (accountId ? `https://www.youtube.com/channel/${encodeURIComponent(accountId)}` : null)) : null)
    });

    res.json({
      success: true,
      account: {
        id: account.id,
        platform: account.platform,
        accountId: account.accountId,
        accountName: account.accountName,
        isConnected: account.isConnected,
        profileUrl: account.profileUrl,
        hasToken: Boolean(account.accessToken)
      }
    });
  } catch (error) {
    console.error('[SOCIAL] connect failed:', error.message);
    res.status(500).json({ error: 'Failed to connect social account' });
  }
});

// POST /api/social/disconnect
router.post('/disconnect', async (req, res) => {
  try {
    const platform = String(req.body.platform || '').toLowerCase();
    if (!PLATFORMS.has(platform)) {
      return res.status(400).json({ error: 'Invalid platform' });
    }

    await prisma.socialAccount.updateMany({
      where: { userId: req.userId, platform },
      data: { isConnected: false, accessToken: null, refreshToken: null }
    });

    res.json({ success: true, message: `${platform} disconnected` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to disconnect' });
  }
});

async function refreshExpiredToken(account, platform) {
  const currentToken = account.accessToken ? decryptToken(account.accessToken) : null;
  const storedRefresh = account.refreshToken ? decryptToken(account.refreshToken) : null;
  let updated = null;

  try {
    if (platform === 'facebook' || platform === 'instagram') {
      const appId = process.env.FACEBOOK_APP_ID;
      const appSecret = process.env.FACEBOOK_APP_SECRET;
      if (!appId || !appSecret || !currentToken) return null;
      const url = new URL(`${GRAPH}/oauth/access_token`);
      url.searchParams.set('grant_type', 'fb_exchange_token');
      url.searchParams.set('client_id', appId);
      url.searchParams.set('client_secret', appSecret);
      url.searchParams.set('fb_exchange_token', currentToken);
      const res = await fetch(url.toString(), { method: 'GET' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) return null;
      updated = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || storedRefresh,
        expiresAt: data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : null
      };
    } else if (platform === 'tiktok') {
      if (!storedRefresh || !process.env.TIKTOK_CLIENT_KEY || !process.env.TIKTOK_CLIENT_SECRET) return null;
      const res = await fetch(TIKTOK_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_key: process.env.TIKTOK_CLIENT_KEY,
          client_secret: process.env.TIKTOK_CLIENT_SECRET,
          grant_type: 'refresh_token',
          refresh_token: storedRefresh
        }).toString()
      });
      const data = await res.json().catch(() => ({}));
      const token = data.data && data.data.access_token ? data.data : data;
      if (!res.ok || !token.access_token) return null;
      updated = {
        accessToken: token.access_token,
        refreshToken: token.refresh_token || storedRefresh,
        expiresAt: token.expires_in ? new Date(Date.now() + Number(token.expires_in) * 1000) : null
      };
    } else if (platform === 'youtube') {
      const { oauthAccessToken } = require('../services/youtube');
      const accessToken = await oauthAccessToken();
      if (!accessToken) return null;
      updated = {
        accessToken,
        refreshToken: storedRefresh || process.env.YOUTUBE_REFRESH_TOKEN || process.env.YOUTUBE_REFRESHk_TOKEN || null,
        expiresAt: new Date(Date.now() + 3500 * 1000)
      };
    }
  } catch (error) {
    console.error(`[SOCIAL] ${platform} token refresh failed:`, error.message);
    return null;
  }

  if (!updated) return null;
  await prisma.socialAccount.update({
    where: { id: account.id },
    data: {
      accessToken: encryptToken(updated.accessToken),
      refreshToken: updated.refreshToken ? encryptToken(updated.refreshToken) : null,
      expiresAt: updated.expiresAt,
      isConnected: true
    }
  });
  return { ...account, expiresAt: updated.expiresAt, tokenValue: updated.accessToken };
}

async function directPublish(req, platform) {
  let account = await prisma.socialAccount.findFirst({
    where: { userId: req.userId, platform, isConnected: true }
  });
  if (!account || !account.accessToken) {
    const err = new Error(`${platform} account is not connected. Use the Social Media page to connect it.`);
    err.status = 400;
    throw err;
  }

  let accessToken = account.tokenValue || decryptToken(account.accessToken);
  if (account.expiresAt && new Date(account.expiresAt).getTime() <= Date.now() + 5 * 60 * 1000) {
    const refreshed = await refreshExpiredToken(account, platform);
    if (!refreshed) {
      await prisma.socialAccount.update({
        where: { id: account.id },
        data: { isConnected: false, accessToken: null, refreshToken: null }
      });
      const err = new Error(`${platform} access token expired. Reconnect your account in Social Media.`);
      err.status = 401;
      throw err;
    }
    account = refreshed;
    accessToken = refreshed.tokenValue;
  }

  const result = await publishToPlatform(platform, {
    caption: sanitizeText(req.body.caption, 5000),
    imageUrl: req.body.imageUrl,
    videoUrl: req.body.videoUrl
  }, {
    phone: req.body.phone,
    accessToken,
    pageId: platform === 'facebook' ? account.accountId : undefined,
    igUserId: platform === 'instagram' ? account.accountId : undefined
  });

  if (!isPublished(result)) {
    const err = new Error(result.error || result.note || `Could not publish to ${platform}.`);
    err.status = result.status === 'simulated' ? 400 : 502;
    throw err;
  }
  return result;
}

// POST /api/social/post - Publish a post to selected platforms
router.post('/post', async (req, res) => {
  try {
    const { caption, imageUrl, videoUrl, platforms } = req.body || {};
    const platformList = Array.isArray(platforms) ? platforms : [String(platforms || '').toLowerCase()];

    if (!caption && !imageUrl && !videoUrl) {
      return res.status(400).json({ error: 'Post must have at least a caption, image, or video' });
    }
    if (!platformList || platformList.length === 0) {
      return res.status(400).json({ error: 'At least one platform must be selected' });
    }

    const results = [];
    for (const platform of platformList) {
      try {
        // Check if account is connected
        const account = await prisma.socialAccount.findFirst({
          where: { userId: req.userId, platform, isConnected: true }
        });
        if (!account || !account.accessToken) {
          results.push({
            platform,
            status: 'error',
            error: `${platform} account is not connected. Connect it in the Social Media page first.`
          });
          continue;
        }

        // Refresh token if needed
        let accessToken = account.tokenValue || decryptToken(account.accessToken);
        if (account.expiresAt && new Date(account.expiresAt).getTime() <= Date.now() + 5 * 60 * 1000) {
          const refreshed = await refreshExpiredToken(account, platform);
          if (!refreshed) {
            results.push({
              platform,
              status: 'error',
              error: `${platform} access token expired. Reconnect your account.`
            });
            continue;
          }
          accessToken = refreshed.tokenValue;
          account = refreshed;
        }

        // Publish to platform
        const result = await publishToPlatform(platform, {
          caption: sanitizeText(caption, 5000),
          imageUrl,
          videoUrl
        }, {
          phone: req.body.phone,
          accessToken,
          pageId: platform === 'facebook' ? account.accountId : undefined,
          igUserId: platform === 'instagram' ? account.accountId : undefined
        });

        if (!isPublished(result)) {
          results.push({
            platform,
            status: result.status || 'error',
            error: result.error || `Could not publish to ${platform}.`
          });
        } else {
          results.push({
            platform,
            status: 'posted',
            postId: result.postId,
            url: result.url || null
          });
        }
      } catch (platformError) {
        results.push({
          platform,
          status: 'error',
          error: platformError.message || `Failed to publish to ${platform}`
        });
      }
    }

    res.json({
      success: true,
      results,
      posted: results.filter(r => r.status === 'posted').length,
      failed: results.filter(r => r.status === 'error').length
    });
  } catch (error) {
    console.error('[SOCIAL] Post error:', error.message);
    res.status(500).json({ error: 'Failed to publish post' });
  }
});

// POST /api/social/post-to-facebook - legacy direct publish

// ============================================
// REAL SOCIAL STATS - fetched live from the
// connected Facebook / Instagram / TikTok APIs.
// No numbers are invented: if a platform cannot be
// reached the field is null and an error is returned.
// ============================================
function decryptSafe(value) {
  if (!value) return null;
  try {
    return decryptToken(value);
  } catch (error) {
    console.warn('[SOCIAL] token decrypt failed:', error.message);
    return null;
  }
}

async function fetchFacebookStats(account) {
  const token = decryptSafe(account.accessToken);
  if (!token) throw new Error('Missing Facebook access token');

  const params = new URLSearchParams({
    fields: 'id,name,fan_count,followers_count,posts.limit(5){id,message,created_time,permalink_url,likes.summary(true).limit(0),comments.summary(true).limit(0),shares}',
    access_token: token
  });
  const response = await fetch(`${GRAPH}/${encodeURIComponent(account.accountId)}?${params.toString()}`);
  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error((data.error && data.error.message) || `Facebook HTTP ${response.status}`);
  }

  const recent = ((data.posts && data.posts.data) || []).map((post) => ({
    id: post.id,
    message: post.message || '',
    url: post.permalink_url || null,
    createdAt: post.created_time || null,
    likes: post.likes && post.likes.summary ? post.likes.summary.total_count : 0,
    comments: post.comments && post.comments.summary ? post.comments.summary.total_count : 0,
    shares: post.shares ? post.shares.count : 0
  }));

  return {
    platform: 'facebook',
    accountName: data.name || account.accountName,
    followers: data.followers_count != null ? data.followers_count : null,
    likes: data.fan_count != null ? data.fan_count : null,
    postsCount: recent.length,
    recent,
    source: 'facebook_graph'
  };
}

async function fetchInstagramStats(account) {
  const token = decryptSafe(account.accessToken);
  if (!token) throw new Error('Missing Instagram access token');

  const params = new URLSearchParams({
    fields: 'id,username,followers_count,follows_count,media_count,media.limit(5){id,caption,media_type,permalink,timestamp,like_count,comments_count}',
    access_token: token
  });
  const response = await fetch(`${GRAPH}/${encodeURIComponent(account.accountId)}?${params.toString()}`);
  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error((data.error && data.error.message) || `Instagram HTTP ${response.status}`);
  }

  const recent = ((data.media && data.media.data) || []).map((media) => ({
    id: media.id,
    message: media.caption || '',
    url: media.permalink || null,
    createdAt: media.timestamp || null,
    likes: media.like_count || 0,
    comments: media.comments_count || 0,
    shares: 0,
    thumbnail: null
  }));

  return {
    platform: 'instagram',
    accountName: data.username || account.accountName,
    followers: data.followers_count != null ? data.followers_count : null,
    following: data.follows_count != null ? data.follows_count : null,
    likes: null,
    postsCount: data.media_count != null ? data.media_count : recent.length,
    recent,
    source: 'instagram_graph'
  };
}

async function fetchTikTokStats(account) {
  const token = decryptSafe(account.accessToken);
  if (!token) throw new Error('Missing TikTok access token');

  const infoRes = await fetch(
    'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url,follower_count,following_count,likes_count,video_count',
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const info = await infoRes.json();
  const infoError = info && info.error;
  if (!infoRes.ok || (infoError && infoError.code && infoError.code !== 'ok')) {
    throw new Error((infoError && infoError.message) || `TikTok HTTP ${infoRes.status}`);
  }
  const user = (info.data && info.data.user) || {};

  let recent = [];
  try {
    const listRes = await fetch(
      'https://open.tiktokapis.com/v2/video/list/?fields=id,title,cover_image_url,share_url,create_time,like_count,comment_count,share_count,view_count',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ max_count: 5 })
      }
    );
    const list = await listRes.json();
    if (listRes.ok && list.data && Array.isArray(list.data.videos)) {
      recent = list.data.videos.map((video) => ({
        id: video.id,
        message: video.title || '',
        url: video.share_url || null,
        createdAt: video.create_time ? new Date(Number(video.create_time) * 1000).toISOString() : null,
        likes: video.like_count || 0,
        comments: video.comment_count || 0,
        shares: video.share_count || 0,
        views: video.view_count || 0,
        thumbnail: video.cover_image_url || null
      }));
    }
  } catch (error) {
    console.warn('[SOCIAL] TikTok video list failed:', error.message);
  }

  return {
    platform: 'tiktok',
    accountName: user.display_name || account.accountName,
    followers: user.follower_count != null ? user.follower_count : null,
    following: user.following_count != null ? user.following_count : null,
    likes: user.likes_count != null ? user.likes_count : null,
    postsCount: user.video_count != null ? user.video_count : recent.length,
    recent,
    source: 'tiktok_open_api'
  };
}

async function fetchYouTubeStats(account) {
  const token = decryptSafe(account.accessToken);
  const key = process.env.YOUTUBE_API_KEY;
  let url;
  if (token) {
    url = 'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true';
  } else if (key) {
    const params = new URLSearchParams({ part: 'snippet,statistics', key });
    if (account.accountId && !/^channel-/i.test(account.accountId)) {
      params.set('id', account.accountId);
    } else {
      const handle = youtubeHandle(account);
      if (!handle) throw new Error('Add a real channel ID or @handle to load YouTube stats');
      params.set('forHandle', handle);
    }
    url = `https://www.googleapis.com/youtube/v3/channels?${params.toString()}`;
  } else {
    throw new Error('Missing YouTube access token or API key');
  }
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(url, { headers });
  const data = await response.json();
  if (!response.ok || (data.error && data.error.message)) {
    throw new Error((data.error && data.error.message) || `YouTube HTTP ${response.status}`);
  }
  const channel = Array.isArray(data.items) && data.items[0] ? data.items[0] : null;
  if (!channel) throw new Error('YouTube channel not found');
  const stats = channel.statistics || {};
  const thumbnails = (channel.snippet && channel.snippet.thumbnails) || {};
  const profilePic = safeYouTubeImage(
    (thumbnails.high && thumbnails.high.url) ||
    (thumbnails.medium && thumbnails.medium.url) ||
    (thumbnails.default && thumbnails.default.url)
  );
  return {
    platform: 'youtube',
    accountName: (channel.snippet && channel.snippet.title) || account.accountName,
    channelId: channel.id || account.accountId,
    profilePic,
    followers: stats.subscriberCount != null ? Number(stats.subscriberCount) : null,
    likes: stats.viewCount != null ? Number(stats.viewCount) : null,
    postsCount: stats.videoCount != null ? Number(stats.videoCount) : null,
    recent: [],
    source: 'youtube_data_api'
  };
}

// GET /api/social/stats - live stats for every connected platform
router.get('/stats', async (req, res) => {
  try {
    const cacheKey = `stats-${req.userId}`;
    const cached = STATS_CACHE.get(cacheKey);
    if (cached && Date.now() - cached.at < STATS_TTL) {
      res.json({
        success: true,
        stats: cached.stats,
        errors: cached.errors,
        fetchedAt: cached.fetchedAt
      });
      return;
    }

    const accounts = await prisma.socialAccount.findMany({
      where: { userId: req.userId, isConnected: true }
    });

    const stats = { facebook: null, instagram: null, tiktok: null, whatsapp: null, youtube: null };
    const errors = {};

    await Promise.all(accounts.map(async (account) => {
      try {
        if (account.platform === 'facebook') {
          stats.facebook = await fetchFacebookStats(account);
        } else if (account.platform === 'instagram') {
          stats.instagram = await fetchInstagramStats(account);
        } else if (account.platform === 'tiktok') {
          stats.tiktok = await fetchTikTokStats(account);
        } else if (account.platform === 'youtube') {
          stats.youtube = await fetchYouTubeStats(account);
          const update = {};
          if (!account.profilePic && stats.youtube.profilePic) update.profilePic = stats.youtube.profilePic;
          if (/^channel-/i.test(account.accountId || '') && stats.youtube.channelId) update.accountId = stats.youtube.channelId;
          if (Object.keys(update).length) {
            await prisma.socialAccount.update({ where: { id: account.id }, data: update });
          }
        } else if (account.platform === 'whatsapp') {
          stats.whatsapp = {
            platform: 'whatsapp',
            accountName: account.accountName,
            followers: null,
            likes: null,
            postsCount: null,
            recent: [],
            source: 'whatsapp_share_links'
          };
        }
      } catch (error) {
        errors[account.platform] = error.message;
      }
    }));

    const result = {
      success: true,
      stats,
      errors,
      fetchedAt: new Date().toISOString()
    };

    STATS_CACHE.set(cacheKey, {
      ...result,
      at: Date.now(),
      stats,
      errors
    });

    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    res.json(result);
  } catch (error) {
    console.error('[SOCIAL] stats failed:', error.message);
    res.status(500).json({ error: 'Failed to fetch social stats' });
  }
});

module.exports = router;
