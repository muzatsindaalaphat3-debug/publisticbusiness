const { getPublicBaseUrl } = require('./publicUrl');

const ADSENSE_ENABLED = String(process.env.ADSENSE_ENABLED || '').trim().toLowerCase() === 'true';
const ADSENSE_CLIENT_ID = String(process.env.ADSENSE_CLIENT_ID || '').trim();

/**
 * Check if AdSense is fully configured and enabled.
 * Returns true only when ADSENSE_ENABLED=true AND ADSENSE_CLIENT_ID is set and non-empty.
 */
function isAdSenseConfigured() {
  return ADSENSE_ENABLED && ADSENSE_CLIENT_ID !== '' && ADSENSE_CLIENT_ID != null;
}

/**
 * Generate the Google AdSense script tag if configured.
 * Must be placed in <head> or before any ad slots.
 * @param {Object} options - Additional options
 * @param {string} options.clientId - Override the client ID from env
 * @param {string} options.adSlot - Optional ad slot ID
 * @returns {string} HTML script tag or empty string if not configured
 */
function generateScriptTag(options = {}) {
  const clientId = options.clientId || ADSENSE_CLIENT_ID;
  if (!isAdSenseConfigured()) return '';

  return `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>`;
}

/**
 * Generate an ad slot element if AdSense is configured.
 * Only renders the element when AdSense is enabled; when disabled, returns empty string
 * so no empty ad space appears in the DOM.
 * @param {Object} options - Ad slot options
 * @param {string} options.clientId - AdSense client ID (overrides env if provided)
 * @param {string} options.adSlot - Ad slot ID (required for ad rendering)
 * @param {string} options.size - Ad size as 'auto' or '728x90' etc.
 * @returns {string} HTML ad slot element or empty string
 */
function generateAdSlot(options = {}) {
  const clientId = options.clientId || ADSENSE_CLIENT_ID;
  const adSlot = options.adSlot || '';
  const size = options.size || 'auto';

  if (!isAdSenseConfigured()) return '';

  return `
<div class="adsbygoogle"
     data-ad-client="${clientId}"
     data-ad-slot="${adSlot}"
     data-ad-format="autorate"
     data-full-width-responsive="true"
     style="display: block;">
</div>`;
}

/**
 * Render the full AdSense script and slot markup.
 * Use in <head> for the script, and in body for ad placements.
 * @param {Object} params - Render parameters
 * @param {string} params.adSlot - Ad slot ID required for placement
 * @param {string} params.size - Ad size (default: 'auto')
 * @param {string} params.clientId - Override client ID from env
 * @returns {{script: string, slot: string}} Object with script and slot HTML
 */
function renderAd(params = {}) {
  const script = generateScriptTag({ clientId: params.clientId });
  const slot = generateAdSlot({ adSlot: params.adSlot, size: params.size, clientId: params.clientId });
  return { script, slot };
}

module.exports = {
  isAdSenseConfigured,
  generateScriptTag,
  generateAdSlot,
  renderAd,
};
