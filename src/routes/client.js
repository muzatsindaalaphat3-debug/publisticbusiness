// ============================================
// CLIENT ROUTES - Public marketplace & help
// ============================================
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { JWT_SECRET } = require('../middleware/auth');

const prisma = require('../prisma');
const { emitDashboardActivity, emitMarketplaceActivity } = require('../utils/realtime');
const { getUserCoordinates, getUserCoordinatesMap, setUserCoordinates, clearUserCoordinates, resolvePoint } = require('../services/location');
const { isTestAccount } = require('../utils/publicUsers');
const { publicRole } = require('../utils/roles');
const { isSafeMediaReference } = require('../utils/validate');
const { searchTradingVideos } = require('../services/youtube');
const { getPublicBaseUrl } = require('../utils/publicUrl');
const {
  viewCountsFor,
  shareCountsFor,
  recordProductView,
  recordProductShare
} = require('../utils/engagement');
const {
  RWANDA_LOCATIONS,
  haversineKm,
  isValidCoordinate,
  nearestLocation,
  normalizeRadiusKm
} = require('../utils/locations');

// Settings that are safe to expose publicly (footer, theme, social, contact).
// Internal keys like DAILY_SUBSCRIPTION_RATE and admin_paypack_phone are kept secret.
const PUBLIC_SETTING_KEYS = new Set([
  'footer_about',
  'footer_phone',
  'footer_email',
  'footer_copyright',
  'footer_address',
  'social_facebook',
  'social_instagram',
  'social_tiktok',
  'social_whatsapp',
  'social_twitter',
  'social_youtube',
  'supportPhone',
  'contactPhone',
  'phone',
  'company_name',
  'system_name'
]);
const PUBLIC_SETTING_PREFIXES = ['theme_'];

// Small in-memory cache for the public settings payload. Keeps the landing
// page footer fast and avoids a database query on every page view.
const PUBLIC_SETTINGS_TTL = 60 * 1000;
let publicSettingsCache = null;
let publicSettingsCacheAt = 0;

function resolveUserIdFromRequest(req) {
  const token = req.headers.authorization?.replace('Bearer ', '') || req.cookies?.token;
  if (!token) return null;
  try {
    return jwt.verify(token, JWT_SECRET).userId || null;
  } catch (err) {
    return null;
  }
}

function normalizeLocation(value) {
  return String(value || '').trim().toLowerCase();
}

function sameLocation(a, b) {
  const left = normalizeLocation(a);
  const right = normalizeLocation(b);
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.length >= 4 && right.length >= 4) {
    return left.includes(right) || right.includes(left);
  }
  return false;
}

async function findViewer(viewerId) {
  if (!viewerId) return null;
  try {
    return await prisma.user.findUnique({
      where: { id: viewerId },
      select: { id: true, role: true, name: true, avatar: true, location: true }
    });
  } catch (err) {
    return null;
  }
}

async function commentCountsFor(productIds) {
  if (!productIds.length) return {};
  const placeholders = productIds.map(() => '?').join(',');
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "productId" AS productId, COUNT(*) AS count FROM "ProductComment" WHERE "productId" IN (${placeholders}) GROUP BY "productId"`,
    ...productIds
  );
  const counts = {};
  rows.forEach((row) => { counts[row.productId] = Number(row.count); });
  return counts;
}

async function followerCountsFor(sellerIds) {
  if (!sellerIds.length) return {};
  const placeholders = sellerIds.map(() => '?').join(',');
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "sellerId" AS sellerId, COUNT(*) AS count FROM "SellerFollow" WHERE "sellerId" IN (${placeholders}) GROUP BY "sellerId"`,
    ...sellerIds
  );
  const counts = {};
  rows.forEach((row) => { counts[row.sellerId] = Number(row.count); });
  return counts;
}

async function followedSellerIds(viewerId, sellerIds) {
  if (!viewerId || !sellerIds.length) return new Set();
  const placeholders = sellerIds.map(() => '?').join(',');
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "sellerId" AS sellerId FROM "SellerFollow" WHERE "followerId" = ? AND "sellerId" IN (${placeholders})`,
    viewerId,
    ...sellerIds
  );
  return new Set(rows.map((row) => row.sellerId));
}

async function productCommentRows(productId) {
  return prisma.$queryRawUnsafe(
    `SELECT c."id" AS id, c."text" AS text, c."createdAt" AS createdAt,
            u."id" AS userId, u."name" AS name, u."businessName" AS businessName,
            u."avatar" AS avatar, u."role" AS role
       FROM "ProductComment" c
       JOIN "User" u ON u."id" = c."userId"
      WHERE c."productId" = ?
      ORDER BY c."createdAt" ASC
      LIMIT 100`,
    productId
  );
}

async function sellerFollowerCount(sellerId) {
  const rows = await prisma.$queryRawUnsafe(
    'SELECT COUNT(*) AS count FROM "SellerFollow" WHERE "sellerId" = ?',
    sellerId
  );
  return rows.length ? Number(rows[0].count) : 0;
}

async function isFollowingSeller(viewerId, sellerId) {
  if (!viewerId) return false;
  const rows = await prisma.$queryRawUnsafe(
    'SELECT 1 AS ok FROM "SellerFollow" WHERE "followerId" = ? AND "sellerId" = ? LIMIT 1',
    viewerId,
    sellerId
  );
  return rows.length > 0;
}

function publicMediaList(rows) {
  return (rows || [])
    .filter((item) => item && isSafeMediaReference(item.url))
    .map((item) => ({
      id: item.id,
      url: item.url,
      thumbnailUrl: isSafeMediaReference(item.thumbnailUrl) ? item.thumbnailUrl : null,
      mediaType: item.mediaType === 'video' ? 'video' : 'image',
      originalName: String(item.originalName || '').slice(0, 160),
      createdAt: item.createdAt
    }));
}

function roundDistance(km) {
  return km === null || km === undefined ? null : Math.round(km * 1000) / 1000;
}

async function publicProfileFor(user, viewerId, viewerPoint, options) {
  const opts = options || {};
  const isSeller = user.role === 'SELLER';
  const [mediaRows, userCoordinates, followerCount, following] = await Promise.all([
    prisma.media.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 36,
      select: {
        id: true, url: true, thumbnailUrl: true, mediaType: true,
        originalName: true, createdAt: true
      }
    }),
    getUserCoordinates(user.id),
    isSeller ? sellerFollowerCount(user.id) : Promise.resolve(0),
    isSeller ? isFollowingSeller(viewerId, user.id) : Promise.resolve(false)
  ]);

  const sellerPoint = resolvePoint(userCoordinates);
  const distanceKm = viewerPoint && sellerPoint
    ? roundDistance(haversineKm(viewerPoint.latitude, viewerPoint.longitude, sellerPoint.latitude, sellerPoint.longitude))
    : null;

  const products = await prisma.product.findMany({
    where: { userId: user.id, isAvailable: true },
    orderBy: { createdAt: 'desc' },
    take: 60,
    include: { _count: { select: { likes: true } } }
  });

  const commentCounts = await commentCountsFor(products.map((product) => product.id));

  return publicRole(user.role, {
    id: user.id,
    name: user.name,
    businessName: user.businessName || null,
    businessType: user.businessType || null,
    location: user.location || null,
    avatar: isSafeMediaReference(user.avatar) ? user.avatar : null,
    phone: user.phone || null,
    email: user.email || null,
    createdAt: user.createdAt,
    productCount: user._count ? Number(user._count.products || 0) : products.length,
    followerCount,
    followedByMe: following,
    locationKnown: !!sellerPoint,
    latitude: sellerPoint ? sellerPoint.latitude : null,
    longitude: sellerPoint ? sellerPoint.longitude : null,
    gpsMapUrl: sellerPoint
      ? `https://www.google.com/maps?q=${encodeURIComponent(`${sellerPoint.latitude},${sellerPoint.longitude}`)}`
      : null,
    distanceKm,
    sameLocation: opts.viewerLocation ? sameLocation(user.location, opts.viewerLocation) : false,
    media: publicMediaList(mediaRows),
    products: products.map((product) => ({
      ...product,
      likeCount: product._count ? Number(product._count.likes || 0) : 0,
      commentCount: commentCounts[product.id] || 0
    }))
  });
}

function decorateProduct(product, opts) {
  const viewerLocation = opts.viewerLocation || null;
  return {
    ...product,
    likeCount: product._count ? Number(product._count.likes || 0) : 0,
    commentCount: opts.commentCounts[product.id] || 0,
    followingSeller: opts.followed.has(product.userId),
    sellerFollowerCount: opts.followerCounts[product.userId] || 0,
    sameLocation: sameLocation(product.user && product.user.location, viewerLocation),
    likedByMe: opts.likedIds.has(product.id)
  };
}

// Adds the live engagement numbers (likes, comments, follower counts) and the
// viewer's own state (liked / following) to a list of products.
async function decorateProducts(products, viewerId, viewerLocation) {
  if (!products.length) return [];

  const productIds = products.map((p) => p.id);
  const sellerIds = [...new Set(products.map((p) => p.userId))];

  const [commentCounts, followerCounts, followed] = await Promise.all([
    commentCountsFor(productIds),
    followerCountsFor(sellerIds),
    followedSellerIds(viewerId, sellerIds)
  ]);

  let likedIds = new Set();
  if (viewerId && productIds.length) {
    const myLikes = await prisma.productLike.findMany({
      where: { userId: viewerId, productId: { in: productIds } },
      select: { productId: true }
    });
    likedIds = new Set(myLikes.map((like) => like.productId));
  }

  return products.map((product) => decorateProduct(product, {
    commentCounts, followerCounts, followed, likedIds, viewerLocation
  }));
}

// The client hub needs the same product shape plus real view / share counts,
// a trending score and the distance to the seller.
async function decorateHubProducts(products, viewerId, viewerLocation, viewerPoint) {
  if (!products.length) return [];

  const decorated = await decorateProducts(products, viewerId, viewerLocation);
  const productIds = decorated.map((product) => product.id);
  const sellerIds = [...new Set(decorated.map((product) => product.userId))];

  const [viewCounts, shareCounts, coordinateMap] = await Promise.all([
    viewCountsFor(productIds),
    shareCountsFor(productIds),
    getUserCoordinatesMap(sellerIds)
  ]);

  return decorated.map((product) => {
    const seller = product.user || {};
    const sellerPoint = resolvePoint(coordinateMap[product.userId]);
    const distanceKm = viewerPoint && sellerPoint
      ? haversineKm(viewerPoint.latitude, viewerPoint.longitude, sellerPoint.latitude, sellerPoint.longitude)
      : null;

    const likeCount = Number(product.likeCount || 0);
    const commentCount = Number(product.commentCount || 0);
    const viewCount = viewCounts[product.id] || 0;
    const shareCount = shareCounts[product.id] || 0;

    return {
      ...product,
      likeCount,
      commentCount,
      viewCount,
      shareCount,
      sellerDistanceKm: distanceKm === null ? null : Math.round(distanceKm * 10) / 10,
      trendScore: likeCount * 3 + commentCount * 2 + viewCount + shareCount * 4
    };
  });
}

function productSharePath(product) {
  const seller = product.user || {};
  if (seller.storeSlug && product.slug) {
    return `/store/${encodeURIComponent(seller.storeSlug)}/p/${encodeURIComponent(product.slug)}`;
  }
  return `/spotlight?productId=${encodeURIComponent(product.id)}`;
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

// GET /api/client/hub - live buyer home: summary, trending, most seen near you
router.get('/hub', async (req, res) => {
  try {
    const { lat, lng, radius, category } = req.query;
    const viewerId = resolveUserIdFromRequest(req);
    const viewer = viewerId
      ? await prisma.user.findUnique({
        where: { id: viewerId },
        select: {
          id: true, name: true, email: true, phone: true, avatar: true, role: true,
          location: true, businessName: true, businessType: true, status: true,
          walletBalance: true, emailConfirmed: true, phoneConfirmed: true, createdAt: true
        }
      })
      : null;
    const viewerLocation = viewer ? viewer.location : null;
    const radiusKm = normalizeRadiusKm(radius);
    const viewerCoordinates = await getUserCoordinates(viewerId);
    const viewerPoint = resolvePoint(
      isValidCoordinate(lat, lng) ? { latitude: Number(lat), longitude: Number(lng) } : viewerCoordinates
    );

    const where = {
      isAvailable: true,
      user: { isActive: true, isPaused: false, deletedAt: null }
    };
    if (category) {
      const c = String(category).trim();
      // case-insensitive match (SQLite contains is case-insensitive for ASCII in Prisma, but normalize common cases)
      where.category = { contains: c };
    }

    const productInclude = {
      user: {
        select: {
          id: true, name: true, businessName: true, avatar: true,
          phone: true, email: true, location: true, businessType: true, storeSlug: true
        }
      },
      _count: { select: { likes: true } }
    };

    let rawProducts = await prisma.product.findMany({
      where,
      include: productInclude,
      orderBy: { createdAt: 'desc' },
      take: 120
    });
    rawProducts = rawProducts.filter((product) => !isTestAccount(product.user));

    let products = await decorateHubProducts(rawProducts, viewerId, viewerLocation, viewerPoint);

    const [likedCount, orderCount, followingCount, unreadNotifications, follows] = viewerId
      ? await Promise.all([
        prisma.productLike.count({ where: { userId: viewerId } }),
        prisma.order.count({ where: { clientId: viewerId } }),
        prisma.sellerFollow.count({ where: { followerId: viewerId } }),
        prisma.notification.count({ where: { userId: viewerId, read: false } }),
        prisma.sellerFollow.findMany({ where: { followerId: viewerId }, select: { sellerId: true } })
      ])
      : [0, 0, 0, 0, []];

    const trending = [...products]
      .sort((a, b) => b.trendScore - a.trendScore || b.viewCount - a.viewCount || b.createdAt - a.createdAt)
      .slice(0, 12);

    const mostViewed = [...products]
      .sort((a, b) => b.viewCount - a.viewCount || b.likeCount - a.likeCount || b.trendScore - a.trendScore)
      .slice(0, 12);

    // Distance sorting is only possible with a real GPS fix. Without one the
    // section stays empty and the UI asks for location permission instead of
    // presenting typed areas as measured distances.
    const locationPermissionNeeded = !viewerPoint;
    let nearYou = [];
    let nearYouFallback = false;
    if (viewerPoint) {
      nearYou = products
        .filter((product) => product.sellerDistanceKm !== null && product.sellerDistanceKm <= radiusKm)
        .sort((a, b) => (a.sellerDistanceKm - b.sellerDistanceKm) || (b.viewCount - a.viewCount) || (b.trendScore - a.trendScore));
    } else {
      nearYouFallback = true;
    }
    nearYou = nearYou.slice(0, 12);

    const followedIds = follows.map((follow) => follow.sellerId);
    let following = viewerId && followedIds.length
      ? products
        .filter((product) => followedIds.includes(product.userId))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 12)
      : [];

    if (viewerId && followedIds.length && !following.length) {
      let freshRaw = await prisma.product.findMany({
        where: {
          userId: { in: followedIds },
          isAvailable: true,
          user: { isActive: true, isPaused: false, deletedAt: null }
        },
        include: productInclude,
        orderBy: { createdAt: 'desc' },
        take: 12
      });
      freshRaw = freshRaw.filter((product) => !isTestAccount(product.user));
      following = await decorateHubProducts(freshRaw, viewerId, viewerLocation, viewerPoint);
    }

    let rawSellers = await prisma.user.findMany({
      where: { role: 'SELLER', isActive: true, isPaused: false, deletedAt: null },
      select: {
        id: true, name: true, businessName: true, businessType: true,
        location: true, avatar: true, phone: true, email: true, createdAt: true,
        storeSlug: true,
        _count: { select: { products: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 60
    });
    rawSellers = rawSellers.filter((seller) => !isTestAccount(seller));

    const sellerIds = rawSellers.map((seller) => seller.id);
    const [followerCounts, followedSellers, sellerCoordinates] = await Promise.all([
      followerCountsFor(sellerIds),
      followedSellerIds(viewerId, sellerIds),
      getUserCoordinatesMap(sellerIds)
    ]);

    let sellers = rawSellers.map((seller) => {
      const point = resolvePoint(sellerCoordinates[seller.id]);
      const distanceKm = viewerPoint && point
        ? haversineKm(viewerPoint.latitude, viewerPoint.longitude, point.latitude, point.longitude)
        : null;
      return {
        ...seller,
        productCount: seller._count ? Number(seller._count.products || 0) : 0,
        followerCount: followerCounts[seller.id] || 0,
        followedByMe: followedSellers.has(seller.id),
        sameLocation: sameLocation(seller.location, viewerLocation),
        distanceKm: distanceKm === null ? null : Math.round(distanceKm * 10) / 10
      };
    });

    sellers = sellers
      .sort((a, b) => {
        if (!viewerPoint) return new Date(b.createdAt) - new Date(a.createdAt);
        const aDistance = a.distanceKm === null ? Infinity : a.distanceKm;
        const bDistance = b.distanceKm === null ? Infinity : b.distanceKm;
        return (aDistance - bDistance) || new Date(b.createdAt) - new Date(a.createdAt);
      })
      .slice(0, 8);

    res.json({
      success: true,
      viewer: viewer || null,
      viewerLocation,
      viewerCoordinates: viewerPoint ? { latitude: viewerPoint.latitude, longitude: viewerPoint.longitude } : null,
      radiusKm,
      locationPermissionNeeded,
      summary: {
        following: toNumber(followingCount),
        liked: toNumber(likedCount),
        orders: toNumber(orderCount),
        unreadNotifications: toNumber(unreadNotifications),
        trending: trending.length,
        nearYou: nearYou.length,
        products: products.length,
        sellers: sellers.length
      },
      requirements: [
        { key: 'account', label: 'Konti yawe', ok: Boolean(viewer), detail: viewer ? 'Winjiye neza' : 'Injira cyangwa wiyandikishe' },
        { key: 'location', label: 'Aho uri', ok: Boolean(viewerLocation || viewerPoint), detail: viewerLocation || 'Shyiramo aho uri kugira ngo ubone ibikuri hafi' },
        { key: 'contact', label: 'Telefone / Email', ok: Boolean(viewer && (viewer.phone || viewer.email)), detail: (viewer && (viewer.phone || viewer.email)) || 'Ongeraho telefone cyangwa email' },
        { key: 'budget', label: 'Amafaranga mu mufuka', ok: Boolean(viewer && Number(viewer.walletBalance) > 0), detail: viewer && Number(viewer.walletBalance) > 0 ? Number(viewer.walletBalance).toLocaleString() + ' RWF' : 'Reba uko wishyura (MoMo)' },
        { key: 'firstOrder', label: 'Saba cyangwa gura', ok: toNumber(orderCount) > 0, detail: toNumber(orderCount) > 0 ? toNumber(orderCount) + ' ibyifuzo' : 'Hitamo igicuruzwa kireba' }
      ],
      trending,
      nearYou,
      nearYouFallback,
      mostViewed,
      following,
      sellers,
      categories: [...new Set(products.map((product) => product.category).filter(Boolean))].slice(0, 12)
    });
  } catch (error) {
    console.error('Client hub error:', error);
    res.status(500).json({ error: 'Failed to load the client hub' });
  }
});

// GET /api/client/products - Public marketplace products
router.get('/products', async (req, res) => {
  try {
    const { q, category, location, radius, lat, lng } = req.query;
    const viewerId = resolveUserIdFromRequest(req);
    const viewer = await findViewer(viewerId);
    const viewerLocation = viewer ? viewer.location : null;
    const radiusKm = normalizeRadiusKm(radius);
    const nearby = location === 'nearby' || location === 'mine';

    const where = {
      isAvailable: true,
      user: {
        isActive: true,
        isPaused: false,
        OR: [
          { businessType: null },
          { NOT: { businessType: { startsWith: 'JOBLOG_' } } }
        ]
      }
    };

    const categoryFilter = String(category || '').trim();
    if (categoryFilter && categoryFilter.toLowerCase() !== 'all') {
      where.category = { contains: categoryFilter };
    }

    if (q) {
      where.OR = [
        { name: { contains: q } },
        { description: { contains: q } }
      ];
    }

    // A specific area filters by name; "nearby" filters by real distance and
    // is applied after the sellers' positions are known.
    if (!nearby && location) {
      where.user = { ...where.user, location: { contains: location } };
    }

    let products = await prisma.product.findMany({
      where,
      include: {
        user: {
          select: {
            id: true, name: true, businessName: true, avatar: true,
            phone: true, email: true, location: true, businessType: true
          }
        },
        _count: { select: { likes: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 500, 1), 1000)
    });

    // Keep developer/test accounts out of the public marketplace.
    products = products.filter((product) => !isTestAccount(product.user));

    const viewerCoordinates = await getUserCoordinates(viewerId);
    const viewerPoint = resolvePoint(
      isValidCoordinate(lat, lng) ? { latitude: Number(lat), longitude: Number(lng) } : viewerCoordinates
    );

    const sellerIds = [...new Set(products.map((product) => product.userId))];
    const coordinateMap = await getUserCoordinatesMap(sellerIds);

    let decorated = await decorateProducts(products, viewerId, viewerLocation);
    let nearbyFallback = false;

    // Distance to each seller, so the client can show "2 km away" on a card.
    decorated = decorated.map((product) => {
      const sellerPoint = resolvePoint(coordinateMap[product.userId]);
      if (!viewerPoint || !sellerPoint) return product;
      const km = haversineKm(viewerPoint.latitude, viewerPoint.longitude, sellerPoint.latitude, sellerPoint.longitude);
      return { ...product, sellerDistanceKm: km === null ? null : Math.round(km * 10) / 10 };
    });

    if (nearby) {
      if (viewerPoint) {
        decorated = decorated.filter((product) =>
          product.sellerDistanceKm !== null && product.sellerDistanceKm <= radiusKm);
        decorated.sort((a, b) => (a.sellerDistanceKm ?? Infinity) - (b.sellerDistanceKm ?? Infinity));
      } else {
        // Never substitute a typed area for real coordinates.
        nearbyFallback = true;
        decorated = [];
      }
    }

    res.json({
      success: true,
      viewerLocation,
      viewerCoordinates: viewerPoint ? { latitude: viewerPoint.latitude, longitude: viewerPoint.longitude } : null,
      radiusKm,
      nearby,
      nearbyFallback,
      locationPermissionNeeded: nearby && !viewerPoint,
      category: categoryFilter || 'all',
      count: decorated.length,
      products: decorated
    });
  } catch (error) {
    console.error('Products error:', error);
    res.status(500).json({ error: 'Failed to fetch products' });
  }
});

// GET /api/client/feed/following - Ibicuruzwa by'abacuruzi ukurikira
router.get('/feed/following', async (req, res) => {
  try {
    const viewerId = resolveUserIdFromRequest(req);
    if (!viewerId) return res.status(401).json({ error: 'Please login first' });

    const viewer = await findViewer(viewerId);
    const viewerLocation = viewer ? viewer.location : null;

    const follows = await prisma.sellerFollow.findMany({
      where: { followerId: viewerId },
      select: { sellerId: true }
    });
    const sellerIds = follows.map((follow) => follow.sellerId);

    if (!sellerIds.length) {
      return res.json({ success: true, viewerLocation, products: [], sellers: [] });
    }

    const products = await prisma.product.findMany({
      where: {
        userId: { in: sellerIds },
        isAvailable: true,
        user: { isActive: true, isPaused: false }
      },
      include: {
        user: {
          select: {
            id: true, name: true, businessName: true, avatar: true,
            phone: true, email: true, location: true, businessType: true
          }
        },
        _count: { select: { likes: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 60
    });

    const sellers = await prisma.user.findMany({
      where: { id: { in: sellerIds } },
      select: {
        id: true, name: true, businessName: true, businessType: true,
        location: true, avatar: true, phone: true, email: true
      }
    });

    const followerCounts = await followerCountsFor(sellerIds);
    const decoratedSellers = sellers.map((seller) => ({
      ...seller,
      followerCount: followerCounts[seller.id] || 0,
      followedByMe: true,
      sameLocation: sameLocation(seller.location, viewerLocation)
    }));

    const decorated = await decorateProducts(products, viewerId, viewerLocation);

    res.json({
      success: true,
      viewerLocation,
      sellers: decoratedSellers,
      products: decorated
    });
  } catch (error) {
    console.error('Following feed error:', error);
    res.status(500).json({ error: 'Failed to fetch the following feed' });
  }
});

// POST /api/client/products/:id/view - count a real product view
router.post('/products/:id/view', async (req, res) => {
  try {
    const userId = resolveUserIdFromRequest(req);
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, isAvailable: true },
      select: { id: true, name: true, userId: true }
    });
    if (!product) return res.status(404).json({ error: 'Product not found' });

    const viewer = userId ? await findViewer(userId) : null;
    const location = (req.body && req.body.location) || (viewer && viewer.location) || null;
    const result = await recordProductView({ productId: product.id, userId, location });

    emitMarketplaceActivity({
      type: 'view',
      productId: product.id,
      viewCount: result.count,
      location
    });

    res.json({ success: true, count: result.count });
  } catch (error) {
    console.error('Product view error:', error);
    res.status(500).json({ error: 'Failed to record view' });
  }
});

// POST /api/client/products/:id/share - record a share and return the public link
router.post('/products/:id/share', async (req, res) => {
  try {
    const userId = resolveUserIdFromRequest(req);
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, isAvailable: true },
      include: {
        user: { select: { id: true, name: true, businessName: true, storeSlug: true } }
      }
    });
    if (!product) return res.status(404).json({ error: 'Product not found' });

    const channel = String((req.body && req.body.channel) || 'link').slice(0, 40);
    const result = await recordProductShare({ productId: product.id, userId, channel });
    const url = getPublicBaseUrl(req) + productSharePath(product);

    emitMarketplaceActivity({
      type: 'share',
      productId: product.id,
      shareCount: result.count,
      channel,
      url
    });

    res.json({ success: true, count: result.count, url, channel });
  } catch (error) {
    console.error('Product share error:', error);
    res.status(500).json({ error: 'Failed to record share' });
  }
});

// GET /api/client/products/:id - Product detail with real comments & seller
router.get('/products/:id', async (req, res) => {
  try {
    const viewerId = resolveUserIdFromRequest(req);
    const viewer = await findViewer(viewerId);

    const product = await prisma.product.findFirst({
      where: { id: req.params.id, isAvailable: true },
      include: {
        user: {
          select: {
            id: true, name: true, businessName: true, avatar: true,
            phone: true, email: true, location: true, businessType: true,
            storeSlug: true, createdAt: true
          }
        },
        _count: { select: { likes: true } }
      }
    });

    if (!product) return res.status(404).json({ error: 'Product not found' });
    if (isTestAccount(product.user)) return res.status(404).json({ error: 'Product not found' });

    const [comments, followerCount, following, commentRows] = await Promise.all([
      productCommentRows(product.id),
      sellerFollowerCount(product.userId),
      isFollowingSeller(viewerId, product.userId),
      prisma.$queryRawUnsafe(
        'SELECT COUNT(*) AS count FROM "ProductComment" WHERE "productId" = ?',
        product.id
      )
    ]);

    let likedByMe = false;
    if (viewerId) {
      const like = await prisma.productLike.findUnique({
        where: { userId_productId: { userId: viewerId, productId: product.id } }
      });
      likedByMe = Boolean(like);
    }

    res.json({
      success: true,
      viewer: viewer ? { id: viewer.id, role: viewer.role, name: viewer.name, avatar: viewer.avatar } : null,
      viewerLocation: viewer ? viewer.location : null,
      product: {
        ...product,
        likeCount: product._count ? Number(product._count.likes || 0) : 0,
        commentCount: commentRows.length ? Number(commentRows[0].count) : 0,
        likedByMe,
        followingSeller: following,
        sellerFollowerCount: followerCount,
        sameLocation: sameLocation(product.user && product.user.location, viewer ? viewer.location : null),
        comments
      }
    });
  } catch (error) {
    console.error('Product detail error:', error);
    res.status(500).json({ error: 'Failed to fetch product' });
  }
});

// POST /api/client/products/:id/comments - Real product comment
router.post('/products/:id/comments', async (req, res) => {
  try {
    const userId = resolveUserIdFromRequest(req);
    if (!userId) return res.status(401).json({ error: 'Please login first' });

    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Comment is required' });
    if (text.length > 1000) return res.status(400).json({ error: 'Comment is too long' });

    const product = await prisma.product.findFirst({
      where: { id: req.params.id, isAvailable: true },
      include: { user: { select: { id: true, name: true, businessName: true } } }
    });
    if (!product) return res.status(404).json({ error: 'Product not found' });

    const id = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      'INSERT INTO "ProductComment" ("id", "userId", "productId", "text", "createdAt") VALUES (?, ?, ?, ?, ?)',
      id,
      userId,
      product.id,
      text,
      new Date().toISOString()
    );

    const commenter = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, businessName: true, avatar: true, role: true }
    });

    if (product.userId !== userId) {
      try {
        const name = (commenter && (commenter.businessName || commenter.name)) || 'Umukiriya';
        await prisma.notification.create({
          data: {
            userId: product.userId,
            type: 'comment',
            title: 'Icyo ushaka cyavuzweho',
            message: `${name} yasabye / yavuze kuri "${product.name}": ${text.slice(0, 120)}`,
            link: '/dashboard#products'
          }
        });
      } catch (notifyError) {
        console.error('Product comment notification error:', notifyError.message);
      }

      emitDashboardActivity(product.userId, {
        id: `pcomment-${id}`,
        type: 'product_comment',
        category: 'engagement',
        title: `${(commenter && (commenter.businessName || commenter.name)) || 'Umukiriya'} yavuze kuri "${product.name}"`,
        message: text,
        at: new Date().toISOString(),
        link: '/dashboard#products',
        actor: {
          id: userId,
          name: commenter ? commenter.name : null,
          businessName: commenter ? commenter.businessName : null,
          avatar: commenter ? commenter.avatar : null
        },
        entity: { productId: product.id, commentId: id }
      });
    }

    const countRows = await prisma.$queryRawUnsafe(
      'SELECT COUNT(*) AS count FROM "ProductComment" WHERE "productId" = ?',
      product.id
    );
    const commentCount = countRows.length ? Number(countRows[0].count) : 0;

    emitMarketplaceActivity({
      type: 'comment',
      productId: product.id,
      commentCount,
      text: text.slice(0, 160),
      actor: {
        id: userId,
        name: commenter ? commenter.name : null,
        businessName: commenter ? commenter.businessName : null,
        avatar: commenter ? commenter.avatar : null
      }
    });

    res.json({
      success: true,
      count: commentCount,
      comment: {
        id,
        text,
        createdAt: new Date().toISOString(),
        userId,
        name: commenter ? commenter.name : null,
        businessName: commenter ? commenter.businessName : null,
        avatar: commenter ? commenter.avatar : null,
        role: commenter ? commenter.role : 'CLIENT'
      }
    });
  } catch (error) {
    console.error('Product comment error:', error);
    res.status(500).json({ error: 'Failed to post comment' });
  }
});

// GET /api/client/likes - products the logged-in client has liked
router.get('/likes', async (req, res) => {
  try {
    const userId = resolveUserIdFromRequest(req);
    if (!userId) return res.status(401).json({ error: 'Please login first' });

    const likes = await prisma.productLike.findMany({
      where: { userId },
      select: { productId: true },
      orderBy: { createdAt: 'desc' }
    });

    res.json({ success: true, productIds: likes.map((like) => like.productId) });
  } catch (error) {
    console.error('Client likes error:', error);
    res.status(500).json({ error: 'Failed to fetch likes' });
  }
});

// POST /api/client/products/:id/like - toggle a real like + notify seller
router.post('/products/:id/like', async (req, res) => {
  try {
    const userId = resolveUserIdFromRequest(req);
    if (!userId) return res.status(401).json({ error: 'Please login first' });

    const product = await prisma.product.findFirst({
      where: { id: req.params.id, isAvailable: true },
      include: { user: { select: { id: true, name: true, businessName: true } } }
    });
    if (!product) return res.status(404).json({ error: 'Product not found' });

    const existing = await prisma.productLike.findUnique({
      where: { userId_productId: { userId, productId: product.id } }
    });

    let liked;
    if (existing) {
      await prisma.productLike.delete({ where: { id: existing.id } });
      liked = false;
    } else {
      const like = await prisma.productLike.create({ data: { userId, productId: product.id } });
      liked = true;

      // Tell the seller about the real like (never for self-likes).
      if (product.userId !== userId) {
        try {
          const liker = await prisma.user.findUnique({
            where: { id: userId },
            select: { id: true, name: true, businessName: true, avatar: true }
          });
          const likerName = (liker && (liker.businessName || liker.name)) || 'Umukiriya';
          const count = await prisma.productLike.count({ where: { productId: product.id } });
          await prisma.notification.create({
            data: {
              userId: product.userId,
              type: 'like',
              title: 'Igicuruzwa cyawe gishimwe',
              message: `${likerName} yakunze "${product.name}" (${count} likes)`,
              link: '/dashboard#products'
            }
          });
          emitDashboardActivity(product.userId, {
            id: `plike-${like.id}`,
            type: 'product_like',
            category: 'engagement',
            title: `${likerName} yakunze "${product.name}"`,
            message: `${count} likes kuri iki gicuruzwa`,
            at: like.createdAt,
            link: '/dashboard#products',
            actor: liker,
            entity: { productId: product.id, likeId: like.id }
          });
        } catch (notifyError) {
          console.error('Product like notification error:', notifyError.message);
        }
      }
    }

    const count = await prisma.productLike.count({ where: { productId: product.id } });

    emitMarketplaceActivity({
      type: 'like',
      productId: product.id,
      liked,
      likeCount: count
    });

    res.json({ success: true, liked, count });
  } catch (error) {
    console.error('Product like error:', error);
    res.status(500).json({ error: 'Failed to like product' });
  }
});

// GET /api/client/following - seller ids the viewer follows
router.get('/following', async (req, res) => {
  try {
    const userId = resolveUserIdFromRequest(req);
    if (!userId) return res.json({ success: true, sellerIds: [] });

    const rows = await prisma.$queryRawUnsafe(
      'SELECT "sellerId" AS sellerId FROM "SellerFollow" WHERE "followerId" = ?',
      userId
    );
    res.json({ success: true, sellerIds: rows.map((row) => row.sellerId) });
  } catch (error) {
    console.error('Following error:', error);
    res.status(500).json({ error: 'Failed to fetch following' });
  }
});

// POST /api/client/sellers/:id/follow - toggle following a seller
router.post('/sellers/:id/follow', async (req, res) => {
  try {
    const userId = resolveUserIdFromRequest(req);
    if (!userId) return res.status(401).json({ error: 'Please login first' });

    const sellerId = req.params.id;
    if (sellerId === userId) {
      return res.status(400).json({ error: 'You cannot follow yourself' });
    }

    const seller = await prisma.user.findUnique({
      where: { id: sellerId },
      select: { id: true, role: true, name: true, businessName: true }
    });
    if (!seller || seller.role !== 'SELLER') {
      return res.status(404).json({ error: 'Seller not found' });
    }

    const existing = await prisma.$queryRawUnsafe(
      'SELECT "id" AS id FROM "SellerFollow" WHERE "followerId" = ? AND "sellerId" = ? LIMIT 1',
      userId,
      sellerId
    );

    let following;
    if (existing.length) {
      await prisma.$executeRawUnsafe('DELETE FROM "SellerFollow" WHERE "id" = ?', existing[0].id);
      following = false;
    } else {
      const followId = crypto.randomUUID();
      const followedAt = new Date();
      await prisma.$executeRawUnsafe(
        'INSERT INTO "SellerFollow" ("id", "followerId", "sellerId", "createdAt") VALUES (?, ?, ?, ?)',
        followId,
        userId,
        sellerId,
        followedAt.toISOString()
      );
      following = true;

      try {
        const follower = await prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, name: true, businessName: true, avatar: true, location: true }
        });
        const followerName = (follower && (follower.businessName || follower.name)) || 'Umukiriya';
        await prisma.notification.create({
          data: {
            userId: sellerId,
            type: 'follow',
            title: 'Umukiriya mushya agukurikira',
            message: `${followerName} ubu agukurikira. Ganira nawe ako kanya.`,
            link: '/dashboard#feed'
          }
        });
        emitDashboardActivity(sellerId, {
          id: `follow-${followId}`,
          type: 'follow',
          category: 'followers',
          title: `${followerName} ubu agukurikira`,
          message: (follower && follower.location) || '',
          at: followedAt.toISOString(),
          link: '/dashboard#feed',
          actor: follower,
          entity: { followerId: userId }
        });
      } catch (notifyError) {
        console.error('Follow notification error:', notifyError.message);
      }
    }

    const followers = await sellerFollowerCount(sellerId);
    res.json({ success: true, following, followers });
  } catch (error) {
    console.error('Follow seller error:', error);
    res.status(500).json({ error: 'Failed to follow seller' });
  }
});

// GET /api/client/settings - Public settings for footer
router.get('/settings', async (req, res) => {
  try {
    // Public, rarely-changing data: let the browser reuse it briefly so the
    // landing page footer paints from cache instead of re-fetching every visit.
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');

    if (publicSettingsCache && Date.now() - publicSettingsCacheAt < PUBLIC_SETTINGS_TTL) {
      return res.json(publicSettingsCache);
    }

    const allSettings = await prisma.systemSetting.findMany();
    const settings = allSettings.filter(
      s => PUBLIC_SETTING_KEYS.has(s.key) || PUBLIC_SETTING_PREFIXES.some(p => s.key.startsWith(p))
    );

    publicSettingsCache = { success: true, settings };
    publicSettingsCacheAt = Date.now();
    res.json(publicSettingsCache);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// GET /api/client/sellers - Seller directory (location aware)
router.get('/sellers', async (req, res) => {
  try {
    const { q, location, radius, lat, lng } = req.query;
    const viewerId = resolveUserIdFromRequest(req);
    const viewer = await findViewer(viewerId);
    const viewerLocation = viewer ? viewer.location : null;
    const radiusKm = normalizeRadiusKm(radius);

    const where = {
      role: 'SELLER',
      isActive: true,
      isPaused: false
    };

    if (q) {
      where.OR = [
        { name: { contains: q } },
        { businessName: { contains: q } },
        { location: { contains: q } }
      ];
    }

    // "nearby" (or "mine") means: sellers within the radius of the viewer.
    const nearby = location === 'nearby' || location === 'mine';

    if (!nearby && location) {
      where.location = { contains: location };
    }

    let sellers = await prisma.user.findMany({
      where,
      select: {
        id: true, name: true, businessName: true, businessType: true,
        location: true, avatar: true, phone: true, email: true,
        createdAt: true, role: true,
        _count: { select: { products: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 60
    });

    sellers = sellers.filter((seller) => !isTestAccount(seller));

    const sellerIds = sellers.map((seller) => seller.id);
    const [followerCounts, followed, coordinateMap] = await Promise.all([
      followerCountsFor(sellerIds),
      followedSellerIds(viewerId, sellerIds),
      getUserCoordinatesMap(sellerIds)
    ]);

    // Where the viewer is: the live GPS fix wins, then the saved profile
    // coordinates, then the area name they saved.
    const viewerCoordinates = await getUserCoordinates(viewerId);
    const viewerPoint = resolvePoint(
      isValidCoordinate(lat, lng) ? { latitude: Number(lat), longitude: Number(lng) } : viewerCoordinates
    );

    let decorated = sellers.map((seller) => {
      const point = resolvePoint(coordinateMap[seller.id]);
      const distanceKm = viewerPoint && point
        ? haversineKm(viewerPoint.latitude, viewerPoint.longitude, point.latitude, point.longitude)
        : null;

      return publicRole(seller.role || 'SELLER', {
        ...seller,
        productCount: seller._count ? Number(seller._count.products || 0) : 0,
        followerCount: followerCounts[seller.id] || 0,
        followedByMe: followed.has(seller.id),
        sameLocation: sameLocation(seller.location, viewerLocation),
        locationKnown: !!point,
        distanceKm: roundDistance(distanceKm)
      });
    });

    // "Nearby" requires a real GPS fix. A typed area is not a substitute.
    let nearbyFallback = false;
    if (nearby) {
      if (viewerPoint) {
        decorated = decorated.filter((seller) => seller.distanceKm !== null && seller.distanceKm <= radiusKm);
      } else {
        nearbyFallback = true;
        decorated = [];
      }
    }

    if (nearby && viewerPoint) {
      decorated.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
    }

    const locations = [...new Set(
      (await prisma.user.findMany({
        where: { role: 'SELLER', isActive: true, isPaused: false, location: { not: null } },
        select: { location: true },
        take: 200
      })).map((row) => String(row.location || '').trim()).filter(Boolean)
    )].sort((a, b) => a.localeCompare(b));

    res.json({
      success: true,
      viewerLocation,
      viewerCoordinates: viewerPoint ? { latitude: viewerPoint.latitude, longitude: viewerPoint.longitude } : null,
      radiusKm,
      nearby,
      nearbyFallback,
      locationPermissionNeeded: nearby && !viewerPoint,
      locations,
      sellers: decorated
    });
  } catch (error) {
    console.error('Sellers error:', error);
    res.status(500).json({ error: 'Failed to fetch sellers' });
  }
});

async function loadPublicProfile(req, res, role) {
  const profileId = String(req.params.id || '').trim();
  if (!profileId) return res.status(404).json({ error: role === 'SELLER' ? 'Seller not found' : 'Profile not found' });

  const viewerId = resolveUserIdFromRequest(req);
  const viewer = await findViewer(viewerId);
  const { lat, lng } = req.query;
  const viewerCoordinates = await getUserCoordinates(viewerId);
  const viewerPoint = resolvePoint(
    isValidCoordinate(lat, lng) ? { latitude: Number(lat), longitude: Number(lng) } : viewerCoordinates
  );

  const user = await prisma.user.findUnique({
    where: { id: profileId },
    select: {
      id: true, name: true, businessName: true, businessType: true,
      location: true, avatar: true, phone: true, email: true, createdAt: true,
      role: true, deletedAt: true,
      _count: { select: { products: true } }
    }
  });

  const jobScoped = String(user?.businessType || '').startsWith('JOBLOG_');
  if (!user || user.deletedAt || jobScoped || (role && user.role !== role) || isTestAccount(user)) {
    return res.status(404).json({ error: role === 'SELLER' ? 'Seller not found' : 'Profile not found' });
  }

  const profile = await publicProfileFor(user, viewerId, viewerPoint, {
    viewerLocation: viewer ? viewer.location : null
  });

  return res.json({
    success: true,
    viewerLocation: viewer ? viewer.location : null,
    viewerCoordinates: viewerPoint ? { latitude: viewerPoint.latitude, longitude: viewerPoint.longitude } : null,
    profile,
    seller: profile
  });
}

router.get('/sellers/:id', async (req, res) => {
  try {
    await loadPublicProfile(req, res, 'SELLER');
  } catch (error) {
    console.error('Seller detail error:', error);
    res.status(500).json({ error: 'Failed to fetch seller' });
  }
});

router.get('/profiles/:id', async (req, res) => {
  try {
    await loadPublicProfile(req, res, null);
  } catch (error) {
    console.error('Profile detail error:', error);
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

// GET /api/client/people - Find friends, clients and sellers
router.get('/people', async (req, res) => {
  try {
    const viewerId = resolveUserIdFromRequest(req);
    const { q, role, location, radius, lat, lng } = req.query;
    const search = String(q || '').trim();
    const roleFilter = String(role || 'ALL').toUpperCase();
    const radiusKm = normalizeRadiusKm(radius);

    const where = {
      isActive: true,
      deletedAt: null,
      role: roleFilter === 'SELLER' ? 'SELLER' : roleFilter === 'CLIENT' ? 'CLIENT' : { in: ['SELLER', 'CLIENT'] }
    };
    if (viewerId) where.id = { not: viewerId };

    if (search) {
      where.OR = [
        { name: { contains: search } },
        { businessName: { contains: search } },
        { location: { contains: search } },
        { phone: { contains: search } },
        { email: { contains: search } }
      ];
    }

    const nearby = location === 'nearby' || location === 'mine';
    if (!nearby && location) where.location = { contains: location };

    let users = await prisma.user.findMany({
      where,
      select: {
        id: true, name: true, businessName: true, businessType: true, role: true,
        location: true, avatar: true, phone: true, email: true, createdAt: true,
        _count: { select: { products: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 60
    });

    users = users.filter((user) => !isTestAccount(user));

    const userIds = users.map((user) => user.id);

    // Friendship state and seller follows, so the UI can show the right action.
    const [relations, followed, coordinateMap, followerCounts] = await Promise.all([
      viewerId && userIds.length
        ? prisma.friendRequest.findMany({
          where: {
            OR: [
              { senderId: viewerId, receiverId: { in: userIds } },
              { senderId: { in: userIds }, receiverId: viewerId }
            ]
          },
          select: { id: true, senderId: true, receiverId: true, status: true }
        })
        : [],
      followedSellerIds(viewerId, userIds),
      getUserCoordinatesMap(userIds),
      followerCountsFor(userIds.filter((id) => {
        const seller = users.find((user) => user.id === id);
        return seller && seller.role === 'SELLER';
      }))
    ]);

    const relationMap = {};
    relations.forEach((relation) => {
      const other = relation.senderId === viewerId ? relation.receiverId : relation.senderId;
      relationMap[other] = {
        status: relation.status,
        id: relation.id,
        incoming: relation.receiverId === viewerId
      };
    });

    const viewer = viewerId ? await findViewer(viewerId) : null;
    const viewerCoordinates = viewerId ? await getUserCoordinates(viewerId) : null;
    const viewerPoint = resolvePoint(
      isValidCoordinate(lat, lng) ? { latitude: Number(lat), longitude: Number(lng) } : viewerCoordinates
    );

    let results = users.map((user) => {
      const point = resolvePoint(coordinateMap[user.id]);
      const km = viewerPoint && point
        ? haversineKm(viewerPoint.latitude, viewerPoint.longitude, point.latitude, point.longitude)
        : null;
      const relation = relationMap[user.id];

      return publicRole(user.role, {
        ...user,
        productCount: user._count ? Number(user._count.products || 0) : 0,
        followerCount: followerCounts[user.id] || 0,
        locationKnown: !!point,
        distanceKm: roundDistance(km),
        relationStatus: relation ? relation.status : 'none',
        relationId: relation ? relation.id : null,
        relationIncoming: relation ? relation.incoming : false,
        followedByMe: followed.has(user.id)
      });
    });

    if (nearby && viewerPoint) {
      results = results.filter((user) => user.distanceKm !== null && user.distanceKm <= radiusKm);
      results.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
    }

    res.json({
      success: true,
      viewerLocation: viewer ? viewer.location : null,
      viewerCoordinates: viewerPoint ? { latitude: viewerPoint.latitude, longitude: viewerPoint.longitude } : null,
      radiusKm,
      nearby,
      locationPermissionNeeded: nearby && !viewerPoint,
      people: results
    });
  } catch (error) {
    console.error('People search error:', error);
    res.status(500).json({ error: 'Failed to search people' });
  }
});

// GET /api/client/spotlight - one product + its owner + real YouTube videos
// and the nearest related sellers/products. Product data and video data are
// independent: if YouTube is unavailable the product still loads normally.
router.get('/spotlight', async (req, res) => {
  try {
    const viewerId = resolveUserIdFromRequest(req);
    const viewer = await findViewer(viewerId);
    const viewerLocation = viewer ? viewer.location : null;
    const { productId, q, lat, lng, radius } = req.query;
    const radiusKm = normalizeRadiusKm(radius);
    const videoLimit = Math.min(Math.max(Number(req.query.limit) || 8, 1), 12);

    const productSelect = {
      user: {
        select: {
          id: true, name: true, businessName: true, businessType: true,
          avatar: true, phone: true, email: true, location: true, createdAt: true,
          storeSlug: true
        }
      },
      _count: { select: { likes: true } }
    };

    let product = null;
    if (productId) {
      product = await prisma.product.findFirst({
        where: { id: String(productId), isAvailable: true },
        include: productSelect
      });
    } else {
      product = await prisma.product.findFirst({
        where: {
          isAvailable: true,
          user: { isActive: true, isPaused: false, deletedAt: null }
        },
        include: productSelect,
        orderBy: { createdAt: 'desc' }
      });
    }

    if (!product) return res.status(404).json({ error: 'No product available for spotlight' });
    if (isTestAccount(product.user)) return res.status(404).json({ error: 'Product not found' });

    const viewerCoordinates = await getUserCoordinates(viewerId);
    const viewerPoint = resolvePoint(
      isValidCoordinate(lat, lng) ? { latitude: Number(lat), longitude: Number(lng) } : viewerCoordinates
    );

    const distanceFor = (coordinate) => {
      const point = resolvePoint(coordinate);
      if (!viewerPoint || !point) return null;
      const km = haversineKm(viewerPoint.latitude, viewerPoint.longitude, point.latitude, point.longitude);
      return km === null ? null : Math.round(km * 10) / 10;
    };

    const [decoratedProduct] = await decorateProducts([product], viewerId, viewerLocation);
    const productCoordinate = await getUserCoordinates(product.userId);
    const spotlightProduct = {
      ...decoratedProduct,
      sellerDistanceKm: distanceFor(productCoordinate),
      seller: product.user
    };

    const relatedWhere = {
      isAvailable: true,
      id: { not: product.id },
      user: { isActive: true, isPaused: false, deletedAt: null }
    };
    if (product.category) relatedWhere.category = product.category;

    let relatedRaw = await prisma.product.findMany({
      where: relatedWhere,
      include: {
        user: {
          select: {
            id: true, name: true, businessName: true, avatar: true,
            phone: true, email: true, location: true, businessType: true,
            storeSlug: true
          }
        },
        _count: { select: { likes: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 24
    });
    relatedRaw = relatedRaw.filter((row) => !isTestAccount(row.user));

    const relatedIds = [...new Set(relatedRaw.map((row) => row.userId))];
    const relatedCoordinates = await getUserCoordinatesMap(relatedIds);
    let relatedProducts = await decorateProducts(relatedRaw, viewerId, viewerLocation);
    relatedProducts = relatedProducts.map((row) => ({
      ...row,
      sellerDistanceKm: distanceFor(relatedCoordinates[row.userId])
    }));
    if (viewerPoint) {
      relatedProducts.sort((a, b) => {
        if (a.sellerDistanceKm === null && b.sellerDistanceKm === null) return 0;
        if (a.sellerDistanceKm === null) return 1;
        if (b.sellerDistanceKm === null) return -1;
        return a.sellerDistanceKm - b.sellerDistanceKm;
      });
    }
    relatedProducts = relatedProducts.slice(0, 8);

    let sellers = await prisma.user.findMany({
      where: { role: 'SELLER', isActive: true, isPaused: false, deletedAt: null },
      select: {
        id: true, name: true, businessName: true, businessType: true,
        location: true, avatar: true, phone: true, email: true, createdAt: true,
        storeSlug: true,
        _count: { select: { products: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 40
    });
    sellers = sellers.filter((seller) => !isTestAccount(seller));

    const sellerIds = sellers.map((seller) => seller.id);
    const [sellerCoordinates, followerCounts, followed] = await Promise.all([
      getUserCoordinatesMap(sellerIds),
      followerCountsFor(sellerIds),
      followedSellerIds(viewerId, sellerIds)
    ]);

    let nearestSellers = sellers.map((seller) => ({
      ...seller,
      productCount: seller._count ? Number(seller._count.products || 0) : 0,
      followerCount: followerCounts[seller.id] || 0,
      followedByMe: followed.has(seller.id),
      sameLocation: sameLocation(seller.location, viewerLocation),
      distanceKm: distanceFor(sellerCoordinates[seller.id])
    }));
    nearestSellers.sort((a, b) => {
      if (a.distanceKm === null && b.distanceKm === null) return Number(b.sameLocation) - Number(a.sameLocation);
      if (a.distanceKm === null) return 1;
      if (b.distanceKm === null) return -1;
      return a.distanceKm - b.distanceKm;
    });
    nearestSellers = nearestSellers.slice(0, 8);

    let videos = [];
    let youtubeError = null;
    const query = String(q || product.name || product.category || 'trading').trim().slice(0, 100) || 'trading';
    try {
      videos = await searchTradingVideos(query, videoLimit);
    } catch (error) {
      youtubeError = { code: error.code || null, message: error.message || 'YouTube is unavailable' };
    }

    res.json({
      success: true,
      viewerLocation,
      viewerCoordinates: viewerPoint ? { latitude: viewerPoint.latitude, longitude: viewerPoint.longitude } : null,
      radiusKm,
      query,
      product: spotlightProduct,
      relatedProducts,
      sellers: nearestSellers,
      videos,
      youtube: {
        ok: !youtubeError,
        error: youtubeError,
        source: videos.source || null,
        fallback: Boolean(videos.degraded)
      }
    });
  } catch (error) {
    console.error('Spotlight error:', error);
    res.status(500).json({ error: 'Failed to load spotlight' });
  }
});

// GET /api/client/locations - the areas buyers and sellers can filter by
router.get('/locations', async (req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.json({
      success: true,
      locations: RWANDA_LOCATIONS.map((loc) => ({
        name: loc.name,
        latitude: loc.lat,
        longitude: loc.lng
      }))
    });
  } catch (error) {
    console.error('Locations error:', error);
    res.status(500).json({ error: 'Failed to fetch locations' });
  }
});

router.delete('/location', async (req, res) => {
  try {
    const userId = resolveUserIdFromRequest(req);
    if (!userId) return res.status(401).json({ error: 'Please login first' });
    await clearUserCoordinates(userId);
    return res.json({ success: true, coordinates: null });
  } catch (error) {
    console.error('Clear location error:', error);
    res.status(500).json({ error: 'Failed to clear location' });
  }
});

// PUT /api/client/location - Save the buyer's live GPS fix and area label
router.put('/location', async (req, res) => {
  try {
    const userId = resolveUserIdFromRequest(req);
    if (!userId) return res.status(401).json({ error: 'Please login first' });

    const area = req.body.area !== undefined ? String(req.body.area || '').trim().slice(0, 120) : null;
    const hasFix = req.body.latitude !== undefined || req.body.longitude !== undefined;

    let latitude = req.body.latitude;
    let longitude = req.body.longitude;

    if (hasFix && !isValidCoordinate(latitude, longitude)) {
      return res.status(400).json({ error: 'Invalid coordinates' });
    }

    // A GPS fix also tells us which area the buyer is standing in.
    let areaName = area;
    if (isValidCoordinate(latitude, longitude)) {
      const nearest = nearestLocation(latitude, longitude);
      if (nearest && (!area || area === '')) areaName = nearest.name;
    }

    if (areaName) {
      await prisma.user.update({
        where: { id: userId },
        data: { location: areaName }
      });
    }

    let savedCoordinates = null;
    if (isValidCoordinate(latitude, longitude)) {
      const ok = await setUserCoordinates(userId, latitude, longitude);
      if (ok) savedCoordinates = { latitude: Number(latitude), longitude: Number(longitude) };
    }

    res.json({
      success: true,
      location: areaName,
      coordinates: savedCoordinates,
      locationPermissionNeeded: !savedCoordinates,
      message: savedCoordinates ? 'Aho uko uri byabitswe.' : 'GPS ntiboneka: emera igikoresho kiguhe aho uri kugira ngo ubone intera nyazo.'
    });
  } catch (error) {
    console.error('Save location error:', error);
    res.status(500).json({ error: 'Failed to save your location' });
  }
});

// POST /api/client/help - Submit help message
router.post('/help', async (req, res) => {
  try {
    const { name, email, subject, message } = req.body;

    if (!name || !email || !message) {
      return res.status(400).json({ error: 'Name, email, and message are required' });
    }

    // Link the ticket to the logged-in account only. Never trust a body-supplied
    // userId, otherwise any visitor could file tickets on another user's account.
    const userId = resolveUserIdFromRequest(req);

    const helpMessage = await prisma.helpMessage.create({
      data: {
        name,
        email,
        subject: subject || 'General Help',
        message,
        userId
      }
    });

    res.json({ success: true, message: 'Help message submitted! We will respond shortly.', id: helpMessage.id });
  } catch (error) {
    console.error('Help error:', error);
    res.status(500).json({ error: 'Failed to submit help message' });
  }
});

// GET /api/client/help/:id - Check help message status (owner-only)
router.get('/help/:id', async (req, res) => {
  try {
    const userId = resolveUserIdFromRequest(req);
    if (!userId) {
      return res.status(401).json({ error: 'Please login first' });
    }

    const msg = await prisma.helpMessage.findFirst({
      where: { id: req.params.id, userId },
      select: { id: true, status: true, reply: true, createdAt: true }
    });
    if (!msg) return res.status(404).json({ error: 'Message not found' });
    res.json({ success: true, message: msg });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch message' });
  }
});

module.exports = router;
