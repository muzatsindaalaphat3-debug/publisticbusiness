// ============================================
// ADMIN PANEL - SUPER COMMAND CENTER
// Full platform management: overview, users,
// orders, posts, media, socials, transactions,
// revenue, subscriptions, live chat, help,
// footer, AI assistant and theme editor.
// ============================================

// --- Auth Helpers ---
function getToken() { return localStorage.getItem('token'); }

function getUser() {
  try { return JSON.parse(localStorage.getItem('user')); } catch (e) { return null; }
}

function authHeaders(json) {
  return {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer ' + getToken()
  };
}

function adminToast(message, isError) {
  var el = document.getElementById('pbAdminToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'pbAdminToast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translate(-50%,20px);z-index:10060;padding:10px 18px;border-radius:999px;background:#0f172a;color:#fff;font-size:13px;font-weight:700;box-shadow:0 18px 40px -14px rgba(0,0,0,.55);opacity:0;pointer-events:none;transition:opacity .2s,transform .2s;max-width:92vw;text-align:center';
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.style.background = isError ? '#991b1b' : '#0f172a';
  el.style.opacity = '1';
  el.style.transform = 'translate(-50%,0)';
  clearTimeout(el._pbAdminTimer);
  el._pbAdminTimer = setTimeout(function () {
    el.style.opacity = '0';
    el.style.transform = 'translate(-50%,20px)';
  }, 2600);
}

function adminCopyLink(button) {
  var url = button.getAttribute('data-channel-url');
  if (!url) return;
  var done = function () {
    var label = button.querySelector('[data-copy-label]');
    if (label) label.textContent = 'Copied';
    adminToast('Channel link copied.');
    setTimeout(function () { if (label) label.textContent = 'Copy'; }, 2200);
  };
  var fail = function () { adminToast('Copy failed. Open the channel and copy its URL manually.', true); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done).catch(fail);
    return;
  }
  var input = document.createElement('textarea');
  input.value = url;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  var ok = false;
  try { ok = document.execCommand('copy'); } catch (error) { ok = false; }
  document.body.removeChild(input);
  if (ok) done(); else fail();
}

function requireAuth() {
  if (!getToken()) { window.location.href = '/login'; return false; }
  return true;
}

function logout() {
  fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = '/login';
}

// --- I18n helper ---
function t(key, fallback) {
  return window.I18n ? window.I18n.t(key, fallback) : (fallback || key);
}

// --- Show/hide loading state on an element ---
function setLoading(el, loading) {
  if (!el) return;
  if (loading) {
    el.dataset.originalText = el.textContent;
    el.disabled = true;
    el.style.opacity = '0.6';
  } else {
    el.disabled = false;
    el.style.opacity = '1';
    if (el.dataset.originalText) el.textContent = el.dataset.originalText;
  }
}

// --- Toast / inline message helper ---
function showMessage(elementId, message, isError) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.textContent = message;
  el.classList.remove('hidden');
  el.classList.toggle('text-red-400', !!isError);
  el.classList.toggle('text-emerald-400', !isError);
  setTimeout(() => el.classList.add('hidden'), 4500);
}

async function readJsonResponse(res, fallbackMessage = 'Unexpected server response') {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  if (!contentType.includes('application/json')) {
    const text = await res.text();
    if (text && text.includes('<!DOCTYPE')) {
      throw new Error('Session expired. Please log in again.');
    }
    throw new Error(text || fallbackMessage);
  }

  const data = await res.json();
  return data;
}

// --- Friendly fetch wrapper that handles auth expiry ---
async function api(url, options) {
  const res = await fetch(url, options || { headers: authHeaders() });
  if (res.status === 401) {
    alert(t('common.error', 'Session expired. Please log in again.'));
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/login';
    throw new Error('Session expired');
  }
  const data = await readJsonResponse(res, 'Unexpected server response');
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

// --- Friendly browser "Failed to fetch" text ---
function friendlyError(err, fallback) {
  const msg = (err && err.message) ? String(err.message) : '';
  if (!msg || /failed to fetch|networkerror|load failed|typeerror/i.test(msg)) {
    return fallback || t('common.error', 'An error occurred. Please try again.');
  }
  return msg;
}

// --- Escape HTML (avoid injected markup) ---
function escapeHtml(str) {
  if (str === undefined || str === null) return '';
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML;
}

// --- Small formatting helpers ---
function fmtMoney(n) { return (Number(n) || 0).toLocaleString(); }
function fmtDate(d) { return d ? new Date(d).toLocaleString() : '-'; }
function fmtAvatar(u, size) {
  const UI = window.PublisticUserUI || {};
  if (UI.avatar) return UI.avatar(u || {}, { size: size || 34, className: 'cc-avatar', fallback: '?' });
  const letter = (u && u.name && u.name[0]) ? u.name[0].toUpperCase() : '?';
  return '<div class="cc-avatar">' + escapeHtml(letter) + '</div>';
}
function badge(label, variant) {
  const v = variant || 'slate';
  return '<span class="cc-badge badge-' + v + '">' + escapeHtml(label) + '</span>';
}
function roleBadge(role) {
  const UI = window.PublisticUserUI || {};
  if (UI.roleBadge) return UI.roleBadge(role, { className: 'cc-badge' });
  const map = { ADMIN: 'gold', SELLER: 'green', CLIENT: 'sky' };
  return badge(role || 'UNKNOWN', map[role] || 'slate');
}
function boolBadge(v, yes) { return v ? badge(yes || 'Yes', 'green') : badge('No', 'slate'); }

// ============================================
// TAB SWITCHING
// ============================================
const TAB_TITLES = {
  overview: 'CONTROL ROOM', users: 'USERS', deleted: 'DELETED USERS', orders: 'ORDERS',
  posts: 'POSTS', products: 'PRODUCTS', media: 'MEDIA', socials: 'SOCIAL ACCOUNTS', transactions: 'TRANSACTIONS',
  revenue: 'REVENUE', subscriptions: 'SUBSCRIPTIONS', chat: 'LIVE CHAT', help: 'HELP MESSAGES',
  footer: 'FOOTER EDITOR', ai: 'AI ASSISTANT', joblog: 'JOBLOG CONTROL', theme: 'APPEARANCE'
};

let activeTab = 'overview';
let chatRefreshTimer = null;
let adminYoutubeSearchTimer = null;

function showTab(tab) {
  activeTab = tab;

  document.querySelectorAll('.cc-nav-link[data-tab]').forEach(el => {
    el.classList.toggle('active', el.dataset.tab === tab);
  });

  document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
  const target = document.getElementById('tab-' + tab);
  if (target) {
    target.classList.remove('hidden');
    target.classList.remove('cc-fade');
    void target.offsetWidth;
    target.classList.add('cc-fade');
  }

  const titleEl = document.getElementById('topbarTitle');
  if (titleEl) titleEl.textContent = TAB_TITLES[tab] || tab.toUpperCase();

  // Keep only the chat poller alive on the chat tab
  if (tab === 'chat') {
    startChatRefresh();
  } else if (chatRefreshTimer) {
    clearInterval(chatRefreshTimer);
    chatRefreshTimer = null;
  }

  const loaders = {
    overview: loadOverview,
    users: loadUsers,
    deleted: loadDeleted,
    orders: loadOrders,
    posts: loadPosts,
    products: loadProducts,
    media: () => { loadMedia(); loadAdminYoutube(); },
    socials: loadSocials,
    transactions: loadTransactions,
    revenue: loadRevenue,
    subscriptions: () => { loadSubscriptions(); loadRate(); },
    chat: loadChatRooms,
    help: loadHelpMessages,
    footer: loadFooter,
    ai: loadThemeInBackground,
    joblog: loadJoblog,
    theme: loadTheme
  };
  if (loaders[tab]) loaders[tab]();
}

// ============================================
// OVERVIEW / CONTROL ROOM
// ============================================
const KPI_ICONS = {
  sellers: '<path stroke-linecap="round" stroke-linejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"/>',
  clients: '<path stroke-linecap="round" stroke-linejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/>',
  products: '<path stroke-linecap="round" stroke-linejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/>',
  subs: '<path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>',
  revenue: '<path stroke-linecap="round" stroke-linejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>',
  orders: '<path stroke-linecap="round" stroke-linejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/>',
  chat: '<path stroke-linecap="round" stroke-linejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/>',
  posts: '<path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>',
  media: '<path stroke-linecap="round" stroke-linejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/>',
  socials: '<path stroke-linecap="round" stroke-linejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"/>',
  deleted: '<path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>',
  tx: '<path stroke-linecap="round" stroke-linejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"/>',
  help: '<path stroke-linecap="round" stroke-linejoin="round" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>'
};

function kpiCard(iconKey, iconClass, value, label, sub) {
  return `
    <div class="cc-kpi">
      <div class="flex items-center justify-between mb-3">
        <div class="kpi-ico ${iconClass}"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2">${KPI_ICONS[iconKey] || KPI_ICONS.orders}</svg></div>
        <span class="text-[10px] uppercase tracking-wider" style="color:var(--cc-muted);">${label}</span>
      </div>
      <div class="kpi-val">${value}</div>
      <div class="kpi-label">${sub || ''}</div>
    </div>`;
}

async function loadOverview() {
  try {
    const data = await api('/api/admin/settings');
    const s = data.stats || {};
    const settingsMap = {};
    (data.settings || []).forEach(i => { settingsMap[i.key] = i.value; });

    const el = document.getElementById('overviewStats');
    if (el) el.innerHTML = [
      kpiCard('sellers', 'icon-emerald', fmtMoney(s.totalSellers), 'Sellers', (s.activeSellers || 0) + ' active'),
      kpiCard('clients', 'icon-sky', fmtMoney(s.totalClients), 'Clients', fNum(s.totalOrders) + ' orders'),
      kpiCard('products', 'icon-violet', fmtMoney(s.totalProducts), 'Products', 'marketplace'),
      kpiCard('subs', 'icon-gold', fmtMoney(s.activeSubscriptions), 'Subscriptions', 'active now')
    ].join('');

    const el2 = document.getElementById('overviewStats2');
    if (el2) el2.innerHTML = [
      kpiCard('revenue', 'icon-emerald', fmtMoney(s.totalRevenue), 'Revenue', 'RWF total'),
      kpiCard('orders', 'icon-sky', fmtMoney(s.pendingOrders), 'Pending Orders', fNum(s.totalOrders) + ' total'),
      kpiCard('chat', 'icon-gold', fmtMoney(s.totalChatMessages), 'Chat Messages', s.helpPending + ' help pending'),
      kpiCard('posts', 'icon-emerald', fmtMoney(s.totalPosts), 'Posts', ''),
      kpiCard('media', 'icon-sky', fmtMoney(s.totalMedia), 'Media Files', ''),
      kpiCard('socials', 'icon-violet', fmtMoney(s.connectedSocials), 'Social Accounts', s.totalSocials + ' total'),
      kpiCard('tx', 'icon-gold', fmtMoney(s.totalTransactions), 'Transactions', ''),
      kpiCard('deleted', 'icon-red', fmtMoney(s.totalDeletedUsers), 'Deleted Users', '')
    ].join('');

    const sysInfo = document.getElementById('systemInfo');
    if (sysInfo) {
      sysInfo.innerHTML = `
        <div class="flex justify-between"><span style="color:var(--cc-muted);">Daily Rate</span><span class="font-bold">${settingsMap['DAILY_SUBSCRIPTION_RATE'] || '200'} RWF</span></div>
        <div class="flex justify-between"><span style="color:var(--cc-muted);">Footer Phone</span><span class="font-bold">${escapeHtml(settingsMap['footer_phone'] || '-')}</span></div>
        <div class="flex justify-between"><span style="color:var(--cc-muted);">Footer Email</span><span class="font-bold">${escapeHtml(settingsMap['footer_email'] || '-')}</span></div>
        <div class="flex justify-between"><span style="color:var(--cc-muted);">Paypack Cash-out Phone</span><span class="font-bold">${escapeHtml(settingsMap['admin_paypack_phone'] || '-')}</span></div>
        <div class="flex justify-between"><span style="color:var(--cc-muted);">Total Users</span><span class="font-bold">${fmtMoney((s.totalSellers || 0) + (s.totalClients || 0))}</span></div>
        <div class="flex justify-between"><span style="color:var(--cc-muted);">Subscription Rev.</span><span class="font-bold">${fmtMoney(s.subscriptionRevenue || 0)} RWF</span></div>
        <div class="flex justify-between"><span style="color:var(--cc-muted);">Top-up Rev.</span><span class="font-bold">${fmtMoney(s.topupRevenue || 0)} RWF</span></div>
      `;
    }

    const qa = document.getElementById('quickActions');
    if (qa) {
      const actions = [
        { tab: 'users', label: 'Manage Users', icon: 'sellers', cls: 'cc-btn-primary' },
        { tab: 'orders', label: 'Orders', icon: 'orders', cls: 'cc-btn-primary' },
        { tab: 'transactions', label: 'Transactions', icon: 'tx', cls: 'cc-btn-ghost' },
        { tab: 'footer', label: 'Footer Editor', icon: 'help', cls: 'cc-btn-ghost' },
        { tab: 'theme', label: 'Appearance', icon: 'posts', cls: 'cc-btn-ghost' },
        { tab: 'chat', label: 'Live Chat', icon: 'chat', cls: 'cc-btn-ghost' },
        { tab: 'subscriptions', label: 'Subscriptions', icon: 'subs', cls: 'cc-btn-ghost' },
        { tab: 'help', label: 'Help Messages', icon: 'help', cls: 'cc-btn-ghost' }
      ].map(a => `
        <button onclick="showTab('${a.tab}')" class="cc-btn ${a.cls} w-full justify-center">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2">${KPI_ICONS[a.icon] || KPI_ICONS.orders}</svg>
          ${a.label}
        </button>`).join('');
      qa.innerHTML = actions;
    }

    const payoutPhone = document.getElementById('payoutPhone');
    if (payoutPhone && !payoutPhone.value) payoutPhone.value = settingsMap['admin_paypack_phone'] || '';
    await Promise.all([loadMerchantBalance(), loadWithdrawals()]);
  } catch (err) {
    console.error('Overview load error:', err);
    alert(friendlyError(err, 'Failed to load overview'));
  }
}

function setMerchantBalanceDisplay(value) {
  const el = document.getElementById('merchantBalanceValue');
  if (el) el.textContent = fmtMoney(value);
}

async function loadMerchantBalance() {
  try {
    const data = await api('/api/admin/merchant-balance');
    setMerchantBalanceDisplay(data.merchantBalance);
  } catch (err) {
    setMerchantBalanceDisplay(0);
    showMessage('payoutMessage', friendlyError(err, 'Could not load merchant balance'), true);
  }
}

async function loadWithdrawals() {
  const tbody = document.getElementById('payoutHistoryBody');
  if (!tbody) return;
  try {
    const data = await api('/api/admin/withdrawals?limit=8');
    const rows = data.withdrawals || [];
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="color:var(--cc-muted);">No payouts yet.</td></tr>';
      return;
    }
    const variants = { successful: 'green', pending: 'gold', needs_reconciliation: 'gold', failed: 'red' };
    tbody.innerHTML = rows.map(row => `
      <tr>
        <td class="font-mono text-[11px]">${escapeHtml(String(row.reference || row.id).slice(0, 18))}</td>
        <td>${escapeHtml(row.phone || '-')}</td>
        <td class="font-bold">${fmtMoney(row.amount)} RWF</td>
        <td>${badge(String(row.status || 'pending').replace(/_/g, ' '), variants[row.status] || 'slate')}</td>
        <td style="color:var(--cc-muted);">${fmtDate(row.createdAt)}</td>
      </tr>`).join('');
  } catch (err) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-red-400">' + friendlyError(err, 'Could not load payout history') + '</td></tr>';
  }
}

async function submitPayout() {
  const phoneInput = document.getElementById('payoutPhone');
  const amountInput = document.getElementById('payoutAmount');
  const btn = document.getElementById('payoutBtn');
  const phone = phoneInput ? phoneInput.value.replace(/[\s-]/g, '') : '';
  const amount = Number(amountInput && amountInput.value);

  if (!/^0(78|79|72|73)\d{7}$/.test(phone)) {
    showMessage('payoutMessage', 'Enter a valid Rwandan phone number (078, 079, 072 or 073).', true);
    if (phoneInput) phoneInput.focus();
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 5000000) {
    showMessage('payoutMessage', 'Amount must be greater than 0 and at most 5,000,000 RWF.', true);
    if (amountInput) amountInput.focus();
    return;
  }

  const key = typeof crypto !== 'undefined' && crypto.randomUUID
    ? 'WD-' + crypto.randomUUID()
    : 'WD-' + Date.now() + '-' + Math.random().toString(36).slice(2);

  setLoading(btn, true);
  showMessage('payoutMessage', 'Sending Paypack cash-out...', false);
  try {
    const data = await api('/api/admin/withdraw', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        phone: phone,
        amount: amount,
        description: 'Admin merchant balance cash-out',
        idempotencyKey: key
      })
    });
    setMerchantBalanceDisplay(data.merchantBalance);
    showMessage('payoutMessage', data.duplicate ? 'This payout was already submitted.' : 'Paypack cash-out submitted successfully.', false);
    if (amountInput) amountInput.value = '';
    await loadWithdrawals();
  } catch (err) {
    const message = err && err.message ? err.message : 'Paypack cash-out failed.';
    showMessage('payoutMessage', message, true);
    await Promise.all([loadMerchantBalance(), loadWithdrawals()]);
  } finally {
    setLoading(btn, false);
  }
}

function fNum(n) { return (Number(n) || 0).toLocaleString(); }

// ============================================
// USERS / SELLERS
// ============================================
let allUsers = [];
let userSearchTerm = '';
let userRoleFilter = '';
let userStatusFilter = '';

async function loadUsers() {
  const tbody = document.getElementById('usersBody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8" style="color:var(--cc-muted);">Loading...</td></tr>`;

  try {
    const params = new URLSearchParams();
    if (userRoleFilter) params.set('role', userRoleFilter);
    if (userSearchTerm) params.set('search', userSearchTerm);

    const data = await api('/api/admin/users' + (params.toString() ? '?' + params.toString() : ''));
    allUsers = data.users || [];
    renderUsersTable(allUsers);
  } catch (err) {
    console.error('Users load error:', err);
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8 text-red-400">${friendlyError(err)}</td></tr>`;
  }
}

function isFreeUser(u) { return u.dailyDeduction === 0 && u.isActive; }

function renderUsersTable(users) {
  const tbody = document.getElementById('usersBody');
  if (!tbody) return;

  let filtered = users;
  if (userStatusFilter === 'active') filtered = users.filter(u => u.isActive);
  else if (userStatusFilter === 'paused') filtered = users.filter(u => u.isPaused);
  else if (userStatusFilter === 'free') filtered = users.filter(u => isFreeUser(u));

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8" style="color:var(--cc-muted);">No data found</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(u => {
    const stateBadge = isFreeUser(u) ? badge('Free', 'gold')
      : u.isActive ? badge('Active', 'green') : badge('Paused', 'red');
    const actBtn = u.role === 'ADMIN' ? ''
      : `<button onclick="toggleUserActive('${u.id}', ${!!u.isActive})" class="cc-btn ${u.isActive ? 'cc-btn-danger' : 'cc-btn-success'} px-3 py-1 text-xs">${u.isActive ? 'Deactivate' : 'Activate'}</button>`;
    const freeBtn = u.role === 'SELLER'
      ? (isFreeUser(u)
          ? `<button onclick="revokeFree('${u.id}')" class="cc-btn cc-btn-ghost px-3 py-1 text-xs">Revoke Free</button>`
          : `<button onclick="grantFree('${u.id}')" class="cc-btn cc-btn-gold px-3 py-1 text-xs">Grant Free</button>`)
      : '';

    return `
      <tr class="hover:bg-blue-50 transition">
        <td class="px-3 py-3">
          <div class="flex items-center gap-3">
            ${fmtAvatar(u)}
            <div class="min-w-0">
              <p class="font-bold text-[13px] truncate">${escapeHtml(u.name)}</p>
              <p class="text-xs" style="color:var(--cc-muted);">${escapeHtml(u.email || '')}</p>
            </div>
          </div>
        </td>
        <td class="px-3 py-3 text-[13px] hidden lg:table-cell">${escapeHtml(u.businessName || '-')}</td>
        <td class="px-3 py-3 text-[13px] hidden md:table-cell">${escapeHtml(u.phone || '-')}</td>
        <td class="px-3 py-3">
          <div class="flex flex-col gap-1">
            ${roleBadge(u.role)}
            ${u.roleDescription ? `<p class="text-[10px] leading-snug" style="color:var(--cc-muted);max-width:220px;">${escapeHtml(u.roleDescription)}</p>` : ''}
          </div>
        </td>
        <td class="px-3 py-3">${stateBadge}</td>
        <td class="px-3 py-3 font-bold text-[13px] hidden lg:table-cell">${fmtMoney(u.walletBalance)} RWF</td>
        <td class="px-3 py-3">
          <div class="flex flex-wrap gap-1.5">
            <button onclick="openUserModal('${u.id}')" class="cc-btn cc-btn-ghost px-3 py-1 text-xs">View</button>
            ${actBtn}
            ${freeBtn}
          </div>
        </td>
      </tr>`;
  }).join('');
}

function filterUsers() {
  userSearchTerm = (document.getElementById('userSearch') || {}).value?.trim() || '';
  userRoleFilter = (document.getElementById('userRoleFilter') || {}).value || '';
  userStatusFilter = (document.getElementById('userStatusFilter') || {}).value || '';
  loadUsers();
}

function clearUserFilters() {
  const ids = ['userSearch', 'userRoleFilter', 'userStatusFilter'];
  ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  userSearchTerm = ''; userRoleFilter = ''; userStatusFilter = '';
  loadUsers();
}

async function toggleUserActive(userId, currentlyActive) {
  if (!confirm('Are you sure you want to ' + (currentlyActive ? 'deactivate' : 'activate') + ' this user?')) return;
  try {
    const data = await api('/api/admin/users/' + userId + '/toggle', { method: 'PUT', headers: authHeaders() });
    showMessage('usersMessage', data.message || (data.user && data.user.isActive ? 'User activated' : 'User deactivated'), false);
    loadUsers();
  } catch (err) {
    showMessage('usersMessage', friendlyError(err), true);
  }
}

async function grantFree(userId) {
  const days = prompt('Grant free access for how many days? (default 30)', '30');
  if (days === null) return;
  try {
    const data = await api('/api/admin/users/' + userId + '/grant-free', {
      method: 'PUT', headers: authHeaders(),
      body: JSON.stringify({ days: Number(days) || 30 })
    });
    showMessage('usersMessage', data.message, false);
    loadUsers();
  } catch (err) {
    showMessage('usersMessage', friendlyError(err), true);
  }
}

async function revokeFree(userId) {
  if (!confirm('Revoke free access from this user?')) return;
  try {
    const data = await api('/api/admin/users/' + userId + '/revoke-free', {
      method: 'PUT', headers: authHeaders()
    });
    showMessage('usersMessage', data.message, false);
    loadUsers();
  } catch (err) {
    showMessage('usersMessage', friendlyError(err), true);
  }
}

async function deleteUser(userId, name) {
  if (!confirm('Delete user "' + (name || '') + '"? This hides them from the platform (soft delete).')) return;
  try {
    const data = await api('/api/admin/users/' + userId, { method: 'DELETE', headers: authHeaders() });
    showMessage('usersMessage', data.message, false);
    closeUserModal();
    loadUsers();
  } catch (err) {
    showMessage('usersMessage', friendlyError(err), true);
  }
}

// ============================================
// USER DETAIL MODAL
// ============================================
function umField(label, value) {
  const shown = (value === null || value === undefined || value === '') ? '-' : value;
  return '<div class="min-w-0"><div class="text-[10px] uppercase tracking-wider" style="color:var(--cc-muted);">' + escapeHtml(label) + '</div>' +
    '<div class="font-bold break-words">' + (typeof shown === 'string' && /^https?:\/\//i.test(shown)
      ? '<a href="' + escapeHtml(shown) + '" target="_blank" rel="noopener noreferrer" class="cc-user-link">' + escapeHtml(shown) + '</a>'
      : escapeHtml(shown)) + '</div></div>';
}

function umSection(title, fields) {
  if (!fields.length) return '';
  return '<div class="rounded-xl p-4" style="background:rgba(255,255,255,0.03);border:1px solid var(--cc-border);">' +
    '<h4 class="font-bold text-[12px] mb-3 uppercase tracking-wider" style="color:var(--cc-gold);">' + escapeHtml(title) + '</h4>' +
    '<div class="grid md:grid-cols-2 gap-x-6 gap-y-3 text-[13px]">' + fields.map(f => umField(f[0], f[1])).join('') + '</div></div>';
}

async function openUserModal(userId) {
  const overlay = document.getElementById('userModal');
  if (overlay) overlay.classList.remove('hidden');
  try {
    const data = await api('/api/admin/users/' + userId);
    const u = data.user || {};

    const nameEl = document.getElementById('umName');
    const emailEl = document.getElementById('umEmail');
    const avatarEl = document.getElementById('umAvatar');
    if (nameEl) nameEl.textContent = u.name || 'User';
    if (emailEl) emailEl.textContent = u.email || '';
    if (avatarEl) {
      const UI = window.PublisticUserUI || {};
      avatarEl.innerHTML = UI.avatar
        ? UI.avatar(u, { size: 64, className: 'cc-avatar', extraStyle: 'width:100% !important;height:100% !important;', fallback: '?' })
        : escapeHtml((u.name && u.name[0]) ? u.name[0].toUpperCase() : '?');
    }

    const badgesEl = document.getElementById('umBadges');
    if (badgesEl) badgesEl.innerHTML =
      roleBadge(u.role) + ' ' +
      (u.isActive ? badge('Active', 'green') : badge('Paused', 'red')) + ' ' +
      (u.status ? badge(u.status, 'sky') : '') + ' ' +
      (isFreeUser(u) ? badge('Free Access', 'gold') : '');

    const counts = u._count || {};
    const statsEl = document.getElementById('umStats');
    if (statsEl) statsEl.innerHTML = [
      ['Products', counts.products], ['Transactions', counts.transactions], ['Posts', counts.posts],
      ['Orders', counts.ordersPlaced], ['Media', counts.media], ['Socials', counts.socialAccounts]
    ].map(([label, value]) => `
      <div class="cc-stat-chip"><div class="v">${fmtMoney(value)}</div><div class="l">${escapeHtml(label)}</div></div>`
    ).join('');

    const detailsEl = document.getElementById('umDetails');
    if (detailsEl) {
      detailsEl.innerHTML = [
        ['User ID', u.id], ['Name', u.name], ['Email', u.email], ['Phone', u.phone],
        ['Business', u.businessName], ['Business Type', u.businessType],
        ['Role', u.roleLabel || u.role], ['Role description', u.roleDescription],
        ['Status', u.status], ['Account state', u.isActive ? (u.isPaused ? 'Paused' : 'Active') : 'Inactive'],
        ['Wallet', fmtMoney(u.walletBalance) + ' RWF'], ['Daily deduction', fmtMoney(u.dailyDeduction) + ' RWF'],
        ['Subscription tier', u.subscriptionTier || 'none'], ['Subscription expiry', fmtDate(u.subscriptionExpiry)],
        ['Language', u.language], ['Joined', fmtDate(u.createdAt)], ['Last updated', fmtDate(u.updatedAt)],
        ['Deleted at', fmtDate(u.deletedAt)]
      ].map(([label, value]) => umField(label, value)).join('');
    }

    const extraEl = document.getElementById('umExtra');
    if (extraEl) {
      const plan = u.planSubscription || {};
      const coords = (u.latitude !== null && u.latitude !== undefined && u.longitude !== null && u.longitude !== undefined)
        ? `${u.latitude}, ${u.longitude}` : '-';
      const sections = [
        umSection('Verification & contact', [
          ['Email verified', u.emailConfirmed ? 'Yes' : 'No'],
          ['Phone confirmed (legacy)', u.phoneConfirmed ? 'Yes' : 'No'],
          ['Confirmation link active', u.hasConfirmationCode ? 'Yes' : 'No'],
          ['Confirmation link expires', fmtDate(u.confirmationExpiry)],
          ['Email code on file', u.hasEmailCode ? 'Yes' : 'No'],
          ['Email code expires', fmtDate(u.emailCodeExpiry)],
          ['Password reset requested', u.hasResetToken ? 'Yes' : 'No'],
          ['Password reset expires', fmtDate(u.resetTokenExpiry)],
          ['Paused', u.isPaused ? 'Yes' : 'No'],
          ['Soft deleted', u.deletedAt ? 'Yes' : 'No']
        ]),
        umSection('Shop & profile', [
          ['Store name', u.businessName],
          ['Store type', u.businessType],
          ['Store URL', u.storeSlug ? (window.location.origin + '/store/' + u.storeSlug) : '-'],
          ['Store slug', u.storeSlug],
          ['Avatar', u.avatar],
          ['Interests', u.interests],
          ['Referral code', u.referralCode],
          ['Referred by', u.referredById],
          ['Referrals made', fmtMoney(counts.referralsMade)]
        ]),
        umSection('Wallet & plan', [
          ['Wallet balance', fmtMoney(u.walletBalance) + ' RWF'],
          ['Daily deduction', fmtMoney(u.dailyDeduction) + ' RWF'],
          ['Legacy tier', u.subscriptionTier || 'none'],
          ['Legacy tier expiry', fmtDate(u.subscriptionExpiry)],
          ['Subscribed at', fmtDate(u.subscribedAt)],
          ['Continuous active days', fmtMoney(u.continuousActiveDays)],
          ['Free trial expiry', fmtDate(u.freeTrialExpiry)],
          ['Active plan', plan.plan ? plan.plan.name : (plan.planCode || 'none')],
          ['Plan code', plan.planCode],
          ['Plan status', plan.status],
          ['Plan price', plan.pricePaid != null ? fmtMoney(plan.pricePaid) + ' RWF' : '-'],
          ['Plan starts', fmtDate(plan.startsAt)],
          ['Plan ends', fmtDate(plan.endsAt)],
          ['Invoices', fmtMoney(counts.invoices)]
        ]),
        umSection('Location & interests', [
          ['Location', u.location],
          ['Latitude', u.latitude],
          ['Longitude', u.longitude],
          ['Map', coords !== '-' ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(coords) : '-'],
          ['Interests', u.interests]
        ])
      ];
      const socials = Array.isArray(u.socialAccounts) ? u.socialAccounts : [];
      if (socials.length) {
        sections.push('<div class="rounded-xl p-4" style="background:rgba(255,255,255,0.03);border:1px solid var(--cc-border);">' +
          '<h4 class="font-bold text-[12px] mb-3 uppercase tracking-wider" style="color:var(--cc-gold);">Connected social accounts</h4>' +
          '<div class="grid md:grid-cols-2 gap-2 text-[12px]">' + socials.map(a => {
            var picture = String(a.profilePic || '').trim();
            if (!/^(https?:\/\/|\/uploads\/)/i.test(picture)) picture = '';
            return '<div class="flex items-center gap-2 min-w-0">' +
              (picture ? '<img src="' + escapeHtml(picture) + '" alt="" class="w-7 h-7 rounded-full object-cover" style="flex-shrink:0">' : '') +
              '<div class="min-w-0 flex-1"><p class="font-bold">' + escapeHtml(a.platform) + ': ' + escapeHtml(a.accountName || '') + '</p>' +
              (a.profileUrl ? '<a href="' + escapeHtml(a.profileUrl) + '" target="_blank" rel="noopener noreferrer" class="cc-user-link truncate">' + escapeHtml(a.profileUrl) + '</a>' : '<span style="color:var(--cc-muted);">No profile URL</span>') +
              '</div>' +
              (a.profileUrl ? '<button type="button" onclick="adminCopyLink(this)" data-channel-url="' + escapeHtml(a.profileUrl) + '" aria-label="Copy ' + escapeHtml(a.platform) + ' link" title="Copy link" class="cc-btn cc-btn-ghost px-2 py-1 text-[10px]">Copy</button>' : '') +
              '</div>';
          }).join('') + '</div></div>');
      }
      const media = Array.isArray(u.media) ? u.media : [];
      if (media.length) {
        sections.push('<div class="rounded-xl p-4" style="background:rgba(255,255,255,0.03);border:1px solid var(--cc-border);">' +
          '<h4 class="font-bold text-[12px] mb-3 uppercase tracking-wider" style="color:var(--cc-gold);">Recent media (' + media.length + ' of ' + fmtMoney(counts.media || 0) + ')</h4>' +
          '<div class="flex flex-wrap gap-2">' + media.map(m =>
            '<a href="' + escapeHtml(m.url) + '" target="_blank" rel="noopener noreferrer" title="' + escapeHtml(m.originalName || '') + '" class="block w-14 h-14 overflow-hidden rounded-lg border" style="border-color:var(--cc-border);">' +
            (m.mediaType === 'image'
              ? '<img src="' + escapeHtml(m.url) + '" alt="' + escapeHtml(m.originalName || '') + '" class="w-full h-full object-cover">'
              : '<video src="' + escapeHtml(m.url) + '" class="w-full h-full object-cover"></video>') +
            '</a>').join('') + '</div></div>');
      }
      extraEl.innerHTML = sections.join('');
    }

    const txEl = document.getElementById('umTx');
    if (txEl) {
      const txs = (data.recentTransactions || []);
      txEl.innerHTML = txs.length
        ? txs.map(x => `
          <div class="flex items-center justify-between gap-3 py-1.5 border-b" style="border-color:var(--cc-border);">
            <div class="min-w-0">
              <div class="truncate text-[12px]">${escapeHtml(x.description || x.type)}</div>
              <div style="color:var(--cc-muted);" class="text-[10px]">${fmtDate(x.createdAt)}</div>
            </div>
            <div class="flex items-center gap-2">
              ${badge(x.status || '', x.status === 'completed' ? 'green' : 'gold')}
              <span class="font-bold text-[13px] ${x.type === 'deduction' ? 'text-red-400' : ''}">${x.amount > 0 ? '+' : ''}${fmtMoney(x.amount)}</span>
            </div>
          </div>`).join('')
        : `<div style="color:var(--cc-muted);" class="text-[12px]">No transactions yet.</div>`;
    }

    const actionsEl = document.getElementById('umActions');
    if (actionsEl) {
      let actions = '';
      if (u.role !== 'ADMIN') {
        actions += `<button onclick="toggleUserActive('${u.id}', ${!!u.isActive})" class="cc-btn ${u.isActive ? 'cc-btn-danger' : 'cc-btn-success'}">${u.isActive ? 'Deactivate' : 'Activate'}</button>`;
        if (u.role === 'SELLER') {
          actions += isFreeUser(u)
            ? `<button onclick="revokeFree('${u.id}')" class="cc-btn cc-btn-ghost">Revoke Free Access</button>`
            : `<button onclick="grantFree('${u.id}')" class="cc-btn cc-btn-gold">Grant Free Access</button>`;
        }
        actions += `<button onclick="deleteUser('${u.id}', '${escapeHtml(u.name || '')}')" class="cc-btn cc-btn-danger">Delete User</button>`;
      }
      actionsEl.innerHTML = actions || `<span style="color:var(--cc-muted);" class="text-xs">This is a protected administrator account.</span>`;
    }
  } catch (err) {
    console.error('User detail error:', err);
    showMessage('usersMessage', friendlyError(err), true);
    closeUserModal();
  }
}

function closeUserModal() {
  const overlay = document.getElementById('userModal');
  if (overlay) overlay.classList.add('hidden');
}

// ============================================
// DELETED USERS
// ============================================
let deletedSearchTerm = '';

async function loadDeleted() {
  const tbody = document.getElementById('deletedBody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="4" class="text-center py-8" style="color:var(--cc-muted);">Loading...</td></tr>`;

  try {
    const data = await api('/api/admin/users?deleted=true' + (deletedSearchTerm ? '&search=' + encodeURIComponent(deletedSearchTerm) : ''));
    const users = data.users || [];
    if (!users.length) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-center py-8" style="color:var(--cc-muted);">No deleted users</td></tr>`;
      return;
    }
    tbody.innerHTML = users.map(u => `
      <tr>
        <td class="px-4 py-3"><div class="flex items-center gap-3">${fmtAvatar(u)}<div><p class="font-bold text-[13px]">${escapeHtml(u.name)}</p><p class="text-xs" style="color:var(--cc-muted);">${escapeHtml(u.email || '')}</p></div></div></td>
        <td class="px-4 py-3">${roleBadge(u.role)}</td>
        <td class="px-4 py-3 text-[13px]">${fmtDate(u.deletedAt)}</td>
        <td class="px-4 py-3"><button onclick="restoreUser('${u.id}')" class="cc-btn cc-btn-success">Restore</button></td>
      </tr>`).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="4" class="text-center py-8 text-red-400">${friendlyError(err)}</td></tr>`;
  }
}

function filterDeletedUsers() {
  deletedSearchTerm = (document.getElementById('deletedSearch') || {}).value?.trim() || '';
  loadDeleted();
}

async function restoreUser(userId) {
  if (!confirm('Restore and reactivate this user?')) return;
  try {
    const data = await api('/api/admin/users/' + userId + '/restore', { method: 'PUT', headers: authHeaders() });
    showMessage('deletedMessage', data.message, false);
    loadDeleted();
  } catch (err) {
    showMessage('deletedMessage', friendlyError(err), true);
  }
}

// ============================================
// ORDERS
// ============================================
let ordersSearchTerm = '';
let ordersStatusFilter = '';

async function loadOrders() {
  const tbody = document.getElementById('ordersBody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8" style="color:var(--cc-muted);">Loading...</td></tr>`;

  try {
    const params = new URLSearchParams();
    if (ordersStatusFilter) params.set('status', ordersStatusFilter);
    if (ordersSearchTerm) params.set('search', ordersSearchTerm);
    const qs = params.toString() ? '?' + params.toString() : '';

    const data = await api('/api/admin/orders' + qs);
    const orders = data.orders || [];
    if (!orders.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8" style="color:var(--cc-muted);">No orders found</td></tr>`;
      return;
    }
    const statusMap = { pending: 'gold', accepted: 'green', rejected: 'red' };
    tbody.innerHTML = orders.map(o => `
      <tr>
        <td class="px-4 py-3">
          <div class="flex items-center gap-3">
            ${o.product && o.product.imageUrl ? '<img src="' + escapeHtml(o.product.imageUrl) + '" class="w-10 h-10 rounded-lg object-cover" style="border:1px solid var(--cc-border);">' : '<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background:rgba(255,255,255,0.06);">📦</div>'}
            <div><p class="font-bold text-[13px]">${escapeHtml((o.product && o.product.name) || '-')}</p>
            <p class="text-xs" style="color:var(--cc-muted);">${fmtMoney(o.product && o.product.price)} RWF</p></div>
          </div>
        </td>
        <td class="px-4 py-3 text-[13px] hidden md:table-cell">${o.client ? escapeHtml(o.client.name) : '-'}</td>
        <td class="px-4 py-3 text-[13px] hidden lg:table-cell">${o.seller ? escapeHtml((o.seller.businessName || o.seller.name)) : '-'}</td>
        <td class="px-4 py-3">${badge(o.status || 'pending', statusMap[o.status] || 'slate')}</td>
        <td class="px-4 py-3 text-[12px] hidden xl:table-cell" style="color:var(--cc-muted);">${escapeHtml((o.message || '').slice(0, 60))}</td>
        <td class="px-4 py-3"><div class="flex flex-wrap gap-1.5">
          ${o.status === 'pending' ? `<button onclick="updateOrder('${o.id}', 'accepted')" class="cc-btn cc-btn-success px-3 py-1 text-xs">Accept</button>
          <button onclick="updateOrder('${o.id}', 'rejected')" class="cc-btn cc-btn-danger px-3 py-1 text-xs">Reject</button>` : ''}
          <button onclick="showOrderInfo('${o.id}')" class="cc-btn cc-btn-ghost px-3 py-1 text-xs">Info</button>
        </div></td>
      </tr>`).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-red-400">${friendlyError(err)}</td></tr>`;
  }
}

function filterOrders() {
  ordersSearchTerm = (document.getElementById('ordersSearch') || {}).value?.trim() || '';
  ordersStatusFilter = (document.getElementById('ordersStatusFilter') || {}).value || '';
  loadOrders();
}

function clearOrderFilters() {
  const ids = ['ordersSearch', 'ordersStatusFilter'];
  ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  ordersSearchTerm = ''; ordersStatusFilter = '';
  loadOrders();
}

async function updateOrder(orderId, status) {
  try {
    const data = await api('/api/admin/orders/' + orderId, { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ status }) });
    showMessage('ordersMessage', data.message, false);
    loadOrders();
  } catch (err) {
    showMessage('ordersMessage', friendlyError(err), true);
  }
}

function showOrderInfo(orderId) {
  const order = (window.__adminOrdersCache || []).find(o => o.id === orderId);
  if (!order) return;
  const lines = [
    ['Client', order.client ? order.client.name + ' (' + (order.client.phone || 'no phone') + ')' : '-'],
    ['Seller', order.seller ? (order.seller.businessName || order.seller.name) : '-'],
    ['Product', order.product ? order.product.name : '-'],
    ['Message', order.message || '-'],
    ['Reply', order.reply || '-'],
    ['Created', fmtDate(order.createdAt)],
    ['Replied', fmtDate(order.repliedAt)]
  ];
  const reply = prompt(lines.map(l => l[0] + ': ' + l[1]).join('\n\n') + '\n\n---\nReply to update? (leave empty to skip)', order.reply || '');
  if (reply === null) return;
  try {
    api('/api/admin/orders/' + orderId, { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ reply }) })
      .then(d => { showMessage('ordersMessage', d.message, false); loadOrders(); })
      .catch(e => showMessage('ordersMessage', friendlyError(e), true));
  } catch (err) { /* noop */ }
}

// ============================================
// POSTS
// ============================================
let postsSearchTerm = '';
let postsStatusFilter = '';

async function loadPosts() {
  const tbody = document.getElementById('postsBody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8" style="color:var(--cc-muted);">Loading...</td></tr>`;

  try {
    const params = new URLSearchParams();
    if (postsStatusFilter) params.set('status', postsStatusFilter);
    if (postsSearchTerm) params.set('search', postsSearchTerm);
    const qs = params.toString() ? '?' + params.toString() : '';

    const data = await api('/api/admin/posts' + qs);
    const posts = data.posts || [];
    const statusMap = { posted: 'green', scheduled: 'gold', draft: 'slate', failed: 'red' };

    if (!posts.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8" style="color:var(--cc-muted);">No posts found</td></tr>`;
      return;
    }

    window.__adminPostImageCache = posts;
    tbody.innerHTML = posts.map(p => `
      <tr>
        <td class="px-4 py-3">
          <div class="flex items-center gap-3">
            ${p.imageUrl ? '<img src="' + escapeHtml(p.imageUrl) + '" class="w-10 h-10 rounded-lg object-cover" style="border:1px solid var(--cc-border);" onerror="this.style.display=\'none\'">' : '<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background:rgba(255,255,255,0.06);">📝</div>'}
            <div class="min-w-0"><p class="font-bold text-[13px] truncate max-w-[220px]">${escapeHtml(p.title || '(no title)')}</p>
            <p class="text-xs" style="color:var(--cc-muted);">${escapeHtml((p.caption || '').slice(0, 40))}</p></div>
          </div>
        </td>
        <td class="px-4 py-3 text-[13px] hidden md:table-cell">${p.user ? escapeHtml(p.user.name) : '-'}</td>
        <td class="px-4 py-3 hidden lg:table-cell">${(p.platforms || []).map(pl => badge(pl, 'sky')).join(' ') || '-'}</td>
        <td class="px-4 py-3">${badge(p.status || 'draft', statusMap[p.status] || 'slate')}</td>
        <td class="px-4 py-3 text-[12px] hidden xl:table-cell" style="color:var(--cc-muted);">${fmtDate(p.createdAt)}</td>
        <td class="px-4 py-3"><div class="flex flex-wrap gap-1.5">
          <button onclick="previewPost('${p.id}')" class="cc-btn cc-btn-ghost px-3 py-1 text-xs">View</button>
          ${(p.status || 'draft') !== 'posted' ? `<button onclick="updatePostStatus('${p.id}', 'posted')" class="cc-btn cc-btn-success px-3 py-1 text-xs">Republish</button>` : `<button onclick="updatePostStatus('${p.id}', 'draft')" class="cc-btn cc-btn-ghost px-3 py-1 text-xs">To Draft</button>`}
          <button onclick="deletePost('${p.id}')" class="cc-btn cc-btn-danger px-3 py-1 text-xs">Delete</button>
        </div></td>
      </tr>`).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-red-400">${friendlyError(err)}</td></tr>`;
  }
}

function filterPosts() {
  postsSearchTerm = (document.getElementById('postSearch') || {}).value?.trim() || '';
  postsStatusFilter = (document.getElementById('postStatusFilter') || {}).value || '';
  loadPosts();
}

function clearPostFilters() {
  const ids = ['postSearch', 'postStatusFilter'];
  ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  postsSearchTerm = ''; postsStatusFilter = '';
  loadPosts();
}

async function updatePostStatus(postId, status) {
  try {
    const data = await api('/api/admin/posts/' + postId, { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ status }) });
    showMessage('postsMessage', data.message, false);
    loadPosts();
  } catch (err) {
    showMessage('postsMessage', friendlyError(err), true);
  }
}

async function deletePost(postId) {
  if (!confirm('Delete this post permanently?')) return;
  try {
    const data = await api('/api/admin/posts/' + postId, { method: 'DELETE', headers: authHeaders() });
    showMessage('postsMessage', data.message, false);
    loadPosts();
  } catch (err) {
    showMessage('postsMessage', friendlyError(err), true);
  }
}

function previewPost(postId) {
  const post = (window.__adminPostImageCache || []).find(p => p.id === postId);
  if (!post) return;
  const platforms = (post.platforms || []).join(', ');
  alert(
    (post.title || '(no title)') + '\n\n' +
    (post.caption || '') + '\n\n' +
    'Platforms: ' + (platforms || '-') + '\n' +
    'Status: ' + (post.status || 'draft') + '\n' +
    'Created: ' + fmtDate(post.createdAt)
  );
}

async function loadProducts() {
  const grid = document.getElementById('productsGrid');
  const message = document.getElementById('productsMessage');
  if (!grid) return;
  if (message) { message.classList.add('hidden'); message.textContent = ''; }
  grid.innerHTML = `<div class="col-span-full text-center py-8" style="color:var(--cc-muted);">Loading...</div>`;

  const searchInput = document.getElementById('productsSearch');
  const availInput = document.getElementById('productsAvailFilter');
  const params = new URLSearchParams();
  if (searchInput && searchInput.value.trim()) params.set('search', searchInput.value.trim());
  if (availInput && availInput.value) params.set('available', availInput.value);
  params.set('limit', '60');

  try {
    const data = await api('/api/admin/products?' + params.toString());
    const products = Array.isArray(data.products) ? data.products : [];
    if (!products.length) {
      grid.innerHTML = `<div class="col-span-full text-center py-10" style="color:var(--cc-muted);">No products found.</div>`;
      return;
    }
    grid.innerHTML = products.map(p => {
      const seller = p.user || {};
      const images = (() => { try { return JSON.parse(p.images || '[]'); } catch (e) { return []; } })();
      const image = p.imageUrl || (Array.isArray(images) ? images[0] : '') || '';
      return `<div class="cc-card p-4">
        <div class="flex gap-3">
          <div class="w-16 h-16 rounded-xl overflow-hidden bg-slate-100 flex-shrink-0">
            ${image ? `<img src="${escapeHtml(image)}" alt="" class="w-full h-full object-cover" loading="lazy">` : ''}
          </div>
          <div class="min-w-0 flex-1">
            <p class="font-bold text-sm truncate">${escapeHtml(p.name || 'Product')}</p>
            <p class="text-xs mt-1" style="color:var(--cc-muted);">${escapeHtml(seller.businessName || seller.name || 'Seller')}</p>
            <p class="text-xs font-bold mt-1">${escapeHtml(String(p.price || 0))} ${escapeHtml(p.currency || 'RWF')}</p>
          </div>
        </div>
        <p class="text-xs mt-3 line-clamp-2" style="color:var(--cc-muted);">${escapeHtml(p.description || '')}</p>
        <div class="flex items-center justify-between gap-2 mt-3">
          <span class="text-[10px] font-bold px-2 py-1 rounded-full ${p.isAvailable ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}">${p.isAvailable ? 'Available' : 'Paused'}</span>
          <button class="cc-btn cc-btn-ghost text-xs" onclick="toggleProductAvailability('${escapeHtml(p.id)}',${p.isAvailable ? 'false' : 'true'})">${p.isAvailable ? 'Pause' : 'Restore'}</button>
        </div>
      </div>`;
    }).join('');
  } catch (err) {
    grid.innerHTML = `<div class="col-span-full text-center py-8" style="color:var(--cc-muted);">${escapeHtml(friendlyError(err))}</div>`;
  }
}

function filterProducts() { loadProducts(); }

function clearProductFilters() {
  const searchInput = document.getElementById('productsSearch');
  const availInput = document.getElementById('productsAvailFilter');
  if (searchInput) searchInput.value = '';
  if (availInput) availInput.value = '';
  loadProducts();
}

async function toggleProductAvailability(id, available) {
  try {
    await api('/api/admin/products/' + encodeURIComponent(id) + '/availability', {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify({ isAvailable: available === 'true' || available === true })
    });
    loadProducts();
  } catch (err) {
    const message = document.getElementById('productsMessage');
    if (message) {
      message.textContent = friendlyError(err);
      message.classList.remove('hidden');
    }
  }
}

// ============================================
// MEDIA
// ============================================
let mediaSearchTerm = '';
let mediaTypeFilter = '';

function filenameFromUrl(url) {
  if (!url) return '';
  try { return decodeURIComponent(new URL(url, location.origin).pathname.split('/').pop() || ''); } catch (e) { return url; }
}

async function loadMedia() {
  const grid = document.getElementById('mediaGrid');
  if (!grid) return;
  grid.innerHTML = `<div class="col-span-full text-center py-8" style="color:var(--cc-muted);">Loading...</div>`;

  try {
    const params = new URLSearchParams();
    if (mediaTypeFilter) params.set('mediaType', mediaTypeFilter);
    if (mediaSearchTerm) params.set('search', mediaSearchTerm);
    const qs = params.toString() ? '?' + params.toString() : '';

    const data = await api('/api/admin/media' + qs);
    const items = data.media || [];
    if (!items.length) {
      grid.innerHTML = `<div class="col-span-full text-center py-8" style="color:var(--cc-muted);">No media files</div>`;
      return;
    }

    grid.innerHTML = items.map(m => `
      <div class="cc-card overflow-hidden cc-fade">
        <div class="h-36 bg-black/30 flex items-center justify-center overflow-hidden">
          ${m.mediaType === 'video' || /\.(mp4|webm|mov|ogg)(\?|$)/i.test(m.url || '')
            ? '<video src="' + escapeHtml(m.url) + '" class="w-full h-full object-cover" muted preload="metadata"></video>'
            : '<img src="' + escapeHtml(m.url) + '" class="w-full h-full object-cover" onerror="this.outerHTML=\'<div class=\'w-full h-full flex items-center justify-center text-3xl\'>🎨</div>\'">'}
        </div>
        <div class="p-4">
          <p class="font-bold text-[13px] truncate" title="${escapeHtml(m.originalName || '')}">${escapeHtml(m.originalName || filenameFromUrl(m.url))}</p>
          <p class="text-xs" style="color:var(--cc-muted);">${escapeHtml((m.user && m.user.businessName) || (m.user && m.user.name) || 'unknown')}</p>
          <div class="flex items-center justify-between mt-3">
            <span class="text-[10px] uppercase tracking-wider" style="color:var(--cc-muted);">${m.mediaType || 'file'}</span>
            <button onclick="deleteMedia('${m.id}')" class="cc-btn cc-btn-danger px-3 py-1 text-xs">Delete</button>
          </div>
        </div>
      </div>`).join('');
  } catch (err) {
    grid.innerHTML = `<div class="col-span-full text-center py-8 text-red-400">${friendlyError(err)}</div>`;
  }
}

function filterMedia() {
  mediaSearchTerm = (document.getElementById('mediaSearch') || {}).value?.trim() || '';
  mediaTypeFilter = (document.getElementById('mediaTypeFilter') || {}).value || '';
  loadMedia();
}

function clearMediaFilters() {
  const ids = ['mediaSearch', 'mediaTypeFilter'];
  ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  mediaSearchTerm = ''; mediaTypeFilter = '';
  loadMedia();
}

async function loadAdminYoutube(query) {
  const grid = document.getElementById('adminYoutubeGrid');
  const status = document.getElementById('adminYoutubeStatus');
  if (!grid) return;
  if (!window.YoutubeUI) {
    grid.innerHTML = '<div class="video-state video-state-error"><h3>YouTube helper not loaded</h3><p>Reload the admin page and try again.</p></div>';
    return;
  }
  const term = String(query || 'trading').trim() || 'trading';
  grid.innerHTML = window.YoutubeUI.skeletonGrid(6);
  if (status) status.textContent = 'Searching YouTube for "' + term + '"...';

  try {
    const videos = await window.YoutubeUI.fetchVideos(term, 12);
    if (!videos.length) {
      grid.innerHTML = window.YoutubeUI.emptyState('No real videos were returned for "' + term + '".');
      if (status) status.textContent = '0 videos found.';
      return;
    }
    grid.innerHTML = videos.map(video => window.YoutubeUI.card(video)).join('');
    const sourceLabel = videos.degraded
      ? (videos.source === 'curated_fallback' ? ' from a curated fallback list.' : ' from cached results while YouTube quota is limited.')
      : ' from YouTube.';
    if (status) status.textContent = videos.length + ' video' + (videos.length === 1 ? '' : 's') + sourceLabel;
  } catch (err) {
    grid.innerHTML = window.YoutubeUI.errorState(err && err.message);
    if (status) status.textContent = 'YouTube could not be reached.';
  }
}

async function deleteMedia(mediaId) {
  if (!confirm('Delete this media file permanently?')) return;
  try {
    const data = await api('/api/admin/media/' + mediaId, { method: 'DELETE', headers: authHeaders() });
    showMessage('mediaMessage', data.message, false);
    loadMedia();
  } catch (err) {
    showMessage('mediaMessage', friendlyError(err), true);
  }
}

// ============================================
// SOCIAL ACCOUNTS
// ============================================
let socialsSearchTerm = '';
let socialsPlatformFilter = '';
let socialsConnectedFilter = '';

async function loadSocials() {
  const tbody = document.getElementById('socialsBody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8" style="color:var(--cc-muted);">Loading...</td></tr>`;

  try {
    const params = new URLSearchParams();
    if (socialsPlatformFilter) params.set('platform', socialsPlatformFilter);
    if (socialsConnectedFilter) params.set('connected', socialsConnectedFilter);
    if (socialsSearchTerm) params.set('search', socialsSearchTerm);
    const qs = params.toString() ? '?' + params.toString() : '';

    const data = await api('/api/admin/socials' + qs);
    const accounts = data.accounts || [];
    if (!accounts.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8" style="color:var(--cc-muted);">No social accounts</td></tr>`;
      return;
    }

    tbody.innerHTML = accounts.map(a => {
      const pic = String(a.profilePic || '').trim();
      const avatarHtml = /^(https?:\/\/|\/uploads\/)/i.test(pic)
        ? '<img src="' + escapeHtml(pic) + '" alt="" class="w-9 h-9 rounded-full object-cover" style="flex-shrink:0">'
        : '<div class="cc-avatar" style="width:36px;height:36px;background:rgba(16,185,129,0.15);color:#34d399;font-size:12px;text-transform:uppercase;">' + escapeHtml((a.platform || 'p')[0]) + '</div>';
      return `
      <tr>
        <td class="px-4 py-3"><div class="flex items-center gap-3">
          ${avatarHtml}
          <div><p class="font-bold text-[13px]">${escapeHtml(a.accountName || '-')}</p>
          <p class="text-xs" style="color:var(--cc-muted);">@${escapeHtml(a.accountId || '')}</p></div>
        </div></td>
        <td class="px-4 py-3 text-[13px] hidden md:table-cell">${a.user ? (escapeHtml((a.user.businessName || a.user.name))) : '-'}</td>
        <td class="px-4 py-3">${badge(a.platform || '-', 'sky')}</td>
        <td class="px-4 py-3">${a.isConnected ? badge('Connected', 'green') : badge('Disconnected', 'red')}</td>
        <td class="px-4 py-3 text-[12px] hidden lg:table-cell" style="color:var(--cc-muted);">${fmtDate(a.createdAt)}</td>
        <td class="px-4 py-3">
          ${a.profileUrl ? '<div class="flex items-center gap-1 flex-wrap"><a href="' + escapeHtml(a.profileUrl) + '" target="_blank" rel="noopener" class="cc-btn cc-btn-ghost px-2 py-1 text-xs">Profile ↗</a><button type="button" onclick="adminCopyLink(this)" data-channel-url="' + escapeHtml(a.profileUrl) + '" aria-label="Copy ' + escapeHtml(a.platform) + ' link" title="Copy link" class="cc-btn cc-btn-ghost px-2 py-1 text-xs"><span data-copy-label>Copy</span></button></div>' : '<span style="color:var(--cc-muted);" class="text-xs">-</span>'}
        </td>
      </tr>`;
    }).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-red-400">${friendlyError(err)}</td></tr>`;
  }
}

function filterSocials() {
  socialsSearchTerm = (document.getElementById('socialsSearch') || {}).value?.trim() || '';
  socialsPlatformFilter = (document.getElementById('socialsPlatformFilter') || {}).value || '';
  socialsConnectedFilter = (document.getElementById('socialsConnectedFilter') || {}).value || '';
  loadSocials();
}

function clearSocialFilters() {
  const ids = ['socialsSearch', 'socialsPlatformFilter', 'socialsConnectedFilter'];
  ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  socialsSearchTerm = ''; socialsPlatformFilter = ''; socialsConnectedFilter = '';
  loadSocials();
}

// ============================================
// TRANSACTIONS
// ============================================
let txSearchTerm = '';
let txTypeFilter = '';
let txStatusFilter = '';
let txProviderFilter = '';
let txPage = 1;
const TX_PAGE_SIZE = 50;

const TX_TYPES = { subscription: 'gold', topup: 'green', deduction: 'red', bonus: 'sky', purchase: 'violet' };

async function loadTransactions() {
  const tbody = document.getElementById('txBody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8" style="color:var(--cc-muted);">Loading...</td></tr>`;

  try {
    const params = new URLSearchParams();
    params.set('page', txPage);
    params.set('limit', TX_PAGE_SIZE);
    if (txTypeFilter) params.set('type', txTypeFilter);
    if (txStatusFilter) params.set('status', txStatusFilter);
    if (txProviderFilter) params.set('provider', txProviderFilter);
    if (txSearchTerm) params.set('search', txSearchTerm);

    const data = await api('/api/admin/transactions?' + params.toString());
    const txs = data.transactions || [];
    const sum = data.summary || [];

    const summaryEl = document.getElementById('txSummary');
    if (summaryEl) {
      const byType = {};
      sum.forEach(s => { byType[s.type] = s; });
      const chips = [['subscription', 'Subscriptions'], ['topup', 'Top-ups'], ['deduction', 'Deductions'], ['bonus', 'Bonuses']]
        .map(([type, label]) => {
          const s = byType[type] || { totalAmount: 0, count: 0 };
          return `<div class="cc-stat-chip"><div class="v">${fmtMoney(s.totalAmount)}</div><div class="l">${label} · ${fmtMoney(s.count)}</div></div>`;
        }).join('');
      summaryEl.innerHTML = chips;
    }

    if (!txs.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8" style="color:var(--cc-muted);">No transactions</td></tr>`;
    } else {
      tbody.innerHTML = txs.map(x => {
        const user = x.user || {};
        const neg = x.type === 'deduction';
        return `
          <tr>
            <td class="px-4 py-3"><div class="flex items-center gap-3">${fmtAvatar(user)}<p class="font-bold text-[13px]">${escapeHtml(user.name || 'unknown')}</p></div></td>
            <td class="px-4 py-3">${badge(x.type || '-', TX_TYPES[x.type] || 'slate')}</td>
            <td class="px-4 py-3 font-bold ${neg ? 'text-red-400' : ''}">${neg ? '-' : '+'}${fmtMoney(x.amount)} RWF</td>
            <td class="px-4 py-3 text-[12px] hidden md:table-cell" style="color:var(--cc-muted);">${escapeHtml((x.description || '').slice(0, 50))}</td>
            <td class="px-4 py-3 text-[12px] hidden lg:table-cell">${escapeHtml(x.provider || '')}</td>
            <td class="px-4 py-3">${badge(x.status || '-', ['completed', 'successful'].includes(x.status) ? 'green' : (x.status === 'failed' ? 'red' : 'gold'))}</td>
            <td class="px-4 py-3 text-[12px] hidden xl:table-cell" style="color:var(--cc-muted);">${fmtDate(x.createdAt)}</td>
          </tr>`;
      }).join('');
    }

    const pag = data.pagination || {};
    const pagEl = document.getElementById('txPagination');
    if (pagEl) {
      let html = '';
      if (txPage > 1) html += `<button onclick="txPage--;loadTransactions()" class="cc-btn cc-btn-ghost">Prev</button>`;
      html += `<span class="cc-btn cc-btn-ghost" style="cursor:default;">Page ${pag.page || txPage} of ${Math.max(pag.pages || 1, 1)}</span>`;
      if (txPage < (pag.pages || 1)) html += `<button onclick="txPage++;loadTransactions()" class="cc-btn cc-btn-ghost">Next</button>`;
      pagEl.innerHTML = html;
    }
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8 text-red-400">${friendlyError(err)}</td></tr>`;
  }
}

function filterTransactions() {
  txSearchTerm = (document.getElementById('txSearch') || {}).value?.trim() || '';
  txTypeFilter = (document.getElementById('txTypeFilter') || {}).value || '';
  txStatusFilter = (document.getElementById('txStatusFilter') || {}).value || '';
  txProviderFilter = (document.getElementById('txProviderFilter') || {}).value || '';
  txPage = 1;
  loadTransactions();
}

function clearTxFilters() {
  const ids = ['txSearch', 'txTypeFilter', 'txStatusFilter', 'txProviderFilter'];
  ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  txSearchTerm = ''; txTypeFilter = ''; txStatusFilter = ''; txProviderFilter = ''; txPage = 1;
  loadTransactions();
}

// ============================================
// REVENUE
// ============================================
async function loadRevenue() {
  const tbody = document.getElementById('revenueBody');
  if (!tbody) return;

  try {
    const data = await api('/api/admin/revenue');
    const sellers = data.sellers || [];

    const summaryEl = document.getElementById('revenueSummary');
    if (summaryEl) {
      const totalSub = sellers.reduce((a, s) => a + (s.subscriptionPaid || 0), 0);
      const totalTopup = sellers.reduce((a, s) => a + (s.topupPaid || 0), 0);
      const totalWallet = sellers.reduce((a, s) => a + (s.walletBalance || 0), 0);
      const active = sellers.filter(s => !s.isPaused).length;
      summaryEl.innerHTML = [
        ['Subscription Rev.', totalSub, 'RWF'],
        ['Top-up Rev.', totalTopup, 'RWF'],
        ['Seller Wallets', totalWallet, 'RWF'],
        ['Active Sellers', active, 'of ' + sellers.length]
      ].map(([label, val, unit]) => `<div class="cc-stat-chip"><div class="v">${fmtMoney(val)} ${unit}</div><div class="l">${label}</div></div>`).join('');
    }

    if (!sellers.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center py-8" style="color:var(--cc-muted);">No sellers</td></tr>`;
      return;
    }

    tbody.innerHTML = sellers.map(s => `
      <tr>
        <td class="px-4 py-3"><div class="flex items-center gap-3">${fmtAvatar(s)}<p class="font-bold text-[13px]">${escapeHtml(s.name)}</p></div></td>
        <td class="px-4 py-3 text-[13px] hidden md:table-cell">${escapeHtml(s.businessName || '-')}</td>
        <td class="px-4 py-3 text-[13px] hidden lg:table-cell">${fmtMoney(s.walletBalance)} RWF</td>
        <td class="px-4 py-3 text-[13px]">${fmtMoney(s.productCount)}</td>
        <td class="px-4 py-3 text-[13px] hidden lg:table-cell">${fmtMoney(s.orderCount)}</td>
        <td class="px-4 py-3 text-[13px]">${fmtMoney(s.subscriptionPaid)}</td>
        <td class="px-4 py-3 text-[13px]">${fmtMoney(s.topupPaid)}</td>
        <td class="px-4 py-3 font-bold text-[13px]">${fmtMoney(s.totalPaid)} RWF</td>
      </tr>`).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center py-8 text-red-400">${friendlyError(err)}</td></tr>`;
  }
}

// ============================================
// SUBSCRIPTIONS
// ============================================
let subsSearchTerm = '';
let subsStatusFilter = '';

async function loadSubscriptions() {
  const tbody = document.getElementById('subsBody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8" style="color:var(--cc-muted);">Loading...</td></tr>`;

  try {
    const params = new URLSearchParams();
    if (subsStatusFilter) params.set('status', subsStatusFilter);
    if (subsSearchTerm) params.set('search', subsSearchTerm);
    const qs = params.toString() ? '?' + params.toString() : '';

    const data = await api('/api/admin/subscriptions' + qs);
    const sellers = data.sellers || [];

    if (!sellers.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8" style="color:var(--cc-muted);">No sellers</td></tr>`;
      return;
    }

    const statusMap = { active: 'green', expired: 'red', free: 'gold' };
    tbody.innerHTML = sellers.map(s => `
      <tr>
        <td class="px-4 py-3"><div class="flex items-center gap-3">${fmtAvatar(s)}<div><p class="font-bold text-[13px]">${escapeHtml(s.name)}</p><p class="text-xs" style="color:var(--cc-muted);">${escapeHtml(s.email || '')}</p></div></div></td>
        <td class="px-4 py-3 text-[13px] hidden lg:table-cell">${fmtMoney(s.walletBalance)} RWF</td>
        <td class="px-4 py-3 text-[13px]">${escapeHtml(s.subscriptionTier || 'none')}</td>
        <td class="px-4 py-3 text-[13px]">${s.subscriptionExpiry ? new Date(s.subscriptionExpiry).toLocaleString() : '-'}</td>
        <td class="px-4 py-3 text-[13px] hidden lg:table-cell">${fmtMoney(s.continuousActiveDays)}</td>
        <td class="px-4 py-3">${badge(s.subscriptionStatus || 'expired', statusMap[s.subscriptionStatus] || 'slate')}</td>
      </tr>`).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-red-400">${friendlyError(err)}</td></tr>`;
  }
}

function filterSubscriptions() {
  subsSearchTerm = (document.getElementById('subsSearch') || {}).value?.trim() || '';
  subsStatusFilter = (document.getElementById('subsStatusFilter') || {}).value || '';
  loadSubscriptions();
}

function clearSubFilters() {
  const ids = ['subsSearch', 'subsStatusFilter'];
  ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  subsSearchTerm = ''; subsStatusFilter = '';
  loadSubscriptions();
}

// ============================================
// DAILY RATE
// ============================================
async function loadRate() {
  const input = document.getElementById('dailyRateInput');
  if (!input) return;
  try {
    const data = await api('/api/admin/settings');
    const map = {};
    (data.settings || []).forEach(i => { map[i.key] = i.value; });
    input.value = map['DAILY_SUBSCRIPTION_RATE'] || '200';
  } catch (err) {
    input.value = '200';
  }
}

async function saveDailyRate() {
  const input = document.getElementById('dailyRateInput');
  const value = input.value.trim();
  if (!value || isNaN(value) || Number(value) < 0) {
    showMessage('rateMessage', 'Enter a valid rate', true);
    return;
  }
  const btn = document.querySelector('[onclick="saveDailyRate()"]');
  setLoading(btn, true);
  try {
    const data = await api('/api/admin/settings/daily-rate', {
      method: 'PUT', headers: authHeaders(), body: JSON.stringify({ rate: Number(value) })
    });
    showMessage('rateMessage', data.message, false);
  } catch (err) {
    showMessage('rateMessage', friendlyError(err), true);
  } finally {
    setLoading(btn, false);
  }
}

// ============================================
// FOOTER EDITOR
// ============================================
const FOOTER_FIELDS = {
  ftAbout: 'footer_about', ftPhone: 'footer_phone', ftEmail: 'footer_email',
  ftAddress: 'footer_address', ftCopyright: 'footer_copyright',
  ftFb: 'social_facebook', ftIg: 'social_instagram', ftTt: 'social_tiktok',
  ftWa: 'social_whatsapp', ftTw: 'social_twitter', ftYt: 'social_youtube'
};

async function loadFooter() {
  try {
    const data = await api('/api/admin/settings');
    const map = {};
    (data.settings || []).forEach(i => { map[i.key] = i.value; });

    Object.entries(FOOTER_FIELDS).forEach(([elId, key]) => {
      const el = document.getElementById(elId);
      if (el) el.value = map[key] || '';
    });
    const adminPhone = document.getElementById('ftAdminPhone');
    if (adminPhone) adminPhone.value = map['admin_paypack_phone'] || '';
  } catch (err) {
    console.error('Footer load error:', err);
  }
}

async function saveFooter() {
  const body = {};
  Object.entries(FOOTER_FIELDS).forEach(([elId, key]) => {
    const el = document.getElementById(elId);
    if (el) body[key] = el.value.trim();
  });
  const adminPhone = document.getElementById('ftAdminPhone');
  if (adminPhone) body['admin_paypack_phone'] = adminPhone.value.trim();

  const btn = document.querySelector('[onclick="saveFooter()"]');
  setLoading(btn, true);
  try {
    const data = await api('/api/admin/settings/footer/bulk', { method: 'PUT', headers: authHeaders(), body: JSON.stringify(body) });
    showMessage('footerMessage', data.message, false);
  } catch (err) {
    showMessage('footerMessage', friendlyError(err), true);
  } finally {
    setLoading(btn, false);
  }
}

// ============================================
// HELP MESSAGES
// ============================================
async function loadHelpMessages() {
  const container = document.getElementById('helpMessagesList');
  if (!container) return;
  container.innerHTML = `<div class="text-center py-8" style="color:var(--cc-muted);">Loading...</div>`;

  try {
    const data = await api('/api/admin/help-messages');
    const messages = data.messages || [];

    if (!messages.length) {
      container.innerHTML = `<div class="text-center py-8" style="color:var(--cc-muted);">No help messages yet.</div>`;
      return;
    }

    const statusMap = { pending: 'red', resolved: 'green', closed: 'slate' };
    container.innerHTML = messages.map(m => `
      <div class="cc-card p-5 cc-fade">
        <div class="flex items-start justify-between mb-3">
          <div>
            <h4 class="font-bold">${escapeHtml(m.subject || 'No subject')}</h4>
            <p class="text-xs" style="color:var(--cc-muted);">${escapeHtml(m.name || '')} &lt;${escapeHtml(m.email || '')}&gt; · ${fmtDate(m.createdAt)}</p>
          </div>
          ${badge(m.status || 'pending', statusMap[m.status] || 'slate')}
        </div>
        <p class="text-sm" style="color:#c7d6cd;">${escapeHtml(m.message || '')}</p>
        ${m.reply ? `<div class="rounded-lg p-3 mt-3 text-sm" style="background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.25);"><strong style="color:var(--cc-emerald);">Reply:</strong> ${escapeHtml(m.reply)}</div>` : ''}
        <div class="flex gap-2 mt-3">
          ${m.status === 'pending' ? `<button onclick="resolveHelpMessage('${m.id}')" class="cc-btn cc-btn-success">Mark Resolved</button>` : ''}
          <button onclick="replyHelpMessage('${m.id}')" class="cc-btn cc-btn-ghost">Reply</button>
        </div>
      </div>`).join('');
  } catch (err) {
    container.innerHTML = `<div class="text-center py-8 text-red-400">${friendlyError(err)}</div>`;
  }
}

async function resolveHelpMessage(id) {
  try {
    const data = await api('/api/admin/help-messages/' + id, { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ status: 'resolved' }) });
    showMessage('helpMessage', data.message, false);
    loadHelpMessages();
  } catch (err) {
    showMessage('helpMessage', friendlyError(err), true);
  }
}

async function replyHelpMessage(id) {
  const reply = prompt('Write your reply:');
  if (reply === null || !reply.trim()) return;
  try {
    const data = await api('/api/admin/help-messages/' + id, { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ reply: reply.trim(), status: 'resolved' }) });
    showMessage('helpMessage', data.message, false);
    loadHelpMessages();
  } catch (err) {
    showMessage('helpMessage', friendlyError(err), true);
  }
}

// ============================================
// LIVE CHAT MONITOR
// ============================================
let selectedChatRoom = null;

function startChatRefresh() {
  if (chatRefreshTimer) clearInterval(chatRefreshTimer);
  chatRefreshTimer = setInterval(() => {
    if (activeTab !== 'chat') return;
    loadChatRooms(false);
    if (selectedChatRoom) loadChatMessages(false);
  }, 12000);
}

async function loadChatRooms(showLoading) {
  const list = document.getElementById('chatRoomsList');
  if (!list) return;
  if (showLoading) list.innerHTML = `<div class="p-4 text-center" style="color:var(--cc-muted);">Loading...</div>`;

  try {
    const data = await api('/api/admin/chat/stats');
    const statsEl = document.getElementById('chatStatsBar');
    if (statsEl && showLoading !== false) {
      const s = data.stats || {};
      const chips = [
        ['Total', fmtMoney(s.totalMessages)], ['Global', fmtMoney(s.globalMessages)],
        ['Active Rooms', fmtMoney(s.activeRooms)], ['Today', fmtMoney(s.todayMessages)],
        ['24h', fmtMoney(s.last24hMessages)]
      ].map(([l, v]) => `<div class="cc-stat-chip"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');
      statsEl.innerHTML = chips;
    }
  } catch (err) { /* stats are non-critical */ }

  try {
    const data = await api('/api/admin/chat/rooms');
    const rooms = data.rooms || [];

    if (!rooms.length) {
      list.innerHTML = `<div class="p-4 text-center" style="color:var(--cc-muted);">No conversations yet.</div>`;
      return;
    }

    window.__adminChatRooms = rooms;
    list.innerHTML = rooms.map(r => `
      <button onclick="selectChatRoom('${r.room}', '${escapeHtml((r.product && r.product.name) || 'Global Chat')}')"
        class="w-full text-left px-4 py-3 transition ${selectedChatRoom === r.room ? '' : ''}" style="border-bottom:1px solid var(--cc-border);"
        onmouseover="this.style.background='rgba(255,255,255,0.04)'" onmouseout="this.style.background='transparent'">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-2 h-2 rounded-full flex-shrink-0" style="background:${r.isGlobal ? 'var(--cc-gold)' : 'var(--cc-emerald)'};"></span>
            <span class="font-bold text-[13px] truncate">${escapeHtml((r.product && r.product.name) || r.room)}</span>
          </div>
          <span class="text-[10px]" style="color:var(--cc-muted);">${fmtMoney(r.messageCount)}</span>
        </div>
        <div class="text-xs mt-1 truncate" style="color:var(--cc-muted);">${escapeHtml(lastPreview(r.lastMessage))}</div>
      </button>`).join('');

    // Auto-select first room
    if (!selectedChatRoom && rooms.length) selectChatRoom(rooms[0].room, (rooms[0].product && rooms[0].product.name) || 'Global Chat');
  } catch (err) {
    list.innerHTML = `<div class="p-4 text-center text-red-400">${friendlyError(err)}</div>`;
  }
}

function lastPreview(lm) {
  if (!lm) return 'no messages';
  const label = adminAttLabel(lm.attachment);
  const text = (lm.text || '').trim();
  if (text) return (lm.fromName || '') + ': ' + text + (label ? ' ' + label : '');
  return (lm.fromName || '') + ': ' + label;
}
function adminAttLabel(att) {
  if (!att) return '';
  if (att.type === 'image') return '[Ifoto]';
  if (att.type === 'video') return '[Video]';
  if (att.type === 'audio') return '[Ijwi]';
  return '';
}
function adminAttHTML(att) {
  if (!att || att.url === undefined) return '';
  if (att.type === 'image') {
    return '<img src="' + escapeHtml(att.url) + '" class="cc-chat-media img" style="max-width:240px;max-height:240px;border-radius:10px;display:block;margin-top:6px;">';
  }
  if (att.type === 'video') {
    return '<video src="' + escapeHtml(att.url) + '" class="cc-chat-media video" controls preload="metadata" playsinline style="max-width:260px;max-height:220px;border-radius:10px;margin-top:6px;"></video>';
  }
  if (att.type === 'audio') {
    return '<audio src="' + escapeHtml(att.url) + '" controls preload="metadata" style="max-width:230px;margin-top:6px;"></audio>';
  }
  return '';
}

async function selectChatRoom(room, displayName) {
  selectedChatRoom = room;
  const title = document.getElementById('chatRoomTitle');
  const meta = document.getElementById('chatRoomMeta');
  const actionsBtn = document.getElementById('chatRoomActions');
  if (title) title.textContent = displayName || room;
  if (meta) meta.textContent = room;
  if (actionsBtn) actionsBtn.style.display = 'inline-flex';
  loadChatMessages(true);
}

async function loadChatMessages(showLoading) {
  const view = document.getElementById('chatMessagesView');
  if (!view) return;
  if (showLoading) view.innerHTML = `<div class="text-center py-8" style="color:var(--cc-muted);">Loading...</div>`;

  try {
    const qs = 'room=' + encodeURIComponent(selectedChatRoom) + '&limit=100';
    const data = await api('/api/admin/chat/messages?' + qs);
    const msgs = data.messages || [];
    if (!msgs.length) {
      view.innerHTML = `<div class="text-center py-8" style="color:var(--cc-muted);">No messages in this room yet.</div>`;
      return;
    }
    view.innerHTML = msgs.map(m => {
      const isAdmin = m.fromRole === 'ADMIN';
      const av = fmtAvatar({ avatar: m.avatar, name: m.fromName }, 26);
      return `
        <div class="flex" style="${isAdmin ? 'justify-content:flex-end' : 'justify-content:flex-start'};gap:8px;align-items:flex-start">
          ${isAdmin ? '' : av}
          <div class="cc-chat-msg ${isAdmin ? 'cc-chat-admin' : 'cc-chat-user'}">
            <div class="flex items-center gap-2 mb-1">
              <span class="font-bold text-[11px]">${escapeHtml(m.fromName || 'user')}</span>
              <span class="text-[9px] opacity-70">${fmtDate(m.createdAt)}</span>
              <button onclick="deleteChatMessage('${m.id}')" class="text-[10px] opacity-60 hover:opacity-100" title="Delete">✕</button>
            </div>
            ${m.text ? `<div class="whitespace-pre-wrap">${escapeHtml(m.text)}</div>` : ''}
            ${adminAttHTML(m.attachment)}
          </div>
          ${isAdmin ? av : ''}
        </div>`;
    }).join('');
    view.scrollTop = view.scrollHeight;
  } catch (err) {
    view.innerHTML = `<div class="text-center py-8 text-red-400">${friendlyError(err)}</div>`;
  }
}

async function searchChatMessages() {
  const q = (document.getElementById('chatSearchInput') || {}).value?.trim() || '';
  if (!selectedChatRoom) return;
  const view = document.getElementById('chatMessagesView');
  try {
    const data = await api('/api/admin/chat/messages?room=' + encodeURIComponent(selectedChatRoom) + '&search=' + encodeURIComponent(q) + '&limit=100');
    const msgs = data.messages || [];
    if (!msgs.length) {
      view.innerHTML = `<div class="text-center py-8" style="color:var(--cc-muted);">No matches.</div>`;
      return;
    }
    view.innerHTML = msgs.map(m => {
      const isAdmin = m.fromRole === 'ADMIN';
      const av = fmtAvatar({ avatar: m.avatar, name: m.fromName }, 26);
      return `
      <div class="flex" style="${isAdmin ? 'justify-content:flex-end' : 'justify-content:flex-start'};gap:8px;align-items:flex-start">
        ${isAdmin ? '' : av}
        <div class="cc-chat-msg ${isAdmin ? 'cc-chat-admin' : 'cc-chat-user'}">
          <div class="text-[11px] font-bold mb-1">${escapeHtml(m.fromName || 'user')} · ${fmtDate(m.createdAt)}</div>
          ${m.text ? `<div class="whitespace-pre-wrap">${escapeHtml(m.text)}</div>` : ''}
          ${adminAttHTML(m.attachment)}
        </div>
        ${isAdmin ? av : ''}
      </div>`;
    }).join('');
  } catch (err) {
    view.innerHTML = `<div class="text-center py-8 text-red-400">${friendlyError(err)}</div>`;
  }
}

async function clearChatRoom() {
  if (!selectedChatRoom) return;
  if (!confirm('Delete ALL messages in this room? This cannot be undone.')) return;
  try {
    const data = await api('/api/admin/chat/room/' + encodeURIComponent(selectedChatRoom), { method: 'DELETE', headers: authHeaders() });
    showMessage('ordersMessage', data.message || 'Room cleared', false);
    loadChatRooms(false);
    loadChatMessages(true);
  } catch (err) {
    alert(friendlyError(err, 'Failed to clear room'));
  }
}

async function deleteChatMessage(messageId) {
  if (!confirm('Delete this message?')) return;
  try {
    const data = await api('/api/admin/chat/messages/' + messageId, { method: 'DELETE', headers: authHeaders() });
    loadChatMessages(false);
    if (data.message) refreshRoomList();
  } catch (err) {
    alert(friendlyError(err, 'Failed to delete message'));
  }
}

function refreshRoomList() {
  if (activeTab === 'chat') loadChatRooms(false);
}

// ============================================
// AI ASSISTANT (Caption + Chat)
// ============================================
async function generateAICaption() {
  const productName = (document.getElementById('aiProductName') || {}).value?.trim();
  const btn = document.getElementById('aiCaptionBtn');
  if (!productName) { alert('Enter a product name first'); return; }

  const body = {
    productName,
    productType: (document.getElementById('aiProductType') || {}).value?.trim() || '',
    description: (document.getElementById('aiDescription') || {}).value?.trim() || '',
    language: (document.getElementById('aiLanguage') || {}).value || 'rw',
    platform: (document.getElementById('aiPlatform') || {}).value || 'facebook',
    tone: (document.getElementById('aiTone') || {}).value || 'friendly, confident, professional'
  };

  setLoading(btn, true);
  btn.textContent = 'Generating...';
  try {
    const data = await api('/api/admin/ai/caption', { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
    const resultBox = document.getElementById('aiCaptionResult');
    if (resultBox) resultBox.classList.remove('hidden');
    const textEl = document.getElementById('aiCaptionText');
    const tagsEl = document.getElementById('aiCaptionHashtags');
    const srcEl = document.getElementById('aiCaptionSource');
    if (textEl) textEl.textContent = data.text || data.caption || '';
    if (tagsEl) tagsEl.textContent = data.hashtags || '';
    if (srcEl) srcEl.textContent = data.source === 'ai'
      ? ((data.provider === 'groq' ? 'Groq' : 'Grok') + ' Generated' + (data.model ? ' (' + data.model + ')' : ''))
      : 'Local fallback (AI unavailable)';
    btn.textContent = 'Generate Caption';
  } catch (err) {
    alert(friendlyError(err, 'Failed to generate caption'));
    btn.textContent = 'Generate Caption';
  } finally {
    setLoading(btn, false);
  }
}

function copyAICaption() {
  const el = document.getElementById('aiCaptionText');
  if (!el || !el.textContent) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(el.textContent).then(() => alert('Caption copied!'));
  } else {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('copy');
    sel.removeAllRanges();
    alert('Caption copied!');
  }
}

var adminAiHistory = [];
var ADMIN_AI_CONVO_KEY = 'pb_admin_ai_convo_v1';

function adminAiStorageKey() {
  var scope = 'admin';
  try {
    var user = getUser();
    if (user) scope = String(user.id || user.email || 'admin').replace(/[^A-Za-z0-9]/g, '').slice(0, 24) || 'admin';
  } catch (e) { /* ignore */ }
  return ADMIN_AI_CONVO_KEY + '_' + scope;
}

function adminAiConversationId() {
  var key = adminAiStorageKey();
  try {
    var id = localStorage.getItem(key);
    if (id && /^[A-Za-z0-9_-]{6,80}$/.test(id)) return id;
  } catch (e) { /* storage blocked */ }
  var fresh = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  try { localStorage.setItem(key, fresh); } catch (e) { /* ignore */ }
  return fresh;
}

async function sendAIChat() {
  const input = document.getElementById('aiChatInput');
  const message = (input || {}).value?.trim();
  if (!message) return;

  const view = document.getElementById('aiChatMessages');
  const append = (text, who) => {
    const me = who === 'admin';
    const div = document.createElement('div');
    div.className = 'flex';
    div.innerHTML = `<div class="cc-chat-msg ${me ? 'cc-chat-admin' : 'cc-chat-user'} max-w-full"><pre class="whitespace-pre-wrap font-sans text-[13px] m-0">${escapeHtml(text)}</pre></div>`;
    view.appendChild(div);
    view.scrollTop = view.scrollHeight;
  };

  const priorTurns = adminAiHistory.slice(-20);
  append(message, 'admin');
  adminAiHistory.push({ role: 'user', content: message });
  input.value = '';

  const btn = document.getElementById('aiChatBtn');
  setLoading(btn, true);
  try {
    const data = await api('/api/admin/ai/chat', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        message,
        history: priorTurns,
        conversationId: adminAiConversationId(),
        language: String(document.documentElement.lang || 'rw-RW').split('-')[0].toLowerCase(),
        page: { path: window.location.pathname, title: document.title }
      })
    });
    const answer = data.text || data.reply || '...';
    append(answer, 'ai');
    if (data.source !== 'fallback') {
      adminAiHistory.push({ role: 'assistant', content: String(answer) });
      if (adminAiHistory.length > 60) adminAiHistory = adminAiHistory.slice(-60);
    } else if (adminAiHistory.length && adminAiHistory[adminAiHistory.length - 1].role === 'user') {
      adminAiHistory.pop();
    }
  } catch (err) {
    append(friendlyError(err, 'AI chat failed'), 'ai');
    if (adminAiHistory.length && adminAiHistory[adminAiHistory.length - 1].role === 'user') {
      adminAiHistory.pop();
    }
  } finally {
    setLoading(btn, false);
  }
}

// ============================================
// APPEARANCE / THEME EDITOR
// ============================================
async function loadTheme() {
  try {
    const data = await api('/api/admin/settings');
    const map = {};
    (data.settings || []).forEach(i => { map[i.key] = i.value; });
    applyThemeValues(map);
  } catch (err) {
    console.error('Theme load error:', err);
  }
}

function applyThemeValues(map) {
  const primary = document.getElementById('themePrimary');
  const sidebar = document.getElementById('themeSidebar');
  const bg = document.getElementById('themeBg');
  const font = document.getElementById('themeFont');
  if (primary) primary.value = map['theme_primary'] || '#6366f1';
  if (sidebar) sidebar.value = map['theme_sidebar'] || '#0a0f24';
  if (bg) bg.value = map['theme_bg'] || '#f1f5f9';
  if (font) font.value = map['theme_font'] || 'Inter';
  updateThemePreview();
  renderThemePresets();
}

function updateThemePreview() {
  const primary = (document.getElementById('themePrimary') || {}).value || '#6366f1';
  const sidebar = (document.getElementById('themeSidebar') || {}).value || '#0a0f24';
  const bg = (document.getElementById('themeBg') || {}).value || '#f1f5f9';
  const font = (document.getElementById('themeFont') || {}).value || 'Inter';
  const pv = document.getElementById('themePreview');
  if (!pv) return;
  pv.style.setProperty('--pv-primary', primary);
  pv.style.setProperty('--pv-sidebar', sidebar);
  pv.style.setProperty('--pv-bg', bg);
  pv.style.setProperty('--pv-font', "'" + font + "', Inter, system-ui, sans-serif");
}

async function saveTheme() {
  if (!confirm('Apply this theme to the seller dashboard and client marketplace? It saves instantly.')) return;
  const body = {
    theme_primary: (document.getElementById('themePrimary') || {}).value,
    theme_sidebar: (document.getElementById('themeSidebar') || {}).value,
    theme_bg: (document.getElementById('themeBg') || {}).value,
    theme_font: (document.getElementById('themeFont') || {}).value
  };
  try {
    const data = await api('/api/admin/theme', { method: 'PUT', headers: authHeaders(), body: JSON.stringify(body) });
    showMessage('themeMsg', data.message, false);
  } catch (err) {
    showMessage('themeMsg', friendlyError(err), true);
  }
}

async function resetTheme() {
  if (!confirm('Reset the theme to Publistic default?')) return;
  const defaults = {
    theme_primary: '#6366f1', theme_sidebar: '#0a0f24', theme_bg: '#f1f5f9', theme_font: 'Inter'
  };
  try {
    const data = await api('/api/admin/theme', { method: 'PUT', headers: authHeaders(), body: JSON.stringify(defaults) });
    applyThemeValues(defaults);
    showMessage('themeMsg', data.message, false);
  } catch (err) {
    showMessage('themeMsg', friendlyError(err), true);
  }
}

const THEME_PRESETS = [
  { name: 'Indigo', primary: '#6366f1', sidebar: '#0a0f24', bg: '#f1f5f9', font: 'Inter' },
  { name: 'Emerald', primary: '#10b981', sidebar: '#0b120e', bg: '#f0fdf4', font: 'Inter' },
  { name: 'Rosé', primary: '#f43f5e', sidebar: '#1c0a12', bg: '#fff1f2', font: 'Inter' },
  { name: 'Ocean', primary: '#0ea5e9', sidebar: '#082f49', bg: '#f0f9ff', font: 'Inter' },
  { name: 'Amber', primary: '#f59e0b', sidebar: '#1c1302', bg: '#fffbeb', font: 'Inter' },
  { name: 'Slate', primary: '#64748b', sidebar: '#0f172a', bg: '#f8fafc', font: 'Inter' }
];

function renderThemePresets() {
  const row = document.getElementById('themePresetsRow');
  if (!row) return;
  row.innerHTML = THEME_PRESETS.map(p => `
    <button onclick="applyPreset('${p.name}')" class="cc-preset">
      <span class="cc-swatch" style="background:${p.primary};"></span>
      ${p.name}
    </button>`).join('');
}

function applyPreset(name) {
  const preset = THEME_PRESETS.find(p => p.name === name);
  if (!preset) return;
  const primary = document.getElementById('themePrimary');
  const sidebar = document.getElementById('themeSidebar');
  const bg = document.getElementById('themeBg');
  const font = document.getElementById('themeFont');
  if (primary) primary.value = preset.primary;
  if (sidebar) sidebar.value = preset.sidebar;
  if (bg) bg.value = preset.bg;
  if (font) font.value = preset.font;
  updateThemePreview();
  saveTheme();
}

// Called when AI tab opens so the theme colors are cached silently (no-op here).
function loadThemeInBackground() { /* theme loads only when needed */ }

// ============================================
// INITIALIZATION
// ============================================
document.addEventListener('DOMContentLoaded', () => {
  if (!requireAuth()) return;

  const user = getUser();
  if (!user || user.role !== 'ADMIN') {
    window.location.href = '/dashboard';
    return;
  }

  // Show identity in the sidebar
  const nameEl = document.getElementById('adminName');
  const avatarEl = document.getElementById('adminAvatar');
  if (nameEl) nameEl.textContent = user.name || 'Admin';
  if (avatarEl) {
    const UI = window.PublisticUserUI || {};
    avatarEl.innerHTML = UI.avatar
      ? UI.avatar(user, { size: 64, className: 'cc-avatar', extraStyle: 'width:100% !important;height:100% !important;', fallback: 'A' })
      : escapeHtml((user.name && user.name[0]) ? user.name[0].toUpperCase() : 'A');
  }

  // Bind enter key on search inputs
  const bindEnter = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('keyup', e => { if (e.key === 'Enter') fn(); });
  };
  bindEnter('userSearch', filterUsers);
  bindEnter('deletedSearch', filterDeletedUsers);
  bindEnter('ordersSearch', filterOrders);
  bindEnter('postSearch', filterPosts);
  bindEnter('mediaSearch', filterMedia);
  const adminYoutubeForm = document.getElementById('adminYoutubeForm');
  const adminYoutubeInput = document.getElementById('adminYoutubeSearch');
  if (adminYoutubeForm) {
    adminYoutubeForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (adminYoutubeSearchTimer) {
        clearTimeout(adminYoutubeSearchTimer);
        adminYoutubeSearchTimer = null;
      }
      loadAdminYoutube(adminYoutubeInput ? adminYoutubeInput.value : 'trading');
    });
  }
  if (adminYoutubeInput) {
    adminYoutubeInput.addEventListener('input', () => {
      if (adminYoutubeSearchTimer) clearTimeout(adminYoutubeSearchTimer);
      adminYoutubeSearchTimer = setTimeout(() => {
        adminYoutubeSearchTimer = null;
        loadAdminYoutube(adminYoutubeInput.value);
      }, 600);
    });
  }
  bindEnter('socialsSearch', filterSocials);
  bindEnter('txSearch', filterTransactions);
  bindEnter('subsSearch', filterSubscriptions);

  // Close the user detail modal with Escape / cancel
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeUserModal();
  });

  // Bind live theme preview
  ['themePrimary', 'themeSidebar', 'themeBg'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updateThemePreview);
  });
  const fontEl = document.getElementById('themeFont');
  if (fontEl) fontEl.addEventListener('change', updateThemePreview);

  if (window.PBLive) {
    window.PBLive.connect();
    window.PBLive.watch(['media'], function () { if (activeTab === 'media') loadMedia(); });
    window.PBLive.watch(['posts', 'feed'], function () { if (activeTab === 'posts') loadPosts(); });
    window.PBLive.watch(['products', 'marketplace'], function () { if (activeTab === 'products') loadProducts(); });
    window.PBLive.watch(['orders', 'wallet'], function () { if (activeTab === 'orders') loadOrders(); });
    window.PBLive.watch(['subscriptions'], function () {
      if (activeTab === 'subscriptions') { loadSubscriptions(); loadRate(); }
    });
  }

  showTab('overview');
});
function joblogGpsText(lat, lon) {
  if (lat === null || lat === undefined || lon === null || lon === undefined || lat === '' || lon === '') return '';
  var la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return '';
  return la.toFixed(5) + ', ' + lo.toFixed(5);
}
function joblogMapLink(lat, lon) {
  var text = joblogGpsText(lat, lon);
  return text ? 'https://www.google.com/maps?q=' + encodeURIComponent(text) : '';
}
function joblogLocationCell(location, lat, lon) {
  var gps = joblogGpsText(lat, lon);
  var loc = escapeHtml(location || '-');
  if (!gps) return '<div>' + loc + '<div class="text-[10px]" style="color:var(--cc-muted);">No GPS</div></div>';
  var link = joblogMapLink(lat, lon);
  return '<div>' + loc + '<div><a class="cc-user-link" href="' + escapeHtml(link) + '" target="_blank" rel="noopener noreferrer">GPS: ' + escapeHtml(gps) + '</a></div></div>';
}

async function loadJoblog() {
  try {
    var results = await Promise.all([
      api('/api/admin/joblog/overview'),
      api('/api/admin/joblog/applications'),
      api('/api/admin/joblog/employees'),
      api('/api/admin/joblog/publishers')
    ]);
    var overview = results[0] || {};
    _joblogApps = Array.isArray(results[1]) ? results[1] : [];
    _joblogEmployees = Array.isArray(results[2]) ? results[2] : [];
    _joblogPublishers = Array.isArray(results[3]) ? results[3] : [];
    renderJoblogStats(overview);
    renderJoblogApps(_joblogApps);
    renderJoblogEmployees(_joblogEmployees);
    renderJoblogPublishers(_joblogPublishers);
  } catch (err) {
    console.error('JobLog admin load failed:', err.message);
    adminToast('Could not load JobLog control: ' + friendlyError(err), true);
  }
}

function renderJoblogStats(s) {
  var el = document.getElementById('joblogStats');
  if (!el) return;
  el.innerHTML = [
    kpiCard('clients', 'icon-sky', fmtMoney(s.employees || 0), 'Employees', 'JobLog accounts'),
    kpiCard('sellers', 'icon-emerald', fmtMoney(s.publishers || 0), 'Publishers', 'sellers/admins'),
    kpiCard('posts', 'icon-violet', fmtMoney(s.jobs || 0), 'Jobs', 'posted'),
    kpiCard('orders', 'icon-gold', fmtMoney(s.applications || 0), 'Applications', (s.pending || 0) + ' pending'),
    kpiCard('help', 'icon-red', fmtMoney(s.pending || 0), 'Pending', 'need action'),
    kpiCard('media', 'icon-sky', fmtMoney(s.gpsProfiles || 0), 'GPS Profiles', 'real locations')
  ].join('');
}

function renderJoblogApps(items) {
  var body = document.getElementById('joblogAppsBody');
  if (!body) return;
  if (!items.length) {
    body.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center" style="color:var(--cc-muted);">No JobLog applications yet.</td></tr>';
    return;
  }
  body.innerHTML = items.map(function (a) {
    var st = String(a.status || 'pending').toLowerCase();
    var badgeClass = st === 'accepted' ? 'badge-verified' : st === 'rejected' ? 'badge-deleted' : st === 'reviewing' ? 'badge-pending' : 'badge-client';
    var gpsE = joblogLocationCell(a.applicant_location, a.applicant_latitude, a.applicant_longitude);
    var gpsP = joblogLocationCell(a.employer_location, a.employer_latitude, a.employer_longitude);
    return '<tr>' +
      '<td class="px-3 py-3"><div class="font-bold text-[13px]">' + escapeHtml(a.title || '-') + '</div><div class="text-[11px]" style="color:var(--cc-muted);">' + escapeHtml(a.company || '-') + '</div></td>' +
      '<td class="px-3 py-3"><div class="font-bold">' + escapeHtml(a.applicant_name || '-') + '</div><div class="text-[11px]" style="color:var(--cc-muted);">' + escapeHtml(a.applicant_email || '-') + ' / ' + escapeHtml(a.applicant_phone || '-') + '</div><div class="text-[11px]">' + escapeHtml(a.applicant_work_type || '-') + '</div>' + gpsE + '</td>' +
      '<td class="px-3 py-3"><div class="font-bold">' + escapeHtml(a.employer_name || '-') + '</div><div class="text-[11px]" style="color:var(--cc-muted);">' + escapeHtml(a.employer_email || '-') + ' / ' + escapeHtml(a.employer_phone || '-') + '</div>' + gpsP + '</td>' +
      '<td class="px-3 py-3">' + badge(st, badgeClass) + '</td>' +
      '<td class="px-3 py-3 text-[12px]">' + fmtDate(a.created_at) + '</td>' +
      '<td class="px-3 py-3"><div class="flex gap-2 flex-wrap">' +
        '<button class="cc-btn cc-btn-primary text-[11px]" onclick="adminJoblogDecision(\'' + escapeHtml(a.id) + '\',\'ACCEPTED\')">Confirm</button>' +
        '<button class="cc-btn cc-btn-danger text-[11px]" onclick="adminJoblogDecision(\'' + escapeHtml(a.id) + '\',\'REJECTED\')">Decline</button>' +
      '</div></td>' +
    '</tr>';
  }).join('');
}

function renderJoblogEmployees(items) {
  var body = document.getElementById('joblogEmployeesBody');
  if (!body) return;
  if (!items.length) { body.innerHTML = '<tr><td colspan="5" class="px-4 py-8 text-center" style="color:var(--cc-muted);">No employees found.</td></tr>'; return; }
  body.innerHTML = items.map(function (u) {
    return '<tr>' +
      '<td class="px-3 py-3"><div class="flex items-center gap-3">' + fmtAvatar(u, 34) + '<div><div class="font-bold text-[13px]">' + escapeHtml(u.name || '-') + '</div><div class="text-[11px]" style="color:var(--cc-muted);">@' + escapeHtml(u.username || '-') + '</div></div></div></td>' +
      '<td class="px-3 py-3">' + badge(escapeHtml(u.workType || 'unspecified'), 'badge-client') + '</td>' +
      '<td class="px-3 py-3 text-[12px]"><div>' + escapeHtml(u.email || '-') + '</div><div style="color:var(--cc-muted);">' + escapeHtml(u.phone || '-') + '</div></td>' +
      '<td class="px-3 py-3 text-[12px]">' + joblogLocationCell(u.location, u.latitude, u.longitude) + '</td>' +
      '<td class="px-3 py-3 text-[12px]">' + escapeHtml(u.jobSkill || u.degree || '-') + '</td>' +
    '</tr>';
  }).join('');
}

function renderJoblogPublishers(items) {
  var body = document.getElementById('joblogPublishersBody');
  if (!body) return;
  if (!items.length) { body.innerHTML = '<tr><td colspan="5" class="px-4 py-8 text-center" style="color:var(--cc-muted);">No publishers found.</td></tr>'; return; }
  body.innerHTML = items.map(function (u) {
    return '<tr>' +
      '<td class="px-3 py-3"><div class="flex items-center gap-3">' + fmtAvatar(u, 34) + '<div><div class="font-bold text-[13px]">' + escapeHtml(u.name || '-') + '</div><div class="text-[11px]" style="color:var(--cc-muted);">' + escapeHtml(u.role || '-') + '</div></div></div></td>' +
      '<td class="px-3 py-3 text-[12px]">' + escapeHtml(u.businessName || '-') + '</td>' +
      '<td class="px-3 py-3 text-[12px]"><div>' + escapeHtml(u.email || '-') + '</div><div style="color:var(--cc-muted);">' + escapeHtml(u.phone || '-') + '</div></td>' +
      '<td class="px-3 py-3 text-[12px]">' + joblogLocationCell(u.location, u.latitude, u.longitude) + '</td>' +
      '<td class="px-3 py-3 font-bold">' + fmtMoney(u.openJobs || 0) + '</td>' +
    '</tr>';
  }).join('');
}

function filterJoblogApps() {
  var qv = (document.getElementById('joblogAppSearch')?.value || '').toLowerCase().trim();
  if (!qv) return renderJoblogApps(_joblogApps);
  renderJoblogApps(_joblogApps.filter(function (a) {
    return [a.title,a.company,a.applicant_name,a.applicant_email,a.applicant_phone,a.employer_name,a.employer_email,a.status,a.applicant_work_type].join(' ').toLowerCase().includes(qv);
  }));
}
function filterJoblogEmployees() {
  var qv = (document.getElementById('joblogEmployeeSearch')?.value || '').toLowerCase().trim();
  if (!qv) return renderJoblogEmployees(_joblogEmployees);
  renderJoblogEmployees(_joblogEmployees.filter(function (u) {
    return [u.name,u.email,u.phone,u.username,u.workType,u.location,u.jobSkill,u.degree].join(' ').toLowerCase().includes(qv);
  }));
}
function filterJoblogPublishers() {
  var qv = (document.getElementById('joblogPublisherSearch')?.value || '').toLowerCase().trim();
  if (!qv) return renderJoblogPublishers(_joblogPublishers);
  renderJoblogPublishers(_joblogPublishers.filter(function (u) {
    return [u.name,u.email,u.phone,u.businessName,u.location,u.role].join(' ').toLowerCase().includes(qv);
  }));
}

async function adminJoblogDecision(id, status) {
  var ok = window.confirm(status === 'ACCEPTED' ? 'Confirm this application?' : 'Decline this application?');
  if (!ok) return;
  try {
    await api('/api/admin/joblog/applications/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: authHeaders(true),
      body: JSON.stringify({ status: status })
    });
    adminToast(status === 'ACCEPTED' ? 'Application confirmed.' : 'Application declined.');
    await loadJoblog();
  } catch (err) {
    adminToast('Could not update application: ' + friendlyError(err), true);
  }
}

window.loadJoblog = loadJoblog;
window.filterJoblogApps = filterJoblogApps;
window.filterJoblogEmployees = filterJoblogEmployees;
window.filterJoblogPublishers = filterJoblogPublishers;
window.adminJoblogDecision = adminJoblogDecision;
