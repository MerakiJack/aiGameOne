import './post.js';   // load order: see main.js
import { Bus, TAU, V3, roundBoxGeo, seededRng } from './util.js';
import { Settings } from './settings.js';
import { mergeStatic } from './props.js';
import { Post } from './post.js';
// The ANIME MMO art style (Settings → Video → Art style). When it's on:
//   - every soldier, survivor and partner is built as an anime heroine instead of a masked raider:
//     big painted eyes, bright hair in one of several styles, beret, sailor collar, skirt and
//     thigh-high socks. The skeleton, hitboxes and rifle are the same, so nothing about the fight changes.
//   - characters are cel-shaded (banded light), and the kit colours the rest of the game picks
//     (faction shirts, tier armour, specialist kit) are kept but brightened.
//   - the picture gets ink outlines and a bright, saturated grade (see Post).
//   - hits pop floating damage numbers.
// Characters are styled when they're built, so ones already on the map keep their look until
// the next deployment.

const HAIR = [0xff8fb8, 0xffd76a, 0xe2e6f4, 0x7ec8ff, 0xb79cff, 0x8fe6c4, 0xe8484f, 0x2d2b3d, 0x8a5a3c, 0xff9a4a, 0x35b6b0, 0xf7f3ff];
const EYES = ['#2f8fff', '#ff4f7b', '#8a5cff', '#1fae7a', '#f59a12', '#18b8c8'];
const SKIN = [0xffe2d0, 0xffe2d0, 0xf8d2b8, 0xf8d2b8, 0xe0aa84, 0xb07a55];
const STYLES = ['long', 'twin', 'pony', 'bob', 'buns', 'twin', 'long', 'pony'];
// looks, blinks and number scatter draw from their own stream: the game's seeded one must come out
// the same whichever art style is on
const dice = seededRng((Date.now() ^ 0x9e3779b9) >>> 0);
const R = 0.138;            // head radius
const HY = 0.142;           // head centre above the head joint

export const Anime = {
  chars: [],
  get on() { return Settings.data.artStyle === 'anime'; },

  // ---------------------------------------------------------------- materials
  ramp() {
    if (this._ramp) return this._ramp;
    // light bands: shade, half-light, lit. The shaded side stays bright, as painted cels are.
    const t = new THREE.DataTexture(new Uint8Array([172, 172, 222, 255]), 4, 1, THREE.RedFormat);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
    return (this._ramp = t);
  },
  // a flat cel material of one colour (shared by everyone who asks for the same one)
  tm(color, opts = {}) {
    const key = color + ':' + (opts.side || 0) + ':' + (opts.glow || 0);
    const cache = this._tm || (this._tm = new Map());
    if (cache.has(key)) return cache.get(key);
    const m = new THREE.MeshToonMaterial({ color, gradientMap: this.ramp(), side: opts.side || THREE.FrontSide });
    m.emissive.set(color).multiplyScalar(opts.glow || 0.14);
    m.userData.keep = true;
    cache.set(key, m);
    return m;
  },
  // the cel version of one of the game's own materials: same role, brighter and cleaner colour
  toon(src, as) {
    const cache = this._toon || (this._toon = new Map());
    if (cache.has(src)) return cache.get(src);
    const hsl = { h: 0, s: 0, l: 0 }; src.color.getHSL(hsl);
    const c = as != null ? new THREE.Color(as) : new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.3 + (hsl.s > 0.06 ? 0.08 : 0)), Math.min(0.92, hsl.l * 0.8 + 0.17));
    const m = new THREE.MeshToonMaterial({ color: c, gradientMap: this.ramp(), transparent: src.transparent, opacity: src.opacity, side: src.side });
    if (src.emissiveIntensity > 0 && src.emissive.getHex()) { m.emissive.copy(src.emissive); m.emissiveIntensity = src.emissiveIntensity; }
    else m.emissive.copy(c).multiplyScalar(0.14);
    m.userData.keep = true;
    cache.set(src, m);
    return m;
  },

  // The plain raider kit is desert drab, which cel shading turns to mustard. Those few materials
  // get a uniform of their own instead: cream, navy or sage blouse, pleated skirt, red beret.
  wardrobe(M) {
    if (this._dressed) return; this._dressed = true;
    [0xe4ddd0, 0x3d4c80, 0x7a9a66].forEach((c, i) => this.toon(M.uniforms[i], c));
    [0x34406f, 0x8c3040, 0x3f4c40].forEach((c, i) => this.toon(M.pants[i], c));
    this.toon(M.vest, 0x76523a); this.toon(M.helmet, 0xb02c34); this.toon(M.boot, 0x4c362c); this.toon(M.gun, 0x3e414d); this.toon(M.band, 0xd8303a);
  },

  // ---------------------------------------------------------------- the face
  // Painted on a square that wraps the front of the head: 108° across, brow to chin.
  faceTex(skin, eye, mood, shut) {
    const key = [skin, eye, mood, shut ? 1 : 0].join(':');
    const cache = this._faces || (this._faces = new Map());
    if (cache.has(key)) return cache.get(key);
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#' + skin.toString(16).padStart(6, '0'); g.fillRect(0, 0, S, S);
    const ink = '#3a2430', sharp = mood === 'fierce';
    // blush
    for (const sx of [-1, 1]) {
      const gr = g.createRadialGradient(S / 2 + sx * 62, 172, 0, S / 2 + sx * 62, 172, 26);
      gr.addColorStop(0, 'rgba(255,110,130,0.5)'); gr.addColorStop(1, 'rgba(255,110,130,0)');
      g.fillStyle = gr; g.fillRect(0, 130, S, 90);
    }
    for (const sx of [-1, 1]) {
      const ex = S / 2 + sx * 47, ey = 126, ew = 24, eh = sharp ? 25 : 31;
      g.save(); g.translate(ex, ey);
      if (shut) {
        // closed: one soft downward curve
        g.strokeStyle = ink; g.lineWidth = 5; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-ew, 4); g.quadraticCurveTo(0, 16, ew, 4); g.stroke();
      } else {
        g.beginPath(); g.ellipse(0, 0, ew, eh, 0, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.save(); g.clip();
        // iris: dark at the lid, the eye's colour, pale at the bottom
        const ir = g.createLinearGradient(0, -eh, 0, eh);
        ir.addColorStop(0, '#1a1426'); ir.addColorStop(0.42, eye); ir.addColorStop(1, '#ffffff');
        g.fillStyle = ir; g.beginPath(); g.ellipse(0, 2, ew * 0.82, eh * 0.95, 0, 0, TAU); g.fill();
        g.fillStyle = 'rgba(16,10,28,0.85)'; g.beginPath(); g.ellipse(0, 0, ew * 0.34, eh * 0.42, 0, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(0, eh * 0.62, ew * 0.5, eh * 0.2, 0, 0, TAU); g.fill();
        // catchlights
        g.fillStyle = '#fff';
        g.beginPath(); g.ellipse(-ew * 0.34, -eh * 0.4, ew * 0.3, eh * 0.24, -0.4, 0, TAU); g.fill();
        g.beginPath(); g.arc(ew * 0.36, eh * 0.3, ew * 0.14, 0, TAU); g.fill();
        g.restore();
        // upper lash, with a flick at the outer corner
        g.strokeStyle = ink; g.lineWidth = 6.5; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-sx * ew * 1.02, sharp ? -eh * 0.2 : -eh * 0.05); g.quadraticCurveTo(0, -eh * 1.28, sx * ew * 1.12, sharp ? -eh * 0.75 : -eh * 0.3); g.stroke();
        g.lineWidth = 4; g.beginPath(); g.moveTo(sx * ew * 1.1, sharp ? -eh * 0.75 : -eh * 0.3); g.lineTo(sx * ew * 1.36, sharp ? -eh * 1.05 : -eh * 0.62); g.stroke();
        g.lineWidth = 2; g.beginPath(); g.moveTo(-ew * 0.7, eh * 0.98); g.quadraticCurveTo(0, eh * 1.12, ew * 0.7, eh * 0.98); g.stroke();
      }
      // brow
      g.strokeStyle = ink; g.lineWidth = 3.2; g.lineCap = 'round';
      g.beginPath();
      if (sharp) { g.moveTo(-sx * ew * 0.9, -eh - 9); g.lineTo(sx * ew * 0.9, -eh - 21); }
      else { g.moveTo(-sx * ew * 0.8, -eh - 16); g.quadraticCurveTo(0, -eh - 24, sx * ew * 0.9, -eh - 15); }
      g.stroke();
      g.restore();
    }
    // nose: barely there
    g.fillStyle = 'rgba(190,110,100,0.55)'; g.beginPath(); g.ellipse(S / 2, 170, 2.6, 3.4, 0, 0, TAU); g.fill();
    // mouth
    g.strokeStyle = '#a8424e'; g.lineWidth = 3.4; g.lineCap = 'round'; g.beginPath();
    if (shut) { g.moveTo(S / 2 - 7, 199); g.lineTo(S / 2 + 7, 199); g.stroke(); }
    else if (mood === 'smile') { g.moveTo(S / 2 - 13, 194); g.quadraticCurveTo(S / 2, 208, S / 2 + 13, 194); g.stroke(); }
    else if (mood === 'open') { g.fillStyle = '#b84a58'; g.ellipse(S / 2, 198, 8, 6.5, 0, 0, TAU); g.fill(); g.fillStyle = '#ffb4b4'; g.beginPath(); g.ellipse(S / 2, 201, 5, 2.6, 0, 0, TAU); g.fill(); }
    else if (sharp) { g.moveTo(S / 2 - 11, 198); g.quadraticCurveTo(S / 2 + 2, 203, S / 2 + 13, 193); g.stroke(); }
    else { g.moveTo(S / 2 - 8, 198); g.quadraticCurveTo(S / 2, 202, S / 2 + 8, 198); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.userData.keep = true;
    const m = new THREE.MeshToonMaterial({ map: t, gradientMap: this.ramp(), emissive: 0xffffff, emissiveIntensity: 0.14, emissiveMap: t });
    m.userData.keep = true;
    cache.set(key, m);
    return m;
  },

  // ---------------------------------------------------------------- geometry
  // a sphere (or part of one) pulled in toward a small chin. Normals stay those of the sphere,
  // so the face patch and the head behind it are lit exactly alike.
  headGeo(r, ...part) {
    const g = new THREE.SphereGeometry(r, ...part), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i); if (y >= 0) continue;
      const t = Math.min(1, -y / r), k = 1 - 0.24 * t * t;
      p.setXYZ(i, p.getX(i) * k, y * 0.96, p.getZ(i) * (k + 0.03 * t));
    }
    return g;
  },
  geo() {
    if (this._geo) return this._geo;
    const cone = new THREE.ConeGeometry(1, 1, 5); cone.translate(0, 0.5, 0);       // a lock of hair: root at the origin, tip at +y
    const tail = (r0, r1, len) => { const t = new THREE.CylinderGeometry(r0, r1, len, 8); t.translate(0, -len / 2, 0); return t; };
    const cap = new THREE.SphereGeometry(R * 1.1, 16, 8, 0, TAU, 0, Math.PI * 0.57); cap.rotateX(0.3);
    const beret = new THREE.SphereGeometry(0.15, 14, 6, 0, TAU, 0, Math.PI * 0.5); beret.scale(1, 0.6, 1); beret.rotateZ(-0.16); beret.translate(0.014, 0.055, 0.01);
    return (this._geo = {
      thigh: new THREE.CapsuleGeometry(0.066, 0.3, 3, 8), sock: new THREE.CapsuleGeometry(0.058, 0.3, 3, 8), band: new THREE.CylinderGeometry(0.071, 0.069, 0.035, 10),
      shorts: new THREE.SphereGeometry(0.14, 12, 8), skirt: new THREE.CylinderGeometry(0.125, 0.27, 0.25, 16), hem: new THREE.CylinderGeometry(0.272, 0.276, 0.02, 16),
      waist: new THREE.CapsuleGeometry(0.098, 0.14, 3, 10), chest: new THREE.CapsuleGeometry(0.112, 0.1, 4, 10), bust: new THREE.SphereGeometry(0.062, 10, 8),
      shoulder: new THREE.SphereGeometry(0.055, 10, 8), hand: new THREE.SphereGeometry(0.038, 8, 6), neck: new THREE.CylinderGeometry(0.03, 0.036, 0.1, 8),
      head: this.headGeo(R, 18, 14),
      face: this.headGeo(R * 1.006, 12, 12, Math.PI * 1.5 - 0.94, 1.88, Math.PI * 0.3, Math.PI * 0.48),
      cap, back: new THREE.SphereGeometry(R * 1.1, 14, 8, Math.PI * 0.5 - Math.PI * 0.6, Math.PI * 1.2, Math.PI * 0.3, Math.PI * 0.45),
      cone, beret, nub: new THREE.SphereGeometry(0.022, 6, 5),
      twin: tail(0.052, 0.012, 0.66), pony: tail(0.06, 0.014, 0.6), curtain: tail(0.14, 0.1, 0.62), bun: new THREE.SphereGeometry(0.062, 10, 8),
      bow: new THREE.ConeGeometry(0.05, 0.11, 4), ear: new THREE.ConeGeometry(0.05, 0.11, 4), horn: new THREE.ConeGeometry(0.022, 0.12, 6),
      phone: new THREE.CylinderGeometry(0.05, 0.05, 0.035, 10).rotateZ(Math.PI / 2), arc: new THREE.TorusGeometry(R * 1.16, 0.014, 5, 12, Math.PI),
      hood: (() => { const h = new THREE.SphereGeometry(R * 1.3, 14, 8, 0, TAU, 0, Math.PI * 0.62); h.rotateX(0.5); return h; })(),
    });
  },

  // ---------------------------------------------------------------- the model
  // Builds the same rig Enemy.buildModel does (mesh, body, legs, torso, head, helmet) from
  // the materials the raider would have worn. k: { M, U, PA, VE, HE, BA, TM, T, seed, gun }
  build(e, k) {
    const { M, U, PA, VE, HE, BA, TM, T } = k, G = this.geo();
    this.wardrobe(M);
    const rng = k.seed != null ? seededRng(k.seed) : dice;
    const one = (a) => a[Math.floor(rng() * a.length)];
    const look = {
      hair: one(HAIR), eye: T === 2 ? '#e8262e' : one(EYES), skin: one(SKIN), style: one(STYLES),
      mood: T === 2 ? 'fierce' : one(['smile', 'smile', 'calm', 'open', 'fierce']), ears: rng() < 0.2, ahoge: rng() < 0.45, socks: rng() < 0.3 ? 0xdcdce8 : 0x23232e,
    };
    const skin = this.tm(look.skin), hair = this.tm(look.hair, { side: THREE.DoubleSide }), sock = this.tm(look.socks), dark = this.tm(0x23232e), white = this.tm(0xdcdce8);
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const bx = (w, h, d) => roundBoxGeo(w, h, d, Math.min(0.02, Math.min(w, h, d) * 0.3), 0.3);
    const add = (parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; parent.add(m); return m;
    };
    // legs: bare thigh, thigh-high sock, ankle boot
    const legs = [];
    for (const sx of [-1, 1]) {
      const hip = new THREE.Group(); hip.position.set(sx * 0.085, 0.9, 0); body.add(hip);
      add(hip, G.thigh, skin, 0, -0.22, 0);
      add(hip, G.band, sock, 0, -0.3, 0);
      add(hip, G.sock, sock, 0, -0.4, 0).scale.set(1.1, 0.42, 1.1);
      const knee = new THREE.Group(); knee.position.set(0, -0.47, 0); hip.add(knee);
      add(knee, G.sock, sock, 0, -0.2, 0);
      add(knee, bx(0.105, 0.15, 0.13), M.boot, 0, -0.33, 0);
      add(knee, bx(0.105, 0.085, 0.22), M.boot, 0, -0.385, -0.05);
      add(knee, bx(0.11, 0.028, 0.225), white, 0, -0.44, -0.05); // sole
      legs.push({ hip, knee });
    }
    // torso: fitted top, sailor collar and ribbon in the armband colour, pleated skirt
    const torso = new THREE.Group(); torso.position.set(0, 0.9, 0); body.add(torso);
    add(torso, G.shorts, dark, 0, 0.0, 0).scale.set(1, 0.72, 0.8);
    add(torso, G.skirt, PA, 0, -0.01, 0).scale.set(1, 1, 0.84);
    add(torso, G.hem, white, 0, -0.125, 0).scale.set(1, 1, 0.84);
    add(torso, bx(0.25, 0.045, 0.2), M.boot, 0, 0.115, 0);           // belt
    add(torso, bx(0.05, 0.05, 0.02), white, 0, 0.115, -0.1);         // buckle
    add(torso, G.waist, U, 0, 0.22, 0).scale.set(1, 1, 0.82);
    add(torso, G.chest, U, 0, 0.38, 0).scale.set(1.3, 1, 0.84);
    for (const sx of [-1, 1]) add(torso, G.bust, U, sx * 0.056, 0.375, -0.07).scale.set(1, 0.92, 0.8);
    add(torso, bx(0.27, 0.022, 0.17), BA, 0, 0.525, 0.01);            // collar
    add(torso, bx(0.25, 0.13, 0.02), BA, 0, 0.44, 0.105);             // collar flap down the back
    for (const sx of [-1, 1]) add(torso, G.bow, BA, sx * 0.04, 0.455, -0.122, 0, 0, sx * Math.PI / 2).scale.set(1, 0.75, 0.45);   // ribbon
    add(torso, G.nub, white, 0, 0.455, -0.128);
    add(torso, bx(0.085, 0.09, 0.05), VE, 0.125, 0.09, -0.07);        // belt pouches
    add(torso, bx(0.085, 0.09, 0.05), VE, -0.125, 0.09, -0.07);
    if (look.style !== 'long') add(torso, bx(0.2, 0.2, 0.09), VE, 0, 0.32, 0.14);   // small pack (long hair hangs where it would sit)
    add(torso, G.shoulder, U, 0.19, 0.5, 0);
    add(torso, G.shoulder, U, -0.19, 0.5, 0);
    // arms: short sleeves, bare forearms, gloves on the rifle
    const limb = (a, b, r, mat) => {
      const A = new V3(...a), B = new V3(...b);
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, A.distanceTo(B) - r), 3, 8), mat);
      m.position.copy(A).add(B).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new V3(0, 1, 0), B.clone().sub(A).normalize());
      m.castShadow = true; torso.add(m); return m;
    };
    const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    const AR = { sh: [0.19, 0.5, 0.02], el: [0.27, 0.3, -0.07], hand: [0.15, 0.3, -0.22] };
    const AL = { sh: [-0.19, 0.5, 0.02], el: [-0.11, 0.31, -0.33], hand: [0.12, 0.345, -0.6] };
    for (const A of [AR, AL]) {
      limb(A.sh, lerp3(A.sh, A.el, 0.62), 0.05, U);
      limb(lerp3(A.sh, A.el, 0.5), A.el, 0.04, skin);
      limb(A.el, A.hand, 0.036, skin);
      add(torso, G.hand, M.boot, ...A.hand);
    }
    limb(lerp3(AL.sh, AL.el, 0.3), lerp3(AL.sh, AL.el, 0.52), 0.056, BA); // armband
    // head
    const head = new THREE.Group(); head.position.set(0, 0.62, 0); torso.add(head);
    add(head, G.neck, skin, 0, 0.03, 0);
    const hd = new THREE.Group(); hd.position.set(0, HY, 0); head.add(hd);
    add(hd, G.head, skin, 0, 0, 0);
    const faces = { open: this.faceTex(look.skin, look.eye, look.mood, false), shut: this.faceTex(look.skin, look.eye, look.mood, true) };
    const face = add(hd, G.face, faces.open, 0, 0, 0); face.castShadow = false;
    const tails = this.hairdo(hd, look, hair, BA, add);
    if (look.ears) for (const sx of [-1, 1]) {
      add(hd, G.ear, hair, sx * 0.082, R * 1.02, 0.0, 0, 0, sx * -0.38).scale.set(1, 1, 0.55);
      add(hd, G.ear, this.tm(0xffb8cc), sx * 0.08, R * 1.0, -0.012, 0, 0, sx * -0.38).scale.set(0.6, 0.72, 0.4);
    }
    // beret: what the helmet was (it still comes off with a headshot)
    const helmet = new THREE.Mesh(G.beret, HE); helmet.position.set(0, HY + 0.02, 0); helmet.scale.set(1.05, 0.9, 1.1); helmet.castShadow = true;
    head.add(helmet);
    add(helmet, G.nub, HE, 0.0, 0.148, 0.01);
    if (look.ears) helmet.visible = false;
    if (T === 1) {
      add(torso, bx(0.2, 0.17, 0.04), VE, 0, 0.3, -0.115);                 // chest rig
      add(hd, bx(0.2, 0.05, 0.04), TM.lens, 0, R * 0.78, -R * 0.74, -0.5); // goggles pushed up into the fringe
      add(hd, G.arc, TM.band, 0, R * 0.35, -0.01, -1.1).scale.set(1, 1, 1);
    } else if (T === 2) {
      for (const sx of [-1, 1]) {
        add(torso, bx(0.14, 0.06, 0.18), TM.plate, sx * 0.215, 0.555, 0, 0, 0, sx * -0.35);           // pauldrons
        add(hd, G.horn, TM.visor, sx * 0.075, R * 1.02, -0.045, -0.35, 0, sx * -0.3);                  // glowing horns
        add(torso, bx(0.1, 0.17, 0.03), TM.plate, sx * 0.1, -0.06, -0.2, 0.42);                        // tassets over the skirt
      }
      add(torso, bx(0.22, 0.1, 0.035), TM.plate, 0, 0.27, -0.11);                                       // corset plate
      body.scale.setScalar(1.07);
    }
    const { gun, muzzle } = k.gun(torso);
    mergeStatic(root, [helmet, face]);
    e.mesh = root; e.body = body; e.legs = legs; e.torso = torso; e.head = head;
    e.helmet = helmet; e.muzzle = muzzle; e.gun = gun;
    e.anime = { look, hd, face, faces, tails, blinkT: 1 + rng() * 4, ph: rng() * TAU, styled: 0, hair, skin };
    root.position.copy(e.pos);
    e.g.scene.add(root);
    this.chars.push(e);
  },

  // a flattened lock of hair on the head: rooted at azimuth `a` (0 = front) and polar angle `th`, hanging along the skull
  lock(hd, hair, a, th, w, len, thick, lift = 0.12) {
    const n = new V3(Math.sin(a) * Math.sin(th), Math.cos(th), -Math.cos(a) * Math.sin(th));
    const d = new V3(Math.sin(a) * Math.cos(th), -Math.sin(th), -Math.cos(a) * Math.cos(th)).addScaledVector(n, lift).normalize();
    const x = new V3().crossVectors(d, n).normalize(), z = new V3().crossVectors(x, d);
    const m = new THREE.Mesh(this.geo().cone, hair);
    m.position.copy(n).multiplyScalar(R * 1.07);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, d, z));
    m.scale.set(w, len, thick); m.castShadow = true;
    hd.add(m); return m;
  },

  hairdo(hd, look, hair, accent, add) {
    const G = this.geo(), tails = [];
    add(hd, G.cap, hair, 0, 0.004, 0.004);
    add(hd, G.back, hair, 0, 0, 0.004);
    // fringe: a row of locks over the forehead, longer in front of the ears
    for (const [a, len, w] of [[-0.98, 0.15, 0.06], [-0.66, 0.12, 0.066], [-0.33, 0.1, 0.066], [0, 0.112, 0.07], [0.33, 0.095, 0.066], [0.66, 0.12, 0.066], [0.98, 0.15, 0.06]]) this.lock(hd, hair, a, 0.98, w, len, 0.018);
    const side = look.style === 'bob' ? 0.2 : look.style === 'long' ? 0.27 : 0.16;
    for (const sx of [-1, 1]) this.lock(hd, hair, sx * 1.22, 1.2, 0.04, side, 0.02, 0.05);
    if (look.ahoge) { const m = add(hd, G.cone, hair, 0, R * 1.08, -0.02, -0.5, 0, 0.25); m.scale.set(0.012, 0.1, 0.006); }
    const pivot = (x, y, z, rx, rz) => { const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.set(rx, 0, rz); p.userData.rx = rx; hd.add(p); tails.push(p); return p; };
    const bow = (parent, x, y, z, ry = 0) => {
      for (const s of [-1, 1]) { const b = add(parent, G.bow, accent, x + s * 0.045 * Math.cos(ry), y, z + s * 0.045 * Math.sin(ry), 0, -ry, s * Math.PI / 2); b.scale.set(1, 0.9, 0.5); }
    };
    if (look.style === 'twin') {
      for (const sx of [-1, 1]) { const p = pivot(sx * 0.135, 0.07, 0.03, -0.12, sx * 0.3); add(p, G.twin, hair, 0, 0, 0); add(hd, G.bun, accent, sx * 0.137, 0.072, 0.03).scale.setScalar(0.62); }
    } else if (look.style === 'pony') {
      const p = pivot(0, 0.085, 0.125, -0.5, 0); add(p, G.pony, hair, 0, 0, 0);
      bow(hd, 0, 0.09, 0.14);
    } else if (look.style === 'long') {
      const p = pivot(0, 0.02, 0.06, -0.2, 0); add(p, G.curtain, hair, 0, 0, 0).scale.set(1, 1, 0.4);
    } else if (look.style === 'buns') {
      for (const sx of [-1, 1]) { add(hd, G.bun, hair, sx * 0.1, 0.115, 0.03); add(hd, G.band, accent, sx * 0.088, 0.1, 0.028, 0, 0, sx * -0.75).scale.set(0.5, 0.5, 0.5); }
      for (const sx of [-1, 1]) this.lock(hd, hair, sx * 2.3, 1.5, 0.06, 0.12, 0.02, 0);
    } else {
      // bob: the back hair simply ends at the jaw, turned under
      for (const a of [1.9, 2.5, Math.PI, -2.5, -1.9]) this.lock(hd, hair, a, 1.55, 0.07, 0.1, 0.022, 0);
    }
    return tails;
  },

  // Specialist and survivor headgear, in this style. Returns false when the character isn't an
  // anime model, so the caller builds the usual piece instead.
  gear(e, kind, mat, mat2) {
    const A = e.anime; if (!A) return false;
    const G = this.geo(), hd = A.hd;
    const add = (parent, geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; parent.add(o); return o; };
    if (kind === 'bow') {
      // a big ribbon behind the head
      for (const s of [-1, 1]) add(hd, G.bow, mat, s * 0.075, 0.1, 0.1, 0, 0, s * Math.PI / 2).scale.set(1.5, 1.5, 0.6);
      add(hd, G.bun, mat, 0, 0.1, 0.1).scale.setScalar(0.45);
    } else if (kind === 'headset') {
      // armoured headphones with a visor strip above the fringe
      for (const s of [-1, 1]) add(hd, G.phone, mat, s * R * 1.08, 0, 0.01);
      add(hd, G.arc, mat, 0, 0, 0.01);
      if (mat2) add(hd, roundBoxGeo(0.17, 0.03, 0.03, 0.008, 0.3), mat2, 0, R * 0.86, -R * 0.66, -0.5);
      e.helmet.visible = false;
    } else if (kind === 'hood') {
      add(hd, G.hood, mat, 0, 0.0, 0.03);
      e.helmet.visible = false; e.noHelmet = true;
    } else if (kind === 'crown') {
      for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.5; add(hd, G.horn, mat, Math.sin(a) * 0.1, R * 1.05 + (i === 2 ? 0.02 : 0), -Math.cos(a) * 0.1, -0.15 * Math.cos(a), 0, -0.15 * Math.sin(a)).scale.setScalar(i === 2 ? 1.1 : 0.8); }
      e.helmet.visible = false; e.noHelmet = true;
    } else if (kind === 'plates') {
      // a heavy's armour, cut to this figure: breastplate, backplate, pauldrons, tassets over the skirt
      const T = e.torso, bx = (w, h, d) => roundBoxGeo(w, h, d, 0.02, 0.3);
      add(T, bx(0.3, 0.24, 0.06), mat, 0, 0.34, -0.125); add(T, bx(0.28, 0.26, 0.05), mat, 0, 0.35, 0.2);
      for (const s of [-1, 1]) { add(T, bx(0.15, 0.07, 0.2), mat, s * 0.22, 0.56, 0, 0, 0, s * -0.35); add(T, bx(0.12, 0.2, 0.035), mat, s * 0.11, -0.05, -0.2, 0.42); add(T, bx(0.035, 0.2, 0.16), mat, s * 0.26, -0.04, 0, 0, 0, s * 0.42); }
    } else if (kind === 'mantle') {
      // a warlord's gold: epaulettes and a gorget below the collar
      const T = e.torso, bx = (w, h, d) => roundBoxGeo(w, h, d, 0.02, 0.3);
      for (const s of [-1, 1]) add(T, bx(0.17, 0.05, 0.2), mat, s * 0.225, 0.585, 0, 0, 0, s * -0.3);
      add(T, bx(0.16, 0.07, 0.03), mat, 0, 0.5, -0.13);
    } else if (kind === 'bare') {
      e.helmet.visible = false; e.noHelmet = true;
    }
    return true;
  },

  // ---------------------------------------------------------------- per frame
  // Swap in the cel materials (after whoever built the character has finished recolouring it
  // and hanging kit on it), blink, and let the hair swing.
  style(e) {
    e.mesh.traverse(o => { if (o.isMesh && o.material.isMeshStandardMaterial) o.material = this.toon(o.material); });
    if (e.helmet && e.helmet.material.isMeshStandardMaterial) e.helmet.material = this.toon(e.helmet.material);
  },
  frame(g, dt) {
    const L = this.chars;
    for (let i = L.length - 1; i >= 0; i--) {
      const e = L[i], A = e.anime;
      if (e.gone || !e.mesh.parent) { L.splice(i, 1); continue; }
      // twice: once straight away, once after anything that was added a moment later
      if (A.styled < 2 && (A.styled === 0 || (A.age = (A.age || 0) + dt) > 0.6)) { this.style(e); A.styled++; }
      if (dt <= 0) continue;
      if (e.dead) { if (A.face.material !== A.faces.shut) A.face.material = A.faces.shut; continue; }
      A.blinkT -= dt;
      if (A.blinkT <= 0) { A.blinkT = A.face.material === A.faces.open ? 0.11 : 2 + dice() * 4; A.face.material = A.face.material === A.faces.open ? A.faces.shut : A.faces.open; }
      if (A.tails.length && !e.lodFar) {
        const sp = Math.min(1, Math.hypot(e.vel.x, e.vel.z) / 4.5), t = g.time * 2.1 + A.ph;
        for (let k = 0; k < A.tails.length; k++) A.tails[k].rotation.x = A.tails[k].userData.rx - sp * 0.42 + Math.sin(t + k * 1.3) * (0.035 + sp * 0.07);
      }
    }
    this.numbers(dt);
  },

  // ---------------------------------------------------------------- damage numbers
  hit(g, pt, amount, head, killed) {
    if (!this.on || g.noRender) return;
    const v = Anime._v.copy(pt).project(g.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return;
    const box = this.box || (this.box = document.getElementById('dmgNums'));
    this.live = this.live || [];
    if (this.live.length >= 18) this.live.shift().el.remove();
    const el = document.createElement('b');
    el.className = 'dmgNum' + (head ? ' crit' : '') + (killed ? ' kill' : '');
    el.textContent = Math.max(1, Math.round(amount)) + (head ? '!' : '');
    el.style.left = ((v.x * 0.5 + 0.5) * 100 + (dice() - 0.5) * 3).toFixed(2) + '%';
    el.style.top = ((-v.y * 0.5 + 0.5) * 100 - 2).toFixed(2) + '%';
    box.appendChild(el);
    this.live.push({ el, t: 0.9 });
  },
  numbers(dt) {
    const L = this.live; if (!L || !L.length) return;
    for (let i = L.length - 1; i >= 0; i--) { L[i].t -= dt; if (L[i].t <= 0) { L[i].el.remove(); L.splice(i, 1); } }
  },

  // ---------------------------------------------------------------- switching the style on and off
  apply(g) {
    const on = this.on;
    document.documentElement.classList.toggle('anime', on);
    Post.setAnime(on);
    if (!on && this.live) { for (const n of this.live) n.el.remove(); this.live.length = 0; }
    // world surfaces lose most of their grit: flatter, cleaner colour under the outlines
    const flat = (root) => root && root.traverse(o => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m || !m.isMeshStandardMaterial || !m.normalMap || (!on && m.userData.relief === undefined)) continue;
        if (m.userData.relief === undefined) m.userData.relief = m.normalScale.x;
        m.normalScale.setScalar(on ? m.userData.relief * 0.28 : m.userData.relief);
      }
    });
    flat(g.scene); flat(g.arsenal && g.arsenal.scene);
  },
};
Anime._v = new V3();
Bus.on('frame', (g, dt) => Anime.frame(g, dt));
