// The operator: the extraction-earned skill tree, MIA and recovery, cash, buy stations,
// contract phones, the self-revive and the field upgrade.
import { serve, launch, openGame, test, assert, eq, run } from './harness.mjs';

const plain = await serve();
const browser = await launch();
let page;
const fresh = async (q = 'seed=4242') => { if (page) await page.context().close(); page = await openGame(browser, plain.url, q); return page; };
const noErrors = () => assert(!page.errors.length, 'page errors:\n' + page.errors.join('\n'));
const raid = (o = {}) => page.evaluate((o) => {
  const { World, Town } = IV;
  World.s.tutorialDone = true; World.s.day = o.day || 5; World.s.extracted = Math.max(World.s.extracted, o.extracted ?? 6);
  game.cheats.god = o.god !== false;
  game.mapOpts = { biome: 'town', power: Object.assign({}, Town.st()) }; game.nightRaid = false;
  game.forceSeed = 4242; game.newMap(); game.forceSeed = null;
  game.start('raid');
  if (o.quiet !== false) { for (const e of game.enemies) e.dispose(); game.enemies = []; game.raid.reinforceT = 1e9; game.raid.evAt = null; IV.Weather.at = null; }
  return true;
}, o);
const extract = () => page.evaluate(() => {
  const r = game.raid, z = r.zones[0]; game.player.pos.set(z.pos.x, 0, z.pos.z); r.update(0.016); r.interact(game.interactTarget);
  for (let t = 0; t < 30 && game.state === 'playing'; t += 0.1) { game.player.pos.set(z.pos.x, 0, z.pos.z); game.update(0.1); game.input.endFrame(); }
  return game.state;
});

test('skill tree: a point per extraction, branches in order, and the skills change the numbers', async () => {
  await fresh();
  const r = await page.evaluate(() => {
    const { Op, World, OP_MAX } = IV, o = {};
    World.s.extracted = 0; delete World.s.op;
    o.p0 = Op.points(); o.max = OP_MAX;
    Op.st().earned = 3;
    o.skip = Op.canLearn('pm2');
    o.learn = Op.learn('pm1') && Op.learn('pm2') && Op.learn('qm1');
    o.left = Op.points(); o.none = Op.learn('md1');
    return o;
  });
  assert(r.p0 === 0 && r.max === 20 && !r.skip && r.learn && r.left === 0 && !r.none, 'learning: ' + JSON.stringify(r));
  await raid({ extracted: 0 });
  const e = await page.evaluate(() => {
    const { Op, Upg, Foes, V3 } = IV, o = {};
    o.bag = Upg.bagSize(); o.streak = Op.streakEvery();
    o.reserve = game.arsenal.weapons[0].reserve / Math.round(game.arsenal.weapons[0].def.reserve * 0.55);
    game.streak = 1; const en = Foes.spawn(game, game.player.pos.x + 5, game.player.pos.z, 3, 0, null); en.takeDamage(9999, false, new V3(1, 0, 0), 'bullet'); game.onKill(en, false, 'TEST');
    o.uav = game.uavT > 0; o.cash = game.raid.cash;
    return o;
  });
  assert(e.bag === 17 && e.streak[0] === 2 && Math.abs(e.reserve - 1.5) < 0.05 && e.uav && e.cash >= 60, 'effects: ' + JSON.stringify(e));
  eq(await extract(), 'hub');
  const d = await page.evaluate(() => ({ pts: IV.Op.points(), cash: IV.Op.st().cash, text: document.getElementById('debriefBody').textContent }));
  assert(d.pts === 1 && d.cash >= 60 && /operator skill point/.test(d.text) && /Banked/.test(d.text), 'extraction pays: ' + JSON.stringify(d));
  await page.evaluate(() => document.getElementById('debriefBtn').click());
  const hub = await page.evaluate(() => ({ tree: /OPERATOR SKILLS/.test(document.getElementById('hubBody').textContent), btn: !!document.querySelector('#hubBody [data-opskill="md1"]:not([disabled])') }));
  assert(hub.tree && hub.btn, 'hub shows the tree: ' + JSON.stringify(hub));
  await page.evaluate(() => document.querySelector('#hubBody [data-opskill="md1"]').click());
  eq(await page.evaluate(() => [IV.Op.owned('md1'), IV.Op.points()]), [true, 0]);
  noErrors();
});

test('MIA: dying locks the skills; the dog tags bring them back, or the ransom does', async () => {
  await fresh();
  await page.evaluate(() => { const { Op, World } = IV; delete World.s.op; Op.st().earned = 4; Op.learn('md1'); Op.learn('gh1'); Op.learn('gh2'); });
  await raid({});
  const d = await page.evaluate(() => {
    game.raid.cash = 500; game.player.pos.set(10, 0, 5);
    game.player.damage(999, game.player.pos, true);
    const { Op } = IV, o = { skills: Object.keys(Op.st().skills).length, mia: Object.keys(Op.st().mia.skills).length, pts: Op.points(), cashLost: Op.st().cash === 0 };
    o.report = /MIA/.test(game.raid.deathReport + IV.Debrief.html(game, 'death')); o.ransom = Op.ransom();
    return o;
  });
  assert(d.skills === 0 && d.mia === 3 && d.pts === 1 && d.cashLost && d.report && d.ransom === 1050, 'death: ' + JSON.stringify(d));
  await page.evaluate(() => game.raid.afterDeath());
  // next raid: the tags are where you fell
  await raid({});
  const t = await page.evaluate(() => {
    const r = game.raid, c = r.crates.find(c => c.opTags);
    const o = { tags: !!c && c.marked, hp: game.player.maxHealth };
    game.player.pos.set(c.pos.x + 0.6, 0, c.pos.z); r.update(0.016); r.interact(game.interactTarget);
    o.carried = !!r.bag.optags;
    return o;
  });
  assert(t.tags && t.hp === 100 && t.carried, 'tags in town: ' + JSON.stringify(t));
  eq(await extract(), 'hub');
  const back = await page.evaluate(() => ({ skills: Object.keys(IV.Op.st().skills).sort(), mia: IV.Op.st().mia, stash: !!IV.World.s.stash.optags, ach: !!IV.Meta.d.ach.tags }));
  eq(back, { skills: ['gh1', 'gh2', 'md1'], mia: null, stash: false, ach: true });
  // ransom
  await raid({});
  await page.evaluate(() => { game.player.damage(999, game.player.pos, true); game.raid.afterDeath(); });
  const rs = await page.evaluate(() => { const { Op } = IV; const price = Op.ransom(); const cant = Op.payRansom(); Op.st().cash = price + 10; game.toHub(); const btn = document.querySelector('[data-opransom]'); btn.click(); return { price, cant, cash: Op.st().cash, skills: Object.keys(Op.st().skills).length, mia: Op.st().mia }; });
  assert(!rs.cant && rs.cash === 10 && rs.skills === 3 && rs.mia === null, 'ransom: ' + JSON.stringify(rs));
  noErrors();
});

test('buy station and self-revive: cash buys gear; a killing blow puts you down, and you get back up', async () => {
  await fresh();
  await page.evaluate(() => { const { Op, World } = IV; delete World.s.op; Op.st().earned = 3; Op.learn('md1'); Op.learn('md2'); Op.learn('md3'); });
  await raid({ god: false });
  const r = await page.evaluate(() => {
    const raid = game.raid, P = game.player, { Op } = IV, o = {};
    const st = raid.opThings.filter(x => x.kind === 'station');
    o.stations = st.length; o.revives = raid.revives; o.maxArmor = P.maxArmor;
    P.pos.set(st[0].pos.x + 1, 0, st[0].pos.z); const tg = Op.target(raid); o.prompt = tg && tg.kind;
    raid.cash = 3000; raid.interact(tg); o.open = game.state === 'inventory' && /BUY STATION/.test(document.getElementById('inventory').textContent);
    document.querySelector('[data-opshop="plate"]').click(); document.querySelector('[data-opshop="uav"]').click();
    o.full = document.querySelector('[data-opshop="revive"]').disabled;
    o.plate = raid.bag.plate === 1; o.uav = game.uavT > 0; o.cash = raid.cash;
    IV.Screens.closePlayScreens();
    game.usePlate(); o.armor = P.armor;
    P.armor = 0; P.damage(999, P.pos); o.down = !!P.downed && !P.dead && raid.revives === 0;
    for (let t = 0; t < 5; t += 0.1) { game.update(0.1); game.input.endFrame(); }
    o.up = !P.downed && !P.dead && P.health >= 40;
    raid.revives = 1; P.invulnT = 0; P.damage(999, P.pos); P.invulnT = 0; P.damage(500, P.pos); o.finished = P.dead;
    return o;
  });
  assert(r.stations === 2 && r.revives === 1 && r.maxArmor === 150 && r.prompt === 'opshop' && r.open, 'station: ' + JSON.stringify(r));
  assert(r.plate && r.uav && r.full && r.cash === 1900 && r.armor === 90, 'buying: ' + JSON.stringify(r));
  assert(r.down && r.up && r.finished, 'self-revive: ' + JSON.stringify(r));
  noErrors();
});

test('contracts and the drone: phones hand out jobs that pay, Most Wanted brings hunters, the drone reveals', async () => {
  await fresh();
  await page.evaluate(() => { const { Op, World } = IV; delete World.s.op; Op.st().earned = 4; for (const k of ['fo1', 'fo2', 'fo3', 'fo4']) Op.learn(k); });
  await raid({ god: true });
  const r = await page.evaluate(() => {
    const raid = game.raid, P = game.player, { Op, Foes, V3 } = IV, o = {};
    const phones = raid.opThings.filter(x => x.kind === 'phone'); o.phones = phones.length;
    o.exfil = IV.Upg.extractTime(); o.cd = Op.fieldCd();
    // hunt
    raid.opDone = { intel: 1, cache: 1, wanted: 1 };
    P.pos.set(phones[0].pos.x + 1, 0, phones[0].pos.z); const tg = Op.target(raid); o.prompt = tg && tg.kind;
    raid.interact(tg); const c = raid.contract; o.kind = c && c.kind; o.marked = c.targets.every(e => e.marked);
    for (const e of c.targets) { e.takeDamage(9999, false, new V3(1, 0, 0), 'bullet'); game.onKill(e, false, 'TEST'); }
    const cash0 = raid.cash; game.update(0.05); game.input.endFrame(); o.paid = raid.cash - cash0; o.done = !raid.contract;
    // most wanted
    raid.opDone = { intel: 1, cache: 1, hunt: 1 };
    P.pos.set(phones[1].pos.x + 1, 0, phones[1].pos.z); raid.interact(Op.target(raid));
    const n0 = game.enemies.length; for (let t = 0; t < 4; t += 0.1) { game.update(0.1); game.input.endFrame(); }
    o.wanted = raid.contract && raid.contract.kind === 'wanted'; o.hunters = game.enemies.filter(e => !e.dead && e.state === 'combat').length; o.n0 = n0;
    raid.contract.left = 0.05; game.update(0.1); game.input.endFrame(); o.survived = !raid.contract && IV.Meta.get('mostWanted') >= 1;
    // drone
    const e = Foes.spawn(game, P.pos.x + 10, P.pos.z, 3, 0, null); e.revealT = 0;
    game.input.pressed.add('KeyN'); game.update(0.016); game.input.endFrame(); o.revealed = e.revealT > 5; o.recharge = raid.fieldT > 40;
    return o;
  });
  assert(r.phones === 2 && r.prompt === 'opphone' && r.kind === 'hunt' && r.marked && r.paid === 1200 && r.done, 'hunt: ' + JSON.stringify(r));
  assert(r.wanted && r.hunters >= 2 && r.survived, 'most wanted: ' + JSON.stringify(r));
  assert(r.revealed && r.recharge && r.cd === 50 && Math.abs(r.exfil - 15 * 0.65) < 1e-6, 'drone: ' + JSON.stringify(r));
  noErrors();
});

test('broker and streak: sell stash for cash, pack gear for the next raid, extractions in a row pay more', async () => {
  await fresh();
  const r = await page.evaluate(() => {
    const { Op, World } = IV, o = {};
    delete World.s.op; World.s.stash = { watch: 2, scrap: 1 };
    o.sell = Op.sell('watch') && Op.st().cash === 350 && World.s.stash.watch === 1;
    Op.st().cash = 2000; o.order = Op.orderKit('revive') && Op.orderKit('plate'); o.twice = Op.orderKit('revive'); o.cash = Op.st().cash;
    Op.st().streak = 3; o.mult = Op.cashMult();
    game.toHub(); o.broker = /BROKER/.test(document.getElementById('hubBody').textContent);
    document.querySelector('[data-opsell="scrap"]').click(); o.clicked = !World.s.stash.scrap && Op.st().cash === 120;
    return o;
  });
  assert(r.sell && r.order && !r.twice && r.cash === 50 && Math.abs(r.mult - 1.3) < 1e-9 && r.broker && r.clicked, 'broker: ' + JSON.stringify(r));
  await raid({});
  const k = await page.evaluate(() => ({ revives: game.raid.revives, plate: game.raid.bag.plate, kit: IV.Op.st().kit }));
  eq(k, { revives: 1, plate: 1, kit: null });
  eq(await extract(), 'hub');
  eq(await page.evaluate(() => IV.Op.st().streak), 4);
  noErrors();
});

const failed = await run('operator');
await browser.close(); plain.server.close();
process.exit(failed ? 1 : 0);
