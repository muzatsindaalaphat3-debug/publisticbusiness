// ============================================
// PUBLIC URL HELPERS
// Meta (Facebook/Instagram) and TikTok download media server-side, so they
// only accept absolute, publicly reachable HTTPS URLs - never "/uploads/x.jpg".
// ============================================

const DEFAULT_PUBLIC_BASE_URL = 'https://DOMAIN-YAWE.com';

function firstConfiguredBase() {
  const candidates = [
    process.env.PUBLIC_BASE_URL,
    process.env.APP_URL,
    process.env.BASE_URL
  ];
  for (const candidate of candidates) {
    const value = String(candidate || '').trim().replace(/^['"]|['"]$/g, '');
    if (/^https?:\/\//i.test(value)) return value.replace(/\/+$/, '');
  }
  return '';
}

/**
 * Resolve the public origin for this request.
 * Priority: PUBLIC_BASE_URL > APP_URL > BASE_URL > request origin.
 */
function getPublicBaseUrl(req) {
  const configured = firstConfiguredBase();
  if (configured) return configured;
  if (req && typeof req.get === 'function') {
    return `${req.protocol}://${req.get('host')}`.replace(/\/+$/, '');
  }
  return DEFAULT_PUBLIC_BASE_URL;
}

/**
 * Convert a stored media path ("/uploads/a.jpg") to an absolute URL.
 * Absolute http(s) URLs are returned unchanged (except our own http origin is
 * upgraded to the configured https origin when possible).
 */
function toAbsoluteUrl(value, reqOrBase) {
  if (!value || typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;

  const base = typeof reqOrBase === 'string'
    ? reqOrBase.replace(/\/+$/, '')
    : getPublicBaseUrl(reqOrBase);

  if (/^https:\/\//i.test(raw)) return raw;

  if (/^http:\/\//i.test(raw)) {
    // Upgrade our own media links to the configured HTTPS public origin.
    try {
      const parsed = new URL(raw);
      if (base) {
        const baseUrl = new URL(base);
        if (parsed.host === baseUrl.host && baseUrl.protocol === 'https:') {
          return baseUrl.origin + parsed.pathname + parsed.search;
        }
      }
    } catch (err) {
      // Fall through and return the original URL.
    }
    return raw;
  }

  // Protocol-relative URL.
  if (raw.startsWith('//')) return 'https:' + raw;

  // Relative path.
  if (!base) return raw;
  return base + (raw.startsWith('/') ? '' : '/') + raw;
}

// Meta/TikTok require a real public HTTPS URL. localhost/private hosts can
// never be fetched by their servers.
function isPublicHttpsUrl(value) {
  try {
    const url = new URL(String(value));
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1') return false;
    if (host.endsWith('.local') || host.endsWith('.internal')) return false;
    return true;
  } catch (err) {
    return false;
  }
}

module.exports = { getPublicBaseUrl, toAbsoluteUrl, isPublicHttpsUrl, DEFAULT_PUBLIC_BASE_URL };
