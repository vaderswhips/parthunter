// api/shops.js: shop stock for PartHunter (Vercel function)
// Reads each partner shop's public Shopify feed, maps every product to a
// PartHunter result and returns them all with the time of the read. Prices and
// stock are what the shop's own store said at that time.
//
// The list of shops is in api/_shops.js.

import { readShops, saveFeed } from './_shops.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { products: all, shops, errors, readAt } = await readShops();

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

  // A complete read is also kept for the pages the server writes (see _shops.js).
  if (!errors.length) await saveFeed({ products: all, shops, errors, readAt });

  return res.status(200).json({ products: all, shops, readAt, errors });
}
