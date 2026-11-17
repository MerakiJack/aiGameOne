// The rules under the story: what a survivor is allowed to do, how word spreads, what things
// cost. Plus a fuzz over map seeds: every district must build a playable town from any seed.
import { serve, launch, openGame, test, assert, eq, run } from './harness.mjs';

const server = await serve(), browser = await launch();
const page = await openGame(browser, server.url, 'seed=4242');
const noErrors = () => assert(!page.errors.length, 'page errors:\n' + page.errors.join('\n'));
const raid = (o = {}) => page.evaluate((o) => {
  const { World, Town } = IV;
  World.s.tutorialDone = true; World.s.day = o.day || 5; World.s.extracted = 6; game.cheats.god = true;
  game.mapOpts = { biome: o.biome || 'town', power: Object.assign({}, Town.st()) }; game.forceSeed = 4242; game.newMap(); game.forceSeed = null;
  game.start('raid'); for (const e of game.enemies) e.dispose(); game.enemies = []; game.raid.reinforceT = 1e9; game.raid.evAt = null; IV.Weather.at = null;
}, o);

test('map seeds: 10 seeds in each district build, validate, connect and carry what a raid needs', async () => {
  const r = await page.evaluate(() => {
    const out = { built: 0, bad: [], tries: 0 };
    for (const biome of ['town', 'harbour', 'refinery']) for (let i = 0; i < 10; i++) {
      const seed = 1000 + i * 7919 + biome.length;
      game.mapOpts = { biome, power: {} }; game.forceSeed = seed; game.newMap(); game.forceSeed = null;
      const L = game.level, why = [];
      if (L.problems.length) why.push('problems: ' + L.problems.join('; '));
      if (L.biome !== biome) why.push('biome ' + L.biome);
      if (!L.nav.walkableAt(L.plan.start.x, L.plan.start.z)) why.push('start blocked');
      if (!(L.plan.crateSpots.length >= 13)) why.push('crate spots ' + L.plan.crateSpots.length);
      if (!(L.plan.extracts.length >= 2)) why.push('extracts ' + L.plan.extracts.length);
      if (!(L.plan.spawnPoints.length >= 4)) why.push('raider spawns ' + L.plan.spawnPoints.length);
      if (!(L.ladders.length + L.plan.stairs.length >= 1)) why.push('no way up');
      if (!L.bossSpot) why.push('no boss spot');
      const want = { town: ['marlow', 'ines', 'vex', 'tamsin', 'haddad'], harbour: ['sable'], refinery: ['okoro'] }[biome];
      for (const id of want) if (!L.plan.sites[id]) why.push('no site for ' + id);
      out.built++; out.tries += L.tries; if (why.length) out.bad.push(`${biome} ${seed}: ${why.join(', ')}`);
    }
    return out;
  });
  eq(r.bad, [], 'every seed is playable'); eq(r.built, 30);
  assert(r.tries <= 45, `maps rarely need a re-roll (${r.tries} attempts for 30 maps)`); noErrors();
});

test('same seed, same town: layout, crates and loot repeat exactly', async () => {
  // the whole plan, after other towns (and other districts) have been built in between
  const sig = () => page.evaluate(() => { game.mapOpts = { biome: 'town', power: {} }; game.forceSeed = 31337; game.newMap(); game.forceSeed = null; const L = game.level; return JSON.stringify([L.plan, L.colliders.length, L.dyn.all.length]); });
  const between = (biome, seed) => page.evaluate(([biome, seed]) => { game.mapOpts = { biome, power: {} }; game.newMap(seed); }, [biome, seed]);
  const a = await sig(); await between('town', 99); const b = await sig(); await between('refinery', 5); await between('harbour', 6); const c = await sig();
  assert(a.length > 5000, 'a real plan'); assert(a === b, 'same after another town'); assert(a === c, 'same after other districts'); noErrors();
});

test('survivors can only do what the rules allow: trust gates jobs, trades, gifts and secrets', async () => {
  await raid();
  const r = await page.evaluate(() => {
    const { World, permittedActions, JOBS, TRADES } = IV, o = {}, ids = (id) => permittedActions(game, id).map(a => a.id);
    const set = (id, t) => { World.npc(id).trust = t; };
    game.raid.bag = {};
    set('marlow', -50); o.cold = ids('marlow');
    set('marlow', 60); o.noGoods = ids('marlow').filter(a => a.startsWith('offer_trade'));
    game.raid.bag = { scrap: 9, watch: 2, fuel: 3, radio: 2, food: 3, medkit: 2, antibiotics: 1, gunparts: 3 }; o.warm = ids('marlow');
    o.jobGate = Object.entries(JOBS).filter(([, J]) => J.giver === 'marlow').every(([id, J]) => { set('marlow', J.minTrust - 1); const no = !ids('marlow').includes('offer_job:' + id); set('marlow', J.minTrust); return no && ids('marlow').includes('offer_job:' + id); });
    o.tradeGate = Object.entries(TRADES).filter(([, T]) => T.npc === 'marlow').every(([id, T]) => { set('marlow', T.minTrust - 1); const no = !ids('marlow').includes('offer_trade:' + id); set('marlow', T.minTrust); return no && ids('marlow').includes('offer_trade:' + id); });
    // a gift once a day
    set('marlow', 60); const gift = permittedActions(game, 'marlow').find(a => a.id === 'give_gift'); o.gift = !!gift; if (gift) gift.run(); o.giftOnce = !ids('marlow').includes('give_gift');
    // Ines only heals the hurt, and only once a raid
    set('ines', 10); game.player.health = 100; o.healFull = ids('ines').includes('heal_player'); game.player.health = 40; const heal = permittedActions(game, 'ines').find(a => a.id === 'heal_player'); heal.run(); o.healed = game.player.health === game.player.maxHealth; game.player.health = 40; o.healOnce = !ids('ines').includes('heal_player');
    // a faction that has turned on you offers nothing
    game.raid.hostile[IV.NPCS.marlow.faction] = true; o.hostile = ids('marlow'); game.raid.hostile = {};
    // Vex's toll is something you actually carry
    game.raid.bag = { scrap: 5, watch: 1 }; o.tolls = ids('vex').filter(a => a.startsWith('demand_toll')); game.raid.bag = {}; o.noToll = ids('vex').filter(a => a.startsWith('demand_toll'));
    return o;
  });
  assert(r.cold.includes('none') && r.cold.includes('turn_hostile') && !r.cold.some(a => /offer_trade|give_gift|reveal_cache/.test(a)), 'a cold Marlow offers little: ' + r.cold);
  eq(r.noGoods, [], 'no trade is offered that you cannot pay for');
  assert(r.warm.some(a => a.startsWith('offer_trade')) && r.warm.includes('give_gift') && r.warm.includes('reveal_cache'), 'a warm Marlow opens up: ' + r.warm);
  assert(r.jobGate && r.tradeGate, 'jobs and trades unlock exactly at their trust');
  assert(r.gift && r.giftOnce && !r.healFull && r.healed && r.healOnce, 'gifts and healing are limited: ' + JSON.stringify(r));
  eq(r.hostile, ['none', 'end_conversation']); eq(r.tolls, ['demand_toll:scrap', 'demand_toll:watch']); eq(r.noToll, []); noErrors();
});

test('word spreads between raids, second-hand and weaker; broken promises cost trust', async () => {
  const r = await page.evaluate(() => {
    const { World, JOBS, RNG } = IV, s = World.s, o = {}, real = RNG.next;
    for (const n of Object.values(s.npcs)) { n.trust = 0; n.memories = []; n.heard = {}; }
    World.remember('marlow', 'The operator robbed my crate.', { trust: -20, gossip: 1 });
    o.first = World.trust('marlow');
    RNG.next = () => 0;                       // every rumour that can travel does
    const before = Object.fromEntries(Object.keys(s.npcs).map(k => [k, World.trust(k)])); World.tick('');
    o.heard = Object.keys(s.npcs).filter(k => k !== 'marlow' && s.npcs[k].memories.some(m => /robbed my crate/.test(m.text) && !m.firsthand));
    o.half = o.heard.every(k => World.trust(k) - before[k] <= -5 && World.trust(k) - before[k] >= -10);
    o.news = s.news.some(n => /Word travels/.test(n));
    const n0 = s.npcs[o.heard[0]].memories.length; World.tick(''); o.notTwice = s.npcs[o.heard[0]].memories.filter(m => /robbed my crate/.test(m.text)).length === 1 && n0 >= 1;
    // a job taken and never done
    const jid = Object.keys(JOBS)[0], giver = JOBS[jid].giver; s.jobs = { [jid]: { state: 'active', day: s.day } }; const t0 = World.trust(giver);
    for (let i = 0; i < 12 && s.jobs[jid].state === 'active'; i++) World.tick('');
    o.failed = s.jobs[jid].state === 'failed'; o.cost = World.trust(giver) - t0; o.remembered = s.npcs[giver].memories.some(m => /never came back with it/.test(m.text));
    RNG.next = real; return o;
  });
  eq(r.first, -20); assert(r.heard.length >= 1 && r.half && r.news && r.notTwice, 'gossip: ' + JSON.stringify(r));
  assert(r.failed && r.cost <= -15 && r.remembered, 'deadline: ' + JSON.stringify(r)); noErrors();
});

test('safehouse: upgrades cost what they say, need their workbench, and a found kit skips both', async () => {
  const r = await page.evaluate(() => {
    const { World, Upg, UPGRADES } = IV, s = World.s, o = {};
    s.upgrades = {}; s.stash = {};
    o.poor = Upg.blocker('S1'); o.cantBuy = Upg.buy('S1') === false;
    s.stash = Object.assign({}, UPGRADES.S1.levels[0].cost, { scrap: UPGRADES.S1.levels[0].cost.scrap + 1 }); o.ok = Upg.blocker('S1') === '' && Upg.buy('S1'); o.left = JSON.stringify(s.stash); o.lvl = Upg.lvl('S1');
    // the suppressor needs a workbench... or a kit
    s.upgrades = {}; s.stash = Object.assign({}, UPGRADES.W6.levels[0].cost); o.needsBench = Upg.blocker('W6');
    s.stash = { kit_sup: 1 }; o.kit = Upg.usesKit('W6') && Upg.buy('W6'); o.kitUsed = !s.stash.kit_sup && Upg.lvl('W6') === 1; o.maxed = Upg.blocker('W6');
    // every upgrade's costs name real items, and requirements name real upgrades
    o.bad = []; for (const [id, U] of Object.entries(UPGRADES)) for (const L of U.levels) { for (const k of Object.keys(L.cost || {})) if (!IV.ITEMS[k]) o.bad.push(`${id}: ${k}`); if (L.req && !UPGRADES[L.req[0]]) o.bad.push(`${id}: req ${L.req[0]}`); if (L.kit && !IV.ITEMS[L.kit]) o.bad.push(`${id}: kit ${L.kit}`); }
    o.bag = [Upg.bagSize()]; s.upgrades = { P1: 2 }; o.bag.push(Upg.bagSize());
    return o;
  });
  eq(r.poor, 'Not enough items'); assert(r.cantBuy && r.ok && r.left === '{"scrap":1}' && r.lvl === 1, 'buying: ' + JSON.stringify(r));
  assert(/Needs Workbench/.test(r.needsBench) && r.kit && r.kitUsed && r.maxed === 'MAXED', 'kits: ' + JSON.stringify(r));
  eq(r.bad, []); eq(r.bag[1] - r.bag[0], 8); noErrors();
});

test('loot: tables only hold real items, the bag has a limit, death leaves the pack behind', async () => {
  await raid();
  const r = await page.evaluate(() => {
    const { ITEMS, LOOT_TABLE, LOOT_EXTRA, LOOT_RICH, LOOT_HARBOUR, LOOT_REFINERY, LOOT_BY_TAG, rollLoot, richLoot, bagCount, World } = IV, o = {};
    o.bad = [...LOOT_TABLE, ...LOOT_EXTRA, ...LOOT_RICH, ...LOOT_HARBOUR, ...LOOT_REFINERY, ...Object.values(LOOT_BY_TAG).flat()].map(([k]) => k).filter(k => !ITEMS[k]);
    const seen = {}; for (let i = 0; i < 400; i++) seen[rollLoot('open', 0.5)] = 1; o.kinds = Object.keys(seen).length; o.realRolls = Object.keys(seen).every(k => ITEMS[k]);
    o.rich = bagCount(richLoot(5));
    // the bag fills up
    const raid = game.raid, P = game.player, c = raid.crates.find(c => !c.opened && !c.locked && !c.owner && c.pos.y < 1); const lim = IV.Upg.bagSize();
    raid.bag = { scrap: lim - 1 }; c.loot = { food: 3 }; P.pos.set(c.pos.x + 0.8, 0, c.pos.z); raid.update(0.016); raid.interact(game.interactTarget);
    o.full = bagCount(raid.bag) === lim && c.loot.food === 2 && !c.opened;
    // dying drops it where you fell
    game.cheats.god = false; raid.bag = { watch: 2 }; const at = [P.pos.x, P.pos.z]; P.damage(99999, P.pos, true); for (let i = 0; i < 30; i++) { game.update(0.05); game.input.endFrame(); }
    const lg = World.s.lostGear; o.lost = !!lg && lg.items.watch === 2 && Math.abs(lg.pos[0] - at[0]) < 2 && !World.s.stash.watch;
    return o;
  });
  eq(r.bad, []); assert(r.kinds >= 5 && r.realRolls && r.rich === 5, 'rolls: ' + JSON.stringify(r));
  assert(r.full && r.lost, 'bag and death: ' + JSON.stringify(r)); noErrors();
});

const failed = await run('rules');
await browser.close(); server.server.close();
process.exit(failed ? 1 : 0);
