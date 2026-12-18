/* Load the brand font only after the page is interactive. A remote stylesheet
   in <head> blocks inline scripts and the window "load" event on slow or
   restricted networks, which made forms look unresponsive. */
(function () {
  'use strict';

  var FONT_HREF = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap';

  function loadBrandFont() {
    if (document.getElementById('pb-brand-font')) return;
    var link = document.createElement('link');
    link.id = 'pb-brand-font';
    link.rel = 'stylesheet';
    link.href = FONT_HREF;
    document.head.appendChild(link);
  }

  if (document.readyState === 'complete') loadBrandFont();
  else window.addEventListener('load', loadBrandFont, { once: true });
})();
