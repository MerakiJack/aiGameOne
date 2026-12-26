import './level.js';   // load order: see main.js
import { TAU, V3, rand, randi, rnd } from './util.js';
import { levelAssets, terrainHeight } from './level.js';
import { vmat } from './destruct.js';
import { Models } from './models.js';
// Set dressing: palm trees, power poles with sagging wires, oil barrels, tire stacks and rubble piles.
// Each kind is merged into one mesh, so the whole set costs a handful of draw calls.

// Merge geometries (each with a transform) into one non-indexed BufferGeometry with position/normal/uv.
export function mergeGeos(list) {
  let n = 0;
  const parts = list.map(({ geo, m }) => {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone());
    if (m) g.applyMatrix4(m);
    if (!g.attributes.normal) g.computeVertexNormals();
    n += g.attributes.position.count;
    return g;
  });
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const hasCol = parts.some(g => g.attributes.color), col = hasCol ? new Float32Array(n * 3).fill(1) : null;
  let o = 0;
  for (const g of parts) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nrm.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    if (col && g.attributes.color) col.set(g.attributes.color.array, o * 3);
    o += c;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

// Merge a group's direct mesh children that share a material into one mesh per material,
// recursing into child groups. Cuts draw calls for models built from many small parts.
// Meshes with children, transparent meshes and anything in `keep` stay separate.
export function mergeStatic(group, keep = []) {
  const buckets = new Map();
  for (const c of group.children.slice()) {
    if (c.isMesh && !c.isInstancedMesh && !c.children.length && !keep.includes(c) && !c.material.transparent) {
      c.updateMatrix();
      if (!buckets.has(c.material)) buckets.set(c.material, []);
      buckets.get(c.material).push(c);
    } else if (!c.isMesh && c.children.length && !keep.includes(c)) mergeStatic(c, keep);
  }
  for (const [mat, list] of buckets) {
    if (list.length < 2) continue;
    const merged = new THREE.Mesh(mergeGeos(list.map(m => ({ geo: m.geometry, m: m.matrix }))), mat);
    merged.castShadow = list.some(m => m.castShadow); merged.receiveShadow = list.some(m => m.receiveShadow);
    for (const m of list) group.remove(m);
    group.add(merged);
  }
}

// Merge the static meshes added to `scene` since child index `start`, grouped by material and
// shadow flags. The level is hundreds of boxes; this turns them into a few dozen draw calls.
export function mergeSceneRange(scene, start) {
  const buckets = new Map();
  for (const c of scene.children.slice(start)) {
    if (!c.isMesh || c.isInstancedMesh || c.children.length || c.material.transparent) continue;
    c.updateMatrix();
    const key = c.material.uuid + (c.castShadow ? 'c' : '') + (c.receiveShadow ? 'r' : '');
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(c);
  }
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const merged = new THREE.Mesh(mergeGeos(list.map(m => ({ geo: m.geometry, m: m.matrix }))), list[0].material);
    merged.castShadow = list[0].castShadow; merged.receiveShadow = list[0].receiveShadow;
    for (const m of list) scene.remove(m);
    scene.add(merged);
  }
}

// Materials for props are made once and shared by every map.
export let PropMats = null;
export function propMats(M) {
  if (PropMats) return PropMats;
  const { T, std } = levelAssets();
  const P = {
    trunk: std({ map: T.bark, vertexColors: true }),
    // fronds are real geometry (no alpha cutout: discarding pixels is slow on phone GPUs)
    frond: new THREE.MeshStandardMaterial({ color: 0x5d7a34, side: THREE.DoubleSide, roughness: 0.8, vertexColors: true }),
    nut: new THREE.MeshStandardMaterial({ color: 0x4a3420, roughness: 0.8 }),
    pole: std({ map: T.timber, color: 0x6a5642, vertexColors: true }),
    hardware: Models.flat(0xffffff, 0.6, 0.35),
    wire: new THREE.MeshStandardMaterial({ color: 0x1e1e1e, roughness: 0.6 }),
    barrels: [0x2f4f6f, 0x7a4a2a, 0x4d5a32, 0x8a2f22].map(c => std({ map: T.paint, color: c, metalness: 0.3, vertexColors: true })),
    drift: std({ map: T.sand }),
    burn: std({ map: T.paint, color: 0x4a3424, vertexColors: true }),
    ember: new THREE.MeshBasicMaterial({ color: 0xff8a2a }),
    rubbleA: M.plasterB.clone(), rubbleB: M.concrete.clone(),
  };
  P.trunk.userData.sway = 'trunk'; P.frond.userData.sway = 'frond';
  P.drift.userData.antiTile = true;
  P.rubbleA.color.set(0xd8c7a6); P.rubbleA.userData = {}; P.rubbleB.userData = {};
  P.rubbleA.vertexColors = P.rubbleB.vertexColors = true; P.nut.vertexColors = true;
  for (const v of Object.values(P)) for (const m of Array.isArray(v) ? v : [v]) { m.userData.keep = true; if (m.map) m.map.userData.keep = true; }
  return (PropMats = P);
}

// Palms, power line, barrels, tires, sand drifts, burning barrels and rubble for one map plan.
// Returns the fire positions (flames and smoke are emitted by Graphics).
export function buildProps(scene, colliders, addCollider, M, plan) {
  const PM = propMats(M);
  const mat4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V3(sx, sy, sz));

  // keep props off roads, out of doorways and away from gameplay spots
  const keepAway = plan.keepAway;
  const onRoad = (x, z) => plan.roads.some(rd => x > rd.x0 - 1.1 && x < rd.x1 + 1.1 && z > rd.z0 - 1.1 && z < rd.z1 + 1.1);
  function clear(x, z, r) {
    const inside = Math.abs(x) < 50 && Math.abs(z) < 50;
    if (inside && onRoad(x, z)) return false;
    if (inside && keepAway.some(([px, pz]) => Math.hypot(px - x, pz - z) < r + 2.6)) return false;
    for (const c of colliders) {
      if (c.max.y < 0.3) continue;
      const dx = Math.max(c.min.x - x, 0, x - c.max.x), dz = Math.max(c.min.z - z, 0, z - c.max.z);
      if (Math.hypot(dx, dz) < r) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- palms

  // The palm is modelled straight and 7 m tall (tools/blender/environment.py): here its trunk is stretched to this
  // tree's height and bent over along its lean, and one of three crowns is set on top, tipped the same way.
  const PALM_H = 7, CROWNS = ['crownA', 'crownB', 'crownC'];
  const trunkSrc = Models.geo('palm', 'body', 'trunk', 0.9);
  const trunks = [], fronds = [], nuts = [];
  for (const [px, pz] of plan.palms) {
    if (!clear(px, pz, 1.2)) continue;
    const H = rand(6, 8.5), lean = rand(0.6, 2.2), la = rand(0, TAU);
    const gy = terrainHeight(px, pz) - 0.1;
    const top = (t) => new V3(px + Math.cos(la) * lean * t * t, gy + H * t, pz + Math.sin(la) * lean * t * t);
    const geo = trunkSrc.clone(), tp = geo.attributes.position, yaw0 = la * 3;
    for (let i = 0; i < tp.count; i++) {
      // turn the trunk about its own axis (so no two show the same side), then stretch and bend it
      const x0 = tp.getX(i), z0 = tp.getZ(i), y = tp.getY(i), t = Math.max(0, y / PALM_H);
      const x = x0 * Math.cos(yaw0) - z0 * Math.sin(yaw0), z = x0 * Math.sin(yaw0) + z0 * Math.cos(yaw0);
      tp.setXYZ(i, px + x + Math.cos(la) * lean * t * t, gy + (y > PALM_H ? H + (y - PALM_H) : y * H / PALM_H), pz + z + Math.sin(la) * lean * t * t);
    }
    geo.computeVertexNormals();
    trunks.push({ geo });
    const crown = top(1);
    const nF = randi(9, 12);
    // (the old palms drew fifteen random numbers a frond and six for the nuts; the town's seed still expects them)
    let turn = 0;
    for (let f = 0; f < nF; f++) for (let k = 0; k < 15; k++) turn += rnd();
    for (let c = 0; c < 6; c++) rnd();
    const which = CROWNS[nF % 3], tilt = Math.atan2(2 * lean, H) * 0.6;
    // lean the crown the way the trunk leans: tip about the horizontal axis square to the lean
    const q = new THREE.Quaternion().setFromAxisAngle(new V3(Math.sin(la), 0, -Math.cos(la)), tilt).multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), turn));
    const cm = new THREE.Matrix4().compose(crown, q, new V3(1, 1, 1).multiplyScalar(0.92 + (H - 6) * 0.07));
    fronds.push({ geo: Models.geo('palm', which, 'frond'), m: cm });
    nuts.push({ geo: Models.geo('palm', which, 'nut'), m: cm });
    if (Math.abs(px) < 50 && Math.abs(pz) < 50) addCollider(px - 0.25, 0, pz - 0.25, px + 0.25, 2.5, pz + 0.25);
  }

  // ---------------------------------------------------------------- power poles and wires
  const poleParts = [], wireParts = [], hardware = [];
  const lines = [plan.powerLine];
  const ARM = 7.6;
  for (const line of lines) {
    const placed = [];
    for (const [x, z] of line) {
      if (!clear(x, z, 0.5)) continue;
      placed.push([x, z]);
      const gy = terrainHeight(x, z);
      placed[placed.length - 1].push(gy);
      // the model's crossarm runs along x: turn it square to the line. Every third pole carries a transformer.
      const alongX = plan.lineAlongX, pm = mat4(x, gy, z, 0, alongX ? Math.PI / 2 : 0, 0).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.1));
      poleParts.push({ geo: Models.geo('pole', 'body', 'pole', 1.5), m: pm });
      hardware.push({ geo: Models.geo('pole', 'body', 'hardware'), m: pm });
      if (placed.length % 3 === 2) hardware.push({ geo: Models.geo('pole', 'transformer', 'hardware'), m: pm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 6.1, 0)) });
      if (Math.abs(x) < 50 && Math.abs(z) < 50) addCollider(x - 0.18, 0, z - 0.18, x + 0.18, 8.4, z + 0.18);
    }
    for (let i = 0; i + 1 < placed.length; i++) {
      const [ax, az, ay] = placed[i], [bx, bz, by] = placed[i + 1];
      const alongX = plan.lineAlongX;
      for (const s of [-0.75, 0.75]) {
        const pts = [];
        const span = Math.hypot(bx - ax, bz - az), sag = 0.035 * span;
        for (let k = 0; k <= 12; k++) {
          const t = k / 12;
          pts.push(new V3(ax + (bx - ax) * t + (alongX ? 0 : s), ay + (by - ay) * t + ARM + 0.2 - sag * 4 * t * (1 - t), az + (bz - az) * t + (alongX ? s : 0)));
        }
        wireParts.push({ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.014, 4) });
      }
    }
  }

  // ---------------------------------------------------------------- barrels and tires
  const barrelMats = PM.barrels, drumGeo = Models.geo('drum', 'body', 'paint', 1), tyreGeo = Models.geo('tyre', 'body', 'tire', 0.5);
  const barrelParts = barrelMats.map(() => []);
  for (const [gx, gz] of plan.barrelGroups) {
    const n = randi(2, 4);
    for (let i = 0; i < n; i++) {
      const x = gx + rand(-0.8, 0.8), z = gz + rand(-0.8, 0.8);
      if (!clear(x, z, 0.4)) continue;
      const tipped = i === n - 1 && rnd() < 0.4;
      const mi = randi(0, barrelMats.length - 1);
      const ry = rand(0, TAU);
      // (the drum model stands on y = 0; a tipped one lies on its side, turned about its own middle)
      const m = tipped ? mat4(x, 0.29, z, Math.PI / 2, ry, 0).multiply(new THREE.Matrix4().makeTranslation(0, -0.44, 0)) : mat4(x, 0, z, 0, ry, 0);
      barrelParts[mi].push({ geo: drumGeo, m });
      if (tipped) addCollider(x - 0.45, 0, z - 0.45, x + 0.45, 0.58, z + 0.45);
      else addCollider(x - 0.29, 0, z - 0.29, x + 0.29, 0.88, z + 0.29);
    }
  }
  const tireParts = [];
  for (const [x, z] of plan.tires) {
    if (!clear(x, z, 0.6)) continue;
    const n = randi(2, 4);
    for (let i = 0; i < n; i++) {
      // (the tyre model lies flat already; the old torus stood on edge and was laid over, hence the order of the draws)
      const tx = x + rand(-0.05, 0.05), tz = z + rand(-0.05, 0.05);
      tireParts.push({ geo: tyreGeo, m: mat4(tx, 0.13 + i * 0.25, tz, 0, rand(0, TAU), 0) });
    }
    addCollider(x - 0.45, 0, z - 0.45, x + 0.45, 0.13 + n * 0.25, z + 0.45);
  }

  // ---------------------------------------------------------------- sand drifts
  // Low, soft mounds of sand piled against wall bases (decorative, no collision; kept under 0.4 m).
  // a unit mound: height eases smoothly to zero at the rim, so it blends into the ground
  const moundGeo = () => {
    const g = new THREE.PlaneGeometry(2, 2, 6, 3); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const r2 = p.getX(i) ** 2 + p.getZ(i) ** 2, f = Math.max(0, 1 - r2);
      p.setY(i, f * f - (r2 > 1 ? 0.05 : 0));
    }
    g.computeVertexNormals();
    return g;
  };
  // same texture, scale and anti-tiling as the ground, so only the shape of the drift shows
  const driftMat = PM.drift;
  const drifts = [];
  const driftOk = (x, z) => !(Math.abs(x) < 50 && Math.abs(z) < 50 && (onRoad(x, z) || keepAway.some(([px, pz]) => Math.hypot(px - x, pz - z) < 3.4)));
  const driftAlong = (x, z, alongX, len) => {
    if (!driftOk(x, z)) return;
    const h = rand(0.18, 0.38), dep = rand(0.7, 1.3);
    drifts.push({ geo: moundGeo(), m: mat4(x, -0.015, z, 0, alongX ? 0 : Math.PI / 2, 0, len / 2, h, dep) });
  };
  // inside the perimeter wall, and outside it
  for (const side of [-1, 1]) for (let a = -44; a <= 44; a += rand(5, 9)) {
    if (rnd() < 0.65) driftAlong(a, side * 49.4, true, rand(2.5, 6));
    if (rnd() < 0.65) driftAlong(side * 49.4, a, false, rand(2.5, 6));
    if (rnd() < 0.5) driftAlong(a, side * 50.6, true, rand(3, 7));
    if (rnd() < 0.5) driftAlong(side * 50.6, a, false, rand(3, 7));
  }
  // against building walls (outside faces of colliders taller than 2.5 m that sit on the ground)
  for (const c of colliders) {
    if (c.min.y > 0.1 || c.max.y < 2.5 || Math.abs(c.min.x) > 48 || Math.abs(c.min.z) > 48) continue;
    if (rnd() > 0.35) continue;
    const wx = c.max.x - c.min.x, wz = c.max.z - c.min.z;
    if (wx > wz) driftAlong(rand(c.min.x + 1, c.max.x - 1), rnd() < 0.5 ? c.min.z - 0.1 : c.max.z + 0.1, true, Math.min(wx * 0.6, rand(2, 4)));
    else driftAlong(rnd() < 0.5 ? c.min.x - 0.1 : c.max.x + 0.1, rand(c.min.z + 1, c.max.z - 1), false, Math.min(wz * 0.6, rand(2, 4)));
  }

  // ---------------------------------------------------------------- burning barrels (flames/smoke in Graphics)
  const fires = [];
  for (const [x, z] of plan.fires) {
    const b = new THREE.Mesh(Models.geo('firedrum', 'body', 'paint', 1), PM.burn);
    b.position.set(x, 0, z); b.rotation.y = x * 1.7 + z; b.castShadow = true; b.receiveShadow = true; scene.add(b);
    const coals = new THREE.Mesh(new THREE.CircleGeometry(0.26, 12), PM.ember); coals.rotation.x = -Math.PI / 2; coals.position.set(x, 0.78, z); scene.add(coals);
    addCollider(x - 0.29, 0, z - 0.29, x + 0.29, 0.88, z + 0.29);
    fires.push(new V3(x, 0.8, z));
  }

  // ---------------------------------------------------------------- rubble piles
  const rubbleA = PM.rubbleA, rubbleB = PM.rubbleB;
  const rubA = [], rubB = [];
  for (const [x, z] of plan.rubble) {
    if (Math.abs(x) > 48 || Math.abs(z) > 48) continue;
    const n = randi(10, 16);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), r = rand(0, 1.2) * (1 - i / n * 0.5);
      const sz = rand(0.18, 0.55);
      // broken masonry from the model's six pieces, scaled to the size (and squashed as much) as the old blocks were
      const slab = rnd() < 0.6, sy = slab ? rand(0.4, 0.8) : 1, sd = slab ? rand(0.6, 1.2) : 1;
      const geo = Models.geo('rubble', 'c' + (slab ? [1, 2, 3, 4][i % 4] : [0, 5][i % 2]), 'rubble', 0.8), k = sz / 0.4;
      (rnd() < 0.6 ? rubA : rubB).push({ geo, m: mat4(x + Math.cos(a) * r, sz * 0.2 + (1.2 - r) * 0.12, z + Math.sin(a) * r, rand(-0.6, 0.6), rand(0, TAU), rand(-0.6, 0.6), k, k * (0.6 + sy * 0.5), k * sd) });
    }
  }

  // ---------------------------------------------------------------- add merged meshes
  const addMerged = (parts, mat, cast = true) => {
    if (!parts.length) return;
    const mesh = new THREE.Mesh(mergeGeos(parts), mat);
    mesh.castShadow = cast; mesh.receiveShadow = true;
    mesh.userData.prop = true;
    scene.add(mesh);
  };
  addMerged(trunks, PM.trunk);
  addMerged(fronds, PM.frond);
  addMerged(nuts, PM.nut);
  addMerged(poleParts, PM.pole);
  addMerged(hardware, PM.hardware);
  addMerged(wireParts, PM.wire, false);
  barrelParts.forEach((p, i) => addMerged(p, barrelMats[i]));
  addMerged(tireParts, vmat(M.tire));
  addMerged(rubA, rubbleA);
  if (drifts.length) {
    const dg = mergeGeos(drifts), dp = dg.attributes.position, duv = dg.attributes.uv;
    for (let i = 0; i < dp.count; i++) duv.setXY(i, dp.getX(i) / 4, -dp.getZ(i) / 4); // world-scale UVs, like the ground (4 m per tile)
    const dm = new THREE.Mesh(dg, driftMat); dm.receiveShadow = true; dm.userData.prop = true; scene.add(dm);
  }
  addMerged(rubB, rubbleB);
  return fires;
}
