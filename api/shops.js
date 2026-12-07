// api/shops.js: shop stock for PartHunter (Vercel function)
// Reads each partner shop's public Shopify feed, maps every product to a
// PartHunter result and returns them all with the time of the read. Nothing is
// stored here, so prices and stock are what the shop's own store said at that time.
//
// To add a shop later, add an entry to the SHOPS array below. That is all.

const SHOPS = [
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
    url: `${shop.store}/products/${p.handle}`
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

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

  // Nothing could be read from any shop. Say so plainly and do not let the CDN
  // keep an empty answer: the next request tries the shops again.
  if (errors.length && !all.length) {
    res.setHeader('Cache-Control', 'no-store');
    console.error('shops: nothing could be read.', errors.join(' | '));
    return res.status(502).json({ products: [], shops, errors });
  }
  if (errors.length) console.error('shops: partial read.', errors.join(' | '));

  // Light caching, so the shops' stores are not hit on every page load. The CDN
  // answers from its copy for 5 minutes. For the 10 minutes after that it still
  // answers from the copy while it fetches a new one. So nobody is ever sent a
  // read older than 15 minutes, and "readAt" says exactly how old it is. The site
  // prints that time. A partial read (one page or one shop failed) is held for a
  // minute only, then tried again.
  res.setHeader('Cache-Control', errors.length
    ? 's-maxage=60, stale-while-revalidate=240'
    : 's-maxage=300, stale-while-revalidate=600');

  return res.status(200).json({ products: all, shops, readAt: new Date().toISOString(), errors });
}
