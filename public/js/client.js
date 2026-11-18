// ============================================
// PUBLICTIC BUSINESS - Marketplace (Client) JavaScript
// Blue theme | Public API endpoints (/api/client/...)
// Live chat via Socket.io | i18n via window.I18n
// ============================================

let allProducts = [];
let allSellers = [];
let followedSellerIds = new Set();
let viewerLocation = null;
let allSellerLocations = [];
let productModalProduct = null;
let socket = null;
let pendingChatMessages = [];
let currentRoom = null;
let chatFromName = window.I18n ? window.I18n.t('client.guest') || 'Umukiriya' : 'Umukiriya';
let currentUser = null;

// -------------------------------------------------
// 0. CLIENT AUTH STATE
// -------------------------------------------------
function getClientUser() {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return null;
    const u = JSON.parse(raw);
    if (u && u.id) return u;
    return null;
  } catch (e) { return null; }
}

function updateNavForClient() {
  currentUser = getClientUser();
  const navGuest = document.getElementById('navGuest');
  const navClient = document.getElementById('navClient');

  if (currentUser) {
    if (navGuest) navGuest.classList.add('hidden');
    if (navGuest) navGuest.classList.remove('flex');
    if (navClient) navClient.classList.remove('hidden');
    if (navClient) navClient.classList.add('flex');

    const initial = (currentUser.name || 'U').charAt(0).toUpperCase();
    const setEl = (id, val) => { const el = document.getElementById(id); if (el && val) el.textContent = val; };
    setEl('navUserName', currentUser.name || 'User');
    setEl('menuName', currentUser.name || 'User');
    setEl('menuEmail', currentUser.email || '');

    const navAvatar = document.getElementById('navAvatar');
    if (navAvatar) {
      if (currentUser.avatar) {
        navAvatar.innerHTML = `<img src="${escapeHtml(currentUser.avatar)}" class="w-8 h-8 rounded-full object-cover">`;
        navAvatar.className = 'w-8 h-8 rounded-full overflow-hidden bg-brand-500 flex items-center justify-center';
      } else {
        navAvatar.textContent = initial;
      }
    }

    // Show dashboard link for sellers/admins visiting client page
    const menuDashboardLink = document.getElementById('menuDashboardLink');
    if (menuDashboardLink) {
      if (currentUser.role === 'SELLER' || currentUser.role === 'ADMIN') {
        menuDashboardLink.classList.remove('hidden');
        menuDashboardLink.classList.add('block');
      }
    }
    // Admin panel link visible to admins only
    const menuAdminLink = document.getElementById('menuAdminLink');
    if (menuAdminLink) {
      if (currentUser.role === 'ADMIN') {
        menuAdminLink.classList.remove('hidden');
        menuAdminLink.classList.add('block');
      }
    }
  } else {
    if (navGuest) navGuest.classList.remove('hidden');
    if (navGuest) navGuest.classList.add('flex');
    if (navClient) navClient.classList.add('hidden');
    if (navClient) navClient.classList.remove('flex');
  }
}

function toggleClientMenu() {
  const menu = document.getElementById('clientMenu');
  if (menu) {
    menu.classList.toggle('hidden');
    menu.classList.toggle('block');
  }
}

async function clientLogout() {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } catch (e) {}
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = '/client';
}

// -------------------------------------------------
// CLIENT PROFILE SETTINGS (izina + ifoto ya profile)
// -------------------------------------------------
let pendingAvatarUrl = null;

function openProfileSettings() {
  const u = getClientUser();
  if (!u) return;
  const modal = document.getElementById('profileModal');
  const pv = document.getElementById('profilePv');
  const nameEl = document.getElementById('profileName');
  const msg = document.getElementById('profileMsg');
  const fileEl = document.getElementById('profileFile');
  nameEl.value = u.name || '';
  pendingAvatarUrl = null;
  if (fileEl) fileEl.value = '';
  if (pv) {
    if (u.avatar) {
      pv.innerHTML = `<img src="${escapeHtml(u.avatar)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`;
    } else {
      pv.textContent = (u.name || 'U').charAt(0).toUpperCase();
    }
  }
  if (msg) { msg.textContent = ''; msg.className = 'text-xs hidden'; }
  if (modal) { modal.style.display = 'flex'; document.body.style.overflow = 'hidden'; }
}

function closeProfileSettings() {
  const modal = document.getElementById('profileModal');
  if (modal) modal.style.display = 'none';
  document.body.style.overflow = '';
}

function previewClientAvatar(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const pv = document.getElementById('profilePv');
    if (pv) pv.innerHTML = `<img src="${e.target.result}" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`;
  };
  reader.readAsDataURL(file);
}

async function uploadClientAvatar() {
  const fileEl = document.getElementById('profileFile');
  const file = fileEl && fileEl.files ? fileEl.files[0] : null;
  if (!file) return null;
  if (file.size > 4 * 1024 * 1024) {
    showProfileMsg('Ifoto nini cyane. Max 4MB.', 'error');
    return null;
  }
  const form = new FormData();
  form.append('avatar', file);
  const res = await fetch('/api/upload/avatar', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + localStorage.getItem('token') },
    body: form
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Kil kilotera ifoto');
  return data.url;
}

function showProfileMsg(msg, type) {
  const el = document.getElementById('profileMsg');
  if (!el) return;
  el.textContent = msg;
  el.className = 'text-xs mt-2 ' + (type === 'error' ? 'text-red-600' : 'text-green-600');
  el.classList.remove('hidden');
}

async function saveClientProfile() {
  const u = getClientUser();
  if (!u) return;
  const name = (document.getElementById('profileName').value || '').trim();
  if (!name) {
    showProfileMsg('Andika izina mbere yo kubika.', 'error');
    return;
  }
  const saveBtn = document.querySelector('#profileModal button.btn-primary');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Bika...'; }
  try {
    const avatarUrl = await uploadClientAvatar();
    const payload = { name };
    if (avatarUrl) payload.avatar = avatarUrl;
    const res = await fetch('/api/auth/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + localStorage.getItem('token') },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ntanasha kubika');

    const merged = { ...u, name: data.user.name, avatar: data.user.avatar };
    localStorage.setItem('user', JSON.stringify(merged));
    currentUser = merged;
    updateNavForClient();
    closeProfileSettings();
    notify('Ibyubahijwe byakijijwe!', 'success');
  } catch (err) {
    showProfileMsg(err.message || 'Kosakosa ryarabaye.', 'error');
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Bika'; }
  }
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const modal = document.getElementById('profileModal');
    if (modal && modal.style.display === 'flex') closeProfileSettings();
    const menu = document.getElementById('clientMenu');
    if (menu && !menu.classList.contains('hidden')) {
      menu.classList.add('hidden');
      menu.classList.remove('block');
    }
  }
});

document.addEventListener('click', (e) => {
  const menu = document.getElementById('clientMenu');
  const btn = e.target.closest('button[onclick*="toggleClientMenu"]');
  if (!menu || (!menu.contains(e.target) && !btn)) {
    if (menu) { menu.classList.add('hidden'); menu.classList.remove('block'); }
  }
});

function addClientGreeting() {
  if (!currentUser) return;
  const hero = document.querySelector('.launch-nav.text-white');
  if (!hero) return;
  const paras = hero.querySelectorAll('p');
  let subtitle = null;
  paras.forEach(p => {
    if (p.textContent && p.textContent.toLowerCase().indexOf('search products') !== -1) subtitle = p;
  });
  if (subtitle) {
    subtitle.textContent = `Muraho ${escapeHtml(currentUser.name || '')}! Reba ibicuruzwa byacu byose hasi hano.`;
  }
}

const CATEGORIES = ['All', 'Food', 'Fashion', 'Electronics', 'Beauty', 'Agriculture', 'Other'];

// -------------------------------------------------
// HELPERS
// -------------------------------------------------
function escapeHtml(str) {
  const s = str == null ? '' : String(str);
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function t(key, fallback) {
  if (window.I18n && typeof window.I18n.t === 'function') {
    return window.I18n.t(key, fallback || key);
  }
  return fallback || key;
}

function loadingSkeleton(count, label) {
  const cards = Array.from({ length: count }, () => `
    <div class="bg-white rounded-2xl shadow-sm overflow-hidden animate-pulse">
      <div class="w-full h-44 bg-gray-200"></div>
      <div class="p-4 space-y-2">
        <div class="h-4 bg-gray-200 rounded w-3/4"></div>
        <div class="h-3 bg-gray-200 rounded w-full"></div>
        <div class="h-3 bg-gray-200 rounded w-1/2"></div>
      </div>
    </div>`).join('');

  return `
    <div class="col-span-full flex items-center justify-center py-20">
      <div class="text-center">
        <div class="text-4xl mb-3 animate-spin text-brand-500"><i data-icon="spinner"></i></div>
        <p class="text-gray-400">${label}</p>
      </div>
    </div>
    ${cards}`;
}

function errorBlock(message) {
  return `
    <div class="col-span-full text-center py-20 text-red-500">
      <div class="text-5xl mb-4 flex justify-center"><i data-icon="sad"></i></div>
      <p>${message}</p>
      <button onclick="retryCurrentView()" class="mt-4 px-5 py-2 bg-brand-500 hover:bg-brand-600 text-white font-semibold rounded-xl transition">${t('common.retry', 'Ongera')}</button>
    </div>`;
}

function setResultInfo(id, message) {
  const el = document.getElementById(id);
  if (el) el.textContent = message;
}

function notify(msg, type) {
  const box = document.getElementById('toastContainer');
  if (!box) return;
  const cls = type === 'error' ? 'bg-red-500' : type === 'success' ? 'bg-green-500' : 'bg-brand-500';
  const toast = document.createElement('div');
  toast.className = `${cls} text-white px-4 py-3 rounded-xl shadow-lg fade-in`;
  toast.textContent = msg;
  box.appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
}

// -------------------------------------------------
// 1. PRODUCT LISTING
// -------------------------------------------------
function productImages(item) {
  const images = [];
  if (Array.isArray(item.images)) {
    item.images.forEach((img) => { if (img && !images.includes(img)) images.push(img); });
  } else if (typeof item.images === 'string' && item.images) {
    try {
      const parsed = JSON.parse(item.images);
      if (Array.isArray(parsed)) parsed.forEach((img) => { if (img && !images.includes(img)) images.push(img); });
    } catch (e) { /* legacy plain URL */ }
  }
  if (item.imageUrl && !images.includes(item.imageUrl)) images.unshift(item.imageUrl);
  return images;
}

function applyFollowButtonState(btn, following) {
  if (!btn) return;
  btn.textContent = following ? 'Following' : 'Follow';
  btn.classList.toggle('bg-slate-900', !following);
  btn.classList.toggle('text-white', !following);
  btn.classList.toggle('bg-white', following);
  btn.classList.toggle('text-slate-700', following);
  btn.classList.toggle('border', following);
  btn.classList.toggle('border-slate-300', following);
}

async function loadFollowing() {
  if (!isLoggedIn()) {
    followedSellerIds = new Set();
    return;
  }
  try {
    const res = await fetch('/api/client/following', {
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(data.sellerIds)) {
      followedSellerIds = new Set(data.sellerIds);
    }
  } catch (e) {
    console.warn('Following load failed:', e);
  }
}

async function toggleFollowSeller(sellerId, btn) {
  if (!isLoggedIn()) {
    notify('Injira mbere yo gukurikira umucuruzi.', 'error');
    setTimeout(() => { window.location.href = '/login?redirect=/client'; }, 1200);
    return;
  }
  if (btn) btn.disabled = true;
  try {
    const res = await fetch('/api/client/sellers/' + encodeURIComponent(sellerId) + '/follow', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ntibyakunze gukurikira umucuruzi.');

    if (data.following) followedSellerIds.add(sellerId);
    else followedSellerIds.delete(sellerId);

    allProducts.forEach((product) => {
      const seller = product.seller || product.user || {};
      if (seller.id === sellerId) product.followingSeller = data.following;
    });
    allSellers.forEach((seller) => {
      if (seller.id === sellerId) seller.followedByMe = data.following;
    });
    if (productModalProduct) {
      const seller = productModalProduct.seller || productModalProduct.user || {};
      if (seller.id === sellerId) productModalProduct.followingSeller = data.following;
    }

    document.querySelectorAll('[data-follow-seller="' + sellerId + '"]').forEach((el) => {
      applyFollowButtonState(el, data.following);
      el.disabled = false;
    });

    notify(data.following ? 'Ubu urakurikira uyu mucuruzi.' : 'Ntukimukurikira.', 'success');
  } catch (err) {
    notify(err.message || 'Kosakosa yabaye.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function fetchProducts() {
  const grid = document.getElementById('productsGrid');
  const empty = document.getElementById('emptyState');
  if (!grid) return;

  grid.innerHTML = loadingSkeleton(4, t('common.loading', 'Kurura ibicuruzwa...'));

  try {
    const q = (document.getElementById('searchInput') && document.getElementById('searchInput').value.trim()) || '';
    const select = document.getElementById('categorySelect');
    let category = select ? (select.value || '') : '';
    const activeBtn = document.querySelector('.category-btn.active');
    if (!category && activeBtn && activeBtn.dataset.category && activeBtn.dataset.category !== 'All') {
      category = activeBtn.dataset.category;
    }

    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (category && category !== 'All') params.set('category', category);
    const locationSelect = document.getElementById('productLocationSelect');
    if (locationSelect && locationSelect.value) params.set('location', locationSelect.value);
    const buyer = getBuyerLocation();
    if (buyer) {
      params.set('lat', buyer.latitude);
      params.set('lng', buyer.longitude);
      const radiusSelect = document.getElementById('sellerRadiusSelect');
      if (radiusSelect && radiusSelect.value) params.set('radius', radiusSelect.value);
    }
    const qs = params.toString() ? '?' + params.toString() : '';

    const res = await fetch('/api/client/products' + qs);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    allProducts = data.products || [];
    viewerLocation = data.viewerLocation || viewerLocation;
    if (isLoggedIn()) {
      allProducts.forEach((p) => {
        if (p.likedByMe) serverLikedIds.add(p.id);
        else serverLikedIds.delete(p.id);
        if (p.followingSeller) followedSellerIds.add((p.seller || p.user || {}).id);
      });
    }
    const nearbyNote = data.nearby
      ? (data.nearbyFallback
        ? ' · aho uri ntabwo ubizi - abicuruzwa bya hano ni bya wagirira'
        : ` · ${data.radiusKm} km`)
      : '';
    setResultInfo('resultInfo', `${allProducts.length} ${t('client.products')} ${t('client.found', 'bibonetse')}${nearbyNote}`);

    if (allProducts.length === 0) {
      grid.innerHTML = '';
      if (empty) empty.classList.remove('hidden');
    } else {
      if (empty) empty.classList.add('hidden');
      grid.innerHTML = allProducts.map(renderProductCard).join('');
    }
  } catch (err) {
    console.error(err);
    grid.innerHTML = errorBlock(t('common.error', 'Ntabwo twabashije kurura ibicuruzwa. Gerageza nyuma.'));
    if (empty) empty.classList.add('hidden');
  }
  if (window.IconLoader) window.IconLoader.apply(grid);
}

function productMediaHtml(item) {
  const media = item.media || {};
  const images = productImages(item);
  const img = images[0] || item.imageUrl || media.imageUrl || '';
  const vid = item.videoUrl || media.videoUrl || '';

  if (vid) {
    return `<video src="${escapeHtml(vid)}" class="w-full h-44 object-cover" controls preload="metadata" poster="${escapeHtml(img)}"></video>`;
  }
  if (img) {
    return `<img src="${escapeHtml(img)}" alt="${escapeHtml(item.name)}" class="w-full h-44 object-cover" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><div class="w-full h-44 bg-gradient-to-br from-brand-600 to-brand-800 items-center justify-center text-5xl hidden"><i data-icon="box" class="text-white/70 w-12 h-12"></i></div>`;
  }
  return `<div class="w-full h-44 bg-gradient-to-br from-brand-600 to-brand-800 flex items-center justify-center text-5xl"><i data-icon="box" class="text-white/70 w-12 h-12"></i></div>`;
}

function renderProductCard(item) {
  const seller = item.seller || item.user || {};
  const sellerName = seller.businessName || seller.name || 'Umucuruzi';
  const initial = sellerName.charAt(0).toUpperCase();
  const priceTag = item.price != null
    ? `<div class="absolute top-3 right-3 bg-brand-600 text-white px-3 py-1 rounded-full text-sm font-bold shadow">${Number(item.price).toLocaleString()} ${item.currency || 'RWF'}</div>` : '';
  const videoUrl = item.videoUrl || (item.media && item.media.videoUrl) || '';
  const videoBadge = videoUrl
    ? `<span class="absolute top-3 left-12 bg-red-600/90 text-white text-xs px-2 py-1 rounded-full font-semibold">Video</span>` : '';
  const photoCount = productImages(item).length;
  const photoBadge = photoCount > 1
    ? `<span class="absolute bottom-3 left-3 bg-black/60 text-white text-xs px-2 py-1 rounded-full font-semibold flex items-center gap-1"><i data-icon="camera" class="w-3 h-3"></i>${photoCount}</span>` : '';

  const waLink = seller.whatsappUrl || (seller.phone ? `https://wa.me/${String(seller.phone).replace(/[^0-9]/g, '')}` : '#');
  const sellerSafe = sellerName.replace(/'/g, '');
  const following = Boolean(item.followingSeller || followedSellerIds.has(seller.id));
  const canFollow = seller.id && (!currentUser || seller.id !== currentUser.id);
  const likeCount = Number(item.likeCount || 0);
  const commentCount = Number(item.commentCount || 0);
  const sellerDistance = formatDistance(item.sellerDistanceKm);

  const sellerCard = `
    <div class="flex items-center gap-3 bg-gradient-to-r from-slate-50 to-brand-50/70 rounded-xl p-3 mb-2 border border-slate-200">
      ${seller.avatar
        ? `<img src="${escapeHtml(seller.avatar)}" class="w-11 h-11 rounded-full object-cover border-2 border-brand-200 shadow-sm">`
        : `<div class="w-11 h-11 bg-gradient-to-br from-brand-500 to-brand-700 text-white rounded-full flex items-center justify-center font-bold text-sm shadow-sm">${initial}</div>`}
      <div class="min-w-0 flex-1">
        <p class="font-bold text-gray-800 text-sm truncate">${escapeHtml(sellerName)}</p>
        <p class="text-xs text-gray-500 truncate flex items-center gap-1">
          <i data-icon="mapPin" class="w-3 h-3"></i> ${escapeHtml(seller.location || 'Aho atuye')}
          ${sellerDistance ? `<span class="text-sky-600 font-semibold">(${escapeHtml(sellerDistance)})</span>` : ''}
          ${item.sameLocation ? '<span class="ml-1 px-1.5 py-0.5 bg-emerald-100 text-emerald-700 text-[9px] font-extrabold rounded-full">Near you</span>' : ''}
        </p>
      </div>
      ${canFollow ? `<button onclick="event.stopPropagation();toggleFollowSeller('${escapeHtml(seller.id)}', this)"
        data-follow-seller="${escapeHtml(seller.id)}"
        class="flex-shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${following ? 'bg-white text-slate-700 border border-slate-300' : 'bg-slate-900 text-white hover:bg-slate-800'}">
        ${following ? 'Following' : 'Follow'}
      </button>` : '<span class="flex-shrink-0 px-2 py-0.5 bg-green-100 text-green-700 text-[10px] font-bold rounded-full uppercase tracking-wide">Seller</span>'}
    </div>`;

  const contactButtons = `
    <div class="flex items-center gap-3 text-xs font-semibold text-slate-500 mb-2">
      <span class="flex items-center gap-1"><i data-icon="heart" class="w-3.5 h-3.5 text-rose-500"></i>${likeCount}</span>
      <span class="flex items-center gap-1"><i data-icon="message" class="w-3.5 h-3.5 text-brand-500"></i>${commentCount}</span>
      <span class="flex items-center gap-1"><i data-icon="users" class="w-3.5 h-3.5 text-slate-400"></i>${Number(item.sellerFollowerCount || 0)}</span>
      ${item.stock != null ? `<span class="ml-auto text-slate-400">${Number(item.stock)} in stock</span>` : ''}
    </div>
    <div class="flex gap-2 mt-2" onclick="event.stopPropagation()">
      <a href="${escapeHtml(waLink)}" target="_blank" rel="noopener" class="flex-1 flex items-center justify-center gap-1 bg-green-500 hover:bg-green-600 text-white text-sm font-semibold py-2 rounded-lg transition">
        <i data-icon="whatsapp" class="w-4 h-4"></i> WhatsApp
      </a>
      <button onclick="openChat('${escapeHtml(item.id)}', '${escapeHtml(sellerSafe)}')" class="flex-1 flex items-center justify-center gap-1 bg-brand-500 hover:bg-brand-600 text-white text-sm font-semibold py-2 rounded-lg transition">
        <i data-icon="chat" class="w-4 h-4"></i> ${t('client.chat', 'Chat')}
      </button>
    </div>
    <button onclick="event.stopPropagation();openProductDetail('${escapeHtml(item.id)}')" class="w-full flex items-center justify-center gap-1 bg-slate-800 hover:bg-slate-900 text-white text-sm font-semibold py-2 rounded-lg transition mt-2">
      <i data-icon="box" class="w-4 h-4"></i> Gura / Saba (Buy / Apply)
    </button>`;

  return `
    <div class="feature-card flex flex-col !p-0 overflow-hidden cursor-pointer" data-product-id="${escapeHtml(item.id)}" onclick="openProductDetail('${escapeHtml(item.id)}')">
      <div class="relative">
        ${productMediaHtml(item)}
        ${priceTag}
        ${videoBadge}
        ${favoriteButtonHtml(item)}
        ${photoBadge}
        <span class="absolute top-3 left-3 bg-black/60 text-white text-xs px-2 py-1 rounded-full">${escapeHtml(item.category || 'general')}</span>
      </div>
      <div class="p-4 flex flex-col flex-1">
        <h3 class="font-bold text-gray-800 mb-1 line-clamp-2">${escapeHtml(item.name)}</h3>
        <p class="text-sm text-gray-500 mb-3 line-clamp-2">${escapeHtml(item.description || '')}</p>
        <div class="mt-auto">
          ${sellerCard}
          ${contactButtons}
        </div>
      </div>
    </div>`;
}

function canRequestOrder(seller) {
  if (!currentUser || !currentUser.id) return false;
  if (currentUser.role === 'SELLER' || currentUser.role === 'ADMIN') return false;
  if (seller && seller.id && seller.id === currentUser.id) return false;
  return true;
}

// Buying or applying opens the in-app order sheet (no browser popups).
function orderProduct(productId, intent) {
  openOrderModal(productId, intent);
}

function requestOrder(productId) {
  return orderProduct(productId, 'apply');
}

const ORDER_STATUS_META = {
  pending: { label: 'PENDING', cls: 'bg-amber-100 text-amber-700', note: 'Utegereje igisubizo cy\'umucuruzi', step: 1 },
  accepted: { label: 'ACCEPTED', cls: 'bg-emerald-100 text-emerald-700', note: 'Umucuruzi yemeye icyifuzo cyawe', step: 2 },
  rejected: { label: 'DECLINED', cls: 'bg-rose-100 text-rose-700', note: 'Umucuruzi ntiyemeye icyifuzo', step: 2 },
  cancelled: { label: 'CANCELLED', cls: 'bg-slate-100 text-slate-600', note: 'Ubyasubizwe (uhitswe)', step: 2 }
};

function orderTimeline(order) {
  const meta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.pending;
  const isBuy = order.intent === 'buy';
  const steps = [
    { label: isBuy ? 'Cyoherejwe' : 'Cyasabye', done: true },
    { label: 'Umucuruzi yarebye', done: meta.step >= 1.5 },
    { label: meta.step >= 2 ? meta.label.charAt(0) + meta.label.slice(1).toLowerCase() : 'Igisubizo', done: meta.step >= 2 }
  ];

  return `<div class="flex items-center gap-1 mt-3">
    ${steps.map((step, index) => `
      <div class="flex items-center gap-1 ${index < steps.length - 1 ? 'flex-1' : ''}">
        <span class="w-2 h-2 rounded-full flex-shrink-0 ${step.done ? 'bg-brand-500' : 'bg-slate-200'}"></span>
        <span class="text-[10px] font-semibold ${step.done ? 'text-slate-700' : 'text-slate-400'} whitespace-nowrap">${escapeHtml(step.label)}</span>
        ${index < steps.length - 1 ? `<span class="flex-1 h-0.5 ${step.done ? 'bg-brand-300' : 'bg-slate-200'}"></span>` : ''}
      </div>`).join('')}
  </div>`;
}

function orderDate(value) {
  if (!value) return '';
  try {
    return new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) { return ''; }
}

function renderOrderCard(order) {
  const product = order.product || {};
  const seller = order.seller || {};
  const meta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.pending;
  const sellerName = seller.businessName || seller.name || 'Umucuruzi';
  const waLink = seller.phone ? 'https://wa.me/' + String(seller.phone).replace(/[^0-9]/g, '') : '';
  const images = productImages(product);
  const imgUrl = images[0] || product.imageUrl || '';
  const img = imgUrl
    ? `<img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(product.name || '')}" class="w-20 h-20 rounded-xl object-cover border border-slate-200 flex-shrink-0">`
    : `<div class="w-20 h-20 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center flex-shrink-0"><i data-icon="box" class="w-7 h-7"></i></div>`;
  const isBuy = order.intent === 'buy';
  const quantity = order.quantity && order.quantity > 0 ? Number(order.quantity) : null;
  const total = order.total != null
    ? Number(order.total)
    : (product.price != null ? Number(product.price) * (quantity || 1) : null);

  return `
    <article class="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col" data-order-id="${escapeHtml(order.id)}">
      <div class="flex items-start gap-4">
        ${img}
        <div class="min-w-0 flex-1">
          <div class="flex items-start justify-between gap-2">
            <h3 class="font-bold text-slate-900 leading-snug truncate">${escapeHtml(product.name || 'Product')}</h3>
            <div class="flex flex-col items-end gap-1 flex-shrink-0">
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide ${meta.cls}">${meta.label}</span>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${isBuy ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600'}">${isBuy ? 'BUY' : 'APPLY'}</span>
            </div>
          </div>
          <p class="text-sm text-slate-500 mt-1 truncate">${escapeHtml(sellerName)}${seller.location ? ' &bull; ' + escapeHtml(seller.location) : ''}</p>
          ${product.price != null ? `<p class="text-sm font-extrabold text-brand-600 mt-1">${Number(product.price).toLocaleString()} RWF${quantity ? ' x ' + quantity : ''}${total != null && quantity ? ` = ${total.toLocaleString()} RWF` : ''}</p>` : ''}
          <p class="text-xs text-slate-400 mt-1">${escapeHtml(meta.note)}</p>
          ${orderTimeline(order)}
        </div>
      </div>
      ${order.reply ? `<div class="mt-3 text-sm bg-brand-50 border border-brand-100 text-slate-700 rounded-xl p-3"><span class="font-semibold text-brand-700">Umucuruzi:</span> ${escapeHtml(order.reply)}</div>` : ''}
      ${order.message ? `<p class="mt-3 text-xs text-slate-500"><span class="font-semibold text-slate-600">Wanditse:</span> ${escapeHtml(order.message)}</p>` : ''}
      <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
        <span class="text-[11px] text-slate-400">${escapeHtml(orderDate(order.createdAt))}</span>
        <div class="flex gap-2">
          ${order.status === 'pending' ? `<button onclick="cancelOrder('${escapeHtml(order.id)}', this)" class="flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold px-3 py-2 rounded-lg transition">Hitamo</button>` : ''}
          ${product.id ? `<button onclick="openChat('${escapeHtml(product.id)}', '${escapeHtml(String(sellerName).replace(/'/g, ''))}')" class="flex items-center gap-1 bg-brand-500 hover:bg-brand-600 text-white text-xs font-semibold px-3 py-2 rounded-lg transition"><i data-icon="chat" class="w-3.5 h-3.5"></i> Chat</button>` : ''}
          ${waLink ? `<a href="${escapeHtml(waLink)}" target="_blank" rel="noopener" class="flex items-center gap-1 bg-green-500 hover:bg-green-600 text-white text-xs font-semibold px-3 py-2 rounded-lg transition"><i data-icon="whatsapp" class="w-3.5 h-3.5"></i> WhatsApp</a>` : ''}
          ${seller.phone ? `<a href="tel:${escapeHtml(String(seller.phone).replace(/[^\d+]/g, ''))}" class="flex items-center gap-1 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold px-3 py-2 rounded-lg transition"><i data-icon="phone" class="w-3.5 h-3.5"></i> Call</a>` : ''}
        </div>
      </div>
    </article>`;
}

// A pending order can be withdrawn by the buyer.
async function cancelOrder(orderId, btn) {
  if (!confirm('Ushaka guhita iyi masabe?')) return;
  if (btn) btn.disabled = true;
  try {
    const res = await fetch('/api/orders/' + encodeURIComponent(orderId) + '/cancel', {
      method: 'PUT',
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ntabwo twabashije guhita umusabe.');
    notify(data.message || 'Umusabe wahitswe.', 'success');
    fetchMyOrders();
  } catch (err) {
    notify(err.message || 'Kosakosa yabaye.', 'error');
    if (btn) btn.disabled = false;
  }
}

// The seller answered: update the card in place.
function applyOrderUpdate(payload) {
  if (!payload || !payload.id) return;
  const card = document.querySelector(`[data-order-id="${payload.id}"]`);
  if (!card) {
    if (currentView === 'orders') fetchMyOrders();
    return;
  }
  card.outerHTML = renderOrderCard(payload);
  const fresh = document.querySelector(`[data-order-id="${payload.id}"]`);
  if (fresh && window.IconLoader) window.IconLoader.apply(fresh);
  notify('Umucuruzi yasubije! Reba amabwiriza yawe.', 'success');
}

async function fetchMyOrders() {
  const grid = document.getElementById('ordersGrid');
  const empty = document.getElementById('ordersEmpty');
  if (!grid) return;
  if (empty) empty.classList.add('hidden');

  if (!currentUser) {
    setResultInfo('ordersInfo', '');
    grid.innerHTML = `<div class="md:col-span-2 text-center py-16 text-slate-500">
      <p class="text-lg font-semibold text-slate-700">Injira urebe amabwiriza yawe</p>
      <p class="text-sm mt-1">Log in to see the status of your product requests.</p>
      <a href="/login?redirect=/client" class="btn-primary inline-flex mt-4">Log in</a>
    </div>`;
    return;
  }

  grid.innerHTML = loadingSkeleton(2, t('common.loading', 'Kurura amabwiriza...'));
  try {
    const res = await fetch('/api/orders/mine', {
      headers: { 'Authorization': 'Bearer ' + (localStorage.getItem('token') || '') }
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      grid.innerHTML = '';
      currentUser = null;
      updateNavForClient();
      fetchMyOrders();
      return;
    }
    if (!res.ok) throw new Error(data.error || 'Failed');

    const orders = data.orders || [];
    setResultInfo('ordersInfo', orders.length + ' request' + (orders.length === 1 ? '' : 's'));
    if (orders.length === 0) {
      grid.innerHTML = '';
      if (empty) empty.classList.remove('hidden');
    } else {
      grid.innerHTML = orders.map(renderOrderCard).join('');
    }
  } catch (err) {
    console.error(err);
    grid.innerHTML = errorBlock(t('common.error', 'Ntabwo twabashije kurura amabwiriza.'));
  }
  if (window.IconLoader) window.IconLoader.apply(grid);
}

function productCommentRow(comment) {
  const name = comment.businessName || comment.name || 'Umukiriya';
  const initial = String(name).charAt(0).toUpperCase();
  const when = (() => {
    try { return new Date(comment.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return ''; }
  })();
  return `
    <div class="flex gap-2.5 items-start">
      ${comment.avatar
        ? `<img src="${escapeHtml(comment.avatar)}" class="w-8 h-8 rounded-full object-cover flex-shrink-0">`
        : `<div class="w-8 h-8 rounded-full bg-brand-500 text-white flex items-center justify-center text-xs font-bold flex-shrink-0">${escapeHtml(initial)}</div>`}
      <div class="flex-1 min-w-0 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
        <p class="text-xs font-bold text-slate-800">${escapeHtml(name)}</p>
        <p class="text-sm text-slate-600 mt-0.5 whitespace-pre-line">${escapeHtml(comment.text || '')}</p>
        <span class="text-[10px] text-slate-400">${escapeHtml(when)}</span>
      </div>
    </div>`;
}

function setProductModalMedia(el) {
  if (!el) return;
  const main = document.getElementById('pmMainMedia');
  if (!main) return;
  const src = el.getAttribute('data-src') || '';
  const isVideo = el.getAttribute('data-video') === '1';
  const poster = el.getAttribute('data-poster') || '';
  main.outerHTML = isVideo
    ? `<video id="pmMainMedia" src="${escapeHtml(src)}" class="w-full h-72 md:h-96 object-contain bg-black" controls preload="metadata" playsinline poster="${escapeHtml(poster)}"></video>`
    : `<img id="pmMainMedia" src="${escapeHtml(src)}" alt="" class="w-full h-72 md:h-96 object-contain bg-slate-900">`;
}

function renderProductDetailModal(product, viewer) {
  const body = document.getElementById('productModalBody');
  if (!body) return;
  const seller = product.seller || product.user || {};
  const sellerName = seller.businessName || seller.name || 'Umucuruzi';
  const images = productImages(product);
  const video = product.videoUrl || '';
  const waLink = seller.phone ? `https://wa.me/${String(seller.phone).replace(/[^0-9]/g, '')}` : '#';
  const sellerSafe = String(sellerName).replace(/'/g, '');
  const following = Boolean(product.followingSeller || followedSellerIds.has(seller.id));
  const canFollow = seller.id && (!currentUser || seller.id !== currentUser.id);
  const canOrder = canRequestOrder(seller);

  const mainMedia = video
    ? `<video id="pmMainMedia" src="${escapeHtml(video)}" class="w-full h-72 md:h-96 object-contain bg-black" controls preload="metadata" playsinline poster="${escapeHtml(images[0] || '')}"></video>`
    : images[0]
      ? `<img id="pmMainMedia" src="${escapeHtml(images[0])}" alt="${escapeHtml(product.name)}" class="w-full h-72 md:h-96 object-contain bg-slate-900">`
      : `<div class="w-full h-72 md:h-96 bg-gradient-to-br from-brand-600 to-brand-800 flex items-center justify-center"><i data-icon="box" class="w-16 h-16 text-white/70"></i></div>`;

  const thumbs = [];
  if (video) thumbs.push({ src: video, video: true, poster: images[0] || '' });
  images.forEach((src) => { if (!thumbs.some(t => t.src === src)) thumbs.push({ src, video: false, poster: '' }); });
  const thumbHtml = thumbs.length > 1
    ? `<div class="flex gap-2 p-3 bg-slate-900 overflow-x-auto">${thumbs.map((thumb) => `
        <button type="button" onclick="setProductModalMedia(this)" data-src="${escapeHtml(thumb.src)}" data-video="${thumb.video ? '1' : '0'}" data-poster="${escapeHtml(thumb.poster)}"
          class="w-16 h-16 rounded-lg overflow-hidden border-2 border-white/20 hover:border-brand-400 flex-shrink-0 bg-slate-800">
          ${thumb.video
            ? '<span class="w-full h-full flex items-center justify-center text-white text-[10px] font-bold">VIDEO</span>'
            : `<img src="${escapeHtml(thumb.src)}" class="w-full h-full object-cover" alt="">`}
        </button>`).join('')}</div>`
    : '';

  const comments = Array.isArray(product.comments) ? product.comments : [];
  const commentsHtml = comments.length
    ? comments.map(productCommentRow).join('')
    : '<p id="pmCommentsEmpty" class="text-sm text-slate-400 py-4">Nta gitekerezo kuri iki gicuruzwa. Ba uwa mbere uvuge!</p>';

  const loginPrompt = isLoggedIn()
    ? `<form onsubmit="submitProductComment(event, '${escapeHtml(product.id)}')" class="flex gap-2 mt-4">
        <input id="pmCommentInput" type="text" maxlength="1000" placeholder="Andika igitekerezo cyangwa ikibazo..." class="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/60 text-sm">
        <button type="submit" class="px-4 py-2.5 bg-brand-500 hover:bg-brand-600 text-white text-sm font-bold rounded-xl transition">Ohereza</button>
      </form>`
    : `<div class="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
        <a href="/login?redirect=/client" class="text-brand-600 font-bold hover:underline">Injira</a> kugira ngo wandike igitekerezo cyangwa ugure.
      </div>`;

  body.innerHTML = `
    <div class="grid md:grid-cols-2">
      <div class="bg-slate-900">
        ${mainMedia}
        ${thumbHtml}
      </div>
      <div class="p-5">
        <div class="flex items-center gap-2 mb-2">
          <span class="px-2 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-bold rounded-full uppercase">${escapeHtml(product.category || 'general')}</span>
          ${product.sameLocation ? '<span class="px-2 py-0.5 bg-emerald-100 text-emerald-700 text-[10px] font-bold rounded-full">Near your location</span>' : ''}
        </div>
        <h2 class="text-2xl font-extrabold text-slate-900 leading-tight">${escapeHtml(product.name)}</h2>
        <p class="text-2xl font-extrabold text-brand-600 mt-2">${product.price != null ? Number(product.price).toLocaleString() + ' ' + (product.currency || 'RWF') : 'Price on request'}</p>
        <div class="flex items-center gap-4 text-xs font-semibold text-slate-500 mt-2 mb-4">
          <span class="flex items-center gap-1"><i data-icon="heart" class="w-4 h-4 text-rose-500"></i>${Number(product.likeCount || 0)} likes</span>
          <span class="flex items-center gap-1"><i data-icon="message" class="w-4 h-4 text-brand-500"></i>${Number(product.commentCount || 0)} comments</span>
          <span class="flex items-center gap-1"><i data-icon="users" class="w-4 h-4 text-slate-400"></i>${Number(product.sellerFollowerCount || 0)} followers</span>
        </div>

        <div class="rounded-2xl border border-slate-200 bg-slate-50 p-3 mb-4">
          <div class="flex items-center gap-3">
            ${seller.avatar
              ? `<img src="${escapeHtml(seller.avatar)}" class="w-12 h-12 rounded-full object-cover border-2 border-white shadow">`
              : `<div class="w-12 h-12 rounded-full bg-brand-600 text-white flex items-center justify-center font-bold">${escapeHtml(sellerName.charAt(0).toUpperCase())}</div>`}
            <div class="min-w-0 flex-1">
              <p class="font-bold text-slate-900 text-sm truncate">${escapeHtml(sellerName)}</p>
              <p class="text-xs text-slate-500 flex items-center gap-1"><i data-icon="mapPin" class="w-3 h-3"></i>${escapeHtml(seller.location || 'Aho atuye')}</p>
            </div>
            ${canFollow ? `<button onclick="toggleFollowSeller('${escapeHtml(seller.id)}', this)" data-follow-seller="${escapeHtml(seller.id)}"
              class="px-3 py-1.5 rounded-lg text-xs font-bold transition ${following ? 'bg-white text-slate-700 border border-slate-300' : 'bg-slate-900 text-white hover:bg-slate-800'}">
              ${following ? 'Following' : 'Follow'}
            </button>` : ''}
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs text-slate-600 mt-3">
            <p class="flex items-center gap-1.5"><i data-icon="phone" class="w-3.5 h-3.5 text-slate-400"></i>${escapeHtml(seller.phone || 'N/A')}</p>
            <p class="flex items-center gap-1.5 truncate"><i data-icon="message" class="w-3.5 h-3.5 text-slate-400"></i>${escapeHtml(seller.email || 'N/A')}</p>
          </div>
          <button onclick="closeProductModal();openSellerModal('${escapeHtml(seller.id)}')" class="mt-3 text-xs font-bold text-brand-600 hover:text-brand-800">Reba profile yose &rarr;</button>
        </div>

        <p class="text-sm text-slate-600 whitespace-pre-line mb-4">${escapeHtml(product.description || 'Nta bisobanuro byatanzwe.')}</p>

        <div class="flex flex-col gap-2">
          ${canOrder ? `
            <button onclick="orderProduct('${escapeHtml(product.id)}', 'buy')" class="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold py-3 rounded-xl transition"><i data-icon="box" class="w-4 h-4"></i> Gura (Buy now)</button>
            <button onclick="orderProduct('${escapeHtml(product.id)}', 'apply')" class="w-full flex items-center justify-center gap-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-bold py-3 rounded-xl transition"><i data-icon="send" class="w-4 h-4"></i> Saba (Apply / Request)</button>` : `
            <p class="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3">Iki gicuruzwa kigurwa n'abakiriya. Injira nk'umukiriya kugira ngo ugure cyangwa usabe.</p>`}
          <div class="flex gap-2">
            <a href="${escapeHtml(waLink)}" target="_blank" rel="noopener" class="flex-1 flex items-center justify-center gap-1 bg-green-500 hover:bg-green-600 text-white text-sm font-bold py-2.5 rounded-xl transition"><i data-icon="whatsapp" class="w-4 h-4"></i> WhatsApp</a>
            <button onclick="openChat('${escapeHtml(product.id)}', '${escapeHtml(sellerSafe)}')" class="flex-1 flex items-center justify-center gap-1 bg-slate-800 hover:bg-slate-900 text-white text-sm font-bold py-2.5 rounded-xl transition"><i data-icon="chat" class="w-4 h-4"></i> Chat</button>
          </div>
        </div>
      </div>
    </div>
    <div class="border-t border-slate-100 p-5">
      <h3 class="font-extrabold text-slate-900 mb-3">Comments <span id="pmCommentCount" class="text-brand-600">(${Number(product.commentCount || 0)})</span></h3>
      <div id="pmComments" class="space-y-3 max-h-72 overflow-y-auto">${commentsHtml}</div>
      ${loginPrompt}
    </div>`;

  if (window.IconLoader) window.IconLoader.apply(body);
}

async function openProductDetail(id) {
  const modal = document.getElementById('productModal');
  const body = document.getElementById('productModalBody');
  if (!modal || !body) {
    const cached = allProducts.find(p => p.id === id);
    if (cached) openSellerModal((cached.seller || cached.user || {}).id);
    return;
  }

  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  body.innerHTML = '<div class="text-center py-16 text-slate-400"><i data-icon="spinner" class="animate-spin text-3xl inline"></i><p class="mt-2 text-sm">Kurura igicuruzwa...</p></div>';
  if (window.IconLoader) window.IconLoader.apply(body);

  try {
    const res = await fetch('/api/client/products/' + encodeURIComponent(id));
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.product) throw new Error(data.error || 'Not found');
    productModalProduct = data.product;
    if (data.viewerLocation) viewerLocation = data.viewerLocation;
    renderProductDetailModal(data.product, data.viewer);
  } catch (err) {
    console.error(err);
    closeProductModal();
    const cached = allProducts.find(p => p.id === id);
    if (cached) openSellerModal((cached.seller || cached.user || {}).id);
    else notify('Ntibyakunze kurura igicuruzwa.', 'error');
  }
}

function closeProductModal() {
  const modal = document.getElementById('productModal');
  if (modal) modal.classList.add('hidden');
  productModalProduct = null;
  const sellerModal = document.getElementById('sellerModal');
  if (!sellerModal || sellerModal.classList.contains('hidden')) document.body.style.overflow = '';
}

async function submitProductComment(event, productId) {
  if (event) event.preventDefault();
  if (!isLoggedIn()) {
    notify('Injira mbere yo kwandika igitekerezo.', 'error');
    return;
  }
  const input = document.getElementById('pmCommentInput');
  const text = input ? input.value.trim() : '';
  if (!text) {
    notify('Andika igitekerezo mbere.', 'error');
    return;
  }

  try {
    const res = await fetch('/api/client/products/' + encodeURIComponent(productId) + '/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + clientToken() },
      body: JSON.stringify({ text })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ntibyakunze kohereza igitekerezo.');

    const list = document.getElementById('pmComments');
    if (list) {
      const empty = document.getElementById('pmCommentsEmpty');
      if (empty) empty.remove();
      list.insertAdjacentHTML('beforeend', productCommentRow(data.comment || { text, name: currentUser.name, avatar: currentUser.avatar, createdAt: new Date().toISOString() }));
      list.scrollTop = list.scrollHeight;
    }
    const countEl = document.getElementById('pmCommentCount');
    if (countEl) countEl.textContent = '(' + Number(data.count || 0) + ')';
    if (productModalProduct) productModalProduct.commentCount = Number(data.count || 0);
    const item = allProducts.find(p => p.id === productId);
    if (item) {
      item.commentCount = Number(data.count || 0);
      const card = document.querySelector(`[data-product-id="${productId}"]`);
      if (card) {
        card.outerHTML = renderProductCard(item);
        const fresh = document.querySelector(`[data-product-id="${productId}"]`);
        if (fresh && window.IconLoader) window.IconLoader.apply(fresh);
      }
    }
    if (input) input.value = '';
    notify('Igitekerezo cyanditswe.', 'success');
  } catch (err) {
    notify(err.message || 'Kosakosa yabaye.', 'error');
  }
}

// -------------------------------------------------
// LIKES / FAVORITES
// Logged-in clients get real, server-side likes (the
// seller is notified and the live count is shown).
// Guests fall back to browser-only favorites.
// -------------------------------------------------
const FAV_PRODUCTS_KEY = 'publistic_fav_products';
let serverLikedIds = new Set();
let likesLoadedForUser = null;

function clientToken() { return localStorage.getItem('token') || ''; }
function isLoggedIn() { return !!(currentUser && currentUser.id && clientToken()); }

function getLocalFavoriteIds() {
  try {
    const raw = localStorage.getItem(FAV_PRODUCTS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function getFavoriteProductIds() {
  if (isLoggedIn()) return Array.from(serverLikedIds);
  return getLocalFavoriteIds();
}

function isFavoriteProduct(id) {
  if (isLoggedIn()) return serverLikedIds.has(id);
  return getLocalFavoriteIds().includes(id);
}

async function loadServerLikes(force) {
  if (!isLoggedIn()) {
    serverLikedIds = new Set();
    likesLoadedForUser = null;
    return;
  }
  if (!force && likesLoadedForUser === currentUser.id) return;
  try {
    const res = await fetch('/api/client/likes', {
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(data.productIds)) {
      serverLikedIds = new Set(data.productIds);
      likesLoadedForUser = currentUser.id;
    }
  } catch (e) {
    console.warn('Likes load failed:', e);
  }
}

async function toggleFavoriteProduct(id) {
  if (isLoggedIn()) {
    const res = await fetch('/api/client/products/' + encodeURIComponent(id) + '/like', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ntibyakunze gukunda igicuruzwa.');

    if (data.liked) serverLikedIds.add(id); else serverLikedIds.delete(id);
    const product = allProducts.find(p => p.id === id);
    if (product) {
      product.likeCount = data.count;
      product.likedByMe = data.liked;
    }
    notify(data.liked
      ? t('favorites.added', 'Wakunze igicuruzwa!')
      : t('favorites.removed', 'Wakuyemo igicuruzwa.'), 'success');
    return data.liked;
  }

  // Guest: browser-only favorites
  const ids = getLocalFavoriteIds();
  const idx = ids.indexOf(id);
  if (idx >= 0) {
    ids.splice(idx, 1);
    localStorage.setItem(FAV_PRODUCTS_KEY, JSON.stringify(ids));
    notify(t('favorites.removed', 'Byakuywe mu byibutswe'), 'success');
    return false;
  }
  ids.push(id);
  localStorage.setItem(FAV_PRODUCTS_KEY, JSON.stringify(ids));
  notify(t('favorites.added', 'Byabikwa mu byibutswe'), 'success');
  return true;
}

function favoriteButtonHtml(item) {
  const active = isFavoriteProduct(item.id);
  const count = Number(item.likeCount || 0);
  return `<button onclick="event.stopPropagation();onFavoriteClick('${escapeHtml(item.id)}')" title="${t('favorites.title', 'Likes')}" class="absolute top-3 ${item.price != null ? 'right-16' : 'right-3'} h-9 min-w-9 px-2 gap-1 rounded-full flex items-center justify-center shadow-lg transition ${active ? 'bg-red-500 text-white' : 'bg-white/90 text-gray-600 hover:bg-red-500 hover:text-white'}">
    <i data-icon="heart" class="w-5 h-5 ${active ? 'icon-filled' : ''}"></i>
    <span class="text-xs font-bold leading-none" data-like-count>${count}</span>
  </button>`;
}

async function onFavoriteClick(id) {
  let liked;
  try {
    liked = await toggleFavoriteProduct(id);
  } catch (err) {
    notify(err.message || 'Kosakosa yabaye.', 'error');
    return;
  }
  const card = document.querySelector(`[data-product-id="${id}"]`);
  const product = allProducts.find(p => p.id === id);
  if (card && product) {
    card.outerHTML = renderProductCard(product);
    const freshCard = document.querySelector(`[data-product-id="${id}"]`);
    if (freshCard && window.IconLoader) window.IconLoader.apply(freshCard);
  }
  if (currentView === 'favorites' && !liked) {
    fetchFavorites();
  }
}

// -------------------------------------------------
// 1.5 FAVORITES VIEW
// -------------------------------------------------
async function fetchFavorites() {
  const grid = document.getElementById('favoritesGrid');
  const empty = document.getElementById('favoritesEmpty');
  if (!grid) return;

  // If product data isn't loaded yet (e.g. direct nav), load products first
  if (allProducts.length === 0) {
    grid.innerHTML = loadingSkeleton(4, t('common.loading', 'Kurura ibyibutswe...'));
    try {
      const res = await fetch('/api/client/products');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      allProducts = data.products || [];
    } catch (err) {
      grid.innerHTML = errorBlock(t('common.error', 'Byanze kurura ibicuruzwa.'));
      if (empty) empty.classList.add('hidden');
      return;
    }
  }

  if (isLoggedIn()) await loadServerLikes(true);
  renderFavoritesList(grid, empty);
}

function renderFavoritesList(grid, empty) {
  if (!grid) return;
  const activeIds = getFavoriteProductIds();
  const favProducts = allProducts.filter(p => activeIds.includes(p.id));

  setResultInfo('favoritesInfo',
    favProducts.length + ' ' + t('favorites.products', 'Ibicuruzwa byibukijwe'));

  if (favProducts.length === 0) {
    grid.innerHTML = '';
    const emptyP = empty ? empty.querySelector('p') : null;
    if (emptyP) emptyP.textContent = t('favorites.empty', 'Nta byibutswe ubu.');
    if (empty) empty.classList.remove('hidden');
  } else {
    if (empty) empty.classList.add('hidden');
    grid.innerHTML = favProducts.map(renderProductCard).join('');
  }
  if (window.IconLoader) window.IconLoader.apply(grid);
}

// -------------------------------------------------
// 1.6 FOLLOWING FEED (products from sellers you follow)
// -------------------------------------------------
async function fetchFollowingFeed() {
  const grid = document.getElementById('followingGrid');
  const empty = document.getElementById('followingEmpty');
  if (!grid) return;

  if (!isLoggedIn()) {
    setResultInfo('followingInfo', '');
    grid.innerHTML = `<div class="col-span-full text-center py-16 text-slate-500">
      <p class="text-lg font-semibold text-slate-700">Injira urebe abacuruzi ukurikira</p>
      <p class="text-sm mt-1">Log in to follow sellers and see their products here.</p>
      <a href="/login?redirect=/client" class="btn-primary inline-flex mt-4">Log in</a>
    </div>`;
    if (empty) empty.classList.add('hidden');
    return;
  }

  if (empty) empty.classList.add('hidden');
  grid.innerHTML = loadingSkeleton(4, t('common.loading', 'Kurura ibicuruzwa...'));

  try {
    const res = await fetch('/api/client/feed/following', {
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      grid.innerHTML = '';
      currentUser = null;
      updateNavForClient();
      fetchFollowingFeed();
      return;
    }
    if (!res.ok) throw new Error(data.error || 'Failed');

    const products = data.products || [];
    const sellers = data.sellers || [];

    // Followed sellers may have posted since the feed was last rendered.
    sellers.forEach((seller) => followedSellerIds.add(seller.id));
    products.forEach((product) => {
      const seller = product.seller || product.user || {};
      if (seller.id) followedSellerIds.add(seller.id);
      if (product.likedByMe) serverLikedIds.add(product.id);
      else serverLikedIds.delete(product.id);
    });

    setResultInfo('followingInfo', sellers.length
      ? `${sellers.length} ${t('client.sellers', 'abacuruzi')} · ${products.length} ${t('client.products', 'ibicuruzwa')}`
      : '');

    if (products.length === 0) {
      grid.innerHTML = '';
      if (empty) empty.classList.remove('hidden');
    } else {
      grid.innerHTML = products.map(renderProductCard).join('');
    }
  } catch (err) {
    console.error(err);
    grid.innerHTML = errorBlock(t('common.error', 'Ntabwo twabashije kurura ibicuruzwa.'));
    if (empty) empty.classList.add('hidden');
  }
  if (window.IconLoader) window.IconLoader.apply(grid);
}

// -------------------------------------------------
// 2. SELLER DIRECTORY
// -------------------------------------------------
// The buyer's own position: a live GPS fix when they share it, otherwise the
// area they picked. Stored locally so the filter survives a page reload.
const BUYER_LOC_KEY = 'publistic_buyer_location';

function getBuyerLocation() {
  try {
    const raw = localStorage.getItem(BUYER_LOC_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.latitude || !parsed.longitude) return null;
    return parsed;
  } catch (e) { return null; }
}

function saveBuyerLocation(value) {
  if (!value) {
    localStorage.removeItem(BUYER_LOC_KEY);
    return;
  }
  localStorage.setItem(BUYER_LOC_KEY, JSON.stringify(value));
}

function formatDistance(km) {
  if (km === null || km === undefined) return '';
  const value = Number(km);
  if (!Number.isFinite(value)) return '';
  if (value < 1) return `${Math.round(value * 1000)} m`;
  if (value < 10) return `${value.toFixed(1)} km`;
  return `${Math.round(value)} km`;
}

function updateLocationStatus() {
  const title = document.getElementById('locationStatusTitle');
  const text = document.getElementById('locationStatusText');
  const clearBtn = document.getElementById('clearLocationBtn');
  const btn = document.getElementById('useMyLocationBtn');
  const buyer = getBuyerLocation();

  if (buyer) {
    if (title) title.textContent = buyer.area ? `Uri ${buyer.area}` : 'Aho uri wapfumanwa';
    if (text) {
      const coords = `${Number(buyer.latitude).toFixed(3)}, ${Number(buyer.longitude).toFixed(3)}`;
      text.textContent = buyer.area
        ? `Ariko uko uri ni ${buyer.area} (${coords}). Abacuruzi bagufi bafitanye ukubikira.`
        : `Ariko uko uri ni ${coords}. Abacuruzi bagufi bafitanye ukubikira.`;
    }
    if (clearBtn) clearBtn.classList.remove('hidden');
    if (btn) btn.innerHTML = '<i data-icon="refresh" class="w-4 h-4"></i> Wongera ushake aho';
  } else {
    if (title) title.textContent = 'Aho uri';
    if (text) text.textContent = 'Ntabwo ubikoraho - hitamo "Nkora hano" kugira ngo ubone abacuruzi bagufi.';
    if (clearBtn) clearBtn.classList.add('hidden');
    if (btn) btn.innerHTML = '<i data-icon="mapPin" class="w-4 h-4"></i> Nkora hano (GPS)';
  }

  if (window.IconLoader) window.IconLoader.apply(document.getElementById('sellersLocationBar') || document);
}

// Ask the browser where the buyer is, remember it and refresh the directory.
async function useMyLocation() {
  const btn = document.getElementById('useMyLocationBtn');
  if (!navigator.geolocation) {
    notify('Uyu browser ntabwo ashobora guha aho uri. Hitamo agace.', 'error');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i data-icon="spinner" class="w-4 h-4 animate-spin"></i> Turashaka aho uri...';
  }

  navigator.geolocation.getCurrentPosition(async (position) => {
    const latitude = Number(position.coords.latitude);
    const longitude = Number(position.coords.longitude);
    let area = null;

    try {
      const res = await fetch('/api/client/locations');
      const data = await res.json();
      const locations = data.locations || [];
      let best = null;
      let bestKm = Infinity;
      locations.forEach((loc) => {
        const km = haversineKm(latitude, longitude, loc.latitude, loc.longitude);
        if (km !== null && km < bestKm) { bestKm = km; best = loc; }
      });
      if (best && bestKm <= 40) area = best.name;
    } catch (e) { /* the fix itself still works without an area name */ }

    const buyer = { latitude, longitude, area };
    saveBuyerLocation(buyer);
    updateLocationStatus();

    // Persist it to the account so the marketplace can use it later too.
    if (isLoggedIn()) {
      try {
        await fetch('/api/client/location', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + clientToken() },
          body: JSON.stringify({ latitude, longitude, area })
        });
      } catch (e) { /* not critical for the current session */ }
    }

    notify(area ? `Aho uri ni ${area}. Turagufuha abacuruzi.` : 'Aho uri wabitswe.', 'success');
    if (currentView === 'sellers') fetchSellers();
    if (btn) {
      btn.disabled = false;
      updateLocationStatus();
    }
  }, (error) => {
    if (btn) { btn.disabled = false; updateLocationStatus(); }
    const message = error && error.code === 1
      ? 'Wemerewe ifoto y' + "'" + 'aho uri ngo bikoreshwe.'
      : 'Ntitababwe aho uri. Ongera ugerageze.';
    notify(message, 'error');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 300000 });
}

function clearMyLocation() {
  saveBuyerLocation(null);
  updateLocationStatus();
  notify('Aho uri cyasubiwemo.', 'success');
  if (currentView === 'sellers') fetchSellers();
}

// Great-circle distance, used to name the area of a GPS fix.
function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (Number(d) * Math.PI) / 180;
  const isNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  if (![lat1, lng1, lat2, lng2].every(isNum)) return null;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function fillSellerLocationOptions(locations, myLocation) {
  const select = document.getElementById('sellerLocationSelect');
  if (!select) return;
  const current = select.value;
  const options = ['<option value="">All locations</option>'];
  const buyer = getBuyerLocation();
  options.push('<option value="nearby">' + (buyer
    ? 'Near me (' + escapeHtml(buyer.area || 'GPS') + ')'
    : 'Near me (GPS)') + '</option>');
  (locations || allSellerLocations || []).forEach((loc) => {
    options.push('<option value="' + escapeHtml(loc) + '">' + escapeHtml(loc) + '</option>');
  });
  select.innerHTML = options.join('');
  if (current && Array.from(select.options).some(opt => opt.value === current)) {
    select.value = current;
  }
}

async function fetchSellers() {
  const grid = document.getElementById('sellersGrid');
  const empty = document.getElementById('sellersEmpty');
  if (!grid) return;

  grid.innerHTML = loadingSkeleton(4, t('common.loading', 'Kurura abacuruzi...'));

  try {
    const q = (document.getElementById('sellerSearchInput') && document.getElementById('sellerSearchInput').value.trim()) || '';
    const locationSelect = document.getElementById('sellerLocationSelect');
    const radiusSelect = document.getElementById('sellerRadiusSelect');
    const buyer = getBuyerLocation();
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (locationSelect && locationSelect.value) params.set('location', locationSelect.value);
    if (radiusSelect && radiusSelect.value) params.set('radius', radiusSelect.value);
    if (buyer) {
      params.set('lat', buyer.latitude);
      params.set('lng', buyer.longitude);
    }
    const qs = params.toString() ? '?' + params.toString() : '';

    const res = await fetch('/api/client/sellers' + qs);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed');

    allSellers = data.sellers || [];
    viewerLocation = data.viewerLocation || viewerLocation;
    allSellerLocations = Array.isArray(data.locations) ? data.locations : allSellerLocations;
    fillSellerLocationOptions(allSellerLocations, viewerLocation);
    updateLocationStatus();

    const nearbyNote = data.nearby
      ? (data.nearbyFallback
        ? ' · aho uri ntabwo ubizi - abacuruzi b' + "'" + 'aho wakiriye'
        : ` · ${data.radiusKm} km`)
      : '';
    setResultInfo('sellerResultInfo', `${allSellers.length} ${t('client.sellers')} ${t('client.found', 'bibonetse')}${viewerLocation ? ' · ' + viewerLocation : ''}${nearbyNote}`);

    if (allSellers.length === 0) {
      grid.innerHTML = '';
      if (empty) empty.classList.remove('hidden');
    } else {
      if (empty) empty.classList.add('hidden');
      grid.innerHTML = allSellers.map(renderSellerCard).join('');
    }
  } catch (err) {
    console.error(err);
    grid.innerHTML = errorBlock(t('common.error', 'Ntabwo twabashije kurura abacuruzi. Gerageza nyuma.'));
    if (empty) empty.classList.add('hidden');
  }
  if (window.IconLoader) window.IconLoader.apply(grid);
}

function renderSellerCard(s) {
  const initial = (s.businessName || s.name || '?').charAt(0).toUpperCase();
  const typeLabel = s.businessType ? s.businessType.charAt(0).toUpperCase() + s.businessType.slice(1) : 'Umucuruzi';
  const productCount = s._count && s._count.products != null ? s._count.products : (s.productCount || 0);
  const waLink = s.whatsappUrl || (s.phone ? `https://wa.me/${String(s.phone).replace(/[^0-9]/g, '')}` : '#');
  const following = Boolean(s.followedByMe || followedSellerIds.has(s.id));
  const canFollow = s.id && (!currentUser || s.id !== currentUser.id);
  const distance = formatDistance(s.distanceKm);
  const distanceBadge = distance
    ? `<span class="inline-block px-2 py-0.5 bg-sky-100 text-sky-700 text-[10px] font-bold rounded-full flex items-center gap-1"><i data-icon="mapPin" class="w-3 h-3"></i>${escapeHtml(distance)}</span>`
    : '';
  const telLink = s.phone ? `tel:${String(s.phone).replace(/[^\d+]/g, '')}` : '';
  const mailLink = s.email ? `mailto:${s.email}` : '';

  return `
    <div class="feature-card flex flex-col !p-0 overflow-hidden cursor-pointer" onclick="openSellerModal('${escapeHtml(s.id)}')">
      <div class="p-5 flex flex-col flex-1">
        <div class="flex items-center gap-3 mb-3">
          ${s.avatar
            ? `<img src="${escapeHtml(s.avatar)}" class="w-14 h-14 rounded-full object-cover border-2 border-green-200">`
            : `<div class="w-14 h-14 bg-brand-600 text-white rounded-full flex items-center justify-center font-bold text-xl">${escapeHtml(initial)}</div>`}
          <div class="min-w-0 flex-1">
            <h3 class="font-bold text-gray-800 truncate">${escapeHtml(s.businessName || s.name)}</h3>
            <p class="text-xs text-gray-400 truncate">${escapeHtml(s.name || '')}</p>
            <div class="flex items-center gap-1.5 mt-1 flex-wrap">
              <span class="inline-block px-2 py-0.5 bg-green-100 text-green-700 text-xs font-semibold rounded-full">${escapeHtml(typeLabel)}</span>
              ${s.sameLocation ? '<span class="inline-block px-2 py-0.5 bg-emerald-100 text-emerald-700 text-[10px] font-bold rounded-full">Near you</span>' : ''}
              ${distanceBadge}
            </div>
          </div>
          ${canFollow ? `<button onclick="event.stopPropagation();toggleFollowSeller('${escapeHtml(s.id)}', this)" data-follow-seller="${escapeHtml(s.id)}"
            class="flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition ${following ? 'bg-white text-slate-700 border border-slate-300' : 'bg-slate-900 text-white hover:bg-slate-800'}">
            ${following ? 'Following' : 'Follow'}
          </button>` : ''}
        </div>
        <div class="space-y-1 text-sm text-gray-500 mb-3">
          <p class="flex items-center gap-1.5"><i data-icon="mapPin" class="text-gray-400 w-4 h-4"></i> ${escapeHtml(s.location || 'Aho atuye')}${distance ? ` <span class="text-sky-600 font-semibold">(${escapeHtml(distance)})</span>` : ''}</p>
          <p class="flex items-center gap-1.5 truncate"><i data-icon="phone" class="text-gray-400 w-4 h-4"></i> ${escapeHtml(s.phone || 'N/A')}</p>
          <p class="flex items-center gap-1.5 truncate"><i data-icon="message" class="text-gray-400 w-4 h-4"></i> ${escapeHtml(s.email || 'N/A')}</p>
          <p class="flex items-center gap-1.5"><i data-icon="box" class="text-gray-400 w-4 h-4"></i> ${t('client.products')}: ${productCount} &nbsp;·&nbsp; <i data-icon="users" class="text-gray-400 w-4 h-4"></i> ${Number(s.followerCount || 0)} followers</p>
        </div>
        <div class="mt-auto flex gap-2">
          <button onclick="event.stopPropagation();openSellerModal('${escapeHtml(s.id)}')" class="flex-1 bg-brand-500 hover:bg-brand-600 text-white text-sm font-semibold py-2 rounded-lg transition">
            <i data-icon="eye" class="w-4 h-4 inline"></i> ${t('client.viewProfile', 'Reba profile')}
          </button>
          ${telLink ? `<a href="${escapeHtml(telLink)}" onclick="event.stopPropagation()" class="w-10 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition" title="Vugana kuri telefone"><i data-icon="phone" class="w-4 h-4"></i></a>` : ''}
          ${mailLink ? `<a href="${escapeHtml(mailLink)}" onclick="event.stopPropagation()" class="w-10 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition" title="Ohereza email"><i data-icon="message" class="w-4 h-4"></i></a>` : ''}
          <a href="${escapeHtml(waLink)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" class="flex-1 flex items-center justify-center gap-1 bg-green-500 hover:bg-green-600 text-white text-sm font-semibold py-2 rounded-lg transition">
            <i data-icon="whatsapp" class="w-4 h-4"></i> WhatsApp
          </a>
        </div>
      </div>
    </div>`;
}

function searchSellers() {
  fetchSellers();
}

function searchProducts() {
  fetchProducts();
}

// -------------------------------------------------
// 4. VIEW TOGGLE (products <-> sellers <-> favorites <-> help)
// -------------------------------------------------
let currentView = 'products';

function switchView(view) {
  currentView = view;

  const tabs = {
    'products': document.getElementById('tab-products'),
    'following': document.getElementById('tab-following'),
    'sellers': document.getElementById('tab-sellers'),
    'favorites': document.getElementById('tab-favorites'),
    'orders': document.getElementById('tab-orders'),
    'people': document.getElementById('tab-people'),
    'help': document.getElementById('tab-help')
  };

  Object.keys(tabs).forEach(key => {
    const tab = tabs[key];
    if (!tab) return;
    const active = key === view;
    tab.className = 'px-5 py-2.5 rounded-xl font-bold transition ' +
      (active ? 'bg-brand-500 text-white shadow' : 'bg-white/10 text-white hover:bg-white/20');
  });

  const views = {
    'products': document.getElementById('view-products'),
    'following': document.getElementById('view-following'),
    'sellers': document.getElementById('view-sellers'),
    'favorites': document.getElementById('view-favorites'),
    'orders': document.getElementById('view-orders'),
    'people': document.getElementById('view-people'),
    'help': document.getElementById('view-help')
  };
  Object.keys(views).forEach(key => {
    const v = views[key];
    if (v) v.classList.toggle('hidden', key !== view);
  });

  const searches = {
    'products': document.getElementById('productsSearch'),
    'sellers': document.getElementById('sellersSearch'),
    'favorites': null,
    'orders': null,
    'people': null,
    'help': document.getElementById('helpSearch')
  };
  Object.keys(searches).forEach(key => {
    const el = searches[key];
    if (el) el.classList.toggle('hidden', key !== view);
  });

  // Hide category pills outside products and reset stale filter state
  const catBtns = document.getElementById('categoryButtons');
  if (catBtns) catBtns.classList.toggle('hidden', view !== 'products');
  if (view !== 'products') {
    const sel = document.getElementById('categorySelect');
    if (sel && sel.value) sel.value = '';
    const active = document.querySelector('.category-btn.active');
    if (active) active.classList.remove('active');
    const all = document.querySelector('.category-btn[data-category="All"]');
    if (all) all.classList.add('active');
  }

  // The location tools belong to the products and merchants views.
  const locationBar = document.getElementById('sellersLocationBar');
  if (locationBar) {
    locationBar.classList.toggle('hidden', view !== 'sellers' && view !== 'products');
    if (view === 'sellers' || view === 'products') updateLocationStatus();
  }

  if (view === 'products') fetchProducts();
  else if (view === 'following') fetchFollowingFeed();
  else if (view === 'sellers') fetchSellers();
  else if (view === 'favorites') fetchFavorites();
  else if (view === 'orders') fetchMyOrders();
  else if (view === 'people') fetchPeople();
  else if (view === 'help' && window.renderHelp && !document.querySelector('#view-help .help-card')) renderHelp();
}

function retryCurrentView() {
  if (currentView === 'sellers') fetchSellers();
  else if (currentView === 'following') fetchFollowingFeed();
  else if (currentView === 'favorites') fetchFavorites();
  else if (currentView === 'orders') fetchMyOrders();
  else if (currentView === 'help' && window.renderHelp) renderHelp();
  else fetchProducts();
}

// -------------------------------------------------
// 2.5 CATEGORY FILTER BUTTONS
// -------------------------------------------------
function initCategoryButtons() {
  const container = document.getElementById('categoryButtons');
  if (!container) return;
  container.innerHTML = '<div class="flex flex-wrap gap-2">' + CATEGORIES.map(cat => `
    <button data-category="${cat}" class="category-btn px-4 py-2 rounded-full text-sm font-semibold transition ${cat === 'All' ? 'active bg-blue-600 text-white' : 'bg-white/20 text-white hover:bg-white/30'}">
      ${cat === 'All' ? t('client.all', 'Byose') : cat}
    </button>`).join('') + '</div>';

  container.querySelectorAll('.category-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.category-btn').forEach(b => {
        b.className = 'category-btn px-4 py-2 rounded-full text-sm font-semibold transition bg-white/20 text-white hover:bg-white/30';
      });
      btn.className = 'category-btn active px-4 py-2 rounded-full text-sm font-semibold transition bg-blue-600 text-white';
      fetchProducts();
    });
  });
}

// -------------------------------------------------
// 3. SELLER DETAIL MODAL
// -------------------------------------------------
async function openSellerModal(id) {
  const modal = document.getElementById('sellerModal');
  const body = document.getElementById('sellerModalBody');
  if (!modal || !body) return;
  body.innerHTML = '<div class="text-center py-10 text-gray-400"><i data-icon="spinner" class="animate-spin text-3xl inline"></i></div>';
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  try {
    const res = await fetch('/api/client/sellers/' + encodeURIComponent(id));
    if (!res.ok) throw new Error('Not found');
    const data = await res.json();
    const seller = data.seller;
    if (!seller) throw new Error('Empty');

    const items = seller.products || [];
    const initial = (seller.businessName || seller.name || '?').charAt(0).toUpperCase();
    const waLink = seller.phone ? `https://wa.me/${String(seller.phone).replace(/[^0-9]/g, '')}` : '#';
    const sellerSafe = (seller.businessName || seller.name || '').replace(/'/g, '');
    const distance = formatDistance(seller.distanceKm);
    const telLink = seller.phone ? `tel:${String(seller.phone).replace(/[^\d+]/g, '')}` : '';
    const mailLink = seller.email ? `mailto:${seller.email}` : '';
    const following = Boolean(seller.followedByMe || followedSellerIds.has(seller.id));
    const canFollow = seller.id && (!currentUser || seller.id !== currentUser.id);
    const productCount = seller.productCount != null ? seller.productCount : items.length;
    const joined = seller.createdAt
      ? new Date(seller.createdAt).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
      : '';

    body.innerHTML = `
      <div class="text-center mb-5">
        ${seller.avatar
          ? `<img src="${escapeHtml(seller.avatar)}" class="w-24 h-24 rounded-full object-cover border-4 border-green-200 mx-auto mb-3">`
          : `<div class="w-24 h-24 bg-brand-600 text-white rounded-full flex items-center justify-center text-3xl font-bold mx-auto mb-3">${escapeHtml(initial)}</div>`}
        <h2 class="text-2xl font-bold text-gray-800">${escapeHtml(seller.businessName || seller.name)}</h2>
        <p class="text-sm text-gray-500">${escapeHtml(seller.name || '')}</p>
        <div class="flex items-center justify-center gap-2 mt-2 flex-wrap">
          ${seller.businessType ? `<span class="px-3 py-1 bg-green-100 text-green-700 text-xs font-semibold rounded-full">${escapeHtml(seller.businessType)}</span>` : ''}
          ${distance ? `<span class="px-3 py-1 bg-sky-100 text-sky-700 text-xs font-semibold rounded-full flex items-center gap-1"><i data-icon="mapPin" class="w-3 h-3"></i>${escapeHtml(distance)} away</span>` : ''}
          ${seller.sameLocation ? '<span class="px-3 py-1 bg-emerald-100 text-emerald-700 text-xs font-semibold rounded-full">Near you</span>' : ''}
        </div>
        <div class="flex items-center justify-center gap-4 mt-3 text-xs text-gray-500">
          <span><strong class="text-gray-800">${productCount}</strong> ${t('client.products', 'ibicuruzwa')}</span>
          <span><strong class="text-gray-800">${Number(seller.followerCount || 0)}</strong> followers</span>
          ${joined ? `<span>Member since ${escapeHtml(joined)}</span>` : ''}
        </div>
      </div>

      <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4 mb-4">
        <h3 class="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2"><i data-icon="phone" class="w-4 h-4 text-slate-400"></i> Contact info</h3>
        <div class="space-y-2 text-sm text-slate-600">
          <p class="flex items-center gap-2 truncate"><i data-icon="mapPin" class="text-slate-400 w-4 h-4 flex-shrink-0"></i> ${escapeHtml(seller.location || 'Kigali, Rwanda')}${distance ? ` <span class="text-sky-600 font-semibold">(${escapeHtml(distance)})</span>` : ''}</p>
          <p class="flex items-center gap-2 truncate"><i data-icon="phone" class="text-slate-400 w-4 h-4 flex-shrink-0"></i> ${telLink ? `<a href="${escapeHtml(telLink)}" class="text-brand-600 font-semibold hover:underline">${escapeHtml(seller.phone)}</a>` : escapeHtml(seller.phone || 'N/A')}</p>
          <p class="flex items-center gap-2 truncate"><i data-icon="message" class="text-slate-400 w-4 h-4 flex-shrink-0"></i> ${mailLink ? `<a href="${escapeHtml(mailLink)}" class="text-brand-600 font-semibold hover:underline">${escapeHtml(seller.email)}</a>` : escapeHtml(seller.email || 'N/A')}</p>
        </div>
        <div class="flex gap-2 mt-3 flex-wrap">
          ${telLink ? `<a href="${escapeHtml(telLink)}" class="flex-1 min-w-[110px] flex items-center justify-center gap-1 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold py-2.5 rounded-xl transition"><i data-icon="phone" class="w-4 h-4"></i> Call</a>` : ''}
          ${mailLink ? `<a href="${escapeHtml(mailLink)}" class="flex-1 min-w-[110px] flex items-center justify-center gap-1 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold py-2.5 rounded-xl transition"><i data-icon="message" class="w-4 h-4"></i> Email</a>` : ''}
          <a href="${escapeHtml(waLink)}" target="_blank" rel="noopener" class="flex-1 min-w-[110px] flex items-center justify-center gap-1 bg-green-500 hover:bg-green-600 text-white text-xs font-bold py-2.5 rounded-xl transition">
            <i data-icon="whatsapp" class="w-4 h-4"></i> WhatsApp
          </a>
        </div>
      </div>

      <div class="flex gap-2 mb-5">
        ${items.length > 0 ? `<button onclick="openChat('${escapeHtml(items[0].id)}', '${escapeHtml(sellerSafe)}');closeSellerModal()" class="flex-1 flex items-center justify-center gap-1 bg-brand-500 hover:bg-brand-600 text-white text-sm font-bold py-2.5 rounded-xl transition">
          <i data-icon="chat" class="w-4 h-4"></i> ${t('client.chat', 'Chat')}
        </button>` : `<button class="flex-1 flex items-center justify-center gap-1 bg-gray-300 text-white text-sm font-bold py-2.5 rounded-xl" disabled>
          <i data-icon="chat" class="w-4 h-4"></i> ${t('client.chat', 'Chat')}
        </button>`}
        ${canFollow ? `<button onclick="toggleFollowSeller('${escapeHtml(seller.id)}', this)" data-follow-seller="${escapeHtml(seller.id)}" class="flex-1 px-3 py-2.5 rounded-xl text-sm font-bold transition ${following ? 'bg-white text-slate-700 border border-slate-300' : 'bg-slate-900 text-white hover:bg-slate-800'}">
          ${following ? 'Following' : 'Follow'}
        </button>` : ''}
      </div>

      <div class="border-t pt-4">
        <h3 class="font-bold text-gray-800 mb-3 flex items-center gap-2"><i data-icon="box"></i> ${t('client.products')} (${items.length})</h3>
        ${items.length === 0 ? `<p class="text-gray-400 text-sm">${t('client.noProducts', 'Nta gicuruzwa kiboneka ubu.')}</p>` : `
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-72 overflow-y-auto">
            ${items.map(item => {
              const pImg = item.imageUrl || (item.media && item.media.imageUrl) || '';
              const pVideo = item.videoUrl || (item.media && item.media.videoUrl) || '';
              const media = pImg
                ? `<img src="${escapeHtml(pImg)}" class="w-full h-24 object-cover rounded-lg" onerror="this.style.display='none'">`
                : (pVideo
                  ? `<video src="${escapeHtml(pVideo)}" class="w-full h-24 object-cover rounded-lg bg-black" controls preload="metadata"></video>`
                  : `<div class="w-full h-24 rounded-lg bg-slate-100 text-slate-400 flex items-center justify-center"><i data-icon="box" class="w-7 h-7"></i></div>`);
              return `<button type="button" onclick="closeSellerModal();openProductDetail('${escapeHtml(item.id)}')" class="text-left bg-gray-50 rounded-xl p-2 hover:bg-gray-100 transition">
                  ${media}
                  <p class="font-semibold text-gray-800 text-xs mt-2 truncate">${escapeHtml(item.name)}</p>
                  <div class="flex items-center justify-between gap-1 mt-0.5">
                    ${item.price != null ? `<span class="font-bold text-green-700 text-xs">${Number(item.price).toLocaleString()} RWF</span>` : '<span class="text-[10px] text-gray-400">Price on request</span>'}
                    ${pVideo ? '<span class="text-[10px] text-red-500 font-bold">Video</span>' : ''}
                  </div>
                </button>`;
            }).join('')}
          </div>`}
      </div>`;
  } catch (err) {
    console.error(err);
    body.innerHTML = `<div class="text-center py-10 text-red-500"><p>${t('common.error', 'Byanze gushakisha umucuruzi.')}</p></div>`;
  }
  if (window.IconLoader) window.IconLoader.apply(body);
}

function closeSellerModal() {
  const modal = document.getElementById('sellerModal');
  if (modal) modal.classList.add('hidden');
  document.body.style.overflow = '';
}

// -------------------------------------------------
// 6. LIVE CHAT WIDGET (Socket.io)
// -------------------------------------------------
function isMineMessage(m) {
  if (currentUser && currentUser.id && m.fromId) return m.fromId === currentUser.id;
  const name = m.fromName || m.name || '';
  return name !== '' && name === chatFromName;
}

function initSocket() {
  if (typeof window.io !== 'function') {
    console.warn('Socket.io not loaded; chat unavailable.');
    return;
  }
  try {
    if (window.PBLive) {
      window.PBLive.connect();
      socket = window.PBLive.getSocket();
      if (!socket) return;
    } else {
      const token = localStorage.getItem('token') || '';
      socket = io({ auth: { token } });
    }

    socket.on('connect', () => {
      console.log('[CHAT] Connected:', socket.id);
      socket.emit('join', { room: 'global' });
      // Flush any messages queued while offline
      while (pendingChatMessages.length) {
        const p = pendingChatMessages.shift();
        socket.emit('chat:send', p);
      }
    });

    socket.on('chat:message', (msg) => {
      appendMessage(msg, isMineMessage(msg));
    });

    // Live alerts and order updates from the server.
    socket.on('notification:new', (payload) => {
      pushLiveNotification(payload);
    });

    socket.on('order:update', (payload) => {
      applyOrderUpdate(payload);
    });

    socket.on('chat:history', (history) => {
      const box = document.getElementById('chatMessages');
      if (!box) return;
      box.innerHTML = (history && history.length)
        ? history.map(m => renderMsgHtml(m, isMineMessage(m), currentRoom === 'global')).join('')
        : `<p class="text-center text-xs text-gray-400 py-4">${t('client.noMessages', 'Nta ubutumwa ubu. Andika bwa mbere!')}</p>`;
      box.scrollTop = box.scrollHeight;
    });

    socket.on('disconnect', () => console.warn('[CHAT] Disconnected.'));
    socket.on('connect_error', (err) => console.error('[CHAT] Connect error:', err.message));
  } catch (err) {
    console.error('[CHAT] init failed:', err);
  }
}

function toggleChat() {
  const win = document.getElementById('chatWindow');
  if (!win) return;
  const hidden = win.classList.toggle('hidden');
  if (!hidden && currentRoom && socket) {
    socket.emit('chat:history', { room: currentRoom });
  }
}

function openChat(room, sellerName) {
  currentRoom = room;
  const label = document.getElementById('chatSellerLabel');
  if (label) label.textContent = sellerName ? `${t('client.talkingTo', 'Vugana na')} ${sellerName}` : 'Live Chat';
  const win = document.getElementById('chatWindow');
  if (win) win.classList.remove('hidden');
  if (socket) {
    socket.emit('join', { room });
    socket.emit('chat:history', { room });
  }
  setTimeout(() => {
    const input = document.getElementById('chatInput');
    if (input) input.focus();
  }, 100);
}

function closeChat() {
  const win = document.getElementById('chatWindow');
  if (win) win.classList.add('hidden');
}

function openGlobalChat() {
  currentRoom = 'global';
  const label = document.getElementById('chatSellerLabel');
  if (label) label.textContent = 'Ikiganiro rusange - Abakoresha bose';
  const win = document.getElementById('chatWindow');
  if (win) win.classList.remove('hidden');
  if (socket) {
    socket.emit('join', { room: 'global' });
    socket.emit('chat:history', { room: 'global' });
  }
  setTimeout(() => {
    const input = document.getElementById('chatInput');
    if (input) input.focus();
  }, 100);
}
function sendChat() {
  const input = document.getElementById('chatInput');
  if (!input) return;
  const text = input.value.trim();
  const att = chatPendingAttachment;
  if (!text && !att) return;
  if (!currentRoom) return;

  const payload = {
    room: currentRoom,
    fromId: currentUser ? currentUser.id : null,
    fromName: currentUser ? currentUser.name : chatFromName,
    fromRole: currentUser ? (currentUser.role || 'CLIENT') : 'CLIENT',
    avatar: currentUser ? (currentUser.avatar || '') : '',
    text: text || '',
    attachment: att || null
  };

  if (!socket || !socket.connected) {
    // Queue the message and show it locally so nothing is lost
    pendingChatMessages.push(payload);
    appendMessage({ ...payload, time: new Date().toISOString(), pending: true }, true);
    input.value = '';
    chatPendingAttachment = null;
    updateChatPref();
    input.focus();
    notify(t('client.chatPending', 'Ubutumwa bwabitswe. Bizoherezwa iyo connection igarutse.'), 'success');
    return;
  }

  socket.emit('chat:send', payload);
  appendMessage({ ...payload, time: new Date().toISOString() }, true);
  input.value = '';
  chatPendingAttachment = null;
  updateChatPref();
  input.focus();
}

let chatPendingAttachment = null;
let chatRecorder = null;
let chatRecordingStart = 0;
let chatRecorderTimer = null;
let chatMicStream = null;

function updateChatPref() {
  const el = document.getElementById('chatPref');
  if (!el) return;
  let html = '';
  if (chatPendingAttachment) {
    const label = chatPendingAttachment.type === 'image' ? 'Ifoto' : (chatPendingAttachment.type === 'video' ? 'Video' : (chatPendingAttachment.type === 'file' ? 'PDF' : 'Ijwi'));
    html = `<span class="chat-pref-chip">${label} <b>${escapeHtml(chatPendingAttachment.name || '')}</b>
      <button type="button" onclick="clearChatAttachment()" class="chat-pref-x" title="Kuraho">&times;</button></span>`;
  }
  el.innerHTML = html;
  el.style.display = html ? 'flex' : 'none';
}

function clearChatAttachment() {
  chatPendingAttachment = null;
  updateChatPref();
}

function pickChatFile() {
  const fi = document.getElementById('chatFile');
  if (!fi) return;
  fi.onchange = async () => {
    const f = fi.files && fi.files[0];
    fi.value = '';
    if (!f) return;
    try {
      const el = document.getElementById('chatPref');
      if (el) { el.innerHTML = '<span class="chat-pref-chip">Kupakira...</span>'; el.style.display = 'flex'; }
      const data = await uploadChatFile(f);
      chatPendingAttachment = { type: data.type, url: data.url, name: f.name || '' };
      updateChatPref();
    } catch (err) {
      const el = document.getElementById('chatPref');
      if (el) {
        el.innerHTML = '<span class="chat-pref-chip chat-pref-err">' + escapeHtml(err.message || 'Byanze kupakira') + '</span>';
        el.style.display = 'flex';
        setTimeout(updateChatPref, 2500);
      }
    }
  };
  fi.click();
}

async function uploadChatFile(file) {
  const body = new FormData();
  body.append('file', file);
  const token = localStorage.getItem('token') || '';
  const res = await fetch('/api/upload/chat', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + token },
    body
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Upload ntibyakunze');
  return data;
}

function chatFmtDur(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

function toggleChatRecording() {
  if (chatRecorder) { try { chatRecorder.stop(); } catch (e) { } return; }
  navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
    chatMicStream = stream;
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4'];
    const mime = candidates.find(x => window.MediaRecorder && MediaRecorder.isTypeSupported(x)) || '';
    chatRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    const chunks = [];
    chatRecorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    chatRecorder.onstop = async () => {
      clearInterval(chatRecorderTimer);
      const duration = Math.round((Date.now() - chatRecordingStart) / 1000);
      const type = (chatRecorder.mimeType || '').split(';')[0] || 'audio/webm';
      const blob = new Blob(chunks, { type });
      const ext = type.indexOf('mp4') !== -1 ? 'm4a' : (type.indexOf('ogg') !== -1 ? 'ogg' : 'webm');
      const file = new File([blob], 'ijwi-' + Date.now() + '.' + ext, { type });
      chatRecorder = null;
      if (chatMicStream) { chatMicStream.getTracks().forEach(t => t.stop()); chatMicStream = null; }
      const el = document.getElementById('chatPref');
      if (el) { el.innerHTML = '<span class="chat-pref-chip">Kupakira ijwi...</span>'; el.style.display = 'flex'; }
      try {
        const data = await uploadChatFile(file);
        if (currentRoom && socket) {
          const payload = {
            room: currentRoom,
            fromId: currentUser ? currentUser.id : null,
            fromName: currentUser ? currentUser.name : chatFromName,
            fromRole: currentUser ? (currentUser.role || 'CLIENT') : 'CLIENT',
            avatar: currentUser ? (currentUser.avatar || '') : '',
            text: '',
            attachment: { type: 'audio', url: data.url, name: file.name, duration }
          };
          socket.emit('chat:send', payload);
          appendMessage({ ...payload, time: new Date().toISOString() }, true);
        }
        updateChatPref();
      } catch (err) {
        const el = document.getElementById('chatPref');
        if (el) {
          el.innerHTML = '<span class="chat-pref-chip chat-pref-err">' + escapeHtml(err.message || 'Byanze') + '</span>';
          el.style.display = 'flex';
          setTimeout(updateChatPref, 2500);
        }
      }
    };
    chatRecordingStart = Date.now();
    chatRecorder.start();
    const el = document.getElementById('chatPref');
    if (el) {
      el.innerHTML = '<span class="chat-pref-chip chat-pref-rec"><span class="rec-dot"></span> Kurekora... <b>0:00</b> <button type="button" onclick="toggleChatRecording()" class="chat-pref-x">Reka</button></span>';
      el.style.display = 'flex';
    }
    chatRecorderTimer = setInterval(() => {
      const el = document.getElementById('chatPref');
      if (el) {
        const b = el.querySelector('.chat-pref-rec b');
        if (b) b.textContent = chatFmtDur(Math.round((Date.now() - chatRecordingStart) / 1000));
      }
    }, 1000);
  }).catch((err) => {
    console.error('Mic:', err);
    const el = document.getElementById('chatPref');
    if (el) {
      el.innerHTML = '<span class="chat-pref-chip chat-pref-err">Ntabwo mike ikorana</span>';
      el.style.display = 'flex';
      setTimeout(updateChatPref, 2500);
    }
  });
}

function avatarBubble(name, avatarUrl, size) {
  size = size || 22;
  if (avatarUrl) {
    return '<img src="' + escapeHtml(avatarUrl) + '" style="width:' + size + 'px;height:' + size + 'px;border-radius:50%;object-fit:cover;flex-shrink:0">';
  }
  const letter = (name && name.charAt(0)) ? name.charAt(0).toUpperCase() : '?';
  return '<div style="width:' + size + 'px;height:' + size + 'px;border-radius:50%;background:#3b82f6;color:#fff;display:flex;align-items:center;justify-content:center;font-size:' + Math.floor(size * 0.5) + 'px;font-weight:700;flex-shrink:0">' + escapeHtml(letter) + '</div>';
}

function chatAttachmentHtml(att) {
  if (!att || att.url === undefined) return '';
  const url = att.url;
  if (att.type === 'image') {
    return '<div class="chat-media-wrap pb-open-media" data-type="image" data-url="' + escapeHtml(url) + '" data-name="' + escapeHtml(att.name || '') + '" title="Rambura ifoto">'
      + '<img src="' + escapeHtml(url) + '" class="chat-media chat-media-img" loading="lazy" style="max-width:230px;max-height:230px">'
      + '<span class="chat-media-zoom"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-4.35-4.35M11 8v6m-3-3h6m3-8a7 7 0 11-14 0 7 7 0 0114 0z"/></svg></span>'
      + '</div>';
  }
  if (att.type === 'video') {
    return '<div class="chat-media-wrap" title="Kina video">'
      + '<video src="' + escapeHtml(url) + '" class="chat-media chat-media-video" controls preload="metadata" playsinline style="max-width:230px;max-height:200px"></video>'
      + '<button type="button" class="chat-media-zoom pb-open-media" data-type="video" data-url="' + escapeHtml(url) + '" data-name="' + escapeHtml(att.name || '') + '" title="Kina mu bwinshi"><svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button>'
      + '</div>';
  }
  if (att.type === 'audio') {
    const dur = typeof att.duration === 'number' ? ' <span class="chat-audio-dur">' + chatFmtDur(att.duration) + '</span>' : '';
    return '<div class="chat-audio-wrap"><audio src="' + escapeHtml(url) + '" class="chat-media chat-media-audio" controls preload="metadata"></audio>' + dur + '</div>';
  }
  if (att.type === 'file') {
    return '<a href="' + escapeHtml(url) + '" target="_blank" download class="chat-file-attach flex items-center gap-2 p-2 rounded-lg border border-gray-200 hover:bg-gray-50 transition text-sm text-gray-700" style="max-width:260px"><svg class="w-5 h-5 text-red-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg><span class="truncate">' + escapeHtml(att.name || 'Document.pdf') + '</span></a>';
  }
  return '';
}

function openChatMedia(type, url, name) {
  let viewer = document.getElementById('pbMediaViewerClient');
  if (!viewer) {
    viewer = document.createElement('div');
    viewer.id = 'pbMediaViewerClient';
    viewer.className = 'pb-media-viewer';
    viewer.style.display = 'none';
    viewer.innerHTML = '<button class="pb-media-close" type="button" title="Funga">&times;</button><div class="pb-media-stage"></div>';
    document.body.appendChild(viewer);
    viewer.querySelector('.pb-media-close').addEventListener('click', (e) => { e.stopPropagation(); closeChatMedia(); });
    viewer.addEventListener('click', () => closeChatMedia());
  }
  const stage = viewer.querySelector('.pb-media-stage');
  let inner = '';
  if (type === 'image') {
    inner = '<img src="' + escapeHtml(url) + '" alt="' + escapeHtml(name || '') + '">';
  } else if (type === 'video') {
    inner = '<video src="' + escapeHtml(url) + '" controls autoplay playsinline></video>';
  }
  stage.innerHTML = inner;
  viewer.style.display = 'flex';
}

function closeChatMedia() {
  const viewer = document.getElementById('pbMediaViewerClient');
  if (!viewer) return;
  viewer.style.display = 'none';
  const stage = viewer.querySelector('.pb-media-stage');
  if (stage) stage.innerHTML = '';
}

function renderMsgHtml(msg, mine) {
  const ts = msg.time ? new Date(msg.time) : new Date();
  const time = ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const senderName = msg.fromName || msg.name || '';
  const roleTag = msg.fromRole === 'ADMIN' ? 'Admin' : (msg.fromRole === 'SELLER' ? 'Umucuruzi' : 'Umukiriya');
  return `
    <div class="chat-message ${mine ? 'sent' : 'received'}" style="display:flex;gap:8px;align-items:flex-start">
      ${avatarBubble(senderName, msg.avatar)}
      <div class="min-w-0 flex-1">
        <p class="text-xs font-semibold ${mine ? 'text-blue-100' : 'text-gray-400'} mb-0.5">${escapeHtml(senderName)} <span class="opacity-70">${escapeHtml(roleTag)}</span></p>
        ${msg.text ? `<p>${escapeHtml(msg.text)}</p>` : ''}
        ${chatAttachmentHtml(msg.attachment)}
        <p class="text-[10px] ${mine ? 'text-blue-100' : 'text-gray-400'} text-right mt-0.5">${time}</p>
      </div>
    </div>`;
}

function appendMessage(msg, mine) {
  const box = document.getElementById('chatMessages');
  if (!box) return;
  const placeholder = box.querySelector('p.text-center');
  if (placeholder) placeholder.remove();
  box.insertAdjacentHTML('beforeend', renderMsgHtml(msg, mine));
  box.scrollTop = box.scrollHeight;
}

function setupChatEvents() {
  const input = document.getElementById('chatInput');
  if (input) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendChat();
      }
    });
  }
  const chatWin = document.getElementById('chatWindow');
  if (chatWin) {
    chatWin.addEventListener('click', (e) => {
      const t = e.target.closest('.pb-open-media');
      if (t && t.dataset.url) {
        e.preventDefault();
        e.stopPropagation();
        openChatMedia(t.dataset.type, t.dataset.url, t.dataset.name);
      }
    });
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeChatMedia(); });
}

// -------------------------------------------------
// 7. HELP PAGE SECTION
// -------------------------------------------------
function helpFaqs() {
  return [
    { q: t('faq.q1', 'Nigute mfungura konte?'), a: t('faq.a1', 'Ushobora kwiyandikisha ku rubuga rwacu muri masegonda make. Uzahabwa iminsi 7 y\'akadomo ku gusohora no gukoresha byose ku buntu.') },
    { q: t('faq.q2', 'Nigute inshyiye ibicuruzwa byange?'), a: t('faq.a2', 'Injira kuri dashboard, kanda kuri "Products", hanyuma bika amafoto n\'ibisobanuro by\'igicuruzwa cyawe.') },
    { q: t('faq.q3', 'Nigute nakoresha Mobile Money?'), a: t('faq.a3', 'Turakiranira Paypack (MTN MoMo na Airtel Money). Ushobora kwishyura no kwakira ukoresheje numero yawe ya mobile money.') },
    { q: t('faq.q4', 'Ese amafoto yange nkomeza he?'), a: t('faq.a4', 'Amafoto n\'amakuru byawe bibitswe neza kandi ntibegera. Tureka iyi makuru cyane.') }
  ];
}

function renderHelp() {
  const view = document.getElementById('view-help');
  if (!view) return;

  fetch('/api/client/settings')
    .then(res => res.json())
    .then(data => {
      const map = {};
      (data.settings || []).forEach(s => { map[s.key] = s.value; });
      const adminPhone = map.supportPhone || map.contactPhone || map.phone || '';

      view.innerHTML = `
        <div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
          <div class="text-center mb-8">
            <h2 class="text-3xl font-extrabold text-gray-800">${t('nav.help', 'Ubufasha')}</h2>
            <p class="text-gray-500 mt-2">${t('help.subtitle', 'Ushobora kutwandikira cyangwa kutuvugira. Turi hano kuguha umusaruro!')}</p>
          </div>

          <!-- AI Assistant -->
          <div class="help-card mb-8 overflow-hidden">
            <div class="flex items-center justify-between mb-1">
              <h3 class="text-xl font-bold text-gray-800 flex items-center gap-2"><i data-icon="sparkles" class="text-brand-500"></i> Publistic AI <span class="ai-badge">AI</span></h3>
              <button onclick="clearAiChat()" class="text-xs font-bold text-gray-400 hover:text-gray-600 transition">${t('help.clearChat', 'Gusiba')}</button>
            </div>
            <p class="text-sm text-gray-500 mb-4">${t('help.aiSubtitle', 'Baza ikibazo cyose, Publistic AI izakubwira amakuru!')}</p>
            <div id="aiChatBox" class="ai-chat-box">
              <div id="aiMessages" class="ai-messages">
                <div class="ai-msg bot">${t('help.aiWelcome', 'Muraho! Ndi Publistic AI. Baza ikibazo cyawe, ndimo nkugira ubufasha!')}</div>
              </div>
              <div id="aiSuggs" class="ai-suggests">
                <button class="ai-chip" onclick="askAiSuggestion('Nigute mfungura konte kuri Publistic?')">${t('help.sug1', 'Nigute nda konte?')}</button>
                <button class="ai-chip" onclick="askAiSuggestion('Nigute ngupostar?')">${t('help.sug2', 'Nigute ngupostar?')}</button>
                <button class="ai-chip" onclick="askAiSuggestion('Nigute ngwishyuura kuri Mobile Money?')">${t('help.sug3', 'Nigute ngwishyuura?')}</button>
                <button class="ai-chip" onclick="askAiSuggestion('subscription igira amase?')">${t('help.sug4', 'Subscription igira amase?')}</button>
              </div>
              <div class="ai-input-row">
                <input id="aiQuestion" type="text" placeholder="${t('help.aiPlaceholder', 'Andika ikibazo cyawe...')}" class="flex-1" onkeydown="if(event.key==='Enter')sendAiQuestion()">
                <button onclick="sendAiQuestion()" id="aiSendBtn" class="ai-send" title="Ohereza">
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/></svg>
                </button>
              </div>
            </div>
          </div>

          <div class="grid md:grid-cols-2 gap-6 mb-10">
            <div class="help-card">
              <h3 class="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2"><i data-icon="message" class="text-brand-500"></i> ${t('help.sendForm', 'Tandikira')}</h3>
              <form id="helpForm" class="space-y-3">
                <input type="text" id="helpName" class="input-field" placeholder="${t('auth.register.name', 'Izina')}" required>
                <input type="email" id="helpEmail" class="input-field" placeholder="Email" required>
                <input type="text" id="helpSubject" class="input-field" placeholder="${t('help.subject', 'Ikibazo / Insanganyamatsiko')}">
                <textarea id="helpMessage" class="input-field" placeholder="${t('help.message', 'Ubutumwa bwawe...')}" required></textarea>
                <button type="submit" id="helpSubmit" class="btn-primary w-full justify-center">
                  <i data-icon="send"></i> ${t('common.submit', 'Ohereza')}
                </button>
              </form>
              <p id="helpStatus" class="hidden text-sm mt-3"></p>
            </div>

            <div class="space-y-6">
              ${adminPhone ? `
              <div class="help-card">
                <h3 class="text-xl font-bold text-gray-800 mb-3 flex items-center gap-2"><i data-icon="phone" class="text-brand-500"></i> ${t('footer.contact', 'Tuvugishe')}</h3>
                <p class="text-gray-600 mb-4">${t('help.callUs', 'Ushobora kutuvugira kuri telefon icyo gihe cyose.')}</p>
                <a href="tel:${escapeHtml(adminPhone)}" class="flex items-center gap-3 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold rounded-xl p-4 transition">
                  <i data-icon="phone" class="w-6 h-6"></i>
                  <span>${escapeHtml(adminPhone)}</span>
                </a>
              </div>` : ''}

              <div class="help-card">
                <h3 class="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2"><i data-icon="chat" class="text-brand-500"></i> ${t('help.faq', 'Ibibazo Bikunze Kubazwa')}</h3>
                ${helpFaqs().map(faq => `
                  <details class="faq-item">
                    <summary>${escapeHtml(faq.q)}</summary>
                    <p class="text-sm text-gray-600 mt-2 pt-2">${escapeHtml(faq.a)}</p>
                  </details>`).join('')}
              </div>
            </div>
          </div>
        </div>`;

      setupHelpForm();
    })
    .catch(err => {
      console.error(err);
      view.innerHTML = `<div class="text-center py-20 text-red-500"><p>${t('common.error', 'Byanze gusoma ifito.')}</p></div>`;
    });
  if (window.IconLoader) window.IconLoader.apply(view);
}

function setupHelpForm() {
  const form = document.getElementById('helpForm');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('helpSubmit');
    const status = document.getElementById('helpStatus');
    const name = document.getElementById('helpName').value.trim();
    const email = document.getElementById('helpEmail').value.trim();
    const subject = document.getElementById('helpSubject').value.trim();
    const message = document.getElementById('helpMessage').value.trim();

    if (!name || !email || !message) {
      status.className = 'text-sm mt-3 text-red-500';
      status.textContent = t('help.fillAll', 'Uzuza ameza yose asabwa.');
      status.classList.remove('hidden');
      return;
    }

    btn.disabled = true;
    btn.innerHTML = `<i data-icon="spinner" class="animate-spin"></i> ${t('common.loading', 'Birimo...')}`;

    try {
      const res = await fetch('/api/client/help', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, subject, message })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      status.className = 'text-sm mt-3 text-green-600 font-semibold';
      status.textContent = data.message || t('help.sent', 'Ubutumwa bwawe bwoherejwe!');
      status.classList.remove('hidden');
      form.reset();
    } catch (err) {
      console.error(err);
      status.className = 'text-sm mt-3 text-red-500';
      status.textContent = t('common.error', 'Byanze kohereza ubutumwa. Gerageza nyuma.');
      status.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `<i data-icon="send"></i> ${t('common.submit', 'Ohereza')}`;
      if (window.IconLoader) window.IconLoader.apply(btn.parentElement);
    }
  });
}

// -------------------------------------------------
// AI Assistant (in Help section)
// Remembers the conversation locally and on the server so follow-up questions
// ("and the price?", "translate that") keep context.
// -------------------------------------------------
var aiHelpHistory = [];
var AI_HELP_CONVO_KEY = 'pb_help_ai_convo_v1';

function aiHelpNewConversationId() {
  return 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function aiHelpStorageKey() {
  var scope = 'guest';
  try {
    if (currentUser) {
      scope = String(currentUser.id || currentUser.email || 'guest').replace(/[^A-Za-z0-9]/g, '').slice(0, 24) || 'guest';
    }
  } catch (e) { /* ignore */ }
  return AI_HELP_CONVO_KEY + '_' + scope;
}

function aiHelpConversationId() {
  var key = aiHelpStorageKey();
  try {
    var id = localStorage.getItem(key);
    if (id && /^[A-Za-z0-9_-]{6,80}$/.test(id)) return id;
  } catch (e) { /* storage blocked */ }
  var fresh = aiHelpNewConversationId();
  try { localStorage.setItem(key, fresh); } catch (e) { /* ignore */ }
  return fresh;
}

function aiHelpResetConversationId() {
  var fresh = aiHelpNewConversationId();
  try { localStorage.setItem(aiHelpStorageKey(), fresh); } catch (e) { /* ignore */ }
  return fresh;
}

function askAiSuggestion(q) {
  var input = document.getElementById('aiQuestion');
  if (input) { input.value = q; sendAiQuestion(); }
}

function clearAiChat() {
  var messages = document.getElementById('aiMessages');
  if (!messages) return;
  aiHelpHistory = [];
  aiHelpResetConversationId();
  messages.innerHTML = '<div class="ai-msg bot">' + (window.I18n && I18n.t ? I18n.t('help.aiWelcome', 'Muraho! Ndi Publistic AI. Baza ikibazo cyawe, ndimo nkugira ubufasha!') : 'Muraho! Ndi Publistic AI. Baza ikibazo cyawe, ndimo nkugira ubufasha!') + '</div>';
  var suggs = document.getElementById('aiSuggs');
  if (suggs) suggs.style.display = 'flex';
}

async function sendAiQuestion() {
  var input = document.getElementById('aiQuestion');
  var messages = document.getElementById('aiMessages');
  var btn = document.getElementById('aiSendBtn');
  var suggs = document.getElementById('aiSuggs');
  if (!input || !messages || !btn) return;
  var q = input.value.trim();
  if (!q) return;

  var lang = (window.I18n && typeof I18n.getLang === 'function') ? I18n.getLang() : 'rw';
  var esc = (window.escapeHtml || function (s) { return String(s || ''); });

  var priorTurns = aiHelpHistory.slice(-20);

  messages.innerHTML += '<div class="ai-msg user">' + esc(q) + '</div>';
  input.value = '';
  btn.disabled = true;
  btn.innerHTML = '<i data-icon="spinner" class="animate-spin"></i>';
  if (window.IconLoader) window.IconLoader.apply(btn);
  if (suggs) suggs.style.display = 'none';
  messages.innerHTML += '<div class="ai-msg bot ai-typing" id="aiTyping">' + t('help.aiTyping', '... nimo ndibona ...') + '</div>';
  messages.scrollTop = messages.scrollHeight;

  aiHelpHistory.push({ role: 'user', content: q });

  try {
    var res = await fetch('/api/ai/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: q,
        language: lang,
        history: priorTurns,
        conversationId: aiHelpConversationId(),
        page: { path: window.location.pathname, title: document.title }
      })
    });
    var data = await res.json();
    var typing = document.getElementById('aiTyping');
    var aiText = data.text || data.answer;
    var answer = (res.ok && data.success !== false && aiText) ? aiText : (data.error || t('help.aiError', 'Hari ikibazo cyabaye. Gerageza nyuma.'));
    if (res.ok && data.success !== false && aiText && data.source !== 'fallback') {
      aiHelpHistory.push({ role: 'assistant', content: String(aiText) });
      if (aiHelpHistory.length > 60) aiHelpHistory = aiHelpHistory.slice(-60);
    } else if (aiHelpHistory.length && aiHelpHistory[aiHelpHistory.length - 1].role === 'user') {
      aiHelpHistory.pop();
    }
    var note = (data.source === 'fallback' && data.aiStatus) ? '<span class="text-xs text-gray-400 block mt-1 italic">' + t('help.aiFallbackNote', 'Grok AI ntabashije gusubiza. Ongera ugerageze cyangwa uvugane n\'ubufasha.') + '</span>' : '';
    if (typing) typing.outerHTML = '<div class="ai-msg bot">' + esc(answer) + note + '</div>';
  } catch (err) {
    console.error('AI ask error', err);
    var typingEl = document.getElementById('aiTyping');
    if (typingEl) typingEl.outerHTML = '<div class="ai-msg bot">' + t('help.aiError', 'Hari ikibazo cyabaye. Gerageza nyuma.') + '</div>';
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/></svg>';
    if (messages) messages.scrollTop = messages.scrollHeight;
  }
}

// -------------------------------------------------
// 8. DYNAMIC FOOTER (from /api/client/settings)
// -------------------------------------------------
async function loadFooter() {
  try {
    const res = await fetch('/api/client/settings');
    const data = await res.json();
    const map = {};
    (data.settings || []).forEach(s => { map[s.key] = s.value; });

    const set = (id, val) => { const el = document.getElementById(id); if (el && val) el.textContent = val; };
    set('footerAbout', map.footer_about);
    set('footerAddress', map.footer_address);
    set('footerPhone', map.footer_phone);
    set('footerEmail', map.footer_email);
    if (map.footer_copyright) {
      const c = document.getElementById('footerCopyright');
      if (c) c.innerHTML = map.footer_copyright;
    }

    const social = document.getElementById('footerSocial');
    if (social) {
      const links = [];
      const socials = [
        { key: 'social_facebook', icon: 'facebook' },
        { key: 'social_instagram', icon: 'instagram' },
        { key: 'social_tiktok', icon: 'tiktok' },
        { key: 'social_whatsapp', icon: 'whatsappLogo' },
    { key: 'social_twitter', icon: 'twitter' },
    { key: 'social_youtube', icon: 'youtube' }
  ];
      socials.forEach(item => {
        const url = map[item.key];
        if (url && window.IconLoader && window.IconLoader.icon) {
          links.push('<a href="' + url + '" target="_blank" rel="noopener" class="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center hover:bg-brand-500 transition" style="color:#fff">' + window.IconLoader.icon(item.icon) + '</a>');
        }
      });
      if (links.length) social.innerHTML = links.join('');
      if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(social);
    }
  } catch (err) {
    console.error('Footer error:', err);
  }
}

// -------------------------------------------------
// 9. LANGUAGE SWITCHER
// -------------------------------------------------
function initLanguageSwitcher() {
  const container = document.getElementById('navLang');
  if (!container) return;
  if (window.I18n && typeof window.I18n.initLangSwitcher === 'function') {
    window.I18n.initLangSwitcher(container);
  }
}

// -------------------------------------------------
// 10. NOTIFICATIONS DROPDOWN
// The bell in the navbar lists the buyer's alerts
// (orders, replies, likes, comments, follows) and
// updates live over the socket.
// -------------------------------------------------
let notifications = [];
let notificationUnread = 0;
let notificationTotal = 0;
let showAllNotifications = false;

const NOTIF_META = {
  order: { icon: 'shopping', cls: 'bg-amber-50 text-amber-600' },
  reply: { icon: 'chat', cls: 'bg-emerald-50 text-emerald-600' },
  chat: { icon: 'chat', cls: 'bg-sky-50 text-sky-600' },
  like: { icon: 'heart', cls: 'bg-rose-50 text-rose-600' },
  comment: { icon: 'message', cls: 'bg-violet-50 text-violet-600' },
  repost: { icon: 'share', cls: 'bg-blue-50 text-blue-600' },
  follow: { icon: 'users', cls: 'bg-indigo-50 text-indigo-600' },
  friend_request: { icon: 'users', cls: 'bg-indigo-50 text-indigo-600' },
  friend_accepted: { icon: 'users', cls: 'bg-emerald-50 text-emerald-600' },
  help_reply: { icon: 'message', cls: 'bg-teal-50 text-teal-600' },
  subscription_end: { icon: 'wallet', cls: 'bg-orange-50 text-orange-600' },
  system: { icon: 'bell', cls: 'bg-slate-100 text-slate-500' }
};

function notificationIcon(type) {
  const meta = NOTIF_META[type] || NOTIF_META.system;
  return `<span class="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 ${meta.cls}"><i data-icon="${meta.icon}" class="w-4 h-4"></i></span>`;
}

function notificationTime(value) {
  try {
    const date = new Date(value);
    const diff = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diff < 60) return 'ubu';
    if (diff < 3600) return `${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} h`;
    if (diff < 604800) return `${Math.floor(diff / 86400)} d`;
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  } catch (e) { return ''; }
}

function renderNotifications() {
  const list = document.getElementById('notifList');
  const badge = document.getElementById('notifBadge');
  const summary = document.getElementById('notifSummary');
  const footerBtn = document.getElementById('notifFooterBtn');
  if (!list) return;

  if (badge) {
    if (notificationUnread > 0) {
      badge.classList.remove('hidden');
      badge.textContent = notificationUnread > 99 ? '99+' : String(notificationUnread);
    } else {
      badge.classList.add('hidden');
    }
  }

  if (summary) {
    summary.textContent = notificationUnread > 0
      ? `${notificationUnread} ntabwo ugisomwe`
      : (notificationTotal ? `${notificationTotal} byose` : 'Nta matangazo');
  }

  if (footerBtn) {
    footerBtn.textContent = showAllNotifications
      ? 'Raba nkeya'
      : (notificationTotal > notifications.length ? `Raba vyose (${notificationTotal})` : 'Raba vyose');
  }

  if (!notifications.length) {
    list.innerHTML = '<p class="text-center text-xs text-slate-400 py-8">Nta matangazo ubu.</p>';
    return;
  }

  list.innerHTML = notifications.map((n) => {
    const unread = !n.read;
    return `<div class="px-4 py-3 flex gap-3 items-start ${unread ? 'bg-brand-50/60' : 'bg-white'} hover:bg-slate-50 transition cursor-pointer" data-notif-id="${escapeHtml(n.id)}" onclick="openNotification('${escapeHtml(n.id)}')">
      ${notificationIcon(n.type)}
      <div class="min-w-0 flex-1">
        <p class="text-xs font-bold text-slate-800">${escapeHtml(n.title || 'Amatangazo')}${unread ? '<span class="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-brand-500 align-middle"></span>' : ''}</p>
        ${n.message ? `<p class="text-xs text-slate-500 mt-0.5 leading-relaxed">${escapeHtml(n.message)}</p>` : ''}
        <span class="text-[10px] text-slate-400 mt-1 block">${escapeHtml(notificationTime(n.createdAt))}</span>
      </div>
      <button onclick="event.stopPropagation();deleteNotification('${escapeHtml(n.id)}')" title="Siba" aria-label="Siba amatangazo" class="text-slate-300 hover:text-red-500 transition flex-shrink-0">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
      </button>
    </div>`;
  }).join('');

  if (window.IconLoader) window.IconLoader.apply(list);
}

async function loadNotifications() {
  if (!isLoggedIn()) return;
  try {
    const url = '/api/notifications' + (showAllNotifications ? '?all=1' : '');
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + clientToken() } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;

    notifications = data.notifications || [];
    notificationUnread = Number(data.unread || 0);
    notificationTotal = Number(data.total != null ? data.total : notifications.length);
    renderNotifications();
  } catch (err) {
    console.warn('Notifications load failed:', err);
  }
}

function toggleNotificationsPanel(event) {
  if (event) event.stopPropagation();
  const panel = document.getElementById('notifPanel');
  const btn = document.getElementById('notifBellBtn');
  if (!panel) return;

  const open = panel.classList.toggle('hidden') === false;
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) loadNotifications();
}

function closeNotificationsPanel() {
  const panel = document.getElementById('notifPanel');
  const btn = document.getElementById('notifBellBtn');
  if (panel) panel.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

async function markNotificationRead(id) {
  const item = notifications.find((n) => n.id === id);
  if (item && !item.read) {
    item.read = true;
    notificationUnread = Math.max(0, notificationUnread - 1);
    renderNotifications();
  }
  try {
    await fetch('/api/notifications/' + encodeURIComponent(id) + '/read', {
      method: 'PUT',
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
  } catch (err) { /* the badge is already updated locally */ }
}

async function markAllNotificationsRead() {
  if (!isLoggedIn()) return;
  notifications.forEach((n) => { n.read = true; });
  notificationUnread = 0;
  renderNotifications();
  try {
    await fetch('/api/notifications/read-all', {
      method: 'PUT',
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
    notify('Amatangazo yose asomwe.', 'success');
  } catch (err) {
    notify('Ntabwo twabashije gufunga amatangazo.', 'error');
  }
}

async function deleteNotification(id) {
  notifications = notifications.filter((n) => n.id !== id);
  notificationTotal = Math.max(0, notificationTotal - 1);
  renderNotifications();
  try {
    await fetch('/api/notifications/' + encodeURIComponent(id), {
      method: 'DELETE',
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
  } catch (err) {
    notify('Ntabwo twabashije gusiba amatangazo.', 'error');
  }
}

function openNotification(id) {
  const item = notifications.find((n) => n.id === id);
  if (!item) return;
  markNotificationRead(id);
  closeNotificationsPanel();
  if (item.link) {
    if (item.link.startsWith('/client')) {
      const hash = item.link.indexOf('#') !== -1 ? item.link.slice(item.link.indexOf('#')) : '';
      if (hash) window.location.hash = hash;
      else window.location.href = item.link;
    } else {
      window.location.href = item.link;
    }
  }
}

function toggleAllNotifications() {
  showAllNotifications = !showAllNotifications;
  loadNotifications();
}

// A live alert arrives over the socket: show it right away.
function pushLiveNotification(payload) {
  if (!payload || !payload.id) return;
  notifications = [payload].concat(notifications.filter((n) => n.id !== payload.id)).slice(0, 200);
  notificationUnread += 1;
  notificationTotal += 1;
  renderNotifications();
  notify(payload.title || 'Umatangazo mushya', 'success');
}

// -------------------------------------------------
// 11. PEOPLE SEARCH (friends, clients, sellers)
// -------------------------------------------------
async function fetchPeople() {
  const grid = document.getElementById('peopleGrid');
  const empty = document.getElementById('peopleEmpty');
  if (!grid) return;

  if (!isLoggedIn()) {
    grid.innerHTML = `<div class="col-span-full text-center py-16 text-slate-500">
      <p class="text-lg font-semibold text-slate-700">Injira ushake abantu</p>
      <p class="text-sm mt-1">Log in to find friends, clients and merchants.</p>
      <a href="/login?redirect=/client" class="btn-primary inline-flex mt-4">Log in</a>
    </div>`;
    if (empty) empty.classList.add('hidden');
    return;
  }

  grid.innerHTML = loadingSkeleton(3, t('common.loading', 'Kurura abantu...'));

  try {
    const q = (document.getElementById('peopleSearchInput') && document.getElementById('peopleSearchInput').value.trim()) || '';
    const roleSelect = document.getElementById('peopleRoleSelect');
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (roleSelect && roleSelect.value) params.set('role', roleSelect.value);
    const buyer = getBuyerLocation();
    if (buyer) {
      params.set('lat', buyer.latitude);
      params.set('lng', buyer.longitude);
    }

    const res = await fetch('/api/client/people?' + params.toString(), {
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      grid.innerHTML = '';
      currentUser = null;
      updateNavForClient();
      fetchPeople();
      return;
    }
    if (!res.ok) throw new Error(data.error || 'Failed');

    const people = data.people || [];
    setResultInfo('peopleInfo', `${people.length} ${t('client.people', 'abantu')} ${t('client.found', 'bibonetse')}`);

    if (!people.length) {
      grid.innerHTML = '';
      if (empty) empty.classList.remove('hidden');
    } else {
      if (empty) empty.classList.add('hidden');
      grid.innerHTML = people.map(renderPersonCard).join('');
    }
  } catch (err) {
    console.error(err);
    grid.innerHTML = errorBlock(t('common.error', 'Ntabwo twabashije kurura abantu.'));
    if (empty) empty.classList.add('hidden');
  }
  if (window.IconLoader) window.IconLoader.apply(grid);
}

function searchPeople() {
  fetchPeople();
}

function renderPersonCard(person) {
  const name = person.businessName || person.name || 'Umuntu';
  const initial = String(name).charAt(0).toUpperCase();
  const isSeller = person.role === 'SELLER';
  const distance = formatDistance(person.distanceKm);
  const roleLabel = isSeller ? (person.businessType || 'Umucuruzi') : 'Umukiriya';

  const relation = person.relationStatus || 'none';
  let action = '';
  if (relation === 'accepted') {
    action = `<span class="px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold flex items-center gap-1 justify-center"><i data-icon="check" class="w-3.5 h-3.5"></i> Ins hut</span>`;
  } else if (relation === 'pending') {
    action = person.relationIncoming
      ? `<button onclick="event.stopPropagation();respondFriendRequest('${escapeHtml(person.relationId)}','accepted')" class="px-3 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold flex-1">Kemera</button>
         <button onclick="event.stopPropagation();respondFriendRequest('${escapeHtml(person.relationId)}','declined')" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold">Sibwa</button>`
      : `<span class="px-3 py-2 rounded-xl bg-amber-50 text-amber-700 text-xs font-bold flex items-center gap-1 justify-center">Byatandanye</span>`;
  } else {
    action = `<button onclick="event.stopPropagation();sendFriendRequest('${escapeHtml(person.id)}')" class="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1"><i data-icon="users" class="w-3.5 h-3.5"></i> Shikisha inshut</button>`;
  }

  const followAction = isSeller
    ? `<button onclick="event.stopPropagation();toggleFollowSeller('${escapeHtml(person.id)}', this)" data-follow-seller="${escapeHtml(person.id)}" class="px-3 py-2 rounded-xl text-xs font-bold transition ${person.followedByMe ? 'bg-white text-slate-700 border border-slate-300' : 'bg-slate-900 text-white hover:bg-slate-800'}">${person.followedByMe ? 'Following' : 'Follow'}</button>`
    : '';

  return `
    <div class="feature-card flex flex-col">
      <div class="flex items-center gap-3 mb-3">
        ${person.avatar
          ? `<img src="${escapeHtml(person.avatar)}" class="w-12 h-12 rounded-full object-cover border-2 border-brand-200">`
          : `<div class="w-12 h-12 bg-gradient-to-br from-brand-500 to-brand-700 text-white rounded-full flex items-center justify-center font-bold">${escapeHtml(initial)}</div>`}
        <div class="min-w-0 flex-1">
          <p class="font-bold text-gray-800 truncate">${escapeHtml(name)}</p>
          <p class="text-xs text-gray-400 truncate">${escapeHtml(person.name || '')}</p>
          <div class="flex items-center gap-1.5 mt-1 flex-wrap">
            <span class="inline-block px-2 py-0.5 ${isSeller ? 'bg-green-100 text-green-700' : 'bg-sky-100 text-sky-700'} text-[10px] font-bold rounded-full">${escapeHtml(roleLabel)}</span>
            ${distance ? `<span class="inline-block px-2 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-bold rounded-full">${escapeHtml(distance)}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="space-y-1 text-sm text-gray-500 mb-3">
        <p class="flex items-center gap-1.5 truncate"><i data-icon="mapPin" class="text-gray-400 w-4 h-4"></i> ${escapeHtml(person.location || 'Aho atuye')}</p>
        <p class="flex items-center gap-1.5 truncate"><i data-icon="phone" class="text-gray-400 w-4 h-4"></i> ${escapeHtml(person.phone || 'N/A')}</p>
        ${isSeller ? `<p class="flex items-center gap-1.5"><i data-icon="box" class="text-gray-400 w-4 h-4"></i> ${person.productCount || 0} ${t('client.products', 'ibicuruzwa')} &nbsp;·&nbsp; <i data-icon="users" class="text-gray-400 w-4 h-4"></i> ${person.followerCount || 0} followers</p>` : ''}
      </div>
      <div class="mt-auto flex gap-2 flex-wrap">${action}${followAction}</div>
    </div>`;
}

async function sendFriendRequest(userId) {
  if (!isLoggedIn()) {
    notify('Injira mbere yo shikisha inshut.', 'error');
    return;
  }
  try {
    const res = await fetch('/api/friends/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + clientToken() },
      body: JSON.stringify({ receiverId: userId })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ntabwo twabashije kohereza icyifuzo.');
    notify(data.message || 'Cyifuzo cyoherejwe!', 'success');
    fetchPeople();
  } catch (err) {
    notify(err.message || 'Kosakosa yabaye.', 'error');
  }
}

async function respondFriendRequest(requestId, action) {
  if (!requestId) return;
  const verb = action === 'accepted' ? 'accept' : 'decline';
  try {
    const res = await fetch('/api/friends/' + verb + '/' + encodeURIComponent(requestId), {
      method: 'PUT',
      headers: { 'Authorization': 'Bearer ' + clientToken() }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ntabwo twabashije gusubiza.');
    notify(action === 'accepted' ? 'Mwakiriye!' : 'Cyasubizwe.', 'success');
    fetchPeople();
  } catch (err) {
    notify(err.message || 'Kosakosa yabaye.', 'error');
  }
}

// -------------------------------------------------
// 12. ORDER MODAL (buy / apply without popups)
// -------------------------------------------------
let orderModalProduct = null;

function openOrderModal(productId, intent) {
  if (!isLoggedIn()) {
    notify('Injira mbere yo kugura cyangwa gusaba igicuruzwa.', 'error');
    setTimeout(() => { window.location.href = '/login?redirect=/client'; }, 1200);
    return;
  }

  const product = (productModalProduct && productModalProduct.id === productId)
    ? productModalProduct
    : allProducts.find((p) => p.id === productId);
  if (!product) {
    notify('Igicuruzwa ntibyaboneka.', 'error');
    return;
  }

  const seller = product.seller || product.user || {};
  const sellerName = seller.businessName || seller.name || 'Umucuruzi';
  const images = productImages(product);
  const img = images[0] || '';
  const maxStock = product.stock != null ? Number(product.stock) : null;

  orderModalProduct = product;
  const modal = document.getElementById('orderModal');
  const body = document.getElementById('orderModalBody');
  if (!modal || !body) return;

  const isBuy = intent === 'buy';
  const price = product.price != null ? Number(product.price) : null;

  body.innerHTML = `
    <div class="p-5">
      <div class="flex gap-4 mb-5">
        ${img
          ? `<img src="${escapeHtml(img)}" class="w-20 h-20 rounded-xl object-cover flex-shrink-0" onerror="this.style.display='none'">`
          : `<div class="w-20 h-20 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center flex-shrink-0"><i data-icon="box" class="w-8 h-8"></i></div>`}
        <div class="min-w-0 flex-1">
          <p class="font-bold text-slate-900 leading-snug">${escapeHtml(product.name)}</p>
          <p class="text-xs text-slate-500 mt-1">${escapeHtml(sellerName)}</p>
          ${price != null ? `<p class="text-lg font-extrabold text-brand-600 mt-1">${price.toLocaleString()} ${escapeHtml(product.currency || 'RWF')}</p>` : '<p class="text-xs text-slate-400 mt-1">Igiciro ku busabe</p>'}
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2 mb-4">
        <button type="button" id="intentBuyBtn" onclick="selectOrderIntent('buy')" class="px-4 py-2.5 rounded-xl text-sm font-bold transition ${isBuy ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
          <i data-icon="wallet" class="w-4 h-4"></i> Gura (Buy)
        </button>
        <button type="button" id="intentApplyBtn" onclick="selectOrderIntent('apply')" class="px-4 py-2.5 rounded-xl text-sm font-bold transition ${!isBuy ? 'bg-brand-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
          <i data-icon="send" class="w-4 h-4"></i> Saba (Apply)
        </button>
      </div>

      <div id="orderQuantityWrap" class="${isBuy ? '' : 'hidden'} mb-4">
        <label class="block text-sm font-semibold text-slate-700 mb-2">Umutego (quantity)</label>
        <div class="flex items-center gap-3">
          <button type="button" onclick="changeOrderQuantity(-1)" class="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-lg">-</button>
          <input id="orderQuantity" type="number" min="1" value="1" class="w-20 px-3 py-2 text-center rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/60 text-slate-900">
          <button type="button" onclick="changeOrderQuantity(1)" class="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-lg">+</button>
          ${maxStock != null ? `<span class="text-xs text-slate-400">${maxStock} available</span>` : ''}
        </div>
      </div>

      <div class="mb-4">
        <label class="block text-sm font-semibold text-slate-700 mb-2">Ubutumwa ku mucuruzi</label>
        <textarea id="orderMessage" rows="3" maxlength="1000" class="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/60 text-sm text-slate-900" placeholder="${isBuy ? 'Uho wahura, uko wishyura...' : 'Ibikubiyemo nshaka kumenya...'}">${escapeHtml(isBuy ? `Ndashaka kugura ${product.name}` : `Nshaka ${product.name}`)}</textarea>
      </div>

      <div id="orderTotalRow" class="flex items-center justify-between text-sm bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 mb-4 ${price == null ? 'hidden' : ''}">
        <span class="text-slate-600 font-semibold">Igiciro byose</span>
        <span id="orderTotal" class="font-extrabold text-brand-600">${price != null ? price.toLocaleString() + ' ' + escapeHtml(product.currency || 'RWF') : ''}</span>
      </div>

      <div class="flex gap-2">
        <button type="button" onclick="closeOrderModal()" class="px-5 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-bold transition">Hagarika</button>
        <button type="button" id="orderSubmitBtn" onclick="submitOrder()" class="flex-1 px-5 py-3 rounded-xl ${isBuy ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-brand-500 hover:bg-brand-600'} text-white text-sm font-bold transition flex items-center justify-center gap-2">
          <i data-icon="${isBuy ? 'wallet' : 'send'}" class="w-4 h-4"></i> ${isBuy ? 'Gura ubu' : 'Ohereza icyifuzo'}
        </button>
      </div>
    </div>`;

  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  orderModalIntent = isBuy ? 'buy' : 'apply';
  updateOrderTotal();
  if (window.IconLoader) window.IconLoader.apply(body);
}

let orderModalIntent = 'buy';

function selectOrderIntent(intent) {
  orderModalIntent = intent;
  const buyBtn = document.getElementById('intentBuyBtn');
  const applyBtn = document.getElementById('intentApplyBtn');
  const qtyWrap = document.getElementById('orderQuantityWrap');
  const submitBtn = document.getElementById('orderSubmitBtn');

  if (buyBtn) buyBtn.className = `px-4 py-2.5 rounded-xl text-sm font-bold transition ${intent === 'buy' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`;
  if (applyBtn) applyBtn.className = `px-4 py-2.5 rounded-xl text-sm font-bold transition ${intent === 'apply' ? 'bg-brand-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`;
  if (qtyWrap) qtyWrap.classList.toggle('hidden', intent !== 'buy');
  if (submitBtn) {
    submitBtn.className = `flex-1 px-5 py-3 rounded-xl ${intent === 'buy' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-brand-500 hover:bg-brand-600'} text-white text-sm font-bold transition flex items-center justify-center gap-2`;
    submitBtn.innerHTML = intent === 'buy'
      ? '<i data-icon="wallet" class="w-4 h-4"></i> Gura ubu'
      : '<i data-icon="send" class="w-4 h-4"></i> Ohereza icyifuzo';
    if (window.IconLoader) window.IconLoader.apply(submitBtn);
  }
  updateOrderTotal();
}

function changeOrderQuantity(step) {
  const input = document.getElementById('orderQuantity');
  if (!input) return;
  const max = orderModalProduct && orderModalProduct.stock != null ? Number(orderModalProduct.stock) : 1000;
  let value = parseInt(input.value, 10) || 1;
  value = Math.max(1, Math.min(value + step, max || 1000));
  input.value = value;
  updateOrderTotal();
}

function updateOrderTotal() {
  if (!orderModalProduct || orderModalProduct.price == null) return;
  const input = document.getElementById('orderQuantity');
  const totalEl = document.getElementById('orderTotal');
  if (!totalEl) return;
  const quantity = Math.max(1, parseInt(input ? input.value : '1', 10) || 1);
  const total = Number(orderModalProduct.price) * quantity;
  totalEl.textContent = total.toLocaleString() + ' ' + (orderModalProduct.currency || 'RWF');
}

async function submitOrder() {
  if (!orderModalProduct) return;
  const btn = document.getElementById('orderSubmitBtn');
  const messageEl = document.getElementById('orderMessage');
  const qtyEl = document.getElementById('orderQuantity');
  const message = messageEl ? messageEl.value.trim() : '';
  const quantity = orderModalIntent === 'buy'
    ? Math.max(1, parseInt(qtyEl ? qtyEl.value : '1', 10) || 1)
    : null;

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i data-icon="spinner" class="w-4 h-4 animate-spin"></i> Kohereza...';
  }

  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + clientToken()
      },
      body: JSON.stringify({
        productId: orderModalProduct.id,
        message: message || null,
        intent: orderModalIntent,
        quantity
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ntibyakunze kohereza icyifuzo.');

    notify(data.message || 'Icyifuzo cyoherejwe!', 'success');
    closeOrderModal();
    closeProductModal();
    switchView('orders');
    loadNotifications();
  } catch (err) {
    notify(err.message || 'Kosakosa yabaye.', 'error');
    if (btn) {
      btn.disabled = false;
      selectOrderIntent(orderModalIntent);
    }
  }
}

function closeOrderModal() {
  const modal = document.getElementById('orderModal');
  if (modal) modal.classList.add('hidden');
  orderModalProduct = null;
  const productModal = document.getElementById('productModal');
  if (!productModal || productModal.classList.contains('hidden')) document.body.style.overflow = '';
}

// -------------------------------------------------
// 13. CATEGORY OPTIONS (populate dropdown from known list)
// -------------------------------------------------
function populateCategories() {
  const select = document.getElementById('categorySelect');
  if (!select) return;
  select.innerHTML = '';
  CATEGORIES.forEach(cat => {
    const opt = document.createElement('option');
    opt.value = cat === 'All' ? '' : cat.toLowerCase();
    opt.textContent = cat === 'All' ? t('client.all', 'Byose') : cat;
    select.appendChild(opt);
  });
}

// -------------------------------------------------
// INIT
// -------------------------------------------------
function init() {
  initSocket();
  initCategoryButtons();
  populateCategories();
  setupChatEvents();
  updateNavForClient();
  addClientGreeting();
  updateLocationStatus();
  if (currentUser) chatFromName = currentUser.name || 'Umukiriya';
  loadServerLikes();
  fetchProducts();
  loadFooter();
  initLanguageSwitcher();

  // Notifications: load the first batch and keep them fresh.
  if (isLoggedIn()) {
    loadNotifications();
    setInterval(loadNotifications, 90000);
  }

  if (window.PBLive) {
    window.PBLive.watch(['products', 'marketplace'], () => {
      if (currentView === 'products' || currentView === 'favorites') fetchProducts();
      if (currentView === 'sellers') fetchSellers();
    });
    window.PBLive.watch(['posts', 'feed'], () => {
      if (currentView === 'following') fetchFollowingFeed();
      else fetchProducts();
    });
    window.PBLive.watch(['orders', 'wallet'], () => {
      if (currentView === 'orders') fetchMyOrders();
    });
    window.PBLive.watch(['notifications'], () => {
      if (isLoggedIn()) loadNotifications();
    });
  }

  // Search input enter-key handling
  const searchInput = document.getElementById('searchInput');
  if (searchInput) {
    searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') fetchProducts(); });
  }
  const sellerSearchInput = document.getElementById('sellerSearchInput');
  if (sellerSearchInput) {
    sellerSearchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') fetchSellers(); });
  }
  const peopleSearchInput = document.getElementById('peopleSearchInput');
  if (peopleSearchInput) {
    peopleSearchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') fetchPeople(); });
  }
  const categorySelect = document.getElementById('categorySelect');
  if (categorySelect) {
    categorySelect.addEventListener('change', () => fetchProducts());
  }
  const peopleRoleSelect = document.getElementById('peopleRoleSelect');
  if (peopleRoleSelect) {
    peopleRoleSelect.addEventListener('change', () => fetchPeople());
  }

  // Global click delegation for dynamic elements / toast
  document.addEventListener('click', (e) => {
    if (e.target.closest('#sellerModal') && e.target.id === 'sellerModal') {
      closeSellerModal();
    }
    // Close the notification dropdown when clicking outside of it.
    if (!e.target.closest('#notifWrap') && !e.target.closest('#notifBellBtn')) {
      closeNotificationsPanel();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSellerModal();
      closeNotificationsPanel();
      closeOrderModal();
    }
  });

  // Handle deep-link hashes to open the matching tab
  function handleHash() {
    const hash = window.location.hash;
    if (hash === '#help') switchView('help');
    else if (hash === '#favorites') switchView('favorites');
    else if (hash === '#following') switchView('following');
    else if (hash === '#sellers') switchView('sellers');
    else if (hash === '#people') switchView('people');
    else if (hash === '#orders' || hash === '#orderstatus') switchView('orders');
  }
  handleHash();
  window.addEventListener('hashchange', handleHash);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
