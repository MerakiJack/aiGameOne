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
        const heightImg = img.heightSource || img;
        m.map.anisotropy = maxAniso; m.map.needsUpdate = true;
        let n = made.get(m.map);
        if (!n) {
          n = new THREE.CanvasTexture(this.normalCanvas(heightImg, strengthFor(m)));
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
    const nRocks = lite ? 110 : 180, nRubble = lite ? 90 : 160;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, nRocks);
    const rubble = new THREE.InstancedMesh(brickGeo, rubbleMat, nRubble);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new V3(), s = new V3();
    const onRoad = (x, z) => (Math.abs(x) < 4 && Math.abs(z) < 49) || (Math.abs(z + 6) < 3.5 && Math.abs(x) < 49);
    let i = 0;
    for (let tries = 0; i < nRocks && tries < nRocks * 20; tries++) {
      // mostly outside the walls, some inside
      const inside = i < nRocks * 0.6;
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
    for (const im of [rocks, rubble]) { im.receiveShadow = true; im.castShadow = false; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); game.scene.add(im); }
  },

  // ---------------------------------------------------------------- anti-tiling
  // Ground, roads and dunes sample their texture a second time at a different scale and
  // multiply in a slow, large-scale variation, so the repeat pattern stops being obvious.
  antiTile(scene) {
    const macro = canvasTexture(256, (g, s) => {
      g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 70; i++) {
        const x = Math.random() * s, y = Math.random() * s, r = rand(18, 60), v = randi(60, 200);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(${v},${v},${v},0.45)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr;
        for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) { g.save(); g.translate(ox, oy); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.restore(); }
      }
    }, false);
    const done = new Set();
    scene.traverse(o => {
      const m = o.material;
      if (!o.isMesh || !m || !m.userData || !m.userData.antiTile || done.has(m)) return;
      done.add(m);
      m.onBeforeCompile = (sh) => {
        sh.uniforms.macroMap = { value: macro };
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform sampler2D macroMap;')
          .replace('#include <map_fragment>', `
            #ifdef USE_MAP
              vec4 texA = texture2D(map, vMapUv);
              vec4 texB = texture2D(map, vMapUv * 0.27 + vec2(0.37, 0.61));
              float macro = texture2D(macroMap, vMapUv * 0.021).r;
              vec4 sampledDiffuseColor = mix(texA, texB, 0.45);
              sampledDiffuseColor.rgb *= mix(0.78, 1.15, macro);
              diffuseColor *= sampledDiffuseColor;
            #endif`);
      };
      m.customProgramCacheKey = () => 'antitile';
      m.needsUpdate = true;
    });
  },

  // ---------------------------------------------------------------- grime
  // Walls, crates, sandbags and the like darken and warm toward the ground. Done per pixel from
  // world height, so it needs no extra geometry. Horizontal tops (floors, roofs) are left alone.
  grime(scene) {
    const done = new Set();
    scene.traverse(o => {
      const m = o.material;
      if (!o.isMesh || !m || !m.userData || !m.userData.grime || done.has(m)) return;
      done.add(m);
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vGrimeY;\nvarying float vGrimeUp;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vGrimeY = (modelMatrix * vec4(transformed, 1.0)).y;
            vGrimeUp = abs(normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz).y);`);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vGrimeY;\nvarying float vGrimeUp;')
          .replace('#include <map_fragment>', `#include <map_fragment>
            diffuseColor.rgb *= mix(vec3(0.6, 0.55, 0.48), vec3(1.0), max(smoothstep(0.0, 1.6, vGrimeY), vGrimeUp));`);
      };
      m.customProgramCacheKey = () => 'grime';
      m.needsUpdate = true;
    });
  },

  // ---------------------------------------------------------------- dust motes
  // A few slow, sunlit specks drifting around the player (reuses the particle system).
  motes(game, dt) {
    this.moteT = (this.moteT || 0) - dt;
    if (this.moteT > 0) return;
    this.moteT = this.lite ? 0.22 : 0.12;
    const c = game.camera.position;
    const fx = -Math.sin(game.player.yaw), fz = -Math.cos(game.player.yaw);
    const d = rand(1.5, 12), side = rand(-7, 7);
    const x = c.x + fx * d + fz * side, z = c.z + fz * d - fx * side;
    const k = rand(0.85, 1);
    game.effects.dust.emit(x, rand(0.4, 3.2), z, rand(0.15, 0.4), rand(-0.02, 0.06), rand(-0.05, 0.15),
      rand(5, 8), rand(0.025, 0.045), 0, 1.0 * k, 0.93 * k, 0.78 * k, rand(0.25, 0.45), -0.005, 0.1);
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
    this.antiTile(game.scene);
    this.grime(game.scene);
    this.scatter(game, this.lite);

    const sun = game.sun;
    this.sunOffset = sun.position.clone().normalize().multiplyScalar(110);
    this.followExtent = 0;
    this.basePR = Math.min(devicePixelRatio, 1.5);
    this.scale = 1; this.ema = 16.7; this.evalT = 0; this.goodT = 0; this.trial = null; this.failed = 0; this.stuckAt = 0;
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

    if (playing && dt > 0 && game.state === 'playing') this.motes(game, dt);

    // dynamic resolution: drop pixel density when frames are slow, restore when there's headroom.
    // Every drop is a trial: if frames don't actually get faster (for example the browser is capped
    // at 30 fps by Low Power Mode, so frame time stays 33 ms whatever we render), it's undone, and
    // after two failed trials we stop lowering resolution unless things get much worse.
    if (dt <= 0 || dt > 0.25) return;
    this.ema += (dt * 1000 - this.ema) * 0.05;
    this.evalT += dt;
    if (this.evalT < 1.5) return;
    this.evalT = 0;
    const setScale = (v) => {
      this.scale = v;
      game.renderer.setPixelRatio(this.basePR * v);
      game.renderer.setSize(innerWidth, innerHeight);
    };
    if (this.trial) {
      this.trial.t += 1.5;
      if (this.trial.t < 3) return;
      if (this.ema < this.trial.before * 0.9) { this.trial = null; this.failed = 0; return; } // it helped: keep it
      setScale(this.trial.from);                                                             // it didn't: undo
      this.failed++; this.stuckAt = this.trial.before; this.trial = null; this.goodT = 0;
      return;
    }
    const slow = this.ema > 22 && (this.failed < 2 || this.ema > this.stuckAt * 1.35);
    if (slow && this.scale > 0.6) {
      if (this.failed >= 2) this.failed = 0; // got much worse than the cap we found: worth trying again
      this.trial = { from: this.scale, before: this.ema, t: 0 };
      setScale(Math.max(0.6, this.scale - 0.15));
      this.goodT = 0;
    } else if (this.ema < 17.5 || (this.failed >= 2 && this.ema < this.stuckAt * 1.1)) {
      // headroom, or we're at a frame-rate cap where resolution makes no difference: sharpen back up
      this.goodT += 1.5;
      if (this.goodT >= 6 && this.scale < 1) { setScale(Math.min(1, this.scale + 0.1)); this.goodT = 0; }
    } else this.goodT = 0;
  },
};
