/* Shared by every page: small helpers, the menu, section reveals and the busy state. */
(function () {
  'use strict';

  var root = document.documentElement;
  var PH = window.PH = window.PH || {};

  PH.reducedMotion = function () {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  };

  var ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  PH.esc = function (value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return ESCAPES[c]; });
  };

  /* Shop feeds and AI answers sometimes use long dashes. The site uses plain hyphens. */
  PH.clean = function (value, keepLines) {
    var text = String(value == null ? '' : value)
      .replace(/(\d)\s*[\u2012-\u2015]\s*(\d)/g, '$1-$2')
      .replace(/[ \t]*[\u2012-\u2015][ \t]*/g, ' - ');
    if (keepLines) {
      return text.split(/\r?\n/).map(function (line) { return line.replace(/[ \t]+/g, ' ').trim(); }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    }
    return text.replace(/\s+/g, ' ').trim();
  };

  var numberFormat = new Intl.NumberFormat('en-AE', { maximumFractionDigits: 0 });
  PH.num = function (n) { return numberFormat.format(n); };
  /* A price: whole numbers as they are, anything with fils to two decimals. Never rounded. */
  var filsFormat = new Intl.NumberFormat('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  PH.money = function (n) { return Math.round(n * 100) % 100 === 0 ? numberFormat.format(n) : filsFormat.format(n); };

  PH.plural = function (n, one, many) { return n === 1 ? one : many; };

  /* The time of day of a moment, on the visitor's own clock: "14:05". Empty when the moment is not known. */
  PH.clock = function (iso) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    var h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  };

  /* Icons are Phosphor, bold weight. */
  var ICONS = {
    out: 'M204,64V168a12,12,0,0,1-24,0V93L72.49,200.49a12,12,0,0,1-17-17L163,76H88a12,12,0,0,1,0-24H192A12,12,0,0,1,204,64Z',
    warn: 'M128,20A108,108,0,1,0,236,128,108.12,108.12,0,0,0,128,20Zm0,192a84,84,0,1,1,84-84A84.09,84.09,0,0,1,128,212Zm-12-80V80a12,12,0,0,1,24,0v52a12,12,0,0,1-24,0Zm28,40a16,16,0,1,1-16-16A16,16,0,0,1,144,172Z',
    copy: 'M216,28H88A12,12,0,0,0,76,40V76H40A12,12,0,0,0,28,88V216a12,12,0,0,0,12,12H168a12,12,0,0,0,12-12V180h36a12,12,0,0,0,12-12V40A12,12,0,0,0,216,28ZM156,204H52V100H156Zm48-48H180V88a12,12,0,0,0-12-12H100V52H204Z',
    check: 'M232.49,80.49l-128,128a12,12,0,0,1-17,0l-56-56a12,12,0,1,1,17-17L96,183,215.51,63.51a12,12,0,0,1,17,17Z'
  };
  PH.icon = function (name, extraClass) {
    return '<svg class="icon' + (extraClass ? ' ' + extraClass : '') + '" viewBox="0 0 256 256" aria-hidden="true" focusable="false"><path d="' + ICONS[name] + '"/></svg>';
  };

  PH.markSVG = '<svg class="mark" viewBox="-100 -100 200 200" aria-hidden="true" focusable="false"><circle class="mark-ring" r="78"/><circle class="mark-dash" r="46"/><path class="mark-ticks" d="M-78 0H-26M26 0H78M0-78V-26M0 26V78"/><circle class="mark-dot" r="11"/></svg>';

  /* Busy state: while anything is loading, the crosshair in the header turns. */
  var busyCount = 0;
  PH.busy = function (on) {
    busyCount = Math.max(0, busyCount + (on ? 1 : -1));
    if (busyCount > 0) root.setAttribute('data-busy', '');
    else root.removeAttribute('data-busy');
  };

  /* Arrival: the crosshair snaps once. */
  PH.lock = function () {
    var mark = document.querySelector('.site-header .mark');
    if (!mark || PH.reducedMotion()) return;
    mark.classList.remove('is-locked');
    void mark.getBoundingClientRect();
    mark.classList.add('is-locked');
  };

  /* Restart a CSS entrance on an element. */
  PH.enter = function (el, className) {
    if (!el || PH.reducedMotion()) return;
    var name = className || 'is-entering';
    el.classList.remove(name);
    void el.offsetWidth;
    el.classList.add(name);
    el.addEventListener('animationend', function done(event) {
      if (event.target !== el) return;
      el.classList.remove(name);
      el.removeEventListener('animationend', done);
    });
  };

  /* Count a number up or down to its new value. */
  PH.tick = function (el, from, to, format, duration) {
    var show = format || PH.num;
    if (!el) return;
    if (PH.reducedMotion() || from === to || !isFinite(from) || !isFinite(to)) { el.textContent = show(to); return; }
    var start = null;
    var length = duration || 420;
    function frame(now) {
      if (start === null) start = now;
      var t = Math.min(1, (now - start) / length);
      var eased = 1 - Math.pow(1 - t, 3);
      el.textContent = show(Math.round(from + (to - from) * eased));
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  };

  /* Product photos fade in once loaded. A photo that fails is replaced by plain words. */
  document.addEventListener('load', function (event) {
    var el = event.target;
    if (el && el.tagName === 'IMG' && el.closest('.plate')) el.classList.add('is-loaded');
  }, true);
  document.addEventListener('error', function (event) {
    var el = event.target;
    if (el && el.tagName === 'IMG' && el.closest('.plate')) {
      var plate = el.closest('.plate');
      plate.textContent = 'No photo';
    }
  }, true);

  /* A photo that is already in the page when this script starts (a part's own page, a category
     page) may have finished loading before the listeners above existed, so its load was never
     heard and it would stay hidden. Those are shown now. One that already failed gets the words. */
  function showLoaded(root) {
    var imgs = (root || document).querySelectorAll('.plate img:not(.is-loaded)');
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (!img.complete) continue;                       /* still loading: the listener will hear it */
      if (img.naturalWidth > 0) img.classList.add('is-loaded');
      else if (img.getAttribute('loading') !== 'lazy' && img.closest('.plate')) img.closest('.plate').textContent = 'No photo';
    }
  }
  showLoaded();
  window.addEventListener('load', function () { showLoaded(); });
  window.addEventListener('pageshow', function () { showLoaded(); });   /* coming back with the Back button */

  /* Menu (phones): a panel of the header band that drops over the page. */
  var menuBtn = document.getElementById('menuBtn');
  var nav = document.getElementById('siteNav');
  if (menuBtn && nav) {
    var label = menuBtn.querySelector('.menu-label');
    var headerEl = document.querySelector('.site-header');
    var openedAt = 0;
    var isOpen = function () { return menuBtn.getAttribute('aria-expanded') === 'true'; };
    var setMenu = function (open) {
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      nav.classList.toggle('is-open', open);
      if (headerEl) headerEl.classList.toggle('is-menu-open', open);
      if (label) label.textContent = open ? 'Close' : 'Menu';
      if (open) openedAt = window.scrollY || 0;
    };
    menuBtn.addEventListener('click', function () {
      setMenu(menuBtn.getAttribute('aria-expanded') !== 'true');
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && menuBtn.getAttribute('aria-expanded') === 'true') {
        setMenu(false);
        menuBtn.focus();
      }
    });
    /* The open menu lies over the page: a tap anywhere outside the band closes it. */
    document.addEventListener('click', function (event) {
      if (!isOpen()) return;
      if (event.target.closest && event.target.closest('.header-row')) return;
      setMenu(false);
    });
    /* Tabbing past the last link closes it, so the keyboard never lands on something the menu covers. */
    if (headerEl) {
      headerEl.addEventListener('focusout', function (event) {
        if (isOpen() && event.relatedTarget && !headerEl.contains(event.relatedTarget)) setMenu(false);
      });
    }
    /* The menu belongs to the top of the page: scrolling away from it closes it. */
    window.addEventListener('scroll', function () {
      if (isOpen() && Math.abs((window.scrollY || 0) - openedAt) > 24) setMenu(false);
    }, { passive: true });
  }

  /* The hint inside the search box is sized to the screen, so it is never cut off. */
  var searchInput = document.querySelector('.search-input');
  if (searchInput) {
    var HINTS = [[480, 'Part, brand or chassis code\u2026'], [360, 'Part or chassis code\u2026'], [0, 'Search parts\u2026']];
    var fitHint = function () {
      var width = window.innerWidth || 0;
      for (var h = 0; h < HINTS.length; h++) {
        if (width >= HINTS[h][0]) {
          if (searchInput.getAttribute('placeholder') !== HINTS[h][1]) searchInput.setAttribute('placeholder', HINTS[h][1]);
          break;
        }
      }
    };
    fitHint();
    window.addEventListener('resize', fitHint);
  }

  /* Sections further down the page come into view as they are reached, once each. */
  var reveals = document.querySelectorAll('[data-reveal]');
  if (reveals.length) {
    if ('IntersectionObserver' in window && !PH.reducedMotion()) {
      var watcher = new IntersectionObserver(function (entries) {
        for (var e = 0; e < entries.length; e++) {
          if (!entries[e].isIntersecting) continue;
          entries[e].target.classList.add('is-in');
          watcher.unobserve(entries[e].target);
        }
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
      for (var r = 0; r < reveals.length; r++) watcher.observe(reveals[r]);
    } else {
      for (var r2 = 0; r2 < reveals.length; r2++) reveals[r2].classList.add('is-in');
    }
  }

  /* A link that points at a field puts the cursor in it. */
  document.addEventListener('click', function (event) {
    var link = event.target.closest ? event.target.closest('[data-focus]') : null;
    var field = link ? document.getElementById(link.getAttribute('data-focus')) : null;
    if (!field) return;
    event.preventDefault();
    field.scrollIntoView({ block: 'center', behavior: PH.reducedMotion() ? 'auto' : 'smooth' });
    field.focus({ preventScroll: true });
  });

  var years = document.querySelectorAll('[data-year]');
  for (var i = 0; i < years.length; i++) years[i].textContent = String(new Date().getFullYear());

  /* The opening animation is for the first page of a visit only. */
  window.setTimeout(function () { root.classList.remove('intro'); }, 1800);
  /* ---------- counting taps that leave for a shop or a seller ----------
     A link marked data-out sends one small note to /api/click as it is followed: who it goes to and
     which part. Nothing about the person is sent. A tap that only opens the pop-up is not followed,
     so it is not counted. */
  function countOut(event) {
    if (event.defaultPrevented) return;
    var link = event.target && event.target.closest ? event.target.closest('a[data-out]') : null;
    if (!link) return;
    var note = JSON.stringify({
      k: link.getAttribute('data-out'),
      s: link.getAttribute('data-out-seller') || '',
      p: link.getAttribute('data-out-page') || ''
    });
    try {
      if (navigator.sendBeacon) navigator.sendBeacon('/api/click', new Blob([note], { type: 'application/json' }));
      else fetch('/api/click', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: note, keepalive: true }).catch(function () { /* not counted */ });
    } catch (e) { /* not counted */ }
  }
  /* On the window, so it runs after every other click handler has had its say */
  window.addEventListener('click', countOut);
  window.addEventListener('auxclick', function (event) { if (event.button === 1) countOut(event); });
})();
