// Capture a trailer, and the landing page's screenshots, from the real game.
//
//   node tools/trailer.mjs                  → dist/trailer.mp4   (needs ffmpeg on the PATH)
//   node tools/trailer.mjs --shots          → landing/shots/*.jpg, one per scene
//   options: --fps 30  --size 1280x720  --quality high  --out dist/trailer.mp4  --online (load web fonts)
//
// The game's clock is stepped by hand and every frame is screenshotted, so the result is
// smooth however slowly the machine renders. With a GPU the full trailer takes a few minutes;
// on a software renderer (a CI box) allow several seconds per frame, or try it small first:
//   node tools/trailer.mjs --fps 10 --size 640x360
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { serve, launch, openGame, ROOT } from '../tests/harness.mjs';

const arg = (name, dflt) => { const i = process.argv.indexOf('--' + name); return i < 0 ? dflt : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const fps = +arg('fps', 30), [W, H] = String(arg('size', '1280x720')).split('x').map(Number), shots = !!arg('shots', false);
const out = path.resolve(ROOT, arg('out', 'dist/trailer.mp4')), quality = arg('quality', 'high');

// ---- the director: runs inside the page -------------------------------------------------------
function director(quality) {
  const { World, Town, Foes, Weather, Destruct, Settings, V3, TAU } = IV, g = game;
  const cap = document.createElement('div');
  cap.style.cssText = 'position:fixed;left:0;right:0;bottom:9%;text-align:center;z-index:99;font:700 44px Rajdhani,"Segoe UI",sans-serif;letter-spacing:10px;color:#fff;text-shadow:0 2px 18px #000,0 0 3px #000;pointer-events:none;transition:opacity .4s';
  document.body.appendChild(cap);
  Settings.set('quality', quality); g.applyQuality();
  g.requestLock = () => {}; g.onLockChange = () => {}; g.hadLock = false;   // a headless page has no pointer lock to lose, and losing it pauses the game
  let tick = null, t = 0;
  const P = () => g.player;
  const quiet = () => { for (const e of g.enemies) e.dispose(); g.enemies = []; if (g.raid) { g.raid.reinforceT = 1e9; g.raid.evAt = null; } Weather.at = null; };
  const raid = (biome, seed, night) => {
    World.s.tutorialDone = true; World.s.day = 6; World.s.extracted = 6; g.cheats.god = true;
    g.mapOpts = { biome, power: Object.assign({}, Town.st()) }; g.nightRaid = !!night; g.forceSeed = seed; g.newMap(); g.forceSeed = null;
    g.start('raid'); quiet();
    g.cheats.god = false; g.player.damage = () => {};        // unkillable, without the GOD MODE tag on screen
    g.hud.el.banner.style.display = 'none';                   // the day banner would cover the first seconds of every scene
  };
  // face down the longest open sightline from where the player stands
  const openYaw = () => {
    let best = 0, bd = 0; const o = new V3(P().pos.x, 1.5, P().pos.z);
    for (let i = 0; i < 32; i++) { const a = i / 32 * TAU, h = g.raycastWorld(o, new V3(-Math.sin(a), 0, -Math.cos(a)), 90), d = h ? h.t : 90; if (d > bd) { bd = d; best = a; } }
    P().yaw = best; P().pitch = 0; return { yaw: best, dist: bd };
  };
  const ahead = (d, side = 0) => { const y = P().yaw; return new V3(P().pos.x - Math.sin(y) * d + Math.cos(y) * side, 0, P().pos.z - Math.cos(y) * d - Math.sin(y) * side); };
  const aim = (pos, h = 1.3, k = 0.12) => {
    const p = P(), dx = pos.x - p.pos.x, dz = pos.z - p.pos.z, want = Math.atan2(-dx, -dz);
    let d = want - p.yaw; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; p.yaw += d * k;
    p.pitch += (Math.atan2((pos.y || 0) + h - (p.pos.y + 1.6), Math.hypot(dx, dz)) - p.pitch) * k;
  };
  const target = () => g.enemies.filter(e => !e.dead).sort((a, b) => a.pos.distanceTo(P().pos) - b.pos.distanceTo(P().pos))[0];
  const keys = (...k) => { g.input.keys.clear(); for (const c of k) g.input.keys.add(c); };
  const fight = (walk) => () => { const e = target(); if (e) aim(e.pos); keys(...(walk && t < walk ? ['KeyW'] : [])); g.input.mouse[0] = !!e && t > 0.5 && (t * 2.2 % 1) < 0.7; if (g.arsenal.cur && g.arsenal.cur.mag === 0) g.input.pressed.add('KeyR'); };
  const scenes = {
    title: { s: 3.2, clean: true, text: 'IRON VANGUARD', go() { g.toMenu(); } },
    street: { s: 5, text: 'RAID A CITY THAT REMEMBERS YOU', go() {
      raid('town', 4242); const o = openYaw(), d = Math.min(o.dist * 0.75, 34);
      for (const [dd, side, arch] of [[d, -2, null], [d * 0.8, 2.5, null], [d * 0.9, 0.5, 'rusher']]) { const q = ahead(dd, side), e = Foes.spawn(g, q.x, q.z, 3, 0, arch); e.state = 'combat'; }
      tick = fight(1.6);
    } },
    people: { s: 3.4, text: 'EIGHT SURVIVORS. THEY TALK. THEY REMEMBER.', go() {
      raid('town', 4242); const m = g.raid.survivorById('marlow'), y = m.yaw || 0;
      P().pos.set(m.pos.x - Math.sin(y) * 3.2, 0, m.pos.z - Math.cos(y) * 3.2);
      if (!g.sightClear(new V3(P().pos.x, 1.6, P().pos.z), new V3(m.pos.x, 1.6, m.pos.z))) P().pos.set(m.pos.x + 2.6, 0, m.pos.z + 1.2);
      aim(m.pos, 1.45, 1); g.hud.subtitle('', '', 0);
      let open = false; tick = () => { aim(m.pos, 1.45, 0.3); keys(); g.input.mouse[0] = false; if (!open && t > 0.5) { open = true; g.dialogue.open(m); } };
    } },
    storm: { s: 4.2, text: 'SANDSTORMS ROLL IN', go() {
      raid('refinery', 77); openYaw(); if (g.level.flare) aim(g.level.flare, 3.5, 1); Weather.force(g);
      tick = () => { keys('KeyW'); g.input.mouse[0] = false; if (Weather.state === 'warning' && Weather.t > 0.4) Weather.t = 0.4; };
    } },
    boss: { s: 4.6, text: 'HUNT THE WARLORDS', go() {
      raid('harbour', 1234, true); const o = openYaw(), q = ahead(Math.min(o.dist * 0.7, 20));
      Foes.spawnBoss(g, 'moroz', q, 3, false); for (const e of g.enemies) e.state = 'combat';
      tick = fight(0);
    } },
    burn: { s: 3.6, shot: 0.37, text: 'EVERYTHING BURNS', go() {
      raid('refinery', 77); const b0 = g.level.dyn.barrels.find(b => !b.dead); b0.pos = new V3(b0.x, 0, b0.z);
      // stand back from a cluster of fuel drums, with raiders among them
      let best = null; for (let i = 0; i < 24; i++) { const a = i / 24 * TAU, p = new V3(b0.pos.x + Math.sin(a) * 13, 0, b0.pos.z + Math.cos(a) * 13); if (!g.level.nav.walkableAt(p.x, p.z)) continue; if (g.sightClear(new V3(p.x, 1.6, p.z), new V3(b0.pos.x, 1.3, b0.pos.z))) { best = p; break; } }
      if (best) P().pos.copy(best);
      for (let i = 0; i < 3; i++) { const q = g.level.nav.randomWalkableNear(b0.pos.x, b0.pos.z, 3.5), e = Foes.spawn(g, q.x, q.z, 3, 0, null); e.state = 'combat'; }
      aim(b0.pos, 0.6, 1); let lit = false;
      tick = () => { aim(b0.pos, 0.6, 0.2); keys(); g.input.mouse[0] = t > 0.7 && t < 1.2; if (t > 1.2 && !lit) { lit = true; if (!b0.dead) Destruct.destroy(b0, true); } };
    } },
    end: { s: 2.6, clean: true, text: 'PLAY FREE IN YOUR BROWSER', go() { g.toMenu(); } },
  };
  window.Director = {
    names: Object.keys(scenes), seconds: (n) => scenes[n].s, shotAt: (n) => scenes[n].shot || 0.62,
    begin(name, caption) {
      const sc = scenes[name]; tick = null; t = 0; g.input.keys.clear(); g.input.mouse.fill(false);
      if (g.dialogue.sv) g.dialogue.close();
      sc.go(); document.body.classList.toggle('clean', !!sc.clean);
      cap.textContent = caption ? sc.text : ''; cap.style.fontSize = sc.clean ? '72px' : '40px'; cap.style.bottom = sc.clean ? '44%' : '9%';
    },
    frame(dt, draw = true) { g.noRender = !draw; t += dt; if (tick && g.state === 'playing') tick(); window.__step(dt * 1000); },
  };
}

// ---- capture ----------------------------------------------------------------------------------
const server = await serve(), browser = await launch();
const page = await openGame(browser, server.url, 'seed=4242', {
  render: true, online: !!arg('online', false), context: { viewport: { width: W, height: H } },
  // the game draws when we say so
  init: () => { let next = null, now = 1000; window.requestAnimationFrame = (fn) => { next = fn; return 1; }; window.__step = (ms) => { now += ms; const fn = next; next = null; if (fn) fn(now); }; },
});
page.on('pageerror', e => console.error('page error:', e.message));
await page.evaluate(director, quality);
const names = await page.evaluate(() => window.Director.names), dt = 1 / fps;
const started = Date.now();
if (shots) {
  const dir = path.join(ROOT, 'landing/shots'); fs.mkdirSync(dir, { recursive: true });
  for (const n of names.filter(n => n !== 'end')) {
    await page.evaluate((n) => window.Director.begin(n, false), n);
    const frames = Math.round(await page.evaluate((n) => window.Director.seconds(n) * window.Director.shotAt(n), n) * fps);
    // play up to the moment without drawing, then draw a few frames (shadows and exposure settle) and keep the last
    await page.evaluate(([dt, frames]) => { for (let i = 0; i < frames; i++) window.Director.frame(dt, false); }, [dt, frames]);
    for (let i = 0; i < 3; i++) await page.evaluate((dt) => window.Director.frame(dt), dt);
    await page.screenshot({ path: path.join(dir, n + '.jpg'), type: 'jpeg', quality: 86, timeout: 180000 });
    console.log('shot', n);
  }
} else {
  const dir = path.join(path.dirname(out), 'trailer-frames'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  let k = 0;
  for (const n of names) {
    await page.evaluate((n) => window.Director.begin(n, true), n);
    const frames = Math.round(await page.evaluate((n) => window.Director.seconds(n), n) * fps);
    for (let i = 0; i < frames; i++) {
      await page.evaluate((dt) => window.Director.frame(dt), dt);
      await page.screenshot({ path: path.join(dir, String(k++).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 92, timeout: 180000 });
    }
    console.log(`scene ${n}: ${frames} frames (${((Date.now() - started) / 1000).toFixed(0)} s so far)`);
  }
  const ff = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(dir, '%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', out], { stdio: 'inherit' });
  if (ff.error || ff.status) console.log(`ffmpeg isn't available or failed. The ${k} frames are in ${dir}; join them with:\n  ffmpeg -framerate ${fps} -i ${dir}/%05d.jpg -c:v libx264 -pix_fmt yuv420p ${out}`);
  else { fs.rmSync(dir, { recursive: true, force: true }); console.log(`wrote ${out} (${k} frames, ${(k / fps).toFixed(1)} s, silent: add music in an editor)`); }
}
if (page.errors.length) console.error('page errors:\n' + page.errors.join('\n'));
await browser.close(); server.server.close();
