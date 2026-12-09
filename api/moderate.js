// api/moderate.js: PartHunter approvals (Vercel)
//
// Open  https://parthunter.ae/api/moderate?key=YOUR_ADMIN_KEY  to see the queue.
//   Waiting listings: approve or reject. Each photo has its own Keep tick: a photo that is
//                     unticked when you approve is deleted and never shown.
//   Live listings:    remove a single photo, or delete the listing.
// Email links use a per-listing HMAC token instead of the key, so the key
// never travels in email. A link only opens a page that shows the listing
// with one button: nothing changes until that button is pressed. Programs that
// open the links in an email (mail scanners, link previews) cannot approve or
// delete anything that way.

import { createHmac, timingSafeEqual } from 'crypto';
import { db, configured, loadListings } from './_db.js';
import { readContact, showPrice, publicListing } from './_listing.js';
import { photosOf, removePhotos, blobConfigured } from './_photos.js';
import { loadWanted, publicWanted, isCurrent, WANTED_DAYS } from './_wanted.js';
import { notify, demand } from './_alerts.js';
import { privateItem } from './_catalogue.js';
import { mailReady, origin } from './_mail.js';
import { report } from './_clicks.js';
import { cachedShops } from './_shops.js';
import { listingPage } from './_listing.js';

const ADMIN_KEY = process.env.ADMIN_KEY || '';

function token(id, action) {
  return createHmac('sha256', ADMIN_KEY || 'no-key').update(`${id}:${action}`).digest('hex').slice(0, 32);
}
function safeEq(a = '', b = '') {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && timingSafeEqual(A, B);
}
function esc(s = '') {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const one = v => (Array.isArray(v) ? v[0] : v);
const many = v => (v == null ? [] : Array.isArray(v) ? v : [v]).map(String);

const MARK = '<svg class="mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="14" fill="#6D001A"/><g fill="none" stroke="#FFFFFF" stroke-width="5"><circle cx="32" cy="32" r="19"/><path d="M13 32h9M42 32h9M32 13v9M32 42v9"/></g><circle cx="32" cy="32" r="4.5" fill="#FFFFFF"/></svg>';

const STYLE = `
@font-face{font-family:"Geist";src:url("/fonts/geist.woff2") format("woff2");font-weight:100 900;font-display:swap}
@font-face{font-family:"Geist Mono";src:url("/fonts/geist-mono.woff2") format("woff2");font-weight:100 900;font-display:swap}
:root{color-scheme:dark;--bg:#000;--card:#0a0a0a;--raised:#111;--hair:rgba(255,255,255,.12);--hair-soft:rgba(255,255,255,.07);--text:#fff;--text-2:#a6a6a6;--text-3:#8f8f8f;--wine:#6d001a;--wine-up:#86001f;--wine-line:#b3183c;--bad:#ff8fa3;--ease:cubic-bezier(.32,.72,0,1);--display:"Clash Display","Geist",system-ui,sans-serif;--body:"Geist",system-ui,-apple-system,"Segoe UI",sans-serif;--mono:"Geist Mono",ui-monospace,Menlo,monospace}
*,*::before,*::after{box-sizing:border-box}
*{margin:0}
html{-webkit-text-size-adjust:100%}
body{min-height:100dvh;background:var(--bg);color:var(--text);font:400 1rem/1.5 var(--body);-webkit-font-smoothing:antialiased}
a{color:inherit}
img{display:block;max-width:100%}
.wrap{width:min(100% - 2.25rem,68rem);margin-inline:auto}
:focus-visible{outline:2px solid #fff;outline-offset:3px;border-radius:.4rem}

.top{position:sticky;top:0;z-index:5;border-bottom:1px solid var(--hair-soft);background:rgba(0,0,0,.82);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}
.top-in{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .75rem;min-height:4rem;padding:.5rem 0}
.brand{display:inline-flex;align-items:center;gap:.6rem;font-family:var(--display);font-weight:600;font-size:1.05rem;letter-spacing:-.01em;text-decoration:none}
.mark{width:1.9rem;height:1.9rem;flex:none}
.top-links{display:flex;flex-wrap:wrap;gap:.3rem;margin-left:auto}
@media (max-width:30rem){.brand span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.tab{padding:0 .65rem;font-size:.85rem}}
.tab{display:inline-flex;align-items:center;gap:.45rem;min-height:2.75rem;padding:0 .8rem;border:1px solid var(--hair);border-radius:999px;font-size:.9rem;font-weight:500;text-decoration:none;transition:background .3s var(--ease),border-color .3s var(--ease)}
.tab b{font-family:var(--mono);font-weight:500;font-size:.8rem;color:var(--text-2)}
.tab.has b{display:inline-grid;place-items:center;min-width:1.4rem;height:1.4rem;padding:0 .35rem;border-radius:999px;background:var(--wine);color:#fff}
@media (hover:hover){.tab:hover{background:var(--raised);border-color:rgba(255,255,255,.3)}}

main{padding:2.25rem 0 5rem}
h1{font-family:var(--display);font-weight:600;font-size:clamp(2rem,7vw,3.1rem);line-height:1;letter-spacing:-.03em;text-wrap:balance}
.lead{max-width:38rem;margin-top:.8rem;color:var(--text-2);text-wrap:pretty}
.flash{display:flex;align-items:center;gap:.7rem;margin-top:1.5rem;padding:.85rem 1.1rem;border:1px solid var(--wine-line);border-radius:1rem;background:rgba(109,0,26,.28)}
.flash svg{width:1.2rem;height:1.2rem;flex:none}
.group{margin-top:3rem;scroll-margin-top:5rem}
.group-head{display:flex;align-items:baseline;justify-content:space-between;gap:1rem;padding-bottom:.9rem;border-bottom:1px solid var(--hair)}
h2{font-family:var(--display);font-weight:600;font-size:1.45rem;letter-spacing:-.02em}
.count{font-family:var(--mono);font-size:.8rem;color:var(--text-2)}
.empty{margin-top:1.25rem;padding:2rem 1.25rem;border:1px dashed var(--hair);border-radius:1.35rem;color:var(--text-2);text-align:center;text-wrap:pretty}
.empty strong{display:block;margin-bottom:.25rem;color:var(--text);font-weight:500}

.card{margin-top:1.25rem;padding:1.15rem;border:1px solid var(--hair);border-radius:1.6rem;background:var(--card);box-shadow:inset 0 1px 0 rgba(255,255,255,.06)}
.card-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:1.25rem}
.head{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem}
.name{font-family:var(--display);font-weight:600;font-size:1.35rem;line-height:1.1;letter-spacing:-.02em;overflow-wrap:anywhere;text-wrap:balance}
.fit{margin-top:.3rem;color:var(--text-2);overflow-wrap:anywhere}
.price{flex:none;font-family:var(--mono);font-size:1.15rem;font-weight:500;white-space:nowrap}
.price span{margin-right:.3rem;font-size:.7rem;color:var(--text-3)}
.chips{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.85rem;padding:0;list-style:none}
.chips li{display:inline-flex;align-items:center;min-height:1.7rem;padding:0 .7rem;border:1px solid var(--hair);border-radius:999px;font-family:var(--mono);font-size:.7rem;color:var(--text-2)}
.facts{display:grid;gap:.7rem;margin-top:1.1rem;padding-top:1.1rem;border-top:1px solid var(--hair-soft)}
.facts div{display:grid;grid-template-columns:6.5rem minmax(0,1fr);gap:.75rem}
.facts dt{font-size:.85rem;color:var(--text-3)}
.facts dd{font-size:.95rem;overflow-wrap:anywhere}
.facts dd.pre{white-space:pre-wrap;color:var(--text-2)}
.facts a{text-decoration:underline;text-decoration-color:var(--wine-line);text-underline-offset:.2em}
.warn{margin-top:1.1rem;padding:.8rem 1rem;border:1px solid rgba(255,143,163,.5);border-radius:.9rem;color:var(--bad);font-size:.92rem}

.photos{min-width:0;padding:0;border:0}
.photos-title{display:flex;flex-wrap:wrap;align-items:baseline;gap:.2rem .6rem;padding:0;font-size:.85rem;font-weight:500;color:var(--text-2)}
.photos-title small{font-size:.82rem;font-weight:400;color:var(--text-3)}
.ph-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.6rem;margin-top:.7rem}
.ph{position:relative;display:grid;gap:.45rem;min-width:0}
.ph-img{position:relative;display:block;aspect-ratio:4/3;overflow:hidden;border:1px solid var(--hair);border-radius:.9rem;background:var(--raised)}
.ph-img img{width:100%;height:100%;object-fit:cover;transition:opacity .35s var(--ease),filter .35s var(--ease),transform .7s var(--ease)}
.ph-img::after{content:"Will be deleted";position:absolute;inset:auto .5rem .5rem .5rem;padding:.3rem .5rem;border-radius:.5rem;background:#000;font-family:var(--mono);font-size:.68rem;text-align:center;opacity:0;transition:opacity .25s var(--ease)}
@media (hover:hover){.ph-img:hover img{transform:scale(1.04)}}
.ph:has(input[name=keep]:not(:checked)) .ph-img img{opacity:.22;filter:grayscale(1)}
.ph:has(input[name=keep]:not(:checked)) .ph-img::after{opacity:1}
.ph:has(input[name=keep]:not(:checked)) .ph-img{border-style:dashed}
.keep{position:relative;display:flex;align-items:center;gap:.55rem;min-height:2.75rem;padding:0 .75rem;border:1px solid var(--hair);border-radius:.8rem;font-size:.9rem;cursor:pointer;-webkit-user-select:none;user-select:none;transition:border-color .25s var(--ease),background .25s var(--ease)}
.keep input{position:absolute;width:1px;height:1px;opacity:0}
.keep .box{display:grid;place-items:center;width:1.25rem;height:1.25rem;flex:none;border:1.5px solid rgba(255,255,255,.55);border-radius:.35rem;transition:background .2s var(--ease),border-color .2s var(--ease)}
.keep .box svg{width:.8rem;height:.8rem;opacity:0;transition:opacity .15s var(--ease)}
.keep input:checked~.box{background:#fff;border-color:#fff}
.keep input:checked~.box svg{opacity:1}
.keep input:focus-visible~.box{outline:2px solid #fff;outline-offset:3px}
.keep .off{display:none;color:var(--text-2)}
.keep input:not(:checked)~.on{display:none}
.keep input:not(:checked)~.off{display:inline}
@media (hover:hover){.keep:hover{border-color:rgba(255,255,255,.35);background:var(--raised)}}
.no-photos{margin-top:.5rem;font-size:.9rem;color:var(--text-3)}
.ph form{display:grid}

.acts{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem;margin-top:1.25rem;padding-top:1.15rem;border-top:1px solid var(--hair-soft)}
.acts form{display:contents}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;min-height:2.9rem;padding:0 1.35rem;border:1px solid var(--hair);border-radius:999px;background:none;color:var(--text);font:500 .95rem/1 var(--body);text-decoration:none;cursor:pointer;transition:background .3s var(--ease),border-color .3s var(--ease),transform .3s var(--ease),box-shadow .3s var(--ease)}
.btn:active{transform:scale(.98)}
.btn-go{background:var(--wine);border-color:rgba(255,255,255,.14);box-shadow:0 18px 44px -18px rgba(109,0,26,.9)}
.btn-sm{min-height:2.75rem;padding:0 .9rem;border-radius:.8rem;font-size:.88rem;color:var(--text-2)}
@media (hover:hover){.btn:hover{background:var(--raised);border-color:rgba(255,255,255,.35)}.btn-go:hover{background:var(--wine-up)}.btn-sm:hover{color:var(--text)}}
.hint{flex-basis:100%;font-size:.82rem;color:var(--text-3)}
.note{margin-top:1.5rem;padding:1rem 1.15rem;border:1px solid var(--hair);border-radius:1rem;background:var(--card);color:var(--text-2);text-wrap:pretty}
.note b{color:var(--text);font-weight:500}
code{padding:.1rem .4rem;border:1px solid var(--hair);border-radius:.35rem;background:var(--raised);font-family:var(--mono);font-size:.85em;overflow-wrap:anywhere}
.group-note{margin-top:.9rem;max-width:40rem;font-size:.92rem;color:var(--text-2);text-wrap:pretty}
.demand{margin-top:1.1rem;padding:0;list-style:none;border:1px solid var(--hair);border-radius:1.2rem;background:var(--card);overflow:hidden}
.demand li{display:flex;align-items:center;justify-content:space-between;gap:1rem;min-height:3rem;padding:.5rem 1.15rem}
.demand li+li{border-top:1px solid var(--hair-soft)}
.demand span{overflow-wrap:anywhere}
.demand b{flex:none;font-family:var(--mono);font-size:.78rem;font-weight:400;color:var(--text-2)}
.price span{white-space:nowrap}
.table-box{margin-top:1.1rem;overflow-x:auto;border:1px solid var(--hair);border-radius:1.2rem;background:var(--card)}
.clicks{width:100%;min-width:38rem;border-collapse:collapse;font-size:.92rem}
.clicks th,.clicks td{padding:.85rem 1.1rem;text-align:right;white-space:nowrap}
.clicks thead th{font-size:.78rem;font-weight:500;color:var(--text-2)}
.clicks th:first-child{text-align:left}
.clicks tbody th{font-weight:500}
.clicks td{font-family:var(--mono)}
.clicks tbody tr{border-top:1px solid var(--hair-soft)}
.sub{margin-top:1.75rem;font:500 1rem/1.3 var(--body);color:var(--text-2)}
.foot{margin-top:3.5rem;padding-top:1.25rem;border-top:1px solid var(--hair-soft);font-size:.85rem;color:var(--text-3);text-wrap:pretty}
.single{max-width:44rem}

@media (min-width:44rem){
  .card{padding:1.6rem}
  .card-grid.has-photos{grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:2rem}
  .name{font-size:1.55rem}
}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;

const SCRIPT = `
document.addEventListener('submit', function (event) {
  var ask = event.target.getAttribute('data-confirm');
  if (ask && !window.confirm(ask)) event.preventDefault();
});
function countKeeps(form) {
  var button = document.querySelector('button[form="' + form + '"][data-approve]');
  if (!button) return;
  var boxes = document.querySelectorAll('input[form="' + form + '"][name="keep"]');
  if (!boxes.length) return;
  var kept = 0;
  for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) kept++;
  button.textContent = kept === 0 ? 'Approve without photos' : kept === boxes.length ? 'Approve with ' + (kept === 1 ? 'the photo' : 'all ' + kept + ' photos') : 'Approve with ' + kept + ' of ' + boxes.length + ' photos';
}
document.addEventListener('change', function (event) {
  if (event.target.name === 'keep') countKeeps(event.target.getAttribute('form'));
});
`;

function page(title, body, top = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow">
<title>${esc(title)} | PartHunter approvals</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=clash-display@500,600&amp;display=swap">
<style>${STYLE}</style></head><body>
<header class="top"><div class="wrap top-in"><a class="brand" href="/">${MARK}<span>PartHunter</span></a>${top}</div></header>
<main class="wrap">${body}</main>
<script>${SCRIPT}</script></body></html>`;
}

const TICK = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const DONE = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="8.5" fill="none" stroke="#fff" stroke-width="1.5"/><path d="M6 10.4l2.7 2.7L14 7.6" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// A seller can type anything into the link field. Only a real web address becomes a clickable link.
function linkHtml(link) {
  if (!link) return '';
  if (/^https?:\/\//i.test(link)) return `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(link)}</a>`;
  return esc(link);
}

// What buyers will get if this listing is live, worked out by the same code that publishes it.
function buyersGet(l, photoLine) {
  const out = publicListing(l);
  const reach = readContact(l.contact);
  if (!out.url) return { warn: 'No phone number, email or link could be read from this listing. If it goes live, buyers have no way to reach the seller.' };
  const price = out.price === null ? 'no price (it shows "Ask the seller")' : esc(showPrice(out.price));
  let way;
  if (out.contact === 'whatsapp') way = `a WhatsApp chat with ${esc(reach.label)}`;
  else if (out.contact === 'phone') way = `a call to ${esc(reach.label)}`;
  else if (out.contact === 'email') way = `an email to ${esc(reach.label)}`;
  else way = `only the seller's link, because no phone number or email could be read`;
  return { text: `${price}, and ${way}${out.link ? `, plus the seller's link to photos or an ad` : ''}${photoLine}.` };
}

function when(value) {
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// mode: 'pending' (each photo has a Keep tick tied to the approve form), 'live' (each photo
// has its own Remove button) or 'show' (photos only).
function photosHtml(l, mode, auth) {
  const photos = photosOf(l);
  if (!photos.length) return '';
  const total = photos.length;
  const tiles = photos.map((p, i) => {
    const size = p.w && p.h ? ` width="${Number(p.w) || ''}" height="${Number(p.h) || ''}"` : '';
    const img = `<a class="ph-img" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(p.thumb)}" alt="Photo ${i + 1} of ${total}. Opens full size in a new tab."${size} loading="lazy" decoding="async"></a>`;
    let control = '';
    if (mode === 'pending') {
      control = `<label class="keep"><input type="checkbox" name="keep" value="${esc(p.id)}" form="approve-${esc(l.id)}" checked><span class="box">${TICK}</span><span class="on">Keep</span><span class="off">Remove</span></label>`;
    } else if (mode === 'live') {
      control = `<form method="post" action="/api/moderate" data-confirm="Remove this photo from the listing? It is deleted for good.">${auth}<input type="hidden" name="id" value="${esc(l.id)}"><input type="hidden" name="action" value="remove-photo"><input type="hidden" name="photo" value="${esc(p.id)}"><button class="btn btn-sm" type="submit" aria-label="Remove photo ${i + 1} of ${total}">Remove photo</button></form>`;
    }
    return `<div class="ph">${img}${control}</div>`;
  }).join('');
  const hint = mode === 'pending' ? '<small>Untick any you do not want on the site.</small>' : mode === 'live' ? '<small>The first one is on the card.</small>' : '';
  return `<fieldset class="photos"><legend class="photos-title">${total === 1 ? '1 photo' : total + ' photos'} ${hint}</legend><div class="ph-grid">${tiles}</div></fieldset>`;
}

function card(l, mode, actions, auth = '', level = 'h3') {
  const amount = publicListing(l).price;
  const photos = photosOf(l);
  const photoLine = !photos.length ? '' : mode === 'pending' ? ', plus the photos you keep' : `, plus ${photos.length === 1 ? 'the photo' : 'the ' + photos.length + ' photos'}`;
  const get = buyersGet(l, photoLine);
  const sent = when(l.submittedAt);
  const live = l.status === 'approved' && l.approvedAt ? when(l.approvedAt) : '';
  return `<article class="card" id="l-${esc(l.id)}"><div class="card-grid${photos.length ? ' has-photos' : ''}">
  <div>
    <div class="head"><div><${level} class="name">${esc(l.title)}</${level}><p class="fit">${esc(l.car)}</p></div>
      <p class="price"><span>AED</span>${amount === null ? esc(l.price) : esc(showPrice(amount).replace('AED ', ''))}</p></div>
    <ul class="chips"><li>${esc(l.condition)}</li>${sent ? `<li>Sent ${esc(sent)}</li>` : ''}${live ? `<li>Live since ${esc(live)}</li>` : ''}</ul>
    <dl class="facts">
      <div><dt>Contact</dt><dd>${esc(l.contact)}</dd></div>
      ${l.link ? `<div><dt>Seller's link</dt><dd>${linkHtml(l.link)}</dd></div>` : ''}
      ${l.description ? `<div><dt>Notes</dt><dd class="pre">${esc(l.description)}</dd></div>` : ''}
      ${get.text ? `<div><dt>Buyers get</dt><dd>${get.text}</dd></div>` : ''}
    </dl>
    ${get.warn ? `<p class="warn">${esc(get.warn)}</p>` : ''}
    ${photos.length ? '' : lostHtml(l)}
  </div>
  ${photosHtml(l, mode, auth)}
  </div>
  ${actions ? `<div class="acts">${actions}</div>` : ''}</article>`;
}

// A listing with no photos: either none were sent, or they were sent and could not be stored.
function lostHtml(l) {
  const lost = l.photosLost;
  if (!lost || !lost.sent) return '<p class="no-photos">The seller did not add photos to this listing.</p>';
  const count = lost.sent === 1 ? '1 photo' : `${Number(lost.sent)} photos`;
  if (lost.why === 'no-store') {
    return `<p class="warn">The seller added ${count}, but photo storage was not switched on yet, so ${lost.sent === 1 ? 'it was' : 'they were'} not saved. The seller was told. Photos sent once storage is on will show here.</p>`;
  }
  return `<p class="warn">The seller added ${count}, but the photo storage refused ${lost.sent === 1 ? 'it' : 'them'}, so nothing was saved. The seller was told.${lost.detail ? ` What the storage said: <code>${esc(lost.detail)}</code>` : ''}</p>`;
}

function approveLabel(l) {
  const n = photosOf(l).length;
  return n === 0 ? 'Approve listing' : n === 1 ? 'Approve with the photo' : `Approve with all ${n} photos`;
}

function pendingActions(l, auth, approveText, rejectText) {
  const id = esc(l.id);
  const hasPhotos = photosOf(l).length > 0;
  return `<form id="approve-${id}" method="post" action="/api/moderate">${auth}<input type="hidden" name="id" value="${id}"><input type="hidden" name="action" value="approve"></form>
    <button class="btn btn-go" type="submit" form="approve-${id}" data-approve>${esc(approveText || approveLabel(l))}</button>
    ${rejectText === null ? '' : `<form method="post" action="/api/moderate" data-confirm="Reject this listing? It is deleted for good${hasPhotos ? ', with its photos' : ''}.">${auth}<input type="hidden" name="id" value="${id}"><input type="hidden" name="action" value="reject"><button class="btn" type="submit">${esc(rejectText || 'Reject')}</button></form>`}
    ${hasPhotos ? '<p class="hint">A photo you untick is deleted when you approve. It is never shown.</p>' : ''}`;
}

// ---- wanted posts: what a buyer is hunting ----
function wantedCard(w, actions, level = 'h3') {
  const out = publicWanted(w);
  const reach = readContact(w.contact);
  let way = '';
  if (out.contact === 'whatsapp') way = `a WhatsApp chat with ${esc(reach.label)}`;
  else if (out.contact === 'phone') way = `a call to ${esc(reach.label)}`;
  else if (out.contact === 'email') way = `an email to ${esc(reach.label)}`;
  const sent = when(w.submittedAt);
  const live = w.status === 'approved' && w.approvedAt ? when(w.approvedAt) : '';
  const expired = w.status === 'approved' && !isCurrent(w);
  return `<article class="card" id="w-${esc(w.id)}"><div class="card-grid"><div>
    <div class="head"><div><${level} class="name">${esc(w.part)}</${level}><p class="fit">${esc(w.car || 'No car given')}</p></div>
      <p class="price">${out.budget === null ? '<span>No budget given</span>' : `<span>Budget AED</span>${esc(showPrice(out.budget).replace('AED ', ''))}`}</p></div>
    <ul class="chips"><li>Wanted</li>${sent ? `<li>Sent ${esc(sent)}</li>` : ''}${live ? `<li>Live since ${esc(live)}</li>` : ''}${expired ? `<li>No longer shown (over ${WANTED_DAYS} days)</li>` : ''}</ul>
    <dl class="facts">
      <div><dt>Contact</dt><dd>${esc(w.contact)}</dd></div>
      ${w.note ? `<div><dt>Notes</dt><dd class="pre">${esc(w.note)}</dd></div>` : ''}
      ${way ? `<div><dt>Sellers get</dt><dd>What is wanted, and ${way}.</dd></div>` : ''}
    </dl>
    ${way ? '' : '<p class="warn">No phone number or email could be read from this post. If it goes live, sellers have no way to reach the buyer, so it is not shown.</p>'}
  </div></div>
  ${actions ? `<div class="acts">${actions}</div>` : ''}</article>`;
}

function wantedButtons(w, auth, which) {
  const id = esc(w.id);
  const form = (action, label, cls, ask) => `<form method="post" action="/api/moderate"${ask ? ` data-confirm="${ask}"` : ''}>${auth}<input type="hidden" name="kind" value="wanted"><input type="hidden" name="id" value="${id}"><input type="hidden" name="action" value="${action}"><button class="btn${cls}" type="submit">${label}</button></form>`;
  return which.map(a => a === 'approve' ? form('approve', 'Approve post', ' btn-go', '')
    : a === 'reject' ? form('reject', 'Reject', '', 'Reject this wanted post? It is deleted for good.')
    : form('delete', 'Delete post', '', 'Delete this wanted post from the site? This cannot be undone.')).join('');
}

const FLASH = {
  'wanted-approved': 'Approved. The wanted post shows on the site within a few minutes.',
  'wanted-rejected': 'Rejected. The wanted post is deleted.',
  'wanted-deleted': 'Deleted. The wanted post is gone from the site.',
  approved: 'Approved. It shows on the site within a few minutes.',
  rejected: 'Rejected. The listing and its photos are deleted.',
  deleted: 'Deleted. The listing and its photos are gone from the site.',
  photo: 'Photo removed. The change shows on the site within a few minutes.'
};

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Referrer-Policy', 'no-referrer');

  const q = req.query || {};
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const posted = req.method === 'POST';
  const pick = name => String(one(posted && body[name] != null ? body[name] : q[name]) || '');
  const key = pick('key'), id = pick('id'), action = pick('action'), t = pick('t');
  const wanted = pick('kind') === 'wanted';

  const problem = (status, title, text, extra = '') => res.status(status).send(page(title, `<div class="single"><h1>${esc(title)}</h1><div class="note">${text}</div>${extra}</div>`));

  if (!ADMIN_KEY) {
    return problem(500, 'Admin key not set', 'Add an <code>ADMIN_KEY</code> environment variable in Vercel (any long random string), redeploy, then open <code>/api/moderate?key=YOUR_KEY</code>.');
  }
  if (!configured) {
    return problem(500, 'Storage not connected', 'No Redis connection found. In Vercel open this project, go to <b>Storage</b>, and make sure the Redis store is <b>connected to this project</b>. Then redeploy.');
  }

  // ---- authorise: either the admin key, or a valid per-listing token for this exact action ----
  const byKey = safeEq(key, ADMIN_KEY);
  const byToken = !!(id && action && t) && safeEq(t, token(wanted ? `wanted:${id}` : id, action));
  if (!byKey && !byToken) return problem(401, 'Not allowed', 'This page needs your admin key.');

  const home = `/api/moderate?key=${encodeURIComponent(byKey ? key : '')}`;
  const back = byKey ? `<p class="acts"><a class="btn" href="${esc(home)}">Back to approvals</a></p>` : '';
  const auth = byKey
    ? `<input type="hidden" name="key" value="${esc(key)}">`
    : `<input type="hidden" name="t" value="${esc(t)}">`;

  // ---- one wanted post: ask first, then act ----
  if (wanted && id && action) {
    if (!['approve', 'reject', 'delete'].includes(action)) return problem(400, 'That did not work', 'Unknown action.', back);
    let w = null;
    try { const raw = await db.get(`wanted:${id}`); w = raw ? JSON.parse(raw) : null; }
    catch (e) { console.error('moderate: could not read the wanted post', e); return problem(500, 'Storage error', 'The post could not be read. Try again in a moment.', back); }
    if (!w) return problem(404, 'Nothing to do', 'This wanted post has already been rejected or deleted.', back);
    const live = w.status === 'approved';
    if (!posted) {
      if (action === 'approve' && live) return res.status(200).send(page('Already approved', `<div class="single"><h1>Already approved</h1><p class="lead">This wanted post is live on the site.</p>${wantedCard(w, '', 'h2')}${back}</div>`));
      const heading = action === 'approve' ? 'Approve this wanted post?' : live ? 'Remove this wanted post?' : 'Reject this wanted post?';
      return res.status(200).send(page(heading, `<div class="single"><h1>${heading}</h1><p class="lead">Nothing has changed yet. ${live ? 'It is live on the site now.' : 'It is waiting for your decision.'}</p>${wantedCard(w, wantedButtons(w, auth, [action]).replace(/ data-confirm="[^"]*"/, '').replace('btn"', 'btn btn-go"'), 'h2')}${back}</div>`));
    }
    let done;
    try {
      if (action === 'approve') {
        w.status = 'approved';
        w.approvedAt = w.approvedAt || new Date().toISOString();
        await db.set(`wanted:${id}`, JSON.stringify(w));
        await db.zrem('wanted:pending', id);
        await db.zadd('wanted:approved', Date.now(), id);
        done = 'wanted-approved';
      } else {
        await db.zrem('wanted:pending', id);
        await db.zrem('wanted:approved', id);
        await db.del(`wanted:${id}`);
        done = action === 'reject' ? 'wanted-rejected' : 'wanted-deleted';
      }
    } catch (e) {
      console.error('moderate: wanted action failed', e);
      return problem(500, 'That did not work', 'The change could not be saved. Try again in a moment.', back);
    }
    if (byKey) { res.statusCode = 303; res.setHeader('Location', `${home}&done=${done}`); return res.end(); }
    return res.status(200).send(page('Done', `<div class="single"><h1>Done</h1><p class="flash" role="status">${DONE}<span>${FLASH[done]}</span></p></div>`));
  }

  // ---- one listing: ask first, then act ----
  if (id && action) {
    const allowed = byKey ? ['approve', 'reject', 'delete', 'remove-photo'] : ['approve', 'reject', 'delete'];
    if (!allowed.includes(action)) return problem(400, 'That did not work', 'Unknown action.', back);

    let l = null;
    try { const raw = await db.get(`listing:${id}`); l = raw ? JSON.parse(raw) : null; }
    catch (e) { console.error('moderate: could not read the listing', e); return problem(500, 'Storage error', 'The listing could not be read. Try again in a moment.', back); }
    if (!l) return problem(404, 'Nothing to do', 'This listing has already been rejected or deleted.', back);
    const live = l.status === 'approved';

    // Opening a link never changes anything. Only the button (a POST) acts.
    if (!posted) {
      if (action === 'remove-photo') return problem(400, 'That did not work', 'Photos are removed with the button on the approvals page.', back);
      if (action === 'approve' && live) {
        return res.status(200).send(page('Already approved', `<div class="single"><h1>Already approved</h1><p class="lead">This listing is live on the site.</p>${card(l, 'show', '', '', 'h2')}${back}</div>`));
      }
      const heading = action === 'approve' ? 'Approve this listing?' : live ? 'Remove this listing from the site?' : 'Reject this listing?';
      const state = live ? 'It is live on the site now.' : 'It is waiting for your decision.';
      let cardHtml;
      if (action === 'approve') {
        // The token in an emailed link is for one action, so the other button is left off.
        cardHtml = card(l, 'pending', pendingActions(l, auth, null, byKey ? undefined : null), '', 'h2');
      } else {
        const label = live ? 'Remove it' : 'Reject and delete';
        cardHtml = card(l, 'show', `<form method="post" action="/api/moderate">${auth}<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="action" value="${esc(action)}"><button class="btn btn-go" type="submit">${label}</button></form>${photosOf(l).length ? '<p class="hint">Its photos are deleted with it.</p>' : ''}`, '', 'h2');
      }
      return res.status(200).send(page(heading, `<div class="single"><h1>${heading}</h1><p class="lead">Nothing has changed yet. ${state}</p>${cardHtml}${back}</div>`));
    }

    let done;
    try {
      if (action === 'approve') {
        const photos = photosOf(l);
        const keep = new Set(many(body.keep));
        const kept = photos.filter(p => keep.has(p.id)).map(p => ({ ...p, status: 'approved' }));
        const dropped = photos.filter(p => !keep.has(p.id));
        l.status = 'approved';
        l.approvedAt = l.approvedAt || new Date().toISOString();
        if (photos.length) l.photos = kept;
        await db.set(`listing:${id}`, JSON.stringify(l));
        await db.zrem('listings:pending', id);
        await db.zadd('listings:approved', Date.now(), id);
        await removePhotos(dropped);
        done = 'approved';
        // Anyone with a part alert that matches this listing is emailed now. A failure here
        // never undoes the approval.
        if (!live && mailReady()) {
          try { await notify([privateItem(l)], origin(req)); } catch (e) { console.error('moderate: alert emails failed', e); }
        }
      } else if (action === 'remove-photo') {
        const photoId = pick('photo');
        const photos = photosOf(l);
        const gone = photos.filter(p => p.id === photoId);
        if (gone.length) {
          l.photos = photos.filter(p => p.id !== photoId);
          await db.set(`listing:${id}`, JSON.stringify(l));
          await removePhotos(gone);
        }
        done = 'photo';
      } else {
        await db.zrem('listings:pending', id);
        await db.zrem('listings:approved', id);
        await db.del(`listing:${id}`);
        await removePhotos(photosOf(l));
        done = action === 'reject' ? 'rejected' : 'deleted';
      }
    } catch (e) {
      console.error('moderate: action failed', e);
      return problem(500, 'That did not work', 'The change could not be saved. Try again in a moment.', back);
    }
    if (byKey) { res.statusCode = 303; res.setHeader('Location', `${home}&done=${done}`); return res.end(); }
    return res.status(200).send(page('Done', `<div class="single"><h1>Done</h1><p class="flash" role="status">${DONE}<span>${FLASH[done]}</span></p></div>`));
  }

  // ---- the approvals page ----
  if (!byKey) return problem(401, 'Not allowed', 'This page needs your admin key.');
  let pending = [], live = [], wantedPending = [], wantedLive = [], waiting = [], clicks = null, feed = null;
  try {
    [pending, live, wantedPending, wantedLive, waiting] = await Promise.all([
      loadListings('listings:pending'), loadListings('listings:approved'),
      loadWanted('wanted:pending'), loadWanted('wanted:approved'), demand().catch(() => [])
    ]);
    // The click report is extra: if it cannot be read, the rest of the page still opens.
    [clicks, feed] = await Promise.all([report().catch(e => { console.error('moderate: click report failed', e); return null; }), cachedShops().catch(() => null)]);
  }
  catch (e) { console.error('moderate: could not load listings', e); return problem(500, 'Storage error', 'The listings could not be read. Try again in a moment.'); }

  const pendingHtml = pending.length
    ? pending.map(l => card(l, 'pending', pendingActions(l, auth))).join('')
    : `<p class="empty"><strong>Nothing is waiting.</strong>New listings show up here, and in your inbox if email is set up.</p>`;
  const liveHtml = live.length
    ? live.map(l => card(l, 'live', `<form method="post" action="/api/moderate" data-confirm="Delete this listing from the site? ${photosOf(l).length ? 'Its photos are deleted too. ' : ''}This cannot be undone.">${auth}<input type="hidden" name="id" value="${esc(l.id)}"><input type="hidden" name="action" value="delete"><button class="btn" type="submit">Delete listing</button></form>`, auth)).join('')
    : `<p class="empty"><strong>No private listings are live.</strong>Approved listings show up here so you can take them down later.</p>`;

  const wantedPendingHtml = wantedPending.map(w => wantedCard(w, wantedButtons(w, auth, ['approve', 'reject']))).join('');
  const wantedLiveHtml = wantedLive.map(w => wantedCard(w, wantedButtons(w, auth, ['delete']))).join('');
  const todo = pending.length + wantedPending.length;
  const people = waiting.reduce((n, g) => n + g.people, 0);
  const demandHtml = waiting.length
    ? `<ul class="demand">${waiting.slice(0, 40).map(g => `<li><span>${esc(g.q)}</span><b>${g.people === 1 ? '1 person' : g.people + ' people'}</b></li>`).join('')}</ul>`
    : `<p class="empty"><strong>No part alerts yet.</strong>When someone asks to be emailed about a part, what they are waiting for shows here. Email addresses are never shown.</p>`;

  // ---- buyers sent to shops and sellers ----
  const monthName = key => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${key}-15T00:00:00Z`));
  const titles = new Map();
  for (const p of (feed && feed.products) || []) if (p.page) titles.set(p.page, p.n);
  for (const l of live) { const at = listingPage(l); if (at) titles.set(at, l.title); }
  const partName = at => titles.get(at) || decodeURIComponent(String(at).replace(/^\/part\//, '')).replace(/-/g, ' ');
  const num = n => Number(n || 0).toLocaleString('en-US');
  let clicksHtml, sentThisMonth = 0;
  if (!clicks) {
    clicksHtml = '<p class="empty"><strong>The counts could not be read just now.</strong>Reload the page in a moment.</p>';
  } else {
    sentThisMonth = clicks.rows.filter(r => r.shop).reduce((n, r) => n + r.month, 0);
    const any = clicks.rows.some(r => r.total > 0);
    const table = `<div class="table-box" tabindex="0" role="region" aria-label="Taps by where they went"><table class="clicks"><thead><tr><th scope="col">Sent to</th><th scope="col">Today</th><th scope="col">Last 7 days</th><th scope="col">${esc(monthName(clicks.month))}</th><th scope="col">${esc(monthName(clicks.lastMonth))}</th><th scope="col">Since counting began</th></tr></thead><tbody>${
      clicks.rows.map(r => `<tr><th scope="row">${esc(r.name)}</th><td>${num(r.today)}</td><td>${num(r.week)}</td><td>${num(r.month)}</td><td>${num(r.lastMonth)}</td><td>${num(r.total)}</td></tr>`).join('')}</tbody></table></div>`;
    const tops = clicks.rows.filter(r => r.top && r.top.length).map(r => `<h3 class="sub">Most tapped in ${esc(monthName(clicks.month))}: ${esc(r.name)}</h3><ol class="demand">${r.top.map(t => `<li><span>${esc(partName(t.member))}</span><b>${num(t.score)}</b></li>`).join('')}</ol>`).join('');
    clicksHtml = table + (any ? tops : '<p class="group-note">Nothing has been counted yet. Counting starts with the first tap after this version goes live.</p>');
  }

  const flash = FLASH[pick('done')];
  const top = `<nav class="top-links" aria-label="Sections"><a class="tab${todo ? ' has' : ''}" href="#waiting">Waiting <b>${todo}</b></a><a class="tab" href="#live">Live <b>${live.length + wantedLive.length}</b></a><a class="tab" href="#alerts">Alerts <b>${people}</b></a><a class="tab" href="#clicks">Clicks <b>${num(sentThisMonth)}</b></a></nav>`;

  return res.status(200).send(page('Approvals', `
    <h1>Approvals</h1>
    <p class="lead">Nothing a seller sends is public until you approve it here. Photos are yours to keep or remove one by one.</p>
    ${flash ? `<p class="flash" role="status">${DONE}<span>${flash}</span></p>` : ''}
    ${blobConfigured() ? '' : `<p class="note" id="storageOff"><b>Photo uploads are off.</b> No photo storage is connected to this project yet, so listings arrive without their photos. In Vercel open this project, go to <b>Storage</b>, create a <b>Blob</b> store with <b>Public</b> access, then redeploy. This note disappears once it is on.</p>`}
    ${mailReady() ? '' : `<p class="note" id="mailOff"><b>Part alerts are off.</b> No email service key is set for this project, so the alert form is hidden on the site. Add <code>RESEND_API_KEY</code> in Vercel and redeploy.</p>`}
    <section class="group" id="waiting" aria-labelledby="waitingTitle"><div class="group-head"><h2 id="waitingTitle">Waiting for you</h2><span class="count">${todo}</span></div>${todo ? (pending.length ? pendingHtml : '') + wantedPendingHtml : pendingHtml}</section>
    <section class="group" id="live" aria-labelledby="liveTitle"><div class="group-head"><h2 id="liveTitle">Live on the site</h2><span class="count">${live.length + wantedLive.length}</span></div>${live.length || !wantedLive.length ? liveHtml : ''}${wantedLiveHtml}</section>
    <section class="group" id="alerts" aria-labelledby="alertsTitle"><div class="group-head"><h2 id="alertsTitle">What people are waiting for</h2><span class="count">${people}</span></div>
      <p class="group-note">Part alerts that people confirmed. This is the list to show a shop: it is what buyers asked for and could not find.</p>${demandHtml}</section>
    <section class="group" id="clicks" aria-labelledby="clicksTitle"><div class="group-head"><h2 id="clicksTitle">Buyers sent to shops</h2><span class="count">${num(sentThisMonth)} this month</span></div>
      <p class="group-note">One count each time someone follows “View at shop”, a seller’s contact button or a wanted post’s contact button. The same person on the same part within 10 minutes counts once, and search-engine robots are left out. Days and months are UAE time. Shop links carry <code>utm_source=parthunter</code>, so a shop can check these numbers against its own store’s visitor report.</p>${clicksHtml}</section>
`, top));
}
