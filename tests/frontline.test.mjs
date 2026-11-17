// The front line: mission tiers, gun levels, contraband and insurance, raid modifiers, mercs, rogue squads.
import { serve, launch, openGame, test, assert, eq, run } from './harness.mjs';

const plain = await serve();
const browser = await launch();
let page;
const fresh = async (q = 'seed=4242') => { if (page) await page.context().close(); page = await openGame(browser, plain.url, q); return page; };
const noErrors = () => assert(!page.errors.length, 'page errors:\n' + page.errors.join('\n'));
const raid = (o = {}) => page.evaluate((o) => {
  const { World, Town } = IV;
  World.s.tutorialDone = true; World.s.day = o.day || 5; World.s.extracted = Math.max(World.s.extracted, 6);
  game.cheats.god = o.god !== false;
  game.mapOpts = { biome: 'town', power: Object.assign({}, Town.st()) }; game.nightRaid = false;
  game.forceSeed = 4242; game.newMap(); game.forceSeed = null;
  game.start('raid');
  if (o.quiet !== false) { for (const e of game.enemies) if (!e.hvt) e.dispose(); game.enemies = game.enemies.filter(e => e.hvt); game.raid.reinforceT = 1e9; game.raid.evAt = null; IV.Weather.at = null; }
  return true;
}, o);
const extract = () => page.evaluate(() => {
  const r = game.raid, z = r.zones[0]; game.player.pos.set(z.pos.x, 0, z.pos.z); r.update(0.016); r.interact(game.interactTarget);
  for (let t = 0; t < 30 && game.state === 'playing'; t += 0.1) { game.player.pos.set(z.pos.x, 0, z.pos.z); game.update(0.1); game.input.endFrame(); }
  return game.state;
});
const reset = () => page.evaluate(() => { const { World } = IV; delete World.s.fl; delete World.s.op; World.s.day = 5; });

test('missions: events count toward the current tier, a finished tier pays out and opens the next', async () => {
  await fresh(); await reset();
  const r = await page.evaluate(() => {
    const { Fl, Op } = IV, o = {};
    for (let i = 0; i < 10; i++) Fl.progress({ ev: 'kill', head: true });
    Fl.progress({ ev: 'contract' }); Fl.progress({ ev: 'contract' });
    for (let i = 0; i < 5; i++) Fl.progress({ ev: 'kill', gun: 'shotgun' });
    Fl.progress({ ev: 'extract', cash: 1600, mods: 0 });
    o.notYet = !Fl.tierComplete();
    o.wrongTier = (Fl.progress({ ev: 'kill', rogue: true }), !Object.keys(Fl.st().prog).some(k => k.startsWith('1:')));
    Fl.progress({ ev: 'extract', cash: 0, mods: 1 });
    o.done = Fl.tierComplete();
    const p0 = Op.points(), c0 = Op.st().cash;
    game.toHub(); document.querySelector('[data-fltier]').click();
    o.tier = Fl.st().tier; o.points = Op.points() - p0; o.cash = Op.st().cash - c0; o.again = Fl.claimTier();
    o.hub = /VETERAN/.test(document.getElementById('hubBody').textContent);
    return o;
  });
  assert(r.notYet && r.wrongTier && r.done && r.tier === 1 && r.points === 1 && r.cash === 2500 && !r.again && r.hub, 'missions: ' + JSON.stringify(r));
  noErrors();
});

test('gun levels: each gun levels with its own kills and its stats change', async () => {
  await fresh(); await reset(); await raid({});
  const r = await page.evaluate(() => {
    const { Fl, Foes, V3, weaponDef } = IV, o = {}, w = game.arsenal.w, key = w.key;
    const mag0 = weaponDef(key, true).mag, dmg0 = weaponDef(key, true).dmg;
    for (let i = 0; i < 50; i++) { const e = Foes.spawn(game, game.player.pos.x + 6, game.player.pos.z, 3, 0, null); e.takeDamage(9999, false, new V3(1, 0, 0), 'bullet'); game.onKill(e, false, game.arsenal.w.def.name); }
    o.key = key; o.level = Fl.gunLevel(key); o.other = Fl.gunLevel('shotgun');
    o.mag = weaponDef(key, true).mag / mag0; o.dmg = weaponDef(key, true).dmg / dmg0; o.live = game.arsenal.weapons[0].def.mag / mag0;
    o.mission = Fl.st().prog;
    return o;
  });
  assert(r.level === 4 && r.other === 1 && Math.abs(r.mag - 1.2) < 0.1 && Math.abs(r.dmg - 1.08) < 1e-6 && Math.abs(r.live - 1.2) < 0.1, 'levels: ' + JSON.stringify(r));
  noErrors();
});

test('contraband and insurance: a carried-out gun joins the armory; insured guns come back after two raids', async () => {
  await fresh(); await reset(); await raid({});
  // pick up a Longbow off a "sniper" and walk out with it
  await page.evaluate(() => { const { GunPickup } = IV; const gp = new GunPickup(game, game.player.pos, 'sniper'); gp.take(); });
  eq(await extract(), 'hub');
  const a = await page.evaluate(() => { const { Fl, Op } = IV; Op.st().cash = 5000; const o = { armory: Fl.st().armory.sniper }; o.ins = Fl.insure('sniper'); Fl.setCarry('sniper'); o.carry = Fl.st().carry; o.cash = Op.st().cash; return o; });
  eq(a, { armory: 1, ins: true, carry: 'sniper', cash: 4000 });
  await raid({});
  const b = await page.evaluate(() => ({ gun: game.arsenal.weapons[0].key, insured: game.raid.flInsured }));
  eq(b, { gun: 'sniper', insured: true });
  await page.evaluate(() => { game.player.damage(999, game.player.pos, true); });
  const c = await page.evaluate(() => ({ cd: IV.Fl.st().insCd.sniper, can: IV.Fl.canCarry('sniper'), text: IV.Debrief.html(game, 'death') }));
  assert(c.cd === 2 && !c.can && /insured/.test(c.text), 'lost: ' + JSON.stringify(c.cd) + c.can);
  await page.evaluate(() => game.raid.afterDeath());
  await raid({}); await page.evaluate(() => { game.raid.clear(); });
  const d1 = await page.evaluate(() => IV.Fl.canCarry('sniper'));
  await raid({}); await page.evaluate(() => { game.raid.clear(); });
  const d2 = await page.evaluate(() => IV.Fl.canCarry('sniper'));
  assert(!d1 && d2, 'cooldown: ' + d1 + ' ' + d2);
  noErrors();
});

test('raid modifiers: radiation burns off the flares, blackout is night with no minimap, the HVT pays, and cash goes up', async () => {
  await fresh(); await reset();
  await page.evaluate(() => { const { Fl } = IV; for (const k of ['radiation', 'blackout', 'hvt']) Fl.toggleMod(k); });
  await raid({ god: false });
  const r = await page.evaluate(() => {
    const { Fl, Op, V3 } = IV, raid = game.raid, P = game.player, o = {};
    o.mods = raid.flMods.slice().sort(); o.night = game.nightRaid; o.fog = game.mut('fog'); o.mult = Op.cashMult();
    o.hvt = !!raid.flHvt && raid.flHvt.marked && raid.flHvt.hp > 500;
    raid.time = 421; P.pos.set(raid.zones[0].pos.x + 15, 0, raid.zones[0].pos.z); const h0 = P.health;
    for (let t = 0; t < 2.05; t += 0.1) { game.update(0.1); game.input.endFrame(); }
    o.burn = h0 - P.health;
    P.health = P.maxHealth; P.pos.set(raid.zones[0].pos.x, 0, raid.zones[0].pos.z); const h1 = P.health;
    for (let t = 0; t < 2.05; t += 0.1) { P.pos.set(raid.zones[0].pos.x, 0, raid.zones[0].pos.z); game.update(0.1); game.input.endFrame(); }
    o.safe = P.health >= h1 - 0.01;
    const c0 = raid.cash, e = raid.flHvt; e.takeDamage(1e6, false, new V3(1, 0, 0), 'bullet'); game.onKill(e, false, 'TEST'); game.update(0.05); game.input.endFrame();
    o.paid = raid.cash - c0; o.pack = raid.crates.some(c => c.label === 'HIGH-VALUE PACK' && c.marked);
    o.hud = /RADIATION/.test(document.getElementById('flHud').textContent);
    return o;
  });
  eq(r.mods, ['blackout', 'hvt', 'radiation']);
  assert(r.night && r.fog && Math.abs(r.mult - 2) < 1e-9 && r.hvt, 'modifiers on: ' + JSON.stringify(r));
  assert(r.burn >= 7 && r.safe && r.paid >= 4000 && r.pack && r.hud, 'radiation and HVT: ' + JSON.stringify(r));
  noErrors();
});

test('mercs and rogues: a merc follows you and shooting him is nobody\'s business; rogue squads loot crates and drop their packs', async () => {
  await fresh(); await reset();
  await page.evaluate(() => { IV.Op.st().cash = 2000; game.toHub(); document.querySelector('[data-flmerc]').click(); IV.Fl.toggleMod('rogues'); });
  await raid({});
  const r = await page.evaluate(() => {
    const { V3, World } = IV, raid = game.raid, o = {};
    const m = raid.flMerc; o.merc = !!m && game.survivors.includes(m) && m.ally; o.paid = IV.Op.st().cash === 800;
    const t0 = World.npc('marlow').trust; raid.onSurvivorAttacked(m); o.trust = World.npc('marlow').trust === t0 && !raid.hostile.traders;
    o.squadsPlanned = raid.flRogueT.length;
    raid.time = 400; game.update(0.05); game.input.endFrame();
    o.squads = raid.flRogues.length; const sq = raid.flRogues[0];
    o.tagged = sq.members.every(e => e.rogue && e.nameTag);
    // walk the leader to a crate: it gets emptied into the squad's pack
    const c = raid.crates.find(c => !c.opened && !c.owner && c.kind === 'crate' && c.pos.y < 1);
    sq.target = c; sq.lootT = 5; sq.members[0].pos.set(c.pos.x + 1, 0, c.pos.z); game.update(0.05); game.input.endFrame();
    o.looted = c.opened && Object.keys(sq.pack).length > 0;
    for (const e of sq.members) { e.takeDamage(1e6, false, new V3(1, 0, 0), 'bullet'); game.onKill(e, false, 'TEST'); }
    game.update(0.05); game.input.endFrame();
    o.packs = raid.crates.filter(c => c.label === 'ROGUE OPERATOR PACK').length; o.wiped = sq.wiped;
    o.mission = IV.Fl.st().prog['0:rogue'] === undefined;   // rogue kills count from the Veteran tier
    return o;
  });
  assert(r.merc && r.paid && r.trust && r.squadsPlanned === 2 && r.squads === 2 && r.tagged, 'merc and squads: ' + JSON.stringify(r));
  assert(r.looted && r.packs === 3 && r.wiped && r.mission, 'rogues: ' + JSON.stringify(r));
  noErrors();
});

const failed = await run('frontline');
await browser.close(); plain.server.close();
process.exit(failed ? 1 : 0);
