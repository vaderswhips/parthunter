/* Home page: the search box, the filters and the results list. */
(function () {
  'use strict';

  var PH = window.PH;
  var form = document.getElementById('searchForm');
  var list = document.getElementById('resultList');
  if (!PH || !form || !list) return;

  var PAGE = 24;
  var EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

  var input = document.getElementById('q');
  var title = document.getElementById('resultsTitle');
  var status = document.getElementById('resultsStatus');
  var stateBox = document.getElementById('resultState');
  var stockLine = document.getElementById('stockLine');
  var terms = document.getElementById('quickTerms');
  var fStock = document.getElementById('fStock');
  var fMax = document.getElementById('fMax');
  var fSort = document.getElementById('fSort');
  var more = document.getElementById('more');
  var moreBtn = document.getElementById('moreBtn');
  var moreCount = document.getElementById('moreCount');
  var legend = document.getElementById('legend');
  var body = list.parentNode;

  var catalogue = null;
  var results = [];
  var shown = PAGE;
  var lastCount = null;
  var state = { q: '', stock: false, max: null, sort: 'best' };
  var retrying = false;

  /* ---------- the page address holds the search, so it can be shared ---------- */

  function readURL() {
    var p = new URLSearchParams(location.search);
    state.q = (p.get('q') || '').trim().slice(0, 120);
    state.stock = p.get('stock') === '1';
    var max = parseInt(String(p.get('max') || '').replace(/[^\d]/g, ''), 10);
    state.max = max > 0 ? max : null;
    var sort = p.get('sort');
    state.sort = sort === 'low' || sort === 'high' ? sort : 'best';
  }

  /* The address this history entry had when its search was last finished (not merely typed). */
  var settled = location.pathname + location.search;

  /* how: "type" edits the address while someone is typing, "set" does the same for a filter and
     counts as finished, "push" adds a new history entry so Back returns to the search before it. */
  function writeURL(how) {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.stock) p.set('stock', '1');
    if (state.max) p.set('max', String(state.max));
    if (state.sort !== 'best') p.set('sort', state.sort);
    var qs = p.toString();
    var url = location.pathname + (qs ? '?' + qs : '');
    var now = location.pathname + location.search;
    try {
      if (how === 'push' && url !== settled) {
        /* Typing has been rewriting this entry. Put its finished search back, then add the new one. */
        if (now !== settled) history.replaceState(null, '', settled);
        history.pushState(null, '', url);
        settled = url;
        return;
      }
      if (url !== now) history.replaceState(null, '', url);
      if (how !== 'type') settled = url;
    } catch (e) { /* the search still works */ }
  }

  function syncControls() {
    input.value = state.q;
    fStock.checked = state.stock;
    fMax.value = state.max ? PH.num(state.max) : '';
    fSort.value = state.sort;
  }

  /* "coilovers under 8k" becomes the search "coilovers" with a maximum price of 8,000.
     A bare number that reads as a model year ("e90 up to 2011") or is too small to be
     a budget ("under 5 series") is left in the search as words. */
  var BUDGET = /\b(?:under|below|less than|up to|upto|max(?:imum)?)\s*(aed|dhs?)?\s*(\d[\d,.]*)\s*(k)?\s*(aed|dhs?)?\b/i;
  function takeBudget(text) {
    var m = text.match(BUDGET);
    if (!m) return { text: text, max: null };
    var n = parseFloat(m[2].replace(/,/g, ''));
    if (m[3]) n *= 1000;
    var marked = !!(m[1] || m[3] || m[4]) || m[2].indexOf(',') > -1;
    var yearLike = n >= 1980 && n <= 2035 && n % 500 !== 0;
    if (!(n >= 50) || (!marked && yearLike)) return { text: text, max: null };
    return { text: text.replace(m[0], ' ').replace(/\s+/g, ' ').trim(), max: Math.round(n) };
  }

  /* ---------- drawing ---------- */

  /* True when the search box holds words the search can use. "the" or "%" alone filter nothing. */
  function searching() {
    return !!state.q && PH.catalogue.queryTokens(state.q).length > 0;
  }

  function sentence(n) {
    var parts = PH.plural(n, 'part', 'parts');
    if (searching()) return { lead: '', tail: ' ' + parts + ' for “' + state.q + '”' };
    if (state.stock || state.max) return { lead: '', tail: ' ' + parts };
    return { lead: 'All ', tail: ' ' + parts };
  }

  function drawTitle(n) {
    title.textContent = '';
    if (!n) {
      title.textContent = !catalogue.items.length ? 'No parts are listed right now'
        : searching() ? 'No parts for “' + state.q + '”' : 'No parts match these filters';
      status.textContent = title.textContent;
      lastCount = 0;
      return;
    }
    var s = sentence(n);
    var num = document.createElement('span');
    num.textContent = PH.num(n);
    if (s.lead) title.appendChild(document.createTextNode(s.lead));
    title.appendChild(num);
    title.appendChild(document.createTextNode(s.tail));
    if (lastCount !== null && lastCount !== n) PH.tick(num, lastCount, n);
    lastCount = n;
    status.textContent = s.lead + PH.num(n) + s.tail;
  }

  function drawMore(n) {
    var left = n - shown;
    if (left <= 0) { more.hidden = true; return; }
    more.hidden = false;
    moreBtn.textContent = 'Show ' + PH.num(Math.min(PAGE, left)) + ' more';
    moreCount.textContent = 'Showing ' + PH.num(shown) + ' of ' + PH.num(n);
  }

  function shopNames() {
    var names = catalogue.shops.map(function (s) { return s.name; });
    if (!names.length) return '';
    if (names.length === 1) return names[0];
    if (names.length <= 3) return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
    return names.length + ' shops';
  }

  function drawStockLine() {
    var c = catalogue;
    /* The line under the search box only speaks up when something is off. Normally the figures below say it. */
    stockLine.hidden = true;
    if (!c.shopCount && !c.privateCount) {
      stockLine.textContent = 'No parts are listed right now.';
      stockLine.hidden = false;
      drawStats();
      return;
    }
    if (!c.shopCount) {
      stockLine.innerHTML = '<strong>' + PH.num(c.privateCount) + ' ' + PH.plural(c.privateCount, 'listing', 'listings') + '</strong> from private sellers. No shop stock is loaded right now.';
      stockLine.hidden = false;
    }
    drawStats();
  }

  /* The figures under the search console: how many parts are listed, and when the shop's stock was read.
     The time comes from the server, so it states a fact instead of a promise. */
  function drawStats(failed) {
    var parts = document.getElementById('statParts');
    var read = document.getElementById('statRead');
    var at = failed ? '' : PH.clock(catalogue.readAt);
    if (parts) {
      if (failed) parts.textContent = '\u2013';
      else PH.tick(parts, 0, catalogue.items.length, PH.num, 900);
    }
    if (read) read.textContent = at || '\u2013';
  }

  function drawTerms() {
    var types = PH.catalogue.partTypes(catalogue.items, 6);
    terms.innerHTML = types.map(function (t) {
      return '<li><a class="quick-term" href="/?q=' + encodeURIComponent(t.q) + '" data-q="' + PH.esc(t.q) + '"><span class="quick-term-label">' + PH.esc(t.label) +
        '</span> <span class="quick-term-count">' + PH.num(t.count) + '</span></a></li>';
    }).join('');
    terms.hidden = !types.length;
  }

  function drawState(html) {
    list.hidden = true;
    more.hidden = true;
    stateBox.innerHTML = html;
    stateBox.hidden = false;
    PH.enter(stateBox.firstElementChild);
  }

  function drawEmpty() {
    var esc = PH.esc;
    if (!catalogue.items.length) {
      drawState('<div class="state"><p class="state-lead">Nothing is listed on PartHunter at the moment. Come back a little later.</p></div>');
      return;
    }
    var filtered = state.stock || state.max;
    var types = PH.catalogue.partTypes(catalogue.items, 3).map(function (t) { return t.label.toLowerCase(); });
    var html = '<div class="state">';
    var hasQuery = searching();
    if (hasQuery) {
      html += '<p class="state-lead">Check the spelling or try fewer words. A part name or a chassis code works best' +
        (types.length ? ', for example ' + esc(types.join(', ')) : '') + '.</p>';
      if (filtered) html += '<p>Your filters are also on. Removing them may show more.</p>';
    } else {
      html += '<p class="state-lead">Try a higher maximum price, or include parts that are sold out.</p>';
    }
    var names = shopNames();
    if (names) html += '<p class="muted">PartHunter lists stock from ' + esc(names) + ' today.</p>';
    html += '<div class="state-actions">';
    if (hasQuery) html += '<button class="btn btn-line" type="button" data-act="clear">Clear the search</button>';
    if (filtered) html += '<button class="btn btn-line" type="button" data-act="filters">Remove filters</button>';
    html += '</div></div>';
    drawState(html);
  }

  function drawError() {
    title.textContent = 'The parts did not load';
    status.textContent = title.textContent;
    stockLine.textContent = 'Shop stock is not available right now.';
    stockLine.hidden = false;
    drawStats(true);
    terms.innerHTML = '';
    terms.hidden = true;
    body.classList.add('is-failed');
    after.hidden = true;
    list.setAttribute('aria-busy', 'false');
    drawState('<div class="state"><p class="state-lead">The shops could not be reached. Check your connection and try again. If it keeps happening, the problem is on PartHunter\u2019s side.</p>' +
      '<div class="state-actions"><button class="btn btn-action" type="button" data-act="retry">Try again</button></div></div>');
    /* A second failure redraws the button: keep the keyboard on it */
    if (retrying) {
      var again = stateBox.querySelector('[data-act="retry"]');
      if (again) again.focus({ preventScroll: true });
    }
    retrying = false;
  }

  function positions() {
    var map = new Map();
    var rows = list.children;
    for (var i = 0; i < rows.length; i++) {
      var key = rows[i].getAttribute('data-key');
      if (key) map.set(key, rows[i].getBoundingClientRect().top);
    }
    return map;
  }

  /* Rows that were already on screen glide to their new place. New rows arrive in order. */
  function animateRows(mode, before) {
    if (mode === 'plain' || PH.reducedMotion()) return;
    var rows = list.children;
    var limit = window.innerHeight * 1.5;
    var plan = [];
    for (var i = 0; i < rows.length; i++) {
      var top = rows[i].getBoundingClientRect().top;
      if (top > limit) break;
      var prev = before ? before.get(rows[i].getAttribute('data-key')) : undefined;
      plan.push({ row: rows[i], dy: prev === undefined ? null : prev - top });
    }
    var fresh = 0;
    plan.forEach(function (step) {
      if (step.dy === null || Math.abs(step.dy) >= limit) {
        step.row.style.setProperty('--i', String(Math.min(fresh, 10)));
        step.row.classList.add('is-entering');
        fresh++;
      } else if (Math.abs(step.dy) > 1 && step.row.animate) {
        step.row.animate([{ transform: 'translateY(' + step.dy + 'px)' }, { transform: 'translateY(0)' }], { duration: 380, easing: EASE });
      }
    });
  }

  /* ---------- after the results: a part alert, and the way to a wanted post ---------- */

  var after = document.getElementById('after');
  var alertForm = document.getElementById('alertForm');
  var alertEmail = document.getElementById('alertEmail');
  var alertBtn = document.getElementById('alertBtn');
  var alertDone = document.getElementById('alertDone');
  var alertsOn = false;       /* the server says whether alerts can be used */
  var alertFor = null;        /* the search an alert was just set for */

  function alertError(message) {
    var row = document.getElementById('f-alert');
    var old = row.querySelector('.field-error');
    if (old) old.remove();
    if (!message) { alertEmail.removeAttribute('aria-invalid'); alertEmail.removeAttribute('aria-describedby'); return; }
    var p = document.createElement('p');
    p.className = 'field-error';
    p.id = 'alertError';
    p.setAttribute('role', 'alert');
    p.textContent = message;
    row.appendChild(p);
    alertEmail.setAttribute('aria-invalid', 'true');
    alertEmail.setAttribute('aria-describedby', 'alertError');
  }

  /* Shown under the results whenever a real search is on, with or without results */
  function drawAfter() {
    var on = !!catalogue && searching();
    after.hidden = !on;
    if (!on) return;
    var justSet = alertFor !== null && alertFor === state.q;
    document.getElementById('alertWhat').textContent = '“' + state.q + '”';
    alertForm.hidden = !alertsOn || justSet;
    alertDone.hidden = !justSet;
    if (!justSet) alertError('');
    document.getElementById('wantedLead').textContent = alertsOn ? 'Or let sellers come to you:' : 'Not listed yet? Let sellers come to you:';
    document.getElementById('wantedLink').href = '/wanted?part=' + encodeURIComponent(state.q);
  }

  alertForm.addEventListener('submit', function (event) {
    event.preventDefault();
    var email = alertEmail.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      alertError('Enter your email address, like name@example.com.');
      alertEmail.focus();
      return;
    }
    alertError('');
    var asked = state.q;
    alertBtn.disabled = true;
    alertBtn.textContent = 'Sending\u2026';
    fetch('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, q: asked })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, data: data }; });
    }).then(function (result) {
      if (!result.ok) { alertError(PH.clean(result.data && result.data.error) || 'The alert could not be set. Try again in a moment.'); return; }
      alertFor = asked;
      alertDone.textContent = 'Check your inbox. We sent a link to ' + email + ': the alert for \u201C' + asked + '\u201D starts once you open it and press the button.';
      drawAfter();
      alertDone.focus({ preventScroll: true });
    }).catch(function () {
      alertError('The alert could not be sent. Check your connection and try again.');
    }).then(function () {
      alertBtn.disabled = false;
      alertBtn.textContent = 'Alert me';
    });
  });

  fetch('/api/alerts?status=1').then(function (res) { return res.ok ? res.json() : {}; }).then(function (data) {
    alertsOn = !!(data && data.on);
    drawAfter();
  }).catch(function () { /* alerts stay hidden */ });

  function render(mode) {
    if (!catalogue) return;
    results = PH.catalogue.search(catalogue.items, state);
    var n = results.length;
    drawTitle(n);
    drawAfter();
    legend.hidden = true;
    list.setAttribute('aria-busy', 'false');
    if (!n) {
      list.innerHTML = '';
      drawEmpty();
      return;
    }

    var before = mode === 'flip' && !list.hidden ? positions() : null;
    stateBox.hidden = true;
    stateBox.innerHTML = '';
    list.hidden = false;
    shown = Math.min(Math.max(shown, PAGE), Math.max(n, PAGE));
    var tokens = PH.catalogue.queryTokens(state.q);
    list.innerHTML = results.slice(0, shown).map(function (item, i) { return PH.rowHTML(item, { eager: i < 4, tokens: tokens }); }).join('');
    list.setAttribute('aria-busy', 'false');
    animateRows(mode, before);
    drawMore(n);
    drawLegend();
  }

  /* The note about private sellers only shows while one of their cards is in the list on screen */
  function drawLegend() {
    var onScreen = results.slice(0, shown);
    var any = false;
    for (var i = 0; i < onScreen.length && !any; i++) any = onScreen[i].kind === 'private';
    legend.hidden = !any;
  }

  function reveal() {
    var top = title.getBoundingClientRect().top;
    if (top > window.innerHeight * 0.55) {
      title.scrollIntoView({ behavior: PH.reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    }
  }

  function runSearch(text, push) {
    window.clearTimeout(typing);
    typing = null;
    var taken = takeBudget(String(text || '').trim());
    state.q = taken.text.slice(0, 120);
    if (taken.max) state.max = taken.max;
    shown = PAGE;
    syncControls();
    writeURL(push ? 'push' : 'set');
    render('enter');
    PH.lock();
    reveal();
  }

  /* ---------- events ---------- */

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    runSearch(input.value, true);
    if (window.matchMedia('(pointer: coarse)').matches) input.blur();
  });

  var typing = null;
  input.addEventListener('input', function () {
    window.clearTimeout(typing);
    typing = window.setTimeout(function () {
      typing = null;
      state.q = input.value.trim().slice(0, 120);
      shown = PAGE;
      /* Still in the box: the address follows the typing. Already left the box: the search is finished. */
      writeURL(document.activeElement === input ? 'type' : 'push');
      render('plain');
    }, 160);
  });
  /* Leaving the box finishes the search that was typed, as pressing Search does: it gets
     its own history entry, so Back returns to the search before it. Nothing is redrawn here,
     because a tap on a result is what usually takes the focus away. */
  input.addEventListener('blur', function () {
    if (catalogue && !typing) writeURL('push');
  });

  fStock.addEventListener('change', function () {
    state.stock = fStock.checked;
    shown = PAGE;
    writeURL('set');
    render('flip');
  });

  fSort.addEventListener('change', function () {
    state.sort = fSort.value === 'low' || fSort.value === 'high' ? fSort.value : 'best';
    shown = PAGE;
    writeURL('set');
    render('flip');
  });

  var pricing = null;
  function applyMax() {
    var n = parseInt(fMax.value.replace(/[^\d]/g, ''), 10);
    var next = n > 0 ? n : null;
    if (next === state.max) return;
    state.max = next;
    shown = PAGE;
    writeURL('set');
    render('flip');
  }
  fMax.addEventListener('input', function () {
    window.clearTimeout(pricing);
    pricing = window.setTimeout(applyMax, 350);
  });
  fMax.addEventListener('change', function () {
    window.clearTimeout(pricing);
    applyMax();
    fMax.value = state.max ? PH.num(state.max) : '';
  });
  fMax.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); fMax.blur(); }
  });

  moreBtn.addEventListener('click', function () {
    var start = shown;
    shown = Math.min(results.length, shown + PAGE);
    var moreTokens = PH.catalogue.queryTokens(state.q);
    list.insertAdjacentHTML('beforeend', results.slice(start, shown).map(function (item) { return PH.rowHTML(item, { tokens: moreTokens }); }).join(''));
    var rows = list.children;
    if (!PH.reducedMotion()) {
      for (var i = start; i < rows.length; i++) {
        rows[i].style.setProperty('--i', String(Math.min(i - start, 10)));
        rows[i].classList.add('is-entering');
      }
    }
    drawMore(results.length);
    drawLegend();
    var first = rows[start] ? rows[start].querySelector('a.row-link') : null;
    if (first) first.focus({ preventScroll: true });
  });

  terms.addEventListener('click', function (event) {
    var link = event.target.closest ? event.target.closest('a[data-q]') : null;
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
    event.preventDefault();
    runSearch(link.getAttribute('data-q'), true);
  });

  stateBox.addEventListener('click', function (event) {
    var btn = event.target.closest ? event.target.closest('[data-act]') : null;
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    if (act === 'retry') {
      if (btn.getAttribute('aria-busy') === 'true') return;
      btn.setAttribute('aria-busy', 'true');
      btn.textContent = 'Trying again\u2026';
      retrying = true;
      start();
      return;
    }
    if (act === 'clear') state.q = '';
    if (act === 'filters') { state.stock = false; state.max = null; }
    shown = PAGE;
    syncControls();
    writeURL('push');
    render('enter');
    input.focus({ preventScroll: true });
  });

  window.addEventListener('popstate', function () {
    window.clearTimeout(typing);
    typing = null;
    settled = location.pathname + location.search;
    readURL();
    syncControls();
    shown = PAGE;
    render('plain');
  });

  /* ---------- start ---------- */

  function start() {
    /* A placeholder the same shape as the final heading, so the toolbar does not move when stock arrives */
    title.innerHTML = '<span class="ghost" aria-hidden="true" data-nosnippet>' +
      PH.esc(searching() ? '000 parts for \u201C' + state.q + '\u201D' : 'All 000 parts') +
      '</span><span class="sr-only">Loading parts\u2026</span>';
    list.setAttribute('aria-busy', 'true');
    PH.catalogue.load().then(function (data) {
      catalogue = data;
      retrying = false;
      body.classList.remove('is-failed');
      drawStockLine();
      drawTerms();
      render('enter');
      PH.lock();
    }, drawError);
  }

  readURL();
  syncControls();
  start();
})();
