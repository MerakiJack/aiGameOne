import './input.js';   // load order: see main.js
import { Bus, V3, clamp, damp, lerp, rand, smooth } from './util.js';
import { Sound } from './audio.js';
import { Perks } from './progress.js';
import { IS_TOUCH } from './touch.js';
import { Pad } from './gamepad.js';
import { AimAssist } from './aimassist.js';
import { Op } from './operator.js';
// The player: looking, moving, leaning, climbing over cover, ladders, health and armour.

export class Player {
  constructor(game) {
    this.g = game;
    this.pos = new V3(); this.vel = new V3(); this.eyePos = new V3();
    this.slideDir = new V3();
    this.reset(new V3());
  }
  reset(start) {
    this.pos.copy(start); this.vel.set(0, 0, 0);
    this.yaw = 0; this.pitch = 0; this.recoilRecover = 0;
    this.height = 1.8; this.crouched = false; this.crouchT = 0;
    this.onGround = true; this.maxHealth = 100; this.speedMult = 1; this.health = 100; this.lastHurt = 99; this.dead = false; this.deathT = 0;
    this.armor = 0; this.maxArmor = 100;
    this.sprinting = false; this.sprintCancel = 0; this.slideT = 0;
    this.bobT = 0; this.lastStep = 0; this.shake = 0; this.roll = 0; this.heartT = 0; this.landT = 0;
    this.lean = 0; this.leanOff = 0;                 // -1 left .. 1 right, and the sideways offset actually applied
    this.ladder = null; this.ladderCd = 0;
    this.mantleT = 0; this.mantle = null;
    this.noise = 0;                                  // 0 silent, 1 walking, 2 running (what raiders can hear)
    this.blindT = 0; this.secondWind = false; this.invulnT = 0; this.downed = null;
    this.surface = 'sand';
    this.eyePos.set(start.x, 1.62, start.z);
  }

  collide(x, y, z, h, r = 0.35) {
    for (const c of this.g.level.colliders) {
      if (x + r > c.min.x && x - r < c.max.x && z + r > c.min.z && z - r < c.max.z && y + h > c.min.y && y < c.max.y) return c;
    }
    return null;
  }

  moveAndCollide(dt) {
    const p = this.pos, v = this.vel, h = this.height, R = 0.35;
    for (const axis of ['x', 'z']) {
      const dv = v[axis] * dt;
      if (dv === 0) continue;
      p[axis] += dv;
      for (let iter = 0; iter < 3; iter++) {
        const c = this.collide(p.x, p.y, p.z, h);
        if (!c) break;
        if (this.onGround && c.max.y - p.y < 0.45 && !this.collide(p.x, c.max.y + 0.01, p.z, h)) { p.y = c.max.y; break; }
        if (dv > 0) p[axis] = c.min[axis] - R - 0.001; else p[axis] = c.max[axis] + R + 0.001;
        v[axis] = 0;
      }
    }
    // enemies are solid
    for (const e of this.g.actors()) {
      if (e.dead) continue;
      const dx = p.x - e.pos.x, dz = p.z - e.pos.z, d2 = dx * dx + dz * dz;
      if (d2 < 0.42 && d2 > 1e-6 && Math.abs(p.y - e.pos.y) < 1.6) { const d = Math.sqrt(d2); p.x += dx / d * (0.65 - d); p.z += dz / d * (0.65 - d); }
    }
    const vy0 = v.y;
    p.y += v.y * dt;
    const wasGround = this.onGround;
    this.onGround = false;
    const c = this.collide(p.x, p.y, p.z, h);
    if (c) {
      if (v.y <= 0) { p.y = c.max.y; this.onGround = true; this.standOn = c; }
      else p.y = c.min.y - h - 0.001;
      v.y = 0;
    }
    if (p.y <= 0) { p.y = 0; v.y = 0; this.onGround = true; this.standOn = null; }
    if (this.onGround && !wasGround && vy0 < -4) {
      this.landT = Math.min(1, -vy0 / 12); Sound.step(0.45, this.surface); this.noise = 2;
      // a long drop hurts (house roofs are safe; warehouse roofs and container stacks sting)
      if (vy0 < -13.5) this.damage((-vy0 - 13.5) * 7, this.pos, true);
    }
  }

  // ---- climbing over low cover ----
  // Looks for something 0.5-1.75 m high right in front. Thin things (barriers, sandbags, a single
  // crate) are vaulted to the far side; anything deeper is climbed onto.
  tryMantle() {
    const g = this.g, p = this.pos;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    let c = null;
    for (const r of [0.55, 0.8]) { c = this.collide(p.x + fx * r, p.y + 0.5, p.z + fz * r, 0.6, 0.12); if (c) break; }
    if (!c) return false;
    const top = c.max.y, rise = top - p.y;
    if (rise < 0.5 || rise > 1.75 || c.min.y > p.y + 0.6) return false;
    // how far to the other side?
    let far = 0;
    for (let d = 0.6; d <= 2.6; d += 0.2) {
      const qx = p.x + fx * d, qz = p.z + fz * d;
      if (!this.collide(qx, p.y + 0.05, qz, 1.15, 0.3) && !(qx > c.min.x - 0.3 && qx < c.max.x + 0.3 && qz > c.min.z - 0.3 && qz < c.max.z + 0.3)) { far = d; break; }
    }
    let to, arc, crouchEnd = false;
    if (far && far < 2.3) { to = new V3(p.x + fx * far, p.y, p.z + fz * far); arc = rise + 0.3; crouchEnd = !!this.collide(to.x, to.y, to.z, 1.8, 0.3); }
    else {
      const d = 0.95, tx = p.x + fx * d, tz = p.z + fz * d;
      if (this.collide(tx, top + 0.02, tz, 1.15, 0.3)) return false;
      to = new V3(tx, top, tz); arc = 0.12; crouchEnd = !!this.collide(tx, top + 0.02, tz, 1.8, 0.3);
    }
    if (this.collide(p.x, p.y + 0.05, p.z, rise + 1.2, 0.3) && rise > 1.2) return false;   // no headroom to start
    this.mantle = { from: p.clone(), to, arc, crouchEnd, dur: 0.3 + rise * 0.14 };
    this.mantleT = this.mantle.dur;
    this.slideT = 0; this.sprinting = false; this.vel.set(0, 0, 0);
    Sound.swoosh(); this.noise = Math.max(this.noise, 1);
    if (g.arsenal) g.arsenal.reloading = false;
    return true;
  }
  updateMantle(dt) {
    const m = this.mantle;
    this.mantleT -= dt;
    const k = clamp(1 - this.mantleT / m.dur, 0, 1), e = smooth(k);
    // up first, then across
    const up = smooth(clamp(k * 1.7, 0, 1)), fw = smooth(clamp((k - 0.25) / 0.75, 0, 1));
    this.pos.x = lerp(m.from.x, m.to.x, fw); this.pos.z = lerp(m.from.z, m.to.z, fw);
    this.pos.y = lerp(m.from.y, m.to.y, up) + Math.sin(e * Math.PI) * m.arc * (m.to.y > m.from.y + 0.3 ? 0.4 : 1);
    if (this.mantleT <= 0) {
      this.pos.copy(m.to); this.mantle = null; this.onGround = true; this.vel.set(0, 0, 0);
      if (m.crouchEnd) this.crouched = true;
      Sound.step(0.3, this.surface);
    }
  }

  // ---- ladders ----
  findLadder() {
    const p = this.pos;
    for (const L of this.g.level.ladders || []) {
      const dx = p.x - L.x, dz = p.z - L.z;
      const out = dx * L.nx + dz * L.nz, side = Math.abs(dx * L.nz - dz * L.nx);
      if (side < 0.55 && out > -0.3 && out < 0.95 && p.y >= L.y0 - 0.1 && p.y <= L.y1 + 0.3) return L;
    }
    return null;
  }
  updateLadder(dt, fz, jump) {
    const L = this.ladder, p = this.pos;
    // W climbs the way you're looking: up, unless you're looking well down
    const dir = this.pitch < -0.55 ? -1 : 1;
    this.vel.set(0, fz * dir * 3.3, 0);
    p.x = damp(p.x, L.x + L.nx * 0.48, 14, dt); p.z = damp(p.z, L.z + L.nz * 0.48, 14, dt);
    p.y += this.vel.y * dt;
    this.onGround = false;
    if (Math.abs(fz) > 0.1) { this.bobT += dt * 5.5; const st = Math.floor(this.bobT / Math.PI); if (st !== this.lastStep) { this.lastStep = st; Sound.step(0.22, 'metal'); this.noise = Math.max(this.noise, 1); } }
    if (p.y >= L.y1) {            // step off onto the roof
      p.set(L.x - L.nx * 0.75, L.y1, L.z - L.nz * 0.75); this.ladder = null; this.ladderCd = 0.5; this.onGround = true; this.vel.set(0, 0, 0);
    } else if (p.y <= L.y0) { p.y = L.y0; this.ladder = null; this.ladderCd = 0.4; }
    else if (jump) { this.ladder = null; this.ladderCd = 0.6; this.vel.set(L.nx * 3.5, 2.5, L.nz * 3.5); }
  }

  update(dt, inp) {
    const g = this.g, ars = g.arsenal, set = g.settings;
    if (this.dead) { this.updateDead(dt); return; }
    this.noise = 0; this.invulnT -= dt; this.ladderCd -= dt;
    // ---- look ----
    const sens = set.sens * 0.0022 * lerp(1, ars.w.def.adsSens || 0.55, smooth(ars.adsT)) * AimAssist.before(g, dt);
    this.yaw -= inp.mdx * sens;
    this.pitch -= inp.mdy * sens * (set.invertY ? -1 : 1);
    AimAssist.after(g, dt, inp);
    if (ars.sinceShot > 0.12 && this.recoilRecover > 0) {
      const r = Math.min(this.recoilRecover, this.recoilRecover * (1 - Math.exp(-9 * dt)) + 0.02 * dt);
      this.pitch -= r; this.recoilRecover -= r;
    }
    if (ars.sinceShot < 0.12) this.recoilRecover = Math.min(this.recoilRecover, 0.12);
    this.pitch = clamp(this.pitch, -1.5, 1.5);

    // ---- intent ----
    const fx = clamp((inp.key('KeyD') ? 1 : 0) - (inp.key('KeyA') ? 1 : 0) + inp.moveX, -1, 1);
    const fz = clamp((inp.key('KeyW') ? 1 : 0) - (inp.key('KeyS') ? 1 : 0) + inp.moveY, -1, 1);
    const moveMag = Math.min(1, Math.hypot(fx, fz));
    const jump = inp.pressed.has('Space');
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);

    if (this.mantle) this.updateMantle(dt);
    else if (this.ladder) this.updateLadder(dt, fz, jump);
    else {
      this.sprintCancel -= dt;
      const wantSprint = !this.downed && (inp.key('ShiftLeft') || inp.key('ShiftRight') || inp.touchSprint) && fz > 0 && this.sprintCancel <= 0 && !inp.mouse[2] && !ars.reloading;
      if (wantSprint && this.crouched && this.slideT <= 0 && this.canStand()) this.crouched = false;
      this.sprinting = wantSprint && !this.crouched && this.slideT <= 0;

      const crouchKey = inp.pressed.has('KeyC') || inp.pressed.has('ControlLeft');
      if (crouchKey) {
        const hs = Math.hypot(this.vel.x, this.vel.z);
        if (this.sprinting && this.onGround && hs > 5) {
          this.slideT = 0.8;
          this.slideDir.set(this.vel.x, 0, this.vel.z).normalize();
          this.crouched = true; this.sprinting = false;
          Sound.swoosh();
        } else if (set.holdCrouch) this.crouched = true;
        else if (this.crouched) { if (this.canStand()) this.crouched = false; }
        else this.crouched = true;
      }
      // hold-to-crouch: stand up when the key is let go
      if (set.holdCrouch && this.crouched && this.slideT <= 0 && !inp.key('KeyC') && !inp.key('ControlLeft') && !IS_TOUCH && !Pad.active && this.canStand()) this.crouched = false;
      if (jump && !this.downed) {
        if (this.crouched && this.slideT <= 0) { if (this.canStand()) this.crouched = false; }
        else if (this.onGround && !(fz > 0.2 && this.tryMantle())) {
          this.vel.y = 6.6; this.onGround = false;
          if (this.slideT > 0) { this.slideT = 0; if (this.canStand()) this.crouched = false; }
        }
      }

      if (this.downed) { this.crouched = true; this.sprinting = false; this.slideT = 0; }   // crawling
      // ---- velocity ----
      let wx = cy * fx - sy * fz, wz = -sy * fx - cy * fz;
      const wl = Math.hypot(wx, wz); if (wl > 0) { wx *= moveMag / wl; wz *= moveMag / wl; }
      let speed = this.sprinting ? 7.4 : this.crouched ? 2.7 : 4.7;
      speed *= lerp(1, 0.62, smooth(ars.adsT)) * this.speedMult * (ars.w.def.moveMult || 1) * (1 - Math.abs(this.lean) * 0.35) * (this.downed ? 0.45 : 1);
      if (this.slideT > 0) {
        this.slideT -= dt;
        const s = 3 + 8 * clamp(this.slideT / 0.8, 0, 1);
        this.vel.x = this.slideDir.x * s; this.vel.z = this.slideDir.z * s;
      } else {
        const acc = this.onGround ? 12 : 2.5;
        this.vel.x = damp(this.vel.x, wx * speed, acc, dt);
        this.vel.z = damp(this.vel.z, wz * speed, acc, dt);
      }
      this.vel.y -= 21 * dt;
      this.height = this.crouched ? 1.15 : 1.8;
      if (!this.mantle) this.moveAndCollide(dt);
      // grab a ladder by walking into it (or stepping off a roof edge above one)
      if (this.ladderCd <= 0 && !this.mantle) {
        const L = this.findLadder();
        if (L) {
          const toward = -(wx * L.nx + wz * L.nz);
          const atTop = this.pos.y > L.y1 - 0.4;
          if ((!atTop && toward > 0.3 && moveMag > 0.2) || (atTop && !this.onGround && this.vel.y < 0)) { this.ladder = L; this.slideT = 0; this.sprinting = false; this.crouched = false; if (atTop) this.pos.y = Math.min(this.pos.y, L.y1 - 0.25); }
        }
      }
    }

    // ---- lean ----
    const wantLean = this.sprinting || this.mantle || this.ladder ? 0 : (inp.key('KeyX') ? 1 : 0) - (inp.key('KeyZ') ? 1 : 0);
    this.lean = damp(this.lean, wantLean, 11, dt);
    if (Math.abs(this.lean) < 0.002) this.lean = 0;

    // ---- camera / bob ----
    this.crouchT = damp(this.crouchT, this.slideT > 0 ? 1.3 : this.crouched ? 1 : 0, 12, dt);
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && this.slideT <= 0) this.bobT += dt * hs * 1.75;
    const stepPhase = Math.floor(this.bobT / Math.PI);
    if (this.onGround) this.surface = g.level.surfaceAt ? g.level.surfaceAt(this.pos, this.standOn) : 'sand';
    if (stepPhase !== this.lastStep && !this.ladder) { this.lastStep = stepPhase; if (hs > 1 && this.onGround) Sound.step(this.sprinting ? 0.32 : this.crouched ? 0.1 : 0.2, this.surface); }
    if (this.onGround && hs > 1.2) this.noise = Math.max(this.noise, this.sprinting || this.slideT > 0 ? 2 : this.crouched ? 0 : 1);
    // crouched, your eyes (0.9 m) are below a sandbag line (0.95 m), so ducking behind one hides you
    const eyeH = lerp(1.62, 0.9, Math.min(this.crouchT, 1)) - Math.max(0, this.crouchT - 1) * 0.6;
    this.landT = damp(this.landT, 0, 8, dt);
    const calm = set.reduceShake ? 0 : 1;
    const bobAmp = clamp(hs / 5, 0, 1.5) * (1 - smooth(ars.adsT) * 0.8) * (this.onGround ? 1 : 0) * calm;
    // lean: slide the eye sideways, as far as there's room
    let off = this.lean * 0.55;
    if (off) {
      const ey = this.pos.y + eyeH - 0.15;
      for (let k = 0; k < 5 && this.collide(this.pos.x + cy * off, ey, this.pos.z - sy * off, 0.3, 0.16); k++) off *= 0.6;
    }
    this.leanOff = off;
    this.eyePos.set(this.pos.x + cy * off, this.pos.y + eyeH - Math.abs(off) * 0.12, this.pos.z - sy * off);
    const cam = g.camera;
    cam.position.copy(this.eyePos);
    cam.position.y += Math.abs(Math.sin(this.bobT)) * 0.045 * bobAmp - this.landT * 0.12 * (set.reduceShake ? 0.3 : 1);
    cam.position.x += cy * Math.sin(this.bobT) * 0.025 * bobAmp;
    cam.position.z += -sy * Math.sin(this.bobT) * 0.025 * bobAmp;
    this.roll = damp(this.roll, -fx * 0.012 * calm + (this.slideT > 0 ? 0.06 : 0) - this.lean * 0.17, 8, dt);
    this.shake = Math.max(0, this.shake - dt * 1.6);
    const sh = this.shake * this.shake * (set.reduceShake ? 0.25 : 1);
    cam.rotation.set(this.pitch + rand(-1, 1) * sh * 0.08, this.yaw + rand(-1, 1) * sh * 0.08, this.roll + rand(-1, 1) * sh * 0.05, 'YXZ');

    // ---- health regen (difficulty and mutators decide how fast) ----
    const D = g.diffMods();
    this.lastHurt += dt; this.blindT = Math.max(0, this.blindT - dt);
    if (!g.mut('noregen') && this.lastHurt > D.regenDelay * Perks.val('regenDelay') && this.health < this.maxHealth) this.health = Math.min(this.maxHealth, this.health + D.regen * Op.regenMult() * dt);
    if (this.health < 35) {
      this.heartT -= dt;
      if (this.heartT <= 0) { this.heartT = 0.85; Sound.heartbeat(); }
    }
  }

  canStand() { return !this.collide(this.pos.x, this.pos.y, this.pos.z, 1.8, 0.3); }

  // `force`: damage that ignores god mode, armour and difficulty (falls, abandoning a raid)
  damage(amt, from, force = false) {
    const g = this.g;
    if (this.dead || g.state !== 'playing') return;
    if (this.downed) { if (!force) { if (!g.cheats.god) Op.downHit(this, amt, from); return; } this.downed = null; }
    if (g.cheats.god && !force) { g.hud.damageFrom(from); return; }   // cheat: hits register but do nothing
    if (!force) {
      if (this.invulnT > 0) return;
      amt *= g.diffMods().dmg * (g.mut('glass') ? 1.5 : 1);
      if (this.armor > 0) { const ab = Math.min(this.armor, amt * 0.6); this.armor -= ab; amt -= ab; if (this.armor <= 0.5) { this.armor = 0; g.hud.popup('ARMOUR PLATE BROKEN', 'warn'); Sound.clink(0.5); } }
    }
    this.health -= amt;
    this.lastHurt = 0;
    Pad.rumble(clamp(amt / 40, 0.3, 1), 0.4, 180);
    // bigger hits rock the camera harder, and tip it away from the shooter
    this.shake = Math.max(this.shake, clamp(0.25 + amt / 60, 0.3, 0.75));
    if (!g.settings.reduceShake) this.pitch += rand(0.005, 0.02) * (1 + amt / 20);
    if (from && !g.settings.reduceShake) { const side = Math.cos(this.yaw) * (from.x - this.pos.x) - Math.sin(this.yaw) * (from.z - this.pos.z); this.roll += clamp(-side * 0.02, -0.06, 0.06); }
    g.hud.damageFrom(from);
    Sound.hurt();
    Bus.emit('playerHurt', amt, from);
    if (this.health < 30) g.streak = 0;
    if (this.health <= 0) {
      // perk: once per raid, a killing blow leaves you standing
      if (!force && Perks.has('secondwind') && !this.secondWind) { this.secondWind = true; this.health = 12; this.invulnT = 1.2; g.hud.banner('SECOND WIND', 'That should have killed you. It won\'t work twice.', 2.5); return; }
      if (!force && Op.tryDown(this)) return;   // a self-revive kit
      this.health = 0; this.die();
    }
  }

  die() {
    this.dead = true; this.deathT = 0; this.ladder = null; this.mantle = null; this.lean = 0;
    this.g.onPlayerDeath();
  }

  updateDead(dt) {
    this.deathT += dt;
    const k = smooth(this.deathT / 1.0);
    const cam = this.g.camera;
    cam.position.set(this.pos.x, this.pos.y + lerp(1.62, 0.3, k), this.pos.z);
    cam.rotation.set(lerp(this.pitch, 0.35, k), this.yaw, lerp(0, 1.2, k), 'YXZ');
  }
}
