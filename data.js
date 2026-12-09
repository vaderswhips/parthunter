/* The catalogue: loads shop stock and approved private listings,
   searches them in the browser, and draws a result row. */
(function () {
  'use strict';

  var PH = window.PH = window.PH || {};

  /* ---------- reading the feeds ---------- */

  function parsePrice(value) {
    if (typeof value === 'number') return value > 0 ? value : null;
    if (value == null) return null;
    var n = parseFloat(String(value).replace(/[^\d.]/g, ''));
    return isNaN(n) || n <= 0 ? null : n;
  }

  function webUrl(value) {
    if (!value) return null;
    var url = String(value).trim();
    return /^https?:\/\/\S+$/i.test(url) ? url : null;
  }

  /* A web address, an email link or a phone link. Anything else is not a link. */
  function safeUrl(value) {
    if (!value) return null;
    var url = String(value).trim();
    if (webUrl(url) || /^mailto:[^\s]+@[^\s]+$/i.test(url) || /^tel:\+\d{8,15}$/.test(url)) return url;
    return null;
  }

  /* A part's own page on PartHunter, as the server names it */
  function pagePath(value) {
    return typeof value === 'string' && /^\/part\/[A-Za-z0-9%._~-]+$/.test(value) ? value : null;
  }

  /* A link to a shop's store carries a tag, so the shop's own visitor numbers show the visit came from PartHunter */
  function tagged(url) {
    if (!url || !/^https?:\/\//i.test(url) || /[?&]utm_source=/i.test(url)) return url;
    var hash = url.indexOf('#');
    var base = hash > -1 ? url.slice(0, hash) : url;
    return base + (base.indexOf('?') > -1 ? '&' : '?') + 'utm_source=parthunter&utm_medium=referral' + (hash > -1 ? url.slice(hash) : '');
  }

  /* What an outbound link tells the click counter (see app.js) */
  function outAttrs(item) {
    return ' data-out="' + (item.kind === 'private' ? 'private' : 'shop') + '" data-out-seller="' + PH.esc(item.seller) + '"' +
      (item.page ? ' data-out-page="' + PH.esc(item.page) + '"' : '');
  }

  function contactKind(url) {
    if (!url) return null;
    if (/^mailto:/i.test(url)) return 'email';
    if (/^tel:/i.test(url)) return 'phone';
    if (/^https:\/\/wa\.me\//i.test(url)) return 'whatsapp';
    return 'link';
  }

  function fromShop(p, index) {
    var title = PH.clean(p.n);
    var seller = PH.clean(p.src) || 'Shop';
    return {
      key: 's:' + (p.url || index),
      kind: 'shop',
      title: title,
      seller: seller,
      price: parsePrice(p.price),
      from: p.from === true,
      /* The feed leaves the condition empty for things that are not parts, such as tuning */
      condition: typeof p.condition === 'string' ? PH.clean(p.condition) : 'New',
      available: p.available !== false,
      img: p.img || null,
      url: safeUrl(p.url),
      out: tagged(safeUrl(p.url)),
      page: pagePath(p.page),
      note: '',
      listed: null,
      order: index,
      tokens: tokensOf(title),
      sellerTokens: tokensOf(seller)
    };
  }

  function fromListing(l, index) {
    var title = PH.clean(l.n);
    var fit = PH.clean(l.fit);
    var url = safeUrl(l.url);
    var extra = webUrl(l.link);
    /* The seller's own photos, the ones kept when the listing was approved. The first is on the card. */
    var shots = (Array.isArray(l.photos) ? l.photos : []).map(function (p) {
      var full = p && /^https:\/\/\S+$/i.test(String(p.url)) ? String(p.url) : null;
      var small = p && /^https:\/\/\S+$/i.test(String(p.thumb)) ? String(p.thumb) : null;
      return full && small ? { url: full, thumb: small } : null;
    }).filter(Boolean).slice(0, 4);
    return {
      key: 'p:' + (l.id || index) + ':' + title,
      kind: 'private',
      title: fit ? title + ' - ' + fit : title,
      seller: 'Private seller',
      price: parsePrice(l.price),
      from: false,
      condition: PH.clean(l.condition) || 'Used',
      available: true,
      img: shots.length ? shots[0].thumb : null,
      photos: shots,
      url: url,
      out: url,
      page: pagePath(l.page),
      contact: contactKind(url),
      /* The seller's own link to photos or an ad, shown beside the contact link */
      extra: extra && extra !== url ? extra : null,
      note: PH.clean(l.note),
      listed: l.listed || null,
      order: index,
      tokens: tokensOf(title + ' ' + fit + ' ' + PH.clean(l.note)),
      sellerTokens: []
    };
  }

  function getJSON(url) {
    /* The first read of each feed was started before the page was drawn (see theme.js). A retry asks again. */
    var early = window.PHearly && window.PHearly[url];
    if (early) window.PHearly[url] = null;
    return (early || fetch(url)).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  var loading = null;

  /* Resolves with { items, shops, privateCount, shopCount, readAt }. Rejects only if shop stock cannot be read at all. */
  function load() {
    if (loading) return loading;
    PH.busy(true);
    var shopsReq = getJSON('/api/shops');
    var listingsReq = getJSON('/api/listings').catch(function () { return { products: [] }; });
    loading = Promise.all([shopsReq, listingsReq]).then(function (parts) {
      var shopData = parts[0] || {};
      var listData = parts[1] || {};
      var shopItems = (Array.isArray(shopData.products) ? shopData.products : []).filter(function (p) { return p && p.n; }).map(fromShop);
      var privateItems = (Array.isArray(listData.products) ? listData.products : []).filter(function (l) { return l && l.n; }).map(fromListing);

      var counts = Object.create(null);
      shopItems.forEach(function (item) { counts[item.seller] = (counts[item.seller] || 0) + 1; });
      var shops = Object.keys(counts).map(function (name) { return { name: name, count: counts[name] }; })
        .sort(function (a, b) { return b.count - a.count; });

      PH.busy(false);
      return {
        items: shopItems.concat(privateItems),
        shops: shops,
        shopCount: shopItems.length,
        privateCount: privateItems.length,
        /* When the shops' stores were read, as the server reports it */
        readAt: typeof shopData.readAt === 'string' ? shopData.readAt : null
      };
    }, function (error) {
      PH.busy(false);
      loading = null;
      throw error;
    });
    return loading;
  }

  /* ---------- search ---------- */

  function table(entries) {
    var map = Object.create(null);
    Object.keys(entries).forEach(function (key) { map[key] = entries[key]; });
    return map;
  }
  var ALIASES = table({
    fiber: 'fibre', rim: 'wheel', rims: 'wheel', alloys: 'wheel', alloy: 'wheel',
    grill: 'grille', grills: 'grille', tire: 'tyre', tires: 'tyre'
  });
  var STOP = table({ 'for': 1, the: 1, a: 1, an: 1, and: 1, my: 1, 'with': 1, 'in': 1, of: 1, to: 1, on: 1, aed: 1, dhs: 1, dh: 1 });
  var CHASSIS_FAMILY = /^[a-z]\d{1,2}x$/;

  function normalise(token) {
    if (ALIASES[token]) return ALIASES[token];
    if (token.length > 3 && /[a-z]s$/.test(token) && !/ss$/.test(token)) token = token.slice(0, -1);
    return ALIASES[token] || token;
  }

  function split(text) {
    return String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  }

  function tokensOf(text) {
    var seen = Object.create(null);
    var out = [];
    split(text).forEach(function (raw) {
      var token = normalise(raw);
      if (!seen[token]) { seen[token] = 1; out.push(token); }
    });
    return out;
  }

  function queryTokens(text) {
    var seen = Object.create(null);
    var out = [];
    split(text).forEach(function (raw) {
      if (STOP[raw]) return;
      var token = normalise(raw);
      if (!seen[token]) { seen[token] = 1; out.push(token); }
    });
    return out;
  }

  function family(pattern, token) {
    return pattern.length === token.length &&
      pattern.slice(0, -1) === token.slice(0, -1) &&
      /\d/.test(token.slice(-1));
  }

  /* 3 exact, 2 chassis family (F30 finds F3x and the reverse), 1 starts-with, 0 no match */
  function tokenScore(q, t) {
    if (q === t) return 3;
    if (CHASSIS_FAMILY.test(t) && family(t, q)) return 2;
    if (CHASSIS_FAMILY.test(q) && family(q, t)) return 2;
    if (q.length >= 3 && t.length > q.length && t.indexOf(q) === 0) return 1;
    return 0;
  }

  function bestScore(q, tokens) {
    var best = 0;
    for (var i = 0; i < tokens.length && best < 3; i++) {
      var s = tokenScore(q, tokens[i]);
      if (s > best) best = s;
    }
    return best;
  }

  /* Every word must match. Returns 0 when the item does not match. */
  function scoreItem(item, tokens, titleOnly) {
    var total = 0;
    for (var i = 0; i < tokens.length; i++) {
      var s = bestScore(tokens[i], item.tokens);
      if (!s && !titleOnly) s = bestScore(tokens[i], item.sellerTokens) ? 1 : 0;
      if (!s) return 0;
      total += s;
    }
    return total;
  }

  var PART_TYPES = [
    ['Coilovers', 'coilover'], ['Carbon fibre', 'carbon fibre'], ['Spoilers', 'spoiler'], ['Downpipes', 'downpipe'],
    ['Intakes', 'intake'], ['Wheels', 'wheel'], ['Exhausts', 'exhaust'], ['Grilles', 'grille'],
    ['Mirror caps', 'mirror cap'], ['Charge pipes', 'charge pipe'], ['Diffusers', 'diffuser'], ['Front lips', 'front lip'],
    ['Side skirts', 'side skirt'], ['Brakes', 'brake'], ['Turbos', 'turbo'], ['Intercoolers', 'intercooler'],
    ['Injectors', 'injector'], ['Tuning', 'tuning']
  ];

  function defaultRank(item) {
    if (item.kind === 'shop') return item.available ? 0 : 2;
    return 1;
  }

  /* opts: { q, stock, max, sort }. Returns the matching items in display order. */
  function search(items, opts) {
    var tokens = queryTokens(opts.q);
    var max = opts.max > 0 ? opts.max : null;
    var rows = [];

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (opts.stock && !item.available) continue;
      if (max !== null && (item.price === null || item.price > max)) continue;
      var score = 0;
      if (tokens.length) {
        score = scoreItem(item, tokens, false);
        if (!score) continue;
        if (item.available) score += 0.5;
        if (item.kind === 'shop') score += 0.25;
      }
      rows.push({ item: item, score: score, index: i });
    }

    var sort = opts.sort;
    rows.sort(function (a, b) {
      if (sort === 'low' || sort === 'high') {
        var pa = a.item.price, pb = b.item.price;
        if (pa === null && pb === null) return a.index - b.index;
        if (pa === null) return 1;
        if (pb === null) return -1;
        if (pa !== pb) return sort === 'low' ? pa - pb : pb - pa;
        return a.index - b.index;
      }
      if (tokens.length) {
        if (b.score !== a.score) return b.score - a.score;
        return a.index - b.index;
      }
      var ra = defaultRank(a.item), rb = defaultRank(b.item);
      if (ra !== rb) return ra - rb;
      return a.index - b.index;
    });

    return rows.map(function (row) { return row.item; });
  }

  function count(items, q, titleOnly) {
    var tokens = queryTokens(q);
    if (!tokens.length) return 0;
    var n = 0;
    for (var i = 0; i < items.length; i++) if (scoreItem(items[i], tokens, titleOnly)) n++;
    return n;
  }

  /* Wraps the words of a title that matched the search in <mark>, so it is clear why a row is there.
     Two matched words with one space between them are marked as one run. */
  function highlight(text, tokens) {
    var esc = PH.esc;
    if (!tokens || !tokens.length) return esc(text);
    return String(text).split(/([\p{L}\p{N}]+)/u).map(function (piece, i) {
      if (i % 2 === 0) return esc(piece);
      var word = normalise(piece.toLowerCase());
      for (var t = 0; t < tokens.length; t++) {
        if (tokenScore(tokens[t], word)) return '<mark>' + esc(piece) + '</mark>';
      }
      return esc(piece);
    }).join('').replace(/<\/mark> <mark>/g, ' ');
  }


  /* Part types that really are listed right now, most stocked first. */
  function partTypes(items, limit) {
    return PART_TYPES.map(function (pair) { return { label: pair[0], q: pair[1], count: count(items, pair[1], true) }; })
      .filter(function (t) { return t.count > 0; })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, limit || 6);
  }

  /* ---------- drawing a row ---------- */

  function photo(src, size) {
    if (!src) return null;
    var url = String(src).replace(/^http:\/\//i, 'https://');
    if (!/^https:\/\//i.test(url)) return null;
    if (/^https:\/\/cdn\.shopify\.com\//i.test(url) || /\/cdn\/shop\//i.test(url)) {
      var join = url.indexOf('?') > -1 ? '&' : '?';
      var px = size || 96;
      return {
        src: url + join + 'width=' + (px * 2),
        srcset: url + join + 'width=' + px + ' 1x, ' + url + join + 'width=' + (px * 2) + ' 2x, ' + url + join + 'width=' + (px * 3) + ' 3x'
      };
    }
    return { src: url, srcset: '' };
  }

  function listedOn(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return 'Listed ' + new Intl.DateTimeFormat('en-AE', { day: 'numeric', month: 'short' }).format(d);
  }

  function rowHTML(item, options) {
    var esc = PH.esc;
    var opts = options || {};
    var isPrivate = item.kind === 'private';
    var classes = 'row' + (isPrivate ? ' is-private' : '') + (!item.available ? ' is-soldout' : '');

    var plate;
    var pic = photo(item.img, 280);
    if (pic) {
      plate = '<span class="plate' + (isPrivate ? ' plate-photo' : '') + '"><img src="' + esc(pic.src) + '"' + (pic.srcset ? ' srcset="' + esc(pic.srcset) + '"' : '') +
        ' alt="" width="280" height="280" decoding="async"' + (opts.eager ? ' fetchpriority="high"' : ' loading="lazy"') + '></span>';
    } else {
      plate = '<span class="plate">No photo</span>';
    }

    var price;
    if (item.price !== null) {
      price = '<span class="row-price">' + (item.from ? '<span class="from">From</span>' : '') +
        '<span class="cur">AED</span>&nbsp;' + PH.money(item.price) + '</span>';
    } else {
      price = '<span class="row-price is-ask">' + (isPrivate ? 'Ask the seller' : 'Ask the shop') + '</span>';
    }

    var stock = isPrivate ? listedOn(item.listed) : (item.available ? 'In stock' : 'Sold out');
    var go = '';
    var newTab = true;
    if (item.url) {
      var goLabel = 'View at shop';
      if (isPrivate) {
        if (item.contact === 'whatsapp') goLabel = 'WhatsApp seller';
        else if (item.contact === 'email') { goLabel = 'Email seller'; newTab = false; }
        else if (item.contact === 'phone') { goLabel = 'Call seller'; newTab = false; }
        else goLabel = 'Seller\u2019s photos or ad';
      }
      go = '<span class="row-go">' + goLabel + PH.icon('out', 'icon-sm') + (newTab ? '<span class="sr-only"> (opens in a new tab)</span>' : '') + '</span>';
    } else {
      go = '<span class="row-go"></span>';
    }

    var inner = plate +
      '<span class="row-main">' +
        '<span class="row-title">' + highlight(item.title, opts.tokens) + '</span>' +
        '<span class="row-seller">' + (isPrivate ? esc(item.seller) : highlight(item.seller, opts.tokens)) + '</span>' +
        (item.note ? '<span class="row-note">' + highlight(item.note, opts.tokens) + '</span>' : '') +
      '</span>' +
      '<span class="row-meta">' + (item.condition ? '<span class="row-cond">' + esc(item.condition) + '</span>' : '') + '<span class="row-stock">' + esc(stock) + '</span></span>' +
      '<span class="row-buy">' + price + go + '</span>';

    var open = item.url
      ? '<a class="row-link" href="' + esc(item.out || item.url) + '"' + (newTab ? ' target="_blank" rel="' + (isPrivate ? 'noopener noreferrer' : 'noopener') + '"' : '') + outAttrs(item) + '>'
      : '<div class="row-link">';
    var close = item.url ? '</a>' : '</div>';

    /* A private seller who also gave a link to photos or an ad gets it as a second link under the row */
    var extra = isPrivate && item.extra
      ? '<a class="row-extra" href="' + esc(item.extra) + '" target="_blank" rel="noopener noreferrer"' + outAttrs(item) + '>Seller\u2019s photos or ad' + PH.icon('out', 'icon-sm') + '<span class="sr-only"> (opens in a new tab)</span></a>'
      : '';

    return '<li class="' + classes + '" data-key="' + esc(item.key) + '">' + open + inner + close + extra + '</li>';
  }

  PH.photo = photo;
  PH.outAttrs = outAttrs;

  PH.catalogue = {
    load: load,
    search: search,
    count: count,
    partTypes: partTypes,
    queryTokens: queryTokens
  };
  PH.rowHTML = rowHTML;
})();
