/* PartHunter: the Wanted page. The list of approved posts, and the form for a new one. */
(function () {
  'use strict';

  var MAIL = '<a href="mailto:partner@parthunter.ae" translate="no">partner@parthunter.ae</a>';
  var esc = PH.esc;

  /* ---------- the list ---------- */

  var list = document.getElementById('huntList');
  var stateBox = document.getElementById('huntState');

  function reachUrl(value) {
    var url = String(value || '');
    return /^https:\/\/wa\.me\/\d{8,15}$/.test(url) || /^mailto:[^\s]+@[^\s]+$/i.test(url) || /^tel:\+\d{8,15}$/.test(url) ? url : null;
  }

  function postedOn(value) {
    var d = new Date(value);
    if (!value || isNaN(d.getTime())) return '';
    return 'Posted ' + new Intl.DateTimeFormat('en-AE', { day: 'numeric', month: 'short' }).format(d);
  }

  function huntHTML(post) {
    var url = reachUrl(post.url);
    if (!url || !post.part) return '';
    var label = post.contact === 'whatsapp' ? 'WhatsApp buyer' : post.contact === 'email' ? 'Email buyer' : 'Call buyer';
    var newTab = post.contact === 'whatsapp';
    var budget = typeof post.budget === 'number' && post.budget > 0 ? 'Budget AED ' + PH.money(post.budget) : '';
    var facts = [budget, postedOn(post.posted)].filter(Boolean);
    return '<li class="hunt">' +
      '<h3 class="hunt-part">' + esc(PH.clean(post.part)) + '</h3>' +
      (post.car ? '<p class="hunt-car">' + esc(PH.clean(post.car)) + '</p>' : '') +
      (post.note ? '<p class="hunt-note">' + esc(PH.clean(post.note)) + '</p>' : '') +
      (facts.length ? '<p class="hunt-facts">' + facts.map(function (f) { return '<span>' + esc(f) + '</span>'; }).join('') + '</p>' : '') +
      '<a class="btn btn-line hunt-go" href="' + esc(url) + '"' + (newTab ? ' target="_blank" rel="noopener noreferrer"' : '') + ' data-out="wanted">' + label +
        (newTab ? '<span class="sr-only"> (opens in a new tab)</span>' : '') + '</a>' +
      '</li>';
  }

  function drawList(posts) {
    var html = posts.map(huntHTML).join('');
    list.setAttribute('aria-busy', 'false');
    if (html) {
      list.innerHTML = html;
      stateBox.innerHTML = '';
      stateBox.hidden = true;
    } else {
      list.innerHTML = '';
      stateBox.hidden = false;
      stateBox.innerHTML = '<div class="state"><p class="state-lead">Nobody is hunting anything right now.</p><p>Post the part you are after and it shows here once it is approved.</p></div>';
    }
  }

  function loadList() {
    fetch('/api/wanted').then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      drawList(Array.isArray(data.posts) ? data.posts : []);
    }).catch(function () {
      list.setAttribute('aria-busy', 'false');
      stateBox.hidden = false;
      stateBox.innerHTML = '<div class="state"><p class="state-lead">The wanted posts did not load. Check your connection and try again.</p>' +
        '<div class="state-actions"><button class="btn btn-action" type="button" id="huntRetry">Try again</button></div></div>';
      document.getElementById('huntRetry').addEventListener('click', function () {
        stateBox.innerHTML = '<p class="state-lead muted">Loading the wanted posts…</p>';
        loadList();
      });
    }).then(function () { PH.lock(); });
  }

  /* ---------- the form ---------- */

  var form = document.getElementById('wantedForm');
  var area = document.getElementById('wantedArea');
  var button = document.getElementById('wantedBtn');
  var errorBox = document.getElementById('wantedError');
  var dirty = false;

  var RULES = [
    { input: 'wPart', field: 'f-wpart', test: function (v) { return v.length >= 3 ? '' : 'Say which part you are hunting.'; } },
    { input: 'wBudget', field: 'f-wbudget', test: function (v) { return !v || /^\D{0,5}\d[\d.,\s]*\D{0,5}$/.test(v) ? '' : 'Write the budget as a number in AED, or leave it empty.'; } },
    { input: 'wContact', field: 'f-wcontact', test: function (v) {
      var digits = v.replace(/\D/g, '').length;
      return /\S+@\S+\.\S+/.test(v) || digits >= 7 ? '' : 'Give a phone number or an email address sellers can reach you on.';
    } }
  ];

  function setError(rule, message) {
    var field = document.getElementById(rule.field);
    var input = document.getElementById(rule.input);
    var old = field.querySelector('.field-error');
    if (old) old.remove();
    if (!message) { input.removeAttribute('aria-invalid'); field.removeAttribute('data-invalid'); return; }
    var p = document.createElement('p');
    p.className = 'field-error';
    p.id = rule.input + 'Error';
    p.textContent = message;
    field.appendChild(p);
    input.setAttribute('aria-invalid', 'true');
    field.setAttribute('data-invalid', '');
  }

  function check() {
    var first = null;
    RULES.forEach(function (rule) {
      var message = rule.test(document.getElementById(rule.input).value.trim());
      setError(rule, message);
      if (message && !first) first = document.getElementById(rule.input);
    });
    return first;
  }

  function formError(message) {
    errorBox.textContent = message;
    errorBox.hidden = !message;
    if (message) errorBox.scrollIntoView({ block: 'center', behavior: PH.reducedMotion() ? 'auto' : 'smooth' });
  }

  function showDone(saved) {
    form.hidden = true;
    var done = document.createElement('div');
    done.className = 'done';
    done.id = 'wantedDone';
    done.setAttribute('tabindex', '-1');
    done.innerHTML = saved
      ? '<div class="done-head"><svg class="done-tick" viewBox="0 0 36 36" aria-hidden="true" focusable="false"><circle cx="18" cy="18" r="16"/><path d="M11 18.5l5 5 9.5-10"/></svg>' +
        '<h2 class="h2">Post received</h2></div>' +
        '<p>Every post is checked before it goes live. Once yours is approved, it shows on this page for 60 days with a link to contact you.</p>' +
        '<p class="small muted">Found the part, or want the post gone? Email ' + MAIL + '.</p>' +
        '<div class="state-actions"><button class="btn btn-line" type="button" data-act="again">Post another</button><a class="btn btn-line" href="/">Back to search</a></div>'
      : '<div class="done-head"><h2 class="h2">Not saved</h2></div>' +
        '<p>Wanted posts are not switched on yet, so this one was not stored. Email what you are looking for to ' + MAIL + '.</p>' +
        '<div class="state-actions"><button class="btn btn-line" type="button" data-act="again">Back to the form</button></div>';
    area.appendChild(done);
    done.querySelector('[data-act="again"]').addEventListener('click', function () {
      done.remove();
      if (saved) form.reset();
      form.hidden = false;
      document.getElementById('wPart').focus();
    });
    done.focus({ preventScroll: true });
    done.scrollIntoView({ block: 'center', behavior: PH.reducedMotion() ? 'auto' : 'smooth' });
  }

  form.addEventListener('input', function (event) {
    dirty = true;
    RULES.forEach(function (rule) {
      if (rule.input === event.target.id && event.target.hasAttribute('aria-invalid')) setError(rule, rule.test(event.target.value.trim()));
    });
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    formError('');
    var first = check();
    if (first) { first.focus(); return; }
    var value = function (id) { return document.getElementById(id).value.trim(); };
    button.disabled = true;
    button.textContent = 'Sending…';
    fetch('/api/wanted', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ part: value('wPart'), car: value('wCar'), budget: value('wBudget'), contact: value('wContact'), note: value('wNote') })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, data: data }; });
    }).then(function (result) {
      if (!result.ok) { formError(PH.clean(result.data && result.data.error) || 'Something went wrong on PartHunter’s side. Try again in a moment.'); return; }
      dirty = false;
      showDone(!result.data.note);
    }).catch(function () {
      formError('The post could not be sent. Check your connection and try again.');
    }).then(function () {
      button.disabled = false;
      button.textContent = 'Send for review';
    });
  });

  window.addEventListener('beforeunload', function (event) {
    if (dirty && !form.hidden) { event.preventDefault(); event.returnValue = ''; }
  });

  /* Arriving from a search that found nothing: the part is already filled in */
  var wanted = new URLSearchParams(location.search).get('part');
  if (wanted) document.getElementById('wPart').value = PH.clean(wanted).slice(0, 100);

  loadList();
})();
