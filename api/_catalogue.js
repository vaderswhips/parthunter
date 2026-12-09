// api/_catalogue.js: every part PartHunter lists, in one shape, for the pages the server writes.
// (Files starting with "_" in api/ are helpers, not endpoints.)
//
// Shop stock comes from the saved copy of the shops' feeds (_shops.js), private listings from
// the approved listings. Matching uses the same rules as the search box (_match.js).

import { cachedShops } from './_shops.js';
import { configured, loadListings } from './_db.js';
import { publicListing, slugify } from './_listing.js';
import { tokensOf, queryTokens, scoreItem, PART_TYPES } from './_match.js';

export const SITE = 'https://parthunter.ae';

// Part types, each with its own page: /parts/coilovers
export const TYPES = PART_TYPES.map(([label, q]) => ({ label, q, slug: slugify(label) }));

// Cars and engines people search by, each with its own page when parts for it are listed:
// /parts/for/f30 and /parts/coilovers/f30. A code with nothing listed gets no page.
export const CARS = [
  ['e30', 'BMW E30 3 Series'], ['e36', 'BMW E36 3 Series'], ['e46', 'BMW E46 3 Series'], ['e60', 'BMW E60 5 Series'],
  ['e90', 'BMW E90 3 Series'], ['e92', 'BMW E92 3 Series'], ['f10', 'BMW F10 5 Series'], ['f20', 'BMW F20 1 Series'],
  ['f22', 'BMW F22 2 Series'], ['f30', 'BMW F30 3 Series'], ['f32', 'BMW F32 4 Series'], ['f33', 'BMW F33 4 Series Convertible'],
  ['f06', 'BMW F06 6 Series Gran Coupe'], ['f12', 'BMW F12 6 Series Convertible'], ['f13', 'BMW F13 6 Series'],
  ['f80', 'BMW F80 M3'], ['f82', 'BMW F82 M4'], ['f83', 'BMW F83 M4 Convertible'], ['f87', 'BMW F87 M2'], ['f90', 'BMW F90 M5'],
  ['f91', 'BMW F91 M8 Convertible'], ['f92', 'BMW F92 M8'], ['f93', 'BMW F93 M8 Gran Coupe'], ['f97', 'BMW F97 X3 M'], ['f98', 'BMW F98 X4 M'],
  ['g01', 'BMW G01 X3'], ['g05', 'BMW G05 X5'], ['g14', 'BMW G14 8 Series Convertible'], ['g15', 'BMW G15 8 Series'], ['g16', 'BMW G16 8 Series Gran Coupe'],
  ['g20', 'BMW G20 3 Series'], ['g21', 'BMW G21 3 Series Touring'], ['g22', 'BMW G22 4 Series'], ['g26', 'BMW G26 4 Series Gran Coupe'],
  ['g29', 'BMW G29 Z4'], ['g30', 'BMW G30 5 Series'], ['g42', 'BMW G42 2 Series'], ['g60', 'BMW G60 5 Series'],
  ['g80', 'BMW G80 M3'], ['g81', 'BMW G81 M3 Touring'], ['g82', 'BMW G82 M4'], ['g83', 'BMW G83 M4 Convertible'], ['g87', 'BMW G87 M2'], ['g90', 'BMW G90 M5'],
  ['b48', 'BMW B48 engine'], ['b58', 'BMW B58 engine'], ['n54', 'BMW N54 engine'], ['n55', 'BMW N55 engine'], ['s55', 'BMW S55 engine'], ['s58', 'BMW S58 engine'],
  ['a90', 'Toyota GR Supra A90'], ['a91', 'Toyota GR Supra A91'],
  ['r34', 'Nissan Skyline R34'], ['r35', 'Nissan GT-R R35'], ['s14', 'Nissan Silvia S14'], ['s15', 'Nissan Silvia S15'], ['z34', 'Nissan 370Z Z34'],
  ['mk7', 'Volkswagen Golf Mk7'], ['mk8', 'Volkswagen Golf Mk8'], ['w205', 'Mercedes C-Class W205'], ['w213', 'Mercedes E-Class W213'],
  ['991', 'Porsche 911 (991)'], ['992', 'Porsche 911 (992)']
].map(([code, label]) => ({ code, label }));

function number(price) {
  if (price == null || price === '') return null;
  const n = typeof price === 'number' ? price : parseFloat(String(price).replace(/,/g, ''));
  return isFinite(n) && n > 0 ? n : null;
}

function fromShop(p) {
  const slug = decodeURIComponent(String(p.page || '').replace(/^\/part\//, ''));
  return {
    key: 's:' + p.url, kind: 'shop', slug, page: p.page, title: String(p.n || '').trim(), seller: p.src || 'Shop',
    price: number(p.price), from: p.from === true, condition: typeof p.condition === 'string' ? p.condition : 'New',
    available: p.available !== false, img: p.img || null, photos: [], url: p.url, contact: null, extra: null,
    note: '', listed: null,
    tokens: tokensOf(p.n), sellerTokens: tokensOf(p.src)
  };
}

function fromListing(l) {
  const out = publicListing(l);
  const title = out.fit ? `${out.n} - ${out.fit}` : out.n;
  return {
    key: 'p:' + l.id, kind: 'private', slug: String(out.page || '').replace(/^\/part\//, ''), page: out.page, title, seller: 'Private seller',
    price: number(out.price), from: false, condition: out.condition || 'Used', available: true,
    img: out.img, photos: out.photos || [], url: out.url, contact: out.contact, extra: out.link || null,
    note: out.note || '', listed: out.listed,
    tokens: tokensOf(`${out.n} ${out.fit} ${out.note}`), sellerTokens: []
  };
}

// One approved listing as a catalogue item (used when it is approved, to check part alerts).
export const privateItem = fromListing;

// Gives { items, shops, readAt, stale, failed }. failed: shop stock could not be read at all.
export async function loadCatalogue() {
  const [feed, listings] = await Promise.all([
    cachedShops().catch(e => ({ products: [], shops: [], errors: [String(e && e.message)], readAt: null })),
    configured ? loadListings('listings:approved').catch(() => []) : []
  ]);
  const shopItems = (feed.products || []).filter(p => p && p.n && p.page).map(fromShop);
  const privateItems = listings.filter(l => l && l.id && l.title).map(fromListing).filter(i => i.page);
  return {
    items: shopItems.concat(privateItems),
    shops: (feed.shops || []).filter(s => s.count > 0),
    readAt: feed.readAt || null,
    stale: !!feed.stale,
    failed: !shopItems.length && !!(feed.errors && feed.errors.length)
  };
}

const rank = item => (item.kind === 'shop' ? (item.available ? 0 : 2) : 1);

// Parts whose title matches every word, in stock first. The same rule the search box uses.
export function matching(items, words) {
  const tokens = queryTokens(words);
  if (!tokens.length) return [];
  const rows = [];
  items.forEach((item, index) => {
    const score = scoreItem(item, tokens, true);
    if (score) rows.push({ item, score, index });
  });
  rows.sort((a, b) => rank(a.item) - rank(b.item) || b.score - a.score || a.index - b.index);
  return rows.map(r => r.item);
}

export function typeOf(item) { return TYPES.find(t => scoreItem(item, queryTokens(t.q), true)) || null; }
// The one car a part names outright. A family code (F3x) fits several cars, so it names none.
export function carOf(item) { return CARS.find(c => scoreItem(item, [c.code], true) >= 3) || null; }
export function carsOf(item) { return CARS.filter(c => scoreItem(item, [c.code], true) >= 2); }

// Which category pages exist right now: a type or car needs 1 part, a type for a car needs 3.
export function categories(items) {
  const types = TYPES.map(t => ({ ...t, count: matching(items, t.q).length })).filter(t => t.count > 0).sort((a, b) => b.count - a.count);
  const cars = CARS.map(c => ({ ...c, count: items.filter(i => scoreItem(i, [c.code], true) >= 2).length })).filter(c => c.count > 0).sort((a, b) => b.count - a.count);
  const pairs = [];
  for (const t of types) for (const c of cars) {
    const count = matching(items, `${t.q} ${c.code}`).filter(i => scoreItem(i, [c.code], true) >= 2).length;
    if (count >= 3) pairs.push({ type: t, car: c, count });
  }
  return { types, cars, pairs };
}

// Parts for one car: its code, or its family written with an x (F3x for F30), in the title.
export function forCar(items, car) {
  return items.filter(i => scoreItem(i, [car.code], true) >= 2).sort((a, b) => rank(a) - rank(b));
}

export function sellerNames(shops) {
  const names = shops.map(s => s.name);
  if (!names.length) return 'UAE shops';
  if (names.length === 1) return names[0];
  if (names.length <= 3) return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  return `${names.length} UAE shops`;
}
