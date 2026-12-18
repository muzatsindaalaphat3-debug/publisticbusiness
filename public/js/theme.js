// =========================================================
// PUBLICTIC DYNAMIC THEME - applies the Admin's Appearance choice to
// the seller dashboard and client marketplace pages.
//
// The compiled Tailwind CSS (public/css/tailwind.css) builds all brand/ink
// utilities from CSS variables (rgb(var(--pb-brand-600) / alpha), etc.).
// This script simply overrides those variables at runtime, then refreshes
// the body background + font so the whole site re-themes instantly.
// =========================================================
(function () {
  var DEFAULTS = {
    theme_primary: '#6366f1',
    theme_sidebar: '#0a0f24',
    theme_bg: '#f1f5f9',
    theme_font: 'Inter'
  };

  var FONTS = ['Inter', 'Poppins', 'Roboto', 'Lato', 'Montserrat', 'Nunito', 'Open Sans', 'Playfair Display'];
  var LS_KEY = 'pb_theme_v1';
  var MODE_KEY = 'pb_ui_mode';
  var DARK_BG = '#0b1220';

  function hexToRgb(hex) {
    var h = String(hex || '').replace('#', '').trim();
    if (!/^[0-9a-f]{3}$|^[0-9a-f]{6}$/i.test(h)) return null;
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h, 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }

  function isValidColor(v) { return v && !!hexToRgb(v); }

  function mix(hex, other, t) {
    var a = hexToRgb(hex), b = hexToRgb(other);
    var out = a.map(function (c, i) { return Math.round(c + (b[i] - c) * t); });
    return '#' + out.map(function (c) { return c.toString(16).padStart(2, '0'); }).join('');
  }

  // Build a Tailwind 50..950 shade scale from a single base color.
  function buildScale(base) {
    return {
      50: mix(base, '#ffffff', 0.90),
      100: mix(base, '#ffffff', 0.80),
      200: mix(base, '#ffffff', 0.62),
      300: mix(base, '#ffffff', 0.42),
      400: mix(base, '#ffffff', 0.20),
      500: base,
      600: mix(base, '#000000', 0.10),
      700: mix(base, '#000000', 0.22),
      800: mix(base, '#000000', 0.35),
      900: mix(base, '#000000', 0.47),
      950: mix(base, '#000000', 0.60)
    };
  }

  function rgbStr(hex) {
    return (hexToRgb(hex) || [0, 0, 0]).join(' ');
  }

  function validTheme(map) {
    map = map || {};
    return {
      theme_primary: isValidColor(map.theme_primary) ? map.theme_primary : DEFAULTS.theme_primary,
      theme_sidebar: isValidColor(map.theme_sidebar) ? map.theme_sidebar : DEFAULTS.theme_sidebar,
      theme_bg: isValidColor(map.theme_bg) ? map.theme_bg : DEFAULTS.theme_bg,
      theme_font: FONTS.indexOf(map.theme_font) !== -1 ? map.theme_font : DEFAULTS.theme_font
    };
  }

  function ensureFont(font) {
    if (!font || font === 'Inter') return;
    if (document.getElementById('pb-font-link')) return;
    var link = document.createElement('link');
    link.id = 'pb-font-link';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=' + font.replace(/ /g, '+') + ':wght@400;500;600;700;800&display=swap';
    document.head.appendChild(link);
  }

  function getMode() {
    try { return localStorage.getItem(MODE_KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; }
  }

  // Set the body background to match the active mode, overriding the admin theme_bg in dark mode.
  function applyBodyBg() {
    var st = document.getElementById('pb-bg-style');
    if (!st) {
      st = document.createElement('style');
      st.id = 'pb-bg-style';
      document.head.appendChild(st);
    }
    var bg = DEFAULTS.theme_bg;
    if (getMode() === 'dark') {
      bg = DARK_BG;
    } else {
      try {
        var cached = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
        if (cached && isValidColor(cached.theme_bg)) bg = cached.theme_bg;
      } catch (e) { /* ignore */ }
    }
    st.textContent = 'body{background-color:' + bg + ' !important;}';
  }

  function applyMode(mode) {
    var root = document.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    root.style.colorScheme = mode === 'dark' ? 'dark' : 'light';
    applyBodyBg();
  }

  var PBMode = {
    get: getMode,
    set: function (mode) {
      mode = mode === 'dark' ? 'dark' : 'light';
      try { localStorage.setItem(MODE_KEY, mode); } catch (e) { /* ignore */ }
      applyMode(mode);
      return mode;
    },
    toggle: function () {
      return PBMode.set(getMode() === 'dark' ? 'light' : 'dark');
    }
  };

  function applyTheme(map) {
    var theme = validTheme(map || {});
    var root = document.documentElement;
    var brand = buildScale(theme.theme_primary);
    var ink = buildScale(theme.theme_sidebar);

    // Override the compiled rgb(var(--pb-*-N)) palette
    for (var s in brand) {
      root.style.setProperty('--pb-brand-' + s, rgbStr(brand[s]));
      root.style.setProperty('--pb-ink-' + s, rgbStr(ink[s]));
    }
    root.style.setProperty('--pb-font', "'" + theme.theme_font + "'");

    if (theme.theme_bg) {
      // Respect dark mode: keep the dark body background even if the admin theme_bg is light.
      if (getMode() === 'dark') {
        applyBodyBg();
      } else {
        var st = document.getElementById('pb-bg-style');
        if (!st) {
          st = document.createElement('style');
          st.id = 'pb-bg-style';
          document.head.appendChild(st);
        }
        st.textContent = 'body{background-color:' + theme.theme_bg + ' !important;}';
      }
    }

    ensureFont(theme.theme_font);
    if (document.body) document.body.style.fontFamily = "'" + theme.theme_font + "', system-ui, sans-serif";
  }

  function loadFromServer() {
    fetch('/api/client/settings', { headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var map = {};
        (data.settings || []).forEach(function (s) {
          if (s.key && /^theme_/.test(s.key)) map[s.key] = s.value;
        });
        if (Object.keys(map).length) {
          try { localStorage.setItem(LS_KEY, JSON.stringify(map)); } catch (e) { /* ignore */ }
          applyTheme(map);
        }
      })
      .catch(function () { /* offline - keep defaults or cache */ });
  }

  function init() {
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { cached = null; }
    function boot() {
      if (cached) applyTheme(cached);
      applyMode(getMode());
      loadFromServer();
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }

  window.PBTheme = {
    apply: applyTheme,
    defaults: DEFAULTS,
    fonts: FONTS,
    scale: buildScale,
    isValidColor: isValidColor
  };

  window.PBMode = PBMode;

  // Global helper for quick toggle buttons on any page
  window.toggleUIMode = function () { PBMode.toggle(); };

  init();
})();