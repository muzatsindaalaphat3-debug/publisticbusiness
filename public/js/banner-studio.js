(function () {
  'use strict';

  var state = {
    products: [],
    brand: {},
    selectedIds: [],
    images: [],
    selectedImageByProduct: {},
    mediaPhotos: [],
    selectedMediaUrl: '',
    format: 'post',
    theme: 'midnight',
    touched: {},
    timer: null,
    elements: [],
    selectedId: null,
    edited: false,
    imageCache: {},
    nextId: 1
  };

  var THEMES = {
    midnight: {
      label: 'Luxury Dark',
      base: ['#050a1c', '#111e4b', '#063047'],
      glows: ['rgba(34,211,238,0.38)', 'rgba(99,102,241,0.34)', 'rgba(14,165,233,0.22)'],
      accent: '#fbbf24',
      accentText: '#111827',
      line: '#67e8f9',
      text: '#ffffff',
      muted: '#e2e8f0',
      panel: 'rgba(8,15,38,0.66)'
    },
    aurora: {
      label: 'Vibrant Kigali Market',
      base: ['#06111f', '#07323c', '#2a1152'],
      glows: ['rgba(52,211,153,0.34)', 'rgba(167,139,250,0.38)', 'rgba(34,211,238,0.28)'],
      accent: '#fde047',
      accentText: '#1f2937',
      line: '#5eead4',
      text: '#ffffff',
      muted: '#e2e8f0',
      panel: 'rgba(4,20,31,0.62)'
    },
    ember: {
      label: 'Promo Sale',
      base: ['#170713', '#4a0f2b', '#76260f'],
      glows: ['rgba(251,113,133,0.36)', 'rgba(245,158,11,0.34)', 'rgba(253,224,71,0.18)'],
      accent: '#fde047',
      accentText: '#291108',
      line: '#fda4af',
      text: '#ffffff',
      muted: '#ffe4e6',
      panel: 'rgba(35,8,20,0.64)'
    },
    market: {
      label: 'Kigali Market Sunrise',
      base: ['#071a2c', '#0c4b5c', '#b45309'],
      glows: ['rgba(251,146,60,0.34)', 'rgba(45,212,191,0.32)', 'rgba(250,204,21,0.2)'],
      accent: '#fb923c',
      accentText: '#1c1917',
      line: '#fcd34d',
      text: '#ffffff',
      muted: '#ffedd5',
      panel: 'rgba(6,32,44,0.62)'
    },
    minimal: {
      label: 'Clean Minimalist',
      base: ['#f8fafc', '#e2e8f0', '#cbd5e1'],
      glows: ['rgba(255,255,255,0.55)', 'rgba(148,163,184,0.28)', 'rgba(255,255,255,0.4)'],
      accent: '#2563eb',
      accentText: '#ffffff',
      line: '#475569',
      text: '#0f172a',
      muted: '#475569',
      panel: 'rgba(255,255,255,0.72)'
    }
  };

  var FONTS = ['Arial', 'Trebuchet MS', 'Georgia', 'Impact', 'Courier New'];
  var NUMERIC_PROPS = {
    size: 1, letterSpacing: 1, rotation: 1, radius: 1, shadow: 1, zoom: 1,
    opacity: 1, strokeWidth: 1, x: 1, y: 1, w: 1, h: 1
  };

  function value(id) {
    var el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  }

  function note(message, error) {
    var el = document.getElementById('bannerSaveNote');
    if (!el) return;
    el.textContent = message || '';
    el.style.color = error ? '#dc2626' : '#047857';
  }

  function escapeText(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/`/g, '&#96;');
  }

  function escapeAttr(value) {
    return escapeText(value).replace(/\n/g, '&#10;').replace(/\r/g, '&#13;');
  }

  function number(value, fallback) {
    var parsed = parseFloat(value);
    return isFinite(parsed) ? parsed : fallback;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function safeColor(value, fallback) {
    var color = String(value == null ? '' : value).trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(color)) return color;
    if (/^rgba?\([0-9.,%\s]+\)$/.test(color)) return color;
    if (color === 'transparent' || color === 'white' || color === 'black') return color;
    return fallback || '#ffffff';
  }

  function safeFont(font) {
    return FONTS.indexOf(font) !== -1 ? font : 'Arial';
  }

  function colorInput(value, fallback) {
    var color = safeColor(value, fallback);
    return /^#[0-9a-fA-F]{6}$/.test(color) ? color : fallback;
  }

  function markEdited() {
    state.edited = true;
  }

  function parseGallery(product) {
    var list = [];
    if (Array.isArray(product.images)) {
      product.images.forEach(function (url) { if (url && list.indexOf(url) === -1) list.push(url); });
    } else if (typeof product.images === 'string' && product.images) {
      try {
        var parsed = JSON.parse(product.images);
        if (Array.isArray(parsed)) parsed.forEach(function (url) { if (url && list.indexOf(url) === -1) list.push(url); });
      } catch (error) {
        if (product.images.indexOf('/uploads/') === 0 || /^https?:\/\//i.test(product.images)) list.push(product.images);
      }
    }
    if (product.imageUrl && list.indexOf(product.imageUrl) === -1) list.unshift(product.imageUrl);
    return list.slice(0, 8);
  }

  function bannerImageUrl(url) {
    if (!url) return '';
    if (url.indexOf('/uploads/') === 0) return url;
    if (/^https?:\/\//i.test(url)) return '/api/banners/image?url=' + encodeURIComponent(url);
    return '';
  }

  function markBannerField(field) {
    state.touched[field] = true;
  }

  function queueBannerRender(skipInspector) {
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(function () { generateBanner(false, skipInspector); }, 120);
  }

  function applyProductDefaults() {
    var first = state.products.filter(function (product) { return state.selectedIds.indexOf(product.id) !== -1; })[0];
    var titleEl = document.getElementById('bannerTitle');
    var priceEl = document.getElementById('bannerPrice');
    var currencyEl = document.getElementById('bannerCurrency');
    var phoneEl = document.getElementById('bannerPhone');
    var brandEl = document.getElementById('bannerBrand');
    var socialEl = document.getElementById('bannerSocial');

    if (first && !state.touched.title && titleEl) titleEl.value = first.name || '';
    if (first && !state.touched.price && priceEl) priceEl.value = first.price != null ? String(first.price) : '';
    if (first && !state.touched.currency && currencyEl) currencyEl.value = first.currency || 'RWF';
    if (!state.touched.phone && phoneEl) phoneEl.value = state.brand.phone || (getUser() || {}).phone || '';
    if (!state.touched.brand && brandEl) brandEl.value = state.brand.businessName || (getUser() || {}).businessName || '';
    if (!state.touched.social && socialEl) {
      var social = (state.brand.socialAccounts || []).filter(function (account) { return account.accountName; })[0];
      socialEl.value = social ? social.accountName : (state.brand.phone ? 'Call / WhatsApp ' + state.brand.phone : '');
    }
  }

  function loadBannerImage(src) {
    return new Promise(function (resolve) {
      if (!src) return resolve(null);
      if (state.imageCache[src]) return resolve(state.imageCache[src]);
      var image = new Image();
      image.decoding = 'async';
      image.onload = function () {
        state.imageCache[src] = image;
        resolve(image);
      };
      image.onerror = function () { resolve(null); };
      image.src = src;
    });
  }

  function makeElement(type, props) {
    var element = {
      id: 'pel' + (state.nextId++),
      type: type,
      x: 0.1,
      y: 0.1,
      w: 0.3,
      h: 0.1,
      rotation: 0,
      locked: false,
      opacity: 1,
      z: state.elements.length
    };
    Object.assign(element, props || {});
    state.elements.push(element);
    return element;
  }

  function defaultElements() {
    var story = state.format === 'story';
    var palette = THEMES[state.theme] || THEMES.midnight;
    var accent = palette.accent;
    var accentText = palette.accentText;
    var text = palette.text;
    var muted = palette.muted;
    state.elements = [];
    state.nextId = 1;

    if (story) {
      makeElement('badge', { x: 0.62, y: 0.045, w: 0.32, h: 0.06, text: 'NEW ARRIVAL', fill: accent, textColor: accentText, radius: 999, size: 30 });
      makeElement('text', { field: 'brand', x: 0.06, y: 0.055, w: 0.5, h: 0.05, font: 'Trebuchet MS', size: 30, weight: 800, color: text, align: 'left', shadow: state.theme !== 'minimal', highlight: true, highlightColor: 'rgba(15,23,42,0.72)' });
      makeElement('text', { field: 'title', x: 0.06, y: 0.14, w: 0.88, h: 0.18, font: 'Arial', size: 78, weight: 900, color: text, align: 'left', shadow: state.theme !== 'minimal' });
      makeElement('text', { field: 'tagline', x: 0.06, y: 0.33, w: 0.84, h: 0.07, font: 'Trebuchet MS', size: 34, weight: 600, color: muted, align: 'left', shadow: state.theme !== 'minimal' });
      makeElement('image', { x: 0.06, y: 0.43, w: 0.88, h: 0.36, radius: 42, shadow: 36, zoom: 1.02, blend: 'normal', fit: 'cover' });
      makeElement('text', { field: 'price', x: 0.06, y: 0.81, w: 0.48, h: 0.08, font: 'Arial', size: 58, weight: 900, color: accent, align: 'left', shadow: state.theme !== 'minimal', highlight: true, highlightColor: 'rgba(15,23,42,0.72)' });
      makeElement('cta', { field: 'cta', x: 0.06, y: 0.9, w: 0.62, h: 0.06, text: 'ORDER NOW', fill: accent, textColor: accentText, radius: 999, size: 32 });
      makeElement('contact', { field: 'social', x: 0.06, y: 0.958, w: 0.7, h: 0.028, fill: '#25d366', textColor: '#ffffff', size: 20 });
    } else {
      makeElement('badge', { x: 0.78, y: 0.06, w: 0.17, h: 0.065, text: '-20% OFF', fill: accent, textColor: accentText, radius: 999, size: 26 });
      makeElement('text', { field: 'brand', x: 0.05, y: 0.06, w: 0.46, h: 0.05, font: 'Trebuchet MS', size: 28, weight: 800, color: text, align: 'left', shadow: state.theme !== 'minimal', highlight: true, highlightColor: 'rgba(15,23,42,0.72)' });
      makeElement('text', { field: 'title', x: 0.05, y: 0.15, w: 0.47, h: 0.23, font: 'Arial', size: 70, weight: 900, color: text, align: 'left', shadow: state.theme !== 'minimal' });
      makeElement('text', { field: 'tagline', x: 0.05, y: 0.4, w: 0.44, h: 0.08, font: 'Trebuchet MS', size: 30, weight: 600, color: muted, align: 'left', shadow: state.theme !== 'minimal' });
      makeElement('image', { x: 0.55, y: 0.15, w: 0.4, h: 0.6, radius: 30, shadow: 34, zoom: 1.02, blend: 'normal', fit: 'cover' });
      makeElement('text', { field: 'price', x: 0.05, y: 0.52, w: 0.36, h: 0.08, font: 'Arial', size: 52, weight: 900, color: accent, align: 'left', shadow: state.theme !== 'minimal', highlight: true, highlightColor: 'rgba(15,23,42,0.72)' });
      makeElement('cta', { field: 'cta', x: 0.05, y: 0.74, w: 0.42, h: 0.065, text: 'ORDER NOW', fill: accent, textColor: accentText, radius: 999, size: 30 });
      makeElement('contact', { field: 'social', x: 0.05, y: 0.86, w: 0.46, h: 0.035, fill: '#25d366', textColor: '#ffffff', size: 20 });
    }
    syncProductElements();
  }

  function syncProductElements() {
    var images = state.elements.filter(function (element) { return element.type === 'image'; });
    state.elements = state.elements.filter(function (element) { return element.type !== 'image'; });
    state.images.forEach(function (item, index) {
      var existing = images[index];
      var element = makeElement('image', {
        x: existing ? number(existing.x, 0.55) : (state.format === 'story' ? 0.06 : 0.55),
        y: existing ? number(existing.y, 0.15) : (state.format === 'story' ? 0.43 + index * 0.12 : 0.15 + index * 0.2),
        w: existing ? number(existing.w, 0.4) : (state.format === 'story' ? 0.88 : 0.4),
        h: existing ? number(existing.h, 0.6) : (state.format === 'story' ? 0.36 : 0.6),
        rotation: existing ? number(existing.rotation, 0) : 0,
        locked: existing ? Boolean(existing.locked) : false,
        opacity: existing ? number(existing.opacity, 1) : 1,
        radius: existing ? number(existing.radius, 30) : 30,
        shadow: existing ? number(existing.shadow, 34) : 34,
        zoom: existing ? number(existing.zoom, 1.02) : 1.02,
        blend: existing ? (existing.blend || 'normal') : 'normal',
        fit: 'cover',
        src: item.src,
        name: item.name
      });
      if (existing) element.z = number(existing.z, element.z);
    });
  }

  function ensureElements() {
    if (!state.elements.length) defaultElements();
  }

  function selectedElement() {
    return state.elements.filter(function (element) { return element.id === state.selectedId; })[0] || null;
  }

  function getElementText(element) {
    var phone = value('bannerPhone') || state.brand.phone || '';
    if (element.field === 'brand') return value('bannerBrand') || state.brand.businessName || 'YOUR BRAND';
    if (element.field === 'title') return value('bannerTitle') || (state.products.length ? state.products[0].name : '') || 'PRODUCT TITLE';
    if (element.field === 'tagline') return value('bannerTagline');
    if (element.field === 'price') {
      var price = value('bannerPrice');
      if (!price) return '';
      var currency = value('bannerCurrency') || 'RWF';
      return /^[0-9.,]+$/.test(price) ? price + ' ' + currency : price;
    }
    if (element.field === 'cta') return 'ORDER NOW' + (phone ? '  /  ' + phone : '');
    if (element.field === 'social') return value('bannerSocial') || (phone ? 'Call / WhatsApp ' + phone : 'publistic.rw');
    return String(element.text || '');
  }

  function setBannerProductImage(productId, src) {
    state.selectedImageByProduct[productId] = src;
    setBannerProducts();
  }

  async function setBannerProducts() {
    var checks = Array.prototype.slice.call(document.querySelectorAll('.banner-product-check:checked') || []);
    if (checks.length > 3) {
      checks.slice(3).forEach(function (item) { item.checked = false; });
      checks = checks.slice(0, 3);
    }

    state.selectedIds = checks.map(function (item) { return item.value; });
    document.querySelectorAll('.banner-pick').forEach(function (el) {
      var active = state.selectedIds.indexOf(el.getAttribute('data-pick')) !== -1;
      el.style.borderColor = active ? '#4f46e5' : '#e2e8f0';
      el.style.boxShadow = active ? '0 0 0 3px rgba(99,102,241,0.14)' : 'none';
    });

    var loaded = await Promise.all(state.selectedIds.map(function (id) {
      var product = state.products.filter(function (item) { return item.id === id; })[0] || {};
      var gallery = product.gallery || parseGallery(product);
      var src = state.selectedImageByProduct[id] || gallery[0] || product.imageUrl || '';
      return loadBannerImage(bannerImageUrl(src)).then(function (image) {
        return image ? { image: image, name: product.name || '', src: src } : null;
      });
    }));

    state.images = loaded.filter(Boolean);
    applyProductDefaults();
    ensureElements();
    syncProductElements();
    generateBanner();
  }

  function toolbarHTML() {
    return '<div class="poster-toolbar">' +
      '<button type="button" class="poster-tool" onclick="addPosterText()" title="Add text">T</button>' +
      '<button type="button" class="poster-tool" onclick="addPosterBadge(\'-20% OFF\')" title="-20% OFF badge">%</button>' +
      '<button type="button" class="poster-tool" onclick="addPosterBadge(\'NEW ARRIVAL\')" title="New arrival badge">NEW</button>' +
      '<button type="button" class="poster-tool" onclick="addPosterBadge(\'FREE DELIVERY\')" title="Free delivery badge">FREE</button>' +
      '<button type="button" class="poster-tool" onclick="addPosterCta()" title="Call to action">CTA</button>' +
      '<button type="button" class="poster-tool" onclick="addPosterContact()" title="WhatsApp contact badge">WA</button>' +
      '<button type="button" class="poster-tool" onclick="addPosterShape(\'rect\')" title="Rectangle">â–­</button>' +
      '<button type="button" class="poster-tool" onclick="addPosterShape(\'circle\')" title="Circle">â—</button>' +
      '<button type="button" class="poster-tool" onclick="addPosterShape(\'triangle\')" title="Triangle">â–²</button>' +
      '<button type="button" class="poster-tool" onclick="addPosterShape(\'frame\')" title="Frame">â–¢</button>' +
      '<button type="button" class="poster-tool" onclick="addPosterImage()" title="Add product image">IMG</button>' +
      '<button type="button" class="poster-tool poster-tool-danger" onclick="posterLayerAction(\'delete\')" title="Delete selected">âŒ«</button>' +
      '</div>';
  }

  async function renderBanners() {
    var main = document.getElementById('mainContent');
    if (!main) return;
    main.innerHTML = loadingHTML('Kurura Poster Studio...');

    var banners = [];
    var products = [];
    var brand = {};

    try {
      var results = await Promise.all([
        fetch('/api/banners', { headers: authHeaders() }),
        fetch('/api/products', { headers: authHeaders() }),
        fetch('/api/banners/brand', { headers: authHeaders() })
      ]);
      var bannerData = await results[0].json().catch(function () { return {}; });
      var productData = await results[1].json().catch(function () { return {}; });
      var brandData = await results[2].json().catch(function () { return {}; });
      if (results[0].ok) banners = bannerData.banners || [];
      if (results[1].ok) products = productData.products || [];
      if (results[2].ok) brand = brandData.brand || {};
    } catch (error) {
      main.innerHTML = errorHTML(friendlyError(error), 'renderBanners');
      return;
    }

    state.products = products.map(function (product) {
      return Object.assign({}, product, { gallery: parseGallery(product) });
    }).filter(function (product) { return product.gallery.length > 0; });
    state.brand = brand;
    state.selectedIds = state.products.length ? [state.products[0].id] : [];
    state.selectedImageByProduct = {};
    state.touched = {};
    state.images = [];
    state.imageCache = {};
    state.elements = [];
    state.selectedId = null;
    state.edited = false;
    state.mediaPhotos = [];
    state.selectedMediaUrl = '';
    window.__posterLibrary = banners;

    var initial = state.products[0] || {};
    var initialPhone = brand.phone || (getUser() || {}).phone || '';
    var initialBrand = brand.businessName || (getUser() || {}).businessName || '';
    var initialSocial = (brand.socialAccounts || []).filter(function (account) { return account.accountName; })[0];

    var productPicker = state.products.length
      ? '<div class="mb-5">' +
          '<p class="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">Product media &mdash; choose up to 3</p>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">' +
            state.products.map(function (product, index) {
              var checked = index === 0 ? ' checked' : '';
              var variants = product.gallery.length > 1
                ? '<select class="banner-variant mt-1 w-full text-[10px] rounded-lg border border-slate-200 p-1" data-product="' + escapeAttr(product.id) + '" onchange="setBannerProductImage(this.getAttribute(\'data-product\'), this.value)">' +
                    product.gallery.map(function (url, i) {
                      return '<option value="' + escapeAttr(url) + '">Photo ' + (i + 1) + '</option>';
                    }).join('') +
                  '</select>'
                : '';
              return '<label class="banner-pick flex items-start gap-2 p-2 rounded-xl border cursor-pointer bg-white" data-pick="' + escapeAttr(product.id) + '" style="border-color:#e2e8f0">' +
                '<input type="checkbox" class="banner-product-check mt-1" value="' + escapeAttr(product.id) + '"' + checked + ' onchange="setBannerProducts()">' +
                '<img src="' + escapeAttr(bannerImageUrl(product.gallery[0])) + '" alt="" class="w-12 h-12 rounded-lg object-cover bg-slate-100">' +
                '<span class="min-w-0 flex-1"><span class="block text-xs font-semibold text-slate-700 truncate">' + escapeText(product.name) + '</span>' +
                '<span class="block text-[10px] text-slate-400">' + product.gallery.length + ' photo' + (product.gallery.length === 1 ? '' : 's') + '</span>' + variants + '</span>' +
              '</label>';
            }).join('') +
          '</div>' +
        '</div>'
      : '<p class="text-sm text-slate-400 mb-5">Add a product photo in Products to blend it into a professional poster.</p>';

    main.innerHTML =
      '<div class="fade-in">' +
        '<div class="flex flex-col md:flex-row md:items-end md:justify-between gap-3 mb-6">' +
          '<div>' +
            '<h1 class="text-2xl font-bold text-slate-900 flex items-center gap-2"><i data-icon="sparkles"></i> Poster Creator Studio</h1>' +
            '<p class="text-sm text-slate-500 mt-1">Click any element to edit it. Drag, resize or rotate directly on the canvas.</p>' +
          '</div>' +
          '<div class="flex gap-2 flex-wrap">' +
            '<button onclick="suggestBannerCopy()" class="btn-secondary flex items-center gap-2"><i data-icon="sparkles"></i> Suggest copy</button>' +
            '<button onclick="generateBanner()" class="btn-secondary flex items-center gap-2"><i data-icon="palette"></i> Refresh</button>' +
          '</div>' +
        '</div>' +

        '<div class="poster-workspace">' +
          toolbarHTML() +
          '<div class="bg-white rounded-2xl p-4 shadow-sm">' +
            '<div class="poster-stage-wrap" id="posterStage">' +
              '<canvas id="bannerCanvas" width="1080" height="1080"></canvas>' +
              '<div class="poster-overlay" id="bannerOverlay"></div>' +
            '</div>' +
            '<p id="bannerSaveNote" class="text-xs text-center mt-3" style="min-height:16px"></p>' +
            '<div class="flex gap-2 justify-center flex-wrap mt-2">' +
              '<button onclick="downloadBanner(\'png\')" class="btn-secondary">Download PNG</button>' +
              '<button onclick="downloadBanner(\'jpeg\')" class="btn-secondary">Download JPG</button>' +
              '<button onclick="sendBannerToPostStudio()" class="btn-primary">Send to Post Studio</button>' +
              '<button onclick="saveBanner()" class="btn-secondary"><i data-icon="save"></i> Save poster</button>' +
            '</div>' +
          '</div>' +
          '<div class="poster-inspector" id="bannerInspector"></div>' +
        '</div>' +

        '<div class="bg-white rounded-2xl p-5 shadow-sm mt-6">' +
          '<div class="mb-5 rounded-xl border border-slate-200 p-4 bg-slate-50">' +
            '<div class="flex items-start justify-between gap-3 flex-wrap">' +
              '<div>' +
                '<p class="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1" data-i18n="flyer.mediaTitle">Media Photos</p>' +
                '<p class="text-xs text-slate-500" data-i18n="flyer.mediaHint">Choose an uploaded product photo to create an AI flyer.</p>' +
              '</div>' +
              '<div class="flex gap-2 flex-wrap">' +
                '<button type="button" onclick="pickBannerMediaPhoto()" class="btn-secondary text-sm" data-i18n="flyer.choosePhoto">Choose photo</button>' +
                '<label class="btn-secondary text-sm cursor-pointer" style="margin:0">' +
                  '<span data-i18n="flyer.uploadPhoto">Upload photo</span>' +
                  '<input type="file" accept="image/*" class="hidden" onchange="uploadBannerMediaPhoto(this)">' +
                '</label>' +
                '<button type="button" onclick="aiFlyerFromMedia()" class="btn-primary text-sm" data-i18n="flyer.aiFlyer">AI Flyer (free tone)</button>' +
              '</div>' +
            '</div>' +
            '<div id="bannerMediaStatus" class="text-xs text-slate-500 mt-2"></div>' +
            '<div id="bannerMediaPicker" class="hidden mt-3 grid grid-cols-3 sm:grid-cols-6 gap-2"></div>' +
          '</div>' +
          productPicker +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">' +
            '<div>' +
              '<label class="block text-xs font-bold text-slate-600 mb-1" for="bannerFormat">Canvas preset</label>' +
              '<select id="bannerFormat" onchange="setBannerFormat(this.value)" class="input-field">' +
                '<option value="post">Square post &middot; 1080 Ã— 1080</option>' +
                '<option value="wide">Landscape &middot; 1200 Ã— 630</option>' +
                '<option value="story">Story / reel &middot; 1080 Ã— 1920</option>' +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label class="block text-xs font-bold text-slate-600 mb-1" for="bannerTheme">AI background preset</label>' +
              '<select id="bannerTheme" onchange="setBannerTheme(this.value)" class="input-field">' +
                Object.keys(THEMES).map(function (key) {
                  return '<option value="' + key + '">' + THEMES[key].label + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="space-y-3">' +
            '<div>' +
              '<label class="block text-xs font-bold text-slate-600 mb-1" for="bannerTitle">Product title</label>' +
              '<input type="text" id="bannerTitle" maxlength="140" class="input-field" oninput="markBannerField(\'title\');queueBannerRender()" placeholder="Premium product name" value="' + escapeAttr(initial.name || '') + '">' +
            '</div>' +
            '<div>' +
              '<label class="block text-xs font-bold text-slate-600 mb-1" for="bannerTagline">Tagline</label>' +
              '<input type="text" id="bannerTagline" maxlength="180" class="input-field" oninput="queueBannerRender()" placeholder="Short, confident promise">' +
            '</div>' +
            '<div class="grid grid-cols-2 gap-3">' +
              '<div>' +
                '<label class="block text-xs font-bold text-slate-600 mb-1" for="bannerPrice">Price</label>' +
                '<input type="text" id="bannerPrice" maxlength="40" class="input-field" oninput="markBannerField(\'price\');queueBannerRender()" placeholder="25000" value="' + escapeAttr(initial.price != null ? String(initial.price) : '') + '">' +
              '</div>' +
              '<div>' +
                '<label class="block text-xs font-bold text-slate-600 mb-1" for="bannerCurrency">Currency</label>' +
                '<input type="text" id="bannerCurrency" maxlength="8" class="input-field" oninput="markBannerField(\'currency\');queueBannerRender()" value="' + escapeAttr(initial.currency || 'RWF') + '">' +
              '</div>' +
            '</div>' +
            '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
              '<div>' +
                '<label class="block text-xs font-bold text-slate-600 mb-1" for="bannerPhone">Phone / WhatsApp</label>' +
                '<input type="text" id="bannerPhone" maxlength="40" class="input-field" oninput="markBannerField(\'phone\');queueBannerRender()" value="' + escapeAttr(initialPhone) + '">' +
              '</div>' +
              '<div>' +
                '<label class="block text-xs font-bold text-slate-600 mb-1" for="bannerBrand">Business name</label>' +
                '<input type="text" id="bannerBrand" maxlength="80" class="input-field" oninput="markBannerField(\'brand\');queueBannerRender()" value="' + escapeAttr(initialBrand) + '">' +
              '</div>' +
            '</div>' +
            '<div>' +
              '<label class="block text-xs font-bold text-slate-600 mb-1" for="bannerSocial">Social handle / contact line</label>' +
              '<input type="text" id="bannerSocial" maxlength="100" class="input-field" oninput="markBannerField(\'social\');queueBannerRender()" placeholder="@yourbusiness" value="' + escapeAttr(initialSocial ? initialSocial.accountName : (initialPhone ? 'Call / WhatsApp ' + initialPhone : '')) + '">' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="bg-white rounded-2xl p-6 shadow-sm mt-6">' +
          '<h3 class="font-bold text-slate-900 mb-4">Saved posters</h3>' +
          (banners.length === 0
            ? '<p class="text-slate-400 text-center py-6">No saved posters yet.</p>'
            : '<div class="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">' +
              banners.map(function (banner) {
                var url = banner.imageUrl || '';
                var safeUrl = isSafeBannerUrl(url) ? escapeAttr(url) : '';
                return '<div class="rounded-xl border border-slate-200 p-2">' +
                  (safeUrl
                    ? '<img src="' + safeUrl + '" alt="' + escapeAttr(banner.title) + '" class="w-full aspect-square object-cover rounded-lg bg-slate-100">'
                    : '<div class="w-full aspect-square rounded-lg bg-slate-100 flex items-center justify-center"><i data-icon="palette" class="text-slate-400"></i></div>') +
                  '<p class="text-xs font-semibold text-slate-700 truncate mt-2">' + escapeText(banner.title) + '</p>' +
                  '<div class="flex items-center justify-between mt-1">' +
                    '<span class="text-[10px] text-slate-400">' + new Date(banner.createdAt).toLocaleDateString() + '</span>' +
                    '<span class="flex gap-1">' +
                      '<button onclick="editPoster(\'' + escapeAttr(banner.id) + '\')" class="text-brand-600 p-1" title="Edit"><i data-icon="palette" class="w-4 h-4"></i></button>' +
                      (safeUrl ? '<a href="' + safeUrl + '" download target="_blank" rel="noopener" class="text-brand-600 p-1" title="Download"><i data-icon="download" class="w-4 h-4"></i></a>' : '') +
                      '<button onclick="deleteBanner(\'' + escapeAttr(banner.id) + '\')" class="text-red-500 p-1" title="Delete"><i data-icon="trash" class="w-4 h-4"></i></button>' +
                    '</span>' +
                  '</div>' +
                '</div>';
              }).join('') +
              '</div>') +
        '</div>' +
      '</div>';

    if (window.IconLoader) window.IconLoader.apply(main);
    bindPosterOverlay();
    setBannerProducts();
  }

  function bindPosterOverlay() {
    var overlay = document.getElementById('bannerOverlay');
    if (!overlay || overlay.dataset.bound) return;
    overlay.dataset.bound = '1';
    overlay.addEventListener('pointerdown', function (event) {
      var target = event.target;
      var handle = target.closest ? target.closest('[data-handle]') : null;
      var node = target.closest ? target.closest('.poster-el') : null;
      if (!node) {
        state.selectedId = null;
        renderOverlay();
        return;
      }
      startPosterDrag(event, node.getAttribute('data-id'), handle ? handle.getAttribute('data-handle') : 'move');
    });
  }

  function isSafeBannerUrl(url) {
    return typeof url === 'string' && (url.indexOf('/uploads/') === 0 || /^https?:\/\//i.test(url));
  }

  function bannerSize(format) {
    if (format === 'wide') return { w: 1200, h: 630 };
    if (format === 'story') return { w: 1080, h: 1920 };
    return { w: 1080, h: 1080 };
  }

  function setBannerFormat(format) {
    state.format = ['post', 'wide', 'story'].indexOf(format) !== -1 ? format : 'post';
    var canvas = document.getElementById('bannerCanvas');
    if (!canvas) return;
    var size = bannerSize(state.format);
    canvas.width = size.w;
    canvas.height = size.h;
    if (!state.edited) defaultElements();
    generateBanner();
  }

  function setBannerTheme(theme) {
    state.theme = THEMES[theme] ? theme : 'midnight';
    if (!state.edited) defaultElements();
    generateBanner();
  }

  function startPosterDrag(event, id, mode) {
    var element = state.elements.filter(function (item) { return item.id === id; })[0];
    if (!element || element.locked) return;
    event.preventDefault();
    event.stopPropagation();
    state.selectedId = id;
    var stage = document.getElementById('posterStage');
    var rect = stage.getBoundingClientRect();
    var start = {
      x: event.clientX,
      y: event.clientY,
      elX: element.x,
      elY: element.y,
      elW: element.w,
      elH: element.h,
      rotation: element.rotation
    };
    var cx = rect.left + (element.x + element.w / 2) * rect.width;
    var cy = rect.top + (element.y + element.h / 2) * rect.height;
    var startAngle = Math.atan2(event.clientY - cy, event.clientX - cx) * 180 / Math.PI;

    function move(moveEvent) {
      var dx = (moveEvent.clientX - start.x) / rect.width;
      var dy = (moveEvent.clientY - start.y) / rect.height;
      if (mode === 'move') {
        element.x = clamp(start.elX + dx, -0.1, 1 - 0.03);
        element.y = clamp(start.elY + dy, -0.1, 1 - 0.03);
      } else if (mode === 'rotate') {
        var angle = Math.atan2(moveEvent.clientY - cy, moveEvent.clientX - cx) * 180 / Math.PI;
        element.rotation = start.rotation + angle - startAngle;
      } else {
        var nextX = start.elX;
        var nextY = start.elY;
        var nextW = start.elW + dx;
        var nextH = start.elH + dy;
        if (mode.indexOf('w') !== -1) {
          nextX = start.elX + dx;
          nextW = start.elW - dx;
        }
        if (mode.indexOf('n') !== -1) {
          nextY = start.elY + dy;
          nextH = start.elH - dy;
        }
        if (nextW < 0.04) {
          nextW = 0.04;
          if (mode.indexOf('w') !== -1) nextX = start.elX + start.elW - 0.04;
        }
        if (nextH < 0.02) {
          nextH = 0.02;
          if (mode.indexOf('n') !== -1) nextY = start.elY + start.elH - 0.02;
        }
        element.x = clamp(nextX, -0.1, 1.06);
        element.y = clamp(nextY, -0.1, 1.06);
        element.w = clamp(nextW, 0.04, 1.2);
        element.h = clamp(nextH, 0.02, 1.2);
      }
      markEdited();
      generateBanner(true);
      renderOverlay(true);
    }

    function up() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      renderInspector();
    }

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function renderOverlay(skipInspector) {
    var overlay = document.getElementById('bannerOverlay');
    if (!overlay) return;
    var stage = document.getElementById('posterStage');
    var rect = stage ? stage.getBoundingClientRect() : { width: 1080, height: 1080 };
    var size = bannerSize(state.format);
    var scale = rect.width ? rect.width / size.w : 1;
    var sorted = state.elements.slice().sort(function (a, b) { return a.z - b.z; });
    overlay.innerHTML = sorted.map(function (element) { return elementHTML(element, scale); }).join('');
    if (!skipInspector) renderInspector();
  }

  function elementHTML(element, scale) {
    var selected = element.id === state.selectedId;
    var classes = 'poster-el poster-' + element.type + (selected ? ' selected' : '') + (element.locked ? ' locked' : '');
    var style = 'left:' + (element.x * 100) + '%;top:' + (element.y * 100) + '%;width:' + (element.w * 100) + '%;height:' + (element.h * 100) + '%;' +
      'transform:rotate(' + number(element.rotation, 0) + 'deg);opacity:' + clamp(number(element.opacity, 1), 0, 1) + ';z-index:' + number(element.z, 1) + ';';
    var content = '';
    var text = getElementText(element);
    var size = clamp(number(element.size, 42), 10, 240) * scale;
    var color = safeColor(element.color || element.textColor, '#ffffff');

    if (element.type === 'image') {
      style += 'border-radius:' + clamp(number(element.radius, 28), 0, 200) * scale + 'px;';
      content = '<img src="' + escapeAttr(element.src || '') + '" alt="" style="transform:scale(' + clamp(number(element.zoom, 1), 0.5, 3) + ');filter:drop-shadow(0 ' + clamp(number(element.shadow, 30), 0, 100) * scale + 'px ' + clamp(number(element.shadow, 30), 0, 100) * scale + 'px rgba(0,0,0,0.45))">';
    } else if (element.type === 'shape') {
      var shapeFill = element.gradient
        ? 'linear-gradient(135deg,' + safeColor(element.fill, '#6366f1') + ',' + safeColor(element.stroke, '#22d3ee') + ')'
        : safeColor(element.fill, 'rgba(255,255,255,0.2)');
      if (element.shape === 'circle') style += 'border-radius:50%;';
      else if (element.shape === 'triangle') style += 'clip-path:polygon(50% 0,100% 100%,0 100%);';
      else if (element.shape === 'frame') style += 'background:transparent;border:' + clamp(number(element.strokeWidth, 3), 1, 20) * scale + 'px solid ' + safeColor(element.stroke, '#ffffff') + ';border-radius:' + clamp(number(element.radius, 18), 0, 200) * scale + 'px;';
      else style += 'background:' + shapeFill + ';border-radius:' + clamp(number(element.radius, 18), 0, 200) * scale + 'px;';
      if (element.shape !== 'frame' && element.shape !== 'triangle') style += 'border:' + clamp(number(element.strokeWidth, 1), 0, 20) * scale + 'px solid ' + safeColor(element.stroke, 'rgba(255,255,255,0.4)') + ';';
      if (element.shape === 'triangle') style += 'background:' + shapeFill + ';';
    } else {
      var isPill = element.type === 'badge' || element.type === 'cta' || element.type === 'contact';
      var fill = isPill ? safeColor(element.fill, '#ffffff') : (element.highlight ? safeColor(element.highlightColor, 'rgba(15,23,42,0.72)') : 'transparent');
      var textColor = isPill ? safeColor(element.textColor, '#0f172a') : color;
      var align = element.type === 'text' ? (['left', 'center', 'right'].indexOf(element.align) !== -1 ? element.align : 'left') : 'center';
      var innerStyle = 'font-family:\'' + safeFont(element.font) + '\';font-size:' + size + 'px;font-weight:' + clamp(number(element.weight, 700), 100, 900) + ';' +
        (element.italic ? 'font-style:italic;' : '') + 'color:' + textColor + ';letter-spacing:' + clamp(number(element.letterSpacing, 0), -10, 20) * scale + 'px;' +
        'text-align:' + align + ';justify-content:' + (align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center') + ';';
      if (element.shadow) innerStyle += 'text-shadow:0 ' + 2 * scale + 'px ' + 8 * scale + 'px rgba(0,0,0,0.55);';
      if (element.outline) innerStyle += '-webkit-text-stroke:' + Math.max(1, size * 0.045) + 'px rgba(0,0,0,0.6);';
      if (isPill) {
        style += 'border-radius:' + clamp(number(element.radius, 999), 0, 999) * scale + 'px;background:' + fill + ';';
        innerStyle += 'padding:0 ' + 12 * scale + 'px;';
      } else if (element.highlight) {
        innerStyle += 'background:' + fill + ';padding:0 ' + 10 * scale + 'px;border-radius:' + 999 * scale + 'px;';
      }
      content = '<div class="poster-text" style="' + innerStyle + '">' + escapeText(text) + '</div>';
    }

    var handles = '';
    if (selected && !element.locked) {
      handles = '<span class="poster-handle poster-handle-nw" data-handle="nw"></span>' +
        '<span class="poster-handle poster-handle-ne" data-handle="ne"></span>' +
        '<span class="poster-handle poster-handle-sw" data-handle="sw"></span>' +
        '<span class="poster-handle poster-handle-se" data-handle="se"></span>' +
        '<span class="poster-handle poster-handle-rotate" data-handle="rotate">â†»</span>';
    }
    return '<div class="' + classes + '" data-id="' + escapeAttr(element.id) + '" style="' + style + '">' +
      '<div class="poster-el-content">' + content + '</div>' + handles + '</div>';
  }

  function fieldRow(label, control) {
    return '<label class="poster-field"><span>' + escapeText(label) + '</span>' + control + '</label>';
  }

  function selectedOption(list, current) {
    return list.map(function (item) {
      return '<option value="' + escapeAttr(item) + '"' + (item === current ? ' selected' : '') + '>' + escapeText(item) + '</option>';
    }).join('');
  }

  function layersHTML() {
    var sorted = state.elements.slice().sort(function (a, b) { return b.z - a.z; });
    return '<div class="poster-layers">' +
      '<div class="poster-section-title">Layers <span>' + sorted.length + '</span></div>' +
      (sorted.length
        ? sorted.map(function (element) {
            var label = element.type === 'image' ? (element.name || 'Product photo') : (getElementText(element) || element.type);
            return '<div class="poster-layer' + (element.id === state.selectedId ? ' active' : '') + '" onclick="selectPosterLayer(\'' + escapeAttr(element.id) + '\')">' +
              '<span class="poster-layer-type">' + escapeText(element.type.slice(0, 2).toUpperCase()) + '</span>' +
              '<span class="poster-layer-name">' + escapeText(label.slice(0, 34)) + '</span>' +
              '<button type="button" title="Lock" onclick="event.stopPropagation();posterLayerAction(\'lock\',\'' + escapeAttr(element.id) + '\')">' + (element.locked ? 'ON' : 'OFF') + '</button>' +
              '</div>';
          }).join('')
        : '<p class="poster-empty">No elements. Add text, shapes or badges from the toolbar.</p>') +
      '</div>';
  }

  function renderInspector() {
    var box = document.getElementById('bannerInspector');
    if (!box) return;
    var element = selectedElement();
    var html = '<div class="poster-section-title">Properties</div>';

    if (!element) {
      html += '<p class="poster-empty">Select an element on the poster to edit it. Drag handles resize, the round handle rotates.</p>' + layersHTML();
      box.innerHTML = html;
      return;
    }

    html += '<div class="poster-prop-head"><strong>' + escapeText(element.type) + '</strong><span>' + (element.locked ? 'Locked' : 'Editable') + '</span></div>';
    html += '<div class="poster-btn-row">' +
      '<button type="button" onclick="posterLayerAction(\'forward\')">Forward</button>' +
      '<button type="button" onclick="posterLayerAction(\'backward\')">Backward</button>' +
      '<button type="button" onclick="posterLayerAction(\'duplicate\')">Duplicate</button>' +
      '<button type="button" onclick="posterLayerAction(\'delete\')">Delete</button>' +
      '</div>';
    html += fieldRow('Align', '<div class="poster-btn-row">' +
      ['left', 'center', 'right', 'top', 'middle', 'bottom'].map(function (position) {
        return '<button type="button" onclick="alignPosterElement(\'' + position + '\')">' + position[0].toUpperCase() + position.slice(1) + '</button>';
      }).join('') + '</div>');
    html += fieldRow('Rotation', '<input type="number" value="' + Math.round(number(element.rotation, 0)) + '" onchange="setPosterProp(\'rotation\',this.value)">');
    html += fieldRow('Opacity', '<input type="range" min="0" max="1" step="0.05" value="' + clamp(number(element.opacity, 1), 0, 1) + '" oninput="setPosterProp(\'opacity\',this.value,true)">');
    html += '<label class="poster-check"><input type="checkbox"' + (element.locked ? ' checked' : '') + ' onchange="setPosterBool(\'locked\',this.checked)"> Lock element</label>';

    if (element.type === 'text' || element.type === 'badge' || element.type === 'cta' || element.type === 'contact') {
      if (!element.field) {
        html += fieldRow('Text', '<input type="text" maxlength="90" value="' + escapeAttr(element.text || '') + '" oninput="setPosterProp(\'text\',this.value,true)">');
      }
      html += fieldRow('Font', '<select onchange="setPosterProp(\'font\',this.value)">' + selectedOption(FONTS, safeFont(element.font)) + '</select>');
      html += fieldRow('Size', '<input type="number" min="12" max="200" value="' + Math.round(number(element.size, 42)) + '" onchange="setPosterProp(\'size\',this.value)">');
      html += fieldRow('Weight', '<select onchange="setPosterProp(\'weight\',this.value)">' + selectedOption(['400', '600', '700', '800', '900'], String(number(element.weight, 700))) + '</select>');
      html += fieldRow('Align', '<select onchange="setPosterProp(\'align\',this.value)">' + selectedOption(['left', 'center', 'right'], element.align || 'left') + '</select>');
      html += fieldRow('Letter spacing', '<input type="number" min="-10" max="20" step="1" value="' + number(element.letterSpacing, 0) + '" onchange="setPosterProp(\'letterSpacing\',this.value)">');
      html += fieldRow('Color', '<input type="color" value="' + colorInput(element.color || element.textColor, '#ffffff') + '" onchange="setPosterProp(\'' + (element.type === 'text' ? 'color' : 'textColor') + '\',this.value)">');
      html += '<label class="poster-check"><input type="checkbox"' + (element.italic ? ' checked' : '') + ' onchange="setPosterBool(\'italic\',this.checked)"> Italic</label>';
      html += '<label class="poster-check"><input type="checkbox"' + (element.shadow ? ' checked' : '') + ' onchange="setPosterBool(\'shadow\',this.checked)"> Text shadow</label>';
      html += '<label class="poster-check"><input type="checkbox"' + (element.outline ? ' checked' : '') + ' onchange="setPosterBool(\'outline\',this.checked)"> Text outline</label>';
      if (element.type === 'text') {
        html += '<label class="poster-check"><input type="checkbox"' + (element.highlight ? ' checked' : '') + ' onchange="setPosterBool(\'highlight\',this.checked)"> Highlight pill</label>';
        if (element.highlight) {
          html += fieldRow('Pill color', '<input type="color" value="' + colorInput(element.highlightColor, '#0f172a') + '" onchange="setPosterProp(\'highlightColor\',this.value)">');
        }
      }
      if (element.type !== 'text') {
        html += fieldRow('Badge color', '<input type="color" value="' + colorInput(element.fill, '#fbbf24') + '" onchange="setPosterProp(\'fill\',this.value)">');
        html += fieldRow('Corner radius', '<input type="number" min="0" max="999" value="' + Math.round(number(element.radius, 999)) + '" onchange="setPosterProp(\'radius\',this.value)">');
      }
    } else if (element.type === 'image') {
      html += fieldRow('Zoom / crop', '<input type="range" min="0.5" max="2.5" step="0.05" value="' + clamp(number(element.zoom, 1), 0.5, 2.5) + '" oninput="setPosterProp(\'zoom\',this.value,true)">');
      html += fieldRow('Border radius', '<input type="number" min="0" max="200" value="' + Math.round(number(element.radius, 28)) + '" onchange="setPosterProp(\'radius\',this.value)">');
      html += fieldRow('Drop shadow', '<input type="number" min="0" max="100" value="' + Math.round(number(element.shadow, 34)) + '" onchange="setPosterProp(\'shadow\',this.value)">');
      html += fieldRow('Blend', '<select onchange="setPosterProp(\'blend\',this.value)">' + selectedOption(['normal', 'multiply', 'screen', 'overlay'], element.blend || 'normal') + '</select>');
      html += '<button type="button" class="poster-wide" onclick="addPosterImage()">Replace with next product photo</button>';
    } else if (element.type === 'shape') {
      html += fieldRow('Fill', '<input type="color" value="' + colorInput(element.fill, '#6366f1') + '" onchange="setPosterProp(\'fill\',this.value)">');
      html += fieldRow('Stroke', '<input type="color" value="' + colorInput(element.stroke, '#22d3ee') + '" onchange="setPosterProp(\'stroke\',this.value)">');
      html += fieldRow('Stroke width', '<input type="number" min="0" max="20" value="' + number(element.strokeWidth, 2) + '" onchange="setPosterProp(\'strokeWidth\',this.value)">');
      html += '<label class="poster-check"><input type="checkbox"' + (element.gradient ? ' checked' : '') + ' onchange="setPosterBool(\'gradient\',this.checked)"> Gradient fill</label>';
    }

    html += layersHTML();
    box.innerHTML = html;
  }

  function selectPosterElement(id, skipInspector) {
    state.selectedId = id;
    renderOverlay(skipInspector);
  }

  function selectPosterLayer(id) {
    selectPosterElement(id);
  }

  function setPosterProp(prop, raw, skipInspector) {
    var element = selectedElement();
    if (!element || element.locked) return;
    if (NUMERIC_PROPS[prop]) element[prop] = clamp(number(raw, 0), -5000, 5000);
    else element[prop] = String(raw);
    markEdited();
    queueBannerRender(Boolean(skipInspector));
  }

  function setPosterBool(prop, checked) {
    var element = selectedElement();
    if (!element || element.locked) return;
    element[prop] = Boolean(checked);
    markEdited();
    generateBanner();
  }

  function alignPosterElement(position) {
    var element = selectedElement();
    if (!element || element.locked) return;
    if (position === 'left') element.x = 0.02;
    if (position === 'center') element.x = (1 - element.w) / 2;
    if (position === 'right') element.x = 0.98 - element.w;
    if (position === 'top') element.y = 0.02;
    if (position === 'middle') element.y = (1 - element.h) / 2;
    if (position === 'bottom') element.y = 0.98 - element.h;
    markEdited();
    generateBanner();
  }

  function posterLayerAction(action, id) {
    if (id) state.selectedId = id;
    var element = selectedElement();
    if (!element) return;
    if (action !== 'lock' && element.locked) return;
    var index = state.elements.indexOf(element);
    if (action === 'forward' && index < state.elements.length - 1) {
      var next = state.elements[index + 1];
      var tempZ = element.z;
      element.z = next.z;
      next.z = tempZ;
    } else if (action === 'backward' && index > 0) {
      var previous = state.elements[index - 1];
      var oldZ = element.z;
      element.z = previous.z;
      previous.z = oldZ;
    } else if (action === 'duplicate') {
      var copy = Object.assign({}, element, { id: 'pel' + (state.nextId++), z: state.elements.length });
      state.elements.forEach(function (item) { if (item.z >= element.z) item.z += 1; });
      copy.x = clamp(copy.x + 0.03, -0.1, 0.96);
      copy.y = clamp(copy.y + 0.03, -0.1, 0.96);
      state.elements.push(copy);
      state.selectedId = copy.id;
    } else if (action === 'lock') {
      element.locked = !element.locked;
    } else if (action === 'delete') {
      state.elements = state.elements.filter(function (item) { return item.id !== element.id; });
      state.selectedId = null;
    }
    markEdited();
    generateBanner();
  }

  function addPosterText() {
    ensureElements();
    var element = makeElement('text', {
      x: 0.12, y: 0.42, w: 0.5, h: 0.1, text: 'YOUR TEXT', font: 'Arial',
      size: 52, weight: 800, color: (THEMES[state.theme] || THEMES.midnight).text, align: 'center', shadow: state.theme !== 'minimal'
    });
    state.selectedId = element.id;
    markEdited();
    generateBanner();
  }

  function addPosterBadge(text) {
    ensureElements();
    var palette = THEMES[state.theme] || THEMES.midnight;
    var element = makeElement('badge', {
      x: 0.68, y: 0.12, w: 0.24, h: 0.07, text: text, fill: palette.accent,
      textColor: palette.accentText, radius: 999, font: 'Arial', size: 28, weight: 900
    });
    state.selectedId = element.id;
    markEdited();
    generateBanner();
  }

  function addPosterCta() {
    ensureElements();
    var element = makeElement('cta', {
      x: 0.12, y: 0.7, w: 0.45, h: 0.07, field: 'cta', text: 'ORDER NOW',
      fill: '#ffffff', textColor: '#0f172a', radius: 999, font: 'Arial', size: 30, weight: 800
    });
    state.selectedId = element.id;
    markEdited();
    generateBanner();
  }

  function addPosterContact() {
    ensureElements();
    var palette = THEMES[state.theme] || THEMES.midnight;
    var element = makeElement('contact', {
      x: 0.12, y: 0.84, w: 0.48, h: 0.045, field: 'social', text: 'WhatsApp',
      fill: '#25d366', textColor: '#ffffff', radius: 999, font: 'Trebuchet MS', size: 20, weight: 700
    });
    state.selectedId = element.id;
    markEdited();
    element.stroke = palette.line;
    generateBanner();
  }

  function addPosterShape(shape) {
    ensureElements();
    var palette = THEMES[state.theme] || THEMES.midnight;
    var element = makeElement('shape', {
      x: 0.16, y: 0.3, w: 0.26, h: 0.16, shape: shape,
      fill: shape === 'frame' ? 'transparent' : palette.glows[0],
      stroke: shape === 'frame' ? palette.line : 'rgba(255,255,255,0.4)',
      strokeWidth: shape === 'frame' ? 4 : 2,
      radius: 18,
      gradient: shape !== 'frame'
    });
    state.selectedId = element.id;
    markEdited();
    generateBanner();
  }

  function addPosterImage() {
    if (!state.images.length) {
      note('Select a product photo first.', true);
      return;
    }
    ensureElements();
    var item = state.images[state.elements.filter(function (element) { return element.type === 'image'; }).length % state.images.length];
    var element = makeElement('image', {
      x: 0.3, y: 0.3, w: 0.36, h: 0.3, src: item.src, name: item.name,
      radius: 28, shadow: 34, zoom: 1, opacity: 1, blend: 'normal', fit: 'cover'
    });
    state.selectedId = element.id;
    markEdited();
    loadBannerImage(element.src).then(function () { generateBanner(); });
    generateBanner();
  }

  function roundBannerRect(ctx, x, y, w, h, r) {
    var radius = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function wrapBannerText(ctx, text, maxWidth, maxLines) {
    var words = String(text || '').trim().split(/\s+/).filter(Boolean);
    var lines = [];
    var line = '';
    for (var i = 0; i < words.length; i++) {
      var candidate = line ? line + ' ' + words[i] : words[i];
      if (ctx.measureText(candidate).width > maxWidth && line) {
        lines.push(line);
        if (lines.length === maxLines) {
          var last = lines[lines.length - 1];
          while (last.length > 1 && ctx.measureText(last + 'â€¦').width > maxWidth) last = last.slice(0, -1);
          lines[lines.length - 1] = last + 'â€¦';
          return lines;
        }
        line = words[i];
      } else {
        line = candidate;
      }
    }
    if (line && lines.length < maxLines) lines.push(line);
    return lines;
  }

  function radialGlow(ctx, x, y, radius, color) {
    var glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }

  function drawBannerBackground(ctx, cw, ch, palette) {
    var base = ctx.createLinearGradient(0, 0, cw, ch);
    base.addColorStop(0, palette.base[0]);
    base.addColorStop(0.52, palette.base[1]);
    base.addColorStop(1, palette.base[2]);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, cw, ch);

    radialGlow(ctx, cw * 0.74, ch * 0.18, Math.max(cw, ch) * 0.55, palette.glows[0]);
    radialGlow(ctx, cw * 0.22, ch * 0.82, Math.max(cw, ch) * 0.46, palette.glows[1]);
    radialGlow(ctx, cw * 0.92, ch * 0.86, Math.max(cw, ch) * 0.38, palette.glows[2]);

    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    for (var x = -ch; x < cw + ch; x += 70) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + ch, ch);
      ctx.stroke();
    }
    ctx.restore();

    var vignette = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.2, cw / 2, ch / 2, Math.max(cw, ch) * 0.78);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, cw, ch);
  }

  function drawCover(ctx, image, x, y, w, h, zoom) {
    var iw = image.naturalWidth || image.width || 1;
    var ih = image.naturalHeight || image.height || 1;
    var scale = Math.max(w / iw, h / ih) * clamp(zoom || 1, 0.5, 3);
    var sw = w / scale;
    var sh = h / scale;
    ctx.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
  }

  function drawPill(ctx, x, y, w, h, r, fill, stroke) {
    roundBannerRect(ctx, x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function measureSpacedText(ctx, text, spacing) {
    var width = 0;
    for (var i = 0; i < String(text).length; i++) {
      width += ctx.measureText(String(text)[i]).width + (i ? spacing : 0);
    }
    return width;
  }

  function drawSpacedText(ctx, text, x, y, spacing, stroke) {
    var cursor = x;
    for (var i = 0; i < String(text).length; i++) {
      var character = String(text)[i];
      if (stroke) ctx.strokeText(character, cursor, y);
      else ctx.fillText(character, cursor, y);
      cursor += ctx.measureText(character).width + spacing;
    }
  }

  function drawTextElement(ctx, element, cw, ch, unit, palette) {
    var text = getElementText(element);
    if (!text) return;
    var x = element.x * cw;
    var y = element.y * ch;
    var w = element.w * cw;
    var h = element.h * ch;
    var size = clamp(number(element.size, 42), 12, 240) * unit;
    var spacing = clamp(number(element.letterSpacing, 0), -10, 20) * unit;
    var align = ['left', 'center', 'right'].indexOf(element.align) !== -1 ? element.align : 'left';

    ctx.save();
    ctx.font = (element.italic ? 'italic ' : '') + clamp(number(element.weight, 700), 100, 900) + ' ' + Math.round(size) + 'px ' + safeFont(element.font);
    ctx.textBaseline = 'middle';
    var maxLines = Math.max(1, Math.floor(h / (size * 1.12)));
    var lines = wrapBannerText(ctx, text, w, maxLines);
    var lineHeight = size * 1.12;
    var startY = y + h / 2 - (lines.length - 1) * lineHeight / 2;

    lines.forEach(function (line, index) {
      var lineY = startY + index * lineHeight;
      var lineWidth = measureSpacedText(ctx, line, spacing);
      var boxX = align === 'left' ? x : (align === 'right' ? x + w - lineWidth : x + (w - lineWidth) / 2);
      if (element.highlight) {
        drawPill(ctx, boxX - 10 * unit, lineY - lineHeight * 0.52, lineWidth + 20 * unit, lineHeight * 0.9, lineHeight * 0.45, safeColor(element.highlightColor, 'rgba(15,23,42,0.72)'));
        boxX += 8 * unit;
      }
      if (element.shadow) {
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 14 * unit;
        ctx.shadowOffsetY = 5 * unit;
      }
      if (element.outline) {
        ctx.lineWidth = Math.max(2 * unit, size * 0.06);
        ctx.strokeStyle = 'rgba(0,0,0,0.65)';
        drawSpacedText(ctx, line, boxX, lineY, spacing, true);
      }
      ctx.fillStyle = safeColor(element.color, '#ffffff');
      drawSpacedText(ctx, line, boxX, lineY, spacing, false);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    });
    ctx.restore();
  }

  function drawPillElement(ctx, element, cw, ch, unit, palette) {
    var text = getElementText(element);
    var x = element.x * cw;
    var y = element.y * ch;
    var w = element.w * cw;
    var h = element.h * ch;
    var radius = clamp(number(element.radius, 999), 0, 999) * unit;
    var size = clamp(number(element.size, 30), 12, 160) * unit;
    var fill = safeColor(element.fill, element.type === 'contact' ? '#25d366' : palette.accent);
    var textColor = safeColor(element.textColor, element.type === 'contact' ? '#ffffff' : palette.accentText);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.34)';
    ctx.shadowBlur = clamp(number(element.shadow, 16), 0, 80) * unit;
    ctx.shadowOffsetY = 6 * unit;
    drawPill(ctx, x, y, w, h, Math.min(radius, h / 2), fill);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.font = clamp(number(element.weight, 800), 100, 900) + ' ' + Math.round(size) + 'px ' + safeFont(element.font);
    ctx.fillStyle = textColor;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    var dot = element.type === 'contact' ? 16 * unit : 0;
    if (dot) {
      ctx.beginPath();
      ctx.arc(x + 22 * unit, y + h / 2, dot, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fill();
      ctx.fillStyle = textColor;
    }
    var available = w - 34 * unit - dot;
    var fitted = text;
    while (fitted.length > 2 && ctx.measureText(fitted).width > available) fitted = fitted.slice(0, -2) + 'â€¦';
    ctx.fillText(fitted, x + 18 * unit + dot, y + h / 2, available);
    ctx.restore();
  }

  function drawShapeElement(ctx, element, cw, ch, unit) {
    var x = element.x * cw;
    var y = element.y * ch;
    var w = element.w * cw;
    var h = element.h * ch;
    var stroke = safeColor(element.stroke, 'rgba(255,255,255,0.4)');
    var fill = safeColor(element.fill, 'rgba(255,255,255,0.2)');
    ctx.save();
    if (element.gradient) {
      var gradient = ctx.createLinearGradient(x, y, x + w, y + h);
      gradient.addColorStop(0, safeColor(element.fill, '#6366f1'));
      gradient.addColorStop(1, stroke);
      fill = gradient;
    }
    ctx.lineWidth = clamp(number(element.strokeWidth, 2), 0, 20) * unit;
    ctx.strokeStyle = stroke;
    ctx.fillStyle = fill;
    if (element.shape === 'circle') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (element.shape === 'triangle') {
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      roundBannerRect(ctx, x, y, w, h, clamp(number(element.radius, 18), 0, 200) * unit);
      if (element.shape !== 'frame') ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawImageElement(ctx, element, cw, ch, unit) {
    var x = element.x * cw;
    var y = element.y * ch;
    var w = element.w * cw;
    var h = element.h * ch;
    var radius = clamp(number(element.radius, 28), 0, 200) * unit;
    var image = state.imageCache[element.src];
    ctx.save();
    ctx.globalAlpha = clamp(number(element.opacity, 1), 0, 1);
    ctx.shadowColor = 'rgba(0,0,0,0.52)';
    ctx.shadowBlur = clamp(number(element.shadow, 34), 0, 100) * unit;
    ctx.shadowOffsetY = 12 * unit;
    roundBannerRect(ctx, x, y, w, h, radius);
    ctx.fillStyle = 'rgba(2,6,23,0.72)';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundBannerRect(ctx, x, y, w, h, radius);
    ctx.clip();
    ctx.globalAlpha = clamp(number(element.opacity, 1), 0, 1);
    if (image) {
      ctx.globalCompositeOperation = ['multiply', 'screen', 'overlay'].indexOf(element.blend) !== -1 ? element.blend : 'source-over';
      drawCover(ctx, image, x, y, w, h, number(element.zoom, 1));
    } else {
      ctx.fillStyle = 'rgba(148,163,184,0.24)';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.font = '700 ' + Math.round(22 * unit) + 'px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Product photo', x + w / 2, y + h / 2);
    }
    var sheen = ctx.createLinearGradient(x, y, x, y + h);
    sheen.addColorStop(0, 'rgba(255,255,255,0.12)');
    sheen.addColorStop(0.4, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    ctx.save();
    roundBannerRect(ctx, x + 1, y + 1, w - 2, h - 2, radius);
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.lineWidth = 2 * unit;
    ctx.stroke();
    ctx.restore();
  }

  function drawElements(ctx, cw, ch, unit, palette) {
    state.elements.slice().sort(function (a, b) { return a.z - b.z; }).forEach(function (element) {
      if (element.type === 'text') drawTextElement(ctx, element, cw, ch, unit, palette);
      else if (element.type === 'image') drawImageElement(ctx, element, cw, ch, unit);
      else if (element.type === 'shape') drawShapeElement(ctx, element, cw, ch, unit);
      else drawPillElement(ctx, element, cw, ch, unit, palette);
    });
  }

  function generateBanner(skipUi, skipInspector) {
    var canvas = document.getElementById('bannerCanvas');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ensureElements();

    var size = bannerSize(state.format);
    if (canvas.width !== size.w || canvas.height !== size.h) {
      canvas.width = size.w;
      canvas.height = size.h;
    }

    var cw = canvas.width;
    var ch = canvas.height;
    var unit = Math.min(cw, ch) / 1080;
    var palette = THEMES[state.theme] || THEMES.midnight;
    drawBannerBackground(ctx, cw, ch, palette);
    drawElements(ctx, cw, ch, unit, palette);
    if (!skipUi) renderOverlay(skipInspector);
  }

  function posterCanvas() {
    var canvas = document.getElementById('bannerCanvas');
    generateBanner(true);
    return canvas;
  }

  function downloadBanner(type) {
    var canvas = posterCanvas();
    if (!canvas) return;
    var isJpeg = type === 'jpeg' || type === 'jpg';
    var link = document.createElement('a');
    link.download = 'publistic-poster-' + state.format + (isJpeg ? '.jpg' : '.png');
    link.href = canvas.toDataURL(isJpeg ? 'image/jpeg' : 'image/png', 0.94);
    link.click();
  }

  function uploadPosterCanvas() {
    var canvas = posterCanvas();
    if (!canvas) return Promise.reject(new Error('Poster canvas is not ready'));
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) return reject(new Error('Could not create the poster image'));
        var form = new FormData();
        form.append('file', blob, 'publistic-poster.png');
        var headers = {};
        var token = getToken ? getToken() : '';
        if (token) headers.Authorization = 'Bearer ' + token;
        fetch('/api/media/upload', { method: 'POST', headers: headers, body: form })
          .then(function (response) { return response.json().catch(function () { return {}; }).then(function (data) { return { response: response, data: data }; }); })
          .then(function (result) {
            if (!result.response.ok) throw new Error(result.data.error || 'Upload failed');
            var url = (result.data.media || {}).url || '';
            if (!url) throw new Error('Upload did not return an image URL');
            resolve(url);
          })
          .catch(reject);
      }, 'image/png');
    });
  }

  function compactElements() {
    return state.elements.slice(0, 40).map(function (element) {
      return {
        id: element.id,
        type: element.type,
        x: number(element.x, 0),
        y: number(element.y, 0),
        w: number(element.w, 0),
        h: number(element.h, 0),
        rotation: number(element.rotation, 0),
        locked: Boolean(element.locked),
        opacity: number(element.opacity, 1),
        z: number(element.z, 0),
        field: element.field || '',
        text: String(element.text || '').slice(0, 80),
        font: safeFont(element.font),
        size: number(element.size, 42),
        weight: number(element.weight, 700),
        italic: Boolean(element.italic),
        align: element.align || 'left',
        letterSpacing: number(element.letterSpacing, 0),
        color: safeColor(element.color, '#ffffff'),
        textColor: safeColor(element.textColor, '#ffffff'),
        shadow: Boolean(element.shadow),
        outline: Boolean(element.outline),
        highlight: Boolean(element.highlight),
        highlightColor: safeColor(element.highlightColor, 'rgba(15,23,42,0.72)'),
        fill: safeColor(element.fill, '#ffffff'),
        stroke: safeColor(element.stroke, '#ffffff'),
        strokeWidth: number(element.strokeWidth, 2),
        shape: element.shape || 'rect',
        radius: number(element.radius, 18),
        zoom: number(element.zoom, 1),
        blend: element.blend || 'normal',
        gradient: Boolean(element.gradient),
        src: String(element.src || '').slice(0, 500),
        name: String(element.name || '').slice(0, 80)
      };
    });
  }

  async function sendBannerToPostStudio() {
    try {
      note('Preparing poster for Post Studio...');
      var url = await uploadPosterCanvas();
      window.__pendingStudioImageUrl = url;
      note('Poster sent to Post Studio.');
      if (typeof window.showSection === 'function') window.showSection('create');
      else if (typeof window.renderCreate === 'function') window.renderCreate();
    } catch (error) {
      note('Could not send poster: ' + (error.message || 'error'), true);
    }
  }

  function editPoster(id) {
    var banner = (window.__posterLibrary || []).filter(function (item) { return item.id === id; })[0];
    if (!banner) return;
    var data = banner.data || {};
    state.format = ['post', 'wide', 'story'].indexOf(data.format) !== -1 ? data.format : (banner.template === 'wide' || banner.template === 'story' ? banner.template : 'post');
    state.theme = THEMES[data.theme] ? data.theme : (THEMES[banner.template] ? banner.template : 'midnight');
    var formatEl = document.getElementById('bannerFormat');
    var themeEl = document.getElementById('bannerTheme');
    if (formatEl) formatEl.value = state.format;
    if (themeEl) themeEl.value = state.theme;
    ['title', 'tagline', 'price', 'currency', 'phone', 'brand', 'social'].forEach(function (key) {
      var input = document.getElementById('banner' + key.charAt(0).toUpperCase() + key.slice(1));
      var dataKey = key === 'brand' ? 'businessName' : key;
      if (input && data[dataKey] != null) input.value = data[dataKey];
      state.touched[key] = true;
    });
    state.elements = Array.isArray(data.elements) && data.elements.length ? data.elements.map(normalizeElement) : [];
    state.nextId = state.elements.length + 1;
    state.selectedId = null;
    state.edited = true;
    var canvas = document.getElementById('bannerCanvas');
    if (canvas) {
      var size = bannerSize(state.format);
      canvas.width = size.w;
      canvas.height = size.h;
    }
    ensureElements();
    syncProductElements();
    generateBanner();
    note('Saved poster loaded for editing.');
  }

  function normalizeElement(element) {
    return Object.assign({
      id: 'pel' + (state.nextId++),
      type: 'text',
      x: 0.1,
      y: 0.1,
      w: 0.3,
      h: 0.1,
      rotation: 0,
      locked: false,
      opacity: 1,
      z: 0,
      text: '',
      font: 'Arial',
      size: 42,
      weight: 700,
      align: 'left',
      color: '#ffffff',
      textColor: '#ffffff',
      fill: '#ffffff',
      stroke: '#ffffff',
      radius: 18,
      zoom: 1,
      blend: 'normal',
      shape: 'rect',
      strokeWidth: 2,
      shadow: false,
      outline: false,
      highlight: false,
      gradient: false
    }, element || {});
  }

  async function suggestBannerCopy() {
    var titleInput = document.getElementById('bannerTitle');
    var taglineInput = document.getElementById('bannerTagline');
    if (!titleInput || !taglineInput) return;
    var productName = titleInput.value.trim();
    if (!productName) {
      note('Write a product title before asking AI.', true);
      titleInput.focus();
      return;
    }
    note('AI is writing a short campaign line...');
    try {
      var res = await fetch('/api/ai/generate-caption', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          productName: productName,
          productType: 'general',
          language: 'rw',
          platform: 'whatsapp',
          description: taglineInput.value.trim() || productName,
          tone: 'confident, premium, professional'
        })
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(data.error || 'AI failed');
      var firstLine = String(data.caption || data.text || '').split('\n').map(function (line) { return line.trim(); }).filter(Boolean)[0] || '';
      taglineInput.value = firstLine.replace(/#[^\s]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 180);
      note(data.source === 'fallback' ? 'Copy generated locally.' : 'AI copy ready.');
      generateBanner();
    } catch (error) {
      note('AI failed: ' + (error.message || 'error'), true);
    }
  }

  async function saveBanner() {
    var title = value('bannerTitle');
    var canvas = posterCanvas();
    if (!title || !canvas) {
      note('Add a product title before saving.', true);
      return;
    }
    note('Saving poster...');
    try {
      var url = await uploadPosterCanvas();
      var createRes = await fetch('/api/banners/create', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          title: title,
          imageUrl: url,
          template: state.theme,
          productIds: state.selectedIds,
          data: {
            format: state.format,
            theme: state.theme,
            title: title,
            tagline: value('bannerTagline'),
            price: value('bannerPrice'),
            currency: value('bannerCurrency'),
            phone: value('bannerPhone'),
            businessName: value('bannerBrand'),
            social: value('bannerSocial'),
            elements: compactElements()
          }
        })
      });
      var createData = await createRes.json().catch(function () { return {}; });
      if (!createRes.ok) throw new Error(createData.error || 'Could not save the poster');
      note('Poster saved.');
      renderBanners();
    } catch (error) {
      note('Could not save: ' + (error.message || 'error'), true);
    }
  }

  async function deleteBanner(id) {
    if (!window.confirm('Delete this saved poster?')) return;
    try {
      var res = await fetch('/api/banners/' + encodeURIComponent(id), { method: 'DELETE', headers: authHeaders() });
      if (!res.ok) {
        var data = await res.json().catch(function () { return {}; });
        throw new Error(data.error || 'Delete failed');
      }
      renderBanners();
    } catch (error) {
      note(error.message || 'Delete failed', true);
    }
  }

  window.renderBanners = renderBanners;
  window.setBannerFormat = setBannerFormat;
  window.setBannerTheme = setBannerTheme;
  window.setBannerProducts = setBannerProducts;
  window.setBannerProductImage = setBannerProductImage;
  window.markBannerField = markBannerField;
  window.queueBannerRender = queueBannerRender;
  window.generateBanner = generateBanner;
  function tFlyer(key, fallback) {
    if (window.I18n && typeof window.I18n.t === 'function') return window.I18n.t(key, fallback || key);
    return fallback || key;
  }

  function setBannerMediaStatus(message, error) {
    var el = document.getElementById('bannerMediaStatus');
    if (!el) return;
    el.textContent = message || '';
    el.style.color = error ? '#dc2626' : '#64748b';
  }

  async function loadBannerMediaPhotos(force) {
    if (state.mediaPhotos.length && !force) return state.mediaPhotos;
    var res = await fetch('/api/media', { headers: authHeaders() });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || 'Failed to load media');
    state.mediaPhotos = (data.media || []).filter(function (m) { return m && m.mediaType === 'image' && m.url; });
    return state.mediaPhotos;
  }

  function renderBannerMediaPicker() {
    var el = document.getElementById('bannerMediaPicker');
    if (!el) return;
    if (!state.mediaPhotos.length) {
      el.innerHTML = '<div class="col-span-full text-xs text-slate-400">' + escapeText(tFlyer('flyer.noMedia', 'No media photos yet. Upload one or add product media first.')) + '</div>';
      return;
    }
    el.innerHTML = state.mediaPhotos.slice(0, 18).map(function (m) {
      var url = bannerImageUrl(m.url);
      var active = state.selectedMediaUrl === m.url;
      return '<button type="button" onclick="selectBannerMediaPhoto(\'' + escapeAttr(m.url) + '\')" class="rounded-lg overflow-hidden border ' + (active ? 'border-brand-500 ring-2 ring-brand-200' : 'border-slate-200') + '" title="' + escapeAttr(m.caption || m.url) + '" style="padding:0;background:#fff">' +
        '<img src="' + escapeAttr(url) + '" alt="" style="width:100%;aspect-ratio:1;object-fit:cover;display:block">' +
      '</button>';
    }).join('');
  }

  async function pickBannerMediaPhoto() {
    var picker = document.getElementById('bannerMediaPicker');
    if (picker && !picker.classList.contains('hidden') && state.mediaPhotos.length) {
      picker.classList.add('hidden');
      return;
    }
    try {
      setBannerMediaStatus(tFlyer('common.loading', 'Loading...'));
      await loadBannerMediaPhotos(true);
      if (picker) picker.classList.remove('hidden');
      renderBannerMediaPicker();
      setBannerMediaStatus(state.selectedMediaUrl ? '' : tFlyer('flyer.mediaHint', 'Choose an uploaded product photo to create an AI flyer.'));
    } catch (err) {
      setBannerMediaStatus(err.message || 'Failed', true);
    }
  }

  async function selectBannerMediaPhoto(url) {
    state.selectedMediaUrl = url;
    var picker = document.getElementById('bannerMediaPicker');
    if (picker) picker.classList.remove('hidden');
    renderBannerMediaPicker();
    await setBannerMediaAsPosterImage(url);
    setBannerMediaStatus('');
  }

  async function setBannerMediaAsPosterImage(url) {
    var src = bannerImageUrl(url);
    var img = await loadBannerImage(src);
    if (!img) { note(tFlyer('flyer.aiFlyerFailed', 'Could not load image.'), true); return; }
    state.imageCache[url] = img;
    ensureElements();
    var imageEls = state.elements.filter(function (el) { return el.type === 'image'; });
    if (imageEls[0]) {
      imageEls[0].src = url;
      imageEls[0].name = 'Media photo';
      state.selectedId = imageEls[0].id;
    } else {
      var element = makeElement('image', { x: 0.28, y: 0.2, w: 0.44, h: 0.38, src: url, name: 'Media photo', radius: 28, shadow: 34, zoom: 1, opacity: 1, blend: 'normal', fit: 'cover' });
      state.selectedId = element.id;
    }
    markEdited();
    generateBanner();
  }

  async function uploadBannerMediaPhoto(input) {
    var file = input && input.files && input.files[0];
    if (!file) return;
    if (!file.type || file.type.indexOf('image/') !== 0) { setBannerMediaStatus('Select an image file.', true); input.value=''; return; }
    var form = new FormData();
    form.append('file', file);
    try {
      setBannerMediaStatus(tFlyer('flyer.uploading', 'Uploading...'));
      var res = await fetch('/api/media/upload', { method: 'POST', headers: { 'Authorization': 'Bearer ' + getToken() }, body: form });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      var url = (data.media && data.media.url) || data.url;
      if (url) {
        state.mediaPhotos.unshift({ id: data.media && data.media.id, mediaType: 'image', url: url, caption: file.name });
        state.selectedMediaUrl = url;
        var picker = document.getElementById('bannerMediaPicker');
        if (picker) picker.classList.remove('hidden');
        renderBannerMediaPicker();
        await setBannerMediaAsPosterImage(url);
      }
      setBannerMediaStatus(tFlyer('common.success', 'Success'));
    } catch (err) {
      setBannerMediaStatus(err.message || 'Upload failed', true);
    } finally {
      input.value = '';
    }
  }

  async function aiFlyerFromMedia() {
    try {
      if (!state.selectedMediaUrl && state.mediaPhotos.length === 0) await loadBannerMediaPhotos(true);
      var url = state.selectedMediaUrl || (state.mediaPhotos[0] && state.mediaPhotos[0].url);
      if (!url) { setBannerMediaStatus(tFlyer('flyer.noMedia', 'No media photos yet. Upload one or add product media first.'), true); return; }
      if (state.selectedMediaUrl !== url) await selectBannerMediaPhoto(url);
      var title = value('bannerTitle') || (state.products[0] && state.products[0].name) || 'Product';
      var desc = (state.products.find(function(p){ return state.selectedIds.indexOf(p.id)!==-1; }) || {}).description || title;
      setBannerMediaStatus(tFlyer('common.loading', 'Loading...'));
      var btn = document.querySelector('#aiFlyerBtn');
      if (btn) {
        btn.disabled = true;
        btn.style.opacity = '.7';
      }
      var res = await fetch('/api/ai/generate-caption', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ productName: title, description: desc, tone: 'friendly', includeCta: true, includeHashtags: false, businessName: value('bannerBrand') || '', price: value('bannerPrice') || '', currency: value('bannerCurrency') || 'RWF' })
      });
      var data = await res.json().catch(function () { return {}; });
      if (btn) {
        btn.disabled = false;
        btn.style.opacity = '';
      }
      if (!res.ok) throw new Error(data.error || 'AI failed');
      var caption = String(data.caption || '').trim();
      if (caption) {
        var firstLine = caption.split(/\n+/).map(function(s){ return s.trim(); }).filter(Boolean)[0] || title;
        var tag = caption.split(/\n+/).map(function(s){ return s.trim(); }).filter(Boolean)[1] || firstLine;
        var titleEl = document.getElementById('bannerTitle');
        var tagEl = document.getElementById('bannerTagline');
        if (titleEl && !titleEl.value.trim()) titleEl.value = title;
        if (tagEl) tagEl.value = tag.slice(0, 120);
        markEdited();
        generateBanner();
      }
      setBannerMediaStatus(tFlyer('flyer.aiFlyerDone', 'AI Flyer is ready.'));
    } catch (err) {
      var errorMsg = err.message || tFlyer('flyer.aiFlyerFailed', 'AI Flyer failed. Please try again.');
      setBannerMediaStatus(errorMsg, true);
    } finally {
      var btn = document.querySelector('#aiFlyerBtn');
      if (btn) {
        btn.disabled = false;
        btn.style.opacity = '';
      }
    }
  }

  window.suggestBannerCopy = suggestBannerCopy;
  window.pickBannerMediaPhoto = pickBannerMediaPhoto;
  window.selectBannerMediaPhoto = selectBannerMediaPhoto;
  window.uploadBannerMediaPhoto = uploadBannerMediaPhoto;
  window.aiFlyerFromMedia = aiFlyerFromMedia;
  window.downloadBanner = downloadBanner;
  window.saveBanner = saveBanner;
  window.deleteBanner = deleteBanner;
  window.sendBannerToPostStudio = sendBannerToPostStudio;
  window.editPoster = editPoster;
  window.addPosterText = addPosterText;
  window.addPosterBadge = addPosterBadge;
  window.addPosterCta = addPosterCta;
  window.addPosterContact = addPosterContact;
  window.addPosterShape = addPosterShape;
  window.addPosterImage = addPosterImage;
  window.selectPosterLayer = selectPosterLayer;
  window.setPosterProp = setPosterProp;
  window.setPosterBool = setPosterBool;
  window.alignPosterElement = alignPosterElement;
  window.posterLayerAction = posterLayerAction;
})();




