/* Runs before the first paint. Marks the first page
   of a visit, forwards links from the old single-page site, and on pages
   that show shop stock asks for it straight away. */
(function () {
  var root = document.documentElement;
  root.classList.add('js');

  try {
    if (!sessionStorage.getItem('ph-seen')) {
      root.classList.add('intro');
      sessionStorage.setItem('ph-seen', '1');
    }
  } catch (e) { /* no storage: skip the opening animation */ }

  /* When the browser cross-fades between pages, that is the arrival. Do not stack a second one on top. */
  window.addEventListener('pagereveal', function (event) {
    if (event.viewTransition) root.classList.remove('intro');
  });

  if (location.pathname === '/' && location.hash) {
    var moved = { '#buildai': '/buildai', '#shopfaq': '/shops' };
    if (moved[location.hash]) { location.replace(moved[location.hash]); return; }
  }

  /* Shop stock is requested here, while the stylesheet is still on its way,
     so the parts are ready sooner. The catalogue script picks these up. */
  if (root.hasAttribute('data-live') && window.fetch) {
    var early = { '/api/shops': fetch('/api/shops'), '/api/listings': fetch('/api/listings') };
    for (var key in early) early[key].catch(function () { /* the catalogue script reports failures */ });
    window.PHearly = early;
  }
})();
