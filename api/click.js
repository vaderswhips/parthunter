// api/click.js: counts one tap that leaves PartHunter for a shop, a private seller or a wanted
// post's buyer. The site sends it as the person taps "View at shop", "WhatsApp seller" and so on.
//
//   POST { k: "shop" | "private" | "wanted", s: "<shop name>", p: "/part/..." }
//
// It always answers 204 with nothing in it, counted or not. A tap is not counted when:
//   - it names a shop PartHunter does not list
//   - the same connection tapped the same part in the last 10 minutes (a double tap, a re-open)
//   - one connection has sent more than 60 in an hour (a script, not a buyer)
//   - a known search-engine or preview robot sent it
// The connection is told apart by a one-way code made from its IP address, kept for an hour at
// most. The IP address itself is never stored, and nothing about the person is kept with a count.

import { createHmac } from 'crypto';
import { db, configured } from './_db.js';
import { SHOPS } from './_shops.js';
import { record } from './_clicks.js';

const PER_HOUR = 60;
const SAME_PART_SECONDS = 600;
const ROBOT = /bot\b|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|headless|lighthouse|pingdom|uptime/i;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const done = () => { res.statusCode = 204; res.end(); };
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
  if (!configured) return done();

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  if (!body || typeof body !== 'object') return done();

  let who = null;
  if (body.k === 'shop') {
    const shop = SHOPS.find(s => s.name === String(body.s || ''));
    who = shop ? shop.slug : null;
  } else if (body.k === 'private' || body.k === 'wanted') {
    who = body.k;
  }
  if (!who) return done();
  const page = typeof body.p === 'string' && /^\/part\/[A-Za-z0-9%._~-]{1,300}$/.test(body.p) ? body.p : '';
  if (ROBOT.test(String(req.headers['user-agent'] || ''))) return done();

  try {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const code = createHmac('sha256', process.env.ADMIN_KEY || 'no-key').update(`click:${ip}`).digest('hex').slice(0, 24);
    if (await db.bump(`rate:click:${code}`, 3600) > PER_HOUR) return done();
    const what = createHmac('sha256', 'part').update(`${who}:${page}`).digest('hex').slice(0, 16);
    if (!(await db.once(`click:seen:${code}:${what}`, SAME_PART_SECONDS))) return done();
    await record(who, page);
  } catch (e) { console.error('click: not counted', e && e.message); }
  return done();
}
