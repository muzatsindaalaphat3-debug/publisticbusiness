// ============================================
// PUBLIC STOREFRONT ROUTES
// Shareable catalogue: /store/<merchant-slug>
// ============================================
const express = require('express');
const router = express.Router();
const { getPublicBaseUrl } = require('../utils/publicUrl');
const { normalizeRwPhone } = require('../utils/validate');
const { publicRole } = require('../utils/roles');

const prisma = require('../prisma');

function whatsappLink(phone, text) {
  const normalized = normalizeRwPhone(phone);
  const intl = normalized.startsWith('0') ? `250${normalized.slice(1)}` : normalized;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text || '')}`;
}

function storefrontBase(req, slug) {
  return `${getPublicBaseUrl(req)}/store/${encodeURIComponent(slug)}`;
}

async function publicSocialAccounts(userId) {
  const accounts = await prisma.socialAccount.findMany({
    where: { userId, isConnected: true, profileUrl: { not: null } },
    select: { platform: true, accountName: true, profileUrl: true, profilePic: true }
  });
  const allowed = new Set(['facebook', 'instagram', 'tiktok', 'youtube', 'whatsapp', 'twitter']);
  return accounts.filter((account) => account.profileUrl && allowed.has(account.platform));
}

// GET /api/store/:slug - public catalogue
router.get('/:slug', async (req, res) => {
  try {
    const seller = await prisma.user.findFirst({
      where: {
        storeSlug: req.params.slug,
        role: 'SELLER',
        deletedAt: null,
        isActive: true,
        isPaused: false
      },
      select: {
        id: true,
        name: true,
        businessName: true,
        businessType: true,
        location: true,
        avatar: true,
        phone: true,
        storeSlug: true,
        createdAt: true,
        products: {
          where: { isAvailable: true },
          orderBy: { createdAt: 'desc' },
          take: 200,
          include: { _count: { select: { likes: true } } }
        }
      }
    });

    if (!seller) return res.status(404).json({ error: 'Store not found' });

    const base = storefrontBase(req, seller.storeSlug);
    const socials = await publicSocialAccounts(seller.id);
    res.json({
      success: true,
      store: publicRole('SELLER', {
        id: seller.id,
        name: seller.businessName || seller.name,
        businessType: seller.businessType,
        location: seller.location,
        avatar: seller.avatar,
        phone: seller.phone,
        socials,
        slug: seller.storeSlug,
        joinedAt: seller.createdAt,
        url: base,
        whatsapp: seller.phone
          ? whatsappLink(seller.phone, `Muraho! I saw ${seller.businessName || seller.name} on Publistic Business.`)
          : null,
        products: (seller.products || []).map((product) => ({
          ...product,
          likeCount: product._count ? product._count.likes : 0,
          url: product.slug ? `${base}/p/${product.slug}` : base,
          whatsapp: seller.phone
            ? whatsappLink(
                seller.phone,
                `Muraho! Nshaka kugura "${product.name}"${product.price ? ` (${product.price} ${product.currency})` : ''}.`
              )
            : null
        }))
      })
    });
  } catch (error) {
    console.error('[STORE] failed:', error.message);
    res.status(500).json({ error: 'Failed to load store' });
  }
});

// GET /api/store/:slug/p/:productSlug - public product page
router.get('/:slug/p/:productSlug', async (req, res) => {
  try {
    const product = await prisma.product.findFirst({
      where: {
        slug: req.params.productSlug,
        isAvailable: true,
        user: {
          storeSlug: req.params.slug,
          role: 'SELLER',
          deletedAt: null,
          isActive: true,
          isPaused: false
        }
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            businessName: true,
            businessType: true,
            location: true,
            avatar: true,
            phone: true,
            storeSlug: true,
            role: true
          }
        },
        _count: { select: { likes: true } }
      }
    });

    if (!product) return res.status(404).json({ error: 'Product not found' });

    const base = storefrontBase(req, product.user.storeSlug);
    const socials = await publicSocialAccounts(product.user.id);
    res.json({
      success: true,
      product: {
        ...product,
        user: publicRole('SELLER', product.user),
        likeCount: product._count ? product._count.likes : 0,
        url: `${base}/p/${product.slug}`,
        storeUrl: base,
        socials,
        whatsapp: product.user.phone
          ? whatsappLink(
              product.user.phone,
              `Muraho! Nshaka kugura "${product.name}"${product.price ? ` (${product.price} ${product.currency})` : ''}.`
            )
          : null,
        seller: product.user
      }
    });
  } catch (error) {
    console.error('[STORE] product failed:', error.message);
    res.status(500).json({ error: 'Failed to load product' });
  }
});

module.exports = router;
