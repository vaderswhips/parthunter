// api/wanted.js: wanted posts.
//   GET   the approved posts from the last 60 days, newest first
//   POST  { part, car, budget, contact, note }  a new post, held until it is approved
//
// Needs the database (api/_db.js). ADMIN_KEY and RESEND_API_KEY as for listings.

import { createHmac } from 'crypto';
import { db, configured } from './_db.js';
import { readContact, readPrice, showPrice } from './_listing.js';
import { loadWanted, publicWanted, isCurrent } from './_wanted.js';
import { sendMail, origin } from './_mail.js';

const PER_HOUR = 6;
const clean = (value, max) => String(value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export default async function handler(req, res) {
  if (req.method === 'GET') {
    if (!configured) { res.setHeader('Cache-Control', 'no-store'); return res.status(200).json({ posts: [], note: 'storage not connected' }); }
    try {
      const posts = (await loadWanted('wanted:approved')).filter(w => w.status === 'approved' && isCurrent(w)).map(publicWanted).filter(p => p.url);
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
      return res.status(200).json({ posts });
    } catch (e) {
      console.error('wanted: read failed', e);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(500).json({ posts: [], error: 'Could not load the wanted posts.' });
    }
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST only' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const part = clean(body.part, 100);
  const car = clean(body.car, 80);
  const budgetText = clean(body.budget, 20);
  const contact = clean(body.contact, 120);
  const note = clean(body.note, 400);

  const errors = [];
  if (part.length < 3) errors.push('Say which part you are hunting.');
  const budget = budgetText ? readPrice(budgetText) : null;
  if (budgetText && budget === null) errors.push('Write the budget as a number in AED, or leave it empty.');
  if (!readContact(contact)) errors.push('Give a phone number or an email address sellers can reach you on.');
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });

  if (!configured) return res.status(200).json({ ok: true, pending: true, note: 'storage not connected' });

  try {
    const who = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const key = createHmac('sha256', process.env.ADMIN_KEY || 'no-key').update(`wanted:${who}`).digest('hex').slice(0, 24);
    if (await db.bump(`rate:wanted:${key}`, 3600) > PER_HOUR) return res.status(429).json({ error: 'Too many wanted posts were sent from this connection in the last hour. Try again later.' });
  } catch (e) { console.error('wanted: rate check failed', e); }

  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const post = { id, part, car, budget: budget === null ? '' : String(budget), contact, note, status: 'pending', submittedAt: new Date().toISOString() };
  try {
    await db.set(`wanted:${id}`, JSON.stringify(post));
    await db.zadd('wanted:pending', Date.now(), id);
  } catch (e) {
    console.error('wanted: save failed', e);
    return res.status(500).json({ error: 'Could not save the post. Try again in a moment.' });
  }

  // Tell the owner, with links that open a page with one button each.
  const adminKey = process.env.ADMIN_KEY || '';
  if (adminKey) {
    const token = action => createHmac('sha256', adminKey).update(`wanted:${id}:${action}`).digest('hex').slice(0, 32);
    const site = origin(req);
    await sendMail({
      from: 'PartHunter Listings <listings@mail.parthunter.ae>',
      to: 'partner@parthunter.ae',
      subject: `Wanted post to review: ${part}`.slice(0, 120),
      text: `A new wanted post is waiting.\n\nHunting:  ${part}\nCar:      ${car || 'not given'}\nBudget:   ${budget === null ? 'not given' : showPrice(budget)}\nContact:  ${contact}\nNote:     ${note || 'none'}\n\n` +
        `Approve: ${site}/api/moderate?kind=wanted&id=${id}&action=approve&t=${token('approve')}\n` +
        `Reject:  ${site}/api/moderate?kind=wanted&id=${id}&action=reject&t=${token('reject')}\n\n` +
        `Each link opens a page with the post and one button to confirm.\n`
    });
  }
  return res.status(200).json({ ok: true, pending: true });
}
