/* The showpieces: the part pop-up, the 3D ring of stock, the typing search box,
   cards that tilt under a mouse, and the photo that drifts behind the hero.
   Everything here is an extra. The search, the planner and the forms work without it. */
(function () {
  'use strict';

  var PH = window.PH = window.PH || {};
  var root = document.documentElement;
  var reduce = PH.reducedMotion();
  var fine = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var esc = PH.esc;

  var ARROW_OUT = 'M204,64V168a12,12,0,0,1-24,0V93L72.49,200.49a12,12,0,0,1-17-17L163,76H88a12,12,0,0,1,0-24H192A12,12,0,0,1,204,64Z';
  var CLOSE = 'M208.49,191.51a12,12,0,0,1-17,17L128,145,64.49,208.49a12,12,0,0,1-17-17L111,128,47.51,64.49a12,12,0,0,1,17-17L128,111l63.51-63.52a12,12,0,0,1,17,17L145,128Z';
  var SHARE = 'M216,112v96a20,20,0,0,1-20,20H60a20,20,0,0,1-20-20V112A20,20,0,0,1,60,92H80a12,12,0,0,1,0,24H64v88H192V116H176a12,12,0,0,1,0-24h20A20,20,0,0,1,216,112ZM96.49,72.49,116,53v83a12,12,0,0,0,24,0V53l19.51,19.52a12,12,0,1,0,17-17l-40-40a12,12,0,0,0-17,0l-40,40a12,12,0,1,0,17,17Z';
  var LEFT = 'M228,128a12,12,0,0,1-12,12H69l51.52,51.51a12,12,0,0,1-17,17l-72-72a12,12,0,0,1,0-17l72-72a12,12,0,0,1,17,17L69,116H216A12,12,0,0,1,228,128Z';
  var RIGHT = 'M224.49,136.49l-72,72a12,12,0,0,1-17-17L187,140H40a12,12,0,0,1,0-24H187L135.51,64.48a12,12,0,0,1,17-17l72,72A12,12,0,0,1,224.49,136.49Z';

  function svg(path, cls) {
    return '<svg class="' + (cls || 'icon') + '" viewBox="0 0 256 256" aria-hidden="true" focusable="false"><path d="' + path + '"/></svg>';
  }

  function priceHTML(item) {
    if (item.price === null) return '<span class="is-ask">' + (item.kind === 'private' ? 'Ask the seller' : 'Ask the shop') + '</span>';
    return (item.from ? '<span class="from">From</span>' : '') + '<span class="cur">AED</span>&nbsp;' + PH.money(item.price);
  }

  /* ---------------------------------------------------------------- toast */
  var toastEl = null;
  var toastTimer = null;
  PH.toast = function (text) {
    if (!toastEl) {
      toastEl = document.createElement('p');
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    void toastEl.offsetWidth;
    toastEl.classList.add('is-on');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toastEl.classList.remove('is-on'); }, 2200);
  };

  /* ---------------------------------------------------------------- the part pop-up */
  var quick = null;       // the <dialog>
  var quickBody = null;
  var shown = null;       // the part the pop-up is showing
  var quickItems = null;  // the loaded catalogue
  var opener = null;
  var pushed = false;
  var lockedY = 0;        // where the page was when the pop-up opened

  function goLabel(item) {
    if (item.kind !== 'private') return 'View at shop';
    if (item.contact === 'whatsapp') return 'WhatsApp seller';
    if (item.contact === 'email') return 'Email seller';
    if (item.contact === 'phone') return 'Call seller';
    return 'Seller’s photos or ad';
  }

  function similar(item) {
    if (!quickItems || !PH.catalogue) return [];
    var title = item.title.toLowerCase();
    var types = PH.catalogue.partTypes(quickItems, 40);
    var q = '';
    for (var t = 0; t < types.length; t++) {
      if (title.indexOf(types[t].q) > -1) { q = types[t].q; break; }
    }
    if (!q) q = title.split(/\s+/).slice(0, 2).join(' ');
    var found = PH.catalogue.search(quickItems, { q: q, stock: true, max: 0, sort: 'best' });
    var out = [];
    for (var i = 0; i < found.length && out.length < 8; i++) {
      if (found[i].key !== item.key && found[i].img) out.push(found[i]);
    }
    return out;
  }

  function miniHTML(item) {
    var pic = PH.photo ? PH.photo(item.img, 160) : null;
    return '<li><a class="mini-card" href="' + esc(item.url || '#') + '" data-key="' + esc(item.key) + '"' + (item.url ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' +
      '<span class="plate' + (pic && item.kind === 'private' ? ' plate-photo' : '') + '">' + (pic ? '<img src="' + esc(pic.src) + '"' + (pic.srcset ? ' srcset="' + esc(pic.srcset) + '"' : '') + ' alt="" width="160" height="160" loading="lazy" decoding="async">' : 'No photo') + '</span>' +
      '<span class="mini-title">' + esc(item.title) + '</span>' +
      '<span class="mini-price row-price">' + priceHTML(item) + '</span></a></li>';
  }

  function fillQuick(item) {
    shown = item;
    var isPrivate = item.kind === 'private';
    var pic = PH.photo ? PH.photo(item.img, 360) : null;
    /* A private seller's own photos: the first one large, the rest as small buttons under it */
    var shots = isPrivate && item.photos && item.photos.length ? item.photos : null;
    var photoHTML;
    if (shots) {
      photoHTML = '<div class="quick-shots"><div class="quick-photo plate plate-photo"><img id="quickShot" src="' + esc(shots[0].url) + '" alt="Photo 1 of ' + shots.length + ' from the seller" width="720" height="720" decoding="async"></div>' +
        (shots.length > 1 ? '<ul class="quick-thumbs" role="list">' + shots.map(function (shot, i) {
          return '<li><button class="quick-thumb" type="button" data-shot="' + i + '"' + (i === 0 ? ' aria-current="true"' : '') + ' aria-label="Show photo ' + (i + 1) + ' of ' + shots.length + '"><img src="' + esc(shot.thumb) + '" alt="" width="96" height="96" decoding="async"></button></li>';
        }).join('') + '</ul>' : '') + '</div>';
    } else {
      photoHTML = '<div class="quick-photo plate">' + (pic ? '<img src="' + esc(pic.src) + '"' + (pic.srcset ? ' srcset="' + esc(pic.srcset) + '"' : '') + ' alt="" width="360" height="360" decoding="async">' : 'No photo') + '</div>';
    }
    var newTab = !(isPrivate && (item.contact === 'email' || item.contact === 'phone'));
    var facts = [];
    if (item.condition) facts.push('<span class="chip">' + esc(item.condition) + '</span>');
    if (!isPrivate) facts.push('<span class="chip ' + (item.available ? 'chip-live' : 'chip-out') + '">' + (item.available ? 'In stock' : 'Sold out') + '</span>');
    else facts.push('<span class="chip chip-amber">Private seller</span>');
    var more = similar(item);
    quickBody.innerHTML =
      photoHTML +
      '<div class="quick-info">' +
        '<p class="quick-facts">' + facts.join('') + '</p>' +
        '<h2 class="quick-title" id="quickTitle" tabindex="-1">' + esc(item.title) + '</h2>' +
        '<p class="quick-seller">' + esc(item.seller) + '</p>' +
        (item.note ? '<p class="quick-note-text">' + esc(item.note) + '</p>' : '') +
        '<p class="quick-price row-price">' + priceHTML(item) + '</p>' +
        '<div class="quick-actions">' +
          (item.url ? '<a class="pill pill-red pill-lg quick-go" href="' + esc(item.out || item.url) + '"' + (newTab ? ' target="_blank" rel="' + (isPrivate ? 'noopener noreferrer' : 'noopener') + '"' : '') + (PH.outAttrs ? PH.outAttrs(item) : '') + '>' + goLabel(item) +
            (newTab ? '<span class="sr-only"> (opens in a new tab)</span>' : '') + '<span class="pill-ic">' + svg(ARROW_OUT, 'i') + '</span></a>' : '') +
          (item.page || (item.url && !isPrivate) ? '<button class="quick-share" type="button" data-share="' + esc(item.page ? location.origin + item.page : item.url) + '" aria-label="Share this part">' + svg(SHARE) + '</button>' : '') +
        '</div>' +
        '<p class="quick-small">' + (isPrivate ? 'You deal with the seller directly. PartHunter takes no cut.' : 'You buy from ' + esc(item.seller) + ' on their own store. PartHunter takes no cut.') + '</p>' +
        (item.page ? '<p class="quick-page"><a href="' + esc(item.page) + '">Open this part\u2019s own page</a></p>' : '') +
      '</div>' +
      (more.length ? '<div class="quick-more"><h3 class="quick-more-title">More like this</h3><ul class="quick-rail">' + more.map(miniHTML).join('') + '</ul></div>' : '');
    quick.scrollTop = 0;
    var scroller = quick.querySelector('.quick-scroll');
    if (scroller) scroller.scrollTop = 0;
  }

  function buildQuick() {
    quick = document.createElement('dialog');
    quick.className = 'quick';
    quick.id = 'quick';
    quick.setAttribute('aria-labelledby', 'quickTitle');
    quick.innerHTML = '<div class="quick-card"><div class="quick-grab" aria-hidden="true"><span></span></div>' +
      '<button class="quick-close" type="button" aria-label="Close">' + svg(CLOSE) + '</button>' +
      '<div class="quick-scroll"><div class="quick-body"></div></div></div>';
    document.body.appendChild(quick);
    quickBody = quick.querySelector('.quick-body');
    var card = quick.querySelector('.quick-card');

    quick.addEventListener('click', function (event) {
      if (event.target === quick || event.target.closest('.quick-close')) { closeQuick(); return; }
      var thumb = event.target.closest('[data-shot]');
      if (thumb && shown && shown.photos) {
        var at = Number(thumb.getAttribute('data-shot'));
        var big = document.getElementById('quickShot');
        if (big && shown.photos[at]) {
          big.classList.remove('is-loaded');
          big.src = shown.photos[at].url;
          big.alt = 'Photo ' + (at + 1) + ' of ' + shown.photos.length + ' from the seller';
          Array.prototype.forEach.call(quick.querySelectorAll('[data-shot]'), function (b) {
            if (b === thumb) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
          });
        }
        return;
      }
      var share = event.target.closest('[data-share]');
      if (share) {
        var url = share.getAttribute('data-share');
        var name = (quick.querySelector('.quick-title') || {}).textContent || 'PartHunter';
        if (navigator.share) navigator.share({ title: name, url: url }).catch(function () { /* closed without sharing */ });
        else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { PH.toast('Link copied'); }, function () { PH.toast('Could not copy the link'); });
      }
    });
    quick.addEventListener('cancel', function (event) { event.preventDefault(); closeQuick(); });

    /* Drag the sheet down to put it away */
    var startY = null, dy = 0;
    var grab = quick.querySelector('.quick-grab');
    grab.addEventListener('touchstart', function (event) { startY = event.touches[0].clientY; dy = 0; card.classList.add('is-dragging'); }, { passive: true });
    grab.addEventListener('touchmove', function (event) {
      if (startY === null) return;
      dy = Math.max(0, event.touches[0].clientY - startY);
      card.style.transform = 'translateY(' + dy + 'px)';
    }, { passive: true });
    grab.addEventListener('touchend', function () {
      card.classList.remove('is-dragging');
      card.style.transform = '';
      if (dy > 90) closeQuick();
      startY = null;
    });
  }

  function openQuick(item, from) {
    if (!quick) buildQuick();
    if (!quick.showModal) return false;
    fillQuick(item);
    if (!quick.open) {
      opener = from || document.activeElement;
      lockedY = window.scrollY || 0;
      quick.classList.remove('is-closing');
      quick.showModal();
      root.classList.add('is-sheet-open');
      try { history.pushState({ phQuick: true }, ''); pushed = true; } catch (e) { pushed = false; }
    }
    var heading = quick.querySelector('.quick-title');
    if (heading) heading.focus({ preventScroll: true });
    return true;
  }

  function closeQuick(fromHistory) {
    if (!quick || !quick.open || quick.classList.contains('is-closing')) return;
    var finish = function () {
      quick.classList.remove('is-closing');
      quick.close();
      root.classList.remove('is-sheet-open');
      if (opener && opener.focus && document.contains(opener)) opener.focus({ preventScroll: true });
      /* The page behind must be exactly where it was left */
      if (Math.abs((window.scrollY || 0) - lockedY) > 2) window.scrollTo(0, lockedY);
      opener = null;
    };
    if (pushed && !fromHistory) { pushed = false; try { history.back(); } catch (e) { /* stays */ } }
    pushed = false;
    if (reduce) { finish(); return; }
    quick.classList.add('is-closing');
    window.setTimeout(finish, 280);
  }

  /* The phone's back button puts the pop-up away. This runs before the search page's own
     history handler, so the list behind it is left exactly as it was. */
  window.addEventListener('popstate', function (event) {
    if (quick && quick.open) { closeQuick(true); event.stopImmediatePropagation(); return; }
    if (event.state && event.state.phQuick) event.stopImmediatePropagation();
  });

  function keyItem(key) {
    if (!quickItems) return null;
    for (var i = 0; i < quickItems.length; i++) if (quickItems[i].key === key) return quickItems[i];
    return null;
  }

  /* A plain tap on a part opens the pop-up. A new-tab click, or anything before the stock has loaded, follows the link as usual. */
  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var link = event.target.closest ? event.target.closest('a.row-link, a.mini-card, a.orbit-link') : null;
    if (!link) return;
    var holder = link.closest('[data-key]');
    var item = holder ? keyItem(holder.getAttribute('data-key')) : null;
    if (!item) return;
    if (openQuick(item, link)) event.preventDefault();
  });

  /* ---------------------------------------------------------------- the 3D ring */
  function pickForRing(items, wanted) {
    var good = items.filter(function (it) { return it.kind === 'shop' && it.available && it.img && it.price !== null && it.url; });
    var types = PH.catalogue.partTypes(items, 12);
    var buckets = types.map(function (t) {
      return good.filter(function (it) { return it.title.toLowerCase().indexOf(t.q) > -1; });
    });
    var out = [], seen = Object.create(null), round = 0;
    while (out.length < wanted && round < 12) {
      for (var b = 0; b < buckets.length && out.length < wanted; b++) {
        var it = buckets[b][round];
        if (it && !seen[it.key]) { seen[it.key] = 1; out.push(it); }
      }
      round++;
    }
    for (var g = 0; g < good.length && out.length < wanted; g++) if (!seen[good[g].key]) { seen[good[g].key] = 1; out.push(good[g]); }
    return out;
  }

  function startRing(items) {
    var section = document.getElementById('orbit');
    var ring = document.getElementById('orbitRing');
    if (!section || !ring) return;
    var picks = pickForRing(items, 10);
    /* Too little stock to fill a ring: the section steps aside */
    if (picks.length < 6) { section.hidden = true; return; }
    var n = picks.length;
    var step = 360 / n;

    ring.innerHTML = picks.map(function (item) {
      var pic = PH.photo(item.img, 220);
      return '<li class="orbit-card" data-key="' + esc(item.key) + '"><a class="orbit-link" href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer">' +
        '<span class="plate"><img src="' + esc(pic.src) + '"' + (pic.srcset ? ' srcset="' + esc(pic.srcset) + '"' : '') + ' alt="" width="220" height="220" decoding="async" draggable="false"></span>' +
        '<span class="orbit-title">' + esc(item.title) + '</span>' +
        '<span class="orbit-price row-price">' + priceHTML(item) + '</span></a></li>';
    }).join('');

    var cards = ring.children;
    var angle = 0, vel = 0, target = null, dragging = false, visible = true, hovering = false;
    var radius = 0;

    function layout() {
      var w = cards[0].offsetWidth;
      radius = Math.round((w / 2) / Math.tan(Math.PI / n) + (w > 190 ? 130 : 26));
      ring.style.setProperty('--radius', radius + 'px');
      for (var i = 0; i < n; i++) cards[i].style.transform = 'rotateY(' + (i * step) + 'deg) translateZ(' + radius + 'px)';
    }

    function paint() {
      ring.style.transform = 'translateZ(' + (-radius) + 'px) rotateY(' + angle.toFixed(2) + 'deg)';
      for (var i = 0; i < n; i++) {
        var a = (i * step + angle) * Math.PI / 180;
        var depth = (Math.cos(a) + 1) / 2;
        cards[i].style.setProperty('--depth', depth.toFixed(3));
        cards[i].classList.toggle('is-back', depth < 0.7);
      }
    }

    var last = 0;
    function frame(now) {
      var dt = Math.min(48, now - (last || now));
      last = now;
      if (target !== null) {
        angle += (target - angle) * Math.min(1, dt * 0.009);
        if (Math.abs(target - angle) < 0.05) { angle = target; target = null; }
      } else if (!dragging) {
        if (Math.abs(vel) > 0.002) { angle += vel * dt; vel *= Math.pow(0.94, dt / 16); }
        else if (!reduce && !hovering && !root.classList.contains('is-sheet-open')) angle -= dt * 0.007;
      }
      paint();
      if (visible) requestAnimationFrame(frame);
    }

    /* Swipe or drag to spin */
    var downX = 0, lastX = 0, lastT = 0, moved = false;
    var stage = ring.parentNode;
    stage.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      dragging = true; moved = false; target = null; vel = 0;
      downX = lastX = event.clientX; lastT = event.timeStamp;
    });
    window.addEventListener('pointermove', function (event) {
      if (!dragging) return;
      var dx = event.clientX - lastX;
      if (!moved && Math.abs(event.clientX - downX) > 6) { moved = true; stage.classList.add('is-dragging'); }
      if (!moved) return;
      var dt = Math.max(1, event.timeStamp - lastT);
      angle += dx * 0.32;
      vel = (dx * 0.32) / dt;
      lastX = event.clientX; lastT = event.timeStamp;
    });
    var release = function () {
      if (!dragging) return;
      dragging = false;
      stage.classList.remove('is-dragging');
      if (reduce) vel = 0;
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    /* A drag is not a tap */
    stage.addEventListener('click', function (event) {
      if (moved) { event.preventDefault(); event.stopPropagation(); moved = false; }
    }, true);
    stage.addEventListener('mouseenter', function () { hovering = true; });
    stage.addEventListener('mouseleave', function () { hovering = false; });

    /* Arrow buttons, and the keyboard: the card that takes focus comes to the front */
    var nearest = function () { return Math.round(angle / step) * step; };
    section.addEventListener('click', function (event) {
      var btn = event.target.closest('[data-spin]');
      if (!btn) return;
      vel = 0;
      target = (target === null ? nearest() : target) + (btn.getAttribute('data-spin') === 'next' ? -step : step);
    });
    ring.addEventListener('focusin', function (event) {
      var card = event.target.closest('.orbit-card');
      if (!card) return;
      var index = Array.prototype.indexOf.call(cards, card);
      var want = -index * step;
      var turns = Math.round((angle - want) / 360);
      vel = 0;
      target = want + turns * 360;
    });

    layout();
    paint();
    window.addEventListener('resize', function () { layout(); paint(); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        var was = visible;
        visible = entries[0].isIntersecting;
        if (visible && !was) { last = 0; requestAnimationFrame(frame); }
      }, { rootMargin: '120px' }).observe(section);
    }
    requestAnimationFrame(frame);
  }

  /* ---------------------------------------------------------------- stock for the pop-up and the ring */
  if (PH.catalogue && root.hasAttribute('data-live')) {
    PH.catalogue.load().then(function (data) {
      quickItems = data.items;
      startRing(data.items);
    }, function () { /* the search page reports a failed load itself */ });
  }

  /* ---------------------------------------------------------------- the search box types example hunts */
  var typer = document.getElementById('typer');
  var field = document.getElementById('q');
  if (typer && field && !reduce) {
    var HUNTS = ['coilovers m3', 'carbon mirror caps', 'downpipe b58', 'front lip f30', 'supra spoiler'];
    var box = typer.parentNode;
    var word = 0, at = 0, dir = 1, timer = null;
    var hero = field.closest('.hero');
    var idle = function () { return !field.value && document.activeElement !== field && !(hero && hero.classList.contains('is-resting')); };
    var tick = function () {
      if (!idle()) { box.classList.remove('is-typing'); typer.textContent = ''; timer = null; return; }
      box.classList.add('is-typing');
      var text = HUNTS[word];
      at += dir;
      typer.textContent = text.slice(0, at);
      var wait = dir > 0 ? 75 : 32;
      if (dir > 0 && at >= text.length) { dir = -1; wait = 1500; }
      else if (dir < 0 && at <= 0) { dir = 1; word = (word + 1) % HUNTS.length; wait = 420; }
      timer = window.setTimeout(tick, wait);
    };
    var wake = function () { if (!timer && idle()) { at = 0; dir = 1; timer = window.setTimeout(tick, 900); } };
    field.addEventListener('focus', function () { box.classList.remove('is-typing'); typer.textContent = ''; });
    field.addEventListener('blur', wake);
    field.addEventListener('input', wake);
    window.setTimeout(wake, 1400);
    window.addEventListener('scroll', function () { if (!timer) wake(); }, { passive: true });
  }

  /* ---------------------------------------------------------------- cards tilt under a mouse */
  if (fine && !reduce) {
    var tilted = null;
    var settle = function () {
      if (!tilted) return;
      tilted.style.removeProperty('--rx'); tilted.style.removeProperty('--ry');
      tilted.classList.remove('is-tilting');
      tilted = null;
    };
    document.addEventListener('pointermove', function (event) {
      var card = event.target.closest ? event.target.closest('.row:not(.is-ghost), .tilt') : null;
      if (card !== tilted) settle();
      if (!card) return;
      tilted = card;
      var r = card.getBoundingClientRect();
      var x = (event.clientX - r.left) / r.width, y = (event.clientY - r.top) / r.height;
      card.classList.add('is-tilting');
      card.style.setProperty('--rx', ((0.5 - y) * 7).toFixed(2) + 'deg');
      card.style.setProperty('--ry', ((x - 0.5) * 9).toFixed(2) + 'deg');
      card.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
      card.style.setProperty('--my', (y * 100).toFixed(1) + '%');
    }, { passive: true });
    document.addEventListener('pointerleave', settle);
  }

  /* ---------------------------------------------------------------- animations rest while their section is off screen */
  var stages = document.querySelectorAll('.hero, .marquee, .closer, .page-hero');
  if (stages.length && 'IntersectionObserver' in window) {
    var rest = new IntersectionObserver(function (entries) {
      for (var e = 0; e < entries.length; e++) entries[e].target.classList.toggle('is-resting', !entries[e].isIntersecting);
    }, { rootMargin: '80px' });
    for (var st = 0; st < stages.length; st++) rest.observe(stages[st]);
  }

  /* ---------------------------------------------------------------- scroll: the header tightens, the hero photo drifts */
  var header = document.querySelector('.site-header');
  var drift = document.querySelector('[data-drift]');
  var queued = false;
  var onScroll = function () {
    queued = false;
    var y = window.scrollY || 0;
    if (header) header.classList.toggle('is-scrolled', y > 24);
    if (drift && !reduce && y < 1400) drift.style.transform = 'translate3d(0,' + (y * 0.22).toFixed(1) + 'px,0)';
  };
  window.addEventListener('scroll', function () { if (!queued) { queued = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();
})();
