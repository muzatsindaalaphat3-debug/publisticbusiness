// ============================================
// SUBSCRIPTION PLANS & QUOTAS
// Prices/quota defaults live here so the app still
// works before an admin edits them in the database.
// ============================================

const prisma = require('../prisma');

const PLAN_CODES = ['FREE', 'DAILY', 'STARTER', 'GROWTH', 'PRO', 'BUSINESS'];

// `null` limit means "effectively unlimited" for a small business.
// Prices are suggestions; the administrator can edit them in the database
// without a redeploy (see /api/admin/plans).
const DEFAULT_PLANS = [
  {
    code: 'FREE',
    name: 'Free',
    description: 'Start selling and test the tools with no card required.',
    priceRwf: 0,
    intervalDays: 30,
    sortOrder: 0,
    features: [
      '5 products',
      '10 AI generations / month',
      '5 scheduled posts / month',
      '1 social account',
      'Public mini-store'
    ],
    quotas: { aiRequests: 10, products: 5, scheduledPosts: 5, socialAccounts: 1 }
  },
  {
    code: 'DAILY',
    name: 'Daily',
    description: 'Flexible daily access paid through Paypack mobile money.',
    priceRwf: 0,
    intervalDays: 1,
    isActive: false,
    sortOrder: 1,
    features: [
      'Pay only for the days you need',
      'Instant activation after Paypack confirmation',
      'Same selling tools while active',
      'Automatic pause when days run out'
    ],
    quotas: { aiRequests: 10, products: 5, scheduledPosts: 5, socialAccounts: 1 }
  },
  {
    code: 'STARTER',
    name: 'Starter',
    description: 'For new merchants who post every week.',
    priceRwf: 3000,
    intervalDays: 30,
    sortOrder: 1,
    features: [
      '50 products',
      '100 AI generations / month',
      '50 scheduled posts / month',
      '2 social accounts',
      'Order tracking + invoices'
    ],
    quotas: { aiRequests: 100, products: 50, scheduledPosts: 50, socialAccounts: 2 }
  },
  {
    code: 'GROWTH',
    name: 'Growth',
    description: 'For shops growing a daily audience.',
    priceRwf: 5000,
    intervalDays: 30,
    sortOrder: 2,
    features: [
      '300 products',
      '500 AI generations / month',
      '200 scheduled posts / month',
      '4 social accounts',
      'Analytics dashboard',
      'Referral rewards'
    ],
    quotas: { aiRequests: 500, products: 300, scheduledPosts: 200, socialAccounts: 4 }
  },
  {
    code: 'PRO',
    name: 'Pro',
    description: 'For high-volume stores and teams.',
    priceRwf: 10000,
    intervalDays: 30,
    sortOrder: 3,
    features: [
      '1 000 products',
      '1 000 AI generations / month',
      '500 scheduled posts / month',
      '6 social accounts',
      'Priority support',
      'All analytics + exports'
    ],
    quotas: { aiRequests: 1000, products: 1000, scheduledPosts: 500, socialAccounts: 6 }
  },
  {
    code: 'BUSINESS',
    name: 'Business',
    description: 'For established brands and multi-page teams.',
    priceRwf: 20000,
    intervalDays: 30,
    sortOrder: 4,
    features: [
      '5 000 products',
      '5 000 AI generations / month',
      '2 000 scheduled posts / month',
      '10 social accounts',
      'Dedicated support',
      'Campaign + export tools'
    ],
    quotas: { aiRequests: 5000, products: 5000, scheduledPosts: 2000, socialAccounts: 10 }
  }
];

function normalizeQuotas(quotas) {
  const merged = { ...(DEFAULT_PLANS[0].quotas), ...(quotas || {}) };
  const result = {};
  for (const [key, value] of Object.entries(merged)) {
    result[key] = Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
  }
  return result;
}

function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch (error) {
    return fallback;
  }
}

function normalizePlan(plan) {
  if (!plan) return null;
  const features = parseJson(plan.features, []);
  const quotas = parseJson(plan.quotas, {});
  return {
    ...plan,
    priceRwf: Number(plan.priceRwf) || 0,
    features: Array.isArray(features) ? features.map(String) : [],
    quotas: normalizeQuotas(quotas)
  };
}

function defaultsFor(code) {
  return DEFAULT_PLANS.find((plan) => plan.code === code) || DEFAULT_PLANS[0];
}

/**
 * Insert any missing default plans. Existing rows (including admin edits) are
 * never overwritten.
 */
async function ensureDefaultPlans(db = prisma) {
  for (const plan of DEFAULT_PLANS) {
    await db.subscriptionPlan.upsert({
      where: { code: plan.code },
      update: {},
      create: {
        ...plan,
        features: JSON.stringify(plan.features || []),
        quotas: JSON.stringify(plan.quotas || {})
      }
    });
  }
}

async function listPlans({ activeOnly = true } = {}) {
  const where = activeOnly ? { isActive: true } : {};
  const plans = await prisma.subscriptionPlan.findMany({
    where,
    orderBy: [{ sortOrder: 'asc' }, { priceRwf: 'asc' }]
  });
  return plans.map(normalizePlan);
}

async function getPlan(code, db = prisma) {
  const normalized = String(code || '').toUpperCase();
  if (!PLAN_CODES.includes(normalized)) return normalizePlan(defaultsFor('FREE'));

  const plan = await db.subscriptionPlan.findUnique({ where: { code: normalized } });
  return normalizePlan(plan || defaultsFor('FREE'));
}

function startOfMonth() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

/**
 * Resolve a user's active plan. Expired subscriptions fall back to FREE, but
 * the record is left intact so the user can renew it.
 */
async function getUserPlan(userId) {
  const subscription = await prisma.subscription.findUnique({ where: { userId } });

  if (subscription && subscription.status === 'active' && subscription.endsAt) {
    if (new Date(subscription.endsAt) <= new Date()) {
      await prisma.subscription.update({
        where: { id: subscription.id },
        data: { status: 'expired' }
      });
      return { plan: await getPlan('FREE'), subscription: { ...subscription, status: 'expired' } };
    }
  }

  if (subscription && subscription.status === 'active') {
    return { plan: await getPlan(subscription.planCode), subscription };
  }

  return { plan: await getPlan('FREE'), subscription: subscription || null };
}

async function getUsageCounts(userId) {
  const monthStart = startOfMonth();
  const [aiRequests, products, scheduledPosts, socialAccounts] = await Promise.all([
    prisma.aiUsage.count({ where: { userId, createdAt: { gte: monthStart } } }),
    prisma.product.count({ where: { userId } }),
    prisma.post.count({
      where: {
        userId,
        status: 'scheduled',
        OR: [
          { scheduledAt: { gte: monthStart } },
          { scheduledAt: null, createdAt: { gte: monthStart } }
        ]
      }
    }),
    prisma.socialAccount.count({ where: { userId, isConnected: true } })
  ]);

  return { aiRequests, products, scheduledPosts, socialAccounts };
}

/**
 * Check a single quota key before creating a resource.
 * @returns {Promise<{allowed:boolean, used:number, limit:number|null, remaining:number|null, planCode:string}>}
 */
async function checkQuota(userId, key) {
  const { plan } = await getUserPlan(userId);
  const limit = plan.quotas[key];
  const usage = await getUsageCounts(userId);
  const used = usage[key] ?? 0;

  if (limit === null || limit === undefined) {
    return { allowed: true, used, limit: null, remaining: null, planCode: plan.code };
  }

  return {
    allowed: used < limit,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    planCode: plan.code
  };
}

async function getQuotaSnapshot(userId) {
  const { plan, subscription } = await getUserPlan(userId);
  const usage = await getUsageCounts(userId);

  const quotas = {};
  for (const key of Object.keys(plan.quotas)) {
    const limit = plan.quotas[key];
    quotas[key] = {
      used: usage[key] ?? 0,
      limit,
      remaining: limit === null ? null : Math.max(0, limit - (usage[key] ?? 0))
    };
  }

  return {
    plan: {
      code: plan.code,
      name: plan.name,
      priceRwf: plan.priceRwf,
      features: plan.features,
      intervalDays: plan.intervalDays
    },
    subscription,
    quotas
  };
}

async function recordAiUsage(userId, { feature, provider, model, success = true, tokens = null }) {
  try {
    await prisma.aiUsage.create({
      data: { userId, feature, provider, model, success, tokens }
    });
  } catch (err) {
    // Usage logging must never break generation.
    console.error('[AI] Failed to record usage:', err.message);
  }
}

module.exports = {
  PLAN_CODES,
  DEFAULT_PLANS,
  ensureDefaultPlans,
  listPlans,
  getPlan,
  getUserPlan,
  checkQuota,
  getQuotaSnapshot,
  getUsageCounts,
  recordAiUsage,
  normalizePlan
};
