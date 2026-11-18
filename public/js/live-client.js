(function () {
  'use strict';

  var handlers = {};
  var socket = null;
  var started = false;
  var status = 'idle';
  var reconnectTimer = null;
  var enabled = true;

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
      changed(['overview', 'analytics', 'notifications'], { source: 'polling' });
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
      socket.on(event, function (payload) { receive(event, payload); });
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
    isEnabled: isEnabled
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      if (isEnabled()) connect();
    });
  } else if (isEnabled()) {
    connect();
  }
})();
