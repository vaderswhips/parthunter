// api/_listing.js: how a private seller's price, contact and link are read.
// (Files starting with "_" in api/ are helpers, not endpoints.)
//
// The same three readers are used when a listing is sent, when the owner reviews it
// and when it is published, so what the owner approves is exactly what buyers get.
// sell.js in the site root reads the form the same way before it is sent.

import { publicPhotos } from './_photos.js';

// Arabic-Indic and Persian digits become 0-9, and their separators become "." and ",".
function western(value) {
  return String(value == null ? '' : value)
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
    .replace(/\u066B/g, '.')
    .replace(/\u066C/g, ',');
}

// A price in AED as a number, or null when the text cannot be read as one price.
//   "3500"  "3,500"  "3.500"  "3 500"  "AED 3,500"  -> 3500
//   "3,500.50"  "3.500,50"                         -> 3500.5
//   "3.5k"                                          -> 3500
//   "3500/-"                                        -> 3500
// A dot or comma followed by exactly three digits is a thousands separator.
export function readPrice(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 && raw < 100000000 ? Math.round(raw * 100) / 100 : null;
  let s = western(raw).toLowerCase().replace(/aed|dhs?\b|dirhams?/g, ' ').replace(/[\s\u00A0\u202F'\u2019_]/g, '').replace(/\/[-=]+$/, '');
  if (!s) return null;
  let times = 1;
  if (/k$/.test(s)) { times = 1000; s = s.slice(0, -1); }
  if (!/^\d[\d.,]*\d$|^\d$/.test(s)) return null;

  const grouped = sep => new RegExp('^\\d{1,3}(?:\\' + sep + '\\d{3})+$');
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  let whole = s, fraction = '';

  if (lastDot > -1 && lastComma > -1) {
    // Both are used: the later one is the decimal mark, the other groups thousands.
    const decimal = lastDot > lastComma ? '.' : ',';
    const group = decimal === '.' ? ',' : '.';
    const cut = s.lastIndexOf(decimal);
    whole = s.slice(0, cut);
    fraction = s.slice(cut + 1);
    if (s.indexOf(decimal) !== cut || !/^\d{1,2}$/.test(fraction) || !grouped(group).test(whole)) return null;
    whole = whole.split(group).join('');
  } else if (lastDot > -1 || lastComma > -1) {
    const sep = lastDot > -1 ? '.' : ',';
    if (grouped(sep).test(s)) {
      whole = s.split(sep).join('');
    } else {
      const cut = s.indexOf(sep);
      whole = s.slice(0, cut);
      fraction = s.slice(cut + 1);
      if (!/^\d+$/.test(whole) || !/^\d{1,2}$/.test(fraction)) return null;
    }
  }

  const n = Number(whole + (fraction ? '.' + fraction : '')) * times;
  if (!Number.isFinite(n) || n <= 0 || n >= 100000000) return null;
  return Math.round(n * 100) / 100;
}

// "AED 3,500" or "AED 3,500.50" for a number from readPrice.
export function showPrice(n) {
  const whole = Math.round(n * 100) % 100 === 0;
  return 'AED ' + n.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
}

// One phone number as international digits (no plus sign), or null.
// UAE forms are understood without a country code: 050 123 4567, 50 123 4567, 04 123 4567.
function internationalDigits(candidate) {
  const plus = candidate.trim().charAt(0) === '+';
  let d = candidate.replace(/\D/g, '');
  if (plus) { /* already international */ }
  else if (d.indexOf('00') === 0) d = d.slice(2);
  else if (d.indexOf('971') === 0 && d.length >= 11 && d.length <= 13) { /* UAE with its code, no plus */ }
  else if (d.charAt(0) === '0' && (d.length === 9 || d.length === 10)) d = '971' + d.slice(1);
  else if (d.length === 9 && d.charAt(0) === '5') d = '971' + d;
  else return null;
  if (d.indexOf('9710') === 0) d = '971' + d.slice(4); // +971 (0)50 ... is a common way to write it
  if (d.charAt(0) === '0' || d.length < 8 || d.length > 15) return null;
  return d;
}

// The first usable phone number or email address in what the seller typed.
// Resolves to { kind, href, label } or null.
//   UAE mobile      -> kind "whatsapp", https://wa.me/9715...
//   any other phone -> kind "phone",    tel:+...
//   email           -> kind "email",    mailto:...
export function readContact(raw) {
  const text = western(raw).trim();
  if (!text) return null;
  const found = [];
  const emailAt = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/);
  if (emailAt) found.push({ at: emailAt.index, email: emailAt[0] });
  const phones = text.matchAll(/\+?\d[\d\s().-]{5,}\d/g);
  for (const m of phones) {
    const digits = internationalDigits(m[0]);
    if (digits) { found.push({ at: m.index, digits }); break; }
  }
  if (!found.length) return null;
  found.sort((a, b) => a.at - b.at);
  const first = found[0];
  if (first.email) return { kind: 'email', href: 'mailto:' + first.email, label: first.email };
  const mobile = /^9715\d{8}$/.test(first.digits);
  return mobile
    ? { kind: 'whatsapp', href: 'https://wa.me/' + first.digits, label: '+' + first.digits }
    : { kind: 'phone', href: 'tel:+' + first.digits, label: '+' + first.digits };
}

// The seller's link to photos or an existing ad: a real web address, or null.
export function readLink(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text || text.length > 300 || /\s/.test(text) || !/^https?:\/\//i.test(text)) return null;
  try {
    const url = new URL(text);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.hostname.indexOf('.') < 0 || url.username || url.password) return null;
    return url.href;
  } catch (e) {
    return null;
  }
}

// A listing's own page on PartHunter: its title as words, then its id.
export function slugify(text) {
  return String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'part';
}
export function listingPage(l) {
  return l && l.id ? `/part/${slugify(l.title)}-x${l.id}` : null;
}

// What a buyer gets for one approved listing.
//   url      the way to reach the seller: a WhatsApp chat, a call or an email
//   contact  which of those it is: "whatsapp", "phone" or "email"
//   link     the seller's own link to photos or an existing ad, when they gave one
//   photos   the photos that were kept when the listing was approved, first one on the card
// A listing stored before these rules with no readable contact falls back to its link.
export function publicListing(l) {
  const reach = readContact(l.contact);
  const adLink = readLink(l.link);
  const photos = publicPhotos(l);
  return {
    n: l.title,
    fit: l.car || '',
    note: String(l.description || '').slice(0, 240),
    src: 'Community listing',
    community: true,
    price: readPrice(l.price),
    condition: l.condition || 'Used',
    img: photos.length ? photos[0].thumb : null,
    photos,
    featured: false,
    available: true,
    listed: l.approvedAt || l.submittedAt || null,
    url: reach ? reach.href : adLink,
    contact: reach ? reach.kind : (adLink ? 'link' : null),
    link: reach ? adLink : null,
    page: listingPage(l)
  };
}
