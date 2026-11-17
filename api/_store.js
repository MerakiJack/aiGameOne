// A small key-value store for the serverless functions: rate limits, the daily spend total, the
// daily-raid leaderboard and co-op signalling.
//
// Durable when a Redis REST store is configured (Vercel KV or Upstash: KV_REST_API_URL +
// KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN). Without one it falls
// back to memory, which only lasts as long as one function instance: limits are then best-effort
// and the leaderboard and room codes are switched off. (Files starting with _ are not routes.)

const URL_ = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
export const durable = !!(URL_ && TOKEN);

async function rest(path, body) {
  const r = await fetch(URL_ + path, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('store ' + r.status);
  return r.json();
}
// one Redis command, e.g. redis('GET', 'key')
export async function redis(...cmd) { return (await rest('', cmd)).result; }
// several commands in one round trip; returns their results in order
export async function pipeline(cmds) { return (await rest('/pipeline', cmds)).map(x => x.result); }

// ---- in-memory fallback (counters and short-lived values only) ----
const mem = new Map();
function memGet(k) { const e = mem.get(k); if (!e) return null; if (e.exp && e.exp < Date.now()) { mem.delete(k); return null; } return e; }
function memSet(k, v, ttl) { if (mem.size > 20000) mem.clear(); mem.set(k, { v, exp: ttl ? Date.now() + ttl * 1000 : 0 }); }

// add `by` to a counter that expires `ttl` seconds after it was first touched; returns the new total
export async function bump(key, ttl, by = 1) {
  if (durable) {
    const [v] = await pipeline([[Number.isInteger(by) ? 'INCRBY' : 'INCRBYFLOAT', key, String(by)], ['EXPIRE', key, String(ttl), 'NX']]);
    return +v;
  }
  const e = memGet(key);
  if (e) { e.v += by; return e.v; }
  memSet(key, by, ttl); return by;
}
export async function read(key) { if (durable) return redis('GET', key); const e = memGet(key); return e ? e.v : null; }
export async function write(key, value, ttl) { if (durable) return redis('SET', key, String(value), 'EX', String(ttl)); memSet(key, value, ttl); return 'OK'; }

export const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim().slice(0, 64);
export const dayId = () => Math.floor(Date.now() / 86400000);
export function body(req) { let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } } return b && typeof b === 'object' ? b : null; }

// Per-address limits: a burst limit per minute and a ceiling per day. Returns '' or why not.
export async function limited(ip, scope, perMin, perDay) {
  const minute = Math.floor(Date.now() / 60000);
  try {
    if (await bump(`rl:${scope}:m:${ip}:${minute}`, 90) > perMin) return 'slow down';
    if (perDay && await bump(`rl:${scope}:d:${ip}:${dayId()}`, 90000) > perDay) return 'daily limit reached';
  } catch { /* the store is down: let the request through rather than break the game */ }
  return '';
}
