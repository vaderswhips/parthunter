/* Sell a part: checks the form, sends the listing for review and confirms it. */
(function () {
  'use strict';

  var PH = window.PH;
  var form = document.getElementById('sellForm');
  var area = document.getElementById('sellArea');
  if (!PH || !form || !area) return;

  var button = document.getElementById('sellBtn');
  var errorBox = document.getElementById('sellError');
  var sending = false;
  var dirty = false;

  /* ---------- reading the price and the contact ----------
     These follow the same rules as the server (api/_listing.js), so the form only accepts
     what can be published, and the seller sees the price the way buyers will. */

  function western(value) {
    return String(value == null ? '' : value)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/\u066B/g, '.')
      .replace(/\u066C/g, ',');
  }

  /* "3500", "3,500", "3.500", "3 500", "AED 3,500", "3.5k" all give 3500. Not one price gives null. */
  function readPrice(raw) {
    var s = western(raw).toLowerCase().replace(/aed|dhs?\b|dirhams?/g, ' ').replace(/[\s\u00A0\u202F'\u2019_]/g, '').replace(/\/[-=]+$/, '');
    if (!s) return null;
    var times = 1;
    if (/k$/.test(s)) { times = 1000; s = s.slice(0, -1); }
    if (!/^[0-9][0-9.,]*[0-9]$|^[0-9]$/.test(s)) return null;

    var grouped = function (sep) { return new RegExp('^[0-9]{1,3}(?:[' + sep + '][0-9]{3})+$'); };
    var lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    var whole = s, fraction = '', cut;

    if (lastDot > -1 && lastComma > -1) {
      var decimal = lastDot > lastComma ? '.' : ',';
      var group = decimal === '.' ? ',' : '.';
      cut = s.lastIndexOf(decimal);
      whole = s.slice(0, cut);
      fraction = s.slice(cut + 1);
      if (s.indexOf(decimal) !== cut || !/^[0-9]{1,2}$/.test(fraction) || !grouped(group).test(whole)) return null;
      whole = whole.split(group).join('');
    } else if (lastDot > -1 || lastComma > -1) {
      var sep = lastDot > -1 ? '.' : ',';
      if (grouped(sep).test(s)) {
        whole = s.split(sep).join('');
      } else {
        cut = s.indexOf(sep);
        whole = s.slice(0, cut);
        fraction = s.slice(cut + 1);
        if (!/^[0-9]+$/.test(whole) || !/^[0-9]{1,2}$/.test(fraction)) return null;
      }
    }

    var n = Number(whole + (fraction ? '.' + fraction : '')) * times;
    if (!isFinite(n) || n <= 0 || n >= 100000000) return null;
    return Math.round(n * 100) / 100;
  }

  function internationalDigits(candidate) {
    var plus = candidate.trim().charAt(0) === '+';
    var d = candidate.replace(/[^0-9]/g, '');
    if (plus) { /* already international */ }
    else if (d.indexOf('00') === 0) d = d.slice(2);
    else if (d.indexOf('971') === 0 && d.length >= 11 && d.length <= 13) { /* UAE with its code, no plus */ }
    else if (d.charAt(0) === '0' && (d.length === 9 || d.length === 10)) d = '971' + d.slice(1);
    else if (d.length === 9 && d.charAt(0) === '5') d = '971' + d;
    else return null;
    if (d.indexOf('9710') === 0) d = '971' + d.slice(4);
    if (d.charAt(0) === '0' || d.length < 8 || d.length > 15) return null;
    return d;
  }

  /* The first usable phone number or email in the text: "whatsapp", "phone", "email" or null. */
  function readContact(raw) {
    var text = western(raw).trim();
    if (!text) return null;
    var email = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:[.][A-Za-z0-9-]+)*[.][A-Za-z]{2,}/);
    var phoneAt = -1, digits = null;
    var finder = /[+]?[0-9][0-9 ().\s-]{5,}[0-9]/g;
    var m;
    while ((m = finder.exec(text))) {
      digits = internationalDigits(m[0]);
      if (digits) { phoneAt = m.index; break; }
    }
    if (email && (phoneAt < 0 || email.index <= phoneAt)) return 'email';
    if (phoneAt < 0) return null;
    return /^9715[0-9]{8}$/.test(digits) ? 'whatsapp' : 'phone';
  }

  function readLink(raw) {
    var text = String(raw || '').trim();
    if (!text || text.length > 300 || /\s/.test(text) || !/^https?:\/\//i.test(text)) return false;
    try {
      var url = new URL(text);
      return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.indexOf('.') > -1 && !url.username && !url.password;
    } catch (e) { return false; }
  }

  PH.listing = { readPrice: readPrice, readContact: readContact, readLink: readLink };

  var RULES = [
    { input: 'lTitle', field: 'f-title', ok: function (v) { return v.length >= 3; }, message: 'Name the part, in 3 letters or more.' },
    { input: 'lCar', field: 'f-car', ok: function (v) { return v.length >= 2; }, message: 'Say which car or engine it fits.' },
    { input: 'lPrice', field: 'f-price', ok: function (v) { return readPrice(v) !== null; }, message: 'Enter the price in AED as one number, for example 3500.' },
    { input: 'lContact', field: 'f-contact', ok: function (v) { return readContact(v) !== null; }, message: 'Enter a UAE mobile number, a number with its country code, or an email address.' },
    { input: 'lLink', field: 'f-link', ok: function (v) { return !v || readLink(v); }, message: 'Enter the full web address, starting with https://' }
  ];

  function setError(rule, message) {
    var field = document.getElementById(rule.field);
    var input = document.getElementById(rule.input);
    var errorId = rule.input + 'Error';
    var old = document.getElementById(errorId);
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

  /* ---------- photos ----------
     Up to four. Each one is shrunk to a JPEG here before it is sent: it uploads fast on mobile
     data, and the copy carries none of the camera's location data. The server checks them again. */

  var MAX_PHOTOS = 4;
  var FULL_SIDE = 1400, FULL_BYTES = 470 * 1024, SMALL_SIDE = 520;
  var photos = [];          /* { full, thumb, preview } */
  var preparing = 0;        /* photos still being shrunk */
  var queue = Promise.resolve();
  var shots = document.getElementById('shots');
  var shotList = document.getElementById('shotList');
  var shotAdd = document.getElementById('shotAdd');
  var shotAddText = document.getElementById('shotAddText');
  var shotStatus = document.getElementById('shotStatus');
  var fileInput = document.getElementById('lPhotos');
  var PHOTO_RULE = { input: 'lPhotos', field: 'f-photos' };
  var X = '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2 2l8 8M10 2l-8 8"/></svg>';

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result)); };
      reader.onerror = function () { reject(new Error('read')); };
      reader.readAsDataURL(file);
    });
  }

  /* The photo as something a canvas can draw, turned the right way up */
  function openPicture(file) {
    var viaImage = function () {
      return readFile(file).then(function (dataUrl) {
        return new Promise(function (resolve, reject) {
          var img = new Image();
          img.onload = function () { resolve(img); };
          img.onerror = function () { reject(new Error('decode')); };
          img.src = dataUrl;
        });
      });
    };
    if (!window.createImageBitmap) return viaImage();
    return window.createImageBitmap(file, { imageOrientation: 'from-image' }).catch(viaImage);
  }

  function shrink(picture, side, quality) {
    var w = picture.naturalWidth || picture.width, h = picture.naturalHeight || picture.height;
    if (!w || !h) return Promise.reject(new Error('empty'));
    var scale = Math.min(1, side / Math.max(w, h));
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';                       /* a see-through PNG gets a white backing, not black */
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
    var url = canvas.toDataURL('image/jpeg', quality);
    if (url.indexOf('data:image/jpeg;base64,') !== 0) return Promise.reject(new Error('encode'));
    return Promise.resolve(url);
  }

  var bytesOf = function (dataUrl) { return Math.floor((dataUrl.length - 23) * 0.75); };

  function prepare(file) {
    return openPicture(file).then(function (picture) {
      /* Step the quality down, then the size, until the photo is small enough to send four of */
      var tries = [[FULL_SIDE, 0.82], [FULL_SIDE, 0.7], [1100, 0.7], [900, 0.62]];
      var full = function (i) {
        return shrink(picture, tries[i][0], tries[i][1]).then(function (url) {
          return bytesOf(url) <= FULL_BYTES || i === tries.length - 1 ? url : full(i + 1);
        });
      };
      return full(0).then(function (fullUrl) {
        return shrink(picture, SMALL_SIDE, 0.76).then(function (smallUrl) {
          if (picture.close) picture.close();
          return { full: fullUrl.slice(23), thumb: smallUrl.slice(23), preview: smallUrl };
        });
      });
    });
  }

  function photoError(message) {
    setError(PHOTO_RULE, message);
  }

  function drawShots(say) {
    var html = photos.map(function (photo, i) {
      return '<li class="shot"><img src="' + photo.preview + '" alt="Photo ' + (i + 1) + '">' +
        (i === 0 ? '<span class="shot-tag">On the card</span>' : '') +
        '<button class="shot-x" type="button" data-remove="' + i + '" aria-label="Remove photo ' + (i + 1) + '"><span>' + X + '</span></button></li>';
    }).join('');
    for (var i = 0; i < preparing; i++) html += '<li class="shot is-busy"><span>Preparing…</span></li>';
    shotList.innerHTML = html;
    var room = MAX_PHOTOS - photos.length - preparing;
    shotAdd.hidden = room <= 0;
    shotAddText.textContent = photos.length + preparing ? 'Add another' : 'Add photos';
    if (say) shotStatus.textContent = say;
  }

  function addFiles(list) {
    var files = Array.prototype.slice.call(list || []);
    if (!files.length) return;
    photoError('');
    var room = MAX_PHOTOS - photos.length - preparing;
    var skipped = Math.max(0, files.length - room);
    files = files.slice(0, Math.max(0, room));
    var bad = 0;
    dirty = true;

    files.forEach(function (file) {
      if (!/^image\//.test(file.type) || file.size > 40 * 1024 * 1024) { bad++; return; }
      preparing++;
      queue = queue.then(function () {
        return prepare(file).then(function (photo) {
          preparing--;
          photos.push(photo);
          drawShots(photos.length + ' of ' + MAX_PHOTOS + ' photos added.');
        }, function () {
          preparing--;
          bad++;
          drawShots();
        });
      });
    });
    drawShots();

    queue = queue.then(function () {
      var parts = [];
      if (bad) parts.push(bad === 1 ? 'One file could not be read as a photo. Use a JPEG, PNG or WebP.' : bad + ' files could not be read as photos. Use JPEG, PNG or WebP.');
      if (skipped) parts.push('A listing can have ' + MAX_PHOTOS + ' photos, so ' + (skipped === 1 ? 'one was' : skipped + ' were') + ' left out.');
      if (parts.length) photoError(parts.join(' '));
    });
  }

  function clearPhotos() {
    photos = [];
    photoError('');
    drawShots('');
  }

  fileInput.addEventListener('change', function () {
    addFiles(fileInput.files);
    fileInput.value = '';                         /* so the same file can be picked again after removing it */
  });

  shotList.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-remove]') : null;
    if (!button) return;
    var at = Number(button.getAttribute('data-remove'));
    photos.splice(at, 1);
    photoError('');
    drawShots(photos.length ? 'Photo removed. ' + photos.length + ' left.' : 'Photo removed. No photos on this listing.');
    var next = shotList.querySelectorAll('[data-remove]')[Math.min(at, photos.length - 1)];
    (next || fileInput).focus();
  });

  /* Photos can also be dropped onto the tiles */
  ['dragenter', 'dragover'].forEach(function (name) {
    shots.addEventListener(name, function (event) {
      if (!event.dataTransfer || Array.prototype.indexOf.call(event.dataTransfer.types || [], 'Files') < 0) return;
      event.preventDefault();
      shots.classList.add('is-over');
    });
  });
  ['dragleave', 'drop'].forEach(function (name) {
    shots.addEventListener(name, function (event) {
      shots.classList.remove('is-over');
      if (name === 'drop' && event.dataTransfer && event.dataTransfer.files.length) {
        event.preventDefault();
        addFiles(event.dataTransfer.files);
      }
    });
  });

  function check() {
    var firstBad = null;
    RULES.forEach(function (rule) {
      var input = document.getElementById(rule.input);
      var good = rule.ok(input.value.trim());
      setError(rule, good ? '' : rule.message);
      if (!good && !firstBad) firstBad = input;
    });
    return firstBad;
  }

  function showFormError(message) {
    errorBox.innerHTML = PH.icon('warn') + '<div><p class="notice-title">The listing was not sent</p><p>' + PH.esc(message) + '</p></div>';
    errorBox.hidden = false;
    errorBox.setAttribute('tabindex', '-1');
    errorBox.focus();
  }

  function setSending(on) {
    sending = on;
    PH.busy(on);
    button.setAttribute('aria-busy', on ? 'true' : 'false');
    button.textContent = on ? 'Sending…' : 'Send for review';
  }

  var MAIL = '<a href="mailto:partner@parthunter.ae" translate="no">partner@parthunter.ae</a>';

  function showDone(saved, photoCount, photosDropped) {
    form.hidden = true;
    var done = document.createElement('div');
    done.className = 'done';
    done.id = 'sellDone';
    done.setAttribute('tabindex', '-1');
    if (saved) {
      done.innerHTML =
        '<div class="done-head"><svg class="done-tick" viewBox="0 0 36 36" aria-hidden="true" focusable="false"><circle cx="18" cy="18" r="16"/><path d="M11 18.5l5 5 9.5-10"/></svg>' +
        '<h2 class="h2">Listing received</h2></div>' +
        '<p>Every listing is checked before it goes live' + (photoCount ? ', and so ' + (photoCount === 1 ? 'is your photo' : 'are your ' + photoCount + ' photos') : '') +
        '. Once yours is approved, it shows in search as a card with a white edge and a link to contact you.</p>' +
        (photosDropped ? '<p id="sellPhotoNote">Your photos could not be saved, so the listing was sent without them. To add them, email them to ' + MAIL + '.</p>' : '') +
        '<p class="small muted">To change or remove it, email ' + MAIL + '.</p>' +
        '<div><button class="btn btn-line" type="button" data-act="again">List another part</button></div>';
    } else {
      done.innerHTML =
        '<div class="done-head">' + PH.icon('warn') + '<h2 class="h2">Your listing was not saved</h2></div>' +
        '<p>Listings cannot be stored right now. Email the details to ' + MAIL + ' and we will add it by hand.</p>' +
        '<div><button class="btn btn-line" type="button" data-act="again">Back to the form</button></div>';
    }
    area.appendChild(done);
    PH.enter(done);
    done.focus({ preventScroll: true });
    if (done.getBoundingClientRect().top < 0) done.scrollIntoView({ behavior: PH.reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  }

  /* On leaving the price box, the number is written back the way buyers will see it:
     "3.500" becomes "3,500". A seller who meant something else sees it before sending. */
  var priceInput = document.getElementById('lPrice');
  priceInput.addEventListener('blur', function () {
    var n = readPrice(priceInput.value);
    if (n !== null) priceInput.value = PH.money(n);
  });

  form.addEventListener('input', function (event) {
    dirty = true;
    RULES.forEach(function (rule) {
      if (event.target.id !== rule.input) return;
      var field = document.getElementById(rule.field);
      if (field.hasAttribute('data-invalid') && rule.ok(event.target.value.trim())) setError(rule, '');
    });
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (sending) return;
    errorBox.hidden = true;
    var firstBad = check();
    if (firstBad) { firstBad.focus(); return; }

    var value = function (id) { return document.getElementById(id).value.trim(); };

    setSending(true);
    /* Photos still being shrunk are waited for, so none is left behind */
    queue.then(function () {
      var payload = {
        title: value('lTitle'),
        car: value('lCar'),
        price: value('lPrice'),
        condition: value('lCondition'),
        contact: value('lContact'),
        link: value('lLink'),
        description: value('lDesc'),
        photos: photos.map(function (photo) { return { full: photo.full, thumb: photo.thumb }; })
      };
      return fetch('/api/submit-listing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, status: res.status, data: data }; });
    }).then(function (result) {
      if (!result.ok) {
        showFormError(PH.clean(result.data && result.data.error) ||
          (result.status === 413 ? 'The photos are too large to send together. Remove one and try again.' : 'Something went wrong on PartHunter\u2019s side. Try again in a moment.'));
        return;
      }
      dirty = false;
      showDone(!result.data.note, Number(result.data.photos) || 0, !!result.data.photosDropped || (!!result.data.note && photos.length > 0));
      PH.lock();
    }).catch(function () {
      showFormError('The listing could not be sent. Check your connection and try again.');
    }).then(function () {
      setSending(false);
    });
  });

  area.addEventListener('click', function (event) {
    var again = event.target.closest ? event.target.closest('[data-act="again"]') : null;
    if (!again) return;
    var done = document.getElementById('sellDone');
    var wasSaved = done && done.querySelector('.done-tick');
    if (done) done.remove();
    if (wasSaved) { form.reset(); clearPhotos(); }
    form.hidden = false;
    document.getElementById('lTitle').focus();
  });

  /* Do not lose a half-written listing to a stray tap on a link. */
  window.addEventListener('beforeunload', function (event) {
    if (!dirty || sending) return;
    event.preventDefault();
    event.returnValue = '';
  });
})();
