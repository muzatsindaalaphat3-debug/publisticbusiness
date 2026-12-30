const express = require('express');
const jwt = require('jsonwebtoken');
const router = express.Router();
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');
const prisma = require('../prisma');
const { callAI, getAIConfig } = require('../services/ai');

const LANG_NAMES = { rw: 'Kinyarwanda', en: 'English', fr: 'French' };

router.use(authMiddleware, sellerMiddleware);

// GET /api/trending - Get trending products and AI recommendations
router.get('/', async (req, res) => {
  try {
    const userId = req.userId;

    // Get all available products with basic metrics
    const products = await prisma.product.findMany({
      where: { isAvailable: true },
      select: {
        id: true,
        name: true,
        description: true,
        price: true,
        currency: true,
        imageUrl: true,
        stock: true,
        createdAt: true,
        _count: {
          select: { likes: true, comments: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // Get AI config
    const aiConfig = getAIConfig();

    // Build trending data from available product metrics
    const trendingProducts = products
      .filter(product => product._count.likes > 0 || product._count.comments > 0)
      .sort((a, b) => {
        const aEngagement = (b._count.likes || 0) + (b._count.comments || 0);
        const bEngagement = (a._count.likes || 0) + (a._count.comments || 0);
        return bEngagement - aEngagement;
      })
      .slice(0, 10)
      .map(product => ({
        id: product.id,
        name: product.name,
        price: product.price ? `${product.price} ${product.currency || 'RWF'}` : 'Price not set',
        image: product.imageUrl || '/og-default.png',
        engagement: {
          likes: product._count.likes || 0,
          comments: product._count.comments || 0
        },
        daysSinceLaunch: product.createdAt 
          ? Math.floor((new Date() - new Date(product.createdAt)) / (1000 * 60 * 60 * 24)) 
          : null
      }));

    // If no products have engagement data, use recently created products
    const finalTrending = trendingProducts.length > 0 
      ? trendingProducts 
      : products
        .slice(0, 10)
        .map(product => ({
          id: product.id,
          name: product.name,
          price: product.price ? `${product.price} ${product.currency || 'RWF'}` : 'Price not set',
          image: product.imageUrl || '/og-default.png',
          engagement: {
            likes: product._count.likes || 0,
            comments: product._count.comments || 0
          },
          daysSinceLaunch: product.createdAt 
            ? Math.floor((new Date() - new Date(product.createdAt)) / (1000 * 60 * 60 * 24)) 
            : null
        }));

    // Generate AI recommendations if AI is configured
    let aiRecommendations = null;
    if (aiConfig.configured) {
      const topProducts = finalTrending.slice(0, 3);
      
      if (topProducts.length > 0) {
        const productNames = topProducts.map(p => p.name).join(', ');
        const productEngagement = topProducts.map(p => ({
          name: p.name,
          likes: p.engagement.likes,
          comments: p.engagement.comments
        }));

        const aiRecommend = await callAI([
          { role: 'system', content: 'You are a business analyst for Rwandan small merchants. Provide practical AI recommendations based on real product data. Never invent or fabricate views, likes, comments, or engagement figures. If data is unavailable, clearly state that. Be helpful and specific.' },
          { role: 'user', content: `Based on these Rwandan small business products with their actual engagement metrics (likes and comments counts from the platform), provide AI recommendations:

Products: ${productNames}

Product Engagement Data:
${topProducts.map((p, i) => `${i + 1}. ${p.name} - Likes: ${p.engagement.likes}, Comments: ${p.engagement.comments}`).join('\n')}

Provide:
1. Which product deserves promotion based on its engagement
2. Which caption would likely perform better for each product
3. What content type (image, video, carousel) each product should use
4. Suggested hashtags for each product (use real platform hashtags)
5. One practical tip for improving each product's engagement

Important: Only use the engagement data provided above. Do not invent or fabricate any views, likes, comments, followers, or engagement figures. If engagement is zero or very low, clearly state that the product has limited engagement data. Be honest and practical. Output as JSON with a recommendations array.`}
        ], { temperature: 0.5, maxTokens: 1500 });

        if (aiRecommend && aiRecommend.ok && aiRecommend.content) {
          try {
            aiRecommendations = JSON.parse(aiRecommend.content);
          } catch (e) {
            aiRecommendations = generateFallbackRecommendations(topProducts);
          }
        } else {
          aiRecommendations = generateFallbackRecommendations(topProducts);
        }
      } else {
        aiRecommendations = generateFallbackRecommendations(topProducts);
      }
    } else {
      aiRecommendations = generateFallbackRecommendations(topProducts);
    }

    res.json({
      success: true,
      trending: finalTrending,
      aiRecommendations,
      aiProvider: aiConfig.provider,
      note: 'Engagement metrics based on actual platform data. Zero or low engagement means limited platform interaction, not fabricated popularity.'
    });

  } catch (error) {
    console.error('[TRENDING] Failed to get trending products:', error);
    res.status(500).json({ error: 'Failed to get trending products' });
  }
});

// POST /api/trending/analyze - AI analysis of specific product
router.post('/analyze', async (req, res) => {
  try {
    const { productId } = req.body || {};

    if (!productId) {
      return res.status(400).json({ success: false, error: 'Product ID is required' });
    }

    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        name: true,
        description: true,
        price: true,
        currency: true,
        imageUrl: true,
        _count: { select: { likes: true, comments: true } }
      }
    });

    if (!product) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }

    const aiConfig = getAIConfig();
    let aiAnalysis = null;

    if (aiConfig.configured) {
      const aiAnal = await callAI([
        { role: 'system', content: "You are a business analyst for Rwandan small merchants. Analyze this product's performance based on actual available data. Never invent views, likes, comments, or engagement figures. If data is limited, clearly state that. Provide practical improvement suggestions." },
        { role: 'user', content: `Analyze this product for a Rwandan small merchant:

Product: ${product.name}
Description: ${product.description || 'No description'}
Price: ${product.price} ${product.currency || 'RWF'}
Likes: ${product._count.likes || 0}
Comments: ${product._count.comments || 0}

Provide analysis as JSON with keys:
- engagementQuality: "high" | "medium" | "low" | "limited_data" (based on actual like/comment counts)
- suggestedCaption: a short caption suggestion (or "Data too limited for caption recommendation")
- suggestedContentType: "image" | "video" | "carousel" | "limited_data"
- improvementTip: a practical tip based on available data (or "Add more product details and try again")
- hashtagSuggestions: up to 5 hashtags based on product name, or "Add product name to generate hashtags"

Be honest about data limitations. Output valid JSON only.`}
      ], { temperature: 0.5, maxTokens: 1200 });

      if (aiAnal && aiAnal.ok && aiAnal.content) {
        try {
          aiAnalysis = JSON.parse(aiAnal.content);
        } catch (e) {
          aiAnalysis = generateFallbackAnalysis(product);
        }
      } else {
        aiAnalysis = generateFallbackAnalysis(product);
      }
    } else {
      aiAnalysis = generateFallbackAnalysis(product);
    }

    res.json({
      success: true,
      product: {
        id: product.id,
        name: product.name,
        price: product.price ? `${product.price} ${product.currency || 'RWF'}` : 'Price not set'
      },
      analysis: aiAnalysis,
      rawMetrics: {
        likes: product._count.likes,
        comments: product._count.comments
      }
    });

  } catch (error) {
    console.error('[TRENDING] Product analysis error:', error);
    res.status(500).json({ error: 'Failed to analyze product' });
  }
});

// Helper: generate fallback recommendations
function generateFallbackRecommendations(products) {
  return {
    recommendations: products.map(p => ({
      productName: p.name,
      engagementQuality: p.engagement.likes > 0 || p.engagement.comments > 0 ? 'limited' : 'no_data',
      suggestedCaption: p.engagement.likes > 0 ? `Special offer on ${p.name}` : 'Add product details to get caption suggestions',
      suggestedContentType: p.engagement.likes > 0 ? 'image' : 'add product details',
      improvementTip: p.engagement.likes > 0 ? 'Respond to comments and add fresh photos weekly' : 'Complete product description and add high-quality images',
      hashtagSuggestions: ['#PublisticBusiness', '#Rwanda', '#SmallBusiness']
    }))
  };
}

// Helper: generate fallback analysis
function generateFallbackAnalysis(product) {
  const likes = product._count.likes || 0;
  const comments = product._count.comments || 0;

  let engagementQuality = 'limited_data';
  if (likes > 50 && comments > 5) engagementQuality = 'high';
  else if (likes > 10 || comments > 2) engagementQuality = 'medium';

  return {
    engagementQuality,
    suggestedCaption: likes > 0 ? `Special offer on ${product.name}` : 'Add product details to get caption suggestions',
    suggestedContentType: likes > 0 ? 'image' : 'add product details',
    improvementTip: likes > 0 ? 'Respond to comments and add fresh photos weekly' : 'Complete product description and add high-quality images',
    hashtagSuggestions: ['#PublisticBusiness', '#Rwanda', '#SmallBusiness']
  };
}

module.exports = router;
