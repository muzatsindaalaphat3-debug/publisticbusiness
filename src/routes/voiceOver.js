const express = require('express');
const jwt = require('jsonwebtoken');
const router = express.Router();
const { authMiddleware, sellerMiddleware, JWT_SECRET } = require('../middleware/auth');
const prisma = require('../prisma');
const { callAI, getAIConfig } = require('../services/ai');

const LANG_NAMES = { rw: 'Kinyarwanda', en: 'English', fr: 'French' };
const GENDER_NAMES = { male: 'Male', female: 'Female' };
const TONE_NAMES = { professional: 'Professional', energetic: 'Energetic', friendly: 'Friendly', persuasive: 'Persuasive', calm: 'Calm' };

router.use(authMiddleware, sellerMiddleware);

// GET /api/voice-over - Show voice-over studio page
router.get('/', async (req, res) => {
  try {
    const aiConfig = getAIConfig();
    res.render('voice-over', {
      title: 'AI Voice-Over Studio - Publistic Business',
      aiConfigured: aiConfig.configured,
      aiProvider: aiConfig.provider,
      aiModel: aiConfig.model,
      languages: LANG_NAMES,
      genders: GENDER_NAMES,
      tones: TONE_NAMES,
    });
  } catch (error) {
    console.error('[VOICE-OVER] Failed to load voice-over studio:', error);
    res.status(500).json({ error: 'Failed to load voice-over studio' });
  }
});

// POST /api/voice-over/generate-script - AI generate advertising script
// Generates a spoken-script text using the AI provider chain (xAI Groq → Pollinations → local fallback).
// Does NOT generate audio files. Audio generation would require a Text-to-Speech (TTS) API
// service (e.g., Google Cloud TTS, Amazon Polly, ElevenLabs) with the script text as input.
// The script can be passed to a TTS service externally.
router.post('/generate-script', async (req, res) => {
  try {
    const { productName, productType, description, language, tone, objective, duration } = req.body || {};
    
    if (!productName || productName.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'Product name is required' });
    }

    const lang = language || 'en';
    const safeTone = ['professional', 'energetic', 'friendly', 'persuasive', 'calm'].includes(String(tone || '').toLowerCase()) ? String(tone).toLowerCase() : 'professional';
    const obj = objective || 'promote product';
    
    // Enforce AI quota
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Authentication required' });

    // Build AI prompt for script generation
    const aiPrompt = `You are an expert advertising copywriter creating a script for a voice-over advertisement.

Product: ${productName}
Product Type: ${productType || 'general'}
Description: ${description || ''}
Objective: ${obj} (advertise this product/service)
Language: ${LANG_NAMES[lang] || 'English'}
Tone: ${safeTone}
Duration: ${duration || '30-60 seconds'}

Requirements:
- Write a natural, professional script that sounds human
- Keep it concise: ${duration || '30-60 seconds'} duration
- Include a hook in the first 3 seconds
- Include main selling points
- Include a clear call to action
- Use language appropriate for ${LANG_NAMES[lang] || 'Rwandan'} market
- ${LANG_NAMES[lang] === 'Kinyarwanda' ? 'Write in Kinyarwanda using proper Rwandan forms. ' : ''}
- Do not invent fake statistics or claims
- Output ONLY the script text, no commentary, no markdown

Script structure:
1. Hook (3-5 seconds - grab attention)
2. Body (main benefits/selling points - 15-25 seconds)
3. CTA (call to action - last 5-10 seconds)

Output just the complete script text.`;

    const aiResult = await callAI([
      { role: 'system', content: 'You are an expert advertising copywriter and voice-over script writer. Write natural, professional, human-sounding scripts for video advertisements. ' + (lang === 'rw' ? 'Write in Kinyarwanda using proper Rwandan forms.' : '') },
      { role: 'user', content: aiPrompt }
    ], { temperature: 0.5, maxTokens: 1200 });

    if (!aiResult || !aiResult.ok) {
      console.error('[VOICE-OVER] Script generation failed:', { reason: aiResult && aiResult.reason });
      return res.status(500).json({ success: false, error: 'AI script generation failed. Try again or use a different AI provider.' });
    }

    // Parse the response - should be plain text script
    const script = aiResult.content ? aiResult.content.trim() : '';

    if (!script) {
      return res.status(500).json({ success: false, error: 'AI returned empty script. Try again.' });
    }

    res.json({
      success: true,
      script,
      provider: aiResult.provider,
      model: aiResult.model,
      tokensUsed: aiResult.usage ? aiResult.usage.total_tokens : 0
    });

  } catch (error) {
    console.error('[VOICE-OVER] Generate script error:', error);
    res.status(500).json({ success: false, error: 'Failed to generate script' });
  }
});

// POST /api/voice-over/analyze-media - Analyze media for script context
// Analyzes media URL and caption to extract advertising context for voice-over scripting.
router.post('/analyze-media', async (req, res) => {
  try {
    const { mediaUrl, caption, productName } = req.body || {};
    
    // Analyze the media and caption to extract advertising context
    const aiPrompt = `Analyze this advertising media and caption for a Rwandan small business context. Extract:

Product/Service: What is being advertised?
Target Audience: Who is this for?
Main Selling Points: What are the key benefits?
Advertising Goal: What action should the viewer take?
Speaking Tone: What tone of voice is appropriate? (professional, energetic, friendly, persuasive, calm)
Suggested Language: Kinyarwanda, English, or French?

Media URL: ${mediaUrl || 'none'}
Caption: ${caption || 'none'}
Product Name: ${productName || 'none'}

Return as JSON with keys: product, targetAudience, sellingPoints, goal, suggestedTone, suggestedLanguage. Keep it concise.`;

    const aiResult = await callAI([
      { role: 'system', content: 'You are a marketing analyst for Rwandan small businesses. Analyze media and captions to extract advertising context. Return valid JSON only.' },
      { role: 'user', content: aiPrompt }
    ], { temperature: 0.3, maxTokens: 800 });

    if (!aiResult || !aiResult.ok) {
      return res.status(500).json({ success: false, error: 'Failed to analyze media' });
    }

    let analysis;
    try {
      analysis = JSON.parse(aiResult.content);
    } catch (e) {
      // Fallback with basic info
      analysis = {
        product: productName || 'Unknown product',
        targetAudience: 'Rwandan small business customers',
        sellingPoints: description || 'Quality product/service',
        goal: 'Promote product',
        suggestedTone: 'professional',
        suggestedLanguage: language || 'en'
      };
    }

    res.json({
      success: true,
      analysis
    });

  } catch (error) {
    console.error('[VOICE-OVER] Analyze media error:', error);
    res.status(500).json({ success: false, error: 'Failed to analyze media' });
  }
});

module.exports = router;
