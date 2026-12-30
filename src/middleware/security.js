// ============================================
// SECURITY MIDDLEWARE
//   - Secure HTTP headers
//   - In-memory rate limiting (no extra dependency)
//   - CORS allow-list
//
// The rate limiter is intentionally simple: one process, fixed window,
// periodic cleanup. For multi-instance deployments swap the store for Redis,
// but this already blocks the common brute-force / cost-abuse paths.
// ============================================

const buckets = new Map();

function clientKey(req) {
  // trust proxy is enabled in production, so req.ip is the real client.
  return req.ip || req.connection?.remoteAddress || 'unknown';
}

function cleanup() {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

setInterval(cleanup, 60 * 1000).unref?.();

/**
 * @param {{windowMs:number, max:number, name:string, keyGenerator?:Function, message?:string}} opts
 */
function createRateLimiter(opts) {
  const windowMs = opts.windowMs || 60 * 1000;
  const max = opts.max || 60;
  const name = opts.name || 'default';
  const keyGenerator = opts.keyGenerator || clientKey;
  const message = opts.message || 'Too many requests. Please slow down and try again shortly.';

  return function rateLimiter(req, res, next) {
    // Never throttle automated health checks.
    if (req.path === '/healthz' || req.path === '/api/health') return next();

    const key = `${name}:${keyGenerator(req)}`;
    const now = Date.now();
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      return res.status(429).json({ success: false, error: message, code: 'RATE_LIMITED' });
    }

    next();
  };
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Origin-Agent-Cluster', '?1');

  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // API responses must never be cached with user data.
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }

  next();
}

function buildAllowedOrigins(req) {
  const configured = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  const fromEnv = [process.env.PUBLIC_BASE_URL, process.env.APP_URL, process.env.BASE_URL]
    .map((value) => String(value || '').trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const requestOrigin = req && req.headers && req.headers.host
    ? `${req.secure ? 'https' : 'http'}://${req.headers.host}`
    : '';

  const list = new Set([...configured, ...fromEnv, requestOrigin].filter(Boolean));
  return list;
}

/**
 * CORS delegate: same-origin is always allowed (the SPA calls its own API),
 * cross-origin requests are only allowed when explicitly listed.
 */
function corsOptionsDelegate(req, callback) {
  const origin = req.headers.origin;

  if (!origin) {
    return callback(null, { origin: true, credentials: true });
  }

  const allowed = buildAllowedOrigins(req);
  if (allowed.has(origin.replace(/\/+$/, ''))) {
    return callback(null, { origin: true, credentials: true });
  }

  // Local development convenience.
  if (
    process.env.NODE_ENV !== 'production' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  ) {
    return callback(null, { origin: true, credentials: true });
  }

  return callback(null, { origin: false });
}


function csrfOriginGuard(req, res, next) {
  const method = String(req.method || 'GET').toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return next();
  const origin = String(req.headers.origin || '').replace(/\/+$/, '');
  if (!origin) return next();
  const allowed = buildAllowedOrigins(req);
  const ok = allowed.has(origin) || (process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin));
  if (!ok) return res.status(403).json({ success: false, error: 'Invalid request origin', code: 'CSRF_ORIGIN' });
  return next();
}
module.exports = {
  securityHeaders,
  createRateLimiter,
  corsOptionsDelegate
};

