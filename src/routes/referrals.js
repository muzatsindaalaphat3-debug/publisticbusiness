// ============================================
// REFERRAL ROUTES - merchant growth programme
// A reward is only paid after the referred merchant pays for a plan and the
// payment is verified (wallet or signed Paypack webhook).
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');
const { getPublicBaseUrl } = require('../utils/publicUrl');

const prisma = require('../prisma');

router.use(authMiddleware, sellerMiddleware);

// GET /api/referrals/me - code, share link and referral history
router.get('/me', async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, referralCode: true, businessName: true, name: true }
    });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const referrals = await prisma.referral.findMany({
      where: { referrerId: req.userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        referee: { select: { businessName: true, name: true, createdAt: true } }
      }
    });

    const stats = referrals.reduce((acc, item) => {
      acc.total += 1;
      if (item.status === 'pending') acc.pending += 1;
      else if (item.status === 'qualified') acc.qualified += 1;
      else if (item.status === 'rewarded') {
        acc.rewarded += 1;
        acc.earned += Number(item.rewardAmount || 0);
      }
      return acc;
    }, { total: 0, pending: 0, qualified: 0, rewarded: 0, earned: 0 });

    const base = getPublicBaseUrl(req);
    const registerUrl = `${base}/register?ref=${encodeURIComponent(user.referralCode || '')}`;

    res.json({
      success: true,
      referral: {
        code: user.referralCode,
        link: user.referralCode ? registerUrl : null,
        stats,
        referrals: referrals.map((item) => ({
          id: item.id,
          status: item.status,
          rewardAmount: item.rewardAmount,
          createdAt: item.createdAt,
          qualifiedAt: item.qualifiedAt,
          rewardedAt: item.rewardedAt,
          merchant: item.referee
            ? {
                businessName: item.referee.businessName || item.referee.name,
                joinedAt: item.referee.createdAt
              }
            : null
        }))
      }
    });
  } catch (error) {
    console.error('[REFERRALS] me failed:', error.message);
    res.status(500).json({ error: 'Failed to load referrals' });
  }
});

// POST /api/referrals/apply - attach a referral code to the current account
router.post('/apply', async (req, res) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ error: 'Referral code is required' });

    const me = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, referredById: true, referralCode: true, role: true }
    });
    if (!me) return res.status(404).json({ error: 'User not found' });
    if (me.role !== 'SELLER') return res.status(400).json({ error: 'Only merchant accounts can use referral codes' });
    if (me.referredById) return res.status(400).json({ error: 'A referral is already attached to this account' });
    if (me.referralCode === code) return res.status(400).json({ error: 'You cannot refer yourself' });

    const referrer = await prisma.user.findFirst({
      where: { referralCode: code, role: 'SELLER', deletedAt: null },
      select: { id: true }
    });
    if (!referrer) return res.status(404).json({ error: 'Referral code not found' });
    if (referrer.id === me.id) return res.status(400).json({ error: 'You cannot refer yourself' });

    const existing = await prisma.referral.findUnique({ where: { refereeId: me.id } });
    if (existing) return res.status(400).json({ error: 'A referral is already attached to this account' });

    await prisma.$transaction([
      prisma.user.update({ where: { id: me.id }, data: { referredById: referrer.id } }),
      prisma.referral.create({
        data: { referrerId: referrer.id, refereeId: me.id, code, status: 'pending' }
      })
    ]);

    res.json({ success: true, message: 'Referral code applied. The reward is credited after your first paid plan.' });
  } catch (error) {
    console.error('[REFERRALS] apply failed:', error.message);
    res.status(500).json({ error: 'Failed to apply referral code' });
  }
});

module.exports = router;
