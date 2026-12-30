// ============================================
// POSTS ROUTES - Post CRUD + Social Publishing
// ============================================
const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const { authMiddleware, requireRole } = require('../middleware/auth');
const { publishToPlatform, isPublished, resultPostId } = require('../services/socialPublisher');
const { deleteUploadedFile } = require('../utils/files');
const { hasValidSignature } = require('../utils/uploads');
const { getPublicBaseUrl, toAbsoluteUrl } = require('../utils/publicUrl');
const { decryptToken } = require('../utils/tokens');
const { getUserPlan, checkQuota } = require('../services/plans');
const {
  isNonEmptyString,
  sanitizeText,
  toStringArray,
  isSafeMediaReference
} = require('../utils/validate');

const prisma = require('../prisma');
const { emitDashboardActivity, emitDashboardStats } = require('../utils/realtime');
const { emitToUser } = require('../socket/hub');

// Guard: track in-flight publish requests per post ID (prevents duplicate clicks)
const inFlightPubs = new Set();

const PUBLISH_FEE = 50;
const ALLOWED_PLATFORMS = new Set(['facebook', 'instagram', 'tiktok', 'youtube', 'whatsapp']);
const MAX_MEDIA_SIZE = 50 * 1024 * 1024; // 50MB max (matches multer limit)
const MAX_VIDEO_DURATION = 900; // 15 minutes in seconds - max for Reels/short-form
const SUPPORTED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const SUPPORTED_VIDEO_MIME = ['video/mp4', 'video/webm', 'video/quicktime'];

// All routes require SELLER/ADMIN role
router.use(authMiddleware, requireRole('SELLER', 'ADMIN'));

function normalizePlatforms(value) {
  return toStringArray(value, 5, 20)
    .map((platform) => platform.toLowerCase())
    .filter((platform, index, list) => ALLOWED_PLATFORMS.has(platform) && list.indexOf(platform) === index);
}

const PLATFORM_MEDIA_RULES = {
  facebook: { text: true, image: true, video: true, label: 'Facebook' },
  instagram: { text: false, image: true, video: true, label: 'Instagram' },
  tiktok: { text: false, image: false, video: true, label: 'TikTok' },
  youtube: { text: false, image: false, video: true, label: 'YouTube' },
  whatsapp: { text: true, image: true, video: false, label: 'WhatsApp' }
};

function checkLocalUpload(url, allowedMimes, kind) {
  const raw = String(url || '').trim().split('?')[0];
  const match = /^\/uploads\/([A-Za-z0-9._-]+)$/.exec(raw);
  if (!match) return null;
  const fullPath = path.join(__dirname, '..', '..', 'public', 'uploads', match[1]);
  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch (e) {
    return { ok: false, error: `Uploaded ${kind} file not found` };
  }
  if (!stat.isFile()) return { ok: false, error: `Uploaded ${kind} file not found` };
  if (stat.size > MAX_MEDIA_SIZE) {
    return { ok: false, error: `${kind === 'image' ? 'Image' : 'Video'} file is too large. Maximum size is 50MB.` };
  }
  for (const mime of allowedMimes) {
    if (hasValidSignature(fullPath, mime)) return { ok: true, contentType: mime };
  }
  return {
    ok: false,
    error: kind === 'image'
      ? 'Unsupported image format. Use JPEG, PNG, GIF or WebP.'
      : 'Unsupported video format. Use MP4, WebM or QuickTime.'
  };
}

async function headMedia(url, publicBaseUrl, allowedMimes, kind) {
  const local = checkLocalUpload(url, allowedMimes, kind);
  if (local) return local;
  const absolute = toAbsoluteUrl(url, publicBaseUrl);
  if (!absolute || !/^https?:\/\/.+/.test(absolute)) {
    return { ok: false, error: 'Media URL must be an uploaded file or an absolute HTTP(S) URL' };
  }
  let response;
  try {
    response = await fetch(absolute, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
  } catch (e) {
    return { ok: false, error: `Could not fetch ${kind} URL` };
  }
  if (!response.ok) {
    return { ok: false, error: `Could not fetch ${kind} URL (HTTP ${response.status})` };
  }
  return { ok: true, response };
}

async function validateMediaForPlatform(platform, postCfg, publicBaseUrl) {
  const rule = PLATFORM_MEDIA_RULES[platform];
  if (!rule) return { ok: false, error: `Unsupported platform: ${platform}` };

  const imageUrl = postCfg.imageUrl || null;
  const videoUrl = postCfg.videoUrl || null;
  const hasText = Boolean(String(postCfg.text || '').trim());

  if (!imageUrl && !videoUrl) {
    if (rule.text) {
      return hasText ? { ok: true } : { ok: false, error: 'Write a caption or title for a text-only post' };
    }
    const need = rule.video && !rule.image ? 'a video' : 'a photo or video';
    return { ok: false, error: `${rule.label} requires ${need}` };
  }
  if (videoUrl && !rule.video) {
    return { ok: false, error: `${rule.label} does not support video publishing yet` };
  }
  if (imageUrl && !rule.image) {
    return { ok: false, error: `${rule.label} requires a video` };
  }

  if (imageUrl) {
    const img = await headMedia(imageUrl, publicBaseUrl, SUPPORTED_IMAGE_MIME, 'image');
    if (!img.ok) return { ok: false, error: img.error.replace('media URL', 'image URL') };
    const contentType = img.response ? (img.response.headers.get('content-type') || '') : img.contentType;
    if (!SUPPORTED_IMAGE_MIME.some(m => contentType.includes(m))) {
      return { ok: false, error: 'Unsupported image format. Use JPEG, PNG, GIF or WebP.' };
    }
  }

  if (videoUrl) {
    const vid = await headMedia(videoUrl, publicBaseUrl, SUPPORTED_VIDEO_MIME, 'video');
    if (!vid.ok) return { ok: false, error: vid.error.replace('media URL', 'video URL') };
    const contentType = vid.response ? (vid.response.headers.get('content-type') || '') : vid.contentType;
    if (!SUPPORTED_VIDEO_MIME.some(m => contentType.includes(m))) {
      return { ok: false, error: 'Unsupported video format. Use MP4, WebM or QuickTime.' };
    }
    const contentLength = vid.response && vid.response.headers.get('content-length');
    if (contentLength && Number(contentLength) > MAX_MEDIA_SIZE) {
      return { ok: false, error: 'Video file is too large. Maximum size is 50MB.' };
    }
  }

  return { ok: true };
}

function normalizeCaption(caption, platform) {
  if (!caption) return caption;
  const maxCaps = {
    facebook: 2200,
    instagram: 2200,
    tiktok: 2200,
    youtube: 5000,
    whatsapp: 1000
  };
  let result = caption.trim().slice(0, (maxCaps[platform] || 5000));
  return result;
}

async function resolvePublishEntitlement(user) {
  const now = new Date();
  const inFreeTrial = Boolean(user.freeTrialExpiry && new Date(user.freeTrialExpiry) > now);
  const legacyActive = Boolean(user.subscriptionExpiry && new Date(user.subscriptionExpiry) > now);
  const { plan } = await getUserPlan(user.id);

  const isAdmin = user.role === 'ADMIN';
  const hasPaidPlan = plan.code !== 'FREE' || legacyActive;
  const canUse = isAdmin || inFreeTrial || hasPaidPlan || plan.code === 'FREE';

  return {
    plan,
    inFreeTrial,
    hasPaidPlan,
    canUse,
    // Free-plan users pay the small per-post fee from their wallet. Paid plans
    // already include posting in the subscription price.
    shouldCharge: !isAdmin && !inFreeTrial && !hasPaidPlan
  };
}

async function notify(userId, title, message, type, link) {
  try {
    await prisma.notification.create({ data: { userId, title, message, type, link } });
  } catch (error) {
    console.error('[NOTIFY] failed:', error.message);
  }
}

// GET /api/posts - List all posts
router.get('/', async (req, res) => {
  try {
    const posts = await prisma.post.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' },
      include: { media: { select: { id: true, url: true, mediaType: true } } }
    });
    res.json({ success: true, posts });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch posts' });
  }
});

// POST /api/posts - Create post
router.post('/', async (req, res) => {
  try {
    const { title, caption, imageUrl, videoUrl, platforms, language, scheduledAt } = req.body;

    if (!isNonEmptyString(title, 200)) {
      return res.status(400).json({ error: 'Post title is required (max 200 characters)' });
    }
    if (language !== undefined && !['rw', 'en', 'fr'].includes(language)) {
      return res.status(400).json({ error: 'Language must be rw, en or fr' });
    }
    if (imageUrl && !isSafeMediaReference(imageUrl)) {
      return res.status(400).json({ error: 'Image must be an uploaded file or a valid URL' });
    }
    if (videoUrl && !isSafeMediaReference(videoUrl)) {
      return res.status(400).json({ error: 'Video must be an uploaded file or a valid URL' });
    }

    let scheduledDate = null;
    if (scheduledAt) {
      scheduledDate = new Date(scheduledAt);
      if (Number.isNaN(scheduledDate.getTime())) {
        return res.status(400).json({ error: 'Invalid scheduled date' });
      }
      if (scheduledDate <= new Date()) {
        return res.status(400).json({ error: 'Scheduled time must be in the future' });
      }
    }

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    const entitlement = await resolvePublishEntitlement(user);
    if (!entitlement.canUse) {
      return res.status(403).json({
        error: 'Posting is not available on your current plan.',
        code: 'SUBSCRIPTION_REQUIRED'
      });
    }

    if (scheduledDate) {
      const quota = await checkQuota(req.userId, 'scheduledPosts');
      if (!quota.allowed) {
        return res.status(403).json({
          error: `Your ${quota.planCode} plan allows ${quota.limit} scheduled posts. Upgrade to schedule more.`,
          code: 'PLAN_LIMIT',
          quota
        });
      }
    }

    const post = await prisma.post.create({
      data: {
        userId: req.userId,
        title: title.trim(),
        caption: sanitizeText(caption, 5000),
        imageUrl: imageUrl || null,
        videoUrl: videoUrl || null,
        platforms: normalizePlatforms(platforms),
        language: language || 'rw',
        scheduledAt: scheduledDate,
        status: scheduledDate ? 'scheduled' : 'draft'
      }
    });

    emitToUser(req.userId, 'post:changed', {
      action: 'created',
      id: post.id,
      title: post.title,
      at: new Date().toISOString()
    });
    res.json({ success: true, message: 'Post created!', post });
  } catch (error) {
    console.error('Create post error:', error);
    res.status(500).json({ error: 'Failed to create post' });
  }
});

// PUT /api/posts/:id - Update post
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { title, caption, imageUrl, videoUrl, platforms, language, scheduledAt } = req.body;

    const post = await prisma.post.findFirst({ where: { id, userId: req.userId } });
    if (!post) return res.status(404).json({ error: 'Post not found' });

    if (title !== undefined && !isNonEmptyString(title, 200)) {
      return res.status(400).json({ error: 'Post title must be between 1 and 200 characters' });
    }
    if (language !== undefined && !['rw', 'en', 'fr'].includes(language)) {
      return res.status(400).json({ error: 'Language must be rw, en or fr' });
    }
    if (imageUrl !== undefined && imageUrl && !isSafeMediaReference(imageUrl)) {
      return res.status(400).json({ error: 'Image must be an uploaded file or a valid URL' });
    }
    if (videoUrl !== undefined && videoUrl && !isSafeMediaReference(videoUrl)) {
      return res.status(400).json({ error: 'Video must be an uploaded file or a valid URL' });
    }

    let scheduledDate;
    if (scheduledAt !== undefined) {
      if (scheduledAt) {
        scheduledDate = new Date(scheduledAt);
        if (Number.isNaN(scheduledDate.getTime()) || scheduledDate <= new Date()) {
          return res.status(400).json({ error: 'Scheduled time must be a valid future date' });
        }
      } else {
        scheduledDate = null;
      }
    }

    const updated = await prisma.post.update({
      where: { id },
      data: {
        ...(title !== undefined && { title: title.trim() }),
        ...(caption !== undefined && { caption: sanitizeText(caption, 5000) }),
        ...(imageUrl !== undefined && { imageUrl }),
        ...(videoUrl !== undefined && { videoUrl }),
        ...(platforms !== undefined && { platforms: normalizePlatforms(platforms) }),
        ...(language !== undefined && { language }),
        ...(scheduledAt !== undefined && {
          scheduledAt: scheduledDate,
          status: scheduledDate ? 'scheduled' : (post.status === 'scheduled' ? 'draft' : post.status),
          // Re-scheduling resets the retry queue.
          publishAttempts: scheduledDate ? 0 : post.publishAttempts,
          lastError: scheduledDate ? null : post.lastError,
          nextRetryAt: null
        })
      }
    });

    emitToUser(req.userId, 'post:changed', {
      action: 'updated',
      id: updated.id,
      title: updated.title,
      at: new Date().toISOString()
    });
    res.json({ success: true, post: updated });
  } catch (error) {
    console.error('Update post error:', error);
    res.status(500).json({ error: 'Failed to update post' });
  }
});

// DELETE /api/posts/:id - Delete post
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const post = await prisma.post.findFirst({ where: { id, userId: req.userId } });
    if (!post) return res.status(404).json({ error: 'Post not found' });

    await prisma.post.delete({ where: { id } });

    // Clean up orphaned media files from disk
    if (post.imageUrl) deleteUploadedFile(post.imageUrl);
    if (post.videoUrl) deleteUploadedFile(post.videoUrl);

    emitToUser(req.userId, 'post:changed', {
      action: 'deleted',
      id: post.id,
      at: new Date().toISOString()
    });
    res.json({ success: true, message: 'Post deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete post' });
  }
});

// POST /api/posts/:id/publish - Publish to social media
router.post('/:id/publish', async (req, res) => {
  try {
    const { id } = req.params;
    const post = await prisma.post.findFirst({ where: { id, userId: req.userId } });
    if (!post) return res.status(404).json({ error: 'Post not found' });

    const platforms = Array.isArray(post.platforms) ? post.platforms.filter(Boolean) : [];
    if (platforms.length === 0) {
      return res.status(400).json({ error: 'Select at least one platform before publishing.' });
    }

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    const entitlement = await resolvePublishEntitlement(user);
    if (!entitlement.canUse) {
      return res.status(403).json({ error: 'Publishing is not available on your current plan.', code: 'SUBSCRIPTION_REQUIRED' });
    }

    // Free-plan users pay from wallet; the fee is only charged after a real
    // platform confirms a publish. Paid plans and trials are never charged.
    const shouldCharge = entitlement.shouldCharge;
    if (shouldCharge && user.walletBalance < PUBLISH_FEE) {
      return res.status(400).json({
        error: `Insufficient balance. Need ${PUBLISH_FEE} RWF to publish on the Free plan, or upgrade to a paid plan.`,
        code: 'INSUFFICIENT_BALANCE'
      });
    }

    const contactLine = user.phone ? `\n\nKanda / Call: ${user.phone}` : '';
    const storeUrl = user.storeSlug
      ? `${publicBaseUrl}/store/${user.storeSlug}`
      : null;
    const ctaLine = user.phone
      ? `\n\nDiscover this product on Publistic Business: ${storeUrl || ''}`
      : '';
    const fullCaption = ((post.caption || post.title || '').trim()) + contactLine + ctaLine;
    if (!fullCaption.trim()) {
      return res.status(400).json({ error: 'Write a caption or title before publishing.' });
    }

    // Duplicate publish prevention: if this post is already being published,
    // reject the new request instead of queuing another publish.
    if (inFlightPubs.has(post.id)) {
      return res.status(409).json({ error: 'This post is already being published. Please wait for the current publish to complete.' });
    }
    const publicBaseUrl = getPublicBaseUrl(req);

    const mediaValidation = await Promise.all(
      platforms.map((platform) => validateMediaForPlatform(platform, {
        imageUrl: post.imageUrl,
        videoUrl: post.videoUrl,
        text: fullCaption
      }, publicBaseUrl))
    );
    const mediaErrors = mediaValidation.filter((v) => !v.ok).map((v) => v.error).join('; ');
    if (mediaErrors) {
      return res.status(400).json({ error: `Post validation failed: ${mediaErrors}` });
    }

    const accounts = await prisma.socialAccount.findMany({
      where: { userId: req.userId, isConnected: true },
      select: { platform: true, accountId: true, accountName: true, accessToken: true }
    });
    const accountByPlatform = {};
    for (const account of accounts) accountByPlatform[account.platform] = account;

    const platformPromises = platforms.map(platform => {
      const account = accountByPlatform[platform];
      const caption = normalizeCaption(fullCaption, platform);
      return publishToPlatform(platform, {
        caption: caption,
        imageUrl: post.imageUrl,
        videoUrl: post.videoUrl
      }, {
        phone: user.phone,
        publicBaseUrl,
        accessToken: account?.accessToken ? decryptToken(account.accessToken) : undefined,
        pageId: platform === 'facebook' ? account?.accountId : undefined,
        igUserId: platform === 'instagram' ? account?.accountId : undefined,
        openId: account?.accountId || undefined,
        userName: account?.accountName || undefined
      }).then(result => {
        // Ensure we always have a result object with consistent shape
        return {
          platform,
          ...result,
          status: result.status || 'error',
          simulated: !!result.simulated
        };
      }).catch(err => ({
        platform,
        status: 'error',
        simulated: false,
        error: err.message || 'Unknown error'
      }));
    });

    const platformResults = await Promise.all([
      ...platformPromises,
      // Add overall timeout of 60 seconds for all platforms
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Publish overall timeout')), 60000)
      )
    ]);

    // Reformat results into the expected shape
    const results = {};
    for (const pr of platformResults) {
      results[pr.platform] = {
        status: pr.status,
        simulated: pr.simulated,
        postId: pr.postId,
        error: pr.error,
        url: pr.url
      };
    }

    const successfulPlatforms = platforms.filter((platform) => isPublished(results[platform]));
    const simulatedPlatforms = platforms.filter((platform) => results[platform]?.status === 'simulated');
    const failedPlatforms = platforms.filter((platform) => !isPublished(results[platform]) && results[platform]?.status !== 'simulated');
    const anySuccess = successfulPlatforms.length > 0;

    let charged = false;
    if (shouldCharge && anySuccess) {
      try {
        charged = await prisma.$transaction(async (tx) => {
          const debited = await tx.user.updateMany({
            where: { id: req.userId, walletBalance: { gte: PUBLISH_FEE } },
            data: { walletBalance: { decrement: PUBLISH_FEE } }
          });
          if (debited.count === 0) return false;

          await tx.transaction.create({
            data: {
              userId: req.userId,
              amount: PUBLISH_FEE,
              type: 'deduction',
              description: `Published post: ${post.title}`,
              status: 'completed',
              provider: 'system'
            }
          });
          return true;
        });
      } catch (chargeError) {
        console.error('Publish fee charge failed:', chargeError);
      }
    }

    const lastError = failedPlatforms.length
      ? failedPlatforms.map((platform) => `${platform}: ${results[platform]?.error || 'failed'}`).join('; ').slice(0, 1000)
      : null;

    const updated = await prisma.post.update({
      where: { id },
      data: {
        status: anySuccess ? 'posted' : (simulatedPlatforms.length > 0 ? 'draft' : 'failed'),
        postedAt: anySuccess ? new Date() : post.postedAt,
        publishAttempts: { increment: 1 },
        lastError,
        nextRetryAt: null,
        facebookPostId: resultPostId(results.facebook) || post.facebookPostId,
        instagramPostId: resultPostId(results.instagram) || post.instagramPostId,
        tiktokPostId: resultPostId(results.tiktok) || post.tiktokPostId,
        youtubePostId: resultPostId(results.youtube) || post.youtubePostId
      }
    });

    // Clean up from in-flight set so re-publish can succeed
    inFlightPubs.delete(post.id);

    if (anySuccess) {
      await notify(
        req.userId,
        'Post published',
        `"${post.title}" was published to ${successfulPlatforms.join(', ')}.`,
        'system',
        '/dashboard#posts'
      );
      emitDashboardActivity(req.userId, {
        id: `post-published-${post.id}-${updated.postedAt ? new Date(updated.postedAt).getTime() : Date.now()}`,
        type: 'post_published',
        category: 'engagement',
        title: `"${post.title}" yashyizwe ahagaragara`,
        message: successfulPlatforms.join(', '),
        at: updated.postedAt || new Date(),
        link: '/dashboard#analytics',
        actor: null,
        entity: { postId: post.id }
      });
    } else if (failedPlatforms.length) {
      await notify(
        req.userId,
        'Post failed',
        `"${post.title}" could not be published. ${lastError || ''}`.slice(0, 500),
        'system',
        '/dashboard#posts'
      );
    }

    emitToUser(req.userId, 'post:published', {
      id: updated.id,
      title: updated.title,
      status: updated.status,
      publishedPlatforms: successfulPlatforms,
      failedPlatforms,
      at: new Date().toISOString()
    });
    if (charged) {
      emitToUser(req.userId, 'wallet:changed', {
        reason: 'publish_fee',
        amount: PUBLISH_FEE,
        postId: updated.id,
        at: new Date().toISOString()
      });
    }

    const failureSummary = failedPlatforms.length
      ? ` Failed on ${failedPlatforms.join(', ')}: ${failedPlatforms.map((p) => results[p]?.error || 'unknown error').join('; ')}.`
      : '';
    const simulatedSummary = simulatedPlatforms.length
      ? ` Prepared only (not published) on ${simulatedPlatforms.join(', ')}.`
      : '';
    const message = anySuccess
      ? `Post published on ${successfulPlatforms.join(', ')}.${simulatedSummary}${failureSummary}${charged ? ` Charged ${PUBLISH_FEE} RWF.` : ' No fee was charged.'}`
      : simulatedPlatforms.length > 0
        ? `Post prepared, but no real platform credentials are configured. Nothing was published and no fee was charged.${simulatedSummary}${failureSummary}`
        : `Publishing failed on all platforms. No fee was charged.${failureSummary}`;

    res.json({
      success: anySuccess,
      message,
      warnings: [...simulatedPlatforms, ...failedPlatforms],
      charged,
      fee: charged ? PUBLISH_FEE : 0,
      publishedPlatforms: successfulPlatforms,
      simulatedPlatforms,
      failedPlatforms,
      post: updated,
      results
    });
  } catch (error) {
    console.error('Publish error:', error);
    res.status(500).json({ error: 'Failed to publish post' });
  }
});

module.exports = router;
