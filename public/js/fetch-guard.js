// =========================================================
// PUBLICTIC FETCH GUARD
//   - Friendly, branded handling for failed network requests
//   - Request timeout + retry for idempotent (GET/HEAD) calls
//   - Offline banner + "back online" notice
//   - Global wrapper so every page benefits automatically
//
// Usage:
//   window.PBFetch('/api/thing')                 -> retries GETs, JSON-friendly
//   window.fetch(...)                            -> same, no auto-retry
//   { pbSilent: true }                           -> never show the toast
//   { pbTimeout: 30000, pbRetries: 1 }
// =========================================================
(function () {
  'use strict';
  if (window.__pbFetchGuard) return;
  window.__pbFetchGuard = true;

  var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
  if (!nativeFetch) return;

  var lang = String(document.documentElement.getAttribute('lang') || 'rw').slice(0, 2).toLowerCase();
  if (['rw', 'en', 'fr'].indexOf(lang) === -1) lang = 'rw';

  var COPY = {
    rw: {
      offlineTitle: 'Nta murongo w\'itumanaho',
      offlineText: 'Reba ko telefoni cyangwa mudasobwa yawe ihujwe na interineti.',
      serverTitle: 'Seriveri ntibyashubije',
      serverText: 'Hari ikibazo cy\'itumanaho. Ongera ugerageze mu kanya.',
      timeoutTitle: 'Igihe cyarenze',
      timeoutText: 'Seriveri yafashe igihe kinini. Ongera ugerageze.',
      onlineTitle: 'Wongeye kuri interineti',
      onlineText: 'Ubu ushobora gukomeza gukoresha Publistic.',
      retry: 'Ongera',
      dismiss: 'Funga',
      offlineBar: 'Nta internet. Ufite amakuru azabikwa igihe uhujwe.'
    },
    en: {
      offlineTitle: 'No internet connection',
      offlineText: 'Check that your device is connected to the internet.',
      serverTitle: 'Server did not respond',
      serverText: 'There was a connection problem. Please try again shortly.',
      timeoutTitle: 'Request timed out',
      timeoutText: 'The server took too long to respond. Please try again.',
      onlineTitle: 'You are back online',
      onlineText: 'You can continue using Publistic.',
      retry: 'Retry',
      dismiss: 'Dismiss',
      offlineBar: 'You are offline. Progress will sync when you reconnect.'
    },
    fr: {
      offlineTitle: 'Pas de connexion Internet',
      offlineText: 'Vérifiez que votre appareil est connecté à Internet.',
      serverTitle: 'Le serveur ne répond pas',
      serverText: 'Problème de connexion. Veuillez réessayer dans un instant.',
      timeoutTitle: 'Délai dépassé',
      timeoutText: 'Le serveur a mis trop de temps à répondre. Réessayez.',
      onlineTitle: 'Vous êtes de nouveau en ligne',
      onlineText: 'Vous pouvez continuer à utiliser Publistic.',
      retry: 'Réessayer',
      dismiss: 'Fermer',
      offlineBar: 'Hors ligne. Les modifications seront synchronisées à la reconnexion.'
    }
  };

  function t(key) {
    return (COPY[lang] && COPY[lang][key]) || COPY.en[key] || key;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // -----------------------------------------------------
  // Styles (injected once, so it works on every page)
  // -----------------------------------------------------
  function injectStyles() {
    if (document.getElementById('pb-fetch-style')) return;
    var style = document.createElement('style');
    style.id = 'pb-fetch-style';
    style.textContent = [
      '.pb-fetch-toast{position:fixed;left:50%;bottom:22px;transform:translate(-50%,24px);z-index:10050;',
      'display:flex;align-items:flex-start;gap:12px;width:min(440px,calc(100vw - 28px));padding:14px 14px 14px 16px;',
      'background:linear-gradient(180deg,#111827 0%,#0b1220 100%);color:#f8fafc;border:1px solid rgba(248,113,113,.35);',
      'border-radius:16px;box-shadow:0 18px 50px rgba(2,6,23,.45);font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;',
      'opacity:0;pointer-events:none;transition:transform .28s cubic-bezier(.2,.8,.2,1),opacity .28s ease}',
      '.pb-fetch-toast.pb-show{transform:translate(-50%,0);opacity:1;pointer-events:auto}',
      '.pb-fetch-toast.pb-ok{border-color:rgba(74,222,128,.4)}',
      '.pb-fetch-icon{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:11px;',
      'background:rgba(248,113,113,.14);color:#f87171}',
      '.pb-ok .pb-fetch-icon{background:rgba(74,222,128,.14);color:#4ade80}',
      '.pb-fetch-icon svg{width:20px;height:20px}',
      '.pb-fetch-body{flex:1 1 auto;min-width:0}',
      '.pb-fetch-title{display:block;font-size:14px;font-weight:700;line-height:1.3;margin:1px 0 3px}',
      '.pb-fetch-text{display:block;font-size:12.5px;line-height:1.45;color:#cbd5e1}',
      '.pb-fetch-actions{display:flex;align-items:center;gap:6px;margin-top:10px}',
      '.pb-fetch-retry{border:0;cursor:pointer;font:inherit;font-size:12px;font-weight:700;color:#fff;background:#4f46e5;',
      'padding:7px 12px;border-radius:9px;transition:background .18s ease}',
      '.pb-fetch-retry:hover{background:#4338ca}',
      '.pb-fetch-close{border:0;cursor:pointer;font:inherit;font-size:15px;line-height:1;color:#94a3b8;background:transparent;',
      'width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center;flex:0 0 auto}',
      '.pb-fetch-close:hover{background:rgba(148,163,184,.14);color:#e2e8f0}',
      '.pb-offline-bar{position:fixed;left:0;right:0;top:0;z-index:10060;display:flex;align-items:center;justify-content:center;gap:8px;',
      'padding:9px 16px;background:#92400e;color:#fff7ed;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;',
      'font-size:12.5px;font-weight:600;transform:translateY(-110%);transition:transform .3s ease}',
      '.pb-offline-bar.pb-show{transform:translateY(0)}',
      '.pb-offline-bar svg{width:16px;height:16px;flex:0 0 auto}',
      '@media (max-width:480px){.pb-fetch-toast{bottom:14px;padding:12px}.pb-fetch-text{font-size:12px}}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
  }

  var ICON_WARN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>';
  var ICON_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  var ICON_OFFLINE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 2 20 20"/><path d="M8.5 8.5a10.5 10.5 0 0 1 12 2"/><path d="M5 12.55a10.94 10.94 0 0 1 4.17-2.39"/><path d="M2 8.82A15 15 0 0 1 9.17 5.5"/><path d="M12 20h.01"/><path d="M8.5 15.5a5 5 0 0 1 5.5-1.1"/></svg>';

  var toast = null;
  var toastTimer = null;

  function ensureToast() {
    if (toast && toast.parentNode) return toast;
    injectStyles();
    toast = document.createElement('div');
    toast.className = 'pb-fetch-toast';
    toast.setAttribute('role', 'alert');
    toast.setAttribute('aria-live', 'assertive');
    toast.innerHTML =
      '<div class="pb-fetch-icon" data-pb-icon>' + ICON_WARN + '</div>' +
      '<div class="pb-fetch-body">' +
        '<strong class="pb-fetch-title"></strong>' +
        '<span class="pb-fetch-text"></span>' +
        '<div class="pb-fetch-actions"></div>' +
      '</div>' +
      '<button type="button" class="pb-fetch-close" aria-label="' + escapeHtml(t('dismiss')) + '">&#10005;</button>';
    toast.querySelector('.pb-fetch-close').addEventListener('click', hideToast);
    document.body.appendChild(toast);
    return toast;
  }

  function hideToast() {
    if (!toast) return;
    toast.classList.remove('pb-show');
    clearTimeout(toastTimer);
  }

  function showToast(kind, canRetry) {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', function () { showToast(kind, canRetry); }, { once: true });
      return;
    }
    var el = ensureToast();
    var isOk = kind === 'online';
    var title = t(kind + 'Title') || t('serverTitle');
    var text = t(kind + 'Text') || t('serverText');

    el.classList.toggle('pb-ok', isOk);
    el.querySelector('[data-pb-icon]').innerHTML = isOk ? ICON_OK : ICON_WARN;
    el.querySelector('.pb-fetch-title').textContent = title;
    el.querySelector('.pb-fetch-text').textContent = text;

    var actions = el.querySelector('.pb-fetch-actions');
    actions.innerHTML = '';
    if (!isOk && canRetry !== false) {
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'pb-fetch-retry';
      retry.textContent = t('retry');
      retry.addEventListener('click', function () {
        hideToast();
        window.location.reload();
      });
      actions.appendChild(retry);
    }

    el.classList.add('pb-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, isOk ? 3500 : 9000);
  }

  // -----------------------------------------------------
  // Offline / online banner
  // -----------------------------------------------------
  var offlineBar = null;

  function ensureOfflineBar() {
    if (offlineBar && offlineBar.parentNode) return offlineBar;
    injectStyles();
    offlineBar = document.createElement('div');
    offlineBar.className = 'pb-offline-bar';
    offlineBar.setAttribute('role', 'status');
    offlineBar.innerHTML = ICON_OFFLINE + '<span>' + escapeHtml(t('offlineBar')) + '</span>';
    document.body.appendChild(offlineBar);
    return offlineBar;
  }

  function updateConnectivity(online, notify) {
    if (!document.body) return;
    var bar = ensureOfflineBar();
    if (online) {
      bar.classList.remove('pb-show');
      if (notify) showToast('online');
    } else {
      bar.classList.add('pb-show');
    }
  }

  // -----------------------------------------------------
  // Request handling
  // -----------------------------------------------------
  function isSuppressed(input, init) {
    try {
      if (init && (init.pbSilent === true)) return true;
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      if (/\/socket\.io\//.test(url)) return true;
      if (/\/api\/health/.test(url)) return true;
      return false;
    } catch (e) {
      return false;
    }
  }

  function isNetworkError(err) {
    if (!err) return false;
    if (err.name === 'AbortError') return false;
    return /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(String(err.message || err));
  }

  function makeSignal(init, timeoutMs) {
    var controller = new AbortController();
    var state = { timedOut: false, clear: function () { clearTimeout(timer); } };
    var timer = null;
    if (timeoutMs > 0) {
      timer = setTimeout(function () {
        state.timedOut = true;
        try { controller.abort(); } catch (e) { /* ignore */ }
      }, timeoutMs);
    }
    var userSignal = init && init.signal;
    if (userSignal) {
      if (userSignal.aborted) {
        try { controller.abort(); } catch (e) { /* ignore */ }
      } else if (typeof userSignal.addEventListener === 'function') {
        userSignal.addEventListener('abort', function () {
          try { controller.abort(); } catch (e) { /* ignore */ }
        }, { once: true });
      }
    }
    return { controller: controller, state: state };
  }

  function classifyError(err) {
    if (!err) return null;
    if (err.pbTimedOut) return 'timeout';
    if (err.name === 'AbortError') return null;
    if (!navigator.onLine) return 'offline';
    if (isNetworkError(err)) return 'offline';
    return 'server';
  }

  function reportFailure(err, canRetry) {
    var kind = classifyError(err);
    if (kind) showToast(kind, canRetry);
  }

  function reportResponse(res, canRetry) {
    if (res && res.status >= 500) showToast('server', canRetry);
  }

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  async function runFetch(input, init) {
    init = Object.assign({}, init || {});
    var method = String(init.method || 'GET').toUpperCase();

    if (!init.credentials) init.credentials = 'same-origin';

    try {
      var headers = new Headers(init.headers || {});
      if (!headers.has('Accept')) headers.set('Accept', 'application/json, text/plain, */*');
      init.headers = headers;
    } catch (e) {
      // Leave headers untouched if the environment rejects them.
      delete init.headers;
    }

    var timeoutMs = init.pbTimeout != null
      ? Number(init.pbTimeout) || 0
      : (method === 'GET' || method === 'HEAD' ? 15000 : 0);

    var signalPack = makeSignal(init, timeoutMs);
    init.signal = signalPack.controller.signal;

    delete init.pbSilent;
    delete init.pbTimeout;
    delete init.pbRetries;

    try {
      return await nativeFetch(input, init);
    } catch (err) {
      if (signalPack.state.timedOut) {
        try { err.pbTimedOut = true; } catch (e) { /* ignore */ }
      }
      throw err;
    } finally {
      signalPack.state.clear();
    }
  }

  async function PBFetch(input, init) {
    var opts = Object.assign({}, init || {});
    var method = String(opts.method || 'GET').toUpperCase();
    var canRetry = method === 'GET' || method === 'HEAD';
    var maxRetries = opts.pbRetries != null ? Math.max(0, Number(opts.pbRetries) || 0) : 2;
    var suppressed = isSuppressed(input, opts);
    var attempt = 0;

    for (;;) {
      try {
        var res = await runFetch(input, opts);
        if (!suppressed) {
          if (canRetry && res && res.status >= 500 && attempt < maxRetries) {
            attempt += 1;
            await wait(400 * attempt);
            continue;
          }
          reportResponse(res, canRetry);
        }
        return res;
      } catch (err) {
        var kind = classifyError(err);
        var retryable = canRetry && (kind === 'offline' || kind === 'server') && attempt < maxRetries;
        if (!retryable) {
          if (!suppressed) reportFailure(err, canRetry);
          throw err;
        }
        attempt += 1;
        await wait(400 * attempt);
      }
    }
  }

  window.PBFetch = PBFetch;

  // Global wrapper: same behaviour, but never silently retries non-GET calls.
  window.fetch = function (input, init) {
    var suppressed = isSuppressed(input, init);
    var method = String((init && init.method) || 'GET').toUpperCase();
    var canRetry = method === 'GET' || method === 'HEAD';
    return runFetch(input, init).then(function (res) {
      if (!suppressed) reportResponse(res, canRetry);
      return res;
    }, function (err) {
      if (!suppressed) reportFailure(err, canRetry);
      throw err;
    });
  };

  // -----------------------------------------------------
  // Boot
  // -----------------------------------------------------
  function boot() {
    updateConnectivity(navigator.onLine !== false, false);
    window.addEventListener('online', function () { updateConnectivity(true, true); });
    window.addEventListener('offline', function () { updateConnectivity(false, false); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
