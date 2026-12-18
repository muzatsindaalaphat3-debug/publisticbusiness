(function () {
  if (window.location.pathname.indexOf('/joblog') === 0) return;

  var SECONDS_KEY = 'pb_joblog_ad_seconds';
  var DISMISS_KEY = 'pb_joblog_ad_dismissed_at';
  var LIMIT_SECONDS = 300;
  var DAY_MS = 24 * 60 * 60 * 1000;

  function read(key) {
    try { return window.localStorage.getItem(key); } catch (error) { return null; }
  }

  function write(key, value) {
    try { window.localStorage.setItem(key, value); } catch (error) { /* storage unavailable */ }
  }

  function dismissedRecently() {
    var at = Number(read(DISMISS_KEY) || 0);
    return Boolean(at) && Date.now() - at < DAY_MS;
  }

  function addStyles() {
    if (document.getElementById('pb-joblog-ad-styles')) return;
    var style = document.createElement('style');
    style.id = 'pb-joblog-ad-styles';
    style.textContent = [
      '#pb-joblog-ad{position:fixed;right:20px;bottom:20px;z-index:9999;max-width:360px;padding:16px 42px 16px 18px;border-radius:16px;background:linear-gradient(135deg,#4f46e5,#0891b2);color:#fff;box-shadow:0 18px 45px rgba(15,23,42,.35);font-family:inherit;line-height:1.45}',
      '#pb-joblog-ad strong{display:block;font-size:15px;margin-bottom:4px}',
      '#pb-joblog-ad span{display:block;font-size:13px;opacity:.92}',
      '#pb-joblog-ad a{display:inline-block;margin-top:10px;padding:7px 14px;border-radius:9px;background:#fff;color:#4338ca;font-weight:700;font-size:13px;text-decoration:none}',
      '#pb-joblog-ad button{position:absolute;top:6px;right:8px;border:0;background:transparent;color:#fff;font-size:20px;line-height:1;cursor:pointer;opacity:.8}',
      '@media(max-width:600px){#pb-joblog-ad{left:12px;right:12px;bottom:12px;max-width:none}}'
    ].join('');
    document.head.appendChild(style);
  }

  function dismiss() {
    write(DISMISS_KEY, String(Date.now()));
    write(SECONDS_KEY, '0');
    var banner = document.getElementById('pb-joblog-ad');
    if (banner) banner.remove();
  }

  function show() {
    if (window.__pbJoblogHiddenByActivity) return;
    if (document.getElementById('pb-joblog-ad') || dismissedRecently()) return;
    addStyles();

    var banner = document.createElement('aside');
    banner.id = 'pb-joblog-ad';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', 'JobLog advertisement');

    var title = document.createElement('strong');
    title.textContent = 'JobLog by Publistic';

    var text = document.createElement('span');
    text.textContent = 'Hiring or looking for work? Use JobLog with its own verified accounts (separate from Publistic).';

    var link = document.createElement('a');
    link.href = '/joblog';
    link.textContent = 'Open JobLog';

    var close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss');
    close.textContent = 'x';
    close.addEventListener('click', dismiss);

    banner.appendChild(close);
    banner.appendChild(title);
    banner.appendChild(text);
    banner.appendChild(link);
    document.body.appendChild(banner);
  }

  function tick() {
    if (document.hidden || document.getElementById('pb-joblog-ad') || dismissedRecently()) return;
    var seconds = Number(read(SECONDS_KEY) || 0) + 1;
    write(SECONDS_KEY, String(seconds));
    if (seconds >= LIMIT_SECONDS) show();
  }

  window.setInterval(tick, 1000);
})();
