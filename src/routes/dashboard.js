// ============================================
// DASHBOARD ROUTES - Dashboard Overview Data
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');

const prisma = require('../prisma');

const metricsCache = new Map();
const overviewCache = new Map();

async function getLiveMetrics(userId) {
  const cached = metricsCache.get(userId);
  if (cached && Date.now() - cached.at < 15000) return cached.value;
  const [stats, series] = await Promise.all([
    countDashboardStats(userId),
    buildActivitySeries(userId)
  ]);
  const value = { stats, series };
  metricsCache.set(userId, { at: Date.now(), value });
  return value;
}

async function getOverview(userId) {
  const cached = overviewCache.get(userId);
  if (cached && Date.now() - cached.at < 15000) return cached.value;

  const [user, postGroups, mediaGroups, socialAccounts, recentTransactions, totalBanners] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, businessName: true, walletBalance: true, dailyDeduction: true, language: true }
    }),
    prisma.post.groupBy({ by: ['status'], where: { userId }, _count: { _all: true } }),
    prisma.media.groupBy({ by: ['mediaType'], where: { userId }, _count: { _all: true } }),
    prisma.socialAccount.findMany({
      where: { userId },
      select: { platform: true, isConnected: true, accountName: true }
    }),
    prisma.transaction.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, amount: true, type: true, description: true, status: true, createdAt: true, provider: true }
    }),
    prisma.banner.count({ where: { userId } })
  ]);

  const postCounts = { total: 0, posted: 0, scheduled: 0, drafts: 0 };
  for (const row of postGroups) {
    const n = row._count?._all || 0;
    postCounts.total += n;
    if (row.status === 'posted') postCounts.posted = n;
    else if (row.status === 'scheduled') postCounts.scheduled = n;
    else if (row.status === 'draft') postCounts.drafts = n;
  }
  const mediaCounts = { total: 0, images: 0, videos: 0 };
  for (const row of mediaGroups) {
    const n = row._count?._all || 0;
    mediaCounts.total += n;
    if (row.mediaType === 'image') mediaCounts.images = n;
    else if (row.mediaType === 'video') mediaCounts.videos = n;
  }

  const value = { user, posts: postCounts, media: mediaCounts, socialAccounts, recentTransactions, totalBanners };
  overviewCache.set(userId, { at: Date.now(), value });
  return value;
}

// ALL routes require seller/admin role
router.use(authMiddleware, sellerMiddleware);

// GET /api/dashboard/overview - Amakuru yose yo ku dashboard
router.get('/overview', async (req, res) => {
  try {
    const dashboard = await getOverview(req.userId);
    res.json({ success: true, dashboard });
  } catch (error) {
    console.error('Dashboard error:', error);
    res.status(500).json({ error: 'Failed to load dashboard' });
  }
});

// Shared dashboard counters. Kept in one place so the live feed, the polling
// endpoint and the real-time socket updates always report identical numbers.
async function countDashboardStats(userId) {
  const postedPosts = await prisma.post.findMany({
    where: { userId, status: 'posted' },
    select: { id: true }
  });
  const postIds = postedPosts.map((post) => post.id);

  const [pendingOrders, followerRows, productCommentRows, postLikes, postComments, postReposts, pendingFriends, unread] = await Promise.all([
    prisma.order.count({ where: { sellerId: userId, status: 'pending' } }),
    prisma.$queryRawUnsafe('SELECT COUNT(*) AS count FROM "SellerFollow" WHERE "sellerId" = ?', userId),
    prisma.$queryRawUnsafe(
      'SELECT COUNT(*) AS count FROM "ProductComment" c JOIN "Product" p ON p."id" = c."productId" WHERE p."userId" = ?',
      userId
    ),
    postIds.length ? prisma.postLike.count({ where: { postId: { in: postIds } } }) : Promise.resolve(0),
    postIds.length ? prisma.postComment.count({ where: { postId: { in: postIds } } }) : Promise.resolve(0),
    postIds.length ? prisma.postRepost.count({ where: { postId: { in: postIds } } }) : Promise.resolve(0),
    prisma.friendRequest.count({ where: { receiverId: userId, status: 'pending' } }),
    prisma.notification.count({ where: { userId, read: false } })
  ]);

  const postLikeCount = postIds.length ? Number(postLikes) : 0;
  const postCommentCount = postIds.length ? Number(postComments) : 0;
  const postRepostCount = postIds.length ? Number(postReposts) : 0;

  const likes = postLikeCount;
  const comments = postCommentCount;
  const reposts = postRepostCount;

  return {
    pendingOrders: Number(pendingOrders) || 0,
    followers: Number(followerRows[0]?.count) || 0,
    productComments: Number(productCommentRows[0]?.count) || 0,
    postLikes: likes,
    postComments: comments,
    postReposts: reposts,
    engagement: likes + comments + reposts,
    pendingFriendRequests: Number(pendingFriends) || 0,
    unreadNotifications: Number(unread) || 0
  };
}
function dashboardDayKey(date) {
  return new Date(date).toISOString().slice(0, 10);
}

// Seven-day activity series used by the overview sparkline. Only real events:
// orders, new followers and in-app engagement (likes / comments / shares).
async function buildActivitySeries(userId) {
  const postedPosts = await prisma.post.findMany({
    where: { userId, status: 'posted' },
    select: { id: true }
  });
  const postIds = postedPosts.map((post) => post.id);

  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - 6);

  const [orders, followerRows, likes, comments, reposts] = await Promise.all([
    prisma.order.findMany({
      where: { sellerId: userId, createdAt: { gte: since } },
      select: { createdAt: true }
    }),
    prisma.$queryRawUnsafe('SELECT "createdAt" AS createdAt FROM "SellerFollow" WHERE "sellerId" = ?', userId),
    postIds.length ? prisma.postLike.findMany({
      where: { postId: { in: postIds }, createdAt: { gte: since } },
      select: { createdAt: true }
    }) : Promise.resolve([]),
    postIds.length ? prisma.postComment.findMany({
      where: { postId: { in: postIds }, createdAt: { gte: since } },
      select: { createdAt: true }
    }) : Promise.resolve([]),
    postIds.length ? prisma.postRepost.findMany({
      where: { postId: { in: postIds }, createdAt: { gte: since } },
      select: { createdAt: true }
    }) : Promise.resolve([])
  ]);

  const perDay = {};
  const bump = (date, key) => {
    const time = new Date(date);
    if (isNaN(time.getTime()) || time < since) return;
    const day = dashboardDayKey(time);
    if (!perDay[day]) perDay[day] = { orders: 0, engagement: 0, followers: 0 };
    perDay[day][key] += 1;
  };

  orders.forEach((row) => bump(row.createdAt, 'orders'));
  followerRows.forEach((row) => bump(row.createdAt, 'followers'));
  likes.forEach((row) => bump(row.createdAt, 'engagement'));
  comments.forEach((row) => bump(row.createdAt, 'engagement'));
  reposts.forEach((row) => bump(row.createdAt, 'engagement'));

  const series = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = 6; i >= 0; i--) {
    const day = new Date(today);
    day.setDate(day.getDate() - i);
    const key = dashboardDayKey(day);
    const entry = perDay[key] || { orders: 0, engagement: 0, followers: 0 };
    series.push({
      date: key,
      label: day.toLocaleDateString('en', { weekday: 'short' }),
      orders: entry.orders,
      engagement: entry.engagement,
      followers: entry.followers,
      total: entry.orders + entry.engagement + entry.followers
    });
  }
  return series;
}

function activityCategory(type) {
  if (type === 'order') return 'sales';
  if (type === 'follow') return 'followers';
  if (type === 'friend_request' || type === 'friend_accepted') return 'requests';
  return 'engagement';
}

// GET /api/dashboard/feed - Real business activity for the seller feed sidebar
router.get('/feed', async (req, res) => {
  try {
    const userId = req.userId;

    const [posts, orders, friendRequests, unreadNotifications, metrics] = await Promise.all([
      prisma.post.findMany({
        where: { userId },
        select: { id: true, title: true, status: true, createdAt: true, postedAt: true, imageUrl: true }
      }),
      prisma.order.findMany({
        where: { sellerId: userId },
        include: {
          product: { select: { id: true, name: true, imageUrl: true } },
          client: { select: { id: true, name: true, businessName: true, avatar: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: 10
      }),
      prisma.friendRequest.findMany({
        where: { receiverId: userId, status: 'pending' },
        include: { sender: { select: { id: true, name: true, businessName: true, avatar: true } } },
        orderBy: { createdAt: 'desc' },
        take: 5
      }),
      prisma.notification.count({ where: { userId, read: false } }),
      getLiveMetrics(userId)
    ]);

    const postIds = posts.filter((post) => post.status === 'posted').map((post) => post.id);

    let likes = [];
    let comments = [];
    let reposts = [];
    if (postIds.length) {
      [likes, comments, reposts] = await Promise.all([
        prisma.postLike.findMany({
          where: { postId: { in: postIds } },
          include: { user: { select: { id: true, name: true, businessName: true, avatar: true } } },
          orderBy: { createdAt: 'desc' },
          take: 10
        }),
        prisma.postComment.findMany({
          where: { postId: { in: postIds } },
          include: { user: { select: { id: true, name: true, businessName: true, avatar: true } } },
          orderBy: { createdAt: 'desc' },
          take: 10
        }),
        prisma.postRepost.findMany({
          where: { postId: { in: postIds } },
          include: { user: { select: { id: true, name: true, businessName: true, avatar: true } } },
          orderBy: { createdAt: 'desc' },
          take: 10
        })
      ]);
    }

    const [followerRows, productCommentRows] = await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT f."id" AS id, f."createdAt" AS createdAt, u."id" AS userId, u."name" AS name,
                u."businessName" AS businessName, u."avatar" AS avatar, u."location" AS location
           FROM "SellerFollow" f JOIN "User" u ON u."id" = f."followerId"
          WHERE f."sellerId" = ?
          ORDER BY f."createdAt" DESC
          LIMIT 10`,
        userId
      ),
      prisma.$queryRawUnsafe(
        `SELECT c."id" AS id, c."text" AS text, c."createdAt" AS createdAt,
                u."id" AS userId, u."name" AS name, u."businessName" AS businessName, u."avatar" AS avatar,
                p."id" AS productId, p."name" AS productName
           FROM "ProductComment" c
           JOIN "Product" p ON p."id" = c."productId"
           JOIN "User" u ON u."id" = c."userId"
          WHERE p."userId" = ?
          ORDER BY c."createdAt" DESC
          LIMIT 10`,
        userId
      )
    ]);

    const stats = metrics.stats;
    const series = metrics.series;

    const postTitle = {};
    posts.forEach((post) => { postTitle[post.id] = post.title || 'post'; });

    const activity = [];

    for (const like of likes) {
      const actor = like.user || {};
      activity.push({
        id: `like-${like.id}`,
        type: 'like',
        category: activityCategory('like'),
        title: `${actor.businessName || actor.name || 'Umukiriya'} yakunze post yawe`,
        message: postTitle[like.postId] || '',
        at: like.createdAt,
        link: '/dashboard#feed',
        actor: { id: actor.id, name: actor.name, businessName: actor.businessName, avatar: actor.avatar },
        entity: { postId: like.postId }
      });
    }

    for (const comment of comments) {
      const actor = comment.user || {};
      activity.push({
        id: `comment-${comment.id}`,
        type: 'comment',
        category: activityCategory('comment'),
        title: `${actor.businessName || actor.name || 'Umukiriya'} yavuze kuri post yawe`,
        message: `"${postTitle[comment.postId] || ''}": ${comment.text}`,
        at: comment.createdAt,
        link: '/dashboard#feed',
        actor: { id: actor.id, name: actor.name, businessName: actor.businessName, avatar: actor.avatar },
        entity: { postId: comment.postId, commentId: comment.id }
      });
    }

    for (const repost of reposts) {
      const actor = repost.user || {};
      activity.push({
        id: `repost-${repost.id}`,
        type: 'repost',
        category: activityCategory('repost'),
        title: `${actor.businessName || actor.name || 'Umukiriya'} yasangije post yawe`,
        message: postTitle[repost.postId] || '',
        at: repost.createdAt,
        link: '/dashboard#feed',
        actor: { id: actor.id, name: actor.name, businessName: actor.businessName, avatar: actor.avatar },
        entity: { postId: repost.postId, repostId: repost.id }
      });
    }

    for (const order of orders) {
      const actor = order.client || {};
      activity.push({
        id: `order-${order.id}`,
        type: 'order',
        category: activityCategory('order'),
        title: `${actor.businessName || actor.name || 'Umukiriya'} yatanze order`,
        message: order.product ? order.product.name : 'Igicuruzwa',
        at: order.createdAt,
        link: '/dashboard#orders',
        actor: { id: actor.id, name: actor.name, businessName: actor.businessName, avatar: actor.avatar },
        entity: { orderId: order.id, productId: order.productId },
        status: order.status
      });
    }

    for (const row of followerRows) {
      activity.push({
        id: `follow-${row.id}`,
        type: 'follow',
        category: activityCategory('follow'),
        title: `${row.businessName || row.name || 'Umukiriya'} ubu agukurikira`,
        message: row.location || '',
        at: row.createdAt,
        link: '/dashboard#feed',
        actor: { id: row.userId, name: row.name, businessName: row.businessName, avatar: row.avatar },
        entity: { followerId: row.userId }
      });
    }

    for (const row of productCommentRows) {
      activity.push({
        id: `pcomment-${row.id}`,
        type: 'product_comment',
        category: activityCategory('product_comment'),
        title: `${row.businessName || row.name || 'Umukiriya'} yavuze kuri "${row.productName}"`,
        message: row.text,
        at: row.createdAt,
        link: '/dashboard#products',
        actor: { id: row.userId, name: row.name, businessName: row.businessName, avatar: row.avatar },
        entity: { productId: row.productId, commentId: row.id }
      });
    }

    for (const request of friendRequests) {
      const actor = request.sender || {};
      activity.push({
        id: `friend-${request.id}`,
        type: 'friend_request',
        category: activityCategory('friend_request'),
        title: `${actor.businessName || actor.name || 'Umukiriya'} yasabye ubuhamya`,
        message: 'Emeza cyangwa wange ubuhamya.',
        at: request.createdAt,
        link: '/dashboard#friends',
        actor: { id: actor.id, name: actor.name, businessName: actor.businessName, avatar: actor.avatar },
        entity: { friendRequestId: request.id }
      });
    }

    activity.sort((a, b) => new Date(b.at) - new Date(a.at));

    const counts = { all: activity.length, sales: 0, engagement: 0, followers: 0, requests: 0 };
    activity.forEach((item) => {
      if (counts[item.category] !== undefined) counts[item.category] += 1;
    });

    res.json({
      success: true,
      stats,
      counts,
      series,
      activity: activity.slice(0, 20),
      serverTime: new Date().toISOString()
    });
  } catch (error) {
    console.error('Dashboard feed error:', error);
    res.status(500).json({ error: 'Failed to load activity feed' });
  }
});

// GET /api/dashboard/realtime - Lightweight counters + 7-day series.
// Used by the dashboard as a polling fallback and to reconcile optimistic
// socket updates with the database.
router.get('/realtime', async (req, res) => {
  try {
    const { stats, series } = await getLiveMetrics(req.userId);
    res.json({ success: true, stats, series, serverTime: new Date().toISOString() });
  } catch (error) {
    console.error('Dashboard realtime error:', error);
    res.status(500).json({ error: 'Failed to load live metrics' });
  }
});

module.exports = router;
