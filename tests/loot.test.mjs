// Looting: searching takes time, items turn up one by one, you choose what to take and can leave
// things from your bag to make room, and the raid keeps running while you do it.
import { serve, launch, openGame, test, assert, eq, run } from './harness.mjs';

const { server, url } = await serve();
const browser = await launch();
let page;
const fresh = async () => { if (page) await page.context().close(); page = await openGame(browser, url, 'seed=4242', { realLoot: true }); return page; };
const noErrors = () => assert(!page.errors.length, 'page errors:\n' + page.errors.join('\n'));
const raid = () => page.evaluate(() => {
  const { World, Town } = IV;
  World.s.tutorialDone = true; World.s.day = 5; World.s.extracted = 6;
  game.cheats.god = true;
  game.mapOpts = { biome: 'town', power: Object.assign({}, Town.st()) }; game.nightRaid = false;
  game.forceSeed = 4242; game.newMap(); game.forceSeed = null;
  game.start('raid');
  for (const e of game.enemies) e.dispose(); game.enemies = []; game.raid.reinforceT = 1e9; game.raid.evAt = null; IV.Weather.at = null; game.raid.flRogueT = [];
  return true;
});
// walk up to a plain crate with known contents and press USE
const openCrate = (loot, bag = {}) => page.evaluate(([loot, bag]) => {
  const r = game.raid, P = game.player;
  const c = r.crates.find(x => !x.owner && !x.opened && !x.locked && x.kind === 'crate' && x.pos.y < 1 && !x.isCache);
  c.loot = Object.assign({}, loot); c.found = null; c.nextK = null; c.searchT = 0; c.counted = false; c.touched = false;
  r.bag = Object.assign({}, bag);
  P.pos.set(c.pos.x + 0.8, 0, c.pos.z); r.update(0.016); r.interact(game.interactTarget);
  window.__c = c;
  return { looting: !!game.looting, shown: document.getElementById('lootScreen').classList.contains('show'), state: game.state };
}, [loot, bag]);
const tick = (s) => page.evaluate((s) => { for (let t = 0; t < s; t += 0.05) { game.update(0.05); game.input.endFrame(); } }, s);
const view = () => page.evaluate(() => {
  const c = window.__c, f = IV.Loot.found(c);
  return { found: Object.values(f).reduce((a, b) => a + b, 0), hidden: IV.Loot.hidden(c), bag: Object.assign({}, game.raid.bag), loot: Object.assign({}, c.loot), looting: !!game.looting, text: document.getElementById('lootBody').textContent };
});

test('searching: the screen opens, items turn up one at a time over time, and the raid keeps running', async () => {
  await fresh(); await raid();
  eq(await openCrate({ scrap: 2, watch: 1, medkit: 1 }), { looting: true, shown: true, state: 'playing' });
  const t0 = await page.evaluate(() => game.raid.time);
  const a = await view();
  await tick(1.1); const b = await view();
  await tick(5); const c = await view();
  const t1 = await page.evaluate(() => game.raid.time);
  assert(a.found === 0 && a.hidden === 4 && /Searching/.test(a.text), 'nothing yet: ' + JSON.stringify(a));
  assert(b.found >= 1 && b.found < 4, 'some found: ' + JSON.stringify(b));
  assert(c.found === 4 && c.hidden === 0 && /Gold Watch/.test(c.text), 'all found: ' + JSON.stringify(c));
  assert(t1 - t0 > 5, 'the raid clock ran while looting: ' + (t1 - t0));
  noErrors();
});

test('taking: one at a time, or everything found, most valuable first, until the bag is full', async () => {
  await page.evaluate(() => { IV.Loot.close(game); });
  await openCrate({ scrap: 2, watch: 1, medkit: 1 }, {});
  await tick(6);
  const lim = await page.evaluate(() => IV.bagLimit());
  const r = await page.evaluate((lim) => {
    const { Loot } = IV, o = {};
    o.one = Loot.take(game, 'scrap'); o.bag1 = Object.assign({}, game.raid.bag);
    game.raid.bag = { scrap: 1, food: lim - 3 };          // room for two more
    o.n = Loot.takeAll(game); o.bag2 = Object.assign({}, game.raid.bag); o.left = Object.assign({}, window.__c.loot);
    o.full = Loot.take(game, 'scrap');
    return o;
  }, lim);
  assert(r.one && r.bag1.scrap === 1, 'one: ' + JSON.stringify(r));
  assert(r.n === 2 && r.bag2.watch === 1 && r.bag2.medkit === 1 && r.left.scrap === 1 && !r.full, 'take all, best first: ' + JSON.stringify(r));
  noErrors();
});

test('making room: leave cheap things in the container and take the better loot, without dropping anything on the ground', async () => {
  await page.evaluate(() => { IV.Loot.close(game); });
  const lim = await page.evaluate(() => IV.bagLimit());
  await openCrate({ watch: 2 }, { scrap: lim });
  await tick(4);
  const r = await page.evaluate(() => {
    const { Loot } = IV, o = {}, piles = game.raid.crates.filter(c => c.dropped).length;
    o.blocked = !Loot.take(game, 'watch');
    document.querySelector('#lootBody [data-lput="scrap"]').click(); document.querySelector('#lootBody [data-lput="scrap"]').click();
    document.querySelector('#lootBody [data-ltakeall]').click();
    o.bag = Object.assign({}, game.raid.bag); o.crate = Object.assign({}, window.__c.loot);
    o.noPiles = game.raid.crates.filter(c => c.dropped).length === piles;
    return o;
  });
  assert(r.blocked && r.bag.watch === 2 && r.crate.scrap === 2 && !r.crate.watch && r.noPiles, 'swap: ' + JSON.stringify(r));
  noErrors();
});

test('coming back: searched stays searched, an emptied crate opens back up when you leave something in it, and it only pays once', async () => {
  await page.evaluate(() => { IV.Loot.close(game); });
  await openCrate({ scrap: 1, radio: 1 }, {});
  await tick(3);
  const r = await page.evaluate(() => {
    const { Loot, Meta } = IV, c = window.__c, o = {}, crates0 = Meta.get('crates'), cash0 = game.raid.cash || 0;
    Loot.takeAll(game); o.emptied = c.opened;
    Loot.put(game, 'scrap'); o.reopened = !c.opened;
    Loot.take(game, 'scrap'); Loot.put(game, 'scrap'); Loot.take(game, 'scrap');
    o.crateStat = Meta.get('crates') - crates0; o.paidOnce = (game.raid.cash || 0) - cash0 <= 80;
    Loot.put(game, 'radio'); Loot.close(game);
    game.raid.update(0.016); game.raid.interact(game.interactTarget);
    o.instant = Loot.hidden(c) === 0 && Loot.found(c).radio === 1;
    return o;
  });
  eq(r, { emptied: true, reopened: true, crateStat: 1, paidOnce: true, instant: true });
  noErrors();
});

test('while looting you stand still and hold fire; E closes it, so does walking away or going down', async () => {
  await page.evaluate(() => { IV.Loot.close(game); });
  await openCrate({ scrap: 3 }, {});
  const r = await page.evaluate(() => {
    const P = game.player, o = {}, p0 = P.pos.clone(), shots = game.stats.shots;
    game.input.keys.add('KeyW'); game.input.mouse[0] = true;
    for (let i = 0; i < 20; i++) { game.update(0.05); }
    game.input.keys.delete('KeyW'); game.input.mouse[0] = false; game.input.endFrame();
    o.still = P.pos.distanceTo(p0) < 0.05; o.held = game.stats.shots === shots;
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' })); dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' }));
    o.closedByE = !game.looting && !document.getElementById('lootScreen').classList.contains('show');
    game.input.endFrame();
    game.raid.update(0.016); game.raid.interact(game.interactTarget); o.reopen = !!game.looting;
    P.pos.x += 5; game.update(0.05); o.closedByDistance = !game.looting;
    return o;
  });
  eq(r, { still: true, held: true, closedByE: true, reopen: true, closedByDistance: true });
  noErrors();
});

test('your own dropped bag shows its contents at once; stealing counts when you take, not when you look', async () => {
  const r = await page.evaluate(() => {
    const { Loot, LootCrate } = IV, raid = game.raid, P = game.player, o = {};
    Loot.close(game);
    const d = new LootCrate(game, P.pos.x + 3, P.pos.z, { scrap: 2, watch: 1 }, { kind: 'bag', label: 'DROPPED PACK' }); d.dropped = true; raid.crates.push(d);
    P.pos.set(d.pos.x + 0.6, 0, d.pos.z); raid.update(0.016); raid.interact({ kind: 'loot', c: d, text: '' });
    o.dropInstant = Loot.hidden(d) === 0 && Loot.found(d).watch === 1;
    Loot.close(game);
    const owned = raid.crates.find(c => c.owner);
    if (!owned) return Object.assign(o, { noOwned: true });
    owned.loot = { food: 1 }; owned.found = { food: 1 };
    P.pos.set(owned.pos.x + 0.6, owned.pos.y, owned.pos.z);
    raid.interact({ kind: 'loot', c: owned, theft: true, text: '' });
    o.lookOnly = !raid.stole[owned.owner];
    Loot.take(game, 'food'); o.took = !!raid.stole[owned.owner];
    Loot.close(game);
    return o;
  });
  assert(r.dropInstant && (r.noOwned || (r.lookOnly && r.took)), 'own bag and theft: ' + JSON.stringify(r));
  noErrors();
});

const failed = await run('loot');
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
