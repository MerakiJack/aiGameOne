import './weapons.js';   // load order: see main.js
import { Bus, TAU, V3, angleDiff, canvasTexture, clamp, damp, dampAngle, lerp, rand, randi, rayBox, rnd, roundBoxGeo } from './util.js';
import { Sound } from './audio.js';
import { Tex } from './textures.js';
import { levelAssets } from './level.js';
import { mergeStatic } from './props.js';
import { ARCH_NAMES } from './foes.js';
import { Squad } from './squad.js';
import { Perks } from './progress.js';
import { allyTargetFor } from './missions.js';
import { Weather } from './events.js';
import { Coop } from './coop.js';
import { Anime } from './anime.js';
// Hostile soldier AI

export const EnemyMats = (() => {
  let m = null;
  return () => {
    if (m) return m;
    // cloth and webbing share one woven detail texture, tinted per material
    const fabric = levelAssets().T.fabric, grain = levelAssets().T.grain;
    const S = (c, r = 0.9, tex = fabric) => { const k = Tex.apply(new THREE.MeshStandardMaterial({ color: c, metalness: 0 }), tex, 1); k.roughness = Math.min(1, r + 0.1); k.userData.keep = true; return k; };
    m = {
      uniforms: [S(0x6a6150), S(0x56604a), S(0x7a6a52)],
      pants: [S(0x4f4838), S(0x434a3a), S(0x5d5040)],
      vest: S(0x3a3b30),
      skin: S(0x8a6a50, 0.6, grain),
      mask: S(0x1d1d1d),
      helmet: S(0x4e5242, 0.7, grain),
      boot: S(0x1c1a17, 0.7, grain),
      gun: (() => { const k = S(0x2c2e31, 0.5, grain); k.metalness = 0.75; return k; })(),
      band: S(0x8c1d14),
      // tier 1 "Enforcer": urban grey kit, plate carrier, goggles, orange armband
      t1: {
        uniform: S(0x464c52), pants: S(0x32363b), vest: S(0x26282b, 0.8), helmet: S(0x2f3337, 0.6),
        band: S(0xd0661c), lens: new THREE.MeshStandardMaterial({ color: 0x2a1c08, emissive: 0xffa040, emissiveIntensity: 0.6, roughness: 0.3 }),
      },
      // tier 2 "Elite": black armour, pauldrons, closed helmet with a glowing red visor
      t2: {
        uniform: S(0x1e1f22), pants: S(0x17181a), vest: S(0x0f1012, 0.6), helmet: S(0x141517, 0.45),
        band: S(0x7a0f0f), plate: new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.45, metalness: 0.5 }),
        visor: new THREE.MeshStandardMaterial({ color: 0x400806, emissive: 0xff2a18, emissiveIntensity: 1.6, roughness: 0.2 }),
      },
    };
    return m;
  };
})();

// Raider tiers (Extraction): later in a raid, tougher raiders show up. Survival and the
// survivors always use tier 0.
export const ENEMY_TIERS = [
  { name: 'RAIDER',   hp: 100, acc: 1,    dmg: 1,    react: 1,    speed: 1,    nade: 1,    pts: 0 },
  { name: 'ENFORCER', hp: 150, acc: 1.15, dmg: 1.15, react: 0.8,  speed: 1.05, nade: 0.8,  pts: 50 },
  { name: 'ELITE',    hp: 220, acc: 1.3,  dmg: 1.3,  react: 0.65, speed: 1.1,  nade: 0.65, pts: 150 },
];

export class Enemy {
  constructor(game, x, z, wave, tier = 0) {
    this.tier = tier; const TD = ENEMY_TIERS[tier];
    // stealth: how sure this one is that you're there (0 unaware .. 1 has made you), and where they're going to look
    this.sus = 0; this.investT = 0; this.investPos = new V3(); this.callT = 0; this.blindT = 0; this.alarmT = 0;
    this.gunSound = 'rifle'; this.shotGap = [0.1, 0.13]; this.burstLen = [3, 6];
    this.g = game;
    this.pos = new V3(x, 0, z);
    this.vel = new V3();
    this.yaw = rand(0, TAU);
    this.hp = 100;
    this.dead = false;
    this.gone = false;
    this.state = 'hunt';
    this.path = null; this.pathI = 0; this.repathT = 0;
    this.losT = rand(0, 0.2); this.canSee = false;
    this.lastSeen = new V3(); this.seenT = 99;
    this.reaction = 0; this.burstLeft = 0; this.shotT = 0; this.burstCd = rand(0.4, 1.0);
    this.strafeDir = 1; this.strafeT = 0; this.mode = 'strafe';
    this.speed = rand(2.4, 3.0); this.runSpeed = rand(4.2, 4.9);
    this.accuracy = Math.min(0.62, 0.3 + wave * 0.03);
    this.damage = 9 + Math.min(wave, 10) * 0.7;
    this.revealT = 0; this.nadeCd = rand(8, 14);
    this.crouch = 0; this.crouchWant = false;
    this.walkPhase = rand(0, TAU);
    this.deathT = 0; this.alertT = 0;
    this.stuckT = 0; this.lastPos = this.pos.clone(); this.stuckCheck = 1;
    this.flinch = 0;
    this.huntOffset = new V3(rand(-6, 6), 0, rand(-6, 6));
    // tier scaling
    this.hp = TD.hp; this.reactMult = TD.react; this.nadeMult = TD.nade;
    this.staggerResist = [1, 0.7, 0.4][tier];
    this.stagger = 0; this.staggerSide = 0; this.role = null; this.roleT = 0; this.roleTarget = null; this.retreated = false;
    this.accuracy = Math.min(0.78, this.accuracy * TD.acc); this.damage *= TD.dmg;
    this.speed *= TD.speed; this.runSpeed *= TD.speed;
    this.maxHp = this.hp;
    this.buildModel();
  }

  buildModel() {
    const M = EnemyMats();
    const v = randi(0, 2), T = this.tier || 0, TM = T ? M['t' + T] : null;
    // per-tier materials (tier 0 keeps the original randomised raider kit)
    const U = TM ? TM.uniform : M.uniforms[v], PA = TM ? TM.pants : M.pants[v], VE = TM ? TM.vest : M.vest;
    const HE = TM ? TM.helmet : M.helmet, BA = TM ? TM.band : M.band;
    const root = new THREE.Group();
    const body = new THREE.Group(); root.add(body);
    const bx = (w, h, d) => roundBoxGeo(w, h, d, Math.min(0.02, Math.min(w, h, d) * 0.3), 0.3);
    const G = Enemy.geo || (Enemy.geo = {
      // capsules along y; arms are built per soldier from shoulder/elbow/hand points
      thigh: new THREE.CapsuleGeometry(0.085, 0.3, 3, 8),
      shin: new THREE.CapsuleGeometry(0.07, 0.3, 3, 8),
      chest: new THREE.CapsuleGeometry(0.17, 0.3, 4, 10),
      shoulder: new THREE.SphereGeometry(0.075, 10, 8),
      hand: new THREE.SphereGeometry(0.048, 8, 6),
      head: new THREE.SphereGeometry(0.115, 14, 10),
      neck: new THREE.CylinderGeometry(0.055, 0.06, 0.1, 8),
      pelvis: new THREE.CylinderGeometry(0.19, 0.18, 0.14, 12),
      handguard: new THREE.CylinderGeometry(0.03, 0.03, 0.26, 8).rotateX(Math.PI / 2),
      barrel: new THREE.CylinderGeometry(0.011, 0.011, 0.18, 6).rotateX(Math.PI / 2),
    });
    // the anime art style builds a different figure on the same skeleton, in the same kit colours
    if (Anime.on) { Anime.build(this, { M, U, PA, VE, HE, BA, TM, T, seed: this.lookSeed(), gun: (torso) => this.buildGun(torso, M) }); return; }
    const add = (parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; parent.add(m); return m;
    };
    // legs
    const legs = [];
    for (const sx of [-1, 1]) {
      const hip = new THREE.Group(); hip.position.set(sx * 0.11, 0.9, 0); body.add(hip);
      add(hip, G.thigh, PA, 0, -0.22, 0);
      const knee = new THREE.Group(); knee.position.set(0, -0.47, 0); hip.add(knee);
      add(knee, bx(0.12, 0.11, 0.05), VE, 0, -0.02, -0.075); // knee pad
      add(knee, G.shin, PA, 0, -0.2, 0);
      add(knee, bx(0.13, 0.1, 0.26), M.boot, 0, -0.38, -0.045);
      add(knee, bx(0.135, 0.03, 0.27), M.gun, 0, -0.44, -0.045); // sole
      legs.push({ hip, knee });
    }
    // torso
    const torso = new THREE.Group(); torso.position.set(0, 0.9, 0); body.add(torso);
    const pel = add(torso, G.pelvis, PA, 0, 0.04, 0); pel.scale.set(1, 1, 0.72);
    add(torso, bx(0.42, 0.05, 0.27), M.boot, 0, 0.1, 0); // belt
    const chest = add(torso, G.chest, U, 0, 0.33, 0); chest.scale.set(1.25, 1, 0.78);
    add(torso, bx(0.45, 0.34, 0.3), VE, 0, 0.34, 0);
    for (const px of [-0.12, 0, 0.12]) add(torso, bx(0.1, 0.12, 0.05), VE, px, 0.25, -0.17); // mag pouches
    add(torso, bx(0.08, 0.1, 0.05), VE, 0.17, 0.43, -0.16); // radio pouch
    add(torso, bx(0.3, 0.3, 0.12), PA, 0, 0.36, 0.2); // pack
    add(torso, G.shoulder, U, 0.24, 0.5, 0);
    add(torso, G.shoulder, U, -0.24, 0.5, 0);
    // head
    const head = new THREE.Group(); head.position.set(0, 0.62, 0); torso.add(head);
    add(head, G.neck, M.skin, 0, 0.03, 0);
    const skull = add(head, G.head, M.mask, 0, 0.17, 0); skull.scale.set(0.95, 1.08, 1);
    if (T < 2) add(head, bx(0.15, 0.045, 0.04), M.skin, 0, 0.19, -0.095); // eye slit
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 8, 0, TAU, 0, Math.PI / 2), HE);
    helmet.position.set(0, 0.22, 0); helmet.scale.set(1.05, 0.9, 1.1); helmet.castShadow = true;
    head.add(helmet);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.162, 0.165, 0.025, 14), HE);
    rim.scale.set(1.05, 1, 1.1); helmet.add(rim);
    // arms: shoulder -> elbow -> hand, with the hands on the rifle's grip and handguard
    const limb = (a, b, r, mat) => {
      const A = new V3(...a), B = new V3(...b);
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, A.distanceTo(B) - r), 3, 8), mat);
      m.position.copy(A).add(B).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new V3(0, 1, 0), B.clone().sub(A).normalize());
      m.castShadow = true; torso.add(m); return m;
    };
    const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    const R = { sh: [0.24, 0.5, 0.02], el: [0.3, 0.3, -0.07], hand: [0.15, 0.3, -0.22] };   // trigger hand on the grip
    const L = { sh: [-0.24, 0.5, 0.02], el: [-0.12, 0.31, -0.33], hand: [0.12, 0.345, -0.6] }; // support hand on the handguard
    for (const A of [R, L]) {
      limb(A.sh, A.el, 0.058, U);
      limb(A.el, A.hand, 0.052, U);
      add(torso, G.hand, M.boot, ...A.hand);
    }
    limb(lerp3(L.sh, L.el, 0.35), lerp3(L.sh, L.el, 0.6), 0.064, BA); // armband
    if (T === 1) {
      add(torso, bx(0.34, 0.3, 0.06), VE, 0, 0.36, -0.2);               // front plate
      add(torso, bx(0.22, 0.08, 0.16), VE, 0, 0.56, -0.08);             // throat guard
      add(head, bx(0.22, 0.06, 0.05), TM.lens, 0, 0.27, -0.13);         // goggles up on the helmet
      add(head, bx(0.26, 0.025, 0.2), TM.band, 0, 0.255, -0.05);        // goggle strap
    } else if (T === 2) {
      add(torso, bx(0.4, 0.36, 0.07), TM.plate, 0, 0.35, -0.2);         // chest plate
      add(torso, bx(0.36, 0.34, 0.05), TM.plate, 0, 0.36, 0.27);        // back plate over the pack
      for (const sx of [-1, 1]) add(torso, bx(0.16, 0.07, 0.2), TM.plate, sx * 0.27, 0.56, 0, 0, 0, sx * -0.35); // pauldrons
      add(head, bx(0.2, 0.05, 0.05), TM.visor, 0, 0.19, -0.105);        // glowing visor
      add(head, bx(0.24, 0.13, 0.03), TM.plate, 0, 0.12, -0.1);          // face guard below it
      const ant = add(torso, new THREE.CylinderGeometry(0.006, 0.008, 0.6, 4), M.gun, -0.11, 0.78, 0.25); // radio antenna
      ant.rotation.z = 0.12;
    }
    const { gun, muzzle } = this.buildGun(torso, M);

    // ~35 parts -> about a dozen draw calls (per animated section, per material)
    if (T === 2) { body.scale.setScalar(1.07); helmet.scale.set(1.12, 1.0, 1.15); }  // bigger and closed helmet
    mergeStatic(root, [helmet]);
    this.mesh = root; this.body = body; this.legs = legs; this.torso = torso; this.head = head;
    this.helmet = helmet; this.muzzle = muzzle; this.gun = gun;
    root.position.copy(this.pos);
    this.g.scene.add(root);
  }

  // the rifle, in the hands: shared by both art styles
  buildGun(torso, M) {
    const G = Enemy.geo;
    const bx = (w, h, d) => roundBoxGeo(w, h, d, Math.min(0.02, Math.min(w, h, d) * 0.3), 0.3);
    const add = (parent, geo, mat, x, y, z, rx = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, 0); m.castShadow = true; parent.add(m); return m;
    };
    const gun = new THREE.Group(); gun.position.set(0.14, 0.38, -0.3); torso.add(gun);
    add(gun, bx(0.055, 0.09, 0.3), M.gun, 0, 0, -0.02);               // receiver
    add(gun, G.handguard, M.gun, 0, 0.005, -0.3);
    add(gun, G.barrel, M.gun, 0, 0.01, -0.5);
    add(gun, bx(0.045, 0.14, 0.06), M.gun, 0, -0.1, -0.08, 0.25);       // magazine
    add(gun, bx(0.035, 0.09, 0.04), M.gun, 0, -0.07, 0.07, -0.3);       // grip
    add(gun, bx(0.045, 0.07, 0.2), M.gun, 0, -0.015, 0.22);             // stock
    add(gun, bx(0.035, 0.04, 0.08), M.gun, 0, 0.065, -0.03);            // optic
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.01, -0.64); gun.add(muzzle);
    // weapon light, only lit on night raids
    const lamp = new THREE.Mesh(Enemy.lampGeo || (Enemy.lampGeo = new THREE.SphereGeometry(0.035, 8, 6)), Enemy.lampMat || (Enemy.lampMat = new THREE.MeshBasicMaterial({ color: 0xfff1c8 })));
    lamp.position.set(0.04, -0.03, -0.42); lamp.visible = !!this.g.nightRaid && this.g.mode === 'raid'; gun.add(lamp);
    return { gun, muzzle };
  }
  // which face and hair this one gets in the anime style: null is anyone's guess, a number is always the same person
  lookSeed() { return null; }

  headY() { return lerp(1.68, 1.18, this.crouch); }

  // hitbox test: returns {t, head} or null
  rayHit(o, d, maxT) {
    if (this.dead) return null;
    const hy = this.headY();
    const n = Enemy._n;
    let best = null;
    const y0 = this.pos.y;
    const hmin = Enemy._a.set(this.pos.x - 0.15, y0 + hy - 0.16, this.pos.z - 0.15);
    const hmax = Enemy._b.set(this.pos.x + 0.15, y0 + hy + 0.15, this.pos.z + 0.15);
    let t = rayBox(o, d, hmin, hmax, maxT, n);
    if (t >= 0) best = { t, head: true };
    const bmin = Enemy._a.set(this.pos.x - 0.3, y0, this.pos.z - 0.3);
    const bmax = Enemy._b.set(this.pos.x + 0.3, y0 + hy - 0.16, this.pos.z + 0.3);
    t = rayBox(o, d, bmin, bmax, maxT, n);
    if (t >= 0 && (!best || t < best.t)) best = { t, head: false };
    return best;
  }

  chest(out) { return out.set(this.pos.x, this.pos.y + this.headY() - 0.5, this.pos.z); }
  // what the kill feed calls this one
  label() { return this.bossName || (this.arch ? ARCH_NAMES[this.arch] : this.tier ? ENEMY_TIERS[this.tier].name : 'HOSTILE'); }

  // a noise worth walking over to (a shot, a crate breaking). Raiders already fighting ignore it.
  hear(pos, level = 1) {
    if (this.dead || this.state === 'combat') return;
    this.sus = Math.max(this.sus, 0.5 * level + 0.1); this.investT = 10; this.investPos.copy(pos); this.path = null; this.repathT = 0;
  }
  // flashbanged: can't see, can't shoot, staggers about
  blind(t) {
    if (this.dead || t <= 0.2) return;
    this.blindT = Math.max(this.blindT, t); this.canSee = false; this.stagger = 1.2; this.reaction = Math.max(this.reaction, t * 0.8);
    this.staggerSide = rnd() < 0.5 ? 1 : -1; this.role = null;
  }
  showIcon(kind) {
    if (!this.icon) {
      const T = Enemy.iconTex || (Enemy.iconTex = ['?', '!'].map((ch, i) => canvasTexture(64, (c, s) => {
        c.font = 'bold 54px Rajdhani, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.lineWidth = 8; c.strokeStyle = 'rgba(0,0,0,0.85)'; c.strokeText(ch, s / 2, s / 2 + 3); c.fillStyle = i ? '#ff4a3a' : '#ffe14a'; c.fillText(ch, s / 2, s / 2 + 3);
      })));
      this.icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: T[0], transparent: true, depthWrite: false }));
      this.icon.scale.set(0.5, 0.5, 1); this.icon.position.y = 2.25; this.mesh.add(this.icon);
    }
    this.icon.visible = !!kind;
    if (kind) this.icon.material.map = Enemy.iconTex[kind === '!' ? 1 : 0];
  }

  takeDamage(amount, head, dir, cause) {
    if (this.dead) return false;
    if (this.puppet) {
      // co-op guest: the host decides what a hit does. Show the flinch now, send the hit.
      this.flinch = 0.18; this.stagger = Math.min(1.2, Math.max(this.stagger, clamp(amount / 45, 0.25, 1.2) * (this.staggerResist || 1)));
      if (dir) this.staggerSide = dir.x * Math.cos(this.yaw) - dir.z * Math.sin(this.yaw) >= 0 ? 1 : -1;
      this.lastHitDir = dir ? dir.clone() : null; this.lastHitHead = head; this.lastHitCause = cause;
      if (this.nid !== undefined && this !== Coop.avatar) Coop.send({ t: 'hit', i: this.nid, d: +amount.toFixed(1), h: head ? 1 : 0, x: dir ? +dir.x.toFixed(2) : 0, z: dir ? +dir.z.toFixed(2) : 1, c: cause });
      return false;
    }
    if (this.armor && !head && cause !== 'takedown') amount *= cause === 'explosive' ? 0.7 : this.armor;   // plates soak body shots
    if (this.blastProof && cause === 'explosive') amount *= 0.25;
    this.hp -= amount; this.sus = 1; this.investT = 0;
    this.flinch = 0.18;
    this.reaction = Math.max(this.reaction, 0.12);
    // hit reaction: stagger away from the shot, harder for big hits and headshots
    const force = clamp(amount / 45 + (head ? 0.5 : 0), 0.25, 1.4) * (this.staggerResist || 1);
    this.stagger = Math.min(1.2, Math.max(this.stagger, force));
    if (dir) {
      // which side the hit came from, in the raider's own frame
      const lx = dir.x * Math.cos(this.yaw) - dir.z * Math.sin(this.yaw);
      this.staggerSide = lx >= 0 ? 1 : -1;
      this.vel.x += dir.x * force * 2.2; this.vel.z += dir.z * force * 2.2;
      if (force > 0.6) this.reaction = Math.max(this.reaction, 0.3 * force);
    }
    // being shot reveals the shooter's position
    this.state = 'combat';
    this.lastSeen.copy(this.g.player.pos);
    this.seenT = Math.min(this.seenT, 0.5);
    this.alertT = 5;
    if (this.hp <= 0) { this.die(dir, head, cause); return true; }
    return false;
  }

  // Death is simulated, not played back: the body is a post that tips the way it was hit and falls
  // under gravity, bounces once if it lands hard, and is thrown clear by an explosion. Legs, torso
  // and head trail behind on damped springs. A clean headshot or a takedown folds at the knees first.
  die(dir, head, cause) {
    this.dead = true; this.deathT = 0;
    if (this.icon) this.icon.visible = false;
    if (this.onDeath) this.onDeath(dir, head, cause);
    dir = dir || new V3(0, 0, 1);
    // the hit direction in the body's own frame
    const lx = dir.x * Math.cos(this.yaw) - dir.z * Math.sin(this.yaw);
    const lz = dir.x * Math.sin(this.yaw) + dir.z * Math.cos(this.yaw);
    const boom = cause === 'explosive', quiet = cause === 'takedown';
    const force = boom ? 3.4 : quiet ? 0.35 : head ? 1.5 : 1;
    const crumple = quiet || (head && !boom && rnd() < 0.55);
    this.rag = {
      ax: 0, az: 0, vx: lz * force * rand(1.5, 2.3) + rand(-0.35, 0.35), vz: -lx * force * rand(1.5, 2.3) + rand(-0.35, 0.35),
      y: 0, vy: boom ? rand(3.2, 5.6) : 0, spin: boom ? rand(-4, 4) : rand(-0.5, 0.5), rest: false, bounce: 0,
      fold: crumple ? 0.32 : 0, sink: 0,
      // where each joint ends up, and how hard it's swinging
      hip: [rand(-0.5, 0.7), rand(-0.5, 0.7)], knee: [rand(0, 1.1), rand(0, 1.1)], twist: rand(-0.6, 0.6), nod: rand(-0.5, 0.4), ph: rand(0, 6),
    };
    this.pushVel = dir.clone().setY(0).multiplyScalar(boom ? 6 : quiet ? 0.2 : 1.2);
    if ((head || cause === 'explosive') && this.helmet && !this.noHelmet && this.helmet.parent === this.head) {
      // helmet pops off
      const hw = new V3(); this.helmet.getWorldPosition(hw);
      this.head.remove(this.helmet);
      this.helmet.position.copy(hw);
      this.helmet.scale.set(1.05, 0.9, 1.1);
      this.g.scene.add(this.helmet);
      this.helmetVel = new V3(dir.x * 3 + rand(-1, 1), rand(3, 5), dir.z * 3 + rand(-1, 1));
      this.helmetSpin = new V3(rand(-10, 10), rand(-10, 10), rand(-10, 10));
    }
  }

  dispose() {
    this.g.scene.remove(this.mesh);
    if (this.helmetVel) this.g.scene.remove(this.helmet);
    this.gone = true;
  }

  updateDeath(dt) {
    this.deathT += dt;
    const r = this.rag, LIM = Math.PI / 2;
    if (r && !r.rest) {
      if (r.fold > 0) {
        // knees give way: the body drops straight down before it topples
        r.fold -= dt; r.sink = Math.min(0.42, r.sink + dt * 1.7);
        r.vx += rand(-1, 1) * dt * 2; r.vz += rand(-1, 1) * dt * 2;
      } else {
        const ang = Math.hypot(r.ax, r.az), sp = Math.hypot(r.vx, r.vz) || 1;
        const ux = ang > 0.02 ? r.ax / ang : r.vx / sp, uz = ang > 0.02 ? r.az / ang : r.vz / sp;
        const torque = (r.y > 0.05 ? 1.5 : 10.5 * Math.sin(Math.min(ang, LIM)) + 0.7);   // gravity pulls harder the further it leans
        r.vx += ux * torque * dt; r.vz += uz * torque * dt;
        r.ax += r.vx * dt; r.az += r.vz * dt;
        const a2 = Math.hypot(r.ax, r.az);
        if (r.y <= 0 && a2 >= LIM) {
          const s = LIM / a2; r.ax *= s; r.az *= s;
          const into = (r.vx * r.ax + r.vz * r.az) / LIM;
          if (into > 2.4 && r.bounce < 2) {
            r.vx *= -0.2; r.vz *= -0.2; r.bounce++;
            const P = this.g.player, sn = Sound.spatial(P.pos, P.yaw, this.pos, 30);
            if (sn.vol > 0.02) Sound.step(0.5 * sn.vol, 'sand', sn.pan);
            this.g.effects.dustKick(this.pos);
          } else { r.vx = r.vz = 0; r.rest = true; }
        }
      }
      if (r.y > 0 || r.vy > 0) {
        r.vy -= 18 * dt; r.y += r.vy * dt; this.mesh.rotation.y += r.spin * dt;
        if (r.y <= 0) { r.y = 0; r.vy = 0; this.g.effects.dustKick(this.pos); }
      }
      const lean = Math.min(1, Math.hypot(r.ax, r.az) / LIM), swing = Math.min(2.5, Math.hypot(r.vx, r.vz)) * 0.22;
      this.body.rotation.x = r.ax; this.body.rotation.z = r.az;
      this.body.position.y = r.y + 0.12 * lean * lean - r.sink * (1 - lean);
      // limbs trail the fall and settle where they land
      const t = this.deathT * 11 + r.ph;
      for (let i = 0; i < 2; i++) {
        const l = this.legs[i], fold = r.sink / 0.42;
        l.hip.rotation.x = damp(l.hip.rotation.x, lerp(r.hip[i], -1.0, fold * (1 - lean)) + Math.sin(t + i * 2) * swing, 9, dt);
        l.knee.rotation.x = damp(l.knee.rotation.x, lerp(r.knee[i], 1.9, fold * (1 - lean)) + Math.abs(Math.cos(t + i)) * swing, 9, dt);
      }
      this.torso.rotation.y = damp(this.torso.rotation.y, r.twist * lean + Math.sin(t * 0.7) * swing * 0.5, 7, dt);
      this.torso.rotation.x = damp(this.torso.rotation.x, 0.25 * (r.sink / 0.42) * (1 - lean), 7, dt);
      if (this.head) this.head.rotation.x = damp(this.head.rotation.x, r.nod * lean, 6, dt);
    }
    if (this.pushVel) {
      this.pos.addScaledVector(this.pushVel, dt);
      this.pushVel.multiplyScalar(Math.exp(-6 * dt));
      if (this.pos.y < 0.5) this.g.resolveCircle(this.pos, 0.3);
      this.mesh.position.copy(this.pos);
    }
    if (this.helmetVel) {
      const h = this.helmet;
      this.helmetVel.y -= 15 * dt;
      h.position.addScaledVector(this.helmetVel, dt);
      h.rotation.x += this.helmetSpin.x * dt; h.rotation.y += this.helmetSpin.y * dt; h.rotation.z += this.helmetSpin.z * dt;
      if (h.position.y < 0.08) { h.position.y = 0.08; this.helmetVel.multiplyScalar(0.4); this.helmetVel.y = Math.abs(this.helmetVel.y) * 0.5; this.helmetSpin.multiplyScalar(0.5); }
    }
    if (this.deathT > 9) {
      this.mesh.position.y = this.pos.y - (this.deathT - 9) * 0.4;
      if (this.deathT > 10.5) this.dispose();
    }
  }

  update(dt) {
    if (this.dead) { this.updateDeath(dt); return; }
    if (this.puppet) { Coop.puppet(this, dt); return; }
    const g = this.g, P = g.player;
    this.revealT -= dt; this.alertT -= dt; this.flinch -= dt; this.nadeCd -= dt;

    const eye = Enemy._eye.set(this.pos.x, this.pos.y + this.headY() - 0.08, this.pos.z);
    const pEye = P.eyePos;
    const dx = pEye.x - eye.x, dz = pEye.z - eye.z;
    const hd = Math.hypot(dx, dz) || 0.001;
    const dist = Math.hypot(dx, pEye.y - eye.y, dz);

    if (this.blindT > 0) { this.blindT -= dt; this.canSee = false; }
    this.losT -= dt;
    if (this.losT <= 0 && this.blindT <= 0) {
      const step = rand(0.12, 0.25); this.losT = step;
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const dot = (dx * fx + dz * fz) / hd;
      const range = (this.patrol ? 55 : 85) * (this.sightRange || 1) * (g.sightMult || 1) * (typeof Weather !== 'undefined' ? Weather.sight() : 1);
      const los = !P.dead && dist < range && g.sightClear(eye, pEye);
      if (this.patrol && this.state !== 'combat' && this.alertT <= 0) {
        // Not in a fight yet: they have to notice you. Close, in front, standing and running all
        // make that faster; crouching, darkness and distance make it slower. Footsteps carry.
        let rate = 0;
        if (los && (dot > 0.2 || dist < 2)) {
          rate = clamp(2.1 - dist / 20, 0.22, 3.4) * (dot > 0.7 ? 1.25 : 1);
          if (P.crouchT > 0.5) rate *= 0.5;
          if (P.sprinting) rate *= 1.6;
          rate *= Perks.val('stealth');
          if (P.ghost && P.crouchT > 0.5 && dist > 12) rate = 0;   // operator skill: Ghost
        } else if (dist < (P.noise === 2 && !P.ghost ? 12 : P.noise === 2 ? 5.5 : P.noise === 1 ? 5.5 : 0)) rate = 0.8 * Perks.val('stealth');
        this.sus = clamp(this.sus + (rate > 0 ? rate : -0.28) * step, 0, 1);
        if (rate > 0 && this.sus > 0.45 && this.sus < 1) { this.investT = 5; this.investPos.copy(P.pos); }
        this.canSee = this.sus >= 1 && los;
        if (this.sus >= 1 && !los) { this.alertT = 9; this.lastSeen.copy(P.pos); }
      } else {
        const aware = this.state === 'combat' || dist < 9 || dot > 0.25 || this.alertT > 0;
        this.canSee = aware && los;
        if (this.canSee) this.sus = 1;
      }
    }
    if (this.canSee) {
      if (this.seenT > 1.5) this.reaction = rand(0.35, 0.7) * (dist > 30 ? 1.3 : 1) * g.reactionMult * (this.reactMult || 1);
      this.seenT = 0;
      this.lastSeen.copy(P.pos);
      if (this.state !== 'combat') {
        this.state = 'combat'; g.onEnemySpotted(this);
        // a patrol that spots you needs a moment to raise the alarm: drop them first and nobody else knows
        if (this.patrol && this.alarmT <= 0) { this.callT = 1.3; this.alarmT = 20; this.iconT = 1.6; }
      }
    } else this.seenT += dt;
    // accuracy builds while they keep you in sight (about 1.5 s to full) and drains fast once you break it
    this.settle = this.canSee ? Math.min(1, (this.settle || 0) + dt / 1.5) : Math.max(0, (this.settle || 0) - dt * 2);
    this.alarmT -= dt;
    if (this.callT > 0) {
      this.callT -= dt;
      if (this.callT <= 0) {
        const sn = Sound.spatial(P.pos, P.yaw, this.pos, 70); Sound.shout(0.3 + sn.vol * 0.6, sn.pan);
        for (const o of g.enemies) if (o !== this && !o.dead && !o.neutral && o.state !== 'combat' && o.pos.distanceTo(this.pos) < 24) { o.alertT = 12; o.sus = 1; o.lastSeen.copy(P.pos); }
        Squad.callout(g, this, 'Contact! Over here!');
      }
    }
    // the mark over their head: ? while they're working it out, ! when they have
    this.iconT = (this.iconT || 0) - dt;
    const mark = this.iconT > 0 ? '!' : this.state !== 'combat' && this.sus > 0.45 && this.sus < 1 ? '?' : '';
    if (mark !== this.markNow) { this.markNow = mark; this.showIcon(mark); }
    if (this.think && this.think(dt, dist, eye, hd, dx, dz) === true) return;

    let mvx = 0, mvz = 0, speed = 0;
    let faceYaw = null;

    // squad roles (js/squad.js) override the usual behaviour for a few seconds
    if (this.role) {
      this.roleT -= dt;
      if (this.roleT <= 0 || this.state !== 'combat') this.role = null;
    }
    if (this.role === 'retreat' || this.role === 'flank') {
      const tgt = this.roleTarget;
      this.crouchWant = false;
      this.repathT -= dt;
      if (this.repathT <= 0 || !this.path) { this.repathT = 1.2; this.setPath(tgt); }
      const r = this.followPath();
      if (r) { mvx = r.x; mvz = r.z; speed = this.runSpeed * (this.role === 'retreat' ? 1.05 : 0.9); }
      if (Math.hypot(tgt.x - this.pos.x, tgt.z - this.pos.z) < 2.5 || (!r && this.path)) { this.role = null; this.path = null; this.strafeT = 0; }
      if (this.role === 'flank' && this.canSee) { faceYaw = Math.atan2(-dx, -dz); if (dist < 22) this.shootLogic(dt, dist, eye); }
      if (this.role === 'retreat') this.seenT = Math.min(this.seenT, 3);   // still in the fight when they come back
    } else if (this.role === 'suppress' && this.seenT < 6) {
      // hold and keep shooting, even at where the player was last seen
      this.crouchWant = dist > 12;
      const lx = this.lastSeen.x - this.pos.x, lz = this.lastSeen.z - this.pos.z;
      faceYaw = this.canSee ? Math.atan2(-dx, -dz) : Math.atan2(-lx, -lz);
      this.shootLogic(dt, dist, eye, !this.canSee);
    } else if (this.state === 'combat' && this.seenT < 4) {
      if (this.canSee) {
        faceYaw = Math.atan2(-dx, -dz);
        this.strafeT -= dt;
        if (this.strafeT <= 0) {
          this.strafeT = rand(0.9, 2.4);
          this.strafeDir = rnd() < 0.5 ? -1 : 1;
          const r = rnd();
          this.mode = dist > 32 ? 'advance' : dist < 7 ? 'retreat' : r < 0.35 ? 'hold' : r < 0.5 ? 'advance' : 'strafe';
          // specialists: rushers close the distance, shield-bearers walk you down, heavies plant their feet
          if (this.pushes) this.mode = dist > this.pushes ? 'advance' : 'strafe';
          else if (this.plants && dist < 40) this.mode = r < 0.75 ? 'hold' : 'advance';
          this.crouchWant = this.mode === 'hold' && rnd() < 0.6 && !this.plants && !this.pushes;
        }
        const ux = dx / hd, uz = dz / hd;
        speed = this.crouchWant ? 0 : this.pushes && this.mode === 'advance' ? this.runSpeed * (this.pushSpeed || 1) : this.speed;
        if (this.mode === 'advance') {
          // advance along a real path so cover doesn't block us
          this.repathT -= dt;
          if (this.repathT <= 0 || !this.path) { this.repathT = 1; this.setPath(P.pos); }
          const r = this.followPath();
          if (r) { mvx = r.x; mvz = r.z; } else speed = 0;
        } else {
          if (this.mode === 'retreat') { mvx = -ux; mvz = -uz; }
          else if (this.mode === 'strafe') { mvx = -uz * this.strafeDir; mvz = ux * this.strafeDir; }
          // don't walk into walls while strafing
          if (speed > 0 && !g.level.nav.walkableAt(this.pos.x + mvx * 0.8, this.pos.z + mvz * 0.8)) {
            if (this.mode === 'strafe') { this.strafeDir *= -1; mvx = -mvx; mvz = -mvz; }
            if (!g.level.nav.walkableAt(this.pos.x + mvx * 0.8, this.pos.z + mvz * 0.8)) speed = 0;
          }
          this.path = null;
        }
        this.shootLogic(dt, dist, eye);
      } else {
        // move to last known position; maybe toss a grenade
        this.crouchWant = false;
        if (this.nadeCd <= 0 && this.seenT > 1.2 && g.enemyGrenadeCount() < 2) {
          const d2 = this.pos.distanceTo(this.lastSeen);
          if (d2 > 7 && d2 < 26) { this.throwGrenade(this.lastSeen); this.nadeCd = rand(12, 20) * (this.nadeMult || 1); }
        }
        this.repathT -= dt;
        if (this.repathT <= 0 || !this.path) { this.repathT = 1; this.setPath(this.lastSeen); }
        const r = this.followPath();
        if (r) { mvx = r.x; mvz = r.z; speed = this.speed * 1.2; }
      }
    } else {
      // hunt the player down (patrolling raiders only do this while alerted)
      if (this.state === 'combat') { this.state = 'hunt'; if (this.patrol) this.alertT = Math.max(this.alertT, 10); }
      this.crouchWant = false;
      this.repathT -= dt;
      if (this.patrol && this.alertT <= 0 && this.investT > 0) {
        // go and look at whatever that was
        this.investT -= dt;
        if (this.repathT <= 0 || !this.path) { this.repathT = 1.5; this.setPath(this.investPos); }
        const r = this.followPath();
        if (r) { mvx = r.x; mvz = r.z; speed = this.speed * (this.investSpeed || 0.9); }
        else faceYaw = this.yaw + Math.sin(g.time * 1.7 + this.walkPhase) * 0.9 * dt * 3;    // arrived: look around
        if (this.investT <= 0) { this.path = null; this.repathT = 0; }
      } else if (this.patrol && this.alertT <= 0) {
        if (this.repathT <= 0 || !this.path || this.pathI >= this.path.length) {
          this.repathT = rand(6, 10);
          const t = g.level.nav.randomWalkableNear(this.pos.x, this.pos.z, 22);
          this.setPath(t);
        }
        const r = this.followPath();
        if (r) { mvx = r.x; mvz = r.z; speed = this.speed * 0.75; }
      } else if (this.repathT <= 0 || !this.path) {
        this.repathT = rand(1.5, 2.5);
        const target = P.pos.clone().add(this.huntOffset);
        this.setPath(target);
      }
      if (!this.patrol || this.alertT > 0) {
        const r = this.followPath();
        if (r) { mvx = r.x; mvz = r.z; speed = this.runSpeed * (hd > 20 ? 1 : 0.7); }
      }
    }

    if (this.flinch > 0) speed *= 0.3;
    if (this.stagger > 0.35) speed *= 0.25;
    if (this.blindT > 0) { speed = this.speed * 0.5; mvx = Math.sin(g.time * 2.3 + this.walkPhase); mvz = Math.cos(g.time * 1.9 + this.walkPhase); faceYaw = this.yaw + Math.sin(g.time * 5 + this.walkPhase) * dt * 4; }
    this.crouch = damp(this.crouch, this.crouchWant ? 1 : 0, 8, dt);
    if (this.crouch > 0.5) speed *= 0.4;

    // move
    const tvx = mvx * speed, tvz = mvz * speed;
    this.vel.x = damp(this.vel.x, tvx, 8, dt);
    this.vel.z = damp(this.vel.z, tvz, 8, dt);
    // separation from other enemies
    for (const o of g.enemies) {
      if (o === this || o.dead || Math.abs(o.pos.y - this.pos.y) > 1.5) continue;
      const sx = this.pos.x - o.pos.x, sz = this.pos.z - o.pos.z, d2 = sx * sx + sz * sz;
      if (d2 < 0.81 && d2 > 1e-6) { const d = Math.sqrt(d2); this.pos.x += sx / d * (0.9 - d) * 0.5; this.pos.z += sz / d * (0.9 - d) * 0.5; }
    }
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    g.resolveCircle(this.pos, 0.3);
    // keep off the player
    {
      const sx = this.pos.x - P.pos.x, sz = this.pos.z - P.pos.z, d2 = sx * sx + sz * sz;
      if (d2 < 0.49 && d2 > 1e-6 && Math.abs(P.pos.y - this.pos.y) < 1.6) { const d = Math.sqrt(d2); this.pos.x += sx / d * (0.7 - d); this.pos.z += sz / d * (0.7 - d); }
    }

    // stuck detection
    this.stuckCheck -= dt;
    if (this.stuckCheck <= 0) {
      this.stuckCheck = 1;
      if (speed > 0.5 && this.pos.distanceTo(this.lastPos) < 0.3) { this.path = null; this.repathT = 0; this.strafeT = 0; this.huntOffset.set(rand(-8, 8), 0, rand(-8, 8)); }
      this.lastPos.copy(this.pos);
    }

    // facing
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (faceYaw === null && hs > 0.3) faceYaw = Math.atan2(-this.vel.x, -this.vel.z);
    if (faceYaw !== null) this.yaw = dampAngle(this.yaw, faceYaw, this.canSee ? 9 : 6, dt);

    this.animate(dt, hs);
  }

  setPath(target) {
    // at most one A* search per frame across all enemies to avoid hitches
    if (this.g.pathBudget <= 0) { this.repathT = 0; return; }
    this.g.pathBudget--;
    this.path = this.g.level.nav.findPath(this.pos, target);
    this.pathI = 0;
  }

  followPath() {
    if (!this.path || this.pathI >= this.path.length) return null;
    const p = this.path[this.pathI];
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.5) { this.pathI++; return this.followPath(); }
    return { x: dx / d, z: dz / d };
  }

  setRole(role, target, dur) { this.role = role; this.roleTarget = target; this.roleT = dur; this.path = null; this.repathT = 0; }

  shootLogic(dt, dist, eye, blind = false) {
    if (this.reaction > 0) { this.reaction -= dt; return; }
    if (this.stagger > 0.35 || this.blindT > 0) return;
    const P = this.g.player, aim = blind ? this.lastSeen : P.pos;
    const want = Math.atan2(-(aim.x - this.pos.x), -(aim.z - this.pos.z));
    if (Math.abs(angleDiff(this.yaw, want)) > 0.3) return;
    this.shotT -= dt;
    if (this.burstLeft <= 0) {
      this.burstCd -= dt;
      if (this.burstCd <= 0) { this.burstLeft = randi(this.burstLen[0], this.burstLen[1]); this.burstCd = rand(0.5, 1.3) * (this.burstRest || 1); this.burstShot = 0; }
      return;
    }
    if (this.shotT <= 0) {
      this.shotT = rand(this.shotGap[0], this.shotGap[1]);
      this.burstLeft--;
      this.fire(dist, blind);
    }
  }

  // How much of the player a shot from `from` can reach. Head, chest and hips are checked
  // separately and weighted, so ducking behind low cover counts: with only your head showing,
  // f is 0.25. `hit` is a point on what's exposed; `block` one on what the cover is hiding.
  exposure(from) {
    const g = this.g, P = g.player, e = P.eyePos, b = P.pos, h = e.y - b.y;
    const pts = Enemy._exp || (Enemy._exp = [new V3(), new V3(), new V3()]);
    pts[0].set(e.x, e.y - 0.08, e.z);
    pts[1].set(b.x + (e.x - b.x) * 0.6, b.y + h * 0.7, b.z + (e.z - b.z) * 0.6);
    pts[2].set(b.x, b.y + h * 0.45, b.z);
    let f = 0, hit = null, block = null;
    for (let i = 0; i < 3; i++) {
      if (g.lineClear(from, pts[i])) { f += Enemy.EXPOSE_W[i]; if (!hit || i === 1) hit = pts[i]; }
      else if (!block || i === 1) block = pts[i];
    }
    return { f, hit: hit && hit.clone(), block: block && block.clone() };
  }

  fire(dist, blind = false) {
    const g = this.g, P = g.player;
    const mz = Enemy._m; this.muzzle.getWorldPosition(mz);
    if (blind) {
      // suppressing fire at the last place they saw you: it can't hit, but it chews up your cover
      const to = new V3(this.lastSeen.x + rand(-1.2, 1.2), rand(0.6, 1.9), this.lastSeen.z + rand(-1.2, 1.2));
      const dir = to.clone().sub(mz).normalize();
      const res = g.raycastWorld(mz, dir, 120);
      const pt = res ? mz.clone().addScaledVector(dir, res.t) : mz.clone().addScaledVector(dir, 60);
      if (res) { g.effects.impact(pt, res.normal); if (pt.distanceTo(P.pos) < 6) { Sound.impact(0.35); P.shake = Math.max(P.shake, 0.12); } }
      if (rnd() < 0.5) g.effects.tracer(mz, pt, 260, 2.5);
      if (pt.distanceTo(P.pos) < 8 && rnd() < 0.5) Sound.whiz(rand(-0.6, 0.6));
      g.effects.muzzleFlash(mz, rand(0.5, 0.75));
      const sp = Sound.spatial(P.pos, P.yaw, this.pos, 130);
      Sound.gun(this.gunSound, 0.25 + sp.vol * 0.6, sp.pan, sp.dist > 25);
      this.revealT = 1.5; this.recoil = 0.06;
      Bus.emit('efire', this, pt);
      return;
    }
    // sometimes the burst goes at an ally who is in the way instead
    const al = typeof allyTargetFor === 'function' && rnd() < 0.4 ? allyTargetFor(g, this, dist) : null;
    if (al) {
      const to = new V3(al.pos.x + rand(-0.4, 0.4), rand(0.9, 1.5), al.pos.z + rand(-0.4, 0.4));
      if (rnd() < 0.4) g.effects.tracer(mz, to, 260, 2.5);
      g.effects.muzzleFlash(mz, rand(0.5, 0.75));
      const sp = Sound.spatial(P.pos, P.yaw, this.pos, 130);
      Sound.gun(this.gunSound, 0.25 + sp.vol * 0.6, sp.pan, sp.dist > 25);
      this.revealT = 1.5; this.recoil = 0.06;
      Bus.emit('efire', this, to);
      if (rnd() < this.accuracy * 0.8) al.hurt(this.damage * rand(0.85, 1.15), this.pos);
      return;
    }
    let p = this.accuracy * clamp(1.3 - dist / 40, 0.2, 1.15);
    // a shotgun is deadly up close and nearly harmless at range
    const close = this.closeGun ? clamp(1.5 - dist / 9, 0.12, 1.3) : 1;
    if (this.closeGun) p = clamp(this.accuracy * 1.4 * close, 0.05, 0.9);
    p *= 1 - Math.abs(P.lean) * 0.35;          // leaning out shows less of you
    p *= g.diffMods().acc;
    const hs = Math.hypot(P.vel.x, P.vel.z);
    if (hs > 1) p *= 0.75;
    if (P.sprinting) p *= 0.75;
    if (P.crouchT > 0.5) p *= 0.85;
    if (P.slideT > 0) p *= 0.5;
    if (!P.onGround) p *= 0.7;
    if (this.burstShot++ === 0) p *= 0.6; // first shot of a burst is a "ranging" shot
    p *= 0.25 + 0.75 * (this.settle || 0);   // wild at first, steadier the longer they track you
    p *= g.accuracyMult;
    const target = P.eyePos.clone();
    let hit = rnd() < p, cover = null;
    // on target, but is that part of you behind something? Cover takes the shot
    if (hit) { const ex = this.exposure(mz); if (rnd() >= ex.f) { hit = false; cover = ex.block; } else target.copy(ex.hit); }
    if (hit) {
      P.damage(this.damage * rand(0.85, 1.15) * close, this.pos);
    } else if (cover) {
      const dir = cover.clone().sub(mz).normalize(), res = g.raycastWorld(mz, dir, 120);
      if (res) { target.copy(mz).addScaledVector(dir, res.t); g.effects.impact(target, res.normal); } else target.copy(cover);
      Sound.impact(0.45); P.shake = Math.max(P.shake, 0.08);
    } else {
      // near miss: aim offset around the player
      const right = new V3(Math.cos(P.yaw), 0, -Math.sin(P.yaw));
      target.addScaledVector(right, rand(0.5, 1.6) * (rnd() < 0.5 ? -1 : 1));
      target.y += rand(-1.3, 0.5);
      // extend beyond player and find what it hits
      const dir = target.clone().sub(mz).normalize();
      const res = g.raycastWorld(mz, dir, 120);
      if (res) {
        const pt = mz.clone().addScaledVector(dir, res.t);
        g.effects.impact(pt, res.normal);
        if (pt.distanceTo(P.pos) < 5) Sound.impact(0.3);
        target.copy(pt);
      } else target.copy(mz).addScaledVector(dir, 120);
      if (dist > 4 && rnd() < 0.5) Sound.whiz(rand(-0.6, 0.6));
    }
    // keep tracers from passing through the camera
    const toP = P.eyePos.distanceTo(mz);
    const tl = mz.distanceTo(target);
    if (tl > toP - 7) target.sub(mz).setLength(Math.max(1, toP - 7)).add(mz);
    if (rnd() < 0.4 || this.closeGun) g.effects.tracer(mz, target, 260, 2.5);
    g.effects.muzzleFlash(mz, rand(0.5, 0.75) * (this.closeGun ? 1.5 : 1));
    const s = Sound.spatial(P.pos, P.yaw, this.pos, 130);
    Sound.gun(this.gunSound, 0.25 + s.vol * 0.6, s.pan, s.dist > 25);
    this.revealT = 1.5;
    this.recoil = this.closeGun ? 0.16 : 0.06;
    Bus.emit('efire', this, target);
  }

  throwGrenade(target) {
    const g = this.g;
    const from = new V3(this.pos.x, this.pos.y + 1.6, this.pos.z);
    const to = target.clone().add(new V3(rand(-2, 2), 0, rand(-2, 2)));
    const T = clamp(from.distanceTo(to) / 13, 0.7, 1.8);
    const grav = 18;
    const vel = new V3((to.x - from.x) / T, (to.y + 0.1 - from.y + 0.5 * grav * T * T) / T, (to.z - from.z) / T);
    g.spawnGrenade(from, vel, false, rand(2.4, 3.0));
    this.reaction = 0.6;
  }

  animate(dt, hs) {
    const walk = clamp(hs / 3.5, 0, 1.4);
    const ph0 = this.walkPhase;
    this.walkPhase += dt * (4 + hs * 2.2) * (walk > 0.05 ? 1 : 0);
    // boots you can hear coming, if they're close and moving
    if (hs > 1.6 && Math.floor(ph0 / Math.PI) !== Math.floor(this.walkPhase / Math.PI)) {
      const P = this.g.player, d = Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
      if (d < 20) { const s = Sound.spatial(P.pos, P.yaw, this.pos, 22); if (s.vol > 0.03) Sound.step(0.22 * s.vol * (hs > 3.5 ? 1.3 : 0.8), this.g.level.surfaceAt ? this.g.level.surfaceAt(this.pos, null) : 'sand', s.pan); }
    }
    const sw = Math.sin(this.walkPhase) * 0.6 * walk;
    const c = this.crouch;
    this.legs[0].hip.rotation.x = sw - c * 1.2;
    this.legs[1].hip.rotation.x = -sw - c * 0.4;
    this.legs[0].knee.rotation.x = Math.max(0, -Math.cos(this.walkPhase)) * 0.8 * walk + c * 1.8;
    this.legs[1].knee.rotation.x = Math.max(0, Math.cos(this.walkPhase)) * 0.8 * walk + c * 1.1;
    this.torso.position.y = 0.9 - c * 0.42 + Math.abs(Math.cos(this.walkPhase)) * 0.04 * walk;
    this.legs[0].hip.position.y = this.legs[1].hip.position.y = 0.9 - c * 0.42;
    this.legs[0].hip.position.z = -c * 0.1; this.legs[1].hip.position.z = c * 0.15;
    // aim pitch toward player when in combat
    let pitch = 0;
    if (this.canSee) {
      const P = this.g.player;
      const d = Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
      pitch = Math.atan2(P.eyePos.y - (this.pos.y + this.headY()), d);
    }
    this.recoil = Math.max(0, (this.recoil || 0) - dt * 0.6);
    this.stagger = Math.max(0, (this.stagger || 0) - dt * 3.2);
    const sg = this.stagger * this.stagger, side = this.staggerSide || 1;
    this.torso.rotation.x = pitch * 0.6 + (this.flinch > 0 ? 0.2 : 0) + this.recoil - walk * 0.08 + sg * 0.45;
    // a little sway while walking, plus the twist of a hit
    this.torso.rotation.z = Math.sin(this.walkPhase) * 0.035 * walk + sg * 0.35 * side;
    this.torso.rotation.y = Math.sin(this.walkPhase) * 0.06 * walk - sg * 0.5 * side;
    if (this.head) this.head.rotation.set(-sg * 0.4, 0, sg * 0.3 * side);
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.yaw;
  }
}
Enemy._n = new V3(); Enemy._a = new V3(); Enemy._b = new V3(); Enemy._eye = new V3(); Enemy._m = new V3();
// how much each checked part of the player counts toward a hit: head, chest, hips
Enemy.EXPOSE_W = [0.25, 0.45, 0.3];
