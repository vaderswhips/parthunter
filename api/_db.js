// api/_db.js: one tiny storage layer for listings, whichever Redis Vercel attached.
// (Files starting with "_" in api/ are helpers, not endpoints.)
//
//   REDIS_URL                      → Redis Cloud / any standard Redis (redis:// or rediss://)   [node-redis client]
//   UPSTASH_REDIS_REST_URL/TOKEN   → Upstash via Vercel Marketplace                              [HTTP]
//   KV_REST_API_URL/TOKEN          → legacy Vercel KV                                            [HTTP]

const TCP_URL = process.env.REDIS_URL;
const REST_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

export const configured = !!(TCP_URL || (REST_URL && REST_TOKEN));

// ---------- HTTP backend ----------
async function rest(...cmd) {
  const r = await fetch(REST_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REST_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd)
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

// ---------- TCP backend (reused across warm invocations) ----------
let clientPromise = null;
async function client() {
  if (!clientPromise) {
    clientPromise = (async () => {
      const { createClient } = await import('redis');
      const c = createClient({ url: TCP_URL, socket: { connectTimeout: 8000, reconnectStrategy: r => (r > 3 ? false : 200 * r) } });
      c.on('error', e => console.error('redis', e.message));
      await c.connect();
      return c;
    })().catch(e => { clientPromise = null; throw e; });
  }
  return clientPromise;
}

export const db = {
  async get(key) {
    return TCP_URL ? (await client()).get(key) : rest('GET', key);
  },
  async set(key, val) {
    return TCP_URL ? (await client()).set(key, val) : rest('SET', key, val);
  },
  async del(key) {
    return TCP_URL ? (await client()).del(key) : rest('DEL', key);
  },
  async mget(keys) {
    if (!keys.length) return [];
    return TCP_URL ? (await client()).mGet(keys) : rest('MGET', ...keys);
  },
  async zadd(zset, score, member) {
    return TCP_URL ? (await client()).zAdd(zset, { score, value: member }) : rest('ZADD', zset, score, member);
  },
  // Counts up, and starts the clock on the first count. Used to slow down repeat uploads.
  async bump(key, seconds) {
    if (TCP_URL) {
      const c = await client();
      const n = await c.incr(key);
      if (n === 1) await c.expire(key, seconds);
      return n;
    }
    const n = Number(await rest('INCR', key));
    if (n === 1) await rest('EXPIRE', key, seconds);
    return n;
  },
  async incr(key) {
    return TCP_URL ? (await client()).incr(key) : Number(await rest('INCR', key));
  },
  // True the first time a key is seen, false if it was seen in the last `seconds`.
  async once(key, seconds) {
    if (TCP_URL) return (await (await client()).set(key, '1', { NX: true, EX: seconds })) === 'OK';
    return (await rest('SET', key, '1', 'NX', 'EX', seconds)) === 'OK';
  },
  // Adds one to a member's score in a sorted set.
  async zincr(zset, member) {
    return TCP_URL ? (await client()).zIncrBy(zset, 1, member) : rest('ZINCRBY', zset, 1, member);
  },
  // The n highest-scored members: [{ member, score }]
  async ztop(zset, n) {
    if (TCP_URL) return (await (await client()).zRangeWithScores(zset, 0, n - 1, { REV: true })).map(x => ({ member: x.value, score: Number(x.score) }));
    const flat = (await rest('ZRANGE', zset, 0, n - 1, 'REV', 'WITHSCORES')) || [];
    const out = [];
    for (let i = 0; i + 1 < flat.length; i += 2) out.push({ member: flat[i], score: Number(flat[i + 1]) });
    return out;
  },
  async zrem(zset, member) {
    return TCP_URL ? (await client()).zRem(zset, member) : rest('ZREM', zset, member);
  },
  // newest first
  async zrevrange(zset) {
    return TCP_URL ? (await client()).zRange(zset, 0, -1, { REV: true }) : rest('ZRANGE', zset, 0, -1, 'REV');
  }
};

// Convenience: load full listing objects for a zset, newest first.
export async function loadListings(zset) {
  const ids = await db.zrevrange(zset);
  if (!ids || !ids.length) return [];
  const raws = await db.mget(ids.map(i => `listing:${i}`));
  return raws.map(r => { try { return JSON.parse(r); } catch { return null; } }).filter(Boolean);
}
