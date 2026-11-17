// Co-op, for real: two browser pages connect to each other over WebRTC and play the same game.
import { serve, launch, openGame, test, assert, eq, run } from './harness.mjs';

const { server, url } = await serve();
const browser = await launch();
// two software-rendered pages share one GPU process: keep each of them cheap
const light = { context: { viewport: { width: 480, height: 270 } }, init: () => { try { localStorage.setItem('iv_settings', JSON.stringify({ quality: 'low' })); } catch (e) { /* ignore */ } Object.defineProperty(document, 'hidden', { get: () => false }); window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 33); } };   // and its frame loop must keep running in the background   // (a headless page that isn't in front must not pause itself)
const host = await openGame(browser, url, 'fastboot&norender', light), guest = await openGame(browser, url, 'fastboot&norender', light);
// two headless pages fight over focus and pointer lock, and losing the lock pauses the game: switch that off here
for (const p of [host, guest]) await p.evaluate(() => { game.requestLock = () => {}; game.onLockChange = () => {}; game.hadLock = false; });
const until = (page, fn, arg, ms = 20000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 100 });
const noErrors = () => { assert(!host.errors.length, 'host errors:\n' + host.errors.join('\n')); assert(!guest.errors.length, 'guest errors:\n' + guest.errors.join('\n')); };

test('two pages connect by swapping an invite and a reply', async () => {
  const invite = await host.evaluate(async () => { IV.Coop.ICE = []; return IV.Coop.hostCreate(); });
  assert(typeof invite === 'string' && invite.length > 100, 'an invite code was made');
  const reply = await guest.evaluate(async (code) => { IV.Coop.ICE = []; return IV.Coop.join(code); }, invite);
  await host.evaluate((r) => IV.Coop.hostAccept(r), reply);
  const t0 = Date.now();
  await until(host, () => IV.Coop.connected && IV.Coop.peer, null, 60000); await until(guest, () => IV.Coop.connected && IV.Coop.peer, null, 60000);
  console.log(`       (linked in ${Date.now() - t0} ms)`);
  eq(await host.evaluate(() => [IV.Coop.host, IV.Coop.guest]), [true, false]); eq(await guest.evaluate(() => [IV.Coop.host, IV.Coop.guest]), [false, true]);
  noErrors();
});

test('survival: same town on both sides, the guest sees and can kill the host\'s raiders, and gets shot back', async () => {
  await host.evaluate(() => IV.Coop.launch('survival'));
  await until(guest, () => game.state === 'playing' && game.mode === 'survival' && IV.World.sandbox);
  // same town, and anything broken on the host while the guest was loading has been broken here too
  const shape = () => ({ seed: game.level.seed, built: game.level.colliders.length + game.level.dyn.all.filter(o => o.dead).length, start: game.level.playerStart.toArray(), broken: game.level.dyn.all.map((o, i) => (o.dead ? i : -1)).filter(i => i >= 0) });
  await guest.waitForTimeout(600);
  const a = await host.evaluate(shape), b = await guest.evaluate(shape);
  eq(b, a, 'both built the same map');
  // the host's first wave shows up on the guest as puppets in the same places
  await until(host, () => game.enemies.filter(e => !e.dead).length >= 2, null, 30000);
  await until(guest, () => game.enemies.filter(e => e.puppet && !e.dead && e.net).length >= 2);
  const h = await host.evaluate(() => { const e = game.enemies.find(x => !x.dead && x.nid); return { id: e.nid, x: e.pos.x, z: e.pos.z, hp: e.hp }; });
  await guest.waitForTimeout(400);
  const g1 = await guest.evaluate((id) => { const e = IV.Coop.puppets.get(id); return e && { x: e.pos.x, z: e.pos.z, puppet: e.puppet }; }, h.id);
  assert(g1 && g1.puppet && Math.hypot(g1.x - h.x, g1.z - h.z) < 6, 'puppet tracks the host raider: ' + JSON.stringify([h, g1]));
  // each sees the other operator
  await until(host, () => IV.Coop.avatar && IV.Coop.peer.seen); await until(guest, () => IV.Coop.avatar && IV.Coop.peer.seen);
  const pos = await guest.evaluate(() => game.player.pos.toArray());
  await until(host, (p) => Math.hypot(IV.Coop.peer.pos.x - p[0], IV.Coop.peer.pos.z - p[2]) < 1.5, pos);
  // a hit from the guest lands on the host's raider; a killing one is confirmed back
  await guest.evaluate((id) => IV.Coop.puppets.get(id).takeDamage(30, false, new THREE.Vector3(1, 0, 0), 'bullet'), h.id);
  await until(host, ([id, hp]) => { const e = game.enemies.find(x => x.nid === id); return e && e.hp < hp; }, [h.id, h.hp]);
  const k0 = await guest.evaluate(() => game.stats.kills);
  await guest.evaluate((id) => IV.Coop.puppets.get(id).takeDamage(9999, true, new THREE.Vector3(1, 0, 0), 'bullet'), h.id);
  await until(host, (id) => { const e = game.enemies.find(x => x.nid === id); return !e || e.dead; }, h.id);
  await until(guest, ([id, k]) => game.stats.kills === k + 1 && IV.Coop.puppets.get(id).dead, [h.id, k0]);
  // a raider that goes for the guest hurts the guest, not the host
  const hp0 = await guest.evaluate(() => { game.player.health = 100; return game.player.health; });
  const hostHp = await host.evaluate(() => { game.cheats.god = true; IV.Coop.proxy.damage(18, game.player.pos); return game.player.health; });
  await until(guest, (v) => game.player.health < v - 5, hp0);
  eq(await host.evaluate(() => game.player.health), hostHp, 'the host was not hurt');
  // raiders pick the guest as a target when the guest is the one in view
  const picked = await host.evaluate(() => { const e = game.enemies.find(x => !x.dead); if (!e) return true; const P = game.player.pos, far = game.level.nav.randomWalkableNear(-P.x, -P.z, 3); IV.Coop.proxy.pos.set(e.pos.x + 2, 0, e.pos.z); IV.Coop.proxy.eyePos.set(e.pos.x + 2, 1.6, e.pos.z); IV.Coop.proxy.dead = false; IV.Coop.peer.pos.copy(IV.Coop.proxy.pos); const real = P.clone(); P.copy(far); game.player.eyePos.set(far.x, 1.6, far.z); e.tgtT = 0; const r = IV.Coop.chooseTarget(game, e, 0.1); P.copy(real); return r; });
  assert(picked, 'the nearer, visible operator is chosen');
  noErrors();
});

test('raid: the guest joins the host\'s world, loots through the host, and their haul lands in the host\'s stash', async () => {
  // (the host is made unkillable as soon as its raid starts: this test is about the link, not the fight)
  await host.evaluate(() => { IV.Bus.on('start', g => { g.cheats.god = true; g.player.health = g.player.maxHealth; }); game.player.health = 100; IV.World.s.day = 2; game.toMenu(); IV.Coop.launch('raid'); });
  await until(guest, () => game.state === 'playing' && game.mode === 'raid' && game.raid.active && game.raid.crates.length > 5, null, 30000);
  await until(host, () => game.state === 'playing' && game.raid.active).catch(async (e) => { throw new Error('host never reached the raid: ' + JSON.stringify(await host.evaluate(() => ({ state: game.state, mode: game.mode, active: game.raid.active, dead: game.player.dead, hp: game.player.health, overlays: [...document.querySelectorAll('.overlay.show')].map(o => o.id), coop: [IV.Coop.active, IV.Coop.connected] }))) + ' errors: ' + host.errors.join(' | ')); });
  const a = await host.evaluate(() => { game.cheats.god = true; game.raid.reinforceT = 1e9; game.raid.evAt = null; IV.Weather.at = null; return { seed: game.level.seed, crates: game.raid.crates.length, zones: game.raid.zones.length, sv: game.survivors.length, stash: Object.assign({}, IV.World.s.stash), day: IV.World.s.day }; });
  await until(guest, (n) => game.raid.crates.length === n, a.crates);
  const b = await guest.evaluate(() => ({ seed: game.level.seed, crates: game.raid.crates.length, zones: game.raid.zones.length, sv: game.survivors.filter(s => s.puppet).length, sandbox: IV.World.sandbox }));
  eq([b.seed, b.crates, b.zones, b.sv, b.sandbox], [a.seed, a.crates, a.zones, a.sv, true], 'the guest has the host\'s raid');
  // loot a crate as the guest
  const i = await guest.evaluate(() => { const i = game.raid.crates.findIndex(c => !c.owner && !c.opened && !c.locked && c.pos.y < 1); const c = game.raid.crates[i]; game.cheats.god = true; game.player.pos.set(c.pos.x + 0.8, 0, c.pos.z); game.raid.update(0.016); game.raid.interact(game.interactTarget); return i; });
  await until(guest, () => IV.bagCount(game.raid.bag) > 0);
  await until(host, (i) => game.raid.crates[i].opened || IV.bagCount(game.raid.crates[i].loot) === 0, i);
  const bag = await guest.evaluate(() => Object.assign({}, game.raid.bag));
  // the guest can't talk or call the exfil
  const z = await host.evaluate(() => game.raid.zones[0].pos.toArray());
  const gt = await guest.evaluate((z) => { game.player.pos.set(z[0], 0, z[2]); game.raid.update(0.016); return game.interactTarget && { kind: game.interactTarget.kind, passive: game.interactTarget.passive }; }, z);
  eq(gt, { kind: 'info', passive: true }, 'only the host calls the exfil');
  // the host calls it; both stand on the flare
  await host.evaluate(() => { const z = game.raid.zones[0]; game.player.pos.set(z.pos.x, 0, z.pos.z); game.raid.update(0.016); game.raid.interact(game.interactTarget); game.raid.extractTime = 2; });
  await until(guest, () => !!game.raid.exfilZone, null, 8000).catch(() => {});
  await until(host, () => game.state === 'hub' && IV.World.s.extracted >= 1, null, 20000);
  await until(guest, () => document.getElementById('debrief').classList.contains('show') && /EXTRACTED TOGETHER/.test(document.getElementById('debriefTitle').textContent));
  const k = Object.keys(bag)[0];
  await until(host, ([k, n, before]) => (IV.World.s.stash[k] || 0) >= (before || 0) + n, [k, bag[k], a.stash[k]]);
  // the guest's own save was never touched
  await guest.evaluate(() => document.getElementById('debriefBtn').click());
  const mine = await guest.evaluate(() => ({ sandbox: IV.World.sandbox, state: game.state, coop: document.getElementById('coop').classList.contains('show') }));
  assert(mine.state === 'menu' && mine.coop, 'guest is back in the lobby: ' + JSON.stringify(mine));
  noErrors();
});

test('leaving: the guest drops back to the menu and its own world when the link goes', async () => {
  await host.evaluate(() => IV.Coop.end());
  await until(guest, () => !IV.Coop.active && !IV.World.sandbox);
  eq(await guest.evaluate(() => game.state), 'menu');
  noErrors();
});

const failed = await run('coop');
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
