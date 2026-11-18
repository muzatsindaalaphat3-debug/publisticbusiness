(function () {
  'use strict';

  const UI = window.YoutubeUI;
  const params = new URLSearchParams(window.location.search);
  const state = {
    productId: params.get('productId') || '',
    q: (params.get('q') || '').trim(),
    lat: params.get('lat') || '',
    lng: params.get('lng') || '',
    data: null,
    videos: [],
    activeVideo: 0,
    user: null,
    intent: null,
    submitting: false
  };

  const els = {
    heroTitle: document.getElementById('spotHeroTitle'),
    heroSub: document.getElementById('spotHeroSub'),
    searchForm: document.getElementById('spotSearchForm'),
    searchInput: document.getElementById('spotSearchInput'),
    nearBtn: document.getElementById('spotNearBtn'),
    viewerNote: document.getElementById('spotViewerNote'),
    main: document.getElementById('spotMain'),
    error: document.getElementById('spotError'),
    errorText: document.getElementById('spotErrorText'),
    product: document.getElementById('spotProduct'),
    videoPlayer: document.getElementById('spotVideoPlayer'),
    videoTitle: document.getElementById('spotVideoTitle'),
    videoMeta: document.getElementById('spotVideoMeta'),
    videoExternal: document.getElementById('spotVideoExternal'),
    videoList: document.getElementById('spotVideoList'),
    relatedGrid: document.getElementById('spotRelatedGrid'),
    sellerGrid: document.getElementById('spotSellerGrid'),
    sellerCount: document.getElementById('spotSellerCount'),
    orderModal: document.getElementById('spotOrderModal'),
    orderKicker: document.getElementById('spotOrderKicker'),
    orderTitle: document.getElementById('spotOrderTitle'),
    orderProduct: document.getElementById('spotOrderProduct'),
    orderQty: document.getElementById('spotOrderQty'),
    orderQtyLabel: document.getElementById('spotOrderQtyLabel'),
    orderMessage: document.getElementById('spotOrderMessage'),
    orderError: document.getElementById('spotOrderError'),
    orderSubmit: document.getElementById('spotOrderSubmit'),
    toast: document.getElementById('spotToast')
  };

  const esc = UI.esc;
  const icon = UI.icon;

  function formatPrice(product) {
    if (product.price == null || product.price === '') return 'Price on request';
    const amount = Number(product.price);
    if (!Number.isFinite(amount)) return 'Price on request';
    const currency = String(product.currency || 'RWF').toUpperCase();
    try {
      return new Intl.NumberFormat('en-RW', {
        style: 'currency',
        currency,
        maximumFractionDigits: 0
      }).format(amount);
    } catch (error) {
      return `${currency} ${amount.toLocaleString('en-US')}`;
    }
  }

  function productImages(product) {
    const images = [];
    if (Array.isArray(product.images)) {
      product.images.forEach((img) => { if (img && !images.includes(img)) images.push(img); });
    } else if (typeof product.images === 'string' && product.images) {
      try {
        const parsed = JSON.parse(product.images);
        if (Array.isArray(parsed)) parsed.forEach((img) => { if (img && !images.includes(img)) images.push(img); });
      } catch (error) { /* legacy plain URL */ }
    }
    if (product.imageUrl && !images.includes(product.imageUrl)) images.unshift(product.imageUrl);
    return images;
  }

  function avatarHtml(person, sizeClass) {
    const name = (person && (person.businessName || person.name)) || 'P';
    const initial = esc(name.trim().charAt(0).toUpperCase() || 'P');
    if (person && person.avatar) {
      return `<img class="spot-avatar ${sizeClass || ''}" src="${esc(person.avatar)}" alt="${esc(name)}" loading="lazy">`;
    }
    return `<div class="spot-avatar spot-avatar-initial ${sizeClass || ''}">${initial}</div>`;
  }

  function distanceText(km, sameLocation) {
    if (km != null && Number.isFinite(Number(km))) return `${Number(km).toFixed(1)} km away`;
    if (sameLocation) return 'Same area';
    return '';
  }

  function toast(message, type) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.className = `spot-toast ${type === 'error' ? 'spot-toast-error' : 'spot-toast-success'}`;
    els.toast.classList.remove('hidden');
    window.clearTimeout(toast._timer);
    toast._timer = window.setTimeout(() => els.toast.classList.add('hidden'), 4200);
  }

  function showError(message) {
    els.main.classList.add('hidden');
    els.error.classList.remove('hidden');
    els.errorText.textContent = message || 'We could not load this spotlight.';
  }

  async function loadUser() {
    try {
      const response = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (!response.ok) return null;
      const data = await response.json();
      return data && data.user ? data.user : null;
    } catch (error) {
      return null;
    }
  }

  function renderProduct(product) {
    const images = productImages(product);
    const image = images[0] || '';
    const seller = product.seller || product.user || {};
    const sellerName = seller.businessName || seller.name || 'Seller';
    const storeHref = seller.storeSlug ? `/store/${encodeURIComponent(seller.storeSlug)}` : '/client';
    const distance = distanceText(product.sellerDistanceKm, product.sameLocation);
    const phone = String(seller.phone || '').replace(/[^0-9+]/g, '');
    const isBuyer = !state.user || state.user.role === 'CLIENT';
    const actionLabel = state.user ? (isBuyer ? '' : 'Buyer account required') : 'Login to order';

    els.product.innerHTML = `
      <div class="spot-product-media">
        ${image
          ? `<img src="${esc(image)}" alt="${esc(product.name || 'Product')}" loading="eager">`
          : `<div class="spot-product-noimg">${icon('shopping', 'w-10 h-10')}</div>`}
        ${product.category ? `<span class="spot-product-category">${esc(product.category)}</span>` : ''}
      </div>
      <div class="spot-product-body">
        <div class="spot-product-top">
          <span class="spot-product-kicker">Featured product</span>
          <span class="spot-product-avail">${product.isAvailable === false ? 'Unavailable' : 'Available now'}</span>
        </div>
        <h2 class="spot-product-title">${esc(product.name || 'Product')}</h2>
        <p class="spot-product-price">${esc(formatPrice(product))}</p>
        <p class="spot-product-description">${esc(product.description || 'The seller has not added a description yet.')}</p>
        <div class="spot-product-stats">
          <span>${icon('heart', 'w-4 h-4')} ${Number(product.likeCount || 0)} likes</span>
          <span>${icon('users', 'w-4 h-4')} ${Number(product.sellerFollowerCount || 0)} followers</span>
          ${distance ? `<span>${icon('mapPin', 'w-4 h-4')} ${esc(distance)}</span>` : ''}
        </div>
        <div class="spot-order-actions-row">
          <button type="button" class="spot-buy-btn" data-spot-order="buy" ${isBuyer ? '' : 'disabled'}>Buy now</button>
          <button type="button" class="spot-apply-btn" data-spot-order="apply" ${isBuyer ? '' : 'disabled'}>Apply / Request</button>
        </div>
        ${isBuyer ? '' : `<p class="spot-action-note">${esc(actionLabel)}. Only buyer accounts can place orders.</p>`}
        <div class="spot-owner">
          <div class="spot-owner-head">
            ${avatarHtml(seller, 'spot-avatar-lg')}
            <div class="spot-owner-copy">
              <p class="spot-owner-label">Owner</p>
              <h3>${esc(sellerName)}</h3>
              <p>${esc(seller.businessType || 'Seller')}${seller.location ? ` · ${esc(seller.location)}` : ''}</p>
            </div>
          </div>
          <div class="spot-owner-actions">
            <a class="spot-owner-link" href="${esc(storeHref)}">${icon('store', 'w-4 h-4')} Visit store</a>
            ${phone ? `<a class="spot-owner-link" href="tel:${esc(phone)}">${icon('phone', 'w-4 h-4')} Call</a>` : ''}
            ${phone ? `<a class="spot-owner-link" href="https://wa.me/${esc(phone.replace(/^\+/, ''))}" target="_blank" rel="noopener noreferrer">${icon('whatsappLogo', 'w-4 h-4')} WhatsApp</a>` : ''}
          </div>
        </div>
      </div>`;
  }

  function setPlayer(video) {
    if (!video || !video.id) return;
    els.videoPlayer.innerHTML = `<iframe src="${esc(UI.embedFor(video.id))}" title="${esc(video.title || 'YouTube video')}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
    els.videoTitle.textContent = video.title || 'YouTube video';
    const parts = [];
    if (video.channelTitle) parts.push(video.channelTitle);
    if (video.viewCount != null) parts.push(`${UI.formatCount(video.viewCount)} views`);
    const date = UI.formatDate(video.publishedAt);
    if (date) parts.push(date);
    els.videoMeta.textContent = parts.join(' · ');
    els.videoExternal.href = video.url || `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
    els.videoExternal.classList.remove('hidden');
  }

  function renderVideos(videos, youtubeError, query) {
    state.videos = Array.isArray(videos) ? videos : [];
    els.searchInput.value = query || state.q || 'trading';

    if (!state.videos.length) {
      if (youtubeError) {
        const message = youtubeError.code === 'NOT_CONFIGURED'
          ? 'YouTube is not configured for this site yet. The product spotlight still works.'
          : `YouTube could not return videos${youtubeError.message ? `: ${youtubeError.message}` : '.'}`;
        els.videoPlayer.innerHTML = UI.errorState(message);
        els.videoTitle.textContent = 'Videos unavailable';
        els.videoMeta.textContent = 'Product and seller information is still available.';
        els.videoExternal.classList.add('hidden');
      } else {
        els.videoPlayer.innerHTML = UI.emptyState(`No real videos matched “${query || 'this product'}”. Try another search.`);
        els.videoTitle.textContent = 'No videos found';
        els.videoMeta.textContent = '';
        els.videoExternal.classList.add('hidden');
      }
      els.videoList.innerHTML = '';
      return;
    }

    setPlayer(state.videos[0]);
    state.activeVideo = 0;
    els.videoList.innerHTML = state.videos.map((video, index) => `
      <button type="button" class="spot-video-item ${index === 0 ? 'active' : ''}" data-spot-video-index="${index}" aria-pressed="${index === 0 ? 'true' : 'false'}">
        <span class="spot-video-thumb">
          <img src="${esc(UI.thumbFor(video))}" alt="${esc(video.title || 'Video')}" loading="lazy" referrerpolicy="no-referrer">
          <span class="spot-video-play">${icon('play', 'w-4 h-4')}</span>
        </span>
        <span class="spot-video-copy">
          <strong>${esc(video.title || 'Untitled video')}</strong>
          <small>${esc(video.channelTitle || 'YouTube')}${video.publishedAt ? ` · ${esc(UI.formatDate(video.publishedAt))}` : ''}</small>
        </span>
      </button>`).join('');
  }

  function renderRelated(products) {
    if (!products || !products.length) {
      els.relatedGrid.innerHTML = UI.emptyState('No related products are available right now.');
      return;
    }
    els.relatedGrid.innerHTML = products.map((product) => {
      const images = productImages(product);
      const seller = product.user || {};
      const href = seller.storeSlug && product.slug
        ? `/store/${encodeURIComponent(seller.storeSlug)}/p/${encodeURIComponent(product.slug)}`
        : '/client';
      const distance = distanceText(product.sellerDistanceKm, product.sameLocation);
      return `<a class="spot-mini-product" href="${esc(href)}">
        <span class="spot-mini-media">
          ${images[0] ? `<img src="${esc(images[0])}" alt="${esc(product.name || 'Product')}" loading="lazy">` : `<span class="spot-mini-noimg">${icon('shopping', 'w-6 h-6')}</span>`}
        </span>
        <span class="spot-mini-body">
          <strong>${esc(product.name || 'Product')}</strong>
          <small>${esc(seller.businessName || seller.name || 'Seller')}</small>
          <span class="spot-mini-foot">
            <b>${esc(formatPrice(product))}</b>
            ${distance ? `<em>${esc(distance)}</em>` : ''}
          </span>
        </span>
      </a>`;
    }).join('');
  }

  function renderSellers(sellers) {
    if (!sellers || !sellers.length) {
      els.sellerGrid.innerHTML = UI.emptyState('No sellers are available right now.');
      els.sellerCount.textContent = '0 sellers';
      return;
    }
    els.sellerCount.textContent = `${sellers.length} seller${sellers.length === 1 ? '' : 's'}`;
    els.sellerGrid.innerHTML = sellers.map((seller) => {
      const name = seller.businessName || seller.name || 'Seller';
      const href = seller.storeSlug ? `/store/${encodeURIComponent(seller.storeSlug)}` : '/client';
      const distance = distanceText(seller.distanceKm, seller.sameLocation);
      return `<a class="spot-seller-card" href="${esc(href)}">
        ${avatarHtml(seller, 'spot-avatar-lg')}
        <span class="spot-seller-body">
          <strong>${esc(name)}</strong>
          <small>${esc(seller.businessType || 'Seller')}${seller.location ? ` · ${esc(seller.location)}` : ''}</small>
          <span class="spot-seller-stats">
            <span>${Number(seller.productCount || 0)} products</span>
            <span>${Number(seller.followerCount || 0)} followers</span>
            ${distance ? `<span>${esc(distance)}</span>` : ''}
          </span>
        </span>
      </a>`;
    }).join('');
  }

  function setViewerNote(data) {
    const bits = [];
    if (data.viewerLocation) bits.push(`Showing results near ${data.viewerLocation}.`);
    else bits.push('Login and set your location to see the nearest sellers first.');
    if (data.viewerCoordinates) bits.push('Browser location available.');
    els.viewerNote.textContent = bits.join(' ');
  }

  async function loadSpotlight() {
    const query = new URLSearchParams();
    if (state.productId) query.set('productId', state.productId);
    if (state.q) query.set('q', state.q);
    if (state.lat && state.lng) {
      query.set('lat', state.lat);
      query.set('lng', state.lng);
    }

    els.main.classList.remove('hidden');
    els.error.classList.add('hidden');
    els.product.innerHTML = '<div class="video-skeleton spot-product-skeleton"></div>';
    els.videoList.innerHTML = '<div class="video-skeleton spot-video-skeleton"></div><div class="video-skeleton spot-video-skeleton"></div>';
    els.relatedGrid.innerHTML = '<div class="video-skeleton"></div><div class="video-skeleton"></div><div class="video-skeleton"></div><div class="video-skeleton"></div>';
    els.sellerGrid.innerHTML = '<div class="video-skeleton"></div><div class="video-skeleton"></div><div class="video-skeleton"></div><div class="video-skeleton"></div>';

    try {
      const response = await fetch(`/api/client/spotlight?${query.toString()}`, { credentials: 'same-origin' });
      let data = null;
      try {
        data = await response.json();
      } catch (error) {
        data = null;
      }
      if (!response.ok) {
        throw new Error((data && (data.error || data.message)) || `Spotlight failed (${response.status})`);
      }
      state.data = data;
      state.q = data.query || state.q;
      if (data.product && data.product.id) state.productId = data.product.id;
      renderProduct(data.product);
      renderVideos(data.videos, data.youtube && data.youtube.error, data.query);
      renderRelated(data.relatedProducts);
      renderSellers(data.sellers);
      setViewerNote(data);
      if (data.product) {
        document.title = `${data.product.name || 'Product'} Spotlight - Publistic Business`;
        els.heroTitle.textContent = data.product.name || 'Product spotlight';
        els.heroSub.textContent = 'A real product from the marketplace, its owner, and real YouTube trading videos. Product and video results are stored exactly as the API returns them.';
      }
    } catch (error) {
      showError(error && error.message ? error.message : 'We could not load this spotlight.');
    }
  }

  function openOrder(intent) {
    if (!state.user) {
      const redirect = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.href = `/login?redirect=${redirect}`;
      return;
    }
    if (state.user.role !== 'CLIENT') {
      toast('Only buyer accounts can place orders. Sellers can share their store link instead.', 'error');
      return;
    }
    if (!state.data || !state.data.product) return;

    state.intent = intent;
    const product = state.data.product;
    els.orderKicker.textContent = intent === 'buy' ? 'Buy' : 'Apply';
    els.orderTitle.textContent = intent === 'buy' ? 'Confirm your order' : 'Send a request';
    els.orderProduct.textContent = `${product.name || 'Product'} · ${formatPrice(product)}`;
    els.orderQty.value = '1';
    els.orderMessage.value = '';
    els.orderError.classList.add('hidden');
    els.orderError.textContent = '';
    els.orderModal.classList.remove('hidden');
    els.orderModal.classList.add('open');
    document.body.style.overflow = 'hidden';
    window.setTimeout(() => els.orderQty.focus(), 30);
  }

  function closeOrder() {
    els.orderModal.classList.add('hidden');
    els.orderModal.classList.remove('open');
    document.body.style.overflow = '';
    state.intent = null;
  }

  async function submitOrder() {
    if (state.submitting || !state.intent || !state.data || !state.data.product) return;
    const intent = state.intent;
    const quantity = Number(els.orderQty.value);
    const message = els.orderMessage.value.trim();
    state.submitting = true;
    els.orderSubmit.disabled = true;
    els.orderSubmit.textContent = 'Sending...';
    els.orderError.classList.add('hidden');

    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          productId: state.data.product.id,
          intent,
          quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : undefined,
          message
        })
      });
      let data = null;
      try {
        data = await response.json();
      } catch (error) {
        data = null;
      }
      if (response.status === 401) {
        const redirect = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.href = `/login?redirect=${redirect}`;
        return;
      }
      if (!response.ok) {
        throw new Error((data && (data.error || data.message)) || `Order failed (${response.status})`);
      }
      closeOrder();
      toast(intent === 'buy' ? 'Order sent to the seller.' : 'Request sent to the seller.', 'success');
    } catch (error) {
      els.orderError.textContent = error && error.message ? error.message : 'Could not send your request.';
      els.orderError.classList.remove('hidden');
    } finally {
      state.submitting = false;
      els.orderSubmit.disabled = false;
      els.orderSubmit.textContent = 'Send request';
    }
  }

  els.searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const query = els.searchInput.value.trim();
    state.q = query;
    const url = new URL(window.location.href);
    if (query) url.searchParams.set('q', query);
    else url.searchParams.delete('q');
    window.history.replaceState({}, '', url.toString());
    loadSpotlight();
  });

  els.nearBtn.addEventListener('click', () => {
    if (!navigator.geolocation) {
      toast('Your browser does not support location sharing.', 'error');
      return;
    }
    els.nearBtn.disabled = true;
    els.nearBtn.textContent = 'Locating...';
    navigator.geolocation.getCurrentPosition(
      (position) => {
        state.lat = String(position.coords.latitude);
        state.lng = String(position.coords.longitude);
        const url = new URL(window.location.href);
        url.searchParams.set('lat', state.lat);
        url.searchParams.set('lng', state.lng);
        window.history.replaceState({}, '', url.toString());
        els.nearBtn.disabled = false;
        els.nearBtn.innerHTML = `${icon('mapPin', 'w-4 h-4')} Show nearest sellers`;
        loadSpotlight();
      },
      () => {
        els.nearBtn.disabled = false;
        els.nearBtn.innerHTML = `${icon('mapPin', 'w-4 h-4')} Show nearest sellers`;
        toast('Location permission was denied. Showing saved location only.', 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 }
    );
  });

  els.product.addEventListener('click', (event) => {
    const button = event.target.closest('[data-spot-order]');
    if (!button || button.disabled) return;
    openOrder(button.getAttribute('data-spot-order') === 'buy' ? 'buy' : 'apply');
  });

  els.videoList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-spot-video-index]');
    if (!button) return;
    const index = Number(button.getAttribute('data-spot-video-index'));
    const video = state.videos[index];
    if (!video) return;
    state.activeVideo = index;
    setPlayer(video);
    els.videoList.querySelectorAll('[data-spot-video-index]').forEach((el) => {
      const active = Number(el.getAttribute('data-spot-video-index')) === index;
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  });

  els.orderModal.addEventListener('click', (event) => {
    if (event.target.closest('[data-spot-close-order]') || event.target.classList.contains('spot-order-backdrop')) {
      closeOrder();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !els.orderModal.classList.contains('hidden')) closeOrder();
  });
  els.orderSubmit.addEventListener('click', submitOrder);

  loadUser().then((user) => {
    state.user = user;
    if (state.data && state.data.product) renderProduct(state.data.product);
  });
  loadSpotlight();
})();
