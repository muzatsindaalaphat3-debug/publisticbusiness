// ============================================
// SYSTEM STATUS ROUTE - Live API connectivity
// GET /api/system/status (ADMIN only, read-only)
// ============================================
const express = require('express');
const router = express.Router();
const { authMiddleware, requireRole } = require('../middleware/auth');
const { runApiStatusCheck } = require('../services/apiStatus');

// READ-ONLY probe of every external API - no money movement, no posting,
// and no secrets returned. Useful to confirm all API keys work.
router.get('/status', authMiddleware, requireRole('ADMIN'), async (req, res) => {
  try {
    const startedAt = Date.now();
    const apis = await runApiStatusCheck();
    const ok = apis.filter(a => a.status === 'ok').length;
    const notConfigured = apis.filter(a => a.status === 'not_configured').length;
    const failed = apis.filter(a => a.status === 'fail').length;
    res.json({
      success: true,
      generatedAt: new Date().toISOString(),
      elapsedMs: Date.now() - startedAt,
      summary: { total: apis.length, ok, notConfigured, failed },
      apis
    });
  } catch (error) {
    res.status(500).json({ error: 'Status check failed: ' + error.message });
  }
});

module.exports = router;