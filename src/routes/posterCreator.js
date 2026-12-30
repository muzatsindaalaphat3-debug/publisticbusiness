
const express = require('express');
const router = express.Router();
const { authMiddleware, sellerMiddleware } = require('../middleware/auth');
const { callAI, getAIConfig } = require('../services/ai');
const { generateAdSlot, isAdSenseConfigured } = require('../utils/adsense');
const { checkQuota, recordAiUsage } = require('../services/plans');

const PLATFORMS = new Set(['facebook', 'instagram', 'tiktok', 'whatsapp']);
const LANG_NAMES = { rw: 'Kinyarwanda', en: 'English', fr: 'French' };

const RW_LANGUAGE_RULE =
  'When writing in Kinyarwanda, use standard Rwandan Kinyarwanda (rw-RW), not Kirundi or Burundian spelling. Use Rwandan forms such as "umunsi", "byose", "hitamo", "RWF" and "+250"; never use "umusi", "vyose" or "hitamwo".';

function cleanLanguage(value, fallback = 'rw') {
  return ['rw', 'en', 'fr'].includes(value) ? value : fallback;
}

function platformConfig(platform) {
  platform = String(platform || '').toLowerCase();
  return PLATFORMS.has(platform) ? platform : 'facebook';
}

router.use(authMiddleware, sellerMiddleware);

// GET /api/poster-creator
router.get('/', async (req, res) => {
  try {
    const aiConfig = getAIConfig();

    res.render('poster-creator', {
      title: 'Poster Creator - Publistic Business',
      aiConfigured: aiConfig.configured,
      aiProvider: aiConfig.provider,
      aiModel: aiConfig.model,
      languages: LANG_NAMES,
      platforms: [...PLATFORMS],
      adSenseEnabled: isAdSenseConfigured()
    });
  } catch (error) {
    console.error('[POSTER] Failed to load poster creator:', error);
    return res.status(500).json({
      error: 'Failed to load poster creator'
    });
  }
});

// POST /api/poster-creator/generate
router.post('/generate', async (req, res) => {
  try {
    const {
      productName,
      productType,
      description,
      language,
      platform,
      tone,
      style
    } = req.body || {};

    if (
      typeof productName !== 'string' ||
      !productName.trim()
    ) {
      return res.status(400).json({
        success: false,
        error: 'Product name is required'
      });
    }

    if (productName.length > 200) {
      return res.status(400).json({
        success: false,
        error: 'Product name is too long'
      });
    }

    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    const lang = cleanLanguage(language);
    const plat = platformConfig(platform);

    const allowedTones = [
      'professional',
      'energetic',
      'friendly',
      'persuasive',
      'calm'
    ];

    const requestedTone = String(tone || '').toLowerCase();
    const safeTone = allowedTones.includes(requestedTone)
      ? requestedTone
      : 'professional';

    // Check subscription AI quota
    const quota = await checkQuota(userId, 'aiRequests');

    if (!quota.allowed) {
      return res.status(403).json({
        success: false,
        error: `Your ${quota.planCode} plan allows ${quota.limit} AI generations this month. Upgrade to generate more.`,
        code: 'PLAN_LIMIT',
        quota
      });
    }

    // Build AI prompt
    const aiPrompt = `You are an expert graphic design assistant for social media marketing. Create a professional poster/flyer design concept for promoting this product.

Product: ${productName.trim()}
Product Type: ${String(productType || 'general').slice(0, 100)}
Description: ${String(description || '').slice(0, 2000)}
Language: ${LANG_NAMES[lang]}
Platform: ${plat}
Tone: ${safeTone}
Style: ${String(style || 'modern').slice(0, 100)}

Provide:
1. A design concept description (layout, colors, typography)
2. Headline/title suggestions (max 8 words)
3. Call-to-action text (max 10 words)
4. Color palette recommendations (3 colors with HEX codes if possible)
5. Typography recommendations (font families for headings and body)
6. Suggested visual elements (icons, images, shapes)
7. Layer organization (background, product image, text areas, logo)
8. Export format recommendations (Facebook, Instagram, TikTok)

Keep it practical and achievable. Do not promise magical results.
${RW_LANGUAGE_RULE}

Output as JSON with the keys:
concept, headline, cta, colors, typography, elements, layers, exportFormat.`;

    const aiResult = await callAI([
      {
        role: 'system',
        content:
          'You are an expert social media graphic design assistant for African small businesses. Generate practical, achievable design concepts. ' +
          RW_LANGUAGE_RULE
      },
      {
        role: 'user',
        content: aiPrompt
      }
    ], {
      temperature: 0.7,
      maxTokens: 1500
    });

    // Record usage for successful and failed AI calls
    await recordAiUsage(userId, {
      feature: 'poster_creator',
      provider: aiResult?.provider || 'local',
      model: aiResult?.model || null,
      success: Boolean(aiResult?.ok),
      tokens: aiResult?.usage?.total_tokens || null
    });

    if (!aiResult || !aiResult.ok) {
      console.error('[POSTER] AI generation failed:', {
        reason: aiResult?.reason
      });

      return res.status(500).json({
        success: false,
        error: 'AI design generation failed. Try again or use a different AI provider.'
      });
    }

    // Parse AI response
    let design;

    try {
      design = JSON.parse(aiResult.content);
    } catch (error) {
      design = createFallbackDesign(productName, plat, safeTone);
    }

    return res.json({
      success: true,
      design,
      provider: aiResult.provider,
      model: aiResult.model,
      tokensUsed: aiResult.usage
        ? aiResult.usage.total_tokens
        : 0
    });

  } catch (error) {
    console.error('[POSTER] Generate error:', error);

    return res.status(500).json({
      success: false,
      error: 'Failed to generate poster design'
    });
  }
});

// POST /api/poster-creator/export
router.post('/export', async (req, res) => {
  try {
    const {
      designId,
      format,
      dimensions,
      design
    } = req.body || {};

    const fmt = String(format || 'svg').toLowerCase();

    if (!['svg', 'png'].includes(fmt)) {
      return res.status(400).json({
        success: false,
        error: 'Unsupported export format'
      });
    }

    const width = Math.min(
      4096,
      Math.max(100, Number(dimensions?.width) || 1080)
    );

    const height = Math.min(
      4096,
      Math.max(100, Number(dimensions?.height) || 1080)
    );

    const safe = (value) =>
      String(value || '').replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
      }[character]));

    const headline = safe(design?.headline || 'Publistic Business');
    const cta = safe(design?.cta || 'Shop Now');
    const concept = safe(design?.concept || 'Poster for your business');

    const colors =
      Array.isArray(design?.colors) && design.colors.length >= 3
        ? design.colors.slice(0, 3).map(safe)
        : ['#1a73e8', '#34a853', '#ea4335'];

    const padding = 40;
    const usableWidth = width - padding * 2;
    const usableHeight = height - padding * 2;

    const fontSizeHeadline = Math.round(usableWidth * 0.15);
    const fontSizeCTA = Math.round(usableWidth * 0.08);
    const fontSizeConcept = Math.round(usableWidth * 0.04);

    const elements =
      Array.isArray(design?.elements)
        ? design.elements.slice(0, 3).map(safe).join(', ')
        : '';

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${width}" height="${height}" fill="${colors[0]}" />
  <rect x="0" y="0" width="${width}" height="${usableHeight * 0.3}" fill="${colors[1]}" />

  <text x="${width / 2}" y="${usableHeight * 0.22}"
        dominant-baseline="middle" text-anchor="middle"
        font-size="${fontSizeHeadline}" fill="#ffffff">
    ${headline}
  </text>

  <text x="${width / 2}" y="${usableHeight * 0.55}"
        dominant-baseline="middle" text-anchor="middle"
        font-size="${fontSizeCTA}" fill="#ffffff">
    ${cta}
  </text>

  <text x="${padding}" y="${height - padding}"
        font-size="${fontSizeConcept}" fill="${colors[2]}">
    ${concept}
  </text>

  <text x="${padding}" y="${height - padding + 25}"
        font-size="${Math.round(usableWidth * 0.025)}"
        fill="${colors[2]}">
    ${elements}
  </text>
</svg>`;

    const downloadName =
      `poster-${safe(designId || 'temp')}-${Date.now()}.svg`;

    if (fmt === 'svg') {
      res.set('Content-Type', 'image/svg+xml');
      res.set(
        'Content-Disposition',
        `attachment; filename="${downloadName}"`
      );
      return res.send(svg);
    }

    return res.json({
      success: true,
      designId: designId || `temp-${Date.now()}`,
      format: fmt,
      width,
      height,
      svg,
      note: 'SVG generated. PNG conversion requires a canvas renderer or client-side export.'
    });

  } catch (error) {
    console.error('[POSTER] Export error:', error);

    return res.status(500).json({
      success: false,
      error: 'Failed to export design'
    });
  }
});

// Fallback design
function createFallbackDesign(productName, platform, tone) {
  const isRw = tone === 'rw';

  const colors = isRw
    ? ['#1a73e8', '#34a853', '#ea4335']
    : ['#6366f1', '#10b981', '#f97316'];

  const typography = {
    heading: 'Modern sans-serif',
    body: 'Clear readable font'
  };

  const platformSpecific = {
    facebook: { width: 1200, height: 630, format: 'jpg' },
    instagram: { width: 1080, height: 1080, format: 'png' },
    tiktok: { width: 1080, height: 1920, format: 'png' },
    whatsapp: { width: 720, height: 1280, format: 'png' }
  };

  return {
    concept: `Professional poster for ${productName} featuring clean layout with product image and promotional text`,
    headline: `${productName} - Special Offer`,
    cta: 'Shop Now',
    colors,
    typography,
    elements: [
      'product-image',
      'promo-text',
      'cta-button',
      'logo-area'
    ],
    layers: [
      'background',
      'product-image',
      'text-overlay',
      'cta-button',
      'decoration'
    ],
    exportFormat: platformSpecific[platform]?.format || 'png',
    exportDimensions: platformSpecific[platform] || {
      width: 1080,
      height: 1080
    }
  };
}

module.exports = router;
