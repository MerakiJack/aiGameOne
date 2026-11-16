import './player.js';   // load order: see main.js
import { V3, clamp, pick, rand, rnd } from './util.js';
import { Sound } from './audio.js';
import { GRENADE_NAMES, GRENADE_TYPES } from './weapons.js';
// Things thrown and dropped in the world: grenades (frag, smoke, flash, fire), ammo and gun pickups.

export const GRENADE_FUSE = { frag: 2.6, smoke: 1.5, flash: 1.7, fire: 9 };
export const GRENADE_CAP = { frag: 4, smoke: 2, flash: 2 };

export class Grenade {
  constructor(game, pos, vel, byPlayer, fuse, kind = 'frag') {
    this.g = game; this.pos = pos.clone(); this.vel = vel.clone(); this.byPlayer = byPlayer; this.fuse = fuse; this.done = false; this.kind = kind;
    const M = Grenade.mats || (Grenade.mats = {
      frag: new THREE.MeshStandardMaterial({ color: 0x3d4a2c, roughness: 0.6 }),
      smoke: new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.5 }),
      flash: new THREE.MeshStandardMaterial({ color: 0xd8d8d2, roughness: 0.35, metalness: 0.5 }),
      fire: new THREE.MeshStandardMaterial({ color: 0x5a3a1c, roughness: 0.4, emissive: 0x802000 }),
      cap: new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.7, roughness: 0.4 }),
    });
    const G = Grenade.geos || (Grenade.geos = { ball: new THREE.SphereGeometry(0.065, 10, 8), can: new THREE.CylinderGeometry(0.045, 0.045, 0.15, 10), cap: new THREE.CylinderGeometry(0.025, 0.025, 0.04, 8) });
    // meshes are pooled per kind: a firefight throws a lot of these
    const pool = Grenade.pool[kind] || (Grenade.pool[kind] = []);
    let m = pool.pop();
    if (!m) {
      m = new THREE.Group();
      const body = new THREE.Mesh(kind === 'frag' ? G.ball : G.can, M[kind]);
      if (kind === 'frag') body.scale.set(1, 1.25, 1);
      body.castShadow = true; m.add(body);
      const cap = new THREE.Mesh(G.cap, M.cap); cap.position.y = 0.09; m.add(cap);
    }
    this.mesh = m; m.position.copy(this.pos); m.visible = true;
    this.spin = new V3(rand(-12, 12), rand(-12, 12), rand(-12, 12));
    game.scene.add(m);
  }
  inSolid(p) {
    const r = 0.07;
    for (const c of this.g.level.colliders) {
      if (p.x + r > c.min.x && p.x - r < c.max.x && p.y + r > c.min.y && p.y - r < c.max.y && p.z + r > c.min.z && p.z - r < c.max.z) return true;
    }
    return false;
  }
  release() { this.done = true; this.g.scene.remove(this.mesh); Grenade.pool[this.kind].push(this.mesh); }
  update(dt) {
    this.fuse -= dt;
    this.vel.y -= 18 * dt;
    let bounced = false;
    for (const ax of ['x', 'y', 'z']) {
      const d = this.vel[ax] * dt;
      this.pos[ax] += d;
      if (this.inSolid(this.pos)) {
        this.pos[ax] -= d;
        this.vel[ax] *= -0.38;
        for (const o of ['x', 'y', 'z']) if (o !== ax) this.vel[o] *= 0.75;
        bounced = true;
      }
    }
    if (this.pos.y < 0.08) {
      this.pos.y = 0.08;
      if (this.vel.y < -1) bounced = true;
      this.vel.y = Math.abs(this.vel.y) * 0.32;
      this.vel.x *= 0.7; this.vel.z *= 0.7;
      if (Math.abs(this.vel.y) < 0.5) this.vel.y = 0;
      this.spin.multiplyScalar(0.8);
    }
    if (bounced && this.vel.length() > 1.5) {
      const s = Sound.spatial(this.g.player.pos, this.g.player.yaw, this.pos, 40);
      Sound.clink(0.4 * s.vol, s.pan);
    }
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.x += this.spin.x * dt; this.mesh.rotation.z += this.spin.z * dt;
    // a bottle of burning fuel breaks on the first thing it hits
    if ((this.kind === 'fire' && bounced) || this.fuse <= 0) {
      const g = this.g;
      this.release();
      if (this.kind === 'smoke') g.addSmoke(this.pos);
      else if (this.kind === 'flash') g.flashBang(this.pos, this.byPlayer);
      else if (this.kind === 'fire') g.addFire(this.pos, 3.2, 7);
      else if (this.ghost) {
        // co-op: a frag that belongs to the other machine. It looks and sounds real here; its owner works out the damage.
        g.effects.explosion(this.pos);
        const P = g.player, s = Sound.spatial(P.pos, P.yaw, this.pos, 200); Sound.explosion(0.35 + s.vol * 0.9, s.pan);
        P.shake = Math.max(P.shake, clamp(1.1 - s.dist / 35, 0, 1));
      } else g.explode(this.pos, 7, 230, this.byPlayer, 'grenade');
    }
  }
}
Grenade.pool = {};

// ammo dropped by a dead raider
export class Pickup {
  constructor(game, pos) {
    this.g = game; this.pos = pos.clone(); this.pos.y = pos.y > 0.5 ? pos.y : 0; this.t = 0; this.done = false;
    let m = Pickup.pool.pop();
    if (!m) {
      m = new THREE.Group();
      const b = new THREE.Mesh(Pickup.geo || (Pickup.geo = new THREE.BoxGeometry(0.42, 0.24, 0.26)), Pickup.mat || (Pickup.mat = new THREE.MeshStandardMaterial({ color: 0x55633a, roughness: 0.7, emissive: 0x1a2208 })));
      b.castShadow = true; m.add(b);
      const l = new THREE.Mesh(Pickup.geo2 || (Pickup.geo2 = new THREE.BoxGeometry(0.43, 0.05, 0.27)), Pickup.mat2 || (Pickup.mat2 = new THREE.MeshStandardMaterial({ color: 0xd9b440, emissive: 0x6a5010 })));
      l.position.y = 0.06; m.add(l);
    }
    m.position.copy(this.pos); m.visible = true;
    this.mesh = m; game.scene.add(m);
  }
  update(dt) {
    this.t += dt;
    this.mesh.position.y = this.pos.y + 0.25 + Math.sin(this.t * 3) * 0.06;
    this.mesh.rotation.y += dt * 1.5;
    const P = this.g.player, A = this.g.arsenal;
    if (!P.dead && Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) < 1.4 && Math.abs(P.pos.y - this.pos.y) < 2) {
      for (const w of A.weapons) w.reserve = Math.min(w.def.maxReserve, w.reserve + w.def.mag);
      this.g.hud.popup('+AMMO', 'ammo');
      // now and then there's a grenade in the pouch too
      if (rnd() < 0.3) {
        const k = pick(GRENADE_TYPES);
        if (A.nades[k] < GRENADE_CAP[k]) { A.nades[k]++; this.g.hud.popup(`+1 ${GRENADE_NAMES[k]}`, 'ammo'); }
      }
      Sound.mech(2600, 0.4, 0.05);
      this.g.hud.ammoDirty = true;
      this.kill();
    }
    if (this.t > 35) this.kill();
  }
  kill() { if (this.done) return; this.done = true; this.g.scene.remove(this.mesh); Pickup.pool.push(this.mesh); }
}
Pickup.pool = [];

// A gun on the ground (dropped by a sniper, a heavy or a rusher). Taking it makes it your main gun
// for the rest of the raid, or the rest of a Survival run.
export class GunPickup {
  constructor(game, pos, key) {
    this.g = game; this.pos = pos.clone(); this.pos.y = pos.y > 0.5 ? pos.y : 0; this.key = key; this.t = 0; this.done = false;
    const mat = GunPickup.mat || (GunPickup.mat = new THREE.MeshStandardMaterial({ color: 0x2c2e31, roughness: 0.5, metalness: 0.7, emissive: 0x151208 }));
    const m = new THREE.Group(), len = key === 'sniper' ? 1.15 : key === 'lmg' ? 1.05 : 0.85;
    const add = (w, h, d, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); b.castShadow = true; m.add(b); };
    add(0.06, 0.09, len * 0.45, 0, 0, 0); add(0.03, 0.03, len * 0.5, 0, 0.01, -len * 0.45); add(0.05, 0.1, len * 0.25, 0, -0.02, len * 0.33); add(0.04, 0.14, 0.07, 0, -0.1, -0.05);
    if (key === 'sniper') add(0.045, 0.045, 0.3, 0, 0.08, -0.05);
    if (key === 'lmg') add(0.1, 0.12, 0.14, -0.07, -0.07, -0.08);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 24), GunPickup.ringMat || (GunPickup.ringMat = new THREE.MeshBasicMaterial({ color: 0xffd34a, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false })));
    ring.rotation.x = -Math.PI / 2; ring.position.y = -0.3;
    this.inner = new THREE.Group(); this.inner.add(...m.children.slice()); this.inner.rotation.z = 0.25;
    this.mesh = new THREE.Group(); this.mesh.add(this.inner); this.mesh.add(ring);
    this.mesh.position.set(this.pos.x, this.pos.y + 0.35, this.pos.z);
    game.scene.add(this.mesh);
  }
  update(dt) { this.t += dt; this.inner.rotation.y += dt * 1.2; if (this.t > 150) this.kill(); }
  near(P) { return !this.done && Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) < 1.7 && Math.abs(P.pos.y - this.pos.y) < 2; }
  take() {
    const g = this.g, old = g.arsenal.weapons[0].def.name;
    if (g.mode === 'raid') g.raid.fieldGun = this.key; else g.survPrimary = this.key;
    g.arsenal.refit(); g.arsenal.switchWeapon(0);
    const w = g.arsenal.weapons[0];
    w.mag = w.def.mag; w.reserve = Math.round(w.def.reserve * 0.5);
    g.hud.popup(`${w.def.name} TAKEN (${old} LEFT BEHIND)`, 'bonus');
    Sound.mech(1500, 0.5, 0.1); g.hud.ammoDirty = true;
    this.kill();
  }
  kill() { if (this.done) return; this.done = true; this.g.scene.remove(this.mesh); this.mesh.traverse(o => { if (o.geometry && o.geometry.type === 'BoxGeometry') o.geometry.dispose(); }); }
}
