// api/_clicks.js: counting the taps that send a buyer to a shop, a private seller or a wanted
// post's buyer. (Files starting with "_" in api/ are helpers, not endpoints.)
//
// Only totals are kept: who the tap went to, which part, and the day. Nothing about the person.
//   clicks:d:<day>:<who>     taps on one UAE day          (<who> is a shop's slug, "private" or "wanted")
//   clicks:m:<month>:<who>   taps in one month
//   clicks:t:<who>           taps since counting began
//   clicks:p:<month>:<who>   that month's taps per part page (a sorted set)

import { db } from './_db.js';
import { SHOPS } from './_shops.js';

const uae = (date, opts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', ...opts }).format(date);
export const dayOf = date => uae(date, { year: 'numeric', month: '2-digit', day: '2-digit' });   // 2026-12-10
export const monthOf = date => dayOf(date).slice(0, 7);                                            // 2026-12

export async function record(who, page) {
  const now = new Date();
  await Promise.all([
    db.incr(`clicks:d:${dayOf(now)}:${who}`),
    db.incr(`clicks:m:${monthOf(now)}:${who}`),
    db.incr(`clicks:t:${who}`),
    page ? db.zincr(`clicks:p:${monthOf(now)}:${who}`, page) : null
  ]);
}

// Everything the approvals page shows. rows: one per shop, then private sellers and wanted posts.
export async function report() {
  const now = new Date();
  const days = [];
  for (let i = 0; i < 7; i++) days.push(dayOf(new Date(now.getTime() - i * 86400000)));
  const month = monthOf(now);
  const first = new Date(`${month}-01T12:00:00+04:00`);
  const lastMonth = monthOf(new Date(first.getTime() - 5 * 86400000));
  const whos = [...SHOPS.map(s => ({ who: s.slug, name: s.name, shop: true })), { who: 'private', name: 'Private sellers' }, { who: 'wanted', name: 'Wanted posts (buyers contacted)' }];

  const keys = [];
  for (const w of whos) {
    for (const d of days) keys.push(`clicks:d:${d}:${w.who}`);
    keys.push(`clicks:m:${month}:${w.who}`, `clicks:m:${lastMonth}:${w.who}`, `clicks:t:${w.who}`);
  }
  const values = (await db.mget(keys)).map(v => Number(v) || 0);
  const rows = [];
  let at = 0;
  for (const w of whos) {
    const perDay = values.slice(at, at + 7); at += 7;
    const [thisMonth, prevMonth, total] = values.slice(at, at + 3); at += 3;
    const top = w.who === 'wanted' ? [] : await db.ztop(`clicks:p:${month}:${w.who}`, 8);
    rows.push({ ...w, today: perDay[0], week: perDay.reduce((a, b) => a + b, 0), month: thisMonth, lastMonth: prevMonth, total, top });
  }
  return { rows, month, lastMonth };
}
