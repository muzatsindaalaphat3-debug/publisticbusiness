const express = require('express');
const jwt = require('jsonwebtoken');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const prisma = require('../prisma');
const { callAI, getAIConfig } = require('../services/ai');

const LANG_NAMES = { rw: 'Kinyarwanda', en: 'English', fr: 'French' };

router.use(authMiddleware);

// GET /api/onboarding - Show onboarding page
router.get('/', async (req, res) => {
  try {
    const userId = req.userId;
    const aiConfig = getAIConfig();

    // Check user's current status
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        isPaused: true,
        subscriptionTier: true,
        subscribedAt: true,
        continuousActiveDays: true,
        storeSlug: true
      }
    });

    // Check connected social accounts
    const socialAccounts = await prisma.socialAccount.findMany({
      where: { userId, isConnected: true },
      select: { platform: true, accountName: true, profileUrl: true }
    });

    // Check if store is set up
    const hasStore = !!user?.storeSlug;

    // Check if products are added
    const productCount = await prisma.product.count({
      where: { userId, isAvailable: true }
    });

    // Generate AI onboarding plan
    let onboardingPlan = null;
    if (aiConfig.configured) {
      const aiPlan = await callAI([
        { role: 'system', content: 'You are a business mentor for Rwandan small merchants. Create a practical 30-day onboarding plan. Be specific, realistic, and step-by-step. Do not promise guaranteed results or sales. Use Kinyarwanda forms properly when language is Kinyarwanda.' },
        { role: 'user', content: `Create a 30-day onboarding plan for a new Rwandan merchant who just registered on Publistic Business. The merchant wants to start selling products on social media. Provide daily tasks, AI-generated post ideas, and milestones. Output as JSON with days array containing: date, task, aiPostIdea, hashtags. Keep it practical and achievable in Rwanda.` }
      ], { temperature: 0.5, maxTokens: 1500 });

      if (aiPlan && aiPlan.ok && aiPlan.content) {
        try {
          onboardingPlan = JSON.parse(aiPlan.content);
        } catch (e) {
          onboardingPlan = generateFallbackPlan();
        }
      } else {
        onboardingPlan = generateFallbackPlan();
      }
    } else {
      onboardingPlan = generateFallbackPlan();
    }

    res.render('onboarding', {
      title: 'First Month Onboarding - Publistic Business',
      user,
      aiConfigured: aiConfig.configured,
      aiProvider: aiConfig.provider,
      languages: LANG_NAMES,
      onboardingPlan,
      hasStore,
      productCount,
      socialAccounts
    });
  } catch (error) {
    console.error('[ONBOARDING] Failed to load onboarding:', error);
    res.status(500).json({ error: 'Failed to load onboarding' });
  }
});

// Helper: generate fallback onboarding plan
function generateFallbackPlan() {
  const today = new Date();
  const plan = [];
  for (let i = 0; i < 30; i++) {
    const date = new Date(today);
    date.setDate(date.getDate() + i);
    const dayNum = i + 1;
    plan.push({
      day: dayNum,
      date: date.toISOString().slice(0, 10),
      task: getFallbackTask(dayNum),
      aiPostIdea: getFallbackPostIdea(dayNum),
      hashtags: ['#PublisticBusiness', '#Rwanda', '#SmallBusiness']
    });
  }
  return plan;
}

function getFallbackTask(dayNum) {
  const tasks = [
    'Register account and complete profile',
    'Add your first product with photo and price',
    'Set up payment method (Paypack/Mobile Money)',
    'Connect a social media account (Facebook/Instagram)',
    'Create your first product post with AI caption',
    'Share your store link with friends and family',
    'Review your first order or customer message',
    'Set up your product pricing and inventory',
    'Post your second product with different caption',
    'Check your analytics and engagement',
    'Respond to customer inquiries',
    'Add a second product to your store',
    'Schedule a post for later in the week',
    'Update your product description or price',
    'Post a behind-the-scenes photo',
    'Thank your first customers',
    'Review your weekly performance',
    'Add a third product to expand your store',
    'Create a promotional offer for the weekend',
    'Post a customer testimonial or feedback',
    'Plan your content for next week',
    'Engage with other merchants\' products',
    'Set up automated post scheduling',
    'Review and adjust your pricing',
    'Prepare your next product launch',
    'Celebrate 30 days on the platform!',
    'Plan your next 30-day growth phase'
  ];
  return tasks[dayNum - 1] || 'Continue growing your business';
}

function getFallbackPostIdea(dayNum) {
  const ideas = [
    'Introduce your best product with a clear photo and description',
    'Share a behind-the-scenes look at your business',
    'Offer a special discount for new customers',
    'Post a customer testimonial or review',
    'Show how your product is made or used',
    'Run a simple contest or giveaway',
    'Post a weekly special or promotion',
    'Share industry tips and insights',
    'Highlight a customer question and your answer',
    'Post a product comparison or feature highlight',
    'Share a holiday or event-related offer',
    'Post a product demo or unboxing',
    'Feature a complementary product or bundle',
    'Thank your followers and ask for feedback',
    'Post a seasonal or event-related promotion',
    'Share a customer success story',
    'Post a product care or usage guide',
    'Run a limited-time flash sale',
    'Feature your top-rated product',
    'Share a day in the life of your business',
    'Post a thank-you message to your supporters',
    'Plan your next month\'s content calendar',
    'Review your month analytics and set new goals',
    'Introduce a new product or service',
    'Celebrate your platform anniversary!',
    'Set your sights on the next 30 days'
  ];
  return ideas[dayNum - 1] || 'Continue growing your business';
}

module.exports = router;
