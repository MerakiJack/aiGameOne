// Nemeses: raiders who kill you or get away get a name, learn a counter, come back, rise, and can be
// killed for good. Checked with AI dialogue off (written lines) and on (Claude's lines, through the
// real server function pointed at a stand-in for the Messages API).
import { serve, launch, openGame, test, assert, eq, run } from './harness.mjs';
import { mockAnthropic } from './mocks.mjs';

// the stand-in writes one set of lines for every raider id it is sent
const claude = await mockAnthropic((req) => {
  if (/radio lines for named raiders/.test(req.system)) {
    const ids = [...req.messages[0].content.matchAll(/<raider id="(n\d+)">/g)].map(m => m[1]);
    return JSON.stringify({ lines: ids.map(id => ({ id, intro: `Claude intro for ${id}.`, kill: `Claude kill for ${id}.`, death: `Claude death for ${id}.` })) });
  }
  if (/Radio Al-Qasr/.test(req.system)) return JSON.stringify({ say: 'This is Radio Al-Qasr. Stay low.' });
  return JSON.stringify({ say: 'Hm.', action: 'none', trust_shift: 0, remember: '', mission_title: '', mission_reward: 'fair' });
});
Object.assign(process.env, { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: claude.url });
for (const k of ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'GAME_ACCESS_CODE', 'NPC_DAILY_BUDGET_USD', 'NPC_RATE_PER_MIN']) delete process.env[k];
const api = { npc: (await import('../api/npc.js')).default, leaderboard: (await import('../api/leaderboard.js')).default, signal: (await import('../api/signal.js')).default };

const plain = await serve(), withApi = await serve(undefined, { api });
const browser = await launch();
let page;
const fresh = async (base = plain.url) => { if (page) await page.context().close(); page = await openGame(browser, base, 'seed=4242'); return page; };
const noErrors = () => assert(!page.errors.length, 'page errors:\n' + page.errors.join('\n'));
// a quiet town raid: no raiders, no events, no reinforcements
const raid = (o = {}) => page.evaluate((o) => {
  const { World, Town } = IV;
  World.s.tutorialDone = true; World.s.day = o.day || 5; World.s.extracted = Math.max(World.s.extracted, 6);
  game.cheats.god = !!o.god;
  game.mapOpts = { biome: 'town', power: Object.assign({}, Town.st()) }; game.nightRaid = false;
  game.forceSeed = 4242; game.newMap(); game.forceSeed = null;
  game.start('raid');
  for (const e of game.enemies) e.dispose(); game.enemies = [];
  game.raid.reinforceT = 1e9; game.raid.evAt = null; IV.Weather.at = null; game.raid.flRogueT = [];
  return true;
}, o);
const extract = () => page.evaluate(() => {
  const r = game.raid, z = r.zones[0]; game.player.pos.set(z.pos.x, 0, z.pos.z); r.update(0.016); r.interact(game.interactTarget);
  for (let t = 0; t < 30 && game.state === 'playing'; t += 0.1) { game.player.pos.set(z.pos.x, 0, z.pos.z); game.update(0.1); game.input.endFrame(); }
  return game.state;
});
// the raider that shoots you dead
const dieTo = () => page.evaluate(() => {
  const P = game.player, e = game.raid.spawnRaider(0, [10, 30], null);
  P.damage(400, e.pos);
  return { state: game.state, dead: P.dead };
});

test('death: the raider who killed you gets a name, the hunter trait and a vendetta; the report and the news say so', async () => {
  await fresh(); await raid({});
  eq(await dieTo(), { state: 'dead', dead: true });
  const r = await page.evaluate(() => {
    const { Nem, Debrief, World } = IV, n = Nem.alive()[0];
    const o = { count: Nem.alive().length, traits: n.traits, vendetta: n.vendetta, kills: n.kills, district: n.district, rank: n.rank, report: Debrief.html(game, 'death') };
    game.raid.afterDeath();
    o.news = World.s.news.join(' '); o.name = Nem.full(n);
    o.hub = /NEMESES/.test(document.getElementById('hubBody').textContent) && document.getElementById('hubBody').textContent.includes(n.name);
    return o;
  });
  assert(r.count === 1 && r.traits[0] === 'hunter' && r.vendetta && r.kills === 1 && r.district === 'town' && r.rank === 0, 'record: ' + JSON.stringify(r));
  assert(r.report.includes('has a name now') && r.news.includes(r.name) && r.hub, 'told: ' + JSON.stringify(r));
  noErrors();
});

test('return: he comes back with a vendetta, tougher, tagged, says his line, and dies for good with a reward', async () => {
  const r = await page.evaluate(() => ({ n: IV.Nem.alive()[0].id }));
  await raid({ god: true });
  const a = await page.evaluate(() => {
    const { Nem } = IV, q = game.raid.nem.queue;
    const o = { queued: q.length };
    game.raid.time = q[0].t + 0.1; Nem.update(game, 0.016);
    const e = game.enemies.find(x => x.nemId);
    o.hp = e.hp; o.tag = !!e.nameTag; o.hunter = !!e.nemHunter; o.escort = game.enemies.length >= 2;
    o.vendetta = Nem.alive()[0].vendetta;
    const P = game.player; P.pos.set(e.pos.x + 30, 0, e.pos.z); e.state = 'hunt';
    e.nemHuntT = 0; Nem.update(game, 0.016); o.hunting = e.investT > 0 && Math.hypot(e.investPos.x - P.pos.x, e.investPos.z - P.pos.z) < 7;
    const cash = game.raid.cash || 0, crates = game.raid.crates.length;
    e.takeDamage(99999, false, new IV.V3(1, 0, 0), 'bullet'); game.onKill(e, false, 'CARBINE');
    o.dead = !Nem.byId(e.nemId).alive; o.cash = (game.raid.cash || 0) - cash; o.pack = game.raid.crates.length - crates;
    o.label = game.raid.crates.slice(crates).map(c => c.label).find(l => l.includes(Nem.byId(e.nemId).name.toUpperCase())) || '';
    return o;
  });
  assert(a.queued === 1 && a.hp > 150 && a.tag && a.hunter && a.escort && !a.vendetta && a.hunting, 'spawned: ' + JSON.stringify(a));
  assert(a.dead && a.cash >= 400 && a.pack >= 1 && /'S PACK/.test(a.label), 'slain: ' + JSON.stringify(a) + r.n);
  eq(await extract(), 'hub');
  const b = await page.evaluate(() => ({ alive: IV.Nem.alive().length, news: IV.World.s.news.join(' ') }));
  assert(b.alive === 0 && /settled that one/.test(b.news), 'after: ' + JSON.stringify(b));
  noErrors();
});

test('escape: the raider you hurt worst and left standing gets a name and a counter to how you fought him', async () => {
  await fresh(); await raid({ god: true });
  const r = await page.evaluate(() => {
    const P = game.player, e = game.raid.spawnRaider(0, [30, 60], null);
    P.pos.set(e.pos.x + 30, 0, e.pos.z);
    e.takeDamage(30, false, new IV.V3(1, 0, 0), 'bullet'); e.takeDamage(30, false, new IV.V3(1, 0, 0), 'bullet');
    const weak = game.raid.spawnRaider(0, [30, 60], null); weak.takeDamage(10, false, new IV.V3(1, 0, 0), 'bullet');
    return { hp: e.hp };
  });
  eq(r.hp, 40);
  eq(await extract(), 'hub');
  const a = await page.evaluate(() => { const n = IV.Nem.alive()[0]; return { count: IV.Nem.alive().length, traits: n.traits, escapes: n.escapes, story: n.hist[0].kind }; });
  eq(a, { count: 1, traits: ['closer'], escapes: 1, story: 'escaped' });
  noErrors();
});

test('counters: a helmet softens headshots; a nemesis who survives a fight learns another counter and ranks up', async () => {
  await page.evaluate(() => { const n = IV.Nem.alive()[0]; n.traits.push('helmet'); n.vendetta = true; });
  await raid({ god: true });
  const r = await page.evaluate(() => {
    const { Nem } = IV; game.raid.time = game.raid.nem.queue[0].t + 0.1; Nem.update(game, 0.016);
    const e = game.enemies.find(x => x.nemId), hp0 = e.hp;
    game.player.pos.set(e.pos.x + 3, 0, e.pos.z);
    e.takeDamage(100, true, new IV.V3(1, 0, 0), 'bullet');
    return { took: hp0 - e.hp, rank0: Nem.alive()[0].rank };
  });
  eq(r.took, 55);
  eq(await extract(), 'hub');
  const a = await page.evaluate(() => { const n = IV.Nem.alive()[0]; return { rank: n.rank, traits: n.traits, escapes: n.escapes }; });
  eq(a, { rank: r.rank0 + 1, traits: ['closer', 'helmet', 'marksman'], escapes: 2 });
  noErrors();
});

test('rise: a nemesis left alone climbs the ranks between raids; too many and the weakest is pushed out', async () => {
  const r = await page.evaluate(() => {
    const { Nem, World, RNG } = IV, n = Nem.alive()[0], r0 = n.rank;
    n.rise = World.s.day - 5;
    const next = RNG.next; RNG.next = () => 0; World.tick(''); RNG.next = next;
    const o = { rose: n.rank - r0, news: World.s.news.join(' ').includes(n.name) };
    for (let i = 0; i < 7; i++) Nem.create('harbour');
    const news = []; Nem.cull(news); o.alive = Nem.alive().length; o.cullNews = news.length;
    return o;
  });
  eq(r, { rose: 1, news: true, alive: 6, cullNews: 2 });
  noErrors();
});

test('written lines: with AI off every line comes from the nemesis\'s own record', async () => {
  await fresh();
  const r = await page.evaluate(() => {
    const { Nem, AI } = IV, n = Nem.create('town', { why: 'hunter' });
    n.kills = 2; n.vendetta = true; n.traits.push('hunter'); Nem.log(n, 'killed', 'Killed the operator in town.');
    return { ai: AI.useAI(), intro: Nem.line(n, 'intro'), kill: Nem.line(n, 'kill'), death: Nem.line(n, 'death'), same: Nem.line(n, 'intro') === Nem.line(n, 'intro'), byClaude: Nem.aiLine(n) };
  });
  assert(!r.ai && r.intro && r.kill && r.death && r.same && !r.byClaude, 'classic: ' + JSON.stringify(r));
  noErrors();
});

test('AI lines: Claude writes them between raids from the record; a new event or classic mode falls back to written ones', async () => {
  await fresh(withApi.url);
  await page.waitForFunction(() => IV.AI.state === 'online', null, { timeout: 10000 });
  const r = await page.evaluate(async () => {
    const { Nem, AI } = IV, n = Nem.create('harbour', { why: 'escaped' });
    n.traits.push('helmet'); Nem.log(n, 'escaped', 'Took a bullet to the head at the harbour and walked away.');
    const classic = Nem.line(n, 'intro');
    await Nem.refreshLines();
    const o = { intro: Nem.line(n, 'intro'), kill: Nem.line(n, 'kill'), byClaude: Nem.aiLine(n) };
    game.toHub(); o.hub = /written by Claude/.test(document.getElementById('hubBody').textContent);
    AI.setPref('classic'); o.classicMode = AI.useAI(); AI.setPref('ai');
    Nem.log(n, 'fought', 'Fought the operator at the harbour and lived.');
    o.stale = !Nem.aiLine(n) && Nem.line(n, 'intro') !== `Claude intro for ${n.id}.`;
    o.classic = classic;
    return o;
  });
  assert(r.intro === 'Claude intro for n1.' && r.kill === 'Claude kill for n1.' && r.byClaude && r.hub && !r.classicMode && r.stale && r.classic, 'ai: ' + JSON.stringify(r));
  const sent = claude.calls.find(c => /radio lines for named raiders/.test(c.body.system)).body.messages[0].content;
  assert(/<raider id="n1">/.test(sent) && /Headshots do 45% less/.test(sent) && /bullet to the head/.test(sent), 'the record reached the model: ' + sent);
  noErrors();
});

const failed = await run('nemesis');
await browser.close(); plain.server.close(); withApi.server.close(); claude.close();
process.exit(failed ? 1 : 0);
