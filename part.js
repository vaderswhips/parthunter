/* PartHunter: a part's own page. Sharing, and swapping between a private seller's photos. */
(function () {
  'use strict';

  document.addEventListener('click', function (event) {
    var share = event.target.closest('[data-share]');
    if (share) {
      var url = share.getAttribute('data-share');
      var heading = document.querySelector('.part-title');
      var name = heading ? heading.textContent : 'PartHunter';
      if (navigator.share) navigator.share({ title: name, url: url }).catch(function () { /* closed without sharing */ });
      else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { PH.toast('Link copied'); }, function () { PH.toast('Could not copy the link'); });
      return;
    }
    var thumb = event.target.closest('[data-shot]');
    var big = document.getElementById('partShot');
    if (thumb && big) {
      var all = document.querySelectorAll('[data-shot]');
      var at = Array.prototype.indexOf.call(all, thumb);
      big.classList.remove('is-loaded');
      big.src = thumb.getAttribute('data-shot');
      big.alt = 'Photo ' + (at + 1) + ' of ' + all.length + ' from the seller';
      Array.prototype.forEach.call(all, function (b) {
        if (b === thumb) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      });
    }
  });
})();
