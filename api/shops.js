/* For shops: shows three real results so a shop owner sees how stock appears,
   and draws the joining rules between the steps once they scroll into view. */
(function () {
  'use strict';

  var PH = window.PH;
  var sample = document.getElementById('sample');
  var listEl = document.getElementById('sampleList');
  var caption = document.getElementById('sampleCaption');

  if (PH && PH.catalogue && sample && listEl && caption) {
    PH.catalogue.load().then(function (data) {
      var picks = data.items.filter(function (item) {
        return item.kind === 'shop' && item.available && item.img && item.price !== null;
      }).slice(0, 3);
      if (!picks.length) { sample.hidden = true; return; }
      listEl.innerHTML = picks.map(function (item) { return PH.rowHTML(item, { eager: true }); }).join('');
      listEl.setAttribute('aria-busy', 'false');
      var sellers = [];
      picks.forEach(function (item) { if (sellers.indexOf(item.seller) < 0) sellers.push(item.seller); });
      var at = PH.clock(data.readAt);
      caption.textContent = picks.length + ' ' + PH.plural(picks.length, 'part', 'parts') + ' as they show in search, read from ' +
        (sellers.length === 1 ? sellers[0] + '’s store' : 'partner stores') + (at ? ' at\u00A0' + at : '') + '.';
      if (!PH.reducedMotion()) {
        for (var i = 0; i < listEl.children.length; i++) {
          listEl.children[i].style.setProperty('--i', String(i));
          listEl.children[i].classList.add('is-entering');
        }
      }
      PH.lock();
    }, function () {
      sample.hidden = true;
    });
  }

  var steps = document.getElementById('steps');
  if (steps) {
    if ('IntersectionObserver' in window) {
      var seen = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            steps.classList.add('is-seen');
            seen.disconnect();
            break;
          }
        }
      }, { threshold: 0.3 });
      seen.observe(steps);
    } else {
      steps.classList.add('is-seen');
    }
  }
})();
