// api/moderate.js: PartHunter listing admin (Vercel)
//
// Open  https://parthunter.ae/api/moderate?key=YOUR_ADMIN_KEY  to see the queue.
//   Pending listings: Approve or Reject
//   Live listings:    Delete
// Email links use a per-listing HMAC token instead of the key, so the key
// never travels in email. An email link only opens a page that shows the listing
// with one button: nothing changes until that button is pressed. Programs that
// open the links in an email (mail scanners, link previews) cannot approve or
// delete anything that way.

import { createHmac, timingSafeEqual } from 'crypto';
import { db, configured, loadListings } from './_db.js';
import { readContact, showPrice, publicListing } from './_listing.js';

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

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · PartHunter admin</title>
<style>
:root{color-scheme:light dark;--bg:#F4F5F7;--surf:#FFFFFF;--rule:#CDD2DA;--t:#13161C;--t2:#454D5B;--t3:#626B7A;--red:#B3260F;--act:#13161C;--act-t:#FFFFFF;--yel:#FFF0A3;--yel-rule:#E0CB63;--yel-t:#4D3F00}
@media (prefers-color-scheme:dark){:root{--bg:#0F1217;--surf:#171B22;--rule:#2A303A;--t:#ECEEF2;--t2:#B3B9C4;--t3:#8D96A5;--red:#FF8B74;--act:#ECEEF2;--act-t:#13161C;--yel:#2A250D;--yel-rule:#5A4F1C;--yel-t:#F3E08A}}
*{box-sizing:border-box;margin:0}body{background:var(--bg);color:var(--t);font:16px/1.5 system-ui,-apple-system,'Segoe UI',Arial,sans-serif;padding:28px 18px 60px;max-width:860px;margin:0 auto}
h1{font-size:28px;line-height:1.15;margin-bottom:4px}.sub{color:var(--t2);margin-bottom:28px;font-size:15px}
h2{font-size:18px;margin:32px 0 12px;padding-top:12px;border-top:2px solid var(--t)}
.card{background:var(--surf);border:1px solid var(--rule);border-radius:12px;padding:18px 18px 16px;margin-bottom:12px}
.row{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}.name{font-weight:650;font-size:17px;overflow-wrap:anywhere}
.meta{color:var(--t2);font-size:14.5px;margin-top:4px;overflow-wrap:anywhere}.meta b{color:var(--t);font-weight:600}
.desc{color:var(--t2);font-size:15px;margin-top:10px;white-space:pre-wrap;overflow-wrap:anywhere}
.price{font-weight:700;font-size:19px;white-space:nowrap}
.acts{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border-radius:8px;border:1.5px solid var(--t);color:var(--t);text-decoration:none;font-size:15px;font-weight:650}
button.btn{background:none;font-family:inherit;cursor:pointer}
.pub{margin-top:12px;padding-top:10px;border-top:1px solid var(--rule);font-size:14.5px;color:var(--t2);overflow-wrap:anywhere}.pub b{color:var(--t);font-weight:600}
.warn{margin-top:12px;background:var(--yel);color:var(--yel-t);border:1px solid var(--yel-rule);border-radius:8px;padding:10px 12px;font-size:14.5px}
.btn.ok{background:var(--act);border-color:var(--act);color:var(--act-t)}.btn.no{color:var(--red);border-color:var(--red)}.btn.del{color:var(--t)}
.btn:focus-visible,a:focus-visible{outline:2px solid var(--t);outline-offset:2px}
.empty{color:var(--t2);padding:12px 0}.note{background:var(--yel);color:var(--yel-t);border:1px solid var(--yel-rule);border-radius:12px;padding:14px 16px;font-size:15px;margin-bottom:20px}
.ok-msg{color:var(--t)}.badge{display:inline-block;font-size:12px;font-weight:650;padding:3px 8px;border-radius:4px;border:1px solid var(--t3);color:var(--t2);margin-left:8px;vertical-align:middle}
code{background:var(--bg);border:1px solid var(--rule);padding:1px 6px;border-radius:4px;font-size:14px}
a.back{color:var(--t);font-size:15px}
</style></head><body>${body}</body></html>`;
}

// A seller can type anything into the link field. Only a real web address becomes
// a clickable link here; anything else is shown as plain text.
function linkHtml(link) {
  if (!link) return '';
  if (/^https?:\/\//i.test(link)) return ` · <a href="${esc(link)}" target="_blank" rel="noopener noreferrer" style="color:inherit">link</a>`;
  return ` · ${esc(link)}`;
}

// What buyers will get if this listing is live, worked out by the same code that publishes it.
function publishedHtml(l) {
  const out = publicListing(l);
  const reach = readContact(l.contact);
  const price = out.price === null ? 'no price (it shows "Ask the seller")' : esc(showPrice(out.price));
  if (!out.url) {
    return `<div class="warn">No phone number, email or link could be read from this listing. If it goes live, buyers have no way to reach the seller.</div>`;
  }
  let way;
  if (out.contact === 'whatsapp') way = `a WhatsApp chat with ${esc(reach.label)}`;
  else if (out.contact === 'phone') way = `a call to ${esc(reach.label)}`;
  else if (out.contact === 'email') way = `an email to ${esc(reach.label)}`;
  else way = `only the seller's link, because no phone number or email could be read`;
  return `<div class="pub"><b>Buyers get:</b> ${price}, and ${way}${out.link ? `, plus the seller's link to photos or an ad` : ''}.</div>`;
}

function card(l, actions) {
  const amount = publicListing(l).price;
  return `<div class="card"><div class="row"><div>
    <div class="name">${esc(l.title)}<span class="badge">${esc(l.condition)}</span></div>
    <div class="meta"><b>${esc(l.car)}</b> · ${esc(l.contact)}${linkHtml(l.link)}</div>
    ${l.description ? `<div class="desc">${esc(l.description)}</div>` : ''}
    <div class="meta" style="margin-top:8px;color:var(--t3)">${esc(new Date(l.submittedAt).toLocaleString('en-GB', { timeZone: 'Asia/Dubai' }))} · id ${esc(l.id)}</div>
  </div><div class="price">${amount === null ? esc(l.price) : esc(showPrice(amount).replace('AED ', ''))} <span style="color:var(--t3);font-size:12px">AED</span></div></div>
  ${publishedHtml(l)}
  <div class="acts">${actions}</div></div>`;
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');

  const q = req.query || {};
  const key = q.key || '';
  const { id, action, t } = q;

  if (!ADMIN_KEY) {
    return res.status(500).send(page('Setup needed', `<h1>Admin key not set</h1><div class="note">Add an <code>ADMIN_KEY</code> environment variable in Vercel (any long random string), redeploy, then open <code>/api/moderate?key=YOUR_KEY</code>.</div>`));
  }
  if (!configured) {
    return res.status(500).send(page('Setup needed', `<h1>Storage not connected</h1><div class="note">No Redis connection found. In Vercel open this project → <b>Storage</b>, make sure the Redis store is <b>connected to this project</b> (it should add a <code>REDIS_URL</code> variable under Settings → Environment Variables), then redeploy.</div>`));
  }

  // ---- authorise: either the admin key, or a valid per-listing token for this exact action ----
  const byKey = safeEq(key, ADMIN_KEY);
  const byToken = id && action && t && safeEq(t, token(id, action));
  if (!byKey && !byToken) return res.status(401).send(page('Not allowed', `<h1>Not allowed</h1><div class="note">This page needs your admin key.</div>`));

  const home = `/api/moderate?key=${encodeURIComponent(byKey ? key : '')}`;
  const back = byKey ? `<a class="back" href="${home}">Back to admin</a>` : '';

  // ---- actions ----
  if (id && action) {
    if (!['approve', 'reject', 'delete'].includes(action)) {
      return res.status(400).send(page('Error', `<h1>Couldn't do that</h1><div class="note">Unknown action.</div>${back}`));
    }

    // A link from an email: show the listing and ask first. Only the button (a POST) acts.
    if (!byKey && req.method !== 'POST') {
      let l = null;
      try { const raw = await db.get(`listing:${id}`); l = raw ? JSON.parse(raw) : null; }
      catch (e) { console.error('moderate: could not read the listing', e); return res.status(500).send(page('Error', `<h1>Storage error</h1><div class="note">The listing could not be read. Try the link again in a moment.</div>`)); }
      if (!l) return res.status(404).send(page('Already handled', `<h1>Nothing to do</h1><div class="sub">This listing has already been rejected or deleted.</div>`));
      const live = l.status === 'approved';
      if (action === 'approve' && live) return res.status(200).send(page('Already live', `<h1>Already approved</h1><div class="sub">This listing is live on the site.</div>${card(l, '')}`));
      const heading = action === 'approve' ? 'Approve this listing?' : live ? 'Remove this listing from the site?' : 'Reject this listing?';
      const label = action === 'approve' ? 'Approve and publish' : live ? 'Remove it' : 'Reject and delete';
      const post = `/api/moderate?id=${encodeURIComponent(id)}&action=${encodeURIComponent(action)}&t=${encodeURIComponent(t)}`;
      return res.status(200).send(page(heading, `<h1>${heading}</h1><div class="sub">Nothing has changed yet. ${live ? 'It is live on the site now.' : 'It is waiting for your decision.'}</div>${card(l, `<form method="post" action="${post}"><button class="btn ${action === 'approve' ? 'ok' : 'no'}" type="submit">${label}</button></form>`)}`));
    }

    try {
      if (action === 'approve') {
        const raw = await db.get(`listing:${id}`);
        if (!raw) throw new Error('Listing not found (maybe already handled).');
        const l = JSON.parse(raw); l.status = 'approved'; l.approvedAt = new Date().toISOString();
        await db.set(`listing:${id}`, JSON.stringify(l));
        await db.zrem('listings:pending', id);
        await db.zadd('listings:approved', Date.now(), id);
      } else {
        await db.zrem('listings:pending', id);
        await db.zrem('listings:approved', id);
        await db.del(`listing:${id}`);
      }
    } catch (e) {
      return res.status(400).send(page('Error', `<h1>Couldn't do that</h1><div class="note">${esc(e.message)}</div>${back}`));
    }
    if (byKey) { res.statusCode = 302; res.setHeader('Location', home); return res.end(); }
    const verb = action === 'approve' ? 'Approved. It shows on the site within a few minutes.' : action === 'reject' ? 'Rejected and removed.' : 'Deleted.';
    return res.status(200).send(page('Done', `<h1 class="ok-msg">${verb}</h1><div class="sub">Listing ${esc(id)}</div>`));
  }

  // ---- admin page ----
  if (!byKey) return res.status(401).send(page('Not allowed', `<h1>Not allowed</h1>`));
  let pending = [], live = [];
  try { [pending, live] = await Promise.all([loadListings('listings:pending'), loadListings('listings:approved')]); }
  catch (e) { return res.status(500).send(page('Error', `<h1>Storage error</h1><div class="note">${esc(e.message)}</div>`)); }

  const k = encodeURIComponent(key);
  const pendingHtml = pending.length
    ? pending.map(l => card(l, `<a class="btn ok" href="/api/moderate?key=${k}&id=${l.id}&action=approve">Approve</a><a class="btn no" href="/api/moderate?key=${k}&id=${l.id}&action=reject" onclick="return confirm('Reject and delete this listing?')">Reject</a>`)).join('')
    : `<div class="empty">Nothing waiting.</div>`;
  const liveHtml = live.length
    ? live.map(l => card(l, `<a class="btn del" href="/api/moderate?key=${k}&id=${l.id}&action=delete" onclick="return confirm('Remove this listing from the site?')">Delete</a>`)).join('')
    : `<div class="empty">No community listings live yet.</div>`;

  return res.status(200).send(page('Listings', `
    <h1>Listings</h1><div class="sub">${pending.length} pending · ${live.length} live</div>
    <h2>Pending approval</h2>${pendingHtml}
    <h2>Live on the site</h2>${liveHtml}`));
}
