(function () {
  'use strict';

  var handlers = {};
  var socket = null;
  var started = false;
  var status = 'idle';
  var reconnectTimer = null;
  var enabled = true;
  var WARNING_TYPES = { warning: true, security: true };
  var warningIds = Object.create(null);

  var RESOURCE_BY_EVENT = {
    'media:changed': ['media'],
    'media:uploaded': ['media'],
    'media:deleted': ['media'],
    'post:changed': ['posts', 'feed', 'analytics'],
    'post:published': ['posts', 'analytics'],
    'order:update': ['orders', 'wallet', 'analytics'],
    'order:changed': ['orders', 'wallet', 'analytics'],
    'wallet:changed': ['wallet', 'analytics'],
    'subscription:changed': ['wallet', 'subscriptions', 'analytics'],
    'notification:new': ['notifications', 'overview'],
    'dashboard:activity': ['overview', 'analytics'],
    'dashboard:stats': ['overview', 'analytics'],
    'marketplace:activity': ['marketplace', 'feed'],
    'product:changed': ['products', 'marketplace'],
    'friend:changed': ['friends', 'overview'],
    'chat:message': ['chat'],
    'chat:notification': ['chat', 'notifications']
  };

  function getToken() {
    try {
      return localStorage.getItem('token') || '';
    } catch (err) {
      return '';
    }
  }

  function on(event, fn) {
    if (typeof fn !== 'function') return function () {};
    if (!handlers[event]) handlers[event] = [];
    if (handlers[event].indexOf(fn) === -1) handlers[event].push(fn);
    return function () { off(event, fn); };
  }

  function off(event, fn) {
    if (!handlers[event]) return;
    if (!fn) {
      delete handlers[event];
      return;
    }
    handlers[event] = handlers[event].filter(function (item) { return item !== fn; });
  }

  function fire(event, payload) {
    var list = (handlers[event] || []).slice();
    for (var i = 0; i < list.length; i += 1) {
      try {
        list[i](payload, event);
      } catch (err) {
        console.warn('[PBLive] listener failed for ' + event, err);
      }
    }
  }

  function safeLocalLink(value) {
    var link = String(value || '');
    return link.charAt(0) === '/' && link.charAt(1) !== '/' && !/[\\\r\n]/.test(link);
  }

  function injectWarningStyles() {
    if (document.getElementById('pb-warning-style')) return;
    var style = document.createElement('style');
    style.id = 'pb-warning-style';
    style.textContent = [
      '.pb-warning-alert{position:fixed;top:18px;right:18px;z-index:10070;display:flex;gap:12px;align-items:flex-start;',
      'width:min(420px,calc(100vw - 28px));padding:14px 14px 14px 16px;background:#fffbeb;color:#78350f;',
      'border:1px solid #f59e0b;border-left:4px solid #f59e0b;border-radius:14px;box-shadow:0 18px 45px rgba(120,53,15,.24);',
      'font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;animation:pbWarningIn .24s ease}',
      '.pb-warning-icon{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:34px;height:34px;',
      'border-radius:10px;background:#fef3c7;color:#b45309}',
      '.pb-warning-icon svg{width:19px;height:19px}',
      '.pb-warning-body{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px}',
      '.pb-warning-title{font-size:13.5px;font-weight:800;line-height:1.3}',
      '.pb-warning-text{font-size:12.5px;line-height:1.45;color:#92400e}',
      '.pb-warning-link{align-self:flex-start;margin-top:5px;font-size:12px;font-weight:700;color:#b45309;text-decoration:underline}',
      '.pb-warning-close{flex:0 0 auto;border:0;background:transparent;color:#b45309;cursor:pointer;font-size:19px;line-height:1;',
      'width:26px;height:26px;border-radius:8px;display:flex;align-items:center;justify-content:center}',
      '.pb-warning-close:hover{background:#fde68a}',
      'html.dark .pb-warning-alert{background:#422006;color:#fde68a;border-color:#f59e0b}',
      'html.dark .pb-warning-text{color:#fcd34d}',
      'html.dark .pb-warning-icon{background:#78350f;color:#fbbf24}',
      'html.dark .pb-warning-close:hover{background:#78350f}',
      '@keyframes pbWarningIn{from{opacity:0;transform:translateY(-12px)}to{opacity:1;transform:translateY(0)}}',
      '@media(max-width:480px){.pb-warning-alert{top:10px;right:10px;left:10px;width:auto}}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
  }

  function showIncomingWarning(payload) {
    if (!payload || !WARNING_TYPES[String(payload.type || '').toLowerCase()]) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', function () { showIncomingWarning(payload); }, { once: true });
      return;
    }

    var id = String(payload.id || ((payload.title || '') + ':' + (payload.message || '')));
    if (warningIds[id]) return;
    warningIds[id] = true;

    injectWarningStyles();
    var box = document.createElement('div');
    box.className = 'pb-warning-alert';
    box.setAttribute('role', 'alert');
    box.setAttribute('aria-live', 'assertive');

    var icon = document.createElement('span');
    icon.className = 'pb-warning-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';

    var body = document.createElement('div');
    body.className = 'pb-warning-body';
    var title = document.createElement('strong');
    title.className = 'pb-warning-title';
    title.textContent = String(payload.title || 'Unrecognized information received');
    var text = document.createElement('span');
    text.className = 'pb-warning-text';
    text.textContent = String(payload.message || 'Incoming information could not be verified. No changes were made.');
    body.appendChild(title);
    body.appendChild(text);

    if (safeLocalLink(payload.link)) {
      var link = document.createElement('a');
      link.className = 'pb-warning-link';
      link.href = String(payload.link);
      link.textContent = 'Review';
      body.appendChild(link);
    }

    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'pb-warning-close';
    close.setAttribute('aria-label', 'Dismiss warning');
    close.textContent = '\u00d7';
    close.addEventListener('click', function () {
      if (box.parentNode) box.parentNode.removeChild(box);
    });

    box.appendChild(icon);
    box.appendChild(body);
    box.appendChild(close);
    document.body.appendChild(box);

    setTimeout(function () {
      if (box.parentNode) box.parentNode.removeChild(box);
      delete warningIds[id];
    }, 12000);
  }

  function setStatus(next) {
    status = next;
    fire('status', { status: next });
  }

  function changed(resources, payload) {
    var list = Array.isArray(resources) ? resources : [resources];
    var detail = Object.assign({}, payload || {}, { resources: list, at: new Date().toISOString() });
    fire('resource:changed', detail);
    list.forEach(function (resource) {
      fire(resource + ':changed', detail);
    });
  }

  function watch(resources, fn) {
    var wanted = Array.isArray(resources) ? resources : [resources];
    return on('resource:changed', function (payload) {
      var changedList = (payload && payload.resources) || [];
      if (changedList.some(function (item) { return wanted.indexOf(item) !== -1; })) {
        fn(payload);
      }
    });
  }

  function receive(event, payload) {
    fire(event, payload);
    var resources = RESOURCE_BY_EVENT[event];
    if (resources) changed(resources, payload);
  }

  function startPolling() {
    if (reconnectTimer) return;
    reconnectTimer = setInterval(function () {
      if (!enabled) return;
      if (socket && socket.connected) return;
      changed(['overview', 'analytics', 'notifications', 'wallet', 'subscriptions'], { source: 'polling' });
    }, 30000);
  }

  function stopPolling() {
    if (reconnectTimer) {
      clearInterval(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function connect() {
    if (started) return socket;
    started = true;
    if (!enabled) {
      setStatus('off');
      startPolling();
      return null;
    }
    if (typeof window.io !== 'function') {
      setStatus('polling');
      startPolling();
      return null;
    }

    try {
      socket = window.io({
        auth: { token: getToken() },
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 8000,
        timeout: 12000
      });
    } catch (err) {
      setStatus('polling');
      startPolling();
      return null;
    }

    socket.on('connect', function () {
      setStatus('live');
      stopPolling();
      fire('connected', { id: socket.id });
    });

    socket.on('disconnect', function (reason) {
      setStatus(reason === 'io client disconnect' ? 'off' : 'offline');
      startPolling();
    });

    socket.on('connect_error', function () {
      setStatus('offline');
      startPolling();
    });

    Object.keys(RESOURCE_BY_EVENT).forEach(function (event) {
      socket.on(event, function (payload) {
        if (event === 'notification:new') showIncomingWarning(payload);
        receive(event, payload);
      });
    });

    socket.on('resource:changed', function (payload) {
      fire('resource:changed', payload);
    });

    return socket;
  }

  function disconnect() {
    if (socket) {
      try { socket.disconnect(); } catch (err) {}
      socket = null;
    }
    started = false;
    stopPolling();
    setStatus('off');
  }

  function setEnabled(next) {
    enabled = next !== false;
    try { localStorage.setItem('pb_live_enabled', enabled ? 'true' : 'false'); } catch (err) {}
    if (!enabled) disconnect();
    else connect();
    return enabled;
  }

  function isEnabled() {
    try {
      return localStorage.getItem('pb_live_enabled') !== 'false';
    } catch (err) {
      return true;
    }
  }

  function setEnabledFromStorage() {
    enabled = isEnabled();
  }

  setEnabledFromStorage();

  window.PBLive = {
    on: on,
    off: off,
    emit: fire,
    changed: changed,
    watch: watch,
    connect: connect,
    disconnect: disconnect,
    getStatus: function () { return status; },
    getSocket: function () { return socket; },
    setEnabled: setEnabled,
    isEnabled: isEnabled,
    showIncomingWarning: showIncomingWarning
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      if (isEnabled()) connect();
    });
  } else if (isEnabled()) {
    connect();
  }
})();
