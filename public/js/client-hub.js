(function () {
  const state = {
    user: null,
    token: localStorage.getItem('token') || '',
    hub: null,
    socket: null,
    buyerLocation: null,
    activeProduct: null,
    shareProduct: null
  };
  let hubRefreshTimer = null;

  function scheduleHubRefresh() {
    clearTimeout(hubRefreshTimer);
    hubRefreshTimer = setTimeout(() => loadHub(true), 800);
  }

  const esc = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function toast(msg, type) {
    const box = document.getElementById('hubToastContainer');
    if (!box) return;
    const el = document.createElement('div');
    const cls = type === 'error' ? 'bg-red-500' : type === 'success' ? 'bg-emerald-500' : 'bg-slate-900';
    el.className = `${cls} text-white px-4 py-3 rounded-xl shadow-lg text-sm font-semibold`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function getUser() {
    try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch (_) { return null; }
  }

  function isLoggedIn() {
    return !!(state.user && state.user.id && state.token);
  }

  function authHeaders(json) {
    const h = {};
    if (json) h['Content-Type'] = 'application/json';
    if (state.token) h.Authorization = 'Bearer ' + state.token;
    return h;
  }

  function fmtNumber(value) {
    return Number(value || 0).toLocaleString();
  }

  function fmtDistance(km) {
    if (km == null || !isFinite(Number(km))) return '';
    const n = Number(km);
    return n < 1 ? `${Math.round(n * 1000)} m` : `${n.toFixed(n < 10 ? 1 : 0)} km`;
  }

  function productImage(product) {
    const images = [];
    if (Array.isArray(product.images)) images.push(...product.images);
    else if (typeof product.images === 'string' && product.images) {
      try {
        const parsed = JSON.parse(product.images);
        if (Array.isArray(parsed)) images.push(...parsed);
      } catch (_) {}
    }
    if (product.imageUrl && !images.includes(product.imageUrl)) images.unshift(product.imageUrl);
    return typeof images[0] === 'string' ? images[0] : '';
  }

  function sellerOf(product) {
    return product.user || product.seller || {};
  }

  function productPath(product) {
    const seller = sellerOf(product);
    if (seller.storeSlug && product.slug) return `/store/${encodeURIComponent(seller.storeSlug)}/p/${encodeURIComponent(product.slug)}`;
    return `/spotlight?productId=${encodeURIComponent(product.id)}`;
  }

  function absoluteUrl(path) {
    if (/^https?:\/\//i.test(path)) return path;
    return window.location.origin + (path.startsWith('/') ? path : '/' + path);
  }

  function initNav() {
    state.user = getUser();
    const guest = document.getElementById('hubGuest');
    const userWrap = document.getElementById('hubUser');
    const greeting = document.getElementById('hubGreeting');
    if (state.user) {
      if (guest) { guest.classList.add('hidden'); guest.classList.remove('flex'); }
      if (userWrap) { userWrap.classList.remove('hidden'); userWrap.classList.add('flex'); }
      const name = state.user.name || state.user.businessName || 'Umukiriya';
      const initial = name.charAt(0).toUpperCase();
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      set('hubNavName', name);
      set('hubMenuName', name);
      set('hubMenuEmail', state.user.email || '');
      if (greeting) greeting.textContent = `Muraho ${name}! Reba ibyifuzo by'isoko ryawe`;
      const av = document.getElementById('hubNavAvatar');
      if (av) {
        if (state.user.avatar) av.innerHTML = `<img src="${esc(state.user.avatar)}" class="w-8 h-8 rounded-full object-cover">`;
        else av.textContent = initial;
      }
      const sellerLink = document.getElementById('hubSellerLink');
      if (sellerLink && (state.user.role === 'SELLER' || state.user.role === 'ADMIN')) sellerLink.classList.remove('hidden');
    } else {
      if (guest) { guest.classList.remove('hidden'); guest.classList.add('flex'); }
      if (userWrap) { userWrap.classList.add('hidden'); userWrap.classList.remove('flex'); }
      if (greeting) greeting.textContent = 'Client Hub - reba ibicuruzwa biri kugenda neza';
    }
  }

  window.toggleHubMenu = function (e) {
    if (e) e.stopPropagation();
    const menu = document.getElementById('hubMenu');
    if (menu) menu.classList.toggle('hidden');
  };

  window.hubLogout = async function () {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch (_) {}
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/client/hub';
  };

  function savedBuyerLocation() {
    try {
      const saved = JSON.parse(localStorage.getItem('buyerLocation') || 'null');
      if (saved && isFinite(Number(saved.latitude)) && isFinite(Number(saved.longitude))) {
        return { latitude: Number(saved.latitude), longitude: Number(saved.longitude) };
      }
    } catch (_) {}
    return null;
  }

  function setLocationChip(name) {
    const chip = document.getElementById('hubLocationChip');
    if (chip) chip.textContent = name || 'Aho uri ntibizwi';
  }

  window.hubUseMyLocation = function () {
    if (!navigator.geolocation) {
      toast('Browser yawe ntishyigiki GPS.', 'error');
      return;
    }
    toast('Turimo gushaka aho uri...', 'info');
    navigator.geolocation.getCurrentPosition(async (pos) => {
      state.buyerLocation = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      localStorage.setItem('buyerLocation', JSON.stringify(state.buyerLocation));
      setLocationChip('GPS yemejwe');
      if (isLoggedIn()) {
        try {
          await fetch('/api/client/location', {
            method: 'PUT',
            headers: authHeaders(true),
            body: JSON.stringify({ latitude: pos.coords.latitude, longitude: pos.coords.longitude })
          });
        } catch (_) {}
      }
      loadHub(true);
    }, () => toast('Ntitwabashije kubona aho uri. Emerera GPS.', 'error'), { enableHighAccuracy: true, timeout: 12000 });
  };

  function requirementAction(req) {
    if (!req || req.ok) return '';
    const actions = {
      account: { href: '/login?redirect=/client/hub', label: 'Injira', icon: 'lock' },
      location: { onclick: 'hubUseMyLocation()', label: 'GPS', icon: 'mapPin' },
      contact: { href: '/client', label: 'Konti', icon: 'phone' },
      budget: { onclick: "openHubHelp('contact')", label: 'MoMo', icon: 'wallet' },
      firstOrder: { href: '#trendingGrid', label: 'Hitamo', icon: 'shopping' }
    };
    const action = actions[req.key];
    if (!action) return '';
    const inner = `<i data-icon="${action.icon}" class="w-3 h-3"></i> ${esc(action.label)}`;
    const cls = 'inline-flex items-center gap-1 mt-1.5 px-2 py-1 rounded-lg bg-white/70 border border-amber-200 text-[11px] font-bold hover:bg-white transition';
    return action.href
      ? `<a href="${esc(action.href)}" class="${cls}">${inner}</a>`
      : `<button type="button" onclick="${action.onclick}" class="${cls}">${inner}</button>`;
  }

  function requirementCard(req) {
    const ok = !!req.ok;
    const icon = ok ? 'check' : 'close';
    const tone = ok ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-amber-50 border-amber-200 text-amber-700';
    const badge = ok ? 'bg-emerald-500' : 'bg-amber-500';
    return `
      <div class="rounded-xl border ${tone} p-3 flex gap-3 items-start">
        <span class="w-7 h-7 rounded-full ${badge} text-white flex items-center justify-center flex-shrink-0"><i data-icon="${icon}" class="w-4 h-4"></i></span>
        <div class="min-w-0">
          <p class="text-sm font-bold text-slate-900">${esc(req.label)}</p>
          <p class="text-xs text-slate-600 mt-0.5 break-words">${esc(req.detail || '')}</p>
          ${requirementAction(req)}
        </div>
      </div>`;
  }

  function renderRequirements(list) {
    const wrap = document.getElementById('requirementsList');
    if (!wrap) return;
    if (!Array.isArray(list) || !list.length) {
      wrap.innerHTML = '<p class="text-sm text-slate-500">Nta makuru.</p>';
      return;
    }
    wrap.innerHTML = list.map(requirementCard).join('');
  }

  function renderSummary(summary) {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = fmtNumber(v); };
    set('statFollowing', summary.following);
    set('statLikes', summary.liked);
    set('statOrders', summary.orders);
    set('statNotifications', summary.unreadNotifications);
    const line = document.getElementById('hubSummaryLine');
    if (line) {
      const parts = [
        `${fmtNumber(summary.products)} products`,
        `${fmtNumber(summary.trending)} trending`,
        `${fmtNumber(summary.nearYou)} near you`,
        `${fmtNumber(summary.sellers)} sellers`
      ];
      line.textContent = parts.join('  ·  ');
    }
  }

  function renderCategories(categories) {
    const wrap = document.getElementById('hubCategories');
    if (!wrap) return;
    const cats = ['all', ...(categories || [])];
    const active = state.category || 'all';
    wrap.innerHTML = cats.map((cat) => `
      <button class="hub-chip px-4 py-2 rounded-full text-sm font-semibold text-slate-700 transition ${cat === active ? 'active' : ''}" data-cat="${esc(cat)}">
        ${cat === 'all' ? 'Byose' : esc(cat)}
      </button>`).join('');
  }

  document.addEventListener('click', (e) => {
    const chip = e.target.closest('.hub-chip');
    if (!chip) return;
    document.querySelectorAll('.hub-chip').forEach((el) => el.classList.remove('active'));
    chip.classList.add('active');
    const cat = chip.getAttribute('data-cat') || 'all';
    state.category = cat === 'all' ? '' : cat;
    loadHub(true);
  });

  function productCard(product, opts) {
    const options = opts || {};
    const seller = sellerOf(product);
    const sellerName = seller.businessName || seller.name || 'Umucuruzi';
    const image = productImage(product);
    const video = product.videoUrl || '';
    const liked = !!product.likedByMe;
    const dist = fmtDistance(product.sellerDistanceKm);
    const rank = options.rank ? `<span class="hub-rank absolute top-3 left-3 w-8 h-8 rounded-full text-white text-xs font-extrabold flex items-center justify-center shadow">#${options.rank}</span>` : '';
    const badge = options.badge ? `<span class="absolute ${options.rank ? 'top-3 left-12' : 'top-3 left-3'} bg-black/65 text-white text-[10px] font-bold px-2 py-1 rounded-full">${esc(options.badge)}</span>` : '';
    const price = product.price != null ? `${fmtNumber(product.price)} ${esc(product.currency || 'RWF')}` : 'Saba igiciro';
    const media = image
      ? `<img src="${esc(image)}" alt="${esc(product.name)}" class="hub-media" loading="lazy">`
      : video
        ? `<video src="${esc(video)}" class="hub-media" muted playsinline preload="metadata"></video>`
        : `<div class="hub-media bg-gradient-to-br from-brand-700 to-slate-900 flex items-center justify-center"><i data-icon="box" class="w-12 h-12 text-white/60"></i></div>`;
    const videoBadge = video && image
      ? '<span class="absolute bottom-3 right-3 w-7 h-7 rounded-full bg-black/70 text-white flex items-center justify-center"><i data-icon="play" class="w-3.5 h-3.5"></i></span>'
      : '';

    return `
      <article class="hub-card bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col" data-product-id="${esc(product.id)}">
        <div class="relative cursor-pointer" onclick="openHubProduct('${esc(product.id)}')">
          ${media}
          ${videoBadge}
          ${rank}
          ${badge}
          <span class="absolute top-3 right-3 bg-white/95 text-slate-900 text-xs font-extrabold px-2.5 py-1 rounded-full shadow">${esc(price)}</span>
          ${product.sameLocation ? '<span class="absolute bottom-3 left-3 bg-emerald-500 text-white text-[10px] font-extrabold px-2 py-1 rounded-full">Near you</span>' : ''}
        </div>
        <div class="p-4 flex flex-col flex-1">
          <div class="flex items-start justify-between gap-2 mb-1">
            <h3 class="font-extrabold text-slate-900 leading-snug hub-line-2 cursor-pointer" onclick="openHubProduct('${esc(product.id)}')">${esc(product.name)}</h3>
          </div>
          <p class="text-xs text-slate-500 mb-3">${esc(sellerName)}${seller.location ? ' · ' + esc(seller.location) : ''}${dist ? ' · ' + esc(dist) : ''}</p>
          <div class="flex items-center flex-wrap gap-2 text-xs font-semibold text-slate-500 mb-4">
            <span class="inline-flex items-center gap-1" data-stat="like"><i data-icon="heart" class="w-3.5 h-3.5 ${liked ? 'text-rose-500' : 'text-slate-400'}"></i><span data-like-count>${fmtNumber(product.likeCount)}</span></span>
            <span class="inline-flex items-center gap-1" data-stat="comment"><i data-icon="message" class="w-3.5 h-3.5 text-brand-500"></i><span data-comment-count>${fmtNumber(product.commentCount)}</span></span>
            <span class="inline-flex items-center gap-1" data-stat="view"><i data-icon="eye" class="w-3.5 h-3.5 text-indigo-500"></i><span data-view-count>${fmtNumber(product.viewCount)}</span></span>
            <span class="inline-flex items-center gap-1" data-stat="share"><i data-icon="share" class="w-3.5 h-3.5 text-amber-500"></i><span data-share-count>${fmtNumber(product.shareCount)}</span></span>
          </div>
          <div class="mt-auto grid grid-cols-3 gap-2">
            <button onclick="hubLikeProduct('${esc(product.id)}', this)" class="flex items-center justify-center gap-1 py-2 rounded-xl text-sm font-bold transition ${liked ? 'bg-rose-50 text-rose-600 border border-rose-200' : 'bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-700'}">
              <i data-icon="heart" class="w-4 h-4 ${liked ? 'text-rose-500' : ''}"></i> Like
            </button>
            <button onclick="openHubProduct('${esc(product.id)}', true)" class="flex items-center justify-center gap-1 py-2 rounded-xl bg-slate-100 hover:bg-brand-50 hover:text-brand-700 text-slate-700 text-sm font-bold transition">
              <i data-icon="message" class="w-4 h-4"></i> Talk
            </button>
            <button onclick="hubShareProduct('${esc(product.id)}')" class="flex items-center justify-center gap-1 py-2 rounded-xl bg-slate-100 hover:bg-amber-50 hover:text-amber-700 text-slate-700 text-sm font-bold transition">
              <i data-icon="share" class="w-4 h-4"></i> Share
            </button>
          </div>
        </div>
      </article>`;
  }

  function sellerCard(seller) {
    const name = seller.businessName || seller.name || 'Umucuruzi';
    const initial = name.charAt(0).toUpperCase();
    const dist = fmtDistance(seller.distanceKm);
    return `
      <article class="hub-tile rounded-2xl p-4 flex flex-col">
        <div class="flex items-center gap-3 mb-3">
          ${seller.avatar
            ? `<img src="${esc(seller.avatar)}" class="w-12 h-12 rounded-full object-cover border border-slate-200">`
            : `<div class="w-12 h-12 rounded-full bg-gradient-to-br from-brand-500 to-violet-600 text-white flex items-center justify-center font-extrabold">${esc(initial)}</div>`}
          <div class="min-w-0 flex-1">
            <p class="font-extrabold text-slate-900 truncate">${esc(name)}</p>
            <p class="text-xs text-slate-500 truncate">${esc(seller.location || 'Aho atuye')}${dist ? ' · ' + esc(dist) : ''}</p>
          </div>
        </div>
        <div class="flex items-center gap-3 text-xs font-semibold text-slate-500 mb-3">
          <span class="inline-flex items-center gap-1"><i data-icon="box" class="w-3.5 h-3.5"></i>${fmtNumber(seller.productCount)}</span>
          <span class="inline-flex items-center gap-1"><i data-icon="users" class="w-3.5 h-3.5"></i>${fmtNumber(seller.followerCount)}</span>
          ${seller.sameLocation ? '<span class="text-emerald-600 font-bold">Near you</span>' : ''}
        </div>
        <div class="mt-auto flex gap-2">
          <a href="/client#sellers" class="flex-1 text-center py-2 rounded-xl bg-white border border-slate-200 hover:border-brand-300 text-slate-700 text-sm font-bold transition">Reba</a>
          ${seller.id ? `<button onclick="hubFollowSeller('${esc(seller.id)}', this)" class="flex-1 py-2 rounded-xl text-sm font-bold transition ${seller.followedByMe ? 'bg-white text-slate-700 border border-slate-300' : 'bg-slate-900 hover:bg-slate-800 text-white'}">${seller.followedByMe ? 'Following' : 'Follow'}</button>` : ''}
          ${seller.phone ? `<a href="https://wa.me/${esc(String(seller.phone).replace(/[^0-9]/g, ''))}" target="_blank" rel="noopener" class="flex-1 text-center py-2 rounded-xl bg-green-500 hover:bg-green-600 text-white text-sm font-bold transition">WhatsApp</a>` : ''}
        </div>
      </article>`;
  }

  function renderGrid(id, items, emptyHtml, renderer) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!items || !items.length) {
      el.innerHTML = emptyHtml || '<div class="col-span-full text-center py-10 text-slate-400">Nta bicuruzwa.</div>';
      return;
    }
    el.innerHTML = items.map(renderer).join('');
  }

  function renderHub(data) {
    state.hub = data;
    const viewer = data.viewer || state.user;
    if (viewer) {
      state.user = { ...(state.user || {}), ...viewer };
      localStorage.setItem('user', JSON.stringify(state.user));
      initNav();
    }
    const locationName = data.viewerLocation || (data.viewerCoordinates ? 'GPS' : null);
    setLocationChip(locationName || 'Aho uri ntibizwi');
    renderSummary(data.summary || {});
    renderRequirements(data.requirements || []);
    renderCategories(data.categories || []);

    renderGrid('trendingGrid', data.trending || [], '<div class="col-span-full text-center py-10 text-slate-400">Nta trending ubu.</div>', (p, i) => productCard(p, { rank: i + 1, badge: 'Trending' }));
    renderGrid('nearYouGrid', data.nearYou || [], '<div class="col-span-full text-center py-10 text-slate-400">Nta bicuruzwa biri hafi yawe.</div>', (p) => productCard(p, { badge: p.sellerDistanceKm != null ? fmtDistance(p.sellerDistanceKm) : 'Near you' }));
    renderGrid('mostViewedGrid', data.mostViewed || [], '<div class="col-span-full text-center py-10 text-slate-400">Nta bicuruzwa byarabwe.</div>', (p, i) => productCard(p, { rank: i + 1, badge: fmtNumber(p.viewCount) + ' views' }));
    renderGrid('hubSellersGrid', data.sellers || [], '<div class="col-span-full text-center py-10 text-slate-400">Nta bacuruzi babonetse.</div>', (s) => sellerCard(s));

    const nearNote = document.getElementById('nearYouNote');
    if (nearNote) {
      if (data.viewerCoordinates) nearNote.textContent = `Mu birometero ${data.radiusKm || 25} km uhereye aho uri`;
      else if (data.nearYouFallback && (data.nearYou || []).length) nearNote.textContent = 'Bishingiye ku karere kawe (GPS itarafungurwa)';
      else if (data.nearYouFallback) nearNote.textContent = 'Shyiramo GPS kugira ngo tubone ibikwegereye neza';
      else nearNote.textContent = '';
    }

    const following = data.following || [];
    const fGrid = document.getElementById('followingGrid');
    const fEmpty = document.getElementById('followingEmpty');
    if (fGrid && fEmpty) {
      if (following.length) {
        fEmpty.classList.add('hidden');
        fGrid.innerHTML = following.map((p) => productCard(p, { badge: 'Following' })).join('');
      } else {
        fGrid.innerHTML = '';
        fEmpty.classList.remove('hidden');
      }
    }

    if (window.IconLoader) window.IconLoader.apply(document.body);
  }

  function indexProduct(product) {
    if (!state.hub) return;
    ['trending', 'nearYou', 'mostViewed', 'following'].forEach((key) => {
      const list = state.hub[key];
      if (!Array.isArray(list)) return;
      const idx = list.findIndex((p) => p.id === product.id);
      if (idx >= 0) list[idx] = { ...list[idx], ...product };
    });
  }

  function findProduct(id) {
    if (!state.hub) return null;
    for (const key of ['trending', 'nearYou', 'mostViewed', 'following']) {
      const list = state.hub[key] || [];
      const found = list.find((p) => p.id === id);
      if (found) return found;
    }
    return null;
  }

  window.loadHub = async function (quiet) {
    const btn = document.getElementById('hubRefreshBtn');
    if (btn && !quiet) { btn.disabled = true; btn.classList.add('opacity-70'); }
    try {
      const params = new URLSearchParams();
      if (state.category) params.set('category', state.category);
      if (state.buyerLocation) {
        params.set('lat', state.buyerLocation.latitude);
        params.set('lng', state.buyerLocation.longitude);
      }
      const qs = params.toString() ? '?' + params.toString() : '';
      const res = await fetch('/api/client/hub' + qs, { headers: authHeaders(false) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to load hub');
      renderHub(data);
      const live = document.getElementById('hubLiveText');
      if (live) live.textContent = 'Live marketplace · updated ' + new Date().toLocaleTimeString();
    } catch (err) {
      console.error(err);
      if (!quiet) toast(err.message || 'Ntibyakunze kurura amakuru.', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.classList.remove('opacity-70'); }
    }
  };

  window.hubLikeProduct = async function (productId, btn) {
    if (!isLoggedIn()) {
      toast('Injira kugira ngo ukunde igicuruzwa.', 'error');
      setTimeout(() => { window.location.href = '/login?redirect=/client/hub'; }, 900);
      return;
    }
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/api/client/products/' + encodeURIComponent(productId) + '/like', {
        method: 'POST',
        headers: authHeaders(false)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Ntibyakunze.');
      const product = findProduct(productId);
      if (product) {
        product.likedByMe = data.liked;
        product.likeCount = data.count;
        indexProduct(product);
      }
      if (state.hub && state.hub.summary) {
        state.hub.summary.liked = Math.max(0, (state.hub.summary.liked || 0) + (data.liked ? 1 : -1));
        renderSummary(state.hub.summary);
      }
      updateProductCards(productId, { liked: data.liked, likeCount: data.count });
      if (state.activeProduct && state.activeProduct.id === productId) {
        state.activeProduct.likedByMe = data.liked;
        state.activeProduct.likeCount = data.count;
        const pm = document.getElementById('pmLikeCount');
        if (pm) pm.textContent = fmtNumber(data.count);
        const pmBtn = document.querySelector('#hubProductBody button[onclick^="hubLikeProduct"]');
        if (pmBtn) {
          pmBtn.className = `flex items-center justify-center gap-1.5 py-2.5 rounded-xl ${data.liked ? 'bg-rose-50 text-rose-600 border border-rose-200' : 'bg-slate-100 text-slate-700'} font-bold text-sm`;
        }
      }
      toast(data.liked ? 'Wakunze igicuruzwa.' : 'Wakuyeho like.', 'success');
    } catch (err) {
      toast(err.message || 'Byanze.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  function updateProductCards(productId, patch) {
    document.querySelectorAll(`[data-product-id="${productId}"]`).forEach((card) => {
      if (patch.likeCount != null) card.querySelectorAll('[data-like-count]').forEach((el) => { el.textContent = fmtNumber(patch.likeCount); });
      if (patch.commentCount != null) card.querySelectorAll('[data-comment-count]').forEach((el) => { el.textContent = fmtNumber(patch.commentCount); });
      if (patch.viewCount != null) card.querySelectorAll('[data-view-count]').forEach((el) => { el.textContent = fmtNumber(patch.viewCount); });
      if (patch.shareCount != null) card.querySelectorAll('[data-share-count]').forEach((el) => { el.textContent = fmtNumber(patch.shareCount); });
      if (patch.liked != null) {
        const btn = card.querySelector('button[onclick^="hubLikeProduct"]');
        if (btn) {
          btn.className = `flex items-center justify-center gap-1 py-2 rounded-xl text-sm font-bold transition ${patch.liked ? 'bg-rose-50 text-rose-600 border border-rose-200' : 'bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-700'}`;
        }
        card.querySelectorAll('[data-stat="like"] i').forEach((icon) => {
          icon.classList.toggle('text-rose-500', !!patch.liked);
          icon.classList.toggle('text-slate-400', !patch.liked);
        });
      }
    });
    if (window.IconLoader) window.IconLoader.apply(document.body);
  }

  function commentRow(comment) {
    const name = comment.businessName || comment.name || 'Umukiriya';
    const initial = name.charAt(0).toUpperCase();
    const when = comment.createdAt ? new Date(comment.createdAt).toLocaleString() : '';
    return `
      <div class="flex gap-2.5 items-start">
        ${comment.avatar ? `<img src="${esc(comment.avatar)}" class="w-8 h-8 rounded-full object-cover">` : `<div class="w-8 h-8 rounded-full bg-brand-500 text-white flex items-center justify-center text-xs font-bold">${esc(initial)}</div>`}
        <div class="flex-1 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
          <p class="text-xs font-bold text-slate-800">${esc(name)}</p>
          <p class="text-sm text-slate-600 mt-0.5 whitespace-pre-line">${esc(comment.text || '')}</p>
          <span class="text-[10px] text-slate-400">${esc(when)}</span>
        </div>
      </div>`;
  }

  window.openHubProduct = async function (productId, focusComment) {
    const modal = document.getElementById('hubProductModal');
    const body = document.getElementById('hubProductBody');
    if (!modal || !body) return;
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    body.innerHTML = '<div class="text-center py-16 text-slate-400"><i data-icon="spinner" class="animate-spin text-3xl inline"></i><p class="mt-2 text-sm">Kurura igicuruzwa...</p></div>';
    if (window.IconLoader) window.IconLoader.apply(body);

    try {
      const res = await fetch('/api/client/products/' + encodeURIComponent(productId));
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.product) throw new Error(data.error || 'Not found');
      const cached = findProduct(productId) || {};
      state.activeProduct = {
        ...data.product,
        user: { ...(data.product.user || {}), ...(cached.user || {}) },
        viewCount: cached.viewCount != null ? cached.viewCount : 0,
        shareCount: cached.shareCount != null ? cached.shareCount : 0,
        sellerDistanceKm: cached.sellerDistanceKm,
        sameLocation: cached.sameLocation != null ? cached.sameLocation : data.product.sameLocation
      };
      renderProductModal(state.activeProduct, focusComment);
      // record a real view (counts toward "most seen")
      fetch('/api/client/products/' + encodeURIComponent(productId) + '/view', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ location: (state.hub && state.hub.viewerLocation) || '' })
      }).then(r => r.json()).then((v) => {
        if (v && v.success) {
          updateProductCards(productId, { viewCount: v.count });
          const vp = findProduct(productId);
          if (vp) { vp.viewCount = v.count; indexProduct(vp); }
        }
      }).catch(() => {});
    } catch (err) {
      toast(err.message || 'Ntibyakunze gufungura.', 'error');
      closeHubProduct();
    }
  };

  function renderProductModal(product, focusComment) {
    const body = document.getElementById('hubProductBody');
    if (!body) return;
    const seller = sellerOf(product);
    const sellerName = seller.businessName || seller.name || 'Umucuruzi';
    const image = productImage(product);
    const video = product.videoUrl || '';
    const price = product.price != null ? `${fmtNumber(product.price)} ${esc(product.currency || 'RWF')}` : 'Saba igiciro';
    const media = video
      ? `<video src="${esc(video)}" class="w-full h-72 md:h-96 object-contain bg-black" controls playsinline poster="${esc(image)}"></video>`
      : image
        ? `<img src="${esc(image)}" alt="${esc(product.name)}" class="w-full h-72 md:h-96 object-contain bg-slate-900">`
        : `<div class="w-full h-72 md:h-96 bg-gradient-to-br from-brand-700 to-slate-900 flex items-center justify-center"><i data-icon="box" class="w-16 h-16 text-white/60"></i></div>`;
    const comments = Array.isArray(product.comments) ? product.comments : [];
    const wa = seller.phone ? `https://wa.me/${String(seller.phone).replace(/[^0-9]/g, '')}` : '';
    const canOrder = isLoggedIn() && state.user.role === 'CLIENT' && state.user.id !== seller.id;

    body.innerHTML = `
      <div class="grid md:grid-cols-2">
        <div class="bg-slate-900">${media}</div>
        <div class="p-5 flex flex-col">
          <div class="flex items-center gap-2 mb-2 flex-wrap">
            <span class="px-2 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-bold rounded-full uppercase">${esc(product.category || 'general')}</span>
            ${product.sameLocation ? '<span class="px-2 py-0.5 bg-emerald-100 text-emerald-700 text-[10px] font-bold rounded-full">Near you</span>' : ''}
          </div>
          <h2 class="text-2xl font-extrabold text-slate-900 leading-tight">${esc(product.name)}</h2>
          <p class="text-2xl font-extrabold text-brand-600 mt-2">${price}</p>
          <div class="flex items-center flex-wrap gap-4 text-xs font-semibold text-slate-500 mt-2 mb-4">
            <span class="inline-flex items-center gap-1"><i data-icon="heart" class="w-4 h-4 text-rose-500"></i><span id="pmLikeCount">${fmtNumber(product.likeCount || 0)}</span> likes</span>
            <span class="inline-flex items-center gap-1"><i data-icon="message" class="w-4 h-4 text-brand-500"></i><span id="pmCommentCount">${fmtNumber(product.commentCount || 0)}</span> comments</span>
            <span class="inline-flex items-center gap-1"><i data-icon="eye" class="w-4 h-4 text-indigo-500"></i><span id="pmViewCount">${fmtNumber(product.viewCount || 0)}</span> views</span>
            <span class="inline-flex items-center gap-1"><i data-icon="share" class="w-4 h-4 text-amber-500"></i><span id="pmShareCount">${fmtNumber(product.shareCount || 0)}</span> shares</span>
          </div>

          <div class="rounded-2xl border border-slate-200 bg-slate-50 p-3 mb-4">
            <div class="flex items-center gap-3">
              ${seller.avatar ? `<img src="${esc(seller.avatar)}" class="w-11 h-11 rounded-full object-cover">` : `<div class="w-11 h-11 rounded-full bg-brand-600 text-white flex items-center justify-center font-bold">${esc(sellerName.charAt(0).toUpperCase())}</div>`}
              <div class="min-w-0 flex-1">
                <p class="font-bold text-slate-900 text-sm truncate">${esc(sellerName)}</p>
                <p class="text-xs text-slate-500 truncate">${esc(seller.location || 'Aho atuye')}${seller.phone ? ' · ' + esc(seller.phone) : ''}</p>
              </div>
              ${seller.id ? `<button onclick="hubFollowSeller('${esc(seller.id)}', this)" class="px-3 py-1.5 rounded-lg text-xs font-bold transition ${product.followingSeller ? 'bg-white text-slate-700 border border-slate-300' : 'bg-slate-900 text-white'}">${product.followingSeller ? 'Following' : 'Follow'}</button>` : ''}
            </div>
          </div>

          <p class="text-sm text-slate-600 whitespace-pre-line mb-4">${esc(product.description || 'Nta bisobanuro byatanzwe.')}</p>

          <div class="grid grid-cols-3 gap-2 mb-3">
            <button onclick="hubLikeProduct('${esc(product.id)}', this)" class="flex items-center justify-center gap-1.5 py-2.5 rounded-xl ${product.likedByMe ? 'bg-rose-50 text-rose-600 border border-rose-200' : 'bg-slate-100 text-slate-700'} font-bold text-sm"><i data-icon="heart" class="w-4 h-4"></i> Like</button>
            <button onclick="document.getElementById('pmCommentInput') && document.getElementById('pmCommentInput').focus()" class="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"><i data-icon="message" class="w-4 h-4"></i> Comment</button>
            <button onclick="hubShareProduct('${esc(product.id)}')" class="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"><i data-icon="share" class="w-4 h-4"></i> Share</button>
          </div>

          <div class="flex flex-col gap-2 mt-auto">
            ${canOrder ? `
              <form onsubmit="submitHubOrder(event, '${esc(product.id)}')" class="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3">
                <p class="text-sm font-bold text-emerald-800 mb-2 flex items-center gap-1.5"><i data-icon="box" class="w-4 h-4"></i> Saba cyangwa gura</p>
                <div class="grid grid-cols-2 gap-2 mb-2">
                  <select id="pmOrderIntent" class="px-3 py-2 rounded-xl border border-emerald-200 bg-white text-sm">
                    <option value="buy">Gura (buy)</option>
                    <option value="apply">Saba (apply)</option>
                  </select>
                  <input id="pmOrderQty" type="number" min="1" max="1000" value="1" class="px-3 py-2 rounded-xl border border-emerald-200 bg-white text-sm" placeholder="Ingano">
                </div>
                <input id="pmOrderMessage" type="text" maxlength="500" placeholder="Ubutumwa ku mucuruzi (optional)" class="w-full px-3 py-2 rounded-xl border border-emerald-200 bg-white text-sm mb-2">
                <button type="submit" class="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold py-2.5 rounded-xl transition"><i data-icon="box" class="w-4 h-4"></i> Ohereza icyifuzo</button>
              </form>` : isLoggedIn() ? `
              <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">Kugura cyangwa gusaba bikorwa na konti y'umukiriya (client). Injira nka client cyangwa koresha marketplace.</div>` : `
              <a href="/login?redirect=/client/hub" class="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold py-3 rounded-xl transition"><i data-icon="box" class="w-4 h-4"></i> Injira kugura cyangwa gusaba</a>`}
            <div class="flex gap-2">
              ${wa ? `<a href="${esc(wa)}" target="_blank" rel="noopener" class="flex-1 flex items-center justify-center gap-1 bg-green-500 hover:bg-green-600 text-white text-sm font-bold py-2.5 rounded-xl"><i data-icon="whatsapp" class="w-4 h-4"></i> WhatsApp</a>` : ''}
              <a href="/client" class="flex-1 flex items-center justify-center gap-1 bg-brand-500 hover:bg-brand-600 text-white text-sm font-bold py-2.5 rounded-xl"><i data-icon="chat" class="w-4 h-4"></i> Chat mu isoko</a>
            </div>
          </div>
        </div>
      </div>
      <div class="border-t border-slate-100 p-5">
        <h3 class="font-extrabold text-slate-900 mb-3">Ibitekerezo (comments)</h3>
        <div id="pmComments" class="space-y-3 max-h-72 overflow-y-auto mb-4">
          ${comments.length ? comments.map(commentRow).join('') : '<p id="pmNoComments" class="text-sm text-slate-400">Nta gitekerezo. Ba uwa mbere!</p>'}
        </div>
        ${isLoggedIn() ? `
          <form onsubmit="submitHubComment(event, '${esc(product.id)}')" class="flex gap-2">
            <input id="pmCommentInput" type="text" maxlength="1000" placeholder="Andika igitekerezo cyawe..." class="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/60 text-sm">
            <button type="submit" class="px-4 py-2.5 bg-brand-500 hover:bg-brand-600 text-white text-sm font-bold rounded-xl">Ohereza</button>
          </form>` : `
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
            <a href="/login?redirect=/client/hub" class="text-brand-600 font-bold hover:underline">Injira</a> kugira ngo ukunde, wandike cyangwa usangize.
          </div>`}
      </div>`;

    if (window.IconLoader) window.IconLoader.apply(body);
    if (focusComment) setTimeout(() => { const i = document.getElementById('pmCommentInput'); if (i) i.focus(); }, 150);
  }

  window.closeHubProduct = function () {
    const modal = document.getElementById('hubProductModal');
    if (modal) modal.classList.add('hidden');
    document.body.style.overflow = '';
    state.activeProduct = null;
  };

  window.submitHubComment = async function (event, productId) {
    event.preventDefault();
    if (!isLoggedIn()) return;
    const input = document.getElementById('pmCommentInput');
    const text = input ? input.value.trim() : '';
    if (!text) return;
    try {
      const res = await fetch('/api/client/products/' + encodeURIComponent(productId) + '/comments', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ text })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Ntibyakunze.');
      const list = document.getElementById('pmComments');
      const empty = document.getElementById('pmNoComments');
      if (empty) empty.remove();
      if (list) list.insertAdjacentHTML('beforeend', commentRow(data.comment || { text, name: state.user.name, avatar: state.user.avatar, createdAt: new Date().toISOString() }));
      const countEl = document.getElementById('pmCommentCount');
      if (countEl) countEl.textContent = fmtNumber(data.count || 0);
      updateProductCards(productId, { commentCount: data.count });
      const p = findProduct(productId); if (p) { p.commentCount = data.count; indexProduct(p); }
      if (input) input.value = '';
      toast('Igitekerezo cyoherejwe.', 'success');
    } catch (err) {
      toast(err.message || 'Byanze.', 'error');
    }
  };

  window.submitHubOrder = async function (event, productId) {
    event.preventDefault();
    if (!isLoggedIn()) return;
    const intentEl = document.getElementById('pmOrderIntent');
    const qtyEl = document.getElementById('pmOrderQty');
    const msgEl = document.getElementById('pmOrderMessage');
    const payload = {
      productId,
      intent: intentEl ? intentEl.value : 'apply',
      quantity: qtyEl ? Number(qtyEl.value) || 1 : 1,
      message: msgEl ? msgEl.value.trim() : ''
    };
    const submit = event.target.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Ntibyakunze.');
      if (state.hub && state.hub.summary) {
        state.hub.summary.orders = (state.hub.summary.orders || 0) + 1;
        renderSummary(state.hub.summary);
      }
      if (msgEl) msgEl.value = '';
      toast(data.message || 'Icyifuzo cyoherejwe!', 'success');
    } catch (err) {
      toast(err.message || 'Byanze.', 'error');
    } finally {
      if (submit) submit.disabled = false;
    }
  };

  window.hubFollowSeller = async function (sellerId, btn) {
    if (!isLoggedIn()) { toast('Injira mbere.', 'error'); return; }
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/api/client/sellers/' + encodeURIComponent(sellerId) + '/follow', {
        method: 'POST',
        headers: authHeaders(false)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Ntibyakunze.');
      if (btn) {
        btn.textContent = data.following ? 'Following' : 'Follow';
        if (btn.classList.contains('flex-1')) {
          btn.className = `flex-1 py-2 rounded-xl text-sm font-bold transition ${data.following ? 'bg-white text-slate-700 border border-slate-300' : 'bg-slate-900 hover:bg-slate-800 text-white'}`;
        } else {
          btn.className = `px-3 py-1.5 rounded-lg text-xs font-bold transition ${data.following ? 'bg-white text-slate-700 border border-slate-300' : 'bg-slate-900 text-white'}`;
        }
      }
      toast(data.following ? 'Ubu uramukurikira.' : 'Ntukimukurikira.', 'success');
      if (state.hub && state.hub.summary) {
        state.hub.summary.following = Math.max(0, (state.hub.summary.following || 0) + (data.following ? 1 : -1));
        renderSummary(state.hub.summary);
      }
      const seller = state.hub && Array.isArray(state.hub.sellers)
        ? state.hub.sellers.find((item) => item.id === sellerId)
        : null;
      if (seller) seller.followedByMe = data.following;
      setTimeout(() => loadHub(true), 600);
    } catch (err) { toast(err.message || 'Byanze.', 'error'); }
    finally { if (btn) btn.disabled = false; }
  };

  window.hubShareProduct = async function (productId) {
    const product = state.activeProduct && state.activeProduct.id === productId ? state.activeProduct : findProduct(productId);
    if (!product) return;
    state.shareProduct = product;
    const modal = document.getElementById('hubShareModal');
    const nameEl = document.getElementById('hubShareProductName');
    const linkEl = document.getElementById('hubShareLink');
    const opts = document.getElementById('hubShareOptions');
    const url = absoluteUrl(productPath(product));
    if (nameEl) nameEl.textContent = product.name || 'Igicuruzwa';
    if (linkEl) linkEl.value = url;

    const text = encodeURIComponent(`${product.name} - reba kuri Publistic Business`);
    const u = encodeURIComponent(url);
    if (opts) {
      opts.innerHTML = `
        <a href="https://wa.me/?text=${text}%20${u}" target="_blank" rel="noopener" onclick="recordHubShare('whatsapp')" class="flex items-center justify-center gap-2 py-3 rounded-xl bg-green-500 hover:bg-green-600 text-white font-bold text-sm"><i data-icon="whatsapp" class="w-4 h-4"></i> WhatsApp</a>
        <a href="https://www.facebook.com/sharer/sharer.php?u=${u}" target="_blank" rel="noopener" onclick="recordHubShare('facebook')" class="flex items-center justify-center gap-2 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm"><i data-icon="facebook" class="w-4 h-4"></i> Facebook</a>
        <a href="https://twitter.com/intent/tweet?text=${text}&url=${u}" target="_blank" rel="noopener" onclick="recordHubShare('twitter')" class="flex items-center justify-center gap-2 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm">X / Twitter</a>
        <button onclick="nativeHubShare()" class="flex items-center justify-center gap-2 py-3 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-bold text-sm"><i data-icon="share" class="w-4 h-4"></i> Share...</button>`;
    }
    if (modal) modal.classList.remove('hidden');
    if (window.IconLoader) window.IconLoader.apply(modal);
  };

  window.closeHubShare = function () {
    const modal = document.getElementById('hubShareModal');
    if (modal) modal.classList.add('hidden');
  };

  async function recordShare(channel) {
    if (!state.shareProduct) return;
    try {
      const res = await fetch('/api/client/products/' + encodeURIComponent(state.shareProduct.id) + '/share', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ channel })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        updateProductCards(state.shareProduct.id, { shareCount: data.count });
        const p = findProduct(state.shareProduct.id); if (p) { p.shareCount = data.count; indexProduct(p); }
        const el = document.getElementById('pmShareCount'); if (el) el.textContent = fmtNumber(data.count);
      }
    } catch (_) {}
  }

  window.recordHubShare = function (channel) { recordShare(channel || 'link'); };

  window.nativeHubShare = async function () {
    if (!state.shareProduct) return;
    const url = absoluteUrl(productPath(state.shareProduct));
    const payload = { title: state.shareProduct.name, text: `${state.shareProduct.name} - Publistic Business`, url };
    try {
      if (navigator.share) {
        await navigator.share(payload);
        await recordShare('native');
        toast('Byasangijwe.', 'success');
      } else {
        await copyHubShareLink();
      }
    } catch (_) {}
  };

  window.copyHubShareLink = async function () {
    const input = document.getElementById('hubShareLink');
    if (!input) return;
    try {
      await navigator.clipboard.writeText(input.value);
      toast('Link yakopowe.', 'success');
      await recordShare('copy');
    } catch (_) {
      input.select();
      document.execCommand('copy');
      toast('Link yakopowe.', 'success');
      await recordShare('copy');
    }
  };

  function setupSocket() {
    try {
      if (window.PBLive) {
        window.PBLive.connect();
        state.socket = window.PBLive.getSocket();
        if (!state.socket) return;
      } else {
        if (typeof io !== 'function') return;
        state.socket = io({ auth: { token: state.token } });
      }
      const onActivity = (activity) => {
        if (!activity || !activity.productId) return;
        const patch = {};
        if (activity.likeCount != null) patch.likeCount = activity.likeCount;
        if (activity.commentCount != null) patch.commentCount = activity.commentCount;
        if (activity.viewCount != null) patch.viewCount = activity.viewCount;
        if (activity.shareCount != null) patch.shareCount = activity.shareCount;
        updateProductCards(activity.productId, patch);
        const p = findProduct(activity.productId);
        if (p) {
          if (patch.likeCount != null) p.likeCount = patch.likeCount;
          if (patch.commentCount != null) p.commentCount = patch.commentCount;
          if (patch.viewCount != null) p.viewCount = patch.viewCount;
          if (patch.shareCount != null) p.shareCount = patch.shareCount;
          indexProduct(p);
        }
        if (state.activeProduct && state.activeProduct.id === activity.productId) {
          if (patch.likeCount != null) { const el = document.getElementById('pmLikeCount'); if (el) el.textContent = fmtNumber(patch.likeCount); }
          if (patch.commentCount != null) { const el = document.getElementById('pmCommentCount'); if (el) el.textContent = fmtNumber(patch.commentCount); }
          if (patch.viewCount != null) { const el = document.getElementById('pmViewCount'); if (el) el.textContent = fmtNumber(patch.viewCount); }
          if (patch.shareCount != null) { const el = document.getElementById('pmShareCount'); if (el) el.textContent = fmtNumber(patch.shareCount); }
        }
      };
      if (window.PBLive) window.PBLive.on('marketplace:activity', onActivity);
      else state.socket.on('marketplace:activity', onActivity);
    } catch (err) {
      console.warn('Socket unavailable', err);
    }
  }

  function loadFooter() {
    fetch('/api/client/settings').then(r => r.json()).then((data) => {
      const map = {};
      (data.settings || []).forEach(s => { map[s.key] = s.value; });
      const set = (id, v) => { const el = document.getElementById(id); if (el && v) el.textContent = v; };
      set('footerAbout', map.footer_about);
      set('footerAddress', map.footer_address);
      set('footerPhone', map.footer_phone || map.supportPhone || map.contactPhone);
      set('footerEmail', map.footer_email);
      set('footerCopyright', map.footer_copyright);
    }).catch(() => {});
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#hubUser')) {
      const menu = document.getElementById('hubMenu');
      if (menu) menu.classList.add('hidden');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeHubProduct(); closeHubShare(); }
  });

  document.addEventListener('DOMContentLoaded', () => {
    state.buyerLocation = savedBuyerLocation();
    if (state.buyerLocation) setLocationChip('GPS yabitswe');
    initNav();
    setupSocket();
    if (window.PBLive) {
      window.PBLive.watch(['products', 'marketplace'], scheduleHubRefresh);
    }
    loadFooter();
    loadHub(false);
    if (window.I18n) {
      const navLang = document.getElementById('navLang');
      if (navLang && typeof window.I18n.initLangSwitcher === 'function') window.I18n.initLangSwitcher(navLang);
    }
    setInterval(() => {
      if (document.visibilityState === 'visible') scheduleHubRefresh();
    }, 45000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') scheduleHubRefresh();
    });
  });
})();
