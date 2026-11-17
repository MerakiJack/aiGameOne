// Shared math + texture helpers

export const V3 = THREE.Vector3;
export const TAU = Math.PI * 2;

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
// Every random choice in the game goes through rnd(). It is Math.random unless withSeed() has
// swapped in a seeded stream (map generation, the daily raid). Math.random itself is left alone:
// three.js draws from it for object ids, which would otherwise shift a seeded stream depending
// on what happened to be cached, and the same seed would build two slightly different towns.
export const RNG = { next: Math.random };
export function rnd() { return RNG.next(); }
export function rand(a, b) { return a + rnd() * (b - a); }
export function randi(a, b) { return Math.floor(a + rnd() * (b - a + 1)); }
export function damp(a, b, lambda, dt) { return lerp(a, b, 1 - Math.exp(-lambda * dt)); }
export function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }
// Shuffle in place (Fisher-Yates) and return the array. Never shuffle with sort(() => rnd() - 0.5): engines call a
// random comparator a varying number of times, which makes a seeded town come out differently from run to run.
export function shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; }
export function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
export function angleDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
export function dampAngle(a, b, lambda, dt) { return a + angleDiff(a, b) * (1 - Math.exp(-lambda * dt)); }

// Ray vs axis-aligned box (slab method). Returns entry distance or -1.
// Writes the face normal of the entry face to outN.
export function rayBox(o, d, min, max, maxT, outN) {
  let tmin = 0, tmax = maxT, axis = -1, sign = 0;
  for (let a = 0; a < 3; a++) {
    const oa = a === 0 ? o.x : a === 1 ? o.y : o.z;
    const da = a === 0 ? d.x : a === 1 ? d.y : d.z;
    const mn = a === 0 ? min.x : a === 1 ? min.y : min.z;
    const mx = a === 0 ? max.x : a === 1 ? max.y : max.z;
    if (Math.abs(da) < 1e-9) {
      if (oa < mn || oa > mx) return -1;
      continue;
    }
    const inv = 1 / da;
    let t1 = (mn - oa) * inv, t2 = (mx - oa) * inv, s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = a; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  if (outN) {
    outN.set(0, 0, 0);
    if (axis >= 0) outN.setComponent(axis, sign);
    else outN.copy(d).negate();
  }
  return tmin;
}

// Box geometry whose UVs are scaled to world size so textures keep a constant density.
export function boxGeo(w, h, d, texScale = 2, hSegs = 1) {
  const g = new THREE.BoxGeometry(w, h, d, 1, hSegs, 1);
  const uv = g.attributes.uv, pos = g.attributes.position, nrm = g.attributes.normal;
  // texture scale in world units: u/v come from the two axes each face spans
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + w / 2, y = pos.getY(i) + h / 2, z = pos.getZ(i) + d / 2;
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
    if (nx > 0.5) uv.setXY(i, z / texScale, y / texScale);
    else if (ny > 0.5) uv.setXY(i, x / texScale, z / texScale);
    else uv.setXY(i, x / texScale, y / texScale);
  }
  return g;
}

// A box with all twelve edges chamfered by `b`, centred like BoxGeometry, with world-scale UVs.
// Built as a corner-clipped rectangle extruded with a one-step bevel. Cached by size.
export const _bevelCache = new Map();
export function bevelBoxGeo(w, h, d, texScale = 2, b = 0.05) {
  b = Math.min(b, w * 0.2, h * 0.2, d * 0.2);
  const key = [w, h, d, texScale, b].map(v => v.toFixed(3)).join(',');
  if (_bevelCache.has(key)) return _bevelCache.get(key);
  const x = w / 2 - b, z = d / 2 - b, c = b * 0.6;
  const s = new THREE.Shape();
  s.moveTo(-x + c, -z); s.lineTo(x - c, -z); s.lineTo(x, -z + c); s.lineTo(x, z - c);
  s.lineTo(x - c, z); s.lineTo(-x + c, z); s.lineTo(-x, z - c); s.lineTo(-x, -z + c); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);          // extrusion axis (z) -> up (y)
  g.translate(0, -(h - 2 * b) / 2, 0);
  // the extruded shape's y became -z: flip so the footprint matches w x d
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / texScale, uv.getY(i) / texScale);
  g.computeVertexNormals();
  _bevelCache.set(key, g);
  return g;
}

// A box with rounded-looking edges: every edge is chamfered by `r` and the normals are blended
// across the chamfer, so it shades like a soft corner. UVs are world-scale (`texScale` metres per tile).
// Used for small props, weapons and gear where a razor-sharp box edge looks like a toy.
export const _roundCache = new Map();
export function roundBoxGeo(w, h, d, r = 0.01, texScale = 0.25) {
  r = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  const key = [w, h, d, r, texScale].map(v => v.toFixed(4)).join(',');
  if (_roundCache.has(key)) return _roundCache.get(key);
  const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, half = [w / 2, h / 2, d / 2], v = [0, 0, 0], q = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    v[0] = p.getX(i); v[1] = p.getY(i); v[2] = p.getZ(i);
    const ax = Math.abs(n.getX(i)) > 0.5 ? 0 : Math.abs(n.getY(i)) > 0.5 ? 1 : 2;
    let len = 0;
    for (let a = 0; a < 3; a++) {
      const outer = Math.abs(v[a]) > half[a] * 0.9, inner = Math.sign(v[a]) * (half[a] - r);
      q[a] = outer ? Math.sign(v[a]) * r : 0; v[a] = inner; len += q[a] * q[a];
    }
    len = Math.sqrt(len) || 1;
    for (let a = 0; a < 3; a++) { q[a] /= len; v[a] += q[a] * r; }
    p.setXYZ(i, v[0], v[1], v[2]); n.setXYZ(i, q[0], q[1], q[2]);
    const U = ax === 0 ? v[2] : v[0], V = ax === 1 ? v[2] : v[1];
    uv.setXY(i, U / texScale, V / texScale);
  }
  _roundCache.set(key, g);
  return g;
}

export function canvasTexture(size, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Fill with base colour then sprinkle noise blotches
export function noiseFill(g, size, base, spots) {
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (const s of spots) {
    for (let i = 0; i < s.n; i++) {
      g.globalAlpha = s.a !== undefined ? s.a * rnd() : rnd() * 0.15;
      g.fillStyle = pick(s.colors);
      const r = rand(s.min, s.max);
      const x = rnd() * size, y = rnd() * size;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
      // wrap for tiling
      if (x < r) { g.beginPath(); g.arc(x + size, y, r, 0, TAU); g.fill(); }
      if (y < r) { g.beginPath(); g.arc(x, y + size, r, 0, TAU); g.fill(); }
    }
  }
  g.globalAlpha = 1;
}

export function radialTexture(inner, outer, size = 64) {
  return canvasTexture(size, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, inner);
    gr.addColorStop(1, outer);
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  });
}

// A tiny event bus. Core code emits; optional systems (music, weather, raid events, progression,
// co-op) subscribe, so the core never has to know which of them exist.
export const Bus = {
  subs: {},
  on(evt, fn) { (this.subs[evt] || (this.subs[evt] = [])).push(fn); },
  emit(evt, a, b, c, d) { const l = this.subs[evt]; if (l) for (let i = 0; i < l.length; i++) l[i](a, b, c, d); },
};

// seeded random stream that doesn't touch Math.random (daily contracts, daily raid)
export function seededRng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const escHtml = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
