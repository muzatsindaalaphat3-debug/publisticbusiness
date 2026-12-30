// ============================================
// AI CLIENT (shared)
//
// Provider chain (first configured provider wins, then falls through):
//   1. xAI Grok      - needs XAI_API_KEY (https://console.x.ai)
//   2. Groq          - needs GROQ_API_KEY (https://console.groq.com/keys)
//   3. Pollinations  - no API key required (free OpenAI-compatible endpoint)
//   4. Local template - handled by the routes (captionFallback.js)
//
// Environment variables:
//   XAI_API_KEY         xAI key ("xai-...")
//   XAI_MODEL           default: grok-3-mini (e.g. grok-3, grok-2-latest)
//   XAI_BASE_URL        optional override (default https://api.x.ai/v1)
//   GROQ_API_KEY        Groq key ("process.env.GROQ_API_KEY")
//   GROQ_MODEL          default: openai/gpt-oss-20b
//   GROQ_BASE_URL       optional override
//   GROK_API_KEY        legacy alias. Keys starting with "xai-" are treated as
//                       xAI; keys starting with "gsk_" are treated as Groq.
//   FREE_AI_FALLBACK    set to "false" to disable the keyless provider
//   FREE_AI_BASE_URL    default: https://text.pollinations.ai/openai
//   FREE_AI_MODEL       default: openai
// ============================================
const fetch = require('node-fetch');

const XAI = {
  id: 'xai',
  name: 'xAI Grok',
  baseUrl: 'https://api.x.ai/v1',
  defaultModel: 'grok-3-mini',
  consoleUrl: 'https://console.x.ai',
  needsKey: true
};

const GROQ = {
  id: 'groq',
  name: 'Groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  defaultModel: 'openai/gpt-oss-20b',
  consoleUrl: 'https://console.groq.com/keys',
  needsKey: true
};

const FREE = {
  id: 'pollinations',
  name: 'Pollinations (free)',
  baseUrl: 'https://text.pollinations.ai/openai',
  defaultModel: 'openai',
  consoleUrl: 'https://pollinations.ai',
  needsKey: false
};

// Groq retires models regularly. Silently upgrade known-retired names so an
// old .env keeps working instead of failing with "model not found".
const RETIRED_GROQ_MODELS = {
  'llama-3.3-70b-versatile': 'openai/gpt-oss-20b',
  'llama-3.1-70b-versatile': 'openai/gpt-oss-20b',
  'llama3-70b-8192': 'openai/gpt-oss-20b',
  'mixtral-8x7b-32768': 'openai/gpt-oss-20b',
  'gemma2-9b-it': 'openai/gpt-oss-20b',
  'llama3-8b-8192': 'openai/gpt-oss-20b',
  'llama-3.1-8b-instant': 'openai/gpt-oss-20b'
};

const DEFAULT_TIMEOUT_MS = 60000;

// A key that a provider already rejected (HTTP 401) is remembered for a while
// so we do NOT keep sending doomed requests on every single prompt. The next
// provider in the chain takes over immediately. A valid key pasted later is
// retried automatically after the cooldown.
const AUTH_COOLDOWN_MS = 10 * 60 * 1000;
const suspensions = new Map();

function isSuspended(providerId) {
  const entry = suspensions.get(providerId);
  if (!entry) return false;
  if (Date.now() >= entry.until) {
    suspensions.delete(providerId);
    return false;
  }
  return true;
}

function suspend(providerId, providerName, reason) {
  suspensions.set(providerId, { until: Date.now() + AUTH_COOLDOWN_MS, reason: reason || 'AI_AUTH' });
  warnOnce(
    `${providerId}-suspended`,
    `[AI] ${providerName} API key was rejected (${reason || 'AI_AUTH'}). Trying the next provider for ${Math.round(AUTH_COOLDOWN_MS / 60000)} minutes.`
  );
}

function suspensionInfo(providerId) {
  if (!isSuspended(providerId)) return null;
  const entry = suspensions.get(providerId);
  return { reason: entry.reason, resumesAt: new Date(entry.until).toISOString() };
}

function cleanEnv(value) {
  return String(value == null ? '' : value).trim().replace(/^['"]|['"]$/g, '');
}

// Missing, placeholder ("your-...") or too-short keys are treated as not
// configured so the next provider can take over automatically.
function isUsableKey(value) {
  const key = cleanEnv(value);
  if (!key || key.length < 20) return false;
  return !/^(your[-_]?|sk[-_]?placeholder|replace|changeme|put[-_]|todo|\.\.\.)/i.test(key);
}

const warned = new Set();
function warnOnce(id, message) {
  if (warned.has(id)) return;
  warned.add(id);
  console.warn(message);
}

function normalizeGroqModel(model) {
  const name = cleanEnv(model);
  const upgraded = RETIRED_GROQ_MODELS[name] || name;
  return upgraded || GROQ.defaultModel;
}

// Legacy GROK_API_KEY may contain either an xAI key (xai-...) or an old Groq
// key (gsk_...). Route it to the right provider instead of guessing.
function legacyGrokKey() {
  return cleanEnv(process.env.GROK_API_KEY);
}

function xaiKey() {
  const explicit = cleanEnv(process.env.XAI_API_KEY);
  if (explicit) return explicit;
  const legacy = legacyGrokKey();
  if (/^xai-/i.test(legacy)) return legacy;
  return '';
}

function groqKey() {
  const explicit = cleanEnv(process.env.GROQ_API_KEY);
  if (explicit) return explicit;
  const legacy = legacyGrokKey();
  if (/^gsk_/i.test(legacy)) return legacy;
  return '';
}

function resolveXai() {
  const key = xaiKey();
  const keyUsable = isUsableKey(key);
  return {
    ...XAI,
    key,
    baseUrl: (cleanEnv(process.env.XAI_BASE_URL) || XAI.baseUrl).replace(/\/+$/, ''),
    model: cleanEnv(process.env.XAI_MODEL) || cleanEnv(process.env.GROK_MODEL) || XAI.defaultModel,
    keyUsable,
    configured: keyUsable && !isSuspended(XAI.id)
  };
}

function resolveGroq() {
  const key = groqKey();
  const keyUsable = isUsableKey(key);
  return {
    ...GROQ,
    key,
    baseUrl: (cleanEnv(process.env.GROQ_BASE_URL) || GROQ.baseUrl).replace(/\/+$/, ''),
    model: normalizeGroqModel(process.env.GROQ_MODEL),
    keyUsable,
    configured: keyUsable && !isSuspended(GROQ.id)
  };
}

function resolveFree() {
  const enabled = String(process.env.FREE_AI_FALLBACK || 'true').toLowerCase() !== 'false';
  const baseUrl = (cleanEnv(process.env.FREE_AI_BASE_URL) || FREE.baseUrl).replace(/\/+$/, '');
  return {
    ...FREE,
    key: '',
    baseUrl,
    model: cleanEnv(process.env.FREE_AI_MODEL) || FREE.defaultModel,
    configured: enabled
  };
}

function resolveProvider() {
  const xai = resolveXai();
  if (xai.configured) return xai;
  const groq = resolveGroq();
  if (groq.configured) return groq;
  return resolveFree();
}

function isAIConfigured() {
  return resolveXai().configured || resolveGroq().configured || resolveFree().configured;
}

// Safe to send to the frontend: never includes an API key.
function getAIConfig() {
  const xai = resolveXai();
  const groq = resolveGroq();
  const free = resolveFree();
  const primary = xai.configured ? xai : groq.configured ? groq : free;
  return {
    provider: primary.id,
    providerName: primary.name,
    configured: isAIConfigured(),
    model: primary.model,
    baseUrl: primary.baseUrl,
    consoleUrl: primary.consoleUrl,
    xaiConfigured: xai.configured,
    xaiKeyPresent: Boolean(xai.key),
    xaiSuspended: suspensionInfo(XAI.id),
    groqConfigured: groq.configured,
    groqKeyPresent: Boolean(groq.key),
    groqSuspended: suspensionInfo(GROQ.id),
    freeFallback: free.configured,
    freeProvider: free.id,
    freeModel: free.model
  };
}

function providerNameFor(result) {
  if (result && result.provider === XAI.id) return XAI.name;
  if (result && result.provider === GROQ.id) return GROQ.name;
  if (result && result.provider === FREE.id) return FREE.name;
  return 'The AI provider';
}

function consoleUrlFor(result) {
  if (result && result.provider === XAI.id) return XAI.consoleUrl;
  if (result && result.provider === FREE.id) return FREE.consoleUrl;
  return GROQ.consoleUrl;
}

function reasonForStatus(status) {
  if (status === 401) return 'AI_AUTH';
  if (status === 403) return 'AI_FORBIDDEN';
  if (status === 404) return 'AI_MODEL';
  if (status === 429) return 'AI_RATE_LIMIT';
  if (status === 400 || status === 422) return 'AI_BAD_REQUEST';
  if (status >= 500) return 'AI_SERVER';
  return 'AI_ERROR';
}

function getAIErrorMessage(result) {
  const detail = result && result.detail ? ' ' + result.detail : '';
  const name = providerNameFor(result);
  switch (result && result.reason) {
    case 'AI_NOT_CONFIGURED':
      return 'AI is not configured. Add an XAI_API_KEY (https://console.x.ai), a free GROQ_API_KEY (https://console.groq.com/keys), or enable FREE_AI_FALLBACK=true, then restart the server.';
    case 'AI_AUTH':
      return `${name} rejected the API key. Create a new key at ${consoleUrlFor(result)} and set it in .env, then restart the server.` + detail;
    case 'AI_FORBIDDEN':
      if (/credit|spending limit|quota|billing/i.test(detail)) {
        return `The ${name} account has no credits left or reached its spending limit. Check ${consoleUrlFor(result)} and try again.` + detail;
      }
      return `The ${name} account is not allowed to use this model or endpoint.` + detail;
    case 'AI_MODEL':
      return `${name} does not have the configured model available. Set XAI_MODEL or GROQ_MODEL to a model your account can use.` + detail;
    case 'AI_RATE_LIMIT':
      return `${name} rate limit reached (HTTP 429). Please wait a moment or use another provider.` + detail;
    case 'AI_TIMEOUT':
      return `${name} took too long to respond. Please try again.`;
    case 'AI_NETWORK':
      return `Could not reach the ${name} API. Check the server internet connection and try again.`;
    case 'AI_EMPTY':
      return `${name} returned an empty response. Please try again.`;
    case 'AI_BAD_RESPONSE':
      return `${name} returned an invalid response. Please try again.`;
    case 'AI_BAD_REQUEST':
      return `${name} rejected the request.` + detail;
    case 'AI_SERVER':
      return `${name} is temporarily unavailable (server error). Please try again shortly.`;
    default:
      return `${name} request failed. Please try again.` + detail;
  }
}

function getAIErrorStatus(result) {
  switch (result && result.reason) {
    case 'AI_NOT_CONFIGURED': return 503;
    case 'AI_AUTH':
    case 'AI_FORBIDDEN': return 502;
    case 'AI_MODEL': return 502;
    case 'AI_RATE_LIMIT': return 429;
    case 'AI_TIMEOUT': return 504;
    case 'AI_BAD_REQUEST': return 400;
    case 'AI_NETWORK':
    case 'AI_SERVER':
    case 'AI_EMPTY':
    case 'AI_BAD_RESPONSE': return 502;
    default: return 502;
  }
}

async function requestChat(provider, model, messages, options) {
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const body = {
      model,
      messages,
      temperature: options.temperature === undefined ? 0.7 : options.temperature,
      max_tokens: options.maxTokens || 900,
      stream: false
    };

    const headers = { 'Content-Type': 'application/json' };
    if (provider.key) headers.Authorization = 'Bearer ' + provider.key;

    const res = await fetch(provider.baseUrl + '/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });

    const raw = await res.text();
    let data = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch (parseErr) {
      console.error(`[AI] ${provider.name} returned non-JSON (HTTP ${res.status}):`, raw.slice(0, 300));
      return { ok: false, reason: 'AI_BAD_RESPONSE', status: res.status, provider: provider.id, model };
    }

    const apiError = data && data.error
      ? (typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error)))
      : '';

    if (!res.ok || apiError) {
      let reason = reasonForStatus(res.status);
      if (/incorrect api key|invalid api key|api key.*(invalid|incorrect)|unauthorized|authentication/i.test(apiError)) {
        reason = 'AI_AUTH';
      } else if (/model.*(not found|does not exist|unavailable|invalid|no access|decommission)/i.test(apiError)) {
        reason = 'AI_MODEL';
      } else if (/quota|credit|billing|spending limit/i.test(apiError)) {
        reason = 'AI_FORBIDDEN';
      }
      console.error(`[AI] ${provider.name} request failed:`, {
        status: res.status,
        model,
        reason,
        error: apiError || 'HTTP ' + res.status
      });
      return {
        ok: false,
        reason,
        status: res.status,
        detail: apiError ? '(' + apiError + ')' : '',
        provider: provider.id,
        model
      };
    }

    const content = data
      && data.choices
      && data.choices[0]
      && data.choices[0].message
      && data.choices[0].message.content;

    if (!content || !String(content).trim()) {
      console.error(`[AI] ${provider.name} returned an empty completion:`, { model, status: res.status });
      return { ok: false, reason: 'AI_EMPTY', status: res.status, provider: provider.id, model };
    }

    return {
      ok: true,
      content: String(content).trim(),
      model,
      provider: provider.id,
      usage: data.usage || null
    };
  } catch (err) {
    const aborted = err && (err.name === 'AbortError' || err.type === 'aborted');
    console.error(`[AI] ${provider.name} ${aborted ? 'timeout' : 'network error'}:`, err && err.message ? err.message : err);
    return {
      ok: false,
      reason: aborted ? 'AI_TIMEOUT' : 'AI_NETWORK',
      provider: provider.id,
      model
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Call the AI chain: xAI Grok, then Groq, then the free keyless provider.
 * @param {Array<{role:string, content:string}>} messages
 * @param {{temperature?:number, maxTokens?:number, timeoutMs?:number}} [options]
 * @returns {Promise<{ok:boolean, content?:string, reason?:string, status?:number, detail?:string, provider?:string, model?:string, usage?:object}>}
 */
async function callAI(messages, options = {}) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { ok: false, reason: 'AI_BAD_REQUEST', detail: '(messages are required)' };
  }

  const chain = [];
  const xai = resolveXai();
  const groq = resolveGroq();
  const free = resolveFree();

  if (xai.configured) chain.push(xai);
  else if (xai.key && !xai.keyUsable) {
    warnOnce('xai-key-invalid', '[AI] XAI_API_KEY looks invalid/placeholder - skipping xAI Grok.');
  }

  if (groq.configured) chain.push(groq);
  else if (groq.key && !groq.keyUsable) {
    warnOnce('groq-key-invalid', '[AI] GROQ_API_KEY looks invalid/placeholder - skipping Groq.');
  }

  if (free.configured) chain.push(free);

  if (chain.length === 0) {
    console.error('[AI] No AI provider configured. Set XAI_API_KEY, GROQ_API_KEY or FREE_AI_FALLBACK=true.');
    return { ok: false, reason: 'AI_NOT_CONFIGURED', provider: null };
  }

  let lastError = null;
  for (let i = 0; i < chain.length; i++) {
    const provider = chain[i];
    const result = await requestChat(provider, provider.model, messages, options);
    if (result.ok) return result;

    // Remember a rejected key so we do not hammer the provider on every prompt.
    if (result.reason === 'AI_AUTH') suspend(provider.id, provider.name, result.reason);

    lastError = result;
    const hasNext = i < chain.length - 1;
    if (hasNext) {
      console.warn(`[AI] ${provider.name} failed (${result.reason}); falling back to ${chain[i + 1].name}.`);
    }
  }

  return lastError || { ok: false, reason: 'AI_ERROR' };
}

module.exports = {
  callAI,
  isAIConfigured,
  getAIConfig,
  getAIErrorMessage,
  getAIErrorStatus,
  resolveProvider,
  resolveXai,
  resolveGroq,
  groqSuspensionInfo: () => suspensionInfo(GROQ.id),
  PROVIDERS: { [XAI.id]: XAI, [GROQ.id]: GROQ, [FREE.id]: FREE }
};
