/* ============================================
   PUBLICTIC BUSINESS - Motion & Transition Engine
   Page transition overlay, scroll reveal, cursor glow,
   link shimmer, ambient background.
   ============================================ */
(function () {
  'use strict';

  var Motion = {
    init: function () {
      document.documentElement.classList.add('motion-ready');
      this.initPageTransition();
      this.initScrollReveal();
      this.initCursorGlow();
      this.initMagneticButtons();
    },

    /* ---- Page transition overlay ---- */
    initPageTransition: function () {
      var overlay = document.createElement('div');

      // Seller (dashboard) and client (marketplace) pages get an attractive
      // loading animation; all other pages keep the simple brand fade.
      var isAppPage = /^\/(dashboard|client|seller)/.test(
        (window.location.pathname || '').replace(/\/+$/, '')
      );

      if (isAppPage) {
        overlay.className = 'page-overlay overlay-fancy';
        overlay.innerHTML =
          '<div class="loader-wrap">' +
            '<div class="loader-ring"></div>' +
            '<div class="loader-brand">Publistic</div>' +
          '</div>';
      } else {
        overlay.className = 'page-overlay';
        overlay.innerHTML = '<div class="page-overlay logo">Publistic</div>';
      }

      document.body.appendChild(overlay);

      // Never leave the loading overlay stuck when returning via browser
      // back/forward cache, or after a navigation was cancelled.
      window.addEventListener('pageshow', function () {
        document.querySelectorAll('.page-overlay.active').forEach(function (el) {
          el.classList.remove('active');
        });
      });

      // Slick link click -> transition to target
      var self = this;
      document.addEventListener('click', function (e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        var link = e.target.closest('a');
        if (!link) return;
        if (link.hasAttribute('download')) return;
        var href = String(link.getAttribute('href') || '').trim();
        if (!href || href.charAt(0) === '#' || href === '#') return;
        var lowered = href.toLowerCase();
        if (/^(mailto:|tel:|sms:|whatsapp:|javascript:|data:|blob:|intent:)/.test(lowered)) return;
        if (link.target && link.target !== '' && link.target !== '_self') return;
        if (link.getAttribute('rel') && /external/i.test(link.getAttribute('rel'))) return;

        // Only animate internal page navigations.
        var target;
        try { target = new URL(href, window.location.href); } catch (err) { return; }
        if (target.origin !== window.location.origin) return;
        if (/\/(api|uploads|socket\.io)\//.test(target.pathname)) return;
        if (/\.(pdf|zip|csv|xlsx?|docx?|jpe?g|png|gif|webp|svg|mp4|mp3)$/i.test(target.pathname)) return;
        if (target.pathname === window.location.pathname && target.search === window.location.search) return;

        e.preventDefault();
        self.navigateTo(target.href);
      });
    },

    navigateTo: function (url) {
      var overlay = document.querySelector('.page-overlay');
      if (!overlay) { window.location.href = url; return; }
      overlay.classList.add('active');
      setTimeout(function () {
        window.location.href = url;
      }, 480);
      // Fail-safe: if navigation did not happen, unblock the page.
      setTimeout(function () {
        overlay.classList.remove('active');
      }, 4000);
    },

    /* ---- Scroll reveal ---- */
    initScrollReveal: function () {
      var revealables = document.querySelectorAll('.reveal, .slide-up, .feature-card, .pricing-card, .stat-card');
      if (!('IntersectionObserver' in window)) {
        revealables.forEach(function (el) { el.classList.add('in-view'); });
        return;
      }
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('in-view');
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
      revealables.forEach(function (el, i) {
        if (el.classList.contains('feature-card') || el.classList.contains('pricing-card')) {
          var n = Math.max(1, el.parentElement ? el.parentElement.children.length : 1);
          el.style.transitionDelay = ((i % n) % 4) * 65 + 'ms';
        }
        observer.observe(el);
      });

      // Dynamically injected content (dashboard cards, marketplace results) must
      // never stay hidden: reveal it immediately when it enters the DOM.
      if ('MutationObserver' in window) {
        var SEL = '.reveal, .slide-up, .feature-card, .pricing-card, .stat-card';
        new MutationObserver(function (records) {
          records.forEach(function (rec) {
            rec.addedNodes.forEach(function (node) {
              if (!node || node.nodeType !== 1) return;
              if (node.nodeType === 1 && node.matches && node.matches(SEL)) node.classList.add('in-view');
              var kids = node.querySelectorAll ? node.querySelectorAll(SEL) : [];
              for (var j = 0; j < kids.length; j++) kids[j].classList.add('in-view');
            });
          });
        }).observe(document.body, { childList: true, subtree: true });
      }
    },

    /* ---- Cursor glow ---- */
    initCursorGlow: function () {
      if (window.matchMedia('(pointer: coarse)').matches) return;
      var glow = document.createElement('div');
      glow.className = 'cursor-glow';
      document.body.appendChild(glow);
      var x = window.innerWidth / 2, y = window.innerHeight / 2, tx = x, ty = y;
      var raf = null;
      window.addEventListener('mousemove', function (e) {
        tx = e.clientX; ty = e.clientY;
        if (!raf) { raf = requestAnimationFrame(tick); }
      });
      function tick() {
        x += (tx - x) * 0.12;
        y += (ty - y) * 0.12;
        glow.style.left = x + 'px';
        glow.style.top = y + 'px';
        raf = null;
      }
    },

    /* ---- Magnetic buttons ---- */
    initMagneticButtons: function () {
      if (window.matchMedia('(pointer: coarse)').matches) return;
      var btns = document.querySelectorAll('.btn-primary, .btn-secondary, .auth-submit-btn, .chat-toggle');
      btns.forEach(function (btn) {
        btn.addEventListener('mousemove', function (e) {
          var rect = btn.getBoundingClientRect();
          var x = (e.clientX - rect.left - rect.width / 2) * 0.18;
          var y = (e.clientY - rect.top - rect.height / 2) * 0.18;
          btn.style.transform = 'translate(' + x + 'px,' + y + 'px)';
        });
        btn.addEventListener('mouseleave', function () {
          btn.style.transform = '';
        });
      });
    }
  };

  window.Motion = Motion;
  document.addEventListener('DOMContentLoaded', function () { Motion.init(); });
})();
