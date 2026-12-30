/* ============================================
   PUBLICTIC BUSINESS - Social Features UI
   Self-contained IIFE that adds:
     1. Notifications dropdown (bell icon + badge)
     2. Friends panel (Friends / Requests / Suggestions)
     3. DM chat integration on top of the chat widget
     4. Social feed with like / comment / repost
   Exported via window.PublisticSocial
   ============================================ */
(function () {
  'use strict';

  // --- Helpers ---
  function getToken() { return localStorage.getItem('token'); }
  function getUser() { try { return JSON.parse(localStorage.getItem('user')); } catch (e) { return null; } }
  function authHeaders() { return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getToken() }; }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function fmtTime(iso) { try { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function fmtDate(iso) { try { return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' }); } catch (e) { return ''; } }

  function icon(name) {
    var svg = (window.IconLoader && window.IconLoader.icon) ? window.IconLoader.icon(name) : '';
    return svg || '';
  }

  function timeAgo(iso) {
    var d;
    try { d = new Date(iso); } catch (e) { return ''; }
    if (!d || isNaN(d.getTime())) return '';
    var s = Math.floor((Date.now() - d.getTime()) / 1000);
    if (s < 10) return 'ubu';
    if (s < 60) return s + 's';
    var m = Math.floor(s / 60);
    if (m < 60) return m + 'min';
    var h = Math.floor(m / 60);
    if (h < 24) return h + 'h';
    var days = Math.floor(h / 24);
    if (days < 7) return days + 'd';
    return fmtDate(iso);
  }

  function setMain(html) {
    var main = document.getElementById('mainContent');
    if (!main) return;
    main.innerHTML = '<div class="fade-in">' + html + '</div>';
    if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(main);
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
  }

  function pbsLoading(msg) {
    return '<div class="pbs-loading"><div class="pbs-spin"></div><span>' + esc(msg || 'Kurura...') + '</span></div>';
  }

  function pbsEmpty(ic, msg, retryAction) {
    return '<div class="pbs-empty">' + (ic ? icon(ic) : '') +
      '<p>' + (msg || 'Nta kintu kiriho.') + '</p>' +
      (retryAction ? '<button class="pbs-btn pbs-btn-primary" style="margin-top:10px" data-pbs-action="' + retryAction + '">Ongera gerageza</button>' : '') +
      '</div>';
  }

  function avatarHTML(usr, size) {
    size = size || 40;
    var u = usr || {};
    var letter = String(u.name || 'U').charAt(0).toUpperCase();
    var style = 'style="width:' + size + 'px;height:' + size + 'px;' + (size <= 30 ? 'font-size:' + Math.max(9, Math.round(size * 0.38)) + 'px' : 'font-size:16px') + '"';
    if (u.avatar) {
      return '<span class="pbs-avat" ' + style + '>' +
        '<img src="' + esc(u.avatar) + '" alt="" style="width:100%;height:100%;object-fit:cover" onerror="this.parentElement.textContent=\'' + esc(letter) + '\'">' +
        '</span>';
    }
    return '<span class="pbs-avat" ' + style + '>' + esc(letter) + '</span>';
  }

  function roleBadge(role) {
    var label = role === 'SELLER' ? 'Umucuruzi' : (role === 'CLIENT' ? 'Umukiriya' : (role === 'ADMIN' ? 'Admin' : role || ''));
    var cls = role === 'SELLER' ? 'pbs-role-seller' : (role === 'CLIENT' ? 'pbs-role-client' : (role === 'ADMIN' ? 'pbs-role-admin' : ''));
    if (!label) return '';
    return '<span class="pbs-role ' + cls + '">' + esc(label) + '</span>';
  }

  function toast(msg, kind) {
    var el = document.getElementById('pbsToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pbsToast';
      el.className = 'pbs-toast';
      document.body.appendChild(el);
    }
    kind = kind === 'ok' ? 'ok' : (kind === 'err' ? 'err' : (kind === 'warn' ? 'warn' : ''));
    el.className = 'pbs-toast show' + (kind ? ' ' + kind : '');
    var toastIcon = kind === 'ok' ? 'check' : (kind === 'err' ? 'close' : (kind === 'warn' ? 'megaphone' : 'sparkles'));
    el.innerHTML = icon(toastIcon) + '<span>' + esc(msg || '') + '</span>';
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function busyBtn(el, label) {
    if (!el || el.dataset.pbsBusy) return;
    el.dataset.pbsOrig = el.innerHTML;
    el.dataset.pbsBusy = '1';
    el.disabled = true;
    el.innerHTML = '<span class="pbs-spin" style="width:14px;height:14px;border-width:2px;' + (el.style.cssText || '') + 'vertical-align:-2px"></span>' + (label ? ' ' + label : '');
  }
  function unbusyBtn(el) {
    if (!el || !el.dataset.pbsBusy) return;
    el.innerHTML = el.dataset.pbsOrig;
    el.disabled = false;
    delete el.dataset.pbsBusy;
    delete el.dataset.pbsOrig;
  }

  // --- Shared state ---
  var notifs = [];
  var notifUnread = 0;
  var notifLoaded = false;
  var notifShowAll = false;
  var notifTotal = 0;
  var notifTimer = null;
  var bound = false;
  var socialUser = null;
  var liveSocket = null;
  var feedPosts = [];
  var feedFollowed = new Set();
  var feedFilter = 'all';
  var feedStats = null;
  var feedActivity = [];
  var feedLoading = false;

  // --- Notification icon / color mapping ---
  var NOTIF_ICONS = {
    like: 'heart', comment: 'message', repost: 'share',
    friend_request: 'users', friend_accepted: 'check',
    help_reply: 'message', subscription_end: 'wallet',
    chat: 'chat', system: 'sparkles', order: 'box', reply: 'message',
    follow: 'users', product_comment: 'message',
    warning: 'megaphone', security: 'lock'
  };

  var NOTIF_COLORS = {
    like: '#f43f5e', comment: '#3b82f6', repost: '#22c55e',
    friend_request: '#6366f1', friend_accepted: '#10b981',
    help_reply: '#f59e0b', subscription_end: '#f97316',
    chat: '#8b5cf6', system: '#6b7280',
    follow: '#0ea5e9', order: '#f97316', product_comment: '#3b82f6',
    warning: '#d97706', security: '#dc2626'
  };

  // ============================================
  // INLINE STYLES (self-contained, no Tailwind deps)
  // ============================================
  function injectStyles() {
    if (document.getElementById('pbs-styles')) return;
    var css = [
      '.pbs-floats{position:fixed;top:76px;right:14px;z-index:400;display:flex;flex-direction:column;gap:10px;align-items:flex-end}',
      '@media(min-width:1024px){.pbs-floats{top:18px}}',
      '.pbs-fab{position:relative;width:46px;height:46px;border-radius:999px;border:0;display:flex;align-items:center;justify-content:center;cursor:pointer;background:linear-gradient(135deg,rgb(var(--pb-brand-500)),rgb(var(--pb-brand-700)));color:#fff;box-shadow:0 12px 26px -8px rgba(79,70,229,.55);transition:transform .18s ease,box-shadow .2s ease,filter .18s ease}',
      '.pbs-fab:hover{transform:translateY(-2px) scale(1.05);box-shadow:0 18px 34px -10px rgba(79,70,229,.7)}',
      '.pbs-fab:active{transform:translateY(0) scale(.98)}',
      '.pbs-fab svg{width:20px;height:20px}',
      '.pbs-fab-secondary{background:#fff;color:rgb(var(--pb-brand-700));border:2px solid rgb(var(--pb-brand-200))}',
      '.pbs-fab-secondary:hover{background:rgb(var(--pb-brand-50))}',
      '.pbs-fab-secondary svg{color:rgb(var(--pb-brand-700))}',
      '.pbs-badge{position:absolute;top:-6px;right:-6px;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:#ef4444;color:#fff;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 4px 10px rgba(0,0,0,.25)}',
      '.pbs-dd-wrap{position:relative}',
      '.pbs-dd{position:absolute;top:calc(100% + 12px);right:0;width:min(360px,92vw);background:#fff;border-radius:18px;box-shadow:0 30px 60px -12px rgba(15,23,42,.28),0 0 0 1px rgba(15,23,42,.05);overflow:hidden;display:none;z-index:60}',
      '.pbs-dd.open{display:block;animation:pbsPop .18s cubic-bezier(.22,1,.36,1)}',
      '@keyframes pbsPop{from{opacity:0;transform:translateY(-6px) scale(.98)}to{opacity:1;transform:none}}',
      '.pbs-dd-header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:14px 16px;border-bottom:1px solid #f1f5f9;background:linear-gradient(135deg,#f5f3ff,#eef2ff)}',
      '.pbs-dd-title{font-weight:800;font-size:14px;color:#1e293b;line-height:1.2}',
      '.pbs-dd-sub{font-size:11px;color:#64748b;font-weight:500;margin-top:1px}',
      '.mark-all{display:inline-flex;align-items:center;gap:5px;border:0;background:linear-gradient(135deg,rgb(var(--pb-brand-500)),rgb(var(--pb-brand-700)));color:#fff;font-size:11px;font-weight:700;padding:6px 12px;border-radius:999px;cursor:pointer;white-space:nowrap;transition:filter .15s}',
      '.mark-all:hover{filter:brightness(1.08)}',
      '.mark-all svg{width:12px;height:12px}',
      '.pbs-notif-list{max-height:min(46vh,420px);overflow-y:auto}',
      '.pbs-notif-list::-webkit-scrollbar{width:6px}.pbs-notif-list::-webkit-scrollbar-thumb{background:#e2e8f0;border-radius:99px}',
      '.pbs-notif-item{display:flex;gap:12px;align-items:flex-start;padding:12px 16px;border-bottom:1px solid #f1f5f9;cursor:pointer;transition:background .15s;position:relative}',
      '.pbs-notif-item:hover{background:#f8fafc}',
      '.pbs-notif-item.unread{background:#eef2ff}',
      '.pbs-notif-item.unread:hover{background:#e0e7ff}',
      '.pbs-notif-ic{width:38px;height:38px;border-radius:12px;display:flex;align-items:center;justify-content:center;flex-shrink:0;background:#f1f5f9;color:#64748b}',
      '.pbs-notif-ic svg{width:18px;height:18px}',
      '.pbs-notif-body{flex:1;min-width:0;padding-right:14px}',
      '.pbs-notif-title{font-weight:700;font-size:13px;color:#1e293b;margin:0}',
      '.pbs-notif-msg{font-size:12px;color:#64748b;margin:2px 0 0;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
      '.pbs-notif-time{font-size:10px;color:#94a3b8;margin-top:3px;display:block}',
      '.pbs-notif-dot{position:absolute;top:16px;right:14px;width:8px;height:8px;border-radius:50%;background:#3b82f6;box-shadow:0 0 0 3px rgba(59,130,246,.18)}',
      '.pbs-notif-del{position:absolute;bottom:10px;right:12px;width:26px;height:26px;border:0;border-radius:8px;background:#fff;color:#94a3b8;display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:0;transition:opacity .15s,background .15s,color .15s}',
      '.pbs-notif-del svg{width:13px;height:13px}',
      '.pbs-notif-item:hover .pbs-notif-del{opacity:1}',
      '.pbs-notif-del:hover{background:#fef2f2;color:#ef4444}',
      '.pbs-dd-footer.pbs-footer-busy{opacity:.6;pointer-events:none}',
      '.pbs-dd-footer{display:block;text-align:center;padding:12px;font-size:13px;font-weight:700;color:rgb(var(--pb-brand-700));background:#fff;border-top:1px solid #f1f5f9;text-decoration:none;cursor:pointer;transition:background .15s,border-color .15s}',
      '.pbs-dd-footer:hover{background:#f5f3ff}',
      '.pbs-dd-empty{text-align:center;padding:28px 20px;color:#94a3b8;font-size:13px}',
      '.pbs-section{max-width:860px;margin:0 auto}',
      '.pbs-sec-head{display:flex;flex-direction:row;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:18px;flex-wrap:wrap}',
      '.pbs-sec-head h1{font-size:24px;font-weight:800;color:#1e293b;margin:0;display:flex;align-items:center;gap:10px}',
      '.pbs-sec-head p{color:#64748b;font-size:13px;margin:4px 0 0}',
      '.pbs-tabs{display:flex;gap:6px;background:#fff;border:1px solid #eef1f6;padding:6px;border-radius:14px;margin-bottom:18px;overflow-x:auto;box-shadow:0 1px 3px rgba(15,23,42,.05)}',
      '.pbs-tab{flex:1;white-space:nowrap;border:0;background:transparent;color:#64748b;font-size:13px;font-weight:700;padding:9px 12px;border-radius:10px;cursor:pointer;transition:all .15s;display:flex;align-items:center;justify-content:center;gap:6px}',
      '.pbs-tab:hover{color:#1e293b}',
      '.pbs-tab.active{background:linear-gradient(135deg,rgb(var(--pb-brand-500)),rgb(var(--pb-brand-700)));color:#fff;box-shadow:0 6px 14px -6px rgba(79,70,229,.5)}',
      '.pbs-tab svg{width:14px;height:14px}',
      '.pbs-card{background:#fff;border-radius:16px;box-shadow:0 1px 3px rgba(15,23,42,.06),0 8px 24px -12px rgba(15,23,42,.12);overflow:hidden}',
      '.pbs-avat{width:42px;height:42px;border-radius:50%;flex-shrink:0;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:16px;overflow:hidden;background:linear-gradient(135deg,#6366f1,#8b5cf6,#06b6d4)}',
      '.pbs-avat img{width:100%;height:100%;object-fit:cover}',
      '.pbs-person{display:flex;gap:14px;align-items:center;padding:14px 16px;border-bottom:1px solid #f1f5f9;transition:background .15s}',
      '.pbs-person:hover{background:#f8fafc}',
      '.pbs-person-info{flex:1;min-width:0}',
      '.pbs-person-name{font-weight:800;color:#1e293b;font-size:14px;margin:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.pbs-person-biz{font-size:12px;color:#64748b;margin:2px 0 0}',
      '.pbs-person-loc{display:flex;align-items:center;gap:4px;font-size:11px;color:#94a3b8;margin-top:2px}',
      '.pbs-person-loc svg{width:12px;height:12px}',
      '.pbs-role{display:inline-block;font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;letter-spacing:.02em;text-transform:uppercase;white-space:nowrap}',
      '.pbs-role-seller{background:#dbeafe;color:#1d4ed8}',
      '.pbs-role-client{background:#d1fae5;color:#047857}',
      '.pbs-role-admin{background:#fed7aa;color:#c2410c}',
      '.pbs-btns{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}',
      '.pbs-btn{display:inline-flex;align-items:center;gap:6px;border:1.5px solid #e2e8f0;border-radius:10px;background:#fff;color:#475569;font-size:12px;font-weight:700;padding:8px 14px;cursor:pointer;transition:all .15s;white-space:nowrap}',
      '.pbs-btn svg{width:14px;height:14px}',
      '.pbs-btn:hover{border-color:#cbd5e1;background:#f8fafc}',
      '.pbs-btn:disabled{opacity:.6;cursor:wait;transform:none}',
      '.pbs-btn-primary{background:linear-gradient(135deg,rgb(var(--pb-brand-500)),rgb(var(--pb-brand-700)));border:0;color:#fff}',
      '.pbs-btn-primary:hover{filter:brightness(1.07);transform:translateY(-1px);border:0}',
      '.pbs-btn-green{background:#16a34a;border:0;color:#fff}',
      '.pbs-btn-green:hover{background:#15803d;border:0;transform:translateY(-1px)}',
      '.pbs-btn-red{background:#fff;color:#ef4444;border:1.5px solid #fecaca}',
      '.pbs-btn-red:hover{background:#fef2f2;border-color:#fca5a5}',
      '.pbs-empty{text-align:center;padding:40px 20px;color:#94a3b8;font-size:13px;line-height:1.6}',
      '.pbs-empty svg{width:44px;height:44px;margin:0 auto 10px;display:block;opacity:.4}',
      '.pbs-loading{display:flex;flex-direction:column;align-items:center;gap:10px;padding:44px 20px;color:#94a3b8;font-size:13px}',
      '.pbs-searchbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:14px;background:#fff;border-radius:16px;box-shadow:0 1px 3px rgba(15,23,42,.06);margin-bottom:12px}',
      '.pbs-search-input{flex:1;min-width:180px;display:flex;align-items:center;gap:8px;background:#f1f5f9;border:1.5px solid #e2e8f0;border-radius:10px;padding:0 12px}',
      '.pbs-search-input svg{width:16px;height:16px;color:#94a3b8;flex-shrink:0}',
      '.pbs-search-input input{flex:1;border:0;outline:0;background:transparent;padding:10px 0;font-size:13px;color:#1e293b;min-width:0}',
      '.pbs-search-role{border:1.5px solid #e2e8f0;border-radius:10px;background:#fff;color:#475569;font-size:12px;font-weight:700;padding:9px;cursor:pointer}',
      '.pbs-btn-reset{background:#fff;color:#64748b;border:1.5px solid #e2e8f0;display:inline-flex;align-items:center;justify-content:center;padding:0 12px}',
      '.pbs-badge-pending{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:800;color:#b45309;background:#fef3c7;border-radius:999px;padding:7px 12px;white-space:nowrap}',
      '.pbs-badge-pending svg{width:13px;height:13px}',
      'html.dark .pbs-searchbar,html.dark .pbs-search-input input,html.dark .pbs-search-role{background:#0f172a}',
      'html.dark .pbs-search-input{border-color:#1e293b}',
      '.pbs-spin{width:26px;height:26px;border-radius:50%;border:3px solid rgb(var(--pb-brand-200));border-top-color:rgb(var(--pb-brand-500));animation:pbsSpin .7s linear infinite;display:inline-block;flex-shrink:0}',
      '@keyframes pbsSpin{to{transform:rotate(360deg)}}',
      '.pbs-feed{display:flex;flex-direction:column;gap:18px}',
      '.pbs-feed-card{background:#fff;border-radius:18px;box-shadow:0 1px 3px rgba(15,23,42,.06),0 10px 30px -14px rgba(15,23,42,.18);overflow:hidden;transition:box-shadow .2s,transform .2s}',
      '.pbs-feed-card:hover{transform:translateY(-2px);box-shadow:0 14px 36px -14px rgba(15,23,42,.24)}',
      '.pbs-feed-head{display:flex;gap:12px;align-items:center;padding:14px 16px}',
      '.pbs-feed-head .pbs-person-name{font-size:13px}',
      '.pbs-feed-head-actions{margin-left:auto;display:flex;gap:6px;flex-shrink:0}',
      '.pbs-btn-sm{padding:6px 10px;font-size:11px;border-radius:8px}',
      '.pbs-feed-layout{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:18px;align-items:start}',
      '.pbs-feed-main{min-width:0}',
      '.pbs-feed-side{display:flex;flex-direction:column;gap:14px;position:sticky;top:16px}',
      '.pbs-side-card{background:#fff;border-radius:16px;box-shadow:0 1px 3px rgba(15,23,42,.06),0 8px 24px -14px rgba(15,23,42,.16);overflow:hidden}',
      '.pbs-side-head{display:flex;align-items:center;justify-content:space-between;padding:13px 15px;border-bottom:1px solid #f1f5f9}',
      '.pbs-side-title{font-size:13px;font-weight:800;color:#1e293b;margin:0;display:flex;align-items:center;gap:7px}',
      '.pbs-side-title svg{width:15px;height:15px;color:rgb(var(--pb-brand-600))}',
      '.pbs-side-link{font-size:11px;font-weight:800;color:rgb(var(--pb-brand-700));background:none;border:0;cursor:pointer;padding:0}',
      '.pbs-stat-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:#f1f5f9}',
      '.pbs-stat{background:#fff;padding:12px 14px;display:flex;flex-direction:column;gap:1px}',
      '.pbs-stat-n{font-size:20px;font-weight:900;color:#0f172a;line-height:1.1}',
      '.pbs-stat-l{font-size:10px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.04em}',
      '.pbs-stat.warn .pbs-stat-n{color:#ea580c}',
      '.pbs-activity{display:flex;gap:10px;align-items:flex-start;padding:11px 14px;border-bottom:1px solid #f1f5f9;text-decoration:none;transition:background .15s}',
      '.pbs-activity:hover{background:#f8fafc}',
      '.pbs-activity:last-child{border-bottom:0}',
      '.pbs-activity-ic{width:32px;height:32px;border-radius:10px;display:flex;align-items:center;justify-content:center;background:#eef2ff;color:#4f46e5;flex-shrink:0}',
      '.pbs-activity-ic svg{width:15px;height:15px}',
      '.pbs-activity-body{min-width:0;flex:1}',
      '.pbs-activity-title{font-size:11.5px;font-weight:800;color:#1e293b;margin:0;line-height:1.35}',
      '.pbs-activity-msg{font-size:11px;color:#64748b;margin:2px 0 0;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}',
      '.pbs-activity-time{font-size:10px;color:#94a3b8;margin-top:2px;display:block}',
      '.pbs-feed-toolbar{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}',
      '.pbs-chip{border:1.5px solid #e2e8f0;background:#fff;color:#64748b;font-size:12px;font-weight:700;padding:7px 13px;border-radius:999px;cursor:pointer;transition:all .15s;display:inline-flex;align-items:center;gap:5px}',
      '.pbs-chip svg{width:13px;height:13px}',
      '.pbs-chip:hover{border-color:#cbd5e1;color:#1e293b}',
      '.pbs-chip.active{background:linear-gradient(135deg,rgb(var(--pb-brand-500)),rgb(var(--pb-brand-700)));border-color:transparent;color:#fff;box-shadow:0 6px 14px -7px rgba(79,70,229,.6)}',
      '@media(max-width:1024px){.pbs-feed-layout{grid-template-columns:1fr}.pbs-feed-side{position:static;order:-1}}',
      '.pbs-feed-time{font-size:11px;color:#94a3b8;margin-top:1px;display:flex;align-items:center;gap:4px}',
      '.pbs-feed-time svg{width:11px;height:11px}',
      '.pbs-feed-media{width:100%;max-height:420px;object-fit:cover;display:block;background:#eef2f7}',
      '.pbs-feed-body{padding:14px 16px}',
      '.pbs-feed-title{font-weight:800;color:#0f172a;font-size:16px;margin:0 0 4px}',
      '.pbs-feed-cap{font-size:13.5px;color:#475569;line-height:1.55;margin:0;white-space:pre-line}',
      '.pbs-actions{display:flex;gap:8px;padding:10px 16px 14px;border-top:1px solid #f1f5f9}',
      '.pbs-actions .pbs-btn{flex:1;justify-content:center;padding:9px 8px}',
      '.pbs-like.active{background:#fff1f2;color:#e11d48;border:1.5px solid #fecdd3}',
      '.pbs-repost.active{background:#f0fdf4;color:#16a34a;border:1.5px solid #bbf7d0}',
      '.pbs-pulse{animation:pbsPulse .35s ease}',
      '@keyframes pbsPulse{0%{transform:scale(1)}50%{transform:scale(1.22)}100%{transform:scale(1)}}',
      '.pbs-comments{border-top:1px solid #f1f5f9;background:#f8fafc;display:none}',
      '.pbs-comments.open{display:block}',
      '.pbs-comment-list{padding:12px 16px 4px;display:flex;flex-direction:column;gap:10px;max-height:260px;overflow-y:auto}',
      '.pbs-comment-item{display:flex;gap:10px;align-items:flex-start}',
      '.pbs-comment-item .pbs-avat{width:28px;height:28px;font-size:12px}',
      '.pbs-comment-bubble{background:#fff;border:1px solid #eef1f6;border-radius:14px;padding:8px 12px;flex:1;min-width:0}',
      '.pbs-comment-name{font-size:11px;font-weight:800;color:#1e293b;margin:0}',
      '.pbs-comment-text{font-size:12.5px;color:#475569;margin:2px 0 0;line-height:1.45;white-space:pre-line}',
      '.pbs-comment-time{font-size:10px;color:#94a3b8;margin-top:2px}',
      '.pbs-comment-form{display:flex;gap:10px;padding:10px 16px 14px;align-items:center}',
      '.pbs-comment-form .pbs-avat{width:30px;height:30px;font-size:12px}',
      '.pbs-comment-form input{flex:1;min-width:0;border:1.5px solid #e2e8f0;border-radius:999px;padding:9px 14px;font-size:13px;outline:none;background:#fff;color:#1e293b;transition:border-color .15s,box-shadow .15s}',
      '.pbs-comment-form input:focus{border-color:rgb(var(--pb-brand-500));box-shadow:0 0 0 3px rgb(var(--pb-brand-500) / 0.14)}',
      '.pbs-toast{position:fixed;bottom:92px;left:50%;transform:translateX(-50%) translateY(16px);z-index:900;background:#0f172a;color:#fff;font-size:13px;font-weight:600;padding:10px 18px;border-radius:999px;box-shadow:0 18px 40px -12px rgba(0,0,0,.4);opacity:0;pointer-events:none;transition:opacity .25s,transform .25s;display:flex;align-items:center;gap:8px;max-width:92vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.pbs-toast.show{opacity:1;transform:translateX(-50%) translateY(0)}',
      '.pbs-toast.ok{background:linear-gradient(135deg,#16a34a,#15803d)}',
      '.pbs-toast.err{background:linear-gradient(135deg,#dc2626,#b91c1c)}',
      '.pbs-toast.warn{background:linear-gradient(135deg,#d97706,#b45309)}',
      '.pbs-toast svg{width:16px;height:16px;flex-shrink:0}',
      '@media(max-width:640px){.pbs-btns{justify-content:flex-start}.pbs-floats{top:70px;right:12px}.pbs-person{align-items:flex-start}.pbs-person-info{order:2}.pbs-btns{width:100%}}',
      'html.dark .pbs-dd,html.dark .pbs-card,html.dark .pbs-tabs,html.dark .pbs-feed-card,html.dark .pbs-person,html.dark .pbs-comment-form input{background:#0f172a}',
      'html.dark .pbs-dd-header{background:linear-gradient(135deg,#1e293b,#111827)}',
      'html.dark .pbs-dd-title,html.dark .pbs-person-name,html.dark .pbs-feed-title{color:#f1f5f9}',
      'html.dark .pbs-notif-item,html.dark .pbs-person,html.dark .pbs-feed-card{border-color:#1e293b}',
      'html.dark .pbs-notif-msg,html.dark .pbs-person-biz,html.dark .pbs-sec-head p,html.dark .pbs-feed-cap,html.dark .pbs-notif-item{border-bottom-color:#1e293b}',
      'html.dark .pbs-feed-cap,html.dark .pbs-person-biz,html.dark .pbs-sec-head p{color:#94a3b8}',
      'html.dark .pbs-empty,html.dark .pbs-loading{color:#64748b}',
      'html.dark .pbs-comments{background:#0f172a}',
      'html.dark .pbs-comment-bubble{background:#1e293b;border-color:#334155}',
      'html.dark .pbs-comment-name{color:#f1f5f9}',
      'html.dark .pbs-comment-text{color:#e2e8f0}',
      'html.dark .pbs-side-card,html.dark .pbs-stat{background:#0f172a}',
      'html.dark .pbs-side-head,html.dark .pbs-activity{border-color:#1e293b}',
      'html.dark .pbs-side-title,html.dark .pbs-stat-n,html.dark .pbs-activity-title{color:#f1f5f9}',
      'html.dark .pbs-activity:hover{background:#111827}',
      'html.dark .pbs-chip{background:#0f172a;border-color:#334155;color:#94a3b8}',
      'html.dark .pbs-chip.active{background:linear-gradient(135deg,rgb(var(--pb-brand-500)),rgb(var(--pb-brand-700)));border-color:transparent;color:#fff}',
      'html.dark .pbs-btn:not(.pbs-btn-primary):not(.pbs-btn-green):not(.pbs-like.active):not(.pbs-repost.active){background:#0f172a;color:#cbd5e1;border-color:#334155}'
    ].join('');
    var st = document.createElement('style');
    st.id = 'pbs-styles';
    st.textContent = css;
    document.head.appendChild(st);
  }

  // ============================================
  // 1. NOTIFICATIONS DROPDOWN
  // ============================================
  var BELL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';

  function notifIconHTML(n) {
    var name = NOTIF_ICONS[n.type] || 'system';
    var color = NOTIF_COLORS[n.type] || NOTIF_COLORS.system;
    var svg = icon(name);
    return '<div class="pbs-notif-ic" style="color:' + color + ';background:' + color + '14">' + svg + '</div>';
  }

  function notifRowHTML(n) {
    var unread = !n.read;
    var title = n.title || 'Amatangazo';
    var msg = n.message || '';
    var link = n.link || '';
    return '<div class="pbs-notif-item' + (unread ? ' unread' : '') + '" data-pbs-action="open-notif" ' +
      'data-pbs-id="' + esc(n.id) + '" data-pbs-link="' + esc(link) + '" role="button">' +
      notifIconHTML(n) +
      '<div class="pbs-notif-body">' +
        '<p class="pbs-notif-title">' + esc(title) + (unread ? '<span class="pbs-notif-dot"></span>' : '') + '</p>' +
        (msg ? '<p class="pbs-notif-msg">' + esc(msg) + '</p>' : '') +
        '<span class="pbs-notif-time">' + timeAgo(n.createdAt) + '</span>' +
      '</div>' +
      '<button class="pbs-notif-del" data-pbs-action="delete-notif" data-pbs-id="' + esc(n.id) + '" title="Siba aya matangazo" aria-label="Delete notification">' + icon('trash') + '</button>' +
    '</div>';
  }

  function notificationsListHTML() {
    if (!notifLoaded) return '<div class="pbs-dd-empty">' + pbsLoading('Kurura amatangazo...') + '</div>';
    if (!notifs.length) return '<div class="pbs-empty"><p>Nta amatangazo.</p></div>';
    return (notifShowAll ? notifs : notifs.slice(0, 40)).map(notifRowHTML).join('');
  }

  // Returns the FULL HTML string for the notifications dropdown container
  // (a wrapper that holds the bell button + the dropdown panel).
  function renderNotificationsDropdown() {
    return '<div class="pbs-dd-wrap" id="pbsNotif">' +
      '<button class="pbs-fab" data-pbs-action="toggle-notif" title="Amatangazo" aria-label="Amatangazo">' +
        '<span class="pbs-fab-icon">' + BELL_SVG + '</span>' +
        '<span class="pbs-badge" id="pbsNotifBadge" style="display:none">0</span>' +
      '</button>' +
      '<div class="pbs-dd" id="pbsNotifDrop">' +
        '<div class="pbs-dd-header">' +
          '<div>' +
            '<div class="pbs-dd-title">Ubutumwa bwose</div>' +
            '<div class="pbs-dd-sub">All Notifications</div>' +
          '</div>' +
          '<button class="mark-all" data-pbs-action="mark-all" title="Mark all as read">' +
            icon('check') + ' Tangura byose' +
          '</button>' +
        '</div>' +
        '<div class="pbs-notif-list" id="pbsNotifList">' + notificationsListHTML() + '</div>' +
        '<div class="pbs-dd-footer" id="pbsNotifFooter" data-pbs-action="load-all-notif" role="button">Raba byose</div>' +
      '</div>' +
    '</div>';
  }

  function setNotifBadge(n) {
    var b = document.getElementById('pbsNotifBadge');
    if (!b) return;
    n = parseInt(n, 10) || 0;
    if (n > 0) {
      b.style.display = 'flex';
      b.textContent = n > 99 ? '99+' : n;
    } else {
      b.style.display = 'none';
    }
  }

  function renderNotifFooter() {
    var footer = document.getElementById('pbsNotifFooter');
    if (!footer) return;
    footer.classList.remove('pbs-footer-busy');
    if (!notifs.length) {
      footer.style.display = 'none';
      return;
    }
    footer.style.display = 'block';
    if (notifShowAll) {
      footer.textContent = 'Raba nkeya';
    } else {
      footer.textContent = notifTotal > notifs.length
        ? 'Raba byose (' + notifTotal + ')'
        : 'Raba byose';
    }
  }

  function renderNotifList() {
    var list = document.getElementById('pbsNotifList');
    if (list) list.innerHTML = notificationsListHTML();
    renderNotifFooter();
  }

  function refreshNotifications() {
    var url = '/api/notifications' + (notifShowAll ? '?all=1' : '');
    return fetch(url, { headers: authHeaders() })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data) throw new Error('Empty');
        notifs = data.notifications || notifs;
        notifTotal = parseInt(data.total, 10);
        if (isNaN(notifTotal)) notifTotal = notifs.length;
        notifUnread = parseInt(data.unread, 10);
        if (isNaN(notifUnread)) {
          notifUnread = 0;
          notifs.forEach(function (n) { if (!n.read) notifUnread += 1; });
        }
        notifLoaded = true;
        setNotifBadge(notifUnread);
        renderNotifList();
        return data;
      })
      .catch(function (err) {
        console.warn('Notifications refresh failed:', err);
      });
  }

  function toggleAllNotifications() {
    notifShowAll = !notifShowAll;
    var footer = document.getElementById('pbsNotifFooter');
    if (footer) footer.classList.add('pbs-footer-busy');
    return refreshNotifications();
  }

  function deleteNotification(id) {
    if (!id) return Promise.resolve();
    return fetch('/api/notifications/' + encodeURIComponent(id), {
      method: 'DELETE',
      headers: authHeaders()
    })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data && data.error) throw new Error(data.error);
        notifs = notifs.filter(function (n) { return String(n.id) !== String(id); });
        if (notifTotal > 0) notifTotal -= 1;
        var el = document.querySelector('[data-pbs-action="open-notif"][data-pbs-id="' + id + '"]');
        if (el) {
          var wasUnread = el.classList.contains('unread');
          el.remove();
          if (wasUnread && notifUnread > 0) {
            notifUnread -= 1;
            setNotifBadge(notifUnread);
          }
        }
        renderNotifList();
        toast('Ikimenyetso cyasibwe.', 'ok');
        return data;
      })
      .catch(function (err) { toast('Byanze: ' + err.message, 'err'); });
  }

  function markAllRead() {
    return fetch('/api/notifications/read-all', { method: 'PUT', headers: authHeaders() })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data && data.error) throw new Error(data.error);
        notifUnread = 0;
        notifs.forEach(function (n) { n.read = true; });
        setNotifBadge(0);
        renderNotifList();
        toast('Amatangazo yose asomwe.', 'ok');
        return data;
      })
      .catch(function (err) { toast('Byanze: ' + err.message, 'err'); });
  }

  function markNotifRead(id) {
    if (!id) return Promise.resolve();
    return fetch('/api/notifications/' + encodeURIComponent(id) + '/read', { method: 'PUT', headers: authHeaders() })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data && data.error) throw new Error(data.error);
        var idx = -1;
        for (var i = 0; i < notifs.length; i++) {
          if (String(notifs[i].id) === String(id)) { idx = i; break; }
        }
        if (idx >= 0 && !notifs[idx].read) {
          notifs[idx].read = true;
          if (notifUnread > 0) notifUnread -= 1;
          setNotifBadge(notifUnread);
        }
        var el = document.querySelector('[data-pbs-action="open-notif"][data-pbs-id="' + id + '"]');
        if (el) {
          el.classList.remove('unread');
          var dot = el.querySelector('.pbs-notif-dot');
          if (dot) dot.remove();
        }
        return data;
      })
      .catch(function (err) { console.warn('Mark read failed:', err); });
  }

  function toggleNotifDrop() {
    var drop = document.getElementById('pbsNotifDrop');
    if (!drop) return;
    drop.classList.toggle('open');
    if (drop.classList.contains('open') && !notifLoaded) refreshNotifications();
  }

  function closeNotifDrop() {
    var drop = document.getElementById('pbsNotifDrop');
    if (drop) drop.classList.remove('open');
  }

  function initNotifications() {
    if (notifTimer) clearInterval(notifTimer);
    refreshNotifications();
    notifTimer = setInterval(function () {
      refreshNotifications();
    }, 30000);
  }

  // ------------------------------------------------------------
  // REAL-TIME NOTIFICATIONS (Socket.io)
  // The server pushes a `notification:new` event the instant a
  // notification row is created, with its title + message.
  // ------------------------------------------------------------
  function notifyTitle(n) {
    var title = String(n.title || 'Amatangazo');
    var msg = String(n.message || '');
    return msg ? title + ' — ' + msg : title;
  }

  function showBrowserNotification(n) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      if (document.visibilityState === 'visible') return;
      var note = new Notification(String(n.title || 'Publistic Business'), {
        body: String(n.message || ''),
        icon: '/favicon.svg',
        tag: 'publistic-' + (n.id || Date.now())
      });
      note.onclick = function () {
        try { window.focus(); } catch (e) {}
        if (n.link) window.location.href = n.link;
        note.close();
      };
    } catch (e) { /* browsers can block notifications silently */ }
  }

  function receiveLiveNotification(n) {
    if (!n || !n.id) return;
    // Avoid duplicates when a refresh races with the socket event.
    for (var i = 0; i < notifs.length; i++) {
      if (String(notifs[i].id) === String(n.id)) return;
    }
    notifs.unshift(n);
    notifTotal += 1;
    if (!n.read) {
      notifUnread += 1;
      setNotifBadge(notifUnread);
    }
    if (notifLoaded) renderNotifList();
    toast(notifyTitle(n), n.type === 'warning' || n.type === 'security' ? 'warn' : 'ok');
    showBrowserNotification(n);
    // Ask for permission the first time we actually receive something.
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission();
      }
    } catch (e) {}
  }

  function initRealtime() {
    if (liveSocket) return;
    var token = getToken();
    if (!token) return;
    var config = window.PUBLISTIC_SOCIAL_CONFIG || {};

    if (window.PBLive) {
      try {
        window.PBLive.connect();
        liveSocket = window.PBLive.getSocket();
        if (liveSocket && config.showNotifications !== false) {
          window.PBLive.on('notification:new', receiveLiveNotification);
          window.PBLive.on('connected', function () { refreshNotifications(); });
        }
        window.PBLive.on('chat:notification', function (payload) {
          refreshNotifications();
          if (payload && payload.count) {
            toast('Ubutumwa bushya muri chat.', 'ok');
          }
        });
        return;
      } catch (e) {
        liveSocket = null;
      }
    }

    if (typeof window.io !== 'function') return;
    try {
      liveSocket = window.io({ auth: { token: token } });
      // Pages with their own notification dropdown handle the live feed there.
      if (config.showNotifications !== false) {
        liveSocket.on('notification:new', receiveLiveNotification);
        liveSocket.on('connect', function () { refreshNotifications(); });
      }
      liveSocket.on('chat:notification', function (payload) {
        refreshNotifications();
        if (payload && payload.count) {
          toast('Ubutumwa bushya muri chat.', 'ok');
        }
      });
    } catch (e) {
      console.warn('Live notifications unavailable:', e);
      liveSocket = null;
    }
  }

  // ============================================
  // 2. FRIENDS PANEL
  // ============================================
  function friendsTabHTML() {
    return '<div class="pbs-tabs">' +
      '<button class="pbs-tab active" data-pbs-action="friends-tab" data-pbs-tab="friends">' + icon('users') + ' Inshuti / Friends</button>' +
      '<button class="pbs-tab" data-pbs-action="friends-tab" data-pbs-tab="requests">' + icon('box') + ' Icyifashisho / Requests</button>' +
      '<button class="pbs-tab" data-pbs-action="friends-tab" data-pbs-tab="suggestions">' + icon('search') + ' Shakisha / Suggestions</button>' +
    '</div>';
  }

  function friendRowHTML(f) {
    var u = f.otherUser || f || {};
    var loc = u.location ? '<span class="pbs-person-loc">' + icon('mapPin') + ' ' + esc(u.location) + '</span>' : '';
    return '<div class="pbs-person">' +
      avatarHTML({ avatar: u.avatar, name: u.name }, 46) +
      '<div class="pbs-person-info">' +
        '<p class="pbs-person-name">' + esc(u.name || 'Umuntu') + ' ' + roleBadge(u.role) + '</p>' +
        (u.businessName ? '<p class="pbs-person-biz">' + esc(u.businessName) + '</p>' : '') +
        loc +
      '</div>' +
      '<div class="pbs-btns">' +
        '<button class="pbs-btn pbs-btn-primary" data-pbs-action="open-dm" data-pbs-user-id="' + esc(u.id) + '" data-pbs-user-name="' + esc(u.name || '') + '">' + icon('chat') + ' Chat</button>' +
        '<button class="pbs-btn pbs-btn-red" data-pbs-action="remove-friend" data-pbs-friend-id="' + esc(f.id) + '">' + icon('trash') + ' Remove</button>' +
      '</div>' +
    '</div>';
  }

  function requestRowHTML(r) {
    var s = r.sender || {};
    return '<div class="pbs-person">' +
      avatarHTML({ avatar: s.avatar, name: s.name }, 46) +
      '<div class="pbs-person-info">' +
        '<p class="pbs-person-name">' + esc(s.name || 'Umuntu') + ' ' + roleBadge(s.role) + '</p>' +
        (s.businessName ? '<p class="pbs-person-biz">' + esc(s.businessName) + '</p>' : '') +
        '<span class="pbs-notif-time">' + timeAgo(r.createdAt) + '</span>' +
      '</div>' +
      '<div class="pbs-btns">' +
        '<button class="pbs-btn pbs-btn-green" data-pbs-action="accept-request" data-pbs-request-id="' + esc(r.id) + '">' + icon('check') + ' Accept</button>' +
        '<button class="pbs-btn pbs-btn-red" data-pbs-action="decline-request" data-pbs-request-id="' + esc(r.id) + '">' + icon('close') + ' Decline</button>' +
      '</div>' +
    '</div>';
  }

  function suggestionRowHTML(s) {
    var loc = s.location ? '<span class="pbs-person-loc">' + icon('mapPin') + ' ' + esc(s.location) + '</span>' : '';
    return '<div class="pbs-person">' +
      avatarHTML({ avatar: s.avatar, name: s.name }, 46) +
      '<div class="pbs-person-info">' +
        '<p class="pbs-person-name">' + esc(s.name || 'Umuntu') + ' ' + roleBadge(s.role) + '</p>' +
        (s.businessName ? '<p class="pbs-person-biz">' + esc(s.businessName) + '</p>' : '') +
        loc +
      '</div>' +
      '<div class="pbs-btns">' +
        '<button class="pbs-btn" data-pbs-action="open-dm" data-pbs-user-id="' + esc(s.id) + '" data-pbs-user-name="' + esc(s.name || '') + '">' + icon('chat') + ' Chat</button>' +
        '<button class="pbs-btn pbs-btn-primary" data-pbs-action="send-request" data-pbs-receiver-id="' + esc(s.id) + '">' + icon('plus') + ' Request</button>' +
      '</div>' +
    '</div>';
  }

  function friendSearchBarHTML() {
    return '<div class="pbs-searchbar">' +
      '<div class="pbs-search-input">' + (icon('search') || '') +
        '<input id="pbsFriendSearch" type="text" placeholder="Shakisha inshuti cyangwa ubucuruzi..." autocomplete="off">' +
      '</div>' +
      '<select id="pbsRoleFilter" class="pbs-search-role" title="Umutekano">' +
        '<option value="ALL">Bose</option>' +
        '<option value="SELLER">Abacuruzi</option>' +
        '<option value="CLIENT">Abakiriya</option>' +
      '</select>' +
      '<button class="pbs-btn pbs-btn-primary" data-pbs-action="friend-search">' + icon('search') + ' Shakisha</button>' +
      '<button class="pbs-btn pbs-btn-reset" data-pbs-action="friend-search-clear" title="Eregura" style="display:none">' + icon('close') + '</button>' +
      '</div>';
  }

  function searchResultRowHTML(s) {
    var loc = s.location ? '<span class="pbs-person-loc">' + icon('mapPin') + ' ' + esc(s.location) + '</span>' : '';
    var btns = '';
    if (s.relationStatus === 'accepted') {
      btns = '<button class="pbs-btn pbs-btn-primary" data-pbs-action="open-dm" data-pbs-user-id="' + esc(s.id) + '" data-pbs-user-name="' + esc(s.name || '') + '">' + icon('chat') + ' Chat</button>' +
        '<button class="pbs-btn pbs-btn-red" data-pbs-action="remove-friend" data-pbs-friend-id="' + esc(s.relationId) + '">' + icon('trash') + ' Remove</button>';
    } else if (s.relationStatus === 'pending') {
      btns = '<button class="pbs-btn" data-pbs-action="open-dm" data-pbs-user-id="' + esc(s.id) + '" data-pbs-user-name="' + esc(s.name || '') + '">' + icon('chat') + ' Chat</button>' +
        '<span class="pbs-badge-pending">' + icon('clock') + ' Pending</span>';
    } else {
      btns = '<button class="pbs-btn" data-pbs-action="open-dm" data-pbs-user-id="' + esc(s.id) + '" data-pbs-user-name="' + esc(s.name || '') + '">' + icon('chat') + ' Chat</button>' +
        '<button class="pbs-btn pbs-btn-primary" data-pbs-action="send-request" data-pbs-receiver-id="' + esc(s.id) + '">' + icon('plus') + ' Request</button>';
    }
    return '<div class="pbs-person">' +
      avatarHTML({ avatar: s.avatar, name: s.name }, 46) +
      '<div class="pbs-person-info">' +
        '<p class="pbs-person-name">' + esc(s.name || 'Umuntu') + ' ' + roleBadge(s.role) + '</p>' +
        (s.businessName ? '<p class="pbs-person-biz">' + esc(s.businessName) + '</p>' : '') +
        loc +
      '</div>' +
      '<div class="pbs-btns">' + btns + '</div>' +
    '</div>';
  }

  function renderFriendsTab(tab) {
    var box = document.getElementById('pbsFriendsTab');
    if (!box) return;
    box.innerHTML = pbsLoading(tab === 'friends' ? 'Kurura inshuti...' : tab === 'requests' ? 'Kurura icyifashisho...' : 'Kurura ibyifuzo...');
    document.querySelectorAll('.pbs-tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-pbs-tab') === tab);
    });

    // Suggestions tab doubles as "find real friends": search bar + suggestions.
    if (tab === 'suggestions') {
      box.innerHTML = friendSearchBarHTML() + '<div id="pbsFriendResults">' + pbsLoading('Kurura ibyifuzo...') + '</div>';
      if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(box);
      var se = document.getElementById('pbsFriendSearch');
      if (se) {
        se.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') searchFriends();
        });
        setTimeout(function () { se.focus(); }, 100);
      }
      var rf = document.getElementById('pbsRoleFilter');
      if (rf) {
        rf.addEventListener('change', function () {
          var activeSearch = document.querySelector('[data-pbs-action="friend-search-clear"]');
          if (activeSearch && activeSearch.style.display !== 'none') searchFriends();
          else loadFriendsSuggestions();
        });
      }
      loadFriendsSuggestions();
      return;
    }

    var url = tab === 'requests' ? '/api/friends/requests' : '/api/friends';

    fetch(url, { headers: authHeaders() })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data) throw new Error('Empty');
        var items = tab === 'requests' ? (data.requests || []) : (data.friends || []);

        if (!items.length) {
          box.innerHTML = pbsEmpty(
            'users',
            tab === 'friends' ? 'Ntar inshuti ufite natangura kuganira. Kanda "Shakisha / Suggestions"!' : 'Nta cyifashisho abandi bakwohereje.'
          );
          return;
        }

        box.innerHTML = '<div class="pbs-card">' + items.map(tab === 'friends' ? friendRowHTML : requestRowHTML).join('') + '</div>';
        if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(box);
      })
      .catch(function (err) {
        box.innerHTML = pbsEmpty('sad', 'Byanze gukurura inshuti: ' + esc(err.message || ''), '');
      });
  }

  // Load the default seller-first suggestions into the results container.
  async function loadFriendsSuggestions() {
    var box = document.getElementById('pbsFriendResults');
    if (!box) return;
    box.innerHTML = pbsLoading('Kurura ibyifuzo...');
    var roleFilter = document.getElementById('pbsRoleFilter');
    var role = roleFilter ? roleFilter.value : 'ALL';
    var url = '/api/friends/suggestions' + (role && role !== 'ALL' ? '?role=' + encodeURIComponent(role) : '');
    try {
      var res = await fetch(url, { headers: authHeaders() });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Byanze');
      var items = data.suggestions || [];
      var reset = document.querySelector('[data-pbs-action="friend-search-clear"]');
      if (reset) reset.style.display = 'none';
      if (!items.length) {
        box.innerHTML = pbsEmpty('users', 'Nibyifuzo bishya ubu. Shakisha inshuti muri search!');
        return;
      }
      box.innerHTML = '<div class="pbs-card">' + items.map(suggestionRowHTML).join('') + '</div>';
      if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(box);
    } catch (err) {
      box.innerHTML = pbsEmpty('sad', 'Byanze gukurura ibyifuzo: ' + esc(err.message || ''), '');
    }
  }

  // Search real friends by name / business / location, then render result rows.
  async function searchFriends() {
    var box = document.getElementById('pbsFriendResults');
    if (!box) return;
    var q = (document.getElementById('pbsFriendSearch') || {}).value || '';
    var role = (document.getElementById('pbsRoleFilter') || {}).value || 'ALL';
    if (!q.trim()) { loadFriendsSuggestions(); return; }
    box.innerHTML = pbsLoading('Urashakisha ' + esc(q.trim()) + '...');
    var url = '/api/friends/search?q=' + encodeURIComponent(q.trim()) + '&role=' + encodeURIComponent(role);
    try {
      var res = await fetch(url, { headers: authHeaders() });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Byanze');
      var items = data.results || [];
      var reset = document.querySelector('[data-pbs-action="friend-search-clear"]');
      if (reset) reset.style.display = 'inline-flex';
      if (!items.length) {
        box.innerHTML = pbsEmpty('search', 'Ntamuntu wabonetse. Gerageza izindi nyito cyangwa indi ngombwa.');
        return;
      }
      box.innerHTML = '<div class="pbs-card">' + items.map(searchResultRowHTML).join('') + '</div>';
      if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(box);
    } catch (err) {
      box.innerHTML = pbsEmpty('sad', 'Byanze gushakisha: ' + esc(err.message || ''), '');
    }
  }

  function showFriendsSection() {
    setMain(
      '<div class="pbs-section">' +
        '<div class="pbs-sec-head">' +
          '<div><h1>' + icon('users') + ' Inshuti</h1><p>Friends &amp; networks mu bucuruzi bwawe.</p></div>' +
        '</div>' +
        friendsTabHTML() +
        '<div id="pbsFriendsTab">' + pbsLoading('Kurura...') + '</div>' +
      '</div>'
    );
    renderFriendsTab('friends');
  }

  function initFriends() {
    // Friends panel uses click delegation (bound in init()); nothing to pre-render.
  }

  // --- Friend actions (async, refetch the active tab afterwards) ---
  function refreshActiveFriendsTab() {
    var active = document.querySelector('.pbs-tab.active');
    var tab = active ? active.getAttribute('data-pbs-tab') : 'friends';
    renderFriendsTab(tab || 'friends');
  }

  async function sendFriendRequest(receiverId) {
    var btn = document.querySelector('[data-pbs-action="send-request"][data-pbs-receiver-id="' + receiverId + '"]');
    if (btn) busyBtn(btn, 'Kohereza...');
    try {
      var res = await fetch('/api/friends/request', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({ receiverId: receiverId })
      });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Byanze');
      toast('Icyifuzo cyatanzwe!', 'ok');
      refreshActiveFriendsTab();
    } catch (err) {
      if (btn) unbusyBtn(btn);
      toast(err.message || 'Byanze kohereza icyifuzo', 'err');
    }
  }

  async function acceptFriendRequest(id) {
    var btn = document.querySelector('[data-pbs-action="accept-request"][data-pbs-request-id="' + id + '"]');
    if (btn) busyBtn(btn, 'Yemeranya...');
    try {
      var res = await fetch('/api/friends/accept/' + id, { method: 'PUT', headers: authHeaders() });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Byanze');
      toast('Yakiriwe! Ubu ni inshuti.', 'ok');
      refreshActiveFriendsTab();
    } catch (err) {
      if (btn) unbusyBtn(btn);
      toast(err.message || 'Byanze kwakira', 'err');
    }
  }

  async function declineFriendRequest(id) {
    var btn = document.querySelector('[data-pbs-action="decline-request"][data-pbs-request-id="' + id + '"]');
    if (btn) busyBtn(btn, 'Bira...');
    try {
      var res = await fetch('/api/friends/decline/' + id, { method: 'PUT', headers: authHeaders() });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Byanze');
      toast('Icyifuzo cyanzwe.', 'ok');
      refreshActiveFriendsTab();
    } catch (err) {
      if (btn) unbusyBtn(btn);
      toast(err.message || 'Byanze kunanga', 'err');
    }
  }

  async function removeFriend(id) {
    if (!confirm('Ushaka gukuraho inshuti?')) return;
    try {
      var res = await fetch('/api/friends/' + id, { method: 'DELETE', headers: authHeaders() });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Byanze');
      toast('Yakuweho.', 'ok');
      refreshActiveFriendsTab();
    } catch (err) {
      toast(err.message || 'Byanze gukuramo', 'err');
    }
  }

  // ============================================
  // 3. DM CHAT INTEGRATION
  // ============================================
  function openDM(targetUserId, targetUserName) {
    var me = getUser();
    if (!me || !me.id || targetUserId == null) return;
    var left = String(me.id);
    var right = String(targetUserId);
    var room = 'dm-' + [left, right].sort().join('-');

    var win = document.getElementById('pbChatWindow');
    var toggleBtn = document.getElementById('pbChatToggle');
    if (win && toggleBtn && win.style.display === 'none') {
      toggleBtn.click();
    }

    if (typeof window.__pbOpenConv === 'function') {
      try { window.__pbOpenConv(room); } catch (e) { console.error('openConv:', e); }
    }

    var apply = function () {
      var t = document.getElementById('pbChatTitle');
      if (t) t.textContent = targetUserName || 'Ubutumwa bwite';
      var s = document.getElementById('pbChatSub');
      if (s) s.textContent = targetUserName ? 'Ubutumwa bwite na ' + targetUserName : 'Ubutumwa bwite (DM)';
    };
    apply();
    setTimeout(apply, 90);
    setTimeout(apply, 400);

    var thread = document.getElementById('pbThread');
    var list = document.getElementById('pbConvList');
    if (thread) { thread.style.display = 'flex'; thread.style.flexDirection = 'column'; }
    if (list) list.style.display = 'none';
  }

  // ============================================
  // 4. SOCIAL FEED
  // ============================================
  function feedMediaHTML(p) {
    var img = p.imageUrl || '';
    var vid = p.videoUrl || '';
    var u = p.user || p.author || {};
    var overlay = '<span class="pbs-media-avatar" style="position:absolute;top:10px;right:10px;z-index:2;pointer-events:none">' + avatarHTML({ avatar: u.avatar, name: u.name }, 34) + '</span>';
    if (vid) {
      return '<div style="position:relative">' + overlay + '<video class="pbs-feed-media" src="' + esc(vid) + '" controls preload="metadata" playsinline poster="' + esc(img) + '"></video></div>';
    }
    if (img) {
      return '<div style="position:relative">' + overlay + '<img class="pbs-feed-media" src="' + esc(img) + '" loading="lazy" alt="' + esc(p.title || '') + '" onerror="this.style.display=\'none\'"></div>';
    }
    return '';
  }

  function feedActionsHTML(p) {
    var c = p._count || {};
    var likes = c.likes || 0;
    var comments = c.comments || 0;
    var reposts = c.reposts || 0;
    var pid = esc(p.id);
    return '<div class="pbs-actions">' +
      '<button class="pbs-btn pbs-like' + (p.likedByMe ? ' active' : '') + '" data-pbs-action="feed-like" data-pbs-post-id="' + pid + '">' +
        icon('heart') + '<span>' + likes + '</span>' +
      '</button>' +
      '<button class="pbs-btn" data-pbs-action="feed-comments" data-pbs-post-id="' + pid + '">' +
        icon('message') + '<span>' + comments + '</span>' +
      '</button>' +
      '<button class="pbs-btn pbs-repost' + (p.repostedByMe ? ' active' : '') + '" data-pbs-action="feed-repost" data-pbs-post-id="' + pid + '">' +
        icon('share') + '<span>' + reposts + '</span>' +
      '</button>' +
    '</div>';
  }

  function feedCommentsHTML(p) {
    var me = getUser() || {};
    return '<div class="pbs-comments" data-post-id="' + esc(p.id) + '" data-loaded="0">' +
      '<div class="pbs-comment-list"></div>' +
      '<div class="pbs-comment-form">' +
        avatarHTML({ avatar: me.avatar, name: me.name }, 30) +
        '<input type="text" placeholder="Andika igitekerezo..." maxlength="500" data-pbs-comment-input="' + esc(p.id) + '">' +
        '<button class="pbs-btn pbs-btn-primary" data-pbs-action="feed-comment" data-pbs-post-id="' + esc(p.id) + '">' + icon('send') + '</button>' +
      '</div>' +
    '</div>';
  }

  function feedCardHTML(p) {
    var u = p.user || p.author || {};
    var biz = u.businessName || '';
    var me = getUser() || {};
    var isFollowing = feedFollowed.has(String(u.id || ''));
    var followBtn = (u.id && u.role === 'SELLER' && String(u.id) !== String(me.id))
      ? '<button class="pbs-btn pbs-btn-sm' + (isFollowing ? '' : ' pbs-btn-primary') + '" data-pbs-action="feed-follow" data-pbs-seller-id="' + esc(u.id) + '">' +
          (isFollowing ? 'Following' : 'Follow') +
        '</button>'
      : '';
    var chatBtn = (u.id && String(u.id) !== String(me.id))
      ? '<button class="pbs-btn pbs-btn-sm" data-pbs-action="open-dm" data-pbs-user-id="' + esc(u.id) + '" data-pbs-user-name="' + esc(u.name || '') + '" title="Ubutumwa">' + icon('chat') + '</button>'
      : '';
    var head = '<div class="pbs-feed-head">' +
      avatarHTML({ avatar: u.avatar, name: u.name }, 42) +
      '<div class="pbs-person-info">' +
        '<p class="pbs-person-name">' + esc(u.name || 'Umuntu') + ' ' + roleBadge(u.role) + '</p>' +
        (biz ? '<p class="pbs-person-biz">' + esc(biz) + '</p>' : '') +
        '<span class="pbs-feed-time">' + icon('clock') + ' ' + timeAgo(p.createdAt) + '</span>' +
      '</div>' +
      '<div class="pbs-feed-head-actions">' + followBtn + chatBtn + '</div>' +
    '</div>';

    var body = feedMediaHTML(p) +
      '<div class="pbs-feed-body">' +
        (p.title ? '<h3 class="pbs-feed-title">' + esc(p.title) + '</h3>' : '') +
        '<p class="pbs-feed-cap">' + esc(p.caption || p.captionText || '') + '</p>' +
      '</div>';

    return '<div class="pbs-feed-card" data-feed-card="' + esc(p.id) + '">' +
      head + body + feedActionsHTML(p) + feedCommentsHTML(p) +
    '</div>';
  }

  function commentRowHTML(c) {
    var u = c.user || c.author || {};
    var name = u.name || 'Umuntu';
    return '<div class="pbs-comment-item">' +
      avatarHTML({ avatar: u.avatar, name: name }, 28) +
      '<div class="pbs-comment-bubble">' +
        '<p class="pbs-comment-name">' + esc(name) + '</p>' +
        '<p class="pbs-comment-text">' + esc(c.text || '') + '</p>' +
        '<span class="pbs-comment-time">' + timeAgo(c.createdAt) + '</span>' +
      '</div>' +
    '</div>';
  }

  function loadComments(postId, box) {
    if (!box) return;
    var list = box.querySelector('.pbs-comment-list');
    if (!list) return;
    list.innerHTML = pbsLoading('Kurura igitekerezo...');
    fetch('/api/interactions/posts/' + encodeURIComponent(postId) + '/comments', { headers: authHeaders() })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data) throw new Error('Empty');
        var comments = Array.isArray(data) ? data : (data.comments || []);
        box.setAttribute('data-loaded', '1');
        list.innerHTML = comments.length
          ? comments.map(commentRowHTML).join('')
          : '<div class="pbs-empty" style="padding:14px"><p>Nta gitekerezo. Andika icyawe!</p></div>';
        if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(list);
      })
      .catch(function (err) {
        box.setAttribute('data-loaded', '1');
        list.innerHTML = '<div class="pbs-empty" style="padding:14px"><p>Byanze gukurura igitekerezo: ' + esc(err.message || '') + '</p></div>';
      });
  }

  function feedBtn(postId, action) {
    return document.querySelector('[data-pbs-action="' + action + '"][data-pbs-post-id="' + postId + '"]');
  }

  function pulse(el) {
    if (!el) return;
    el.classList.remove('pbs-pulse');
    void el.offsetWidth;
    el.classList.add('pbs-pulse');
  }

  function setFeedSpan(btn, n) {
    var s = btn ? btn.querySelector('span') : null;
    if (s) s.textContent = n;
  }

  async function toggleLike(postId) {
    var btn = feedBtn(postId, 'feed-like');
    if (!btn) return;
    var hadActive = btn.classList.contains('active');
    btn.disabled = true;
    try {
      var res = await fetch('/api/interactions/posts/' + encodeURIComponent(postId) + '/like', {
        method: 'POST', headers: authHeaders()
      });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Byanze');
      var liked = data.liked != null ? data.liked : !hadActive;
      var n = data.count != null ? data.count : (data.likes != null ? data.likes : null);
      if (n == null) {
        var cur = parseInt((btn.querySelector('span') || {}).textContent || '0', 10) || 0;
        n = Math.max(0, cur + (liked ? 1 : -1));
      }
      btn.classList.toggle('active', !!liked);
      setFeedSpan(btn, n);
      pulse(btn);
    } catch (err) {
      toast(err.message || 'Byanze gukunda', 'err');
    } finally {
      btn.disabled = false;
    }
  }

  async function toggleRepost(postId) {
    var btn = feedBtn(postId, 'feed-repost');
    if (!btn) return;
    var hadActive = btn.classList.contains('active');
    btn.disabled = true;
    try {
      var res = await fetch('/api/interactions/posts/' + encodeURIComponent(postId) + '/repost', {
        method: 'POST', headers: authHeaders()
      });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Byanze');
      var reposted = data.reposted != null ? data.reposted : !hadActive;
      var n = data.count != null ? data.count : (data.reposts != null ? data.reposts : null);
      if (n == null) {
        var cur = parseInt((btn.querySelector('span') || {}).textContent || '0', 10) || 0;
        n = Math.max(0, cur + (reposted ? 1 : -1));
      }
      btn.classList.toggle('active', !!reposted);
      setFeedSpan(btn, n);
      pulse(btn);
    } catch (err) {
      toast(err.message || 'Byanze gusangiza', 'err');
    } finally {
      btn.disabled = false;
    }
  }

  function toggleComments(postId) {
    var box = document.querySelector('.pbs-comments[data-post-id="' + postId + '"]');
    if (!box) return;
    var willOpen = !box.classList.contains('open');
    box.classList.toggle('open');
    if (willOpen && box.getAttribute('data-loaded') !== '1') loadComments(postId, box);
  }

  async function submitComment(postId) {
    var input = document.querySelector('[data-pbs-comment-input="' + postId + '"]');
    var text = input ? input.value.trim() : '';
    if (!text) { toast('Andika igitekerezo mbere.', 'err'); return; }
    var btn = feedBtn(postId, 'feed-comment');
    if (btn) busyBtn(btn);
    try {
      var res = await fetch('/api/interactions/posts/' + encodeURIComponent(postId) + '/comment', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({ text: text })
      });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Byanze');
      var box = document.querySelector('.pbs-comments[data-post-id="' + postId + '"]');
      if (box) {
        box.classList.add('open');
        box.setAttribute('data-loaded', '1');
        var list = box.querySelector('.pbs-comment-list');
        var comment = (data && data.id) ? data : (data.comment || { text: text, user: getUser() || {}, createdAt: new Date().toISOString() });
        if (list) {
          var placeholder = list.querySelector('.pbs-empty');
          if (placeholder) placeholder.remove();
          list.insertAdjacentHTML('beforeend', commentRowHTML(comment));
          list.scrollTop = list.scrollHeight;
        }
      }
      var cbtn = feedBtn(postId, 'feed-comments');
      if (cbtn) {
        var cur = parseInt((cbtn.querySelector('span') || {}).textContent || '0', 10) || 0;
        setFeedSpan(cbtn, cur + 1);
        pulse(cbtn);
      }
      if (input) input.value = '';
      toast('Igitekerezo cyanditswe.', 'ok');
    } catch (err) {
      toast(err.message || 'Byanze kwandika igitekerezo', 'err');
    } finally {
      if (btn) unbusyBtn(btn);
    }
  }

  var ACTIVITY_ICONS = {
    like: 'heart', comment: 'message', repost: 'share', order: 'box',
    follow: 'users', product_comment: 'message', friend_request: 'users'
  };

  function statCardHTML(value, label, warn) {
    return '<div class="pbs-stat' + (warn ? ' warn' : '') + '">' +
      '<span class="pbs-stat-n">' + Number(value || 0) + '</span>' +
      '<span class="pbs-stat-l">' + esc(label) + '</span>' +
    '</div>';
  }

  function activityRowHTML(item) {
    return '<a class="pbs-activity" href="' + esc(item.link || '#') + '">' +
      '<span class="pbs-activity-ic">' + icon(ACTIVITY_ICONS[item.type] || 'sparkles') + '</span>' +
      '<div class="pbs-activity-body">' +
        '<p class="pbs-activity-title">' + esc(item.title || '') + '</p>' +
        (item.message ? '<p class="pbs-activity-msg">' + esc(item.message) + '</p>' : '') +
        '<span class="pbs-activity-time">' + timeAgo(item.at) + '</span>' +
      '</div>' +
    '</a>';
  }

  function filteredFeedPosts() {
    var me = getUser() || {};
    return feedPosts.filter(function (post) {
      var author = post.user || post.author || {};
      if (feedFilter === 'media') return Boolean(post.imageUrl || post.videoUrl);
      if (feedFilter === 'sellers') return author.role === 'SELLER';
      if (feedFilter === 'mine') return String(author.id || '') === String(me.id || '');
      return true;
    });
  }

  function renderFeedList() {
    var list = document.getElementById('pbsFeedList');
    if (!list) return;

    if (!feedPosts.length) {
      list.innerHTML = pbsEmpty('sparkles', 'Nta bintu bishya muri feed ubu. Shyiraho post yawe mbere!');
      return;
    }

    var posts = filteredFeedPosts();
    if (!posts.length) {
      list.innerHTML = pbsEmpty('search', 'Nta posts zihuye nicyo wahisemo.');
      return;
    }

    list.innerHTML = '<div class="pbs-feed">' + posts.map(feedCardHTML).join('') + '</div>';
    if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(list);
  }

  function renderFeedSide() {
    var side = document.getElementById('pbsFeedSide');
    if (!side) return;

    if (!feedStats) {
      side.innerHTML = '';
      return;
    }

    var stats =
      '<div class="pbs-side-card">' +
        '<div class="pbs-side-head">' +
          '<h3 class="pbs-side-title">' + icon('sparkles') + ' Uko ubucuruzi buhagaze</h3>' +
        '</div>' +
        '<div class="pbs-stat-grid">' +
          statCardHTML(feedStats.pendingOrders, 'Orders zitegereje', feedStats.pendingOrders > 0) +
          statCardHTML(feedStats.followers, 'Abakurikira') +
          statCardHTML(feedStats.postLikes, 'Likes ku posts') +
          statCardHTML(feedStats.productComments, 'Comments ku bicuruzwa') +
          statCardHTML(feedStats.pendingFriendRequests, 'Ibisabwa ubuhamya', feedStats.pendingFriendRequests > 0) +
          statCardHTML(feedStats.unreadNotifications, 'Amatangazo mashya', feedStats.unreadNotifications > 0) +
        '</div>' +
      '</div>';

    var activityHtml = feedActivity.length
      ? feedActivity.map(activityRowHTML).join('')
      : '<div class="pbs-empty" style="padding:22px"><p>Nta bikorwa bishya. Sangiza ibicuruzwa cyangwa post kugira ngo abakiriya bagire icyo bakora.</p></div>';

    side.innerHTML = stats +
      '<div class="pbs-side-card">' +
        '<div class="pbs-side-head">' +
          '<h3 class="pbs-side-title">' + icon('clock') + ' Ibikorwa bya vuba</h3>' +
        '</div>' +
        activityHtml +
      '</div>';

    if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(side);
  }

  function setFeedFilter(filter) {
    feedFilter = filter || 'all';
    document.querySelectorAll('[data-pbs-action="feed-filter"]').forEach(function (chip) {
      chip.classList.toggle('active', chip.getAttribute('data-filter') === feedFilter);
    });
    renderFeedList();
  }

  function paintFollowButtons(sellerId, following) {
    document.querySelectorAll('[data-pbs-action="feed-follow"][data-pbs-seller-id="' + sellerId + '"]').forEach(function (btn) {
      btn.textContent = following ? 'Following' : 'Follow';
      btn.classList.toggle('pbs-btn-primary', !following);
      btn.disabled = false;
    });
  }

  async function toggleFeedFollow(sellerId) {
    if (!sellerId) return;
    var following = feedFollowed.has(String(sellerId));
    document.querySelectorAll('[data-pbs-action="feed-follow"][data-pbs-seller-id="' + sellerId + '"]').forEach(function (btn) {
      btn.disabled = true;
    });

    try {
      var res = await fetch('/api/client/sellers/' + encodeURIComponent(sellerId) + '/follow', {
        method: 'POST', headers: authHeaders()
      });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Byanze gukurikira');
      if (data.following) feedFollowed.add(String(sellerId));
      else feedFollowed.delete(String(sellerId));
      paintFollowButtons(sellerId, Boolean(data.following));
      toast(data.following ? 'Ubu urakurikira uyu mucuruzi.' : 'Ntukimukurikira.', 'ok');
    } catch (err) {
      paintFollowButtons(sellerId, following);
      toast(err.message || 'Byanze gukurikira', 'err');
    }
  }

  function loadFeed() {
    var list = document.getElementById('pbsFeedList');
    if (!list || feedLoading) return;
    feedLoading = true;
    list.innerHTML = pbsLoading('Kurura feed n\'ibikorwa...');

    var me = getUser() || {};
    var feedRequest = fetch('/api/interactions/feed', { headers: authHeaders() })
      .then(function (res) { return res.json(); });
    var followingRequest = fetch('/api/client/following', { headers: authHeaders() })
      .then(function (res) { return res.json(); })
      .catch(function () { return { sellerIds: [] }; });
    var activityRequest = me.role !== 'CLIENT'
      ? fetch('/api/dashboard/feed', { headers: authHeaders() })
          .then(function (res) { return res.json(); })
          .catch(function () { return null; })
      : Promise.resolve(null);

    Promise.all([feedRequest, followingRequest, activityRequest])
      .then(function (results) {
        var feedData = results[0];
        var followingData = results[1];
        var activityData = results[2];

        if (!feedData) throw new Error('Empty');
        feedPosts = Array.isArray(feedData) ? feedData : (feedData.posts || []);
        feedFollowed = new Set((followingData && followingData.sellerIds) || []);
        feedStats = activityData && activityData.stats ? activityData.stats : null;
        feedActivity = activityData && Array.isArray(activityData.activity) ? activityData.activity : [];

        renderFeedList();
        renderFeedSide();
      })
      .catch(function (err) {
        if (list) list.innerHTML = pbsEmpty('sad', 'Feed ntishoboye gukururwa: ' + esc(err.message || ''), 'refresh-feed');
      })
      .finally(function () { feedLoading = false; });
  }

  function renderFeed() {
    var me = getUser() || {};
    var isSeller = me.role !== 'CLIENT';
    var chips = [
      { key: 'all', label: 'Byose' },
      { key: 'media', label: 'Ifoto / Video' },
      { key: 'sellers', label: 'Abacuruzi' },
      { key: 'mine', label: 'Ibyanjye' }
    ].map(function (chip) {
      return '<button class="pbs-chip' + (feedFilter === chip.key ? ' active' : '') + '" data-pbs-action="feed-filter" data-filter="' + chip.key + '">' + esc(chip.label) + '</button>';
    }).join('');

    setMain(
      '<div class="pbs-section" style="max-width:1120px">' +
        '<div class="pbs-sec-head">' +
          '<div><h1>' + icon('sparkles') + ' Ibyabaye / Feed</h1>' +
          '<p>Ibyo abacuruzi n\'abakiriya bapostoye, hamwe n\'ibikorwa byawe bya vuba.</p></div>' +
          '<button class="pbs-btn pbs-btn-primary" data-pbs-action="refresh-feed">' + icon('spinner') + ' Refresh</button>' +
        '</div>' +
        '<div class="pbs-feed-layout">' +
          '<div class="pbs-feed-main">' +
            '<div class="pbs-feed-toolbar">' + chips + '</div>' +
            '<div id="pbsFeedList">' + pbsLoading('Kurura feed...') + '</div>' +
          '</div>' +
          (isSeller ? '<div class="pbs-feed-side" id="pbsFeedSide"></div>' : '') +
        '</div>' +
      '</div>'
    );
    loadFeed();
  }

  // ============================================
  // CLICK DELEGATION (all pbs-* actions)
  // ============================================
  function bindDelegation() {
    if (bound) return;
    bound = true;

    // Click delegation for data-pbs-action elements
    document.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-pbs-action]') : null;
      if (!el) return;
      var action = el.getAttribute('data-pbs-action');
      if (!action) return;

      switch (action) {
        case 'toggle-notif':
          e.stopPropagation();
          toggleNotifDrop();
          break;
        case 'close-notif':
          e.preventDefault();
          closeNotifDrop();
          break;
        case 'mark-all':
          busyBtn(el, 'Tangura...');
          markAllRead().then(function () { unbusyBtn(el); });
          break;
        case 'open-notif': {
          var id = el.getAttribute('data-pbs-id');
          var link = el.getAttribute('data-pbs-link');
          if (el.classList.contains('unread')) {
            markNotifRead(id).then(function () {
              if (link) window.location.href = link;
            });
          } else if (link) {
            e.preventDefault();
            window.location.href = link;
          }
          break;
        }
        case 'load-all-notif':
          e.preventDefault();
          toggleAllNotifications();
          break;
        case 'delete-notif':
          e.preventDefault();
          e.stopPropagation();
          deleteNotification(el.getAttribute('data-pbs-id'));
          break;
        case 'friends-tab': {
          var tab = el.getAttribute('data-pbs-tab') || 'friends';
          renderFriendsTab(tab);
          break;
        }
        case 'friend-search':
          searchFriends();
          break;
        case 'friend-search-clear': {
          var si = document.getElementById('pbsFriendSearch');
          if (si) si.value = '';
          loadFriendsSuggestions();
          break;
        }
        case 'open-friends':
          closeNotifDrop();
          showFriendsSection();
          break;
        case 'open-feed':
          closeNotifDrop();
          renderFeed();
          break;
        case 'refresh-feed':
          closeNotifDrop();
          loadFeed();
          break;
        case 'open-dm': {
          var uid = el.getAttribute('data-pbs-user-id');
          var uname = el.getAttribute('data-pbs-user-name');
          openDM(uid, uname);
          break;
        }
        case 'remove-friend': {
          var fid = el.getAttribute('data-pbs-friend-id');
          removeFriend(fid);
          break;
        }
        case 'accept-request': {
          var aId = el.getAttribute('data-pbs-request-id');
          acceptFriendRequest(aId);
          break;
        }
        case 'decline-request': {
          var dId = el.getAttribute('data-pbs-request-id');
          declineFriendRequest(dId);
          break;
        }
        case 'send-request': {
          var rid = el.getAttribute('data-pbs-receiver-id');
          sendFriendRequest(rid);
          break;
        }
        case 'feed-like': {
          var lId = el.getAttribute('data-pbs-post-id');
          toggleLike(lId);
          break;
        }
        case 'feed-repost': {
          var rId = el.getAttribute('data-pbs-post-id');
          toggleRepost(rId);
          break;
        }
        case 'feed-comments': {
          var cId = el.getAttribute('data-pbs-post-id');
          toggleComments(cId);
          break;
        }
        case 'feed-comment': {
          var sId = el.getAttribute('data-pbs-post-id');
          submitComment(sId);
          break;
        }
        case 'feed-follow': {
          var followId = el.getAttribute('data-pbs-seller-id');
          toggleFeedFollow(followId);
          break;
        }
        case 'feed-filter': {
          setFeedFilter(el.getAttribute('data-filter') || 'all');
          break;
        }
      }
    });

    // Close the notifications dropdown when clicking outside of it
    document.addEventListener('click', function (e) {
      var wrap = document.getElementById('pbsNotif');
      var drop = document.getElementById('pbsNotifDrop');
      if (!wrap || !drop || !drop.classList.contains('open')) return;
      if (wrap.contains(e.target)) return;
      drop.classList.remove('open');
    });

    // Enter key submits a comment from the comment input
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var input = e.target && e.target.matches && e.target.matches('[data-pbs-comment-input]') ? e.target : null;
      if (!input) return;
      e.preventDefault();
      submitComment(input.getAttribute('data-pbs-comment-input'));
    });
  }

  // ============================================
  // FLOAT STACK + INIT
  // ============================================
  function ensureFloats() {
    if (document.getElementById('pbsFloats')) return;
    var wrap = document.createElement('div');
    wrap.id = 'pbsFloats';
    wrap.className = 'pbs-floats';

    // Bell goes in first via renderNotificationsDropdown()
    var config = window.PUBLISTIC_SOCIAL_CONFIG || {};
    var showFriends = config.showFriends !== false;
    var showFeed = config.showFeed !== false;
    var showNotifications = config.showNotifications !== false;
    var friendsBtn = showFriends
      ? '<button class="pbs-fab pbs-fab-secondary" data-pbs-action="open-friends" title="Inshuti / Friends">' +
          (icon('users') || 'F') + '</button>'
      : '';
    var feedBtn = showFeed
      ? '<button class="pbs-fab pbs-fab-secondary" data-pbs-action="open-feed" title="Ibyabaye / Feed">' +
          (icon('sparkles') || 'F') + '</button>'
      : '';

    // Pages that ship their own notification dropdown (the marketplace) turn
    // this module's floating bell off to avoid two bells on one screen.
    wrap.innerHTML = (showNotifications ? renderNotificationsDropdown() : '') + friendsBtn + feedBtn;
    document.body.appendChild(wrap);
  }

  function init() {
    var user = getUser();
    if (!user || !getToken()) return;
    socialUser = user;
    injectStyles();
    ensureFloats();
    bindDelegation();
    var config = window.PUBLISTIC_SOCIAL_CONFIG || {};
    if (config.showNotifications !== false) initNotifications();
    initRealtime();
  }

  // --- Public API ---
  var PublisticSocial = {
    init: init,
    initNotifications: initNotifications,
    initFriends: initFriends,
    refreshNotifications: refreshNotifications,
    renderNotificationsDropdown: renderNotificationsDropdown,
    showFriendsSection: showFriendsSection,
    showFriendsPanel: showFriendsSection,
    initRealtime: initRealtime,
    renderFeed: renderFeed,
    openDM: openDM,
    timeAgo: timeAgo,
    markAllRead: markAllRead,
    markNotifRead: markNotifRead,
    renderFriendsTab: renderFriendsTab,
    loadFeed: loadFeed
  };

  window.PublisticSocial = PublisticSocial;

  // Convenience globals for inline onclick in existing markup/templates
  window.showFriendsSection = showFriendsSection;
  window.renderFeed = renderFeed;
  window.openDM = openDM;
  window.refreshSocialFeed = renderFeed;

  // Init on DOMContentLoaded
  document.addEventListener('DOMContentLoaded', init);
})();