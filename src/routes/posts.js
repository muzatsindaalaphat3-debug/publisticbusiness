// ============================================
// POSTS ROUTES - Post CRUD + Social Publishing
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware, requireRole } = require('../middleware/auth');
const { publishToPlatform, isPublished, resultPostId } = require('../services/socialPublisher');
const { deleteUploadedFile } = require('../utils/files');
const { getPublicBaseUrl } = require('../utils/publicUrl');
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

const PUBLISH_FEE = 50;
const ALLOWED_PLATFORMS = new Set(['facebook', 'instagram', 'tiktok', 'youtube', 'whatsapp']);

// All routes require SELLER/ADMIN role
router.use(authMiddleware, requireRole('SELLER', 'ADMIN'));

function normalizePlatforms(value) {
  return toStringArray(value, 5, 20)
    .map((platform) => platform.toLowerCase())
    .filter((platform, index, list) => ALLOWED_PLATFORMS.has(platform) && list.indexOf(platform) === index);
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

    const newImageUrl = imageUrl !== undefined ? imageUrl : post.imageUrl;
    const newVideoUrl = videoUrl !== undefined ? videoUrl : post.videoUrl;
    if (!newImageUrl && !newVideoUrl) {
      return res.status(400).json({
        error: 'A post must include at least 1 image or video.',
        code: 'MEDIA_REQUIRED'
      });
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
    const fullCaption = (post.caption || '') + contactLine;
    const publicBaseUrl = getPublicBaseUrl(req);

    const accounts = await prisma.socialAccount.findMany({
      where: { userId: req.userId, isConnected: true },
      select: { platform: true, accountId: true, accountName: true, accessToken: true }
    });
    const accountByPlatform = {};
    for (const account of accounts) accountByPlatform[account.platform] = account;

    const results = {};
    for (const platform of platforms) {
      const account = accountByPlatform[platform];
      results[platform] = await publishToPlatform(platform, {
        caption: fullCaption,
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
      });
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

    const message = anySuccess
      ? 'Post published!'
      : simulatedPlatforms.length > 0
        ? 'Post prepared, but no real platform credentials are configured. Nothing was published and no fee was charged.'
        : 'Publishing failed on all platforms. No fee was charged.';

    res.json({
      success: anySuccess,
      message,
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
