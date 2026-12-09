// api/_wanted.js: wanted posts. "Hunting a B58 downpipe."
// (Files starting with "_" in api/ are helpers, not endpoints.)
//
// A post is { id, part, car, budget, contact, note, status, submittedAt, approvedAt }.
// Like a listing, nothing is public until it is approved on the approvals page.

import { db } from './_db.js';
import { readContact, readPrice } from './_listing.js';

export const WANTED_DAYS = 60;   // an approved post is shown for this long, then drops off the page

export async function loadWanted(zset) {
  const ids = await db.zrevrange(zset);
  if (!ids || !ids.length) return [];
  const raws = await db.mget(ids.map(i => `wanted:${i}`));
  return raws.map(r => { try { return JSON.parse(r); } catch { return null; } }).filter(Boolean);
}

export function isCurrent(w) {
  const at = Date.parse(w.approvedAt || w.submittedAt || '');
  return !isNaN(at) && Date.now() - at < WANTED_DAYS * 86400000;
}

// What sellers see for one approved post: what is wanted, and one way to reach the buyer.
export function publicWanted(w) {
  const reach = readContact(w.contact);
  return {
    part: w.part,
    car: w.car || '',
    budget: readPrice(w.budget),
    note: String(w.note || '').slice(0, 300),
    posted: w.approvedAt || w.submittedAt || null,
    url: reach ? reach.href : null,
    contact: reach ? reach.kind : null
  };
}
