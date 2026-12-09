// api/_sitemap.js: the list of pages for search engines, served at /sitemap-live.xml by
// api/parts.js (see the rewrites in vercel.json). The fixed pages, every category page that has
// parts right now, and every part's own page.
// (Files starting with "_" in api/ are helpers, not endpoints.)

import { loadCatalogue, categories, SITE } from './_catalogue.js';

const FIXED = ['/', '/parts', '/wanted', '/buildai', '/sell', '/shops', '/privacy', '/terms'];

export async function sendSitemap(res) {
  let paths = FIXED.slice();
  let complete = true;
  try {
    const cat = await loadCatalogue();
    if (cat.failed) complete = false;
    const live = categories(cat.items);
    paths = paths.concat(
      live.types.map(t => `/parts/${t.slug}`),
      live.cars.map(c => `/parts/for/${c.code}`),
      live.pairs.map(p => `/parts/${p.type.slug}/${p.car.code}`),
      cat.items.map(i => i.page)
    );
  } catch (e) { console.error('sitemap: catalogue failed', e); complete = false; }

  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    [...new Set(paths)].slice(0, 45000).map(p => `  <url><loc>${SITE}${p.replace(/&/g, '&amp;')}</loc></url>`).join('\n') + '\n</urlset>\n';
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  // An hour when complete. A minute when the shops could not be read, so the short list is not kept.
  res.setHeader('Cache-Control', complete ? 'public, max-age=0, s-maxage=3600, stale-while-revalidate=3600' : 'public, max-age=0, s-maxage=60');
  res.end(xml);
}
