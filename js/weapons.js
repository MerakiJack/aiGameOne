import './post.js';   // load order: see main.js
import { Bus, TAU, V3, canvasTexture, clamp, damp, lerp, rand, rnd, roundBoxGeo, smooth } from './util.js';
import { Sound } from './audio.js';
import { Tex } from './textures.js';
import { Models } from './models.js';
import { levelAssets } from './level.js';
import { mergeStatic } from './props.js';
import { Perks } from './progress.js';
import { Upg } from './upgrades.js';
import { Pad } from './gamepad.js';
// Weapon definitions, first-person viewmodels and firing logic

export const WEAPONS = {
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
  // unlocked in the safehouse workshop (Extraction): alternative main guns
  smg: {
    name: 'K9 SMG', auto: true, rpm: 900, dmg: 22, headMult: 1.8, pellets: 1,
    mag: 32, reserve: 256, maxReserve: 320, reload: 1.7, reloadEmpty: 2.1,
    hip: 0.028, ads: 0.008, move: 0.02, bloom: 0.005, bloomMax: 0.035,
    recoilV: 0.0075, recoilH: 0.005, kick: 0.8, adsFov: 58, adsTime: 0.15,
    range: 120, falloff: [12, 35, 0.55], sound: 'smg',
    hipPos: [0.16, -0.165, -0.34], adsPos: [0, -0.078, -0.26], tracerEvery: 3,
  },
  dmr: {
    name: 'MR-10 MARKSMAN', auto: false, rpm: 240, dmg: 75, headMult: 2.4, pellets: 1,
    mag: 10, reserve: 60, maxReserve: 80, reload: 2.2, reloadEmpty: 2.7,
    hip: 0.05, ads: 0.0008, move: 0.05, bloom: 0.02, bloomMax: 0.04,
    recoilV: 0.03, recoilH: 0.006, kick: 1.6, adsFov: 26, adsTime: 0.28, adsSens: 0.33, scope: true,
    range: 300, falloff: [60, 150, 0.85], sound: 'dmr',
    hipPos: [0.17, -0.175, -0.36], adsPos: [0, -0.093, -0.3], tracerEvery: 1,
  },
  // bolt-action: one round, then work the bolt. Drops anything short of a warlord with a headshot.
  sniper: {
    name: 'L96 LONGBOW', auto: false, rpm: 46, dmg: 150, headMult: 2.2, pellets: 1,
    mag: 5, reserve: 30, maxReserve: 40, reload: 2.9, reloadEmpty: 3.3,
    hip: 0.07, ads: 0.0004, move: 0.06, bloom: 0.03, bloomMax: 0.05,
    recoilV: 0.055, recoilH: 0.008, kick: 2.4, adsFov: 15, adsTime: 0.34, adsSens: 0.22, scope: true, bolt: true,
    range: 400, falloff: [90, 220, 0.9], sound: 'sniper', noise: 60,
    hipPos: [0.17, -0.175, -0.36], adsPos: [0, -0.088, -0.3], tracerEvery: 1,
  },
  // belt-fed: a hundred rounds, slow to bring up, slower to reload, and it slows you down
  lmg: {
    name: 'M60 "HOG"', auto: true, rpm: 600, dmg: 34, headMult: 1.9, pellets: 1,
    mag: 100, reserve: 200, maxReserve: 300, reload: 5.2, reloadEmpty: 5.6,
    hip: 0.05, ads: 0.007, move: 0.05, bloom: 0.004, bloomMax: 0.04,
    recoilV: 0.012, recoilH: 0.007, kick: 1.3, adsFov: 54, adsTime: 0.36, moveMult: 0.9, belt: true,
    range: 240, falloff: [35, 80, 0.75], sound: 'lmg',
    hipPos: [0.17, -0.19, -0.36], adsPos: [0, -0.108, -0.27], tracerEvery: 2,
  },
};
export const WEAPON_ORDER = ['rifle', 'shotgun', 'pistol'];
export const ALL_WEAPONS = ['rifle', 'smg', 'dmr', 'sniper', 'lmg', 'shotgun', 'pistol'];
export const GRENADE_TYPES = ['frag', 'smoke', 'flash'];
export const GRENADE_NAMES = { frag: 'FRAG', smoke: 'SMOKE', flash: 'FLASH' };

// Which attachments a gun shows / uses. In Survival nothing is upgraded.
export function weaponMods(key, raid) {
  if (!raid) return {};
  const L = (id) => Upg.lvl(id), primary = key !== 'shotgun' && key !== 'pistol';
  return {
    optic: !!L('W1') && (key === 'rifle' || key === 'smg' || key === 'lmg'),
    sup: !!L('W6') && ((primary && key !== 'lmg') || key === 'pistol'),
    ext: !!L('W2'),
    comp: !!L('W3') && primary,
    grip: !!L('W4') && (primary || key === 'shotgun'),
    choke: !!L('W5') && key === 'shotgun',
    mk: L('G1'),
  };
}
// a weapon's stats with this player's upgrades applied
export const WEAPON_HOOKS = [];   // later modules adjust a gun's stats here (gun levels)
export function weaponDef(key, raid) {
  const d = Object.assign({}, WEAPONS[key]);
  d.falloff = d.falloff.slice();
  const m = weaponMods(key, raid);
  if (m.mk) { d.dmg *= 1 + 0.12 * m.mk; d.name += m.mk === 1 ? ' MK II' : ' MK III'; }
  if (m.ext) { d.mag = Math.round(d.mag * 1.5); if (d.shellReload) d.reserve += d.mag - WEAPONS[key].mag; }
  if (m.optic) { d.ads *= 0.55; d.adsFov -= 4; }
  if (m.comp) { d.recoilV *= 0.7; d.recoilH *= 0.7; d.kick *= 0.8; }
  if (m.grip) { d.hip *= 0.75; d.move *= 0.8; d.adsTime *= 0.8; }
  if (m.choke) { d.hip *= 0.7; d.ads *= 0.7; d.falloff = [13, 38, 0.35]; d.range = 80; }
  // how far away raiders hear a shot
  d.noise = d.noise || (key === 'shotgun' ? 55 : key === 'pistol' ? 38 : 45);
  if (m.sup) { d.sup = true; d.noise = 11; d.falloff = [d.falloff[0] * 0.9, d.falloff[1] * 0.9, d.falloff[2]]; }
  // perks and mutators (Extraction only)
  d.reload *= Perks.val('reload'); if (d.reloadEmpty) d.reloadEmpty *= Perks.val('reload');
  d.recoilV *= Perks.val('recoil'); d.recoilH *= Perks.val('recoil'); d.ads *= Perks.val('recoil');
  d.headMult *= Perks.val('head');
  d.dmg *= Perks.val('dmg');
  if (raid) for (const h of WEAPON_HOOKS) h(key, d);
  if (raid && typeof game !== 'undefined' && game && game.mut && game.mut('glass')) d.dmg *= 1.5;
  return d;
}

export function buildViewModels() {
  // materials: worn gunmetal, moulded polymer, painted furniture, cloth. Each takes a shared
  // near-white detail texture (grain or weave) and tints it; `rough` scales the texture's roughness.
  const { T } = levelAssets();
  const S = (tex, color, rough, metalness = 0, ns = 1) => {
    const m = Tex.apply(new THREE.MeshStandardMaterial({ color, metalness }), tex, ns);
    m.roughness = rough; m.userData.keep = true;
    return m;
  };
  const mat = {
    metal: S(T.grain, 0x2e3033, 0.62, 0.8),
    poly: S(T.grain, 0x1d1e20, 0.9, 0),
    tan: S(T.grain, 0x8d7652, 0.95, 0),
    sleeve: S(T.fabric, 0x60644a, 1, 0),
    glove: S(T.fabric, 0x2c2925, 0.9, 0),
    wood: S(T.timber, 0x7a4e2c, 0.75, 0),
    dot: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
    lens: new THREE.MeshStandardMaterial({ color: 0x88aacc, transparent: true, opacity: 0.12, roughness: 0, metalness: 1 }),
    brass: S(T.grain, 0xc8a050, 0.45, 0.9),
  };
  mat.dot.color.multiplyScalar(3);   // bright enough to bloom a little
  for (const k of ['metal', 'poly', 'tan', 'sleeve', 'glove', 'wood', 'brass']) mat[k].vertexColors = true;   // the models carry baked shading
  // parts thick enough to show an edge get softened corners; slivers stay plain boxes
  const box = (w, h, d) => Math.min(w, h, d) >= 0.009 ? roundBoxGeo(w, h, d, Math.min(0.006, Math.min(w, h, d) * 0.28), 0.16) : new THREE.BoxGeometry(w, h, d);
  const cyl = (r, l, seg = 12) => { const g = new THREE.CylinderGeometry(r, r, l, Math.max(seg, r > 0.015 ? 20 : 12)); g.rotateX(Math.PI / 2); return g; };
  function part(parent, geo, m, x, y, z, rx = 0, ry = 0, rz = 0) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
    parent.add(mesh); return mesh;
  }
  // forearm from elbow to wrist: a tapered sleeve with a cuff at the wrist
  const UP = new V3(0, 1, 0);
  function limb(g, from, to, thick, m) {
    const a = new V3(...from), b = new V3(...to);
    const len = a.distanceTo(b), q = new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize());
    const sleeve = new THREE.CylinderGeometry(thick * 0.5, thick * 0.66, len, 14, 3);
    const p = sleeve.attributes.position;       // a few soft folds along the sleeve
    for (let i = 0; i < p.count; i++) { const k = 1 + 0.045 * Math.sin(p.getY(i) / len * 19 + Math.atan2(p.getZ(i), p.getX(i)) * 2); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    sleeve.computeVertexNormals();
    const mesh = new THREE.Mesh(sleeve, m);
    mesh.position.copy(a).add(b).multiplyScalar(0.5); mesh.quaternion.copy(q);
    g.add(mesh);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(thick * 0.54, thick * 0.54, 0.03, 14), mat.glove);
    cuff.position.copy(b).addScaledVector(b.clone().sub(a).normalize(), -0.012); cuff.quaternion.copy(q);
    g.add(cuff);
    return mesh;
  }
  const hand = (w, h, d) => roundBoxGeo(w, h, d, Math.min(w, h, d) * 0.42, 0.1);
  function arms(g, rightHand, leftHand) {
    part(g, hand(0.058, 0.078, 0.092), mat.glove, rightHand[0], rightHand[1], rightHand[2], -0.3);
    limb(g, [rightHand[0] + 0.2, rightHand[1] - 0.24, rightHand[2] + 0.34], [rightHand[0] + 0.01, rightHand[1] - 0.02, rightHand[2] + 0.04], 0.085, mat.sleeve);
    part(g, hand(0.068, 0.062, 0.112), mat.glove, leftHand[0], leftHand[1], leftHand[2], 0, 0, 0.3);
    limb(g, [leftHand[0] - 0.2, leftHand[1] - 0.26, leftHand[2] + 0.3], [leftHand[0] - 0.01, leftHand[1] - 0.03, leftHand[2] + 0.02], 0.085, mat.sleeve);
  }
  const models = {};
  // attachment helpers: each attachment is its own group so it can be shown or hidden
  const grp = (parent, build) => { const q = new THREE.Group(); build(q); parent.add(q); return q; };
  // open-frame red dot on a rail whose top is at railTop; the dot sits railTop + 0.033 high
  const optic = (g, rt, z) => grp(g, (q) => {
    part(q, box(0.045, 0.02, 0.09), mat.poly, 0, rt + 0.011, z);
    part(q, box(0.006, 0.05, 0.06), mat.poly, -0.021, rt + 0.041, z);
    part(q, box(0.006, 0.05, 0.06), mat.poly, 0.021, rt + 0.041, z);
    part(q, box(0.048, 0.008, 0.06), mat.poly, 0, rt + 0.069, z);
    part(q, cyl(0.009, 0.015, 8), mat.poly, 0.03, rt + 0.039, z);           // brightness knob
    part(q, new THREE.PlaneGeometry(0.036, 0.045), mat.lens, 0, rt + 0.041, z - 0.02);
    part(q, new THREE.SphereGeometry(0.0014, 8, 6), mat.dot, 0, rt + 0.033, z - 0.025);
  });
  // flip-up iron sights: rear aperture ears and a front post whose tip is at sightY
  const irons = (g, rt, zRear, zFront, sightY) => grp(g, (q) => {
    part(q, box(0.032, 0.014, 0.03), mat.poly, 0, rt + 0.007, zRear);
    for (const sx of [-1, 1]) part(q, box(0.007, sightY - rt + 0.006, 0.016), mat.poly, sx * 0.012, (rt + sightY + 0.006) / 2, zRear);
    part(q, box(0.022, 0.016, 0.024), mat.poly, 0, rt + 0.008, zFront);
    for (const sx of [-1, 1]) part(q, box(0.004, sightY - rt + 0.004, 0.012), mat.poly, sx * 0.011, (rt + sightY + 0.004) / 2, zFront); // post guards
    part(q, box(0.0035, sightY - rt, 0.004), mat.poly, 0, (rt + sightY) / 2, zFront);
  });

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
    arms(g, [0.0, -0.11, 0.07], [0.0, -0.055, -0.4]);
    mergeStatic(g);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.005, -0.82); g.add(muzzle);
    const att = {
      optic: optic(g, 0.057, -0.05), iron: irons(g, 0.057, 0.06, -0.49, 0.09),
      ext: grp(magG, (q) => { part(q, box(0.04, 0.09, 0.072), mat.poly, 0, -0.215, -0.06, 0.45); part(q, box(0.044, 0.016, 0.078), mat.poly, 0, -0.26, -0.082, 0.45); }),
      comp: grp(g, (q) => { part(q, cyl(0.025, 0.085, 10), mat.metal, 0, 0.005, -0.79); for (let i = 0; i < 3; i++) part(q, box(0.054, 0.008, 0.01), mat.poly, 0, 0.005, -0.765 - i * 0.022); }),
      grip: grp(g, (q) => part(q, box(0.03, 0.085, 0.035), mat.poly, 0, -0.075, -0.32)),
      sup: grp(g, (q) => { part(q, cyl(0.024, 0.2, 14), mat.poly, 0, 0.005, -0.9); part(q, cyl(0.026, 0.02, 14), mat.metal, 0, 0.005, -0.81); }),
    };
    models.rifle = { group: g, muzzle, mag: magG, magBase: magG.position.clone(), att };
  }

  // ---- SMG ----
  {
    const g = new THREE.Group();
    part(g, box(0.05, 0.07, 0.32), mat.metal, 0, 0, -0.08);                 // receiver
    part(g, box(0.03, 0.01, 0.26), mat.poly, 0, 0.04, -0.08);               // top rail (top at 0.045)
    part(g, cyl(0.022, 0.16, 10), mat.poly, 0, 0.005, -0.3);                // barrel shroud
    part(g, cyl(0.01, 0.1, 8), mat.metal, 0, 0.005, -0.42);                 // barrel
    part(g, box(0.012, 0.02, 0.04), mat.poly, 0.03, 0.012, -0.02);          // charging handle
    const magG = new THREE.Group(); magG.position.set(0, -0.06, -0.12); g.add(magG);
    part(magG, box(0.035, 0.15, 0.05), mat.poly, 0, -0.06, 0, 0.06);
    part(g, box(0.012, 0.008, 0.06), mat.poly, 0, -0.045, 0.02);            // trigger guard
    part(g, box(0.036, 0.1, 0.048), mat.poly, 0, -0.08, 0.07, -0.3);        // grip
    for (const y of [-0.005, -0.045]) part(g, box(0.008, 0.008, 0.24), mat.metal, 0, y, 0.2); // folding wire stock
    part(g, box(0.04, 0.07, 0.02), mat.poly, 0, -0.025, 0.32);
    part(g, box(0.008, 0.018, 0.36), mat.sleeve, -0.03, -0.04, -0.02);       // sling
    arms(g, [0.0, -0.11, 0.08], [0.0, -0.045, -0.3]);
    mergeStatic(g);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.005, -0.48); g.add(muzzle);
    const att = {
      optic: optic(g, 0.045, -0.08), iron: irons(g, 0.045, 0.03, -0.18, 0.078),
      ext: grp(magG, (q) => part(q, box(0.037, 0.08, 0.052), mat.poly, 0, -0.17, 0.008, 0.06)),
      comp: grp(g, (q) => { part(q, cyl(0.019, 0.07, 10), mat.metal, 0, 0.005, -0.46); part(q, box(0.044, 0.007, 0.01), mat.poly, 0, 0.005, -0.45); }),
      grip: grp(g, (q) => part(q, box(0.028, 0.08, 0.032), mat.poly, 0, -0.06, -0.24)),
      sup: grp(g, (q) => part(q, cyl(0.023, 0.17, 14), mat.poly, 0, 0.005, -0.55)),
    };
    models.smg = { group: g, muzzle, mag: magG, magBase: magG.position.clone(), att };
  }

  // ---- Marksman rifle ----
  {
    const g = new THREE.Group();
    part(g, box(0.06, 0.07, 0.36), mat.metal, 0, 0, -0.05);                 // receiver
    part(g, box(0.034, 0.012, 0.3), mat.poly, 0, 0.042, -0.08);             // rail (top 0.048)
    part(g, box(0.062, 0.064, 0.3), mat.tan, 0, 0.002, -0.38);              // handguard
    part(g, cyl(0.013, 0.42), mat.metal, 0, 0.008, -0.72);                  // barrel
    part(g, cyl(0.02, 0.06, 10), mat.poly, 0, 0.008, -0.93);                // muzzle brake
    const magG = new THREE.Group(); magG.position.set(0, -0.06, -0.1); g.add(magG);
    part(magG, box(0.045, 0.09, 0.07), mat.poly, 0, -0.04, 0);
    part(g, box(0.012, 0.008, 0.07), mat.poly, 0, -0.045, 0.06);
    part(g, box(0.038, 0.11, 0.05), mat.poly, 0, -0.09, 0.1, -0.35);        // grip
    part(g, box(0.055, 0.1, 0.28), mat.tan, 0, -0.025, 0.3);                // stock
    part(g, box(0.056, 0.04, 0.14), mat.tan, 0, 0.035, 0.29);               // cheek rest
    part(g, box(0.058, 0.115, 0.025), mat.poly, 0, -0.025, 0.45);           // buttpad
    // scope: rings, tube, bells
    for (const z of [0.0, -0.16]) part(g, box(0.03, 0.04, 0.02), mat.poly, 0, 0.068, z);
    part(g, cyl(0.019, 0.26, 14), mat.metal, 0, 0.093, -0.08);
    part(g, cyl(0.027, 0.07, 14), mat.metal, 0, 0.093, -0.24);
    part(g, cyl(0.024, 0.06, 14), mat.metal, 0, 0.093, 0.07);
    part(g, cyl(0.01, 0.025, 8), mat.poly, 0, 0.12, -0.08);                 // turret
    part(g, cyl(0.01, 0.025, 8), mat.poly, 0.026, 0.093, -0.08, 0, 0, Math.PI / 2);
    part(g, new THREE.CircleGeometry(0.024, 16), mat.lens, 0, 0.093, -0.276);
    arms(g, [0.0, -0.115, 0.1], [0.0, -0.05, -0.4]);
    mergeStatic(g);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.008, -0.97); g.add(muzzle);
    const att = {
      ext: grp(magG, (q) => part(q, box(0.045, 0.06, 0.07), mat.poly, 0, -0.11, 0)),
      comp: grp(g, (q) => { part(q, cyl(0.026, 0.08, 10), mat.metal, 0, 0.008, -0.94); for (let i = 0; i < 2; i++) part(q, box(0.06, 0.008, 0.012), mat.poly, 0, 0.008, -0.925 - i * 0.03); }),
      grip: grp(g, (q) => part(q, box(0.03, 0.08, 0.035), mat.poly, 0, -0.065, -0.33)),
      sup: grp(g, (q) => part(q, cyl(0.026, 0.2, 14), mat.poly, 0, 0.008, -1.04)),
    };
    models.dmr = { group: g, muzzle, mag: magG, magBase: magG.position.clone(), att };
  }

  // ---- Bolt-action sniper ----
  {
    const g = new THREE.Group();
    part(g, box(0.05, 0.055, 0.34), mat.metal, 0, 0.005, -0.06);              // action
    part(g, box(0.06, 0.07, 0.62), mat.tan, 0, -0.03, -0.12);                 // chassis and fore-end
    part(g, cyl(0.014, 0.62), mat.metal, 0, 0.01, -0.62);                     // heavy barrel
    part(g, cyl(0.021, 0.07, 10), mat.poly, 0, 0.01, -0.95);                  // brake
    const boltG = new THREE.Group(); boltG.position.set(0.03, 0.012, 0.06); g.add(boltG);
    part(boltG, box(0.05, 0.012, 0.012), mat.metal, 0.02, -0.008, 0);
    part(boltG, new THREE.SphereGeometry(0.013, 8, 6), mat.poly, 0.048, -0.018, 0);
    const magG = new THREE.Group(); magG.position.set(0, -0.065, -0.08); g.add(magG);
    part(magG, box(0.04, 0.06, 0.09), mat.poly, 0, -0.02, 0);
    part(g, box(0.036, 0.1, 0.05), mat.tan, 0, -0.1, 0.11, -0.4);             // grip
    part(g, box(0.055, 0.11, 0.3), mat.tan, 0, -0.035, 0.31);                 // stock
    part(g, box(0.056, 0.04, 0.16), mat.poly, 0, 0.03, 0.3);                  // cheek piece
    part(g, box(0.058, 0.12, 0.025), mat.poly, 0, -0.035, 0.47);
    for (const sx of [-1, 1]) part(g, box(0.008, 0.008, 0.2), mat.metal, sx * 0.022, -0.072, -0.34);   // folded bipod
    for (const z of [0.02, -0.17]) part(g, box(0.032, 0.045, 0.022), mat.poly, 0, 0.055, z);          // scope rings
    part(g, cyl(0.021, 0.32, 14), mat.metal, 0, 0.088, -0.08);
    part(g, cyl(0.032, 0.09, 14), mat.metal, 0, 0.088, -0.28);
    part(g, cyl(0.026, 0.07, 14), mat.metal, 0, 0.088, 0.1);
    part(g, cyl(0.011, 0.028, 8), mat.poly, 0, 0.118, -0.08);
    part(g, new THREE.CircleGeometry(0.029, 16), mat.lens, 0, 0.088, -0.326);
    arms(g, [0.0, -0.12, 0.11], [0.0, -0.07, -0.36]);
    mergeStatic(g);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.01, -0.99); g.add(muzzle);
    const att = {
      ext: grp(magG, (q) => part(q, box(0.04, 0.05, 0.09), mat.poly, 0, -0.075, 0)),
      comp: grp(g, (q) => { part(q, cyl(0.027, 0.08, 10), mat.metal, 0, 0.01, -0.96); for (let i = 0; i < 2; i++) part(q, box(0.062, 0.008, 0.012), mat.poly, 0, 0.01, -0.945 - i * 0.03); }),
      grip: grp(g, (q) => part(q, box(0.03, 0.08, 0.035), mat.poly, 0, -0.1, -0.3)),
      sup: grp(g, (q) => part(q, cyl(0.028, 0.22, 14), mat.poly, 0, 0.01, -1.07)),
    };
    models.sniper = { group: g, muzzle, mag: magG, magBase: magG.position.clone(), bolt: boltG, boltBase: boltG.position.clone(), att };
  }

  // ---- LMG ----
  {
    const g = new THREE.Group();
    part(g, box(0.07, 0.085, 0.46), mat.metal, 0, 0, -0.06);                  // receiver
    const cover = new THREE.Group(); cover.position.set(0, 0.045, 0.12); g.add(cover);   // feed cover, hinged at the back
    part(cover, box(0.072, 0.02, 0.26), mat.metal, 0, 0.008, -0.13);
    part(cover, box(0.034, 0.012, 0.2), mat.poly, 0, 0.024, -0.13);
    part(g, box(0.066, 0.06, 0.3), mat.tan, 0, -0.012, -0.42);                // handguard
    part(g, cyl(0.016, 0.5), mat.metal, 0, 0.012, -0.68);                     // barrel
    part(g, cyl(0.012, 0.3), mat.metal, 0, -0.025, -0.6);                     // gas tube
    part(g, cyl(0.024, 0.07, 10), mat.poly, 0, 0.012, -0.95);                 // flash hider
    part(g, box(0.012, 0.012, 0.18), mat.metal, 0.034, 0.07, -0.42);           // carry handle
    for (const z of [-0.34, -0.5]) part(g, box(0.012, 0.04, 0.012), mat.metal, 0.034, 0.05, z);
    const magG = new THREE.Group(); magG.position.set(-0.075, -0.07, -0.1); g.add(magG);   // belt box on the left side
    part(magG, box(0.09, 0.13, 0.15), mat.sleeve, 0, 0, 0);
    part(magG, box(0.092, 0.02, 0.152), mat.poly, 0, 0.065, 0);
    for (let i = 0; i < 4; i++) part(magG, box(0.014, 0.012, 0.04), mat.brass, 0.045 + i * 0.012, 0.085 + i * 0.006, 0);   // belt into the feed tray
    part(g, box(0.012, 0.008, 0.07), mat.poly, 0, -0.055, 0.05);
    part(g, box(0.04, 0.11, 0.05), mat.poly, 0, -0.1, 0.1, -0.3);
    part(g, box(0.058, 0.1, 0.3), mat.tan, 0, -0.015, 0.33);                  // stock
    part(g, box(0.06, 0.12, 0.025), mat.poly, 0, -0.015, 0.49);
    for (const sx of [-1, 1]) part(g, box(0.008, 0.008, 0.24), mat.metal, sx * 0.028, -0.06, -0.52);   // folded bipod
    arms(g, [0.0, -0.12, 0.1], [0.0, -0.075, -0.42]);
    mergeStatic(g);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.012, -0.99); g.add(muzzle);
    const att = {
      optic: optic(g, 0.075, -0.02), iron: irons(g, 0.075, 0.04, -0.86, 0.108),
      ext: grp(magG, (q) => part(q, box(0.094, 0.05, 0.154), mat.sleeve, 0, -0.085, 0)),
      comp: grp(g, (q) => { part(q, cyl(0.03, 0.08, 10), mat.metal, 0, 0.012, -0.96); part(q, box(0.066, 0.008, 0.012), mat.poly, 0, 0.012, -0.95); }),
      grip: grp(g, (q) => part(q, box(0.03, 0.085, 0.035), mat.poly, 0, -0.085, -0.36)),
    };
    models.lmg = { group: g, muzzle, mag: magG, magBase: magG.position.clone(), cover, att };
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
    const att = {
      ext: grp(g, (q) => { part(q, cyl(0.014, 0.12), mat.metal, 0, -0.022, -0.63); part(q, cyl(0.017, 0.02), mat.poly, 0, -0.022, -0.69); }),
      choke: grp(g, (q) => part(q, cyl(0.021, 0.05, 10), mat.poly, 0, 0.02, -0.66)),
      grip: grp(pump, (q) => part(q, box(0.03, 0.08, 0.035), mat.poly, 0, -0.07, 0.01)),
    };
    models.shotgun = { group: g, muzzle, pump, pumpBase: pump.position.clone(), att };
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
    part(g, hand(0.055, 0.07, 0.08), mat.glove, 0.01, -0.06, 0.045, -0.22);
    part(g, hand(0.05, 0.065, 0.07), mat.glove, -0.025, -0.07, 0.03, -0.22, 0, 0.3);
    limb(g, [0.17, -0.3, 0.36], [0.01, -0.07, 0.07], 0.08, mat.sleeve);
    limb(g, [-0.2, -0.3, 0.34], [-0.03, -0.08, 0.06], 0.08, mat.sleeve);
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.032, -0.14); g.add(muzzle);
    // the magazine sits inside the grip and only shows when it drops out on a reload
    const magG = new THREE.Group(); magG.position.set(0, -0.055, 0.04); g.add(magG);
    part(magG, box(0.024, 0.1, 0.038), mat.metal, 0, 0, 0, -0.22);
    const att = {
      ext: grp(g, (q) => part(q, box(0.034, 0.04, 0.052), mat.poly, 0, -0.125, 0.06, -0.22)),
      sup: grp(g, (q) => part(q, cyl(0.017, 0.13, 12), mat.poly, 0, 0.032, -0.2)),
    };
    models.pistol = { group: g, muzzle, slide, mag: magG, magBase: magG.position.clone(), att };
  }

  // The guns and the arms holding them are Blender models (tools/blender/guns.py). Parts that move
  // (magazine, bolt, pump, slide, feed cover) come as groups at their pivots; att_* parts are the
  // workshop attachments, shown or hidden by Arsenal.configure.
  const viewModel = (key) => {
    const parents = key === 'shotgun' ? { att_grip: 'pump' } : key === 'pistol' ? {} : { att_ext: 'mag' };
    const b = Models.build(key, mat, { parents, tex: 0.16, cast: false }), out = { group: b.group, att: {} };
    for (const [n, g] of Object.entries(b.parts)) {
      if (n === 'body') continue;
      if (n.startsWith('att_')) out.att[n.slice(4)] = g;
      else { out[n] = g; out[n + 'Base'] = g.position.clone(); }
    }
    out.muzzle = new THREE.Object3D(); out.muzzle.position.copy(Models.point(key, 'muzzle')); b.group.add(out.muzzle);
    return out;
  };
  for (const k of ALL_WEAPONS) if (Models.has(k)) models[k] = viewModel(k);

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
  fm.color.setScalar(4);   // bright enough to bloom
  const flash = new THREE.Group();
  const front = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), fm);
  flash.add(front);
  const side1 = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.12), fm); side1.rotation.y = Math.PI / 2; side1.position.z = -0.1; flash.add(side1);
  const side2 = side1.clone(); side2.rotation.x = Math.PI / 2; flash.add(side2);
  flash.visible = false;

  return { models, flash };
}

export class Arsenal {
  constructor(game) {
    this.g = game;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.01, 10);
    this.scene.add(new THREE.HemisphereLight(0xe8eef4, 0x7a6a50, 0.35));   // the sky (environment map) does most of the fill
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.6); sun.position.set(-0.4, 1, 0.5); this.scene.add(sun);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 2, 2); this.flashLight.position.set(0.1, 0, -0.8);
    this.scene.add(this.flashLight);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    const vm = buildViewModels();
    this.flash = vm.flash;
    // spent brass (and dropped magazines): a small pool that tumbles out and lies where it lands
    this.cases = [];
    const CG = Arsenal.caseGeo || (Arsenal.caseGeo = { case: new THREE.CylinderGeometry(0.006, 0.006, 0.028, 6), shell: new THREE.CylinderGeometry(0.011, 0.011, 0.055, 8), mag: new THREE.BoxGeometry(0.035, 0.11, 0.06) });
    const CM = Arsenal.caseMat || (Arsenal.caseMat = { case: new THREE.MeshStandardMaterial({ color: 0xc8a050, metalness: 0.9, roughness: 0.4 }), shell: new THREE.MeshStandardMaterial({ color: 0x9a2a1e, roughness: 0.6 }), mag: new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.85 }) });
    for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(CG.case, CM.case); m.visible = false; m.castShadow = false; game.scene.add(m); this.cases.push({ m, v: new V3(), w: new V3(), t: 0, live: false, floor: 0, hit: false }); }
    this.caseI = 0; this.caseGeo = CG; this.caseMat = CM;
    this.all = {};
    for (const k of ALL_WEAPONS) {
      const def = WEAPONS[k], model = vm.models[k];
      model.group.visible = false;
      this.root.add(model.group);
      this.all[k] = { key: k, def, model, mag: def.mag, reserve: def.reserve };
    }
    this.weapons = WEAPON_ORDER.map(k => this.all[k]);
    this.reset();
  }

  // Loadout for the current mode: in Extraction the main gun, attachments and stats come
  // from the workshop upgrades.
  // Re-apply upgrades mid-run (Survival wave rewards) without resetting ammo or grenades.
  refit() {
    const keep = {};
    for (const w of this.weapons) keep[w.key] = { mag: w.mag, reserve: w.reserve, oldMag: w.def.mag };
    for (const w of Object.values(this.all)) w.model.group.visible = false;
    this.configure();
    for (const w of this.weapons) {
      const k = keep[w.key];
      if (k) { w.mag = Math.min(w.def.mag, k.mag + Math.max(0, w.def.mag - k.oldMag)); w.reserve = k.reserve; }
      else { w.mag = w.def.mag; w.reserve = w.def.reserve; }   // a new main gun comes loaded
    }
    if (this.cur >= this.weapons.length) this.cur = 0;
    this.reloading = false;
    this.w.model.group.visible = true;
    this.attachFlash();
    this.g.hud.weaponChanged(); this.g.hud.ammoDirty = true;
  }

  configure() {
    const up = this.g.mode === 'raid' || this.g.mode === 'survival';
    for (const w of Object.values(this.all)) w.model.group.visible = false;
    this.weapons = [up ? Upg.primary() : 'rifle', 'shotgun', 'pistol'].map(k => this.all[k]);
    for (const w of this.weapons) {
      w.def = weaponDef(w.key, up);
      const m = weaponMods(w.key, up), att = w.model.att || {};
      if (att.optic) att.optic.visible = !!m.optic;
      if (att.iron) att.iron.visible = !m.optic;
      for (const k of ['ext', 'comp', 'grip', 'choke', 'sup']) if (att[k]) att[k].visible = !!m[k];
      if (att.comp && m.sup) att.comp.visible = false;   // the suppressor screws on in its place
    }
  }

  reset() {
    for (const w of Object.values(this.all)) w.model.group.visible = false;
    this.configure();
    for (const w of this.weapons) { w.mag = w.def.mag; w.reserve = w.def.reserve; }
    this.scoped = false; this.root.visible = true;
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
    this.flash.visible = false; this.flashLight.intensity = 0;      // a restart mid-shot used to leave the flash lit
    this.nades = { frag: 3, smoke: 1, flash: 1 }; this.nadeType = 'frag'; this.throwKind = 'frag';
    this.inspectT = 0; this.boltT = 0; this.ejectT = 0;
    for (const c of this.cases || []) { c.live = false; c.m.visible = false; }
  }

  get w() { return this.weapons[this.cur]; }
  get busy() { const P = this.g.player; return this.switchT > 0 || this.meleeT > 0 || this.throwT > 0 || P.mantleT > 0 || !!P.ladder; }
  // frags, for the older code that only knew about them
  get grenades() { return this.nades.frag; }
  set grenades(v) { this.nades.frag = v; }
  cycleNade() {
    const i = GRENADE_TYPES.indexOf(this.nadeType);
    for (let k = 1; k <= GRENADE_TYPES.length; k++) { const t = GRENADE_TYPES[(i + k) % GRENADE_TYPES.length]; if (this.nades[t] > 0) { this.nadeType = t; break; } }
    Sound.click(0.35); this.g.hud.ammoDirty = true;
  }

  // throw a spent case (or a shell, or an empty magazine) out of the gun
  eject(kind = 'case') {
    const g = this.g, cam = g.camera, c = this.cases[this.caseI]; this.caseI = (this.caseI + 1) % this.cases.length;
    const fwd = Arsenal._f.set(0, 0, -1).applyQuaternion(cam.quaternion), right = Arsenal._r.set(1, 0, 0).applyQuaternion(cam.quaternion);
    const a = smooth(this.adsT);
    c.m.geometry = this.caseGeo[kind]; c.m.material = this.caseMat[kind];
    c.m.position.copy(cam.position).addScaledVector(fwd, 0.42).addScaledVector(right, lerp(0.2, 0.06, a)); c.m.position.y -= kind === 'mag' ? 0.22 : lerp(0.13, 0.05, a);
    if (kind === 'mag') c.v.set(g.player.vel.x, -0.6, g.player.vel.z);
    else c.v.copy(right).multiplyScalar(rand(1.6, 2.8)).addScaledVector(fwd, rand(-0.5, 0.4)).add(Arsenal._u.set(g.player.vel.x, rand(1.3, 2.4), g.player.vel.z));
    c.w.set(rand(-22, 22), rand(-22, 22), rand(-22, 22)); c.t = 7; c.live = true; c.hit = false; c.rest = false; c.floor = g.player.pos.y + (kind === 'mag' ? 0.055 : 0.008); c.kind = kind;
    c.m.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3)); c.m.visible = true;
  }
  updateCases(dt) {
    for (const c of this.cases) {
      if (!c.live) continue;
      c.t -= dt;
      if (c.t <= 0) { c.live = false; c.m.visible = false; continue; }
      if (c.rest) continue;
      c.v.y -= 16 * dt; c.m.position.addScaledVector(c.v, dt);
      c.m.rotation.x += c.w.x * dt; c.m.rotation.z += c.w.z * dt;
      if (c.m.position.y < c.floor) {
        c.m.position.y = c.floor;
        if (!c.hit) { c.hit = true; if (c.kind === 'mag') Sound.step(0.18, this.g.player.surface); else Sound.casing(this.g.player.surface, c.kind === 'shell' ? 0.12 : 0.2); }
        if (Math.abs(c.v.y) < 1.2) { c.rest = true; c.m.rotation.set(Math.PI / 2, 0, rand(0, 6)); }
        c.v.y = -c.v.y * 0.35; c.v.x *= 0.5; c.v.z *= 0.5; c.w.multiplyScalar(0.5);
      }
    }
  }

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
    this.reloading = false; this.inspectT = 0; this.boltT = 0;
    Sound.mech(1800, 0.3, 0.08);
  }

  startReload() {
    const w = this.w, d = w.def;
    if (this.reloading || this.busy || w.mag >= d.mag || w.reserve <= 0 || this.boltT > 0.2) return;
    this.reloading = true; this.inspectT = 0; this.magDropped = false;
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
    this.updateCases(dt);
    // bolt-action: the bolt has to be worked before the next round (the case comes out as it opens)
    if (this.boltT > 0) {
      const b0 = this.boltT; this.boltT -= dt;
      if (b0 > 0.62 && this.boltT <= 0.62) { Sound.mech(1300, 0.5, 0.08); this.eject('case'); }
      if (b0 > 0.25 && this.boltT <= 0.25) Sound.mech(1900, 0.45, 0.06);
    }
    if (this.ejectT > 0) { this.ejectT -= dt; if (this.ejectT <= 0) this.eject('shell'); }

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
      if (!this.thrown && this.throwT < 0.35) { this.thrown = true; this.g.throwPlayerGrenade(this.throwKind); }
    }

    if (input.pressed.has('KeyV') && !this.busy) {
      this.meleeT = 0.55; this.meleeHit = false; this.reloading = false; Sound.swoosh();
      if (player.sprinting) player.sprintCancel = 0.3;
    }
    if (input.pressed.has('KeyB')) this.cycleNade();
    if (input.pressed.has('KeyG') && !this.busy) {
      if (this.nades[this.nadeType] <= 0) this.cycleNade();
      if (this.nades[this.nadeType] > 0) {
        this.throwT = 0.7; this.thrown = false; this.reloading = false; this.inspectT = 0;
        this.nades[this.nadeType]--; this.throwKind = this.nadeType;
        if (this.nades[this.nadeType] <= 0) this.cycleNade();
        Sound.click(0.4);
        this.g.hud.weaponChanged();
      } else this.g.hud.popup('NO GRENADES', 'warn');
    }
    // look the gun over
    if (input.pressed.has('KeyY') && !this.busy && !this.reloading && this.adsT < 0.1 && !player.sprinting) this.inspectT = this.inspectT > 0 ? 0 : 2.6;
    if (this.inspectT > 0) { this.inspectT -= dt; if (input.mouse[0] || input.mouse[2] || player.sprinting) this.inspectT = 0; }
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
      const canFire = !this.busy && this.fireCd <= 0 && this.sprintT < 0.35 && this.boltT <= 0;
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
    // the empty magazine falls away (the LMG's belt box is heavier and lands with a thump)
    if (!this.magDropped && p > (d.belt ? 0.3 : 0.28)) { this.magDropped = true; if (w.model.mag) this.eject('mag'); if (d.belt) Sound.thud(); }
    if (d.belt && before / this.reloadTotal > 0.9 && this.reloadT / this.reloadTotal <= 0.9) Sound.mech(900, 0.5, 0.12);      // cover up
    if (d.belt && before / this.reloadTotal > 0.1 && this.reloadT / this.reloadTotal <= 0.1) Sound.mech(700, 0.7, 0.14);      // cover slammed shut
    if (this.reloadStage === 0 && p > 0.25) { this.reloadStage = 1; Sound.mech(1400, 0.4, 0.07); }
    if (this.reloadStage === 1 && p > 0.6) { this.reloadStage = 2; Sound.mech(2000, 0.45, 0.06); }
    if (this.reloadStage === 2 && p > 0.85 && w.mag === 0) { this.reloadStage = 3; Sound.mech(1100, 0.45, 0.1); }
    if (this.reloadT <= 0 && before > 0) {
      const take = Math.min(d.mag - w.mag, w.reserve);
      w.mag += take; w.reserve -= take;
      this.reloading = false;
      this.g.hud.ammoDirty = true;
      if (d.bolt) this.boltT = 0.7;   // chamber the first round
    }
  }

  fire(player) {
    const w = this.w, d = w.def, g = this.g;
    w.mag--; this.inspectT = 0;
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
      const ang = rand(0, TAU), r = Math.sqrt(rnd()) * spread;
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
    // a suppressor hides most of the flash; "reduce flashes" tones the rest down
    const calm = g.settings.reduceFlash ? 0.35 : 1;
    this.flashT = 0.045;
    this.flash.visible = true;
    this.flash.rotation.z = rand(0, TAU);
    const fs = (d.pellets > 1 ? 1.5 : rand(0.8, 1.15)) * (d.sup ? 0.3 : 1) * (g.settings.reduceFlash ? 0.6 : 1);
    this.flash.scale.set(fs, fs, fs);
    this.flashLight.intensity = (d.sup ? 0.6 : 3) * calm;
    if (!d.sup) g.effects.playerFlash(muzzleWorld, calm);
    Sound.gun(d.sound, 1, 0, false, !!d.sup);
    if (w.key === 'shotgun') { this.pumpT = 0.5; this.ejectT = 0.26; }
    else if (d.bolt) this.boltT = 0.95;
    else this.eject('case');
    if (w.key === 'pistol') this.slideT = 0.07;
    Pad.rumble(0, clamp(0.25 * d.kick, 0.15, 0.8), 60);
    g.alertEnemies(player.pos, d.noise);
    Bus.emit('shot', g, w);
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
    // reload: each gun is handled its own way
    if (m.cover) m.cover.rotation.x = 0;
    if (this.reloading) {
      let p;
      if (d.shellReload) p = 0.5; else p = 1 - this.reloadT / this.reloadTotal;
      const dip = d.shellReload ? 1 : Math.sin(clamp(p, 0, 1) * Math.PI);
      const k = w.key;
      if (k === 'smg') { py -= 0.05 * dip; rx -= 0.15 * dip; rz += 0.75 * dip; ry -= 0.25 * dip; px += 0.03 * dip; }            // rolled outward, magazine up
      else if (k === 'pistol') { py -= 0.03 * dip; rx += 0.5 * dip; rz -= 0.25 * dip; pz += 0.04 * dip; }                         // muzzle up, magazine drops free
      else if (k === 'lmg') { const low = smooth(clamp(p * 5, 0, 1)) * smooth(clamp((1 - p) * 6, 0, 1)); py -= 0.1 * low; rx -= 0.18 * low; rz -= 0.3 * low; ry += 0.3 * low; }   // set down, cover up
      else if (k === 'sniper') { py -= 0.07 * dip; rx -= 0.2 * dip; rz -= 0.35 * dip; ry += 0.3 * dip; }
      else { py -= 0.06 * dip; rx -= 0.25 * dip; rz -= 0.5 * dip; ry += 0.2 * dip; px -= 0.02 * dip; }
      if (m.cover) m.cover.rotation.x = 1.15 * smooth(clamp((p - 0.1) / 0.12, 0, 1)) * (1 - smooth(clamp((p - 0.88) / 0.07, 0, 1)));
      if (m.mag) {
        const a0 = d.belt ? 0.28 : 0.2, a1 = d.belt ? 0.75 : 0.65;
        const out = p > a0 && p < a1 ? Math.sin((p - a0) / (a1 - a0) * Math.PI) : 0;
        m.mag.position.set(m.magBase.x - (d.belt ? out * 0.12 : 0), m.magBase.y - out * (k === 'pistol' ? 0.16 : 0.25), m.magBase.z + out * 0.05);
        m.mag.visible = !(p > a0 + 0.15 && p < a0 + 0.3);
      }
      // a slap on the bolt release (or the slide snapping home) right at the end
      if (!d.shellReload && p > 0.9) { const s2 = Math.sin((p - 0.9) / 0.1 * Math.PI); pz += 0.012 * s2; rx += 0.03 * s2; }
      if (d.shellReload) {
        py += Math.sin(this.shellPhase / d.reload * Math.PI) * 0.01;
      }
    } else if (m.mag) { m.mag.position.copy(m.magBase); m.mag.visible = true; }
    // bolt-action: lift, pull back, push home, lock down
    if (m.bolt) {
      const b = this.boltT > 0 ? 1 - this.boltT / 0.95 : 1;
      const lift = b < 1 ? smooth(clamp(b / 0.2, 0, 1)) * (1 - smooth(clamp((b - 0.8) / 0.2, 0, 1))) : 0;
      const back = b < 1 ? Math.sin(clamp((b - 0.2) / 0.6, 0, 1) * Math.PI) : 0;
      m.bolt.position.set(m.boltBase.x, m.boltBase.y + lift * 0.012, m.boltBase.z + back * 0.075);
      m.bolt.rotation.z = lift * 1.0;
      if (this.boltT > 0 && !this.scoped) { rz -= 0.12 * lift; rx -= 0.04 * back; }
    }
    // inspect: turn it over to see both sides
    if (this.inspectT > 0) {
      const q = 1 - this.inspectT / 2.6, inn = smooth(clamp(q / 0.15, 0, 1)) * (1 - smooth(clamp((q - 0.85) / 0.15, 0, 1)));
      const turn = Math.sin(q * Math.PI * 2);
      px -= 0.06 * inn; py += 0.05 * inn; pz -= 0.02 * inn;
      rx += 0.25 * inn; ry += (0.9 + turn * 0.9) * inn; rz += turn * 0.5 * inn;
    }
    // leaning tips the gun with you; climbing lowers it out of the way
    rz -= player.lean * 0.12;
    if (player.mantleT > 0 || player.ladder) { py -= 0.3; rx -= 0.7; }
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
    // scoped guns: the viewmodel gives way to a scope overlay at full aim
    this.scoped = !!d.scope && a > 0.92;
    this.root.visible = !this.scoped;
    // viewmodel camera FOV narrows slightly when aiming
    this.cam.fov = lerp(64, 52, a);
    this.cam.updateProjectionMatrix();
  }
}
Arsenal._f = new V3(); Arsenal._r = new V3(); Arsenal._u = new V3();
