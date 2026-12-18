// ============================================
// PUBLICTIC AI - GLOBAL ASSISTANT WIDGET
// A floating, professional AI chat panel available on every page.
// It answers any question (not only support questions) in
// Kinyarwanda, English or French, with multi-turn context and a
// "Deep answer" mode for long, structured responses.
// Talks to POST /api/ai/assistant.
// ============================================
(function () {
  'use strict';

  var STORAGE_KEY = 'pbai_history_v1';
  var LANG_KEY = 'pbai_lang_v1';
  var DEEP_KEY = 'pbai_deep_v1';
  var CONVO_KEY = 'pbai_convo_v1';
  var MAX_STORED = 60;
  var CONTEXT_TURNS = 20;

  var state = {
    open: false,
    busy: false,
    lang: 'rw',
    deep: false,
    history: []
  };

  function safeParse(value, fallback) {
    try { return JSON.parse(value); } catch (e) { return fallback; }
  }

  // Prefer localStorage so the assistant remembers the conversation across
  // sessions and browser restarts; fall back to sessionStorage when storage is
  // restricted (private mode / embedded webviews).
  function storageGet(key) {
    try {
      var value = window.localStorage.getItem(key);
      if (value !== null) return value;
    } catch (e) { /* storage blocked */ }
    try { return window.sessionStorage.getItem(key); } catch (e) { return null; }
  }

  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); return; } catch (e) { /* try session */ }
    try { window.sessionStorage.setItem(key, value); } catch (e) { /* ignore */ }
  }

  function storageRemove(key) {
    try { window.localStorage.removeItem(key); } catch (e) { /* ignore */ }
    try { window.sessionStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  // Scope conversation storage to the signed-in account so a shared browser
  // does not show one user's chat to the next user.
  function userScope() {
    try {
      var raw = window.localStorage.getItem('user');
      if (raw) {
        var user = JSON.parse(raw);
        var id = String((user && (user.id || user.email)) || '').replace(/[^A-Za-z0-9]/g, '');
        if (id) return id.slice(0, 24);
      }
      if (window.localStorage.getItem('token')) return 'auth';
    } catch (e) { /* ignore */ }
    return 'guest';
  }

  function scopedKey(base) {
    return base + '_' + userScope();
  }

  function newConversationId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
      }
    } catch (e) { /* older browser */ }
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function conversationId() {
    var id = storageGet(scopedKey(CONVO_KEY));
    if (!id || !/^[A-Za-z0-9_-]{6,80}$/.test(id)) {
      id = newConversationId();
      storageSet(scopedKey(CONVO_KEY), id);
    }
    return id;
  }

  function resetConversationId() {
    var id = newConversationId();
    storageSet(scopedKey(CONVO_KEY), id);
    return id;
  }

  function detectLang() {
    var saved = storageGet(LANG_KEY);
    if (saved === 'rw' || saved === 'en' || saved === 'fr') return saved;
    var html = (document.documentElement.lang || '').toLowerCase();
    if (html.indexOf('en') === 0) return 'en';
    if (html.indexOf('fr') === 0) return 'fr';
    return 'rw';
  }

  function loadState() {
    state.lang = detectLang();
    state.deep = storageGet(DEEP_KEY) === 'true';
    var stored = safeParse(storageGet(scopedKey(STORAGE_KEY)), null);
    if (Array.isArray(stored)) {
      state.history = stored.filter(function (m) {
        return m && (m.role === 'user' || m.role === 'assistant') && m.content;
      }).slice(-MAX_STORED);
    }
  }

  function saveHistory() {
    storageSet(scopedKey(STORAGE_KEY), JSON.stringify(state.history.slice(-MAX_STORED)));
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Small, safe markdown renderer: escape first, then apply formatting.
  function renderMarkdown(text) {
    var raw = esc(String(text || '')).replace(/\r\n/g, '\n');
    var blocks = raw.split(/```/);
    var out = '';

    for (var b = 0; b < blocks.length; b++) {
      if (b % 2 === 1) {
        out += '<pre><code>' + blocks[b].replace(/^\n+|\n+$/g, '') + '</code></pre>';
        continue;
      }

      var lines = blocks[b].split('\n');
      var listType = null;

      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        var trimmed = line.trim();

        if (!trimmed) {
          if (listType) { out += '</' + listType + '>'; listType = null; }
          out += '<br>';
          continue;
        }

        var heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
        if (heading) {
          if (listType) { out += '</' + listType + '>'; listType = null; }
          var level = Math.min(4, heading[1].length + 2);
          out += '<h' + level + '>' + inlineFormat(heading[2]) + '</h' + level + '>';
          continue;
        }

        var bullet = trimmed.match(/^[-*•]\s+(.*)$/);
        var numbered = trimmed.match(/^\d+[.)]\s+(.*)$/);

        if (bullet || numbered) {
          var type = bullet ? 'ul' : 'ol';
          if (listType !== type) {
            if (listType) out += '</' + listType + '>';
            out += '<' + type + '>';
            listType = type;
          }
          out += '<li>' + inlineFormat((bullet || numbered)[1]) + '</li>';
          continue;
        }

        if (listType) { out += '</' + listType + '>'; listType = null; }
        out += '<p>' + inlineFormat(trimmed) + '</p>';
      }

      if (listType) out += '</' + listType + '>';
    }

    return out;
  }

  function inlineFormat(text) {
    return text
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|\s)\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function (m, label, url) {
        try {
          var u = new URL(url);
          if (u.protocol !== 'http:' && u.protocol !== 'https:') return label;
          return '<a href="' + esc(u.href) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
        } catch (e) { return label; }
      });
  }

  var STRINGS = {
    rw: {
      title: 'Publistic AI',
      sub: 'Umufasha wa AI - baza ikibazo icyo ari cyo',
      placeholder: 'Andika ikibazo cyawe hano...',
      send: 'Ohereza',
      clear: 'Siba',
      deep: 'Igisubizo kirambuye',
      close: 'Funga',
      welcome: 'Muraho! Ndi **Publistic AI**. Nshobora gusubiza ibibazo byose: ubucuruzi, marketing, imiyoborere, ikoranabuhanga, ubuzima, n\'ibindi. Nibuka ibyo twaganiriye, bityo ushobora gukomeza ikibazo nta gusubiramo. Baza icyo ushaka!',
      suggestions: [
        'Nakora nte kugurisha ibicuruzwa byanjye kuri Facebook?',
        'Andikira caption nziza y\'igicuruzwa cy\'imyenda',
        'Uko nshyira amafaranga kuri wallet?',
        'Explain how to grow a small business on social media'
      ],
      thinking: 'Ndatekereza...',
      error: 'Ntabashije gusubiza ubu. Ongera ugerageze.',
      fallback: 'AI ntabashije kubona serivisi. Ongera ugerageze cyangwa uvugane n\'ubufasha.',
      powered: 'Powered by Publistic AI',
      rate: 'Urabyaza cyane. Tegereza akanya gato.'
    },
    en: {
      title: 'Publistic AI',
      sub: 'Your AI assistant - ask anything',
      placeholder: 'Type your question here...',
      send: 'Send',
      clear: 'Clear',
      deep: 'Deep answer',
      close: 'Close',
      welcome: 'Hi! I am **Publistic AI**. I can answer any question: business, marketing, technology, education, health, everyday life and more. I remember our conversation, so you can follow up naturally. Ask me anything!',
      suggestions: [
        'How can I sell more on Facebook?',
        'Write a great caption for a fashion product',
        'How do I top up my wallet?',
        'How do I grow a small business on social media?'
      ],
      thinking: 'Thinking...',
      error: 'I could not answer right now. Please try again.',
      fallback: 'The AI service is unavailable right now. Please try again or contact support.',
      powered: 'Powered by Publistic AI',
      rate: 'Too many questions. Please wait a moment and try again.'
    },
    fr: {
      title: 'Publistic AI',
      sub: 'Votre assistant IA - posez n\'importe quelle question',
      placeholder: 'Écrivez votre question ici...',
      send: 'Envoyer',
      clear: 'Effacer',
      deep: 'Réponse détaillée',
      close: 'Fermer',
      welcome: 'Bonjour ! Je suis **Publistic AI**. Je peux répondre à toutes vos questions : business, marketing, technologie, éducation, santé, vie quotidienne et plus. Je me souviens de notre conversation, vous pouvez donc enchaîner naturellement. Posez votre question !',
      suggestions: [
        'Comment vendre plus sur Facebook ?',
        'Rédige un bon texte pour un produit de mode',
        'Comment recharger mon portefeuille ?',
        'Comment développer une petite entreprise sur les réseaux sociaux ?'
      ],
      thinking: 'Je réfléchis...',
      error: "Je n'ai pas pu répondre pour le moment. Veuillez réessayer.",
      fallback: "Le service IA est indisponible. Réessayez ou contactez le support.",
      powered: 'Propulsé par Publistic AI',
      rate: 'Trop de questions. Veuillez patienter un instant.'
    }
  };

  function t(key) {
    var table = STRINGS[state.lang] || STRINGS.rw;
    return table[key];
  }

  var CSS = [
    '.pbai-launcher{position:fixed;right:22px;bottom:22px;z-index:9998;display:inline-flex;align-items:center;gap:9px;padding:11px 16px 11px 13px;border:0;border-radius:999px;cursor:pointer;color:#fff;background:linear-gradient(135deg,#4f46e5,#7c3aed 55%,#06b6d4);box-shadow:0 18px 38px -14px rgba(79,70,229,.95),inset 0 1px 0 rgba(255,255,255,.35);font-family:inherit;font-size:14px;font-weight:700;letter-spacing:-.01em;transition:transform .18s ease,box-shadow .18s ease,filter .18s ease}',
    '.pbai-launcher:hover{transform:translateY(-2px) scale(1.02);filter:saturate(1.08);box-shadow:0 24px 46px -14px rgba(79,70,229,1)}',
    '.pbai-launcher:active{transform:translateY(0) scale(.99)}',
    '.pbai-launcher svg{width:20px;height:20px;flex:0 0 auto}',
    '.pbai-launcher::after{content:"";position:absolute;inset:-4px;border-radius:999px;border:2px solid rgba(124,58,237,.45);animation:pbaiPulse 2.6s ease-out infinite;pointer-events:none}',
    '@keyframes pbaiPulse{0%{opacity:.7;transform:scale(1)}70%{opacity:0;transform:scale(1.18)}100%{opacity:0;transform:scale(1.18)}}',
    '.pbai-launcher.pbai-hide{opacity:0;pointer-events:none;transform:translateY(14px)}',
    '.pbai-panel{position:fixed;right:22px;bottom:84px;z-index:9999;width:390px;max-width:calc(100vw - 24px);height:min(620px,calc(100vh - 110px));display:flex;flex-direction:column;overflow:hidden;border-radius:22px;background:#fff;border:1px solid rgba(15,23,42,.09);box-shadow:0 34px 90px -28px rgba(15,23,42,.55),0 10px 30px -18px rgba(15,23,42,.35);font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;opacity:0;transform:translateY(16px) scale(.97);pointer-events:none;transition:opacity .2s ease,transform .2s cubic-bezier(.22,1,.36,1)}',
    '.pbai-panel.pbai-open{opacity:1;transform:none;pointer-events:auto}',
    '.pbai-head{position:relative;display:flex;align-items:center;gap:11px;padding:14px 14px 14px 16px;color:#fff;background:linear-gradient(135deg,#1e1b4b,#4f46e5 58%,#0e7490);overflow:hidden}',
    '.pbai-head::before{content:"";position:absolute;width:190px;height:190px;right:-70px;top:-110px;border-radius:50%;background:radial-gradient(circle,rgba(34,211,238,.55),transparent 65%)}',
    '.pbai-head::after{content:"";position:absolute;width:150px;height:150px;left:-60px;bottom:-100px;border-radius:50%;background:radial-gradient(circle,rgba(167,139,250,.5),transparent 65%)}',
    '.pbai-avatar{position:relative;z-index:1;width:38px;height:38px;flex:0 0 auto;display:flex;align-items:center;justify-content:center;border-radius:12px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.22);box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}',
    '.pbai-avatar svg{width:20px;height:20px}',
    '.pbai-headtext{position:relative;z-index:1;min-width:0;flex:1}',
    '.pbai-title{font-size:14.5px;font-weight:800;letter-spacing:-.01em;display:flex;align-items:center;gap:7px}',
    '.pbai-dot{width:7px;height:7px;border-radius:50%;background:#34d399;box-shadow:0 0 0 3px rgba(52,211,153,.22);animation:pbaiDot 2s ease-in-out infinite}',
    '@keyframes pbaiDot{0%,100%{opacity:1}50%{opacity:.45}}',
    '.pbai-sub{font-size:11.5px;color:rgba(255,255,255,.7);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.pbai-headbtns{position:relative;z-index:1;display:flex;gap:4px;flex:0 0 auto}',
    '.pbai-iconbtn{width:30px;height:30px;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:9px;background:rgba(255,255,255,.12);color:#fff;cursor:pointer;transition:background .15s ease}',
    '.pbai-iconbtn:hover{background:rgba(255,255,255,.25)}',
    '.pbai-iconbtn svg{width:16px;height:16px}',
    '.pbai-tools{display:flex;align-items:center;gap:8px;padding:9px 12px;border-bottom:1px solid #eef2f7;background:#f8fafc}',
    '.pbai-lang{margin-left:auto;display:inline-flex;border:1px solid #dbe3ef;border-radius:9px;overflow:hidden;background:#fff}',
    '.pbai-lang button{border:0;background:transparent;padding:4px 8px;font:inherit;font-size:11px;font-weight:700;color:#64748b;cursor:pointer}',
    '.pbai-lang button.pbai-on{background:#4f46e5;color:#fff}',
    '.pbai-deep{display:inline-flex;align-items:center;gap:6px;border:1px solid #dbe3ef;background:#fff;color:#475569;border-radius:9px;padding:5px 9px;font:inherit;font-size:11px;font-weight:700;cursor:pointer;transition:all .15s ease}',
    '.pbai-deep svg{width:12px;height:12px}',
    '.pbai-deep.pbai-on{border-color:#7c3aed;background:#f3e8ff;color:#6d28d9}',
    '.pbai-body{flex:1;overflow-y:auto;padding:16px 14px 8px;background:linear-gradient(180deg,#fbfcff,#f6f8fc);scroll-behavior:smooth}',
    '.pbai-body::-webkit-scrollbar{width:6px}',
    '.pbai-body::-webkit-scrollbar-thumb{background:#dbe3ef;border-radius:99px}',
    '.pbai-msg{display:flex;gap:8px;margin-bottom:14px;animation:pbaiRise .22s ease both}',
    '@keyframes pbaiRise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}',
    '.pbai-msg.pbai-user{flex-direction:row-reverse}',
    '.pbai-msg .pbai-bubble{max-width:84%;padding:10px 13px;border-radius:14px;font-size:13.5px;line-height:1.62;word-wrap:break-word;overflow-wrap:anywhere}',
    '.pbai-msg.pbai-bot .pbai-bubble{background:#fff;border:1px solid #e6ebf3;border-top-left-radius:5px;box-shadow:0 2px 6px -4px rgba(15,23,42,.25)}',
    '.pbai-msg.pbai-user .pbai-bubble{background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;border-top-right-radius:5px;box-shadow:0 6px 16px -10px rgba(79,70,229,.9)}',
    '.pbai-bubble p{margin:0 0 8px}.pbai-bubble p:last-child{margin-bottom:0}',
    '.pbai-bubble ul,.pbai-bubble ol{margin:6px 0;padding-left:19px}',
    '.pbai-bubble li{margin:3px 0}',
    '.pbai-bubble h3,.pbai-bubble h4,.pbai-bubble h5,.pbai-bubble h6{margin:10px 0 5px;font-size:13.5px;font-weight:800}',
    '.pbai-bubble code{background:rgba(79,70,229,.1);color:#4338ca;padding:1px 5px;border-radius:5px;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}',
    '.pbai-bubble pre{background:#0f172a;color:#e2e8f0;padding:10px;border-radius:9px;overflow:auto;font-size:12px;margin:7px 0}',
    '.pbai-bubble pre code{background:transparent;color:inherit;padding:0}',
    '.pbai-bubble a{color:#4f46e5;text-decoration:underline;font-weight:600}',
    '.pbai-msg.pbai-user .pbai-bubble a{color:#fff}',
    '.pbai-mini{width:26px;height:26px;flex:0 0 auto;border-radius:8px;display:flex;align-items:center;justify-content:center;background:#eef2ff;color:#4f46e5;margin-top:2px}',
    '.pbai-mini svg{width:14px;height:14px}',
    '.pbai-msg.pbai-user .pbai-mini{background:#ede9fe;color:#7c3aed}',
    '.pbai-typing{display:inline-flex;gap:4px;align-items:center;padding:4px 2px}',
    '.pbai-typing i{width:7px;height:7px;border-radius:50%;background:#a5b4fc;animation:pbaiBounce 1.2s infinite}',
    '.pbai-typing i:nth-child(2){animation-delay:.15s}.pbai-typing i:nth-child(3){animation-delay:.3s}',
    '@keyframes pbaiBounce{0%,60%,100%{transform:translateY(0);opacity:.5}30%{transform:translateY(-5px);opacity:1}}',
    '.pbai-note{font-size:10.5px;color:#94a3b8;margin-top:6px;font-style:italic}',
    '.pbai-sugg{display:flex;flex-wrap:wrap;gap:7px;margin:2px 0 8px}',
    '.pbai-chip{border:1px solid #dbe3ef;background:#fff;color:#475569;border-radius:999px;padding:7px 11px;font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;text-align:left;transition:all .15s ease}',
    '.pbai-chip:hover{border-color:#a5b4fc;background:#eef2ff;color:#4338ca;transform:translateY(-1px)}',
    '.pbai-foot{padding:10px 12px 12px;border-top:1px solid #eef2f7;background:#fff}',
    '.pbai-inputrow{display:flex;align-items:flex-end;gap:8px;border:1.5px solid #dbe3ef;border-radius:14px;background:#fbfcfe;padding:7px 7px 7px 12px;transition:border-color .15s ease,box-shadow .15s ease}',
    '.pbai-inputrow:focus-within{border-color:#6366f1;box-shadow:0 0 0 4px rgba(99,102,241,.12);background:#fff}',
    '.pbai-input{flex:1;border:0;background:transparent;resize:none;outline:none;font:inherit;font-size:13.5px;line-height:1.45;color:#0f172a;max-height:120px;min-height:22px;padding:4px 0}',
    '.pbai-input::placeholder{color:#9aa6ba}',
    '.pbai-send{width:36px;height:36px;flex:0 0 auto;border:0;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;cursor:pointer;box-shadow:0 8px 18px -10px rgba(79,70,229,.9);transition:transform .15s ease,filter .15s ease}',
    '.pbai-send:hover:not(:disabled){transform:translateY(-1px);filter:saturate(1.1)}',
    '.pbai-send:disabled{opacity:.55;cursor:default}',
    '.pbai-send svg{width:17px;height:17px}',
    '.pbai-powered{margin-top:7px;text-align:center;font-size:10px;color:#a5b2c6;letter-spacing:.02em}',
    '@media(max-width:520px){.pbai-panel{right:10px;left:10px;bottom:76px;width:auto;height:calc(100vh - 92px);border-radius:18px}.pbai-launcher{right:14px;bottom:14px;padding:12px}.pbai-launcher .pbai-lbl{display:none}}',
    '@media(prefers-reduced-motion:reduce){.pbai-launcher::after{animation:none}.pbai-msg{animation:none}}'
  ].join('');

  function injectCSS() {
    if (document.getElementById('pbaiStyles')) return;
    var style = document.createElement('style');
    style.id = 'pbaiStyles';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  var ICON_SPARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3M12 18v3M4.2 7.2l2.1 2.1M17.7 14.7l2.1 2.1M3 12h3M18 12h3M4.2 16.8l2.1-2.1M17.7 9.3l2.1-2.1"/><circle cx="12" cy="12" r="3.2"/></svg>';
  var ICON_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>';
  var ICON_CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  var ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>';
  var ICON_BOLT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/></svg>';
  var ICON_USER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>';

  var els = {};

  function build() {
    injectCSS();

    var root = document.createElement('div');
    root.id = 'pbAiRoot';
    root.innerHTML =
      '<button type="button" class="pbai-launcher" id="pbaiLauncher" aria-label="Open Publistic AI assistant" aria-expanded="false">' +
        ICON_SPARK + '<span class="pbai-lbl">AI</span>' +
      '</button>' +
      '<section class="pbai-panel" id="pbaiPanel" role="dialog" aria-modal="false" aria-label="Publistic AI assistant">' +
        '<header class="pbai-head">' +
          '<span class="pbai-avatar">' + ICON_SPARK + '</span>' +
          '<div class="pbai-headtext"><div class="pbai-title"><span id="pbaiTitle"></span><span class="pbai-dot"></span></div><div class="pbai-sub" id="pbaiSub"></div></div>' +
          '<div class="pbai-headbtns">' +
            '<button type="button" class="pbai-iconbtn" id="pbaiClear" aria-label="Clear conversation">' + ICON_TRASH + '</button>' +
            '<button type="button" class="pbai-iconbtn" id="pbaiClose" aria-label="Close assistant">' + ICON_CLOSE + '</button>' +
          '</div>' +
        '</header>' +
        '<div class="pbai-tools">' +
          '<button type="button" class="pbai-deep" id="pbaiDeep" aria-pressed="false">' + ICON_BOLT + '<span id="pbaiDeepLabel"></span></button>' +
          '<div class="pbai-lang" id="pbaiLang">' +
            '<button type="button" data-lang="rw">RW</button>' +
            '<button type="button" data-lang="en">EN</button>' +
            '<button type="button" data-lang="fr">FR</button>' +
          '</div>' +
        '</div>' +
        '<div class="pbai-body" id="pbaiBody" role="log" aria-live="polite" data-i18n-skip></div>' +
        '<div class="pbai-foot">' +
          '<div class="pbai-inputrow">' +
            '<textarea id="pbaiInput" class="pbai-input" rows="1" autocomplete="off"></textarea>' +
            '<button type="button" class="pbai-send" id="pbaiSend" aria-label="Send">' + ICON_SEND + '</button>' +
          '</div>' +
          '<div class="pbai-powered" id="pbaiPowered"></div>' +
        '</div>' +
      '</section>';

    document.body.appendChild(root);

    els.root = root;
    els.launcher = document.getElementById('pbaiLauncher');
    els.panel = document.getElementById('pbaiPanel');
    els.body = document.getElementById('pbaiBody');
    els.input = document.getElementById('pbaiInput');
    els.send = document.getElementById('pbaiSend');
    els.clear = document.getElementById('pbaiClear');
    els.close = document.getElementById('pbaiClose');
    els.deep = document.getElementById('pbaiDeep');
    els.lang = document.getElementById('pbaiLang');

    els.launcher.addEventListener('click', togglePanel);
    els.close.addEventListener('click', function () { setOpen(false); });
    els.clear.addEventListener('click', clearChat);
    els.send.addEventListener('click', send);
    els.deep.addEventListener('click', toggleDeep);
    els.lang.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-lang]');
      if (!btn) return;
      setLang(btn.getAttribute('data-lang'));
    });
    els.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        send();
      }
    });
    els.input.addEventListener('input', autoGrow);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.open) setOpen(false);
    });

    applyStaticText();
    renderHistory();
  }

  function applyStaticText() {
    document.getElementById('pbaiTitle').textContent = t('title');
    document.getElementById('pbaiSub').textContent = t('sub');
    document.getElementById('pbaiDeepLabel').textContent = t('deep');
    document.getElementById('pbaiPowered').textContent = t('powered');
    els.input.placeholder = t('placeholder');
    els.launcher.setAttribute('aria-label', t('title'));
    els.panel.setAttribute('aria-label', t('title'));
    els.clear.setAttribute('aria-label', t('clear'));
    els.close.setAttribute('aria-label', t('close'));
    els.deep.setAttribute('aria-pressed', state.deep ? 'true' : 'false');
    els.deep.classList.toggle('pbai-on', state.deep);

    Array.prototype.forEach.call(els.lang.querySelectorAll('button[data-lang]'), function (b) {
      b.classList.toggle('pbai-on', b.getAttribute('data-lang') === state.lang);
    });
  }

  function autoGrow() {
    els.input.style.height = 'auto';
    els.input.style.height = Math.min(120, els.input.scrollHeight) + 'px';
  }

  function setOpen(open) {
    state.open = open;
    els.panel.classList.toggle('pbai-open', open);
    els.launcher.setAttribute('aria-expanded', open ? 'true' : 'false');
    els.launcher.classList.toggle('pbai-hide', open);
    if (open) setTimeout(function () { els.input.focus(); }, 120);
  }

  function togglePanel() {
    setOpen(!state.open);
  }

  function setLang(lang) {
    if (lang !== 'rw' && lang !== 'en' && lang !== 'fr') return;
    state.lang = lang;
    storageSet(LANG_KEY, lang);
    applyStaticText();
    if (!state.history.length) renderHistory();
  }

  function toggleDeep() {
    state.deep = !state.deep;
    storageSet(DEEP_KEY, state.deep ? 'true' : 'false');
    els.deep.classList.toggle('pbai-on', state.deep);
    els.deep.setAttribute('aria-pressed', state.deep ? 'true' : 'false');
  }

  function scrollBottom() {
    els.body.scrollTop = els.body.scrollHeight;
  }

  function addMessage(role, content, opts) {
    opts = opts || {};
    var wrap = document.createElement('div');
    wrap.className = 'pbai-msg ' + (role === 'user' ? 'pbai-user' : 'pbai-bot');

    var mini = document.createElement('span');
    mini.className = 'pbai-mini';
    mini.innerHTML = role === 'user' ? ICON_USER : ICON_SPARK;

    var bubble = document.createElement('div');
    bubble.className = 'pbai-bubble';
    if (role === 'assistant') {
      bubble.innerHTML = renderMarkdown(content);
    } else {
      bubble.textContent = content;
    }

    if (opts.note) {
      var note = document.createElement('div');
      note.className = 'pbai-note';
      note.textContent = opts.note;
      bubble.appendChild(note);
    }

    wrap.appendChild(mini);
    wrap.appendChild(bubble);
    els.body.appendChild(wrap);
    scrollBottom();
    return wrap;
  }

  function renderWelcome() {
    els.body.innerHTML = '';
    addMessage('assistant', t('welcome'));

    var sugg = document.createElement('div');
    sugg.className = 'pbai-sugg';
    (t('suggestions') || []).forEach(function (text) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'pbai-chip';
      chip.textContent = text;
      chip.addEventListener('click', function () {
        els.input.value = text;
        send();
      });
      sugg.appendChild(chip);
    });
    els.body.appendChild(sugg);
    scrollBottom();
  }

  function renderHistory() {
    if (!state.history.length) {
      renderWelcome();
      return;
    }
    els.body.innerHTML = '';
    state.history.forEach(function (m) {
      addMessage(m.role, m.content);
    });
    scrollBottom();
  }

  function clearChat() {
    state.history = [];
    saveHistory();
    storageRemove(scopedKey(STORAGE_KEY));
    // A fresh conversation id means the server also starts a fresh memory.
    resetConversationId();
    renderWelcome();
    els.input.focus();
  }

  // Tell the AI which page the visitor is on so it can answer "what is this
  // page?" or give screen-specific help. Only short, non-sensitive text.
  function collectPageContext() {
    var context = {
      path: String(window.location.pathname || '').slice(0, 200),
      title: String(document.title || '').slice(0, 200)
    };

    try {
      var meta = document.querySelector('meta[name="description"]');
      if (meta && meta.content) context.description = String(meta.content).slice(0, 300);
    } catch (e) { /* ignore */ }

    try {
      var headings = [];
      var nodes = document.querySelectorAll('h1, h2');
      for (var i = 0; i < nodes.length && headings.length < 6; i++) {
        var text = String(nodes[i].textContent || '').replace(/\s+/g, ' ').trim();
        if (text) headings.push(text.slice(0, 120));
      }
      if (headings.length) context.headings = headings;
    } catch (e) { /* ignore */ }

    return context;
  }

  function showTyping() {
    var wrap = document.createElement('div');
    wrap.className = 'pbai-msg pbai-bot';
    wrap.id = 'pbaiTyping';
    wrap.innerHTML = '<span class="pbai-mini">' + ICON_SPARK + '</span>' +
      '<div class="pbai-bubble"><span class="pbai-typing"><i></i><i></i><i></i></span></div>';
    els.body.appendChild(wrap);
    scrollBottom();
    return wrap;
  }

  function removeTyping() {
    var el = document.getElementById('pbaiTyping');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function send() {
    if (state.busy) return;
    var text = String(els.input.value || '').trim();
    if (!text) return;

    els.input.value = '';
    autoGrow();
    addMessage('user', text);

    // Remove suggestion chips after the first question.
    Array.prototype.forEach.call(els.body.querySelectorAll('.pbai-sugg'), function (n) {
      if (n.parentNode) n.parentNode.removeChild(n);
    });

    state.history.push({ role: 'user', content: text });
    saveHistory();

    state.busy = true;
    els.send.disabled = true;
    var typing = showTyping();

    // Send recent context (without the message just added). The server also
    // keeps its own memory keyed by conversationId, so follow-ups still work
    // on a new device or after the browser storage is cleared.
    var context = state.history
      .slice(-(CONTEXT_TURNS + 1), -1)
      .filter(function (m) { return m.role === 'user' || m.role === 'assistant'; });

    fetch('/api/ai/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        question: text,
        language: state.lang,
        deep: state.deep,
        history: context,
        conversationId: conversationId(),
        page: collectPageContext()
      })
    })
      .then(function (res) {
        return res.text().then(function (body) {
          var data = {};
          try { data = body ? JSON.parse(body) : {}; } catch (e) { data = { error: body }; }
          return { ok: res.ok, status: res.status, data: data };
        });
      })
      .then(function (result) {
        removeTyping();
        typing = null;
        var data = result.data || {};
        var answer = data.text || data.answer;

        if (!result.ok || data.success === false || !answer) {
          var err = result.status === 429
            ? t('rate')
            : (data.error || t('error'));
          addMessage('assistant', err);
          // Do not keep failed turns in memory; they would confuse follow-ups.
          if (state.history.length && state.history[state.history.length - 1].role === 'user') state.history.pop();
          saveHistory();
          return;
        }

        var note = '';
        if (data.source === 'fallback') {
          note = t('fallback');
          addMessage('assistant', answer, { note: note });
          if (state.history.length && state.history[state.history.length - 1].role === 'user') state.history.pop();
          saveHistory();
          return;
        }

        addMessage('assistant', answer, { note: note });
        state.history.push({ role: 'assistant', content: String(answer) });
        saveHistory();
      })
      .catch(function () {
        removeTyping();
        typing = null;
        var err = t('error');
        addMessage('assistant', err);
        if (state.history.length && state.history[state.history.length - 1].role === 'user') state.history.pop();
        saveHistory();
      })
      .then(function () {
        state.busy = false;
        els.send.disabled = false;
        els.input.focus();
      });
  }

  function separateFromLiveChat() {
    // The human live-chat button also sits bottom-right on dashboard/admin/client.
    // Move the AI launcher to its left so both remain reachable.
    if (document.getElementById('pbChatRoot') || document.querySelector('.chat-widget')) {
      els.launcher.style.right = '92px';
      els.panel.style.right = '22px';
    }
  }

  function init() {
    loadState();
    build();
    separateFromLiveChat();
    // Re-check shortly after load in case the chat widget mounts asynchronously.
    setTimeout(separateFromLiveChat, 1200);
    setTimeout(separateFromLiveChat, 3200);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
