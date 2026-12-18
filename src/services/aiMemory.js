// ============================================
// AI CONVERSATION MEMORY (server side)
//
// The assistant should remember what was asked before, not only inside one
// browser tab. Conversations are keyed by a client-generated conversation id
// (or an admin/user id) and persisted to a small JSON file so follow-up
// questions keep context across requests, reloads and devices.
//
// Design notes:
// - Every operation is best-effort: if disk access is blocked (read-only
//   filesystem, serverless), memory stays in-process and the chat still works.
// - The store is bounded (message count, conversation count, TTL) so it cannot
//   grow without limit.
// - History coming from the browser is merged with stored history using an
//   overlap match, so turns are never duplicated.
// ============================================
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const DATA_DIR = process.env.AI_MEMORY_DIR || path.join(__dirname, '..', '..', 'data');
const STORE_FILE = path.join(DATA_DIR, 'ai-memory.json');

const MAX_MESSAGES = 40;
const MAX_CONTENT = 4000;
const TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CONVERSATIONS = 300;
const SAVE_DEBOUNCE_MS = 250;

let conversations = null;
let loadPromise = null;
let saveTimer = null;
let savePromise = null;

function emptyStore() {
  return { version: 1, conversations: {} };
}

async function ensureLoaded() {
  if (conversations) return conversations;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      const raw = await fsp.readFile(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      conversations = parsed && parsed.conversations && typeof parsed.conversations === 'object'
        ? parsed
        : emptyStore();
    } catch (error) {
      conversations = emptyStore();
    }
    loadPromise = null;
    return conversations;
  })();

  return loadPromise;
}

function sanitizeConversationId(value) {
  const id = String(value == null ? '' : value).trim();
  return /^[A-Za-z0-9_-]{6,80}$/.test(id) ? id : '';
}

function normalizeMessage(message) {
  if (!message || typeof message !== 'object') return null;
  const role = message.role === 'assistant' ? 'assistant' : message.role === 'user' ? 'user' : null;
  if (!role) return null;
  const raw = message.content == null ? message.text : message.content;
  const content = String(raw == null ? '' : raw).trim();
  if (!content) return null;
  return { role, content: content.slice(0, MAX_CONTENT) };
}

function compact(list) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const message = normalizeMessage(item);
    if (!message) continue;
    const last = out[out.length - 1];
    if (last && last.role === message.role && last.content === message.content) continue;
    out.push(message);
  }
  return out;
}

function messageKey(message) {
  return message.role + '\u0000' + message.content;
}

// Merge two message sequences, removing the overlap between the end of the
// first and the start of the second. This is what prevents duplicated turns
// when both the browser and the server remember the conversation.
function mergeSequences(base, incoming) {
  const a = Array.isArray(base) ? base : [];
  const b = Array.isArray(incoming) ? incoming : [];
  if (a.length === 0) return b.slice();
  if (b.length === 0) return a.slice();

  const max = Math.min(a.length, b.length);
  for (let k = max; k > 0; k--) {
    let match = true;
    for (let i = 0; i < k; i++) {
      if (messageKey(a[a.length - k + i]) !== messageKey(b[i])) {
        match = false;
        break;
      }
    }
    if (match) return a.concat(b.slice(k));
  }
  return a.concat(b);
}

function isExpired(entry) {
  const stamp = Number(entry && entry.updatedAt) || 0;
  return stamp > 0 && Date.now() - stamp > TTL_MS;
}

function prune(store) {
  const ids = Object.keys(store.conversations);
  for (const id of ids) {
    if (isExpired(store.conversations[id])) delete store.conversations[id];
  }

  const remaining = Object.keys(store.conversations);
  if (remaining.length <= MAX_CONVERSATIONS) return;

  remaining
    .sort((a, b) => {
      const at = Number(store.conversations[a].updatedAt) || 0;
      const bt = Number(store.conversations[b].updatedAt) || 0;
      return at - bt;
    })
    .slice(0, remaining.length - MAX_CONVERSATIONS)
    .forEach((id) => delete store.conversations[id]);
}

async function flush() {
  if (savePromise) await savePromise.catch(() => {});
  if (!conversations) return;

  const snapshot = JSON.stringify(conversations);
  savePromise = (async () => {
    try {
      await fsp.mkdir(DATA_DIR, { recursive: true });
      const tmp = STORE_FILE + '.tmp';
      await fsp.writeFile(tmp, snapshot, 'utf8');
      await fsp.rename(tmp, STORE_FILE);
    } catch (error) {
      console.warn('[aiMemory] could not persist conversation memory:', error && error.message ? error.message : error);
    } finally {
      savePromise = null;
    }
  })();

  await savePromise;
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flush().catch(() => {});
  }, SAVE_DEBOUNCE_MS);
}

async function getConversation(id) {
  const key = sanitizeConversationId(id);
  if (!key) return [];
  const store = await ensureLoaded();
  const entry = store.conversations[key];
  if (!entry) return [];
  if (isExpired(entry)) {
    delete store.conversations[key];
    scheduleSave();
    return [];
  }
  return compact(entry.messages);
}

async function remember(id, messages, meta = {}) {
  const key = sanitizeConversationId(id);
  if (!key) return;

  const incoming = compact(messages);
  if (incoming.length === 0) return;

  const store = await ensureLoaded();
  const entry = store.conversations[key] || { createdAt: Date.now(), messages: [] };

  entry.messages = compact(mergeSequences(entry.messages, incoming)).slice(-MAX_MESSAGES);
  entry.userId = meta.userId || entry.userId || null;
  entry.language = meta.language || entry.language || null;
  entry.updatedAt = Date.now();

  store.conversations[key] = entry;
  prune(store);
  scheduleSave();
}

async function clearConversation(id) {
  const key = sanitizeConversationId(id);
  if (!key) return;
  const store = await ensureLoaded();
  if (!store.conversations[key]) return;
  delete store.conversations[key];
  scheduleSave();
}

// Combine stored memory with history supplied by the browser and return the
// most recent turns ready to be replayed to the model.
async function mergeForPrompt(id, history, limit = 20) {
  const stored = await getConversation(id);
  const incoming = compact(Array.isArray(history) ? history : []);
  const merged = compact(mergeSequences(stored, incoming));
  const max = Math.max(1, Number(limit) || 20);
  return merged.slice(-max);
}

module.exports = {
  sanitizeConversationId,
  getConversation,
  remember,
  clearConversation,
  mergeForPrompt,
  // Used by tests / maintenance without touching the file directly.
  _flush: flush
};
