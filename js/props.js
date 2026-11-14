'use strict';
// Set dressing: palm trees, power poles with sagging wires, oil barrels, tire stacks and rubble piles.
// Each kind is merged into one mesh, so the whole set costs a handful of draw calls.

// Merge geometries (each with a transform) into one non-indexed BufferGeometry with position/normal/uv.
function mergeGeos(list) {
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
function mergeStatic(group, keep = []) {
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
function mergeSceneRange(scene, start) {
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

function buildProps(scene, colliders, addCollider, M) {
  const mat4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V3(sx, sy, sz));

  // keep props off roads, out of doorways and away from gameplay spots
  const keepAway = [[0, 42], [4, 44], [-14, 38]];
  if (typeof NPCS !== 'undefined') for (const d of Object.values(NPCS)) { keepAway.push(d.pos, d.crate); for (const gp of d.guards || []) keepAway.push(gp); }
  if (typeof CRATE_SPOTS !== 'undefined') keepAway.push(...CRATE_SPOTS);
  if (typeof EXTRACT_SPOTS !== 'undefined') keepAway.push(...EXTRACT_SPOTS);
  if (typeof CACHE_SPOT !== 'undefined') keepAway.push(CACHE_SPOT);
  const onRoad = (x, z) => (Math.abs(x) < 4.6 && Math.abs(z) < 50) || (Math.abs(z + 6) < 4.2 && Math.abs(x) < 50);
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
  const trunkTex = canvasTexture(64, (g, s) => {
    g.fillStyle = '#7a6448'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 8) { g.fillStyle = 'rgba(40,28,16,0.45)'; g.fillRect(0, y, s, 2); g.fillStyle = 'rgba(160,140,110,0.25)'; g.fillRect(0, y + 2, s, 2); }
  });
  const trunkMat = new THREE.MeshStandardMaterial({ map: trunkTex, roughness: 0.95 });
  trunkMat.userData.sway = 'trunk';
  // fronds are real geometry (no alpha cutout: discarding pixels is slow on phone GPUs)
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x5d7a34, side: THREE.DoubleSide, roughness: 0.8, vertexColors: true });
  frondMat.userData.sway = 'frond';
  const nutMat = new THREE.MeshStandardMaterial({ color: 0x4a3420, roughness: 0.8 });

  // One frond: a drooping rib with a row of leaflet triangles down each side.
  function frondGeo(L) {
    const rib = (t) => new V3(0, L * (0.35 * t - 0.8 * t * t), L * t * 0.95);
    const pos = [], col = [];
    const N = 11;
    for (let i = 0; i < N; i++) {
      const t0 = 0.08 + 0.9 * i / N, t1 = 0.08 + 0.9 * (i + 0.8) / N;
      const a = rib(t0), b = rib(t1);
      const w = 0.55 * Math.sin(Math.PI * Math.min(1, t0 + 0.1)) + 0.08;
      const shade = rand(0.85, 1.1);
      for (const side of [-1, 1]) {
        const tip = rib(Math.min(1, t0 + 0.08)).add(new V3(side * w, -0.12 - w * 0.25, 0));
        pos.push(a.x, a.y, a.z, b.x, b.y, b.z, tip.x, tip.y, tip.z);
        for (let k = 0; k < 3; k++) col.push(shade * (k === 2 ? 1.1 : 0.9), shade * (k === 2 ? 1.05 : 0.95), shade);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }
  const trunks = [], fronds = [], nuts = [];
  const palmSpots = [[-12, 30], [12, 24], [-36, 30], [38, 14], [-40, -36], [18, -44], [-24, 4], [26, -18], [42, -30], [-46, 14],
    [-62, 22], [60, -32], [12, 64], [-32, -64], [66, 40], [-70, -10], [36, 70], [-58, 58]];
  for (const [px, pz] of palmSpots) {
    if (!clear(px, pz, 1.2)) continue;
    const H = rand(6, 8.5), lean = rand(0.6, 2.2), la = rand(0, TAU);
    const gy = terrainHeight(px, pz) - 0.1;
    const top = (t) => new V3(px + Math.cos(la) * lean * t * t, gy + H * t, pz + Math.sin(la) * lean * t * t);
    const segs = 6;
    for (let k = 0; k < segs; k++) {
      const a = top(k / segs), b = top((k + 1) / segs);
      const len = a.distanceTo(b);
      const geo = new THREE.CylinderGeometry(0.2 - 0.06 * (k + 1) / segs, 0.22 - 0.06 * k / segs, len, 8, 1, true);
      const dir = b.clone().sub(a).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), dir);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      trunks.push({ geo, m: new THREE.Matrix4().compose(mid, q, new V3(1, 1, 1)) });
    }
    const crown = top(1);
    const nF = randi(9, 12);
    for (let f = 0; f < nF; f++) {
      const ang = (f / nF) * TAU + rand(-0.2, 0.2);
      fronds.push({ geo: frondGeo(rand(2.6, 3.6)), m: mat4(crown.x, crown.y, crown.z, rand(-0.35, 0.15), ang, rand(-0.15, 0.15)) });
    }
    for (let c = 0; c < 3; c++) nuts.push({ geo: new THREE.SphereGeometry(0.11, 5, 3), m: mat4(crown.x + rand(-0.2, 0.2), crown.y - 0.2, crown.z + rand(-0.2, 0.2)) });
    if (Math.abs(px) < 50 && Math.abs(pz) < 50) addCollider(px - 0.25, 0, pz - 0.25, px + 0.25, 2.5, pz + 0.25);
  }

  // ---------------------------------------------------------------- power poles and wires
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b5a46, roughness: 0.9, map: M.wood.map });
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x1e1e1e, roughness: 0.6 });
  const poleParts = [], wireParts = [];
  const lines = [
    [[-70, -10.8], [-46, -10.8], [-23, -10.8], [-1.2, -10.8], [21, -10.8], [46, -10.8], [72, -10.8], [96, -10.8]],
    [[-9, 47], [-9, 70], [-9, 94]],
  ];
  const ARM = 7.6;
  for (const line of lines) {
    const placed = [];
    for (const [x, z] of line) {
      if (!clear(x, z, 0.5)) continue;
      placed.push([x, z]);
      const gy = terrainHeight(x, z);
      placed[placed.length - 1].push(gy);
      poleParts.push({ geo: new THREE.CylinderGeometry(0.1, 0.14, 8.4, 8), m: mat4(x, gy + 4.2, z) });
      const alongX = line[0][1] === line[1][1];
      poleParts.push({ geo: new THREE.BoxGeometry(alongX ? 0.12 : 1.8, 0.12, alongX ? 1.8 : 0.12), m: mat4(x, gy + ARM, z) });
      for (const s of [-0.75, 0.75]) poleParts.push({ geo: new THREE.CylinderGeometry(0.04, 0.05, 0.16, 6), m: mat4(x + (alongX ? 0 : s), gy + ARM + 0.12, z + (alongX ? s : 0)) });
      if (Math.abs(x) < 50 && Math.abs(z) < 50) addCollider(x - 0.18, 0, z - 0.18, x + 0.18, 8.4, z + 0.18);
    }
    for (let i = 0; i + 1 < placed.length; i++) {
      const [ax, az, ay] = placed[i], [bx, bz, by] = placed[i + 1];
      const alongX = az === bz;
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
  const barrelMats = [0x2f4f6f, 0x7a4a2a, 0x4d5a32, 0x8a2f22].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.35, map: M.metal.map || null }));
  const barrelParts = barrelMats.map(() => []);
  const barrelGroups = [[-18, 10], [16, -14], [-34, -12], [34, 34], [-44, -34], [8, 16], [-28, -20], [40, 4]];
  for (const [gx, gz] of barrelGroups) {
    const n = randi(2, 4);
    for (let i = 0; i < n; i++) {
      const x = gx + rand(-0.8, 0.8), z = gz + rand(-0.8, 0.8);
      if (!clear(x, z, 0.4)) continue;
      const tipped = i === n - 1 && Math.random() < 0.4;
      const mi = randi(0, barrelMats.length - 1);
      const geo = new THREE.CylinderGeometry(0.29, 0.29, 0.88, 10);
      const ribs = new THREE.TorusGeometry(0.29, 0.018, 3, 10); ribs.rotateX(Math.PI / 2);
      const ry = rand(0, TAU);
      const m = tipped ? mat4(x, 0.29, z, Math.PI / 2, ry, 0) : mat4(x, 0.44, z, 0, ry, 0);
      barrelParts[mi].push({ geo, m });
      for (const ry2 of [-0.2, 0.2]) {
        const r = ribs.clone(); r.translate(0, ry2, 0);
        barrelParts[mi].push({ geo: r, m });
      }
      if (tipped) addCollider(x - 0.45, 0, z - 0.45, x + 0.45, 0.58, z + 0.45);
      else addCollider(x - 0.29, 0, z - 0.29, x + 0.29, 0.88, z + 0.29);
    }
  }
  const tireParts = [];
  for (const [x, z] of [[-26, -38], [26, 40], [40, -8], [-40, 24], [10, -30]]) {
    if (!clear(x, z, 0.6)) continue;
    const n = randi(2, 4);
    for (let i = 0; i < n; i++) {
      const t = new THREE.TorusGeometry(0.3, 0.13, 6, 12);
      tireParts.push({ geo: t, m: mat4(x + rand(-0.05, 0.05), 0.13 + i * 0.25, z + rand(-0.05, 0.05), Math.PI / 2, 0, rand(0, TAU)) });
    }
    addCollider(x - 0.45, 0, z - 0.45, x + 0.45, 0.13 + n * 0.25, z + 0.45);
  }

  // ---------------------------------------------------------------- sand drifts
  // Low, soft mounds of sand piled against wall bases (decorative, no collision; kept under 0.4 m).
  // a unit mound: height eases smoothly to zero at the rim, so it blends into the ground
  const moundGeo = () => {
    const g = new THREE.PlaneGeometry(2, 2, 12, 6); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const r2 = p.getX(i) ** 2 + p.getZ(i) ** 2, f = Math.max(0, 1 - r2);
      p.setY(i, f * f - (r2 > 1 ? 0.05 : 0));
    }
    g.computeVertexNormals();
    return g;
  };
  // same texture, scale and anti-tiling as the ground, so only the shape of the drift shows
  const driftMat = new THREE.MeshStandardMaterial({ map: M.sand.map, color: 0xe8e2d4, roughness: 0.95 });
  driftMat.userData.antiTile = true;
  const drifts = [];
  const driftOk = (x, z) => !(Math.abs(x) < 50 && Math.abs(z) < 50 && (onRoad(x, z) || keepAway.some(([px, pz]) => Math.hypot(px - x, pz - z) < 3.4)));
  const driftAlong = (x, z, alongX, len) => {
    if (!driftOk(x, z)) return;
    const h = rand(0.18, 0.38), dep = rand(0.7, 1.3);
    drifts.push({ geo: moundGeo(), m: mat4(x, -0.015, z, 0, alongX ? 0 : Math.PI / 2, 0, len / 2, h, dep) });
  };
  // inside the perimeter wall, and outside it
  for (const side of [-1, 1]) for (let a = -44; a <= 44; a += rand(5, 9)) {
    if (Math.random() < 0.65) driftAlong(a, side * 49.4, true, rand(2.5, 6));
    if (Math.random() < 0.65) driftAlong(side * 49.4, a, false, rand(2.5, 6));
    if (Math.random() < 0.5) driftAlong(a, side * 50.6, true, rand(3, 7));
    if (Math.random() < 0.5) driftAlong(side * 50.6, a, false, rand(3, 7));
  }
  // against building walls (outside faces of colliders taller than 2.5 m that sit on the ground)
  for (const c of colliders) {
    if (c.min.y > 0.1 || c.max.y < 2.5 || Math.abs(c.min.x) > 48 || Math.abs(c.min.z) > 48) continue;
    if (Math.random() > 0.35) continue;
    const wx = c.max.x - c.min.x, wz = c.max.z - c.min.z;
    if (wx > wz) driftAlong(rand(c.min.x + 1, c.max.x - 1), Math.random() < 0.5 ? c.min.z - 0.1 : c.max.z + 0.1, true, Math.min(wx * 0.6, rand(2, 4)));
    else driftAlong(Math.random() < 0.5 ? c.min.x - 0.1 : c.max.x + 0.1, rand(c.min.z + 1, c.max.z - 1), false, Math.min(wz * 0.6, rand(2, 4)));
  }

  // ---------------------------------------------------------------- burning barrels (flames/smoke in Graphics)
  scene.userData.fires = [];
  const burnMat = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.9, metalness: 0.2 });
  const emberMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a });
  for (const [x, z] of [[-8.8, -33.6], [10.5, -12], [-36.5, 1.5], [38.5, 38]]) {
    if (!clear(x, z, 0.45)) continue;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.27, 0.88, 12, 1, true), burnMat);
    b.material.side = THREE.DoubleSide; b.position.set(x, 0.44, z); b.castShadow = true; b.receiveShadow = true; scene.add(b);
    const coals = new THREE.Mesh(new THREE.CircleGeometry(0.27, 12), emberMat); coals.rotation.x = -Math.PI / 2; coals.position.set(x, 0.78, z); scene.add(coals);
    addCollider(x - 0.29, 0, z - 0.29, x + 0.29, 0.88, z + 0.29);
    scene.userData.fires.push(new V3(x, 0.8, z));
  }

  // ---------------------------------------------------------------- rubble piles
  const rubbleA = M.plasterB.clone(); rubbleA.color.set(0xd8c7a6); rubbleA.userData = {};
  const rubbleB = M.concrete.clone(); rubbleB.userData = {};
  const rubA = [], rubB = [];
  for (const [x, z] of [[-21, -14.6], [22.4, 15], [-8.6, 26], [36, -43.6], [-45, -39], [45, 17], [-30, 9], [8, -33]]) {
    if (!clear(x, z, 0.2)) continue;
    const n = randi(10, 16);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), r = rand(0, 1.2) * (1 - i / n * 0.5);
      const sz = rand(0.18, 0.55);
      const geo = Math.random() < 0.6 ? new THREE.BoxGeometry(sz, sz * rand(0.4, 0.8), sz * rand(0.6, 1.2)) : new THREE.DodecahedronGeometry(sz * 0.5, 0);
      (Math.random() < 0.6 ? rubA : rubB).push({ geo, m: mat4(x + Math.cos(a) * r, sz * 0.2 + (1.2 - r) * 0.12, z + Math.sin(a) * r, rand(-0.6, 0.6), rand(0, TAU), rand(-0.6, 0.6)) });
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
  addMerged(trunks, trunkMat);
  addMerged(fronds, frondMat);
  addMerged(nuts, nutMat);
  addMerged(poleParts, poleMat);
  addMerged(wireParts, wireMat, false);
  barrelParts.forEach((p, i) => addMerged(p, barrelMats[i]));
  addMerged(tireParts, M.tire);
  addMerged(rubA, rubbleA);
  if (drifts.length) {
    const dg = mergeGeos(drifts), dp = dg.attributes.position, duv = dg.attributes.uv;
    for (let i = 0; i < dp.count; i++) duv.setXY(i, dp.getX(i) / 4, -dp.getZ(i) / 4); // world-scale UVs, like the ground (4 m per tile)
    const dm = new THREE.Mesh(dg, driftMat); dm.receiveShadow = true; dm.userData.prop = true; scene.add(dm);
  }
  addMerged(rubB, rubbleB);
}
