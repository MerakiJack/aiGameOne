import './destruct.js';   // load order: see main.js
import { TAU, V3, bevelBoxGeo, boxGeo, canvasTexture, pick, rand, rnd, smooth } from './util.js';
import { Tex } from './textures.js';
import { Destruct } from './destruct.js';
import { buildProps, mergeSceneRange, mergeStatic } from './props.js';
import { IS_TOUCH } from './touch.js';
// Builds the map: a walled desert compound with buildings, containers, vehicles and cover.

// Ground height: flat inside the compound walls, rolling (never below 0) beyond them.
export function terrainHeight(x, z) {
  const edge = Math.max(Math.abs(x), Math.abs(z));
  if (edge < 56) return 0;
  const k = smooth((edge - 56) / 40);
  const n = Math.sin(x * 0.045) * Math.cos(z * 0.038) + 0.6 * Math.sin(x * 0.11 - z * 0.07) + 0.35 * Math.cos(-z * 0.13 - x * 0.05);
  return k * (n * 1.6 + 3.2) * 0.5;
}

// ---------------------------------------------------------------- shared assets
// Textures and materials are made once and shared by every generated map (marked `keep` so
// disposing a map never frees them).
export let LevelAssets = null;
export function levelAssets() {
  if (LevelAssets) return LevelAssets;
  const lite = IS_TOUCH;
  const T = {};
  for (const [k, size] of [['sand', 1024], ['plaster', 1024], ['concrete', 1024], ['asphalt', 1024], ['wood', 512], ['timber', 512], ['container', 512], ['sandbag', 512], ['paint', 512], ['grain', 512], ['fabric', 512], ['bark', 256]]) T[k] = Tex.get(k, size, lite);
  // a standard material; a `map` made by Tex brings its normal and roughness maps with it
  const std = (o, normalScale = 1) => {
    const m = new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.95, metalness: 0 }, o));
    if (o.map) Tex.apply(m, o.map, normalScale);
    return m;
  };
  const M = {
    sand: std({ map: T.sand }),
    plasterA: std({ map: T.plaster, color: 0xf3ead8 }),
    plasterB: std({ map: T.plaster, color: 0xdcc6a2 }),
    plasterC: std({ map: T.plaster, color: 0xcdd5cb }),
    concrete: std({ map: T.concrete }),
    floor: std({ map: T.concrete, color: 0xb8ab95 }),
    roof: std({ map: T.concrete, color: 0x9a9284 }),
    wood: std({ map: T.wood }),
    contRed: std({ map: T.container, color: 0x8e3626 }),
    contBlue: std({ map: T.container, color: 0x2c5271 }),
    contGreen: std({ map: T.container, color: 0x466236 }),
    contTan: std({ map: T.container, color: 0x9d8458 }),
    sandbag: std({ map: T.sandbag }),
    asphalt: std({ map: T.asphalt }),
    carBody: std({ map: T.paint, color: 0x6f716c }),
    carRust: std({ map: T.paint, color: 0x7a4c34 }),
    tire: std({ map: T.grain, color: 0x1a1a1a }, 2),
    glass: std({ color: 0x10161a, roughness: 0.06, metalness: 0.9 }),
    metal: std({ map: T.grain, color: 0x5a5f61 }),
    ammo: std({ map: T.paint, color: 0x4b5a32 }),
    trim: std({ map: T.plaster, color: 0xbfae8e }),
    shutters: [0x4f7e8f, 0x6d8a4a, 0x8a4a3a, 0x3f5f7f].map(c => std({ map: T.timber, color: c })),
    tank: std({ map: T.paint, color: 0x3a6e9a }),
    whiteMetal: std({ map: T.paint, color: 0xd8d6cf }),
    darkMetal: std({ map: T.grain, color: 0x2e3133 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff2c8, emissive: 0x6a5a30, roughness: 0.3 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x8a1a12, emissive: 0x2a0503, roughness: 0.4 }),
  };
  M.carBody.metalness = 0.35; M.metal.metalness = 0.6; M.darkMetal.metalness = 0.5; M.whiteMetal.metalness = 0.2;
  M.fuelRed = std({ map: T.paint, color: 0xa3261c }); M.fuelRed.metalness = 0.3;
  M.steel = std({ map: T.paint, color: 0xb9bcb6 }); M.steel.metalness = 0.45; M.steel.roughness = 0.55;
  M.pipe = std({ map: T.paint, color: 0x8a6a3a }); M.pipe.metalness = 0.4;
  M.stone = std({ map: T.concrete, color: 0xc9b99a });
  // what a surface sounds like underfoot
  for (const k of ['wood']) M[k].userData.surf = 'wood';
  for (const k of ['contRed', 'contBlue', 'contGreen', 'contTan', 'carBody', 'carRust', 'metal', 'darkMetal', 'whiteMetal', 'ammo', 'fuelRed', 'steel', 'pipe']) M[k].userData.surf = 'metal';
  M.sandbag.userData.surf = 'sand';
  // striped cloth for awnings (wind animates it later)
  const clothMats = [['#b8452f', '#e8dcc0'], ['#2f6a8a', '#e8dcc0'], ['#4f7a3a', '#efe2c4'], ['#c9a03a', '#5a4632']].map(cols => {
    const tex = canvasTexture(64, (g, s) => {
      for (let i = 0; i < 8; i++) { g.fillStyle = cols[i % 2]; g.fillRect(i * s / 8, 0, s / 8, s); }
      g.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i < 40; i++) g.fillRect(rnd() * s, rnd() * s, 2, 2);
    });
    const m = std({ map: tex, side: THREE.DoubleSide, roughness: 1 });
    m.userData.cloth = true;
    return m;
  });

  const groundTex = Tex.link(T.sand.clone(), T.sand); groundTex.userData.keep = true; groundTex.needsUpdate = true; groundTex.repeat.set(160, 160);
  const roadMat = std({ map: T.asphalt, polygonOffset: true, polygonOffsetFactor: -1, transparent: true, depthWrite: false, vertexColors: true });
  roadMat.userData.antiTile = true;
  const duneMat = std({ map: groundTex, color: 0xe8d3ad });
  duneMat.userData.antiTile = true;
  const keep = (m) => { m.userData.keep = true; if (m.map) m.map.userData.keep = true; };
  for (const v of Object.values(M)) (Array.isArray(v) ? v : [v]).forEach(keep);
  clothMats.forEach(keep); keep(roadMat); keep(duneMat);
  return (LevelAssets = { T, M, std, clothMats, groundTex, roadMat, duneMat });
}

// ---------------------------------------------------------------- building kit
// Builders that add meshes to `scene` (the world, or one map's group) and colliders to `colliders`.
export function makeKit(scene, colliders) {
  const { T, M, std, clothMats, roadMat } = levelAssets();
  function addBox(x, y, z, w, h, d, mat, opts = {}) {
    // chamfered edges on anything big enough to show them; tiny or flat pieces stay sharp
    const geo = !opts.sharp && Math.min(w, h, d) >= 0.12 ? bevelBoxGeo(w, h, d, opts.tex || 3) : boxGeo(w, h, d, opts.tex || 3);
    mat.userData.grime = true; // darkened near the ground in the shader (Graphics.grime)
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = true;
    scene.add(mesh);
    if (opts.collide !== false) {
      colliders.push({ min: new V3(x - w / 2, y, z - d / 2), max: new V3(x + w / 2, y + h, z + d / 2), surf: opts.surf || mat.userData.surf || 'concrete' });
    }
    return mesh;
  }
  function addCollider(x0, y0, z0, x1, y1, z1, surf = 'concrete') {
    const c = { min: new V3(x0, y0, z0), max: new V3(x1, y1, z1), surf };
    colliders.push(c); return c;
  }
  // an outside staircase along a wall: solid steps, each low enough to walk up
  function stairs(st) {
    const rise = st.top / st.n, tread = st.run / st.n, cm = (st.c0 + st.c1) / 2, cw = Math.abs(st.c1 - st.c0);
    for (let i = 0; i < st.n; i++) {
      const k = st.dir > 0 ? i : st.n - 1 - i, a = st.a0 + (k + 0.5) * tread, h = (i + 1) * rise;
      if (st.alongX) addBox(a, 0, cm, tread, h, cw, M.concrete, { tex: 2, sharp: true });
      else addBox(cm, 0, a, cw, h, tread, M.concrete, { tex: 2, sharp: true });
    }
  }
  // a steel ladder fixed to a wall (the climbing itself is in js/player.js)
  function ladder(l) {
    const nd = { collide: false, sharp: true }, ax = l.nz, az = -l.nx, H = l.y1 - l.y0 + 0.9;
    for (const s of [-0.24, 0.24]) addBox(l.x + ax * s + l.nx * 0.07, l.y0, l.z + az * s + l.nz * 0.07, 0.05, H, 0.05, M.darkMetal, nd);
    for (let y = l.y0 + 0.3; y < l.y1 + 0.2; y += 0.32) addBox(l.x + l.nx * 0.07, y, l.z + l.nz * 0.07, l.nx ? 0.035 : 0.5, 0.035, l.nx ? 0.5 : 0.035, M.darkMetal, nd);
  }
  function cylinder(x, y, z, r, h, mat, seg = 20) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
    m.position.set(x, y + h / 2, z); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
  }
  // refinery storage tank: a drum with a rim, solid as an eight-sided block
  function tank(t) {
    cylinder(t.x, 0, t.z, t.r, t.h, M.steel, 28);
    cylinder(t.x, t.h, t.z, t.r * 0.98, 0.25, M.darkMetal, 28);
    cylinder(t.x, 0, t.z, t.r + 0.06, 0.5, M.concrete, 28);
    const k = t.r * 0.72;
    addCollider(t.x - t.r, 0, t.z - k * 0.58, t.x + t.r, t.h + 0.25, t.z + k * 0.58, 'metal');
    addCollider(t.x - k * 0.58, 0, t.z - t.r, t.x + k * 0.58, t.h + 0.25, t.z + t.r, 'metal');
    addCollider(t.x - k, 0, t.z - k, t.x + k, t.h + 0.25, t.z + k, 'metal');
  }
  // pipe rack: a bundle of pipes on steel legs, high enough to run under
  function pipeRack(p) {
    for (const [sx, sz] of p.sup) { addBox(sx, 0, sz, 0.3, 3.6, 0.3, M.darkMetal, { sharp: true }); addBox(sx, 3.35, sz, p.alongX ? 0.3 : 1.5, 0.14, p.alongX ? 1.5 : 0.3, M.darkMetal, { collide: false, sharp: true }); }
    for (const [off, r, mat] of [[-0.45, 0.2, M.pipe], [0, 0.26, M.steel], [0.5, 0.16, M.pipe]]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, p.len, 12), mat);
      if (p.alongX) m.rotation.z = Math.PI / 2; else m.rotation.x = Math.PI / 2;
      m.position.set(p.x + (p.alongX ? 0 : off), 3.5 + r, p.z + (p.alongX ? off : 0)); m.castShadow = true; scene.add(m);
    }
    if (p.alongX) addCollider(p.x - p.len / 2, 3.35, p.z - 0.75, p.x + p.len / 2, 4.1, p.z + 0.75, 'metal');
    else addCollider(p.x - 0.75, 3.35, p.z - p.len / 2, p.x + 0.75, 4.1, p.z + p.len / 2, 'metal');
  }
  function flareStack(f) {
    addBox(f.x, 0, f.z, 1.6, 0.5, 1.6, M.concrete);
    cylinder(f.x, 0.5, f.z, 0.32, 15.5, M.steel, 12);
    cylinder(f.x, 15.6, f.z, 0.5, 0.5, M.darkMetal, 12);
    addCollider(f.x - 0.35, 0, f.z - 0.35, f.x + 0.35, 16, f.z + 0.35, 'metal');
  }
  // Haddad's well: a stone ring with a winch frame over it
  function well(w) {
    cylinder(w.x, 0, w.z, 1.0, 0.75, M.stone, 16);
    cylinder(w.x, 0.7, w.z, 0.72, 0.07, M.darkMetal, 16);
    for (const s of [-1, 1]) addBox(w.x + s * 0.95, 0, w.z, 0.14, 2.1, 0.14, M.wood, { collide: false });
    addBox(w.x, 2.05, w.z, 2.2, 0.14, 0.14, M.wood, { collide: false });
    addCollider(w.x - 1, 0, w.z - 1, w.x + 1, 0.78, w.z + 1, 'concrete');
  }

  // Straight wall with openings. axis 'x' => wall runs along x at z = c
  function wall(axis, a0, a1, c, h, t, openings, mat, out = 1, deco = {}) {
    const ops = (openings || []).slice().sort((p, q) => p.at - q.at);
    // a box placed along this wall: `a` along it, `off` across it (towards `out` is outside)
    const along = (a, y, off, la, hy, depth, m, opts) => axis === 'x'
      ? addBox(a, y, c + off, la, hy, depth, m, opts) : addBox(c + off, y, a, depth, hy, la, m, opts);
    for (const o of ops) {
      const nd = { collide: false, sharp: true };
      // frame: lintel, jambs, sill. Each piece overlaps into the opening by `lip` so none of its
      // faces lies in the same plane as the wall's cut edges (coplanar faces z-fight and shimmer).
      const lip = 0.03;
      if (o.top < h - 0.2) along(o.at, o.top - lip, 0, o.w + 0.36, 0.18 + lip, t + 0.12, M.trim, nd);
      for (const s2 of [-1, 1]) along(o.at + s2 * (o.w / 2 + 0.07 - lip / 2), o.b, 0, 0.14 + lip, o.top - o.b, t + 0.1, M.trim, nd);
      if (o.b > 0) {
        along(o.at, o.b - 0.08, 0, o.w + 0.3, 0.08 + lip, t + 0.22, M.trim, nd);
        // wooden shutters swung open against the outside wall
        if (deco.shutters) for (const s2 of [-1, 1]) along(o.at + s2 * (o.w * 0.75 + 0.16), o.b + 0.04, out * (t / 2 + 0.04), o.w / 2, o.top - o.b - 0.08, 0.05, deco.shutters, nd);
      } else if (deco.awnings && rnd() < deco.awnings) {
        awning(axis, o.at, c + out * (t / 2 + 0.02), o.top + 0.4, o.w + 0.8, out);
      }
    }
    let cur = a0;
    const seg = (s, e, yb, yt) => {
      if (e - s < 0.01 || yt - yb < 0.01) return;
      const mid = (s + e) / 2, len = e - s;
      if (axis === 'x') addBox(mid, yb, c, len, yt - yb, t, mat);
      else addBox(c, yb, mid, t, yt - yb, len, mat);
    };
    for (const o of ops) {
      const s = o.at - o.w / 2, e = o.at + o.w / 2;
      seg(cur, s, 0, h);
      seg(s, e, 0, o.b);
      seg(s, e, o.top, h);
      cur = e;
    }
    seg(cur, a1, 0, h);
  }

  const DOOR = (at, w = 1.9) => ({ at, w, b: 0, top: 2.4 });
  const WIN = (at, w = 1.4) => ({ at, w, b: 1.1, top: 2.1 });

  // sloped striped cloth over a doorway, attached to the wall at height y
  function awning(axis, at, wallC, y, width, out) {
    const grp = new THREE.Group();
    if (axis === 'x') { grp.position.set(at, y, wallC); grp.rotation.y = out > 0 ? 0 : Math.PI; }
    else { grp.position.set(wallC, y, at); grp.rotation.y = out > 0 ? Math.PI / 2 : -Math.PI / 2; }
    const geo = new THREE.PlaneGeometry(width, 1.25, 6, 4); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, 0.62);
    const m = new THREE.Mesh(geo, pick(clothMats)); m.rotation.x = 0.38; m.castShadow = true; m.receiveShadow = true;
    grp.add(m);
    // valance strip hanging off the front edge
    const val = new THREE.Mesh(new THREE.PlaneGeometry(width, 0.22, 6, 1), m.material); val.position.set(0, -0.11, 1.25); m.add(val);
    scene.add(grp);
  }

  function roofClutter(cx, cz, w, d, h, kind) {
    const top = h + 0.3, x0 = cx - w / 2, z0 = cz - d / 2;
    // water tank on legs
    const tx = x0 + w - 1.6, tz = z0 + 1.6;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(tx + sx * 0.42, top, tz + sz * 0.42, 0.09, 0.55, 0.09, M.darkMetal, { collide: false, sharp: true });
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 1.1, 14), M.tank);
    tank.position.set(tx, top + 0.55 + 0.55, tz); tank.castShadow = true; tank.receiveShadow = true; scene.add(tank);
    // AC unit with a fan grille
    const ax = x0 + 1.7 + (kind % 2) * 2, az = z0 + d - 1.5;
    addBox(ax, top, az, 0.95, 0.6, 0.65, M.whiteMetal, { collide: false });
    const fan = new THREE.Mesh(new THREE.CircleGeometry(0.24, 14), M.darkMetal); fan.rotation.x = -Math.PI / 2; fan.position.set(ax, top + 0.605, az); scene.add(fan);
    // satellite dish on a short pole
    if (kind % 3 !== 2) {
      const dx = x0 + w / 2 + (kind % 2 ? 2 : -2), dz = z0 + d / 2;
      addBox(dx, top, dz, 0.07, 0.8, 0.07, M.darkMetal, { collide: false, sharp: true });
      const dish = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 6, 0, TAU, 0, 0.75), M.whiteMetal);
      dish.material.side = THREE.DoubleSide; dish.position.set(dx, top + 0.95, dz); dish.rotation.x = 2.2; dish.rotation.z = kind * 0.7; dish.castShadow = true; scene.add(dish);
    }
  }

  function building(cx, cz, w, d, h, spec, mat, deco = {}) {
    const t = 0.35, x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const rel = (arr, base) => (arr || []).map(o => Object.assign({}, o, { at: base + o.at }));
    deco = Object.assign({ shutters: pick(M.shutters), awnings: 0.6 }, deco);
    wall('x', x0 - t / 2, x1 + t / 2, z0, h, t, rel(spec.n, cx), mat, -1, deco);
    wall('x', x0 - t / 2, x1 + t / 2, z1, h, t, rel(spec.s, cx), mat, 1, deco);
    wall('z', z0 + t / 2, z1 - t / 2, x0, h, t, rel(spec.w, cz), mat, -1, deco);
    wall('z', z0 + t / 2, z1 - t / 2, x1, h, t, rel(spec.e, cz), mat, 1, deco);
    roofClutter(cx, cz, w, d, h, Math.round(Math.abs(cx * 3 + cz)));
    addBox(cx, h, cz, w + 0.7, 0.3, d + 0.7, M.roof);
    // parapet lip
    addBox(cx, h + 0.3, z0 - 0.2, w + 0.7, 0.35, 0.3, mat, { collide: false });
    addBox(cx, h + 0.3, z1 + 0.2, w + 0.7, 0.35, 0.3, mat, { collide: false });
    addBox(x0 - 0.2, h + 0.3, cz, 0.3, 0.35, d + 0.1, mat, { collide: false });
    addBox(x1 + 0.2, h + 0.3, cz, 0.3, 0.35, d + 0.1, mat, { collide: false });
    addBox(cx, 0, cz, w - t, 0.03, d - t, M.floor, { collide: false, cast: false });
  }

  function crate(x, z, s = 1.2, y = 0) { return addBox(x, y, z, s, s, s, M.wood, { tex: s }); }
  function container(x, z, alongX, mat, y = 0) {
    const L = 6, W = 2.44, H = 2.6;
    if (alongX) addBox(x, y, z, L, H, W, mat, { tex: 2.6 });
    else addBox(x, y, z, W, H, L, mat, { tex: 2.6 });
  }
  function sandbags(x, z, alongX, len = 3) {
    if (alongX) addBox(x, 0, z, len, 0.95, 0.8, M.sandbag, { tex: 1.2 });
    else addBox(x, 0, z, 0.8, 0.95, len, M.sandbag, { tex: 1.2 });
  }
  function barrier(x, z, alongX) {
    // jersey barrier: wide base + narrow top
    if (alongX) {
      addBox(x, 0, z, 3, 0.35, 0.7, M.concrete, { collide: false });
      addBox(x, 0.35, z, 3, 0.75, 0.35, M.concrete, { collide: false });
      addCollider(x - 1.5, 0, z - 0.35, x + 1.5, 1.1, z + 0.35);
    } else {
      addBox(x, 0, z, 0.7, 0.35, 3, M.concrete, { collide: false });
      addBox(x, 0.35, z, 0.35, 0.75, 3, M.concrete, { collide: false });
      addCollider(x - 0.35, 0, z - 1.5, x + 0.35, 1.1, z + 1.5);
    }
  }
  // A car built from its side silhouette (hood, windshield, roof, trunk), extruded across its width.
  const carGeos = (() => {
    const L = 4.3, W = 1.86;
    const body = new THREE.Shape();
    body.moveTo(-L / 2, 0.32); body.lineTo(L / 2, 0.32); body.lineTo(L / 2, 0.78); body.lineTo(L / 2 - 0.95, 0.9);
    body.lineTo(L / 2 - 1.55, 1.42); body.lineTo(-L / 2 + 0.95, 1.42); body.lineTo(-L / 2 + 0.42, 0.95); body.lineTo(-L / 2, 0.88); body.closePath();
    const bodyGeo = new THREE.ExtrudeGeometry(body, { depth: W - 0.12, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2, curveSegments: 1 });
    bodyGeo.translate(0, 0, -(W - 0.12) / 2);
    const glass = new THREE.Shape();
    glass.moveTo(L / 2 - 1.0, 0.93); glass.lineTo(L / 2 - 1.52, 1.36); glass.lineTo(-L / 2 + 0.98, 1.36); glass.lineTo(-L / 2 + 0.5, 0.97); glass.closePath();
    const glassGeo = new THREE.ExtrudeGeometry(glass, { depth: W + 0.02, bevelEnabled: false });
    glassGeo.translate(0, 0, -(W + 0.02) / 2);
    return { bodyGeo, glassGeo, L, W };
  })();
  function car(x, z, alongX, rusty) {
    const mat = rusty ? M.carRust : M.carBody;
    const { L, W } = carGeos;
    const w = alongX ? L : W, d = alongX ? W : L;
    const grp = new THREE.Group(); grp.position.set(x, 0, z); grp.rotation.y = alongX ? (rusty ? Math.PI : 0) : Math.PI / 2;
    const add = (geo, m, px = 0, py = 0, pz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.castShadow = true; o.receiveShadow = true; grp.add(o); return o; };
    add(carGeos.bodyGeo, mat);
    add(carGeos.glassGeo, M.glass);
    add(bevelBoxGeo(0.14, 0.2, W + 0.04, 1, 0.04), M.darkMetal, L / 2 + 0.02, 0.42, 0);   // bumpers
    add(bevelBoxGeo(0.14, 0.2, W + 0.04, 1, 0.04), M.darkMetal, -L / 2 - 0.02, 0.42, 0);
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.04, 0.12, 0.3), M.lamp, L / 2 + 0.04, 0.68, s * 0.62);
      add(new THREE.BoxGeometry(0.04, 0.12, 0.25), M.tail, -L / 2 - 0.04, 0.74, s * 0.66);
    }
    mergeStatic(grp);
    scene.add(grp);
    const cw = alongX ? 2.2 : 1.7, cd = alongX ? 1.7 : 2.2;
    addCollider(x - w / 2, 0, z - d / 2, x + w / 2, 1.05, z + d / 2);
    addCollider(x - cw / 2, 1.05, z - cd / 2, x + cw / 2, 1.65, z + cd / 2);
    const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.25, 14);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const wh = new THREE.Mesh(wheelGeo, M.tire);
      if (alongX) { wh.rotation.x = Math.PI / 2; wh.position.set(x + sx * 1.35, 0.36, z + sz * 0.85); }
      else { wh.rotation.z = Math.PI / 2; wh.position.set(x + sx * 0.85, 0.36, z + sz * 1.35); }
      wh.castShadow = true;
      scene.add(wh);
    }
  }


  // a painted board (or bare paint) mounted on a wall; ry turns it to face outward
  function sign(x, y, z, ry, w, h, draw, board = true) {
    const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
    draw(c.getContext('2d'), c.width, c.height);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const grp = new THREE.Group(); grp.position.set(x, y, z); grp.rotation.y = ry;
    if (board) { const b = new THREE.Mesh(bevelBoxGeo(w + 0.12, h + 0.12, 0.06, 1, 0.02), M.wood); b.castShadow = true; grp.add(b); }
    const faceMat = std({ map: tex, transparent: !board, roughness: 0.8 }); faceMat.userData.noNormal = true;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), faceMat);
    face.position.z = board ? 0.035 : 0.01; grp.add(face);
    scene.add(grp);
  }
  const font = (px, weight = 700) => `${weight} ${px}px Rajdhani, Impact, Arial, sans-serif`;
  const SIGNS = {
    trading: (g, w, h) => {
      g.fillStyle = '#2d4a5a'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#e8d7a8'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#f1e2b6'; g.font = font(64); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TRADING POST', w / 2, h / 2 + 4);
    },
    clinic: (g, w, h) => {
      g.fillStyle = '#efe8da'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#b8262a'; const cx = 62, cy = h / 2; g.fillRect(cx - 12, cy - 38, 24, 76); g.fillRect(cx - 38, cy - 12, 76, 24);
      g.fillStyle = '#3a3a3a'; g.font = font(68); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('CLINIC', 120, h / 2 + 4);
    },
    harbour: (g, w, h) => {
      g.fillStyle = '#1f3442'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d7dde0'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#d7dde0'; g.font = font(58); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('HARBOUR OFFICE', w / 2, h / 2 + 4);
    },
    settlers: (g, w, h) => {
      g.fillStyle = '#6f8f6a'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#efe8da'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#efe8da'; g.beginPath(); g.moveTo(34, h / 2 + 4); g.lineTo(68, h / 2 - 34); g.lineTo(102, h / 2 + 4); g.fill(); g.fillRect(44, h / 2 + 4, 48, 34);
      g.font = font(60); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('SETTLERS', 124, h / 2 + 4);
    },
    workshop: (g, w, h) => {
      g.fillStyle = '#3b3a34'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d9a441'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#d9a441'; g.font = font(66); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('GUNSMITH', w / 2, h / 2 + 4);
    },
    control: (g, w, h) => {
      g.fillStyle = '#d7c24a'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#1c1c1c'; for (let i = -1; i < 12; i++) { g.beginPath(); g.moveTo(i * 60, h); g.lineTo(i * 60 + 30, h); g.lineTo(i * 60 + 60, h - 22); g.lineTo(i * 60 + 30, h - 22); g.fill(); }
      g.font = font(60); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CONTROL ROOM', w / 2, h / 2 - 8);
    },
    dogs: (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.strokeStyle = 'rgba(160,30,20,0.9)'; g.fillStyle = 'rgba(160,30,20,0.9)'; g.lineWidth = 14; g.lineCap = 'round';
      g.beginPath(); g.arc(w / 2, h * 0.36, h * 0.2, 0, TAU); g.stroke();
      g.beginPath(); g.arc(w / 2 - 34, h * 0.34, 14, 0, TAU); g.arc(w / 2 + 34, h * 0.34, 14, 0, TAU); g.fill();
      g.beginPath(); g.moveTo(w / 2 - 70, h * 0.18); g.lineTo(w / 2 - 95, h * 0.02); g.moveTo(w / 2 + 70, h * 0.18); g.lineTo(w / 2 + 95, h * 0.02); g.stroke();
      g.font = font(70, 800); g.textAlign = 'center'; g.fillText('RUST DOGS', w / 2, h * 0.86);
      g.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 160; i++) { g.globalAlpha = rnd() * 0.5; g.fillRect(rnd() * w, rnd() * h, 6, 6); }
    },
  };
  // Asphalt with world-scale UVs (4 m per tile), sharing one material. The edges are ragged and
  // fade into the sand over about a metre (vertex alpha), instead of ending in a ruler-straight line.
  // Coverage is worked out against every road, so junctions stay solid.
  function road(rd, all) {
    const E = 0.9, w = rd.x1 - rd.x0 + E, d = rd.z1 - rd.z0 + E, cx = (rd.x0 + rd.x1) / 2, cz = (rd.z0 + rd.z1) / 2;
    const geo = new THREE.PlaneGeometry(w, d, Math.max(2, Math.ceil(w / 1.3)), Math.max(2, Math.ceil(d / 1.3))); geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position, uv = geo.attributes.uv, col = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + cx, z = p.getZ(i) + cz;
      uv.setXY(i, x / 4, -z / 4);
      let inside = -1e9;
      for (const o of all) inside = Math.max(inside, Math.min(x - o.x0, o.x1 - x, z - o.z0, o.z1 - z));
      const a = smooth((inside + rand(-0.3, 0.3)) / E + 0.5);
      col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = 1; col[i * 4 + 3] = Math.abs(x) > 49.4 || Math.abs(z) > 49.4 ? 1 : a;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    const m = new THREE.Mesh(geo, roadMat); m.position.set(cx, 0.02, cz); m.receiveShadow = true;
    m.renderOrder = -0.5;   // before every other see-through thing (markers, decals, smoke)
    scene.add(m);
  }
  return { M, T, std, addBox, addCollider, building, crate, container, sandbags, barrier, car, sign, SIGNS, road, stairs, ladder, tank, pipeRack, flareStack, well };
}

// ---------------------------------------------------------------- static world (built once)
// Ground, perimeter wall, corner towers and the backdrop beyond the walls.
export function buildStatic(scene) {
  const firstChild = scene.children.length;
  const colliders = [];
  const { M, std, groundTex, duneMat } = levelAssets();
  const K = makeKit(scene, colliders);
  const { addBox } = K;
  // flat inside the compound, gently rolling beyond it
  const groundGeo = new THREE.PlaneGeometry(640, 640, 40, 40);
  {
    const gp = groundGeo.attributes.position;
    // plane is rotated later: its local y becomes world -z, its local z becomes height
    for (let i = 0; i < gp.count; i++) gp.setZ(i, terrainHeight(gp.getX(i), -gp.getY(i)));
    groundGeo.computeVertexNormals();
  }
  const groundMat = std({ map: groundTex }); groundMat.userData.antiTile = true; groundMat.userData.keep = true;
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  // perimeter
  const H = 5, R = 50;
  addBox(0, 0, -R, 2 * R + 1, H, 1, M.concrete, { tex: 3 });
  addBox(0, 0, R, 2 * R + 1, H, 1, M.concrete, { tex: 3 });
  addBox(-R, 0, 0, 1, H, 2 * R - 1, M.concrete, { tex: 3 });
  addBox(R, 0, 0, 1, H, 2 * R - 1, M.concrete, { tex: 3 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addBox(sx * (R - 1.5), 0, sz * (R - 1.5), 3, 7, 3, M.concrete, { tex: 3 });
    addBox(sx * (R - 1.5), 7, sz * (R - 1.5), 3.6, 0.4, 3.6, M.roof);
  }
  // ---------- Backdrop: dunes, distant ruins ----------
  // Backdrop pieces have no collision, so keep them clear of the square compound:
  // the gap between their footprint and the perimeter wall (|x|, |z| = 50) must exceed `gap`.
  const wallGap = (x, z) => Math.hypot(Math.max(Math.abs(x) - 50, 0), Math.max(Math.abs(z) - 50, 0));
  const placeOutside = (a0, rMin, rMax, radius, gap) => {
    for (let k = 0; k < 40; k++) {
      const a = a0 + rand(-0.05, 0.05), r = rand(rMin, rMax);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (wallGap(x, z) > radius + gap) return [x, z];
    }
    return null;
  };
  for (let i = 0; i < 40; i++) {
    const sx = rand(20, 45), sz = rand(15, 35);
    const at = placeOutside((i / 40) * TAU, 85, 190, Math.max(sx, sz), 6);
    if (!at) continue;
    const dune = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 5, 0, TAU, 0, Math.PI / 2), duneMat);
    dune.position.set(at[0], terrainHeight(at[0], at[1]) - 0.5, at[1]);
    dune.scale.set(sx, rand(5, 16), sz);
    dune.rotation.y = rand(0, TAU);
    dune.userData.backdrop = Math.max(sx, sz);
    scene.add(dune);
  }
  for (let i = 0; i < 14; i++) {
    const w = rand(5, 12), h = rand(4, 14), d = rand(5, 12);
    const at = placeOutside(rand(0, TAU), 65, 110, Math.hypot(w, d) / 2, 6);
    if (!at) continue;
    const m = addBox(at[0], terrainHeight(at[0], at[1]) - 0.4, at[1], w, h, d, pick([M.plasterA, M.plasterB, M.concrete]), { collide: false, tex: 3 });
    m.rotation.y = rand(0, TAU);
    m.userData.backdrop = Math.hypot(w, d) / 2;
  }

  mergeSceneRange(scene, firstChild);
  return { colliders };
}

// ---------------------------------------------------------------- one generated map
// Builds a plan from generateMap() into `root` (a group under the scene) and returns the level:
// colliders, navigation, minimap and every gameplay location the raid needs.
export function buildMap(root, plan, staticColliders) {
  const colliders = staticColliders.slice();
  const K = makeKit(root, colliders);
  const { M, addBox } = K;
  for (const rd of plan.roads) K.road(rd, plan.roads);
  for (const b of plan.buildings) K.building(b.cx, b.cz, b.w, b.d, b.h, b.spec, M[b.mat], b.deco);
  for (const c of plan.containers) { K.container(c.x, c.z, c.alongX, M[c.mat]); if (c.stack) K.container(c.x, c.z, c.alongX, M[c.stack], 2.6); }
  for (const c of plan.cars) K.car(c.x, c.z, c.alongX, c.rusty);
  for (const b of plan.barriers) K.barrier(b.x, b.z, b.alongX);
  for (const sb of plan.sandbags) K.sandbags(sb.x, sb.z, sb.alongX, sb.len);
  // (wooden crates are breakable: js/destruct.js builds them after the static world is merged)
  for (const st of plan.stairs || []) K.stairs(st);
  for (const l of plan.ladders || []) K.ladder(l);
  for (const t of plan.tanks || []) K.tank(t);
  for (const p of plan.pipes || []) K.pipeRack(p);
  if (plan.flare) K.flareStack(plan.flare);
  if (plan.well) K.well(plan.well);
  for (const rn of plan.ruins) addBox(rn.x, 0, rn.z, rn.w, rn.h, rn.d, M[rn.mat]);
  for (const mo of plan.monuments) {
    addBox(mo.x, 0, mo.z, 3.2, 0.6, 3.2, M.concrete);
    addBox(mo.x, 0.6, mo.z, 1.6, 3.2, 1.6, M.concrete, { tex: 1.6 });
  }
  // harbour: gantry cranes and the radio mast
  if (plan.cranes && plan.cranes.length) {
    const yel = K.std({ color: 0xc79a1e, roughness: 0.7, metalness: 0.2 }), dark = K.std({ color: 0x2c2d2f, roughness: 0.6, metalness: 0.3 });
    for (const c of plan.cranes) {
      const B = (lx, y, lz, w, h, d, m, o) => c.alongX ? addBox(c.x + lx, y, c.z + lz, w, h, d, m, o) : addBox(c.x + lz, y, c.z + lx, d, h, w, m, o);
      const nc = { collide: false };
      for (const a of [-1, 1]) for (const k of [-1, 1]) B(a * 6, 0, k * 3, 0.7, 13, 0.7, yel);
      for (const k of [-1, 1]) B(0, 13, k * 3, 15, 0.8, 0.8, yel, nc);
      for (const a of [-1, 1]) { B(a * 6, 12.2, 0, 0.6, 0.6, 6, yel, nc); B(a * 6, 5, 0, 0.3, 0.3, 6, yel, nc); }
      B(1.5, 13.8, 0, 2.4, 1.4, 5, dark, nc);            // trolley and cab
      B(1.5, 8.6, 0, 0.12, 5.2, 0.12, dark, nc);          // cable
      B(1.5, 8.2, 0, 2.4, 0.4, 5.6, yel, nc);             // spreader
    }
  }
  let tower = null;
  if (plan.tower) {
    const t = plan.tower, steel = K.std({ color: 0x8d8f8c, roughness: 0.55, metalness: 0.45 }), nc = { collide: false, sharp: true };
    const lamp = new THREE.MeshStandardMaterial({ color: 0x5a0d08, emissive: 0xff2a14, emissiveIntensity: 2.2 });
    addBox(t.x, 0, t.z, 3.2, 0.4, 3.2, M.concrete);                                   // plinth
    addBox(t.x + 0.8, 0.4, t.z - 0.6, 1.0, 1.5, 0.7, M.metal);                        // transmitter cabinet
    for (const a of [-1, 1]) for (const k of [-1, 1]) {                                // legs lean in towards the top
      for (let i = 0; i < 6; i++) { const s0 = 1.3 - i * 0.18; addBox(t.x + a * s0, 0.4 + i * 3, t.z + k * s0, 0.16, 3.05, 0.16, steel, nc); }
    }
    for (let i = 1; i <= 6; i++) { const s0 = 1.3 - i * 0.18 + 0.09, y = 0.4 + i * 3; addBox(t.x, y, t.z - s0, s0 * 2, 0.1, 0.1, steel, nc); addBox(t.x, y, t.z + s0, s0 * 2, 0.1, 0.1, steel, nc); addBox(t.x - s0, y, t.z, 0.1, 0.1, s0 * 2, steel, nc); addBox(t.x + s0, y, t.z, 0.1, 0.1, s0 * 2, steel, nc); }
    addBox(t.x, 18.4, t.z, 0.6, 0.12, 0.6, steel, nc);
    addBox(t.x, 18.5, t.z, 0.08, 5, 0.08, steel, nc);                                 // antenna
    for (const y of [12.4, 18.5, 23.4]) addBox(t.x, y, t.z, 0.26, 0.26, 0.26, lamp, { collide: false, cast: false });
    tower = new V3(t.x, 0, t.z);
  }
  for (const sg of plan.signs) K.sign(sg.x, sg.y, sg.z, sg.ry, sg.kind === 'trading' || sg.kind === 'harbour' || sg.kind === 'control' ? 2.6 : 2.2, 0.6, K.SIGNS[sg.kind]);
  for (const em of plan.emblems) K.sign(em.x, em.y, em.z, em.ry, em.w || 2.6, em.h || 1.5, K.SIGNS.dogs, false);
  // resupply crate by the entry (Survival)
  const resupply = new V3(plan.resupply.x, 0, plan.resupply.z);
  addBox(resupply.x, 0, resupply.z, 1.6, 0.8, 1.0, M.ammo, { tex: 1 });
  addBox(resupply.x, 0.8, resupply.z, 1.7, 0.08, 1.1, M.metal, { collide: false });
  addBox(resupply.x + 1.3, 0, resupply.z, 0.8, 0.6, 0.8, M.ammo, { tex: 1 });

  const fires = buildProps(root, colliders, K.addCollider, M, plan);
  // breakable crates, fuel drums and the storeroom door are separate objects that can be removed
  const dyn = Destruct.build(root, colliders, plan, M);
  const nav = new NavGrid(colliders, 50, 1.0);

  // minimap
  const S = 3;
  const map = document.createElement('canvas');
  map.width = map.height = 100 * S;
  const mg = map.getContext('2d');
  mg.fillStyle = 'rgba(30,34,28,0.92)'; mg.fillRect(0, 0, map.width, map.height);
  mg.fillStyle = 'rgba(70,72,66,0.9)';
  for (const rd of plan.roads) mg.fillRect((rd.x0 + 50) * S, (rd.z0 + 50) * S, (rd.x1 - rd.x0) * S, (rd.z1 - rd.z0) * S);
  for (const c of colliders) {
    if (c.max.y < 0.5) continue;
    const tall = c.max.y > 2.2;
    mg.fillStyle = tall ? 'rgba(200,200,190,0.85)' : 'rgba(150,150,140,0.7)';
    mg.fillRect((c.min.x + 50) * S, (c.min.z + 50) * S, Math.max(1, (c.max.x - c.min.x) * S), Math.max(1, (c.max.z - c.min.z) * S));
  }

  // draw everything static in a few dozen calls instead of hundreds
  for (const o of dyn.meshes) root.remove(o);
  mergeSceneRange(root, 0);
  for (const o of dyn.meshes) root.add(o);

  const spawnPoints = plan.spawnPoints.map(([x, z]) => new V3(x, 0, z)).filter(p => nav.walkableAt(p.x, p.z));
  const ladders = (plan.ladders || []).filter(l => nav.walkableAt(l.x + l.nx * 0.9, l.z + l.nz * 0.9));
  const roofs = plan.buildings.map(b => ({ x0: b.rect.x0, x1: b.rect.x1, z0: b.rect.z0, z1: b.rect.z1, h: b.h }));
  const onRoad = (x, z) => plan.roads.some(rd => x > rd.x0 && x < rd.x1 && z > rd.z0 && z < rd.z1);
  const inside = (p) => roofs.find(r => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1 && p.y < r.h - 0.3) || null;
  return {
    seed: plan.seed, plan, root, colliders, nav, spawnPoints, fires, resupply,
    mapCanvas: map, mapScale: S, materials: M,
    playerStart: new V3(plan.start.x, 0, plan.start.z), startYaw: plan.start.yaw,
    sites: plan.sites, extracts: plan.extracts, crateSpots: plan.crateSpots, cacheSpot: plan.cacheSpot,
    biome: plan.biome || 'town', tower,
    ladders, dyn, roofSpots: plan.roofSpots || [], roofLoot: plan.roofLoot || [], locked: plan.locked, bossSpot: plan.bossSpot,
    flare: plan.flare ? new V3(plan.flare.x, 16.2, plan.flare.z) : null, well: plan.well,
    // is this point under a roof? (reverb, and whether sandstorms reach you)
    indoor: inside,
    // what the ground sounds like at a point; `on` is the collider being stood on, if any
    surfaceAt(p, on) { return p.y > 0.05 && on ? on.surf || 'concrete' : inside(p) ? 'concrete' : onRoad(p.x, p.z) ? 'asphalt' : 'sand'; },
  };
}

// Checks a built map is playable from the entry point; drops loot spots that can't be reached.
export function validateLevel(level) {
  const nav = level.nav, reach = nav.flood(level.playerStart.x, level.playerStart.z);
  const ok = (x, z) => { const k = nav.idx(x, z); return k >= 0 && reach[k]; };
  const okNear = (x, z) => ok(x, z) || [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].some(([dx, dz]) => ok(x + dx, z + dz));
  const problems = [];
  level.extracts = level.extracts.filter(([x, z]) => okNear(x, z));
  if (level.extracts.length < 2) problems.push('fewer than 2 reachable extraction zones');
  if (level.biome === 'harbour' && (!level.tower || ![[2.4, 0], [-2.4, 0], [0, 2.4], [0, -2.4]].some(([dx, dz]) => ok(level.tower.x + dx, level.tower.z + dz)))) problems.push('radio tower missing or unreachable');
  for (const id of level.biome === 'harbour' ? ['sable'] : level.biome === 'refinery' ? ['okoro'] : ['marlow', 'ines', 'vex']) {
    const st = level.sites[id];
    if (!st) { problems.push('missing site ' + id); continue; }
    if (!okNear(st.pos[0], st.pos[1])) problems.push(id + ' unreachable');
    for (const gd of st.guards || []) if (!okNear(gd[0], gd[1])) problems.push(id + ' guard unreachable');
  }
  // optional people: left out of this map if their spot can't be reached
  for (const id of ['tamsin', 'haddad', 'juno']) { const st = level.sites[id]; if (st && !okNear(st.pos[0], st.pos[1])) { level.sites = Object.assign({}, level.sites); delete level.sites[id]; } }
  if (!level.ladders.length && !level.plan.stairs.length) level.roofLoot = [];
  if (level.bossSpot && !okNear(level.bossSpot[0], level.bossSpot[1])) level.bossSpot = null;
  if (level.locked && !okNear(level.locked.x + level.locked.nx * 1.5, level.locked.z + level.locked.nz * 1.5)) problems.push('storeroom door unreachable');
  if (!level.cacheSpot || !okNear(level.cacheSpot[0], level.cacheSpot[1])) problems.push('cache unreachable');
  const before = level.crateSpots.length;
  level.crateSpots = level.crateSpots.filter(c => okNear(c.x, c.z));
  if (level.crateSpots.length < 12) problems.push(`only ${level.crateSpots.length} reachable loot spots (of ${before})`);
  level.spawnPoints = level.spawnPoints.filter(p => ok(p.x, p.z));
  if (level.spawnPoints.length < 8) problems.push('too few raider spawn points');
  level.problems = problems;
  return problems.length === 0;
}

// Frees a map's geometry and its own materials/textures (shared assets are kept).
export function disposeMap(scene, level) {
  if (!level || !level.root) return;
  level.root.traverse(o => {
    if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (m.userData && m.userData.keep) continue;
      if (m.map && !(m.map.userData && m.map.userData.keep)) m.map.dispose();
      m.dispose();
    }
  });
  scene.remove(level.root);
}

// ---------------- Navigation grid + A* ----------------
export class NavGrid {
  constructor(colliders, half, cell) {
    this.half = half; this.cell = cell;
    this.n = Math.round(half * 2 / cell);
    const n = this.n;
    this.blocked = new Uint8Array(n * n);
    const pad = 0.4;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -half + (i + 0.5) * cell, z = -half + (j + 0.5) * cell;
      let b = Math.abs(x) > half - 1.2 || Math.abs(z) > half - 1.2;
      if (!b) for (const c of colliders) {
        if (c.min.y > 1.2 || c.max.y < 0.2) continue;
        if (x > c.min.x - pad && x < c.max.x + pad && z > c.min.z - pad && z < c.max.z + pad) { b = true; break; }
      }
      this.blocked[j * n + i] = b ? 1 : 0;
    }
    const N = n * n;
    this.g = new Float32Array(N);
    this.f = new Float32Array(N);
    this.parent = new Int32Array(N);
    this.stamp = new Uint32Array(N);
    this.closed = new Uint32Array(N);
    this.cur = 1;
    this.heap = new Int32Array(N);
  }
  idx(x, z) {
    const i = Math.floor((x + this.half) / this.cell), j = Math.floor((z + this.half) / this.cell);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return -1;
    return j * this.n + i;
  }
  center(k, out) {
    const i = k % this.n, j = (k / this.n) | 0;
    out.x = -this.half + (i + 0.5) * this.cell; out.z = -this.half + (j + 0.5) * this.cell;
    return out;
  }
  walkableAt(x, z) { const k = this.idx(x, z); return k >= 0 && !this.blocked[k]; }
  // recompute the cells in a rectangle after something there was destroyed or opened
  refresh(colliders, x0, z0, x1, z1) {
    const n = this.n, half = this.half, cell = this.cell, pad = 0.4;
    const i0 = Math.max(0, Math.floor((x0 - 1 + half) / cell)), i1 = Math.min(n - 1, Math.floor((x1 + 1 + half) / cell));
    const j0 = Math.max(0, Math.floor((z0 - 1 + half) / cell)), j1 = Math.min(n - 1, Math.floor((z1 + 1 + half) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = -half + (i + 0.5) * cell, z = -half + (j + 0.5) * cell;
      let b = Math.abs(x) > half - 1.2 || Math.abs(z) > half - 1.2;
      if (!b) for (const c of colliders) {
        if (c.min.y > 1.2 || c.max.y < 0.2) continue;
        if (x > c.min.x - pad && x < c.max.x + pad && z > c.min.z - pad && z < c.max.z + pad) { b = true; break; }
      }
      this.blocked[j * n + i] = b ? 1 : 0;
    }
  }
  // every cell reachable on foot from (x, z): 1 = reachable
  flood(x, z) {
    const n = this.n, out = new Uint8Array(n * n);
    let k = this.idx(x, z);
    if (k < 0) return out;
    if (this.blocked[k]) k = this.nearestFree(k);
    if (k < 0 || this.blocked[k]) return out;
    const q = [k]; out[k] = 1;
    while (q.length) {
      const c = q.pop(), i = c % n, j = (c / n) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const kk = jj * n + ii;
        if (!out[kk] && !this.blocked[kk]) { out[kk] = 1; q.push(kk); }
      }
    }
    return out;
  }
  nearestFree(k) {
    if (k >= 0 && !this.blocked[k]) return k;
    if (k < 0) return -1;
    const n = this.n, i0 = k % n, j0 = (k / n) | 0;
    for (let r = 1; r < 12; r++) {
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.abs(di) !== r && Math.abs(dj) !== r) continue;
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const kk = j * n + i;
        if (!this.blocked[kk]) return kk;
      }
    }
    return -1;
  }
  lineWalkable(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    const steps = Math.ceil(len / (this.cell * 0.5));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      if (!this.walkableAt(ax + dx * t, az + dz * t)) return false;
    }
    return true;
  }
  findPath(from, to, maxIter = 9000) {
    const n = this.n;
    const s = this.nearestFree(this.idx(from.x, from.z));
    const t = this.nearestFree(this.idx(to.x, to.z));
    if (s < 0 || t < 0) return null;
    if (s === t) return [this.center(t, { x: 0, z: 0 })];
    const st = ++this.cur;
    const g = this.g, f = this.f, parent = this.parent, stamp = this.stamp, closed = this.closed, heap = this.heap;
    let hs = 0;
    const ti = t % n, tj = (t / n) | 0;
    const h = (k) => { const di = Math.abs(k % n - ti), dj = Math.abs(((k / n) | 0) - tj); return ((di + dj) + (Math.SQRT2 - 2) * Math.min(di, dj)) * 1.25; };
    const push = (k) => {
      let i = hs++; heap[i] = k;
      while (i > 0) { const p = (i - 1) >> 1; if (f[heap[p]] <= f[heap[i]]) break; const tmp = heap[p]; heap[p] = heap[i]; heap[i] = tmp; i = p; }
    };
    const pop = () => {
      const top = heap[0]; heap[0] = heap[--hs]; let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let m = i;
        if (l < hs && f[heap[l]] < f[heap[m]]) m = l;
        if (r < hs && f[heap[r]] < f[heap[m]]) m = r;
        if (m === i) break;
        const tmp = heap[m]; heap[m] = heap[i]; heap[i] = tmp; i = m;
      }
      return top;
    };
    stamp[s] = st; g[s] = 0; f[s] = h(s); parent[s] = -1; push(s);
    let found = false, iter = 0;
    while (hs > 0 && iter++ < maxIter) {
      const k = pop();
      if (closed[k] === st) continue;
      closed[k] = st;
      if (k === t) { found = true; break; }
      const ki = k % n, kj = (k / n) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = ki + di, j = kj + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const nk = j * n + i;
        if (this.blocked[nk] || closed[nk] === st) continue;
        if (di && dj && (this.blocked[kj * n + i] || this.blocked[j * n + ki])) continue;
        const ng = g[k] + (di && dj ? Math.SQRT2 : 1);
        if (stamp[nk] !== st || ng < g[nk]) {
          stamp[nk] = st; g[nk] = ng; f[nk] = ng + h(nk); parent[nk] = k; push(nk);
        }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let k = t; k !== -1; k = parent[k]) cells.push(k);
    cells.reverse();
    // string pulling
    const pts = cells.map(k => this.center(k, { x: 0, z: 0 }));
    const out = [];
    let a = { x: from.x, z: from.z }, i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !this.lineWalkable(a.x, a.z, pts[j].x, pts[j].z)) j--;
      out.push(pts[j]); a = pts[j]; i = j;
    }
    if (!out.length) out.push(pts[pts.length - 1]);
    return out;
  }
  randomWalkableNear(x, z, r) {
    for (let k = 0; k < 20; k++) {
      const px = x + rand(-r, r), pz = z + rand(-r, r);
      if (this.walkableAt(px, pz)) return new V3(px, 0, pz);
    }
    return new V3(x, 0, z);
  }
}
