// api/_alerts.js: part alerts. "Email me when a B58 downpipe is listed."
// (Files starting with "_" in api/ are helpers, not endpoints.)
//
// An alert is { id, email, q, tokens, createdAt, confirmed }. Nothing is emailed until the person
// confirms from their own inbox, and every alert email carries a link that stops it.
// Matching uses the same rules as the search box.

import { createHmac } from 'crypto';
import { db } from './_db.js';
import { scoreItem } from './_match.js';
import { sendMail } from './_mail.js';
import { money } from './_html.js';

export function alertToken(id, action) {
  return createHmac('sha256', process.env.ADMIN_KEY || 'no-key').update(`alert:${id}:${action}`).digest('hex').slice(0, 32);
}

export async function loadAlerts(zset) {
  const ids = await db.zrevrange(zset);
  if (!ids || !ids.length) return [];
  const raws = await db.mget(ids.map(i => `alert:${i}`));
  return raws.map(r => { try { return JSON.parse(r); } catch { return null; } }).filter(Boolean);
}

export async function removeAlert(id) {
  await db.zrem('alerts:on', id);
  await db.zrem('alerts:all', id);
  await db.del(`alert:${id}`);
}

const LISTED = 6;       // parts named in one email
const MAX_EMAILS = 300; // per run, so a mistake cannot flood inboxes

// Emails everyone whose alert matches one of these newly listed parts. One email per alert.
// items are catalogue items (title, tokens, page, price, seller...). Gives the number of emails sent.
export async function notify(items, site) {
  if (!items.length) return 0;
  const alerts = (await loadAlerts('alerts:on')).filter(a => a.confirmed && Array.isArray(a.tokens) && a.tokens.length);
  let sent = 0;
  for (const alert of alerts) {
    if (sent >= MAX_EMAILS) break;
    const hits = items.filter(item => scoreItem(item, alert.tokens, false));
    if (!hits.length) continue;
    const lines = hits.slice(0, LISTED).map(item => {
      const price = item.price === null ? 'price on request' : `${item.from ? 'from ' : ''}AED ${money(item.price)}`;
      return `${item.title}\n${price}, ${item.kind === 'private' ? 'private seller' : item.seller}\n${site}${item.page}`;
    });
    const stop = `${site}/api/alerts?id=${alert.id}&do=stop&t=${alertToken(alert.id, 'stop')}`;
    const ok = await sendMail({
      to: alert.email,
      subject: hits.length === 1 ? `Listed on PartHunter: ${hits[0].title}`.slice(0, 120) : `${hits.length} new listings for "${alert.q}" on PartHunter`,
      text: `You asked PartHunter to tell you when "${alert.q}" is listed.\n\n` +
        `${hits.length === 1 ? 'This was just listed or is back in stock:' : 'These were just listed or are back in stock:'}\n\n${lines.join('\n\n')}\n` +
        (hits.length > LISTED ? `\nAnd ${hits.length - LISTED} more: ${site}/?q=${encodeURIComponent(alert.q)}\n` : '') +
        `\nPrices and stock are the seller's own. PartHunter does not sell parts: you deal with the seller.\n\n` +
        `Stop this alert: ${stop}\n`,
      headers: { 'List-Unsubscribe': `<${stop}>` }
    });
    if (ok) {
      sent++;
      try { await db.set(`alert:${alert.id}`, JSON.stringify({ ...alert, lastSentAt: new Date().toISOString(), sent: (alert.sent || 0) + 1 })); } catch (e) { /* the email went out, the count did not */ }
    }
  }
  return sent;
}

// What people are waiting for, most asked first: [{ q, people }]. No email addresses.
export async function demand() {
  const groups = new Map();
  for (const a of (await loadAlerts('alerts:on')).filter(x => x.confirmed)) {
    const key = (a.tokens || []).slice().sort().join(' ');
    const g = groups.get(key) || { q: a.q, people: 0 };
    g.people++;
    groups.set(key, g);
  }
  return [...groups.values()].sort((x, y) => y.people - x.people);
}
