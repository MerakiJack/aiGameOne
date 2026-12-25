import './upgrades.js';   // load order: see main.js
import { V3, damp, dampAngle } from './util.js';
import { Enemy, EnemyMats } from './enemies.js';
import { FACTIONS, NPCS, bagAdd, bagCount } from './world.js';
import { bagLimit } from './upgrades.js';
import { Coop } from './coop.js';
import { Models } from './models.js';
// Survivors (talkable NPCs that can turn hostile), loot containers and extraction zones.

export class Survivor extends Enemy {
  constructor(game, id, x, z, opts = {}) {
    Survivor._def = NPCS[id]; Survivor._guard = !!opts.guard;
    super(game, x, z, opts.difficulty || 3);
    const def = NPCS[id];
    this.def = def;
    this.npcId = opts.guard ? null : id;   // guards belong to the faction but can't be talked to
    this.leaderId = id;
    this.faction = def.faction;
    this.isGuard = !!opts.guard;
    this.home = new V3(x, 0, z);
    this.homeYaw = opts.yaw != null ? opts.yaw : def.yaw;
    this.yaw = this.homeYaw;
    this.hostile = false;
    this.hp = def.boss && !opts.guard ? 150 : 110; this.maxHp = this.hp;
    this.accuracy *= def.civilian ? 0.75 : 1;
    this.tagState = '';
    this.makeTag();
  }

  buildModel() {
    super.buildModel();
    const def = Survivor._def, guard = Survivor._guard, M = EnemyMats();
    const S = (c, r = 0.9) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0 });
    const shirt = S(guard ? 0x4a3a30 : def.color), cap = S(def.cap, 0.8);
    const civ = def.civilian && !guard;
    this.mesh.traverse(o => {
      if (!o.isMesh) return;
      if (M.uniforms.includes(o.material)) o.material = shirt;
      else if (civ && o.material === M.vest) o.material = shirt;
      else if (civ && o.material === M.mask) o.material = M.skin;
      else if (o.material === M.band) o.material = cap;
    });
    if (civ) {
      this.helmet.visible = false;
      const hat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.26), cap);
      hat.position.set(0, 0.31, 0); hat.castShadow = true; this.head.add(hat);
      const hair = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.08), S(0x2a2018));
      hair.position.set(0, 0.2, 0.09); this.head.add(hair);
    } else {
      this.helmet.material = cap;
    }
  }

  makeTag() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    this.tagCanvas = c;
    this.tagTex = new THREE.CanvasTexture(c);
    this.tagTex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tagTex, transparent: true, depthWrite: false }));
    sp.scale.set(1.8, 0.45, 1);
    sp.position.y = 2.3;
    this.tag = sp;
    this.mesh.add(sp);
    this.drawTag();
  }

  status() {
    const raid = this.g.raid;
    if (this.hostile || raid.hostile[this.faction]) return 'hostile';
    if (this.captive) return 'friendly';
    if (this.faction === 'dogs' && !raid.parley) return 'wary';
    return 'friendly';
  }

  drawTag() {
    const st = this.status();
    if (st === this.tagState) return;
    this.tagState = st;
    const g = this.tagCanvas.getContext('2d');
    g.clearRect(0, 0, 256, 64);
    const C = this.g.hud.pal(), col = st === 'hostile' ? C.foe : st === 'wary' ? C.wary : '#8fd0ff';
    g.font = 'bold 30px Rajdhani, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.75)';
    const name = this.isGuard ? FACTIONS[this.faction].name.toUpperCase() : this.def.name.toUpperCase();
    g.strokeText(name, 128, 22); g.fillStyle = col; g.fillText(name, 128, 22);
    g.font = '600 20px Rajdhani, Arial, sans-serif';
    const sub = this.guardTitle || (this.isGuard ? 'GUARD' : this.def.title.toUpperCase());
    g.strokeText(sub, 128, 50); g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillText(sub, 128, 50);
    this.tagTex.needsUpdate = true;
  }

  takeDamage(amount, head, dir, cause) {
    if (this.dead) return false;
    if (this.puppet) return Enemy.prototype.takeDamage.call(this, amount, head, dir, cause);   // co-op guest: the host decides
    if (!this.hostile) this.g.raid.onSurvivorAttacked(this);
    const killed = super.takeDamage(amount, head, dir, cause);
    if (killed) this.g.raid.onSurvivorKilled(this);
    return killed;
  }

  update(dt) {
    if (this.dead) { this.tag.visible = false; this.updateDeath(dt); return; }
    if (this.puppet) { Coop.puppet(this, dt); return; }
    if (this.hostile) { this.patrol = false; super.update(dt); this.updateTag(); return; }
    const g = this.g, P = g.player;
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    const wary = this.status() === 'wary';
    let face = this.homeYaw;
    if (!P.dead && d < (wary ? 26 : 9)) face = Math.atan2(-dx, -dz);
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.3;
      const eye = Enemy._eye.set(this.pos.x, this.headY() - 0.08, this.pos.z);
      this.canSee = wary && d < 26 && !P.dead && g.sightClear(eye, P.eyePos);
    }
    this.yaw = dampAngle(this.yaw, face, 5, dt);
    // drift back to post if shoved
    const hx = this.home.x - this.pos.x, hz = this.home.z - this.pos.z, hd = Math.hypot(hx, hz);
    let hs = 0;
    if (hd > 0.5) { const sp = Math.min(1.6, hd); this.pos.x += hx / hd * sp * dt; this.pos.z += hz / hd * sp * dt; hs = sp; }
    {
      const sx = this.pos.x - P.pos.x, sz = this.pos.z - P.pos.z, d2 = sx * sx + sz * sz;
      if (d2 < 0.49 && d2 > 1e-6) { const q = Math.sqrt(d2); this.pos.x += sx / q * (0.7 - q); this.pos.z += sz / q * (0.7 - q); }
    }
    g.resolveCircle(this.pos, 0.3);
    this.crouch = damp(this.crouch, 0, 8, dt);
    this.animate(dt, hs);
    this.updateTag();
  }

  updateTag() {
    const P = this.g.player;
    const d = Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
    this.tag.visible = d < 20;
    if (this.tag.visible) this.drawTag();
  }
}

// ------------------------------------------------------------------ loot containers
export class LootCrate {
  constructor(game, x, z, loot, opts = {}) {
    this.g = game; this.pos = new V3(x, opts.y || 0, z); this.loot = Object.assign({}, loot);
    this.owner = opts.owner || null; this.kind = opts.kind || 'crate'; this.locked = !!opts.locked;
    this.opened = false; this.marked = !!opts.marked; this.label = opts.label || 'SUPPLY CRATE';
    // The containers are Blender models painted in their own colours (js/models.js), so the materials only set the
    // finish. A faction's own crate is the plain crate in brown; an opened lid goes dull.
    const flat = (rough, metal, color = 0xffffff) => Models.flat(color, rough, metal);
    const mats = LootCrate.mats || (LootCrate.mats = {
      crate: flat(0.7, 0.15), owned: flat(0.8, 0), cache: flat(0.9, 0), bag: flat(1, 0), strongbox: flat(0.45, 0.6), drop: flat(0.7, 0),
      stripe: Object.assign(flat(0.6, 0.1), { emissive: new THREE.Color(0x1c1606) }),
      dim: flat(0.9, 0, 0x6a6a6a),
    });
    mats.owned.color.setRGB(1.7, 1.0, 0.72);
    const grp = new THREE.Group();
    const asset = { cache: 'lootcache', bag: 'lootbag', strongbox: 'lootbox', drop: 'lootdrop' }[this.kind] || 'lootcrate';
    const body = new THREE.Mesh(Models.geo(asset, 'body', 'flat'), this.owner ? mats.owned : mats[this.kind] || mats.crate);
    body.castShadow = true; body.receiveShadow = true; grp.add(body);
    // (the lid's pivot is set so that the lift-and-tip of an opened crate leaves its back edge where it was)
    const lid = new THREE.Mesh(Models.geo(asset, 'lid', 'flat'), mats.stripe);
    lid.position.fromArray(Models.pivot(asset, 'lid')); lid.castShadow = true; grp.add(lid);
    this.lid = lid; this.mats = mats;
    grp.position.copy(this.pos);
    grp.rotation.y = opts.yaw || 0;
    game.scene.add(grp);
    this.mesh = grp;
  }
  take(bag) {
    const got = {};
    for (const [k, n] of Object.entries(this.loot)) {
      for (let i = 0; i < n; i++) {
        if (bagCount(bag) >= bagLimit()) break;
        bagAdd(bag, k); bagAdd(got, k); this.loot[k]--;
      }
      if (!this.loot[k]) delete this.loot[k];
    }
    if (!bagCount(this.loot)) {
      this.opened = true; this.marked = false;
      this.lid.material = this.mats.dim;
      this.lid.position.y += 0.25; this.lid.rotation.x = -0.9;
    }
    return got;
  }
  dispose() { this.g.scene.remove(this.mesh); }
}

// ------------------------------------------------------------------ extraction
export class ExtractZone {
  constructor(game, x, z) {
    this.g = game; this.pos = new V3(x, 0, z); this.r = 3.2;
    const ring = new THREE.Mesh(new THREE.RingGeometry(this.r - 0.25, this.r, 40),
      new THREE.MeshBasicMaterial({ color: 0x5dff7a, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.04, z);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(this.r - 0.25, 40),
      new THREE.MeshBasicMaterial({ color: 0x5dff7a, transparent: true, opacity: 0.12, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2; disc.position.set(x, 0.03, z);
    game.scene.add(ring); game.scene.add(disc);
    this.meshes = [ring, disc];
    this.smoke = game.effects.addSmokeColumn(new V3(x, 0, z), [0.35, 0.95, 0.45]);
  }
  inside(p) { return Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < this.r; }
  dispose() { for (const m of this.meshes) this.g.scene.remove(m); this.g.effects.removeSmokeColumn(this.smoke); }
}
