'use strict';
// Main game: input, player controller, HUD, waves, killstreaks, render loop

// ------------------------------------------------------------------ Input
class Input {
  constructor(game) {
    this.g = game;
    this.keys = new Set(); this.pressed = new Set();
    this.mouse = [false, false, false]; this.mousePressed = [false, false, false];
    this.mdx = 0; this.mdy = 0; this.wheel = 0;
    this.moveX = 0; this.moveY = 0; this.touchSprint = false; // analog stick (touch)
    addEventListener('keydown', e => {
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('mousedown', e => {
      if (e.button > 2) return;
      this.mouse[e.button] = true; this.mousePressed[e.button] = true;
    });
    addEventListener('mouseup', e => { if (e.button <= 2) this.mouse[e.button] = false; });
    addEventListener('mousemove', e => {
      if (this.g.state !== 'playing') return;
      // ignore the occasional huge spike some browsers emit on lock
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mdx += e.movementX; this.mdy += e.movementY;
    });
    addEventListener('wheel', e => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('blur', () => { this.keys.clear(); this.mouse.fill(false); });
  }
  key(c) { return this.keys.has(c); }
  endFrame() { this.pressed.clear(); this.mousePressed.fill(false); this.mdx = this.mdy = 0; this.wheel = 0; }
}

// ------------------------------------------------------------------ Player
class Player {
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
    this.sprinting = false; this.sprintCancel = 0; this.slideT = 0;
    this.bobT = 0; this.lastStep = 0; this.shake = 0; this.roll = 0; this.heartT = 0; this.landT = 0;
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
      if (d2 < 0.42 && d2 > 1e-6) { const d = Math.sqrt(d2); p.x += dx / d * (0.65 - d); p.z += dz / d * (0.65 - d); }
    }
    const vy0 = v.y;
    p.y += v.y * dt;
    const wasGround = this.onGround;
    this.onGround = false;
    const c = this.collide(p.x, p.y, p.z, h);
    if (c) {
      if (v.y <= 0) { p.y = c.max.y; this.onGround = true; }
      else p.y = c.min.y - h - 0.001;
      v.y = 0;
    }
    if (p.y <= 0) { p.y = 0; v.y = 0; this.onGround = true; }
    if (this.onGround && !wasGround && vy0 < -4) { this.landT = Math.min(1, -vy0 / 12); Sound.step(0.45); }
  }

  update(dt, inp) {
    const g = this.g, ars = g.arsenal;
    if (this.dead) { this.updateDead(dt); return; }
    // ---- look ----
    const sens = g.settings.sens * 0.0022 * lerp(1, ars.w.def.adsSens || 0.55, smooth(ars.adsT)) * AimAssist.before(g, dt);
    this.yaw -= inp.mdx * sens;
    this.pitch -= inp.mdy * sens;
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
    this.sprintCancel -= dt;
    const wantSprint = (inp.key('ShiftLeft') || inp.key('ShiftRight') || inp.touchSprint) && fz > 0 && this.sprintCancel <= 0 && !inp.mouse[2] && !ars.reloading;
    if (wantSprint && this.crouched && this.slideT <= 0 && this.canStand()) this.crouched = false;
    this.sprinting = wantSprint && !this.crouched && this.slideT <= 0;

    if (inp.pressed.has('KeyC') || inp.pressed.has('ControlLeft')) {
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (this.sprinting && this.onGround && hs > 5) {
        this.slideT = 0.8;
        this.slideDir.set(this.vel.x, 0, this.vel.z).normalize();
        this.crouched = true; this.sprinting = false;
        Sound.swoosh();
      } else if (this.crouched) { if (this.canStand()) this.crouched = false; }
      else this.crouched = true;
    }
    if (inp.pressed.has('Space')) {
      if (this.crouched && this.slideT <= 0) { if (this.canStand()) this.crouched = false; }
      else if (this.onGround) {
        this.vel.y = 6.6; this.onGround = false;
        if (this.slideT > 0) { this.slideT = 0; if (this.canStand()) this.crouched = false; }
      }
    }

    // ---- velocity ----
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = cy * fx - sy * fz, wz = -sy * fx - cy * fz;
    const wl = Math.hypot(wx, wz); if (wl > 0) { wx *= moveMag / wl; wz *= moveMag / wl; }
    let speed = this.sprinting ? 7.4 : this.crouched ? 2.7 : 4.7;
    speed *= lerp(1, 0.62, smooth(ars.adsT)) * this.speedMult;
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
    this.moveAndCollide(dt);

    // ---- camera / bob ----
    this.crouchT = damp(this.crouchT, this.slideT > 0 ? 1.3 : this.crouched ? 1 : 0, 12, dt);
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && this.slideT <= 0) this.bobT += dt * hs * 1.75;
    const stepPhase = Math.floor(this.bobT / Math.PI);
    if (stepPhase !== this.lastStep) { this.lastStep = stepPhase; if (hs > 1 && this.onGround) Sound.step(this.sprinting ? 0.32 : this.crouched ? 0.1 : 0.2); }
    const eyeH = lerp(1.62, 1.02, Math.min(this.crouchT, 1)) - Math.max(0, this.crouchT - 1) * 0.6;
    this.landT = damp(this.landT, 0, 8, dt);
    const bobAmp = clamp(hs / 5, 0, 1.5) * (1 - smooth(ars.adsT) * 0.8) * (this.onGround ? 1 : 0);
    this.eyePos.set(this.pos.x, this.pos.y + eyeH, this.pos.z);
    const cam = g.camera;
    cam.position.copy(this.eyePos);
    cam.position.y += Math.abs(Math.sin(this.bobT)) * 0.045 * bobAmp - this.landT * 0.12;
    cam.position.x += cy * Math.sin(this.bobT) * 0.025 * bobAmp;
    cam.position.z += -sy * Math.sin(this.bobT) * 0.025 * bobAmp;
    this.roll = damp(this.roll, -fx * 0.012 + (this.slideT > 0 ? 0.06 : 0), 8, dt);
    this.shake = Math.max(0, this.shake - dt * 1.6);
    const sh = this.shake * this.shake;
    cam.rotation.set(this.pitch + rand(-1, 1) * sh * 0.08, this.yaw + rand(-1, 1) * sh * 0.08, this.roll + rand(-1, 1) * sh * 0.05, 'YXZ');

    // ---- health regen ----
    this.lastHurt += dt;
    if (this.lastHurt > 3.6 && this.health < this.maxHealth) this.health = Math.min(this.maxHealth, this.health + 38 * dt);
    if (this.health < 35) {
      this.heartT -= dt;
      if (this.heartT <= 0) { this.heartT = 0.85; Sound.heartbeat(); }
    }
  }

  canStand() { return !this.collide(this.pos.x, this.pos.y, this.pos.z, 1.8, 0.3); }

  damage(amt, from, force = false) {
    if (this.dead || this.g.state !== 'playing') return;
    if (this.g.cheats.god && !force) { this.g.hud.damageFrom(from); return; }   // cheat: hits register but do nothing
    this.health -= amt;
    this.lastHurt = 0;
    Pad.rumble(clamp(amt / 40, 0.3, 1), 0.4, 180);
    // bigger hits rock the camera harder, and tip it away from the shooter
    this.shake = Math.max(this.shake, clamp(0.25 + amt / 60, 0.3, 0.75));
    this.pitch += rand(0.005, 0.02) * (1 + amt / 20);
    if (from) { const side = Math.cos(this.yaw) * (from.x - this.pos.x) - Math.sin(this.yaw) * (from.z - this.pos.z); this.roll += clamp(-side * 0.02, -0.06, 0.06); }
    this.g.hud.damageFrom(from);
    Sound.hurt();
    if (this.health < 30) this.g.streak = 0;
    if (this.health <= 0) { this.health = 0; this.die(); }
  }

  die() {
    this.dead = true; this.deathT = 0;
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

// ------------------------------------------------------------------ Grenades & pickups
class Grenade {
  constructor(game, pos, vel, byPlayer, fuse) {
    this.g = game; this.pos = pos.clone(); this.vel = vel.clone(); this.byPlayer = byPlayer; this.fuse = fuse; this.done = false;
    const m = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), Grenade.mat || (Grenade.mat = new THREE.MeshStandardMaterial({ color: 0x3d4a2c, roughness: 0.6 })));
    body.scale.set(1, 1.25, 1); body.castShadow = true; m.add(body);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.04, 8), new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.7, roughness: 0.4 }));
    cap.position.y = 0.09; m.add(cap);
    this.mesh = m; m.position.copy(this.pos);
    this.spin = new V3(rand(-12, 12), rand(-12, 12), rand(-12, 12));
    game.scene.add(m);
    this.beepT = 0;
  }
  inSolid(p) {
    const r = 0.07;
    for (const c of this.g.level.colliders) {
      if (p.x + r > c.min.x && p.x - r < c.max.x && p.y + r > c.min.y && p.y - r < c.max.y && p.z + r > c.min.z && p.z - r < c.max.z) return true;
    }
    return false;
  }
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
    if (this.fuse <= 0) {
      this.done = true;
      this.g.scene.remove(this.mesh);
      this.g.explode(this.pos, 7, 230, this.byPlayer, 'grenade');
    }
  }
}

class Pickup {
  constructor(game, pos) {
    this.g = game; this.pos = pos.clone(); this.pos.y = 0; this.t = 0; this.done = false;
    const m = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.26), Pickup.mat || (Pickup.mat = new THREE.MeshStandardMaterial({ color: 0x55633a, roughness: 0.7, emissive: 0x1a2208 })));
    b.castShadow = true; m.add(b);
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.05, 0.27), Pickup.mat2 || (Pickup.mat2 = new THREE.MeshStandardMaterial({ color: 0xd9b440, emissive: 0x6a5010 })));
    l.position.y = 0.06; m.add(l);
    m.position.copy(this.pos);
    this.mesh = m; game.scene.add(m);
  }
  update(dt) {
    this.t += dt;
    this.mesh.position.y = 0.25 + Math.sin(this.t * 3) * 0.06;
    this.mesh.rotation.y += dt * 1.5;
    const P = this.g.player;
    if (!P.dead && Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) < 1.4) {
      for (const w of this.g.arsenal.weapons) w.reserve = Math.min(w.def.maxReserve, w.reserve + w.def.mag);
      this.g.hud.popup('+AMMO', 'ammo');
      Sound.mech(2600, 0.4, 0.05);
      this.g.hud.ammoDirty = true;
      this.kill();
    }
    if (this.t > 35) this.kill();
  }
  kill() { this.done = true; this.g.scene.remove(this.mesh); }
}

// ------------------------------------------------------------------ HUD
class HUD {
  constructor(game) {
    this.g = game;
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'), crosshair: $('crosshair'), hit: $('hitmarker'), vignette: $('vignette'), blood: $('blood'),
      dmg: $('dmgIndicators'), wave: $('waveLabel'), enemies: $('enemyCount'), score: $('score'), scoreLbl: $('scoreLbl'),
      points: $('points'), feed: $('killfeed'), banner: $('banner'), bannerBig: $('bannerBig'), bannerSmall: $('bannerSmall'),
      mm: $('minimap'), wname: $('weaponName'), mag: $('mag'), reserve: $('reserve'), nades: $('nades'),
      streak: $('streak'), prompt: $('prompt'), subtitle: $('subtitle'), nadeInd: $('nadeIndicators'), lowAmmo: $('lowAmmo'), reloadBar: $('reloadBar'),
    };
    this.mmCtx = this.el.mm.getContext('2d');
    this.ammoDirty = true;
    this.hmT = 0; this.bannerT = 0; this.dmgList = [];
    this.nadeEls = [];
    for (let i = 0; i < 4; i++) {
      const d = document.createElement('div'); d.className = 'nadeInd'; d.innerHTML = '<div class="icon">✹</div>';
      this.el.nadeInd.appendChild(d); this.nadeEls.push(d);
    }
    this.lastScore = -1; this.lastWave = ''; this.lastEnemies = '';
  }

  reset() {
    this.el.feed.innerHTML = ''; this.el.points.innerHTML = ''; this.el.dmg.innerHTML = '';
    this.dmgList = []; this.ammoDirty = true; this.bannerT = 0; this.el.banner.classList.remove('show');
    this.subT = 0; this.el.subtitle.classList.remove('show');
  }

  weaponChanged() { this.ammoDirty = true; }

  subtitle(who, text, dur = 3.5) {
    this.el.subtitle.innerHTML = `<b>${esc(who)}</b> ${esc(text)}`;
    this.el.subtitle.classList.add('show');
    this.subT = dur;
  }

  hitmarker(kill, head) {
    this.hmT = kill ? 0.3 : 0.15;
    this.el.hit.className = 'show' + (kill ? ' kill' : '') + (head ? ' head' : '');
  }

  popup(text, cls = '') {
    const d = document.createElement('div');
    d.className = 'pop ' + cls; d.textContent = text;
    this.el.points.appendChild(d);
    setTimeout(() => d.remove(), 1400);
    while (this.el.points.children.length > 5) this.el.points.firstChild.remove();
  }

  feed(html) {
    const d = document.createElement('div');
    d.className = 'feedItem'; d.innerHTML = html;
    this.el.feed.prepend(d);
    setTimeout(() => d.classList.add('fade'), 4000);
    setTimeout(() => d.remove(), 5000);
    while (this.el.feed.children.length > 5) this.el.feed.lastChild.remove();
  }

  banner(big, small, dur = 3) {
    this.el.bannerBig.textContent = big; this.el.bannerSmall.textContent = small;
    this.el.banner.classList.remove('show'); void this.el.banner.offsetWidth;
    this.el.banner.classList.add('show');
    this.bannerT = dur;
  }

  damageFrom(pos) {
    const d = document.createElement('div');
    d.className = 'dmg';
    this.el.dmg.appendChild(d);
    this.dmgList.push({ el: d, pos: pos.clone(), t: 1.6 });
    if (this.dmgList.length > 6) { const o = this.dmgList.shift(); o.el.remove(); }
  }

  screenAngle(pos) {
    const P = this.g.player;
    const dx = pos.x - P.pos.x, dz = pos.z - P.pos.z;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    return Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
  }

  update(dt) {
    const g = this.g, P = g.player, A = g.arsenal, w = A.w, el = this.el;
    // crosshair
    const fovR = THREE.MathUtils.degToRad(g.camera.fov);
    const focal = (innerHeight / 2) / Math.tan(fovR / 2);
    const gap = Math.max(4, Math.tan(A.spread(P)) * focal);
    el.crosshair.style.setProperty('--gap', gap.toFixed(1) + 'px');
    const chVis = A.adsT < 0.5 && A.sprintT < 0.5 && !P.dead;
    el.crosshair.style.opacity = chVis ? 1 : 0;
    if (A.scoped !== this.lastScoped) { this.lastScoped = A.scoped; document.getElementById('scopeOv').classList.toggle('on', A.scoped); }
    // hitmarker
    if (this.hmT > 0) { this.hmT -= dt; if (this.hmT <= 0) el.hit.className = ''; }
    // vignette / blood
    const hurt = clamp(1 - P.health / 100, 0, 1);
    el.blood.style.opacity = (Math.pow(hurt, 0.9) * 0.95).toFixed(3);
    el.vignette.style.opacity = (0.35 + hurt * 0.4).toFixed(3);
    const sat = P.health < 60 ? lerp(0.25, 1, P.health / 60) : 1;
    const f = sat < 0.99 ? `saturate(${sat.toFixed(2)})` : '';
    if (f !== this.lastFilter) { g.renderer.domElement.style.filter = f; this.lastFilter = f; }
    // ammo
    if (this.ammoDirty) {
      this.ammoDirty = false;
      el.wname.textContent = w.def.name;
      el.mag.textContent = w.mag;
      el.reserve.textContent = w.reserve;
      el.mag.classList.toggle('low', w.mag <= Math.ceil(w.def.mag * 0.25));
      el.nades.innerHTML = '<span class="nadeIcon"></span>'.repeat(A.grenades) || '<span class="none">NO FRAGS</span>';
    }
    let lowTxt = '';
    if (A.reloading) lowTxt = 'RELOADING';
    else if (w.mag === 0 && w.reserve === 0) lowTxt = 'NO AMMO';
    else if (w.mag <= Math.ceil(w.def.mag * 0.25)) lowTxt = w.reserve > 0 ? (Pad.active ? 'PRESS X TO RELOAD' : IS_TOUCH ? 'TAP AMMO TO RELOAD' : 'PRESS R TO RELOAD') : 'LOW AMMO';
    if (lowTxt !== this.lastLow) { el.lowAmmo.textContent = lowTxt; el.lowAmmo.className = lowTxt ? 'show' + (lowTxt === 'RELOADING' ? ' rl' : '') : ''; this.lastLow = lowTxt; }
    // score / wave (or raid status)
    const raid = g.mode === 'raid' ? g.raid : null;
    const sc = raid ? `${bagCount(raid.bag)}/${bagLimit()}` : g.score.toLocaleString();
    if (sc !== this.lastScore) { el.score.textContent = sc; this.lastScore = sc; el.scoreLbl.textContent = raid ? 'BAG' : 'SCORE'; }
    const wl = raid ? `DAY ${World.s.day}` : g.wave ? 'WAVE ' + g.wave : 'GET READY';
    if (wl !== this.lastWave) { el.wave.textContent = wl; this.lastWave = wl; }
    let et;
    if (raid) {
      et = raid.exfilZone ? `EXTRACTING ${Math.max(0, raid.extractTime - raid.extractT).toFixed(1)}s` : Tower.status(raid) || 'REACH A GREEN FLARE TO EXTRACT';
    } else {
      const remaining = g.waveState === 'active' ? g.toSpawn + g.enemies.filter(e => !e.dead).length : 0;
      et = g.waveState === 'active' ? `HOSTILES ${remaining}` : `NEXT WAVE ${Math.ceil(g.intermission)}`;
    }
    if (et !== this.lastEnemies) { el.enemies.textContent = et; this.lastEnemies = et; }
    // streak panel
    const parts = [];
    if (g.uavT > 0) parts.push(`<div class="sk on">UAV ONLINE <b>${Math.ceil(g.uavT)}</b></div>`);
    if (g.airstrikes > 0) parts.push(`<div class="sk ready">AIRSTRIKE x${g.airstrikes} <b>${Pad.active ? '[LB]' : IS_TOUCH ? '' : '[F]'}</b></div>`);
    if (raid) {
      for (const jid of World.activeJobs()) {
        const J = JOBS[jid], st = World.s.jobs[jid];
        let prog;
        if (J.need) prog = Object.entries(J.need).map(([k, q]) => `${Math.min(q, raid.bag[k] || 0)}/${q} ${ITEMS[k].name}`).join(', ');
        else prog = st.killsDone ? 'done, report to Vex' : `${raid.jobKills}/${J.kills} kills`;
        parts.push(`<div class="sk job">${J.title.toUpperCase()} <span>${prog}</span></div>`);
      }
      for (const m of Missions.active()) parts.push(`<div class="sk job">${esc(m.title.toUpperCase())} <span>${esc(Missions.progress(m, raid))}</span></div>`);
      if (World.s.bounty) parts.push(`<div class="sk warnTxt">BOUNTY ON YOU <span>${NPCS[World.s.bounty.by].name}</span></div>`);
      if (raid.bag.medkit && P.health < 70) parts.push(`<div class="sk">MEDKIT x${raid.bag.medkit} <span>${Pad.active ? '[D-PAD UP]' : IS_TOUCH ? 'tap HEAL' : '[H]'}</span></div>`);
    }
    if (g.cheats.god) parts.push('<div class="sk warnTxt">GOD MODE</div>');
    const nextAt = g.streak < 3 ? 3 : g.streak < 6 ? 6 : Math.ceil((g.streak + 1) / 3) * 3;
    parts.push(`<div class="sk">STREAK ${g.streak} <span>→ ${nextAt % 6 === 0 ? 'AIRSTRIKE' : 'UAV'} @${nextAt}</span></div>`);
    const sh = parts.join('');
    if (sh !== this.lastStreak) { el.streak.innerHTML = sh; this.lastStreak = sh; }
    // prompt
    let pr = '';
    const rs = g.level.resupply;
    if (raid) {
      const t = g.interactTarget;
      if (t && t.passive) pr = esc(t.text);
      else if (t) pr = `${useHint()}: ${esc(t.text)}${t.theft ? ' <span class="warnTxt">(THEFT)</span>' : ''}`;
      if (raid.checkpointLeft !== null) {
        const warn = `<span class="warnTxt">RUST DOGS: TALK OR LEAVE (${Math.ceil(raid.checkpointLeft)})</span>`;
        pr = pr ? `${warn}<br>${pr}` : warn;
      }
    } else if (g.gunOffer) pr = `NEW GUN: <b>${esc(WEAPONS[g.gunOffer].name)}</b> · ${useHint()} TO SWAP FOR YOUR ${esc(A.weapons[0].def.name)} <span class="warnTxt">(UNTIL NEXT WAVE)</span>`;
    else if (Math.hypot(P.pos.x - rs.x, P.pos.z - rs.z) < 2.6) pr = g.resupplyCd > 0 ? `RESUPPLY RECHARGING ${Math.ceil(g.resupplyCd)}s` : `${useHint()} TO RESUPPLY`;
    if (pr !== this.lastPrompt) { el.prompt.innerHTML = pr; el.prompt.style.opacity = pr ? 1 : 0; this.lastPrompt = pr; }
    // damage indicators
    for (let i = this.dmgList.length - 1; i >= 0; i--) {
      const d = this.dmgList[i];
      d.t -= dt;
      if (d.t <= 0) { d.el.remove(); this.dmgList.splice(i, 1); continue; }
      d.el.style.transform = `rotate(${this.screenAngle(d.pos)}rad)`;
      d.el.style.opacity = Math.min(1, d.t / 0.6);
    }
    // grenade indicators
    let ni = 0;
    for (const gr of g.grenades) {
      if (ni >= this.nadeEls.length) break;
      const dd = gr.pos.distanceTo(P.pos);
      if (dd > 8 || P.dead) continue;
      const e = this.nadeEls[ni++];
      e.style.display = 'block';
      e.style.transform = `rotate(${this.screenAngle(gr.pos)}rad)`;
      e.firstChild.style.transform = `rotate(${-this.screenAngle(gr.pos)}rad)`;
      e.classList.toggle('close', dd < 4.5);
    }
    for (; ni < this.nadeEls.length; ni++) this.nadeEls[ni].style.display = 'none';
    // banner
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) el.banner.classList.remove('show'); }
    if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) el.subtitle.classList.remove('show'); }
    this.drawMinimap();
  }

  drawMinimap() {
    const g = this.g, P = g.player, c = this.mmCtx, W = this.el.mm.width;
    const S = g.level.mapScale, viewR = 38, scale = (W / 2) / viewR;
    c.save();
    c.clearRect(0, 0, W, W);
    c.beginPath(); c.arc(W / 2, W / 2, W / 2 - 2, 0, TAU); c.clip();
    c.fillStyle = '#1a1d18'; c.fillRect(0, 0, W, W);
    c.translate(W / 2, W / 2);
    c.rotate(P.yaw);
    c.scale(scale / S, scale / S);
    c.translate(-(P.pos.x + 50) * S, -(P.pos.z + 50) * S);
    c.drawImage(g.level.mapCanvas, 0, 0);
    const rs = g.level.resupply;
    if (g.mode === 'raid') {
      const raid = g.raid, at = (p) => [(p.x + 50) * S, (p.z + 50) * S];
      for (const z of raid.zones) {
        const [x, y] = at(z.pos);
        c.fillStyle = 'rgba(93,255,122,0.35)'; c.beginPath(); c.arc(x, y, z.r * S, 0, TAU); c.fill();
        c.strokeStyle = '#5dff7a'; c.lineWidth = 3; c.stroke();
      }
      for (const cr of raid.crates) {
        if (cr.opened) continue;
        const [x, y] = at(cr.pos);
        const near = Math.hypot(cr.pos.x - P.pos.x, cr.pos.z - P.pos.z) < 16;
        if (cr.isCache || cr.lostGear) { c.fillStyle = '#ffd34a'; c.beginPath(); c.arc(x, y, 7, 0, TAU); c.fill(); c.strokeStyle = '#000'; c.lineWidth = 2; c.stroke(); }
        else if (cr.marked) { c.strokeStyle = '#ffd34a'; c.lineWidth = 3; c.strokeRect(x - 6, y - 6, 12, 12); }
        else if (near && !cr.owner) { c.fillStyle = 'rgba(255,211,74,0.7)'; c.fillRect(x - 3, y - 3, 6, 6); }
      }
      if (g.level.tower && Tower.stage() < 5) {
        const [x, y] = at(g.level.tower);
        c.fillStyle = '#e8f0ff'; c.beginPath(); c.moveTo(x, y - 11); c.lineTo(x + 8, y + 8); c.lineTo(x - 8, y + 8); c.closePath(); c.fill();
      }
      for (const o of raid.objectives) {
        const [x, y] = at(o.pos);
        c.strokeStyle = '#ffc23a'; c.lineWidth = 3; c.beginPath(); c.moveTo(x, y - 9); c.lineTo(x + 9, y); c.lineTo(x, y + 9); c.lineTo(x - 9, y); c.closePath(); c.stroke();
      }
      for (const sv of g.survivors) {
        if (sv.dead) continue;
        const st = sv.status();
        c.fillStyle = st === 'hostile' ? '#ff3b2f' : st === 'wary' ? '#ffb347' : sv.ally ? '#7dffb0' : '#4fb4ff';
        const [x, y] = at(sv.pos);
        c.beginPath(); c.arc(x, y, sv.isGuard ? 4 : 6, 0, TAU); c.fill();
      }
    } else {
      // resupply marker
      c.fillStyle = '#7fd36a';
      c.fillRect((rs.x + 50) * S - 4, (rs.z + 50) * S - 4, 8, 8);
    }
    // enemies
    const uav = g.uavT > 0;
    for (const e of g.enemies) {
      if (e.dead) continue;
      if (!uav && e.revealT <= 0 && !e.marked && !e.bounty && !(e.tier && g.mode === 'raid' && Upg.lvl('S3') >= 2)) continue;
      c.fillStyle = e.marked ? '#ffc23a' : e.bounty ? '#ff8a1e' : '#ff3b2f';
      c.beginPath(); c.arc((e.pos.x + 50) * S, (e.pos.z + 50) * S, 5, 0, TAU); c.fill();
    }
    for (const gr of g.grenades) {
      c.fillStyle = '#ffb347';
      c.beginPath(); c.arc((gr.pos.x + 50) * S, (gr.pos.z + 50) * S, 3.5, 0, TAU); c.fill();
    }
    if (g.strikeMarker) {
      c.strokeStyle = '#ff5040'; c.lineWidth = 3;
      c.beginPath(); c.arc((g.strikeMarker.x + 50) * S, (g.strikeMarker.z + 50) * S, 18, 0, TAU); c.stroke();
    }
    c.restore();
    // view cone + player arrow
    c.save();
    c.translate(W / 2, W / 2);
    const fov = THREE.MathUtils.degToRad(g.camera.fov) * g.camera.aspect * 0.5;
    const grd = c.createRadialGradient(0, 0, 0, 0, 0, W / 2);
    grd.addColorStop(0, 'rgba(255,255,255,0.22)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = grd;
    c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, W / 2, -Math.PI / 2 - fov / 2, -Math.PI / 2 + fov / 2); c.closePath(); c.fill();
    c.fillStyle = '#ffe36e';
    c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 6); c.lineTo(0, 3); c.lineTo(-5, 6); c.closePath(); c.fill();
    c.restore();
    // ring + compass N
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 2;
    c.beginPath(); c.arc(W / 2, W / 2, W / 2 - 2, 0, TAU); c.stroke();
    // world north (-z) after the map is rotated by yaw
    const nx = W / 2 + Math.sin(P.yaw) * (W / 2 - 12);
    const ny = W / 2 - Math.cos(P.yaw) * (W / 2 - 12);
    c.fillStyle = '#fff'; c.font = 'bold 12px Rajdhani, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('N', nx, ny);
  }
}

// ------------------------------------------------------------------ Game
class GameApp {
  constructor() {
    this.state = 'menu';
    this.time = 0;
    this.settings = { sens: 1, vol: 0.7 };
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem('iv_settings') || '{}')); } catch (e) { /* ignore */ }
    try { this.best = +localStorage.getItem('iv_best') || 0; } catch (e) { this.best = 0; }

    const renderer = new THREE.WebGLRenderer({ antialias: !Post.supported(), powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // AgX handles bright sun and highlights more naturally than ACES (less orange, less clipping)
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.autoClear = false;
    renderer.info.autoReset = false;
    document.getElementById('game').appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    const horizon = 0xd8c3a0;
    // exponential haze: barely there across the compound, thick by the far dunes
    scene.fog = new THREE.FogExp2(horizon, 0.0058);
    scene.background = new THREE.Color(horizon);
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(78, innerWidth / innerHeight, 0.1, 900);
    this.camera.rotation.order = 'YXZ';

    // sky dome: a three-colour gradient with a haze band, a real (very bright) sun disc and glow
    // for the bloom to pick up, sun-lit drifting clouds, and stars at night
    const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      defines: { OCT: IS_TOUCH ? 3 : 5 },
      uniforms: {
        top: { value: new THREE.Color(0x3f74b8) }, mid: { value: new THREE.Color(0x9fbcd8) }, bot: { value: new THREE.Color(horizon) },
        sunDir: { value: new V3(0.55, 0.45, -0.7).normalize() }, sunColor: { value: new THREE.Color(1, 0.9, 0.75) },
        cloudLit: { value: new THREE.Color(1.5, 1.45, 1.35) }, cloudDark: { value: new THREE.Color(0.5, 0.55, 0.65) },
        time: { value: 0 }, cloudCover: { value: 0.25 }, night: { value: 0 }, disc: { value: 1 },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunColor; uniform vec3 cloudLit; uniform vec3 cloudDark;
        uniform float time; uniform float cloudCover; uniform float night; uniform float disc; varying vec3 vP;
        float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
        float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < OCT; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + vec2(1.7, 9.2); a *= 0.5; } return v; }
        void main(){
          vec3 d = normalize(vP);
          float h = d.y;
          vec3 c = mix(bot, mid, smoothstep(-0.04, 0.2, h));
          c = mix(c, top, smoothstep(0.08, 0.8, h));
          float s = max(dot(d, sunDir), 0.0);
          // forward scattering: the sky brightens and warms toward the sun, most of all near the horizon
          float low = 1.0 - smoothstep(0.0, 0.5, h);
          c += sunColor * (pow(s, 6.0) * (0.1 + 0.25 * low) + pow(s, 48.0) * 0.3);
          float dens = 0.0;
          if (h > 0.0) {
            vec2 uv = d.xz / (h + 0.1) * 0.7 + vec2(time * 0.0035, time * 0.0014);
            float n = fbm(uv * 1.4);
            float thr = 0.66 - cloudCover * 0.4;
            dens = smoothstep(thr, thr + 0.3, n) * smoothstep(0.0, 0.16, h);
            if (dens > 0.001) {
              // light the clouds: thinner toward the sun = brighter, thick cores and far sides go grey
              float n2 = fbm((uv + normalize(sunDir.xz + 1e-4) * 0.22) * 1.4);
              float lit = clamp(0.55 + (n - n2) * 3.0 - dens * 0.25, 0.0, 1.0);
              vec3 cc = mix(cloudDark, cloudLit, lit) + sunColor * pow(s, 10.0) * 0.5 * (1.0 - dens * 0.6);
              c = mix(c, cc, dens * 0.92);
            }
          }
          // dusty haze band along the horizon
          c = mix(c, bot * 1.04, (1.0 - smoothstep(0.0, 0.16, abs(h))) * 0.55);
          // the disc itself: far brighter than white so it blooms; dimmed behind cloud
          c += sunColor * (smoothstep(0.99955, 0.99975, s) * 45.0 * disc + pow(s, 900.0) * 3.0) * (1.0 - dens * 0.95);
          if (night > 0.0 && h > 0.0) {
            vec3 q = d * 260.0; vec3 g = floor(q); vec3 f = fract(q) - 0.5;
            float st = hash(g.xy + g.z * 17.0);
            c += vec3(0.9, 0.95, 1.0) * step(0.9965, st) * smoothstep(0.35, 0.0, length(f)) * 2.5 * night * smoothstep(0.02, 0.3, h) * (1.0 - dens) * (0.6 + 0.4 * sin(time * 2.0 + st * 80.0));
          }
          gl_FragColor = vec4(c, 1.0); }`,
    }));
    sky.renderOrder = -1;
    scene.add(sky);
    this.sky = sky;

    // lights
    this.hemi = new THREE.HemisphereLight(0xcfdcec, 0x8a7656, 1.15);
    scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffe0b5, 2.6);
    sun.position.set(55, 45, -70);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -76; sc.right = 76; sc.top = 76; sc.bottom = -76; sc.near = 1; sc.far = 220;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    scene.add(sun); scene.add(sun.target);
    this.sun = sun;

    this.staticLevel = buildStatic(scene);
    this.effects = new Effects(scene);
    this.effects.addSmokeColumn(new V3(75, 0, -120));
    this.effects.addSmokeColumn(new V3(-110, 0, -70));
    this.input = new Input(this);
    this.player = new Player(this);
    this.hud = new HUD(this);
    this.arsenal = new Arsenal(this);
    this.touch = IS_TOUCH ? new TouchControls(this) : null;
    Post.init(this);
    Graphics.setup(this);
    this.newMap();
    this.mode = 'survival';
    this.survivors = [];
    World.load();
    this.raid = new Raid(this);
    this.dialogue = new Dialogue(this);
    this.interactTarget = null;
    AI.check();
    this.enemies = []; this.grenades = []; this.pickups = []; this.timers = [];
    this.resetRun();

    addEventListener('resize', () => this.onResize());
    // iOS reports the new size a little after rotating
    addEventListener('orientationchange', () => setTimeout(() => this.onResize(), 300));
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    document.addEventListener('pointerlockchange', () => this.onLockChange());
    this.bindUI();
    this.last = performance.now();
    requestAnimationFrame(t => this.loop(t));
  }

  // ---------- setup ----------
  bindUI() {
    const $ = (id) => document.getElementById(id);
    // leaving the main menu locks the cheats in for that game
    const lockCheats = () => { this.cheats.god = $('cheatGod').checked; };
    $('deployBtn').addEventListener('click', () => { lockCheats(); Sound.init(); this.toHub(); });
    $('survivalBtn').addEventListener('click', () => { lockCheats(); this.deploy('survival'); });
    $('retryBtn').addEventListener('click', () => this.mode === 'raid' ? this.raid.afterDeath() : this.deploy('survival'));
    $('hubDeploy').addEventListener('click', () => this.deploy('raid'));
    // workshop: buy upgrades, pick the main gun, toggle the kitchen meal
    $('hubBody').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-buy],[data-primary],[data-dest],[data-night]');
      if (!b) return;
      if (b.dataset.dest) { World.s.dest = b.dataset.dest; World.save(); }
      else if (b.dataset.night) { World.s.night = b.dataset.night === '1'; World.save(); }
      else if (b.dataset.buy) { if (Upg.buy(b.dataset.buy)) Sound.reward(); }
      else { World.s.primary = b.dataset.primary; World.save(); }
      const y = $('hubBody').closest('.overlay').scrollTop;
      renderHub(this);
      $('hubBody').closest('.overlay').scrollTop = y;
    });
    $('hubBody').addEventListener('change', (ev) => {
      if (ev.target.matches('[data-meal]')) { World.s.meal = ev.target.checked; World.save(); }
    });
    $('hubMenu').addEventListener('click', () => this.toMenu());
    $('endContinue').addEventListener('click', () => this.toHub());
    $('endNew').addEventListener('click', () => { World.reset(); this.toHub(); });
    $('hubReset').addEventListener('click', () => {
      if (confirm('Start a new world? Your stash, jobs and every survivor\'s memory of you will be erased.')) { World.reset(); this.toHub(); }
    });
    $('abandonBtn').addEventListener('click', () => { if (this.mode === 'raid' && confirm('Abandon the raid? You lose everything you are carrying.')) { this.hideOverlays(); this.state = 'playing'; this.player.damage(999, this.player.pos, true); } });
    $('aiCodeSave').addEventListener('click', () => { AI.setCode($('aiCode').value.trim()); AI.check(); });
    $('dlgMode').addEventListener('click', () => AI.setPref(AI.useAI() ? 'classic' : 'ai'));
    $('resumeBtn').addEventListener('click', () => this.resume());
    const sens = $('sens'), vol = $('vol');
    sens.value = this.settings.sens; vol.value = this.settings.vol;
    const upd = () => {
      this.settings.sens = +sens.value; this.settings.vol = +vol.value;
      $('sensVal').textContent = (+sens.value).toFixed(2); $('volVal').textContent = Math.round(vol.value * 100) + '%';
      Sound.setVolume(this.settings.vol * 0.8);
      try { localStorage.setItem('iv_settings', JSON.stringify(this.settings)); } catch (e) { /* ignore */ }
    };
    this.renderer.domElement.addEventListener('click', () => { if (this.state === 'playing' && !document.pointerLockElement) this.requestLock(); });
    if (IS_TOUCH) $('sensLabel').firstChild.textContent = 'LOOK SENSITIVITY ';
    sens.addEventListener('input', upd); vol.addEventListener('input', upd); upd();
    const st = $('showStats');
    st.checked = Stats.enabled(this);
    Stats.apply(this);
    st.addEventListener('change', () => {
      this.settings.showStats = st.checked;
      Stats.apply(this);
      try { localStorage.setItem('iv_settings', JSON.stringify(this.settings)); } catch (e) { /* ignore */ }
    });
    // cheats: chosen on the main menu and locked in when a game starts
    this.cheats = { god: false };
    $('cheatMats').addEventListener('click', () => {
      if (this.state !== 'menu') return;
      const r = Upg.grantRemaining();
      $('cheatMsg').textContent = bagCount(r.added) ? `Added to your stash: ${bagText(r.added)}.` : bagCount(r.need) ? 'Your stash already covers every remaining upgrade.' : 'Every upgrade is already bought.';
    });
    const vo = $('voices');
    vo.checked = this.settings.voices !== false; Voice.enabled = vo.checked;
    vo.addEventListener('change', () => {
      this.settings.voices = vo.checked; Voice.enabled = vo.checked; if (!vo.checked) Voice.stop();
      try { localStorage.setItem('iv_settings', JSON.stringify(this.settings)); } catch (e) { /* ignore */ }
    });
    const aa = $('aimAssist');
    aa.checked = AimAssist.enabled(this);
    aa.addEventListener('change', () => {
      this.settings.aimAssist = aa.checked;
      try { localStorage.setItem('iv_settings', JSON.stringify(this.settings)); } catch (e) { /* ignore */ }
    });
    $('bestScore').textContent = this.best ? `BEST SCORE ${this.best.toLocaleString()}` : '';
    addEventListener('keydown', e => {
      if (e.code === 'KeyP' && (this.state === 'playing' || this.state === 'paused')) this.state === 'playing' ? this.pause() : this.resume();
      if (e.code === 'Enter' && this.state === 'dead' && this.player.deathT > 1.5) this.mode === 'raid' ? this.raid.afterDeath() : this.deploy('survival');
    });
  }

  actors() { return this.survivors.length ? this.enemies.concat(this.survivors) : this.enemies; }

  resetRun() {
    this.raid.clear();
    this.survUpg = {}; this.survPrimary = 'rifle'; this.gunOffer = null;   // Survival: upgrades earned this run
    for (const e of this.enemies) e.dispose();
    for (const gr of this.grenades) this.scene.remove(gr.mesh);
    for (const p of this.pickups) p.kill();
    this.enemies = []; this.grenades = []; this.pickups = []; this.timers = [];
    this.effects.reset(); Squad.reset(); this.killPunch = 0;
    Tutorial.active = false; Tutorial.show();
    this.player.reset(this.level.playerStart);
    this.player.yaw = this.level.startYaw || 0;
    this.arsenal.reset();
    this.hud.reset();
    this.score = 0; this.wave = 0; this.streak = 0; this.uavT = 0; this.airstrikes = 0; this.strikeMarker = null;
    this.stats = { kills: 0, headshots: 0, shots: 0, hits: 0, time: 0 };
    this.waveState = 'intermission'; this.intermission = 4; this.toSpawn = 0; this.spawnT = 0; this.maxAlive = 4;
    this.resupplyCd = 0;
    this.accuracyMult = 1; this.reactionMult = 1;
  }

  // A new town for every deploy. Shows a short loading screen while the map is generated;
  // pointer lock is requested right away because browsers only grant it during the click.
  deploy(mode) {
    Sound.init();
    Voice.unlock();
    this.requestLock();
    this.hideOverlays();
    this.el('loading').classList.add('show');
    const first = mode === 'raid' && Tutorial.shouldRun();   // the guided first raid is always the town by day
    this.mapOpts = mode === 'raid' ? { power: Object.assign({}, Town.st()), biome: !first && World.s.dest === 'harbour' && World.s.extracted >= 2 ? 'harbour' : 'town' } : {};
    this.nightRaid = mode === 'raid' && !first && !!World.s.night && World.s.extracted >= 1;
    setTimeout(() => {
      this.newMap();
      this.el('loading').classList.remove('show');
      this.start(mode);
    }, 40);
  }

  // Generate and build a map. The seed comes from ?seed= in the URL if given, else it's random.
  // If the playability check fails, the next seed is tried.
  newMap(seed) {
    const forced = new URLSearchParams(location.search).get('seed');
    const base = seed !== undefined ? seed : forced !== null ? (parseInt(forced, 10) >>> 0) : newSeed();
    const t0 = performance.now();
    for (let tries = 0; tries < 8; tries++) {
      const sd = (base + tries) >>> 0;
      if (this.level) disposeMap(this.scene, this.level);
      const plan = withSeed(sd, () => generateMap(sd, this.mapOpts || {}));
      const root = new THREE.Group();
      this.scene.add(root);
      this.level = withSeed(sd ^ 0x5bd1e995, () => buildMap(root, plan, this.staticLevel.colliders));
      this.level.tries = tries + 1;
      if (validateLevel(this.level)) break;
      console.warn(`map ${sd} rejected: ${this.level.problems.join('; ')}`);
    }
    this.level.buildMs = Math.round(performance.now() - t0);
    for (const e of this.enemies || []) e.dispose();
    this.enemies = [];
    Graphics.onMap(this);
  }

  // torch on the camera for night raids
  setFlashlight(on) {
    if (!this.flash) {
      if (!on) return;
      const f = new THREE.SpotLight(0xfff0d0, 0, 55, 0.5, 0.55, 1.4);
      f.position.set(0.12, -0.1, 0); f.target.position.set(0, -0.02, -1);
      this.camera.add(f); this.camera.add(f.target);
      if (!this.camera.parent) this.scene.add(this.camera);
      this.flash = f;
    }
    this.flash.visible = on; this.flash.intensity = on ? 190 : 0;
  }

  start(mode = 'survival') {
    if (mode !== 'raid') this.nightRaid = false;
    this.sightMult = this.nightRaid ? 0.5 : 1;
    this.setFlashlight(!!this.nightRaid);
    Sound.init();
    Sound.setVolume(this.settings.vol * 0.8);
    this.mode = mode;
    this.resetRun();
    if (this.touch) this.touch.reset();
    this.hideOverlays();
    this.state = 'playing';
    this.requestLock();
    document.documentElement.classList.toggle('raidMode', mode === 'raid');
    if (mode === 'raid') {
      this.arsenal.grenades = 2;
      for (const w of this.arsenal.weapons) w.reserve = Math.round(w.def.reserve * 0.55);
      this.raid.start();
      const P = this.player;
      P.maxHealth = Upg.maxHealth(this.raid.meal); P.health = P.maxHealth; P.speedMult = Upg.speedMult();
      const tod = Graphics.setTimeOfDay(this, this.nightRaid ? 'night' : pick(Object.keys(Graphics.TIMES).filter(k => !Graphics.TIMES[k].night)));
      const lg = World.s.lostGear;
      this.hud.banner(`DAY ${World.s.day} · ${tod.label}`, lg && !lg.takenBy ? 'Your lost pack is marked on the map. Scavenge, then reach a green flare.' : 'Scavenge, meet the survivors, then reach a green flare to extract.', 4);
    } else {
      Graphics.setTimeOfDay(this, 'midday');
      this.hud.banner('OPERATION DUSTLINE', 'Hold the compound. Survive the waves.', 3.5);
    }
    this.el('hud').classList.add('on');
  }

  toHub() {
    this.state = 'hub';
    this.mode = 'raid';
    this.raid.clear();
    for (const e of this.enemies) e.dispose();
    this.enemies = [];
    this.hideOverlays();
    this.el('hud').classList.remove('on');
    if (document.pointerLockElement) document.exitPointerLock();
    this.renderer.domElement.style.filter = ''; this.hud.lastFilter = '';
    renderHub(this);
    this.el('hub').classList.add('show');
    this.el('hub').scrollTop = 0;
  }

  toMenu() {
    if (document.pointerLockElement) document.exitPointerLock();
    this.state = 'menu';
    this.hideOverlays();
    this.el('hud').classList.remove('on');
    this.el('menu').classList.add('show');
  }

  el(id) { return document.getElementById(id); }
  hideOverlays() { for (const id of ['menu', 'pause', 'gameover', 'hub', 'ending']) this.el(id).classList.remove('show'); }

  requestLock() {
    if (IS_TOUCH) return;
    const c = this.renderer.domElement;
    try {
      const p = c.requestPointerLock && c.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => { try { const q = c.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } catch (e) { /* ignore */ } });
    } catch (e) { /* pointer lock unavailable */ }
  }

  onLockChange() {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (locked) this.hadLock = true;
    if (!locked && this.state === 'playing' && this.hadLock) this.pause();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.el('pause').classList.add('show');
    const pi = this.el('pauseInfo');
    if (this.mode === 'raid' && this.raid.active) {
      const jobs = World.activeJobs().map(id => `<li>${JOBS[id].title} <span>for ${NPCS[JOBS[id].giver].name}</span></li>`).join('');
      pi.innerHTML = `<h3>BAG ${bagCount(this.raid.bag)}/${bagLimit()}</h3><p>${esc(bagText(this.raid.bag))}</p>${jobs ? `<h3>JOBS</h3><ul>${jobs}</ul>` : ''}`;
    } else pi.innerHTML = '';
    this.el('abandonBtn').style.display = this.mode === 'raid' && this.raid.active ? '' : 'none';
    if (this.touch) this.touch.reset();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.hideOverlays();
    this.state = 'playing';
    this.input.keys.clear(); this.input.mouse.fill(false);
    if (this.touch) this.touch.reset();
    this.requestLock();
  }

  onResize() {
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.arsenal.cam.aspect = innerWidth / innerHeight; this.arsenal.cam.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    if (IS_TOUCH && innerHeight > innerWidth) this.pause();
  }

  // ---------- world queries ----------
  raycastWorld(o, d, maxT) {
    let best = maxT, bn = null;
    const n = GameApp._n;
    for (const c of this.level.colliders) {
      const t = rayBox(o, d, c.min, c.max, best, n);
      if (t >= 0 && t < best) { best = t; bn = n.clone(); }
    }
    if (d.y < -1e-6) {
      const t = -o.y / d.y;
      if (t >= 0 && t < best) { best = t; bn = new V3(0, 1, 0); }
    }
    return bn ? { t: best, normal: bn } : null;
  }

  lineClear(a, b) {
    const d = GameApp._d.copy(b).sub(a);
    const len = d.length();
    d.divideScalar(len);
    for (const c of this.level.colliders) {
      if (rayBox(a, d, c.min, c.max, len - 0.05, null) >= 0) return false;
    }
    return true;
  }

  resolveCircle(p, r) {
    for (const c of this.level.colliders) {
      if (c.min.y > 1.5 || c.max.y < 0.1) continue;
      const cx = clamp(p.x, c.min.x, c.max.x), cz = clamp(p.z, c.min.z, c.max.z);
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = cx + dx / d * r; p.z = cz + dz / d * r; }
      else {
        // centre inside the box: push out along the shallowest axis
        const pen = [p.x - c.min.x, c.max.x - p.x, p.z - c.min.z, c.max.z - p.z];
        const m = pen.indexOf(Math.min(...pen));
        if (m === 0) p.x = c.min.x - r; else if (m === 1) p.x = c.max.x + r; else if (m === 2) p.z = c.min.z - r; else p.z = c.max.z + r;
      }
    }
  }

  // ---------- combat ----------
  fireBullet(o, dir, def) {
    const w = this.raycastWorld(o, dir, def.range);
    const maxT = w ? w.t : def.range;
    let best = null, bestE = null;
    for (const e of this.actors()) {
      const h = e.rayHit(o, dir, maxT);
      if (h && (!best || h.t < best.t)) { best = h; bestE = e; }
    }
    if (bestE) {
      const pt = o.clone().addScaledVector(dir, best.t);
      const [near, far, minM] = def.falloff;
      const fo = best.t < near ? 1 : best.t > far ? minM : lerp(1, minM, (best.t - near) / (far - near));
      const dmg = def.dmg * fo * (best.head ? def.headMult : 1);
      this.effects.blood(pt, dir, best.head);
      Sound.flesh(best.head);
      const killed = bestE.takeDamage(dmg, best.head, dir, 'bullet');
      this.hud.hitmarker(killed, best.head);
      Sound.hitmarker(killed);
      if (killed && !(bestE instanceof Survivor)) this.onKill(bestE, best.head, def.name);
      return { point: pt, enemy: bestE };
    }
    if (w) {
      const pt = o.clone().addScaledVector(dir, w.t);
      this.effects.impact(pt, w.normal);
      return { point: pt };
    }
    return { point: o.clone().addScaledVector(dir, def.range) };
  }

  doMelee() {
    const P = this.player;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    let target = null, bd = 2.4;
    for (const e of this.actors()) {
      if (e.dead) continue;
      const dx = e.pos.x - P.pos.x, dz = e.pos.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d < bd && (dx * fx + dz * fz) / d > 0.55) { bd = d; target = e; }
    }
    if (target) {
      const dir = new V3(target.pos.x - P.pos.x, 0, target.pos.z - P.pos.z).normalize();
      Sound.thud();
      this.effects.blood(target.chest(new V3()), dir, false);
      const killed = target.takeDamage(200, false, dir, 'melee');
      this.hud.hitmarker(killed, false);
      if (killed && !(target instanceof Survivor)) this.onKill(target, false, 'MELEE');
      P.shake = Math.max(P.shake, 0.25);
    }
  }

  throwPlayerGrenade() {
    const cam = this.camera;
    const fwd = new V3(0, 0, -1).applyQuaternion(cam.quaternion);
    const from = cam.position.clone().addScaledVector(fwd, 0.5);
    from.y -= 0.1;
    const vel = fwd.multiplyScalar(17).add(new V3(0, 3.5, 0)).add(new V3(this.player.vel.x, 0, this.player.vel.z).multiplyScalar(0.6));
    this.spawnGrenade(from, vel, true, 2.6);
    Sound.swoosh();
  }

  spawnGrenade(from, vel, byPlayer, fuse) {
    this.grenades.push(new Grenade(this, from, vel, byPlayer, fuse));
  }

  enemyGrenadeCount() { return this.grenades.filter(g => !g.byPlayer).length; }

  explode(pos, radius, maxDmg, byPlayer, kind) {
    this.effects.explosion(pos);
    const P = this.player;
    const s = Sound.spatial(P.pos, P.yaw, pos, 200);
    Sound.explosion(0.35 + s.vol * 0.9, s.pan);
    P.shake = Math.max(P.shake, clamp(1.1 - s.dist / 35, 0, 1));
    const src = pos.clone(); src.y = Math.max(src.y, 0.3);
    const tmp = new V3();
    let kills = 0;
    for (const e of this.actors()) {
      if (e.dead) continue;
      if (e instanceof Survivor && !byPlayer) continue;
      e.chest(tmp);
      const d = tmp.distanceTo(src);
      if (d < radius && this.lineClear(src, tmp)) {
        const dmg = maxDmg * Math.pow(1 - d / radius, 0.6);
        const dir = tmp.clone().sub(src).setY(0.3).normalize();
        if (byPlayer) this.hud.hitmarker(false, false);
        if (e.takeDamage(dmg, false, dir, 'explosive')) {
          if (e instanceof Survivor) continue;
          if (byPlayer) { this.onKill(e, false, kind === 'airstrike' ? 'AIRSTRIKE' : 'FRAG'); kills++; }
          else this.onEnemyLost(e);
        }
      } else if (d < radius * 3 && !(e instanceof Survivor)) { e.alertT = e.patrol ? 12 : 4; e.state = 'combat'; e.lastSeen.copy(P.pos); }
    }
    if (kills > 1) this.hud.popup(`MULTI KILL x${kills}`, 'bonus');
    if (!P.dead) {
      const d = P.eyePos.distanceTo(src);
      const pr = radius * 0.85;
      if (d < pr && this.lineClear(src, P.eyePos)) P.damage(130 * Math.pow(1 - d / pr, 0.8) * (kind === 'airstrike' ? 1.2 : 1), pos);
    }
  }

  alertEnemies(pos, r) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.pos.distanceTo(pos) < r) { e.alertT = e.patrol ? 12 : 3; if (e.state !== 'combat') { e.lastSeen.copy(pos); } }
    }
  }

  // The actor straight down the crosshair, if it's a hostile in line of sight (touch auto-fire).
  crosshairTarget(includeFriendly = false) {
    const cam = this.camera, o = cam.position;
    const d = GameApp._aim.set(0, 0, -1).applyQuaternion(cam.quaternion);
    const w = this.raycastWorld(o, d, 120);
    let best = null, bt = w ? w.t : 120;
    for (const e of this.actors()) {
      const h = e.rayHit(o, d, bt);
      if (h && h.t < bt) { bt = h.t; best = e; }
    }
    if (!best || best.dead) return null;
    if (!includeFriendly && best instanceof Survivor && !best.hostile) return null;
    return best;
  }

  onEnemySpotted() { /* hook for callouts */ }
  onEnemyLost() { /* enemy killed by friendly fire */ }

  onKill(e, head, weapon) {
    this.stats.kills++;
    this.killPunch = head ? 1 : 0.6;   // brief zoom punch on a kill
    if (head) this.stats.headshots++;
    const tier = (typeof ENEMY_TIERS !== 'undefined' && ENEMY_TIERS[e.tier || 0]) || { name: 'HOSTILE', pts: 0 };
    let pts = 100 + tier.pts;
    this.hud.popup(tier.pts ? `${tier.name} +${pts}` : '+100', tier.pts ? 'bonus' : '');
    if (head) { pts += 50; this.hud.popup('HEADSHOT +50', 'head'); Sound.headshot(); }
    if (weapon === 'MELEE') { pts += 50; this.hud.popup('MELEE +50', 'head'); }
    this.score += pts;
    this.streak++;
    this.hud.feed(`<span class="you">YOU</span> <span class="wpn">[${weapon}]</span> <span class="foe">${e.tier ? tier.name : 'HOSTILE'}</span>${head ? ' <span class="hs">◉</span>' : ''}`);
    if (Math.random() < 0.55) this.pickups.push(new Pickup(this, e.pos));
    if (this.mode === 'raid') this.raid.onRaiderKilled(e);
    if (this.streak % 6 === 0) {
      this.airstrikes++;
      this.hud.banner('AIRSTRIKE READY', Pad.active ? 'Press LB to mark a target' : IS_TOUCH ? 'Tap STRIKE to mark a target' : 'Press F to mark a target', 2.5);
      Sound.reward();
    } else if (this.streak % 3 === 0) {
      this.uavT = 30;
      this.hud.banner('UAV ONLINE', 'Enemy positions revealed on minimap', 2.5);
      Sound.reward();
    }
  }

  callAirstrike() {
    if (this.airstrikes <= 0) return;
    const cam = this.camera;
    const fwd = new V3(0, 0, -1).applyQuaternion(cam.quaternion);
    const hit = this.raycastWorld(cam.position, fwd, 250);
    if (!hit) { this.hud.popup('INVALID TARGET', 'warn'); return; }
    const pt = cam.position.clone().addScaledVector(fwd, hit.t);
    pt.y = 0;
    this.airstrikes--;
    this.strikeMarker = pt.clone();
    this.hud.popup('AIRSTRIKE INBOUND', 'bonus');
    Sound.beep(900, 0.4, 0.2);
    const dir = new V3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
    let smokeT = 0;
    this.timers.push({ t: 0, every: true, fn: (dt) => { smokeT -= dt; if (smokeT <= 0) { smokeT = 0.05; this.effects.smokeMarker(pt); } return this.strikeMarker !== null; } });
    this.timers.push({ t: 2.2, fn: () => Sound.jet() });
    for (let i = 0; i < 7; i++) {
      const p = pt.clone().addScaledVector(dir, (i - 3) * 3.2).add(new V3(rand(-1, 1), 0, rand(-1, 1)));
      this.timers.push({ t: 3.2 + i * 0.14, fn: () => this.explode(p, 8, 400, true, 'airstrike') });
    }
    this.timers.push({ t: 4.5, fn: () => { this.strikeMarker = null; } });
  }

  // ---------- waves ----------
  startWave(n) {
    this.wave = n;
    this.waveState = 'active';
    this.gunOffer = null;   // an untaken gun offer expires when the next wave starts
    this.toSpawn = 4 + n * 3;
    this.maxAlive = Math.min(3 + n, 11);
    this.spawnT = 0.5;
    this.accuracyMult = 1 + Math.min(n - 1, 8) * 0.04;
    this.reactionMult = Math.max(0.6, 1 - (n - 1) * 0.05);
    this.hud.banner(`WAVE ${n}`, n === 1 ? 'Hostiles inbound — defend the compound' : `${this.toSpawn} hostiles inbound`, 3);
    Sound.horn();
  }

  spawnEnemy() {
    const P = this.player;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    let cands = this.level.spawnPoints.filter(s => {
      const dx = s.x - P.pos.x, dz = s.z - P.pos.z, d = Math.hypot(dx, dz);
      return d > 24 && (dx * fx + dz * fz) / d < 0.5;
    });
    if (!cands.length) cands = this.level.spawnPoints.filter(s => s.distanceTo(P.pos) > 18);
    if (!cands.length) cands = this.level.spawnPoints;
    const s = pick(cands);
    const p = this.level.nav.randomWalkableNear(s.x, s.z, 2);
    this.enemies.push(new Enemy(this, p.x, p.z, this.wave));
  }

  updateWaves(dt) {
    if (this.waveState === 'intermission') {
      this.intermission -= dt;
      if (this.intermission <= 0) this.startWave(this.wave + 1);
      return;
    }
    const alive = this.enemies.filter(e => !e.dead).length;
    this.spawnT -= dt;
    if (this.toSpawn > 0 && alive < this.maxAlive && this.spawnT <= 0) {
      this.spawnEnemy(); this.toSpawn--; this.spawnT = rand(0.8, 2.2);
    }
    if (this.toSpawn === 0 && alive === 0) {
      const bonus = 250 * this.wave;
      this.score += bonus;
      this.waveState = 'intermission';
      this.intermission = 12;
      this.arsenal.grenades = Math.min(4, this.arsenal.grenades + 2);
      this.hud.ammoDirty = true;
      this.hud.banner(`WAVE ${this.wave} CLEARED`, `+${bonus} — regroup and resupply`, 4);
      Sound.reward();
      // a random upgrade for the rest of this run
      this.timers.push({ t: 4.2, fn: () => { if (this.mode !== 'survival' || this.player.dead) return; const u = Upg.grantRandomSurvival(this); if (u) this.hud.banner(u.title || `UPGRADE: ${u.name.toUpperCase()}`, u.desc, u.title ? 6 : 4); Sound.reward(); } });
    }
  }

  onPlayerDeath() {
    this.state = 'dead';
    this.arsenal.root.visible = false;
    if (this.mode === 'raid') {
      this.raid.onDeath();
      setTimeout(() => {
        this.el('goSub').textContent = 'YOUR PACK IS LOST';
        this.el('goStats').innerHTML = `<p class="goText">${esc(this.raid.deathReport)}</p><p class="goText dim">Someone will probably find your gear before you do.</p>`;
        this.el('retryBtn').textContent = 'SAFEHOUSE';
        this.el('gameover').classList.add('show');
        if (document.pointerLockElement) document.exitPointerLock();
      }, 1600);
      return;
    }
    this.el('goSub').textContent = 'MISSION FAILED';
    this.el('retryBtn').textContent = 'REDEPLOY';
    if (this.score > this.best) { this.best = this.score; try { localStorage.setItem('iv_best', this.best); } catch (e) { /* ignore */ } }
    setTimeout(() => {
      const s = this.stats;
      const acc = s.shots ? Math.round(s.hits / s.shots * 100) : 0;
      this.el('goStats').innerHTML = `
        <div><span>WAVE REACHED</span><b>${this.wave}</b></div>
        <div><span>SCORE</span><b>${this.score.toLocaleString()}</b></div>
        <div><span>KILLS</span><b>${s.kills}</b></div>
        <div><span>HEADSHOTS</span><b>${s.headshots}</b></div>
        <div><span>ACCURACY</span><b>${acc}%</b></div>
        <div><span>TIME</span><b>${Math.floor(s.time / 60)}:${String(Math.floor(s.time % 60)).padStart(2, '0')}</b></div>
        <div><span>BEST</span><b>${this.best.toLocaleString()}</b></div>`;
      this.el('gameover').classList.add('show');
      if (document.pointerLockElement) document.exitPointerLock();
    }, 1600);
  }

  // ---------- loop ----------
  update(dt) {
    this.time += dt;
    this.stats.time += dt;
    const inp = this.input, P = this.player;
    if (this.touch) this.touch.frame(dt);
    P.update(dt, inp);
    if (!P.dead) {
      this.arsenal.root.visible = true;
      this.arsenal.update(dt, inp, P);
      if (inp.pressed.has('KeyF')) this.callAirstrike();
      if (this.mode === 'raid') {
        if (inp.pressed.has('KeyE')) this.raid.interact(this.interactTarget);
        if (inp.pressed.has('KeyH')) this.raid.useMedkit();
      } else if (inp.pressed.has('KeyE')) {
        const rs = this.level.resupply;
        if (this.gunOffer) Upg.takeGunOffer(this);
        else if (Math.hypot(P.pos.x - rs.x, P.pos.z - rs.z) < 2.6 && this.resupplyCd <= 0) {
          for (const w of this.arsenal.weapons) { w.reserve = w.def.maxReserve; }
          this.arsenal.grenades = 4;
          this.resupplyCd = 45;
          this.hud.ammoDirty = true;
          this.hud.popup('RESUPPLIED', 'ammo');
          Sound.mech(1800, 0.6, 0.12);
        }
      }
    }
    this.resupplyCd = Math.max(0, this.resupplyCd - dt);
    this.uavT = Math.max(0, this.uavT - dt);
    this.pathBudget = 1;
    Squad.update(this, dt);
    for (const e of this.enemies) e.update(dt);
    this.enemies = this.enemies.filter(e => !e.gone);
    for (const sv of this.survivors) sv.update(dt);
    for (const g of this.grenades) g.update(dt);
    this.grenades = this.grenades.filter(g => !g.done);
    for (const p of this.pickups) p.update(dt);
    this.pickups = this.pickups.filter(p => !p.done);
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      if (t.every) { if (!t.fn(dt)) this.timers.splice(i, 1); continue; }
      t.t -= dt;
      if (t.t <= 0) { this.timers.splice(i, 1); t.fn(); }
    }
    if (this.state === 'playing') { if (this.mode === 'raid') { if (this.raid.active) this.raid.update(dt); } else this.updateWaves(dt); }
    // FOV
    const A = this.arsenal;
    this.killPunch = Math.max(0, (this.killPunch || 0) - dt * 5);
    const targetFov = lerp(78, A.w.def.adsFov, smooth(A.adsT)) + (P.sprinting ? 6 : 0) + (P.slideT > 0 ? 8 : 0) - this.killPunch * 2.5;
    this.camera.fov = damp(this.camera.fov, targetFov, 14, dt);
    this.camera.updateProjectionMatrix();
  }

  menuCamera(dt) {
    this.time += dt;
    const a = this.time * 0.05;
    this.camera.position.set(Math.cos(a) * 38, 16, Math.sin(a) * 38);
    this.camera.lookAt(0, 2, 0);
    this.camera.fov = 70; this.camera.updateProjectionMatrix();
  }

  loop(t) {
    requestAnimationFrame(tt => this.loop(tt));
    const raw = (t - this.last) / 1000;
    const dt = Math.min(0.05, raw);
    this.last = t;
    Pad.update(this, dt);
    Stats.frame(this, raw);
    if (this.state === 'playing') this.update(dt);
    else if (this.state === 'dead') { this.update(dt); }
    else if (this.state === 'menu' || this.state === 'hub') this.menuCamera(dt);
    const frozen = this.state === 'paused' || this.state === 'talking';
    Graphics.update(this, dt);
    this.effects.update(frozen ? 0 : dt, this.camera, this.renderer.domElement.height);
    if (this.state !== 'menu' && this.state !== 'hub') this.hud.update(frozen ? 0 : dt);
    this.sky.position.copy(this.camera.position);
    this.sky.material.uniforms.time.value += frozen ? 0 : dt;
    // render
    const r = this.renderer;
    const weapon = this.state === 'playing' || this.state === 'paused' || this.state === 'talking';
    r.info.reset();
    if (Post.on) Post.render(this, weapon);
    else {
      r.clear();
      r.render(this.scene, this.camera);
      if (weapon) { r.clearDepth(); r.render(this.arsenal.scene, this.arsenal.cam); }
    }
    Stats.countRender(r, true);
    this.input.endFrame();
  }
}
GameApp._n = new V3(); GameApp._d = new V3(); GameApp._aim = new V3();

window.addEventListener('load', () => {
  try {
    window.game = new GameApp();
  } catch (err) {
    console.error(err);
    document.getElementById('menuErr').textContent = 'Failed to start WebGL: ' + err.message;
  }
});
