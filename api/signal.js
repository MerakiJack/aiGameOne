// Vercel serverless function: co-op signalling by room code.
// Two browsers need to swap one message each (a WebRTC offer and its answer) before they can talk
// directly. This holds each message for ten minutes under a short room code so players can type
// five letters instead of pasting a long invite. After that the game data never touches a server.
//   POST /api/signal { room, kind: 'offer' | 'answer', sdp }
//   GET  /api/signal?room=ABCDE&kind=offer|answer  -> { sdp } (null until it has been posted)
// Needs the Redis REST store (see _store.js). Without it the game falls back to copy-and-paste invites.

import { durable, read, write, limited, clientIp, body } from './_store.js';

const ROOM = /^[A-HJ-NP-Z2-9]{5}$/;     // no I, O, 0 or 1: they get misread

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  if (!durable) return res.status(200).json({ enabled: false });
  try {
    const why = await limited(clientIp(req), 'sig', 90, 2000);
    if (why) return res.status(429).json({ error: why });
    if (req.method === 'GET') {
      const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      if (!q.room) return res.status(200).json({ enabled: true });
      if (!ROOM.test(String(q.room)) || !['offer', 'answer'].includes(q.kind)) return res.status(400).json({ error: 'bad room' });
      return res.status(200).json({ enabled: true, sdp: await read(`sig:${q.room}:${q.kind}`) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const b = body(req);
    if (!b || !ROOM.test(String(b.room)) || !['offer', 'answer'].includes(b.kind) || typeof b.sdp !== 'string' || b.sdp.length > 12000) return res.status(400).json({ error: 'bad request' });
    await write(`sig:${b.room}:${b.kind}`, b.sdp, 600);
    return res.status(200).json({ ok: true });
  } catch { return res.status(502).json({ error: 'signalling unavailable' }); }
}
