// api/_shops.js: reading the partner shops' stock. Used by /api/shops and by every page the
// server writes (part pages, category pages, the sitemap, part alerts).
// (Files starting with "_" in api/ are helpers, not endpoints.)
//
// To add a shop later, add an entry to the SHOPS array below. That is all: its parts show
// in search, get their own pages and count for part alerts without any other change.

import { db, configured } from './_db.js';

export const SHOPS = [
  {
    name: 'Name-it Performance',
    slug: 'name-it',
    feed: 'https://www.name-it.ae/products.json',
    store: 'https://www.name-it.ae',
    featured: true
  }
  // Add future shops here, for example:
  // { name: 'Deep Performance', slug: 'deep', feed: 'https://deepperformance.com/products.json', store: 'https://www.deepperformance.com', featured: true }
];

// Shopify returns 30 products per page unless asked for more. 250 is its maximum,
// so every page is requested at 250 until a short page says the feed has ended.
const PAGE_SIZE = 250;
const MAX_PAGES = 20;      // safety stop: 5,000 products per shop
const TIMEOUT_MS = 8000;   // per page, so one slow shop cannot hang the whole response

async function fetchPage(shop, page) {
  const url = new URL(shop.feed);
  url.searchParams.set('limit', String(PAGE_SIZE));
  url.searchParams.set('page', String(page));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    return Array.isArray(data.products) ? data.products : [];
  } finally {
    clearTimeout(timer);
  }
}

// Every product a shop lists. If a later page fails, the pages already read are kept.
async function fetchShop(shop, errors) {
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    let products;
    try {
      products = await fetchPage(shop, page);
    } catch (e) {
      errors.push(`${shop.name}: page ${page}: ${e && e.name === 'AbortError' ? 'timed out' : String(e && e.message ? e.message : e)}`);
      break;
    }
    all.push(...products);
    if (products.length < PAGE_SIZE) break;
  }
  return all;
}

// Map one Shopify product to a PartHunter result.
function mapProduct(p, shop) {
  const variants = Array.isArray(p.variants) ? p.variants : [];
  const prices = variants
    .map(v => parseFloat(v.price))
    .filter(n => !isNaN(n) && n > 1); // AED 1 is a placeholder some shops use for "enquire", not a real price
  const anyAvailable = variants.some(v => v.available);
  // Shop stock is new parts. A product that never ships (tuning, a consultation) is
  // not a part, so no condition is claimed for it.
  const ships = !variants.length || variants.some(v => v.requires_shipping !== false);

  // Lowest real price, with thousands separators. Whole prices show no decimals;
  // a price with fils keeps both decimals, so nothing is rounded up or down.
  let priceStr = null;
  let from = false;
  if (prices.length) {
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const whole = Number.isInteger(min);
    priceStr = min.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
    from = max > min; // several options at different prices: the site shows "From"
  }

  const img = Array.isArray(p.images) && p.images.length ? p.images[0].src : null;

  return {
    n: p.title,
    src: shop.name,
    slug: shop.slug,
    price: priceStr,            // null means the site shows "Ask the shop"
    from,
    img,                        // the shop's own product photo
    condition: ships ? 'New' : '',
    featured: !!shop.featured,
    available: anyAvailable,
    url: `${shop.store}/products/${p.handle}`,
    page: `/part/${shop.slug}-${encodeURIComponent(p.handle)}`   // this part's own page on PartHunter
  };
}

// Every shop read now, straight from the shops' stores.
// Gives { products, shops, errors, readAt }. products is empty when nothing could be read.
export async function readShops() {
  const errors = [];

  // Shops are read side by side, then listed in the order they appear in SHOPS.
  const perShop = await Promise.all(SHOPS.map(async (shop) => {
    const products = await fetchShop(shop, errors);
    const seen = new Set();
    const cards = [];
    for (const p of products) {
      if (!p || !p.title || !p.handle || seen.has(p.handle)) continue;
      seen.add(p.handle);
      cards.push(mapProduct(p, shop));
    }
    return { shop, cards };
  }));

  const all = [];
  const shops = [];
  for (const { shop, cards } of perShop) {
    all.push(...cards);
    shops.push({ name: shop.name, slug: shop.slug, store: shop.store, count: cards.length });
  }
  return { products: all, shops, errors, readAt: new Date().toISOString() };
}

// ---- a saved copy, for the pages the server writes ----
// A part page must not make the shop's store answer every time a visitor or a search
// engine opens it. So the last complete read is kept (in this running function, and in the
// database for the others) and reused for up to 15 minutes, the same age limit as search.
const FEED_KEY = 'feed:v1';
const MAX_AGE = 15 * 60 * 1000;
let memo = null;   // { at, data }

export async function saveFeed(data) {
  memo = { at: Date.parse(data.readAt) || Date.now(), data };
  if (!configured) return;
  try {
    const text = JSON.stringify({ products: data.products, shops: data.shops, readAt: data.readAt });
    if (text.length > 900000) return;   // too large for one database entry: the copy in memory still serves
    await db.set(FEED_KEY, text);
  } catch (e) { console.error('feed copy not saved', e && e.message); }
}

// Shop stock no older than 15 minutes when the shops can be reached. If they cannot, the last
// saved copy is used and marked stale, so pages still open.
export async function cachedShops() {
  if (memo && Date.now() - memo.at < MAX_AGE) return memo.data;
  let stored = null;
  if (configured) {
    try { const raw = await db.get(FEED_KEY); if (raw) stored = JSON.parse(raw); } catch (e) { stored = null; }
  }
  if (stored && Date.now() - Date.parse(stored.readAt) < MAX_AGE) {
    memo = { at: Date.parse(stored.readAt), data: { ...stored, errors: [] } };
    return memo.data;
  }
  const fresh = await readShops();
  if (fresh.products.length && !fresh.errors.length) { await saveFeed(fresh); return fresh; }
  if (fresh.products.length) return fresh;                       // a partial read is used once, never saved
  if (stored && Array.isArray(stored.products) && stored.products.length) return { ...stored, errors: fresh.errors, stale: true };
  return fresh;
}
