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
  isSafeMediaReference
} = require('../utils/validate');

const prisma = require('../prisma');
const { emitToUser, getSocketServer } = require('../socket/hub');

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
    const { name, description, price, currency, imageUrl, videoUrl, images, category, stock } = req.body;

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
    res.json({ success: true, product });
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
