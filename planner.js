/* BuildAI page: asks the planner for a parts plan, prints it as an estimate sheet,
   links each line to real stock where there is some, and handles follow-up questions. */
(function () {
  'use strict';

  var PH = window.PH;
  var form = document.getElementById('planForm');
  var out = document.getElementById('planOut');
  if (!PH || !form || !out) return;

  var carInput = document.getElementById('car');
  var budgetInput = document.getElementById('budget');
  var button = document.getElementById('planBtn');
  var statusEl = document.getElementById('planStatus');
  var fieldCar = document.getElementById('fieldCar');

  var STORE = 'ph-plan';
  var CHAT_NOTE = 'BuildAI only answers car and parts questions.';
  var GENERIC = Object.assign(Object.create(null), { upgraded: 1, upgrade: 1, performance: 1, quality: 1, aftermarket: 1, high: 1, flow: 1, full: 1, complete: 1, 'new': 1, set: 1, kit: 1, system: 1, stage: 1, custom: 1, sport: 1, oem: 1, or: 1, plus: 1, better: 1, uprated: 1 });

  var session = null;
  var items = null;
  var working = false;

  function say(text) { if (statusEl) statusEl.textContent = text; }

  /* ---------- reading prices the planner wrote ---------- */

  function whole(text) {
    var n = parseInt(String(text).replace(/,/g, ''), 10);
    return n > 0 && n < 100000000 ? n : null;
  }

  /* A plan line carries a low and a high figure as numbers. When the planner wrote words
     instead, only the two forms it was asked for are read: "~5,800 AED" and "3,000-4,500 AED".
     Anything else ("2 x 1,500 AED") is printed as written and left out of the total. */
  var PRICE_TEXT = /^(?:~|about|around|approx[.]?)?[ ]*(?:aed[ ]*)?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)[ ]*(?:aed)?(?:[ ]*(?:-|to)[ ]*~?[ ]*(?:aed[ ]*)?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+))?[ ]*(?:aed)?[.]?$/i;
  function estimate(line) {
    if (!line) return null;
    if (line.low > 0 && line.high > 0) return { low: Math.min(line.low, line.high), high: Math.max(line.low, line.high) };
    var m = String(line.price || '').trim().match(PRICE_TEXT);
    if (!m) return null;
    var a = whole(m[1]);
    var b = m[2] ? whole(m[2]) : a;
    if (!a || !b) return null;
    return { low: Math.min(a, b), high: Math.max(a, b) };
  }

  function money(est) {
    if (!est) return '';
    return est.low === est.high ? 'AED\u00A0' + PH.num(est.low) : 'AED\u00A0' + PH.num(est.low) + '-' + PH.num(est.high);
  }

  function readPlan(data) {
    if (!data || !Array.isArray(data.items) || !data.items.length) return null;
    var figure = function (value) { return typeof value === 'number' && isFinite(value) && value > 0 && value < 100000000 ? Math.round(value) : null; };
    var lines = data.items.map(function (it) {
      var low = figure(it && it.low), high = figure(it && it.high);
      return { part: PH.clean(it && it.part), note: PH.clean(it && it.note), price: PH.clean(it && it.price), low: low || high, high: high || low };
    }).filter(function (it) { return it.part; }).slice(0, 12);
    if (!lines.length) return null;
    return { summary: PH.clean(data.summary), items: lines };
  }

  /* ---------- matching plan lines to real stock ---------- */

  /* Finds stock for one plan line. Returns the search to link to and how many it finds.
     Codes in the car name narrow it down: E46, F80 or B58 pin a car or engine, while a
     model name such as M3 covers several generations, so it is never trusted alone when
     a stronger code is there. No match on the codes falls back to the part by itself. */
  function carCodes(car) {
    var codes = PH.catalogue.queryTokens(car).filter(function (t) { return /[0-9]/.test(t) && /[a-z]/.test(t); });
    return { all: codes, strong: codes.filter(function (t) { return t.replace(/[^0-9]/g, '').length >= 2; }) };
  }

  /* The chassis or engine codes of this car that no listing mentions at all, written as the visitor
     typed them. When every strong code is unknown, nothing listed is for this car. */
  function unknownCodes(car) {
    var strong = carCodes(car).strong;
    if (!strong.length || !items) return [];
    var missing = strong.filter(function (code) { return !PH.catalogue.count(items, code, true); });
    if (missing.length !== strong.length) return [];
    return String(car).split(/[^A-Za-z0-9]+/).filter(function (word) { return missing.indexOf(word.toLowerCase()) > -1; });
  }

  function stockFor(part, car) {
    if (!items) return null;
    var head = String(part).replace(/[(][^)]*[)]/g, ' ').split(/[,;:/]| - /)[0];
    var base = PH.catalogue.queryTokens(head).filter(function (t) { return !GENERIC[t]; }).slice(0, 3);
    if (!base.length) return null;
    var found = carCodes(car);
    var codes = found.all, strong = found.strong;
    var tries = [];
    if (codes.length > 1) tries.push(base.concat(codes));
    if (strong.length > 1 && strong.length < codes.length) tries.push(base.concat(strong));
    (strong.length ? strong : codes).forEach(function (code) { tries.push(base.concat([code])); });
    for (var i = 0; i < tries.length; i++) {
      var q = tries[i].join(' ');
      var n = PH.catalogue.count(items, q, true);
      if (n) return { q: q, n: n };
    }
    var plain = base.join(' ');
    var m = PH.catalogue.count(items, plain, true);
    return m ? { q: plain, n: m } : null;
  }

  function linkStock() {
    if (!session || !items) return;
    var lines = out.querySelectorAll('.plan-line');
    var matched = 0;
    var unknown = unknownCodes(session.car);
    for (var i = 0; i < lines.length; i++) {
      var foot = lines[i].querySelector('.plan-foot');
      var line = session.plan.items[i];
      if (!foot || !line) continue;
      /* Nothing listed mentions this car's chassis or engine code: parts for other cars are not offered */
      var hit = unknown.length ? null : stockFor(line.part, session.car);
      if (!hit) { foot.textContent = ''; continue; }
      matched++;
      /* A word match is not a fitment check, so every link says so */
      var label = hit.n === 1
        ? 'See 1 on PartHunter, then check it fits your car'
        : 'See ' + PH.num(hit.n) + ' on PartHunter, then check they fit your car';
      foot.innerHTML = '<a class="plan-find" href="/?q=' + encodeURIComponent(hit.q) + '">' + PH.esc(label) + '</a>';
    }
    var note = out.querySelector('#stockNote');
    if (note) {
      note.textContent = unknown.length
        ? 'PartHunter has no listings that mention ' + unknown.join(' or ') + ' right now.'
        : matched
          ? 'PartHunter has listings that may match ' + matched + ' of these ' + lines.length + ' lines. Follow the links above.'
          : 'PartHunter has no listings that match this plan yet.';
    }
  }

  /* ---------- drawing ---------- */

  function totals(plan) {
    var low = 0, high = 0, priced = 0;
    plan.items.forEach(function (it) {
      var est = estimate(it);
      if (est) { low += est.low; high += est.high; priced++; }
    });
    return { low: low, high: high, priced: priced, unpriced: plan.items.length - priced };
  }

  function budgetLine(sum, budget) {
    var text = '';
    if (budget && sum.priced) {
      if (sum.high <= budget) text = 'Within your AED\u00A0' + PH.num(budget) + ' budget.';
      else if (sum.low > budget) text = 'Over your AED\u00A0' + PH.num(budget) + ' budget by AED\u00A0' + PH.num(sum.low - budget) + ' or more.';
      else text = 'Could run over your AED\u00A0' + PH.num(budget) + ' budget by up to AED\u00A0' + PH.num(sum.high - budget) + '.';
    }
    if (sum.unpriced && sum.priced) text += (text ? ' ' : '') + PH.plural(sum.unpriced, '1 line is', sum.unpriced + ' lines are') + ' not counted in this total, so the real total is higher.';
    return text;
  }

  function sheetHTML() {
    var esc = PH.esc;
    var s = session;
    var sum = totals(s.plan);
    var facts = '<span>BuildAI estimate</span>';
    if (s.goalLabel) facts += '<span>' + esc(s.goalLabel) + '</span>';
    if (s.budget) facts += '<span>Budget AED\u00A0' + PH.num(s.budget) + '</span>';

    var lines = s.plan.items.map(function (it) {
      var est = estimate(it);
      var price = est ? money(est) : esc(it.price);
      return '<li class="plan-line">' +
        '<h3 class="plan-part">' + esc(it.part) + '</h3>' +
        (it.note ? '<p class="plan-note">' + esc(it.note) + '</p>' : '') +
        (price ? '<p class="plan-price">' + price + '</p>' : '') +
        '<p class="plan-foot"></p>' +
      '</li>';
    }).join('');

    var totalValue = sum.priced
      ? (sum.low === sum.high
          ? 'AED\u00A0<span data-total="low">' + PH.num(sum.low) + '</span>'
          : 'AED\u00A0<span data-total="low">' + PH.num(sum.low) + '</span>-<span data-total="high">' + PH.num(sum.high) + '</span>')
      : 'No prices given';
    var note = budgetLine(sum, s.budget);

    return '<article class="sheet" id="sheet" aria-labelledby="sheetTitle">' +
      '<header class="sheet-head">' +
        '<div>' +
          '<h2 class="sheet-title" id="sheetTitle" tabindex="-1">' + esc(s.car) + '</h2>' +
          '<p class="sheet-facts">' + facts + '</p>' +
        '</div>' +
        '<button class="btn btn-line btn-sm" type="button" id="copyBtn">' + PH.icon('copy', 'icon-sm') + '<span>Copy</span></button>' +
      '</header>' +
      (s.plan.summary ? '<p class="sheet-summary">' + esc(s.plan.summary) + '</p>' : '') +
      '<ol class="plan">' + lines + '</ol>' +
      '<div class="sheet-total">' +
        '<span class="sheet-total-label">Estimated total</span>' +
        '<span class="sheet-total-value">' + totalValue + '</span>' +
        (note ? '<span class="sheet-total-note">' + esc(note) + '</span>' : '') +
      '</div>' +
      '<p class="sheet-foot">These are estimates from an AI model, not quotes. Check fitment and price with the seller before you buy. <span id="stockNote"></span></p>' +
    '</article>';
  }

  function chatHTML() {
    return '<section class="chat" aria-labelledby="chatTitle">' +
      '<h2 class="h2" id="chatTitle">Ask a follow-up</h2>' +
      '<div class="chat-log" id="chatLog"></div>' +
      '<form class="chat-form" id="chatForm" novalidate>' +
        '<label class="sr-only" for="chatInput">Your question about this build</label>' +
        '<input class="input" id="chatInput" name="message" type="text" maxlength="300" autocomplete="off" placeholder="Is the stock clutch enough for this…">' +
        '<button class="btn btn-line" type="submit" id="chatBtn">Ask</button>' +
      '</form>' +
      '<p class="chat-note">' + CHAT_NOTE + '</p>' +
    '</section>';
  }

  function turnHTML(role, text) {
    return '<div class="chat-turn' + (role === 'user' ? ' is-user' : '') + '">' +
      '<p class="chat-who">' + (role === 'user' ? 'You' : 'BuildAI') + '</p>' +
      '<p class="chat-text">' + PH.esc(text) + '</p></div>';
  }

  function drawPlan(print) {
    out.innerHTML = sheetHTML() + chatHTML();
    var sheet = out.querySelector('#sheet');
    var log = out.querySelector('#chatLog');
    log.innerHTML = session.chat.map(function (m) { return turnHTML(m.role === 'user' ? 'user' : 'ai', m.content); }).join('');

    if (print && !PH.reducedMotion()) {
      var parts = sheet.querySelectorAll('.sheet-summary, .plan-line, .sheet-total, .sheet-foot');
      for (var i = 0; i < parts.length; i++) parts[i].style.setProperty('--i', String(i));
      sheet.classList.add('is-printing');
      var sum = totals(session.plan);
      var lowEl = sheet.querySelector('[data-total="low"]');
      var highEl = sheet.querySelector('[data-total="high"]');
      var wait = 260 + parts.length * 90;
      if (lowEl) { lowEl.textContent = '0'; window.setTimeout(function () { PH.tick(lowEl, 0, sum.low, PH.num, 700); }, wait); }
      if (highEl) { highEl.textContent = '0'; window.setTimeout(function () { PH.tick(highEl, 0, sum.high, PH.num, 700); }, wait); }
    }
    linkStock();
  }

  function workingHTML(car) {
    return '<div class="working" role="status">' + PH.markSVG + '<span>Building a plan for ' + PH.esc(car) + '…</span></div>';
  }

  function noticeHTML(titleText, body) {
    return '<div class="notice notice-error" role="alert">' + PH.icon('warn') +
      '<div><p class="notice-title">' + PH.esc(titleText) + '</p><p>' + PH.esc(body) + '</p></div></div>';
  }

  function setWorking(on) {
    working = on;
    PH.busy(on);
    button.setAttribute('aria-busy', on ? 'true' : 'false');
    button.textContent = on ? 'Building…' : 'Build my plan';
  }

  /* ---------- form errors ---------- */

  function fieldError(field, input, message) {
    var errorId = input.id + 'Error';
    var old = field.querySelector('.field-error');
    if (old) old.remove();
    var described = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(function (id) { return id && id !== errorId; });
    if (!message) {
      field.removeAttribute('data-invalid');
      input.removeAttribute('aria-invalid');
    } else {
      field.setAttribute('data-invalid', '');
      input.setAttribute('aria-invalid', 'true');
      var p = document.createElement('p');
      p.className = 'field-error';
      p.id = errorId;
      p.innerHTML = PH.icon('warn', 'icon-sm') + '<span>' + PH.esc(message) + '</span>';
      field.appendChild(p);
      described.push(errorId);
    }
    if (described.length) input.setAttribute('aria-describedby', described.join(' '));
    else input.removeAttribute('aria-describedby');
  }

  /* ---------- keeping the plan through a page change ---------- */

  function save() {
    try { sessionStorage.setItem(STORE, JSON.stringify(session)); } catch (e) { /* the plan stays on screen */ }
  }

  function restore() {
    try {
      var raw = sessionStorage.getItem(STORE);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || typeof data.car !== 'string' || !data.plan || !Array.isArray(data.plan.items)) return null;
      data.chat = Array.isArray(data.chat) ? data.chat : [];
      return data;
    } catch (e) { return null; }
  }

  /* ---------- asking for a plan ---------- */

  function build(request) {
    setWorking(true);
    out.innerHTML = workingHTML(request.car);
    say('Building a plan for ' + request.car);

    fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'plan', car: request.car, goal: request.goal, budget: request.budget ? PH.num(request.budget) : '' })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, data: data }; });
    }).then(function (result) {
      if (!result.ok) throw new Error((result.data && result.data.error) || 'Request failed');
      if (result.data && result.data.refused) {
        out.innerHTML = noticeHTML('BuildAI could not plan that', 'It only plans car builds. Check the car name and try again.');
        say('BuildAI could not plan that.');
        return;
      }
      var plan = readPlan(result.data);
      if (!plan) throw new Error('The planner sent back something that is not a plan');
      session = { car: request.car, goal: request.goal, goalLabel: request.goalLabel, budget: request.budget, plan: plan, chat: [] };
      save();
      drawPlan(true);
      PH.lock();
      say('Plan ready for ' + request.car + '.');
      var sheet = out.querySelector('#sheet');
      var heading = out.querySelector('#sheetTitle');
      if (heading) heading.focus({ preventScroll: true });
      if (sheet && sheet.getBoundingClientRect().top > window.innerHeight * 0.6) {
        sheet.scrollIntoView({ behavior: PH.reducedMotion() ? 'auto' : 'smooth', block: 'start' });
      }
    }).catch(function (error) {
      if (window.console) console.error('BuildAI:', error && error.message ? error.message : error);
      out.innerHTML = noticeHTML('BuildAI did not answer', 'Something went wrong on the way to the planner. Try again in a moment.');
      say('BuildAI did not answer.');
    }).then(function () {
      setWorking(false);
    });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (working) return;
    var car = PH.clean(carInput.value).slice(0, 80);
    if (car.length < 2) {
      fieldError(fieldCar, carInput, 'Enter the car first. Make and model is enough, for example BMW F80 M3.');
      carInput.focus();
      return;
    }
    fieldError(fieldCar, carInput, '');
    var goalInput = form.querySelector('input[name="goal"]:checked');
    var budget = parseInt(budgetInput.value.replace(/[^\d]/g, ''), 10);
    build({
      car: car,
      goal: goalInput ? goalInput.value : '',
      goalLabel: goalInput ? PH.clean(goalInput.parentNode.textContent) : '',
      budget: budget > 0 ? budget : null
    });
  });

  carInput.addEventListener('input', function () {
    if (fieldCar.hasAttribute('data-invalid') && PH.clean(carInput.value).length >= 2) fieldError(fieldCar, carInput, '');
  });

  budgetInput.addEventListener('blur', function () {
    var n = parseInt(budgetInput.value.replace(/[^\d]/g, ''), 10);
    budgetInput.value = n > 0 ? PH.num(n) : '';
  });

  /* ---------- copy and follow-up questions ---------- */

  function planText() {
    var s = session;
    var sum = totals(s.plan);
    var lines = [s.car + ' build plan (PartHunter BuildAI)'];
    if (s.goalLabel) lines.push('Goal: ' + s.goalLabel);
    if (s.budget) lines.push('Budget: AED ' + PH.num(s.budget));
    if (s.plan.summary) lines.push('', s.plan.summary);
    lines.push('');
    s.plan.items.forEach(function (it, i) {
      var est = estimate(it);
      var price = est ? money(est).replace(/\u00A0/g, ' ') : it.price;
      lines.push((i + 1) + '. ' + it.part + (price ? ', ' + price : ''));
      if (it.note) lines.push('   ' + it.note);
    });
    if (sum.priced) lines.push('', 'Estimated total: ' + money({ low: sum.low, high: sum.high }).replace(/\u00A0/g, ' '));
    lines.push('Estimates from an AI model, not quotes.', 'https://parthunter.ae/buildai');
    return lines.join('\n');
  }

  /* The plan in a few short lines, sent with a follow-up question so the answer is about this plan */
  function planForChat() {
    return session.plan.items.map(function (it, i) {
      var est = estimate(it);
      var price = est ? money(est).replace(/\u00A0/g, ' ') : it.price;
      return (i + 1) + '. ' + it.part + (price ? ' (' + price + ')' : '') + (it.note ? ': ' + it.note : '');
    }).join('\n').slice(0, 3000);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.className = 'sr-only';
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(area);
      if (ok) resolve(); else reject(new Error('copy failed'));
    });
  }

  out.addEventListener('click', function (event) {
    var copy = event.target.closest ? event.target.closest('#copyBtn') : null;
    if (!copy || !session) return;
    var label = copy.querySelector('span');
    copyText(planText()).then(function () {
      if (label) label.textContent = 'Copied';
      say('Plan copied.');
    }, function () {
      if (label) label.textContent = 'Copy failed';
      say('The plan could not be copied.');
    }).then(function () {
      window.setTimeout(function () { if (label) label.textContent = 'Copy'; }, 2200);
    });
  });

  out.addEventListener('submit', function (event) {
    var chatForm = event.target;
    if (!chatForm || chatForm.id !== 'chatForm') return;
    event.preventDefault();
    if (working || !session) return;
    var input = chatForm.querySelector('#chatInput');
    var log = out.querySelector('#chatLog');
    var message = PH.clean(input.value).slice(0, 300);
    if (!message) { input.focus(); return; }

    log.insertAdjacentHTML('beforeend', turnHTML('user', message));
    PH.enter(log.lastElementChild);
    log.insertAdjacentHTML('beforeend', '<div class="chat-turn is-pending"><p class="chat-who">BuildAI</p><p class="chat-text">Writing an answer…</p></div>');
    var pending = log.lastElementChild;
    input.value = '';
    working = true;
    PH.busy(true);
    say('BuildAI is writing an answer.');

    fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'chat',
        car: session.car,
        goal: session.goal,
        budget: session.budget ? PH.num(session.budget) : '',
        plan: planForChat(),
        history: session.chat.slice(-8),
        message: message
      })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, data: data }; });
    }).then(function (result) {
      if (!result.ok) throw new Error((result.data && result.data.error) || 'Request failed');
      var reply = PH.clean(result.data && result.data.reply, true);
      if (!reply) throw new Error('The answer came back empty');
      pending.classList.remove('is-pending');
      pending.querySelector('.chat-text').textContent = reply;
      PH.enter(pending);
      session.chat.push({ role: 'user', content: message });
      session.chat.push({ role: 'assistant', content: reply });
      if (session.chat.length > 12) session.chat = session.chat.slice(-12);
      save();
      var chatNote = out.querySelector('.chat-note');
      if (chatNote) chatNote.textContent = CHAT_NOTE;
      say('BuildAI answered.');
    }).catch(function (error) {
      if (window.console) console.error('BuildAI:', error && error.message ? error.message : error);
      var mine = pending.previousElementSibling;
      pending.remove();
      if (mine) mine.remove();
      input.value = message;
      say('BuildAI did not answer. Your question is still in the box.');
      var note = out.querySelector('.chat-note');
      if (note) note.textContent = 'BuildAI did not answer. Your question is still in the box, so you can try again.';
    }).then(function () {
      working = false;
      PH.busy(false);
      input.focus({ preventScroll: true });
    });
  });

  /* ---------- start ---------- */

  PH.catalogue.load().then(function (data) {
    items = data.items;
    linkStock();
  }, function () { /* the plan works without stock links */ });

  var saved = restore();
  if (saved) {
    session = saved;
    carInput.value = saved.car;
    if (saved.budget) budgetInput.value = PH.num(saved.budget);
    var goals = form.querySelectorAll('input[name="goal"]');
    for (var g = 0; g < goals.length; g++) goals[g].checked = goals[g].value === saved.goal;
    if (!form.querySelector('input[name="goal"]:checked') && goals.length) goals[0].checked = true;
    drawPlan(false);
  }
})();
