'use strict';
// Visual upgrades that cost little per frame:
//  - normal maps generated from the procedural textures (surface relief under the sun)
//  - image-based lighting from the sky (soft ambient light + reflections)
//  - baked contact shadows on the ground around walls, containers and cars
//  - sun shadows that follow the player (sharper for the same shadow-map size)
//  - instanced rocks and rubble
//  - automatic resolution scaling when the frame rate drops

const Graphics = {
  // ---------------------------------------------------------------- normal maps
  _normalCanvases: new Map(),
  normalCanvas(img, strength) {
    const key = img;
    if (this._normalCanvases.has(key)) return this._normalCanvases.get(key);
    const w = img.width, h = img.height;
    const src = img.getContext('2d').getImageData(0, 0, w, h).data;
    // height = luminance, lightly blurred so the noise reads as bumps rather than grain
    const lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) lum[i] = (src[i * 4] * 0.3 + src[i * 4 + 1] * 0.59 + src[i * 4 + 2] * 0.11) / 255;
    let ht = lum;
    for (let pass = 0; pass < 3; pass++) {
      const a = ht, b = new Float32Array(w * h);
      const at = (x, y) => a[((y + h) % h) * w + ((x + w) % w)];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        b[y * w + x] = (at(x, y) * 4 + at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) / 8;
      }
      ht = b;
    }
    const H = (x, y) => ht[((y + h) % h) * w + ((x + w) % w)];
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), out = g.createImageData(w, h), o = out.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
      const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
      let nx = -dx * strength, ny = dy * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const i = (y * w + x) * 4;
      o[i] = (nx * 0.5 + 0.5) * 255; o[i + 1] = (ny * 0.5 + 0.5) * 255; o[i + 2] = (nz * 0.5 + 0.5) * 255; o[i + 3] = 255;
    }
    g.putImageData(out, 0, 0);
    this._normalCanvases.set(key, c);
    return c;
  },

  addNormalMaps(scene, maxAniso) {
    const made = new Map();
    const strengthFor = (m) => m.metalness > 0.1 ? 2 : m.roughness < 0.8 ? 2.5 : 4;
    scene.traverse(o => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m || !m.isMeshStandardMaterial || !m.map || m.normalMap) continue;
        const img = m.map.image;
        if (!img || !img.getContext) continue;
        m.map.anisotropy = maxAniso; m.map.needsUpdate = true;
        let n = made.get(m.map);
        if (!n) {
          n = new THREE.CanvasTexture(this.normalCanvas(img, strengthFor(m)));
          n.wrapS = n.wrapT = THREE.RepeatWrapping;
          n.repeat.copy(m.map.repeat); n.offset.copy(m.map.offset);
          n.anisotropy = maxAniso;
          made.set(m.map, n);
        }
        m.normalMap = n;
        m.normalScale.set(0.9, 0.9);
        m.needsUpdate = true;
      }
    });
  },

  // ---------------------------------------------------------------- sky lighting
  environment(game) {
    const pmrem = new THREE.PMREMGenerator(game.renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), game.sky.material));
    const ground = new THREE.Mesh(new THREE.CircleGeometry(39, 32), new THREE.MeshBasicMaterial({ color: 0xb08e62 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -3;
    envScene.add(ground);
    const env = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
    return env;
  },

  // ---------------------------------------------------------------- contact shadows
  contactShadows(game) {
    const half = 54, size = 1024, S = size / (half * 2);
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d');
    const off = size * 4; // draw shapes off-canvas so only their blurred shadow lands on it
    for (const col of game.level.colliders) {
      if (col.min.y > 0.3) continue;
      const hgt = col.max.y - col.min.y;
      if (hgt < 0.4) continue;
      const x0 = (col.min.x + half) * S, y0 = (col.min.z + half) * S;
      const w = (col.max.x - col.min.x) * S, d = (col.max.z - col.min.z) * S;
      const k = Math.min(1, hgt / 2.5);
      g.shadowColor = `rgba(20,12,4,${(0.55 + 0.4 * k).toFixed(2)})`;
      g.shadowBlur = (8 + 16 * k) * S / 10;
      g.shadowOffsetX = off;
      g.fillStyle = '#000';
      g.fillRect(x0 - off - 0.2 * S, y0 - 0.2 * S, w + 0.4 * S, d + 0.4 * S);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, opacity: 0.85,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    mesh.rotation.x = -Math.PI / 2; mesh.position.y = 0.04;
    mesh.renderOrder = 1;
    game.scene.add(mesh);
  },

  // ---------------------------------------------------------------- scattered detail
  scatter(game, lite) {
    const nav = game.level.nav, M = game.level.materials;
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xd2bf9c, roughness: 0.95, map: M.sand.map, normalMap: M.sand.normalMap });
    const rubbleMat = new THREE.MeshStandardMaterial({ color: 0xc9b896, roughness: 0.95, map: M.plasterB.map, normalMap: M.plasterB.normalMap });
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const brickGeo = new THREE.BoxGeometry(1, 0.5, 0.7);
    const nRocks = lite ? 160 : 320, nRubble = lite ? 90 : 180;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, nRocks);
    const rubble = new THREE.InstancedMesh(brickGeo, rubbleMat, nRubble);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new V3(), s = new V3();
    const onRoad = (x, z) => (Math.abs(x) < 4 && Math.abs(z) < 49) || (Math.abs(z + 6) < 3.5 && Math.abs(x) < 49);
    let i = 0;
    for (let tries = 0; i < nRocks && tries < nRocks * 20; tries++) {
      // mostly outside the walls, some inside
      const inside = i < nRocks * 0.35;
      const x = inside ? rand(-48, 48) : rand(-140, 140), z = inside ? rand(-48, 48) : rand(-140, 140);
      if (inside ? (!nav.walkableAt(x, z) || onRoad(x, z)) : (Math.abs(x) < 52 && Math.abs(z) < 52)) continue;
      const sc = inside ? rand(0.05, 0.16) : rand(0.15, 0.9);
      p.set(x, sc * 0.25, z); e.set(rand(0, TAU), rand(0, TAU), rand(0, TAU)); q.setFromEuler(e); s.set(sc * rand(0.8, 1.5), sc * rand(0.5, 0.9), sc * rand(0.8, 1.5));
      rocks.setMatrixAt(i++, m4.compose(p, q, s));
    }
    rocks.count = i;
    // rubble collects along wall bases inside the compound
    i = 0;
    const walls = game.level.colliders.filter(c => c.min.y < 0.3 && c.max.y > 2);
    for (let tries = 0; i < nRubble && tries < nRubble * 20; tries++) {
      const w = pick(walls);
      const side = randi(0, 3);
      let x = rand(w.min.x, w.max.x), z = rand(w.min.z, w.max.z);
      const gap = rand(0.15, 0.6);
      if (side === 0) x = w.min.x - gap; else if (side === 1) x = w.max.x + gap; else if (side === 2) z = w.min.z - gap; else z = w.max.z + gap;
      if (Math.abs(x) > 49.4 || Math.abs(z) > 49.4 || onRoad(x, z)) continue;
      const sc = rand(0.12, 0.3);
      p.set(x, sc * 0.2, z); e.set(rand(-0.4, 0.4), rand(0, TAU), rand(-0.4, 0.4)); q.setFromEuler(e); s.set(sc, sc, sc);
      rubble.setMatrixAt(i++, m4.compose(p, q, s));
    }
    rubble.count = i;
    for (const im of [rocks, rubble]) { im.receiveShadow = true; im.castShadow = !lite; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); game.scene.add(im); }
  },

  // ---------------------------------------------------------------- setup + per frame
  setup(game) {
    const r = game.renderer;
    this.lite = IS_TOUCH;
    const aniso = Math.min(r.capabilities.getMaxAnisotropy(), this.lite ? 4 : 8);
    this.addNormalMaps(game.scene, aniso);
    this.addNormalMaps(game.arsenal.scene, aniso);
    const env = this.environment(game);
    game.scene.environment = env;
    game.arsenal.scene.environment = env;
    // the sky now provides ambient light, so the flat hemisphere fill can come down
    game.hemi.intensity = 0.5;
    game.hemi.color.set(0xe8dccb);
    game.scene.traverse(o => { if (o.isMesh && o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = 0.5; });
    this.contactShadows(game);
    this.scatter(game, this.lite);

    const sun = game.sun;
    this.sunOffset = sun.position.clone().normalize().multiplyScalar(110);
    this.followExtent = 0;
    this.basePR = Math.min(devicePixelRatio, 1.5);
    this.scale = 1; this.ema = 16.7; this.evalT = 0; this.goodT = 0;
  },

  update(game, dt) {
    // shadows: tight box around the player while playing, the whole compound in menus
    const sun = game.sun, sc = sun.shadow.camera;
    const playing = game.state !== 'menu' && game.state !== 'hub';
    const ext = playing ? 42 : 76;
    if (ext !== this.followExtent) {
      this.followExtent = ext;
      sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.updateProjectionMatrix();
    }
    const tx = playing ? game.player.pos.x : 0, tz = playing ? game.player.pos.z : 0;
    const snap = (2 * ext) / sun.shadow.mapSize.x * 4;
    const cx = Math.round(tx / snap) * snap, cz = Math.round(tz / snap) * snap;
    sun.target.position.set(cx, 0, cz);
    sun.position.set(cx + this.sunOffset.x, this.sunOffset.y, cz + this.sunOffset.z);

    // dynamic resolution: drop pixel density when frames are slow, restore when there's headroom
    if (dt <= 0 || dt > 0.25) return;
    this.ema += (dt * 1000 - this.ema) * 0.05;
    this.evalT += dt;
    if (this.evalT < 1.5) return;
    this.evalT = 0;
    let next = this.scale;
    if (this.ema > 22 && this.scale > 0.6) { next = Math.max(0.6, this.scale - 0.15); this.goodT = 0; }
    else if (this.ema < 17.5) { this.goodT += 1.5; if (this.goodT >= 6 && this.scale < 1) { next = Math.min(1, this.scale + 0.1); this.goodT = 0; } }
    else this.goodT = 0;
    if (next !== this.scale) {
      this.scale = next;
      game.renderer.setPixelRatio(this.basePR * next);
      game.renderer.setSize(innerWidth, innerHeight);
    }
  },
};
