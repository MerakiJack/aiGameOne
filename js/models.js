import './modeldata.js';   // load order: see main.js
import { MODEL_DATA, MODEL_INDEX } from './modeldata.js';
// The game's 3D models: characters, guns, hands and props, sculpted in Blender (tools/blender/)
// and shipped as one packed blob in js/modeldata.js, so there are still no files to fetch.
//
// A model is a set of rigid parts (a thigh, a magazine), each with a pivot in the model's rest
// pose and one mesh per material name. The game supplies the materials: the same weave, grain and
// paint the rest of the world uses. Vertex colours hold ambient occlusion baked in Blender and a
// tint, so the materials must have vertexColors on.

let bytes = null;
function data() {
  if (bytes) return bytes;
  const s = atob(MODEL_DATA); bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

// One mesh's geometry. UVs are box-projected (metres / texScale), like the rest of the level.
function decode(m, texScale) {
  const buf = data().buffer, nv = m.nv, ni = m.ni;
  let o = m.o;
  const qp = new Uint16Array(buf.slice(o, o + nv * 6)); o += nv * 6;
  const idx = m.b ? new Uint32Array(buf.slice(o, o + ni * 4)) : new Uint16Array(buf.slice(o, o + ni * 2)); o += ni * (m.b ? 4 : 2);
  const qn = new Int8Array(buf, o, nv * 3); o += nv * 3;
  const qc = new Uint8Array(buf, o, nv * 3);
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  for (let i = 0; i < nv; i++) {
    const a = i * 3;
    const x = pos[a] = m.min[0] + qp[a] / 65535 * m.size[0], y = pos[a + 1] = m.min[1] + qp[a + 1] / 65535 * m.size[1], z = pos[a + 2] = m.min[2] + qp[a + 2] / 65535 * m.size[2];
    let nx = qn[a], ny = qn[a + 1], nz = qn[a + 2];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    nrm[a] = nx; nrm[a + 1] = ny; nrm[a + 2] = nz;
    col[a] = qc[a] / 127.5; col[a + 1] = qc[a + 1] / 127.5; col[a + 2] = qc[a + 2] / 127.5;   // a multiplier, 0..2
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    uv[i * 2] = (ax > ay && ax > az ? z : x) / texScale;
    uv[i * 2 + 1] = (ay >= ax && ay >= az ? z : y) / texScale;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere(); g.computeBoundingBox();
  g.userData.keep = true;      // shared by every instance: never disposed with a map
  return g;
}

const cache = new Map();
const _v = [0, 0, 0];

let gunMats = null;
export const Models = {
  has(asset) { return !!MODEL_INDEX[asset]; },
  info(asset) { const a = MODEL_INDEX[asset]; if (!a) throw new Error('no model called ' + asset); return a; },
  // part names of a model, 'body' first
  parts(asset) { return Object.keys(this.info(asset).pivots); },
  // a part's pivot in the model's rest pose, as [x, y, z]
  pivot(asset, part = 'body') { return this.info(asset).pivots[part] || _v; },
  // a named locator (a muzzle, a hand): position relative to its part's pivot
  point(asset, name) { const p = this.info(asset).points[name]; return p ? new THREE.Vector3(p[1], p[2], p[3]) : null; },
  pointPart(asset, name) { const p = this.info(asset).points[name]; return p ? p[0] : null; },

  // the geometry of one (part, material) mesh; cached for as long as the page lives
  geo(asset, part, mat, texScale = 0.25) {
    const key = asset + '|' + part + '|' + mat + '|' + texScale;
    let g = cache.get(key);
    if (g === undefined) {
      const m = this.info(asset).meshes.find(m => m.p === part && m.m === mat);
      g = m ? decode(m, texScale) : null; cache.set(key, g);
    }
    return g;
  },
  // which materials a part uses
  mats(asset, part = 'body') { return this.info(asset).meshes.filter(m => m.p === part).map(m => m.m); },

  // Add a part's meshes to `parent`. mats: { name: material } (a `default` entry catches the rest;
  // a material given as null leaves that mesh out). Returns the meshes by material name.
  add(parent, asset, part, mats, opts = {}) {
    const out = {};
    for (const name of this.mats(asset, part)) {
      const mat = name in mats ? mats[name] : mats.default;
      if (!mat) continue;
      const mesh = new THREE.Mesh(this.geo(asset, part, name, opts.tex || 0.25), mat);
      mesh.castShadow = opts.cast !== false; mesh.receiveShadow = !!opts.receive;
      mesh.userData.part = part; mesh.userData.slot = name;
      parent.add(mesh); out[name] = mesh;
    }
    return out;
  },

  // A whole model: a group with the body's meshes, and a child group at each other part's pivot.
  // parents: { part: parentPart } nests one part under another (a magazine extension under the magazine).
  // only: build just these parts. Returns { group, parts: { name: Group } }.
  build(asset, mats, opts = {}) {
    const info = this.info(asset), group = new THREE.Group(), parts = { body: group }, parents = opts.parents || {};
    const names = (opts.only || Object.keys(info.pivots)).filter(n => !(opts.skip || []).includes(n));
    for (const n of names) if (n !== 'body') parts[n] = new THREE.Group();
    for (const n of names) {
      if (n !== 'body') {
        const par = parents[n] && parts[parents[n]] ? parents[n] : 'body', a = info.pivots[n], b = info.pivots[par];
        parts[n].position.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        parts[par].add(parts[n]);
      }
      this.add(parts[n], asset, n, mats, opts);
    }
    return { group, parts };
  },

  // One merged geometry for a whole model in its rest pose (instanced props: crates, drums).
  // Only meshes whose material name is in `names` (all, if omitted) are included.
  merged(asset, names, texScale = 0.25) {
    const key = asset + '||' + (names || []).join(',') + '|' + texScale;
    if (cache.has(key)) return cache.get(key);
    const info = this.info(asset), list = info.meshes.filter(m => !names || names.includes(m.m));
    let nv = 0, ni = 0;
    const geos = list.map(m => { const g = this.geo(asset, m.p, m.m, texScale); nv += g.attributes.position.count; ni += g.index.count; return g; });
    const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new Uint32Array(ni);
    let vo = 0, io = 0;
    list.forEach((m, k) => {
      const g = geos[k], p = info.pivots[m.p], n = g.attributes.position.count, gp = g.attributes.position.array;
      for (let i = 0; i < n; i++) { pos[(vo + i) * 3] = gp[i * 3] + p[0]; pos[(vo + i) * 3 + 1] = gp[i * 3 + 1] + p[1]; pos[(vo + i) * 3 + 2] = gp[i * 3 + 2] + p[2]; }
      nrm.set(g.attributes.normal.array, vo * 3); col.set(g.attributes.color.array, vo * 3); uv.set(g.attributes.uv.array, vo * 2);
      const gi = g.index.array; for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
      vo += n; io += gi.length;
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1)); out.computeBoundingSphere(); out.computeBoundingBox(); out.userData.keep = true;
    cache.set(key, out);
    return out;
  },

  // a material that shows the models' baked colours (for the few places that have none of their own)
  flat(color = 0xffffff, roughness = 0.8, metalness = 0) {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, vertexColors: true }); m.userData.keep = true; return m;
  },
  // A gun as it looks in the world (in a raider's hands, or lying where it fell): a group whose
  // origin is the viewmodel's, barrel down -z. `tint` recolours the furniture.
  worldGun(key, opts = {}) {
    const M = gunMats || (gunMats = { metal: this.flat(0x2e3033, 0.6, 0.75), poly: this.flat(0x1d1e20, 0.9), tan: this.flat(0x8d7652, 0.95), wood: this.flat(0x7a4e2c, 0.75), glove: this.flat(0x2c2925, 0.9) });
    const asset = this.has('w_' + key) ? 'w_' + key : 'w_rifle', group = new THREE.Group();
    this.add(group, asset, 'body', { ...M, default: M.poly, ...(opts.mats || {}) }, { tex: 0.2, cast: opts.cast !== false });
    group.userData.muzzle = this.point(asset, 'muzzle'); group.userData.grip = this.point(asset, 'grip'); group.userData.fore = this.point(asset, 'fore');
    return group;
  },
  // how much there is of it (the tests and the loading screen ask)
  stats() { let tris = 0, meshes = 0; for (const a of Object.values(MODEL_INDEX)) for (const m of a.meshes) { tris += m.ni / 3; meshes++; } return { models: Object.keys(MODEL_INDEX).length, meshes, tris, bytes: Math.round(MODEL_DATA.length * 0.75) }; },
};
