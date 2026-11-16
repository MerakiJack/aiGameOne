// Vercel serverless function: the daily-raid leaderboard.
//   GET  /api/leaderboard?day=20000        -> { enabled, top: [{ name, score }] }
//   POST /api/leaderboard { day, name, score } -> { ok }
// Needs the Redis REST store (see _store.js); without it the game keeps scores on the device only.
// Scores are reported by the browser and are not verified: this is a friendly board, not a ranked one.

import { durable, redis, pipeline, limited, clientIp, dayId, body } from './_store.js';

const MAX_SCORE = 60000;      // a perfect run is well under this
const cleanName = (v) => String(v || '').replace(/[^\w \-]/g, '').trim().slice(0, 12);

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  if (!durable) return res.status(200).json({ enabled: false, top: [] });
  const today = dayId();
  try {
    if (req.method === 'GET') {
      const day = parseInt(String(req.query?.day ?? new URL(req.url, 'http://x').searchParams.get('day') ?? today), 10);
      if (!Number.isFinite(day) || Math.abs(day - today) > 7) return res.status(400).json({ error: 'bad day' });
      const flat = await redis('ZRANGE', `lb:${day}`, '0', '19', 'REV', 'WITHSCORES') || [];
      const top = [];
      for (let i = 0; i + 1 < flat.length; i += 2) top.push({ name: String(flat[i]), score: +flat[i + 1] });
      return res.status(200).json({ enabled: true, day, top });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const why = await limited(clientIp(req), 'lb', 6, 60);
    if (why) return res.status(429).json({ error: why });
    const b = body(req), name = cleanName(b && b.name), score = Math.round(+(b && b.score)), day = +(b && b.day);
    if (name.length < 2) return res.status(400).json({ error: 'name must be at least 2 letters' });
    if (!Number.isFinite(score) || score < 0 || score > MAX_SCORE) return res.status(400).json({ error: 'bad score' });
    if (Math.abs(day - today) > 1) return res.status(400).json({ error: 'that day is closed' });   // a day of slack for time zones
    // GT: a name only ever moves up
    await pipeline([['ZADD', `lb:${day}`, 'GT', String(score), name], ['EXPIRE', `lb:${day}`, String(8 * 86400)], ['ZREMRANGEBYRANK', `lb:${day}`, '0', '-501']]);
    return res.status(200).json({ ok: true });
  } catch { return res.status(502).json({ error: 'leaderboard unavailable' }); }
}
