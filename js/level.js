'use strict';
// Builds the map: a walled desert compound with buildings, containers, vehicles and cover.

function makeTextures() {
  const sand = canvasTexture(256, (g, s) => noiseFill(g, s, '#c8ad80', [
    { n: 900, colors: ['#b39469', '#d8c096', '#a8895f'], min: 1, max: 4, a: 0.35 },
    { n: 40, colors: ['#9c7f55', '#d9c49c'], min: 10, max: 30, a: 0.12 },
  ]));
  const plaster = canvasTexture(256, (g, s) => {
    noiseFill(g, s, '#d6c4a2', [
      { n: 700, colors: ['#c4ad86', '#e2d3b5', '#bba27a'], min: 1, max: 3, a: 0.4 },
      { n: 30, colors: ['#a88f68', '#c9b38e'], min: 15, max: 45, a: 0.12 },
    ]);
    // cracks
    g.strokeStyle = 'rgba(90,70,50,0.35)'; g.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      let x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 6; j++) { x += rand(-14, 14); y += rand(4, 16); g.lineTo(x, y); }
      g.stroke();
    }
    weatherStreaks(g, s, 'rgba(95,72,48,');
  });
  const concrete = canvasTexture(256, (g, s) => {
    noiseFill(g, s, '#9a9890', [
      { n: 1200, colors: ['#8a877e', '#adaaa2', '#7c7a72'], min: 1, max: 2.5, a: 0.4 },
      { n: 30, colors: ['#6f6c64', '#b5b2aa'], min: 12, max: 40, a: 0.1 },
    ]);
    g.strokeStyle = 'rgba(60,60,55,0.4)'; g.lineWidth = 2;
    g.strokeRect(0, 0, s, s);
    weatherStreaks(g, s, 'rgba(55,52,46,');
  });
  const wood = canvasTexture(128, (g, s) => {
    g.fillStyle = '#8b6a3e'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? '#7d5d34' : '#937245';
      g.fillRect(0, i * s / 4, s, s / 4 - 3);
      g.fillStyle = 'rgba(40,25,10,0.6)';
      g.fillRect(0, (i + 1) * s / 4 - 3, s, 3);
      for (let k = 0; k < 30; k++) {
        g.fillStyle = `rgba(60,40,20,${Math.random() * 0.25})`;
        g.fillRect(Math.random() * s, i * s / 4 + Math.random() * (s / 4 - 3), rand(10, 50), 1);
      }
    }
    g.strokeStyle = 'rgba(40,25,10,0.8)'; g.lineWidth = 6; g.strokeRect(0, 0, s, s);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(s, s); g.stroke();
  });
  const container = canvasTexture(128, (g, s) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 16) {
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 0, 4, s);
      g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x + 8, 0, 3, s);
    }
    for (let i = 0; i < 200; i++) {
      g.fillStyle = `rgba(90,50,20,${Math.random() * 0.25})`;
      g.fillRect(Math.random() * s, Math.random() * s, rand(1, 6), rand(1, 12));
    }
  });
  const sandbag = canvasTexture(128, (g, s) => {
    g.fillStyle = '#a89470'; g.fillRect(0, 0, s, s);
    const rows = 4, h = s / rows;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? s / 4 : 0;
      for (let c = -1; c < 3; c++) {
        const x = off + c * s / 2;
        const gr = g.createLinearGradient(0, r * h, 0, r * h + h);
        gr.addColorStop(0, '#bba67f'); gr.addColorStop(0.6, '#a08b65'); gr.addColorStop(1, '#6e5e42');
        g.fillStyle = gr;
        g.beginPath();
        g.roundRect ? g.roundRect(x + 2, r * h + 2, s / 2 - 4, h - 4, 10) : g.rect(x + 2, r * h + 2, s / 2 - 4, h - 4);
        g.fill();
      }
    }
  });
  const asphalt = canvasTexture(256, (g, s) => noiseFill(g, s, '#5a554d', [
    { n: 1500, colors: ['#4a463f', '#6a655c', '#3e3a34'], min: 0.8, max: 2.5, a: 0.5 },
    { n: 25, colors: ['#8f8064', '#3a362f'], min: 15, max: 50, a: 0.15 },
  ]));
  return { sand, plaster, concrete, wood, container, sandbag, asphalt };
}

// Ground height: flat inside the compound walls, rolling (never below 0) beyond them.
function terrainHeight(x, z) {
  const edge = Math.max(Math.abs(x), Math.abs(z));
  if (edge < 56) return 0;
  const k = smooth((edge - 56) / 40);
  const n = Math.sin(x * 0.045) * Math.cos(z * 0.038) + 0.6 * Math.sin(x * 0.11 - z * 0.07) + 0.35 * Math.cos(-z * 0.13 - x * 0.05);
  return k * (n * 1.6 + 3.2) * 0.5;
}

// faint vertical rain streaks running down from the top of a texture tile.
// They're stains, not relief, so normal maps are generated from a copy taken before they're drawn.
function weatherStreaks(g, s, rgbaPrefix) {
  const before = document.createElement('canvas'); before.width = before.height = s;
  before.getContext('2d').drawImage(g.canvas, 0, 0);
  g.canvas.heightSource = before;
  for (let i = 0; i < 10; i++) {
    const x = Math.random() * s, w = rand(2, 7), len = rand(0.3, 1) * s;
    const gr = g.createLinearGradient(0, 0, 0, len);
    gr.addColorStop(0, rgbaPrefix + rand(0.05, 0.12).toFixed(2) + ')');
    gr.addColorStop(1, rgbaPrefix + '0)');
    g.fillStyle = gr;
    g.fillRect(x, 0, w, len);
  }
}

function buildLevel(scene) {
  const firstChild = scene.children.length;
  const colliders = [];
  const T = makeTextures();
  const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.95, metalness: 0 }, o));
  const M = {
    sand: std({ map: T.sand }),
    plasterA: std({ map: T.plaster, color: 0xfff4e0 }),
    plasterB: std({ map: T.plaster, color: 0xe8d2b0 }),
    plasterC: std({ map: T.plaster, color: 0xd9e0d6 }),
    concrete: std({ map: T.concrete }),
    floor: std({ map: T.concrete, color: 0xb8ab95 }),
    roof: std({ map: T.concrete, color: 0x8f8778 }),
    wood: std({ map: T.wood }),
    contRed: std({ map: T.container, color: 0x9b3b2a, roughness: 0.7, metalness: 0.12 }),
    contBlue: std({ map: T.container, color: 0x2f5878, roughness: 0.7, metalness: 0.12 }),
    contGreen: std({ map: T.container, color: 0x4d6a3a, roughness: 0.7, metalness: 0.12 }),
    contTan: std({ map: T.container, color: 0xa88d5e, roughness: 0.7, metalness: 0.12 }),
    sandbag: std({ map: T.sandbag }),
    asphalt: std({ map: T.asphalt }),
    carBody: std({ color: 0x6d6f6a, roughness: 0.6, metalness: 0.4 }),
    carRust: std({ color: 0x6b4430, roughness: 0.9, metalness: 0.2 }),
    tire: std({ color: 0x1c1c1c }),
    glass: std({ color: 0x1d2328, roughness: 0.2, metalness: 0.6 }),
    metal: std({ color: 0x555a5c, roughness: 0.5, metalness: 0.25 }),
    ammo: std({ color: 0x4b5a32, roughness: 0.7 }),
    trim: std({ map: T.plaster, color: 0xc4b291 }),
    shutters: [0x4f7e8f, 0x6d8a4a, 0x8a4a3a, 0x3f5f7f].map(c => std({ map: T.wood, color: c, roughness: 0.85 })),
    tank: std({ color: 0x3a6e9a, roughness: 0.55 }),
    whiteMetal: std({ color: 0xd8d6cf, roughness: 0.5, metalness: 0.2 }),
    darkMetal: std({ color: 0x2e3133, roughness: 0.6, metalness: 0.3 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff2c8, emissive: 0x6a5a30, roughness: 0.3 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x8a1a12, emissive: 0x2a0503, roughness: 0.4 }),
  };
  // striped cloth for awnings (wind animates it later)
  const clothMats = [['#b8452f', '#e8dcc0'], ['#2f6a8a', '#e8dcc0'], ['#4f7a3a', '#efe2c4'], ['#c9a03a', '#5a4632']].map(cols => {
    const tex = canvasTexture(64, (g, s) => {
      for (let i = 0; i < 8; i++) { g.fillStyle = cols[i % 2]; g.fillRect(i * s / 8, 0, s / 8, s); }
      g.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    });
    const m = std({ map: tex, side: THREE.DoubleSide, roughness: 1 });
    m.userData.cloth = true;
    return m;
  });

  function addBox(x, y, z, w, h, d, mat, opts = {}) {
    // chamfered edges on anything big enough to show them; tiny or flat pieces stay sharp
    const geo = !opts.sharp && Math.min(w, h, d) >= 0.12 ? bevelBoxGeo(w, h, d, opts.tex || 2) : boxGeo(w, h, d, opts.tex || 2);
    mat.userData.grime = true; // darkened near the ground in the shader (Graphics.grime)
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = true;
    scene.add(mesh);
    if (opts.collide !== false) {
      colliders.push({ min: new V3(x - w / 2, y, z - d / 2), max: new V3(x + w / 2, y + h, z + d / 2) });
    }
    return mesh;
  }
  function addCollider(x0, y0, z0, x1, y1, z1) {
    colliders.push({ min: new V3(x0, y0, z0), max: new V3(x1, y1, z1) });
  }

  // Straight wall with openings. axis 'x' => wall runs along x at z = c
  function wall(axis, a0, a1, c, h, t, openings, mat, out = 1, deco = {}) {
    const ops = (openings || []).slice().sort((p, q) => p.at - q.at);
    // a box placed along this wall: `a` along it, `off` across it (towards `out` is outside)
    const along = (a, y, off, la, hy, depth, m, opts) => axis === 'x'
      ? addBox(a, y, c + off, la, hy, depth, m, opts) : addBox(c + off, y, a, depth, hy, la, m, opts);
    for (const o of ops) {
      const nd = { collide: false, sharp: true };
      // frame: lintel, jambs, sill
      if (o.top < h - 0.2) along(o.at, o.top, 0, o.w + 0.36, 0.18, t + 0.12, M.trim, nd);
      for (const s2 of [-1, 1]) along(o.at + s2 * (o.w / 2 + 0.07), o.b, 0, 0.14, o.top - o.b, t + 0.1, M.trim, nd);
      if (o.b > 0) {
        along(o.at, o.b - 0.08, 0, o.w + 0.3, 0.08, t + 0.22, M.trim, nd);
        // wooden shutters swung open against the outside wall
        if (deco.shutters) for (const s2 of [-1, 1]) along(o.at + s2 * (o.w * 0.75 + 0.16), o.b + 0.04, out * (t / 2 + 0.04), o.w / 2, o.top - o.b - 0.08, 0.05, deco.shutters, nd);
      } else if (deco.awnings && Math.random() < deco.awnings) {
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

  // ---------- Ground, roads ----------
  const groundTex = T.sand.clone(); groundTex.needsUpdate = true; groundTex.repeat.set(160, 160);
  // flat inside the compound, gently rolling beyond it
  const groundGeo = new THREE.PlaneGeometry(640, 640, 40, 40);
  {
    const gp = groundGeo.attributes.position;
    // plane is rotated later: its local y becomes world -z, its local z becomes height
    for (let i = 0; i < gp.count; i++) gp.setZ(i, terrainHeight(gp.getX(i), -gp.getY(i)));
    groundGeo.computeVertexNormals();
  }
  const ground = new THREE.Mesh(groundGeo, std({ map: groundTex }));
  ground.material.userData.antiTile = true;
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const roadMat = M.asphalt;
  function road(x, z, w, d) {
    const tex = T.asphalt.clone(); tex.needsUpdate = true; tex.repeat.set(w / 4, d / 4);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), std({ map: tex, polygonOffset: true, polygonOffsetFactor: -1 }));
    m.material.userData.antiTile = true;
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.01, z); m.receiveShadow = true;
    scene.add(m);
  }
  road(0, 0, 7, 98);
  road(0, -6, 98, 6);

  // ---------- Perimeter ----------
  const H = 5, R = 50;
  addBox(0, 0, -R, 2 * R + 1, H, 1, M.concrete, { tex: 3 });
  addBox(0, 0, R, 2 * R + 1, H, 1, M.concrete, { tex: 3 });
  addBox(-R, 0, 0, 1, H, 2 * R - 1, M.concrete, { tex: 3 });
  addBox(R, 0, 0, 1, H, 2 * R - 1, M.concrete, { tex: 3 });
  // guard towers on corners (decor)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addBox(sx * (R - 1.5), 0, sz * (R - 1.5), 3, 7, 3, M.concrete, { tex: 3 });
    addBox(sx * (R - 1.5), 7, sz * (R - 1.5), 3.6, 0.4, 3.6, M.roof);
  }

  // ---------- Buildings ----------
  building(-30, -28, 14, 12, 4.2, { s: [DOOR(-2), WIN(4)], e: [DOOR(2)], n: [WIN(-3), WIN(3)], w: [WIN(0)] }, M.plasterA);
  building(28, -30, 12, 14, 4.2, { w: [DOOR(-3), WIN(3)], s: [DOOR(2)], e: [WIN(0)], n: [WIN(0)] }, M.plasterB);
  building(-30, 22, 12, 10, 3.6, { n: [DOOR(2), WIN(-3)], e: [DOOR(0)], s: [WIN(-2), WIN(3)] }, M.plasterC);
  building(30, 22, 14, 10, 3.6, { n: [DOOR(-2), WIN(3)], w: [DOOR(1)], s: [WIN(0)], e: [WIN(0)] }, M.plasterA);
  // warehouse
  building(0, -40, 20, 9, 5, { s: [DOOR(-5, 3.2), DOOR(5, 3.2), WIN(0, 2)], e: [DOOR(0)], w: [DOOR(0)] }, M.plasterB, { awnings: 0, shutters: null });
  // small guardhouse near player start
  building(-14, 38, 5, 5, 3, { e: [DOOR(0)], n: [WIN(0)], s: [WIN(0)] }, M.plasterC);

  // ---------- Signs and graffiti ----------
  // a painted board (or bare paint) mounted on a wall; ry turns it to face outward
  function sign(x, y, z, ry, w, h, draw, board = true) {
    const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
    draw(c.getContext('2d'), c.width, c.height);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const grp = new THREE.Group(); grp.position.set(x, y, z); grp.rotation.y = ry;
    if (board) { const b = new THREE.Mesh(bevelBoxGeo(w + 0.12, h + 0.12, 0.06, 1, 0.02), M.wood); b.castShadow = true; grp.add(b); }
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), std({ map: tex, transparent: !board, roughness: 0.8 }));
    face.position.z = board ? 0.035 : 0.01; grp.add(face);
    scene.add(grp);
  }
  const font = (px, weight = 700) => `${weight} ${px}px Rajdhani, Impact, Arial, sans-serif`;
  // Marlow's trading post: above the east door of the south-west building
  sign(-23.75, 3.0, 22, Math.PI / 2, 2.6, 0.6, (g, w, h) => {
    g.fillStyle = '#2d4a5a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e8d7a8'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#f1e2b6'; g.font = font(64); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TRADING POST', w / 2, h / 2 + 4);
  });
  // Ines's clinic: above the west door of the south-east building
  sign(22.75, 3.0, 23, -Math.PI / 2, 2.2, 0.6, (g, w, h) => {
    g.fillStyle = '#efe8da'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#b8262a'; const cx = 62, cy = h / 2; g.fillRect(cx - 12, cy - 38, 24, 76); g.fillRect(cx - 38, cy - 12, 76, 24);
    g.fillStyle = '#3a3a3a'; g.font = font(68); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('CLINIC', 120, h / 2 + 4);
  });
  // Rust Dogs graffiti sprayed on the warehouse's south wall
  sign(-8.4, 1.9, -35.31, 0, 2.6, 1.5, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(160,30,20,0.9)'; g.fillStyle = 'rgba(160,30,20,0.9)'; g.lineWidth = 14; g.lineCap = 'round';
    g.beginPath(); g.arc(w / 2, h * 0.36, h * 0.2, 0, TAU); g.stroke();
    g.beginPath(); g.arc(w / 2 - 34, h * 0.34, 14, 0, TAU); g.arc(w / 2 + 34, h * 0.34, 14, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(w / 2 - 70, h * 0.18); g.lineTo(w / 2 - 95, h * 0.02); g.moveTo(w / 2 + 70, h * 0.18); g.lineTo(w / 2 + 95, h * 0.02); g.stroke();
    g.font = font(70, 800); g.textAlign = 'center'; g.fillText('RUST DOGS', w / 2, h * 0.86);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 160; i++) { g.globalAlpha = Math.random() * 0.5; g.fillRect(Math.random() * w, Math.random() * h, 6, 6); }
  }, false);

  // Interior cover
  crate(-34, -31); crate(-34, -29.8); crate(-34, -30.4, 1.2, 1.2);
  crate(-25, -24); addBox(-28, 0, -26, 2.4, 0.9, 1.2, M.wood, { tex: 1.2 });
  crate(31, -34); crate(24, -26); crate(24, -27.2);
  crate(-33, 20); addBox(-27, 0, 24, 2.4, 0.9, 1.2, M.wood, { tex: 1.2 });
  crate(34, 24); crate(27, 20); crate(27, 21.2);
  crate(-6, -42); crate(-4.8, -42); crate(-5.4, -42, 1.2, 1.2); crate(6, -38.5); crate(7.2, -38.5);
  addBox(0, 0, -42.5, 4, 1.4, 1.6, M.contTan, { tex: 1.4 });

  // ---------- Central plaza ----------
  addBox(0, 0, -6, 3.2, 0.6, 3.2, M.concrete); // plinth
  addBox(0, 0.6, -6, 1.6, 3.2, 1.6, M.concrete, { tex: 1.6 }); // monument
  sandbags(-5, -1, true); sandbags(5, -1, true);
  sandbags(-5, -11, true); sandbags(5, -11, true);
  sandbags(-8, -6, false); sandbags(8, -6, false);

  // ---------- Containers ----------
  container(-14, -14, true, M.contRed);
  container(15, -10, false, M.contBlue);
  container(15, -10, false, M.contGreen, 2.6);
  container(-15, 8, false, M.contGreen);
  container(13, 10, true, M.contTan);
  container(-43, 2, false, M.contBlue);
  container(43, -4, false, M.contRed);
  container(-38, -8, true, M.contTan);
  container(22, 40, true, M.contRed);
  container(-36, 40, true, M.contBlue);

  // ---------- Vehicles ----------
  car(-3.5, 14, false, false);
  car(4.5, -20, false, true);
  car(-20, -6, true, true);
  car(24, 5, true, false);
  car(-22, -42, true, false);
  car(40, 34, false, true);

  // ---------- Barriers, sandbags, crates ----------
  barrier(-6, 22, true); barrier(6, 22, true);
  barrier(-2, 30, true); barrier(10, 30, true);
  barrier(-20, 30, false); barrier(20, 30, false);
  barrier(-22, 10, true); barrier(22, -16, true);
  sandbags(-3, 34, true); sandbags(4, 34, true);
  sandbags(-30, 0, true, 4); sandbags(30, 0, true, 4);
  sandbags(-42, -24, false); sandbags(42, 22, false);
  sandbags(0, -26, true, 4);
  [[8, -22], [9.2, -22], [-9, -26], [-38, 14], [38, 10], [-20, 44], [20, 45], [-44, 44], [44, -44],
   [-44, -44], [44, 14], [-25, 9], [25, -3], [-12, -30], [13, -32], [35, -14], [-35, -16]].forEach(([x, z]) => crate(x, z));
  crate(9.2, -22, 1.2, 1.2); crate(-38, 14, 1.2, 1.2);
  // low ruined walls
  addBox(-21, 0, -16, 8, 1.8, 0.4, M.plasterB, { tex: 2 });
  addBox(21, 0, 15, 0.4, 1.8, 7, M.plasterA, { tex: 2 });
  addBox(-10, 0, 26, 0.4, 2.2, 6, M.plasterC, { tex: 2 });
  addBox(36, 0, -45, 6, 2.2, 0.4, M.plasterA, { tex: 2 });

  // ---------- Resupply station (start area) ----------
  const resupply = new V3(4, 0, 44);
  addBox(resupply.x, 0, resupply.z, 1.6, 0.8, 1.0, M.ammo, { tex: 1 });
  addBox(resupply.x, 0.8, resupply.z, 1.7, 0.08, 1.1, M.metal, { collide: false });
  addBox(resupply.x + 1.3, 0, resupply.z, 0.8, 0.6, 0.8, M.ammo, { tex: 1 });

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
  const duneMat = std({ map: groundTex, color: 0xe8d3ad });
  duneMat.userData.antiTile = true;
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

  buildProps(scene, colliders, addCollider, M);

  // ---------- Navigation grid ----------
  const nav = new NavGrid(colliders, 50, 1.0);

  // ---------- Minimap image ----------
  const S = 3;
  const map = document.createElement('canvas');
  map.width = map.height = 100 * S;
  const mg = map.getContext('2d');
  mg.fillStyle = 'rgba(30,34,28,0.92)'; mg.fillRect(0, 0, map.width, map.height);
  mg.fillStyle = 'rgba(70,72,66,0.9)';
  mg.fillRect((50 - 3.5) * S, 0, 7 * S, map.height);
  mg.fillRect(0, (50 - 9) * S, map.width, 6 * S);
  for (const c of colliders) {
    if (c.max.y < 0.5) continue;
    const tall = c.max.y > 2.2;
    mg.fillStyle = tall ? 'rgba(200,200,190,0.85)' : 'rgba(150,150,140,0.7)';
    mg.fillRect((c.min.x + 50) * S, (c.min.z + 50) * S, Math.max(1, (c.max.x - c.min.x) * S), Math.max(1, (c.max.z - c.min.z) * S));
  }

  const spawnPoints = [
    [-44, -44], [-30, -46], [0, -40], [-6, -46], [8, -46], [30, -46], [44, -40], [44, -24],
    [-30, -28], [28, -30], [-45, -16], [45, -14], [-45, 8], [45, 4], [-30, 22], [30, 22],
    [-45, 26], [46, 28], [-28, 46], [34, 46], [0, -20], [-20, -24], [22, -22],
  ].map(([x, z]) => new V3(x, 0, z)).filter(p => nav.walkableAt(p.x, p.z));

  // draw everything static in a few dozen calls instead of hundreds
  mergeSceneRange(scene, firstChild);

  return { colliders, nav, spawnPoints, mapCanvas: map, mapScale: S, playerStart: new V3(0, 0, 42), resupply, materials: M };
}

// ---------------- Navigation grid + A* ----------------
class NavGrid {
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
