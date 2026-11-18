// World, progression and screens: the systems around the shooting.
import { serve, launch, openGame, test, assert, eq, run } from './harness.mjs';
import { mockAnthropic } from './mocks.mjs';

// the AI dialogue function, pointed at a stand-in for the Messages API, mounted at /api/npc
const claude = await mockAnthropic((req) => /Radio Al-Qasr/.test(req.system)
  ? JSON.stringify({ say: 'This is Radio Al-Qasr. The operator is still breathing. Stay low.' })
  : JSON.stringify({ say: 'Back again, operator. "Buying", or selling?', action: 'none', trust_shift: 1, remember: 'Polite enough.', mission_title: '', mission_reward: 'fair' }));
Object.assign(process.env, { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: claude.url });
for (const k of ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'GAME_ACCESS_CODE', 'NPC_DAILY_BUDGET_USD']) delete process.env[k];
const api = { npc: (await import('../api/npc.js')).default, leaderboard: (await import('../api/leaderboard.js')).default, signal: (await import('../api/signal.js')).default };

const plain = await serve(), withApi = await serve(undefined, { api });
const browser = await launch();
let page;
const fresh = async (q = 'seed=4242', base = plain.url) => { if (page) await page.context().close(); page = await openGame(browser, base, q); return page; };
const noErrors = () => assert(!page.errors.length, 'page errors:\n' + page.errors.join('\n'));
const raid = (o = {}) => page.evaluate((o) => {
  const { World, Town } = IV;
  World.s.tutorialDone = true; World.s.day = o.day || 5; World.s.extracted = Math.max(World.s.extracted, 6);
  game.cheats.god = o.god !== false;
  game.mapOpts = { biome: o.biome || 'town', power: Object.assign({}, Town.st()) }; game.nightRaid = !!o.night;
  game.forceSeed = o.seed === undefined ? 4242 : o.seed; game.newMap(); game.forceSeed = null;
  game.start('raid');
  if (o.quiet) { for (const e of game.enemies) e.dispose(); game.enemies = []; game.raid.reinforceT = 1e9; game.raid.evAt = null; IV.Weather.at = null; }
  return { biome: game.level.biome };
}, o);
const need = async () => { if (!page) await fresh(); };
// leave a raid by the front door: stand on a flare, call it, wait
// stand on a flare and call exfil (on a flare where USE calls exfil, not one with a survivor standing next to it)
const extract = () => page.evaluate(() => {
  const r = game.raid;
  let z = r.zones[0];
  for (const c of r.zones) { game.player.pos.set(c.pos.x, 0, c.pos.z); r.update(0.016); if (game.interactTarget && game.interactTarget.kind === 'exfil') { z = c; break; } }
  game.player.pos.set(z.pos.x, 0, z.pos.z); r.update(0.016); r.interact(game.interactTarget);
  for (let t = 0; t < 30 && game.state === 'playing'; t += 0.1) { game.player.pos.set(z.pos.x, 0, z.pos.z); game.update(0.1); game.input.endFrame(); }
  return game.state;
});

// ---------------------------------------------------------------- first raid
test('tutorial: a new world walks you through talk, loot, fight and extract', async () => {
  await fresh();
  const r = await page.evaluate(async () => {
    const { World, Tutorial, V3 } = IV, o = {}, wait = (ms) => new Promise(r => setTimeout(r, ms));
    const tick = (s) => { for (let t = 0; t < s; t += 0.1) { game.pathBudget = 1; game.update(0.1); game.input.endFrame(); } };
    o.fresh = Tutorial.shouldRun(); game.cheats.god = true; game.start('raid');
    const raid = game.raid, P = game.player, mar = raid.survivorById('marlow');
    o.active = Tutorial.active && game.level.biome === 'town' && game.enemies.length === 0; tick(5);
    o.coach0 = document.getElementById('coach').classList.contains('show') && /Marlow/.test(document.getElementById('coach').textContent);
    P.pos.set(mar.pos.x + 2, 0, mar.pos.z); tick(0.2); o.step1 = Tutorial.step;
    raid.update(0.016); raid.interact(game.interactTarget); await wait(450); o.talking = game.state !== 'playing'; game.dialogue.close(); tick(0.2); o.step2 = Tutorial.step;
    const c = Tutorial.crate; o.crate = !!c && c.marked; P.pos.set(c.pos.x + 0.8, 0, c.pos.z); raid.update(0.016); raid.interact(game.interactTarget); tick(0.2); o.step3 = Tutorial.step; o.loot = raid.bag.scrap === 3;
    const e = Tutorial.target; o.raider = !!e && !e.dead && game.enemies.includes(e); e.takeDamage(999, false, new V3(1, 0, 0), 'bullet'); game.onKill(e, false, 'TEST'); tick(0.2); o.step4 = Tutorial.step;
    o.coach4 = /green flare/.test(document.getElementById('coach').textContent); o.done0 = World.s.tutorialDone;
    return o;
  });
  assert(r.fresh && r.active && r.coach0, 'starts: ' + JSON.stringify(r));
  eq([r.step1, r.step2, r.step3, r.step4], [1, 2, 3, 4]); assert(r.talking && r.crate && r.loot && r.raider && r.coach4 && !r.done0, 'steps: ' + JSON.stringify(r));
  eq(await extract(), 'hub');
  const d = await page.evaluate(() => ({ done: IV.World.s.tutorialDone, active: IV.Tutorial.active, coach: document.getElementById('coach').classList.contains('show'), again: IV.Tutorial.shouldRun() }));
  eq(d, { done: true, active: false, coach: false, again: false }); noErrors();
});

// ---------------------------------------------------------------- districts
test('districts: town, harbour and refinery each build, validate and hold the right people', async () => {
  await fresh();
  const out = {};
  for (const biome of ['town', 'harbour', 'refinery']) {
    await raid({ biome, day: 2 });
    out[biome] = await page.evaluate(() => ({ biome: game.level.biome, problems: game.level.problems, npcs: game.survivors.filter(s => s.npcId).map(s => s.npcId).sort(), tanks: game.level.plan.tanks.length, pipes: game.level.plan.pipes.length, flare: !!game.level.flare, tower: !!game.level.tower, up: game.level.ladders.length + game.level.plan.stairs.length, drums: game.level.dyn.barrels.length, roofCrates: game.raid.crates.filter(c => c.pos.y > 2).length, locked: game.raid.crates.filter(c => c.locked).length, well: !!game.level.well }));
  }
  eq(out.town.problems, []); eq(out.harbour.problems, []); eq(out.refinery.problems, []);
  for (const id of ['haddad', 'ines', 'juno', 'marlow', 'tamsin', 'vex']) assert(out.town.npcs.includes(id), `town has ${id}: ${out.town.npcs}`);
  eq(out.harbour.npcs, ['sable']); eq(out.refinery.npcs, ['okoro']);
  assert(out.refinery.tanks >= 3 && out.refinery.pipes >= 2 && out.refinery.flare && out.refinery.drums >= 8, 'refinery plant: ' + JSON.stringify(out.refinery));
  assert(out.harbour.tower && out.town.well, 'tower and well');
  for (const b of ['town', 'harbour', 'refinery']) assert(out[b].up >= 1 && out[b].roofCrates >= 1, `${b} has a way up and something on a roof: ${JSON.stringify(out[b])}`);
  noErrors();
});

test('raid events: supply drop, firefight, convoy and captive each start, play out and pay off', async () => {
  await need();
  const out = {};
  for (const kind of ['drop', 'fight', 'convoy', 'hostage']) {
    await raid({ quiet: true });
    out[kind] = await page.evaluate((kind) => {
      const { RaidEvents, World, V3 } = IV, raid = game.raid, P = game.player, o = {};
      const t0 = World.trust(kind === 'hostage' ? 'ines' : 'marlow'), tick = (s) => { for (let t = 0; t < s; t += 0.1) { game.pathBudget = 1; game.update(0.1); game.input.endFrame(); } };
      raid.ev = RaidEvents.start(raid, kind); const ev = raid.ev; o.started = !!ev; if (!ev) return o;
      o.status0 = RaidEvents.status(raid);
      if (kind === 'drop') { tick(9); o.landed = !!ev.crate; o.sent = game.enemies.length; const c = ev.crate; P.pos.set(c.pos.x + 0.8, 0, c.pos.z); raid.update(0.016); raid.interact(game.interactTarget); o.plate = raid.bag.plate >= 1; tick(0.3); o.done = ev.done; }
      if (kind === 'fight') {
        o.attackers = ev.attackers.length; o.faction = ev.faction;
        const tl = World.trust(ev.leader);
        for (const e of ev.attackers) { e.takeDamage(9999, false, new V3(1, 0, 0), 'bullet'); game.onKill(e, false, 'TEST'); }
        tick(1.5); o.done = ev.done; o.trustUp = World.trust(ev.leader) - tl; o.kills = ev.playerKills;
      }
      if (kind === 'convoy') {
        o.members = ev.members.length; o.mule = ev.mule.arch === 'heavy' && ev.mule.marked;
        const d0 = ev.mule.pos.distanceTo(ev.to); P.pos.set(ev.mule.pos.x, 0, ev.mule.pos.z).addScaledVector(new V3(1, 0, 0), 46); tick(6); o.moved = d0 - ev.mule.pos.distanceTo(ev.to);
        ev.mule.takeDamage(99999, true, new V3(1, 0, 0), 'bullet'); game.onKill(ev.mule, true, 'TEST'); tick(0.3);
        o.box = raid.crates.some(c => /CONVOY STRONGBOX/.test(c.label)); o.done = ev.done;
      }
      if (kind === 'hostage') {
        o.captors = ev.captors.length; P.pos.set(ev.captive.pos.x + 1, 0, ev.captive.pos.z); raid.update(0.016); o.blocked = RaidEvents.target(raid).passive === true;
        for (const e of ev.captors) { e.takeDamage(9999, false, new V3(1, 0, 0), 'bullet'); game.onKill(e, false, 'TEST'); }
        raid.update(0.016); o.canFree = game.interactTarget && game.interactTarget.kind === 'event'; raid.interact(game.interactTarget);
        o.key = raid.bag.key >= 1; o.trustUp = World.trust('ines') - t0; tick(8); o.done = ev.done; o.gone = !game.survivors.includes(ev.captive);
      }
      return o;
    }, kind);
  }
  assert(out.drop.started && out.drop.landed && out.drop.sent >= 3 && out.drop.plate && out.drop.done, 'drop: ' + JSON.stringify(out.drop));
  assert(out.fight.started && out.fight.attackers >= 3 && out.fight.done && out.fight.trustUp >= 10 && out.fight.kills >= 3, 'fight: ' + JSON.stringify(out.fight));
  assert(out.convoy.started && out.convoy.members === 4 && out.convoy.mule && out.convoy.moved > 3 && out.convoy.box && out.convoy.done, 'convoy: ' + JSON.stringify(out.convoy));
  assert(out.hostage.started && out.hostage.blocked && out.hostage.canFree && out.hostage.key && out.hostage.trustUp >= 10 && out.hostage.done && out.hostage.gone, 'captive: ' + JSON.stringify(out.hostage));
  noErrors();
});

test('sandstorm: rolls in, cuts how far raiders see, thickens the air, and passes', async () => {
  await need(); await raid({ quiet: true });
  const r = await page.evaluate(() => {
    const { Weather } = IV, o = {}, tick = (s) => { for (let t = 0; t < s; t += 0.1) { game.update(0.1); game.input.endFrame(); } };
    tick(0.2); const d0 = game.scene.fog.density; o.sight0 = Weather.sight();
    Weather.force(game); tick(1); o.warn = Weather.state; tick(22); o.state = Weather.state; o.k = Weather.k; o.sight = Weather.sight(); o.fog = game.scene.fog.density / d0; o.label = Weather.label();
    Weather.t = 0.1; tick(40); o.after = Weather.state; o.fogBack = Math.abs(game.scene.fog.density / d0 - 1) < 0.05;
    return o;
  });
  eq(r.warn, 'warning'); eq(r.state, 'storm'); eq(r.label, 'SANDSTORM');
  assert(r.sight0 === 1 && r.sight < 0.45 && r.fog > 5 && r.k > 0.85, 'storm bites: ' + JSON.stringify(r));
  assert(r.after === 'clear' && r.fogBack, 'and passes: ' + JSON.stringify(r)); noErrors();
});

// ---------------------------------------------------------------- loot, inventory, map
test('loot and screens: keys open strongboxes, plates absorb hits, inventory uses and drops, the map takes a ping', async () => {
  await need(); await raid({ quiet: true });
  const r = await page.evaluate(() => {
    const { bagCount } = IV, raid = game.raid, P = game.player, o = {};
    const box = raid.crates.find(c => c.locked);
    P.pos.set(box.pos.x + 0.8, box.pos.y, box.pos.z); P.vel.set(0, 0, 0); raid.bag = {}; raid.update(0.016); o.needsKey = game.interactTarget.passive === true;
    const inside = box.loot.key || 0;        // a strongbox can hold a key of its own
    raid.bag = { key: 1 }; raid.update(0.016); raid.interact(game.interactTarget); o.opened = box.opened && (raid.bag.key || 0) === inside && bagCount(raid.bag) >= 1;
    // armour
    raid.bag = { plate: 1, medkit: 1, food: 1, scrap: 2 }; game.cheats.god = false; game.usePlate(); o.armor = P.armor; o.plateUsed = !raid.bag.plate;
    P.health = 100; P.damage(40, P.pos); o.hpAfter = P.health; o.armorAfter = P.armor; game.cheats.god = true;
    // inventory
    dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab' })); o.invOpen = game.state === 'inventory' && document.getElementById('inventory').classList.contains('show');
    P.health = 50; document.querySelector('#invBody [data-use="food"]').click(); o.ate = P.health === 65 && !raid.bag.food;
    const n0 = raid.crates.length; document.querySelector('#invBody [data-drop="scrap"]').click(); document.querySelector('#invBody [data-drop="scrap"]').click();
    o.dropped = raid.crates.length === n0 + 1 && !raid.bag.scrap && raid.crates[n0].loot.scrap === 2;
    dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab' })); o.invClosed = game.state === 'playing';
    raid.update(0.016); raid.interact(game.interactTarget); o.pickedBack = raid.bag.scrap === 2;
    // map
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM' })); o.mapOpen = game.state === 'map';
    const cv = document.getElementById('mapCanvas'), b = cv.getBoundingClientRect();
    cv.dispatchEvent(new MouseEvent('click', { clientX: b.left + b.width * 0.25, clientY: b.top + b.height * 0.75 }));
    o.ping = game.ping && [Math.round(game.ping.x), Math.round(game.ping.z)];
    dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })); o.mapClosed = game.state === 'playing';
    game.update(0.05); game.hud.update(0.05); o.mark = document.getElementById('worldMark').style.display === 'block';
    return o;
  });
  assert(r.needsKey && r.opened, 'strongbox: ' + JSON.stringify(r));
  assert(r.armor === 60 && r.plateUsed && r.hpAfter > 60 && r.armorAfter < 60, 'armour soaks part of a hit: ' + JSON.stringify(r));
  assert(r.invOpen && r.ate && r.dropped && r.invClosed && r.pickedBack, 'inventory: ' + JSON.stringify(r));
  assert(r.mapOpen && r.mapClosed && r.mark, 'map: ' + JSON.stringify(r)); eq(r.ping, [-25, 25]); noErrors();
});

// ---------------------------------------------------------------- progression
test('progression: XP levels up, perks change the numbers, the after-action report shows the raid', async () => {
  await fresh(); await raid({ quiet: true });
  const r = await page.evaluate(() => {
    const { Perks, Upg, weaponDef, Foes, V3, World } = IV, o = {};
    o.lv0 = Perks.level(); const e = Foes.spawn(game, game.player.pos.x + 5, game.player.pos.z, 3, 1, null); e.takeDamage(9999, true, new V3(1, 0, 0), 'bullet'); game.onKill(e, true, 'TEST');
    o.xpKill = World.s.xp; Perks.give(400); o.lv = Perks.level(); o.pts = Perks.points();
    o.cantSkip = !Perks.canBuy('steady'); const r0 = weaponDef('rifle', true).reload, hp0 = Upg.maxHealth(false), bag0 = Upg.bagSize();
    o.buy = Perks.buy('fasthands') && Perks.buy('thick') && Perks.buy('steady'); o.reload = weaponDef('rifle', true).reload / r0; o.hp = Upg.maxHealth(false) - hp0;
    o.recoil = weaponDef('rifle', true).recoilV / IV.WEAPONS.rifle.recoilV; o.ptsLeft = Perks.points(); o.bagSame = Upg.bagSize() === bag0;
    game.raid.bag = { scrap: 3, watch: 1 };
    return o;
  });
  assert(r.lv0 === 1 && r.xpKill >= 20 && r.lv >= 4 && r.pts === r.lv - 1 && r.cantSkip && r.buy, 'levels and points: ' + JSON.stringify(r));
  assert(Math.abs(r.reload - 0.85) < 1e-6 && r.hp === 10 && Math.abs(r.recoil - 0.8) < 1e-6 && r.ptsLeft === r.pts - 3, 'perk effects: ' + JSON.stringify(r));
  eq(await extract(), 'hub');
  const d = await page.evaluate(() => ({ shown: document.getElementById('debrief').classList.contains('show'), text: document.getElementById('debriefBody').textContent, stash: IV.World.s.stash, extracted: IV.World.s.extracted }));
  assert(d.shown && /LOOT VALUE\s*8/.test(d.text) && /RAIDERS DOWN\s*1/.test(d.text) && /HEADSHOTS\s*1/.test(d.text) && /Gold Watch/.test(d.text), 'report: ' + d.text.slice(0, 400));
  assert(d.stash.watch >= 1 && d.stash.scrap >= 5, 'loot banked');
  await page.evaluate(() => document.getElementById('debriefBtn').click());
  const hub = await page.evaluate(() => ({ hub: document.getElementById('hub').classList.contains('show'), perks: /PERKS/.test(document.getElementById('hubBody').textContent), learned: document.querySelectorAll('#hubBody .perkTree .upCard.done').length, bulletin: document.getElementById('bulletinText').textContent }));
  assert(hub.hub && hub.perks && hub.learned === 3 && /Radio Al-Qasr/.test(hub.bulletin), 'hub: ' + JSON.stringify(hub)); noErrors();
});

test('contracts and achievements: progress counts, claims pay once, records persist', async () => {
  await need();
  const r = await page.evaluate(() => {
    const { Contracts, Meta, World } = IV, o = {}, list = Contracts.list();
    o.n = list.length; o.weekly = list.filter(c => c.weekly).length; o.same = JSON.stringify(Contracts.list().map(c => c.key)) === JSON.stringify(list.map(c => c.key));
    const c = list.find(x => !x.kind.best && !x.weekly) || list[0]; Contracts.st(c).v = 0; Contracts.st(c).claimed = false;
    o.early = Contracts.claim(c.key); Meta.stat(c.kind.stat, c.n); o.done = Contracts.st(c).v >= c.n;
    const xp0 = World.s.xp, s0 = World.s.stash.scrap || 0; o.claim = Contracts.claim(c.key); o.xp = World.s.xp - xp0; o.scrap = (World.s.stash.scrap || 0) - s0; o.again = Contracts.claim(c.key);
    Meta.d.ach = {}; Meta.d.stats.kills = 0; Meta.stat('kills'); o.first = !!Meta.d.ach.first; Meta.stat('kills', 99); o.century = !!Meta.d.ach.kills100;
    Meta.distinct('bossKinds', 'butcher'); Meta.distinct('bossKinds', 'butcher'); o.distinct = Meta.get('bossKinds');
    o.saved = !!JSON.parse(localStorage.getItem('iv_meta')).ach.kills100;
    document.getElementById('recordsBtn').click(); o.records = document.querySelectorAll('#recordsBody .achCard').length; o.got = document.querySelectorAll('#recordsBody .achCard.got').length; document.getElementById('recordsBack').click();
    return o;
  });
  assert(r.n === 4 && r.weekly === 1 && r.same, 'three daily and one weekly, stable: ' + JSON.stringify(r));
  assert(!r.early && r.done && r.claim && r.xp > 50 && r.scrap === 2 && !r.again, 'claim: ' + JSON.stringify(r));
  assert(r.first && r.century && r.distinct === 1 && r.saved && r.records >= 25 && r.got >= 2, 'achievements: ' + JSON.stringify(r)); noErrors();
});

// ---------------------------------------------------------------- saves
test('saves: three slots, export and import, new world options, New Game+ and permadeath', async () => {
  await fresh();
  const r = await page.evaluate(() => {
    const { World, Screens, Settings } = IV, o = {};
    World.s.day = 9; World.s.stash.watch = 3; World.s.upgrades = { P1: 1 }; World.s.xp = 500; World.s.perks = { thick: true }; World.save();
    const text = World.exportText();
    World.useSlot(1); o.slot1Fresh = World.s.day === 1 && World.slot === 1; World.s.day = 4; World.save();
    World.useSlot(0); o.slot0Back = World.s.day === 9 && World.s.stash.watch === 3;
    o.badImport = World.importText('{"nope":1}', 2); o.garbage = World.importText('not json', 2); o.import = World.importText(text, 2);
    World.useSlot(2); o.imported = World.s.day === 9 && World.s.stash.watch === 3 && World.s.perks.thick === true;
    const tampered = JSON.parse(text); tampered.world.stash.unobtainium = 99; World.importText(JSON.stringify(tampered), 2); World.useSlot(2); o.unknownDropped = World.read(2).stash.unobtainium === undefined;
    // the screen lists them
    Screens.openWorlds('menu'); o.cards = document.querySelectorAll('#worldsBody .slotCard').length; o.cur = document.querySelector('#worldsBody .slotCard.cur b').textContent;
    // a new hardcore permadeath world in slot 2
    document.querySelector('#worldsBody [data-new="2"]').click(); document.querySelector('#newWorldBody [data-diff="hardcore"]').click(); document.querySelector('#newWorldBody [data-perma]').click(); document.getElementById('nwStart').click();
    o.newWorld = World.s.day === 1 && World.s.difficulty === 'hardcore' && World.s.permadeath && !World.s.stash.watch && game.state === 'hub';
    o.settingUnchanged = Settings.data.difficulty === 'veteran'; o.diffUsed = (game.mode = 'raid', game.diffMods().name);
    // New Game+ from slot 0 after an ending
    World.useSlot(0); World.s.ending = 'evac'; World.s.npcs.marlow.trust = 80; World.save();
    Screens.openNewWorld({ ngPlus: true, from: 'worlds' }); document.querySelector('#newWorldBody [data-mut="glass"]').click(); document.querySelector('#newWorldBody [data-mut="elite"]').click(); document.getElementById('nwStart').click();
    o.ngp = World.s.ngPlus === 1 && World.s.day === 1 && World.s.upgrades.P1 === 1 && World.s.xp === 500 && World.s.perks.thick && World.s.npcs.marlow.trust === 0 && !World.s.ending && !World.s.stash.watch;
    o.muts = World.s.mutators.slice().sort(); o.glass = game.mut('glass') && !game.mut('fog');
    return o;
  });
  assert(r.slot1Fresh && r.slot0Back, 'slots are separate: ' + JSON.stringify(r));
  assert(r.badImport && r.garbage && r.import === '' && r.imported && r.unknownDropped, 'export/import: ' + JSON.stringify(r));
  assert(r.cards === 3 && /SLOT 3/.test(r.cur), 'saves screen: ' + JSON.stringify(r));
  assert(r.newWorld && r.settingUnchanged && r.diffUsed === 'HARDCORE', 'new world: ' + JSON.stringify(r));
  assert(r.ngp && r.glass, 'new game+: ' + JSON.stringify(r)); eq(r.muts, ['elite', 'glass']);
  // permadeath: die in slot 2 and the world starts over
  await page.evaluate(() => { IV.World.useSlot(2); IV.World.s.day = 6; IV.World.s.extracted = 3; IV.World.save(); });
  await raid({ quiet: true, god: false, day: 6 });
  await page.evaluate(() => { game.player.damage(9999, game.player.pos, true); for (let i = 0; i < 40; i++) { game.update(0.05); game.input.endFrame(); } });
  await page.waitForFunction(() => document.getElementById('gameover').classList.contains('show'), null, { timeout: 8000 });
  const d = await page.evaluate(() => { const sub = document.getElementById('goSub').textContent, btn = document.getElementById('retryBtn').textContent; document.getElementById('retryBtn').click(); const s = IV.World.s; return { sub, btn, day: s.day, perma: s.permadeath, diff: s.difficulty, news: s.news[0], state: game.state, saved: IV.World.read(2).day }; });
  assert(/PERMADEATH/.test(d.sub) && d.btn === 'NEW WORLD' && d.day === 1 && d.perma && d.diff === 'hardcore' && /last operator died on day 6/.test(d.news) && d.state === 'hub' && d.saved === 1, 'permadeath: ' + JSON.stringify(d));
  noErrors();
});

// ---------------------------------------------------------------- factions and endings
test('factions: standing with a side moves trust, war is fought between raids, and endings open on their conditions', async () => {
  await fresh();
  const r = await page.evaluate(() => {
    const { World, Factions, Endings, Town } = IV, s = World.s, o = {};
    const t0 = World.trust('vex'); Factions.pledge('dogs'); o.pledged = s.pledge === 'dogs' && World.trust('vex') === t0 + 10;
    const i0 = World.trust('ines'), v0 = World.trust('vex'); Factions.tick([], null); o.drift = [World.trust('vex') - v0, World.trust('ines') - i0];
    Factions.pledge('settlers'); o.walked = World.trust('vex') < v0;
    // a war runs its course
    s.war = { a: 'dogs', b: 'settlers', why: 'the settlement\'s water', days: 2, score: {} }; s.day = 6; const news = [];
    Factions.tick(news, null); o.warNews = news.some(n => /^War:/.test(n)); Factions.tick(news, null); o.warOver = s.war === null && news.some(n => /stopped shooting/.test(n));
    // endings
    o.none = ['convoy', 'dogs', 'stand'].filter(id => Endings.open(id));
    s.npcs.okoro.trust = 60; s.npcs.marlow.trust = 50; s.stash.fuel = 9; Town.st().stillmen = 2; o.convoy = Endings.open('convoy');
    s.pledge = 'dogs'; s.npcs.vex.trust = 70; Town.st().dogs = 3; o.dogsNoBoss = Endings.open('dogs'); s.bosses.butcher = 4; o.dogs = Endings.open('dogs');
    s.npcs.ines.trust = 70; Town.st().settlers = 3; Town.st().raiders = 0; o.stand = Endings.open('stand');
    o.evacNotByButton = !Endings.open('evac');
    game.toHub(); o.cards = document.querySelectorAll('#hubBody [data-ending]').length;
    document.querySelector('#hubBody [data-ending="convoy"]').click();
    o.shown = document.getElementById('ending').classList.contains('show'); o.title = document.querySelector('#ending h2').textContent; o.text = document.getElementById('endingBody').textContent;
    o.recorded = s.ending === 'convoy' && s.stash.fuel === 1 && IV.Meta.get('endings') >= 1; o.closed = !Endings.open('stand');
    return o;
  });
  assert(r.pledged && r.drift[0] === 2 && r.drift[1] === -2 && r.walked, 'allegiance: ' + JSON.stringify(r));
  assert(r.warNews && r.warOver, 'war: ' + JSON.stringify(r));
  eq(r.none, []); assert(r.convoy && !r.dogsNoBoss && r.dogs && r.stand && r.evacNotByButton && r.cards === 3, 'ending conditions: ' + JSON.stringify(r));
  assert(r.shown && /TRUCKS/.test(r.title) && /six trucks/.test(r.text) && r.recorded && r.closed, 'ending plays once: ' + JSON.stringify(r)); noErrors();
});

// ---------------------------------------------------------------- people
test('people: every survivor can be talked to (classic), trades and jobs work, Haddad marks the warlord', async () => {
  await fresh();
  const seen = {};
  for (const biome of ['town', 'harbour', 'refinery']) {
    await raid({ biome, quiet: false, day: 6 });
    Object.assign(seen, await page.evaluate(async () => {
      const { World, permittedActions } = IV, out = {}, wait = (ms) => new Promise(r => setTimeout(r, ms));
      for (const e of game.enemies) if (!e.boss) e.dispose(); game.enemies = game.enemies.filter(e => e.boss); game.raid.reinforceT = 1e9; game.raid.evAt = null; IV.Weather.at = null;
      for (const sv of game.survivors.filter(s => s.npcId)) {
        const id = sv.npcId, o = out[id] = {};
        World.npc(id).trust = 30; game.raid.bag = { scrap: 6, food: 3, watch: 1, fuel: 2, radio: 2, gunparts: 3, medkit: 1 };
        game.dialogue.open(sv); await wait(420);
        o.greet = document.querySelectorAll('#talkLog .tl.npc').length >= 1; o.name = document.getElementById('talkName').textContent;
        const chips = () => [...document.querySelectorAll('#talkChips .chip')];
        o.options = chips().map(c => c.textContent).length;
        const click = async (re) => { const c = chips().find(c => re.test(c.textContent)); if (!c) return false; c.click(); await wait(420); return true; };
        o.work = await click(/Got any work/); o.card = !!document.querySelector('#talkCard .offer'); if (o.card) { document.querySelector('#talkCard .yes').click(); await wait(50); }
        o.job = World.activeJobs(id).length + IV.Missions.active(id).length;
        o.trade = await click(/Want to trade/); if (document.querySelector('#talkCard .offer')) { o.tradeCard = true; const before = JSON.stringify(game.raid.bag); document.querySelector('#talkCard .yes').click(); await wait(50); o.traded = JSON.stringify(game.raid.bag) !== before; }
        if (id === 'haddad') { o.warlord = await click(/Where is the warlord/); o.marked = !!(game.raid.boss && game.raid.boss.marked); }
        o.town = await click(/What do you know/);
        o.lines = document.querySelectorAll('#talkLog .tl.npc').length;
        game.dialogue.close(); o.closed = game.state === 'playing';
        o.acts = permittedActions(game, id).length;
      }
      return out;
    }));
  }
  const ids = Object.keys(seen).sort();
  eq(ids, ['haddad', 'ines', 'juno', 'marlow', 'okoro', 'sable', 'tamsin', 'vex']);
  for (const id of ids) { const o = seen[id]; assert(o.greet && o.options >= 4 && o.work && o.town && o.lines >= 3 && o.closed, `${id} talks: ${JSON.stringify(o)}`); }
  for (const id of ['tamsin', 'haddad', 'okoro', 'marlow', 'sable']) assert(seen[id].tradeCard && seen[id].traded, `${id} trades: ${JSON.stringify(seen[id])}`);
  for (const id of ['tamsin', 'haddad', 'okoro', 'marlow', 'ines', 'sable', 'vex']) assert(seen[id].job >= 1, `${id} gives work: ${JSON.stringify(seen[id])}`);
  assert(seen.haddad.warlord && seen.haddad.marked, 'Haddad marks the warlord: ' + JSON.stringify(seen.haddad)); noErrors();
});

test('companion: Juno joins when she trusts you, fights beside you next raid, and remembers how it went', async () => {
  await fresh(); await raid({ quiet: true, day: 3 });
  const r = await page.evaluate(async () => {
    const { World, Foes } = IV, o = {}, wait = (ms) => new Promise(r => setTimeout(r, ms));
    const juno = game.raid.survivorById('juno'); o.atClinic = !!juno && juno.pos.distanceTo(game.raid.survivorById('ines').pos) < 14;
    const chips = () => [...document.querySelectorAll('#talkChips .chip')], click = async (re) => { const c = chips().find(c => re.test(c.textContent)); if (!c) return false; c.click(); await wait(420); return true; };
    World.npc('juno').trust = 0; game.dialogue.open(juno); await wait(420); await click(/Come with me/); o.notYet = !World.s.companion; game.dialogue.close();
    World.npc('juno').trust = 30; game.dialogue.open(juno); await wait(420); await click(/Come with me/); await wait(1800);
    o.recruited = !!World.s.companion; o.withYou = !!game.raid.companion && game.survivors.includes(game.raid.companion) && !game.survivors.includes(juno);
    o.tag = game.raid.companion.guardTitle; o.talkable = game.raid.companion.npcId === 'juno';
    // she shoots raiders
    const c = game.raid.companion, P = game.player; c.pos.set(P.pos.x + 2, 0, P.pos.z);
    const e = Foes.spawn(game, c.pos.x + 7, c.pos.z, 3, 0, null); e.state = 'combat'; let t = 0;
    while (!e.dead && t < 40) { game.pathBudget = 1; c.scanT = 0; c.update(0.1); t += 0.1; if (c.target === e) c.yaw = Math.atan2(-(e.pos.x - c.pos.x), -(e.pos.z - c.pos.z)); }
    o.killed = e.dead; o.kills = c.kills;
    game.raid.bag = { scrap: 2 };
    return o;
  });
  assert(r.atClinic && r.notYet && r.recruited && r.withYou && r.tag === 'COMPANION' && r.talkable, 'recruiting: ' + JSON.stringify(r));
  assert(r.killed && r.kills >= 1, 'she fights: ' + JSON.stringify(r));
  eq(await extract(), 'hub');
  const m = await page.evaluate(() => { const s = IV.World.s, mem = s.npcs.juno.memories.map(x => x.text); return { raids: s.companion.raids, mem: mem[mem.length - 1], hub: (document.getElementById('debriefBtn').click(), /COMPANION/.test(document.getElementById('hubBody').textContent)) }; });
  assert(m.raids === 1 && /ran the town with the operator/.test(m.mem) && /walked out with 2× Scrap/.test(m.mem) && m.hub, 'she remembers: ' + JSON.stringify(m));
  await raid({ quiet: true, day: 4 });
  const n = await page.evaluate(() => ({ came: !!game.raid.companion, level: IV.Companion.level(), notAtClinic: !game.raid.survivorById('juno') || game.raid.survivorById('juno') === game.raid.companion }));
  assert(n.came && n.level === 1 && n.notAtClinic, 'next raid: ' + JSON.stringify(n)); noErrors();
});

test('overheard: survivors near you talk about what the world actually remembers', async () => {
  await need(); await raid({ quiet: true, day: 5 });
  const r = await page.evaluate(() => {
    const { Chatter, World } = IV, P = game.player, o = {};
    World.remember('vex', 'The operator killed four raiders for us.', { trust: 20, gossip: 1 }); World.s.bosses.butcher = 4;
    const vex = game.raid.survivorById('vex'); P.pos.set(vex.pos.x + 7, 0, vex.pos.z); game.combatLv = 0;
    const T = Chatter.topics('vex', game); o.topics = T.out.length; o.mentionsJob = T.out.some(([a]) => /came through for us/.test(a)); o.mentionsBoss = T.out.some(([a]) => /is dead/.test(a));
    const shown = [], sub = game.hud.subtitle; game.hud.subtitle = function (n, t, d) { shown.push(t); return sub.call(this, n, t, d); };
    Chatter.t = 0; Chatter.busy = false; Chatter.update(game, 0.1); o.started = Chatter.busy;
    for (let i = 0; i < 50; i++) { game.update(0.1); game.input.endFrame(); }
    game.hud.subtitle = sub; o.shown = shown; o.said = Chatter.last;
    return o;
  });
  assert(r.topics >= 3 && r.mentionsJob && r.mentionsBoss && r.started && r.said.every(l => r.shown.includes(l)), 'chatter: ' + JSON.stringify(r)); noErrors();
});

// ---------------------------------------------------------------- survival and the daily
test('survival: tiers and specialists arrive with the waves, a warlord leads every fifth', async () => {
  await need();
  const r = await page.evaluate(() => {
    game.cheats.god = true; game.newMap(4242); game.start('survival');
    const o = {}, clear = () => { for (const e of game.enemies) { if (!e.dead) { e.takeDamage(99999, false, new THREE.Vector3(1, 0, 0), 'bullet'); game.onKill(e, false, 'TEST'); } } };
    const play = (wave) => { game.wave = wave - 1; game.waveState = 'intermission'; game.intermission = 0; const seen = { tiers: [0, 0, 0], arch: 0, boss: 0 }; for (let t = 0; t < 400 && !(game.waveState === 'intermission' && game.wave === wave); t += 0.2) { game.pathBudget = 1; game.update(0.2); game.input.endFrame(); for (const e of game.enemies) if (!e.dead && !e.counted) { e.counted = true; seen.tiers[e.tier || 0]++; if (e.boss) seen.boss++; else if (e.arch) seen.arch++; } clear(); } return seen; };
    o.w1 = play(1); o.w5 = play(5); o.w9 = play(9); o.strikes = game.airstrikes; o.best = IV.Meta.get('bestWave');
    return o;
  });
  assert(r.w1.tiers[1] === 0 && r.w1.tiers[2] === 0 && r.w1.arch === 0 && r.w1.boss === 0, 'wave 1 is plain raiders: ' + JSON.stringify(r.w1));
  assert(r.w5.boss === 1 && r.w5.tiers[1] >= 1, 'wave 5 has a warlord and Enforcers: ' + JSON.stringify(r.w5));
  assert(r.w9.tiers[2] >= 1 && r.w9.arch >= 1 && r.w9.boss === 0, 'wave 9 has Elites and specialists: ' + JSON.stringify(r.w9));
  assert(r.strikes >= 1 && r.best >= 9, 'rewards and records: ' + JSON.stringify(r)); noErrors();
});

test('daily raid: the same town for everyone, scored, and it never touches your world', async () => {
  await fresh('');
  const before = await page.evaluate(() => { IV.World.s.day = 7; IV.World.s.stash = { watch: 2 }; IV.World.s.upgrades = { G2: 1 }; IV.World.s.primary = 'smg'; IV.World.save(); return IV.Daily.seed(); });
  await page.evaluate(() => document.getElementById('dailyBtn').click());
  await page.waitForFunction(() => game.state === 'playing' && game.mode === 'raid' && game.daily, null, { timeout: 20000 });
  const a = await page.evaluate(() => ({ seed: game.level.seed, base: IV.Daily.seed(), sandbox: IV.World.sandbox, day: IV.World.s.day, gun: game.arsenal.weapons[0].key, crates: game.raid.crates.map(c => Object.keys(c.loot).sort().join('+')).join('|'), biome: game.level.biome, tries: game.level.tries }));
  assert(a.sandbox && a.day === 3 && a.gun === 'rifle' && a.biome === 'town' && a.seed === (a.base + a.tries - 1 >>> 0) && a.base === before, 'standard kit on a fixed seed: ' + JSON.stringify(a));
  // a second player (fresh page) gets the same town and the same crates
  const other = await openGame(browser, plain.url, '');
  await other.evaluate(() => document.getElementById('dailyBtn').click());
  await other.waitForFunction(() => game.state === 'playing' && game.daily, null, { timeout: 20000 });
  const b = await other.evaluate(() => ({ seed: game.level.seed, crates: game.raid.crates.map(c => Object.keys(c.loot).sort().join('+')).join('|') }));
  await other.context().close();
  eq(b, { seed: a.seed, crates: a.crates }, 'same daily for everyone');
  await page.evaluate(() => { game.cheats.god = true; for (const e of game.enemies) e.dispose(); game.enemies = []; game.raid.reinforceT = 1e9; game.raid.evAt = null; IV.Weather.at = null; game.raid.bag = { watch: 2, scrap: 1 }; game.run.kills = 3; game.run.headshots = 1; });
  eq(await extract(), 'hub');
  const d = await page.evaluate(async () => { const t = document.getElementById('debriefTitle').textContent, body = document.getElementById('debriefBody').textContent, best = IV.Meta.d.daily[IV.Daily.id()]; await new Promise(r => setTimeout(r, 300)); const lb = document.getElementById('lbBox').textContent; document.getElementById('debriefBtn').click(); return { t, body, best, lb, state: game.state, sandbox: IV.World.sandbox, day: IV.World.s.day, stash: IV.World.s.stash, daily: !!game.daily }; });
  assert(/DAILY RAID COMPLETE/.test(d.t) && /LOOT\s*1,100/.test(d.body) && d.best >= 1100 + 150 + 25, 'scored: ' + JSON.stringify(d));
  assert(/isn't set up|couldn't be reached/.test(d.lb), 'no server board here, and it says so: ' + d.lb);
  assert(d.state === 'menu' && !d.sandbox && d.day === 7 && d.stash.watch === 2 && !d.stash.scrap && !d.daily, 'your world is untouched: ' + JSON.stringify(d)); noErrors();
});

// ---------------------------------------------------------------- AI dialogue, end to end
test('bounty hunters: spawn on the far side, apart from each other, and search from different directions', async () => {
  await fresh();
  const out = [];
  for (const where of ['entry', 'centre', 'far']) {
    await raid({ quiet: true, day: 6 });
    out.push(await page.evaluate((where) => {
      const { World, Bounty } = IV, P = game.player, raid = game.raid, nav = game.level.nav;
      if (where !== 'entry') { const q = nav.randomWalkableNear(0, where === 'centre' ? 0 : 38, 4); P.pos.set(q.x, 0, q.z); }
      World.s.bounty = { by: 'marlow', raids: 3 }; raid.hunters = []; raid.bountyT = 0;
      Bounty.update(raid, 0.016);
      const H = raid.hunters, d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), o = { where, n: H.length };
      const far = game.level.spawnPoints.map(p => d(p, P.pos)).sort((a, b) => b - a);
      o.near = Math.min(...H.map(e => d(e.pos, P.pos))); o.mapFar = far[0];
      o.apart = Math.min(...H.flatMap((a, i) => H.slice(i + 1).map(b => d(a.pos, b.pos))));
      o.searchApart = Math.min(...H.flatMap((a, i) => H.slice(i + 1).map(b => d(a.investPos, b.investPos))));
      o.calm = H.every(e => e.state !== 'combat' && e.patrol && e.alertT <= 0 && e.investT > 0);
      o.noDogYet = game.enemies.length === H.length;
      // a few seconds later they are still on their way, not all on top of you
      for (let t = 0; t < 4; t += 0.05) { game.update(0.05); game.input.endFrame(); }
      o.closeAfter = H.filter(e => !e.dead && d(e.pos, P.pos) < 15).length;
      // the dog comes out when its handler finds you
      H[0].state = 'combat'; Bounty.update(raid, 0.016); o.dog = game.enemies.some(e => e.isDog);
      return o;
    }, where));
  }
  for (const o of out) {
    assert(o.n === 3 && o.near >= Math.min(45, o.mapFar * 0.6) && o.apart >= 10 && o.searchApart >= 5 && o.calm && o.noDogYet && o.closeAfter === 0 && o.dog, 'hunters: ' + JSON.stringify(o));
  }
  noErrors();
});

test('AI dialogue: the line streams in from the server function, then the checked result is applied; the bulletin is Claude\'s', async () => {
  await fresh('seed=4242', withApi.url);
  await page.waitForFunction(() => IV.AI.state === 'online', null, { timeout: 10000 });
  await raid({ quiet: true, day: 3 });
  const r = await page.evaluate(async () => {
    const { AI, World } = IV, o = {}, wait = (ms) => new Promise(r => setTimeout(r, ms));
    o.partial = [AI.partialSay('{"say":"Back ag'), AI.partialSay('{"say":"He said \\"no\\" and le'), AI.partialSay('{"sa'), AI.partialSay('{"say":"Done.","action":"none"')];
    const marlow = game.raid.survivorById('marlow'), t0 = World.trust('marlow'), seen = [];
    // every piece of the line as the client receives it (a slow machine may get several in one network read, so the page is not watched for repaints)
    const ask = AI.ask; let shown = false; AI.ask = function (p, onText) { return ask.call(this, p, onText && ((t) => { onText(t); seen.push(t.length); shown = shown || !!document.querySelector('#talkLog .tl.streaming'); })); };
    game.dialogue.open(marlow); o.mode = document.getElementById('talkMode').textContent;
    for (let i = 0; i < 200; i++) { await wait(15); if (document.querySelectorAll('#talkLog .tl.npc:not(.typing):not(.streaming)').length) break; }
    await wait(100); AI.ask = ask; o.seen = seen.length; o.shown = shown;
    o.grew = seen.length >= 2 && seen[seen.length - 1] > seen[0]; o.line = [...document.querySelectorAll('#talkLog .tl.npc')].pop().textContent;
    o.trust = World.trust('marlow') - t0; o.note = World.npc('marlow').notes.slice(-1)[0];
    document.getElementById('talkInput').value = 'Want to trade?'; document.getElementById('talkSend').click(); await wait(700);
    o.lines = document.querySelectorAll('#talkLog .tl.npc').length; o.typed = document.querySelectorAll('#talkLog .tl.you').length;
    game.dialogue.close();
    return o;
  });
  eq(r.partial, ['Back ag', 'He said "no" and le', '', 'Done.']); eq(r.mode, 'AI');
  assert(r.grew && r.shown && /Buying/.test(r.line) && r.trust === 2 && r.note === 'Polite enough.' && r.lines === 2 && r.typed === 1, 'streamed turn: ' + JSON.stringify(r));
  const sent = claude.calls.filter(c => c.body.stream).pop().body;
  assert(/<character>\s*Marlow/.test(sent.messages[0].content) && /Want to trade\?/.test(sent.messages[0].content), 'the game state reached the model');
  await page.evaluate(() => { game.raid.bag = { scrap: 1 }; });
  eq(await extract(), 'hub');
  await page.evaluate(() => document.getElementById('debriefBtn').click());
  await page.waitForFunction(() => IV.World.s.bulletin && IV.World.s.bulletin.ai, null, { timeout: 8000 });
  const b = await page.evaluate(() => ({ text: document.getElementById('bulletinText').textContent, by: document.querySelector('.bulletin b').textContent }));
  assert(/still breathing/.test(b.text) && /Claude/.test(b.by), 'bulletin: ' + JSON.stringify(b)); noErrors();
});

const failed = await run('world');
await browser.close(); plain.server.close(); withApi.server.close(); claude.close();
process.exit(failed ? 1 : 0);
