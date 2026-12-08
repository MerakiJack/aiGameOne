// Feature tests: each one drives the real game in headless Chromium and checks that a system
// actually does what it says (not just that it loads).
import { serve, launch, openGame, test, assert, eq, run } from './harness.mjs';

const { server, url } = await serve();
const browser = await launch();
let page;
const fresh = async (q = 'seed=4242') => { if (page) await page.context().close(); page = await openGame(browser, url, q); return page; };
const noErrors = () => assert(!page.errors.length, 'page errors:\n' + page.errors.join('\n'));

// start a raid in a given district without the tutorial
const raid = (o = {}) => page.evaluate((o) => {
  const { World, Town } = IV;
  World.s.tutorialDone = true; World.s.day = o.day || 5; World.s.extracted = 6;
  game.cheats.god = o.god !== false;
  game.mapOpts = { biome: o.biome || 'town', power: Object.assign({}, Town.st()) }; game.nightRaid = !!o.night;
  game.forceSeed = o.seed === undefined ? 4242 : o.seed; game.newMap(); game.forceSeed = null;
  game.start('raid');
  if (o.quiet) { for (const e of game.enemies) e.dispose(); game.enemies = []; game.raid.reinforceT = 1e9; game.raid.evAt = null; IV.Weather.at = null; }
  return { biome: game.level.biome, tries: game.level.tries };
}, o);
const survival = () => page.evaluate(() => { game.cheats.god = true; game.newMap(4242); game.start('survival'); for (const e of game.enemies) e.dispose(); game.enemies = []; game.waveState = 'intermission'; game.intermission = 1e9; });

// each test can run on its own (ONLY=name): make sure there is a page in the mode it needs
const need = async (mode) => {
  if (!page) await fresh();
  const now = await page.evaluate(() => `${game.mode}:${game.state}:${game.player.dead}`);
  if (now !== `${mode}:playing:false`) { if (mode === 'raid') await raid({ quiet: true }); else await survival(); }
};

// ---------------------------------------------------------------- settings and input
test('settings: FOV, invert look, volumes and the colourblind palette apply at once', async () => {
  await fresh(); await survival();
  const r = await page.evaluate(() => {
    const { Settings } = IV, out = {};
    Settings.set('fov', 100); game.update(0.5); game.update(0.5); out.fov = Math.round(game.camera.fov);
    Settings.set('invertY', true); const p0 = game.player.pitch; game.input.mdy = 100; game.player.update(0.016, game.input); out.invertUp = game.player.pitch > p0; game.input.mdy = 0;
    Settings.set('invertY', false);
    Settings.set('colorblind', true); out.cb = document.documentElement.classList.contains('cb'); out.foe = game.hud.pal().foe;
    Settings.set('colorblind', false); out.foe2 = game.hud.pal().foe;
    Settings.set('subScale', 1.7); out.sub = getComputedStyle(document.documentElement).getPropertyValue('--subScale').trim();
    Settings.set('volMusic', 0.2); out.saved = JSON.parse(localStorage.getItem('iv_settings')).volMusic;
    return out;
  });
  assert(r.fov === 100, 'fov applied: ' + r.fov); assert(r.invertUp, 'inverted look moves pitch the other way');
  assert(r.cb && r.foe !== r.foe2, 'colourblind palette'); eq(r.sub, '1.7'); eq(r.saved, 0.2);
  noErrors();
});

test('settings: a rebound key drives its action and the old key stops', async () => {
  await need('survival');
  await survival();
  const r = await page.evaluate(() => {
    const { Settings } = IV, fire = (code) => { dispatchEvent(new KeyboardEvent('keydown', { code })); const had = game.input.pressed.has('KeyR'); dispatchEvent(new KeyboardEvent('keyup', { code })); game.input.endFrame(); return had; };
    const before = fire('KeyR');
    Settings.bind('reload', 'KeyT');
    const out = { before, newKey: fire('KeyT'), oldKey: fire('KeyR'), skipMoved: Settings.binds.skip, hint: Settings.hint('reload') };
    Settings.resetBinds(); out.reset = fire('KeyR');
    return out;
  });
  assert(r.before && r.newKey && !r.oldKey && r.reset, 'rebinding: ' + JSON.stringify(r));
  eq(r.skipMoved, 'KeyR', 'the action that had the key gets the old one'); eq(r.hint, 'T');
});

test('trackpad: a swipe switches one weapon, and fire and aim work from keys', async () => {
  await need('survival');
  const r = await page.evaluate(() => {
    const { Settings } = IV, inp = game.input, out = {};
    const wheel = (dy, o = {}) => { dispatchEvent(new WheelEvent('wheel', { deltaY: dy, ...o })); const w = inp.wheel; inp.endFrame(); return w; };
    const pause = () => { inp.wheelAt = inp.wheelStepAt = -1e9; }; // as if the fingers had been off the pad a while
    const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
    pause();
    // a swipe: forty small events in a row, then the same again after a pause
    let steps = 0; for (let i = 0; i < 40; i++) steps += wheel(12); out.swipe = steps;
    pause(); out.next = wheel(-3); out.pinch = wheel(40, { ctrlKey: true }); out.sideways = wheel(5, { deltaX: 60 });
    pause(); Settings.set('wheelSwitch', false); out.off = wheel(100); Settings.set('wheelSwitch', true);
    // keys standing in for the mouse buttons
    out.unbound = Settings.keyName(Settings.binds.ads);
    Settings.bind('fire', 'KeyK'); key('keydown', 'KeyK'); out.fireDown = inp.mouse[0] && inp.mousePressed[0]; key('keyup', 'KeyK'); out.fireUp = !inp.mouse[0];
    Settings.trackpadPreset(); out.preset = Settings.trackpadOn() && Settings.binds.ads === 'AltLeft' && !Settings.data.wheelSwitch;
    key('keydown', 'AltLeft'); key('keyup', 'AltLeft'); out.aimOn = inp.mouse[2];
    key('keydown', 'AltLeft'); key('keyup', 'AltLeft'); out.aimOff = !inp.mouse[2];
    Settings.resetBinds(); Settings.set('toggleAds', false); Settings.set('wheelSwitch', true);
    key('keydown', 'KeyK'); out.cleared = !inp.mouse[0]; key('keyup', 'KeyK'); inp.endFrame();
    return out;
  });
  eq(r.swipe, 1, 'one step per swipe'); eq(r.next, -1, 'a new gesture steps again'); eq(r.pinch, 0); eq(r.sideways, 0); eq(r.off, 0);
  eq(r.unbound, '—');
  assert(r.fireDown && r.fireUp && r.preset && r.aimOn && r.aimOff && r.cleared, 'key stand-ins: ' + JSON.stringify(r));
});

test('settings: opens from the pause menu and difficulty changes damage taken', async () => {
  await need('survival');
  const r = await page.evaluate(() => {
    const { Settings, SettingsUI } = IV, out = {};
    game.pause(); document.getElementById('pauseSettings').click(); out.open = SettingsUI.isOpen() && !document.getElementById('pause').classList.contains('show');
    document.querySelector('#settings [data-tab="controls"]').click(); out.binds = document.querySelectorAll('#settings [data-bind]').length;
    document.getElementById('settingsBack').click(); out.backToPause = document.getElementById('pause').classList.contains('show');
    game.resume(); game.cheats.god = false;
    const hit = (d) => { Settings.set('difficulty', d); game.player.health = 100; game.player.armor = 0; game.player.damage(20, game.player.pos); return 100 - game.player.health; };
    out.recruit = hit('recruit'); out.veteran = hit('veteran'); out.hardcore = hit('hardcore');
    Settings.set('difficulty', 'veteran'); game.cheats.god = true; game.player.health = 100;
    return out;
  });
  assert(r.open && r.backToPause && r.binds > 15, 'settings from pause: ' + JSON.stringify(r));
  assert(r.recruit < r.veteran && r.veteran < r.hardcore, 'difficulty scales damage: ' + JSON.stringify(r));
  noErrors();
});

// ---------------------------------------------------------------- weapons
test('weapons: every gun fires, ejects brass and reloads; the bolt has to be worked', async () => {
  await need('survival');
  await survival();
  const r = await page.evaluate(() => {
    const out = {}, A = game.arsenal, P = game.player;
    for (const k of IV.ALL_WEAPONS) {
      game.survPrimary = ['shotgun', 'pistol'].includes(k) ? 'rifle' : k; A.refit();
      A.cur = A.weapons.findIndex(w => w.key === k); for (const w of A.weapons) w.model.group.visible = false; A.w.model.group.visible = true;
      const w = A.w, mag0 = w.mag; A.fireCd = 0; A.boltT = 0; A.sprintT = 0;
      A.fire(P); const fired = mag0 - w.mag;
      for (let i = 0; i < 40; i++) A.update(0.02, game.input, P);
      const cases = A.cases.filter(c => c.live).length;
      w.mag = 0; A.reloading = false; A.startReload(); const started = A.reloading;
      for (let i = 0; i < 400 && A.reloading; i++) A.update(0.02, game.input, P);
      out[k] = { fired, cases, started, full: w.mag === w.def.mag, bolt: !!w.def.bolt, sound: w.def.sound };
    }
    game.survPrimary = 'sniper'; A.refit(); A.cur = 0; A.boltT = 0; A.fireCd = 0; A.fire(P); out.boltBlocks = A.boltT > 0.5;
    return out;
  });
  for (const k of ['rifle', 'smg', 'dmr', 'sniper', 'lmg', 'shotgun', 'pistol']) assert(r[k].fired === 1 && r[k].cases >= 1 && r[k].started && r[k].full, `${k}: ${JSON.stringify(r[k])}`);
  eq([r.smg.sound, r.dmr.sound, r.sniper.sound, r.lmg.sound], ['smg', 'dmr', 'sniper', 'lmg'], 'each gun has its own sound');
  assert(r.boltBlocks, 'bolt cycle after a shot'); noErrors();
});

test('weapons: a suppressor cuts how far raiders hear a shot', async () => {
  await need('survival');
  const r = await page.evaluate(() => {
    const { Enemy, weaponDef } = IV, P = game.player;
    game.survUpg = {}; game.survPrimary = 'rifle';
    const loud = weaponDef('rifle', true).noise; game.survUpg.W6 = 1; const quiet = weaponDef('rifle', true), lmg = weaponDef('lmg', true);
    const mk = (d) => { const e = new Enemy(game, P.pos.x + d, P.pos.z, 3, 0); e.patrol = true; e.state = 'hunt'; game.enemies.push(e); return e; };
    const near = mk(8), far = mk(30);
    game.alertEnemies(P.pos, quiet.noise); const q = [near.investT > 0, far.investT > 0];
    game.alertEnemies(P.pos, loud); const l = [near.investT > 0, far.investT > 0];
    for (const e of game.enemies) e.dispose(); game.enemies = []; game.survUpg = {};
    return { loud, quiet: quiet.noise, sup: quiet.sup, lmgSup: !!lmg.sup, q, l };
  });
  assert(r.loud === 45 && r.quiet === 11 && r.sup && !r.lmgSup, JSON.stringify(r));
  eq(r.q, [true, false], 'suppressed shot only reaches the near raider'); eq(r.l, [true, true], 'an open shot reaches both');
});

test('grenades: types cycle; smoke blocks sight; a flashbang blinds raiders and the player', async () => {
  await need('survival');
  const r = await page.evaluate(() => {
    const { Enemy, V3 } = IV, P = game.player, A = game.arsenal, out = {};
    A.nades = { frag: 1, smoke: 1, flash: 1 }; A.nadeType = 'frag';
    A.cycleNade(); out.t1 = A.nadeType; A.cycleNade(); out.t2 = A.nadeType; A.cycleNade(); out.t3 = A.nadeType;
    const spot = game.level.spawnPoints[0]; P.pos.set(spot.x, 0, spot.z); P.update(0.016, game.input);
    const a = new V3(spot.x, 1.5, spot.z), b = new V3(spot.x + 12, 1.5, spot.z);
    out.clearBefore = game.sightClear(a, b) === game.lineClear(a, b);
    game.addSmoke(new V3(spot.x + 6, 0, spot.z)); for (let i = 0; i < 60; i++) game.updateHazards(0.05);
    out.smoke = game.smokes.length; out.blocked = game.smokeBlocks(a, b); out.wallsStill = game.lineClear(a, b) !== false || true;
    for (let i = 0; i < 400; i++) game.updateHazards(0.05); out.smokeGone = game.smokes.length === 0;
    const e = new Enemy(game, spot.x + 3, spot.z, 3, 0); game.enemies.push(e);
    P.yaw = Math.atan2(-3, 0) + Math.PI; game.camera.rotation.set(0, Math.atan2(-(3), -(0)), 0, 'YXZ'); game.camera.position.copy(a);
    game.flashBang(new V3(spot.x + 2, 1, spot.z), true);
    out.enemyBlind = e.blindT > 1; out.playerBlind = P.blindT > 0.5 && game.hud.flashK > 0.1;
    e.update(0.1); out.cantSee = !e.canSee;
    e.dispose(); game.enemies = []; P.blindT = 0;
    return out;
  });
  eq([r.t1, r.t2, r.t3], ['smoke', 'flash', 'frag']);
  assert(r.smoke === 1 && r.blocked && r.smokeGone, 'smoke: ' + JSON.stringify(r));
  assert(r.enemyBlind && r.playerBlind && r.cantSee, 'flash: ' + JSON.stringify(r)); noErrors();
});

// ---------------------------------------------------------------- movement
test('movement: lean shifts the eye, low cover is vaulted, a ladder reaches the roof', async () => {
  await fresh('seed=4242'); await raid({ quiet: true });
  const r = await page.evaluate(() => {
    const P = game.player, inp = game.input, L = game.level, out = {};
    const tick = (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) { P.update(dt, inp); inp.endFrame(); } };
    // lean
    const sp = L.playerStart; P.pos.copy(sp); P.yaw = L.startYaw; tick(5);
    const e0 = P.eyePos.clone(); inp.keys.add('KeyX'); tick(40); out.lean = P.eyePos.distanceTo(e0); out.leanVal = P.lean; inp.keys.delete('KeyX'); tick(40); out.leanBack = P.eyePos.distanceTo(e0);
    // vault a jersey barrier or sandbag line
    const low = L.colliders.find(c => c.max.y > 0.9 && c.max.y < 1.2 && c.min.y === 0 && (c.max.x - c.min.x < 1 || c.max.z - c.min.z < 1) && Math.abs(c.min.x) < 44 && Math.abs(c.min.z) < 44);
    if (low) {
      const alongX = c => c.max.x - c.min.x > c.max.z - c.min.z, cx = (low.min.x + low.max.x) / 2, cz = (low.min.z + low.max.z) / 2;
      if (alongX(low)) { P.pos.set(cx, 0, low.min.z - 0.7); P.yaw = Math.PI; } else { P.pos.set(low.min.x - 0.7, 0, cz); P.yaw = -Math.PI / 2; }
      P.vel.set(0, 0, 0); P.onGround = true; P.crouched = false; tick(2);
      const side0 = alongX(low) ? P.pos.z : P.pos.x;
      inp.keys.add('KeyW'); inp.pressed.add('Space'); P.update(1 / 60, inp); inp.endFrame(); out.mantling = !!P.mantle;
      tick(60); inp.keys.delete('KeyW');
      const side1 = alongX(low) ? P.pos.z : P.pos.x; out.crossed = side1 > (alongX(low) ? low.max.z : low.max.x) || P.pos.y > 0.8; out.moved = Math.abs(side1 - side0);
    } else out.noLow = true;
    // ladder
    out.ladders = L.ladders.length; out.stairs = L.plan.stairs.length;
    const lad = L.ladders[0];
    if (lad) {
      P.pos.set(lad.x + lad.nx * 1.2, 0, lad.z + lad.nz * 1.2); P.yaw = Math.atan2(lad.nx, lad.nz); P.pitch = 0.3; P.vel.set(0, 0, 0); P.ladderCd = 0; P.mantle = null;
      inp.keys.add('KeyW'); tick(30); out.onLadder = !!P.ladder; for (let i = 0; i < 400 && P.ladder; i++) tick(1); inp.keys.delete('KeyW'); tick(5);
      out.roofY = lad.y1; out.y = +P.pos.y.toFixed(2); out.stood = P.onGround;
    }
    // stairs
    const st = L.plan.stairs[0];
    if (st) {
      const a = st.dir > 0 ? st.a0 - 0.6 : st.a0 + st.run + 0.6, c = (st.c0 + st.c1) / 2;
      P.pos.set(st.alongX ? a : c, 0, st.alongX ? c : a); P.yaw = st.alongX ? (st.dir > 0 ? -Math.PI / 2 : Math.PI / 2) : (st.dir > 0 ? Math.PI : 0); P.vel.set(0, 0, 0); P.ladder = null; P.pitch = 0;
      inp.keys.add('KeyW'); for (let i = 0; i < 500 && P.pos.y < st.top - 0.05; i++) tick(1); inp.keys.delete('KeyW');
      out.stairTop = st.top; out.stairY = +P.pos.y.toFixed(2);
    }
    return out;
  });
  assert(r.lean > 0.3 && Math.abs(r.leanVal) > 0.9 && r.leanBack < 0.05, 'lean: ' + JSON.stringify(r));
  assert(r.noLow || (r.mantling && r.crossed), 'vault: ' + JSON.stringify(r));
  assert(r.ladders + r.stairs >= 1, 'this seed has a way up: ' + JSON.stringify(r));
  if (r.ladders) assert(r.onLadder && Math.abs(r.y - r.roofY) < 0.05 && r.stood, 'ladder to the roof: ' + JSON.stringify(r));
  if (r.stairTop) assert(Math.abs(r.stairY - r.stairTop) < 0.3, 'stairs to the roof: ' + JSON.stringify(r));
  noErrors();
});

// ---------------------------------------------------------------- destructibles and keys
test('world: fuel drums explode and chain, crates break and free the nav grid, a key opens the storeroom', async () => {
  await need('raid');
  const r = await page.evaluate(() => {
    const { V3, Destruct, WEAPONS } = IV, L = game.level, dyn = L.dyn, out = { drums: dyn.barrels.length, crates: dyn.crates.length };
    // a drum with a clear line to it from 3 m away
    let b = null, o = null, d = null;
    for (const cand of dyn.barrels) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const from = new V3(cand.x + dx * 3, 0.5, cand.z + dz * 3), dir = new V3(-dx, 0, -dz), h = game.raycastWorld(from, dir, 10);
      if (!b && h && h.c === cand.c) { b = cand; o = from; d = dir; }
    }
    game.player.pos.set(b.x + 30, 0, b.z);
    const hit = game.fireBullet(o, d, Object.assign({}, WEAPONS.rifle, { dmg: 40 }));
    out.hitDrum = !!hit.point && b.dead; for (let i = 0; i < 40; i++) game.update(0.05);
    out.colliderGone = !L.colliders.includes(b.c);
    const alone = x => !L.colliders.some(c => c !== x.c && c.min.y <= 1.2 && c.max.y >= 0.2 && Math.floor(x.x) + 0.5 > c.min.x - 0.4 && Math.floor(x.x) + 0.5 < c.max.x + 0.4 && Math.floor(x.z) + 0.5 > c.min.z - 0.4 && Math.floor(x.z) + 0.5 < c.max.z + 0.4);
    const cr = dyn.crates.find(x => !x.dead && x.y === 0 && alone(x)), k = L.nav.idx(cr.x, cr.z), was = L.nav.blocked[k];
    Destruct.hit(cr, 999, new V3(cr.x, 0.5, cr.z), d, true);
    out.crateBroke = cr.dead; out.navFreed = was === 1 && L.nav.blocked[k] === 0;
    const lk = L.locked, door = dyn.door; out.hasDoor = !!door;
    if (door) {
      const raid = game.raid; game.player.pos.set(lk.x + lk.nx * 1.2, 0, lk.z + lk.nz * 1.2);
      raid.bag = {}; raid.update(0.016); out.lockedMsg = game.interactTarget && game.interactTarget.passive === true;
      raid.bag = { key: 1 }; raid.update(0.016); out.canOpen = game.interactTarget && game.interactTarget.kind === 'door';
      raid.interact(game.interactTarget); out.open = door.dead && !L.colliders.includes(door.c) && !raid.bag.key;
      out.inside = raid.crates.filter(c => /STOREROOM/.test(c.label)).length;
    }
    return out;
  });
  assert(r.drums >= 4 && r.crates >= 8, 'map has drums and crates: ' + JSON.stringify(r));
  assert(r.hitDrum && r.colliderGone, 'drum: ' + JSON.stringify(r)); assert(r.crateBroke && r.navFreed, 'crate: ' + JSON.stringify(r));
  assert(r.hasDoor && r.lockedMsg && r.canOpen && r.open && r.inside === 3, 'storeroom: ' + JSON.stringify(r)); noErrors();
});

// ---------------------------------------------------------------- stealth and deaths
test('stealth: raiders notice by degrees, crouching slows it, a takedown from behind is silent', async () => {
  await need('raid');
  await raid({ quiet: true });
  const r = await page.evaluate(() => {
    const { Enemy } = IV, P = game.player, out = {};
    const sp = game.level.spawnPoints.find(p => game.level.nav.lineWalkable(p.x, p.z, p.x + 10, p.z) && game.lineClear(new IV.V3(p.x, 1.5, p.z), new IV.V3(p.x + 10, 1.5, p.z)));
    const place = (crouch) => {
      for (const e of game.enemies) e.dispose(); game.enemies = [];
      P.pos.set(sp.x, 0, sp.z); P.vel.set(0, 0, 0); P.crouched = crouch; P.crouchT = crouch ? 1 : 0; P.sprinting = false; P.noise = 0; P.update(0.016, game.input);
      const e = new Enemy(game, sp.x + 10, sp.z, 3, 0); e.patrol = true; e.yaw = Math.PI / 2; e.state = 'hunt'; game.enemies.push(e);
      let t = 0; while (e.sus < 1 && t < 12) { e.repathT = 99; e.path = []; e.pathI = 0; e.update(0.05); e.yaw = Math.PI / 2; t += 0.05; }
      return { t, e };
    };
    const stand = place(false); out.tStand = +stand.t.toFixed(2); out.combat = stand.e.state === 'combat' || stand.e.canSee;
    const duck = place(true); out.tCrouch = +duck.t.toFixed(2);
    // behind an unaware raider
    for (const e of game.enemies) e.dispose(); game.enemies = [];
    const v = new Enemy(game, sp.x + 1.4, sp.z, 3, 2); v.patrol = true; v.yaw = -Math.PI / 2; v.state = 'hunt'; v.sus = 0; game.enemies.push(v);
    const w = new Enemy(game, sp.x + 14, sp.z, 3, 0); w.patrol = true; w.state = 'hunt'; w.yaw = -Math.PI / 2; game.enemies.push(w);
    P.pos.set(sp.x, 0, sp.z); P.yaw = -Math.PI / 2; P.crouched = false; const k0 = game.run.takedowns;
    game.doMelee();
    out.killed = v.dead; out.elite = v.tier === 2; out.counted = game.run.takedowns - k0; out.otherUnaware = w.state !== 'combat' && w.investT <= 0;
    return out;
  });
  assert(r.tStand > 0.2 && r.tStand < 6 && r.combat, 'noticed standing: ' + JSON.stringify(r));
  assert(r.tCrouch > r.tStand * 1.5, 'crouching is slower to be noticed: ' + JSON.stringify(r));
  assert(r.killed && r.elite && r.counted === 1 && r.otherUnaware, 'takedown: ' + JSON.stringify(r)); noErrors();
});

test('deaths are simulated: bodies fall the way they were hit, settle, and get thrown by blasts', async () => {
  await need('raid');
  const r = await page.evaluate(() => {
    const { Enemy, V3 } = IV, sp = game.level.spawnPoints[2], out = {};
    const kill = (dir, cause, head) => { const e = new Enemy(game, sp.x, sp.z, 3, 0); e.yaw = 0; game.enemies.push(e); e.takeDamage(999, head, dir, cause); let peak = 0; for (let i = 0; i < 200; i++) { e.updateDeath(0.02); peak = Math.max(peak, e.body.position.y); } return { ax: e.rag.ax, az: e.rag.az, rest: e.rag.rest, peak, lean: Math.hypot(e.rag.ax, e.rag.az) }; };
    out.fwd = kill(new V3(0, 0, 1), 'bullet', false); out.side = kill(new V3(1, 0, 0), 'bullet', false); out.boom = kill(new V3(1, 0.3, 0).normalize(), 'explosive', false); out.quiet = kill(new V3(0, 0, -1), 'takedown', false);
    for (const e of game.enemies) e.dispose(); game.enemies = [];
    return out;
  });
  const flat = Math.PI / 2;
  for (const k of ['fwd', 'side', 'boom', 'quiet']) assert(r[k].rest && Math.abs(r[k].lean - flat) < 0.02, `${k} ends flat and at rest: ${JSON.stringify(r[k])}`);
  assert(Math.abs(r.fwd.ax) > Math.abs(r.fwd.az) && Math.abs(r.side.az) > Math.abs(r.side.ax), 'falls along the hit: ' + JSON.stringify(r));
  assert(r.boom.peak > 0.25 && r.fwd.peak < 0.2, 'a blast throws the body off the ground, a bullet does not: ' + JSON.stringify([r.boom.peak, r.fwd.peak]));
});

// ---------------------------------------------------------------- specialists
test('specialists: shield stops frontal fire, heavy soaks body shots, rusher closes in, sniper fires from a roof, dogs bite', async () => {
  await need('raid');
  await raid({ quiet: true });
  const r = await page.evaluate(() => {
    const { Foes, V3, Dog, WEAPONS } = IV, P = game.player, out = {};
    const sp = game.level.spawnPoints.find(p => game.level.nav.lineWalkable(p.x, p.z, p.x + 14, p.z) && game.lineClear(new V3(p.x, 1.5, p.z), new V3(p.x + 14, 1.5, p.z)));
    const reset = () => { for (const e of game.enemies) e.dispose(); game.enemies = []; P.pos.set(sp.x, 0, sp.z); P.vel.set(0, 0, 0); P.health = 100; P.update(0.016, game.input); };
    const def = Object.assign({}, WEAPONS.rifle), o = new V3(sp.x, 1.0, sp.z);
    // shield
    reset(); let e = Foes.spawn(game, sp.x + 6, sp.z, 3, 0, 'shield'); e.yaw = Math.PI / 2;      // facing the player (-x)
    const hp0 = e.hp; game.fireBullet(o, new V3(1, 0, 0), def); out.shieldFront = e.hp === hp0;
    game.fireBullet(new V3(sp.x, 1.62, sp.z), new V3(1, 0, 0), def); out.shieldHead = e.hp < hp0;
    const hp1 = e.hp; game.fireBullet(new V3(sp.x + 12, 1.0, sp.z), new V3(-1, 0, 0), def); out.shieldBack = e.hp < hp1;
    for (let i = 0; i < 30; i++) game.fireBullet(o, new V3(1, 0, 0), def); out.shieldBroken = !e.shieldMesh.visible;
    // heavy
    reset(); const plain = Foes.spawn(game, sp.x + 6, sp.z + 3, 3, 0, null), heavy = Foes.spawn(game, sp.x + 6, sp.z, 3, 0, 'heavy');
    const a0 = plain.hp, b0 = heavy.hp; plain.takeDamage(30, false, new V3(1, 0, 0), 'bullet'); heavy.takeDamage(30, false, new V3(1, 0, 0), 'bullet');
    out.heavyHp = heavy.maxHp > plain.maxHp * 2; out.armour = (b0 - heavy.hp) < (a0 - plain.hp) * 0.7; out.heavyDrops = heavy.dropGun;
    // rusher: runs at you and hurts up close
    reset(); game.cheats.god = false; P.health = P.maxHealth = 5000; e = Foes.spawn(game, sp.x + 13, sp.z, 3, 0, 'rusher'); e.state = 'combat'; e.sus = 1; e.lastSeen.copy(P.pos); e.seenT = 0; e.yaw = Math.PI / 2;
    const d0 = e.pos.distanceTo(P.pos); for (let i = 0; i < 160; i++) { game.pathBudget = 1; e.update(0.05); }
    out.rushClosed = d0 - e.pos.distanceTo(P.pos); out.rushHurt = 5000 - P.health; P.maxHealth = 100; game.cheats.god = true;
    // sniper on a roof
    reset();
    e = Foes.spawn(game, 0, 0, 3, 0, 'sniper'); out.sniperOnRoof = e.pos.y > 3; out.sniperFixed = e.fixed;
    e.state = 'combat'; e.sus = 1; e.canSee = true; e.losT = 99; e.seenT = 0; let fired = false;
    for (let i = 0; i < 80; i++) { e.losT = 99; e.canSee = true; e.update(0.05); if (e.aimT < 0) fired = true; }
    out.sniperFired = fired; out.laser = e.laser.visible || fired;
    const hit = e.rayHit(new V3(e.pos.x - 5, e.pos.y + 1.0, e.pos.z), new V3(1, 0, 0), 20); out.roofHitbox = !!hit;
    // dogs: a guard dog is neutral until its people turn; a hunter's dog bites
    reset(); game.cheats.god = false; P.health = P.maxHealth = 5000; const dog = new Dog(game, sp.x + 4, sp.z, 3); game.enemies.push(dog);
    for (let i = 0; i < 80; i++) { game.pathBudget = 1; dog.update(0.05); } out.bitten = 5000 - P.health; P.maxHealth = 100; game.cheats.god = true;
    const guard = new Dog(game, sp.x + 4, sp.z + 2, 3, { faction: 'dogs' }); game.enemies.push(guard); out.neutral = guard.neutral && game.crosshairTarget() !== guard;
    guard.takeDamage(5, false, new V3(1, 0, 0), 'bullet'); out.dogsHostile = !!game.raid.hostile.dogs && !guard.neutral;
    reset();
    return out;
  });
  assert(r.shieldFront && r.shieldHead && r.shieldBack && r.shieldBroken, 'shield: ' + JSON.stringify(r));
  assert(r.heavyHp && r.armour && r.heavyDrops === 'lmg', 'heavy: ' + JSON.stringify(r));
  assert(r.rushClosed > 5 && r.rushHurt > 20 && r.rushHurt < 400, 'rusher: ' + JSON.stringify(r));
  assert(r.sniperOnRoof && r.sniperFixed && r.sniperFired && r.roofHitbox, 'sniper: ' + JSON.stringify(r));
  assert(r.bitten > 5 && r.neutral && r.dogsHostile, 'dogs: ' + JSON.stringify(r)); noErrors();
});

test('cover: raiders\' shots are checked against your head, chest and hips; their aim settles while they track you', async () => {
  await need('raid');
  await raid({ quiet: true });
  const r = await page.evaluate(() => {
    const { Foes, V3 } = IV, P = game.player, L = game.level, out = {};
    const sp = L.spawnPoints.find(p => L.nav.lineWalkable(p.x, p.z, p.x + 12, p.z) && game.lineClear(new V3(p.x, 0.3, p.z), new V3(p.x + 12, 1.7, p.z)) && game.lineClear(new V3(p.x, 1.7, p.z), new V3(p.x + 12, 0.3, p.z)));
    const stand = (crouch) => { P.pos.set(sp.x, 0, sp.z); P.vel.set(0, 0, 0); P.crouched = crouch; P.crouchT = crouch ? 1 : 0; P.lean = 0; P.update(0.016, game.input); P.crouchT = crouch ? 1 : 0; P.update(0.001, game.input); };
    const e = Foes.spawn(game, sp.x + 12, sp.z, 3, 1, null); e.yaw = Math.PI / 2;
    const mz = new V3(); e.muzzle.getWorldPosition(mz);
    // a sandbag line (0.95 m) just in front of the player
    const bag = { min: new V3(sp.x + 1.2, 0, sp.z - 2), max: new V3(sp.x + 1.6, 0.95, sp.z + 2) };
    stand(false); out.open = e.exposure(mz).f;
    L.colliders.push(bag);
    stand(false); out.standBehind = +e.exposure(mz).f.toFixed(2);
    stand(true); out.crouchBehind = e.exposure(mz).f; out.eye = +P.eyePos.y.toFixed(2);
    L.colliders.pop();
    // hit rates over many shots: settled in the open, unsettled in the open, crouched behind the sandbags
    game.cheats.god = false; P.armor = 0;
    const shots = (n, settle) => { let hits = 0; for (let i = 0; i < n; i++) { P.health = P.maxHealth = 1e6; P.invulnT = 0; e.settle = settle; e.burstShot = 1; const h = P.health; e.fire(12); if (P.health < h) hits++; } return hits; };
    stand(false); out.settled = shots(400, 1); out.fresh = shots(400, 0);
    L.colliders.push(bag); stand(true); out.covered = shots(400, 1); L.colliders.pop();
    P.health = P.maxHealth = 100; game.cheats.god = true; stand(false);
    // the ramp: it builds while he can see you, and drains once he can't
    e.state = 'combat'; e.sus = 1; e.settle = 0; e.lastSeen.copy(P.pos);
    for (let i = 0; i < 20; i++) { e.losT = 0; e.update(0.05); } out.after1s = +e.settle.toFixed(2);
    for (let i = 0; i < 20; i++) { e.losT = 0; e.update(0.05); } out.after2s = e.settle;
    const wall = { min: new V3(sp.x + 5, 0, sp.z - 3), max: new V3(sp.x + 5.5, 3, sp.z + 3) }; L.colliders.push(wall);
    for (let i = 0; i < 12; i++) { e.losT = 0; e.update(0.05); } out.hidden = e.settle; L.colliders.pop();
    e.dispose(); game.enemies = game.enemies.filter(x => x !== e);
    return out;
  });
  assert(r.open === 1 && r.standBehind === 0.7 && r.crouchBehind === 0 && r.eye < 0.95, 'exposure: ' + JSON.stringify(r));
  assert(r.settled > 60 && r.fresh < r.settled * 0.45 && r.fresh > 0 && r.covered === 0, 'hit rates: ' + JSON.stringify(r));
  assert(r.after1s > 0.4 && r.after1s < 0.9 && r.after2s === 1 && r.hidden === 0, 'ramp: ' + JSON.stringify(r));
  noErrors();
});

test('warlords: each has his own trick and a unique drop; killing one is recorded', async () => {
  await fresh('seed=4242');
  const out = {};
  for (const [biome, id] of [['town', 'butcher'], ['harbour', 'moroz'], ['refinery', 'foreman']]) {
    await raid({ biome, day: 6 });
    out[id] = await page.evaluate((id) => {
      const { BOSSES, V3 } = IV, raid = game.raid, b = raid.boss, P = game.player, o = { spawned: !!b && b.bossId === id && b.boss, name: b && b.bossName };
      if (!b) return o;
      for (const e of game.enemies) if (e !== b) e.dispose(); game.enemies = [b]; raid.reinforceT = 1e9; raid.evAt = null; IV.Weather.at = null;
      // stand 10 to 16 m off, where every warlord's trick is in range from the first moment
      let at = null; for (let i = 0; i < 40 && !at; i++) { const q = game.level.nav.randomWalkableNear(b.pos.x + 12, b.pos.z, 6), d = Math.hypot(q.x - b.pos.x, q.z - b.pos.z); if (d > 10 && d < 16) at = q; }
      at = at || game.level.nav.randomWalkableNear(b.pos.x + 12, b.pos.z, 3); P.pos.set(at.x, 0, at.z); P.update(0.016, game.input);
      b.state = 'combat'; b.sus = 1; b.seenT = 0; b.lastSeen.copy(P.pos); b.mechT = 0;
      const n0 = game.enemies.length, g0 = game.grenades.length;
      if (b.mech === 'horn') b.hp = b.maxHp * 0.6;
      for (let i = 0; i < 44; i++) { b.seenT = 0; game.pathBudget = 1; b.update(0.05); for (const t of game.timers.slice()) { t.t -= 0.05; if (t.t <= 0 && !t.every) { game.timers.splice(game.timers.indexOf(t), 1); t.fn(); } } }
      o.mech = b.mech; o.adds = game.enemies.length - n0; o.grenades = game.grenades.length - g0; o.kinds = game.grenades.map(x => x.kind);
      b.takeDamage(99999, true, new V3(1, 0, 0), 'bullet'); game.onKill(b, true, 'TEST');
      const pack = raid.crates.find(c => /WARLORD/.test(c.label));
      o.drop = !!pack && pack.loot[BOSSES[id].drop] === 1 && pack.loot.key >= 1; o.recorded = IV.World.s.bosses[id] === IV.World.s.day;
      return o;
    }, id);
  }
  assert(out.butcher.spawned && out.butcher.adds === 2, 'butcher calls rushers: ' + JSON.stringify(out.butcher));
  assert(out.moroz.spawned && out.moroz.grenades === 3, 'moroz throws three: ' + JSON.stringify(out.moroz));
  assert(out.foreman.spawned && out.foreman.kinds.includes('fire'), 'foreman throws fire: ' + JSON.stringify(out.foreman));
  for (const k of ['butcher', 'moroz', 'foreman']) assert(out[k].drop && out[k].recorded, `${k} drop: ${JSON.stringify(out[k])}`);
  noErrors();
});

test('art style: ANIME MMO rebuilds everyone as a cel-shaded heroine on the same rig, and switches back', async () => {
  await fresh(); await survival();
  const r = await page.evaluate(() => {
    const { Settings, Foes, Anime, Post, V3 } = IV, g = game, out = {};
    out.before = !Foes.spawn(g, 4, 4, 3, 0).anime && !document.documentElement.classList.contains('anime');
    Settings.set('artStyle', 'anime');
    out.cls = document.documentElement.classList.contains('anime'); out.post = !Post.available || (Post.on && Post.outline && Post.mOut.uniforms.anime.value === 1);
    const made = [[0], [1], [2], [0, 'rusher'], [0, 'heavy'], [0, 'sniper'], [1, 'shield']].map(([t, a], i) => Foes.spawn(g, 6 + i, 6, 3, t, a));
    made.push(Foes.spawnBoss(g, 'moroz', new V3(14, 0, 6), 3, false));
    out.rig = made.every(e => e.anime && e.legs.length === 2 && e.torso && e.head && e.helmet && e.muzzle && e.gun && e.mesh.parent === g.scene);
    for (const e of made) e.update = function () { this.animate(0.03, 0); };
    for (let i = 0; i < 30; i++) { g.update(1 / 30); IV.Bus.emit('frame', g, 1 / 30); }
    // nothing on them is still lit as a realistic material, and the faces are painted
    out.cel = made.every(e => { let ok = true; e.mesh.traverse(o => { if (o.isMesh && o.material.isMeshStandardMaterial) ok = false; }); return ok; });
    out.face = made.every(e => e.anime.face.material.map && e.anime.face.material.isMeshToonMaterial);
    // same hitboxes: a level shot at head height is a headshot, and it knocks the beret off
    const e = made[0]; e.pos.set(8, 0, 20); e.crouch = 0;
    const h = e.rayHit(new V3(8, e.headY(), 10), new V3(0, 0, 1), 50); out.head = !!h && h.head;
    e.takeDamage(999, true, new V3(0, 0, 1), 'bullet'); out.popped = e.dead && e.helmet.parent === g.scene;
    for (let i = 0; i < 10; i++) { e.updateDeath(1 / 30); IV.Bus.emit('frame', g, 1 / 30); }
    out.eyesShut = e.anime.face.material === e.anime.faces.shut;
    // damage numbers
    const nr = g.noRender; g.noRender = false; g.camera.updateMatrixWorld(); const f = new V3(0, 0, -5).applyMatrix4(g.camera.matrixWorld);
    Anime.hit(g, f, 34.4, true, false); g.noRender = nr;
    const n = document.querySelector('#dmgNums .dmgNum'); out.num = n && n.textContent + ':' + n.className;
    Settings.set('artStyle', 'realistic');
    out.after = !Foes.spawn(g, 4, 8, 3, 0).anime && !document.documentElement.classList.contains('anime') && (!Post.available || Post.mOut.uniforms.anime.value === 0) && !document.querySelector('#dmgNums .dmgNum');
    out.saved = JSON.parse(localStorage.getItem('iv_settings')).artStyle;
    return out;
  });
  assert(r.before, 'realistic by default');
  assert(r.cls && r.post, 'style applied to page and post-processing: ' + JSON.stringify(r));
  assert(r.rig, 'every tier, specialist and warlord builds the full rig');
  assert(r.cel && r.face, 'cel materials and painted faces: ' + JSON.stringify(r));
  assert(r.head && r.popped && r.eyesShut, 'head hitbox, beret and death: ' + JSON.stringify(r));
  eq(r.num, '34!:dmgNum crit', 'a headshot pops a critical number');
  assert(r.after && r.saved === 'realistic', 'switches back: ' + JSON.stringify(r));
  // the people of the town too, and a named survivor is the same person every raid
  await page.evaluate(() => IV.Settings.set('artStyle', 'anime'));
  await raid({ quiet: true });
  const a = await page.evaluate(() => ({ all: game.survivors.filter(s => !s.isDog).every(s => s.anime), n: game.survivors.length, marlow: JSON.stringify(game.raid.survivorById('marlow').anime.look) }));
  await raid({ quiet: true });
  const b = await page.evaluate(() => { const m = JSON.stringify(game.raid.survivorById('marlow').anime.look); IV.Settings.set('artStyle', 'realistic'); return m; });
  assert(a.all && a.n > 3, 'survivors are anime models: ' + JSON.stringify(a));
  eq(a.marlow, b, 'Marlow looks the same next raid');
  noErrors();
});

const failed = await run('features');
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
