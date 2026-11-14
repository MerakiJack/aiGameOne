'use strict';
// Weapon definitions, first-person viewmodels and firing logic

const WEAPONS = {
  rifle: {
    name: 'AR-7 CARBINE', auto: true, rpm: 690, dmg: 31, headMult: 2.2, pellets: 1,
    mag: 30, reserve: 210, maxReserve: 270, reload: 2.0, reloadEmpty: 2.5,
    hip: 0.032, ads: 0.0035, move: 0.035, bloom: 0.006, bloomMax: 0.03,
    recoilV: 0.0105, recoilH: 0.0045, kick: 1, adsFov: 50, adsTime: 0.2,
    range: 220, falloff: [30, 70, 0.7], sound: 'rifle',
    hipPos: [0.17, -0.175, -0.36], adsPos: [0, -0.09, -0.27], tracerEvery: 3,
  },
  shotgun: {
    name: 'M12 BREACHER', auto: false, rpm: 75, dmg: 17, headMult: 1.5, pellets: 9,
    mag: 7, reserve: 35, maxReserve: 49, reload: 0.55, shellReload: true,
    hip: 0.075, ads: 0.055, move: 0.02, bloom: 0, bloomMax: 0,
    recoilV: 0.05, recoilH: 0.012, kick: 2.2, adsFov: 62, adsTime: 0.22,
    range: 60, falloff: [9, 28, 0.25], sound: 'shotgun',
    hipPos: [0.17, -0.17, -0.36], adsPos: [0, -0.055, -0.28], tracerEvery: 1,
  },
  pistol: {
    name: 'P9 SIDEARM', auto: false, rpm: 420, dmg: 36, headMult: 2.0, pellets: 1,
    mag: 12, reserve: 72, maxReserve: 96, reload: 1.35, reloadEmpty: 1.6,
    hip: 0.025, ads: 0.006, move: 0.02, bloom: 0.012, bloomMax: 0.03,
    recoilV: 0.02, recoilH: 0.006, kick: 1.3, adsFov: 62, adsTime: 0.14,
    range: 120, falloff: [15, 40, 0.6], sound: 'pistol',
    hipPos: [0.15, -0.15, -0.36], adsPos: [0, -0.059, -0.32], tracerEvery: 2,
  },
};
const WEAPON_ORDER = ['rifle', 'shotgun', 'pistol'];

function buildViewModels() {
  const S = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.6, metalness: 0.1 }, o));
  const mat = {
    metal: S({ color: 0x4a4e53, roughness: 0.45, metalness: 0.25 }),
    poly: S({ color: 0x323436, roughness: 0.7, metalness: 0.15 }),
    tan: S({ color: 0x7d6a4a, roughness: 0.85, metalness: 0.05 }),
    sleeve: S({ color: 0x6b6f52, roughness: 1, metalness: 0 }),
    glove: S({ color: 0x3e3830, roughness: 0.9, metalness: 0 }),
    wood: S({ color: 0x5e3d22, roughness: 0.7, metalness: 0 }),
    dot: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
    lens: new THREE.MeshStandardMaterial({ color: 0x88aacc, transparent: true, opacity: 0.12, roughness: 0, metalness: 1 }),
    brass: S({ color: 0xc8a050, roughness: 0.35, metalness: 0.4 }),
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (r, l, seg = 12) => { const g = new THREE.CylinderGeometry(r, r, l, seg); g.rotateX(Math.PI / 2); return g; };
  function part(parent, geo, m, x, y, z, rx = 0, ry = 0, rz = 0) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
    parent.add(mesh); return mesh;
  }
  // forearm from elbow to hand, oriented with lookAt (groups are at identity while building)
  function limb(g, from, to, thick, m) {
    const a = new V3(...from), b = new V3(...to);
    const len = a.distanceTo(b);
    const mesh = new THREE.Mesh(box(thick, thick, len), m);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    g.add(mesh);
    mesh.lookAt(b);
    return mesh;
  }
  function arms(g, rightHand, leftHand) {
    part(g, box(0.055, 0.075, 0.09), mat.glove, rightHand[0], rightHand[1], rightHand[2], -0.3);
    limb(g, [rightHand[0] + 0.2, rightHand[1] - 0.24, rightHand[2] + 0.34], [rightHand[0] + 0.01, rightHand[1] - 0.02, rightHand[2] + 0.04], 0.085, mat.sleeve);
    part(g, box(0.065, 0.06, 0.11), mat.glove, leftHand[0], leftHand[1], leftHand[2], 0, 0, 0.3);
    limb(g, [leftHand[0] - 0.2, leftHand[1] - 0.26, leftHand[2] + 0.3], [leftHand[0] - 0.01, leftHand[1] - 0.03, leftHand[2] + 0.02], 0.085, mat.sleeve);
  }
  const models = {};

  // ---- Rifle ----
  {
    const g = new THREE.Group();
    const oct = (r, l) => { const c = new THREE.CylinderGeometry(r, r, l, 8); c.rotateX(Math.PI / 2); c.rotateZ(Math.PI / 8); return c; };
    // receiver: upper + lower, with ejection port and charging handle
    part(g, box(0.058, 0.05, 0.4), mat.metal, 0, 0.018, -0.06);
    part(g, box(0.054, 0.045, 0.24), mat.metal, 0, -0.03, -0.02);
    part(g, box(0.004, 0.026, 0.06), mat.poly, 0.03, 0.02, -0.02);           // ejection port
    part(g, cyl(0.008, 0.02, 8), mat.metal, 0.034, 0.02, 0.03);              // forward assist
    part(g, box(0.03, 0.012, 0.03), mat.poly, 0, 0.044, 0.15);              // charging handle
    part(g, box(0.07, 0.01, 0.03), mat.poly, 0, 0.044, 0.165);
    // top rail along receiver and handguard
    part(g, box(0.034, 0.012, 0.62), mat.poly, 0, 0.051, -0.2);
    for (let i = 0; i < 12; i++) part(g, box(0.038, 0.004, 0.01), mat.poly, 0, 0.059, -0.2 - i * 0.026); // rail ribs (handguard only)
    // handguard (octagonal, tan) with side rail sections
    part(g, oct(0.042, 0.3), mat.tan, 0, 0, -0.39);
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) part(g, box(0.006, 0.02, 0.04), mat.poly, sx * 0.042, 0, -0.29 - i * 0.065);
    // barrel, gas block, muzzle brake
    part(g, cyl(0.012, 0.24), mat.metal, 0, 0.005, -0.65);
    part(g, box(0.03, 0.03, 0.025), mat.metal, 0, 0.012, -0.56);
    const brake = part(g, cyl(0.019, 0.07, 10), mat.poly, 0, 0.005, -0.78);
    for (let i = 0; i < 3; i++) part(g, box(0.042, 0.006, 0.008), mat.metal, 0, 0.005, -0.76 - i * 0.018);
    brake.castShadow = false;
    // curved magazine (two segments) in its own group for the reload animation
    const magG = new THREE.Group(); magG.position.set(0, -0.06, -0.12); g.add(magG);
    part(magG, box(0.04, 0.1, 0.072), mat.poly, 0, -0.04, -0.005, 0.12);
    part(magG, box(0.04, 0.1, 0.072), mat.poly, 0, -0.13, -0.028, 0.32);
    part(magG, box(0.044, 0.016, 0.078), mat.poly, 0, -0.185, -0.045, 0.32);
    // trigger guard, angled grip, stock with buttpad, sling
    part(g, box(0.012, 0.008, 0.07), mat.poly, 0, -0.065, 0.025);
    part(g, box(0.038, 0.11, 0.05), mat.poly, 0, -0.095, 0.085, -0.38);
    part(g, box(0.04, 0.02, 0.05), mat.poly, 0, -0.145, 0.105, -0.38);
    part(g, cyl(0.016, 0.16, 10), mat.metal, 0, -0.01, 0.2);               // buffer tube
    part(g, box(0.05, 0.075, 0.17), mat.tan, 0, -0.025, 0.3);
    part(g, box(0.052, 0.04, 0.12), mat.tan, 0, 0.015, 0.31);               // cheek riser
    part(g, box(0.056, 0.105, 0.025), mat.poly, 0, -0.03, 0.395);           // buttpad
    part(g, box(0.008, 0.018, 0.5), mat.sleeve, -0.034, -0.05, -0.05);      // sling
    // red dot optic: open frame so the dot is visible through it
    part(g, box(0.045, 0.02, 0.09), mat.poly, 0, 0.068, -0.05);
    part(g, box(0.006, 0.05, 0.06), mat.poly, -0.021, 0.098, -0.05);
    part(g, box(0.006, 0.05, 0.06), mat.poly, 0.021, 0.098, -0.05);
    part(g, box(0.048, 0.008, 0.06), mat.poly, 0, 0.126, -0.05);
    part(g, cyl(0.009, 0.015, 8), mat.poly, 0.03, 0.096, -0.05);             // brightness knob
    part(g, new THREE.PlaneGeometry(0.036, 0.045), mat.lens, 0, 0.098, -0.07);
    const dot = part(g, new THREE.SphereGeometry(0.0014, 8, 6), mat.dot, 0, 0.09, -0.075);
    arms(g, [0.0, -0.11, 0.07], [0.0, -0.055, -0.4]);
    mergeStatic(g, [dot]);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.005, -0.82); g.add(muzzle);
    models.rifle = { group: g, muzzle, mag: magG, magBase: magG.position.clone(), dot };
  }

  // ---- Shotgun ----
  {
    const g = new THREE.Group();
    part(g, box(0.065, 0.09, 0.3), mat.metal, 0, 0, -0.02);
    part(g, cyl(0.016, 0.5), mat.metal, 0, 0.02, -0.42);
    part(g, cyl(0.014, 0.42), mat.metal, 0, -0.022, -0.36);
    const pump = new THREE.Group(); pump.position.set(0, -0.022, -0.4); g.add(pump);
    part(pump, box(0.068, 0.06, 0.18), mat.wood, 0, -0.005, 0);
    for (let i = 0; i < 4; i++) part(pump, box(0.07, 0.006, 0.01), mat.poly, 0, -0.005, -0.06 + i * 0.04);
    part(g, box(0.04, 0.11, 0.05), mat.wood, 0, -0.085, 0.12, -0.4);
    part(g, box(0.055, 0.09, 0.28), mat.wood, 0, -0.035, 0.28, 0.08);
    part(g, box(0.01, 0.012, 0.01), mat.brass, 0, 0.04, -0.66);
    part(g, box(0.03, 0.012, 0.012), mat.metal, 0, 0.052, 0.05);
    part(g, box(0.01, 0.008, 0.008), mat.dot, 0, 0.055, -0.665);
    arms(g, [0.0, -0.115, 0.1], [0.0, -0.055, -0.4]);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.02, -0.7); g.add(muzzle);
    models.shotgun = { group: g, muzzle, pump, pumpBase: pump.position.clone() };
  }

  // ---- Pistol ----
  {
    const g = new THREE.Group();
    const slide = new THREE.Group(); g.add(slide);
    part(slide, box(0.034, 0.035, 0.19), mat.metal, 0, 0.032, -0.03);
    part(slide, box(0.006, 0.01, 0.006), mat.poly, 0, 0.054, -0.115);
    part(slide, box(0.006, 0.01, 0.006), mat.poly, -0.009, 0.054, 0.055);
    part(slide, box(0.006, 0.01, 0.006), mat.poly, 0.009, 0.054, 0.055);
    part(slide, box(0.003, 0.003, 0.003), mat.dot, 0, 0.0595, -0.115);
    part(g, box(0.032, 0.026, 0.17), mat.poly, 0, 0.002, -0.025);
    part(g, box(0.032, 0.115, 0.05), mat.poly, 0, -0.055, 0.04, -0.22);
    part(g, box(0.02, 0.006, 0.05), mat.poly, 0, -0.015, -0.005);
    // two-hand grip
    part(g, box(0.055, 0.07, 0.08), mat.glove, 0.01, -0.06, 0.045, -0.22);
    part(g, box(0.05, 0.065, 0.07), mat.glove, -0.025, -0.07, 0.03, -0.22, 0, 0.3);
    limb(g, [0.17, -0.3, 0.36], [0.01, -0.07, 0.07], 0.08, mat.sleeve);
    limb(g, [-0.2, -0.3, 0.34], [-0.03, -0.08, 0.06], 0.08, mat.sleeve);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.032, -0.14); g.add(muzzle);
    models.pistol = { group: g, muzzle, slide };
  }

  // muzzle flash
  const flashTex = canvasTexture(64, (c, s) => {
    c.translate(s / 2, s / 2);
    for (let i = 0; i < 6; i++) {
      c.rotate(TAU / 6);
      const gr = c.createLinearGradient(0, 0, s / 2, 0);
      gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(1, 'rgba(255,140,40,0)');
      c.fillStyle = gr;
      c.beginPath(); c.moveTo(0, -4); c.lineTo(s / 2, 0); c.lineTo(0, 4); c.fill();
    }
    const gr = c.createRadialGradient(0, 0, 0, 0, 0, s / 3);
    gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(1, 'rgba(255,160,60,0)');
    c.fillStyle = gr; c.fillRect(-s / 2, -s / 2, s, s);
  });
  const fm = new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const flash = new THREE.Group();
  const front = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), fm);
  flash.add(front);
  const side1 = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.12), fm); side1.rotation.y = Math.PI / 2; side1.position.z = -0.1; flash.add(side1);
  const side2 = side1.clone(); side2.rotation.x = Math.PI / 2; flash.add(side2);
  flash.visible = false;

  return { models, flash };
}

class Arsenal {
  constructor(game) {
    this.g = game;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.01, 10);
    this.scene.add(new THREE.HemisphereLight(0xe8eef4, 0x7a6a50, 1.6));
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.6); sun.position.set(-0.4, 1, 0.5); this.scene.add(sun);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 2, 2); this.flashLight.position.set(0.1, 0, -0.8);
    this.scene.add(this.flashLight);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    const vm = buildViewModels();
    this.flash = vm.flash;
    this.weapons = WEAPON_ORDER.map(k => {
      const def = WEAPONS[k];
      const model = vm.models[k];
      model.group.visible = false;
      this.root.add(model.group);
      return { key: k, def, model, mag: def.mag, reserve: def.reserve };
    });
    this.reset();
  }

  reset() {
    for (const w of this.weapons) { w.mag = w.def.mag; w.reserve = w.def.reserve; w.model.group.visible = false; }
    this.cur = 0;
    this.weapons[0].model.group.visible = true;
    this.attachFlash();
    this.adsT = 0; this.fireCd = 0; this.reloadT = 0; this.reloading = false; this.reloadTotal = 0;
    this.shellPhase = 0;
    this.switchT = 0; this.switchTo = -1;
    this.kick = 0; this.kickRot = 0; this.swayX = 0; this.swayY = 0;
    this.bloom = 0; this.sinceShot = 9; this.shotCount = 0;
    this.meleeT = 0; this.meleeHit = false; this.throwT = 0; this.thrown = false;
    this.sprintT = 0; this.flashT = 0; this.pumpT = 0; this.slideT = 0;
    this.grenades = 3;
  }

  get w() { return this.weapons[this.cur]; }
  get busy() { return this.switchT > 0 || this.meleeT > 0 || this.throwT > 0; }

  attachFlash() {
    const m = this.w.model.muzzle;
    m.add(this.flash);
    this.flash.position.set(0, 0, -0.05);
  }

  spread(player) {
    const d = this.w.def;
    const a = smooth(this.adsT);
    let s = lerp(d.hip, d.ads, a);
    const hs = Math.hypot(player.vel.x, player.vel.z);
    s += d.move * clamp(hs / 5, 0, 1.5) * (1 - a * 0.85);
    if (!player.onGround) s += 0.05 * (1 - a * 0.5);
    s += this.bloom * (1 - a * 0.6);
    if (player.crouchT > 0.5) s *= 0.8;
    return s;
  }

  switchWeapon(i) {
    if (i === this.cur || i < 0 || i >= this.weapons.length) return;
    if (this.switchT > 0) { this.switchTo = i; return; }
    this.switchTo = i; this.switchT = 0.5;
    this.reloading = false;
    Sound.mech(1800, 0.3, 0.08);
  }

  startReload() {
    const w = this.w, d = w.def;
    if (this.reloading || this.busy || w.mag >= d.mag || w.reserve <= 0) return;
    this.reloading = true;
    if (d.shellReload) { this.shellPhase = 0.35; this.reloadT = 0; }
    else {
      this.reloadTotal = w.mag === 0 ? d.reloadEmpty : d.reload;
      this.reloadT = this.reloadTotal;
      this.reloadStage = 0;
    }
    Sound.mech(1600, 0.35, 0.07);
  }

  update(dt, input, player) {
    const w = this.w, d = w.def;
    this.sinceShot += dt;
    this.fireCd -= dt;
    this.bloom = Math.max(0, this.bloom - dt * 0.12);

    // ---- switching ----
    if (this.switchT > 0) {
      const before = this.switchT;
      this.switchT -= dt;
      if (before > 0.25 && this.switchT <= 0.25 && this.switchTo >= 0) {
        w.model.group.visible = false;
        this.cur = this.switchTo; this.switchTo = -1;
        this.w.model.group.visible = true;
        this.attachFlash();
        this.g.hud.weaponChanged();
      }
      if (this.switchT < 0) this.switchT = 0;
    }

    // ---- ADS ----
    const wantAds = input.mouse[2] && !this.busy && player.slideT <= 0;
    if (wantAds && player.sprinting) player.sprintCancel = 0.2;
    const adsSpeed = 1 / this.w.def.adsTime;
    this.adsT = clamp(this.adsT + (wantAds && !player.sprinting ? adsSpeed : -adsSpeed * 1.2) * dt, 0, 1);

    // sprint pose
    this.sprintT = clamp(this.sprintT + (player.sprinting ? 5 : -7) * dt, 0, 1);

    // ---- reload ----
    if (this.reloading) this.updateReload(dt);

    // ---- melee ----
    if (this.meleeT > 0) {
      this.meleeT -= dt;
      if (!this.meleeHit && this.meleeT < 0.32) { this.meleeHit = true; this.g.doMelee(); }
    }
    // ---- grenade ----
    if (this.throwT > 0) {
      this.throwT -= dt;
      if (!this.thrown && this.throwT < 0.35) { this.thrown = true; this.g.throwPlayerGrenade(); }
    }

    if (input.pressed.has('KeyV') && !this.busy) {
      this.meleeT = 0.55; this.meleeHit = false; this.reloading = false; Sound.swoosh();
      if (player.sprinting) player.sprintCancel = 0.3;
    }
    if (input.pressed.has('KeyG') && !this.busy && this.grenades > 0) {
      this.throwT = 0.7; this.thrown = false; this.reloading = false; this.grenades--;
      Sound.click(0.4);
      this.g.hud.weaponChanged();
    }
    if (input.pressed.has('KeyR')) this.startReload();
    if (input.pressed.has('Digit1')) this.switchWeapon(0);
    if (input.pressed.has('Digit2')) this.switchWeapon(1);
    if (input.pressed.has('Digit3')) this.switchWeapon(2);
    if (input.pressed.has('KeyQ')) this.switchWeapon((this.cur + 1) % this.weapons.length);
    if (input.wheel) this.switchWeapon((this.cur + (input.wheel > 0 ? 1 : this.weapons.length - 1)) % this.weapons.length);

    // ---- fire ----
    const want = d.auto ? input.mouse[0] : input.mousePressed[0];
    if (want) {
      if (player.sprinting) player.sprintCancel = 0.25;
      const canFire = !this.busy && this.fireCd <= 0 && this.sprintT < 0.35;
      if (d.shellReload && this.reloading && w.mag > 0 && input.mousePressed[0]) this.reloading = false;
      if (canFire && !this.reloading) {
        if (w.mag > 0) this.fire(player);
        else if (input.mousePressed[0]) {
          Sound.click(0.5);
          this.fireCd = 0.2;
          if (w.reserve > 0) this.startReload();
        }
      }
    }

    this.animate(dt, input, player);
  }

  updateReload(dt) {
    const w = this.w, d = w.def;
    if (d.shellReload) {
      this.shellPhase -= dt;
      if (this.shellPhase <= 0) {
        if (w.mag < d.mag && w.reserve > 0) {
          w.mag++; w.reserve--; Sound.mech(2200, 0.35, 0.05);
          this.shellPhase = d.reload;
          this.g.hud.ammoDirty = true;
        }
        if (w.mag >= d.mag || w.reserve <= 0) { this.reloading = false; this.pumpT = 0.45; Sound.mech(1200, 0.45, 0.1); }
      }
      return;
    }
    const before = this.reloadT;
    this.reloadT -= dt;
    const p = 1 - this.reloadT / this.reloadTotal;
    if (this.reloadStage === 0 && p > 0.25) { this.reloadStage = 1; Sound.mech(1400, 0.4, 0.07); }
    if (this.reloadStage === 1 && p > 0.6) { this.reloadStage = 2; Sound.mech(2000, 0.45, 0.06); }
    if (this.reloadStage === 2 && p > 0.85 && w.mag === 0) { this.reloadStage = 3; Sound.mech(1100, 0.45, 0.1); }
    if (this.reloadT <= 0 && before > 0) {
      const take = Math.min(d.mag - w.mag, w.reserve);
      w.mag += take; w.reserve -= take;
      this.reloading = false;
      this.g.hud.ammoDirty = true;
    }
  }

  fire(player) {
    const w = this.w, d = w.def, g = this.g;
    w.mag--;
    this.fireCd = 60 / d.rpm;
    this.sinceShot = 0;
    this.shotCount++;
    g.stats.shots++;
    const spread = this.spread(player);
    const cam = g.camera;
    const origin = cam.position;
    const fwd = new V3(0, 0, -1).applyQuaternion(cam.quaternion);
    const right = new V3(1, 0, 0).applyQuaternion(cam.quaternion);
    const up = new V3(0, 1, 0).applyQuaternion(cam.quaternion);
    // approximate world muzzle position for tracers
    const a = smooth(this.adsT);
    const muzzleWorld = origin.clone().addScaledVector(fwd, 0.9).addScaledVector(right, lerp(0.16, 0.0, a)).addScaledVector(up, lerp(-0.12, -0.04, a));
    let anyHit = false;
    for (let i = 0; i < d.pellets; i++) {
      const ang = rand(0, TAU), r = Math.sqrt(Math.random()) * spread;
      const dir = fwd.clone().addScaledVector(right, Math.cos(ang) * Math.tan(r)).addScaledVector(up, Math.sin(ang) * Math.tan(r)).normalize();
      const res = g.fireBullet(origin, dir, d);
      if (res.enemy) anyHit = true;
      if (d.pellets > 1 ? i < 3 : this.shotCount % d.tracerEvery === 0) g.effects.tracer(muzzleWorld, res.point, 380, 4, 3);
    }
    if (anyHit) g.stats.hits++;
    // recoil
    const adsMul = lerp(1, 0.65, a) * (player.crouchT > 0.5 ? 0.8 : 1);
    const v = d.recoilV * adsMul * rand(0.8, 1.2);
    player.pitch += v;
    player.recoilRecover += v * 0.55;
    player.yaw += rand(-1, 1) * d.recoilH * adsMul + d.recoilH * 0.25;
    this.kick = Math.min(this.kick + 0.6 * d.kick, 2.5);
    this.kickRot = Math.min(this.kickRot + 0.05 * d.kick, 0.25);
    this.bloom = Math.min(this.bloom + d.bloom, d.bloomMax);
    g.player.shake = Math.max(g.player.shake, 0.08 * d.kick);
    // flash
    this.flashT = 0.045;
    this.flash.visible = true;
    this.flash.rotation.z = rand(0, TAU);
    const fs = d.pellets > 1 ? 1.5 : rand(0.8, 1.15);
    this.flash.scale.set(fs, fs, fs);
    this.flashLight.intensity = 3;
    g.effects.playerFlash(muzzleWorld);
    Sound.gun(d.sound, 1, 0);
    if (w.key === 'shotgun') this.pumpT = 0.5;
    if (w.key === 'pistol') this.slideT = 0.07;
    g.alertEnemies(player.pos, 45);
    g.hud.ammoDirty = true;
    if (w.mag === 0 && w.reserve > 0 && !d.shellReload) setTimeout(() => { if (this.w === w && w.mag === 0) this.startReload(); }, 250);
  }

  animate(dt, input, player) {
    const w = this.w, d = w.def, m = w.model;
    const a = smooth(this.adsT);
    const t = this.g.time;
    // sway from mouse
    this.swayX = damp(this.swayX, clamp(-input.mdx * 0.0006, -0.04, 0.04), 10, dt);
    this.swayY = damp(this.swayY, clamp(input.mdy * 0.0006, -0.04, 0.04), 10, dt);
    this.kick = damp(this.kick, 0, 16, dt);
    this.kickRot = damp(this.kickRot, 0, 12, dt);
    const sw = 1 - a * 0.85;

    let px = lerp(d.hipPos[0], d.adsPos[0], a);
    let py = lerp(d.hipPos[1], d.adsPos[1], a);
    let pz = lerp(d.hipPos[2], d.adsPos[2], a);
    let rx = 0, ry = 0, rz = 0;

    // bob
    const hs = Math.hypot(player.vel.x, player.vel.z);
    const bobAmt = clamp(hs / 5, 0, 1.5) * (player.onGround ? 1 : 0.2) * sw;
    px += Math.sin(player.bobT) * 0.012 * bobAmt;
    py += -Math.abs(Math.cos(player.bobT)) * 0.012 * bobAmt;
    rz += Math.sin(player.bobT) * 0.02 * bobAmt;
    // idle breathing
    py += Math.sin(t * 1.7) * 0.003 * sw;
    px += Math.sin(t * 0.9) * 0.002 * sw;
    // sway
    px += this.swayX * sw; py += this.swayY * sw;
    ry += this.swayX * 1.5 * sw; rx += this.swayY * 1.0 * sw;
    // landing / vertical velocity
    py += clamp(-player.vel.y * 0.004, -0.03, 0.03) * sw;
    // sprint pose
    const s = smooth(this.sprintT);
    px += 0.04 * s; py -= 0.05 * s; pz += 0.03 * s;
    rx -= 0.25 * s; ry += 0.75 * s; rz += 0.25 * s;
    px += Math.sin(player.bobT) * 0.03 * s; py += Math.abs(Math.cos(player.bobT)) * 0.02 * s;
    // slide tilt
    if (player.slideT > 0) { rz += 0.25; px -= 0.03; }
    // recoil
    pz += this.kick * 0.035;
    rx += this.kickRot;
    py += this.kick * 0.004;
    // reload
    if (this.reloading) {
      let p;
      if (d.shellReload) p = 0.5; else p = 1 - this.reloadT / this.reloadTotal;
      const dip = d.shellReload ? 1 : Math.sin(clamp(p, 0, 1) * Math.PI);
      py -= 0.06 * dip; rx -= 0.25 * dip; rz -= 0.5 * dip; ry += 0.2 * dip; px -= 0.02 * dip;
      if (m.mag) {
        const out = p > 0.2 && p < 0.65 ? Math.sin((p - 0.2) / 0.45 * Math.PI) : 0;
        m.mag.position.set(m.magBase.x, m.magBase.y - out * 0.25, m.magBase.z + out * 0.05);
        m.mag.visible = !(p > 0.35 && p < 0.5);
      }
      if (d.shellReload) {
        py += Math.sin(this.shellPhase / d.reload * Math.PI) * 0.01;
      }
    } else if (m.mag) { m.mag.position.copy(m.magBase); m.mag.visible = true; }
    // switch
    if (this.switchT > 0) {
      const k = this.switchT > 0.25 ? (0.5 - this.switchT) / 0.25 : this.switchT / 0.25;
      py -= 0.3 * smooth(k); rx -= 0.8 * smooth(k);
    }
    // melee
    if (this.meleeT > 0) {
      const p = 1 - this.meleeT / 0.55;
      const k = p < 0.35 ? p / 0.35 : 1 - (p - 0.35) / 0.65;
      px -= 0.12 * smooth(k); pz -= 0.18 * smooth(k); rz += 0.9 * smooth(k); ry += 0.6 * smooth(k); py += 0.03 * smooth(k);
    }
    // grenade throw
    if (this.throwT > 0) {
      const p = 1 - this.throwT / 0.7;
      const k = Math.sin(clamp(p, 0, 1) * Math.PI);
      py -= 0.25 * k; rx -= 0.6 * k;
    }
    // shotgun pump
    if (m.pump) {
      if (this.pumpT > 0) {
        this.pumpT -= dt;
        const p = 1 - this.pumpT / 0.5;
        const k = p > 0.3 && p < 0.9 ? Math.sin((p - 0.3) / 0.6 * Math.PI) : 0;
        m.pump.position.z = m.pumpBase.z + k * 0.09;
        if (p > 0.45 && !this.pumpSound) { this.pumpSound = true; Sound.mech(1100, 0.5, 0.12); }
        rx += k * 0.05;
      } else { m.pump.position.z = m.pumpBase.z; this.pumpSound = false; }
    }
    if (m.slide) {
      if (this.slideT > 0) this.slideT -= dt;
      m.slide.position.z = (this.slideT > 0 || w.mag === 0) ? 0.03 : 0;
    }

    this.root.position.set(px, py, pz);
    this.root.rotation.set(rx, ry, rz);

    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 80);
    // viewmodel camera FOV narrows slightly when aiming
    this.cam.fov = lerp(64, 52, a);
    this.cam.updateProjectionMatrix();
  }
}
