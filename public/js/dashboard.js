// ============================================
// PUBLICTIC BUSINESS - Seller Dashboard SPA
// Full-featured: Overview, Posts, Media, Create,
// Social, Wallet, Banners, Products, Settings
// ============================================

// --- Auth Helpers ---
function getToken() { return localStorage.getItem('token'); }
function getUser() { try { return JSON.parse(localStorage.getItem('user')); } catch (e) { return null; } }
function authHeaders() {
  return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getToken() };
}
function requireAuth() {
  if (!getToken()) { window.location.href = '/login'; return false; }
  return true;
}
function logout() {
  fetch('/api/auth/logout', { method: 'POST' }).catch(function() {});
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = '/login';
}

// --- Mobile sidebar toggle ---
function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
}

// --- Global state for create post ---
var selectedPlatforms = ['facebook'];
var selectedImageUrl = '';
var selectedVideoUrl = '';
var editingProductId = null;

async function loadDashboardFooter() {
  try {
    var res = await fetch('/api/admin/settings/public');
    var data = await res.json();
    var s = {};
    (data.settings || []).forEach(function (it) { if (it && it.key) s[it.key] = it.value; });
    var set = function (id, val) { var el = document.getElementById(id); if (el && val) el.textContent = val; };
    set('footerAbout', s.footer_about);
    set('footerPhone', s.footer_phone);
    set('footerEmail', s.footer_email);
    set('footerAddress', s.footer_address);
    var c = document.getElementById('footerCopyright');
    if (c && s.footer_copyright) c.innerHTML = s.footer_copyright;
    var social = document.getElementById('footerSocial');
    if (social && window.IconLoader) {
      var items = [
        { id: 'social_facebook', icon: 'facebook', label: 'Facebook' },
        { id: 'social_instagram', icon: 'instagram', label: 'Instagram' },
        { id: 'social_tiktok', icon: 'tiktok', label: 'TikTok' },
        { id: 'social_youtube', icon: 'youtube', label: 'YouTube' },
        { id: 'social_whatsapp', icon: 'whatsappLogo', label: 'WhatsApp' }
      ];
      var html = '';
      items.forEach(function (it) {
        var url = s[it.id];
        if (url && window.IconLoader.icon(it.icon)) {
          html += '<a href="' + url + '" target="_blank" rel="noopener" aria-label="' + it.label + '" title="' + it.label + '" class="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center hover:bg-brand-500 transition" style="color:#fff">' + window.IconLoader.icon(it.icon) + '</a>';
        }
      });
      if (html) { social.innerHTML = html; window.IconLoader.apply(social); }
    }
  } catch (e) { /* footer stays with defaults */ }
}

// --- Platform brand logo helper (real social media logos) ---
var PLATFORM_META = {
  facebook: { icon: 'facebook', color: '#1877f2' },
  instagram: { icon: 'instagram', color: '#e1306c' },
  tiktok: { icon: 'tiktok', color: '#000000' },
  youtube: { icon: 'youtube', color: '#ff0000' },
  whatsapp: { icon: 'whatsappLogo', color: '#25d366' },
  twitter: { icon: 'twitter', color: '#000000' }
};
function platformLogoHTML(pl, size) {
  size = size || 16;
  var meta = PLATFORM_META[pl];
  var name = meta ? meta.icon : 'share';
  var svg = (window.IconLoader && window.IconLoader.icon) ? window.IconLoader.icon(name) : '';
  if (!svg) return (pl ? pl[0].toUpperCase() : '');
  return svg.replace('<svg ', '<svg style="width:' + size + 'px;height:' + size + 'px" ');
}
function platformBg(pl) {
  return (PLATFORM_META[pl] && PLATFORM_META[pl].color) || '#3b82f6';
}
function safeChannelImage(value) {
  var url = String(value || '').trim();
  if (!url || url.length > 2000) return '';
  if (/^\/uploads\//.test(url)) return url;
  if (!/^https?:\/\/\S+$/i.test(url)) return '';
  if (/^https?:\/\/(?!localhost|127\.0\.0\.1)/i.test(url) && !/^https:\/\//i.test(url)) return '';
  return url;
}
// --- Section router ---
function showSection(section) {
  // Guard: warn before leaving Settings with unsaved changes
  if (currentSection === 'settings' && window.__settingsDirty) {
    if (!confirm('Hari impinduka zitabikitse. Ushaka kuzitandukanya?')) return;
    window.__settingsDirty = false;
  }

  if (section === 'create' && currentSection !== 'create' && !window.__openingEditedDraft) {
    if (editingPostId) clearStudioDraft();
    editingPostId = null;
  }
  if (currentSection === 'create' && section !== 'create') editingPostId = null;

  document.querySelectorAll('.sidebar-link').forEach(function (el) {
    el.classList.toggle('active', el.dataset.section === section);
  });
  document.getElementById('sidebar').classList.remove('open');
  currentSection = section;

  var renderers = {
    overview: renderOverview,
    posts: renderPosts,
    favorites: renderFavorites,
    media: renderMedia,
    create: renderCreate,
    analytics: renderAnalytics,
    social: renderSocial,
    wallet: renderWallet,
    referrals: renderReferrals,
    products: renderProducts,
    orders: renderOrders,
    settings: renderSettings,
    friends: function() {
      if (window.PublisticSocial && window.PublisticSocial.showFriendsPanel) {
        window.PublisticSocial.showFriendsPanel(document.getElementById('mainContent'));
      } else {
        document.getElementById('mainContent').innerHTML = '<p class="text-gray-400">Loading friends...</p>';
      }
    },
    feed: function() {
      if (window.PublisticSocial && window.PublisticSocial.renderFeed) {
        window.PublisticSocial.renderFeed(document.getElementById('mainContent'));
      } else {
        document.getElementById('mainContent').innerHTML = '<p class="text-gray-400">Loading feed...</p>';
      }
    }
  };

  if (renderers[section]) renderers[section]();
}

// --- Subscription banner helper ---
function subBannerHTML(subStatus) {
  if (subStatus === 'trial') {
    return '<div class="sub-banner active mb-6"><div class="flex items-center gap-3"><i data-icon="rocket"></i><div><p class="font-bold">Free Trial Yemewe</p><p class="text-sm opacity-90">Ukoresha neza byose ku buntu! Igihe cyawe cyarangiye, gura subscription.</p></div></div></div>';
  }
  if (!subStatus || subStatus === 'none') {
    return '<div class="sub-banner expired mb-6"><div class="flex items-center gap-3"><i data-icon="wallet"></i><div><p class="font-bold">Nta Subscription</p><p class="text-sm opacity-90">Gura subscription kugira ngo uposte.</p></div></div><button onclick="showSection(\'wallet\')" class="sub-btn">Gura</button></div>';
  }
  if (subStatus === 'expired') {
    return '<div class="sub-banner expired mb-6"><div class="flex items-center gap-3"><i data-icon="clock"></i><div><p class="font-bold">Subscription Yarangiye</p><p class="text-sm opacity-90">Subiramo subscription yawe kugira ngo ukomeze guposta.</p></div></div><button onclick="showSection(\'wallet\')" class="sub-btn">Gura</button></div>';
  }
  return '';
}

// --- Loading placeholder (clean spinner with message) ---
function loadingHTML(msg) {
  return '<div class="flex flex-col items-center justify-center py-16 text-gray-400">' +
    '<div class="relative mb-4">' +
      '<div class="w-12 h-12 rounded-full border-4 border-brand-100 border-t-brand-500 animate-spin"></div>' +
    '</div>' +
    '<p class="text-sm font-medium">' + (msg || 'Kurura...') + '</p>' +
  '</div>';
}

function loadingHTMLSmall(msg) {
  return '<div class="flex items-center justify-center py-8 text-sm text-gray-400">' +
    '<div class="w-8 h-8 rounded-full border-2 border-brand-100 border-t-brand-500 animate-spin"></div>' +
    '<span>' + (msg || 'Kurura...') + '</span>' +
  '</div>';
}

// --- Attractive splash shown while the Post Studio loads ---
function studioSplashHTML() {
  return '<div class="studio-splash">' +
    '<div class="splash-ring"></div>' +
    '<p>Post Studio irakurura...</p>' +
    '<small>Loading media library &amp; wallet balance</small>' +
  '</div>';
}

// Flash a loading shimmer on the live phone preview while media swaps.
function studioPreviewLoading(ms) {
  var box = document.getElementById('pvMedia');
  if (!box) return;
  box.classList.add('pv-loading');
  setTimeout(function () { box.classList.remove('pv-loading'); }, ms || 700);
}

// Brief highlight "pop" on a just-clicked media tile.
function studioTileFlash(el) {
  if (!el) return;
  el.classList.add('sel-flash');
  setTimeout(function () { el.classList.remove('sel-flash'); }, 600);
}

function dashNumLarge(n) {
  if (n == null || isNaN(Number(n))) return '0';
  n = Number(n);
  if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
}

// Mobile-friendly number formatting
function dashNumMobile(n) {
  if (n == null || isNaN(Number(n))) return '0';
  n = Number(n);
  if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1000) return (n / 1000) + 'K';
  return String(Math.round(n));
}

// --- Section-specific skeleton helpers ---
function skeletonOverview() {
  return '<div class="fade-in">' +
    '<div class="flex items-center justify-between mb-6">' +
      '<div><div class="h-7 w-48 bg-gray-200 rounded-lg animate-pulse mb-2"></div><div class="h-4 w-32 bg-gray-100 rounded animate-pulse"></div></div>' +
      '<div class="h-10 w-32 bg-gray-200 rounded-xl animate-pulse"></div>' +
    '</div>' +
    '<div class="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-8">' +
      Array(5).fill(0).map(function() {
        return '<div class="stat-card"><div class="h-10 w-10 bg-gray-200 rounded-xl animate-pulse mb-3"></div><div class="h-6 w-20 bg-gray-200 rounded animate-pulse mb-1"></div><div class="h-3 w-24 bg-gray-100 rounded animate-pulse"></div></div>';
      }).join('') +
    '</div>' +
    '<div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">' +
      Array(4).fill(0).map(function() {
        return '<div class="stat-card"><div class="h-10 w-10 bg-gray-200 rounded-xl animate-pulse mb-3"></div><div class="h-4 w-28 bg-gray-200 rounded animate-pulse mb-1"></div><div class="h-3 w-36 bg-gray-100 rounded animate-pulse"></div></div>';
      }).join('') +
    '</div>' +
    '<div class="bg-white rounded-2xl p-6 shadow-sm">' +
      '<div class="h-5 w-56 bg-gray-200 rounded animate-pulse mb-4"></div>' +
      Array(3).fill(0).map(function() {
        return '<div class="flex items-center justify-between py-3" style="border-bottom:1px solid #f1f5f9"><div><div class="h-4 w-48 bg-gray-200 rounded animate-pulse mb-1"></div><div class="h-3 w-24 bg-gray-100 rounded animate-pulse"></div></div><div class="h-5 w-20 bg-gray-100 rounded animate-pulse"></div></div>';
      }).join('') +
    '</div></div>';
}

function skeletonOverviewMobile() {
  return '<div class="fade-in">' +
    '<div class="space-y-4">' +
      '<div class="stat-card-mobile"><div class="h-6 w-12 bg-gray-200 rounded-xl animate-pulse mb-2"></div><div class="h-4 w-20 bg-gray-100 rounded animate-pulse"></div></div>' +
      '<div class="stat-card-mobile"><div class="h-6 w-12 bg-gray-200 rounded-xl animate-pulse mb-2"></div><div class="h-4 w-20 bg-gray-100 rounded animate-pulse"></div></div>' +
      '<div class="stat-card-mobile"><div class="h-6 w-12 bg-gray-200 rounded-xl animate-pulse mb-2"></div><div class="h-4 w-20 bg-gray-100 rounded animate-pulse"></div></div>' +
      '<div class="stat-card-mobile"><div class="h-6 w-12 bg-gray-200 rounded-xl animate-pulse mb-2"></div><div class="h-4 w-20 bg-gray-100 rounded animate-pulse"></div></div>' +
      '<div class="stat-card-mobile"><div class="h-6 w-12 bg-gray-200 rounded-xl animate-pulse mb-2"></div><div class="h-4 w-20 bg-gray-100 rounded animate-pulse"></div></div>' +
    '</div>' +
  '</div>';
}

function skeletonPosts() {
  return '<div class="fade-in">' +
    '<div class="flex items-center justify-between mb-6">' +
      '<div class="h-7 w-56 bg-gray-200 rounded-lg animate-pulse"></div>' +
      '<div class="h-10 w-32 bg-gray-200 rounded-xl animate-pulse"></div>' +
    '</div>' +
    Array(3).fill(0).map(function() {
      return '<div class="bg-white rounded-2xl p-6 shadow-sm mb-4">' +
        '<div class="flex gap-4 mb-4">' +
          '<div class="w-32 h-32 bg-gray-200 rounded-xl animate-pulse flex-shrink-0"></div>' +
          '<div class="w-32 h-32 bg-gray-200 rounded-xl animate-pulse flex-shrink-0"></div>' +
        '</div>' +
        '<div class="h-5 w-48 bg-gray-200 rounded animate-pulse mb-2"></div>' +
        '<div class="h-3 w-full bg-gray-100 rounded animate-pulse mb-1"></div>' +
        '<div class="h-3 w-2/3 bg-gray-100 rounded animate-pulse"></div>' +
      '</div>';
    }).join('') + '</div>';
}

function skeletonFavorites() {
  return '<div class="fade-in">' +
    '<div class="h-7 w-40 bg-gray-200 rounded-lg animate-pulse mb-6"></div>' +
    Array(2).fill(0).map(function() {
      return '<div class="bg-white rounded-2xl p-5 shadow-sm flex gap-4 items-center mb-3">' +
        '<div class="w-16 h-16 bg-gray-200 rounded-xl animate-pulse flex-shrink-0"></div>' +
        '<div class="flex-1"><div class="h-5 w-40 bg-gray-200 rounded animate-pulse mb-2"></div><div class="h-3 w-full bg-gray-100 rounded animate-pulse mb-1"></div><div class="h-3 w-20 bg-gray-200 rounded animate-pulse"></div></div>' +
      '</div>';
    }).join('') + '</div>';
}

function skeletonMedia() {
  return '<div class="fade-in">' +
    '<div class="h-7 w-48 bg-gray-200 rounded-lg animate-pulse mb-6"></div>' +
    '<div class="bg-white rounded-2xl p-6 shadow-sm mb-6">' +
      '<div class="h-40 bg-gray-100 rounded-xl animate-pulse"></div>' +
    '</div>' +
    '<div class="media-grid">' +
      Array(6).fill(0).map(function() {
        return '<div class="bg-white shadow-sm rounded-xl overflow-hidden"><div class="h-40 bg-gray-200 animate-pulse"></div></div>';
      }).join('') +
    '</div></div>';
}

function skeletonSocial() {
  return '<div class="fade-in">' +
    '<div class="h-7 w-56 bg-gray-200 rounded-lg animate-pulse mb-6"></div>' +
    '<div class="h-4 w-80 bg-gray-100 rounded animate-pulse mb-6"></div>' +
    Array(4).fill(0).map(function() {
      return '<div class="bg-white rounded-2xl p-6 shadow-sm flex items-center justify-between mb-4">' +
        '<div class="flex items-center gap-4"><div class="w-12 h-12 bg-gray-200 rounded-xl animate-pulse"></div><div><div class="h-5 w-28 bg-gray-200 rounded animate-pulse mb-1"></div><div class="h-3 w-36 bg-gray-100 rounded animate-pulse"></div></div></div>' +
        '<div class="h-10 w-24 bg-gray-200 rounded-xl animate-pulse"></div>' +
      '</div>';
    }).join('') + '</div>';
}

function skeletonWallet() {
  return '<div class="fade-in">' +
    '<div class="h-7 w-24 bg-gray-200 rounded-lg animate-pulse mb-6"></div>' +
    '<div class="rounded-2xl p-8 mb-6 bg-gray-200 animate-pulse" style="height:120px"></div>' +
    '<div class="rounded-2xl p-6 mb-6 bg-gray-100 animate-pulse" style="height:100px"></div>' +
    '<div class="bg-white rounded-2xl p-6 shadow-sm mb-6">' +
      '<div class="h-5 w-40 bg-gray-200 rounded animate-pulse mb-4"></div>' +
      '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">' +
        Array(4).fill(0).map(function() {
          return '<div class="h-12 bg-gray-100 rounded-xl animate-pulse"></div>';
        }).join('') +
      '</div></div>' +
    '<div class="bg-white rounded-2xl p-6 shadow-sm">' +
      '<div class="h-5 w-36 bg-gray-200 rounded animate-pulse mb-4"></div>' +
      Array(3).fill(0).map(function() {
        return '<div class="flex items-center gap-3 py-3" style="border-bottom:1px solid #f1f5f9"><div class="w-10 h-10 bg-gray-200 rounded-full animate-pulse"></div><div class="flex-1"><div class="h-4 w-48 bg-gray-200 rounded animate-pulse mb-1"></div><div class="h-3 w-24 bg-gray-100 rounded animate-pulse"></div></div><div class="h-5 w-20 bg-gray-200 rounded animate-pulse"></div></div>';
      }).join('') +
    '</div></div>';
}

function skeletonWalletMobile() {
  return '<div class="fade-in">' +
    '<div class="space-y-3">' +
      '<div class="rounded-2xl p-4 bg-gray-200 animate-pulse" style="height:80px"></div>' +
      '<div class="rounded-2xl p-4 bg-gray-100 animate-pulse" style="height:60px"></div>' +
      '<div class="rounded-2xl p-4 bg-gray-200 animate-pulse" style="height:80px"></div>' +
      '<div class="rounded-2xl p-4 bg-gray-100 animate-pulse" style="height:60px"></div>' +
      '<div class="rounded-2xl p-4 bg-gray-200 animate-pulse" style="height:80px"></div>' +
    '</div>' +
  '</div>';
}

function skeletonBanners() {
  return '<div class="fade-in">' +
    '<div class="h-7 w-56 bg-gray-200 rounded-lg animate-pulse mb-6"></div>' +
    '<div class="bg-white rounded-2xl p-8 shadow-sm mb-6">' +
      '<div class="h-48 bg-gray-100 rounded-xl animate-pulse mb-4"></div>' +
      '<div class="flex gap-3 justify-center">' +
        Array(3).fill(0).map(function() { return '<div class="h-10 w-40 bg-gray-200 rounded-xl animate-pulse"></div>'; }).join('') +
      '</div></div>' +
    '<div class="bg-white rounded-2xl p-6 shadow-sm">' +
      '<div class="h-5 w-40 bg-gray-200 rounded animate-pulse mb-4"></div>' +
      Array(2).fill(0).map(function() {
        return '<div class="flex items-center gap-3 py-3" style="border-bottom:1px solid #f1f5f9"><div class="w-12 h-12 bg-gray-200 rounded-lg animate-pulse"></div><div class="flex-1"><div class="h-4 w-40 bg-gray-200 rounded animate-pulse mb-1"></div><div class="h-3 w-24 bg-gray-100 rounded animate-pulse"></div></div></div>';
      }).join('') +
    '</div></div>';
}

function skeletonProducts() {
  return '<div class="fade-in">' +
    '<div class="flex items-center justify-between mb-6">' +
      '<div class="h-7 w-40 bg-gray-200 rounded-lg animate-pulse"></div>' +
      '<div class="h-10 w-28 bg-gray-200 rounded-xl animate-pulse"></div>' +
    '</div>' +
    Array(3).fill(0).map(function() {
      return '<div class="bg-white rounded-2xl shadow-sm p-4 flex items-center gap-4 mb-3">' +
        '<div class="w-16 h-16 bg-gray-200 rounded-lg animate-pulse flex-shrink-0"></div>' +
        '<div class="flex-1"><div class="h-5 w-48 bg-gray-200 rounded animate-pulse mb-2"></div><div class="h-3 w-32 bg-gray-100 rounded animate-pulse mb-1"></div><div class="h-3 w-16 bg-gray-200 rounded-full animate-pulse"></div></div>' +
      '</div>';
    }).join('') + '</div>';
}

function skeletonSettings() {
  return '<div class="fade-in max-w-2xl">' +
    '<div class="h-7 w-36 bg-gray-200 rounded-lg animate-pulse mb-6"></div>' +
    '<div class="bg-white rounded-2xl p-6 shadow-sm mb-6">' +
      '<div class="h-5 w-24 bg-gray-200 rounded animate-pulse mb-4"></div>' +
      '<div class="flex items-center gap-4 mb-5 p-4 rounded-xl bg-gray-50"><div class="w-18 h-18 bg-gray-200 rounded-full animate-pulse" style="width:72px;height:72px"></div><div class="flex-1"><div class="h-4 w-32 bg-gray-200 rounded animate-pulse mb-2"></div><div class="h-3 w-48 bg-gray-100 rounded animate-pulse"></div></div></div>' +
      Array(4).fill(0).map(function() {
        return '<div class="mb-4"><div class="h-4 w-24 bg-gray-200 rounded animate-pulse mb-2"></div><div class="h-11 w-full bg-gray-100 rounded-xl animate-pulse"></div></div>';
      }).join('') +
      '<div class="h-10 w-32 bg-gray-200 rounded-xl animate-pulse mt-4"></div>' +
    '</div>' +
    '<div class="bg-white rounded-2xl p-6 shadow-sm">' +
      '<div class="h-5 w-24 bg-gray-200 rounded animate-pulse mb-4"></div>' +
      Array(5).fill(0).map(function() {
        return '<div class="flex items-center justify-between py-2" style="border-bottom:1px solid #f1f5f9"><div class="h-4 w-24 bg-gray-100 rounded animate-pulse"></div><div class="h-4 w-32 bg-gray-200 rounded animate-pulse"></div></div>';
      }).join('') +
    '</div></div>';
}

// --- Error placeholder (with retry button) ---
function friendlyError(err) {
  var msg = (err && err.message) ? String(err.message) : '';
  if (!msg || /failed to fetch|networkerror|load failed|typeerror/i.test(msg)) {
    return 'Nta server ihari cyangwa network ihagaritse. Ongera ugerageze.';
  }
  return msg;
}

function errorHTML(msg, retryFn) {
  msg = friendlyError(msg);
  return '<div class="flex flex-col items-center justify-center py-20">' +
    '<div class="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center mb-4">' +
      '<svg class="w-8 h-8 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z"/></svg>' +
    '</div>' +
    '<p class="text-gray-600 font-medium mb-1">Kubonye ikibazo</p>' +
    '<p class="text-sm text-gray-400 mb-4 text-center max-w-sm">' + msg + '</p>' +
    (retryFn ? '<button onclick="' + retryFn + '()" class="px-5 py-2.5 bg-brand-500 hover:bg-brand-600 text-white text-sm font-semibold rounded-xl transition flex items-center gap-2"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg> Ongera</button>' : '') +
  '</div>';
}

// ============================================
// 1. OVERVIEW SECTION - live activity + analytics
// ============================================
var dashboardState = {
  stats: {},
  activity: [],
  series: [],
  counts: { all: 0, sales: 0, engagement: 0, followers: 0, requests: 0 },
  filter: 'all',
  updatedAt: null,
  loaded: false,
  feedError: false,
  loading: false
};

var dashLiveState = {
  socket: null,
  mode: 'connecting',
  pollTimer: null,
  refreshTimer: null
};

function dashNum(n) {
  if (n == null || isNaN(Number(n))) return '0';
  n = Number(n);
  if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
}

function dashTimeAgo(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  var s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 15) return 'ubu';
  if (s < 60) return s + 's';
  var m = Math.floor(s / 60);
  if (m < 60) return m + 'min';
  var h = Math.floor(m / 60);
  if (h < 24) return h + 'h';
  var days = Math.floor(h / 24);
  if (days < 7) return days + 'd';
  return d.toLocaleDateString('en', { month: 'short', day: 'numeric' });
}

function dashActorName(actor) {
  return (actor && (actor.businessName || actor.name)) || 'Member';
}

function dashActivityMeta(type) {
  var map = {
    order: { icon: 'shopping', bg: '#dcfce7', fg: '#15803d', label: 'Order' },
    like: { icon: 'heart', bg: '#fee2e2', fg: '#e11d48', label: 'Like' },
    comment: { icon: 'chat', bg: '#e0e7ff', fg: '#4338ca', label: 'Comment' },
    repost: { icon: 'share', bg: '#ede9fe', fg: '#7c3aed', label: 'Share' },
    product_like: { icon: 'heart', bg: '#ffe4e6', fg: '#be123c', label: 'Product like' },
    product_comment: { icon: 'box', bg: '#e0f2fe', fg: '#0369a1', label: 'Product Q' },
    follow: { icon: 'users', bg: '#fef3c7', fg: '#b45309', label: 'Follower' },
    friend_request: { icon: 'users', bg: '#fae8ff', fg: '#a21caf', label: 'Request' },
    post_published: { icon: 'send', bg: '#d1fae5', fg: '#047857', label: 'Published' }
  };
  return map[type] || { icon: 'sparkles', bg: '#eef2ff', fg: '#4f46e5', label: 'Activity' };
}

function dashAvatarHTML(actor, size) {
  var UI = window.PublisticUserUI || {};
  var sz = size || 28;
  var letter = String(dashActorName(actor)).charAt(0).toUpperCase();
  if (UI.avatar) return UI.avatar(actor || {}, { size: sz, className: 'activity-avatar', fallback: letter });
  return '<span class="activity-avatar" style="width:' + sz + 'px;height:' + sz + 'px">' + escHTML(letter) + '</span>';
}

function activityItemHTML(item) {
  var meta = dashActivityMeta(item.type);
  var actor = item.actor || null;
  var entity = item.entity || {};
  var iconSvg = window.IconLoader ? window.IconLoader.icon(meta.icon) : '';
  var UI = window.PublisticUserUI || {};
  var actorRole = actor && actor.role && UI.roleBadge ? UI.roleBadge(actor.role, { className: 'text-[9px]' }) : '';
  var actions = '';

  if (item.type === 'friend_request' && entity.friendRequestId) {
    actions = '<div class="activity-actions">' +
      '<button type="button" class="activity-btn ok" data-id="' + escAttribute(entity.friendRequestId) + '" onclick="event.stopPropagation();dashRespondFriend(this.dataset.id,\'accept\',this)">Accept</button>' +
      '<button type="button" class="activity-btn" data-id="' + escAttribute(entity.friendRequestId) + '" onclick="event.stopPropagation();dashRespondFriend(this.dataset.id,\'decline\',this)">Decline</button>' +
    '</div>';
  } else if (item.type === 'order') {
    actions = '<div class="activity-actions"><button type="button" class="activity-btn" onclick="event.stopPropagation();dashOpenActivity(\'/dashboard#orders\')">Open order</button></div>';
  } else if (item.type === 'comment' || item.type === 'product_comment') {
    actions = '<div class="activity-actions"><button type="button" class="activity-btn" onclick="event.stopPropagation();dashOpenActivity(\'/dashboard#feed\')">Reply</button></div>';
  }

  return '<div class="activity-item" data-category="' + escAttribute(item.category || 'engagement') + '" data-id="' + escAttribute(item.id) + '" data-link="' + escAttribute(item.link || '/dashboard#feed') + '" onclick="dashOpenActivity(this.dataset.link)" tabindex="0">' +
    '<div class="activity-ico" style="background:' + meta.bg + ';color:' + meta.fg + '">' + iconSvg + '</div>' +
    '<div class="activity-body">' +
      '<div class="activity-top">' +
        '<div class="activity-heading">' + (actor ? dashAvatarHTML(actor, 26) : '') +
          '<span class="activity-title">' + escHTML(item.title || meta.label) + '</span>' + actorRole +
        '</div>' +
        '<span class="activity-time" title="' + escAttribute(item.at || '') + '">' + dashTimeAgo(item.at) + '</span>' +
      '</div>' +
      (item.message ? '<p class="activity-msg">' + escHTML(item.message) + '</p>' : '') +
      '<div class="activity-meta"><span class="activity-type">' + escHTML(meta.label) + '</span>' +
        (item.status ? '<span class="activity-status">' + escHTML(item.status) + '</span>' : '') +
      '</div>' +
      actions +
    '</div>' +
  '</div>';
}

function dashFilteredActivity() {
  var filter = dashboardState.filter;
  if (!filter || filter === 'all') return dashboardState.activity;
  return dashboardState.activity.filter(function (item) { return item.category === filter; });
}

function renderActivityListHTML() {
  var items = dashFilteredActivity();
  if (!items.length) {
    var message = !dashboardState.loaded
      ? 'Kurura ibikorwa...'
      : dashboardState.feedError
        ? 'Ntibyashobotse kubona ibikorwa. Kanda ugerageze.'
        : dashboardState.filter === 'all'
          ? 'Nta bikorwa birabaho. Tangira uposte cyangwa usangize ibicuruzwa.'
          : 'Nta bikorwa muri iyi filter.';
    return '<div class="activity-empty">' +
      (window.IconLoader ? window.IconLoader.icon('sparkles') : '') +
      '<p>' + escHTML(message) + '</p>' +
      (dashboardState.feedError ? '<button type="button" class="activity-btn ok" onclick="refreshDashboard(false)">Ongera ugerageze</button>' : '') +
    '</div>';
  }
  return items.map(activityItemHTML).join('');
}

function renderActivityFeed(highlightId) {
  var list = document.getElementById('dashActivityFeed');
  if (!list) return;
  list.innerHTML = renderActivityListHTML();
  if (highlightId) {
    var children = list.children;
    for (var i = 0; i < children.length; i++) {
      if (children[i].getAttribute('data-id') === highlightId) {
        children[i].classList.add('new');
        break;
      }
    }
  }
}

function renderActivityFeedDesktop(d, stats) {
  var counts = dashboardState.counts || { all: 0, sales: 0, engagement: 0, followers: 0, requests: 0 };
  var livePill = '<span class="live-pill connecting" data-live-pill><span class="live-dot connecting" data-live-dot></span><span data-live-label>Connecting</span></span>';
  return '' +
    '<div class="dash-grid">' +
      '<div class="dash-col-main">' +
        '<div class="dash-card dash-activity-card">' +
          '<div class="dash-card-head">' +
            '<div>' +
              '<div class="dash-eyebrow">' + livePill + '<span class="dash-eyebrow-text">Live</span></div>' +
              '<h3>' + (window.IconLoader ? window.IconLoader.icon('sparkles') : '') + ' Recent activity</h3>' +
              '<p id="dashLiveStatus">Connecting to live updates...</p>' +
            '</div>' +
            '<button type="button" id="dashRefreshBtn" class="dash-icon-btn" onclick="refreshDashboard(false)" title="Refresh" aria-label="Refresh">' +
              (window.IconLoader ? window.IconLoader.icon('refresh') : '&#8635;') +
            '</button>' +
          '</div>' +
          '<div class="activity-tabs">' +
            '<button type="button" class="activity-tab active" data-filter="all" onclick="setActivityFilter(\'all\')">All <span data-af-count="all">' + (counts.all || 0) + '</span></button>' +
            '<button type="button" class="activity-tab" data-filter="sales" onclick="setActivityFilter(\'sales\')">Sales <span data-af-count="sales">' + (counts.sales || 0) + '</span></button>' +
            '<button type="button" class="activity-tab" data-filter="engagement" onclick="setActivityFilter(\'engagement\')">Engagement <span data-af-count="engagement">' + (counts.engagement || 0) + '</span></button>' +
            '<button type="button" class="activity-tab" data-filter="followers" onclick="setActivityFilter(\'followers\')">Followers <span data-af-count="followers">' + (counts.followers || 0) + '</span></button>' +
            '<button type="button" class="activity-tab" data-filter="requests" onclick="setActivityFilter(\'requests\')">Requests <span data-af-count="requests">' + (counts.requests || 0) + '</span></button>' +
          '</div>' +
          '<div id="dashActivityFeed" class="activity-feed">' + renderActivityListHTML() + '</div>' +
          '<div class="dash-card-foot"><span id="dashUpdatedAt">Waiting for data...</span><span>Real orders, followers &amp; engagement</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="dash-col-side">' +
        '<div class="dash-card">' +
          '<div class="dash-card-head"><div><h3>' + (window.IconLoader ? window.IconLoader.icon('chart') : '') + ' 7-day activity</h3><p>Orders, followers and engagement</p></div></div>' +
          '<div id="dashSpark" class="dash-spark">' + renderSparklineHTML() + '</div>' +
          '<div class="dash-spark-legend"><span>Last 7 days</span><span id="dashHeroOrders">' + ((stats.pendingOrders || 0) > 0 ? stats.pendingOrders + ' order zitegereje' : 'Nta order itegereje') + '</span></div>' +
        '</div>' +
        '<div class="dash-card">' +
          '<div class="dash-card-head"><div><h3>' + (window.IconLoader ? window.IconLoader.icon('send') : '') + ' Quick actions</h3><p>Common seller tasks</p></div></div>' +
          '<div class="dash-tools">' +
            '<button type="button" class="dash-tool" onclick="showSection(\'create\')"><span class="dash-tool-ico" style="background:#eef2ff;color:#4f46e5">' + (window.IconLoader ? window.IconLoader.icon('plus') : '+') + '</span><span class="dash-tool-body"><strong>Create post</strong><small>Publish or schedule content</small></span><span class="dash-tool-arrow">&rsaquo;</span></button>' +
            '<button type="button" class="dash-tool" onclick="showSection(\'products\')"><span class="dash-tool-ico" style="background:#ecfeff;color:#0891b2">' + (window.IconLoader ? window.IconLoader.icon('box') : '') + '</span><span class="dash-tool-body"><strong>Add product</strong><small>List items in marketplace</small></span><span class="dash-tool-arrow">&rsaquo;</span></button>' +
            '<button type="button" class="dash-tool" onclick="showSection(\'orders\')"><span class="dash-tool-ico" style="background:#dcfce7;color:#15803d">' + (window.IconLoader ? window.IconLoader.icon('shopping') : '') + '</span><span class="dash-tool-body"><strong>Orders</strong><small>Review pending orders</small></span>' + ((stats.pendingOrders || 0) > 0 ? '<span class="dash-tool-badge">' + stats.pendingOrders + '</span>' : '<span class="dash-tool-arrow">&rsaquo;</span>') + '</button>' +
            '<button type="button" class="dash-tool" onclick="copyStoreLink()"><span class="dash-tool-ico" style="background:#fef3c7;color:#b45309">' + (window.IconLoader ? window.IconLoader.icon('link') : '') + '</span><span class="dash-tool-body"><strong>Copy store link</strong><small>Share with customers</small></span><span class="dash-tool-arrow">&rsaquo;</span></button>' +
          '</div>' +
        '</div>' +
        (d.recentTransactions && d.recentTransactions.length ? '<div class="dash-card"><div class="dash-card-head"><div><h3>' + (window.IconLoader ? window.IconLoader.icon('wallet') : '') + ' Recent transactions</h3><p>Latest wallet activity</p></div><button type="button" class="dash-link-btn" onclick="showSection(\'wallet\')">View all</button></div><div class="dash-tx-list">' + d.recentTransactions.slice(0, 4).map(transactionRowHTML).join('') + '</div></div>' : '') +
      '</div>' +
    '</div>';
}

function renderActivityFeedMobile(d, stats) {
  var counts = dashboardState.counts || { all: 0, sales: 0, engagement: 0, followers: 0, requests: 0 };
  return '' +
    '<div class="dash-card dash-activity-card">' +
      '<div class="dash-card-head">' +
        '<div><h3>' + (window.IconLoader ? window.IconLoader.icon('sparkles') : '') + ' Recent activity</h3><p id="dashLiveStatus">Connecting to live updates...</p></div>' +
        '<button type="button" id="dashRefreshBtn" class="dash-icon-btn" onclick="refreshDashboard(false)" title="Refresh" aria-label="Refresh">' + (window.IconLoader ? window.IconLoader.icon('refresh') : '&#8635;') + '</button>' +
      '</div>' +
      '<div class="activity-tabs">' +
        '<button type="button" class="activity-tab active" data-filter="all" onclick="setActivityFilter(\'all\')">All <span data-af-count="all">' + (counts.all || 0) + '</span></button>' +
        '<button type="button" class="activity-tab" data-filter="sales" onclick="setActivityFilter(\'sales\')">Sales <span data-af-count="sales">' + (counts.sales || 0) + '</span></button>' +
        '<button type="button" class="activity-tab" data-filter="engagement" onclick="setActivityFilter(\'engagement\')">Engagement <span data-af-count="engagement">' + (counts.engagement || 0) + '</span></button>' +
      '</div>' +
      '<div id="dashActivityFeed" class="activity-feed">' + renderActivityListHTML() + '</div>' +
      '<div class="dash-card-foot"><span id="dashUpdatedAt">Waiting for data...</span></div>' +
    '</div>';
}

function renderActivityTabs() {
  var counts = { all: 0, sales: 0, engagement: 0, followers: 0, requests: 0 };
  dashboardState.activity.forEach(function (item) {
    counts.all += 1;
    if (counts[item.category] !== undefined) counts[item.category] += 1;
  });
  dashboardState.counts = counts;

  ['all', 'sales', 'engagement', 'followers', 'requests'].forEach(function (key) {
    var badge = document.querySelector('[data-af-count="' + key + '"]');
    if (badge) badge.textContent = counts[key] || 0;
  });
  document.querySelectorAll('.activity-tab').forEach(function (btn) {
    btn.classList.toggle('active', btn.getAttribute('data-filter') === dashboardState.filter);
  });
}

function setActivityFilter(filter) {
  dashboardState.filter = filter || 'all';
  renderActivityTabs();
  renderActivityFeed();
}

function dashOpenActivity(link) {
  var target = String(link || '');
  if (!target) return;
  if (target.indexOf('/dashboard#') === 0) {
    showSection(target.split('#')[1] || 'overview');
    return;
  }
  if (target.indexOf('/dashboard') === 0) {
    showSection('overview');
    return;
  }
  if (target.charAt(0) === '/') {
    window.location.href = target;
    return;
  }
  showSection('overview');
}

async function dashRespondFriend(id, action, btn) {
  if (!id) return;
  if (btn) { btn.disabled = true; btn.textContent = '...'; }
  try {
    var res = await fetch('/api/friends/' + action + '/' + encodeURIComponent(id), {
      method: 'PUT',
      headers: authHeaders()
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    dashboardState.activity = dashboardState.activity.filter(function (item) {
      return !(item.type === 'friend_request' && item.entity && item.entity.friendRequestId === id);
    });
    if (dashboardState.stats.pendingFriendRequests) {
      dashboardState.stats.pendingFriendRequests = Math.max(0, dashboardState.stats.pendingFriendRequests - 1);
    }
    renderActivityFeed();
    renderActivityTabs();
    renderLiveStats();
    dashToast(action === 'accept' ? 'Ubuhamya bwemejwe.' : 'Ubuhamya bwanze.', 'ok');
  } catch (err) {
    dashToast(friendlyError(err), 'err');
    if (btn) { btn.disabled = false; btn.textContent = action === 'accept' ? 'Accept' : 'Decline'; }
  }
}

function renderSparklineHTML() {
  var series = dashboardState.series || [];
  if (!series.length) return '<p class="activity-empty-simple">Nta makuru arahari.</p>';
  var max = Math.max.apply(null, series.map(function (d) { return Number(d.total) || 0; }).concat([1]));
  return series.map(function (d) {
    var height = Math.max(6, Math.round(((Number(d.total) || 0) / max) * 100));
    return '<div class="dash-spark-col" title="' + escAttribute(d.date) + ' - ' +
      (d.orders || 0) + ' orders, ' + (d.engagement || 0) + ' engagement, ' + (d.followers || 0) + ' followers">' +
      '<div class="dash-spark-track"><div class="dash-spark-bar" style="height:' + height + '%"></div></div>' +
      '<span class="dash-spark-label">' + escHTML(d.label) + '</span>' +
    '</div>';
  }).join('');
}

function renderSparkline() {
  var el = document.getElementById('dashSpark');
  if (!el) return;
  el.innerHTML = renderSparklineHTML();
}

function renderLiveStats() {
  var stats = dashboardState.stats || {};
  var map = {
    pendingOrders: stats.pendingOrders,
    followers: stats.followers,
    engagement: stats.engagement,
    postComments: stats.postComments,
    pendingFriendRequests: stats.pendingFriendRequests
  };

  document.querySelectorAll('[data-live-stat]').forEach(function (el) {
    var key = el.getAttribute('data-live-stat');
    if (map[key] === undefined) return;
    el.textContent = dashNum(map[key]);
  });

  var heroOrders = document.getElementById('dashHeroOrders');
  if (heroOrders) {
    heroOrders.textContent = (stats.pendingOrders || 0) > 0
      ? stats.pendingOrders + ' order zitegereje'
      : 'Nta order itegereje';
  }
}

function dashUpdatedText() {
  var el = document.getElementById('dashUpdatedAt');
  if (!el) return;
  if (!dashboardState.updatedAt) {
    el.textContent = 'Waiting for data...';
    return;
  }
  var secs = Math.max(0, Math.round((Date.now() - dashboardState.updatedAt.getTime()) / 1000));
  el.textContent = secs < 10 ? 'Updated just now' : (secs < 90 ? 'Updated ' + secs + 's ago' : 'Updated ' + Math.round(secs / 60) + 'm ago');
}

function dashToast(message, kind) {
  var el = document.getElementById('dashToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'dashToast';
    el.className = 'dash-toast';
    document.body.appendChild(el);
  }
  var icons = { ok: 'check', err: 'close', info: 'sparkles' };
  var iconSvg = window.IconLoader ? window.IconLoader.icon(icons[kind] || icons.info) : '';
  el.className = 'dash-toast show ' + (kind || 'info');
  el.innerHTML = '<span class="dash-toast-ico">' + iconSvg + '</span><span>' + escHTML(message) + '</span>';
  clearTimeout(el._t);
  el._t = setTimeout(function () { el.classList.remove('show'); }, 3200);
}

function setDashLiveMode(mode) {
  dashLiveState.mode = mode;
  var labels = { live: 'Live', connecting: 'Connecting', offline: 'Reconnecting', polling: 'Polling' };
  document.querySelectorAll('[data-live-dot]').forEach(function (dot) {
    dot.className = 'live-dot ' + mode;
  });
  document.querySelectorAll('[data-live-label]').forEach(function (el) {
    el.textContent = labels[mode] || 'Live';
  });
  document.querySelectorAll('[data-live-pill]').forEach(function (pill) {
    pill.className = 'live-pill ' + mode;
  });
  var status = document.getElementById('dashLiveStatus');
  if (status) {
    status.textContent = mode === 'live'
      ? 'Real-time updates connected'
      : mode === 'polling'
        ? 'Auto-refresh every 30 seconds'
        : mode === 'offline'
          ? 'Connection lost â€” reconnecting'
          : 'Connecting to live updates...';
  }
}

function dashApplyFeed(data) {
  dashboardState.stats = data.stats || dashboardState.stats;
  dashboardState.activity = data.activity || [];
  dashboardState.series = data.series || dashboardState.series;
  dashboardState.counts = data.counts || dashboardState.counts;
  dashboardState.updatedAt = new Date(data.serverTime || Date.now());
  dashboardState.loaded = true;
  dashboardState.feedError = false;
  renderActivityFeed();
  renderActivityTabs();
  renderLiveStats();
  renderSparkline();
  dashUpdatedText();
}

var dashboardFeedInFlight = null;

function fetchDashboardFeed() {
  if (!dashboardFeedInFlight) {
    dashboardFeedInFlight = fetch('/api/dashboard/feed', { headers: authHeaders() })
      .then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw new Error(data.error || 'Failed');
          return data;
        });
      })
      .finally(function () { dashboardFeedInFlight = null; });
  }
  return dashboardFeedInFlight;
}

async function refreshDashboard(silent) {
  if (dashboardState.loading) return;
  dashboardState.loading = true;
  var btn = document.getElementById('dashRefreshBtn');
  if (btn && !silent) {
    btn.classList.add('spinning');
    btn.disabled = true;
  }
  try {
    var data = await fetchDashboardFeed();
    dashApplyFeed(data);
  } catch (err) {
    dashboardState.feedError = true;
    renderActivityFeed();
    if (!silent) dashToast(friendlyError(err), 'err');
  } finally {
    dashboardState.loading = false;
    if (btn) {
      btn.classList.remove('spinning');
      btn.disabled = false;
    }
  }
}

async function pollDashboardRealtime() {
  try {
    var res = await fetch('/api/dashboard/realtime', { headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    if (data.stats) dashApplyStats(data.stats);
    if (Array.isArray(data.series)) {
      dashboardState.series = data.series;
      renderSparkline();
    }
  } catch (err) {
    dashboardState.feedError = true;
  }
}

function startDashboardPolling() {
  if (dashLiveState.pollTimer) return;
  dashLiveState.pollTimer = setInterval(function () {
    if (document.visibilityState !== 'hidden') pollDashboardRealtime();
  }, 30000);
}

function stopDashboardPolling() {
  if (dashLiveState.pollTimer) {
    clearInterval(dashLiveState.pollTimer);
    dashLiveState.pollTimer = null;
  }
}

function dashApplyStats(patch) {
  if (!patch || typeof patch !== 'object') return;
  Object.keys(patch).forEach(function (key) {
    dashboardState.stats[key] = patch[key];
  });
  renderLiveStats();
  if (currentSection === 'analytics') scheduleAnalyticsRefresh();
}

var lastRealtimeActivityId = null;

function dashReceiveActivity(payload) {
  var activity = payload && payload.activity;
  if (!activity || !activity.id) return;
  if (activity.id === lastRealtimeActivityId) return;
  lastRealtimeActivityId = activity.id;

  var exists = dashboardState.activity.some(function (item) { return item.id === activity.id; });
  if (!exists) {
    dashboardState.activity.unshift(activity);
    if (dashboardState.activity.length > 40) dashboardState.activity = dashboardState.activity.slice(0, 40);
  }

  if (currentSection === 'overview') {
    renderActivityFeed(exists ? null : activity.id);
    renderActivityTabs();
  }
  if (currentSection === 'analytics') scheduleAnalyticsRefresh();
  dashScheduleRefresh();
}

function dashScheduleRefresh() {
  clearTimeout(dashLiveState.refreshTimer);
  dashLiveState.refreshTimer = setTimeout(function () {
    if (currentSection === 'overview') refreshDashboard(true);
    else if (currentSection === 'analytics') scheduleAnalyticsRefresh();
  }, 900);
}

function dashRefreshCurrentSection(resources) {
  var map = {
    media: renderMedia,
    posts: renderPosts,
    products: renderProducts,
    orders: renderOrders,
    wallet: renderWallet,
    referrals: renderReferrals,
    social: renderSocial,
    analytics: renderAnalytics
  };
  var sectionMap = {
    media: 'media', posts: 'posts', products: 'products', orders: 'orders',
    wallet: 'wallet', referrals: 'referrals', social: 'social', analytics: 'analytics'
  };
  for (var i = 0; i < resources.length; i += 1) {
    var section = sectionMap[resources[i]];
    if (section && section === currentSection && map[section]) {
      map[section]();
      return;
    }
  }
  if (currentSection === 'overview') dashScheduleRefresh();
}

function initDashboardRealtime() {
  if (dashLiveState.socket) return;

  if (!window.PBLive) {
    setDashLiveMode('polling');
    startDashboardPolling();
    return;
  }

  setDashLiveMode('connecting');
  window.PBLive.connect();
  dashLiveState.socket = window.PBLive.getSocket();

  window.PBLive.on('status', function (payload) {
    var status = payload && payload.status;
    var mode = { live: 'live', offline: 'offline', polling: 'polling', off: 'offline' }[status] || 'connecting';
    setDashLiveMode(mode);
    if (status === 'live') {
      stopDashboardPolling();
      refreshDashboard(true);
    } else {
      startDashboardPolling();
    }
  });

  window.PBLive.on('dashboard:activity', function (payload) { dashReceiveActivity(payload); });
  window.PBLive.on('dashboard:stats', function (payload) { dashApplyStats(payload && payload.stats); });
  window.PBLive.on('notification:new', function () { dashScheduleRefresh(); });
  window.PBLive.on('chat:message', function () {
    if (currentSection === 'overview') dashScheduleRefresh();
  });

  window.PBLive.watch(['media'], function () { dashRefreshCurrentSection(['media']); });
  window.PBLive.watch(['posts', 'feed'], function () { dashRefreshCurrentSection(['posts']); });
  window.PBLive.watch(['products', 'marketplace'], function () { dashRefreshCurrentSection(['products']); });
  window.PBLive.watch(['orders', 'wallet'], function () { dashRefreshCurrentSection(['orders', 'wallet']); });
  window.PBLive.watch(['social', 'friends'], function () { dashRefreshCurrentSection(['social']); });
  window.PBLive.watch(['analytics'], function () { dashRefreshCurrentSection(['analytics']); });
}

function copyStoreLink() {
  var user = getUser() || {};
  if (!user.storeSlug) {
    dashToast('Shyiramo izina ry\'ubucuruzi kugira ngo ubone store link.', 'err');
    showSection('settings');
    return;
  }
  var url = window.location.origin + '/store/' + encodeURIComponent(user.storeSlug);

  function fallbackCopy() {
    var input = document.createElement('input');
    input.value = url;
    document.body.appendChild(input);
    input.select();
    try { document.execCommand('copy'); dashToast('Store link yabitswe. Sangiza abakiriya!', 'ok'); }
    catch (e) { window.prompt('Copy this store link:', url); }
    document.body.removeChild(input);
  }

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(function () {
      dashToast('Store link yabitswe. Sangiza abakiriya!', 'ok');
    }).catch(fallbackCopy);
  } else {
    fallbackCopy();
  }
}

function transactionRowHTML(t) {
  var positive = t.type === 'topup';
  return '<div class="dash-tx-row">' +
    '<div class="dash-tx-main">' +
      '<p class="dash-tx-desc">' + escHTML(t.description || 'Transaction') + '</p>' +
      '<p class="dash-tx-date">' + new Date(t.createdAt).toLocaleDateString('en', { month: 'short', day: 'numeric' }) + '</p>' +
    '</div>' +
    '<span class="dash-tx-amount ' + (positive ? 'up' : 'down') + '">' +
      (positive ? '+' : '-') + Number(t.amount || 0).toLocaleString() + ' RWF' +
    '</span>' +
  '</div>';
}

async function renderOverview() {
  var main = document.getElementById('mainContent');
  var user = getUser();
  var isMobile = window.innerWidth < 768;

  main.innerHTML = isMobile ? skeletonOverviewMobile() : skeletonOverview();

    var feedPromise = fetchDashboardFeed().catch(function () { return null; });

    try {
      var res = await fetch('/api/dashboard/overview', { headers: authHeaders() });
      var data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');

      var d = data.dashboard;
      var stats = dashboardState.stats || {
        pendingOrders: 0,
        followers: 0,
        engagement: 0,
        postComments: 0,
        pendingFriendRequests: 0
      };

      dashboardState.stats = stats;
      dashboardState.loaded = false;
      dashboardState.feedError = false;
      dashboardState.filter = dashboardState.filter || 'all';

      var connectedCount = (d.socialAccounts || []).filter(function (a) { return a.isConnected; }).length;
      var user = getUser();
      var subStatus = 'none';
      var subExpiry = null;
      if (user) {
        var now = new Date();
        if (user.subscriptionExpiry && new Date(user.subscriptionExpiry) > now) {
          subStatus = 'active';
          subExpiry = new Date(user.subscriptionExpiry);
        } else if (user.subscriptionExpiry) {
          subStatus = 'expired';
        }
      }

      var subBanner = subBannerHTML(subStatus);

      var kpis = isMobile
        ? renderKPIsMobile(d, stats, connectedCount, user, subStatus, subExpiry)
        : renderKPIsDesktop(d, stats, connectedCount, user, subStatus, subExpiry);

      var activityHTML = isMobile
        ? renderActivityFeedMobile(d, stats)
        : renderActivityFeedDesktop(d, stats);

      main.innerHTML =
        '<div class="fade-in">' +
          subBanner +
          kpis +
          activityHTML +
        '</div>';

      // Apply feed data (already in-flight) then start live updates.
      feedPromise.then(function (feedData) {
        if (feedData && feedData.success) {
          dashApplyFeed(feedData);
        } else {
          refreshDashboard(true);
        }
      });
      startDashboardPolling();
      initDashboardRealtime();

  } catch (err) {
    main.innerHTML = errorHTML(friendlyError(err), 'renderOverview');
  }
}

function renderKPIsDesktop(d, stats, connectedCount, user, subStatus, subExpiry) {
  return '' +
    '<div class="dash-kpis">' +
      '<button type="button" class="dash-kpi" onclick="showSection(\'posts\')">' +
        '<span class="dash-kpi-icon" style="background:#eef2ff;color:#4f46e5"><i data-icon="pencil"></i></span>' +
        '<span class="dash-kpi-label">Posts</span>' +
        '<span class="dash-kpi-value">' + d.posts.total + '</span>' +
        '<span class="dash-kpi-sub">' + d.posts.posted + ' posted Â· ' + d.posts.scheduled + ' scheduled</span>' +
      '</button>' +
      '<button type="button" class="dash-kpi" onclick="showSection(\'orders\')">' +
        '<span class="dash-kpi-icon" style="background:#dcfce7;color:#15803d"><i data-icon="shopping"></i></span>' +
        '<span class="dash-kpi-label">Pending orders</span>' +
        '<span class="dash-kpi-value" data-live-stat="pendingOrders">' + dashNum(stats.pendingOrders) + '</span>' +
        '<span class="dash-kpi-sub">Awitegereje igisubizo</span>' +
      '</button>' +
      '<button type="button" class="dash-kpi" onclick="showSection(\'feed\')">' +
        '<span class="dash-kpi-icon" style="background:#fef3c7;color:#b45309"><i data-icon="users"></i></span>' +
        '<span class="dash-kpi-label">Followers</span>' +
        '<span class="dash-kpi-value" data-live-stat="followers">' + dashNum(stats.followers) + '</span>' +
        '<span class="dash-kpi-sub">Abakurikira mu marketplace</span>' +
      '</button>' +
      '<button type="button" class="dash-kpi" onclick="showSection(\'analytics\')">' +
        '<span class="dash-kpi-icon" style="background:#fce7f3;color:#be185d"><i data-icon="chart"></i></span>' +
        '<span class="dash-kpi-label">Engagement</span>' +
        '<span class="dash-kpi-value" data-live-stat="engagement">' + dashNum(stats.engagement) + '</span>' +
        '<span class="dash-kpi-sub">Likes, comments &amp; shares</span>' +
      '</button>' +
      '<button type="button" class="dash-kpi" onclick="showSection(\'wallet\')">' +
        '<span class="dash-kpi-icon" style="background:#e0f2fe;color:#0369a1"><i data-icon="wallet"></i></span>' +
        '<span class="dash-kpi-label">Wallet</span>' +
        '<span class="dash-kpi-value" style="font-size:22px">' + Number(d.user.walletBalance || 0).toLocaleString() + ' <small>RWF</small></span>' +
        '<span class="dash-kpi-sub">' + (subExpiry ? 'Subscription until ' + subExpiry.toLocaleDateString('en', { month: 'short', day: 'numeric' }) : 'Top up to publish') + '</span>' +
      '</button>' +
    '</div>';
}

function renderKPIsMobile(d, stats, connectedCount, user, subStatus, subExpiry) {
  var subText = subExpiry
    ? 'Sub ' + subExpiry.toLocaleDateString('en', { month: 'short', day: 'numeric' })
    : 'No subscription';

  return '' +
    '<div class="dash-kpis-mobile">' +
      '<button type="button" class="dash-kpi dash-kpi-mobile" onclick="showSection(\'posts\')">' +
        '<span class="dash-kpi-icon" style="background:#eef2ff;color:#4f46e5"><i data-icon="pencil"></i></span>' +
        '<span class="dash-kpi-label">Posts</span>' +
        '<span class="dash-kpi-value">' + dashNumMobile(d.posts.total) + '</span>' +
        '<span class="dash-kpi-sub">' + d.posts.posted + ' posted</span>' +
      '</button>' +
      '<button type="button" class="dash-kpi dash-kpi-mobile" onclick="showSection(\'orders\')">' +
        '<span class="dash-kpi-icon" style="background:#dcfce7;color:#15803d"><i data-icon="shopping"></i></span>' +
        '<span class="dash-kpi-label">Orders</span>' +
        '<span class="dash-kpi-value" data-live-stat="pendingOrders">' + dashNumMobile(stats.pendingOrders) + '</span>' +
        '<span class="dash-kpi-sub">Pending</span>' +
      '</button>' +
      '<button type="button" class="dash-kpi dash-kpi-mobile" onclick="showSection(\'feed\')">' +
        '<span class="dash-kpi-icon" style="background:#fef3c7;color:#b45309"><i data-icon="users"></i></span>' +
        '<span class="dash-kpi-label">Followers</span>' +
        '<span class="dash-kpi-value" data-live-stat="followers">' + dashNumMobile(stats.followers) + '</span>' +
        '<span class="dash-kpi-sub">Abakurikira</span>' +
      '</button>' +
      '<button type="button" class="dash-kpi dash-kpi-mobile" onclick="showSection(\'wallet\')">' +
        '<span class="dash-kpi-icon" style="background:#e0f2fe;color:#0369a1"><i data-icon="wallet"></i></span>' +
        '<span class="dash-kpi-label">Wallet</span>' +
        '<span class="dash-kpi-value">' + dashNumMobile(Number((d.user && d.user.walletBalance) || 0)) + ' <small>RWF</small></span>' +
        '<span class="dash-kpi-sub">' + subText + '</span>' +
      '</button>' +
    '</div>';
}

// ============================================
// 2. POSTS SECTION
// ============================================
async function renderPosts() {
  var main = document.getElementById('mainContent');
  main.innerHTML = loadingHTML('Kurura amaposti...');

  try {
    var res = await fetch('/api/posts', { headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    var posts = data.posts || [];

    main.innerHTML =
      '<div class="fade-in">' +
        '<div class="flex items-center justify-between mb-6">' +
          '<h1 class="text-2xl font-bold text-gray-800 flex items-center gap-2"><i data-icon="pencil"></i> Amaposti yanjye (Abitswe) <span class="text-sm font-normal text-gray-400">' + posts.length + '</span></h1>' +
          '<button onclick="showSection(\'create\')" class="btn-primary flex items-center gap-1"><i data-icon="plus"></i> Create Post</button>' +
        '</div>' +

        (posts.length === 0
          ? '<div class="bg-white rounded-2xl p-12 text-center shadow-sm">' +
              '<div class="text-5xl mb-4 text-gray-300 flex justify-center"><i data-icon="pencil"></i></div>' +
              '<p class="text-gray-500 mb-4">Nturafite amaposti.</p>' +
              '<button onclick="showSection(\'create\')" class="btn-primary">Create First Post</button>' +
            '</div>'
          : '<div class="space-y-4">' +
            posts.map(function (p) {
              var hasMediaBadge = '';
              if (p.media && p.media.length > 0) {
                var hasImage = p.media.some(function (m) { return m.mediaType === 'image'; });
                var hasVideo = p.media.some(function (m) { return m.mediaType === 'video'; });
                if (hasImage && hasVideo) {
                  hasMediaBadge = '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-700 ml-2">1 img + 1 vid</span>';
                } else if (hasImage) {
                  hasMediaBadge = '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-700 ml-2">1 image</span>';
                } else if (hasVideo) {
                  hasMediaBadge = '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-700 ml-2">1 video</span>';
                }
              }
              var publishable = (p.status === 'draft' || p.status === 'scheduled') && (p.imageUrl || p.videoUrl);
              return '<div class="bg-white rounded-2xl p-6 shadow-sm">' +
                '<div class="flex gap-4 mb-4">' +
                  // Product photo (thumbnail / igicuruzwa)
                  '<div class="relative w-32 h-32 rounded-xl overflow-hidden flex-shrink-0" style="background:#e2e8f0">' +
                    (p.imageUrl
                      ? '<img src="' + p.imageUrl + '" alt="' + p.title + '" class="w-full h-full object-cover" onerror="this.style.display=\'none\'">'
                      : '<div class="w-full h-full flex items-center justify-center text-gray-400"><i data-icon="image"></i></div>') +
                    '<span class="absolute bottom-1 left-1 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded-full">Igicuruzwa</span>' +
                    '<span class="absolute top-1 right-1 pointer-events-none">' + studioAvatarHTML(28, 'border-2 border-white shadow') + '</span>' +
                  '</div>' +
                  // Playable video
                  '<div class="relative w-32 h-32 rounded-xl overflow-hidden flex-shrink-0" style="background:#0f172a">' +
                    (p.videoUrl
                      ? '<video src="' + p.videoUrl + '" class="w-full h-full object-cover" controls preload="metadata" poster="' + (p.imageUrl || '') + '"></video>'
                      : '<div class="w-full h-full flex items-center justify-center text-white/50"><i data-icon="box"></i></div>') +
                    '<span class="absolute top-1 right-1 pointer-events-none">' + studioAvatarHTML(28, 'border-2 border-white shadow') + '</span>' +
                  '</div>' +
                '</div>' +
                '<div class="flex items-start justify-between">' +
                  '<div class="flex-1">' +
                    '<div class="flex items-center flex-wrap">' +
                      '<h3 class="font-bold text-gray-800 text-lg">' + p.title + '</h3>' +
                      hasMediaBadge +
                    '</div>' +
                    '<p class="text-gray-500 text-sm mt-1 break-words">' + (p.caption || p.aiCaption || 'Nta caption iriho') + '</p>' +
                    '<div class="flex items-center gap-2 mt-3">' +
                      '<span class="tag tag-' + p.status + '">' + p.status + '</span>' +
                      (p.platforms || []).map(function (pl) {
                        return '<span class="platform-icon platform-' + pl + '" style="width:28px;height:28px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;color:#fff;background:' + platformBg(pl) + '" title="' + pl + '">' + platformLogoHTML(pl, 15) + '</span>';
                      }).join('') +
                    '</div>' +
                    '<p class="text-xs text-gray-400 mt-2">' + new Date(p.createdAt).toLocaleDateString('rw') + '</p>' +
                  '</div>' +
                  '<div class="flex gap-2 ml-4 flex-wrap justify-end">' +
                    (publishable
                      ? '<button onclick="publishPost(\'' + p.id + '\')" class="btn-primary text-sm" style="padding:6px 14px"><i data-icon="send"></i> Publish</button>'
                      : '') +
                    ((p.status === 'draft' || p.status === 'scheduled')
                      ? '<button onclick="editPostDraft(\'' + p.id + '\')" class="btn-secondary text-sm" style="padding:6px 14px">Edit</button>'
                      : '') +
                    postFavoriteBtn(p) +
                    '<button onclick="deletePost(\'' + p.id + '\')" class="btn-danger text-sm" style="padding:6px 14px"><i data-icon="trash"></i></button>' +
                  '</div>' +
                '</div>' +
              '</div>';
            }).join('') +
            '</div>'
        ) +
      '</div>';

    window.IconLoader.apply(main);
  } catch (err) {
    main.innerHTML = errorHTML(err.message);
  }
}

// --- Post favorites (browser/localStorage) ---
var FAV_POSTS_KEY = 'publistic_fav_posts';

function getFavoritePostIds() {
  try {
    var arr = JSON.parse(localStorage.getItem(FAV_POSTS_KEY)) || [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}

function isFavoritePost(id) {
  return getFavoritePostIds().indexOf(id) >= 0;
}

function toggleFavoritePost(id) {
  var ids = getFavoritePostIds();
  var idx = ids.indexOf(id);
  if (idx >= 0) {
    ids.splice(idx, 1);
    localStorage.setItem(FAV_POSTS_KEY, JSON.stringify(ids));
    return false;
  }
  ids.push(id);
  localStorage.setItem(FAV_POSTS_KEY, JSON.stringify(ids));
  return true;
}

function postFavoriteBtn(p) {
  var active = isFavoritePost(p.id);
  return '<button onclick="onFavPostClick(\'' + p.id + '\')" title="' + (active ? 'Remove from Favorites' : 'Add to Favorites') + '" class="btn-fav text-sm" style="padding:6px 12px;' + (active ? 'background:#ef4444;border-color:#ef4444;color:#fff;' : '') + '"><i data-icon="heart" class="w-4 h-4"></i></button>';
}

async function onFavPostClick(id) {
  var nowFav = toggleFavoritePost(id);
  if (currentSection === 'favorites') {
    renderFavorites();
    return;
  }
  // Posts section: re-render list so the heart/star state updates
  renderPosts();
}

function postRowHTML(p) {
  var pu = p.imageUrl ? p.imageUrl : '';
  var caption = p.caption || p.aiCaption || 'Nta caption iriho';
  return '<div class="bg-white rounded-2xl p-5 shadow-sm flex gap-4 items-center">' +
    '<div class="w-16 h-16 rounded-xl overflow-hidden flex-shrink-0" style="background:#e2e8f0">' +
      (pu
        ? '<img src="' + pu + '" alt="' + p.title + '" class="w-full h-full object-cover" onerror="this.style.display=\'none\'">'
        : '<div class="w-full h-full flex items-center justify-center text-gray-400"><i data-icon="image"></i></div>') +
    '</div>' +
    '<div class="flex-1 min-w-0">' +
      '<h3 class="font-bold text-gray-800 truncate">' + p.title + '</h3>' +
      '<p class="text-gray-500 text-sm truncate">' + caption + '</p>' +
      '<span class="tag tag-' + p.status + ' mt-1">' + p.status + '</span>' +
    '</div>' +
    '<button onclick="onFavPostClick(\'' + p.id + '\')" class="btn-fav" title="Remove from Favorites" style="border:none;background:transparent;color:#ef4444;cursor:pointer;padding:8px;"><i data-icon="heart" class="w-6 h-6 icon-filled"></i></button>' +
  '</div>';
}

// --- Favorites section (posts) ---
var currentSection = 'overview';
var editingPostId = null;

async function renderFavorites() {
  var main = document.getElementById('mainContent');
  main.innerHTML = loadingHTML('Kurura ibyibutswe...');

  var favIds = getFavoritePostIds();
  if (favIds.length === 0) {
    main.innerHTML =
      '<div class="fade-in">' +
        '<h1 class="text-2xl font-bold text-gray-800 mb-6 flex items-center gap-2"><i data-icon="heart"></i> Favorites</h1>' +
        '<div class="bg-white rounded-2xl p-12 text-center shadow-sm">' +
          '<div class="text-5xl mb-4 text-gray-300 flex justify-center"><i data-icon="heart"></i></div>' +
          '<p class="text-gray-500">No favorites yet. Tap the heart on any post in the Posts section to save it here.</p>' +
        '</div>' +
      '</div>';
    window.IconLoader.apply(main);
    return;
  }

  try {
    var res = await fetch('/api/posts', { headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    var all = data.posts || [];
    var favs = all.filter(function (p) { return favIds.indexOf(p.id) >= 0; });

    main.innerHTML =
      '<div class="fade-in">' +
        '<h1 class="text-2xl font-bold text-gray-800 mb-2 flex items-center gap-2"><i data-icon="heart"></i> Favorites <span class="text-sm font-normal text-gray-400">' + favs.length + '</span></h1>' +
        '<p class="text-gray-500 text-sm mb-6">Your star-rated posts, saved on this device.</p>' +
        (favs.length === 0
          ? '<div class="bg-white rounded-2xl p-12 text-center shadow-sm"><p class="text-gray-500">No favorites found.</p></div>'
          : '<div class="space-y-3">' + favs.map(postRowHTML).join('') + '</div>') +
      '</div>';
    window.IconLoader.apply(main);
  } catch (err) {
    main.innerHTML = errorHTML(err.message);
  }
}

async function publishPost(id) {
  if (!confirm('Ushaka kuyipostinga? (50 RWF biraturwa)')) return;
  try {
    var res = await fetch('/api/posts/' + id + '/publish', { method: 'POST', headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    var lines = [data.message || (data.success ? 'Yapostingatse!' : 'Ntabyapublishejwe.')];
    if (data.publishedPlatforms && data.publishedPlatforms.length) lines.push('Published: ' + data.publishedPlatforms.join(', '));
    if (data.simulatedPlatforms && data.simulatedPlatforms.length) lines.push('Prepared only (not published): ' + data.simulatedPlatforms.join(', '));
    if (data.failedPlatforms && data.failedPlatforms.length) {
      lines.push('Failed: ' + data.failedPlatforms.map(function (p) {
        return p + (data.results && data.results[p] && data.results[p].error ? ' (' + data.results[p].error + ')' : '');
      }).join('; '));
    }
    if (data.charged) lines.push('Charged: ' + (data.fee || 50) + ' RWF');
    alert(lines.join('\n'));
    renderPosts();
  } catch (err) {
    alert(friendlyError(err));
  }
}

async function editPostDraft(id) {
  try {
    var res = await fetch('/api/posts', { headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    var post = (data.posts || []).find(function (p) { return p.id === id; });
    if (!post) throw new Error('Post not found');
    editingPostId = post.id;
    window.__openingEditedDraft = true;
    localStorage.setItem(STUDIO_DRAFT_KEY, JSON.stringify({
      title: post.title || '',
      caption: post.caption || '',
      schedule: post.scheduledAt ? new Date(post.scheduledAt).toISOString().slice(0, 16) : '',
      imageUrl: post.imageUrl || '',
      videoUrl: post.videoUrl || '',
      platforms: Array.isArray(post.platforms) ? post.platforms.slice() : ['facebook'],
      updatedAt: Date.now()
    }));
    showSection('create');
    window.__openingEditedDraft = false;
  } catch (err) {
    window.__openingEditedDraft = false;
    alert(friendlyError(err));
  }
}

function cancelPostDraftEdit() {
  editingPostId = null;
  clearStudioDraft();
  showSection('posts');
}

async function deletePost(id) {
  if (!confirm('Ushaka kuyisiba?')) return;
  try {
    var res = await fetch('/api/posts/' + id, { method: 'DELETE', headers: authHeaders() });
    if (!res.ok) { var d = await res.json(); throw new Error(d.error || 'Failed'); }
    renderPosts();
  } catch (err) {
    alert(friendlyError(err));
  }
}

// ============================================
// 3. MEDIA SECTION
// ============================================
var youtubeSearchTimer = null;

async function renderMedia() {
  var main = document.getElementById('mainContent');
  main.innerHTML = loadingHTML('Kurura amafoto...');

  try {
    var res = await fetch('/api/media', { headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    var media = data.media || [];
    var mediaTab = window.__dashMediaTab === 'youtube' ? 'youtube' : 'uploads';
    main.innerHTML =
      '<div class="fade-in">' +
        '<div class="flex flex-wrap items-center justify-between gap-3 mb-4">' +
          '<h1 class="text-2xl font-bold text-gray-800 flex items-center gap-2"><i data-icon="image"></i> Photos, Videos & Trending in Rwanda</h1>' +
          '<button type="button" onclick="window.__dashMediaTab=\'youtube\';showSection(\'media\');return false;" class="text-sm font-bold text-brand-600 hover:text-brand-800">Discover trends</button>' +
        '</div>' +

        '<div class="media-tabs" role="tablist">' +
          '<button type="button" class="media-tab ' + (mediaTab === 'uploads' ? 'active' : '') + '" data-media-tab="uploads" role="tab" aria-selected="' + (mediaTab === 'uploads') + '">' +
            '<i data-icon="image"></i> My uploads' +
          '</button>' +
          '<button type="button" class="media-tab ' + (mediaTab === 'youtube' ? 'active' : '') + '" data-media-tab="youtube" role="tab" aria-selected="' + (mediaTab === 'youtube') + '">' +
            '<i data-icon="sparkles"></i> Trending in Rwanda' +
          '</button>' +
        '</div>' +

        '<div id="mediaUploadsPanel" class="' + (mediaTab === 'uploads' ? '' : 'hidden') + '">' +
          // Upload area
          '<div class="bg-white rounded-2xl p-6 shadow-sm mb-6">' +
            '<div class="upload-area" id="uploadArea">' +
              '<div class="flex justify-center mb-2"><i data-icon="upload" style="font-size:48px;color:#94a3b8"></i></div>' +
              '<p class="text-gray-600 font-semibold">Kanda hano cyangwa shakisha ifoto cyangwa video</p>' +
              '<p class="text-gray-400 text-sm">JPG, PNG, GIF, MP4, WebM - Max 50MB</p>' +
            '</div>' +
            '<input type="file" id="fileInput" class="hidden" accept="image/*,video/*" multiple>' +
            '<div id="uploadProgress" class="hidden mt-4">' +
              '<div class="bg-gray-200 rounded-full h-2" style="height:8px;border-radius:4px;background:#e2e8f0">' +
                '<div id="uploadBar" class="rounded-full transition-all" style="height:8px;border-radius:4px;background:#22c55e;width:0%"></div>' +
              '</div>' +
              '<p id="uploadText" class="text-sm text-gray-500 mt-1"></p>' +
            '</div>' +
          '</div>' +

          // Media grid
          (media.length === 0
            ? '<div class="bg-white rounded-2xl p-12 text-center shadow-sm">' +
                '<div class="text-5xl mb-4 text-gray-300 flex justify-center"><i data-icon="image"></i></div>' +
                '<p class="text-gray-500">Nta bikoresho biriho.</p>' +
              '</div>'
            : '<div class="media-grid">' +
              media.map(function (m) {
                var url = escAttribute(m.url || '');
                var name = escHTML(m.originalName || 'Media');
                var size = window.PBUpload ? window.PBUpload.humanSize(m.size) : '';
                return '<div class="media-item bg-white shadow-sm rounded-xl" data-media-id="' + escAttribute(m.id || '') + '">' +
                  (m.mediaType === 'image'
                    ? '<img src="' + url + '" alt="' + name + '" loading="lazy">'
                    : '<video src="' + url + '" controls preload="metadata" muted loop playsinline></video>') +
                  '<div class="media-overlay">' +
                    '<button type="button" data-copy-media-url="' + url + '" title="Copy link" class="bg-white/90 text-slate-700 px-2 py-1 rounded-lg text-xs font-bold hover:bg-white">' + (window.IconLoader ? window.IconLoader.icon('link') : 'Copy') + '</button>' +
                    '<button type="button" data-delete-media="' + escAttribute(m.id || '') + '" title="Delete" class="bg-red-500 text-white px-3 py-1 rounded-lg text-sm hover:bg-red-600 flex items-center gap-1"><i data-icon="trash"></i> Delete</button>' +
                    '<span class="media-size">' + escHTML(size) + '</span>' +
                  '</div>' +
                '</div>';
              }).join('') +
              '</div>'
          ) +
        '</div>' +

        '<div id="mediaYoutubePanel" class="' + (mediaTab === 'youtube' ? '' : 'hidden') + '">' +
          '<div class="bg-white rounded-2xl p-5 shadow-sm mb-5">' +
            '<div class="flex flex-wrap items-start justify-between gap-3 mb-3">' +
              '<div>' +
                '<h2 class="text-lg font-bold text-gray-800">Trending in Rwanda</h2>' +
                '<p class="text-sm text-gray-500">Ideas matched to your business category and products. Watch official embeds for inspiration only; never copy or republish copyrighted videos.</p>' +
              '</div>' +
              '<span class="text-[11px] font-semibold uppercase tracking-wide bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-full">Region: RW</span>' +
            '</div>' +
            '<div class="media-yt-toolbar">' +
              '<form id="mediaYoutubeForm" class="media-yt-search" role="search">' +
                '<input id="mediaYoutubeSearch" type="search" value="" placeholder="Search ideas for your business in Rwanda..." aria-label="Search trending videos">' +
                '<button type="submit" class="btn-primary"><i data-icon="search"></i> Search</button>' +
              '</form>' +
              '<div class="flex flex-wrap gap-2" id="trendCategoryChips">' +
                '<button type="button" class="btn-secondary text-xs" data-trend-category="">Auto</button>' +
                '<button type="button" class="btn-secondary text-xs" data-trend-category="fashion">Fashion</button>' +
                '<button type="button" class="btn-secondary text-xs" data-trend-category="electronics">Electronics</button>' +
                '<button type="button" class="btn-secondary text-xs" data-trend-category="beauty">Beauty</button>' +
                '<button type="button" class="btn-secondary text-xs" data-trend-category="food">Food</button>' +
              '</div>' +
            '</div>' +
            '<p id="mediaYoutubeStatus" class="text-sm text-gray-500 mb-3">Loading personalized ideas...</p>' +
            '<div id="mediaYoutubeGrid" class="yt-grid"></div>' +
          '</div>' +
          '<div class="bg-white rounded-2xl p-5 shadow-sm" id="savedTrendsPanel">' +
            '<div class="flex flex-wrap items-center justify-between gap-2 mb-3">' +
              '<h3 class="text-base font-bold text-gray-800">Saved inspiration</h3>' +
              '<span class="text-xs text-gray-400">Stored on this device</span>' +
            '</div>' +
            '<div id="savedTrendsList"></div>' +
          '</div>' +
        '</div>' +
      '</div>';

    window.IconLoader.apply(main);

    main.querySelectorAll('[data-delete-media]').forEach(function (btn) {
      btn.addEventListener('click', function (event) {
        event.stopPropagation();
        deleteMedia(btn.getAttribute('data-delete-media'));
      });
    });
    main.querySelectorAll('[data-copy-media-url]').forEach(function (btn) {
      btn.addEventListener('click', function (event) {
        event.stopPropagation();
        var url = btn.getAttribute('data-copy-media-url');
        if (!url) return;
        var full = window.location.origin + url;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(full).then(function () { dashToast('Link y copied.', 'ok'); });
        } else {
          var input = document.createElement('input');
          input.value = full;
          document.body.appendChild(input);
          input.select();
          document.execCommand('copy');
          document.body.removeChild(input);
          dashToast('Link y copied.', 'ok');
        }
      });
    });

    // Wire up file input and drag-drop
    var area = document.getElementById('uploadArea');
    var fileInput = document.getElementById('fileInput');
    if (area && fileInput) {
      area.addEventListener('click', function () { fileInput.click(); });
      area.addEventListener('dragover', function (e) { e.preventDefault(); area.classList.add('drag-over'); });
      area.addEventListener('dragleave', function () { area.classList.remove('drag-over'); });
      area.addEventListener('drop', function (e) {
        e.preventDefault();
        area.classList.remove('drag-over');
        uploadFiles(e.dataTransfer.files);
      });
      fileInput.addEventListener('change', function () {
        if (fileInput.files.length > 0) uploadFiles(fileInput.files);
      });
    }

    // Media tabs
    var uploadsPanel = document.getElementById('mediaUploadsPanel');
    var youtubePanel = document.getElementById('mediaYoutubePanel');
    var tabButtons = main.querySelectorAll('[data-media-tab]');
    tabButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tab = btn.getAttribute('data-media-tab') === 'youtube' ? 'youtube' : 'uploads';
        window.__dashMediaTab = tab;
        tabButtons.forEach(function (item) {
          var active = item === btn;
          item.classList.toggle('active', active);
          item.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        if (uploadsPanel) uploadsPanel.classList.toggle('hidden', tab !== 'uploads');
        if (youtubePanel) youtubePanel.classList.toggle('hidden', tab !== 'youtube');
        if (tab === 'youtube') loadTrendingRwanda();
        else if (youtubeSearchTimer) {
          clearTimeout(youtubeSearchTimer);
          youtubeSearchTimer = null;
        }
      });
    });

    var youtubeForm = document.getElementById('mediaYoutubeForm');
    var youtubeInput = document.getElementById('mediaYoutubeSearch');
    if (youtubeForm) {
      youtubeForm.addEventListener('submit', function (event) {
        event.preventDefault();
        if (youtubeSearchTimer) {
          clearTimeout(youtubeSearchTimer);
          youtubeSearchTimer = null;
        }
        loadTrendingRwanda({ q: youtubeInput ? youtubeInput.value : '' });
      });
    }
    if (youtubeInput) {
      youtubeInput.addEventListener('input', function () {
        if (youtubeSearchTimer) clearTimeout(youtubeSearchTimer);
        youtubeSearchTimer = setTimeout(function () {
          youtubeSearchTimer = null;
          loadTrendingRwanda({ q: youtubeInput.value });
        }, 600);
      });
    }
    main.querySelectorAll('[data-trend-category]').forEach(function (chip) {
      var active = (chip.getAttribute('data-trend-category') || '') === (window.__trendCategory || '');
      chip.classList.toggle('btn-primary', active);
      chip.classList.toggle('btn-secondary', !active);
      chip.addEventListener('click', function () {
        window.__trendCategory = chip.getAttribute('data-trend-category') || '';
        main.querySelectorAll('[data-trend-category]').forEach(function (c) {
          c.classList.toggle('btn-primary', c === chip);
          c.classList.toggle('btn-secondary', c !== chip);
        });
        loadTrendingRwanda({ q: youtubeInput ? youtubeInput.value : '', category: window.__trendCategory });
      });
    });

    renderSavedTrends();
    if (mediaTab === 'youtube') loadTrendingRwanda();
  } catch (err) {
    main.innerHTML = errorHTML(err.message);
  }
}

var SAVED_TRENDS_KEY = 'publistic_saved_trends';
var STUDIO_INSPIRATION_KEY = 'publistic_studio_inspiration';

document.addEventListener('click', function (event) {
  if (currentSection !== 'media' || !event.target || !event.target.closest) return;
  var embed = event.target.closest('[data-trend-embed]');
  if (embed) {
    var openId = embed.getAttribute('data-trend-embed');
    var video = (window.__trendVideos || []).find(function (v) { return v.id === openId; }) || getSavedTrends().find(function (v) { return v.id === openId; });
    if (video && window.YoutubeUI) window.YoutubeUI.openPlayer(video);
    return;
  }
  var save = event.target.closest('[data-trend-save]');
  if (save) { toggleSavedTrend(save.getAttribute('data-trend-save')); return; }
  var remove = event.target.closest('[data-trend-remove]');
  if (remove) { toggleSavedTrend(remove.getAttribute('data-trend-remove')); return; }
  var use = event.target.closest('[data-trend-use]');
  if (use) useTrendAsInspiration(use.getAttribute('data-trend-use'));
});

function getSavedTrends() {
  try {
    var list = JSON.parse(localStorage.getItem(SAVED_TRENDS_KEY)) || [];
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

function getStudioInspiration() {
  try { return JSON.parse(localStorage.getItem(STUDIO_INSPIRATION_KEY)) || null; } catch (e) { return null; }
}

function clearStudioInspiration() {
  try { localStorage.removeItem(STUDIO_INSPIRATION_KEY); } catch (e) {}
  if (currentSection === 'create') renderCreate();
}

function trendStatHTML(video) {
  var fmt = window.YoutubeUI && window.YoutubeUI.formatCount ? window.YoutubeUI.formatCount : function (v) { return String(v); };
  var views = video.viewCount != null && video.viewCount !== '' ? fmt(video.viewCount) + ' views' : 'Views unavailable';
  var likes = video.likeCount != null && video.likeCount !== '' ? fmt(video.likeCount) + ' likes' : 'Likes unavailable';
  return views + ' · ' + likes;
}

function trendCardHTML(video, savedMode) {
  var id = String(video.id || '');
  if (!id) return '';
  var title = String(video.title || 'Video');
  var channel = String(video.channelTitle || '');
  var desc = String(video.description || '').replace(/\s+/g, ' ').trim().slice(0, 130);
  var thumb = video.thumbnail || ('https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/hqdefault.jpg');
  var url = video.url || ('https://www.youtube.com/watch?v=' + encodeURIComponent(id));
  var saved = getSavedTrends().some(function (item) { return item.id === id; });
  var meta = [channel, 'YouTube · RW', trendStatHTML(video)].filter(Boolean).join(' · ');
  return '<div class="yt-card" style="display:flex;flex-direction:column">' +
    '<div class="yt-thumb" style="position:relative">' +
      '<button type="button" data-trend-embed="' + escAttribute(id) + '" class="yt-card-button" aria-label="Watch ' + escAttribute(title) + '">' +
        '<img src="' + escAttribute(thumb) + '" alt="' + escAttribute(title) + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=\'/og-default.png\'">' +
        '<span class="yt-play" aria-hidden="true">' + (window.IconLoader ? window.IconLoader.icon('play', 'w-5 h-5') : '&#9654;') + '</span>' +
      '</button>' +
    '</div>' +
    '<div class="yt-body" style="flex:1">' +
      '<h3 class="yt-title">' + escHTML(title) + '</h3>' +
      '<p class="yt-meta">' + escHTML(meta) + '</p>' +
      (desc ? '<p class="yt-summary">' + escHTML(desc) + '</p>' : '') +
      '<div class="flex flex-wrap gap-2 mt-3">' +
        (savedMode
          ? '<button type="button" data-trend-remove="' + escAttribute(id) + '" class="btn-secondary text-xs">Remove</button>'
          : '<button type="button" data-trend-save="' + escAttribute(id) + '" class="btn-secondary text-xs">' + (saved ? 'Saved' : 'Save') + '</button>') +
        '<button type="button" data-trend-use="' + escAttribute(id) + '" class="btn-primary text-xs" style="padding:6px 10px">Use as inspiration</button>' +
        '<a href="' + escAttribute(url) + '" target="_blank" rel="noopener noreferrer" class="btn-secondary text-xs" style="padding:6px 10px">Open</a>' +
      '</div>' +
    '</div>' +
  '</div>';
}

function renderSavedTrends() {
  var listEl = document.getElementById('savedTrendsList');
  if (!listEl) return;
  var saved = getSavedTrends();
  listEl.innerHTML = saved.length
    ? '<div class="yt-grid">' + saved.map(function (v) { return trendCardHTML(v, true); }).join('') + '</div>'
    : '<p class="text-sm text-gray-500">No saved ideas yet. Tap Save on any trend to keep it here.</p>';
}

function toggleSavedTrend(id) {
  var videos = (window.__trendVideos || []).concat(getSavedTrends());
  var video = videos.find(function (v) { return v.id === id; });
  if (!video) return;
  var saved = getSavedTrends();
  var exists = saved.some(function (v) { return v.id === id; });
  if (exists) {
    saved = saved.filter(function (v) { return v.id !== id; });
    dashToast('Removed from saved inspiration.', 'ok');
  } else {
    saved.unshift({
      id: video.id,
      title: video.title,
      description: video.description,
      channelTitle: video.channelTitle,
      thumbnail: video.thumbnail,
      viewCount: video.viewCount,
      likeCount: video.likeCount,
      url: video.url,
      embedUrl: video.embedUrl,
      source: video.source || 'youtube_data_api',
      savedAt: new Date().toISOString()
    });
    dashToast('Saved as inspiration.', 'ok');
  }
  try { localStorage.setItem(SAVED_TRENDS_KEY, JSON.stringify(saved.slice(0, 40))); } catch (e) {}
  var grid = document.getElementById('mediaYoutubeGrid');
  if (grid && window.__trendVideos) {
    grid.innerHTML = window.__trendVideos.map(function (v) { return trendCardHTML(v, false); }).join('');
  }
  renderSavedTrends();
}

function useTrendAsInspiration(id) {
  var videos = (window.__trendVideos || []).concat(getSavedTrends());
  var video = videos.find(function (v) { return v.id === id; });
  if (!video) return;
  try {
    localStorage.setItem(STUDIO_INSPIRATION_KEY, JSON.stringify({
      id: video.id,
      title: video.title,
      channelTitle: video.channelTitle,
      url: video.url,
      embedUrl: video.embedUrl,
      source: 'YouTube',
      savedAt: new Date().toISOString()
    }));
  } catch (e) {}
  dashToast('Reference added to Post Creator. Create your own original caption.', 'ok');
  showSection('create');
}

async function loadTrendingRwanda(options) {
  var grid = document.getElementById('mediaYoutubeGrid');
  var status = document.getElementById('mediaYoutubeStatus');
  var input = document.getElementById('mediaYoutubeSearch');
  if (!grid) return;
  if (!window.YoutubeUI || !window.YoutubeUI.fetchTrending) {
    grid.innerHTML = window.YoutubeUI
      ? window.YoutubeUI.errorState('Trend helper not loaded')
      : '<div class="video-state video-state-error"><h3>Trend helper not loaded</h3><p>Reload the page and try again.</p></div>';
    return;
  }
  var opts = options || {};
  var q = opts.q !== undefined ? String(opts.q).trim() : (input ? String(input.value).trim() : '');
  var category = opts.category !== undefined ? opts.category : (window.__trendCategory || '');
  grid.innerHTML = window.YoutubeUI.skeletonGrid(6);
  if (status) status.textContent = 'Finding ideas matched to your business in Rwanda...';

  try {
    var data = await window.YoutubeUI.fetchTrending({ q, category, limit: 12 });
    var videos = Array.isArray(data.videos) ? data.videos : [];
    window.__trendVideos = videos;
    if (input && data.query && !q) input.placeholder = data.query;
    if (!videos.length) {
      grid.innerHTML = window.YoutubeUI.emptyState(data.message || 'No official videos were returned. Try another search or use your own uploads.');
      if (status) status.textContent = data.message || 'No live videos available right now.';
      renderSavedTrends();
      return;
    }
    grid.innerHTML = videos.map(function (video) { return trendCardHTML(video, false); }).join('');
    var sourceLabel = data.source === 'youtube_data_api'
      ? 'Live YouTube results for Rwanda'
      : data.source === 'cache'
        ? 'Cached YouTube results'
        : 'Cached results while YouTube quota is limited';
    if (status) status.textContent = videos.length + ' video' + (videos.length === 1 ? '' : 's') + ' · ' + sourceLabel + ' · Query: ' + (data.query || '');
    renderSavedTrends();
  } catch (error) {
    window.__trendVideos = [];
    grid.innerHTML = window.YoutubeUI.errorState(error && error.message);
    if (status) status.textContent = 'Trend discovery unavailable. Use saved ideas or your own uploads.';
    renderSavedTrends();
  }
}

async function uploadFiles(files) {
  var progress = document.getElementById('uploadProgress');
  var bar = document.getElementById('uploadBar');
  var text = document.getElementById('uploadText');
  var list = files ? Array.prototype.slice.call(files) : [];
  if (!progress || !list.length) return;

  if (!window.PBUpload) {
    text.textContent = 'Upload helper ntiyatwarwa. Ongera upakire page.';
    progress.classList.remove('hidden');
    return;
  }

  progress.classList.remove('hidden');
  bar.style.width = '0%';
  text.textContent = 'Kugenzura dosiye...';

  var perFile = {};
  var doneCount = 0;

  function updateBar() {
    var values = Object.keys(perFile).map(function (key) { return perFile[key]; });
    var total = values.reduce(function (sum, value) { return sum + value; }, 0);
    bar.style.width = (values.length ? Math.round(total / values.length) : 0) + '%';
  }

  var outcome = await window.PBUpload.upload(list, {
    endpoint: '/api/media/upload',
    field: 'file',
    concurrency: 2
  }, {
    onValidate: function (result) {
      if (result.rejected.length) {
        dashToast(result.rejected[0].error, 'err');
      }
    },
    onStart: function (file) {
      perFile[file.name + ':' + file.size] = 0;
      text.textContent = 'Gupakira ' + file.name + ' (' + window.PBUpload.humanSize(file.size) + ')';
      updateBar();
    },
    onProgress: function (file, pct) {
      perFile[file.name + ':' + file.size] = pct;
      text.textContent = file.name + ' - ' + pct + '%';
      updateBar();
    },
    onDone: function (file) {
      doneCount += 1;
      text.textContent = 'Byabitswe: ' + doneCount + '/' + list.length;
      updateBar();
    },
    onError: function (file, error) {
      dashToast(file.name + ': ' + error.message, 'err');
    },
    onComplete: function (result) {
      bar.style.width = '100%';
      var summary = result.uploaded.length + ' byabitswe';
      if (result.errors.length) summary += ', ' + result.errors.length + ' byanze';
      if (result.rejected.length) summary += ', ' + result.rejected.length + ' byanze mbere';
      text.textContent = summary;
      if (result.uploaded.length) dashToast(summary, 'ok');
      renderMedia();
    }
  });

  return outcome;
}

async function deleteMedia(id) {
  if (!id) return;
  if (!confirm('Ushaka kuyisiba?')) return;
  try {
    var res = await fetch('/api/media/' + encodeURIComponent(id), { method: 'DELETE', headers: authHeaders() });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error((data && data.error) || 'Failed to delete');
    if (window.PBLive) window.PBLive.changed(['media'], { source: 'delete', id: id });
    renderMedia();
    dashToast('Yasibwe.', 'ok');
  } catch (err) {
    dashToast(err.message || 'Failed to delete', 'err');
  }
}

// ============================================
// 4. POST STUDIO (Create Post Section)
// Professional composer: Live phone preview,
// AI captions (EN/RW), Auto-Post & Schedule,
// MoMo Pay, multi-platform publishing.
// ============================================

// Studio state
var studioPlatforms = ['facebook'];
var studioImageUrl = '';
var studioVideoUrl = '';
var studioLang = (localStorage.getItem('lang') || 'rw') === 'en' ? 'en' : 'rw';
var studioTone = 'friendly';
var studioBusy = false;
var STUDIO_TONE_PRICING = { friendly: 0, professional: 1, playful: 1.5 };

function studioUser() { return getUser() || {}; }
function studioBizName() { var u = studioUser(); return u.businessName || u.name || 'Dotte Bag'; }
function studioBizLoc() { var u = studioUser(); return u.location || 'Kigali'; }
function studioBizInitial() { var n = studioBizName(); return n ? n[0].toUpperCase() : 'D'; }
function studioBizAvatarUrl() { var u = studioUser(); return u.avatar || u.profileImage || ''; }
function studioAvatarHTML(sizePx, extraClass) {
  var url = studioBizAvatarUrl();
  var size = sizePx || 38;
  var cls = extraClass || 'biz-avatar';
  if (url) return '<div class="' + cls + '" style="overflow:hidden"><img src="' + escHTML(url) + '" alt="avatar" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block"></div>';
  return '<div class="' + cls + '">' + escHTML(studioBizInitial()) + '</div>';
}

// Escaping helper for safe HTML injection of user text
function escHTML(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Highlight hashtags / @ mentions / numbers in the phone caption
function highlightCaption(text) {
  var t = String(text || '');
  if (!t.trim()) return '';
  return escHTML(t).replace(/(#[A-Za-z0-9_]+)/g, '<span class="tag-hl">$1</span>')
    .replace(/(@[A-Za-z0-9_.]+)/g, '<span class="tag-hl">$1</span>');
}

// --- Live phone preview updaters (no full re-render needed) ---
function updateStudioMediaPreview() {
  var box = document.getElementById('pvMedia');
  if (!box) return;
  var video = studioVideoUrl;
  var image = studioImageUrl;
  var html = '';
  if (video) {
    html = '<video src="' + video + '" controls autoplay muted loop playsinline></video>' +
      '<div class="ph-play"><svg class="w-7 h-7" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div>';
    box.classList.add('has-video');
  } else if (image) {
    html = '<img src="' + image + '" alt="Product" onerror="this.parentElement.innerHTML=\'<div style=&quot;height:100%;display:flex;align-items:center;justify-content:center;color:#64748b;font-size:13px&quot;>No media</div>\'">';
    box.classList.remove('has-video');
  } else {
    html = '<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#64748b;gap:8px"><svg class="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg><span style="font-size:12px">Select a photo or video</span></div>';
    box.classList.remove('has-video');
  }
  if (video || image) {
    html += '<span style="position:absolute;top:10px;right:10px;z-index:6;pointer-events:none">' + studioAvatarHTML(34,'border-2 border-white shadow') + '</span>';
  }
  box.innerHTML = html;
}

function updateStudioCaptionPreview() {
  var el = document.getElementById('pvCaption');
  if (!el) return;
  var text = (document.getElementById('postCaption') || {}).value || '';
  if (!text.trim()) {
    el.className = 'phone-caption empty-caption';
    el.innerHTML = 'Yandika caption yawe hano... ikurikire hano kuri phone.';
    return;
  }
  el.className = 'phone-caption';
  el.innerHTML = '<span class="biz-hl">' + escHTML(studioBizName()) + '</span> ' + highlightCaption(text);
}

function updateStudioPlatformsPreview() {
  var el = document.getElementById('pvPlatforms');
  if (!el) return;
  el.innerHTML = studioPlatforms.map(function (pl) {
    return '<span class="pp" style="background:' + platformBg(pl) + '" title="' + pl + '">' + platformLogoHTML(pl, 15) + '</span>';
  }).join('') + '<span style="margin-left:auto;font-size:11px;color:#9ca3af;font-weight:600">' + studioLang.toUpperCase() + '</span>';
}

function updateStudioCharCount() {
  var count = (document.getElementById('postCaption') || {}).value || '';
  var wordCount = count.trim() ? count.trim().split(/\s+/).length : 0;
  var el = document.getElementById('captionCharCount');
  if (el) el.textContent = count.length + ' chars / ' + wordCount + ' words';
}

// Live preview of the post; engagement counters start at zero until the post
// is actually published and real metrics arrive from the platform.
function wireStudioCaptionInput() {
  var area = document.getElementById('postCaption');
  if (area && !area.dataset.wired) {
    area.dataset.wired = '1';
    area.addEventListener('input', function () {
      updateStudioCaptionPreview();
      updateStudioCharCount();
    });
  }
}

async function renderCreate() {
  var main = document.getElementById('mainContent');
  main.innerHTML = studioSplashHTML();

  // Reset selections (restores autosaved draft when present)
  var draft = loadStudioDraft();
  studioPlatforms = (draft.platforms && draft.platforms.length) ? draft.platforms.slice() : ['facebook'];
  studioImageUrl = draft.imageUrl || '';
  studioVideoUrl = draft.videoUrl || '';
  studioLang = (localStorage.getItem('lang') || 'rw') === 'en' ? 'en' : 'rw';
  if (window.__pendingStudioImageUrl) {
    studioImageUrl = window.__pendingStudioImageUrl;
    studioVideoUrl = '';
    window.__pendingStudioImageUrl = '';
  }
  if (editingPostId && draft.title) studioPlatforms = (draft.platforms && draft.platforms.length) ? draft.platforms.slice() : ['facebook'];

  var mediaList = [];
  var wallet = { balance: 0 };
  try {
    var results = await Promise.allSettled([
      fetch('/api/media', { headers: authHeaders() }),
      fetch('/api/payments/wallet', { headers: authHeaders() })
    ]);
    if (results[0].status === 'fulfilled') {
      var d1 = await results[0].value.json();
      mediaList = d1.media || [];
    }
    if (results[1].status === 'fulfilled') {
      var d2 = await results[1].value.json();
      wallet = (d2 && d2.wallet) || wallet;
    }
  } catch (e) { /* partial data ok */ }

  var images = mediaList.filter(function (m) { return m.mediaType === 'image'; });
  var videos = mediaList.filter(function (m) { return m.mediaType === 'video'; });

  var usr = studioUser();
  var biz = studioBizName();
  var loc = studioBizLoc();

  // If the seller already has media, pre-select the latest so the
  // live phone preview always has something compelling to show.
  if (images.length && !studioImageUrl) studioImageUrl = images[0].url;
  if (videos.length && !studioVideoUrl) studioVideoUrl = videos[0].url;

  var platformTiles = [
    { pl: 'facebook', label: 'Facebook' },
    { pl: 'instagram', label: 'Instagram' },
    { pl: 'tiktok', label: 'TikTok' },
    { pl: 'youtube', label: 'YouTube' },
    { pl: 'whatsapp', label: 'WhatsApp' }
  ];

  function langLabel() { return studioLang === 'rw' ? 'Kinyarwanda' : 'English'; }

  main.innerHTML =
    '<div class="fade-in">' +

      // Studio header
      (editingPostId
        ? '<div class="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3 mb-4 flex items-center justify-between gap-3"><span class="text-sm text-indigo-800 font-semibold">' + (studioLang === 'rw' ? 'Urwanya draft iriho' : 'Editing saved draft') + '</span><button type="button" onclick="cancelPostDraftEdit()" class="text-xs text-indigo-700 underline">' + (studioLang === 'rw' ? 'Hagarika' : 'Cancel') + '</button></div>'
        : '') +
      (getStudioInspiration()
        ? '<div class="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4 flex flex-wrap items-center justify-between gap-2">' +
            '<div class="text-xs text-amber-900"><strong>' + (studioLang === 'rw' ? 'Inspiration (kureba gusa):' : 'Reference inspiration (view only):') + '</strong> ' +
              '<a href="' + escAttribute(getStudioInspiration().url) + '" target="_blank" rel="noopener noreferrer" class="underline font-semibold">' + escHTML(getStudioInspiration().title || 'Open reference') + '</a>' +
              '<span class="block text-[11px] text-amber-700 mt-0.5">' + (studioLang === 'rw' ? 'Koresha igitekerezo cyawe bwite; ntukopite cyangwa ngo usubiremo video y\'umuntu.' : 'Write your own original caption; do not copy or republish someone else’s video.') + '</span>' +
            '</div>' +
            '<button type="button" onclick="clearStudioInspiration()" class="text-xs text-amber-800 underline">' + (studioLang === 'rw' ? 'Siba' : 'Clear') + '</button>' +
          '</div>'
        : '') +
      '<div class="studio-head">' +
        '<div class="studio-biz">' +
          studioAvatarHTML(38,'biz-avatar') +
          '<div>' +
            '<div class="biz-name">' + escHTML(biz) + '</div>' +
            '<div class="biz-loc"><svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clip-rule="evenodd"/></svg> ' + escHTML(loc) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="studio-lang">' +
          '<button type="button" id="studioLangRw" class="' + (studioLang === 'rw' ? 'active' : '') + '" onclick="setStudioLang(\'rw\')">Kinyarwanda</button>' +
          '<button type="button" id="studioLangEn" class="' + (studioLang === 'en' ? 'active' : '') + '" onclick="setStudioLang(\'en\')">English</button>' +
        '</div>' +
      '</div>' +

      '<div class="post-studio-grid">' +

        // ============ COMPOSER ============
        '<div class="studio-form-col space-y-5">' +

          // AI Caption generator
          '<div class="studio-panel" style="--d:40ms">' +
            '<div class="ai-gen-box">' +
              '<div class="ai-gen-inner">' +
              '<div class="ai-gen-title"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v3m6.366-.366-2.12 2.12M21 12h-3m.366 6.366-2.12-2.12M12 21v-3m-6.366.366 2.12-2.12M3 12h3m-.366-6.366 2.12 2.12"/></svg> AI Captions for ' + escHTML(biz) + ' <span class="ai-lang-badge">' + langLabel() + '</span></div>' +
              '<div class="grid grid-cols-2 gap-3 mb-3">' +
                '<div><label class="text-xs font-semibold text-gray-600 block mb-1">' + (studioLang === 'rw' ? 'Izina ry\'Igicuruzwa' : 'Product name') + '</label>' +
                  '<input type="text" id="aiProduct" class="input-field" style="padding:10px 12px" placeholder="' + (studioLang === 'rw' ? 'e.g. Igikapu cy\'ubwiza' : 'e.g. Handwoven Dotte Bag') + '"></div>' +
                '<div><label class="text-xs font-semibold text-gray-600 block mb-1">' + (studioLang === 'rw' ? 'Urumi rwa Post' : 'Post language') + '</label>' +
                  '<select id="aiLang" class="input-field" style="padding:10px 12px">' +
                    '<option value="rw"' + (studioLang === 'rw' ? ' selected' : '') + '>Kinyarwanda</option>' +
                    '<option value="en"' + (studioLang === 'en' ? ' selected' : '') + '>English</option>' +
                  '</select></div>' +
              '</div>' +
              '<div class="grid grid-cols-2 gap-3 mb-3">' +
                '<div><label class="text-xs font-semibold text-gray-600 block mb-1">Platform</label>' +
                  '<select id="aiPlatform" class="input-field" style="padding:10px 12px">' +
                    '<option value="facebook">Facebook</option><option value="instagram">Instagram</option><option value="tiktok">TikTok</option><option value="youtube">YouTube</option><option value="whatsapp">WhatsApp</option>' +
                  '</select></div>' +
                '<div><label class="text-xs font-semibold text-gray-600 block mb-1">' + (studioLang === 'rw' ? 'Ibisobanuro (bishoboka)' : 'Description (optional)') + '</label>' +
                  '<input type="text" id="aiDesc" class="input-field" style="padding:10px 12px" placeholder="' + (studioLang === 'rw' ? 'e.g. Gikozwe n\'abafundi bo i Kigali' : 'e.g. Made by local artisans in Kigali') + '"></div>' +
              '</div>' +
              '<div class="text-xs font-semibold text-gray-600 mb-2">' + (studioLang === 'rw' ? 'Ijwi rya caption' : 'Caption tone') + '</div>' +
              '<div class="text-[11px] text-gray-400 mb-2" id="studio-tone-note">' + (studioLang==='rw' ? 'Hitamo uburyo: Inshuti ni ubuntu, Professional=1 RWF, Playful=1.5 RWF.' : (studioLang==='fr' ? 'Ton: Amical gratuit, Professional=1 RWF, Playful=1.5 RWF.' : 'Tone: Friendly free, Professional 1 RWF, Playful 1.5 RWF.')) + '</div>' +
              '<div class="ai-tone-row" id="studioToneChips">' +
                '<button type="button" class="ai-tone-chip active" data-tone="friendly" onclick="setStudioTone(this)">' + (studioLang==='rw'?'Inshuti':'Friendly') + ' (Free)</button>' +
                '<button type="button" class="ai-tone-chip" data-tone="professional" onclick="setStudioTone(this)">Professional (1 RWF)</button>' +
                '<button type="button" class="ai-tone-chip" data-tone="playful" onclick="setStudioTone(this)">Playful (1.5 RWF)</button>' +
              '</div>' +
              '<button onclick="generateCaption()" class="studio-publish-btn" id="aiGenerateBtn" style="min-width:100%"><i data-icon="sparkles"></i> Generate caption with AI</button>' +
              '<div id="aiStatus" class="text-xs mt-2 hidden"></div>' +
              '</div>' +
            '</div>' +
          '</div>' +

          // Caption textarea
          '<div class="studio-panel" style="--d:90ms">' +
            '<div class="studio-field-label"><span>' + (studioLang === 'rw' ? 'Caption / Ijambo' : 'Caption') + ' <span data-i18n-skip class="text-gray-400 font-normal"></span></span><span class="count" id="captionCharCount">0 chars</span></div>' +
            '<textarea id="postCaption" class="caption-area" rows="5" placeholder="' + (studioLang === 'rw' ? 'Shyiraho caption yawe...' : 'Write your caption here...') + '"></textarea>' +
          '</div>' +

          // Media picker
          '<div class="studio-panel" style="--d:140ms">' +
            '<div class="studio-field-label"><span>' + (studioLang === 'rw' ? 'Hitamo ifoto (1)' : 'Choose photo (1)') + '</span><span class="text-blue-600 text-xs font-semibold" id="imageSelLabel">' + (studioLang === 'rw' ? 'Nta yatoranijwe' : 'None selected') + '</span></div>' +
            '<div class="text-[11px] text-gray-400 mb-2">' + (studioLang === 'rw' ? 'Ibyanditswe gusa (nta foto/video) bishoboka kuri Facebook; Instagram, TikTok na YouTube bisaba media.' : 'Text-only posts work on Facebook; Instagram, TikTok and YouTube require media.') + '</div>' +
            '<div class="flex flex-wrap gap-2 mb-2"><label class="btn-secondary text-xs cursor-pointer" style="padding:8px 10px;display:inline-flex;gap:6px;align-items:center"><input type="file" accept="image/*" class="hidden" onchange="uploadStudioMediaFromDevice(this,\'image\')">+ ' + (studioLang==='rw'?'Shyiraho ifoto (device)':'Upload photo (device)') + '</label></div>' +
            (images.length === 0
              ? '<p class="text-gray-400 text-sm py-2">' + (studioLang === 'rw' ? 'Nta ifoto iriho. Shyiraho ifoto muri Media.' : 'No photos yet. Upload in the Media section.') + '</p>'
              : '<div class="media-pick-grid" id="imageSelector">' +
                images.map(function (m) {
                  return '<div class="media-pick' + (studioImageUrl === m.url ? ' selected' : '') + '" data-url="' + m.url + '" onclick="selectImageMedia(this)">' +
                    '<img src="' + m.url + '" loading="lazy" alt="">' +
                    '<span class="pick-tag">IMG</span>' +
                    '<span class="pick-check">&#10003;</span>' +
                  '</div>';
                }).join('') +
                '</div>'
            ) +
            '<div class="studio-field-label mt-4"><span>' + (studioLang === 'rw' ? 'Hitamo video (1)' : 'Choose video (1)') + '</span><span class="text-purple-600 text-xs font-semibold" id="videoSelLabel">' + (studioLang === 'rw' ? 'Nta yatoranijwe' : 'None selected') + '</span></div>' +
            '<div class="flex flex-wrap gap-2 mb-2"><label class="btn-secondary text-xs cursor-pointer" style="padding:8px 10px;display:inline-flex;gap:6px;align-items:center"><input type="file" accept="video/*" class="hidden" onchange="uploadStudioMediaFromDevice(this,\'video\')">+ ' + (studioLang==='rw'?'Shyiraho video (device)':'Upload video (device)') + '</label></div>' +
            (videos.length === 0
              ? '<p class="text-gray-400 text-sm py-2">' + (studioLang === 'rw' ? 'Nta video iriho. Shyiraho video muri Media.' : 'No videos yet. Upload in the Media section.') + '</p>'
              : '<div class="media-pick-grid" id="videoSelector">' +
                videos.map(function (m) {
                  return '<div class="media-pick' + (studioVideoUrl === m.url ? ' selected' : '') + '" data-url="' + m.url + '" onclick="selectVideoMedia(this)">' +
                    '<video src="' + m.url + '" muted playsinline></video>' +
                    '<span class="pick-tag">VID</span>' +
                    '<span class="pick-check">&#10003;</span>' +
                  '</div>';
                }).join('') +
                '</div>'
            ) +
          '</div>' +

          // Platforms
          '<div class="studio-panel" style="--d:190ms">' +
            '<div class="studio-field-label"><span>' + (studioLang === 'rw' ? 'Kohereza kuri' : 'Publish to') + '</span><span class="text-xs text-gray-400">' + (studioLang === 'rw' ? 'Kanda kugira ngo uhitemo' : 'Tap to select') + '</span></div>' +
            '<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">' +
              platformTiles.map(function (t) {
                var active = studioPlatforms.indexOf(t.pl) > -1;
                return '<button type="button" class="platform-tile' + (active ? ' on' : '') + '" data-platform="' + t.pl + '" onclick="toggleStudioPlatform(this)" style="--pt-color:' + platformBg(t.pl) + ';">' +
                  '<span class="pt-logo">' + platformLogoHTML(t.pl, 20) + '</span>' +
                  '<span class="pt-label">' + t.label + '</span>' +
                  '<span class="pt-check">&#10003;</span>' +
                '</button>';
              }).join('') +
            '</div>' +
          '</div>' +

          // Auto-Post + Schedule
          '<div class="studio-panel" style="--d:240ms">' +
            '<div class="studio-field-label"><span>' + (studioLang === 'rw' ? 'Auto-Post' : 'Auto-Post') + '</span><span class="text-xs text-gray-400">' + (studioLang === 'rw' ? 'Posta ubu cyangwa utegure igihe' : 'Publish now or schedule') + '</span></div>' +
            '<div class="grid grid-cols-2 gap-3 mb-3">' +
              '<div>' +
                '<label class="text-xs font-semibold text-gray-600 block mb-1">' + (studioLang === 'rw' ? 'Umutwe w\'iposti' : 'Post title') + '</label>' +
                '<input type="text" id="postTitle" class="input-field" style="padding:11px 12px" placeholder="e.g. New Arrivals">' +
              '</div>' +
              '<div>' +
                '<label class="text-xs font-semibold text-gray-600 block mb-1">' + (studioLang === 'rw' ? 'Tegura igihe (bishoboka)' : 'Schedule time (optional)') + '</label>' +
                '<input type="datetime-local" id="postSchedule" class="input-field" style="padding:11px 12px">' +
              '</div>' +
            '</div>' +
            '<div class="studio-actions">' +
              '<button onclick="autoPostStudio(\'now\')" class="studio-publish-btn">' +
                '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 5l7 7-7 7M5 5l7 7-7 7"/></svg>' +
                (studioLang === 'rw' ? 'Auto-Post Ubu' : 'Auto-Post Now') +
              '</button>' +
              '<button onclick="autoPostStudio(\'schedule\')" class="studio-schedule-btn">' +
                '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>' +
                (studioLang === 'rw' ? 'Tegura' : 'Schedule') +
              '</button>' +
              '<button type="button" onclick="saveStudioDraftToServer()" class="studio-draft-btn" title="' + (studioLang === 'rw' ? 'Bika icyandikwa cy\'agateganyo kuri konti yawe' : 'Save draft to your account') + '">' +
                '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4"/></svg>' +
                (editingPostId ? (studioLang === 'rw' ? 'Buka Draft' : 'Update Draft') : (studioLang === 'rw' ? 'Bika Draft' : 'Save Draft')) +
              '</button>' +
              '<button type="button" onclick="downloadPostStudioShortcut()" class="studio-schedule-btn" title="' + (studioLang === 'rw' ? 'Kuramo shortcut ya Post Creator kuri desktop' : 'Download a desktop shortcut to Post Creator') + '">' +
                '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3"/></svg>' +
                (studioLang === 'rw' ? 'Shortcut ya Desktop' : 'Desktop Shortcut') +
              '</button>' +
            '</div>' +
            '<div id="studioDraftNote" class="text-xs mt-2 hidden" style="color:#16a34a;"></div>' +
            '<div class="text-xs text-gray-400 mt-2">' + (studioLang === 'rw' ? 'Friendly ni ubuntu. Professional = 1 RWF, Playful = 1.5 RWF. Publish fee: 50 RWF kuri post yatangajwe. Shortcuts: Ctrl+S bika draft, Ctrl+Enter post now.' : (studioLang==='fr' ? 'Friendly est gratuit. Professional = 1 RWF, Playful = 1.5 RWF. Frais de publication: 50 RWF. Raccourcis: Ctrl+S brouillon, Ctrl+Entrée publier.' : 'Friendly is free. Professional = 1 RWF, Playful = 1.5 RWF. Publish fee: 50 RWF when published. Shortcuts: Ctrl+S save draft, Ctrl+Enter post now.')) + '</div>' +
          '</div>' +

          // MoMo Pay
          '<div class="momo-strip">' +
            '<div class="flex items-center gap-3">' +
              '<div class="momo-icon-box">' +
                '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg>' +
              '</div>' +
              '<div>' +
                '<div class="momo-label">Mobile Money / Wallet</div>' +
                '<div class="momo-balance">' + (wallet.balance || 0).toLocaleString() + ' RWF</div>' +
              '</div>' +
            '</div>' +
            '<div class="flex items-center gap-2">' +
              '<span class="momo-note">Top up via Paypack (MTN MoMo &amp; Airtel Money)</span>' +
              '<button onclick="showSection(\'wallet\')" class="momo-topup-btn">TOP UP</button>' +
            '</div>' +
          '</div>' +

          // Auto-post result log
          '<div id="autopostLog" data-i18n-skip></div>' +

        '</div>' +

        // ============ LIVE PREVIEW ============
        '<div class="studio-preview-col">' +
          '<div class="phone-frame">' +
            '<div class="phone-notch"><div class="notch-bar"></div></div>' +
            '<div class="phone-screen">' +
              '<div class="phone-header">' +
                studioAvatarHTML(28,'ph-avatar') +
                '<div class="flex-1 min-w-0">' +
                  '<div class="ph-name">' + escHTML(biz) + '</div>' +
                  '<div class="ph-meta"><span class="ph-loc">' + escHTML(loc) + '</span></div>' +
                '</div>' +
                '<span class="ph-live">LIVE</span>' +
              '</div>' +
              '<div class="phone-media" id="pvMedia" style="position:relative"></div>' +
              '<div class="phone-body">' +
                '<div class="phone-caption empty-caption" id="pvCaption">' + (studioLang === 'rw' ? 'Yandika caption yawe hano... ikurikire hano kuri phone.' : 'Write your caption here... watch it live on the phone.') + '</div>' +
              '</div>' +
              '<div class="phone-actions">' +
                '<span class="act liked" id="pvLike"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"/></svg><span id="pvLikeVal">0</span></span>' +
                '<span class="act"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/></svg><span>0</span></span>' +
                '<span class="act"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 0l-6.632 3.316"/></svg><span>0</span></span>' +
                '<span class="act" style="margin-left:auto"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"/></svg><span>Save</span></span>' +
              '</div>' +
              '<div class="phone-platforms" id="pvPlatforms"></div>' +
              '<div class="phone-brand">Publistic Business &#8226; ' + (studioLang === 'rw' ? 'Demo y\'umubone' : 'Live demo') + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';

  window.IconLoader.apply(main);

  // Restore autosaved draft values into the form
  restoreStudioDraftIntoForm();

  // Wire the live caption input + autosave listeners
  wireStudioCaptionInput();
  wireStudioDraftAutosave();
  if (studioImageUrl) {
    var imgLbl = document.getElementById('imageSelLabel');
    if (imgLbl) imgLbl.textContent = studioImageUrl.split('/').pop();
  }
  if (studioVideoUrl) {
    var vidLbl = document.getElementById('videoSelLabel');
    if (vidLbl) vidLbl.textContent = studioVideoUrl.split('/').pop();
  }
  updateStudioMediaPreview();
  updateStudioCaptionPreview();
  updateStudioPlatformsPreview();
  updateStudioCharCount();
}

// --- Studio interactions ---
function setStudioLang(lang) {
  if (studioBusy) return;
  studioLang = lang;
  localStorage.setItem('lang', lang === 'rw' ? 'rw' : 'en');
  var rBtn = document.getElementById('studioLangRw');
  var eBtn = document.getElementById('studioLangEn');
  if (rBtn) rBtn.className = lang === 'rw' ? 'active' : '';
  if (eBtn) eBtn.className = lang === 'en' ? 'active' : '';
  var langSel = document.getElementById('aiLang');
  if (langSel) langSel.value = lang;
  var isRw = lang === 'rw';
  var cap = document.getElementById('postCaption');
  if (cap) cap.placeholder = isRw ? 'Shyiraho caption yawe...' : 'Write your caption here...';
  updateStudioCaptionPreview();
  updateStudioPlatformsPreview();
}

function setStudioTone(el) {
  if (studioBusy) return;
  document.querySelectorAll('.ai-tone-chip').forEach(function (c) { c.classList.remove('active'); });
  el.classList.add('active');
  studioTone = el.dataset.tone;
}

function selectImageMedia(el) {
  if (studioBusy) return;
  studioImageUrl = el.dataset.url;
  document.querySelectorAll('#imageSelector .media-pick').forEach(function (e) {
    e.classList.remove('selected');
  });
  el.classList.add('selected');
  studioTileFlash(el);
  // Loading shimmer on the live phone before the new photo lands
  studioPreviewLoading(520);
  updateStudioMediaPreview();
  saveStudioDraft();
  var lbl = document.getElementById('imageSelLabel');
  if (lbl) lbl.textContent = studioImageUrl.split('/').pop();
  var placed = document.getElementById('pvMedia');
  if (placed) placed.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function selectVideoMedia(el) {
  if (studioBusy) return;
  studioVideoUrl = el.dataset.url;
  document.querySelectorAll('#videoSelector .media-pick').forEach(function (e) {
    e.classList.remove('selected');
  });
  el.classList.add('selected');
  studioTileFlash(el);
  studioPreviewLoading(520);
  updateStudioMediaPreview();
  saveStudioDraft();
  var lbl = document.getElementById('videoSelLabel');
  if (lbl) lbl.textContent = studioVideoUrl.split('/').pop();
  var placed = document.getElementById('pvMedia');
  if (placed) placed.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function uploadStudioMediaFromDevice(input, kind) {
  var file = input && input.files && input.files[0];
  if (!file) return;
  var label = kind === 'video' ? 'videoSelLabel' : 'imageSelLabel';
  var setStatus = function (msg) { var el = document.getElementById(label); if (el) el.textContent = msg; };
  setStatus(studioLang === 'rw' ? 'Birimo gupakira...' : 'Uploading...');
  var fd = new FormData();
  fd.append('file', file);
  fetch('/api/media/upload', { method: 'POST', headers: { 'Authorization': 'Bearer ' + getToken() }, body: fd })
    .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, data: d }; }); })
    .then(function (r) {
      if (!r.ok) throw new Error((r.data && r.data.error) || 'Upload failed');
      var media = r.data.media || {};
      var url = media.url || r.data.url;
      if (!url) throw new Error('No file URL returned');
      if ((media.mediaType || '').toLowerCase() === 'video' || kind === 'video') {
        studioVideoUrl = url;
        var v = document.getElementById('videoSelLabel'); if (v) v.textContent = file.name;
      } else {
        studioImageUrl = url;
        var im = document.getElementById('imageSelLabel'); if (im) im.textContent = file.name;
      }
      updateStudioMediaPreview();
      saveStudioDraft();
      setStatus(file.name);
    })
    .catch(function (err) { alert(friendlyError(err)); setStatus(studioLang === 'rw' ? 'Byanze' : 'Failed'); })
    .finally(function () { input.value = ''; });
}

function toggleStudioPlatform(el) {
  var platform = el.dataset.platform;
  var idx = studioPlatforms.indexOf(platform);
  if (idx > -1) {
    if (studioPlatforms.length === 1) { alert('At least one platform required'); return; }
    studioPlatforms.splice(idx, 1);
    el.classList.remove('on');
  } else {
    studioPlatforms.push(platform);
    el.classList.add('on');
  }
  updateStudioPlatformsPreview();
  saveStudioDraft();
}

// --- AI caption generation with typewriter effect ---
function setStudioAIBusy(busy) {
  var btn = document.getElementById('aiGenerateBtn');
  var cap = document.getElementById('postCaption');
  var title = document.getElementById('postTitle');
  var langSel = document.getElementById('aiLang');
  var platSel = document.getElementById('aiPlatform');

  studioBusy = busy;

  if (btn) {
    btn.disabled = busy;
    if (busy) {
      btn.innerHTML = '<span class="spin-mini"></span> ' + (studioLang === 'rw' ? 'AI irimo gukora...' : 'Generating...');
    } else {
      btn.innerHTML = '<i data-icon="sparkles"></i> Generate caption with AI';
      if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(btn);
    }
  }

  [cap, title, langSel, platSel].forEach(function (el) {
    if (el) el.disabled = busy;
  });
  document.querySelectorAll('.ai-tone-chip').forEach(function (c) { c.disabled = busy; });
}

function typeCaption(text, cap) {
  return new Promise(function (resolve) {
    if (!cap) return resolve();
    var i = 0;
    cap.value = '';
    updateStudioCaptionPreview();
    var timer = setInterval(function () {
      i = Math.min(i + 3, text.length);
      cap.value = text.slice(0, i);
      updateStudioCaptionPreview();
      updateStudioCharCount();
      if (i >= text.length) {
        clearInterval(timer);
        resolve();
      }
    }, 18);
  });
}

async function generateCaption() {
  if (studioBusy) return;

  var productNameEl = document.getElementById('aiProduct');
  var productName = productNameEl ? productNameEl.value.trim() : '';
  if (!productName) {
    alert(studioLang === 'rw' ? 'Shyiraho izina ry\'ibicuruzwa' : 'Enter a product name first');
    return;
  }

  var statusEl = document.getElementById('aiStatus');
  var cap = document.getElementById('postCaption');
  var title = document.getElementById('postTitle');
  var langSel = document.getElementById('aiLang');
  var platSel = document.getElementById('aiPlatform');
  var descEl = document.getElementById('aiDesc');

  setStudioAIBusy(true);
  if (statusEl) {
    statusEl.textContent = studioLang === 'rw' ? 'AI irimo gukora caption ...' : 'AI is writing your caption...';
    statusEl.className = 'text-xs mt-2 text-brand-600';
    statusEl.style.display = 'block';
  }

  var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var timeoutId = controller ? setTimeout(function () { controller.abort(); }, 60000) : null;

  try {
    const tonePrice = STUDIO_TONE_PRICING[studioTone] || 0;
    if (tonePrice > 0) {
      const ok = confirm(studioLang==='rw' ? ('Uburyo bwa ' + studioTone + ' buhenze ' + tonePrice + ' RWF. Komeza?') : (studioLang==='fr' ? ('Le ton ' + studioTone + ' co?te ' + tonePrice + ' RWF. Continuer ?') : ('The ' + studioTone + ' tone costs ' + tonePrice + ' RWF. Continue?')));
      if (!ok) { setStudioAIBusy(false); if (statusEl) statusEl.style.display='none'; return; }
    }
    
    var res = await fetch('/api/ai/generate-caption', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        productName: productName,
        language: langSel ? langSel.value : studioLang,
        platform: platSel ? platSel.value : 'facebook',
        description: descEl ? descEl.value : '',
        tone: studioTone
      }),
      signal: controller ? controller.signal : undefined
    });

    var raw = await res.text();
    var data = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch (parseErr) {
      throw new Error('Server returned an invalid response (HTTP ' + res.status + ').');
    }

    if (!res.ok || data.success === false) {
      throw new Error(data.error || ('Grok request failed (HTTP ' + res.status + ').'));
    }

    var text = data.text || data.caption || '';
    if (!text.trim()) throw new Error('Grok returned an empty caption. Please try again.');

    if (title && !title.value) title.value = productName;
    await typeCaption(text, cap);

    if (statusEl) {
      if (data.source === 'fallback') {
        statusEl.textContent = data.note || 'AI unavailable - a local template was used.';
        statusEl.className = 'text-xs mt-2 text-amber-600';
      } else {
        var providerName = data.provider === 'groq' ? 'Groq' : 'Grok';
        statusEl.textContent = 'Generated by ' + providerName +
          (data.model ? ' (' + data.model + ')' : '') + '.';
        statusEl.className = 'text-xs mt-2 text-green-600';
      }
    }
  } catch (err) {
    var msg = (err && err.name === 'AbortError')
      ? 'Grok took too long to respond. Please try again.'
      : friendlyError(err);

    if (statusEl) {
      statusEl.textContent = (studioLang === 'rw' ? 'Ikibazo: ' : 'AI error: ') + msg;
      statusEl.className = 'text-xs mt-2 text-red-600';
      statusEl.style.display = 'block';
    }
    alert((studioLang === 'rw' ? 'Grok yananiwe: ' : 'AI generation failed: ') + msg);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    setStudioAIBusy(false);
  }
}

// --- Auto-Post: publish now or schedule ---
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function studioLog(msg, kind) {
  var log = document.getElementById('autopostLog');
  if (!log) return;
  var check = kind === 'success' ? ' class="ap-check"' : '';
  var icon = kind === 'success'
    ? '<svg' + check + ' fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>'
    : kind === 'error'
      ? '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z"/></svg>'
      : '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>';
  var item = '<div class="ap-item ' + kind + '">' + icon + '<span>' + msg + '</span></div>';
  log.innerHTML = '<div class="autopost-log">' + item + '</div>' + log.innerHTML;
}

function setStudioBusyUI(busy) {
  document.querySelectorAll('.studio-publish-btn, .studio-schedule-btn').forEach(function (b) {
    if (b.id === 'aiGenerateBtn') return;
    if (busy) {
      if (!b.dataset.origHtml) b.dataset.origHtml = b.innerHTML;
      b.disabled = true;
      b.innerHTML = '<span class="spin-mini"></span> ' + (studioLang === 'rw' ? 'Kuramo...' : 'Working...');
    } else {
      b.disabled = false;
      if (b.dataset.origHtml) b.innerHTML = b.dataset.origHtml;
    }
  });
  ['postTitle', 'postCaption', 'postSchedule'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.disabled = busy;
  });
}

// --- Studio draft autosave (localStorage + optional server draft) ---
var STUDIO_DRAFT_KEY = 'publistic_studio_draft';
var studioDraftTimer = null;

function loadStudioDraft() {
  try { return JSON.parse(localStorage.getItem(STUDIO_DRAFT_KEY)) || {}; } catch (e) { return {}; }
}

function saveStudioDraft() {
  var draft = {
    title: (document.getElementById('postTitle') || {}).value || '',
    caption: (document.getElementById('postCaption') || {}).value || '',
    schedule: (document.getElementById('postSchedule') || {}).value || '',
    imageUrl: studioImageUrl || '',
    videoUrl: studioVideoUrl || '',
    platforms: (studioPlatforms || []).slice(),
    updatedAt: Date.now()
  };
  try { localStorage.setItem(STUDIO_DRAFT_KEY, JSON.stringify(draft)); } catch (e) { /* storage full/blocked */ }
  var note = document.getElementById('studioDraftNote');
  if (note) {
    note.style.display = 'block';
    note.textContent = 'Autosaving...';
    if (studioDraftTimer) clearTimeout(studioDraftTimer);
    studioDraftTimer = setTimeout(function () {
      note.textContent = (studioLang === 'rw' ? 'Draft yabikwe ku icarimwe cyawe.' : 'Draft saved on this device.');
    }, 600);
  }
}

function clearStudioDraft() {
  try { localStorage.removeItem(STUDIO_DRAFT_KEY); } catch (e) { /* ignore */ }
}

function restoreStudioDraftIntoForm() {
  var draft = loadStudioDraft();
  var title = document.getElementById('postTitle');
  var caption = document.getElementById('postCaption');
  var schedule = document.getElementById('postSchedule');
  if (title) title.value = draft.title || '';
  if (caption) caption.value = draft.caption || '';
  if (schedule) schedule.value = draft.schedule || '';
  if (draft.imageUrl || draft.videoUrl) saveStudioDraft();
}

function downloadPostStudioShortcut() {
  var url = window.location.origin + '/dashboard?section=create';
  var content = '[InternetShortcut]\nURL=' + url + '\n';
  var blob = new Blob([content], { type: 'application/internet-shortcut' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'Publistic-Post-Creator.url';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1000);
}

function studioKeyboardShortcuts(e) {
  if (currentSection !== 'create') return;
  var tag = (e.target && e.target.tagName || '').toLowerCase();
  var inField = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveStudioDraftToServer(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); autoPostStudio('now'); }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'Enter') { e.preventDefault(); autoPostStudio('schedule'); }
}
document.addEventListener('keydown', studioKeyboardShortcuts);

function wireStudioDraftAutosave() {
  ['postTitle', 'postCaption', 'postSchedule'].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    ['input', 'change'].forEach(function (evtName) {
      el.addEventListener(evtName, function () { saveStudioDraft(); });
    });
  });
}

async function saveStudioDraftToServer() {
  if (studioBusy) return;
  var title = (document.getElementById('postTitle') || {}).value || '';
  var caption = (document.getElementById('postCaption') || {}).value || '';
  var schedule = (document.getElementById('postSchedule') || {}).value || '';
  if (!title.trim() && !caption.trim()) {
    alert(studioLang === 'rw' ? 'Shyiraho title cyangwa caption mbere yo kubika draft.' : 'Enter a title or caption before saving the draft.');
    return;
  }
  if (!title.trim()) title = caption.trim().slice(0, 200);

  studioBusy = true;
  setStudioBusyUI(true);
  var logEl = document.getElementById('autopostLog');
  if (logEl) logEl.innerHTML = '';
  studioLog(studioLang === 'rw' ? 'Bika draft...' : 'Saving draft...', 'info');
  try {
    var body = {
      title: title.trim(),
      caption: caption.trim(),
      imageUrl: studioImageUrl || null,
      videoUrl: studioVideoUrl || null,
      platforms: (studioPlatforms || []).slice(),
      language: studioLang,
      scheduledAt: schedule || null
    };
    var res = await fetch(editingPostId ? '/api/posts/' + editingPostId : '/api/posts', {
      method: editingPostId ? 'PUT' : 'POST',
      headers: authHeaders(),
      body: JSON.stringify(body)
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Save failed');
    clearStudioDraft();
    editingPostId = null;
    studioLog(studioLang === 'rw' ? 'Draft yabikwe! Uzayisanga muri tab ya Posts.' : 'Draft saved! Find it in the Posts tab.', 'success');
    if (logEl && data.post && data.post.id) {
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.textContent = studioLang === 'rw' ? 'Urwanya iyi draft' : 'Edit this draft';
      editBtn.className = 'text-xs text-indigo-600 underline ml-2';
      editBtn.onclick = function () { editPostDraft(data.post.id); };
      logEl.querySelector('.ap-item span').appendChild(editBtn);
    }
  } catch (err) {
    studioLog(studioLang === 'rw' ? 'Ikosakosa: ' + friendlyError(err) : 'Error: ' + friendlyError(err), 'error');
  }
  studioBusy = false;
  setStudioBusyUI(false);
}

async function autoPostStudio(action) {
  if (studioBusy) return;
  var title = (document.getElementById('postTitle') || {}).value || '';
  var caption = (document.getElementById('postCaption') || {}).value || '';
  var schedule = (document.getElementById('postSchedule') || {}).value || '';

  if (!title.trim() && !caption.trim()) { alert(studioLang === 'rw' ? 'Shyiraho title cyangwa caption' : 'Enter a post title or caption'); return; }
  if (!title.trim()) title = caption.trim().slice(0, 200);
  if (studioPlatforms.length === 0) { alert(studioLang === 'rw' ? 'Hitamo urubuga' : 'Select at least one platform'); return; }

  studioBusy = true;
  setStudioBusyUI(true);
  var logEl = document.getElementById('autopostLog');
  if (logEl) logEl.innerHTML = '';

  studioLog(studioLang === 'rw' ? 'Ohereza...' : 'Processing...', 'info');
  await sleep(350);

  var body = {
    title: title.trim(),
    caption: caption.trim(),
    imageUrl: studioImageUrl || null,
    videoUrl: studioVideoUrl || null,
    platforms: studioPlatforms,
    language: studioLang,
    scheduledAt: action === 'schedule' ? (schedule || null) : null
  };

  var done = false;
  try {
    studioLog(studioLang === 'rw' ? 'Gukora post...' : 'Creating your post...', 'info');
    await sleep(300);
    var createRes = await fetch(editingPostId ? '/api/posts/' + editingPostId : '/api/posts', {
      method: editingPostId ? 'PUT' : 'POST',
      headers: authHeaders(),
      body: JSON.stringify(body)
    });
    var createData = await createRes.json();
    if (!createRes.ok) throw new Error(createData.error || 'Create failed');
    var postId = (createData.post && createData.post.id) || editingPostId;

    var platformLabel = function (p) { return channelNames[p] || (p.charAt(0).toUpperCase() + p.slice(1)); };
    var platformList = function (list) { return (list || []).map(platformLabel).join(', '); };
    studioLog(studioLang === 'rw'
      ? 'Post yabitswe kuri: ' + platformList(studioPlatforms)
      : 'Post saved for: ' + platformList(studioPlatforms)
    , 'info');
    await sleep(250);

    if (action === 'schedule' && schedule) {
      await sleep(400);
      studioLog(studioLang === 'rw'
        ? 'Post yategekwe: ' + new Date(schedule).toLocaleString()
        : 'Post scheduled for ' + new Date(schedule).toLocaleString()
      , 'success');
      studioLog(studioLang === 'rw'
        ? 'Amafaranga azakurwa gusa nibapublisheza neza.'
        : 'Fee is charged only after a real publish succeeds.'
      , 'info');
      done = true;
    } else {
      studioLog(studioLang === 'rw' ? 'Kohereza ...' : 'Publishing now...', 'info');
      var pubRes = await fetch('/api/posts/' + postId + '/publish', { method: 'POST', headers: authHeaders() });
      var pubData = await pubRes.json();
      if (!pubRes.ok) throw new Error(pubData.error || 'Publish failed');

      await sleep(450);
      if (pubData.publishedPlatforms && pubData.publishedPlatforms.length) {
        studioLog((studioLang === 'rw' ? 'Byapublishejwe kuri: ' : 'Published to: ') + platformList(pubData.publishedPlatforms), 'success');
      }
      if (pubData.simulatedPlatforms && pubData.simulatedPlatforms.length) {
        studioLog((studioLang === 'rw' ? 'Byateguwe gusa (ntibyapublishejwe) kuri: ' : 'Prepared only (not published) on: ') + platformList(pubData.simulatedPlatforms), 'info');
      }
      if (pubData.failedPlatforms && pubData.failedPlatforms.length) {
        var failures = pubData.failedPlatforms.map(function (p) {
          var result = pubData.results && pubData.results[p];
          return platformLabel(p) + (result && result.error ? ': ' + result.error : '');
        });
        studioLog((studioLang === 'rw' ? 'Byanze kuri: ' : 'Failed on: ') + failures.join(' | '), 'error');
      }
      studioLog(pubData.charged
        ? (studioLang === 'rw' ? '50 RWF byakurwaga mu wallet.' : '50 RWF deducted from your wallet.')
        : (studioLang === 'rw' ? 'Nta mafaranga yakurwe.' : 'No fee was charged.')
      , 'info');
      done = true;
    }
  } catch (err) {
    studioLog(studioLang === 'rw' ? 'Ikosakosa: ' + friendlyError(err) : 'Error: ' + friendlyError(err), 'error');
  }

  if (done) {
    clearStudioDraft();
    editingPostId = null;
  }

  studioBusy = false;
  setStudioBusyUI(false);
}

// Compatibility aliases used by old code paths / other sections
function toggleCreatePlatform(el) {
  var platform = el.getAttribute('data-platform') || el.dataset.platform;
  el.setAttribute('data-platform', platform);
  toggleStudioPlatform(el);
}

// ============================================
// 5. ANALYTICS SECTION
// Performance, reach, engagement, platform split
// ============================================
function analyticsKPI(icon, iconColor, value, label, delta, deltaDirection, onClick, valueKey) {
  var d = delta
    ? '<span class="kpi-delta ' + (deltaDirection === 'down' ? 'down' : 'up') + '">' + (deltaDirection === 'down' ? '' : '+') + delta + '</span>'
    : '';
  return '<div class="kpi-card" ' + (onClick ? 'onclick="' + onClick + '" title="Click to view details"' : '') + '>' +
    '<div class="kpi-icon" style="background:' + iconColor.bg + ';color:' + iconColor.fg + '"><svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">' + icon + '</svg></div>' +
    '<div class="kpi-value"' + (valueKey ? ' data-analytics-value="' + valueKey + '"' : '') + '>' + value + '</div>' +
    '<div class="kpi-label">' + label + '</div>' +
    d +
  '</div>';
}

function fmtNum(n) {
  if (n == null) return '0';
  if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
}

function fmtMetric(n) {
  return n == null ? '\u2014' : fmtNum(n);
}

function engagementTotal(p) {
  return (Number(p.likes) || 0) + (Number(p.comments) || 0) + (Number(p.shares) || 0);
}

// Top Performing Posts table: sortable by clicking any column header.
function topPostsRowHTML(p) {
  return '<tr onclick="openPostAnalytics(\'' + p.id + '\')" style="cursor:pointer" title="Reba imikorere y\'iyi posti">' +
    '<td>' + (p.imageUrl ? '<img src="' + escAttribute(p.imageUrl) + '" class="w-8 h-8 rounded object-cover inline-block mr-2 align-middle" onerror="this.style.display=\'none\'">' : '') + escHTML(p.title) + '</td>' +
    '<td>' + (p.platforms || []).map(function (pl) {
      return '<span style="width:22px;height:22px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;color:#fff;background:' + platformBg(pl) + ';margin-right:2px">' + platformLogoHTML(pl, 12) + '</span>';
    }).join('') + '</td>' +
    '<td class="num">' + fmtNum(p.likes) + '</td>' +
    '<td class="num">' + fmtNum(p.comments) + '</td>' +
    '<td class="num">' + fmtNum(p.shares) + '</td>' +
    '<td class="num" style="color:#059669">' + fmtNum(p.inAppEngagement) + '</td>' +
  '</tr>';
}

function topPostsRowsHTML(posts) {
  return (posts || []).map(topPostsRowHTML).join('');
}

function escAttribute(str) {
  return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ---- Analytics drill-down: modal with per-post real engagement ----
function anAvatarHTML(person, size) {
  var UI = window.PublisticUserUI || {};
  var sz = size || 34;
  var letter = person && person.name ? person.name.charAt(0).toUpperCase() : '?';
  if (UI.avatar) return UI.avatar(person || {}, { size: sz, className: 'an-avatar', fallback: letter });
  return '<div class="an-avatar" style="width:' + sz + 'px;height:' + sz + 'px;background:linear-gradient(135deg,#4f46e5,#8b5cf6);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:' + Math.round(sz * 0.45) + 'px">' + escHTML(letter) + '</div>';
}

function closeAnModal() {
  var ov = document.getElementById('anModalOverlay');
  if (ov) ov.classList.add('hidden');
}

function anModalShell(innerHTML) {
  return '<div id="anModalOverlay" class="an-modal-overlay" onclick="if(event.target===this)closeAnModal()">' +
    '<div class="an-modal">' +
      '<div class="p-5">' + innerHTML + '</div>' +
      '<div class="p-4 pt-0"><button onclick="closeAnModal()" class="btn-secondary w-full">Funga</button></div>' +
    '</div>' +
  '</div>';
}

// Engaged types: 'likes' | 'comments' | 'reposts'
async function openEngagementModal(type) {
  var existing = document.getElementById('anModalOverlay');
  if (existing) existing.remove();

  var labels = { likes: 'Likes', comments: 'Comments', reposts: 'Shares' };
  var label = labels[type] || 'Engagement';

  var body =
    '<div class="flex items-center justify-between mb-4">' +
      '<h3 class="font-bold text-gray-800">' + label + ' â€” real engagement</h3>' +
      '<button onclick="closeAnModal()" class="text-gray-400 hover:text-gray-600 text-xl leading-none" style="cursor:pointer">Ã—</button>' +
    '</div>';

  try {
    var res = await fetch('/api/interactions/feed', { headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    var posts = (data || []).filter(function (p) { return p.status === 'posted'; })
      .map(function (p) {
        return {
          id: p.id, title: p.title, imageUrl: p.imageUrl,
          count: (p._count && p._count[type.replace('likes', 'likes').replace('comments', 'comments').replace('reposts', 'reposts')]) || 0
        };
      })
      .filter(function (p) { return p.count > 0; })
      .sort(function (a, b) { return b.count - a.count; });

    if (posts.length === 0) {
      body += '<p class="empty-metrics">Nta ' + label.toLowerCase() + ' zihari muri uyu mwanya.</p>';
    } else {
      body += '<div class="max-h-[46vh] overflow-y-auto">' + posts.map(function (p) {
        return '<div class="flex items-center gap-3 py-2 border-b" style="border-color:#f1f5f9;cursor:pointer" onclick="openPostAnalytics(\'' + p.id + '\')">' +
          (p.imageUrl ? '<img src="' + escAttribute(p.imageUrl) + '" class="w-10 h-10 rounded-lg object-cover" onerror="this.style.display=\'none\'">' : '<div class="w-10 h-10 rounded-lg bg-indigo-100 flex items-center justify-center text-indigo-500"><i data-icon="image"></i></div>') +
          '<div class="flex-1 min-w-0"><p class="font-semibold text-gray-800 text-sm truncate">' + escHTML(p.title) + '</p>' +
          '<p class="text-xs text-gray-400">' + fmtNum(p.count) + ' ' + label.toLowerCase() + '</p></div>' +
          '<span class="text-gray-300">â†’</span>' +
        '</div>';
      }).join('') + '</div>';
    }
  } catch (err) {
    body += '<p class="empty-metrics">' + escHTML(friendlyError(err)) + '</p>';
  }

  var wrapper = document.createElement('div');
  wrapper.innerHTML = anModalShell(body);
  document.body.appendChild(wrapper.firstChild);
  window.IconLoader.apply(wrapper);
}

async function openPostAnalytics(postId) {
  var existing = document.getElementById('anModalOverlay');
  if (existing) existing.remove();

  var loadingShell = anModalShell('<p class="empty-metrics">Kurura imikorere ya posti...</p>');
  var loadingWrapper = document.createElement('div');
  loadingWrapper.innerHTML = loadingShell;
  document.body.appendChild(loadingWrapper.firstChild);

  try {
    var post = null;
    var all = topPostsDataCache || [];
    var found = all.filter(function (p) { return p.id === postId; });
    if (found.length > 0) post = found[0];
    if (!post && window.__productsCache) { /* not needed */ }

    var [likesRes, commentsRes, repostsRes] = await Promise.all([
      fetch('/api/interactions/posts/' + postId + '/likes', { headers: authHeaders() }),
      fetch('/api/interactions/posts/' + postId + '/comments', { headers: authHeaders() }),
      fetch('/api/interactions/posts/' + postId + '/reposts', { headers: authHeaders() })
    ]);
    var likesData = await likesRes.json();
    var commentsData = await commentsRes.json();
    var repostsData = await repostsRes.json();
    if (!post && topPostsDataCache.length === 0) {
      // Fallback: fetch feed to locate the post
      var feedRes = await fetch('/api/interactions/feed', { headers: authHeaders() });
      var feed = await feedRes.json();
      post = (feed || []).filter(function (p) { return p.id === postId; })[0] || null;
    }

    var likers = likesData.likers || [];
    var comments = commentsData || [];
    var reposters = repostsData.likers || [];

    var mediaHTML = '';
    if (post && (post.imageUrl || post.videoUrl)) {
      mediaHTML = '<div class="mb-4 rounded-xl overflow-hidden" style="max-height:220px;background:#eef2f7">' +
        (post.videoUrl
          ? '<video src="' + escAttribute(post.videoUrl) + '" controls preload="metadata" poster="' + escAttribute(post.imageUrl || '') + '" class="w-full" style="max-height:220px;object-fit:cover"></video>'
          : '<img src="' + escAttribute(post.imageUrl) + '" class="w-full object-cover" style="max-height:220px" onerror="this.parentNode.style.display=\'none\'">') +
      '</div>';
    }

    var metaRow = '';
    if (post) {
      var platforms = (post.platforms || []).map(function (pl) {
        return '<span style="width:24px;height:24px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;color:#fff;background:' + platformBg(pl) + ';margin-right:2px">' + platformLogoHTML(pl, 13) + '</span>';
      }).join('');
      metaRow = '<div class="flex items-center flex-wrap gap-2 mb-4">' + platforms +
        (post.likes !== undefined
          ? '<span class="tag tag-posted">' + fmtNum(post.likes) + ' likes</span><span class="tag tag-scheduled">' + fmtNum(post.comments) + ' comments</span><span class="tag tag-draft">' + fmtNum(post.shares) + ' shares</span>'
          : '<span class="tag tag-posted">' + fmtNum(likesData.count || 0) + ' likes</span><span class="tag tag-scheduled">' + fmtNum(comments.length) + ' comments</span><span class="tag tag-draft">' + fmtNum(repostsData.count || 0) + ' shares</span>') +
      '</div>';
    }

    var likersBlock = '<p class="font-bold text-gray-800 text-sm mb-2">ðŸ§¡ Abakunzi (' + fmtNum(likesData.count || (post && post.likes) || 0) + ')</p>' +
      (likers.length === 0
        ? '<p class="text-xs text-gray-400 mb-3">Nta muntu wakunze iyi posti.</p>'
        : '<div class="mb-3">' + likers.map(function (l) { return '<div class="an-liker">' + anAvatarHTML(l) + '<span class="text-sm font-semibold text-gray-700">' + escHTML(l.name) + '</span></div>'; }).join('') + '</div>');

    var commentsBlock = '<p class="font-bold text-gray-800 text-sm mb-2">ðŸ’¬ Ibyo abantu banditse (' + fmtNum(comments.length) + ')</p>' +
      (comments.length === 0
        ? '<p class="text-xs text-gray-400 mb-3">Nta bisobanuro byanditswe.</p>'
        : '<div class="space-y-2 mb-3">' + comments.map(function (c) {
            return '<div class="an-comment"><div class="flex items-center gap-2 mb-1">' + anAvatarHTML(c.user, 24) + '<span class="text-xs font-bold text-gray-700">' + escHTML(c.user ? (c.user.businessName || c.user.name) : '?') + '</span></div><p class="text-sm text-gray-600">' + escHTML(c.text || '') + '</p></div>';
          }).join('') + '</div>');

    var repostsBlock = '<p class="font-bold text-gray-800 text-sm mb-2">ðŸ” Abasangije (' + fmtNum(repostsData.count || 0) + ')</p>' +
      (reposters.length === 0
        ? '<p class="text-xs text-gray-400 mb-3">Nta wabasanze iyi posti.</p>'
        : '<div class="mb-3">' + reposters.map(function (r) { return '<div class="an-liker">' + anAvatarHTML(r) + '<span class="text-sm font-semibold text-gray-700">' + escHTML(r.name) + '</span></div>'; }).join('') + '</div>');

    var body =
      '<div class="flex items-center justify-between mb-3">' +
        '<div class="min-w-0"><h3 class="font-bold text-gray-800 truncate">' + escHTML((post && post.title) || 'Post Details') + '</h3>' +
        '<p class="text-xs text-gray-400">Imikorere nyayo (engagements)</p></div>' +
        '<button onclick="closeAnModal()" class="text-gray-400 hover:text-gray-600 text-xl leading-none ml-3" style="cursor:pointer">Ã—</button>' +
      '</div>' +
      mediaHTML +
      metaRow +
      likersBlock +
      commentsBlock +
      repostsBlock;

    document.getElementById('anModalOverlay').outerHTML = anModalShell(body);
    window.IconLoader.apply(document.getElementById('anModalOverlay'));
  } catch (err) {
    var ov = document.getElementById('anModalOverlay');
    if (ov) ov.outerHTML = anModalShell('<p class="empty-metrics">' + escHTML(friendlyError(err)) + '</p>');
  }
}

// Sort state for the top-posts table (reset each time Analytics re-renders).
var topPostsSortState = { key: 'inAppEngagement', dir: 'desc' };
var topPostsDataCache = [];

function sortTopPosts(key) {
  var st = topPostsSortState;
  if (key === st.key) {
    st.dir = st.dir === 'desc' ? 'asc' : 'desc';
  } else {
    st.key = key;
    st.dir = 'desc';
  }

  var posts = topPostsDataCache.slice();
  posts.sort(function (a, b) {
    if (key === 'title') {
      return String(a.title || '').localeCompare(String(b.title || ''));
    }
    return (Number(a[key]) || 0) - (Number(b[key]) || 0);
  });
  if (st.dir === 'desc') posts.reverse();

  var tbody = document.querySelector('#topPostsTable tbody');
  if (tbody) tbody.innerHTML = topPostsRowsHTML(posts);

  var thead = document.querySelector('#topPostsTable thead');
  if (thead) {
    thead.querySelectorAll('.sort-dir').forEach(function (s) { s.textContent = ''; });
    var d = thead.querySelector('th[data-sort="' + key + '"] .sort-dir');
    if (d) d.textContent = st.dir === 'asc' ? '\u2191' : '\u2193';
  }
}

var analyticsLiveState = { updatedAt: null, timer: null, loading: false };

function updateAnalyticsUpdated() {
  var el = document.getElementById('analyticsUpdatedAt');
  if (!el) return;
  if (!analyticsLiveState.updatedAt) {
    el.textContent = 'Updated just now';
    return;
  }
  var secs = Math.max(0, Math.round((Date.now() - analyticsLiveState.updatedAt.getTime()) / 1000));
  el.textContent = secs < 10 ? 'Updated just now' : (secs < 90 ? 'Updated ' + secs + 's ago' : 'Updated ' + Math.round(secs / 60) + 'm ago');
}

async function refreshAnalyticsLive() {
  if (analyticsLiveState.loading || currentSection !== 'analytics') return;
  analyticsLiveState.loading = true;
  try {
    var res = await fetch('/api/analytics/overview', { headers: authHeaders() });
    if (!res.ok) throw new Error('Analytics refresh failed');
    var data = await res.json();
    var a = data.analytics;
    var s = (a && a.summary) || null;
    if (!s) return;

    var values = {
      followers: fmtMetric(s.followers),
      totalReach: fmtMetric(s.totalReach),
      inAppEngagement: fmtNum(s.inAppEngagement),
      likes: fmtNum(s.likes),
      comments: fmtNum(s.comments),
      shares: fmtNum(s.shares),
      publishedPosts: String(s.publishedPosts)
    };
    Object.keys(values).forEach(function (key) {
      var nodes = document.querySelectorAll('[data-analytics-value="' + key + '"]');
      for (var i = 0; i < nodes.length; i++) nodes[i].textContent = values[key];
    });

    analyticsLiveState.updatedAt = new Date();
    updateAnalyticsUpdated();
    setDashLiveMode(dashLiveState.socket && dashLiveState.socket.connected ? 'live' : 'polling');
  } catch (err) {
    // keep previously rendered values; the next event will retry
  } finally {
    analyticsLiveState.loading = false;
  }
}

function scheduleAnalyticsRefresh() {
  clearTimeout(analyticsLiveState.timer);
  analyticsLiveState.timer = setTimeout(refreshAnalyticsLive, 1200);
}

async function renderAnalytics() {
  var main = document.getElementById('mainContent');
  main.innerHTML = skeletonOverview();

  try {
    var res = await fetch('/api/analytics/overview', { headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    var a = data.analytics;
    var s = a.summary;

    // Bar chart data: real in-app engagement (likes + comments + shares).
    var maxEngagement = Math.max.apply(null, a.series.map(function (d) {
      return (Number(d.likes) || 0) + (Number(d.comments) || 0) + (Number(d.shares) || 0);
    }).concat([1]));

    main.innerHTML =
      '<div class="fade-in">' +
        '<div class="flex items-center justify-between mb-6 flex-wrap gap-3">' +
          '<div>' +
            '<h1 class="text-2xl font-bold text-gray-800 flex items-center gap-2"><i data-icon="share"></i> Analytics</h1>' +
            '<p class="text-gray-500 text-sm">' + escHTML(a.profile.businessName) + ' &#8226; ' + escHTML(a.profile.location || 'Location not set') + '</p>' +
          '</div>' +
          '<div class="flex items-center gap-2 text-xs text-gray-500">' +
            '<span class="live-pill polling" data-live-pill><span class="live-dot polling" data-live-dot></span><span data-live-label>Live</span></span>' +
            '<span id="analyticsUpdatedAt">Updated just now</span>' +
          '</div>' +
        '</div>' +

        // KPI row: unavailable platform metrics are shown as a dash, never invented.
        '<div class="analytics-grid mb-6">' +
          analyticsKPI('<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 10-6 0m14 2a4 4 0 10-6 0m2-11a3 3 0 11-6 0 3 3 0 016 0zM13 7a3 3 0 11-6 0 3 3 0 016 0z"/>', { bg: '#eef2ff', fg: '#4f46e5' }, fmtMetric(s.followers), 'Followers', null, null, "showSection('social')", 'followers') +
          analyticsKPI('<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"/>', { bg: '#ecfeff', fg: '#0891b2' }, fmtMetric(s.totalReach), 'Reach', null, null, 'document.getElementById(\'reachChartBlock\').scrollIntoView({behavior:\'smooth\'})', 'totalReach') +
          analyticsKPI('<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>', { bg: '#d1fae5', fg: '#059669' }, fmtNum(s.inAppEngagement), 'In-app Engagements', null, null, 'document.getElementById(\'topPostsBlock\').scrollIntoView({behavior:\'smooth\'})', 'inAppEngagement') +
        '</div>' +

        '<div class="analytics-grid mb-6">' +
          analyticsKPI('<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"/>', { bg: '#fee2e2', fg: '#e11d48' }, fmtNum(s.likes), 'Likes', 'real', 'up', "openEngagementModal('likes')", 'likes') +
          analyticsKPI('<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/>', { bg: '#e0e7ff', fg: '#4338ca' }, fmtNum(s.comments), 'Comments', 'real', 'up', "openEngagementModal('comments')", 'comments') +
          analyticsKPI('<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 0l-6.632 3.316"/>', { bg: '#ede9fe', fg: '#7c3aed' }, fmtNum(s.shares), 'Shares', 'real', 'up', "openEngagementModal('reposts')", 'shares') +
          analyticsKPI('<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/>', { bg: '#fef3c7', fg: '#d97706' }, String(s.publishedPosts), 'Posts Published', 'total', 'up', "showSection('posts')", 'publishedPosts') +
        '</div>' +

        '<div class="rounded-xl p-4 mb-6" style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;font-size:13px">' +
          escHTML(a.note || 'Follower, reach and platform engagement require connected platform APIs and are shown as unavailable until fetched.') +
        '</div>' +

        // Reach chart + platform split
        '<div class="analytics-grid mb-6">' +
          '<div class="bg-white rounded-2xl p-6 shadow-sm" id="reachChartBlock">' +
            '<div class="flex items-center justify-between mb-4">' +
              '<h3 class="font-bold text-gray-800">In-app engagement &bull; Last 14 days</h3>' +
              '<span class="text-xs text-gray-400">' + a.series.length + ' days &bull; real actions</span>' +
            '</div>' +
            '<div class="chart-bars" id="reachChart">' +
              a.series.map(function (d) {
                var value = (Number(d.likes) || 0) + (Number(d.comments) || 0) + (Number(d.shares) || 0);
                var h = Math.max(3, Math.round((value / maxEngagement) * 100));
                return '<div class="chart-bar-col">' +
                  '<div class="chart-bar-track"><div class="chart-bar" style="height:' + h + '%"><span class="bar-val">' + fmtNum(value) + '</span></div></div>' +
                  '<div class="chart-bar-label">' + d.label + '</div>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>' +

          '<div class="bg-white rounded-2xl p-6 shadow-sm">' +
            '<h3 class="font-bold text-gray-800 mb-2">Platform Split</h3>' +
            '<p class="text-xs text-gray-400 mb-4">Real in-app engagement on posts targeting each platform. Reach/followers need platform API access.</p>' +
            (a.platformSplit || []).map(function (p) {
              var bg = platformBg(p.platform);
              var maxEng = Math.max.apply(null, a.platformSplit.map(function (x) { return Number(x.inAppEngagement) || 0; }).concat([1]));
              var pct = Math.min(100, Math.round(((Number(p.inAppEngagement) || 0) / maxEng) * 100));
              return '<div class="platform-row">' +
                '<div class="pl-badge" style="background:' + bg + '">' + platformLogoHTML(p.platform, 18) + '</div>' +
                '<div class="pl-meta">' +
                  '<div class="flex items-center justify-between">' +
                    '<span class="pl-name">' + p.platform.charAt(0).toUpperCase() + p.platform.slice(1) + '</span>' +
                    '<span class="pl-stats">' + fmtNum(p.posts) + ' posts &bull; ' + fmtNum(p.inAppEngagement) + ' actions</span>' +
                  '</div>' +
                  '<div class="pl-bar-track mt-1"><div class="pl-bar" style="width:' + pct + '%"></div></div>' +
                '</div>' +
                (p.connected
                  ? '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded-full" style="background:#d1fae5;color:#047857">LINKED</span>'
                  : '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded-full" style="background:#eef1f9;color:#6b7280">OFF</span>') +
              '</div>';
            }).join('') +
            '<div class="mt-4 pt-4" style="border-top:1px solid #f1f5f9">' +
              '<div class="flex items-center justify-between text-sm">' +
                '<span class="text-gray-500">Best posting time</span>' +
                '<span class="font-bold text-gray-800">' + (a.bestTime ? escHTML(a.bestTime) : 'Not enough data yet') + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +

        // Top posts
        '<div class="analytics-full bg-white rounded-2xl p-6 shadow-sm" id="topPostsBlock">' +
          '<div class="flex items-center justify-between mb-3">' +
            '<h3 class="font-bold text-gray-800">Top Performing Posts</h3>' +
            '<span class="text-xs text-gray-400">Click a row for real likes / comments / shares</span>' +
          '</div>' +
          (a.topPosts.length === 0
            ? '<p class="empty-metrics">Publish your first post to start seeing performance.</p>'
            : '<div style="overflow-x:auto"><table class="metric-table" id="topPostsTable">' +
              '<thead><tr>' +
                '<th data-sort="title" class="sortable" onclick="sortTopPosts(\'title\')">Post <span class="sort-dir"></span></th>' +
                '<th>Platform</th>' +
                '<th data-sort="likes" class="sortable" onclick="sortTopPosts(\'likes\')">Likes <span class="sort-dir"></span></th>' +
                '<th data-sort="comments" class="sortable" onclick="sortTopPosts(\'comments\')">Comments <span class="sort-dir"></span></th>' +
                '<th data-sort="shares" class="sortable" onclick="sortTopPosts(\'shares\')">Shares <span class="sort-dir"></span></th>' +
                '<th data-sort="inAppEngagement" class="sortable" onclick="sortTopPosts(\'inAppEngagement\')">In-app <span class="sort-dir">&#9660;</span></th>' +
              '</tr></thead>' +
              '<tbody>' + topPostsRowsHTML(a.topPosts) + '</tbody></table></div>'
          ) +
        '</div>' +
      '</div>';

    topPostsSortState = { key: 'inAppEngagement', dir: 'desc' };
    topPostsDataCache = a.topPosts.slice();

    analyticsLiveState.updatedAt = new Date();
    updateAnalyticsUpdated();
    setDashLiveMode(dashLiveState.socket && dashLiveState.socket.connected ? 'live' : 'polling');

    window.IconLoader.apply(main);

    // Animate bars after paint
    requestAnimationFrame(function () {
      document.querySelectorAll('#reachChart .chart-bar').forEach(function (bar, i) {
        var target = bar.style.height;
        bar.style.height = '0%';
        setTimeout(function () {
          bar.style.height = target;
        }, 40 + i * 45);
      });
    });
  } catch (err) {
    main.innerHTML = errorHTML(err.message, 'renderAnalytics');
  }
}

// ============================================
// 6. SOCIAL MEDIA SECTION
// ============================================
async function renderSocial() {
  var main = document.getElementById('mainContent');
  main.innerHTML = loadingHTML('Kurura...');

  try {
    var results = await Promise.all([
      fetch('/api/social/accounts', { headers: authHeaders() }),
      fetch('/api/social/status', { headers: authHeaders() }).catch(function () { return null; }),
      fetch('/api/social/stats', { headers: authHeaders() }).catch(function () { return null; })
    ]);
    var res = results[0];
    var statusRes = results[1];
    var statsRes = results[2];
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load accounts');
    var accounts = data.accounts || [];
    window.__socialAccountsCache = accounts;

    var providers = {};
    if (statusRes && statusRes.ok) {
      try {
        var statusJson = await statusRes.json();
        providers = statusJson.providers || {};
      } catch (e) { providers = {}; }
    }

    var liveStats = {};
    var statErrors = {};
    if (statsRes && statsRes.ok) {
      try {
        var statsJson = await statsRes.json();
        liveStats = statsJson.stats || {};
        statErrors = statsJson.errors || {};
      } catch (e) { liveStats = {}; statErrors = {}; }
    }

    var params = new URLSearchParams(window.location.search);
    var banner = '';
    if (params.get('social') === 'connected') {
      banner = '<div class="mb-4 rounded-xl px-4 py-3 text-sm font-semibold" style="background:#d1fae5;color:#047857">Account yahujwe neza. Ubu ushobora guposta.</div>';
    } else if (params.get('socialError')) {
      banner = '<div class="mb-4 rounded-xl px-4 py-3 text-sm font-semibold" style="background:#fee2e2;color:#b91c1c">' + escHTML(params.get('socialError')) + '</div>';
    }
    if (params.get('social') || params.get('socialError')) {
      window.history.replaceState({}, '', '/dashboard#social');
    }

var platforms = ['facebook', 'instagram', 'tiktok', 'youtube', 'whatsapp'];
    var platformNames = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', whatsapp: 'WhatsApp' };

    function statNum(v) { return v == null ? 'â€”' : Number(v).toLocaleString(); }
    var connectedStats = platforms.filter(function (pl) { return liveStats[pl]; });
    var statsBlock = '';
    if (connectedStats.length) {
      statsBlock = '<div class="mt-8">' +
        '<div class="flex items-center justify-between mb-4 flex-wrap gap-2">' +
          '<div><h2 class="text-xl font-bold text-gray-800">Live stats</h2>' +
          '<p class="text-sm text-gray-500">Real numbers pulled live from each connected platform API.</p></div>' +
          '<button onclick="renderSocial()" class="btn-primary" style="padding:8px 18px">Refresh</button>' +
        '</div>' +
        '<div class="grid gap-4" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">' +
        connectedStats.map(function (pl) {
          var s = liveStats[pl] || {};
          var err = statErrors[pl];
          var rows = [
            ['Followers', statNum(s.followers)],
            ['Likes', statNum(s.likes)],
            ['Posts', statNum(s.postsCount)]
          ];
          var recent = (s.recent || []).slice(0, 3);
          return '<div class="bg-white rounded-2xl p-5 shadow-sm">' +
            '<div class="flex items-center gap-2 mb-3">' + platformLogoHTML(pl, 20) + '<h3 class="font-bold text-gray-800">' + platformNames[pl] + '</h3></div>' +
            (err ? '<p class="text-xs text-rose-500 mb-2">' + escHTML(err) + '</p>' : '') +
            '<div class="space-y-1">' + rows.map(function (r) {
              return '<div class="flex justify-between text-sm"><span class="text-gray-500">' + r[0] + '</span><span class="font-semibold text-gray-800">' + r[1] + '</span></div>';
            }).join('') + '</div>' +
            (recent.length ? '<div class="mt-3 pt-3 border-t" style="border-color:#f1f5f9">' + recent.map(function (p) {
              return '<div class="text-xs text-gray-600 mb-1 flex justify-between gap-1"><span class="truncate">' + escHTML(p.message || '(no caption)') + '</span><span class="text-gray-400 flex-shrink-0">' + statNum(p.likes) + ' likes</span></div>';
            }).join('') + '</div>' : '') +
            '<p class="text-[10px] text-gray-400 mt-3">source: ' + escHTML(s.source || '') + '</p>' +
          '</div>';
        }).join('') +
        '</div></div>';
    }

    var socialAccounts = accounts || [];
    var socialStatus = {};

    ['facebook', 'instagram', 'tiktok', 'youtube', 'whatsapp'].forEach(function (pl) {
      var acc = socialAccounts.find(function (a) { return a.platform === pl; });
      var isConnected = acc && acc.isConnected;
      var provider = providers[pl] || {};
      var configured = pl === 'whatsapp' || pl === 'youtube' ? true : provider.configured === true;
      var missing = Array.isArray(provider.missing) ? provider.missing.join(', ') : '';

      if (isConnected) {
        socialStatus[pl] = {
          status: 'connected',
          name: acc.accountName || '',
          profileUrl: acc.profileUrl || '',
          color: 'green'
        };
      } else if (configured) {
        socialStatus[pl] = {
          status: 'connected',
          name: platformNames[pl],
          profileUrl: '',
          color: 'blue'
        };
      } else {
        socialStatus[pl] = {
          status: 'not_connected',
          name: platformNames[pl],
          profileUrl: '',
          color: 'gray'
        };
      }
    });

main.innerHTML =
      '<div class="fade-in">' +
        '<h1 class="text-2xl font-bold text-gray-800 mb-6 flex items-center gap-2"><i data-icon="share"></i> Social Media Accounts</h1>' +
        banner +
        '<div class="mb-6" id="socialConnectionStatus">' +
        Object.entries(socialStatus).map(function (entry) {
          var platform = entry[0];
          var status = entry[1];
          var name = status.name,
            profileUrl = status.profileUrl,
            color = status.color;
          return '<div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium" style="background:' + (color === 'green' ? '#d1fae5' : color === 'blue' ? '#bfdbfe' : '#f3f4f6') + ';color:' + (color === 'green' ? '#059669' : color === 'blue' ? '#1d4ed8' : '#6b7280') + '">' +
            '<span class="w-2 h-2 rounded-full" style="background:' + color + '"></span>' +
            '<span>' + name + '</span>' +
            profileUrl ? (' <button type="button" data-channel-url="' + profileUrl + '" onclick="copyChannelLink(this)" class="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-600 hover:border-brand-300 hover:text-brand-700" aria-label="Copy ' + name + ' channel link" title="Copy link"><i data-icon="link"></i><span class="pb-copy-label">Copy Link</span></button>') : '' +
          '</div>';
        }).join('') +
        '</div>' +
        '<p class="text-gray-500 mb-6" data-i18n>hujisha social media accounts zawe kugira ngo uposte mu buryo bw\'ikoranabuhanga. Facebook, Instagram na TikTok bikoresha OAuth; YouTube na WhatsApp bikoresha connection y\'into/URL.</p>' +
        '<div class="grid md:grid-cols-2 gap-4">' +
          platforms.map(function (pl) {
            var acc = accounts.find(function (a) { return a.platform === pl; });
            var connected = acc && acc.isConnected;
            var provider = providers[pl] || {};
            var configured = pl === 'whatsapp' || pl === 'youtube' ? true : provider.configured === true;
            var missing = Array.isArray(provider.missing) ? provider.missing.join(', ') : '';
            var action = connected
              ? '<button onclick="disconnectSocial(\'' + pl + '\')" class="btn-danger" style="padding:8px 20px">Disconnect</button>'
              : configured
                ? '<button onclick="connectSocial(\'' + pl + '\')" class="btn-primary" style="padding:8px 20px">Connect with ' + platformNames[pl] + '</button>'
                : '<button disabled class="btn-primary" style="padding:8px 20px;opacity:.5;cursor:not-allowed" title="Missing: ' + escHTML(missing) + '">Setup required</button>';
            var subtitle = connected
              ? 'Connected: ' + escHTML(acc.accountName || '')
              : configured
                ? (pl === 'youtube' ? 'Link your YouTube channel URL or @handle' : (pl === 'whatsapp' ? 'Link your WhatsApp number for share links' : 'Not connected'))
                : 'Server needs ' + escHTML(missing || 'OAuth credentials');
            var livePicture = pl === 'youtube' && liveStats.youtube ? liveStats.youtube.profilePic : null;
            var channelPicture = safeChannelImage((connected && acc.profilePic) || livePicture);
            var image = connected && channelPicture
              ? '<img src="' + escHTML(channelPicture) + '" alt="' + escHTML(acc.accountName || platformNames[pl]) + ' channel image" class="w-full h-full object-cover" onerror="this.style.display=\'none\'">'
              : platformLogoHTML(pl, 24);
            var channelUrl = connected && acc.profileUrl ? acc.profileUrl : '';
            var channelBlock = channelUrl
              ? '<div class="mt-3 flex items-center gap-2 flex-wrap" data-i18n-skip>' +
                  '<a href="' + escHTML(channelUrl) + '" target="_blank" rel="noopener noreferrer" class="text-xs font-semibold text-brand-600 hover:underline truncate" style="max-width:220px" title="' + escHTML(channelUrl) + '">' + escHTML(channelHandle(pl, channelUrl)) + '</a>' +
                  '<button type="button" data-channel-url="' + escHTML(channelUrl) + '" onclick="copyChannelLink(this)" class="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-600 hover:border-brand-300 hover:text-brand-700" aria-label="Copy ' + platformNames[pl] + ' channel link" title="Copy link"><i data-icon="link"></i><span class="pb-copy-label">Copy Link</span></button>' +
                '</div>'
              : '';
            var imageActions = connected
              ? '<div class="mt-3 flex gap-2 flex-wrap">' +
                  '<button type="button" onclick="chooseChannelImage(\'' + pl + '\')" class="text-[11px] font-bold text-brand-600 hover:text-brand-800">Upload image</button>' +
                  '<button type="button" onclick="assignChannelImageUrl(\'' + pl + '\')" class="text-[11px] font-bold text-slate-500 hover:text-slate-700">Use image URL</button>' +
                '</div>'
              : '';
            return '<div class="bg-white rounded-2xl p-5 shadow-sm">' +
              '<div class="flex items-start gap-4">' +
                '<div style="width:52px;height:52px;border-radius:14px;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;color:white;background:' + platformBg(pl) + '">' + image + '</div>' +
                '<div class="min-w-0 flex-1">' +
                  '<h3 class="font-bold text-gray-800">' + platformNames[pl] + '</h3>' +
                  '<p class="text-sm ' + (connected ? 'text-green-600' : 'text-gray-400') + '">' + subtitle + '</p>' +
                  channelBlock + imageActions +
                '</div>' +
              '</div>' +
              '<div class="mt-4">' + action + '</div>' +
            '</div>';
          }).join('') +
        '</div>' +
        '<input type="file" id="channelImageInput" accept="image/*" class="hidden" onchange="handleChannelImageUpload(this)">' +
        statsBlock +
      '</div>';

    window.IconLoader.apply(main);
  } catch (err) {
    main.innerHTML = errorHTML(err.message, 'renderSocial');
  }
}

var channelImageTarget = null;

function channelHandle(platform, url) {
  try {
    var parsed = new URL(url);
    if (platform === 'youtube') {
      var match = parsed.pathname.match(/^\/(@|channel\/|c\/|user\/)([^/]+)/);
      if (match) {
        var value = decodeURIComponent(match[2]);
        return match[1] === '@' ? '@' + value : value;
      }
    }
    return parsed.hostname.replace(/^www\./, '') + (parsed.pathname === '/' ? '' : parsed.pathname.slice(0, 48));
  } catch (error) {
    return String(url || '').slice(0, 80);
  }
}

function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
  return new Promise(function (resolve, reject) {
    var input = document.createElement('textarea');
    input.value = text;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (error) { ok = false; }
    document.body.removeChild(input);
    if (ok) resolve();
    else reject(new Error('Clipboard unavailable'));
  });
}

function copyChannelLink(button) {
  var url = button.getAttribute('data-channel-url');
  if (!url) return;
  var label = button.querySelector('.pb-copy-label');
  copyToClipboard(url).then(function () {
    if (label) label.textContent = 'Copied!';
    dashToast('Channel link copied.', 'ok');
    window.setTimeout(function () { if (label) label.textContent = 'Copy Link'; }, 2200);
  }).catch(function () {
    dashToast('Could not copy the link. Select and copy it manually.', 'err');
  });
}

function chooseChannelImage(platform) {
  channelImageTarget = platform;
  var input = document.getElementById('channelImageInput');
  if (input) input.click();
}

async function updateChannelImage(accountId, imageUrl) {
  var res = await fetch('/api/social/accounts/' + encodeURIComponent(accountId), {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ profilePic: imageUrl })
  });
  var data = await res.json().catch(function () { return {}; });
  if (!res.ok) throw new Error(data.error || 'Failed to save channel image');
  dashToast('Channel image saved.', 'ok');
  renderSocial();
}

async function handleChannelImageUpload(input) {
  var file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  var platform = channelImageTarget;
  var account = (window.__socialAccountsCache || []).find(function (a) { return a.platform === platform; });
  if (!account) { dashToast('Connect this channel before adding an image.', 'err'); return; }

  var form = new FormData();
  form.append('avatar', file);
  try {
    var res = await fetch('/api/upload/avatar', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + getToken() },
      body: form
    });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok || !data.url) throw new Error(data.error || 'Image upload failed');
    await updateChannelImage(account.id, data.url);
  } catch (err) {
    dashToast(friendlyError(err), 'err');
  }
}

async function assignChannelImageUrl(platform) {
  var account = (window.__socialAccountsCache || []).find(function (a) { return a.platform === platform; });
  if (!account) { dashToast('Connect this channel before adding an image.', 'err'); return; }
  var url = prompt('Shyiraho URL y\'ifoto ya channel (cyangwa usige ubusa kugira ngo usibe ifoto):', account.profilePic || '');
  if (url === null) return;
  try {
    await updateChannelImage(account.id, url.trim());
  } catch (err) {
    dashToast(friendlyError(err), 'err');
  }
}

function connectSocial(platform) {
  if (platform === 'whatsapp') return connectWhatsApp();
  if (platform === 'youtube') return connectYouTube();

  fetch('/api/social/oauth/' + platform + '/start', { headers: authHeaders() })
    .then(function (res) {
      return res.json().then(function (body) { return { ok: res.ok, body: body }; });
    })
    .then(function (out) {
      if (!out.ok || !out.body.url) {
        var message = out.body.error || 'OAuth is not available for this platform.';
        if (out.body.missing && out.body.missing.length) {
          message += ' Missing: ' + out.body.missing.join(', ');
        }
        throw new Error(message);
      }
      window.location.href = out.body.url;
    })
    .catch(function (err) { alert('Failed: ' + friendlyError(err)); });
}

function connectWhatsApp() {
  var phone = prompt('Shyiraho nimero ya WhatsApp (urugero: 0788123456):');
  if (!phone) return;
  var name = prompt('Izina ry\'ubucuruzi kuri WhatsApp:', 'WhatsApp') || 'WhatsApp';

  fetch('/api/social/connect', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ platform: 'whatsapp', accountId: phone, accountName: name })
  }).then(function (res) {
    return res.json().then(function (body) { return { ok: res.ok, body: body }; });
  }).then(function (out) {
    if (!out.ok || out.body.error) throw new Error(out.body.error || 'Failed');
    alert('WhatsApp connected!');
    renderSocial();
  }).catch(function (err) { alert('Failed: ' + friendlyError(err)); });
}

function connectYouTube() {
  var channelUrl = prompt('Shyiraho URL ya channel ya YouTube (urugero: https://www.youtube.com/@ubucuruzi):');
  if (!channelUrl) return;
  if (!/^https?:\/\//i.test(channelUrl)) channelUrl = 'https://www.youtube.com/' + channelUrl.replace(/^\/+/, '');
  var name = prompt('Izina rya channel kuri YouTube:', 'YouTube') || 'YouTube';
  var channelId = prompt('YouTube channel ID (optional, press OK to skip):', '') || ('channel-' + Date.now());

  fetch('/api/social/connect', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      platform: 'youtube',
      accountId: channelId,
      accountName: name,
      profileUrl: channelUrl
    })
  }).then(function (res) {
    return res.json().then(function (body) { return { ok: res.ok, body: body }; });
  }).then(function (out) {
    if (!out.ok || out.body.error) throw new Error(out.body.error || 'Failed');
    alert('YouTube connected!');
    renderSocial();
  }).catch(function (err) { alert('Failed: ' + friendlyError(err)); });
}

function disconnectSocial(platform) {
  if (!confirm('Ushaka kuburana na ' + platform + '?')) return;
  fetch('/api/social/disconnect', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ platform: platform })
  }).then(function (res) { return res.json(); }).then(function (data) {
    if (data.error) throw new Error(data.error);
    alert(platform + ' disconnected');
    renderSocial();
  }).catch(function (err) { alert('Failed: ' + friendlyError(err)); });
}

// ============================================
// 6. WALLET SECTION
// ============================================
async function renderWallet() {
  var main = document.getElementById('mainContent');
  main.innerHTML = loadingHTML('Kurura...');
  var savedPhone = (getUser() || {}).phone || '';

  try {
    var res = await fetch('/api/payments/wallet', { headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    var wallet = data.wallet || {};
    var transactions = data.transactions || [];
    var dailyRate = Number(wallet.dailyRate || 0);
    window.__dailyRate = dailyRate;
    var dailyMin = dailyRate > 0 ? dailyRate : 100;
    var dailyStep = dailyRate > 0 ? dailyRate : 100;
    var inFreeTrial = wallet.inFreeTrial;
    var trialRemainingDays = wallet.trialRemainingDays || 0;

    var subData = {};
    try {
      var subRes = await fetch('/api/subscriptions/me', { headers: authHeaders() });
      if (subRes.ok) subData = await subRes.json();
    } catch (e) { /* keep the wallet view usable */ }

    var plans = [];
    try {
      var planRes = await fetch('/api/subscriptions/plans');
      if (planRes.ok) {
        var planJson = await planRes.json();
        plans = planJson.plans || [];
      }
    } catch (e) { /* plans section will show a retry message */ }

    var currentPlan = subData.plan || { code: 'FREE', name: 'Free' };
    var currentPlanCode = String(currentPlan.code || 'FREE').toUpperCase();
    var isSubscribed = currentPlanCode !== 'FREE' && subData.subscription && subData.subscription.status === 'active';
    var planEndsAt = subData.subscription && subData.subscription.endsAt ? new Date(subData.subscription.endsAt) : null;
    var subRemaining = planEndsAt ? Math.max(0, Math.round((planEndsAt - new Date()) / (1000 * 60 * 60))) : 0;

    var user = getUser();
    var subStatus = 'none';
    if (isSubscribed) subStatus = 'active';
    else if (inFreeTrial) subStatus = 'trial';
    else if (user && user.subscriptionExpiry) subStatus = 'expired';

    var subBanner = subBannerHTML(subStatus);

    // Subscription status card
    var subCardHTML = '';
    if (isSubscribed) {
      var expiryDate = planEndsAt ? planEndsAt.toLocaleString('rw') : '';
      subCardHTML =
        '<div class="rounded-2xl p-6 shadow-sm mb-6" style="background:linear-gradient(135deg,#22c55e,#16a34a);color:white">' +
          '<div class="flex items-center justify-between">' +
            '<div>' +
              '<p class="text-sm opacity-90">Plan Yemewe</p>' +
              '<p class="text-xl font-bold mt-1">' + escHTML(currentPlan.name) + '</p>' +
              '<p class="text-sm opacity-80 mt-1">Iraho mu ' + subRemaining + ' amasaha (' + expiryDate + ')</p>' +
            '</div>' +
            '<div class="text-4xl opacity-50"><i data-icon="check"></i></div>' +
          '</div>' +
        '</div>';
    } else if (inFreeTrial) {
      subCardHTML =
        '<div class="rounded-2xl p-6 shadow-sm mb-6" style="background:linear-gradient(135deg,#22c55e,#16a34a);color:white">' +
          '<div class="flex items-center justify-between">' +
            '<div>' +
              '<p class="text-sm opacity-90">Free Trial Yemewe</p>' +
              '<p class="text-xl font-bold mt-1">Iminsi ' + trialRemainingDays + ' isigaye</p>' +
              '<p class="text-sm opacity-80 mt-1">Ukoresha byose ku buntu kugeza trial irangiye</p>' +
            '</div>' +
            '<div class="text-4xl opacity-50"><i data-icon="rocket"></i></div>' +
          '</div>' +
        '</div>';
    } else {
      subCardHTML =
        '<div class="rounded-2xl p-6 shadow-sm mb-6" style="background:linear-gradient(135deg,#0ea5e9,#0284c7);color:white">' +
          '<div class="flex items-center justify-between">' +
            '<div>' +
              '<p class="text-sm opacity-90">' + (subStatus === 'expired' ? 'Plan Yarangiye' : 'Uri kuri Free Plan') + '</p>' +
              '<p class="text-lg font-bold mt-1">' + escHTML(currentPlan.name) + ' - hindura plan kugira ngo ubone byinshi</p>' +
            '</div>' +
            '<button onclick="document.getElementById(\'subTiers\').scrollIntoView({behavior:\'smooth\'})" class="bg-white px-4 py-2 rounded-lg font-bold text-sm" style="color:#0284c7">Plans</button>' +
          '</div>' +
        '</div>';
    }

    var quotaRow = subData.quotas
      ? '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">' +
          ['aiRequests', 'products', 'scheduledPosts', 'socialAccounts'].map(function (key) {
            var q = subData.quotas[key] || {};
            var label = { aiRequests: 'AI / month', products: 'Products', scheduledPosts: 'Scheduled posts', socialAccounts: 'Social accounts' }[key];
            return '<div class="bg-white rounded-xl p-4 shadow-sm">' +
              '<p class="text-xs text-gray-400">' + label + '</p>' +
              '<p class="text-lg font-bold text-gray-800">' + fmtNum(q.used) + ' / ' + (q.limit == null ? '\u221E' : fmtNum(q.limit)) + '</p>' +
            '</div>';
          }).join('') +
        '</div>'
      : '';

    var planCards = plans.length === 0
      ? '<p class="text-sm text-gray-400">Could not load plans. Refresh the page to try again.</p>'
      : '<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">' +
          plans.map(function (plan) {
            var code = String(plan.code || '').toUpperCase();
            var active = code === currentPlanCode;
            var canBuy = Number(plan.priceRwf) > 0;
            var button = !canBuy
              ? '<span class="text-xs font-bold" style="color:#64748b">Default plan</span>'
              : '<button onclick="buyPlan(\'' + code + '\')" class="btn-primary w-full justify-center" style="padding:8px 10px">' + (active ? 'Renew' : 'Choose') + '</button>';
            return '<div class="rounded-xl p-4" style="border:2px solid ' + (active ? '#22c55e' : '#e2e8f0') + ';background:' + (active ? '#f0fdf4' : '#fff') + '">' +
              '<div class="flex items-center justify-between mb-1">' +
                '<p class="font-bold text-gray-800">' + escHTML(plan.name) + '</p>' +
                (active ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full" style="background:#dcfce7;color:#15803d">CURRENT</span>' : '') +
              '</div>' +
              '<p class="text-2xl font-extrabold text-blue-600">' + Number(plan.priceRwf || 0).toLocaleString() + '</p>' +
              '<p class="text-xs text-gray-400 mb-3">RWF / ' + (plan.intervalDays || 30) + ' days</p>' +
              '<ul class="text-xs text-gray-600 space-y-1 mb-3">' +
                (plan.features || []).slice(0, 6).map(function (f) { return '<li>&#8226; ' + escHTML(f) + '</li>'; }).join('') +
              '</ul>' +
              button +
            '</div>';
          }).join('') +
        '</div>';

    main.innerHTML =
      '<div class="fade-in">' +
        subBanner +
        '<h1 class="text-2xl font-bold text-gray-800 mb-6 flex items-center gap-2"><i data-icon="wallet"></i> Wallet</h1>' +

        // Balance card
        '<div class="rounded-2xl p-8 mb-6" style="background:linear-gradient(135deg,#16a34a,#15803d);color:white">' +
          '<p class="text-sm" style="color:#bbf7d0">Wallet Balance</p>' +
          '<p class="text-4xl font-extrabold mt-1">' + (wallet.balance || 0).toLocaleString() + ' RWF</p>' +
          '<p class="text-sm mt-2" style="color:#bbf7d0">No daily charges on the FREE plan. Paid plans are billed once per month.</p>' +
        '</div>' +

        // Subscription status + plan usage
        subCardHTML +
        quotaRow +

        // Top Up
        '<div class="bg-white rounded-2xl p-6 shadow-sm mb-6">' +
          '<h3 class="font-bold text-gray-800 mb-4 flex items-center gap-2"><i data-icon="card"></i> Top Up Wallet</h3>' +
          '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">' +
            '<button onclick="topUp(1000)" class="btn-secondary justify-center">1,000 RWF</button>' +
            '<button onclick="topUp(2000)" class="btn-secondary justify-center">2,000 RWF</button>' +
            '<button onclick="topUp(5000)" class="btn-secondary justify-center">5,000 RWF</button>' +
            '<button onclick="topUp(10000)" class="btn-secondary justify-center">10,000 RWF</button>' +
          '</div>' +
          '<div class="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-4">' +
            '<input type="tel" id="topUpPhone" class="input-field" inputmode="numeric" autocomplete="tel" maxlength="16" placeholder="078XXXXXXX" value="' + escHTML(savedPhone) + '">' +
            '<input type="number" id="customAmount" class="input-field" min="100" max="5000000" step="100" placeholder="Custom amount (100 - 5,000,000 RWF)">' +
            '<button onclick="topUp(parseInt(document.getElementById(\'customAmount\').value))" class="btn-primary flex items-center justify-center gap-2"><i data-icon="card"></i> Top Up</button>' +
          '</div>' +
          '<p class="text-[11px] text-gray-400 mb-4">Enter the MTN MoMo or Airtel Money number yourself. It must match the number saved on your account so Paypack can credit this wallet.</p>' +
          '<div class="rounded-xl p-4" style="background:#f8fafc;border:1px solid #e2e8f0">' +
            '<p class="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2"><i data-icon="phone"></i> How to pay with mobile money</p>' +
            '<ol class="text-xs text-gray-500 space-y-1" style="padding-left:18px;list-style:decimal">' +
              '<li>Enter your mobile money number and amount above, then tap Top Up. Paypack sends the request to that number.</li>' +
              '<li>Approve it on MTN MoMo or Airtel Money with your own PIN. Never share your PIN.</li>' +
              '<li>Wait a few seconds for the signed Paypack confirmation.</li>' +
              '<li>Your wallet balance updates automatically. Keep the SMS receipt as proof.</li>' +
            '</ol>' +
            '<p class="text-[11px] text-gray-400 mt-2">If the number is rejected, the Paypack account must either be verified or that number must be added under "Approved numbers" in the Paypack dashboard.</p>' +
          '</div>' +
        '</div>' +

        // Daily access
        '<div class="bg-white rounded-2xl p-6 shadow-sm mb-6">' +
          '<h3 class="font-bold text-gray-800 mb-2 flex items-center gap-2"><i data-icon="clock"></i> Daily Access</h3>' +
          '<p class="text-sm text-gray-500 mb-4">Current rate: <span class="font-bold text-gray-700">' + dailyRate.toLocaleString() + ' RWF/day</span>. Deposit any amount and we add the full days it covers.</p>' +
          '<div class="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">' +
            '<input type="tel" id="dailyPhone" class="input-field" inputmode="numeric" autocomplete="tel" maxlength="16" placeholder="078XXXXXXX" value="' + escHTML(savedPhone) + '">' +
            '<input type="number" id="dailyAmount" class="input-field" min="' + dailyMin + '" step="' + dailyStep + '" placeholder="Amount (min ' + dailyMin.toLocaleString() + ' RWF)" oninput="updateDailyPreview()">' +
            '<button onclick="buyDailyDays()" class="btn-primary flex items-center justify-center gap-2"><i data-icon="rocket"></i> Add Days</button>' +
          '</div>' +
          '<p id="dailyPreview" class="text-sm font-medium" style="color:#0284c7">Enter an amount to see how many days you get.</p>' +
          '<p class="text-[11px] text-gray-400 mt-2">A partial day is not charged: the remainder stays in your wallet. Days are added after Paypack confirms the payment.</p>' +
        '</div>' +

        // Subscription plans
        '<div class="bg-white rounded-2xl p-6 shadow-sm mb-6" id="subTiers">' +
          '<h3 class="font-bold text-gray-800 mb-4 flex items-center gap-2"><i data-icon="rocket"></i> Choose a Plan</h3>' +
          '<p class="text-sm text-gray-500 mb-4">Plans are billed monthly from your wallet. You can also top up first via Paypack.</p>' +
          planCards +
        '</div>' +

        // Transaction history
        '<div class="bg-white rounded-2xl p-6 shadow-sm">' +
          '<h3 class="font-bold text-gray-800 mb-4 flex items-center gap-2"><i data-icon="clock"></i> Amasezerano</h3>' +
          (transactions.length === 0
            ? '<p class="text-gray-400">Nta sezerano.</p>'
            : '<div class="space-y-3">' +
              transactions.map(function (t) {
                var status = String(t.status || 'completed').toLowerCase();
                var isPending = status === 'pending';
                var isFailed = status === 'failed';
                var isCredit = t.type === 'topup' || t.type === 'bonus' || t.type === 'referral_reward';
                var bgColor = isPending ? '#f1f5f9' : isCredit ? '#f0fdf4' : t.type === 'subscription' ? '#eff6ff' : '#fef2f2';
                var textColor = isPending ? '#64748b' : isCredit ? '#16a34a' : t.type === 'subscription' ? '#2563eb' : '#ef4444';
                var sign = isPending || isFailed ? '' : (isCredit ? '+' : '-');
                var badge = isPending
                  ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full" style="background:#fef3c7;color:#92400e">Pending</span>'
                  : isFailed
                    ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full" style="background:#fee2e2;color:#b91c1c">Failed</span>'
                    : '';
                return '<div class="flex items-center justify-between py-3" style="border-bottom:1px solid #f1f5f9">' +
                  '<div class="flex items-center gap-3">' +
                    '<div class="w-10 h-10 rounded-full flex items-center justify-center" style="background:' + bgColor + '">' +
                      '<i data-icon="' + (isCredit ? 'card' : t.type === 'subscription' ? 'rocket' : 'clock') + '" style="color:' + textColor + ';width:18px;height:18px"></i>' +
                    '</div>' +
                    '<div>' +
                      '<p class="text-sm font-medium text-gray-700">' + escHTML(t.description || '') + '</p>' +
                      '<p class="text-xs text-gray-400">' + new Date(t.createdAt).toLocaleString() + '</p>' +
                      (t.reference ? '<p class="text-[10px] text-gray-400">Ref: ' + escHTML(t.reference) + '</p>' : '') +
                    '</div>' +
                  '</div>' +
                  '<div class="flex flex-col items-end gap-1">' +
                    '<span class="font-bold" style="color:' + textColor + '">' +
                      sign + Number(t.amount || 0).toLocaleString() + ' RWF' +
                    '</span>' +
                    badge +
                  '</div>' +
                '</div>';
              }).join('') +
              '</div>'
          ) +
        '</div>' +
      '</div>';

    window.IconLoader.apply(main);
  } catch (err) {
    main.innerHTML = errorHTML(err.message);
  }
}

function showPaymentInstructions(data) {
  var steps = data.paymentInstructions || [];
  function safe(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  if (!steps.length) { alert(data.message || 'Payment request sent.'); return; }

  var overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.6);display:flex;align-items:center;justify-content:center;padding:20px';
  var box = document.createElement('div');
  box.style.cssText = 'background:#fff;border-radius:16px;max-width:460px;width:100%;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.25);color:#0f172a';
  box.innerHTML = '<h3 style="font-weight:800;font-size:18px;margin-bottom:6px">Payment request sent</h3>' +
    '<p style="font-size:13px;color:#64748b;margin-bottom:10px">' + safe(data.message || 'Approve the request on your phone.') + '</p>' +
    (data.reference
      ? '<p style="font-size:12px;color:#0369a1;margin-bottom:12px">Reference: <strong>' + safe(data.reference) + '</strong>. This payment shows as pending until Paypack confirms it.</p>'
      : '') +
    '<ol style="font-size:13px;line-height:1.6;padding-left:18px">' +
      steps.map(function (step) { return '<li style="margin-bottom:8px">' + safe(step) + '</li>'; }).join('') +
    '</ol>' +
    '<div style="display:flex;gap:10px;margin-top:18px">' +
      '<button type="button" class="btn-primary" data-action="check" style="flex:1;justify-content:center">Check status</button>' +
      '<button type="button" class="btn-secondary" data-action="close" style="flex:1;justify-content:center">Got it</button>' +
    '</div>';
  function close() { overlay.remove(); }
  box.querySelector('[data-action="close"]').addEventListener('click', close);
  box.querySelector('[data-action="check"]').addEventListener('click', function () {
    close();
    renderWallet();
  });
  overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
  overlay.appendChild(box);
  document.body.appendChild(overlay);
}

function normalizeRwPhoneInput(value) {
  var digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('250')) digits = digits.slice(3);
  if (digits.length === 9 && !digits.startsWith('0')) digits = '0' + digits;
  return digits;
}

async function topUp(amount) {
  if (!amount || !Number.isFinite(Number(amount)) || Number(amount) < 100 || Number(amount) > 5000000) {
    alert('Amount must be between 100 and 5,000,000 RWF.');
    return;
  }

  var phoneInput = document.getElementById('topUpPhone');
  var phone = normalizeRwPhoneInput(phoneInput ? phoneInput.value : '');
  if (!/^0(78|79|72|73)\d{7}$/.test(phone)) {
    alert('Enter a valid Rwandan phone number (078, 079, 072 or 073, 10 digits).');
    if (phoneInput) phoneInput.focus();
    return;
  }
  if (!confirm('Send a Paypack payment request of ' + amount.toLocaleString() + ' RWF to ' + phone + '?')) return;

  try {
    var res = await fetch('/api/payments/topup', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ amount: amount, phone: phone, provider: 'paypack' })
    });
    var data = await res.json();
    if (!res.ok) {
      var error = new Error(data.error || 'Failed');
      error.code = data.code;
      throw error;
    }
    showPaymentInstructions(data);
    renderWallet();
  } catch (err) {
    if (err.code === 'PAYPACK_NUMBER_NOT_APPROVED') {
      alert(err.message + '\n\nAsk the platform admin to add your number under "Approved numbers" in the Paypack dashboard (or verify the Paypack account), then try again.');
    } else {
      alert(friendlyError(err));
    }
  }
}

function updateDailyPreview() {
  var input = document.getElementById('dailyAmount');
  var el = document.getElementById('dailyPreview');
  if (!input || !el) return;
  var rate = Number(window.__dailyRate || 0);
  var amount = Number(input.value || 0);
  if (!rate || !Number.isFinite(amount) || amount <= 0) {
    el.textContent = 'Enter an amount to see how many days you get.';
    el.style.color = '#0284c7';
    return;
  }
  var days = Math.floor(amount / rate);
  if (days < 1) {
    el.textContent = 'Minimum ' + rate.toLocaleString() + ' RWF for 1 day.';
    el.style.color = '#dc2626';
    return;
  }
  var charge = days * rate;
  var remainder = amount - charge;
  el.textContent = days + ' day(s) for ' + charge.toLocaleString() + ' RWF' +
    (remainder > 0 ? ' - ' + remainder.toLocaleString() + ' RWF stays in your wallet.' : '.');
  el.style.color = '#16a34a';
}

async function buyDailyDays() {
  var rate = Number(window.__dailyRate || 0);
  var amountInput = document.getElementById('dailyAmount');
  var phoneInput = document.getElementById('dailyPhone');
  var amount = parseInt(amountInput ? amountInput.value : 0, 10);
  if (!rate || !amount || amount < rate) {
    alert('Enter at least ' + Math.max(rate, 100).toLocaleString() + ' RWF.');
    return;
  }

  var phone = normalizeRwPhoneInput(phoneInput ? phoneInput.value : '');
  if (!/^0(78|79|72|73)\d{7}$/.test(phone)) {
    alert('Enter a valid Rwandan phone number (078, 079, 072 or 073, 10 digits).');
    if (phoneInput) phoneInput.focus();
    return;
  }
  if (amount > 5000000) { alert('Amount must be at most 5,000,000 RWF.'); return; }

  var days = Math.floor(amount / rate);
  if (!confirm('Send a Paypack payment request of ' + amount.toLocaleString() + ' RWF to ' + phone + '? This adds ' + days + ' day(s) of access at ' + rate.toLocaleString() + ' RWF/day.')) return;

  try {
    var res = await fetch('/api/payments/topup', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ amount: amount, phone: phone, purpose: 'daily', provider: 'paypack' })
    });
    var data = await res.json();
    if (!res.ok) {
      var error = new Error(data.error || 'Failed');
      error.code = data.code;
      throw error;
    }
    showPaymentInstructions(data);
    renderWallet();
  } catch (err) {
    if (err.code === 'PAYPACK_NUMBER_NOT_APPROVED') {
      alert(err.message + '\n\nAsk the platform admin to add your number under "Approved numbers" in the Paypack dashboard (or verify the Paypack account), then try again.');
    } else {
      alert(friendlyError(err));
    }
  }
}

async function buyPlan(planCode) {
  if (!confirm('Activate the ' + planCode + ' plan using your wallet balance?')) return;

  try {
    var res = await fetch('/api/subscriptions/subscribe', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ planCode: planCode })
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    alert(data.message || 'Plan activated!');
    var user = getUser();
    if (user && data.subscription) {
      user.subscriptionTier = String(planCode).toLowerCase();
      user.subscriptionExpiry = data.subscription.endsAt;
      localStorage.setItem('user', JSON.stringify(user));
    }
    renderWallet();
  } catch (err) {
    alert(friendlyError(err));
  }
}

// ============================================
// 7. REFERRALS SECTION
// ============================================
function copyReferralLink() {
  var el = document.getElementById('referralLink');
  if (!el) return;
  var text = (el.textContent || '').trim();
  if (!text || text === '-') return;

  function feedback(ok) {
    var btn = el.parentNode ? el.parentNode.querySelector('button') : null;
    el.classList.add('ring-2', 'ring-green-400');
    setTimeout(function () { el.classList.remove('ring-2', 'ring-green-400'); }, 900);
    if (btn) {
      var prev = btn.getAttribute('data-label') || btn.textContent;
      btn.setAttribute('data-label', prev);
      btn.textContent = ok ? 'Copied!' : 'Copy failed';
      setTimeout(function () { btn.textContent = prev; }, 1500);
    }
  }

  function fallback() {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      feedback(ok);
    } catch (e) {
      feedback(false);
    }
  }

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () { feedback(true); }, fallback);
  } else {
    fallback();
  }
}

async function renderReferrals() {
  var main = document.getElementById('mainContent');
  if (!main) return;
  main.innerHTML = loadingHTML('Kurura referral...');

  try {
    var res = await fetch('/api/referrals/me', { headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    var ref = data.referral || {};
    var stats = ref.stats || {};
    var link = ref.link || '';
    var list = ref.referrals || [];

    function statCard(label, value, color) {
      return '<div class="bg-white rounded-xl p-4 shadow-sm">' +
        '<p class="text-xs text-gray-400 uppercase tracking-wide font-bold">' + label + '</p>' +
        '<p class="text-2xl font-extrabold mt-1" style="color:' + color + '">' + value + '</p>' +
      '</div>';
    }

    var rows = list.length
      ? list.map(function (r) {
          var status = String(r.status || 'pending');
          var badge = status === 'rewarded'
            ? 'bg-green-100 text-green-700'
            : (status === 'qualified' ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-700');
          return '<tr class="border-b border-gray-100 last:border-0">' +
            '<td class="py-3 pr-4 font-medium text-gray-700">' + escHTML((r.merchant && r.merchant.businessName) || '-') + '</td>' +
            '<td class="py-3 pr-4"><span class="px-2 py-0.5 rounded-full text-xs font-bold ' + badge + '">' + escHTML(status) + '</span></td>' +
            '<td class="py-3 pr-4 text-gray-700">' + Number(r.rewardAmount || 0).toLocaleString() + ' RWF</td>' +
            '<td class="py-3 text-gray-500">' + (r.createdAt ? new Date(r.createdAt).toLocaleString('rw') : '-') + '</td>' +
          '</tr>';
        }).join('')
      : '<tr><td colspan="4" class="py-10 text-center text-gray-400">Nta referral urabona. Saba abandi bacuruzi bakoreshe code yawe.</td></tr>';

    main.innerHTML =
      '<div class="fade-in max-w-4xl">' +
        '<div class="mb-6">' +
          '<h1 class="text-2xl font-extrabold text-gray-800">Referrals</h1>' +
          '<p class="text-gray-500 text-sm mt-1">Saba abandi bacuruzi. Ubona ikiguzi iyo bandikishije bakishyura plan.</p>' +
        '</div>' +
        '<div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">' +
          statCard('Bose', fmtNum(stats.total || 0), '#334155') +
          statCard('Pending', fmtNum(stats.pending || 0), '#d97706') +
          statCard('Qualified', fmtNum(stats.qualified || 0), '#2563eb') +
          statCard('Earned', Number(stats.earned || 0).toLocaleString() + ' RWF', '#16a34a') +
        '</div>' +
        '<div class="bg-white rounded-2xl p-6 shadow-sm mb-6">' +
          '<p class="text-xs uppercase tracking-wide text-gray-400 font-bold mb-2">Share link</p>' +
          '<div class="flex flex-col sm:flex-row gap-2">' +
            '<div id="referralLink" class="flex-1 px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 text-sm text-gray-700 break-all transition">' + escHTML(link || '-') + '</div>' +
            (link ? '<button type="button" onclick="copyReferralLink()" class="px-5 py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold transition">Copy</button>' : '') +
          '</div>' +
          '<p class="text-xs text-gray-400 mt-2">Code: <span class="font-bold text-gray-600">' + escHTML(ref.code || '-') + '</span></p>' +
          (link ? '' : '<p class="text-xs text-amber-600 mt-2">Referral code ntiraboneka kuri konti yawe.</p>') +
        '</div>' +
        '<div class="bg-white rounded-2xl p-6 shadow-sm">' +
          '<h2 class="text-lg font-bold text-gray-800 mb-4">Referral history</h2>' +
          '<div class="overflow-x-auto">' +
            '<table class="w-full text-sm text-left">' +
              '<thead><tr class="text-xs uppercase text-gray-400 border-b border-gray-100">' +
                '<th class="py-2 pr-4 font-bold">Merchant</th>' +
                '<th class="py-2 pr-4 font-bold">Status</th>' +
                '<th class="py-2 pr-4 font-bold">Reward</th>' +
                '<th class="py-2 font-bold">Joined</th>' +
              '</tr></thead>' +
              '<tbody>' + rows + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>' +
      '</div>';

    if (window.IconLoader) window.IconLoader.apply(main);
  } catch (err) {
    main.innerHTML = errorHTML(friendlyError(err), 'renderReferrals');
  }
}

// ============================================
// 8. PRODUCTS SECTION
// ============================================
async function renderProducts() {
  var main = document.getElementById('mainContent');
  main.innerHTML = loadingHTML('Kurura ibicuruzwa...');

  editingProductId = null;

  try {
    var results = await Promise.all([
      fetch('/api/products', { headers: authHeaders() }),
      fetch('/api/social/accounts', { headers: authHeaders() }).catch(function () { return null; })
    ]);
    var res = results[0];
    var socialRes = results[1];
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    var products = data.products || [];
    window.__productsCache = products;
    window.__productConnectedChannels = [];
    if (socialRes && socialRes.ok) {
      try {
        var socialData = await socialRes.json();
        window.__productConnectedChannels = (socialData.accounts || [])
          .filter(function (a) { return a.isConnected; })
          .map(function (a) { return a.platform; });
      } catch (e) { window.__productConnectedChannels = []; }
    }

    main.innerHTML =
      '<div class="fade-in">' +
        '<div class="flex items-center justify-between mb-6">' +
          '<div>' +
            '<h1 class="text-2xl font-bold text-gray-800 flex items-center gap-2">Ibicuruzwa byawe <i data-icon="shopping"></i></h1>' +
            '<p class="text-gray-500 text-sm">Ibyo bishobora kuboneka kuri Marketplace</p>' +
          '</div>' +
          '<button onclick="showProductForm()" class="btn-primary flex items-center gap-2"><i data-icon="plus"></i> Ongeraho</button>' +
        '</div>' +

        // Product form (hidden by default)
        '<div id="productForm" class="hidden bg-white rounded-2xl shadow-sm p-6 mb-6">' +
          '<h3 class="font-bold text-gray-800 mb-4" id="productFormTitle">Igicuruzwa gishya</h3>' +
          '<div class="grid grid-cols-2 gap-4">' +
            '<div><label class="block text-sm font-semibold text-gray-700 mb-1">Izina *</label><input id="pName" class="input-field" placeholder="e.g. Fresh Maize"></div>' +
            '<div><label class="block text-sm font-semibold text-gray-700 mb-1">Igiciro (RWF)</label><input id="pPrice" type="number" min="0" class="input-field" placeholder="e.g. 5000"></div>' +
            '<div><label class="block text-sm font-semibold text-gray-700 mb-1">Category</label><input id="pCategory" class="input-field" placeholder="e.g. fashion, groceries"></div>' +
            '<div><label class="block text-sm font-semibold text-gray-700 mb-1">Ifoto URL</label><input id="pImage" class="input-field" placeholder="https://... photo link"></div>' +
            '<div><label class="block text-sm font-semibold text-gray-700 mb-1">Video URL</label><input id="pVideo" class="input-field" placeholder="https://... video link"></div>' +
            '<div class="col-span-2">' +
              '<label class="block text-sm font-semibold text-gray-700 mb-1">Amafoto (photos)</label>' +
              '<input id="pPhotos" type="file" accept="image/*" multiple onchange="handleProductPhotos(this)" class="input-field">' +
              '<p class="text-xs text-gray-400 mt-1">Byohereza amafoto menshi (max 8). Ifoto ya mbere iba ifoto y' + "'" + 'igikuruzwa.</p>' +
              '<div id="pPhotosPreview" class="flex gap-2 flex-wrap mt-2"></div>' +
            '</div>' +
            '<div class="col-span-2">' +
              '<label class="block text-sm font-semibold text-gray-700 mb-1">Video</label>' +
              '<input id="pVideoFile" type="file" accept="video/*" onchange="handleProductVideo(this)" class="input-field">' +
              '<p class="text-xs text-gray-400 mt-1">Video igufi ifite igicuruzwa (max 50MB).</p>' +
              '<div id="pVideoPreview" class="mt-2"></div>' +
            '</div>' +
            '<div class="col-span-2"><label class="block text-sm font-semibold text-gray-700 mb-1">Ibisobanuro</label><textarea id="pDesc" class="input-field" rows="2" placeholder="Ibisobanuro bigufi"></textarea></div>' +
            '<div class="col-span-2">' +
              '<label class="block text-sm font-semibold text-gray-700 mb-2">Post to connected channels</label>' +
              '<div id="pChannels" class="flex flex-wrap gap-2">' +
                ['facebook', 'instagram', 'tiktok', 'youtube', 'whatsapp'].map(function (channel) {
                  var connected = (window.__productConnectedChannels || []).indexOf(channel) !== -1;
                  return '<button type="button" data-channel="' + channel + '" onclick="toggleProductChannel(this)" ' +
                    'title="' + (connected ? 'Connected and ready' : 'Not connected â€” connect in Social Media first') + '" ' +
                    'class="p-channel-chip px-3 py-1.5 rounded-lg text-xs font-bold border" style="' + (connected ? '' : 'opacity:.45;') + '">' +
                    channelNames[channel] +
                  '</button>';
                }).join('') +
              '</div>' +
              '<p class="text-xs text-gray-400 mt-1">Unconnected channels are skipped with a clear status. TikTok and YouTube need a direct video file.</p>' +
            '</div>' +
          '</div>' +
          '<div class="flex gap-3 mt-4">' +
            '<button onclick="saveProduct()" class="btn-primary flex items-center gap-2"><i data-icon="save"></i> Bika</button>' +
            '<button onclick="cancelProductForm()" class="btn-secondary">Cancel</button>' +
          '</div>' +
        '</div>' +

        // Products list
        '<div id="productsList">' +
          (products.length === 0
            ? '<div class="text-center py-12">' +
                '<div class="text-4xl mb-3 text-gray-300 flex justify-center"><i data-icon="shopping"></i></div>' +
                '<p class="text-gray-500 mb-4">Nta gicuruzwa ukirimo.</p>' +
              '</div>'
            : '<div class="space-y-3">' +
              products.map(function (p) {
                var pPhotos = [];
                if (p.imageUrl) pPhotos.push(p.imageUrl);
                var pExtra = p.images;
                if (typeof pExtra === 'string') {
                  try { pExtra = JSON.parse(pExtra); } catch (e) { pExtra = []; }
                }
                if (Array.isArray(pExtra)) {
                  pExtra.forEach(function (u) { if (u && pPhotos.indexOf(u) === -1) pPhotos.push(u); });
                }
                var mediaBadges =
                  (pPhotos.length > 1
                    ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">' + pPhotos.length + ' amafoto</span>'
                    : '') +
                  (p.videoUrl
                    ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-600 text-[11px] font-semibold">Video</span>'
                    : '');
                return '<div class="bg-white rounded-2xl shadow-sm p-4 flex items-center gap-4">' +
                  (p.imageUrl
                    ? '<img src="' + escHTML(p.imageUrl) + '" class="w-16 h-16 rounded-lg object-cover" style="flex-shrink:0" onerror="this.style.display=\'none\'">'
                    : (p.videoUrl
                      ? '<div class="w-16 h-16 rounded-lg flex items-center justify-center bg-red-50" style="flex-shrink:0;color:#dc2626"><i data-icon="video"></i></div>'
                      : '<div class="w-16 h-16 rounded-lg flex items-center justify-center" style="flex-shrink:0;background:#eff6ff;color:#3b82f6"><i data-icon="box"></i></div>')) +
                  '<div class="flex-1 min-w-0">' +
                    '<p class="font-bold text-gray-800 truncate">' + escHTML(p.name) + '</p>' +
                    '<p class="text-sm text-gray-500">' +
                      (p.price != null ? Number(p.price).toLocaleString() + ' RWF' : 'Uguhana igiciro') +
                      ' &bull; ' + escHTML(p.category || 'general') +
                    '</p>' +
                    '<div class="flex items-center gap-2 mt-1 flex-wrap">' +
                      '<span class="inline-block px-2 py-0.5 rounded-full text-xs font-semibold ' + (p.isAvailable ? 'tag-posted' : 'tag-failed') + '">' +
                        (p.isAvailable ? 'Kiboneka' : 'Paused') +
                      '</span>' +
                      mediaBadges +
                    '</div>' +
                  '</div>' +
                  '<div class="flex gap-2 items-center">' +
                    '<button onclick="toggleProductAvailability(\'' + p.id + '\')" class="' + (p.isAvailable ? 'text-amber-500 hover:text-amber-700' : 'text-green-600 hover:text-green-800') + '" style="padding:6px" title="' + (p.isAvailable ? 'Guha pause' : 'Gusubiza ku isoko') + '">' +
                      '<i data-icon="' + (p.isAvailable ? 'pause' : 'play') + '"></i>' +
                    '</button>' +
                    '<button onclick="editProduct(\'' + p.id + '\')" class="text-brand-500 hover:text-brand-700" style="padding:6px" title="Edit"><i data-icon="pencil"></i></button>' +
                    '<button onclick="deleteProduct(\'' + p.id + '\')" class="text-red-500 hover:text-red-700" style="padding:6px" title="Delete"><i data-icon="trash"></i></button>' +
                  '</div>' +
                '</div>';
              }).join('') +
              '</div>'
          ) +
        '</div>' +
      '</div>';

    window.IconLoader.apply(main);
  } catch (err) {
    main.innerHTML = errorHTML(err.message);
  }
}

// ============================================
// PRODUCT MEDIA UPLOADS (photos + video)
// Sellers attach real photos and a short video to the
// items clients browse in the marketplace.
// ============================================
var productPhotoUrls = [];
var productVideoUrl = '';
var MAX_PRODUCT_PHOTOS = 8;
var productChannels = [];
var channelNames = {
  facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok',
  youtube: 'YouTube', whatsapp: 'WhatsApp'
};

function renderProductChannelChips() {
  document.querySelectorAll('#pChannels [data-channel]').forEach(function (button) {
    var channel = button.getAttribute('data-channel');
    var active = productChannels.indexOf(channel) !== -1;
    var connected = (window.__productConnectedChannels || []).indexOf(channel) !== -1;
    button.style.background = active ? '#4f46e5' : '#fff';
    button.style.color = active ? '#fff' : '#475569';
    button.style.borderColor = active ? '#4f46e5' : '#e2e8f0';
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.style.opacity = (!active && !connected) ? '.45' : '1';
  });
}

function toggleProductChannel(button) {
  var channel = button.getAttribute('data-channel');
  if (!channel) return;
  var index = productChannels.indexOf(channel);
  if (index === -1) productChannels.push(channel);
  else productChannels.splice(index, 1);
  renderProductChannelChips();
}

function showProductPublishSummary(publish) {
  if (!publish || !publish.attempted) return;
  var parts = [];
  var labels = function (list) { return list.map(function (c) { return channelNames[c] || c; }).join(', '); };
  if (publish.published && publish.published.length) parts.push('Published to ' + labels(publish.published));
  if (publish.shared && publish.shared.length) parts.push('Share link ready for ' + labels(publish.shared));
  if (publish.simulated && publish.simulated.length) parts.push('Prepared (not published) on ' + labels(publish.simulated));
  if (publish.skipped && publish.skipped.length) parts.push('Skipped ' + labels(publish.skipped) + ' (not connected)');
  if (publish.failed && publish.failed.length) {
    var failed = publish.failed.map(function (c) {
      var result = publish.results && publish.results[c];
      return (channelNames[c] || c) + (result && result.error ? ': ' + result.error : '');
    });
    parts.push('Failed: ' + failed.join(' | '));
  }
  var hasProblem = (publish.failed && publish.failed.length) || (publish.skipped && publish.skipped.length);
  dashToast(parts.join(' Â· ') || 'Publishing finished.', hasProblem ? 'err' : 'ok');
}

function resetProductMedia() {
  productPhotoUrls = [];
  productVideoUrl = '';
}

function renderProductMediaPreviews() {
  var photoBox = document.getElementById('pPhotosPreview');
  if (photoBox) {
    photoBox.innerHTML = productPhotoUrls.map(function (url, index) {
      var isCover = index === 0;
      return '<div class="relative">' +
        '<img src="' + escHTML(url) + '" alt="" class="w-16 h-16 rounded-lg object-cover border ' + (isCover ? 'border-brand-500' : 'border-gray-200') + '">' +
        (isCover ? '<span class="absolute -top-2 left-0 px-1.5 py-0.5 bg-brand-500 text-white text-[9px] font-bold rounded">Cover</span>' : '') +
        '<button type="button" onclick="removeProductPhoto(' + index + ')" title="Gusiba" class="absolute -top-2 -right-1 w-5 h-5 rounded-full bg-red-500 text-white text-xs leading-none">&times;</button>' +
        '</div>';
    }).join('');
  }

  var videoBox = document.getElementById('pVideoPreview');
  if (videoBox) {
    videoBox.innerHTML = productVideoUrl
      ? '<div class="flex items-center gap-2 flex-wrap">' +
          '<video src="' + escHTML(productVideoUrl) + '" class="w-40 h-24 rounded-lg object-cover bg-black" controls preload="metadata"></video>' +
          '<button type="button" onclick="removeProductVideo()" class="px-3 py-2 bg-red-50 text-red-600 text-xs font-bold rounded-lg">Gusiba video</button>' +
        '</div>'
      : '';
  }
}

function removeProductPhoto(index) {
  productPhotoUrls.splice(index, 1);
  renderProductMediaPreviews();
}

function removeProductVideo() {
  productVideoUrl = '';
  renderProductMediaPreviews();
}

async function uploadProductFile(file) {
  var formData = new FormData();
  formData.append('file', file);
  var res = await fetch('/api/media/upload', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + getToken() },
    body: formData
  });
  var data = await res.json().catch(function () { return {}; });
  if (!res.ok || !data.media || !data.media.url) {
    throw new Error(data.error || 'Gupakira ntibyakunze');
  }
  return data.media.url;
}

async function handleProductPhotos(input) {
  var files = Array.prototype.slice.call(input.files || []);
  input.value = '';
  if (!files.length) return;

  var room = MAX_PRODUCT_PHOTOS - productPhotoUrls.length;
  if (room <= 0) {
    alert('Ushobora kohereza amafoto ' + MAX_PRODUCT_PHOTOS + ' gusa.');
    return;
  }

  var selected = files.slice(0, room);
  var box = document.getElementById('pPhotosPreview');
  for (var i = 0; i < selected.length; i++) {
    if (box) box.innerHTML = '<span class="text-xs text-gray-500">Gupakira amafoto ' + (i + 1) + '/' + selected.length + '...</span>';
    try {
      productPhotoUrls.push(await uploadProductFile(selected[i]));
    } catch (err) {
      alert(friendlyError(err));
      break;
    }
  }
  renderProductMediaPreviews();
}

async function handleProductVideo(input) {
  var file = input.files && input.files[0];
  input.value = '';
  if (!file) return;

  var box = document.getElementById('pVideoPreview');
  if (box) box.innerHTML = '<span class="text-xs text-gray-500">Gupakira video...</span>';
  try {
    productVideoUrl = await uploadProductFile(file);
  } catch (err) {
    alert(friendlyError(err));
  }
  renderProductMediaPreviews();
}

function showProductForm(productId) {
  document.getElementById('productForm').classList.remove('hidden');
  document.getElementById('productFormTitle').textContent = productId ? 'Hindura Igicuruzwa' : 'Igicuruzwa gishya';
  editingProductId = productId || null;
  if (!productId) {
    productChannels = (window.__productConnectedChannels || []).slice();
    resetProductMedia();
    renderProductMediaPreviews();
  }
  renderProductChannelChips();
}

function cancelProductForm() {
  document.getElementById('productForm').classList.add('hidden');
  editingProductId = null;
  document.getElementById('pName').value = '';
  document.getElementById('pPrice').value = '';
  document.getElementById('pCategory').value = '';
  document.getElementById('pImage').value = '';
  document.getElementById('pVideo').value = '';
  document.getElementById('pDesc').value = '';
  document.getElementById('productFormTitle').textContent = 'Igicuruzwa gishya';
  productChannels = [];
  resetProductMedia();
  renderProductMediaPreviews();
}

async function editProduct(id) {
  try {
    var res = await fetch('/api/products', { headers: authHeaders() });
    var data = await res.json();
    var product = (data.products || []).find(function (p) { return p.id === id; });
    if (!product) { alert('Product not found'); return; }

    showProductForm(id);
    document.getElementById('pName').value = product.name || '';
    document.getElementById('pPrice').value = product.price || '';
    document.getElementById('pCategory').value = product.category || '';
    document.getElementById('pImage').value = product.imageUrl || '';
    document.getElementById('pVideo').value = product.videoUrl || '';
    document.getElementById('pDesc').value = product.description || '';

    // Restore the gallery: cover photo first, then the extra photos.
    var photos = [];
    if (product.imageUrl) photos.push(product.imageUrl);
    var extra = product.images;
    if (typeof extra === 'string') {
      try { extra = JSON.parse(extra); } catch (e) { extra = []; }
    }
    if (Array.isArray(extra)) {
      extra.forEach(function (url) {
        if (url && photos.indexOf(url) === -1) photos.push(url);
      });
    }
    productPhotoUrls = photos.slice(0, MAX_PRODUCT_PHOTOS);
    productVideoUrl = product.videoUrl || '';
    productChannels = [];
    renderProductMediaPreviews();
    renderProductChannelChips();

    // Scroll to form
    document.getElementById('productForm').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    alert(friendlyError(err));
  }
}

async function saveProduct() {
  var name = document.getElementById('pName').value.trim();
  if (!name) { alert('Shyiraho izina ry\'igicuruzwa'); return; }

  // Uploaded photos win over a pasted cover URL; the first photo is the cover.
  var uploadedPhotos = productPhotoUrls.slice(0, MAX_PRODUCT_PHOTOS);
  var coverFromUpload = uploadedPhotos[0] || '';
  var coverUrl = document.getElementById('pImage').value.trim();
  var extraPhotos = uploadedPhotos.slice(1);

  var videoUrl = productVideoUrl || (document.getElementById('pVideo').value.trim() || null);
  var cover = coverFromUpload || coverUrl || null;

  var body = {
    name: name,
    category: document.getElementById('pCategory').value.trim(),
    price: document.getElementById('pPrice').value ? Number(document.getElementById('pPrice').value) : null,
    imageUrl: cover,
    videoUrl: videoUrl,
    images: extraPhotos,
    description: document.getElementById('pDesc').value.trim(),
    platforms: editingProductId ? undefined : productChannels.slice()
  };

  try {
    var res;
    if (editingProductId) {
      res = await fetch('/api/products/' + editingProductId, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(body)
      });
    } else {
      res = await fetch('/api/products', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(body)
      });
    }
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    dashToast(editingProductId ? 'Igicuruzwa cyahinduwe!' : 'Igicuruzwa cyongewe!', 'ok');
    if (data.publish) showProductPublishSummary(data.publish);
    cancelProductForm();
    renderProducts();
  } catch (err) {
    alert(friendlyError(err));
  }
}

async function deleteProduct(id) {
  if (!confirm('Ushaka kuyisiba igicuruzwa?')) return;
  try {
    var res = await fetch('/api/products/' + id, { method: 'DELETE', headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    renderProducts();
  } catch (err) {
    alert(friendlyError(err));
  }
}

// Toggle product availability (pause / resume on the marketplace)
async function toggleProductAvailability(id) {
  var products = window.__productsCache || [];
  var product = products.find(function (p) { return p.id === id; });
  var next = product ? !product.isAvailable : true;
  try {
    var res = await fetch('/api/products/' + id, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ isAvailable: next })
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    renderProducts();
  } catch (err) {
    alert(friendlyError(err));
  }
}

// ============================================
// ORDERS SECTION (seller: orders received from clients)
// ============================================
var ordersStatusFilter = '';
var ordersSearchTerm = '';

async function renderOrders() {
  var main = document.getElementById('mainContent');
  main.innerHTML = loadingHTML('Kurura amasabe...');

  try {
    var params = new URLSearchParams();
    if (ordersStatusFilter) params.set('status', ordersStatusFilter);
    if (ordersSearchTerm) params.set('search', ordersSearchTerm);
    var qs = params.toString() ? '?' + params.toString() : '';
    var res = await fetch('/api/orders/seller' + qs, { headers: authHeaders() });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    var orders = data.orders || [];

    var statusLabel = { pending: 'Uritegereje', accepted: 'Yemewe', rejected: 'Yanzwe', cancelled: 'Yahitswe' };
    var statusClass = { pending: 'tag-pending', accepted: 'tag-posted', rejected: 'tag-failed', cancelled: 'tag-failed' };

    main.innerHTML =
      '<div class="fade-in">' +
        '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">' +
          '<div>' +
            '<h1 class="text-2xl font-bold text-gray-800 flex items-center gap-2">Amasabe y\'amacuruzwa <i data-icon="cart"></i></h1>' +
            '<p class="text-gray-500 text-sm">Abakiriya basaba kugura ibicuruzwa byawe</p>' +
          '</div>' +
          '<div class="flex gap-2">' +
            '<select id="ordersStatusSelect" onchange="filterOrdersTab()" class="input-field" style="padding:8px 10px">' +
              '<option value="">Status yose</option>' +
              '<option value="pending"' + (ordersStatusFilter === 'pending' ? ' selected' : '') + '>Uritegereje</option>' +
              '<option value="accepted"' + (ordersStatusFilter === 'accepted' ? ' selected' : '') + '>Yemewe</option>' +
              '<option value="rejected"' + (ordersStatusFilter === 'rejected' ? ' selected' : '') + '>Yanzwe</option>' +
            '</select>' +
            '<input type="text" id="ordersSearchInput" oninput="filterOrdersTab()" placeholder="Shakisha..." class="input-field" style="padding:8px 10px;max-width:160px" value="' + escHTML(ordersSearchTerm) + '">' +
          '</div>' +
        '</div>' +

        (orders.length === 0
          ? '<div class="text-center py-14 bg-white rounded-2xl shadow-sm">' +
              '<div class="text-4xl mb-3 text-gray-300 flex justify-center"><i data-icon="cart"></i></div>' +
              '<p class="text-gray-500">Nta masabe ukirimo.</p>' +
            '</div>'
          : '<div class="space-y-3">' +
            orders.map(function (o) {
              var clientName = o.client ? (o.client.name || 'Member') : 'Member';
              return '<div class="bg-white rounded-2xl shadow-sm p-4">' +
                '<div class="flex items-center gap-4 flex-wrap">' +
                  (o.product && o.product.imageUrl
                    ? '<img src="' + o.product.imageUrl + '" class="w-16 h-16 rounded-lg object-cover" style="flex-shrink:0" onerror="this.style.display=\'none\'">'
                    : '<div class="w-16 h-16 rounded-lg flex items-center justify-center" style="flex-shrink:0;background:#eff6ff;color:#3b82f6"><i data-icon="box"></i></div>') +
                  '<div class="flex-1 min-w-0">' +
                    '<p class="font-bold text-gray-800 truncate">' + escHTML((o.product && o.product.name) || '-') + '</p>' +
                    '<p class="text-sm text-gray-500 truncate">' + escHTML(o.message || 'Nta butumwa') + '</p>' +
                    '<p class="text-xs text-gray-400 mt-1">' + escHTML(clientName) +
                      (o.client && o.client.phone ? ' &bull; ' + escHTML(o.client.phone) : '') +
                      ' &bull; ' + (new Date(o.createdAt)).toLocaleString() + '</p>' +
                    (o.reply ? '<p class="text-xs mt-1 font-semibold" style="color:#16a34a">Igisubizo: ' + escHTML(o.reply) + '</p>' : '') +
                    (o.intent ? '<p class="text-[11px] mt-1 font-bold" style="color:#6366f1">' + (o.intent === 'buy' ? 'BUY' : 'APPLY') + (o.quantity ? ' &bull; ' + o.quantity + ' pcs' : '') + '</p>' : '') +
                  '</div>' +
                  '<div class="text-right">' +
                    '<span class="inline-block px-2 py-0.5 rounded-full text-xs font-semibold ' + (statusClass[o.status] || 'tag-pending') + '">' + (statusLabel[o.status] || o.status) + '</span>' +
                    '<div class="flex gap-2 mt-2 justify-end">' +
                      (o.status === 'pending' ? '<button onclick="respondOrder(\'' + o.id + '\',\'accepted\')" class="btn-primary text-xs" style="padding:6px 10px">Yemera</button>' +
                        '<button onclick="respondOrder(\'' + o.id + '\',\'rejected\')" class="btn-danger text-xs" style="padding:6px 10px">Yanga</button>' : '') +
                      (o.status === 'pending' ? '<button onclick="replyOrder(\'' + o.id + '\')" class="btn-secondary text-xs" style="padding:6px 10px">Subiza</button>' : '') +
                    '</div>' +
                  '</div>' +
                '</div>' +
              '</div>';
            }).join('') +
            '</div>'
        ) +
      '</div>';

    window.IconLoader.apply(main);
  } catch (err) {
    main.innerHTML = errorHTML(err.message || 'Failed to load orders');
  }
}

function filterOrdersTab() {
  ordersStatusFilter = (document.getElementById('ordersStatusSelect') || {}).value || '';
  ordersSearchTerm = (document.getElementById('ordersSearchInput') || {}).value || '';
  renderOrders();
}

async function respondOrder(id, status) {
  if (!confirm(status === 'accepted' ? 'Yemera aya masabe?' : 'Yanga aya masabe?')) return;
  try {
    var res = await fetch('/api/orders/' + id, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ status: status })
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    renderOrders();
    alert(data.message || 'Order updated');
  } catch (err) {
    alert(friendlyError(err));
  }
}

async function replyOrder(id) {
  var reply = prompt('Igisubizo cyawe cyerekeza ku mukiriya:', '');
  if (reply === null) return;
  try {
    var res = await fetch('/api/orders/' + id, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ reply: reply })
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    renderOrders();
    alert(data.message || 'Igisubizo cyoherejwe');
  } catch (err) {
    alert(friendlyError(err));
  }
}

// ============================================
// 9. SETTINGS SECTION
// ============================================
async function renderSettings() {
  var main = document.getElementById('mainContent');
  main.innerHTML = loadingHTML('Kurura...');

  var user = getUser();
  var fullUser = null;

  // Fetch full user data from API for email confirmation status
  try {
    var res = await fetch('/api/auth/me', { headers: authHeaders() });
    var data = await res.json();
    if (res.ok && data.user) fullUser = data.user;
  } catch (e) { /* use localStorage user */ }

  var u = fullUser || user || {};

  var emailStatusHTML = '';
  if (u.emailConfirmed) {
    emailStatusHTML = '<span class="tag tag-verified">Confirmed</span>';
  } else {
    emailStatusHTML = '<span class="tag tag-unverified">Not Confirmed</span> ' +
      '<button onclick="confirmEmail()" class="text-sm text-blue-600 hover:text-blue-800 font-semibold" style="margin-left:8px">Confirm Now</button>';
  }

  main.innerHTML =
    '<div class="fade-in max-w-2xl">' +
      '<h1 class="text-2xl font-bold text-gray-800 mb-6 flex items-center gap-2"><i data-icon="settings"></i> Settings</h1>' +

      // Profile card
      '<div class="bg-white rounded-2xl p-6 md:p-8 shadow-sm mb-6">' +
        '<h3 class="font-bold text-gray-800 mb-6 flex items-center gap-2"><i data-icon="users"></i> Profile</h3>' +

        // Profile picture upload
        '<div class="flex flex-col sm:flex-row items-center sm:items-start gap-5 mb-8 p-5 rounded-xl border border-dashed" style="border-color:#dbeafe;background:#eff6ff">' +
          '<div id="avatarPreview" style="width:80px;height:80px;border-radius:50%;background:#2563eb;color:#fff;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:700;overflow:hidden;flex-shrink:0">' +
            (window.PublisticUserUI && window.PublisticUserUI.avatar
              ? window.PublisticUserUI.avatar(u, { size: 80, extraStyle: 'width:100% !important;height:100% !important;', fallback: 'U' })
              : escHTML((u.name && u.name[0]) ? u.name[0].toUpperCase() : 'U')) +
          '</div>' +
          '<div class="flex-1 text-center sm:text-left">' +
            '<p class="text-sm font-semibold text-gray-800 mb-1">Profile Picture</p>' +
            '<p class="text-xs text-gray-500 mb-3">Upload ifoto yawe. PNG, JPG sisoteze.</p>' +
            '<div class="flex items-center justify-center sm:justify-start gap-2">' +
              '<label for="avatarFile" class="btn-secondary text-sm cursor-pointer" style="padding:8px 16px"><i data-icon="image"></i> Hitamo Ifoto</label>' +
              '<button onclick="uploadAvatar()" class="btn-primary text-sm flex items-center gap-2"><i data-icon="upload"></i> Upload</button>' +
            '</div>' +
            '<input type="file" id="avatarFile" accept="image/*" class="hidden" onchange="previewAvatar(this)">' +
            '<p id="avatarMsg" class="text-xs mt-2 hidden"></p>' +
          '</div>' +
        '</div>' +

        '<div class="space-y-5">' +
          '<div><label class="block text-sm font-semibold text-gray-700 mb-2">Izina</label><input type="text" id="setName" class="input-field" value="' + escHTML(u.name || '') + '"></div>' +
          '<div><label class="block text-sm font-semibold text-gray-700 mb-2">Business Name</label><input type="text" id="setBusiness" class="input-field" value="' + escHTML(u.businessName || '') + '"></div>' +
          '<div><label class="block text-sm font-semibold text-gray-700 mb-2">Telefone (078, 079, 072 cyangwa 073)</label>' +
            '<input type="tel" id="setPhone" class="input-field" inputmode="numeric" maxlength="16" placeholder="078XXXXXXX" value="' + escHTML(u.phone || '') + '">' +
            '<p class="text-xs text-gray-400 mt-1">Iyi telefone izerekanwa kuri profili yawe no mu bicuruzwa byawe.</p></div>' +
          '<div>' +
            '<label class="block text-sm font-semibold text-gray-700 mb-2">Aho ukurabira / Location</label>' +
            '<select id="setLocationArea" class="input-field"><option value="">Hitamo agace</option></select>' +
            '<input type="text" id="setLocation" class="input-field mt-2" placeholder="Agace cyangwa akarere" value="' + escHTML(u.location || '') + '">' +
            '<p class="text-xs text-gray-400 mt-1">Izina ry\'agace ntirihagije kugira ngo intera iboneke. Suka GPS kugira ngo abakiriya babone umucuruzi uri hafi yawe nyayo.</p>' +
            '<button type="button" onclick="dashUseMyLocation()" class="btn-secondary text-xs mt-2"><i data-icon="mapPin"></i> Nkoresha GPS yanjye</button>' +
            '<p id="dashGpsStatus" class="text-xs mt-1" style="color:#64748b;"></p>' +
          '</div>' +
          '<div><label class="block text-sm font-semibold text-gray-700 mb-2">Urumi / Language</label>' +
            '<select id="setLang" class="input-field">' +
              '<option value="rw" ' + (u.language === 'rw' ? 'selected' : '') + '>Kinyarwanda</option>' +
              '<option value="en" ' + (u.language === 'en' ? 'selected' : '') + '>English</option>' +
              '<option value="fr" ' + (u.language === 'fr' ? 'selected' : '') + '>French</option>' +
            '</select>' +
          '</div>' +
          '<div class="pt-2"><button onclick="saveSettings()" class="btn-primary flex items-center gap-2"><i data-icon="save"></i> Save Settings</button><p id="settingsDraftNote" class="text-xs mt-2 hidden" style="color:#16a34a;"></p></div>' +
        '</div>' +
      '</div>' +

      // Appearance (Dark / Default mode) card
      '<div class="bg-white rounded-2xl p-6 md:p-8 shadow-sm mb-6">' +
        '<h3 class="font-bold text-gray-800 mb-6 flex items-center gap-2"><i data-icon="palette"></i> Appearance / Imiterere</h3>' +
        '<div class="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">' +
          '<div class="pr-2">' +
            '<p class="text-sm font-semibold text-gray-800">Hitamo imiterere ya dashboard</p>' +
            '<p class="text-xs text-gray-500 mt-1">Dark mode cyangwa default mode - ibihitamo bitabikwa kandi bigakora ako kanya.</p>' +
          '</div>' +
          '<div class="flex gap-2" id="modeSwitch">' +
            '<button onclick="setUIMode(\'light\')" id="modeLightBtn" class="mode-opt"><i data-icon="sun" style="width:16px;height:16px"></i> Default</button>' +
            '<button onclick="setUIMode(\'dark\')" id="modeDarkBtn" class="mode-opt"><i data-icon="moon" style="width:16px;height:16px"></i> Dark</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // Account info card
      '<div class="bg-white rounded-2xl p-6 shadow-sm mb-6">' +
        '<h3 class="font-bold text-gray-800 mb-4 flex items-center gap-2"><i data-icon="smartphone"></i> Account</h3>' +
        '<div class="space-y-3">' +
          '<div class="flex items-center justify-between py-2" style="border-bottom:1px solid #f1f5f9">' +
            '<span class="text-sm text-gray-600">Email</span>' +
            '<span class="text-sm font-semibold text-gray-800">' + (u.email || 'N/A') + '</span>' +
          '</div>' +
          '<div class="flex items-center justify-between py-2" style="border-bottom:1px solid #f1f5f9">' +
            '<span class="text-sm text-gray-600">Email Status</span>' +
            emailStatusHTML +
          '</div>' +
          '<div class="flex items-center justify-between py-2" style="border-bottom:1px solid #f1f5f9">' +
            '<span class="text-sm text-gray-600">Phone</span>' +
            '<span class="text-sm font-semibold text-gray-800">' + (u.phone || 'N/A') + '</span>' +
          '</div>' +
          '<div class="flex items-center justify-between py-2" style="border-bottom:1px solid #f1f5f9">' +
            '<span class="text-sm text-gray-600">Role</span>' +
            (window.PublisticUserUI && window.PublisticUserUI.roleBadge
              ? window.PublisticUserUI.roleBadge(u.role || 'SELLER', { className: 'tag tag-active' })
              : '<span class="tag tag-active">' + escHTML(u.role || 'SELLER') + '</span>') +
          '</div>' +
          '<div class="flex items-center justify-between py-2">' +
            '<span class="text-sm text-gray-600">Member Since</span>' +
            '<span class="text-sm font-semibold text-gray-800">' + (u.createdAt ? new Date(u.createdAt).toLocaleDateString('rw') : 'N/A') + '</span>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // Email confirmation modal
      '<div id="emailConfirmSection" class="hidden bg-white rounded-2xl p-6 shadow-sm mb-6">' +
        '<h3 class="font-bold text-gray-800 mb-4 flex items-center gap-2"><i data-icon="message"></i> Email Confirmation</h3>' +
        '<p class="text-sm text-gray-500 mb-4">Shyiraho kode y\'ibara 6 yoherejwe kuri email yawe, cyangwa ukande kuri link yo kwemeza yoherejwe muri iyo imeri.</p>' +
        '<div class="flex gap-2">' +
          '<input type="text" id="confirmCode" class="input-field flex-1" placeholder="6-digit code" maxlength="6">' +
          '<button onclick="submitEmailConfirm()" class="btn-primary flex items-center gap-2"><i data-icon="check"></i> Confirm</button>' +
        '</div>' +
        '<p class="text-xs text-gray-400 mt-3">Ntabwo wagikoze? <button onclick="resendConfirmation()" class="text-blue-600 hover:underline">Ohereza bushya</button></p>' +
      '</div>' +
    '</div>';

  window.IconLoader.apply(main);
  syncModeButtons();
  wireSettingsDraft();
  loadLocationAreas(u.location || '');
}

// Fills the location picker with the areas merchants can choose from.
async function loadLocationAreas(current) {
  var select = document.getElementById('setLocationArea');
  if (!select) return;
  try {
    var res = await fetch('/api/client/locations');
    var data = await res.json();
    var locations = data.locations || [];
    var options = ['<option value="">Hitamo agace (choose an area)</option>'];
    locations.forEach(function (loc) {
      var selected = current && loc.name.toLowerCase() === String(current).toLowerCase() ? ' selected' : '';
      options.push('<option value="' + escHTML(loc.name) + '"' + selected + '>' + escHTML(loc.name) + '</option>');
    });
    select.innerHTML = options.join('');
  } catch (e) {
    select.innerHTML = '<option value="">Hitamo agace</option>';
  }
}

// --- Settings draft autosave + unsaved-changes guard ---
var SETTINGS_DRAFT_KEY = 'publistic_settings_draft';
var settingsDraftTimer = null;

function wireSettingsDraft() {
  window.__settingsDirty = false;

  // Restore previously unsaved edits
  if (!window.__settingsRestored) {
    try {
      var draft = JSON.parse(localStorage.getItem(SETTINGS_DRAFT_KEY)) || {};
      if (draft && draft.name !== undefined) {
        var elName = document.getElementById('setName');
        if (elName && draft.name !== elName.value) elName.value = draft.name;
        var elBiz = document.getElementById('setBusiness');
        if (elBiz && draft.businessName !== undefined) elBiz.value = draft.businessName;
        var elLoc = document.getElementById('setLocation');
        if (elLoc && draft.location !== undefined) elLoc.value = draft.location;
        var elPhone = document.getElementById('setPhone');
        if (elPhone && draft.phone !== undefined) elPhone.value = draft.phone;
        var elLang = document.getElementById('setLang');
        if (elLang && draft.language) elLang.value = draft.language;
        var note = document.getElementById('settingsDraftNote');
        if (note) { note.style.display = 'block'; note.textContent = 'Recovered unsaved edits from this device.'; }
      }
    } catch (e) { /* ignore */ }
  }
  window.__settingsRestored = true;

  var ids = ['setName', 'setBusiness', 'setPhone', 'setLocation', 'setLang'];
  ids.forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    ['input', 'change'].forEach(function (evtName) {
      el.addEventListener(evtName, function () {
        window.__settingsDirty = true;
        if (settingsDraftTimer) clearTimeout(settingsDraftTimer);
        settingsDraftTimer = setTimeout(function () {
          try {
            localStorage.setItem(SETTINGS_DRAFT_KEY, JSON.stringify({
              name: (document.getElementById('setName') || {}).value || '',
              businessName: (document.getElementById('setBusiness') || {}).value || '',
              location: (document.getElementById('setLocation') || {}).value || '',
              phone: (document.getElementById('setPhone') || {}).value || '',
              language: (document.getElementById('setLang') || {}).value || '',
              updatedAt: Date.now()
            }));
          } catch (e) { /* ignore */ }
          var note = document.getElementById('settingsDraftNote');
          if (note) { note.style.display = 'block'; note.textContent = 'Autosaved draft - don\'t forget to click Save Settings.'; }
        }, 500);
      });
    });
  });
}

function syncModeButtons() {
  var dark = window.PBMode ? PBMode.get() === 'dark' : false;
  var lBtn = document.getElementById('modeLightBtn');
  var dBtn = document.getElementById('modeDarkBtn');
  if (lBtn) lBtn.className = 'mode-opt' + (dark ? '' : ' active');
  if (dBtn) dBtn.className = 'mode-opt' + (dark ? ' active' : '');
}

function setUIMode(mode) {
  if (window.PBMode) PBMode.set(mode);
  syncModeButtons();
  alert(mode === 'dark' ? 'Dark mode yahindutse.' : 'Default mode yahindutse.');
}

function previewAvatar(input) {
  var file = input.files && input.files[0];
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function (e) {
    var box = document.getElementById('avatarPreview');
    if (box) box.innerHTML = '<img src="' + e.target.result + '" style="width:100%;height:100%;object-fit:cover;border-radius:50%">';
  };
  reader.readAsDataURL(file);
}

async function uploadAvatar() {
  var input = document.getElementById('avatarFile');
  var msgEl = document.getElementById('avatarMsg');
  if (!input || !input.files || !input.files[0]) {
    if (msgEl) { msgEl.textContent = 'Hitamo ifoto mbere yo gupulodisha.'; msgEl.className = 'text-xs mt-2 text-amber-600'; msgEl.classList.remove('hidden'); }
    return;
  }
  var file = input.files[0];
  if (file.size > 4 * 1024 * 1024) {
    if (msgEl) { msgEl.textContent = 'Ifoto nini cyane. Max 4MB.'; msgEl.className = 'text-xs mt-2 text-red-600'; msgEl.classList.remove('hidden'); }
    return;
  }

  var form = new FormData();
  form.append('avatar', file);

  var btn = document.querySelector('#mainContent .btn-primary');
  var btnLabel = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = 'Pulodisha...'; }

  try {
    var res = await fetch('/api/upload/avatar', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + getToken() },
      body: form
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to upload');

    if (!data.url) throw new Error('No URL returned');

    // Save avatar to the profile in the database
    var saveRes = await fetch('/api/auth/profile', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ avatar: data.url })
    });
    var saveData = await saveRes.json();
    if (!saveRes.ok) throw new Error(saveData.error || 'Failed to save avatar');

    // Update localStorage user
    var u = getUser() || {};
    u.avatar = saveData.user.avatar || data.url;
    u.name = saveData.user.name || u.name;
    localStorage.setItem('user', JSON.stringify(u));

    // Update sidebar avatar + preview + settings preview
    updateSidebarAvatar(u.avatar, u.name);
    var pv = document.getElementById('avatarPreview');
    if (pv) {
      var UI = window.PublisticUserUI || {};
      pv.innerHTML = UI.avatar
        ? UI.avatar(u, { size: 80, extraStyle: 'width:100% !important;height:100% !important;', fallback: 'U' })
        : escHTML((u.name && u.name[0]) ? u.name[0].toUpperCase() : 'U');
    }

    if (msgEl) {
      msgEl.textContent = 'Profile picture saved!';
      msgEl.className = 'text-xs mt-2 text-green-600';
      msgEl.classList.remove('hidden');
    }
  } catch (err) {
    if (msgEl) { msgEl.textContent = 'Error: ' + friendlyError(err); msgEl.className = 'text-xs mt-2 text-red-600'; msgEl.classList.remove('hidden'); }
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = btnLabel; }
  }
}

function updateSidebarAvatar(url, name) {
  var avEl = document.getElementById('userAvatar');
  if (!avEl) return;
  var UI = window.PublisticUserUI || {};
  avEl.innerHTML = UI.avatar
    ? UI.avatar({ avatar: url, name: name }, { size: 48, extraStyle: 'width:100% !important;height:100% !important;', fallback: 'U' })
    : escHTML((name && name[0]) ? name[0].toUpperCase() : 'U');
}

async function dashUseMyLocation() {
  if (!navigator.geolocation) {
    dashToast('Browser yawe ntishyigiki GPS.', 'err');
    return;
  }

  var status = document.getElementById('dashGpsStatus');
  if (status) status.textContent = 'Turashaka aho uri...';
  navigator.geolocation.getCurrentPosition(async function (position) {
    try {
      var response = await fetch('/api/client/location', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (getToken() || '') },
        body: JSON.stringify({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          area: (document.getElementById('setLocation') || {}).value || ''
        })
      });
      var data = await response.json().catch(function () { return {}; });
      if (!response.ok) throw new Error(data.error || 'GPS ntibitswe');
      if (status) status.textContent = 'GPS yabitswe: ' + (data.location || 'aho uri');
      dashToast('GPS yabitswe. Intera yawe ubu iboneka.', 'ok');
    } catch (error) {
      if (status) status.textContent = 'GPS ntibitswe.';
      dashToast(friendlyError(error), 'err');
    }
  }, function () {
    if (status) status.textContent = 'GPS yanze cyangwa ntiboneka.';
    dashToast('Ntitwabashije kubona aho uri. Emerera GPS.', 'err');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 300000 });
}

async function saveSettings() {
  try {
    var areaSelect = document.getElementById('setLocationArea');
    var area = areaSelect && areaSelect.value ? areaSelect.value : '';
    var custom = document.getElementById('setLocation').value.trim();
    var phoneEl = document.getElementById('setPhone');
    var phone = phoneEl ? phoneEl.value.trim() : '';
    if (phone) {
      if (!/^\+?[0-9\s\-().]+$/.test(phone)) {
        alert('Phone number must contain digits only (optional +250 prefix).');
        phoneEl.focus();
        return;
      }
      var normalized = normalizeRwPhoneInput(phone);
      if (!/^0(78|79|72|73)\d{7}$/.test(normalized)) {
        alert('Enter a valid Rwandan phone number (078, 079, 072 or 073, 10 digits).');
        phoneEl.focus();
        return;
      }
      phone = normalized;
    }
    var res = await fetch('/api/auth/profile', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({
        name: document.getElementById('setName').value,
        businessName: document.getElementById('setBusiness').value,
        phone: phone,
        location: area || custom,
        language: document.getElementById('setLang').value
      })
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    localStorage.setItem('user', JSON.stringify(data.user));
    // Update sidebar user info
    if (data.user.name) document.getElementById('userName').textContent = data.user.name;
    if (data.user.businessName !== undefined) document.getElementById('userBusiness').textContent = data.user.businessName;
    updateSidebarAvatar(data.user.avatar, data.user.name);

    alert('Settings saved!');
    window.__settingsDirty = false;
    window.__settingsRestored = false;
    try { localStorage.removeItem(SETTINGS_DRAFT_KEY); } catch (e) { /* ignore */ }
    var note = document.getElementById('settingsDraftNote');
    if (note) note.style.display = 'none';
  } catch (err) {
    alert(friendlyError(err));
  }
}

window.addEventListener('beforeunload', function (e) {
  if (window.__settingsDirty) {
    e.preventDefault();
    e.returnValue = '';
    return '';
  }
});

function confirmEmail() {
  var section = document.getElementById('emailConfirmSection');
  if (section) section.classList.remove('hidden');
}

async function submitEmailConfirm() {
  var code = document.getElementById('confirmCode').value.trim();
  var user = getUser();
  if (!code || code.length !== 6) { alert('Shyiraho kode y\'imibare 6'); return; }

  try {
    var res = await fetch('/api/auth/confirm-email', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ email: user.email, code: code })
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    alert(data.message || 'Email confirmed!');
    renderSettings();
  } catch (err) {
    alert(friendlyError(err));
  }
}

async function resendConfirmation() {
  var user = getUser();
  if (!user || !user.email) { alert('No email found'); return; }

  try {
    var res = await fetch('/api/auth/resend-confirmation', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ email: user.email })
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');
    alert(data.message || 'Confirmation code sent!');
  } catch (err) {
    alert(friendlyError(err));
  }
}

// ============================================
// DYNAMIC FOOTER (from admin settings)
// ============================================
async function loadFooter() {
  try {
    var res = await fetch('/api/client/settings');
    var data = await res.json();
    if (!res.ok) throw new Error(data.error);

    var settingsArr = data.settings || [];
    var f = {};
    settingsArr.forEach(function (s) { f[s.key] = s.value; });

    var set = function (id, val) { var el = document.getElementById(id); if (el && val) el.textContent = val; };
    set('footerAbout', f.footer_about);
    set('footerAddress', f.footer_address);
    set('footerPhone', f.footer_phone);
    set('footerEmail', f.footer_email);
    if (f.footer_copyright) {
      var fc = document.getElementById('footerCopyright');
      if (fc) fc.innerHTML = f.footer_copyright;
    }

    var social = document.getElementById('footerSocial');
    if (social) {
      var links = [];
      var socials = [
        { key: 'social_facebook', icon: 'facebook' },
        { key: 'social_instagram', icon: 'instagram' },
        { key: 'social_tiktok', icon: 'tiktok' },
        { key: 'social_whatsapp', icon: 'whatsappLogo' },
    { key: 'social_twitter', icon: 'twitter' },
    { key: 'social_youtube', icon: 'youtube' }
  ];
      socials.forEach(function (item) {
        var url = f[item.key];
        if (url && window.IconLoader && window.IconLoader.icon) {
          links.push('<a href="' + url + '" target="_blank" rel="noopener" class="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center hover:bg-brand-500 transition" style="color:#fff">' + window.IconLoader.icon(item.icon) + '</a>');
        }
      });
      if (links.length) social.innerHTML = links.join('');
      if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(social);
    }
  } catch (e) { console.error('Footer load:', e); }
}

// ============================================
// INIT
// ============================================
if (requireAuth()) {
  var user = getUser();
  if (user) {
    if (user.role === 'ADMIN') {
      var adminLink = document.getElementById('adminPanelLink');
      if (adminLink) adminLink.style.display = 'flex';
    }
    var nameEl = document.getElementById('userName');
    var bizEl = document.getElementById('userBusiness');
    var avEl = document.getElementById('userAvatar');
    if (nameEl) nameEl.textContent = user.name || '';
    if (bizEl) bizEl.textContent = user.businessName || '';
    if (avEl) {
      var UI = window.PublisticUserUI || {};
      avEl.innerHTML = UI.avatar
        ? UI.avatar(user, { size: 48, extraStyle: 'width:100% !important;height:100% !important;', fallback: 'U' })
        : escHTML((user.name && user.name[0]) ? user.name[0].toUpperCase() : 'U');
    }
  }
  loadFooter();

  initDashboardRealtime();
  setInterval(function () {
    dashUpdatedText();
    updateAnalyticsUpdated();
  }, 10000);

  // Deep links such as /dashboard#orders (used by notification clicks) must
  // open the matching section instead of always landing on Overview.
  var VALID_SECTIONS = ['overview', 'posts', 'favorites', 'media', 'create', 'analytics',
    'social', 'wallet', 'referrals', 'banners', 'products', 'orders', 'settings', 'friends', 'feed'];

  function sectionFromHash() {
    var name = String(window.location.hash || '').replace(/^#/, '').toLowerCase();
    return VALID_SECTIONS.indexOf(name) >= 0 ? name : 'overview';
  }

  window.addEventListener('hashchange', function () {
    showSection(sectionFromHash());
  });

  showSection(sectionFromHash());
}

