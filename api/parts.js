// api/parts.js: the category pages (see the rewrites in vercel.json).
//   /parts                 every part type and car that has parts listed right now
//   /parts/coilovers       one part type
//   /parts/for/f30         one car or engine
//   /parts/coilovers/f30   one part type for one car
//   /sitemap-live.xml      the list of every page, for search engines (api/_sitemap.js)
// Written by the server so search engines can read them. Every card links to the part's own page.

import { loadCatalogue, categories, matching, forCar, sellerNames, TYPES, CARS, SITE } from './_catalogue.js';
import { esc, page, send, jsonLd, cardHtml, crumbsHtml, crumbsLd, CACHE_PAGE, CACHE_BRIEF, ICON_OUT } from './_html.js';

import { sendSitemap } from './_sitemap.js';

const SHOWN = 120;

function notFound(res, failed) {
  const body = `<main id="main"><section class="page-hero"><div class="wrap"><h1 class="display">${failed ? 'The parts did not load.' : 'No page here.'}</h1>
<p class="lead">${failed ? 'The shops could not be reached just now. Try again in a minute.' : 'That part type or car is not one PartHunter has a page for.'}</p>
<div class="page-hero-actions"><a class="pill pill-red pill-lg" href="/">Search all parts<span class="pill-ic">${ICON_OUT}</span></a><a class="pill pill-ghost pill-lg" href="/parts">Browse by type or car</a></div></div></section></main>`;
  send(res, failed ? 503 : 404, page({ title: 'Page not found | PartHunter', description: 'This page is not on PartHunter.', path: '/parts', body, noindex: true }), failed ? 'no-store' : CACHE_BRIEF);
}

const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

function chips(title, links) {
  if (!links.length) return '';
  return `<section class="cat-links" aria-label="${esc(title)}"><h2 class="cat-links-title">${esc(title)}</h2><p class="chip-links">${links.map(l => `<a class="chip-link" href="${esc(l.path)}">${esc(l.name)}${l.count ? ` <span>${l.count}</span>` : ''}</a>`).join('')}</p></section>`;
}

export default async function handler(req, res) {
  if (req.query && req.query.sitemap) return sendSitemap(res);
  const a = String((req.query && req.query.a) || '').toLowerCase().slice(0, 60);
  const b = String((req.query && req.query.b) || '').toLowerCase().slice(0, 60);

  let cat;
  try { cat = await loadCatalogue(); }
  catch (e) { console.error('parts: catalogue failed', e); return notFound(res, true); }
  if (cat.failed) return notFound(res, true);
  const live = categories(cat.items);
  const sellers = sellerNames(cat.shops);
  const hasPrivate = cat.items.some(i => i.kind === 'private');
  const from = `${sellers}${hasPrivate ? ' and private sellers' : ''}`;

  // ---- /parts ----
  if (!a) {
    const trail = [{ name: 'Parts', path: '/parts' }];
    const body = `<main id="main"><section class="page-hero"><div class="wrap">
<h1 class="display">Every part, <span class="display-dim">by type or by car.</span></h1>
<p class="lead">${plural(cat.items.length, 'part is', 'parts are')} listed on PartHunter right now, from ${esc(from)}. Pick a type or a car, or <a href="/">search for the exact part</a>.</p>
</div></section>
<div class="wrap cat-body">
${chips('By part type', live.types.map(t => ({ name: t.label, path: `/parts/${t.slug}`, count: t.count })))}
${chips('By car or engine', live.cars.map(c => ({ name: c.label, path: `/parts/for/${c.code}`, count: c.count })))}
</div></main>`;
    return send(res, 200, page({
      title: 'Car parts in the UAE by type and by car | PartHunter',
      description: `Browse ${plural(cat.items.length, 'car part', 'car parts')} listed in the UAE by part type or by car, with prices in AED and stock from ${from}.`,
      path: '/parts', body, head: jsonLd(crumbsLd(trail))
    }), CACHE_PAGE);
  }

  // ---- which page ----
  let type = null, car = null, items, path;
  if (a === 'for') {
    car = CARS.find(c => c.code === b);
    if (!car) return notFound(res, false);
    items = forCar(cat.items, car);
    path = `/parts/for/${car.code}`;
  } else {
    type = TYPES.find(t => t.slug === a);
    if (!type) return notFound(res, false);
    if (b) {
      car = CARS.find(c => c.code === b);
      if (!car) return notFound(res, false);
      const forThisCar = new Set(forCar(cat.items, car).map(i => i.key));
      items = matching(cat.items, type.q).filter(i => forThisCar.has(i.key));
      path = `/parts/${type.slug}/${car.code}`;
    } else {
      items = matching(cat.items, type.q);
      path = `/parts/${type.slug}`;
    }
  }

  const name = type && car ? `${type.label} for ${car.label}` : type ? type.label : `Parts for ${car.label}`;
  const what = type && car ? `${type.label.toLowerCase()} for the ${car.label}` : type ? type.label.toLowerCase() : `the ${car.label}`;
  const inStock = items.filter(i => i.available).length;
  const searchFor = [type ? type.q : '', car ? car.code : ''].filter(Boolean).join(' ');
  const trail = [{ name: 'Parts', path: '/parts' }];
  if (type) trail.push({ name: type.label, path: `/parts/${type.slug}` });
  if (car) trail.push({ name: car.label, path });
  if (type && !car) trail[trail.length - 1].path = path;

  // ---- related pages ----
  let related = '';
  if (type && !car) related = chips(`${type.label} by car`, live.pairs.filter(p => p.type.slug === type.slug).map(p => ({ name: p.car.label, path: `/parts/${type.slug}/${p.car.code}`, count: p.count })));
  else if (car && !type) related = chips(`${car.label} by part type`, live.pairs.filter(p => p.car.code === car.code).map(p => ({ name: p.type.label, path: `/parts/${p.type.slug}/${car.code}`, count: p.count })));
  else related = chips('See also', [{ name: `All ${type.label.toLowerCase()}`, path: `/parts/${type.slug}` }, { name: `All parts for ${car.label}`, path: `/parts/for/${car.code}` }]);

  let listHtml;
  if (items.length) {
    const shown = items.slice(0, SHOWN);
    listHtml = `<div class="results-body"><ul class="result-list">${shown.map((item, i) => cardHtml(item, i < 2)).join('')}</ul></div>` +
      (items.length > SHOWN ? `<p class="cat-more">Showing the first ${SHOWN} of ${items.length}. <a href="/?q=${encodeURIComponent(searchFor)}">See them all in search</a>, where you can sort by price.</p>` : '');
  } else {
    listHtml = `<div class="state"><p class="state-lead">Nothing listed for this right now.</p><p>Post what you are hunting and sellers can come to you.</p>
<div class="state-actions"><a class="btn btn-action" href="/wanted?part=${encodeURIComponent(name)}">Post a wanted ad</a><a class="btn btn-line" href="/">Search all parts</a></div></div>`;
  }

  const lead = items.length
    ? `${plural(items.length, 'part', 'parts')} listed right now${inStock && inStock !== items.length ? `, ${inStock} in stock` : ''}, from ${esc(from)}. Prices are in AED, read from the seller.`
    : '';
  const body = `<main id="main"><div class="wrap cat-top">
${crumbsHtml(trail)}
<h1 class="h2 cat-title">${esc(name)}</h1>
${lead ? `<p class="lead">${lead} <a href="/?q=${encodeURIComponent(searchFor)}">Sort and filter these in search</a>.</p>` : ''}
</div>
<div class="wrap cat-body">
${listHtml}
${related}
</div></main>`;

  const list = { '@context': 'https://schema.org', '@type': 'ItemList', name, numberOfItems: items.length, itemListElement: items.slice(0, 30).map((item, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + item.page, name: item.title })) };
  send(res, 200, page({
    title: `${name} in the UAE: prices and stock | PartHunter`,
    ogTitle: `${name} in the UAE`,
    description: items.length
      ? `${plural(items.length, 'listing', 'listings')} for ${what} in the UAE, from ${from}. Prices in AED and stock, then straight to the seller.`
      : `${name} in the UAE on PartHunter.`,
    path, body, noindex: !items.length,
    head: jsonLd(crumbsLd(trail)) + (items.length ? jsonLd(list) : '')
  }), items.length ? CACHE_PAGE : CACHE_BRIEF);
}
