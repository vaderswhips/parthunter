// api/part.js: one part's own page, at /part/<name> (see the rewrites in vercel.json).
// Written by the server so a search engine can read it, and saved by the CDN so it is not
// worked out again for every visitor. The page sends the buyer on to the shop or the seller.

import { loadCatalogue, typeOf, carOf, matching, forCar, SITE } from './_catalogue.js';
import { tagged, esc, page, send, jsonLd, priceHtml, money, photo, cardHtml, crumbsHtml, crumbsLd, clock, listedOn, CACHE_PAGE, CACHE_BRIEF, ICON_OUT, ICON_SHARE } from './_html.js';

function goLabel(item) {
  if (item.kind !== 'private') return 'View at shop';
  if (item.contact === 'whatsapp') return 'WhatsApp seller';
  if (item.contact === 'email') return 'Email seller';
  if (item.contact === 'phone') return 'Call seller';
  return 'Seller’s photos or ad';
}

function missing(res, failed) {
  const body = `<main id="main"><section class="page-hero"><div class="wrap"><h1 class="display">${failed ? 'The parts did not load.' : 'This part is no longer listed.'}</h1>
<p class="lead">${failed ? 'The shops could not be reached just now. Try again in a minute.' : 'It was sold, removed by the seller, or the shop took it off their store.'}</p>
<div class="page-hero-actions"><a class="pill pill-red pill-lg" href="/">Search all parts<span class="pill-ic">${ICON_OUT}</span></a><a class="pill pill-ghost pill-lg" href="/parts">Browse by type or car</a></div></div></section></main>`;
  send(res, failed ? 503 : 404, page({ title: failed ? 'Parts did not load | PartHunter' : 'Part no longer listed | PartHunter', description: 'This part is not listed on PartHunter right now.', path: '/parts', body, noindex: true }), failed ? 'no-store' : CACHE_BRIEF);
}

export default async function handler(req, res) {
  const slug = String((req.query && req.query.slug) || '').slice(0, 300);
  let cat;
  try { cat = await loadCatalogue(); }
  catch (e) { console.error('part: catalogue failed', e); return missing(res, true); }
  const item = slug ? cat.items.find(i => i.slug === slug) : null;
  if (!item) return missing(res, cat.failed);

  const isPrivate = item.kind === 'private';
  const type = typeOf(item);
  const car = carOf(item);
  const path = item.page;

  // ---- photo ----
  let media;
  if (isPrivate && item.photos.length) {
    const shots = item.photos;
    media = `<div class="quick-shots"><div class="quick-photo plate plate-photo"><img id="partShot" src="${esc(shots[0].url)}" alt="Photo 1 of ${shots.length} from the seller" width="720" height="540" fetchpriority="high" decoding="async"></div>` +
      (shots.length > 1 ? `<ul class="quick-thumbs" role="list">${shots.map((s, i) => `<li><button class="quick-thumb" type="button" data-shot="${esc(s.url)}"${i === 0 ? ' aria-current="true"' : ''} aria-label="Show photo ${i + 1} of ${shots.length}"><img src="${esc(s.thumb)}" alt="" width="96" height="96" decoding="async"></button></li>`).join('')}</ul>` : '') + '</div>';
  } else {
    const pic = photo(item.img, 480);
    media = `<div class="quick-photo plate">${pic ? `<img src="${esc(pic.src)}"${pic.srcset ? ` srcset="${esc(pic.srcset)}"` : ''} alt="${esc(item.title)}" width="480" height="360" fetchpriority="high" decoding="async">` : 'No photo'}</div>`;
  }

  // ---- facts and actions ----
  const chips = [];
  if (item.condition) chips.push(`<span class="chip">${esc(item.condition)}</span>`);
  chips.push(isPrivate ? '<span class="chip chip-amber">Private seller</span>' : `<span class="chip ${item.available ? 'chip-live' : 'chip-out'}">${item.available ? 'In stock' : 'Sold out'}</span>`);
  const newTab = !(isPrivate && (item.contact === 'email' || item.contact === 'phone'));
  const read = clock(cat.readAt);
  const small = isPrivate
    ? `You deal with the seller directly. PartHunter takes no cut.${listedOn(item.listed) ? ' ' + esc(listedOn(item.listed)) + '.' : ''}`
    : `You buy from ${esc(item.seller)} on their own store. PartHunter takes no cut.${read ? ` Price and stock were read from the shop at ${esc(read)} UAE time${cat.stale ? ', the last time it could be reached' : ''}.` : ''}`;

  // What the outbound links tell the click counter (see app.js and api/click.js)
  const out = ` data-out="${isPrivate ? 'private' : 'shop'}" data-out-seller="${esc(item.seller)}" data-out-page="${esc(path)}"`;

  // ---- more like this: same type for the same car, then same type, then same car ----
  const pools = [];
  if (type && car) pools.push(matching(cat.items, `${type.q} ${car.code}`));
  if (type) pools.push(matching(cat.items, type.q));
  if (car) pools.push(forCar(cat.items, car));
  const seen = new Set([item.key]);
  const more = [];
  for (const pool of pools) for (const other of pool) {
    if (more.length >= 8) break;
    if (!seen.has(other.key)) { seen.add(other.key); more.push(other); }
  }

  const trail = [{ name: 'Parts', path: '/parts' }];
  if (type) trail.push({ name: type.label, path: `/parts/${type.slug}` });
  if (type && car && matching(cat.items, `${type.q} ${car.code}`).filter(i => forCar([i], car).length).length >= 3) trail.push({ name: car.label, path: `/parts/${type.slug}/${car.code}` });
  trail.push({ name: item.title, path });

  const links = [];
  if (type) links.push(`<a class="chip-link" href="/parts/${type.slug}">All ${esc(type.label.toLowerCase())}</a>`);
  if (car) links.push(`<a class="chip-link" href="/parts/for/${car.code}">Parts for ${esc(car.label)}</a>`);
  links.push('<a class="chip-link" href="/parts">Every type and car</a>');

  const body = `<main id="main" class="part-main"><div class="wrap">
${crumbsHtml(trail)}
<article class="part">
<div class="part-media">${media}</div>
<div class="part-info">
<p class="quick-facts">${chips.join('')}</p>
<h1 class="part-title">${esc(item.title)}</h1>
<p class="quick-seller">${esc(item.seller)}</p>
${item.note ? `<p class="quick-note-text">${esc(item.note)}</p>` : ''}
<p class="quick-price row-price">${priceHtml(item).replace(/^<span class="row-price[^"]*">|<\/span>$/g, '')}</p>
<div class="quick-actions">
${item.url ? `<a class="pill pill-red pill-lg quick-go" href="${esc(isPrivate ? item.url : tagged(item.url))}"${newTab ? ` target="_blank" rel="${isPrivate ? 'noopener noreferrer' : 'noopener'}"` : ''}${out}>${goLabel(item)}${newTab ? '<span class="sr-only"> (opens in a new tab)</span>' : ''}<span class="pill-ic">${ICON_OUT}</span></a>` : ''}
<button class="quick-share needs-js" type="button" data-share="${esc(SITE + path)}" aria-label="Share this part">${ICON_SHARE}</button>
</div>
${isPrivate && item.extra ? `<p class="part-extra"><a href="${esc(item.extra)}" target="_blank" rel="noopener noreferrer"${out}>Seller’s photos or ad<span class="sr-only"> (opens in a new tab)</span></a></p>` : ''}
<p class="quick-small">${small}</p>
</div>
</article>
${more.length ? `<section class="part-more" aria-labelledby="moreTitle"><h2 class="h2" id="moreTitle">More like this</h2><div class="results-body"><ul class="result-list">${more.map(m => cardHtml(m)).join('')}</ul></div></section>` : ''}
<p class="chip-links">${links.join('')}</p>
</div></main>`;

  // ---- what search engines read ----
  const priceText = item.price === null ? '' : `${item.from ? 'From ' : ''}AED ${money(item.price)}`;
  const state = isPrivate ? 'from a private seller in the UAE' : `at ${item.seller}, ${item.available ? 'in stock' : 'sold out right now'}`;
  const description = `${item.title}${priceText ? `. ${priceText}` : ''} ${state}. See it on PartHunter and go straight to the ${isPrivate ? 'seller' : 'shop'}.`.slice(0, 300);
  const product = { '@context': 'https://schema.org', '@type': 'Product', name: item.title, url: SITE + path };
  const image = isPrivate && item.photos.length ? item.photos.map(p => p.url) : (item.img ? [String(item.img).replace(/^http:/, 'https:')] : null);
  if (image) product.image = image;
  if (item.price !== null) {
    const offer = {
      '@type': item.from ? 'AggregateOffer' : 'Offer', priceCurrency: 'AED',
      availability: `https://schema.org/${item.available ? 'InStock' : 'OutOfStock'}`,
      url: SITE + path
    };
    if (item.from) offer.lowPrice = item.price.toFixed(2); else offer.price = item.price.toFixed(2);
    if (item.condition === 'New') offer.itemCondition = 'https://schema.org/NewCondition';
    else if (item.condition === 'Used') offer.itemCondition = 'https://schema.org/UsedCondition';
    if (!isPrivate) offer.seller = { '@type': 'Organization', name: item.seller };
    product.offers = offer;
  }

  const title = `${item.title} | ${isPrivate ? 'Private seller' : item.seller} | PartHunter`;
  send(res, 200, page({
    title, ogTitle: item.title, description, path, body,
    head: jsonLd(product) + jsonLd(crumbsLd(trail)),
    ogImage: image ? image[0] : null,
    scripts: ['part.js']
  }), CACHE_PAGE);
}
