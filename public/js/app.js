/* ============================================
   PUBLICTIC BUSINESS - Landing Page JS
   Hero slider, scroll effects, footer loader
   ============================================ */

// Hero auto-sliding backgrounds (CSS background images via gradients + patterns)
const heroSlides = [
  'linear-gradient(135deg, #0a0f24 0%, #16204a 55%, #1e1b4b 100%)',
  'linear-gradient(135deg, #0a0f24 0%, #141a45 55%, #1f1550 100%)',
  'linear-gradient(135deg, #0a0f24 0%, #121a48 55%, #15223f 100%)'
];

let currentSlide = 0;

function initHeroSlider() {
  const slides = document.querySelectorAll('.hero-slide');
  if (!slides.length) return;

  // Apply background styles with subtle cargo patterns
  slides.forEach((slide, i) => {
    slide.style.background = heroSlides[i];
    // Add a subtle repeating pattern for cargo/delivery feel
    slide.style.backgroundImage = heroSlides[i] +
      ', url("data:image/svg+xml,%3Csvg width=\'60\' height=\'60\' viewBox=\'0 0 60 60\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'none\' fill-rule=\'evenodd\'%3E%3Cg fill=\'%23ffffff\' fill-opacity=\'0.03\'%3E%3Cpath d=\'M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z\'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")';
  });

  setInterval(() => {
    slides[currentSlide].classList.remove('active');
    currentSlide = (currentSlide + 1) % slides.length;
    slides[currentSlide].classList.add('active');
  }, 5000);
}

// Navbar scroll effect
function initNavScroll() {
  const nav = document.getElementById('mainNav');
  if (!nav) return;

  window.addEventListener('scroll', () => {
    if (window.scrollY > 50) {
      nav.classList.add('scrolled');
    } else {
      nav.classList.remove('scrolled');
    }
  });
}

// Mobile menu toggle
function toggleMobileMenu() {
  const menu = document.getElementById('mobileMenu');
  if (!menu) return;
  const hidden = menu.classList.toggle('hidden');
  const btn = document.querySelector('.hamburger');
  if (btn) btn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
}

// Smooth scroll for anchor links
document.querySelectorAll('a[href^="#"]').forEach(anchor => {
  anchor.addEventListener('click', function(e) {
    const href = this.getAttribute('href');
    if (!href || href === '#') return;
    const target = document.querySelector(href);
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      // Close mobile menu
      const menu = document.getElementById('mobileMenu');
      if (menu) menu.classList.add('hidden');
      animateSectionViewed(target);
    }
  });
});

// Highlights the clicked section with a glow + staggered card pop
function animateSectionViewed(section) {
  if (!section || !section.classList) return;
  section.classList.remove('viewed-pop');
  void section.offsetWidth; // restart the animation if re-clicked
  section.classList.add('viewed-pop');
  setTimeout(function () {
    section.classList.remove('viewed-pop');
  }, 1250);
}

// -------------------------------------------------
// HERO LIVE DEMO — interactive Auto-Post, AI Captions,
// MoMo Pay and Analytics widgets (usable right on the page)
// -------------------------------------------------
const HERO_TOOLS = {
  post:
    '<div class="space-y-3">' +
      '<div class="flex flex-wrap items-center gap-2" id="postPlatforms">' +
        '<button type="button" class="demo-chip active">Facebook</button>' +
        '<button type="button" class="demo-chip active">Instagram</button>' +
        '<button type="button" class="demo-chip active">TikTok</button>' +
      '</div>' +
      '<div class="flex items-center gap-2 text-white/70 text-xs font-medium pt-0.5">' +
        '<span class="w-1.5 h-1.5 rounded-full bg-white/30"></span>' +
        '<span>Sharing: Nyota Fashion Dresses — 12 photos</span>' +
      '</div>' +
      '<button type="button" id="demoPostBtn" class="demo-btn">Post Now</button>' +
      '<div id="postLog" class="space-y-1.5" data-i18n-skip></div>' +
    '</div>',
  caption:
    '<div class="space-y-3">' +
      '<div class="flex flex-wrap items-center gap-2" id="captionLangs">' +
        '<button type="button" class="demo-chip active" data-lang="en">English</button>' +
        '<button type="button" class="demo-chip" data-lang="rw">Kinyarwanda</button>' +
      '</div>' +
      '<input id="captionInput" class="demo-input" placeholder="Product name, e.g. Fresh Avocado — Huye Farm" value="Dotte Bag — Kigali">' +
      '<button type="button" id="demoCaptionBtn" class="demo-btn">Generate caption with AI</button>' +
      '<div id="captionOutput" class="demo-caption-out"></div>' +
    '</div>',
  momo:
    '<div class="space-y-3">' +
      '<input id="demoPhone" class="demo-input" placeholder="Customer phone — e.g. 0788 123 456" value="0788 123 456">' +
      '<div class="flex flex-wrap items-center gap-2" id="demoAmounts">' +
        '<button type="button" class="demo-chip active" data-a="2000">2,000 RWF</button>' +
        '<button type="button" class="demo-chip" data-a="5000">5,000 RWF</button>' +
        '<button type="button" class="demo-chip" data-a="10000">10,000 RWF</button>' +
      '</div>' +
      '<button type="button" id="demoPayBtn" class="demo-btn">Send via Mobile Money</button>' +
      '<div id="payStatus" class="demo-status"></div>' +
    '</div>',
  analytics:
    '<div class="space-y-3">' +
      '<div class="grid grid-cols-3 gap-2" id="analyticsStats">' +
        '<div class="demo-stat"><p class="text-white/45 text-[10px] font-semibold">Views</p><b class="block text-white text-sm font-extrabold">0</b></div>' +
        '<div class="demo-stat"><p class="text-white/45 text-[10px] font-semibold">Sales</p><b class="block text-white text-sm font-extrabold">0</b></div>' +
        '<div class="demo-stat"><p class="text-white/45 text-[10px] font-semibold">Revenue</p><b class="block text-white text-sm font-extrabold">0</b></div>' +
      '</div>' +
      '<div class="flex items-end justify-between gap-2 h-24 px-1" id="analyticsBars"></div>' +
      '<p class="text-white/40 text-[10px] leading-snug">Illustrative preview only. Real views, sales and revenue come from your own store after you sign up.</p>' +
    '</div>'
};

const DEMO_LABELS = { post: 'Preview only', caption: 'Sample caption', momo: 'Payment preview (no charge)', analytics: 'Analytics preview' };
let demoBusy = false;

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
function setDemoStatus(text) {
  const el = document.getElementById('demoStatus');
  if (el) el.textContent = text;
}

function renderDemoTool(tool) {
  demoBusy = false;
  const content = document.getElementById('demoContent');
  if (!content) return;
  content.innerHTML = HERO_TOOLS[tool] || '';
  document.querySelectorAll('.demo-tab').forEach(t => t.classList.toggle('active', t.dataset.tool === tool));
  setDemoStatus(DEMO_LABELS[tool] || 'Pick a tool');
  if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(content);

  if (tool === 'post') bindPostDemo();
  else if (tool === 'caption') bindCaptionDemo();
  else if (tool === 'momo') bindMomoDemo();
  else if (tool === 'analytics') runAnalyticsDemo();
}

function initHeroDemo() {
  const tabs = document.getElementById('demoTabs');
  if (!tabs) return;
  renderDemoTool('post');
  tabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.demo-tab');
    if (btn && btn.dataset.tool) renderDemoTool(btn.dataset.tool);
  });
}

/* ---- Auto-Post demo ---- */
function bindPostDemo() {
  const log = document.getElementById('postLog');
  const btn = document.getElementById('demoPostBtn');
  if (!btn) return;
  document.querySelectorAll('#postPlatforms .demo-chip').forEach(chip => {
    chip.addEventListener('click', () => chip.classList.toggle('active'));
  });
  btn.addEventListener('click', async () => {
    if (demoBusy) return;
    const chosen = Array.from(document.querySelectorAll('#postPlatforms .demo-chip.active'));
    if (!chosen.length) {
      log.innerHTML = '<div class="demo-log"><span class="text-amber-300">Select at least one platform first</span></div>';
      return;
    }
    demoBusy = true;
    btn.disabled = true;
    btn.classList.add('is-loading');
    log.innerHTML = '';
    setDemoStatus('Previewing...');
    for (const chip of chosen) {
      const name = chip.textContent;
      const row = document.createElement('div');
      row.className = 'demo-log';
      row.innerHTML = '<span class="min-w-[66px] font-semibold">' + name +
        '</span><div class="hero-progress"><span></span></div><span class="text-white/40 min-w-[30px] text-right">0%</span>';
      log.appendChild(row);
      const bar = row.querySelector('.hero-progress span');
      const pct = row.querySelector('span:last-child');
      for (let i = 0; i <= 100; i += 5) {
        bar.style.width = i + '%';
        pct.textContent = i + '%';
        await wait(24);
      }
      row.innerHTML = '<span style="color:#34d399">&#10003;</span><span class="font-semibold">' + name + '</span><span class="text-white/50">Ready</span>';
    }
    const done = document.createElement('div');
    done.className = 'demo-log';
    done.innerHTML = '<span style="color:#34d399">&#10003;</span><span>Preview complete — create an account to publish for real.</span>';
    log.appendChild(done);
    setDemoStatus('Preview only — nothing was posted');
    demoBusy = false;
    btn.disabled = false;
    btn.classList.remove('is-loading');
  });
}

/* ---- AI Captions demo ---- */
function bindCaptionDemo() {
  const langs = document.querySelectorAll('#captionLangs .demo-chip');
  const input = document.getElementById('captionInput');
  const btn = document.getElementById('demoCaptionBtn');
  const out = document.getElementById('captionOutput');
  if (!btn) return;
  langs.forEach(l => l.addEventListener('click', () => {
    langs.forEach(x => x.classList.toggle('active', x === l));
  }));
  btn.addEventListener('click', async () => {
    if (demoBusy) return;
    const rw = (document.querySelector('#captionLangs .demo-chip.active') || {}).dataset &&
      document.querySelector('#captionLangs .demo-chip.active').dataset.lang === 'rw';
    const name = (input && input.value ? input.value.trim() : '') || 'My Product';
    const caption = rw
      ? name + ' — biri ku isoko uyu munsi! Ohereza ukoresheje mobile money. Gutwara byihuse mu Rwanda. #ShopRwanda #Publistic'
      : name + ' — now in stock! Order today via mobile money. Fast delivery across Rwanda. #ShopRwanda #Publistic';
    demoBusy = true;
    btn.disabled = true;
    btn.classList.add('is-loading');
    out.textContent = '';
    out.classList.add('typing');
    setDemoStatus('Sample caption...');
    await wait(350);
    for (let i = 0; i <= caption.length; i++) {
      out.textContent = caption.slice(0, i);
      await wait(13);
    }
    out.classList.remove('typing');
    setDemoStatus('Sample caption — sign in to generate with AI');
    demoBusy = false;
    btn.disabled = false;
    btn.classList.remove('is-loading');
  });
}

/* ---- Mobile money payment demo ---- */
function bindMomoDemo() {
  const amounts = document.querySelectorAll('#demoAmounts .demo-chip');
  const phone = document.getElementById('demoPhone');
  const btn = document.getElementById('demoPayBtn');
  const status = document.getElementById('payStatus');
  if (!btn) return;
  amounts.forEach(a => a.addEventListener('click', () => {
    amounts.forEach(x => x.classList.toggle('active', x === a));
  }));
  btn.addEventListener('click', async () => {
    if (demoBusy) return;
    const amt = (document.querySelector('#demoAmounts .demo-chip.active') || {}).dataset ||
      { a: '2000' };
    const amount = Number(amt.a || 2000).toLocaleString();
    const ph = (phone && phone.value ? phone.value.trim() : '') || '0788 123 456';
    demoBusy = true;
    btn.disabled = true;
    btn.classList.add('is-loading');
    status.innerHTML = '<span class="hero-spinner"></span><span>Preparing preview...</span>';
    setDemoStatus('Preview only — no charge');
    await wait(700);
    status.innerHTML = '<span style="color:#34d399">&#10003;</span><span>Preview: ' + amount +
      ' RWF to ' + ph + '. No payment was sent.</span>' +
      '<p class="text-white/40 text-[10px] mt-1">Sign in and top up to send a real Paypack request (MTN MoMo or Airtel Money).</p>';
    setDemoStatus('Preview only — no payment sent');
    demoBusy = false;
    btn.disabled = false;
    btn.classList.remove('is-loading');
  });
}

/* ---- Analytics demo ---- */
function runAnalyticsDemo() {
  const bars = document.getElementById('analyticsBars');
  if (bars) {
    bars.innerHTML = '';
    for (let i = 0; i < 7; i++) {
      const bar = document.createElement('i');
      bar.className = 'demo-bar';
      bar.style.transition = 'height 0.9s cubic-bezier(0.22, 1, 0.36, 1)';
      bars.appendChild(bar);
    }
    const barEls = bars.querySelectorAll('.demo-bar');
    barEls.forEach((bar, i) => {
      setTimeout(() => {
        bar.style.height = (22 + Math.random() * 68) + '%';
      }, i * 80);
    });
  }
  const targets = [1240, 86, 32800];
  const fmts = [
    v => (v / 1000).toFixed(1).replace(/\.0$/, '') + 'K',
    v => String(Math.round(v)),
    v => (v / 1000).toFixed(1).replace(/\.0$/, '') + 'K RWF'
  ];
  const els = document.querySelectorAll('#analyticsStats b');
  els.forEach((el, idx) => {
    const target = targets[idx];
    const fmt = fmts[idx];
    const t0 = performance.now();
    const dur = 1000;
    (function tick(now) {
      const p = Math.min((now - t0) / dur, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(target * eased);
      if (p < 1) requestAnimationFrame(tick);
    })(t0);
  });
  setDemoStatus('Real-time stats');
}

// -------------------------------------------------
// FAST DATA LAYER
// Tiny fetch wrapper with a timeout plus a cached,
// stale-while-revalidate settings loader so the page
// paints instantly on repeat visits and refreshes in
// the background without blocking first paint.
// -------------------------------------------------
const SETTINGS_CACHE_KEY = 'publistic:settings:v1';

const FOOTER_FALLBACK = {
  footer_about: 'AI-powered social media platform for Rwandan merchants. Create, post, and sell — all in one place.',
  footer_phone: '+250 788 546 895',
  footer_email: 'info@publistic.rw',
  footer_address: 'Kigali, Rwanda',
  footer_copyright: '© 2026 Publistic Business. All rights reserved.'
};

function fetchJSON(url, options) {
  const opts = options || {};
  const timeout = opts.timeout || 8000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;
  const request = fetch(url, {
    method: opts.method || 'GET',
    credentials: opts.credentials || 'same-origin',
    headers: Object.assign({ Accept: 'application/json' }, opts.headers || {}),
    signal: controller ? controller.signal : undefined
  }).then(res => {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  });
  return request.finally(() => { if (timer) clearTimeout(timer); });
}

function settingsToMap(list) {
  const map = {};
  (list || []).forEach(item => { if (item && item.key) map[item.key] = item.value; });
  return map;
}

function readSettingsCache() {
  try {
    const raw = localStorage.getItem(SETTINGS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.data || !parsed.at) return null;
    return parsed;
  } catch (e) { return null; }
}

function writeSettingsCache(map) {
  try {
    localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify({ at: Date.now(), data: map }));
  } catch (e) { /* storage full or private mode */ }
}

function renderFooter(s) {
  var ytLink = document.getElementById('footerYoutubeLink');
  if (ytLink && s && s.social_youtube) ytLink.href = s.social_youtube;
  s = s || {};

  const about = document.getElementById('footerAbout');
  if (about) about.textContent = s.footer_about || FOOTER_FALLBACK.footer_about;

  const phone = document.getElementById('footerPhone');
  if (phone) phone.innerHTML = '<strong>Phone:</strong> ' + (s.footer_phone || FOOTER_FALLBACK.footer_phone);

  const email = document.getElementById('footerEmail');
  if (email) email.innerHTML = '<strong>Email:</strong> ' + (s.footer_email || FOOTER_FALLBACK.footer_email);

  const addr = document.getElementById('footerAddress');
  if (addr) addr.innerHTML = '<strong>Address:</strong> ' + (s.footer_address || FOOTER_FALLBACK.footer_address);

  const copyright = document.getElementById('footerCopyright');
  if (copyright) copyright.textContent = s.footer_copyright || FOOTER_FALLBACK.footer_copyright;

  // Social links - real brand logos (YouTube preferred over Twitter/X)
  const social = document.getElementById('footerSocial');
  if (social) {
    const icon = (name) => window.IconLoader && window.IconLoader.icon ? window.IconLoader.icon(name) : '';
    const socials = [
      { id: 'social_facebook', icon: 'facebook', label: 'Facebook' },
      { id: 'social_instagram', icon: 'instagram', label: 'Instagram' },
      { id: 'social_tiktok', icon: 'tiktok', label: 'TikTok' },
      { id: 'social_youtube', icon: 'youtube', label: 'YouTube' },
      { id: 'social_whatsapp', icon: 'whatsappLogo', label: 'WhatsApp' }
    ];
    const links = [];
    socials.forEach(function (item) {
      const url = s[item.id];
      if (url && window.IconLoader && window.IconLoader.icon && window.IconLoader.icon(item.icon)) {
        links.push('<a href="' + url + '" target="_blank" rel="noopener" aria-label="' + item.label +
          '" title="' + item.label + '" class="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center hover:bg-brand-500 transition" ' +
          'style="color:#fff">' + icon(item.icon) + '</a>');
      }
    });
    if (links.length) {
      social.innerHTML = links.join('');
      if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(social);
    }
  }
}

async function loadFooter() {
  const cached = readSettingsCache();
  // Instant paint from cache (no loading flash on repeat visits).
  if (cached) renderFooter(cached.data);

  try {
    const data = await fetchJSON('/api/client/settings', { timeout: 8000 });
    if (data && data.settings) {
      const map = settingsToMap(data.settings);
      writeSettingsCache(map);
      renderFooter(map);
      return;
    }
    if (!cached) renderFooter(FOOTER_FALLBACK);
  } catch (e) {
    if (!cached) renderFooter(FOOTER_FALLBACK);
    console.warn('Footer settings unavailable, using fallback:', e.message);
  }
}

// -------------------------------------------------
// AUTH-AWARE HOME NAV
// Keeps the user logged in when returning to the home
// page: the account chip / Dashboard button simply
// point back to the user's dashboard (no logout).
// -------------------------------------------------
function getStoredUser() {
  try {
    const u = JSON.parse(localStorage.getItem('user'));
    return u && u.id ? u : null;
  } catch (e) { return null; }
}

function userDashboardUrl(user) {
  if (!user) return '/login';
  if (user.role === 'CLIENT') return '/client';
  if (user.role === 'ADMIN') return '/admin';
  return '/dashboard';
}

async function logoutFromHome() {
  try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }); } catch (e) {}
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = '/';
}
window.logoutFromHome = logoutFromHome;

function initAuthNav() {
  const desktop = document.getElementById('authNavDesktop');
  const mobile = document.getElementById('authNavMobile');
  if (!desktop && !mobile) return;

  const user = getStoredUser();
  if (!user) return; // keep default guest Login/Sign Up links

  const dashUrl = userDashboardUrl(user);
  const dashboardLabel =
    (user.role === 'SELLER' || user.role === 'ADMIN') ? 'My Dashboard' : 'My Account';
  const initial = (user.name || 'U').charAt(0).toUpperCase();
  const name = user.name || 'Account';
  const avatarImg = user.avatar
    ? '<img src="' + user.avatar + '" alt="' + name + '" class="w-full h-full object-cover">'
    : '<span class="text-xs font-bold">' + initial + '</span>';

  desktop.innerHTML =
    '<a href="' + dashUrl + '" title="Continue to your account" class="flex items-center gap-2 pl-1 pr-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 transition">' +
      '<span class="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-white overflow-hidden">' + avatarImg + '</span>' +
      '<span class="text-sm font-semibold text-white max-w-[130px] truncate">' + name + '</span>' +
    '</a>' +
    '<a href="' + dashUrl + '" class="bg-gradient-to-r from-indigo-500 via-violet-500 to-cyan-400 hover:opacity-90 text-white text-sm font-semibold px-4 py-2.5 rounded-lg transition shadow-lg shadow-indigo-500/30">' + dashboardLabel + '</a>' +
    '<button onclick="logoutFromHome()" title="Logout" class="text-white/60 hover:text-white transition flex items-center"><i data-icon="logout" class="w-5 h-5"></i></button>';

  mobile.innerHTML =
    '<a href="' + dashUrl + '" class="flex items-center gap-3 bg-white/10 rounded-xl px-4 py-3 transition">' +
      '<span class="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-white font-bold overflow-hidden">' + avatarImg + '</span>' +
      '<div class="min-w-0"><p class="text-white font-semibold text-sm truncate">' + name + '</p>' +
      '<p class="text-white/50 text-xs">' + dashboardLabel + '</p></div>' +
    '</a>' +
    '<a href="' + dashUrl + '" class="block bg-gradient-to-r from-indigo-500 to-cyan-400 text-white text-center font-semibold py-3 rounded-lg">' + dashboardLabel + '</a>' +
    '<button onclick="logoutFromHome()" class="block w-full text-white/70 text-center py-2">' +
      (window.I18n && I18n.t ? I18n.t('nav.logout') : 'Logout') + '</button>';

  if (window.IconLoader && window.IconLoader.apply) window.IconLoader.apply(desktop);
}

// -------------------------------------------------
// FAQ — searchable, filterable, animated accordion
// -------------------------------------------------
function initFaq() {
  const list = document.getElementById('faqList');
  if (!list) return;

  const items = Array.from(list.querySelectorAll('.faq-item'));
  const search = document.getElementById('faqSearch');
  const clear = document.getElementById('faqClear');
  const filters = document.getElementById('faqFilters');
  const empty = document.getElementById('faqEmpty');
  let activeCat = 'all';

  function closeItem(item) {
    item.classList.remove('open');
    const ans = item.querySelector('.faq-a');
    const q = item.querySelector('.faq-q');
    if (ans) ans.style.maxHeight = '0px';
    if (q) q.setAttribute('aria-expanded', 'false');
  }

  function openItem(item) {
    item.classList.add('open');
    const ans = item.querySelector('.faq-a');
    const q = item.querySelector('.faq-q');
    if (ans) ans.style.maxHeight = ans.scrollHeight + 'px';
    if (q) q.setAttribute('aria-expanded', 'true');
  }

  items.forEach(item => {
    const q = item.querySelector('.faq-q');
    const ans = item.querySelector('.faq-a');
    if (ans) ans.style.maxHeight = '0px';
    if (!q) return;
    q.addEventListener('click', () => {
      const isOpen = item.classList.contains('open');
      items.forEach(other => { if (other !== item) closeItem(other); });
      if (isOpen) closeItem(item); else openItem(item);
    });
  });

  // Keep open answers sized correctly on resize.
  window.addEventListener('resize', () => {
    items.forEach(item => {
      if (!item.classList.contains('open')) return;
      const ans = item.querySelector('.faq-a');
      if (ans) ans.style.maxHeight = ans.scrollHeight + 'px';
    });
  });

  function applyFilters() {
    const term = (search && search.value ? search.value : '').trim().toLowerCase();
    let shown = 0;
    items.forEach(item => {
      const cat = item.dataset.cat || '';
      const haystack = ((item.textContent || '') + ' ' + (item.dataset.keywords || '')).toLowerCase();
      const catOk = activeCat === 'all' || cat === activeCat;
      const searchOk = !term || haystack.indexOf(term) !== -1;
      const visible = catOk && searchOk;
      item.classList.toggle('hidden', !visible);
      if (!visible) closeItem(item);
      if (visible) shown++;
    });
    if (empty) empty.classList.toggle('hidden', shown !== 0);
    list.style.display = shown === 0 ? 'none' : '';
    if (clear) clear.classList.toggle('hidden', !term);
  }

  if (search) {
    let debounce;
    search.addEventListener('input', () => {
      clearTimeout(debounce);
      debounce = setTimeout(applyFilters, 90);
    });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        search.value = '';
        applyFilters();
      }
    });
  }

  if (clear) {
    clear.addEventListener('click', () => {
      if (search) { search.value = ''; search.focus(); }
      applyFilters();
    });
  }

  if (filters) {
    filters.addEventListener('click', (e) => {
      const btn = e.target.closest('.faq-filter');
      if (!btn) return;
      activeCat = btn.dataset.cat || 'all';
      filters.querySelectorAll('.faq-filter').forEach(b => {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      applyFilters();
    });
  }

  window.resetFaqFilters = function () {
    activeCat = 'all';
    if (search) search.value = '';
    if (filters) filters.querySelectorAll('.faq-filter').forEach(b => {
      const on = b.dataset.cat === 'all';
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    applyFilters();
  };
}

// -------------------------------------------------
// Scroll progress bar, scroll-spy and back-to-top
// -------------------------------------------------
function initScrollExperience() {
  const bar = document.createElement('div');
  bar.className = 'scroll-progress';
  document.body.appendChild(bar);

  const topBtn = document.createElement('button');
  topBtn.type = 'button';
  topBtn.className = 'back-to-top';
  topBtn.setAttribute('aria-label', 'Back to top');
  topBtn.innerHTML = '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
  topBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  document.body.appendChild(topBtn);

  const sectionIds = ['features', 'pricing', 'testimonials', 'faq', 'about'];
  const sections = sectionIds.map(id => document.getElementById(id)).filter(Boolean);
  const navLinks = Array.from(document.querySelectorAll('.nav-link'));

  function onScroll() {
    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    const pct = max > 0 ? (window.scrollY / max) * 100 : 0;
    bar.style.width = pct + '%';
    topBtn.classList.toggle('show', window.scrollY > 480);

    let current = '';
    const fromTop = window.scrollY + 140;
    sections.forEach(sec => {
      if (sec.offsetTop <= fromTop) current = sec.id;
    });
    navLinks.forEach(link => {
      const href = link.getAttribute('href') || '';
      link.classList.toggle('nav-active', href === '#' + current);
    });
  }

  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { onScroll(); ticking = false; });
  }, { passive: true });
  onScroll();
}

// -------------------------------------------------
// Mobile menu niceties (Escape + outside click)
// -------------------------------------------------
function initMobileMenu() {
  const menu = document.getElementById('mobileMenu');
  if (!menu) return;
  const btn = document.querySelector('.hamburger');

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      menu.classList.add('hidden');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  });

  document.addEventListener('click', (e) => {
    if (menu.classList.contains('hidden')) return;
    if (menu.contains(e.target)) return;
    if (btn && btn.contains(e.target)) return;
    menu.classList.add('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });
}

// Init
document.addEventListener('DOMContentLoaded', () => {
  initHeroSlider();
  initNavScroll();
  loadFooter();
  initHeroDemo();
  initFaq();
  initScrollExperience();
  initMobileMenu();

  // Init language switchers
  if (window.I18n) {
    I18n.initLangSwitcher(document.getElementById('navLang'));
    I18n.initLangSwitcher(document.getElementById('mobileLang'));
    I18n.setLang(I18n.getLang());
  }

  initAuthNav();
});
