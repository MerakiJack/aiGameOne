// Boots the real game in headless Chromium and plays both modes for a while.
import { serve, launch, openGame, step, test, assert, run } from './harness.mjs';

const { server, url } = await serve();
const browser = await launch();

test('boots to the menu without errors', async () => {
  const page = await openGame(browser, url, '', { render: true });
  await page.waitForTimeout(1500);      // let it draw some frames
  const st = await page.evaluate(() => ({ state: game.state, cols: game.level.colliders.length, gl: !!game.renderer.getContext(), calls: game.renderer.info.render.calls }));
  assert(st.calls > 5, 'frames are being drawn: ' + st.calls);
  assert(st.state === 'menu' && st.cols > 50 && st.gl, 'menu state with a built level: ' + JSON.stringify(st));
  assert(!page.errors.length, page.errors.join('\n'));
  await page.context().close();
});

test('survival: waves spawn, enemies die, no errors over 60 s', async () => {
  const page = await openGame(browser, url, 'seed=1234');
  await page.evaluate(() => { game.cheats.god = true; game.newMap(); game.start('survival'); });
  await step(page, 20);
  const mid = await page.evaluate(() => ({ wave: game.wave, n: game.enemies.length }));
  assert(mid.wave >= 1 && mid.n > 0, 'wave started with enemies: ' + JSON.stringify(mid));
  await page.evaluate(() => { for (const e of game.enemies) { if (!e.dead && e.takeDamage(999, true, new THREE.Vector3(1, 0, 0), 'bullet')) game.onKill(e, true, 'TEST'); } });
  await step(page, 40);
  const end = await page.evaluate(() => ({ kills: game.stats.kills, state: game.state }));
  assert(end.kills > 0 && end.state === 'playing', 'kills counted: ' + JSON.stringify(end));
  assert(!page.errors.length, page.errors.join('\n'));
  await page.context().close();
});

test('extraction: raid starts, loot, extract returns to the safehouse', async () => {
  const page = await openGame(browser, url, 'seed=77');
  const r = await page.evaluate(() => {
    const { World } = IV;
    World.s.tutorialDone = true; game.cheats.god = true;
    game.mapOpts = { biome: 'town' }; game.newMap(); game.start('raid');
    return { crates: game.raid.crates.length, zones: game.raid.zones.length, surv: game.survivors.length };
  });
  assert(r.crates >= 10 && r.zones === 2 && r.surv >= 3, 'raid populated: ' + JSON.stringify(r));
  await step(page, 15);
  const out = await page.evaluate(() => {
    const c = game.raid.crates.find(c => !c.owner && !c.opened);
    game.player.pos.set(c.pos.x + 0.8, 0, c.pos.z);
    game.raid.update(0.016); game.raid.interact(game.interactTarget);
    const bag = IV.bagCount(game.raid.bag);
    const z = game.raid.zones[0];
    game.player.pos.set(z.pos.x, 0, z.pos.z);
    game.raid.update(0.016); game.raid.interact(game.interactTarget);
    return { bag, exfil: !!game.raid.exfilZone };
  });
  assert(out.bag > 0 && out.exfil, 'looted and called exfil: ' + JSON.stringify(out));
  await page.evaluate(() => { for (let t = 0; t < 20 && game.state === 'playing'; t += 0.05) { const z = game.raid.exfilZone; if (z) game.player.pos.set(z.pos.x, 0, z.pos.z); game.update(0.05); game.input.endFrame(); } });
  const end = await page.evaluate(() => ({ state: game.state, extracted: IV.World.s.extracted }));
  assert(end.state === 'hub' && end.extracted === 1, 'extracted to hub: ' + JSON.stringify(end));
  assert(!page.errors.length, page.errors.join('\n'));
  await page.context().close();
});

const failed = await run('smoke');
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
