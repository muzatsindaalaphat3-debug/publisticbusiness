// ============================================
// PUBLIC STOREFRONT
// Reads only public catalogue data. No invented prices, stock or reviews.
// ============================================
(function () {
  'use strict';

  var app = document.getElementById('app');
  var shareBtn = document.getElementById('shareBtn');
  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  var parts = window.location.pathname.split('/').filter(Boolean);
  var slug = parts[1] ? decodeURIComponent(parts[1]) : '';
  var productSlug = parts[2] === 'p' && parts[3] ? decodeURIComponent(parts[3]) : '';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function safeChannelImage(url) {
    var value = String(url || '').trim();
    if (value.startsWith('/uploads/')) return value;
    return /^https?:\/\/[^\s]+$/i.test(value) && value.length <= 2048 ? value : '';
  }

  function storeToast(message, isError) {
    var el = document.getElementById('pbStoreToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pbStoreToast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translate(-50%,20px);z-index:10060;padding:10px 18px;border-radius:999px;background:' +
        'rgba(15,23,42,.94);color:#fff;font-size:13px;font-weight:700;box-shadow:0 18px 40px -14px rgba(0,0,0,.55);opacity:0;pointer-events:none;transition:opacity .2s,transform .2s;max-width:92vw;text-align:center';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.style.background = isError ? 'rgba(153,27,27,.96)' : 'rgba(15,23,42,.94)';
    el.style.opacity = '1';
    el.style.transform = 'translate(-50%,0)';
    clearTimeout(el._pbStoreTimer);
    el._pbStoreTimer = setTimeout(function () {
      el.style.opacity = '0';
      el.style.transform = 'translate(-50%,20px)';
    }, 2600);
  }

  window.copyStoreChannelLink = function (button) {
    var url = button.getAttribute('data-channel-url');
    if (!url) return;
    var done = function () {
      var label = button.querySelector('[data-copy-label]');
      if (label) label.textContent = 'Copied';
      storeToast('Channel link copied.');
      setTimeout(function () { if (label) label.textContent = 'Copy'; }, 2200);
    };
    var fail = function () { storeToast('Could not copy. Open the channel and copy its URL manually.', true); };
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
  };

  function money(amount, currency) {
    if (amount == null || amount === '') return 'Price on request';
    var n = Number(amount);
    if (!Number.isFinite(n)) return esc(amount);
    return n.toLocaleString() + ' ' + esc(currency || 'RWF');
  }

  function safeImageUrl(url) {
    var value = String(url || '');
    if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(value)) return value;
    if (/^https?:\/\//i.test(value)) return value;
    return '';
  }

  function setMeta(selector, value) {
    var element = document.querySelector(selector);
    if (element && value) element.setAttribute('content', String(value).replace(/\s+/g, ' ').trim().slice(0, 320));
  }

  function absoluteImage(value) {
    if (!value) return new URL('/og-default.png', window.location.origin).href;
    try { return new URL(value, window.location.origin).href; } catch (error) { return value; }
  }

  function updateProductSeo(product, seller) {
    var sellerLabel = seller.businessName || seller.name || 'Publistic Business';
    var title = product.name + ' - ' + sellerLabel + ' | Publistic Business';
    var description = String(product.description || '').trim() || product.name + ' sold by ' + sellerLabel + ' on Publistic Business in Rwanda.';
    var image = absoluteImage(imageList(product)[0]);
    document.title = title;
    setMeta('meta[name="description"]', description);
    setMeta('meta[property="og:title"]', title);
    setMeta('meta[property="og:description"]', description);
    setMeta('meta[property="og:image"]', image);
    setMeta('meta[name="twitter:title"]', title);
    setMeta('meta[name="twitter:description"]', description);
    setMeta('meta[name="twitter:image"]', image);
  }

  function imageList(product) {
    var list = [];
    if (product.imageUrl) list.push(product.imageUrl);
    if (product.images) {
      var extra = product.images;
      if (typeof extra === 'string') {
        try { extra = JSON.parse(extra); } catch (e) { extra = []; }
      }
      if (Array.isArray(extra)) list = list.concat(extra);
    }
    return list.map(safeImageUrl).filter(Boolean).slice(0, 8);
  }

  function videoOf(product) {
    return safeImageUrl(product && product.videoUrl);
  }

  function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
  }

  function waButton(link, label, full) {
    if (!link) return '';
    return '<a href="' + esc(link) + '" target="_blank" rel="noopener" class="btn-primary ' +
      (full ? 'w-full justify-center' : '') + '" style="background:#16a34a">' +
      '<svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.05-.52-.099-.148-.669-1.611-.916-2.206-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>' +
      esc(label) + '</a>';
  }

  function productCard(product, currency) {
    var imgs = imageList(product);
    var video = videoOf(product);
    var img = imgs.length
      ? '<img src="' + esc(imgs[0]) + '" alt="' + esc(product.name) + '" loading="lazy" class="w-full h-44 object-cover">'
      : '<div class="w-full h-44 flex items-center justify-center bg-slate-100 text-slate-300 text-4xl font-extrabold">' + esc(initials(product.name)) + '</div>';
    var videoBadge = video
      ? '<span class="absolute top-2 left-2 inline-flex items-center gap-1 bg-black/70 text-white text-[11px] font-bold px-2 py-1 rounded-full">' +
          '<svg class="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M6 3l14 9-14 9V3z"/></svg>Video</span>'
      : '';
    var photoBadge = imgs.length > 1
      ? '<span class="absolute top-2 right-2 bg-black/70 text-white text-[11px] font-bold px-2 py-1 rounded-full">' + imgs.length + ' photos</span>'
      : '';
    var stock = '';
    if (product.stock != null) {
      stock = Number(product.stock) > 0
        ? '<span class="text-xs font-semibold text-emerald-600">' + Number(product.stock) + ' in stock</span>'
        : '<span class="text-xs font-semibold text-rose-600">Out of stock</span>';
    }
    var likes = '<span class="text-xs font-semibold text-rose-500 inline-flex items-center gap-1">' +
      '<svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>' +
      Number(product.likeCount || 0) + '</span>';
    return '<article class="bg-white rounded-2xl overflow-hidden border border-slate-200 shadow-sm flex flex-col">' +
      '<a href="' + esc(product.url) + '" class="block relative">' + img + videoBadge + photoBadge + '</a>' +
      '<div class="p-4 flex flex-col flex-1">' +
        '<a href="' + esc(product.url) + '" class="font-bold text-slate-900 leading-snug hover:text-indigo-600">' + esc(product.name) + '</a>' +
        (product.description ? '<p class="text-xs text-slate-500 mt-1 line-clamp-2">' + esc(product.description) + '</p>' : '') +
        '<div class="mt-2 flex items-center justify-between gap-2 flex-wrap">' +
          '<span class="font-extrabold text-indigo-600">' + money(product.price, product.currency || currency) + '</span>' +
          '<span class="inline-flex items-center gap-2">' + stock + likes + '</span>' +
        '</div>' +
        '<div class="mt-3">' + waButton(product.whatsapp, 'Order on WhatsApp', true) + '</div>' +
      '</div>' +
    '</article>';
  }

  function socialLinks(socials) {
    if (!Array.isArray(socials) || !socials.length) return '';
    var labels = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', whatsapp: 'WhatsApp', twitter: 'X' };
    var colors = { facebook: '#1877f2', instagram: '#e1306c', tiktok: '#111827', youtube: '#ff0000', whatsapp: '#25d366', twitter: '#111827' };
    var links = socials
      .filter(function (item) { return item && typeof item.profileUrl === 'string' && /^https?:\/\//i.test(item.profileUrl); })
      .map(function (item) {
        var platform = String(item.platform || '').toLowerCase();
        var label = labels[platform] || item.platform || 'Link';
        var Loader = window.IconLoader;
        var icon = Loader && Loader.icon ? Loader.icon(platform === 'twitter' ? 'x' : platform) : '';
        var picture = safeChannelImage(item.profilePic);
        var badge = picture
          ? '<img src="' + esc(picture) + '" alt="" class="social-link-avatar inline-flex w-5 h-5 rounded-full object-cover" onerror="this.style.display=\'none\'">'
          : (icon
            ? '<span class="social-link-icon inline-flex w-5 h-5 items-center justify-center" style="color:' + (colors[platform] || '#4f46e5') + '">' + icon + '</span>'
            : '');
        return '<div class="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 text-xs font-bold text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700">' +
          '<a href="' + esc(item.profileUrl) + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(label) + '" title="' + esc(label) + '" class="inline-flex items-center gap-1.5 px-3 py-1.5">' + badge + esc(label) + '</a>' +
          '<button type="button" onclick="copyStoreChannelLink(this)" data-channel-url="' + esc(item.profileUrl) + '" aria-label="Copy ' + esc(label) + ' link" title="Copy link" class="px-2 py-1.5 border-l border-slate-200 text-[10px] text-slate-500 hover:text-indigo-700">' +
            '<svg class="inline w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15V5a2 2 0 0 1 2-2h10"></path></svg>' +
            '<span data-copy-label>Copy</span>' +
          '</button>' +
        '</div>';
      });
    return links.length ? '<div class="flex flex-wrap gap-2 mt-3">' + links.join('') + '</div>' : '';
  }

  function renderStore(store) {
    var UI = window.PublisticUserUI || {};
    var avatar = UI.avatar
      ? UI.avatar(store, { size: 80, extraStyle: 'border-radius:20px !important;border:4px solid #fff;box-shadow:0 10px 25px -12px rgba(15,23,42,.4);', fallback: initials(store.name) })
      : '<div class="w-20 h-20 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center text-2xl font-extrabold border-4 border-white shadow">' + esc(initials(store.name)) + '</div>';

    var products = store.products || [];
    var grid = products.length
      ? '<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">' + products.map(function (p) { return productCard(p, 'RWF'); }).join('') + '</div>'
      : '<div class="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400">This store has no available products yet.</div>';

    app.innerHTML =
      '<section class="bg-white rounded-3xl border border-slate-200 overflow-hidden mb-8">' +
        '<div class="h-28 bg-gradient-to-r from-indigo-500 via-violet-500 to-cyan-400"></div>' +
        '<div class="p-6 -mt-12">' +
          '<div class="flex flex-col sm:flex-row sm:items-end gap-4">' +
            avatar +
            '<div class="flex-1">' +
              '<div class="flex items-center gap-2 flex-wrap">' +
                '<h1 class="text-2xl sm:text-3xl font-extrabold text-slate-900">' + esc(store.name) + '</h1>' +
                (UI.roleBadge && store.role ? UI.roleBadge(store.role) : '') +
              '</div>' +
              '<p class="text-sm text-slate-500 mt-1">' +
                (store.businessType ? esc(store.businessType) + ' &bull; ' : '') +
                (store.location ? esc(store.location) + ' &bull; ' : '') +
                'Member since ' + new Date(store.joinedAt).getFullYear() +
              '</p>' +
              socialLinks(store.socials) +
            '</div>' +
            '<div class="flex gap-2">' +
              waButton(store.whatsapp, 'Chat on WhatsApp', false) +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>' +
      '<div class="flex items-center justify-between mb-4">' +
        '<h2 class="text-xl font-extrabold text-slate-900">Products</h2>' +
        '<span class="text-sm text-slate-400">' + products.length + ' available</span>' +
      '</div>' +
      grid;

    document.title = store.name + ' - Publistic Business';
  }

  function setStoreMedia(src, type, poster) {
    var stage = document.getElementById('storeMainMedia');
    if (!stage) return;
    if (type === 'video') {
      stage.innerHTML = '<video src="' + esc(src) + '" class="w-full max-h-[520px] object-contain bg-black" controls preload="metadata" playsinline poster="' + esc(poster || '') + '"></video>';
    } else {
      stage.innerHTML = '<img src="' + esc(src) + '" alt="" class="w-full max-h-[520px] object-contain bg-slate-100">';
    }
  }

  function bindStoreThumbs() {
    var wrap = document.getElementById('storeThumbs');
    if (!wrap) return;
    wrap.addEventListener('click', function (e) {
      var btn = e.target.closest('.store-thumb');
      if (!btn) return;
      setStoreMedia(btn.getAttribute('data-src'), btn.getAttribute('data-type'), btn.getAttribute('data-poster') || '');
    });
  }

  function renderProduct(data) {
    var p = data.product;
    var seller = p.seller || {};
    var imgs = imageList(p);
    var video = videoOf(p);
    var mainImg = imgs.length
      ? '<img src="' + esc(imgs[0]) + '" alt="' + esc(p.name) + '" class="w-full max-h-[520px] object-contain bg-slate-100">'
      : '<div class="w-full h-80 flex items-center justify-center bg-slate-100 text-slate-300 text-6xl font-extrabold">' + esc(initials(p.name)) + '</div>';
    var thumbs = '';
    if (video || imgs.length > 1) {
      var items = [];
      if (video) items.push({ src: video, type: 'video', poster: imgs[0] || '' });
      imgs.forEach(function (src) { items.push({ src: src, type: 'image', poster: '' }); });
      thumbs = '<div class="flex gap-2 mt-3 overflow-x-auto" id="storeThumbs">' + items.map(function (item) {
        var attrs = 'data-src="' + esc(item.src) + '" data-type="' + esc(item.type) + '" data-poster="' + esc(item.poster || '') + '"';
        if (item.type === 'video') {
          return '<button type="button" ' + attrs + ' class="store-thumb w-16 h-16 rounded-lg border border-slate-200 bg-slate-900 text-white text-[10px] font-bold flex items-center justify-center shrink-0">VIDEO</button>';
        }
        return '<button type="button" ' + attrs + ' class="store-thumb w-16 h-16 rounded-lg border border-slate-200 overflow-hidden shrink-0">' +
          '<img src="' + esc(item.src) + '" alt="" class="w-16 h-16 object-cover"></button>';
      }).join('') + '</div>';
    }
    var stock = '';
    if (p.stock != null) {
      stock = Number(p.stock) > 0
        ? '<span class="inline-block text-xs font-bold px-2 py-1 rounded-full bg-emerald-100 text-emerald-700">' + Number(p.stock) + ' in stock</span>'
        : '<span class="inline-block text-xs font-bold px-2 py-1 rounded-full bg-rose-100 text-rose-700">Out of stock</span>';
    }

    var mainMedia = video
      ? '<video src="' + esc(video) + '" class="w-full max-h-[520px] object-contain bg-black" controls preload="metadata" playsinline poster="' + esc(imgs[0] || '') + '"></video>'
      : mainImg;

    app.innerHTML =
      '<a href="' + esc(p.storeUrl) + '" class="text-sm font-semibold text-indigo-600">&larr; Back to ' + esc(seller.businessName || seller.name || 'store') + '</a>' +
      '<div class="grid lg:grid-cols-2 gap-8 mt-4">' +
        '<div class="bg-white rounded-2xl border border-slate-200 overflow-hidden"><div id="storeMainMedia">' + mainMedia + '</div>' + thumbs + '</div>' +
        '<div class="bg-white rounded-2xl border border-slate-200 p-6">' +
          '<h1 class="text-2xl font-extrabold text-slate-900">' + esc(p.name) + '</h1>' +
          '<p class="text-3xl font-extrabold text-indigo-600 mt-3">' + money(p.price, p.currency) + '</p>' +
          '<div class="mt-2 flex items-center gap-2 flex-wrap">' + stock +
            '<span class="inline-flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-full bg-rose-100 text-rose-600">' +
              '<svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>' +
              Number(p.likeCount || 0) + ' likes' +
            '</span>' +
          '</div>' +
          (p.description ? '<p class="text-sm text-slate-600 mt-4 whitespace-pre-line">' + esc(p.description) + '</p>' : '') +
          socialLinks(p.socials) +
          '<div class="mt-6">' + waButton(p.whatsapp, 'Order on WhatsApp', true) + '</div>' +
          '<p class="text-xs text-slate-400 mt-3">You will be redirected to WhatsApp to confirm the order directly with the merchant. Publistic does not process this payment.</p>' +
        '</div>' +
      '</div>';

    updateProductSeo(p, seller);
  }

  function renderError(message) {
    app.innerHTML = '<div class="max-w-lg mx-auto bg-white rounded-2xl border border-slate-200 p-10 text-center mt-10">' +
      '<div class="text-5xl mb-3">:(</div>' +
      '<h1 class="text-xl font-extrabold text-slate-900">Store unavailable</h1>' +
      '<p class="text-sm text-slate-500 mt-2">' + esc(message) + '</p>' +
      '<a href="/client" class="btn-primary inline-flex mt-5">Browse marketplace</a>' +
      '</div>';
  }

  async function load() {
    if (!slug) {
      renderError('This store link is not valid.');
      return;
    }
    try {
      var endpoint = productSlug
        ? '/api/store/' + encodeURIComponent(slug) + '/p/' + encodeURIComponent(productSlug)
        : '/api/store/' + encodeURIComponent(slug);
      var res = await fetch(endpoint, { headers: { Accept: 'application/json' } });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(data.error || 'Store not found');
      if (productSlug) {
        renderProduct(data);
        bindStoreThumbs();
      } else {
        renderStore(data.store);
      }
    } catch (err) {
      renderError(err.message || 'Could not load this store.');
    }
  }

  if (shareBtn) {
    shareBtn.addEventListener('click', async function () {
      var shareData = { title: document.title, url: window.location.href };
      try {
        if (navigator.share) {
          await navigator.share(shareData);
        } else if (navigator.clipboard) {
          await navigator.clipboard.writeText(window.location.href);
          shareBtn.textContent = 'Link copied';
          setTimeout(function () { shareBtn.textContent = 'Share'; }, 1800);
        }
      } catch (e) { /* user cancelled sharing */ }
    });
  }

  load();
  if (window.PBLive) {
    window.PBLive.watch(['products', 'marketplace'], () => load());
  }
})();
