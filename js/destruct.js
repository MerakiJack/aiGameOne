import './textures.js';   // load order: see main.js
import { Bus, TAU, V3, rand, rnd } from './util.js';
import { Sound } from './audio.js';
import { Coop } from './coop.js';
import { Models } from './models.js';

// The Blender-made props (js/models.js) carry their shading in vertex colours, so each is drawn with a twin of the
// level's material that has vertex colours switched on. (The level's own boxes have no colours, and a material that
// expects them would draw those black, hence the twin.) Textures are shared; one twin per material, kept for good.
const twins = new WeakMap();
export function vmat(m) {
  let v = twins.get(m);
  if (!v) { v = m.clone(); v.vertexColors = true; v.userData.keep = true; twins.set(m, v); }
  return v;
}
// a model's geometry centred on its own middle height (instances here are placed by their centres)
function centred(asset, tex, sx, sy, h) {
  const g = Models.merged(asset, null, tex).clone(); g.translate(0, -h / 2, 0); g.scale(sx, sy, sx); g.userData = {}; return g;
}
// Things in a map that can be destroyed or opened: wooden crates (cover that splinters), red fuel
// drums (shoot one and it explodes, setting off its neighbours), and the locked storeroom door.
// They are instanced meshes built after the static world, so removing one is cheap.

export const Destruct = {
  CRATE_HP: 130, FUEL_HP: 26,

  build(root, colliders, plan, M) {
    const dyn = { meshes: [], crates: [], barrels: [], door: null, colliders, all: [] };
    const zero = new THREE.Matrix4().makeScale(0, 0, 0), m4 = new THREE.Matrix4();
    const collider = (obj, x, y, z, w, h, d, surf) => {
      const c = { min: new V3(x - w / 2, y, z - d / 2), max: new V3(x + w / 2, y + h, z + d / 2), surf, obj };
      colliders.push(c); obj.c = c; dyn.all.push(obj); return c;
    };
    // ---- wooden crates ----
    const cr = plan.crates || [];
    if (cr.length) {
      const mesh = new THREE.InstancedMesh(centred('crate', 1.2, 1, 1, 1.2), vmat(M.wood), cr.length);
      mesh.castShadow = true; mesh.receiveShadow = true;
      cr.forEach((c, i) => {
        const yaw = (rnd() - 0.5) * 0.12;
        m4.makeRotationY(yaw).setPosition(c.x, c.y + c.s / 2, c.z); mesh.setMatrixAt(i, m4);
        const o = { kind: 'crate', i, mesh, hp: this.CRATE_HP, x: c.x, y: c.y, z: c.z, s: c.s, dead: false };
        collider(o, c.x, c.y, c.z, c.s, c.s, c.s, 'wood'); dyn.crates.push(o);
      });
      mesh.instanceMatrix.needsUpdate = true; mesh.userData.zero = zero;
      root.add(mesh); dyn.meshes.push(mesh);
    }
    // ---- fuel drums ----
    const fb = plan.fuelBarrels || [];
    if (fb.length) {
      const geo = centred('drum', 1, 0.3 / 0.29, 0.92 / 0.88, 0.88);
      const mesh = new THREE.InstancedMesh(geo, vmat(M.fuelRed), fb.length);
      mesh.castShadow = true; mesh.receiveShadow = true;
      // a yellow hazard band so they read as "this one explodes"
      const band = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.306, 0.306, 0.15, 12, 1, true), Destruct.bandMat || (Destruct.bandMat = new THREE.MeshStandardMaterial({ color: 0xe8c22a, roughness: 0.6, emissive: 0x3a2c00 })), fb.length);
      Destruct.bandMat.userData.keep = true;
      fb.forEach(([x, z], i) => {
        m4.makeRotationY(rnd() * TAU).setPosition(x, 0.46, z); mesh.setMatrixAt(i, m4);
        m4.makeTranslation(x, 0.62, z); band.setMatrixAt(i, m4);
        const o = { kind: 'fuel', i, mesh, band, hp: this.FUEL_HP, x, y: 0, z, dead: false };
        collider(o, x, 0, z, 0.6, 0.92, 0.6, 'metal'); dyn.barrels.push(o);
      });
      root.add(mesh); root.add(band); dyn.meshes.push(mesh, band);
    }
    // ---- the storeroom door ----
    const lk = plan.locked;
    if (lk) {
      const w = lk.alongX ? lk.w : 0.14, d = lk.alongX ? 0.14 : lk.w;
      const mat = Destruct.doorMat || (Destruct.doorMat = new THREE.MeshStandardMaterial({ color: 0x4c5a52, roughness: 0.55, metalness: 0.6 }));
      mat.userData.keep = true;
      const grp = new THREE.Group();
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, lk.h, d), mat); slab.position.y = lk.h / 2; slab.castShadow = true; grp.add(slab);
      const lock = new THREE.Mesh(new THREE.BoxGeometry(lk.alongX ? 0.16 : 0.2, 0.22, lk.alongX ? 0.2 : 0.16), Destruct.bandMat || (Destruct.bandMat = new THREE.MeshStandardMaterial({ color: 0xe8c22a, roughness: 0.6, emissive: 0x3a2c00 })));
      lock.position.set(lk.alongX ? 0.6 : lk.nx * 0.08, 1.1, lk.alongX ? lk.nz * 0.08 : 0.6); grp.add(lock);
      grp.position.set(lk.x, 0, lk.z);
      const o = { kind: 'door', mesh: grp, locked: true, x: lk.x, y: 0, z: lk.z, dead: false, hp: 1e9 };
      collider(o, lk.x, 0, lk.z, lk.alongX ? lk.w : 0.3, lk.h, lk.alongX ? 0.3 : lk.w, 'metal');
      dyn.door = o; root.add(grp); dyn.meshes.push(grp);
    }
    return dyn;
  },

  // a bullet, blast or melee hit on a destructible's collider
  hit(obj, dmg, point, dir, byPlayer) {
    if (!obj || obj.dead || obj.kind === 'door') return;
    const g = window.game;
    // co-op guest: the host owns what breaks. Show the chips, send the hit.
    if (typeof Coop !== 'undefined' && Coop.guest && g && g.level.dyn) { Coop.send({ t: 'dhit', i: g.level.dyn.all.indexOf(obj), d: Math.round(dmg) }); if (obj.kind !== 'crate' || !point) return; for (let i = 0; i < 5; i++) g.effects.dust.emit(point.x, point.y, point.z, rand(-1.5, 1.5), rand(0.5, 2.5), rand(-1.5, 1.5), rand(0.4, 0.8), 0.05, 0, 0.5, 0.36, 0.2, 1, 12, 0.6); return; }
    obj.hp -= dmg;
    if (obj.kind === 'crate' && point && g) {
      for (let i = 0; i < 5; i++) g.effects.dust.emit(point.x, point.y, point.z, rand(-1.5, 1.5) - (dir ? dir.x : 0), rand(0.5, 2.5), rand(-1.5, 1.5) - (dir ? dir.z : 0), rand(0.4, 0.8), 0.05, 0, 0.5, 0.36, 0.2, 1, 12, 0.6);
    }
    if (obj.kind === 'fuel' && obj.hp > 0 && g && point) {   // punctured: it hisses and burns before it goes
      if (!obj.fuse) { obj.fuse = true; g.timers.push({ t: rand(1.2, 2.2), fn: () => this.destroy(obj, byPlayer) }); }
    }
    if (obj.hp <= 0) this.destroy(obj, byPlayer);
  },

  destroy(obj, byPlayer) {
    const g = window.game;
    if (!obj || obj.dead || !g || !g.level || !g.level.dyn || !g.level.dyn.all.includes(obj)) return;
    const guest = typeof Coop !== 'undefined' && Coop.guest;
    if (guest && !Coop.applying) return;
    obj.dead = true;
    const L = g.level, cols = L.colliders, k = cols.indexOf(obj.c);
    if (k >= 0) cols.splice(k, 1);
    if (obj.mesh.isInstancedMesh) {
      obj.mesh.setMatrixAt(obj.i, obj.mesh.userData.zero || new THREE.Matrix4().makeScale(0, 0, 0)); obj.mesh.instanceMatrix.needsUpdate = true;
      if (obj.band) { obj.band.setMatrixAt(obj.i, new THREE.Matrix4().makeScale(0, 0, 0)); obj.band.instanceMatrix.needsUpdate = true; }
    } else obj.mesh.visible = false;
    L.nav.refresh(cols, obj.c.min.x, obj.c.min.z, obj.c.max.x, obj.c.max.z);
    const P = g.player, at = new V3(obj.x, obj.y + 0.5, obj.z);
    if (obj.kind === 'crate') {
      for (let i = 0; i < 26; i++) { const a = rand(0, TAU), sp = rand(1, 6); g.effects.dust.emit(obj.x + rand(-0.4, 0.4), obj.y + rand(0.2, 1), obj.z + rand(-0.4, 0.4), Math.cos(a) * sp, rand(1, 5), Math.sin(a) * sp, rand(0.6, 1.3), rand(0.04, 0.09), 0, 0.5, 0.36, 0.2, 1, 14, 0.5); }
      g.effects.dustKick(at);
      const s = Sound.spatial(P.pos, P.yaw, at, 60); Sound.woodBreak(0.3 + s.vol * 0.7, s.pan);
      g.alertEnemies(at, 18);
      // anything stacked on it comes down too
      for (const o of L.dyn.crates) if (!o.dead && o.y > obj.y + 0.1 && Math.abs(o.x - obj.x) < 1 && Math.abs(o.z - obj.z) < 1) g.timers.push({ t: 0.12, fn: () => this.destroy(o, byPlayer) });
      Bus.emit('destroyed', obj, byPlayer);
    } else if (obj.kind === 'fuel') {
      if (!guest) g.explode(new V3(obj.x, 0.5, obj.z), 6.5, 240, byPlayer, 'barrel');   // (a guest is sent the blast separately)
      Bus.emit('destroyed', obj, byPlayer);
    }
  },

  // an explosion: damage everything breakable in range (drums chain a moment later)
  blast(pos, radius, dmg, byPlayer) {
    const g = window.game, dyn = g && g.level && g.level.dyn;
    if (!dyn) return;
    for (const o of dyn.all) {
      if (o.dead || o.kind === 'door') continue;
      const d = Math.hypot(o.x - pos.x, o.y + 0.5 - pos.y, o.z - pos.z);
      if (d > radius) continue;
      const amount = dmg * Math.pow(1 - d / radius, 0.6);
      if (o.kind === 'fuel') { if (amount > 10 && !o.fuse) { o.fuse = true; g.timers.push({ t: rand(0.12, 0.35), fn: () => this.destroy(o, byPlayer) }); } }
      else this.hit(o, amount, null, null, byPlayer);
    }
  },

  // punctured drums burn; the flare stack burns all the time
  update(g, dt) {
    const dyn = g.level && g.level.dyn; if (!dyn) return;
    this.t = (this.t || 0) - dt;
    if (this.t > 0) return;
    this.t = 0.05;
    for (const o of dyn.barrels) {
      if (o.dead || !o.fuse) continue;
      g.effects.glow.emit(o.x + rand(-0.1, 0.1), 0.95, o.z + rand(-0.1, 0.1), rand(-0.4, 0.4), rand(1.5, 3), rand(-0.4, 0.4), rand(0.2, 0.4), rand(0.2, 0.35), 0.5, 1, rand(0.4, 0.6), 0.15, 0.9, -1, 2);
    }
    const f = g.level.flare;
    if (f) for (let i = 0; i < 2; i++) g.effects.glow.emit(f.x + rand(-0.2, 0.2), f.y, f.z + rand(-0.2, 0.2), rand(0.3, 1.4), rand(2.5, 5), rand(-0.5, 0.5), rand(0.5, 0.9), rand(0.9, 1.5), 1.2, 1, rand(0.45, 0.65), 0.15, 0.85, -1.5, 1.5);
  },

  // the storeroom: needs a key
  openDoor(g) {
    const dyn = g.level.dyn, o = dyn && dyn.door;
    if (!o || o.dead) return false;
    o.dead = true; o.locked = false;
    const k = g.level.colliders.indexOf(o.c); if (k >= 0) g.level.colliders.splice(k, 1);
    g.level.nav.refresh(g.level.colliders, o.c.min.x, o.c.min.z, o.c.max.x, o.c.max.z);
    // swing it open: slide the slab aside against the wall
    const lk = g.level.locked, ax = lk.nz, az = -lk.nx;
    o.mesh.position.set(lk.x + ax * (lk.w - 0.1) + lk.nx * 0.12, 0, lk.z + az * (lk.w - 0.1) + lk.nz * 0.12);
    Sound.mech(700, 0.7, 0.3);
    Bus.emit('doorOpened', g);
    return true;
  },
};
