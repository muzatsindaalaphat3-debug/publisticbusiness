(function () {
  var path = (window.location.pathname || '').toLowerCase();
  if (path.indexOf('/joblog') === 0) return;

  function hideJoblogLinks() {
    document.querySelectorAll('[data-joblog-link], a[href="/joblog"], a[href="/joblog/"]').forEach(function (el) {
      el.style.display = 'none';
      el.setAttribute('aria-hidden', 'true');
    });
    // keep the free JobLog ad visible (localized) while hiding nav links when not eligible
    window.__pbJoblogHiddenByActivity = false;
  }

  function showJoblogLinks() {
    document.querySelectorAll('[data-joblog-link]').forEach(function (el) {
      el.style.display = '';
      el.removeAttribute('aria-hidden');
    });
    window.__pbJoblogHiddenByActivity = false;
  }

  function daysSince(iso) {
    if (!iso) return Infinity;
    var t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return Infinity;
    return (Date.now() - t) / (24 * 60 * 60 * 1000);
  }

  // Default hidden until we know the user is eligible.
  hideJoblogLinks();

  fetch('/api/auth/me', { credentials: 'include', headers: { 'Accept': 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (user) {
      if (!user) { hideJoblogLinks(); return; }
      if (user.role === 'ADMIN') { showJoblogLinks(); return; }
      var d = daysSince(user.updatedAt || user.lastLogin || user.createdAt);
      if (d >= 0 && d <= 5) showJoblogLinks();
      else hideJoblogLinks();
    })
    .catch(function () { hideJoblogLinks(); });
})();
