(function () {
  'use strict';

  var LANGS = [
    { code: 'rw', label: 'RW', name: 'Kinyarwanda' },
    { code: 'en', label: 'EN', name: 'English' },
    { code: 'fr', label: 'FR', name: 'Français' }
  ];

  function injectStyles() {
    if (document.getElementById('pb-global-controls-style')) return;
    var style = document.createElement('style');
    style.id = 'pb-global-controls-style';
    style.textContent =
      '.pb-global-controls{display:flex;align-items:center;gap:8px;margin-left:auto;flex-shrink:0;font-family:inherit;line-height:1}' +
      '.pb-global-lang{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:999px;background:rgba(148,163,184,.18);border:1px solid rgba(148,163,184,.32)}' +
      '.pb-lang-btn{border:0;background:transparent;color:inherit;font-size:10px;font-weight:800;letter-spacing:.03em;padding:5px 8px;border-radius:999px;cursor:pointer;line-height:1;transition:background .15s,color .15s}' +
      '.pb-lang-btn.active{background:var(--pb-lang-active-bg,#4f46e5);color:#fff;box-shadow:0 2px 8px -2px rgba(15,23,42,.45)}' +
      '.pb-lang-btn:hover:not(.active){background:rgba(148,163,184,.28)}' +
      '.pb-customize-trigger{display:inline-flex;align-items:center;gap:6px;border:1px solid rgba(99,102,241,.35);background:rgba(255,255,255,.94);color:#4338ca;border-radius:999px;padding:6px 11px;font-size:11px;font-weight:800;cursor:pointer;white-space:nowrap;box-shadow:0 10px 24px -14px rgba(15,23,42,.55)}' +
      '.pb-customize-trigger:hover{transform:translateY(-1px)}' +
      '.pb-customize-trigger svg{width:14px;height:14px;flex-shrink:0}' +
      '.pb-lang-btn:focus-visible,.pb-customize-trigger:focus-visible{outline:2px solid #6366f1;outline-offset:2px}' +
      '.pb-auth-topbar{position:sticky;top:0;z-index:80;display:flex;justify-content:flex-end;padding:10px 16px;background:rgba(255,255,255,.92);backdrop-filter:blur(10px);border-bottom:1px solid rgba(15,23,42,.08)}' +
      '.pb-dash-topbar{position:fixed;top:60px;left:0;right:0;z-index:60;height:48px;display:flex;align-items:center;justify-content:flex-end;padding:0 16px;background:rgba(248,250,252,.94);backdrop-filter:blur(10px);border-bottom:1px solid rgba(15,23,42,.08)}' +
      '@media(min-width:1024px){.pb-dash-topbar{top:0;left:260px;background:rgba(255,255,255,.92)}main.pb-dash-main-offset{padding-top:48px !important}}' +
      '@media(max-width:1023px){main.pb-dash-main-offset{padding-top:108px !important}}' +
      '@media(max-width:640px){.pb-customize-trigger span{display:none}.pb-customize-trigger{padding:7px}.pb-lang-btn{padding:4px 6px;font-size:9px}.pb-global-controls{gap:5px}}';
    document.head.appendChild(style);
  }

  function currentLang() {
    return window.I18n && window.I18n.getLang ? window.I18n.getLang() : 'rw';
  }

  function buildControls(includeLang) {
    var wrap = document.createElement('div');
    wrap.className = 'pb-global-controls';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Site controls');

    if (includeLang) {
      var langWrap = document.createElement('div');
      langWrap.className = 'pb-global-lang';
      langWrap.setAttribute('role', 'group');
      langWrap.setAttribute('aria-label', 'Language');
      LANGS.forEach(function (lang) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pb-lang-btn';
        btn.dataset.lang = lang.code;
        btn.textContent = lang.label;
        btn.setAttribute('aria-label', 'Switch language to ' + lang.name);
        btn.setAttribute('title', lang.name);
        btn.addEventListener('click', function () {
          if (window.PBCustom && window.PBCustom.setLang) window.PBCustom.setLang(lang.code);
          else if (window.I18n && window.I18n.setLang) window.I18n.setLang(lang.code);
          refreshLangButtons();
        });
        langWrap.appendChild(btn);
      });
      wrap.appendChild(langWrap);
    }

    var customize = document.createElement('button');
    customize.type = 'button';
    customize.className = 'pb-customize-trigger';
    customize.setAttribute('aria-label', 'Customize interface');
    customize.setAttribute('title', 'Customize interface');
    customize.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1.03-1.55V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.13.4.5.67.93.67H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.33z"/></svg><span>Customize</span>';
    if (window.PBCustom && window.PBCustom.attachTrigger) window.PBCustom.attachTrigger(customize);
    wrap.appendChild(customize);
    return wrap;
  }

  function refreshLangButtons() {
    var active = currentLang();
    document.querySelectorAll('.pb-lang-btn').forEach(function (btn) {
      var on = btn.dataset.lang === active;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function hasNativeLang(el) {
    return !!(el && el.querySelector('#navLang, #mobileLang, [data-pb-lang]'));
  }

  function findMounts() {
    var mounts = [];

    var landing = document.querySelector('#mainNav .nav-inner');
    if (landing) {
      mounts.push({ el: landing, lang: !hasNativeLang(landing) });
      var mobileMenu = document.getElementById('mobileMenu');
      if (mobileMenu) mounts.push({ el: mobileMenu, lang: !hasNativeLang(mobileMenu) });
      return mounts;
    }

    var launchNav = document.querySelector('nav.launch-nav');
    if (launchNav) {
      var inner = launchNav.querySelector(':scope > div.flex') ||
        launchNav.querySelector(':scope > div > div.flex') ||
        launchNav.querySelector(':scope > div') || launchNav;
      mounts.push({ el: inner, lang: !hasNativeLang(inner) });
      var navMobileMenu = document.getElementById('mobileMenu');
      if (navMobileMenu) mounts.push({ el: navMobileMenu, lang: !hasNativeLang(navMobileMenu), beforeLast: true });
      return mounts;
    }

    var storeNav = document.querySelector('nav.bg-white.sticky, nav.bg-white.border-b');
    if (storeNav) {
      mounts.push({ el: storeNav.querySelector(':scope > div') || storeNav, lang: true });
      return mounts;
    }

    var joblogHeader = document.querySelector('.site-header .header-inner');
    if (joblogHeader) {
      mounts.push({ el: joblogHeader, lang: true });
      return mounts;
    }

    var adminDesktop = document.querySelector('.cc-topbar.hidden.lg\\:flex');
    var adminMobile = document.querySelector('.cc-topbar.lg\\:hidden');
    if (adminDesktop || adminMobile) {
      if (adminDesktop) mounts.push({ el: adminDesktop, lang: true });
      if (adminMobile) mounts.push({ el: adminMobile, lang: true, beforeLast: true });
      return mounts;
    }

    var mobileHeader = document.querySelector('.mobile-header');
    if (mobileHeader) {
      var bar = document.querySelector('.pb-dash-topbar');
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'pb-dash-topbar';
        document.body.appendChild(bar);
      }
      var main = document.querySelector('main');
      if (main) main.classList.add('pb-dash-main-offset');
      mounts.push({ el: bar, lang: true });
      return mounts;
    }

    var authBar = document.querySelector('.pb-auth-topbar');
    if (!authBar) {
      authBar = document.createElement('div');
      authBar.className = 'pb-auth-topbar';
      document.body.insertBefore(authBar, document.body.firstChild);
    }
    mounts.push({ el: authBar, lang: true });
    return mounts;
  }

  function updateOffset(mounts) {
    var bottom = 0;
    mounts.forEach(function (mount) {
      var el = mount.el;
      if (!el) return;
      var style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      var rect = el.getBoundingClientRect();
      if (rect.height > 0 && rect.top >= 0 && rect.top < 200) bottom = Math.max(bottom, rect.bottom);
    });
    document.documentElement.style.setProperty('--pbCustomTop', (bottom ? Math.round(bottom) + 8 : 64) + 'px');
  }

  function init() {
    injectStyles();
    var mounts = findMounts();
    mounts.forEach(function (mount) {
      if (!mount.el || mount.el.querySelector(':scope > .pb-global-controls')) return;
      var controls = buildControls(mount.lang !== false);
      if (mount.beforeLast && mount.el.lastElementChild) mount.el.insertBefore(controls, mount.el.lastElementChild);
      else mount.el.appendChild(controls);
    });
    refreshLangButtons();
    updateOffset(mounts);
    window.addEventListener('resize', function () { updateOffset(mounts); });
    document.addEventListener('pb:languagechange', refreshLangButtons);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
