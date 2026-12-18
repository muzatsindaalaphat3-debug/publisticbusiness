// ============================================
// ANALYTICS ROUTES - truthful metrics only
// ============================================
// What is REAL here:
//   - posts, scheduled posts, drafts, products, orders (database)
//   - in-app likes, comments and reposts (PostLike / PostComment / PostRepost)
//   - connected social accounts (SocialAccount)
// What is NOT invented:
//   - follower counts, reach and platform engagement. Those require the Meta /
//     TikTok APIs and a connected account. Until that data is actually
//     fetched, the API returns null plus an explicit note, never a fake number.
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');

const prisma = require('../prisma');

router.use(authMiddleware, sellerMiddleware);

const PLATFORM_ORDER = ['facebook', 'instagram', 'tiktok', 'youtube', 'whatsapp'];

function dayKey(date) {
  return new Date(date).toISOString().slice(0, 10);
}

function inc(map, key, by = 1) {
  map[key] = (map[key] || 0) + by;
}

async function buildAnalytics(userId) {
  const [user, posts, socialAccounts, productCount, orderCount] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, businessName: true, name: true, location: true, createdAt: true }
    }),
    prisma.post.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, title: true, status: true, platforms: true,
        createdAt: true, postedAt: true, imageUrl: true, videoUrl: true
      }
    }),
    prisma.socialAccount.findMany({ where: { userId } }),
    prisma.product.count({ where: { userId } }),
    prisma.order.count({ where: { sellerId: userId } })
  ]);

  if (!user) {
    const err = new Error('User not found');
    err.status = 404;
    throw err;
  }

  const connected = socialAccounts.filter((account) => account.isConnected);
  const postedPosts = posts.filter((post) => post.status === 'posted');
  const postIds = postedPosts.map((post) => post.id);

  let likes = [];
  let comments = [];
  let reposts = [];
  if (postIds.length > 0) {
    [likes, comments, reposts] = await Promise.all([
      prisma.postLike.findMany({ where: { postId: { in: postIds } }, select: { postId: true, createdAt: true } }),
      prisma.postComment.findMany({ where: { postId: { in: postIds } }, select: { postId: true, createdAt: true } }),
      prisma.postRepost.findMany({ where: { postId: { in: postIds } }, select: { postId: true, createdAt: true } })
    ]);
  }

  const perDayLikes = {};
  const perDayComments = {};
  const perDayShares = {};
  const perPostLikes = {};
  const perPostComments = {};
  const perPostShares = {};

  for (const like of likes) {
    inc(perDayLikes, dayKey(like.createdAt));
    inc(perPostLikes, like.postId);
  }
  for (const comment of comments) {
    inc(perDayComments, dayKey(comment.createdAt));
    inc(perPostComments, comment.postId);
  }
  for (const repost of reposts) {
    inc(perDayShares, dayKey(repost.createdAt));
    inc(perPostShares, repost.postId);
  }

  // 14-day series: only real counts. Reach/followers stay null.
  const series = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let totalLikes = 0;
  let totalComments = 0;
  let totalShares = 0;

  for (let i = 13; i >= 0; i--) {
    const day = new Date(today);
    day.setDate(day.getDate() - i);
    const key = dayKey(day);
    const dayPosts = posts.filter((post) => dayKey(post.postedAt || post.createdAt) === key);
    const dayLikes = perDayLikes[key] || 0;
    const dayComments = perDayComments[key] || 0;
    const dayShares = perDayShares[key] || 0;

    totalLikes += dayLikes;
    totalComments += dayComments;
    totalShares += dayShares;

    series.push({
      date: key,
      label: day.toLocaleDateString('en', { month: 'short', day: 'numeric' }),
      posts: dayPosts.length,
      followers: null,
      reach: null,
      likes: dayLikes,
      comments: dayComments,
      shares: dayShares
    });
  }

  // Best posting time from real postedAt timestamps only.
  const hourMap = {};
  for (const post of postedPosts) {
    if (post.postedAt) {
      inc(hourMap, new Date(post.postedAt).getHours());
    }
  }
  const bestHourEntry = Object.entries(hourMap).sort((a, b) => b[1] - a[1])[0];
  let bestHour = null;
  let bestTime = null;
  if (bestHourEntry) {
    const hour = Number(bestHourEntry[0]);
    const slot = hour < 9 ? 'Morning (6-9am)'
      : hour < 14 ? 'Lunch (12-2pm)'
        : hour < 20 ? 'Evening (5-8pm)'
          : 'Night (8-11pm)';
    bestHour = { hour, slot, posts: bestHourEntry[1] };
    bestTime = slot;
  }

  // Per-platform: real connected state, real post counts and real in-app
  // engagement attributed to posts that targeted that platform.
  const platformSplit = PLATFORM_ORDER.map((platform) => {
    const account = connected.find((item) => item.platform === platform);
    const platformPosts = postedPosts.filter((post) =>
      Array.isArray(post.platforms) && post.platforms.includes(platform)
    );
    const platformPostIds = new Set(platformPosts.map((post) => post.id));

    let platformLikes = 0;
    let platformComments = 0;
    let platformShares = 0;
    for (const [postId, count] of Object.entries(perPostLikes)) {
      if (platformPostIds.has(postId)) platformLikes += count;
    }
    for (const [postId, count] of Object.entries(perPostComments)) {
      if (platformPostIds.has(postId)) platformComments += count;
    }
    for (const [postId, count] of Object.entries(perPostShares)) {
      if (platformPostIds.has(postId)) platformShares += count;
    }

    return {
      platform,
      connected: Boolean(account),
      accountName: account?.accountName || null,
      posts: platformPosts.length,
      likes: platformLikes,
      comments: platformComments,
      shares: platformShares,
      inAppEngagement: platformLikes + platformComments + platformShares,
      followers: null,
      reach: null,
      engagement: null,
      metricsAvailable: false
    };
  });

  const topPosts = postedPosts
    .slice()
    .sort((a, b) => new Date(b.postedAt || b.createdAt) - new Date(a.postedAt || a.createdAt))
    .slice(0, 8)
    .map((post) => {
      const postLikes = perPostLikes[post.id] || 0;
      const postComments = perPostComments[post.id] || 0;
      const postShares = perPostShares[post.id] || 0;
      return {
        id: post.id,
        title: post.title,
        platforms: Array.isArray(post.platforms) ? post.platforms : [],
        postedAt: post.postedAt || post.createdAt,
        imageUrl: post.imageUrl || null,
        videoUrl: post.videoUrl || null,
        reach: null,
        likes: postLikes,
        comments: postComments,
        shares: postShares,
        inAppEngagement: postLikes + postComments + postShares,
        engagement: null
      };
    });

  const inAppEngagement = totalLikes + totalComments + totalShares;

  // ---- Real narrative insights (all derived from the numbers above) ----
  const recent = series.slice(7);
  const previous = series.slice(0, 7);
  const recentEngagement = recent.reduce((sum, day) => sum + day.likes + day.comments + day.shares, 0);
  const previousEngagement = previous.reduce((sum, day) => sum + day.likes + day.comments + day.shares, 0);
  const trendPct = previousEngagement > 0
    ? Math.round(((recentEngagement - previousEngagement) / previousEngagement) * 100)
    : (recentEngagement > 0 ? 100 : 0);

  const bestPost = postedPosts
    .map((post) => ({
      post,
      engagement: (perPostLikes[post.id] || 0) + (perPostComments[post.id] || 0) + (perPostShares[post.id] || 0)
    }))
    .filter((entry) => entry.engagement > 0)
    .sort((a, b) => b.engagement - a.engagement)[0] || null;

  const lastPublished = postedPosts
    .map((post) => new Date(post.postedAt || post.createdAt))
    .filter((date) => !isNaN(date.getTime()))
    .sort((a, b) => b - a)[0] || null;
  const daysSinceLastPost = lastPublished
    ? Math.floor((Date.now() - lastPublished.getTime()) / (24 * 60 * 60 * 1000))
    : null;

  const scheduledPending = posts.filter((post) => post.status === 'scheduled').length;
  const draftCount = posts.filter((post) => post.status === 'draft').length;
  const failedCount = posts.filter((post) => post.status === 'failed').length;

  const insights = [];

  if (recentEngagement > 0 && previousEngagement > 0) {
    insights.push({
      level: trendPct >= 0 ? 'positive' : 'warning',
      title: trendPct >= 0 ? `Engagement yazamutse ${trendPct}%` : `Engagement yagabanutse ${Math.abs(trendPct)}%`,
      detail: `Ibyakozwe ku bibaho (likes, comments, shares) mu minsi 7 ishize: ${recentEngagement}. Mu minsi 7 ibanza: ${previousEngagement}.`,
      actionLabel: 'Reba imbonezamubano',
      actionSection: 'feed'
    });
  } else if (recentEngagement > 0) {
    insights.push({
      level: 'positive',
      title: 'Ubu watangiye kubona engagement',
      detail: `Mu minsi 7 ishize hakozwe ibikorwa ${recentEngagement} kuri posts zawe. Komeza ushyiraho ibintu buri munsi.`,
      actionLabel: 'Kora post nshya',
      actionSection: 'create'
    });
  } else {
    insights.push({
      level: 'action',
      title: 'Nta engagement iraboneka ku mibaho',
      detail: 'Nta like, comment cyangwa share byakozwe kuri posts zawe. Tanga post ishobora gutuma abantu bagira icyo bavuga.',
      actionLabel: 'Tangira post',
      actionSection: 'create'
    });
  }

  if (bestPost) {
    insights.push({
      level: 'positive',
      title: 'Post yawe ikora neza kurusha izindi',
      detail: `"${bestPost.post.title || 'Untitled'}" yakoze ibikorwa ${bestPost.engagement}. Koresha iyi ngero mu posts zikurikira.`,
      actionLabel: 'Reba analytics',
      actionSection: 'analytics'
    });
  }

  if (postedPosts.length === 0) {
    insights.push({
      level: 'action',
      title: 'Nta post yarashyizwe ahagaragara',
      detail: 'Kora post ya mbere cyangwa ushyireho post izahita isohoka. Analytics zizatangira kubara ibikorwa nyuma yaho.',
      actionLabel: 'Kora post',
      actionSection: 'create'
    });
  } else if (daysSinceLastPost !== null && daysSinceLastPost >= 7) {
    insights.push({
      level: 'warning',
      title: `Iminsi ${daysSinceLastPost} utashyize post`,
      detail: 'Abakiriya bakunda kureba ibintu bishya. Shyiraho post cyangwa ugenzure gahunda yawe yo kohereza.',
      actionLabel: 'Genzura gahunda',
      actionSection: 'schedule'
    });
  } else if (scheduledPending > 0) {
    insights.push({
      level: 'info',
      title: `${scheduledPending} post zitegereje koherezwa`,
      detail: 'Gahunda yawe irakora. Reba niba ibihe wahisemo bihuye nigihe abakiriya bawe bakoresha internet.',
      actionLabel: 'Reba schedule',
      actionSection: 'schedule'
    });
  }

  if (connected.length === 0) {
    insights.push({
      level: 'action',
      title: 'Nta konti yimikorere ihujwe',
      detail: 'Huza Facebook, Instagram cyangwa TikTok kugira ngo ubone reach n’abakurikira nyabo. Nta mibare ya platform tuvumbura tutabifitiye uruhushya.',
      actionLabel: 'Huza konti',
      actionSection: 'accounts'
    });
  } else {
    insights.push({
      level: 'positive',
      title: `Konti ${connected.length} zihujwe`,
      detail: `Uhujwe na ${connected.map((account) => account.platform).join(', ')}. Ibi bituma post zisohoka aho abakiriya bawe bari.`,
      actionLabel: 'Reba konti',
      actionSection: 'accounts'
    });
  }

  if (productCount === 0) {
    insights.push({
      level: 'action',
      title: 'Nta gicuruzwa kiri muri boutique',
      detail: 'Ongeraho ibicuruzwa kugira ngo abakiriya babishobore kubona, gukanda like no kugura kuri marketplace.',
      actionLabel: 'Ongeraho igicuruzwa',
      actionSection: 'products'
    });
  } else if (orderCount === 0) {
    insights.push({
      level: 'action',
      title: 'Ibicuruzwa birahari ariko nta order',
      detail: `Ufite ibicuruzwa ${productCount} ariko nta order yaje. Sangiza ibicuruzwa kuri feed kandi usabe abakiriya kuva kuri marketplace.`,
      actionLabel: 'Reba ibicuruzwa',
      actionSection: 'products'
    });
  } else {
    insights.push({
      level: 'positive',
      title: `Orders ${orderCount} zatewe n’ibicuruzwa`,
      detail: 'Abakiriya basabye cyangwa baguze ibicuruzwa byawe. Subiza vuba kugira ngo utazabura amahirwe.',
      actionLabel: 'Reba orders',
      actionSection: 'orders'
    });
  }

  if (draftCount > 0) {
    insights.push({
      level: 'info',
      title: `${draftCount} draft zitegereje`,
      detail: 'Ufite posts zanditse zitarahera. Kora review kandi ushyireho kohereza.',
      actionLabel: 'Reba drafts',
      actionSection: 'schedule'
    });
  }

  if (failedCount > 0) {
    insights.push({
      level: 'warning',
      title: `${failedCount} post zanze koherezwa`,
      detail: 'Reba impamvu zohereza zanze (konta cyangwa internet) hanyuma ugerageze ukundi.',
      actionLabel: 'Reba schedule',
      actionSection: 'schedule'
    });
  }

  if (bestTime) {
    insights.push({
      level: 'info',
      title: `Ibihe byinshi utangiraho: ${bestTime}`,
      detail: `Posts zawe zisohoka cyane muri ${bestTime}. Gerageza gukomeza aha ihe kugira ngo ugere ku bakiriya benshi.`,
      actionLabel: 'Kora post',
      actionSection: 'create'
    });
  }

  let healthScore = 30;
  if (postedPosts.length > 0) healthScore += 15;
  if (inAppEngagement > 0) healthScore += 15;
  if (connected.length > 0) healthScore += 15;
  if (productCount > 0) healthScore += 10;
  if (orderCount > 0) healthScore += 10;
  if (scheduledPending > 0 || draftCount > 0) healthScore += 5;
  healthScore = Math.max(0, Math.min(100, healthScore));

  const healthLabel = healthScore >= 80 ? 'Strong'
    : healthScore >= 55 ? 'Building'
      : 'Needs focus';

  return {
    profile: {
      businessName: user.businessName || user.name,
      location: user.location || null,
      memberSince: user.createdAt,
      connectedAccounts: connected.map((account) => ({
        platform: account.platform,
        accountName: account.accountName
      }))
    },
    summary: {
      followers: null,
      followersGrowth: null,
      totalReach: null,
      likes: totalLikes,
      comments: totalComments,
      shares: totalShares,
      inAppEngagement,
      engagementRate: null,
      totalPosts: posts.length,
      publishedPosts: postedPosts.length,
      scheduledPending,
      drafts: draftCount,
      failed: failedCount,
      products: productCount,
      orders: orderCount,
      connectedPlatforms: connected.length
    },
    health: { score: healthScore, label: healthLabel },
    trend: { recent: recentEngagement, previous: previousEngagement, changePct: trendPct },
    insights,
    series,
    platformSplit,
    bestTime,
    bestHour,
    topPosts,
    metricsAvailable: false,
    note: 'Follower, reach and platform engagement numbers require a connected Meta or TikTok account with insights access. They are shown as unavailable instead of being estimated. Likes, comments and shares below are real in-app actions.',
    generatedAt: new Date().toISOString()
  };
}

// GET /api/analytics/overview
router.get('/overview', async (req, res) => {
  try {
    const analytics = await buildAnalytics(req.userId);
    res.json({ success: true, analytics });
  } catch (error) {
    if (error.status === 404) return res.status(404).json({ error: error.message });
    console.error('Analytics error:', error);
    res.status(500).json({ error: 'Failed to fetch analytics' });
  }
});

module.exports = router;
