// The serverless functions, run for real against stand-ins for Redis and the Messages API.
// Runs twice (the modules read their settings when they load): once with no store, once with one.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test, assert, eq, run } from './harness.mjs';
import { mockRedis, mockAnthropic, call } from './mocks.mjs';

if (!process.env.API_MODE) {
  let bad = 0;
  for (const mode of ['memory', 'durable']) bad += spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { stdio: 'inherit', env: { ...process.env, API_MODE: mode } }).status ? 1 : 0;
  process.exit(bad ? 1 : 0);
}
const durable = process.env.API_MODE === 'durable';
const redis = durable ? await mockRedis() : null;
const good = (req) => JSON.stringify({ say: 'Back again. "Buying", or selling?', action: req.output_config.format.schema.properties.action ? req.output_config.format.schema.properties.action.enum[1] : undefined, trust_shift: 1, remember: 'Asked about trade.', mission_title: '', mission_reward: 'fair' });
let reply = good;
const claude = await mockAnthropic((req) => reply(req));
Object.assign(process.env, { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: claude.url, NPC_RATE_PER_MIN: '8', NPC_DAILY_BUDGET_USD: durable ? '0.09' : '' });
for (const k of ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'GAME_ACCESS_CODE', 'NPC_MODEL']) delete process.env[k];
if (durable) Object.assign(process.env, { KV_REST_API_URL: redis.url, KV_REST_API_TOKEN: 'test-token' });
const npc = (await import('../api/npc.js')).default, lb = (await import('../api/leaderboard.js')).default, sig = (await import('../api/signal.js')).default;
const store = await import('../api/_store.js');

const ask = (extra = {}, headers) => call(npc, { method: 'POST', headers, body: { npc: 'marlow', trust: 20, memories: ['Day 2: The operator delivered fuel.'], notes: [], situation: ['Day 3.'], actions: [{ id: 'none', desc: 'Just talk.' }, { id: 'offer_trade:marlow_medkit', desc: 'Offer a trade.' }], history: [{ who: 'player', text: 'Want to trade?' }], ...extra } });

test(`[${process.env.API_MODE}] dialogue: one reply, the action is one of the allowed ones, the request is shaped as documented`, async () => {
  const st = await call(npc);
  assert(st.json.ai === true && st.json.stream === true && st.json.durable === durable, 'status: ' + JSON.stringify(st.json));
  const r = await ask({}, { 'x-forwarded-for': '10.0.0.2' });
  eq(r.status, 200); eq(r.json.action, 'offer_trade:marlow_medkit'); eq(r.json.trust_shift, 1); assert(/Buying/.test(r.json.say), r.json.say);
  const c = claude.calls[claude.calls.length - 1];
  assert(/server-side-fallback-2026-07-01/.test(c.beta || ''), 'beta header: ' + c.beta); eq(c.body.fallbacks, 'default'); eq(c.body.model, 'claude-opus-5-5');
  eq(c.body.output_config.effort, 'low'); eq(c.body.output_config.format.type, 'json_schema');
  eq(c.body.output_config.format.schema.properties.action.enum, ['none', 'offer_trade:marlow_medkit']);
  eq(Object.keys(c.body.output_config.format.schema.properties)[0], 'say', '"say" is written first so it can be streamed');
  assert(/<memories>[\s\S]*delivered fuel/.test(c.body.messages[0].content) && /Marlow, 50s/.test(c.body.messages[0].content), 'prompt carries persona and memories');
});

test(`[${process.env.API_MODE}] dialogue: anything the model says outside the rules is dropped`, async () => {
  reply = () => JSON.stringify({ say: 'x'.repeat(900), action: 'give_everything', trust_shift: 9, remember: '', mission_title: '', mission_reward: 'enormous' });
  const r = await ask({}, { 'x-forwarded-for': '10.0.0.3' });
  eq(r.json.action, 'none'); eq(r.json.trust_shift, 0); eq(r.json.mission_reward, 'fair'); eq(r.json.say.length, 400);
  reply = () => 'not json'; eq((await ask({}, { 'x-forwarded-for': '10.0.0.3' })).status, 502);
  reply = () => ({ text: '', stop_reason: 'refusal' }); eq((await ask({}, { 'x-forwarded-for': '10.0.0.3' })).json.error, 'refusal');
  reply = good;
  eq((await call(npc, { method: 'POST', body: { npc: 'nobody' } })).status, 400);
});

test(`[${process.env.API_MODE}] dialogue: a streamed reply arrives in pieces and ends with the checked result`, async () => {
  const r = await ask({ stream: true }, { 'x-forwarded-for': '10.0.0.4' });
  assert(/event-stream/.test(r.headers['content-type']), 'SSE: ' + JSON.stringify(r.headers));
  const evs = r.text.split('\n\n').filter(Boolean).map(l => JSON.parse(l.replace(/^data: /, '')));
  const deltas = evs.filter(e => e.delta), final = evs.find(e => e.final);
  assert(deltas.length > 5, 'several deltas: ' + deltas.length);
  eq(JSON.parse(deltas.map(e => e.delta).join('')).say, final.final.say); eq(final.final.action, 'offer_trade:marlow_medkit');
  assert(claude.calls[claude.calls.length - 1].body.stream === true, 'upstream request was a streaming one');
});

test(`[${process.env.API_MODE}] bulletin: written from the facts it is given`, async () => {
  reply = () => JSON.stringify({ say: 'This is Radio Al-Qasr. The operator walked out with a full pack. Stay low.' });
  const r = await call(npc, { method: 'POST', headers: { 'x-forwarded-for': '10.0.0.5' }, body: { kind: 'bulletin', day: 4, facts: ['Extracted on day 3 with 2× Scrap.', 'Raiders: many.'] } });
  eq(r.status, 200); assert(/Radio Al-Qasr/.test(r.json.say));
  const c = claude.calls[claude.calls.length - 1].body;
  assert(/Radio Al-Qasr/.test(c.system) && /Raiders: many/.test(c.messages[0].content) && /Day 4/.test(c.messages[0].content), 'facts reach the prompt');
  eq((await call(npc, { method: 'POST', headers: { 'x-forwarded-for': '10.0.0.5' }, body: { kind: 'bulletin', facts: [] } })).status, 400);
  reply = good;
});

test(`[${process.env.API_MODE}] nemesis: lines for each raider sent, nothing for ids that weren't, long lines cut`, async () => {
  reply = () => JSON.stringify({ lines: [{ id: 'n3', intro: 'Remember me?', kill: 'Stay down.', death: 'x'.repeat(500) }, { id: 'n99', intro: 'Not asked for.', kill: '', death: '' }] });
  const body = { kind: 'nemesis', day: 6, nemeses: [{ id: 'n3', name: 'Kessler "Ironhead"', rank: 'SERGEANT', district: 'town', boss: 'Kresnik "the Butcher"', traits: ['Headshots do 45% less to him now.'], history: ['Day 5: Took a bullet to the head in town and walked away.'] }, { id: 'bad id', name: 'Nobody' }] };
  const r = await call(npc, { method: 'POST', headers: { 'x-forwarded-for': '10.0.0.6' }, body });
  eq(r.status, 200); eq(r.json.lines.map(l => l.id), ['n3']); eq(r.json.lines[0].intro, 'Remember me?'); eq(r.json.lines[0].death.length, 200);
  const c = claude.calls[claude.calls.length - 1].body;
  assert(/radio lines for named raiders/.test(c.system) && /<raider id="n3">/.test(c.messages[0].content) && !/bad id/.test(c.messages[0].content) && /bullet to the head/.test(c.messages[0].content), 'the record reaches the prompt');
  eq(c.output_config.format.schema.properties.lines.type, 'array');
  eq((await call(npc, { method: 'POST', headers: { 'x-forwarded-for': '10.0.0.6' }, body: { kind: 'nemesis', nemeses: [] } })).status, 400);
  reply = good;
});

test(`[${process.env.API_MODE}] rate limit: a burst from one address is cut off; other addresses are not`, async () => {
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await ask({}, { 'x-forwarded-for': '10.9.9.9' })).status);
  eq(codes.slice(0, 8), Array(8).fill(200)); assert(codes.slice(8).every(c => c === 429), 'over the limit: ' + codes);
  if (!durable) eq((await ask({}, { 'x-forwarded-for': '10.9.9.10' })).status, 200, 'a different address is unaffected');
  if (durable) assert(redis.log.some(l => /^INCRBY rl:npc:m:10\.9\.9\.9:/.test(l)), 'the counter lives in the store');
});

if (durable) {
  test('[durable] spend cap: the day\'s estimated cost is added up, and AI dialogue switches off at the cap', async () => {
    const key = [...redis.kv.keys()].find(k => k.startsWith('spend:'));
    // each mock reply is 900 in + 60 out on claude-opus-5-5: 900*4/1e6 + 60*20/1e6 = $0.0048
    const spent0 = +redis.kv.get(key);
    assert(Math.abs(spent0 / 0.0048 - Math.round(spent0 / 0.0048)) < 1e-6 && spent0 > 0.04 && spent0 < 0.09, 'spend recorded per reply: ' + spent0);
    eq((await call(npc)).json.capped, false);
    // keep talking (from fresh addresses) until the cap bites
    let r = null, n = 0;
    for (; n < 20; n++) { r = await ask({}, { 'x-forwarded-for': '10.2.0.' + n }); if (r.status !== 200) break; }
    assert(+redis.kv.get(key) >= 0.09, 'total reached the cap: ' + redis.kv.get(key));
    eq(r.status, 429); eq(r.json.capped, true);
    const st = await call(npc); eq(st.json.ai, false); eq(st.json.capped, true);
    const before = claude.calls.length; await ask({}, { 'x-forwarded-for': '10.0.0.7' }); eq(claude.calls.length, before, 'no request is sent to Claude once capped');
  });

  test('[durable] leaderboard: best score per name, sorted, bad input refused', async () => {
    const day = store.dayId(), post = (b, ip = '10.1.0.1') => call(lb, { method: 'POST', headers: { 'x-forwarded-for': ip }, body: b });
    eq((await post({ day, name: 'Ash', score: 4200 })).status, 200);
    eq((await post({ day, name: 'Bo', score: 9100 }, '10.1.0.2')).status, 200);
    eq((await post({ day, name: 'Ash', score: 3000 })).status, 200);          // worse: ignored
    eq((await post({ day, name: 'Ash<script>', score: 5000 })).status, 200);   // sanitised to "Ashscript"
    const top = (await call(lb, { query: { day } })).json;
    eq(top.enabled, true); eq(top.top, [{ name: 'Bo', score: 9100 }, { name: 'Ashscript', score: 5000 }, { name: 'Ash', score: 4200 }]);
    eq((await post({ day, name: 'A', score: 10 })).status, 400); eq((await post({ day, name: 'Cheat', score: 9e9 })).status, 400); eq((await post({ day: day - 5, name: 'Late', score: 10 })).status, 400);
    const codes = []; for (let i = 0; i < 8; i++) codes.push((await post({ day, name: 'Spam', score: i }, '10.1.0.9')).status);
    assert(codes.includes(429), 'posting is rate limited: ' + codes);
  });

  test('[durable] co-op signalling: an offer and its answer are held under a room code', async () => {
    eq((await call(sig, { query: { room: 'ABCDE', kind: 'offer' } })).json.sdp, null);
    eq((await call(sig, { method: 'POST', body: { room: 'ABCDE', kind: 'offer', sdp: 'v=0 offer' } })).status, 200);
    eq((await call(sig, { query: { room: 'ABCDE', kind: 'offer' } })).json.sdp, 'v=0 offer');
    eq((await call(sig, { method: 'POST', body: { room: 'ABCDE', kind: 'answer', sdp: 'v=0 answer' } })).status, 200);
    eq((await call(sig, { query: { room: 'ABCDE', kind: 'answer' } })).json.sdp, 'v=0 answer');
    eq((await call(sig, { method: 'POST', body: { room: 'abc', kind: 'offer', sdp: 'x' } })).status, 400);
    eq((await call(sig, { method: 'POST', body: { room: 'ABCDE', kind: 'offer', sdp: 'x'.repeat(13000) } })).status, 400);
  });
} else {
  test('[memory] without a store the leaderboard and room codes say so, and the game falls back', async () => {
    eq((await call(lb, { query: { day: 1 } })).json, { enabled: false, top: [] });
    eq((await call(sig)).json, { enabled: false });
    eq(store.durable, false);
  });
}

const failed = await run('api ' + process.env.API_MODE);
claude.close(); if (redis) redis.close();
process.exit(failed ? 1 : 0);
