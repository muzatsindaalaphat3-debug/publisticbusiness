(function () {
  'use strict';

  var KEY = 'pb_custom_v1';
  var THEME_KEY = 'pb_theme_v1';
  var ACCENTS = [
    { name: 'Indigo', value: '#6366f1' },
    { name: 'Emerald', value: '#10b981' },
    { name: 'Rose', value: '#e11d48' },
    { name: 'Amber', value: '#f59e0b' },
    { name: 'Sky', value: '#0ea5e9' },
    { name: 'Violet', value: '#8b5cf6' }
  ];
  var DEFAULTS = {
    mode: 'light',
    accent: '#6366f1',
    density: 'normal',
    font: 'normal',
    family: 'system',
    radius: 'soft',
    width: 'normal',
    lang: 'rw',
    live: true,
    motion: 'full'
  };
  var settings = load();
  var langSelect = null;
  var triggerButtons = [];

  function load() {
    try {
      return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}'));
    } catch (err) {
      return Object.assign({}, DEFAULTS);
    }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (err) {}
  }

  function injectStyles() {
    if (document.getElementById('pb-custom-style')) return;
    var style = document.createElement('style');
    style.id = 'pb-custom-style';
    style.textContent =
      '#pbCustomPanel{display:none;position:fixed;right:16px;top:var(--pbCustomTop,64px);z-index:280;width:292px;max-width:calc(100vw - 32px);max-height:min(70vh,620px);overflow:auto;border-radius:18px;border:1px solid #e2e8f0;background:#fff;box-shadow:0 28px 60px -25px rgba(15,23,42,.55);padding:16px;font-family:inherit}' +
      '#pbCustomPanel.open{display:block}' +
      '.pbcc-title{margin:0 0 3px;font-size:15px;font-weight:900;color:#0f172a}' +
      '.pbcc-sub{margin:0 0 14px;font-size:11px;color:#64748b}' +
      '.pbcc-group{margin-bottom:13px}' +
      '.pbcc-label{display:block;margin-bottom:6px;font-size:10px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#64748b}' +
      '.pbcc-row{display:flex;flex-wrap:wrap;gap:6px}' +
      '.pbcc-opt{border:1px solid #e2e8f0;background:#f8fafc;color:#475569;border-radius:9px;padding:6px 10px;font-size:11px;font-weight:800;cursor:pointer}' +
      '.pbcc-opt.active{border-color:var(--pbCustomAccent,#6366f1);background:var(--pbCustomAccent,#6366f1);color:#fff}' +
      '.pbcc-swatch{width:26px;height:26px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 1px #cbd5e1;cursor:pointer;padding:0}' +
      '.pbcc-swatch.active{box-shadow:0 0 0 2px #0f172a}' +
      '.pbcc-select{width:100%;border:1px solid #e2e8f0;border-radius:9px;padding:8px;font-size:12px;color:#334155;background:#fff}' +
      '.pbcc-foot{display:flex;gap:8px;margin-top:14px}' +
      '.pbcc-reset{flex:1;border:1px solid #e2e8f0;border-radius:9px;padding:8px;font-size:11px;font-weight:800;color:#64748b;background:#fff;cursor:pointer}' +
      'html[data-pb-density="compact"] .bg-white,html[data-pb-density="compact"] .dash-card,html[data-pb-density="compact"] .cc-card{padding:12px !important}' +
      'html[data-pb-density="compact"] .media-grid{gap:10px !important}' +
      'html[data-pb-font="large"] body{font-size:17px}' +
      'html[data-pb-font="small"] body{font-size:13px}' +
      'html[data-pb-motion="reduced"] *,html[data-pb-motion="reduced"] *::before,html[data-pb-motion="reduced"] *::after{animation-duration:.01ms !important;transition-duration:.01ms !important;scroll-behavior:auto !important}' +
      'html.dark #pbCustomPanel{background:#0f172a;border-color:#1e293b}' +
      'html.dark .pb-customize-trigger{background:#0f172a;color:#a5b4fc;border-color:#312e81}' +
      'html.dark .pbcc-opt{background:#1e293b;color:#cbd5e1;border-color:#334155}' +
      'html.dark .pbcc-select{background:#1e293b;color:#e2e8f0;border-color:#334155}' +
      'html.dark .pbcc-title{color:#f8fafc}' +
      'html.dark .pbcc-reset{background:#1e293b;color:#cbd5e1;border-color:#334155}' +
      'html[data-pb-family="serif"] body{font-family:Georgia,serif !important}' +
      'html[data-pb-family="mono"] body{font-family:ui-monospace,SFMono-Regular,Menlo,monospace !important}' +
      'html[data-pb-radius="sharp"] .cc-card,html[data-pb-radius="sharp"] .dash-card{border-radius:6px !important}' +
      'html[data-pb-radius="round"] .cc-card,html[data-pb-radius="round"] .dash-card{border-radius:20px !important}' +
      'html[data-pb-width="wide"] .cc-main,html[data-pb-width="wide"] .dash-main{max-width:1600px !important}' +
      '.pbcc-status{display:flex;align-items:center;gap:7px;font-size:10px;font-weight:800;color:#64748b;margin-bottom:11px}' +
      '.pbcc-status-dot{width:8px;height:8px;border-radius:50%;background:#94a3b8}' +
      '.pbcc-status-dot.live{background:#10b981;box-shadow:0 0 0 3px rgba(16,185,129,.16)}' +
      '.pbcc-status-dot.offline{background:#f59e0b;box-shadow:0 0 0 3px rgba(245,158,11,.16)}' +
      '.pbcc-actions{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:13px}' +
      '.pbcc-action{flex:1 1 auto;border:1px solid #e2e8f0;background:#f8fafc;color:#475569;border-radius:9px;padding:7px 8px;font-size:10px;font-weight:800;cursor:pointer}' +
      '.pbcc-action:hover{border-color:var(--pbCustomAccent,#6366f1);color:var(--pbCustomAccent,#6366f1)}' +
      '.pbcc-color{width:100%;height:34px;border:1px solid #e2e8f0;border-radius:9px;padding:2px;background:#fff;cursor:pointer}' +
      'html.dark .pbcc-action,html.dark .pbcc-color{background:#1e293b;color:#cbd5e1;border-color:#334155}';
    document.head.appendChild(style);
  }

  function applyAccent() {
    var root = document.documentElement;
    root.style.setProperty('--pbCustomAccent', settings.accent);
    if (!window.PBTheme || !window.PBTheme.apply) return;
    var cached = {};
    try { cached = JSON.parse(localStorage.getItem(THEME_KEY) || '{}') || {}; } catch (err) { cached = {}; }
    window.PBTheme.apply(Object.assign({}, cached, { theme_primary: settings.accent }));
  }

  function applyMode() {
    if (window.PBMode && window.PBMode.set) window.PBMode.set(settings.mode);
    else document.documentElement.classList.toggle('dark', settings.mode === 'dark');
  }

  function applyLang() {
    if (window.I18n && window.I18n.getLang) {
      var active = window.I18n.getLang();
      if (active && active !== settings.lang) {
        settings.lang = active;
        save();
      }
    }
    if (langSelect) langSelect.value = settings.lang;
  }

  function setLang(lang) {
    settings.lang = String(lang || 'rw');
    save();
    if (langSelect) langSelect.value = settings.lang;
    if (window.I18n && window.I18n.setLang) window.I18n.setLang(settings.lang);
  }

  function applyLive() {
    if (window.PBLive && window.PBLive.setEnabled) window.PBLive.setEnabled(settings.live);
  }

  function apply() {
    applyMode();
    applyAccent();
    applyLang();
    applyLive();
    var root = document.documentElement;
    root.setAttribute('data-pb-density', settings.density);
    root.setAttribute('data-pb-font', settings.font);
    root.setAttribute('data-pb-family', settings.family);
    root.setAttribute('data-pb-radius', settings.radius);
    root.setAttribute('data-pb-width', settings.width);
    root.setAttribute('data-pb-motion', settings.motion);
  }

  function optionRow(label, options, key, onChange) {
    var wrap = document.createElement('div');
    wrap.className = 'pbcc-group';
    wrap.dataset.key = key;
    var title = document.createElement('span');
    title.className = 'pbcc-label';
    title.textContent = label;
    wrap.appendChild(title);
    var row = document.createElement('div');
    row.className = 'pbcc-row';
    options.forEach(function (opt) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pbcc-opt' + (settings[key] === opt.value ? ' active' : '');
      btn.dataset.value = String(opt.value);
      btn.textContent = opt.label;
      btn.addEventListener('click', function () {
        settings[key] = opt.value;
        save();
        apply();
        row.querySelectorAll('.pbcc-opt').forEach(function (el) { el.classList.remove('active'); });
        btn.classList.add('active');
        if (onChange) onChange(opt.value);
      });
      row.appendChild(btn);
    });
    wrap.appendChild(row);
    return wrap;
  }

  function actionButton(label, handler) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pbcc-action';
    btn.textContent = label;
    btn.addEventListener('click', handler);
    return btn;
  }

  function buildPanel() {
    var panel = document.createElement('div');
    panel.id = 'pbCustomPanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Customize interface');

    var title = document.createElement('p');
    title.className = 'pbcc-title';
    title.textContent = 'Customize';
    panel.appendChild(title);

    var sub = document.createElement('p');
    sub.className = 'pbcc-sub';
    sub.textContent = 'Theme, density, language and live tools';
    panel.appendChild(sub);

    var status = document.createElement('div');
    status.className = 'pbcc-status';
    var dot = document.createElement('span');
    dot.className = 'pbcc-status-dot';
    var statusText = document.createElement('span');
    statusText.textContent = 'Live: connecting';
    status.appendChild(dot);
    status.appendChild(statusText);
    panel.appendChild(status);
    if (window.PBLive && window.PBLive.on) {
      window.PBLive.on('status', function (payload) {
        var s = (payload && payload.status) || 'off';
        dot.className = 'pbcc-status-dot' + (s === 'live' ? ' live' : (s === 'offline' ? ' offline' : ''));
        statusText.textContent = 'Live: ' + s;
      });
    }

    var actions = document.createElement('div');
    actions.className = 'pbcc-actions';
    actions.appendChild(actionButton('Copy link', function () {
      if (navigator.clipboard) navigator.clipboard.writeText(window.location.href);
    }));
    actions.appendChild(actionButton('Top', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    actions.appendChild(actionButton('Refresh', function () {
      if (window.PBLive && window.PBLive.changed) {
        window.PBLive.changed(['overview', 'media', 'posts', 'products', 'orders', 'wallet', 'analytics'], { source: 'control-center' });
      } else {
        window.location.reload();
      }
    }));
    panel.appendChild(actions);

    panel.appendChild(optionRow('Appearance', [{ label: 'Light', value: 'light' }, { label: 'Dark', value: 'dark' }], 'mode'));

    var accentGroup = document.createElement('div');
    accentGroup.className = 'pbcc-group';
    var accentLabel = document.createElement('span');
    accentLabel.className = 'pbcc-label';
    accentLabel.textContent = 'Accent colour';
    accentGroup.appendChild(accentLabel);
    var accentRow = document.createElement('div');
    accentRow.className = 'pbcc-row';
    ACCENTS.forEach(function (accent) {
      var swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'pbcc-swatch' + (settings.accent === accent.value ? ' active' : '');
      swatch.style.background = accent.value;
      swatch.title = accent.name;
      swatch.setAttribute('aria-label', accent.name);
      swatch.addEventListener('click', function () {
        settings.accent = accent.value;
        save();
        apply();
        accentRow.querySelectorAll('.pbcc-swatch').forEach(function (el) { el.classList.remove('active'); });
        swatch.classList.add('active');
      });
      accentRow.appendChild(swatch);
    });
    accentGroup.appendChild(accentRow);
    panel.appendChild(accentGroup);

    var customColorGroup = document.createElement('div');
    customColorGroup.className = 'pbcc-group';
    var customColorLabel = document.createElement('span');
    customColorLabel.className = 'pbcc-label';
    customColorLabel.textContent = 'Custom colour';
    customColorGroup.appendChild(customColorLabel);
    var colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.className = 'pbcc-color';
    colorInput.value = settings.accent;
    colorInput.addEventListener('input', function () {
      settings.accent = colorInput.value;
      save();
      apply();
      accentRow.querySelectorAll('.pbcc-swatch').forEach(function (el) { el.classList.remove('active'); });
    });
    customColorGroup.appendChild(colorInput);
    panel.appendChild(customColorGroup);

    panel.appendChild(optionRow('Density', [{ label: 'Normal', value: 'normal' }, { label: 'Compact', value: 'compact' }], 'density'));
    panel.appendChild(optionRow('Text size', [{ label: 'Small', value: 'small' }, { label: 'Normal', value: 'normal' }, { label: 'Large', value: 'large' }], 'font'));
    panel.appendChild(optionRow('Font', [{ label: 'System', value: 'system' }, { label: 'Serif', value: 'serif' }, { label: 'Mono', value: 'mono' }], 'family'));
    panel.appendChild(optionRow('Corners', [{ label: 'Sharp', value: 'sharp' }, { label: 'Soft', value: 'soft' }, { label: 'Round', value: 'round' }], 'radius'));
    panel.appendChild(optionRow('Page width', [{ label: 'Normal', value: 'normal' }, { label: 'Wide', value: 'wide' }], 'width'));

    var langGroup = document.createElement('div');
    langGroup.className = 'pbcc-group';
    var langLabel = document.createElement('span');
    langLabel.className = 'pbcc-label';
    langLabel.textContent = 'Language';
    langGroup.appendChild(langLabel);
    var select = document.createElement('select');
    select.className = 'pbcc-select';
    [{ code: 'rw', label: 'Kinyarwanda' }, { code: 'en', label: 'English' }, { code: 'fr', label: 'Français' }].forEach(function (lang) {
      var option = document.createElement('option');
      option.value = lang.code;
      option.textContent = lang.label;
      select.appendChild(option);
    });
    langSelect = select;
    select.value = window.I18n && window.I18n.getLang ? window.I18n.getLang() : settings.lang;
    select.addEventListener('change', function () { setLang(select.value); });
    langGroup.appendChild(select);
    panel.appendChild(langGroup);

    panel.appendChild(optionRow('Live updates', [{ label: 'On', value: true }, { label: 'Off', value: false }], 'live', function (value) {
      settings.live = value === true || value === 'true';
      save();
      applyLive();
    }));

    panel.appendChild(optionRow('Motion', [{ label: 'Full', value: 'full' }, { label: 'Reduced', value: 'reduced' }], 'motion'));

    var foot = document.createElement('div');
    foot.className = 'pbcc-foot';
    var reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'pbcc-reset';
    reset.textContent = 'Reset defaults';
    reset.addEventListener('click', function () {
      settings = Object.assign({}, DEFAULTS);
      save();
      apply();
      panel.querySelectorAll('.pbcc-group[data-key]').forEach(function (group) {
        var key = group.dataset.key;
        group.querySelectorAll('.pbcc-opt').forEach(function (btn) {
          btn.classList.toggle('active', String(btn.dataset.value) === String(settings[key]));
        });
      });
      select.value = settings.lang;
      colorInput.value = settings.accent;
      accentRow.querySelectorAll('.pbcc-swatch').forEach(function (el) {
        el.classList.toggle('active', el.title.toLowerCase() === 'indigo');
      });
    });
    foot.appendChild(reset);
    panel.appendChild(foot);
    return panel;
  }

  var panel = null;

  function syncTriggers(open) {
    triggerButtons.forEach(function (btn) { btn.setAttribute('aria-expanded', open ? 'true' : 'false'); });
  }

  function openPanel() {
    if (!panel) return;
    panel.classList.add('open');
    syncTriggers(true);
  }

  function closePanel() {
    if (!panel) return;
    panel.classList.remove('open');
    syncTriggers(false);
  }

  function togglePanel() {
    if (!panel) return;
    if (panel.classList.contains('open')) closePanel();
    else openPanel();
  }

  function attachTrigger(button) {
    if (!button || triggerButtons.indexOf(button) > -1) return;
    triggerButtons.push(button);
    button.setAttribute('aria-expanded', panel && panel.classList.contains('open') ? 'true' : 'false');
    button.setAttribute('aria-controls', 'pbCustomPanel');
    button.addEventListener('click', togglePanel);
  }

  function init() {
    injectStyles();
    panel = buildPanel();
    panel.id = 'pbCustomPanel';
    document.body.appendChild(panel);

    document.addEventListener('click', function (event) {
      if (!panel.classList.contains('open')) return;
      if (panel.contains(event.target)) return;
      if (triggerButtons.some(function (btn) { return btn.contains(event.target); })) return;
      closePanel();
    });

    document.addEventListener('keydown', function (event) {
      if (event.altKey && (event.key === 'c' || event.key === 'C')) {
        event.preventDefault();
        togglePanel();
      }
      if (event.key === 'Escape' && panel.classList.contains('open')) closePanel();
    });

    document.addEventListener('pb:languagechange', function (event) {
      var lang = event.detail && event.detail.lang;
      if (lang && lang !== settings.lang) {
        settings.lang = lang;
        save();
      }
      if (langSelect) langSelect.value = settings.lang;
    });

    apply();
  }

  window.PBCustom = {
    get: function () { return Object.assign({}, settings); },
    apply: apply,
    accents: ACCENTS,
    attachTrigger: attachTrigger,
    open: openPanel,
    close: closePanel,
    toggle: togglePanel,
    setLang: setLang
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
