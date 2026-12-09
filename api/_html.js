// api/_html.js: building the pages the server writes (part pages, category pages).
// (Files starting with "_" in api/ are helpers, not endpoints.)

import { HEAD, HEADER, FOOTER } from './_shell.js';
import { SITE } from './_catalogue.js';

export const CSP = "default-src 'self'; img-src 'self' https: data:; style-src 'self' https://api.fontshare.com; script-src 'self'; font-src 'self' https://cdn.fontshare.com; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

export function esc(s = '') {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Data for search engines, safe inside a script tag.
export function jsonLd(data) {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n`;
}

export function money(n) {
  const whole = Number.isInteger(n);
  return n.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
}

export function priceHtml(item) {
  if (item.price === null) return `<span class="row-price is-ask">${item.kind === 'private' ? 'Ask the seller' : 'Ask the shop'}</span>`;
  return `<span class="row-price">${item.from ? '<span class="from">From</span>' : ''}<span class="cur">AED</span>&nbsp;${money(item.price)}</span>`;
}

// A link to a shop's store carries a tag, so the shop's own visitor numbers show the visit came
// from PartHunter. Links to private sellers (WhatsApp, a call, an email) are left as they are.
export function tagged(url) {
  if (!url || !/^https?:\/\//i.test(url) || /[?&]utm_source=/i.test(url)) return url;
  const hash = url.indexOf('#');
  const base = hash > -1 ? url.slice(0, hash) : url;
  return `${base}${base.includes('?') ? '&' : '?'}utm_source=parthunter&utm_medium=referral${hash > -1 ? url.slice(hash) : ''}`;
}

// A shop's photo in the sizes a page needs. Other photos are used as they are.
export function photo(src, px) {
  if (!src) return null;
  const url = String(src).replace(/^http:\/\//i, 'https://');
  if (!/^https:\/\//i.test(url)) return null;
  if (/^https:\/\/cdn\.shopify\.com\//i.test(url) || /\/cdn\/shop\//i.test(url)) {
    const join = url.includes('?') ? '&' : '?';
    return { src: `${url}${join}width=${px * 2}`, srcset: `${url}${join}width=${px} 1x, ${url}${join}width=${px * 2} 2x, ${url}${join}width=${px * 3} 3x` };
  }
  return { src: url, srcset: '' };
}

export function listedOn(value) {
  const d = new Date(value);
  if (!value || isNaN(d.getTime())) return '';
  return 'Listed ' + new Intl.DateTimeFormat('en-AE', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' }).format(d);
}

export function clock(value) {
  const d = new Date(value);
  if (!value || isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' }).format(d);
}

// One part as a card that links to its own page. Same look as a search result.
export function cardHtml(item, eager) {
  const isPrivate = item.kind === 'private';
  const pic = photo(item.img, 280);
  const plate = pic
    ? `<span class="plate${isPrivate ? ' plate-photo' : ''}"><img src="${esc(pic.src)}"${pic.srcset ? ` srcset="${esc(pic.srcset)}"` : ''} alt="" width="280" height="280" decoding="async"${eager ? ' fetchpriority="high"' : ' loading="lazy"'}></span>`
    : '<span class="plate">No photo</span>';
  const stock = isPrivate ? listedOn(item.listed) : (item.available ? 'In stock' : 'Sold out');
  return `<li class="row${isPrivate ? ' is-private' : ''}${item.available ? '' : ' is-soldout'}"><a class="row-link" href="${esc(item.page)}">${plate}` +
    `<span class="row-main"><span class="row-title">${esc(item.title)}</span><span class="row-seller">${esc(item.seller)}</span></span>` +
    `<span class="row-meta">${item.condition ? `<span class="row-cond">${esc(item.condition)}</span>` : ''}<span class="row-stock">${esc(stock)}</span></span>` +
    `<span class="row-buy">${priceHtml(item)}<span class="row-go">See the part<svg class="icon icon-sm" viewBox="0 0 256 256" aria-hidden="true" focusable="false"><path d="M224.49,136.49l-72,72a12,12,0,0,1-17-17L187,140H40a12,12,0,0,1,0-24H187L135.51,64.48a12,12,0,0,1,17-17l72,72A12,12,0,0,1,224.49,136.49Z"/></svg></span></span></a></li>`;
}

export function crumbsHtml(trail) {
  return `<nav class="crumbs" aria-label="Breadcrumb"><ol>${trail.map((c, i) => i === trail.length - 1
    ? `<li aria-current="page">${esc(c.name)}</li>`
    : `<li><a href="${esc(c.path)}">${esc(c.name)}</a></li>`).join('')}</ol></nav>`;
}

export function crumbsLd(trail) {
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: trail.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: SITE + c.path })) };
}

// A whole page in the site's frame.
// o: { title, description, path, body, head, ogImage, noindex, nav, scripts }
export function page(o) {
  const og = o.ogImage
    ? `<meta property="og:image" content="${esc(o.ogImage)}">`
    : `<meta property="og:image" content="${SITE}/og-image.png">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:alt" content="PartHunter. Search car parts in the UAE.">`;
  let head = HEAD
    .replaceAll('%%title%%', esc(o.title))
    .replaceAll('%%og_title%%', esc(o.ogTitle || o.title))
    .replaceAll('%%description%%', esc(o.description))
    .replaceAll('%%path%%', esc(o.path))
    .replace('%%robots%%', o.noindex ? '<meta name="robots" content="noindex">\n' : '')
    .replace('%%og_image%%', og)
    .replace('%%extra_head%%', o.head || '');
  if (o.noindex) head = head.split('\n').filter(l => !l.includes('rel="canonical"') && !l.includes('og:url')).join('\n');
  const header = HEADER.replace(/%%cur_(\w+)%%/g, (m, key) => (key === o.nav ? ' aria-current="page"' : ''));
  const scripts = ['app.js', 'fx.js', ...(o.scripts || [])].map(s => `<script src="/${s}" defer></script>\n`).join('');
  return `${head}${header}${o.body}\n${FOOTER}${scripts}</body>\n</html>\n`;
}

export function send(res, status, html, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('Cache-Control', cache);
  res.end(html);
}

// Held by the CDN for 5 minutes, then refreshed in the background for 10 more: the same limits
// as search. So a page is worked out at most once in 5 minutes however many people or search
// engines open it, and nobody is sent a copy older than 15 minutes.
export const CACHE_PAGE = 'public, max-age=0, s-maxage=300, stale-while-revalidate=600';
export const CACHE_BRIEF = 'public, max-age=0, s-maxage=60';

export const ICON_OUT = '<svg class="i" viewBox="0 0 256 256" aria-hidden="true" focusable="false"><path d="M204,64V168a12,12,0,0,1-24,0V93L72.49,200.49a12,12,0,0,1-17-17L163,76H88a12,12,0,0,1,0-24H192A12,12,0,0,1,204,64Z"/></svg>';
export const ICON_SHARE = '<svg class="icon" viewBox="0 0 256 256" aria-hidden="true" focusable="false"><path d="M216,112v96a20,20,0,0,1-20,20H60a20,20,0,0,1-20-20V112A20,20,0,0,1,60,92H80a12,12,0,0,1,0,24H64v88H192V116H176a12,12,0,0,1,0-24h20A20,20,0,0,1,216,112ZM96.49,72.49,116,53v83a12,12,0,0,0,24,0V53l19.51,19.52a12,12,0,1,0,17-17l-40-40a12,12,0,0,0-17,0l-40,40a12,12,0,1,0,17,17Z"/></svg>';
