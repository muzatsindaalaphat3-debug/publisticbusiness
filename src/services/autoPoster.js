// ============================================
// AUTO POSTER - Scheduled auto-publish engine
// Checks every minute for posts whose scheduledAt has arrived, publishes them
// through socialPublisher, retries transient failures with backoff, and
// notifies the merchant. A fee is only charged after a real publish.
// ============================================
const cron = require('node-cron');
const { publishToPlatform, isPublished, resultPostId } = require('./socialPublisher');
const { getPublicBaseUrl } = require('../utils/publicUrl');
const { decryptToken } = require('../utils/tokens');
const { getUserPlan } = require('./plans');

const prisma = require('../prisma');

const PUBLISH_FEE = 50;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_MS = 5 * 60 * 1000;
let cronRunning = false;

async function notify(userId, title, message, type, link) {
  try {
    await prisma.notification.create({ data: { userId, title, message, type, link } });
  } catch (error) {
    console.error('[AutoPost] notification failed:', error.message);
  }
}

async function processDuePosts() {
  if (cronRunning) return;
  cronRunning = true;

  try {
    const now = new Date();

    const due = await prisma.post.findMany({
      where: {
        status: 'scheduled',
        scheduledAt: { lte: now },
        OR: [
          { nextRetryAt: null },
          { nextRetryAt: { lte: now } }
        ]
      },
      include: {
        user: {
          select: {
            id: true,
            phone: true,
            role: true,
            walletBalance: true,
            subscriptionExpiry: true,
            freeTrialExpiry: true
          }
        }
      },
      take: 50
    });

    if (due.length === 0) return;

    for (const post of due) {
      const user = post.user;
      try {
        const platforms = Array.isArray(post.platforms) ? post.platforms.filter(Boolean) : [];
        if (platforms.length === 0) {
          await prisma.post.update({
            where: { id: post.id },
            data: { status: 'failed', lastError: 'No platform selected', nextRetryAt: null }
          });
          await notify(user.id, 'Scheduled post failed', `"${post.title}" has no platform selected.`, 'system', '/dashboard#posts');
          continue;
        }

        const inFreeTrial = Boolean(user.freeTrialExpiry && new Date(user.freeTrialExpiry) > now);
        const legacyActive = Boolean(user.subscriptionExpiry && new Date(user.subscriptionExpiry) > now);
        const { plan } = await getUserPlan(user.id);
        const hasPaidPlan = plan.code !== 'FREE' || legacyActive;
        const shouldCharge = user.role !== 'ADMIN' && !inFreeTrial && !hasPaidPlan;

        if (shouldCharge && user.walletBalance < PUBLISH_FEE) {
          await prisma.post.update({
            where: { id: post.id },
            data: {
              status: 'failed',
              lastError: `Insufficient balance (needs ${PUBLISH_FEE} RWF)`,
              nextRetryAt: null
            }
          });
          await notify(
            user.id,
            'Scheduled post failed',
            `"${post.title}" was not published because the wallet balance is below ${PUBLISH_FEE} RWF.`,
            'system',
            '/dashboard#wallet'
          );
          continue;
        }

        const contactLine = user.phone ? `\n\nKanda / Call: ${user.phone}` : '';
        const fullCaption = (post.caption || '') + contactLine;
        const publicBaseUrl = getPublicBaseUrl();

        const accounts = await prisma.socialAccount.findMany({
          where: { userId: user.id, isConnected: true },
          select: { platform: true, accountId: true, accessToken: true }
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
            openId: account?.accountId || undefined
          });
        }

        const successfulPlatforms = platforms.filter((platform) => isPublished(results[platform]));
        const anySuccess = successfulPlatforms.length > 0;
        const failures = platforms
          .filter((platform) => !isPublished(results[platform]))
          .map((platform) => `${platform}: ${results[platform]?.error || results[platform]?.status || 'not published'}`);
        const lastError = failures.join('; ').slice(0, 1000) || null;
        const attempts = Number(post.publishAttempts || 0) + 1;

        // Charge only after at least one platform confirms a real post.
        if (shouldCharge && anySuccess) {
          try {
            await prisma.$transaction(async (tx) => {
              const debited = await tx.user.updateMany({
                where: { id: user.id, walletBalance: { gte: PUBLISH_FEE } },
                data: { walletBalance: { decrement: PUBLISH_FEE } }
              });
              if (debited.count === 0) return;

              await tx.transaction.create({
                data: {
                  userId: user.id,
                  amount: PUBLISH_FEE,
                  type: 'deduction',
                  description: `Auto-published post: ${post.title}`,
                  status: 'completed',
                  provider: 'system'
                }
              });
            });
          } catch (chargeError) {
            console.error(`[AutoPost] Fee charge failed for post ${post.id}:`, chargeError.message);
          }
        }

        if (anySuccess) {
          await prisma.post.update({
            where: { id: post.id },
            data: {
              status: 'posted',
              postedAt: new Date(),
              publishAttempts: attempts,
              lastError,
              nextRetryAt: null,
              facebookPostId: resultPostId(results.facebook) || post.facebookPostId,
              instagramPostId: resultPostId(results.instagram) || post.instagramPostId,
               tiktokPostId: resultPostId(results.tiktok) || post.tiktokPostId,
              youtubePostId: resultPostId(results.youtube) || post.youtubePostId
            }
          });
          await notify(
            user.id,
            'Scheduled post published',
            `"${post.title}" was published to ${successfulPlatforms.join(', ')}.`,
            'system',
            '/dashboard#posts'
          );
          console.log(`[AutoPost] Published scheduled post ${post.id}: ${post.title}`);
        } else if (attempts < MAX_ATTEMPTS) {
          const nextRetryAt = new Date(Date.now() + RETRY_BASE_MS * Math.pow(2, attempts - 1));
          await prisma.post.update({
            where: { id: post.id },
            data: {
              status: 'scheduled',
              publishAttempts: attempts,
              lastError,
              nextRetryAt
            }
          });
          console.warn(`[AutoPost] Retry ${attempts}/${MAX_ATTEMPTS} for post ${post.id} at ${nextRetryAt.toISOString()}`);
        } else {
          await prisma.post.update({
            where: { id: post.id },
            data: {
              status: 'failed',
              publishAttempts: attempts,
              lastError,
              nextRetryAt: null
            }
          });
          await notify(
            user.id,
            'Scheduled post failed',
            `"${post.title}" failed after ${attempts} attempts. ${lastError || ''}`.slice(0, 500),
            'system',
            '/dashboard#posts'
          );
          console.warn(`[AutoPost] Failed permanently after ${attempts} attempts: ${post.id}`);
        }
      } catch (error) {
        console.error(`[AutoPost] Failed post ${post.id}:`, error.message);
        const attempts = Number(post.publishAttempts || 0) + 1;
        const nextRetryAt = attempts < MAX_ATTEMPTS
          ? new Date(Date.now() + RETRY_BASE_MS * Math.pow(2, attempts - 1))
          : null;
        await prisma.post.update({
          where: { id: post.id },
          data: {
            status: nextRetryAt ? 'scheduled' : 'failed',
            publishAttempts: attempts,
            lastError: String(error.message || 'Unknown error').slice(0, 1000),
            nextRetryAt
          }
        }).catch(() => {});
      }
    }
  } finally {
    cronRunning = false;
  }
}

// Run every minute
function startAutoPoster() {
  cron.schedule('*/1 * * * *', () => {
    processDuePosts().catch((err) => {
      console.error('[AutoPost] cron error:', err.message);
    });
  }, { name: 'auto-poster' });
  console.log('[AUTOPOST] Scheduled auto-poster running (checks every minute)');
}

module.exports = { startAutoPoster, processDuePosts };
