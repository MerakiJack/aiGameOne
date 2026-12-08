import './enemies.js';   // load order: see main.js
import { Bus, V3, clamp, damp, dampAngle, pick, radialTexture, rand, rayBox, rnd, roundBoxGeo } from './util.js';
import { Sound } from './audio.js';
import { Enemy, EnemyMats } from './enemies.js';
import { Squad } from './squad.js';
import { World } from './world.js';
import { nameTag } from './missions.js';
import { Coop } from './coop.js';
import { GRENADE_FUSE } from './entities.js';
import { Anime } from './anime.js';
// Specialists, attack dogs and the district warlords.
//
//   SNIPER   holds a rooftop. A glint and a red laser warn you while he lines up; break line of
//            sight or keep moving and he misses. One hit takes most of your health.
//   RUSHER   shotgun, light kit. Sprints straight at you: lethal inside 6 m, harmless at 20.
//   HEAVY    plate armour (body shots do about half), a belt-fed gun, long bursts. Slow, never retreats.
//   SHIELD   walks you down behind a riot shield that stops bullets from the front. Shoot the head,
//            get round the side, or stagger him with an explosion. Enough fire breaks the shield.
//   DOG      fast, low, bites. The Rust Dogs keep them; bounty hunters bring them.
// Warlords are one per district, each with a trick of his own and something unique in his pack.

export const ARCH_NAMES = { sniper: 'SNIPER', rusher: 'RUSHER', heavy: 'HEAVY', shield: 'SHIELD', dog: 'ATTACK DOG' };
export const ARCH_GUN = { sniper: 'sniper', rusher: 'shotgun', heavy: 'lmg' };

export const BOSSES = {
  butcher: { name: 'KRESNIK "THE BUTCHER"', district: 'town', arch: 'heavy', hp: 950, drop: 'ledger', mech: 'horn', line: 'The Butcher holds the far end of town. He calls his dogs when he bleeds.' },
  moroz:   { name: 'CAPTAIN MOROZ', district: 'harbour', arch: null, hp: 720, drop: 'seal', mech: 'barrage', line: 'Moroz runs the harbour raiders. He never throws one grenade when three will do.' },
  foreman: { name: 'THE FOREMAN', district: 'refinery', arch: 'shield', hp: 820, drop: 'masterkey', mech: 'fire', line: 'The Foreman burns what he can\'t hold. Stay out of the fire.' },
};

export const Foes = {
  mats() {
    if (this._m) return this._m;
    const S = (c, r = 0.85, m = 0) => { const k = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }); k.userData.keep = true; return k; };
    this._m = {
      rusher: S(0x7a3b2c), rusherPants: S(0x3a3229), bandana: S(0xb3201a),
      heavy: S(0x3f4a3d), plate: S(0x4b5258, 0.5, 0.55), shield: S(0x1e2226, 0.45, 0.4), shieldWin: new THREE.MeshStandardMaterial({ color: 0x9fc4d8, transparent: true, opacity: 0.35, roughness: 0.1 }),
      sniper: S(0x8a7a58), hood: S(0x6f6347, 1),
      boss: S(0x5a1410), bossPlate: S(0x8a6a1e, 0.4, 0.7),
      glint: new THREE.SpriteMaterial({ map: radialTexture('rgba(255,255,255,1)', 'rgba(255,240,200,0)'), color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }),
      laser: new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
      dog: S(0x4a3a2a), dogDark: S(0x241c14), collar: S(0x8c1d14),
    };
    this._m.glint.color.multiplyScalar(4); this._m.laser.color.multiplyScalar(2.5);
    return this._m;
  },
  box(parent, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(roundBoxGeo(w, h, d, Math.min(0.02, Math.min(w, h, d) * 0.3), 0.3), mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; parent.add(m); return m;
  },
  // swap the randomised raider fatigues for a specialist's kit
  recolor(e, shirt, pants) {
    const M = EnemyMats();
    e.mesh.traverse(o => {
      if (!o.isMesh) return;
      if (shirt && M.uniforms.includes(o.material)) o.material = shirt;
      else if (pants && M.pants.includes(o.material)) o.material = pants;
    });
  },

  // level of detail: a raider 50 m off and minding his own business doesn't cast a shadow
  setLod(e, far) { e.lodFar = far; e.mesh.traverse(o => { if (o.isMesh) o.castShadow = !far; }); },

  // which specialist turns up. Snipers need somewhere to stand; shields and heavies come later.
  pickArch(g, survival) {
    const day = survival ? g.wave : World.s.day, w = [['rusher', 30], ['sniper', (g.level.roofSpots || []).length ? 22 : 0], ['shield', day >= 3 ? 20 : 6], ['heavy', day >= 4 ? 20 : 4]];
    if (g.enemies.filter(e => !e.dead && e.arch === 'sniper').length >= 2) w[1][1] = 0;
    let r = rnd() * w.reduce((a, x) => a + x[1], 0);
    for (const [k, n] of w) { if ((r -= n) <= 0) return k; }
    return 'rusher';
  },

  // a rooftop a sniper can cover the player from
  sniperSpot(g) {
    const P = g.player, used = g.enemies.filter(e => !e.dead && e.arch === 'sniper');
    const ok = (g.level.roofSpots || []).filter(s => { const d = Math.hypot(s.x - P.pos.x, s.z - P.pos.z); return d > 26 && d < 80 && !used.some(u => Math.hypot(u.pos.x - s.x, u.pos.z - s.z) < 6); });
    return ok.length ? pick(ok) : null;
  },

  spawn(g, x, z, wave, tier = 0, arch = null) {
    let roof = null;
    if (arch === 'sniper') { roof = this.sniperSpot(g); if (!roof) arch = 'rusher'; }
    const e = new Enemy(g, roof ? roof.x : x, roof ? roof.z : z, wave, tier);
    if (roof) e.pos.y = roof.y;
    if (arch) this.apply(e, arch);
    e.mesh.position.copy(e.pos);
    g.enemies.push(e);
    return e;
  },

  apply(e, arch) {
    const M = this.mats(), B = this.box.bind(this);
    e.arch = arch; e.dropGun = ARCH_GUN[arch] || null;
    if (arch === 'rusher') {
      this.recolor(e, M.rusher, M.rusherPants);
      if (!Anime.gear(e, 'bow', M.bandana)) B(e.head, 0.27, 0.06, 0.29, M.bandana, 0, 0.3, 0);
      B(e.gun, 0.05, 0.05, 0.42, EnemyMats().gun, 0, 0.02, -0.38);          // a fat barrel: it's a shotgun
      e.hp = e.maxHp = Math.round(e.maxHp * 0.85);
      e.pushes = 4.5; e.pushSpeed = 1.12; e.runSpeed *= 1.1; e.closeGun = true; e.gunSound = 'shotgun';
      e.shotGap = [0.8, 1.05]; e.burstLen = [1, 2]; e.burstRest = 0.5; e.damage *= 2.1; e.nadeCd = 999;
    } else if (arch === 'heavy') {
      this.recolor(e, M.heavy, M.heavy);
      e.body.scale.setScalar(1.17);
      if (!Anime.gear(e, 'plates', M.plate)) {
        B(e.torso, 0.5, 0.42, 0.09, M.plate, 0, 0.34, -0.21); B(e.torso, 0.46, 0.4, 0.07, M.plate, 0, 0.36, 0.28);
        for (const sx of [-1, 1]) { B(e.torso, 0.2, 0.09, 0.24, M.plate, sx * 0.28, 0.57, 0, 0, 0, sx * -0.3); B(e.torso, 0.14, 0.24, 0.1, M.plate, sx * 0.13, -0.05, -0.12); }
      }
      if (!Anime.gear(e, 'headset', M.plate, EnemyMats().t2.visor)) { B(e.head, 0.3, 0.2, 0.3, M.plate, 0, 0.22, 0.01); B(e.head, 0.22, 0.07, 0.04, EnemyMats().t2.visor, 0, 0.2, -0.15); }
      B(e.gun, 0.11, 0.13, 0.15, M.plate, -0.07, -0.08, -0.1);               // belt box
      e.hp = e.maxHp = Math.round(e.maxHp * 2.6 + 90);
      e.armor = 0.55; e.speed *= 0.62; e.runSpeed *= 0.62; e.plants = true; e.noRetreat = true; e.staggerResist = 0.25;
      e.gunSound = 'lmg'; e.shotGap = [0.09, 0.11]; e.burstLen = [10, 18]; e.burstRest = 1.5; e.damage *= 0.85; e.accuracy *= 0.85;
    } else if (arch === 'shield') {
      this.recolor(e, EnemyMats().t1.uniform, EnemyMats().t1.pants);
      const sh = new THREE.Group(); sh.position.set(-0.04, 0.2, -0.5); e.torso.add(sh);
      B(sh, 0.66, 1.12, 0.045, M.shield, 0, 0, 0);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.12), M.shieldWin); win.position.set(0, 0.36, -0.026); win.rotation.y = Math.PI; sh.add(win);
      B(sh, 0.5, 0.08, 0.05, M.plate, 0, -0.1, 0.02);
      e.shieldMesh = sh; e.shieldHp = 520; e.shieldDownT = 0;
      e.hp = e.maxHp = Math.round(e.maxHp * 1.5);
      e.pushes = 3.5; e.pushSpeed = 0.52; e.noRetreat = true; e.staggerResist = 0.4; e.nadeCd = 999;
      e.gunSound = 'pistol'; e.shotGap = [0.35, 0.5]; e.burstLen = [1, 3]; e.damage *= 0.9;
      const baseHit = e.rayHit;
      e.rayHit = function (o, d, maxT) {
        const h = baseHit.call(this, o, d, maxT);
        if (!h || h.head || this.shieldDownT > 0 || this.blindT > 0) return h;
        // only what comes at the front of the shield is stopped
        if (d.x * -Math.sin(this.yaw) + d.z * -Math.cos(this.yaw) < -0.3) h.shield = true;
        return h;
      };
      e.onShieldHit = function (dmg) {
        this.shieldHp -= dmg; this.state = 'combat'; this.sus = 1; this.lastSeen.copy(this.g.player.pos); this.seenT = Math.min(this.seenT, 0.5); this.alertT = 5;
        if (this.shieldHp <= 0 && this.shieldMesh.visible) { this.shieldMesh.visible = false; this.shieldDownT = 1e9; this.pushes = 0; Squad.callout(this.g, this, 'Shield\'s gone!'); Sound.woodBreak(0.5); }
      };
      const baseDmg = e.takeDamage;
      e.takeDamage = function (amount, head, dir, cause) { if (cause === 'explosive' && this.shieldDownT < 100) { this.shieldDownT = 2.6; this.stagger = 1.2; } return baseDmg.call(this, amount, head, dir, cause); };
      e.think = function (dt) { if (this.shieldDownT > 0 && this.shieldDownT < 100) this.shieldDownT -= dt; if (this.shieldMesh.visible) this.shieldMesh.rotation.x = damp(this.shieldMesh.rotation.x, this.shieldDownT > 0 || this.blindT > 0 ? 1.1 : 0, 10, dt); if (this.bossThink) this.bossThink(dt); return false; };
    } else if (arch === 'sniper') {
      this.recolor(e, M.sniper, M.sniper);
      if (!Anime.gear(e, 'hood', M.hood)) B(e.head, 0.34, 0.26, 0.36, M.hood, 0, 0.2, 0.03);
      B(e.torso, 0.56, 0.5, 0.2, M.hood, 0, 0.36, 0.2);
      B(e.gun, 0.03, 0.03, 0.5, EnemyMats().gun, 0, 0.012, -0.72);           // long barrel
      B(e.gun, 0.045, 0.045, 0.24, EnemyMats().gun, 0, 0.075, -0.1);         // scope
      e.muzzle.position.z = -0.98;
      const glint = new THREE.Sprite(M.glint); glint.position.set(0, 0.08, -0.24); glint.scale.setScalar(0.01); e.gun.add(glint); e.glint = glint;
      const laser = new THREE.Mesh(Foes.laserGeo || (Foes.laserGeo = new THREE.CylinderGeometry(0.008, 0.008, 1, 5).rotateX(Math.PI / 2).translate(0, 0, 0.5)), M.laser);
      laser.visible = false; e.g.scene.add(laser); e.laser = laser;
      e.hp = e.maxHp = Math.round(e.maxHp * 0.8);
      e.fixed = true; e.patrol = true; e.sightRange = 2; e.aimT = 0; e.gunSound = 'sniper'; e.nadeCd = 999; e.noRetreat = true;
      const baseDispose = e.dispose;
      e.dispose = function () { this.g.scene.remove(this.laser); baseDispose.call(this); };
      e.onDeath = function () { this.laser.visible = false; this.glint.visible = false; };
      e.think = Foes.sniperThink;
    }
    return e;
  },

  // A sniper never moves. In sight, he lines up for about two seconds (the laser tracks you and the
  // scope glints), fires once, then has to work the bolt.
  sniperThink(dt, dist, eye) {
    const g = this.g, P = g.player;
    this.vel.set(0, 0, 0); this.crouchWant = true; this.crouch = damp(this.crouch, 1, 8, dt);
    const aiming = this.state === 'combat' && this.canSee && this.blindT <= 0;
    if (aiming) {
      const want = Math.atan2(-(P.pos.x - this.pos.x), -(P.pos.z - this.pos.z));
      this.yaw = dampAngle(this.yaw, want, 7, dt);
      if (this.stagger < 0.3) this.aimT += dt / (1.9 * (this.reactMult || 1) / g.diffMods().acc);
      if (this.aimT >= 1) {
        this.aimT = -0.75;
        const mz = Enemy._m; this.muzzle.getWorldPosition(mz);
        const hs = Math.hypot(P.vel.x, P.vel.z);
        let p = 0.92 - clamp(hs / 7.4, 0, 1) * 0.62 - (P.crouchT > 0.5 ? 0.08 : 0) - Math.abs(P.lean) * 0.25 - (P.slideT > 0 ? 0.2 : 0);
        p *= clamp(1.25 - dist / 160, 0.5, 1);
        const target = P.eyePos.clone(); target.y -= 0.3;
        if (rnd() < p && rnd() < this.exposure(mz).f) P.damage(62 * (1 + (this.tier || 0) * 0.12), this.pos);   // cover counts for snipers too
        else { target.x += rand(-0.9, 0.9); target.y += rand(-0.4, 0.5); target.z += rand(-0.9, 0.9); Sound.whiz(rand(-0.7, 0.7)); const res = g.raycastWorld(mz, target.clone().sub(mz).normalize(), 200); if (res) { const pt = mz.clone().addScaledVector(target.clone().sub(mz).normalize(), res.t); g.effects.impact(pt, res.normal, true); } }
        g.effects.tracer(mz, target, 520, 9); g.effects.muzzleFlash(mz, 1.1); Bus.emit('efire', this, target, 'sniper');
        const s = Sound.spatial(P.pos, P.yaw, this.pos, 220); Sound.gun('sniper', 0.3 + s.vol * 0.7, s.pan, s.dist > 40);
        this.revealT = 4; this.recoil = 0.2;
      }
    } else { this.aimT = Math.min(0, this.aimT + dt); if (this.aimT > 0) this.aimT = 0; if (this.state !== 'combat') this.yaw += Math.sin(g.time * 0.4 + this.walkPhase) * dt * 0.35; }
    if (this.aimT > 0 && !aiming) this.aimT = Math.max(0, this.aimT - dt * 0.6);
    if (this.state === 'combat' && this.seenT > 10) { this.state = 'hunt'; this.sus = 0.6; }
    // the tell: a glint that grows, and the laser
    const k = clamp(this.aimT, 0, 1), show = aiming && this.aimT > 0.02;
    this.glint.scale.setScalar(0.02 + k * 0.5 * clamp(dist / 30, 0.6, 2.2));
    this.laser.visible = show;
    if (show) {
      const mz = Enemy._m; this.muzzle.getWorldPosition(mz);
      const to = Foes._v.copy(P.eyePos); to.y -= 0.35 + (1 - k) * Math.sin(g.time * 7) * 0.25; to.x += (1 - k) * Math.cos(g.time * 5) * 0.3;
      this.laser.position.copy(mz); this.laser.lookAt(to); this.laser.scale.set(1 + k * 1.5, 1 + k * 1.5, mz.distanceTo(to));
    }
    this.animate(dt, 0);
    return true;
  },

  // ---- warlords ----
  spawnBoss(g, id, at, diff, survival) {
    const B = BOSSES[id], M = this.mats();
    const e = new Enemy(g, at.x, at.z, diff, 2);
    if (B.arch) this.apply(e, B.arch);
    this.recolor(e, M.boss, null);
    if (!Anime.gear(e, 'mantle', M.bossPlate)) this.box(e.torso, 0.5, 0.1, 0.34, M.bossPlate, 0, 0.6, 0);
    if (!Anime.gear(e, 'crown', M.bossPlate)) this.box(e.head, 0.06, 0.2, 0.06, M.bossPlate, 0, 0.42, 0);
    e.body.scale.setScalar(1.24);
    e.boss = true; e.bossId = id; e.bossName = B.name; e.arch = B.arch || 'boss'; e.dropGun = B.arch === 'heavy' ? 'lmg' : id === 'moroz' ? 'dmr' : null;
    const scale = survival ? 0.55 + g.wave * 0.035 : g.diffMods().dmg > 1 ? 1.2 : 1;
    e.hp = e.maxHp = Math.round(B.hp * scale);
    e.noRetreat = true; e.staggerResist = 0.15; e.patrol = !survival; e.marked = false; e.mech = B.mech; e.mechT = 5; e.phase = 0;
    if (B.mech === 'barrage') { e.blastProof = true; e.damage *= 1.2; }
    if (B.mech === 'fire') e.fireProof = true;
    nameTag(e, B.name, 'WARLORD', '#ff5a48');
    const prevThink = e.think;
    e.bossThink = Foes.bossThink;
    if (!prevThink) e.think = function (dt) { this.bossThink(dt); return false; };
    e.mesh.position.copy(e.pos);
    g.enemies.push(e);
    return e;
  },
  bossThink(dt) {
    const g = this.g, P = g.player;
    if (this.state !== 'combat') return;
    const d = this.pos.distanceTo(P.pos);
    this.mechT -= dt;
    if (this.mech === 'horn') {
      // bleeds, blows the horn, and the rushers come
      const cut = this.hp / this.maxHp;
      if ((this.phase === 0 && cut < 0.66) || (this.phase === 1 && cut < 0.33)) {
        this.phase++;
        Sound.horn(); g.hud.banner('THE BUTCHER BLOWS HIS HORN', 'More of them are coming, and he\'s angrier.', 3);
        for (let i = 0; i < 2; i++) { const q = g.level.nav.randomWalkableNear(this.pos.x, this.pos.z, 8); const r = Foes.spawn(g, q.x, q.z, g.mode === 'raid' ? g.raid.diff : g.wave, 0, 'rusher'); r.state = 'combat'; r.lastSeen.copy(P.pos); r.seenT = 1; r.alertT = 30; r.sus = 1; }
        this.speed *= 1.22; this.runSpeed *= 1.22; this.burstRest = (this.burstRest || 1) * 0.6;
      }
    } else if (this.mech === 'barrage' && this.mechT <= 0 && this.seenT < 4 && d > 8 && d < 46 && this.blindT <= 0) {
      this.mechT = 9;
      Squad.callout(g, this, 'Fire in the hole!');
      for (let i = 0; i < 3; i++) g.timers.push({ t: i * 0.28, fn: () => { if (!this.dead) this.throwGrenade(P.pos.clone().add(new V3(rand(-3.5, 3.5), 0, rand(-3.5, 3.5)))); } });
    } else if (this.mech === 'fire' && this.mechT <= 0 && this.seenT < 3 && d > 5 && d < 28 && this.blindT <= 0) {
      this.mechT = 7;
      Squad.callout(g, this, 'Burn!');
      const from = new V3(this.pos.x, this.pos.y + 1.7, this.pos.z), to = P.pos.clone().add(new V3(rand(-1.2, 1.2), 0, rand(-1.2, 1.2)));
      const T = clamp(from.distanceTo(to) / 14, 0.6, 1.6);
      g.spawnGrenade(from, new V3((to.x - from.x) / T, (to.y + 0.1 - from.y + 9 * T * T) / T, (to.z - from.z) / T), false, GRENADE_FUSE.fire, 'fire');
    }
  },
};
Foes._v = new V3();

// ------------------------------------------------------------------ attack dogs
export class Dog extends Enemy {
  constructor(game, x, z, diff, opts = {}) {
    super(game, x, z, diff, 0);
    this.isDog = true; this.arch = 'dog'; this.noHelmet = true; this.noRetreat = true;
    this.hp = this.maxHp = 46; this.runSpeed = 6.7; this.speed = 2.2; this.biteT = 0; this.barkT = rand(1, 4); this.lunge = 0;
    this.faction = opts.faction || null; this.neutral = !!opts.faction;      // a faction's dog sits until its people turn on you
    this.home = new V3(x, 0, z); this.homeYaw = opts.yaw || 0; this.yaw = this.homeYaw;
    this.damage = 11 + Math.min(diff, 8) * 0.6; this.patrol = false; this.state = this.neutral ? 'idle' : 'hunt'; this.sus = this.neutral ? 0 : 1;
  }
  buildModel() {
    const M = Foes.mats(), B = Foes.box.bind(Foes);
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const torso = new THREE.Group(); torso.position.set(0, 0.52, 0); body.add(torso);
    B(torso, 0.26, 0.28, 0.72, M.dog, 0, 0, 0); B(torso, 0.24, 0.24, 0.2, M.dogDark, 0, 0.02, -0.3);
    B(torso, 0.27, 0.06, 0.1, M.collar, 0, 0.06, -0.4);
    const head = new THREE.Group(); head.position.set(0, 0.12, -0.46); torso.add(head);
    B(head, 0.2, 0.2, 0.22, M.dog, 0, 0.04, -0.05); B(head, 0.11, 0.1, 0.18, M.dogDark, 0, -0.01, -0.22);
    for (const sx of [-1, 1]) B(head, 0.05, 0.1, 0.04, M.dogDark, sx * 0.075, 0.17, 0, 0, 0, sx * 0.25);
    const tail = B(torso, 0.05, 0.05, 0.3, M.dog, 0, 0.12, 0.48, 0.7);
    const legs = [];
    for (const z of [-0.26, 0.26]) {
      const hip = new THREE.Group(); hip.position.set(0, 0.42, z); body.add(hip);
      const knee = new THREE.Group(); knee.position.set(0, -0.2, 0); hip.add(knee);
      for (const sx of [-1, 1]) { B(hip, 0.08, 0.24, 0.1, M.dog, sx * 0.1, -0.1, 0); B(knee, 0.065, 0.24, 0.07, M.dogDark, sx * 0.1, -0.1, 0); }
      legs.push({ hip, knee });
    }
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0, -0.3); head.add(muzzle);
    this.mesh = root; this.body = body; this.legs = legs; this.torso = torso; this.head = head; this.muzzle = muzzle; this.tail = tail; this.helmet = null; this.gun = head;
    root.position.copy(this.pos);
    this.g.scene.add(root);
  }
  headY() { return 0.78; }
  rayHit(o, d, maxT) {
    if (this.dead) return null;
    const t = rayBox(o, d, Enemy._a.set(this.pos.x - 0.38, this.pos.y, this.pos.z - 0.38), Enemy._b.set(this.pos.x + 0.38, this.pos.y + 0.9, this.pos.z + 0.38), maxT, Enemy._n);
    return t >= 0 ? { t, head: false } : null;
  }
  chest(out) { return out.set(this.pos.x, this.pos.y + 0.5, this.pos.z); }
  label() { return 'ATTACK DOG'; }
  showIcon() { /* dogs don't do question marks */ }
  takeDamage(amount, head, dir, cause) {
    if (this.dead) return false;
    if (this.puppet) return super.takeDamage(amount, head, dir, cause);
    if (this.neutral && this.faction && this.g.mode === 'raid') { this.neutral = false; this.g.raid.onDogAttacked(this); }
    return super.takeDamage(amount, head, dir, cause);
  }
  update(dt) {
    if (this.dead) { this.updateDeath(dt); return; }
    if (this.puppet) { Coop.puppet(this, dt); return; }
    const g = this.g, P = g.player;
    if (this.neutral && g.mode === 'raid' && g.raid.hostile[this.faction]) this.neutral = false;
    this.flinch -= dt; this.biteT -= dt; this.barkT -= dt; this.blindT -= dt; this.revealT -= dt;
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz) || 0.01;
    let mvx = 0, mvz = 0, speed = 0, face = this.homeYaw;
    const say = (growl) => { const s = Sound.spatial(P.pos, P.yaw, this.pos, 45); if (s.vol > 0.02) Sound.bark(0.25 + s.vol * 0.6, s.pan, growl); };
    if (this.neutral) {
      // on guard: watches you, growls if you come close
      const hx = this.home.x - this.pos.x, hz = this.home.z - this.pos.z, hd = Math.hypot(hx, hz);
      if (hd > 0.6) { mvx = hx / hd; mvz = hz / hd; speed = 1.6; }
      if (d < 14 && !P.dead) { face = Math.atan2(-dx, -dz); if (this.barkT <= 0 && d < 8) { this.barkT = rand(3, 6); say(true); } }
      this.state = 'idle';
    } else if (!P.dead && this.blindT <= 0) {
      this.state = 'combat'; this.seenT = 0; this.lastSeen.copy(P.pos);
      const level = Math.abs(P.pos.y - this.pos.y) < 1.3;
      if (d > 1.25 || !level) {
        this.repathT -= dt;
        if (this.repathT <= 0 || !this.path) { this.repathT = 0.5; this.setPath(P.pos); }
        const r = this.followPath();
        // close in a straight line once there's nothing in the way
        if (d < 5 && level && g.level.nav.lineWalkable(this.pos.x, this.pos.z, P.pos.x, P.pos.z)) { mvx = dx / d; mvz = dz / d; speed = this.runSpeed; }
        else if (r) { mvx = r.x; mvz = r.z; speed = this.runSpeed; }
      }
      face = Math.atan2(-dx, -dz);
      if (d < 1.55 && level && this.biteT <= 0) {
        this.biteT = 0.85; this.lunge = 1;
        P.damage(this.damage * rand(0.85, 1.15), this.pos); say(false);
      }
      if (this.barkT <= 0) { this.barkT = rand(1.2, 2.6); say(false); }
    }
    if (this.flinch > 0 || this.stagger > 0.35) speed *= 0.35;
    this.vel.x = damp(this.vel.x, mvx * speed, 9, dt); this.vel.z = damp(this.vel.z, mvz * speed, 9, dt);
    for (const o of g.enemies) {
      if (o === this || o.dead) continue;
      const sx = this.pos.x - o.pos.x, sz = this.pos.z - o.pos.z, d2 = sx * sx + sz * sz;
      if (d2 < 0.64 && d2 > 1e-6) { const q = Math.sqrt(d2); this.pos.x += sx / q * (0.8 - q) * 0.5; this.pos.z += sz / q * (0.8 - q) * 0.5; }
    }
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    g.resolveCircle(this.pos, 0.32);
    if (d < 0.75 && Math.abs(P.pos.y - this.pos.y) < 1.3) { this.pos.x -= dx / d * (0.75 - d); this.pos.z -= dz / d * (0.75 - d); }
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (hs > 0.5 && this.neutral) face = Math.atan2(-this.vel.x, -this.vel.z);
    this.yaw = dampAngle(this.yaw, face, 9, dt);
    // gallop
    this.walkPhase += dt * (3 + hs * 2.4) * (hs > 0.2 ? 1 : 0);
    const sw = Math.sin(this.walkPhase) * clamp(hs / 4, 0, 1) * 0.9;
    this.legs[0].hip.rotation.x = sw; this.legs[1].hip.rotation.x = -sw;
    this.legs[0].knee.rotation.x = Math.max(0, -sw) * 0.8; this.legs[1].knee.rotation.x = Math.max(0, sw) * 0.8;
    this.lunge = Math.max(0, this.lunge - dt * 4); this.stagger = Math.max(0, (this.stagger || 0) - dt * 3.2);
    this.torso.position.y = 0.52 + Math.abs(Math.cos(this.walkPhase)) * 0.05 * clamp(hs / 4, 0, 1) + this.lunge * 0.12;
    this.torso.rotation.x = -this.lunge * 0.35 + (this.neutral && hs < 0.3 ? 0.28 : 0);          // sitting back on its haunches
    this.head.rotation.x = this.lunge * 0.4; this.tail.rotation.x = 0.7 + Math.sin(g.time * 9) * (this.neutral ? 0.05 : 0.3);
    this.mesh.position.copy(this.pos); this.mesh.rotation.y = this.yaw;
  }
}
