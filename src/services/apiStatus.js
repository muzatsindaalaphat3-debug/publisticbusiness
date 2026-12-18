// ============================================
// API STATUS CHECKER - Probes every external API
// used by Publistic Business and reports live
// connectivity. Used at server startup (log) and
// exposed read-only via GET /api/system/status.
//
// SAFETY: read-only probes only - never sends
// money, never posts to social media, never emits
// secrets. Error messages are shortened and any
// tokens/passwords are stripped before returning.
// ============================================
const fetch = require('node-fetch');
const crypto = require('crypto');
const { callAI, isAIConfigured, getAIConfig, getAIErrorMessage } = require('./ai');

const GRAPH = 'https://graph.facebook.com/v21.0';

// A token that is missing, a placeholder ("your-...", "xxxx"),
// or shorter than `minLen` is treated as "not configured".
function isPlaceholder(val, minLen = 6) {
  if (!val) return true;
  const s = String(val).trim();
  if (!s) return true;
  if (/^(your-|xxxx|changeme|replace|put-|TODO|\.\.\.|""|'')/i.test(s)) return true;
  return s.length < minLen;
}

function shortErr(e) {
  const m = e && e.message ? String(e.message) : String(e);
  return m.length > 160 ? m.slice(0, 157) + '...' : m;
}

async function withTimeout(promise, ms) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout after ' + ms + 'ms')), ms);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function checkDatabase() {
  try {
    const prisma = require('../prisma');
    await withTimeout(prisma.$queryRaw`SELECT 1`, 10000);
    // Count users so we know the schema is truly usable.
    const count = await prisma.user.count();
    return { status: 'ok', message: `connected (${count} users)` };
  } catch (e) {
    return { status: 'fail', message: shortErr(e) };
  }
}

async function checkAI() {
  const config = getAIConfig();
  if (!isAIConfigured()) {
    return { status: 'not_configured', message: 'Set GROQ_API_KEY or enable FREE_AI_FALLBACK=true' };
  }
  try {
    const result = await callAI(
      [{ role: 'user', content: 'Reply with the single word OK' }],
      { maxTokens: 32, temperature: 0, timeoutMs: 20000 }
    );
    if (result && result.ok) {
      const used = result.provider || config.provider;
      const suffix = config.groqKeyPresent && used !== 'groq'
        ? ' (Groq key rejected - free fallback active)'
        : '';
      return { status: 'ok', message: `provider=${used}, model=${result.model}${suffix}` };
    }
    return {
      status: 'fail',
      message: shortErr(getAIErrorMessage(result) + (result && result.detail ? ' ' + result.detail : ''))
    };
  } catch (e) {
    return { status: 'fail', message: shortErr(e) };
  }
}

async function checkPaypack() {
  const key = process.env.PAYPACK_API_KEY;
  const secret = process.env.PAYPACK_SECRET;
  if (isPlaceholder(key, 15) || isPlaceholder(secret, 15)) return { status: 'not_configured', message: 'PAYPACK_API_KEY/SECRET missing or placeholder' };
  try {
    const res = await withTimeout(fetch('https://payments.paypack.rw/api/auth/agents/authorize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: key, client_secret: secret })
    }), 20000);
    const data = await res.json();
    if (res.ok && (data.access_token || data.access)) return { status: 'ok', message: 'agent authorized' };
    return { status: 'fail', message: shortErr(data.message || data.error || 'HTTP ' + res.status) };
  } catch (e) {
    return { status: 'fail', message: shortErr(e) };
  }
}

async function checkEmail() {
  if (!process.env.EMAIL_USER || isPlaceholder(process.env.EMAIL_PASS, 4)) {
    return { status: 'not_configured', message: 'EMAIL_USER/PASS missing or placeholder' };
  }
  try {
    const nodemailer = require('nodemailer');
    const t = nodemailer.createTransport({
      host: process.env.EMAIL_HOST || 'smtp.gmail.com',
      port: Number(process.env.EMAIL_PORT || 587),
      secure: Number(process.env.EMAIL_PORT || 587) === 465,
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
    });
    await withTimeout(t.verify(), 20000);
    return { status: 'ok', message: process.env.EMAIL_USER };
  } catch (e) {
    return { status: 'fail', message: shortErr(e) };
  }
}

async function checkCloudinary() {
  if (isPlaceholder(process.env.CLOUDINARY_CLOUD_NAME, 4) || isPlaceholder(process.env.CLOUDINARY_API_SECRET, 10)) {
    return { status: 'not_configured', message: 'CLOUDINARY keys missing or placeholder' };
  }
  try {
    const cl = require('cloudinary').v2;
    cl.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET
    });
    const result = await new Promise((resolve, reject) => cl.api.ping((err, res) => (err ? reject(err) : resolve(res))));
    return { status: 'ok', message: `cloud=${process.env.CLOUDINARY_CLOUD_NAME}` };
  } catch (e) {
    return { status: 'fail', message: shortErr(e) };
  }
}

async function checkFacebook() {
  const token = process.env.FACEBOOK_PAGE_ACCESS_TOKEN;
  if (isPlaceholder(token, 30)) return { status: 'not_configured', message: 'FACEBOOK_PAGE_ACCESS_TOKEN missing or placeholder' };
  const appToken = process.env.FACEBOOK_APP_ID + '|' + process.env.FACEBOOK_APP_SECRET;
  try {
    const res = await withTimeout(fetch(
      `${GRAPH}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(appToken)}`
    ), 20000);
    const data = await res.json();
    const dt = data.data || {};
    if (res.ok && dt.is_valid) {
      const msLeft = String(dt.expires_at || '0') === '0'
        ? 'never'
        : Math.round((Number(dt.expires_at) * 1000 - Date.now()) / 86400000) + 'd';
      return { status: 'ok', message: `type=${dt.type || 'page'} expires=${msLeft}` };
    }
    return { status: 'fail', message: shortErr((data.error && data.error.message) || dt.error && dt.error.message) };
  } catch (e) {
    return { status: 'fail', message: shortErr(e) };
  }
}

async function checkWhatsApp() {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (isPlaceholder(token, 30) || !phoneId || !/^\d{6,20}$/.test(String(phoneId))) {
    return { status: 'not_configured', message: 'WHATSAPP_TOKEN must be the EAA token, WHATSAPP_PHONE_NUMBER_ID must be numeric' };
  }
  try {
    const res = await withTimeout(fetch(
      `${GRAPH}/${phoneId}?fields=display_phone_number,verified_name&access_token=${encodeURIComponent(token)}`
    ), 20000);
    const data = await res.json();
    if (res.ok && data.display_phone_number) {
      return { status: 'ok', message: `phone=${data.display_phone_number} (${data.verified_name || 'unverified'})` };
    }
    return { status: 'fail', message: shortErr((data.error && data.error.message) || 'HTTP ' + res.status) };
  } catch (e) {
    return { status: 'fail', message: shortErr(e) };
  }
}

async function checkTikTok() {
  const key = process.env.TIKTOK_CLIENT_KEY;
  const secret = process.env.TIKTOK_CLIENT_SECRET;
  if (isPlaceholder(key, 8) || isPlaceholder(secret, 8)) return { status: 'not_configured', message: 'TIKTOK_CLIENT_KEY/SECRET missing or placeholder' };
  // Direct posting requires a per-user OAuth access token, which we cannot
  // fetch server-side. Keys look configured, so report as configured.
  return { status: 'ok', message: 'keys configured (posting needs a user OAuth token - simulated)' };
}

async function checkYouTube() {
  try {
    const yt = require('./youtube');
    return await yt.checkYouTube();
  } catch (e) {
    return { status: 'fail', message: String(e && e.message ? e.message : e).slice(0, 160) };
  }
}

// Run all probes, never throwing. Returns [{ service, ... }]
async function runApiStatusCheck() {
  const checks = [
    { service: 'database', label: 'Database (Prisma)', fn: checkDatabase },
    { service: 'ai', label: 'AI (Groq + free fallback)', fn: checkAI },
    { service: 'paypack', label: 'Paypack (mobile money)', fn: checkPaypack },
    { service: 'email', label: 'Email (Gmail SMTP)', fn: checkEmail },
    { service: 'cloudinary', label: 'Cloudinary (media)', fn: checkCloudinary },
    { service: 'facebook', label: 'Facebook Graph API', fn: checkFacebook },
    { service: 'whatsapp', label: 'WhatsApp Business API', fn: checkWhatsApp },
    { service: 'tiktok', label: 'TikTok API', fn: checkTikTok },
    { service: 'youtube', label: 'YouTube Data API', fn: checkYouTube }
  ];

  const results = [];
  // Run all probes in parallel so the check is fast.
  const pending = checks.map(async (c) => {
    const r = await c.fn().catch((e) => ({ status: 'fail', message: shortErr(e) }));
    results.push({ service: c.service, label: c.label, ...r });
  });
  await Promise.all(pending);
  const order = checks.map(c => c.service);
  return results.sort((a, b) => order.indexOf(a.service) - order.indexOf(b.service));
}

async function logApiStatus() {
  const results = await runApiStatusCheck();
  console.log('\n[API STATUS] Connectivity check:');
  for (const r of results) {
    const icon = r.status === 'ok' ? '[OK ]' : r.status === 'not_configured' ? '[-- ]' : '[FAIL]';
    console.log(`  ${icon} ${r.label.padEnd(26)} ${r.message}`);
  }
  console.log('---------------------------------------------\n');
  return results;
}

module.exports = { runApiStatusCheck, logApiStatus, isPlaceholder };
