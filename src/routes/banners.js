// ============================================
// BANNER ROUTES - One-Click Poster/Thumbnail
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');
const { deleteUploadedFile } = require('../utils/files');

const prisma = require('../prisma');

// ALL routes require seller/admin role
router.use(authMiddleware, sellerMiddleware);

// GET /api/banners - Amabannere yose y'umukoresha
router.get('/', async (req, res) => {
  try {
    const banners = await prisma.banner.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' }
    });
    res.json({ success: true, banners });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch banners' });
  }
});

// POST /api/banners/create - Gukora banner
// Optionally link a product: pass productId and its image is used as
// the banner backdrop when no explicit imageUrl is provided.
router.post('/create', async (req, res) => {
  try {
    const { title, template, data, imageUrl, productId } = req.body;

    if (!title) {
      return res.status(400).json({ error: 'Banner title is required' });
    }

    let finalImageUrl = imageUrl || '';
    let linkedProductId = productId || null;

    // When the seller picks one of their products, fall back to the
    // product's photo as the banner background.
    if (productId) {
      const product = await prisma.product.findFirst({
        where: { id: productId, userId: req.userId },
      });
      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }
      linkedProductId = product.id;
      if (!finalImageUrl && product.imageUrl) finalImageUrl = product.imageUrl;
    }

    const banner = await prisma.banner.create({
      data: {
        userId: req.userId,
        title,
        imageUrl: finalImageUrl,
        template: template || 'modern',
        data: data || {},
        productId: linkedProductId
      }
    });

    res.json({ success: true, banner });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create banner' });
  }
});

// DELETE /api/banners/:id - Gusiba banner
router.delete('/:id', async (req, res) => {
  try {
    const banner = await prisma.banner.findFirst({
      where: { id: req.params.id, userId: req.userId }
    });

    if (!banner) {
      return res.status(404).json({ error: 'Banner not found' });
    }

    await prisma.banner.delete({ where: { id: req.params.id } });

    if (banner.imageUrl) deleteUploadedFile(banner.imageUrl);

    res.json({ success: true, message: 'Banner deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete banner' });
  }
});

module.exports = router;
