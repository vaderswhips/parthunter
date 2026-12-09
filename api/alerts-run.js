// api/alerts-run.js: the daily check for part alerts. Vercel runs it once a day (see "crons"
// in vercel.json). It compares the shops' stock with what was in stock at the last check and
// emails each person whose alert matches something new or back in stock.
//
// It is safe for anyone to open this address: it only ever emails about parts that are new since
// the last check, and it refuses to run twice within 20 minutes.

import { db, configured } from './_db.js';
import { readShops, saveFeed } from './_shops.js';
import { loadCatalogue } from './_catalogue.js';
import { mailReady, origin } from './_mail.js';
import { notify, loadAlerts, removeAlert } from './_alerts.js';
import { loadWanted, isCurrent } from './_wanted.js';

const GAP = 20 * 60 * 1000;
const UNCONFIRMED_DAYS = 7;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!configured) return res.status(503).json({ error: 'no database' });

  try {
    const last = Number(await db.get('alerts:lastrun')) || 0;
    if (Date.now() - last < GAP) return res.status(200).json({ ok: true, skipped: 'ran less than 20 minutes ago' });
    await db.set('alerts:lastrun', String(Date.now()));

    // Housekeeping first, so it happens even on a day the shops cannot be read.
    // People who never confirmed are forgotten after a week, and wanted posts are deleted once
    // their 60 days are over.
    let forgotten = 0, expired = 0;
    for (const a of await loadAlerts('alerts:all')) {
      if (!a.confirmed && Date.now() - Date.parse(a.createdAt) > UNCONFIRMED_DAYS * 86400000) { await removeAlert(a.id); forgotten++; }
    }
    for (const w of await loadWanted('wanted:approved')) {
      if (!isCurrent(w)) { await db.zrem('wanted:approved', w.id); await db.del(`wanted:${w.id}`); expired++; }
    }

    // A fresh, complete read of every shop. A partial read would make missing parts look new next time.
    const feed = await readShops();
    if (!feed.products.length || feed.errors.length) return res.status(200).json({ ok: false, skipped: 'the shops could not be read completely', errors: feed.errors });
    await saveFeed(feed);

    const cat = await loadCatalogue();
    const inStock = cat.items.filter(i => i.kind === 'shop' && i.available);
    const now = inStock.map(i => i.key);

    let before = null;
    try { before = JSON.parse(await db.get('alerts:seen')); } catch (e) { before = null; }
    await db.set('alerts:seen', JSON.stringify(now));

    // The first check only records what is in stock: nothing is "new" yet.
    if (!Array.isArray(before)) return res.status(200).json({ ok: true, first: true, inStock: now.length, forgotten, expired });

    const known = new Set(before);
    const fresh = inStock.filter(i => !known.has(i.key));
    const emails = fresh.length && mailReady() ? await notify(fresh, origin(req)) : 0;
    return res.status(200).json({ ok: true, inStock: now.length, new: fresh.length, emails, forgotten, expired });
  } catch (e) {
    console.error('alerts-run failed', e);
    return res.status(500).json({ error: 'failed' });
  }
}
