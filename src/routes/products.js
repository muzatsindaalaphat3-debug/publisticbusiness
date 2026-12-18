// ============================================
// PRODUCT ROUTES - Icicuruzwa kuri Marketplace
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');
const { deleteUploadedFile } = require('../utils/files');
const { uniqueSlug } = require('../utils/slug');
const { checkQuota } = require('../services/plans');
const {
  isNonEmptyString,
  sanitizeText,
  toNumber,
  toInt,
  toStringArray,
  isSafeMediaReference
} = require('../utils/validate');
const { publishToPlatform, isPublished, resultPostId } = require('../services/socialPublisher');
const { decryptToken } = require('../utils/tokens');
const { getPublicBaseUrl } = require('../utils/publicUrl');

const prisma = require('../prisma');
const { emitToUser, getSocketServer } = require('../socket/hub');

const PUBLISH_CHANNELS = new Set(['facebook', 'instagram', 'tiktok', 'youtube', 'whatsapp']);
const CHANNEL_NAMES = {
  facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok',
  youtube: 'YouTube', whatsapp: 'WhatsApp'
};
const VIDEO_FILE = /\.(mp4|webm|mov|m4v|ogv|ogg|3gp)(\?|#|$)/i;
const IMAGE_FILE = /\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i;

function broadcastProduct(action, product) {
  const payload = {
    action,
    id: product.id,
    name: product.name,
    userId: product.userId,
    isAvailable: product.isAvailable,
    at: new Date().toISOString()
  };
  emitToUser(product.userId, 'product:changed', payload);
  const io = getSocketServer();
  if (io) io.emit('product:changed', payload);
}

// ALL routes require seller/admin role
router.use(authMiddleware, sellerMiddleware);

function normalizeImages(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return [];
  return value
    .filter((url) => isSafeMediaReference(url))
    .map((url) => String(url).trim())
    .slice(0, 8);
}

function normalizeChannels(value) {
  return toStringArray(value, 5, 40)
    .map((channel) => channel.toLowerCase())
    .filter((channel, index, list) => PUBLISH_CHANNELS.has(channel) && list.indexOf(channel) === index);
}

function mediaProblem(channel, product) {
  const videoOk = Boolean(product.videoUrl && VIDEO_FILE.test(product.videoUrl));
  const imageOk = Boolean(product.imageUrl && IMAGE_FILE.test(product.imageUrl));
  if (product.videoUrl && !videoOk) {
    return 'Video link must point to a direct MP4/WebM/MOV file.';
  }
  if (product.imageUrl && !imageOk) {
    return 'Image link must point to a direct JPG/PNG/WebP/GIF file.';
  }
  if (channel === 'tiktok' || channel === 'youtube') {
    return videoOk
      ? null
      : `${CHANNEL_NAMES[channel]} needs a direct video file. Add a video to this product to publish there.`;
  }
  return imageOk || videoOk ? null : 'Add a direct image or video file before publishing.';
}

function hasPublishToken(channel, account) {
  if (account.accessToken) return true;
  if (channel === 'facebook' || channel === 'instagram') return Boolean(process.env.FACEBOOK_PAGE_ACCESS_TOKEN);
  if (channel === 'youtube') return Boolean(process.env.YOUTUBE_ACCESS_TOKEN);
  return false;
}

function whatsappShareUrl(account, caption) {
  let digits = String(account.accountId || '').replace(/\D/g, '');
  if (digits.startsWith('250')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = `250${digits.slice(1)}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(caption)}`;
}

async function publishProductToChannels(product, user, channels, req) {
  const summary = {
    attempted: channels.length,
    published: [],
    shared: [],
    simulated: [],
    skipped: [],
    failed: [],
    results: {},
    postId: null
  };
  if (!channels.length) return summary;

  try {
    const accounts = await prisma.socialAccount.findMany({
      where: { userId: user.id, isConnected: true, platform: { in: channels } },
      select: { platform: true, accountId: true, accountName: true, accessToken: true, profileUrl: true }
    });
    const accountByPlatform = {};
    accounts.forEach((account) => { accountByPlatform[account.platform] = account; });

    const price = product.price != null ? `${product.price} ${product.currency || 'RWF'}` : '';
    const caption = [
      product.name,
      product.description,
      price,
      product.slug ? `${getPublicBaseUrl(req)}/store/${encodeURIComponent(user.storeSlug || user.id)}/p/${encodeURIComponent(product.slug)}` : null,
      user.phone ? `\n\nKanda / Call: ${user.phone}` : null
    ].filter(Boolean).join('\n').slice(0, 5000);

    for (const channel of channels) {
      const account = accountByPlatform[channel];
      if (!account) {
        summary.results[channel] = {
          status: 'skipped',
          platform: channel,
          error: `No connected ${CHANNEL_NAMES[channel]} account. Connect it in Social Media first.`
        };
        summary.skipped.push(channel);
        continue;
      }

      const problem = mediaProblem(channel, product);
      if (problem) {
        summary.results[channel] = { status: 'error', platform: channel, error: problem };
        summary.failed.push(channel);
        continue;
      }

      if (channel === 'whatsapp') {
        const url = whatsappShareUrl(account, caption);
        summary.results[channel] = {
          status: 'shared',
          platform: channel,
          url,
          note: 'Share link prepared. WhatsApp Cloud API publishing is not enabled.'
        };
        summary.shared.push(channel);
        continue;
      }

      if (!hasPublishToken(channel, account)) {
        summary.results[channel] = {
          status: 'error',
          platform: channel,
          error: `${CHANNEL_NAMES[channel]} is connected but has no publish token. Reconnect this channel or add the server token.`
        };
        summary.failed.push(channel);
        continue;
      }

      try {
        summary.results[channel] = await publishToPlatform(channel, {
          caption,
          imageUrl: product.imageUrl,
          videoUrl: product.videoUrl
        }, {
          phone: user.phone,
          publicBaseUrl: getPublicBaseUrl(req),
          accessToken: account.accessToken ? decryptToken(account.accessToken) : undefined,
          pageId: channel === 'facebook' ? account.accountId : undefined,
          igUserId: channel === 'instagram' ? account.accountId : undefined,
          openId: account.accountId || undefined,
          userName: account.accountName || undefined
        });
      } catch (error) {
        summary.results[channel] = {
          status: 'error',
          platform: channel,
          error: error && error.message ? error.message : 'Publishing failed'
        };
      }

      const result = summary.results[channel];
      if (isPublished(result)) summary.published.push(channel);
      else if (result && result.status === 'simulated') summary.simulated.push(channel);
      else if (result && result.status !== 'shared') summary.failed.push(channel);
    }

    if (summary.published.length || summary.shared.length || summary.simulated.length) {
      const lastError = summary.failed.length || summary.skipped.length
        ? channels
          .filter((channel) => summary.results[channel] && summary.results[channel].error)
          .map((channel) => `${channel}: ${summary.results[channel].error}`)
          .join('; ').slice(0, 1000)
        : null;
      const promoPost = await prisma.post.create({
        data: {
          userId: user.id,
          title: `Product: ${product.name}`.slice(0, 200),
          caption,
          imageUrl: product.imageUrl || null,
          videoUrl: product.videoUrl || null,
          platforms: channels,
          language: 'rw',
          status: summary.published.length ? 'posted' : 'draft',
          postedAt: summary.published.length ? new Date() : null,
          publishAttempts: 1,
          lastError,
          facebookPostId: resultPostId(summary.results.facebook),
          instagramPostId: resultPostId(summary.results.instagram),
          tiktokPostId: resultPostId(summary.results.tiktok),
          youtubePostId: resultPostId(summary.results.youtube)
        }
      });
      summary.postId = promoPost.id;
      emitToUser(user.id, 'post:changed', {
        action: 'created', id: promoPost.id, title: promoPost.title, at: new Date().toISOString()
      });
    }
  } catch (error) {
    console.error('Product publish failed:', error.message);
    summary.results.error = { status: 'error', error: error.message || 'Product publishing failed' };
    summary.failed.push('publish-engine');
  }

  return summary;
}

// GET /api/products - Ibicuruzwa by'umucuruzi
router.get('/', async (req, res) => {
  try {
    const products = await prisma.product.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, products });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch products' });
  }
});

// POST /api/products - Kurema igicuruzwa
router.post('/', async (req, res) => {
  try {
    const { name, description, price, currency, imageUrl, videoUrl, images, category, stock, platforms } = req.body;

    if (!isNonEmptyString(name, 160)) {
      return res.status(400).json({ error: 'Product name is required (max 160 characters)' });
    }

    const parsedPrice = price === undefined || price === '' ? null : toNumber(price);
    if (parsedPrice !== null && (parsedPrice < 0 || parsedPrice > 1000000000)) {
      return res.status(400).json({ error: 'Price must be a valid positive number' });
    }
    const parsedStock = stock === undefined || stock === '' ? null : toInt(stock);
    if (parsedStock !== null && (parsedStock < 0 || parsedStock > 100000000)) {
      return res.status(400).json({ error: 'Stock must be a valid non-negative integer' });
    }
    if (imageUrl && !isSafeMediaReference(imageUrl)) {
      return res.status(400).json({ error: 'Product image must be an uploaded file or a valid URL' });
    }
    if (videoUrl && !isSafeMediaReference(videoUrl)) {
      return res.status(400).json({ error: 'Product video must be an uploaded file or a valid URL' });
    }

    // Check if seller is paused (balance <= 0)
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (user.isPaused) {
      return res.status(402).json({ error: 'Your account is paused. Top up your wallet to list products.' });
    }

    const quota = await checkQuota(req.userId, 'products');
    if (!quota.allowed) {
      return res.status(403).json({
        error: `Your ${quota.planCode} plan allows ${quota.limit} products. Upgrade your plan to add more.`,
        code: 'PLAN_LIMIT',
        quota
      });
    }

    const slug = await uniqueSlug(prisma, 'product', name, 'slug');
    const normalizedImages = normalizeImages(images) || [];

    const product = await prisma.product.create({
      data: {
        userId: req.userId,
        name: name.trim(),
        description: sanitizeText(description, 5000),
        price: parsedPrice,
        currency: (currency || 'RWF').toString().slice(0, 8).toUpperCase(),
        imageUrl: imageUrl || null,
        videoUrl: videoUrl || null,
        images: normalizedImages,
        stock: parsedStock,
        slug,
        category: sanitizeText(category || 'general', 80) || 'general'
      }
    });

    broadcastProduct('created', product);

    const channels = normalizeChannels(platforms);
    const publish = channels.length
      ? await publishProductToChannels(product, user, channels, req)
      : { attempted: 0, published: [], shared: [], simulated: [], skipped: [], failed: [], results: {}, postId: null };

    res.json({ success: true, product, publish });
  } catch (error) {
    console.error('Create product error:', error);
    res.status(500).json({ error: 'Failed to create product' });
  }
});

// PUT /api/products/:id - Guhindura igicuruzwa
router.put('/:id', async (req, res) => {
  try {
    const { name, description, price, currency, imageUrl, videoUrl, images, category, stock, isAvailable } = req.body;

    const product = await prisma.product.findFirst({
      where: { id: req.params.id, userId: req.userId }
    });

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    if (name !== undefined && !isNonEmptyString(name, 160)) {
      return res.status(400).json({ error: 'Product name must be between 1 and 160 characters' });
    }

    const parsedPrice = price === undefined ? undefined : (price === '' ? null : toNumber(price));
    if (parsedPrice !== undefined && parsedPrice !== null && (parsedPrice < 0 || parsedPrice > 1000000000)) {
      return res.status(400).json({ error: 'Price must be a valid positive number' });
    }
    const parsedStock = stock === undefined ? undefined : (stock === '' ? null : toInt(stock));
    if (parsedStock !== undefined && parsedStock !== null && (parsedStock < 0 || parsedStock > 100000000)) {
      return res.status(400).json({ error: 'Stock must be a valid non-negative integer' });
    }
    if (imageUrl !== undefined && imageUrl && !isSafeMediaReference(imageUrl)) {
      return res.status(400).json({ error: 'Product image must be an uploaded file or a valid URL' });
    }
    if (videoUrl !== undefined && videoUrl && !isSafeMediaReference(videoUrl)) {
      return res.status(400).json({ error: 'Product video must be an uploaded file or a valid URL' });
    }

    // Replace old media files when new ones are provided
    if (imageUrl !== undefined && imageUrl !== product.imageUrl && product.imageUrl) deleteUploadedFile(product.imageUrl);
    if (videoUrl !== undefined && videoUrl !== product.videoUrl && product.videoUrl) deleteUploadedFile(product.videoUrl);

    const data = {
      ...(name !== undefined && { name: name.trim() }),
      ...(description !== undefined && { description: sanitizeText(description, 5000) }),
      ...(parsedPrice !== undefined && { price: parsedPrice }),
      ...(currency && { currency: String(currency).slice(0, 8).toUpperCase() }),
      ...(imageUrl !== undefined && { imageUrl }),
      ...(videoUrl !== undefined && { videoUrl }),
      ...(images !== undefined && { images: normalizeImages(images) }),
      ...(parsedStock !== undefined && { stock: parsedStock }),
      ...(category !== undefined && { category: sanitizeText(category, 80) || 'general' }),
      ...(isAvailable !== undefined && { isAvailable: Boolean(isAvailable) })
    };

    // Backfill a slug for products created before slugs were introduced.
    if (!product.slug && name) {
      data.slug = await uniqueSlug(prisma, 'product', name, 'slug');
    }

    const updated = await prisma.product.update({
      where: { id: req.params.id },
      data
    });

    broadcastProduct('updated', updated);
    res.json({ success: true, product: updated });
  } catch (error) {
    console.error('Update product error:', error);
    res.status(500).json({ error: 'Failed to update product' });
  }
});

// DELETE /api/products/:id - Gusiba igicuruzwa
router.delete('/:id', async (req, res) => {
  try {
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, userId: req.userId }
    });

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    await prisma.product.delete({ where: { id: req.params.id } });

    // Clean up media files from disk
    if (product.imageUrl) deleteUploadedFile(product.imageUrl);
    if (product.videoUrl) deleteUploadedFile(product.videoUrl);

    broadcastProduct('deleted', product);
    res.json({ success: true, message: 'Product deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete product' });
  }
});

module.exports = router;
