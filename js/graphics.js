import './effects.js';   // load order: see main.js
import { TAU, V3, canvasTexture, pick, rand, randi, rnd } from './util.js';
import { terrainHeight } from './level.js';
import { Post } from './post.js';
import { IS_TOUCH } from './touch.js';
// Visual upgrades that cost little per frame:
//  - normal maps generated from the procedural textures (surface relief under the sun)
//  - image-based lighting from the sky (soft ambient light + reflections)
//  - baked contact shadows on the ground around walls, containers and cars
//  - sun shadows that follow the player (sharper for the same shadow-map size)
//  - instanced rocks and rubble
//  - automatic resolution scaling when the frame rate drops

export const Graphics = {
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
    // one normal map per source texture, shared across every map the game builds
    const made = this._normalTex || (this._normalTex = new Map());
    const strengthFor = (m) => m.metalness > 0.1 ? 2 : m.roughness < 0.8 ? 2.5 : 4;
    scene.traverse(o => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m || !m.isMeshStandardMaterial || !m.map || m.normalMap || m.userData.noNormal) continue;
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
          n.userData.keep = true;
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
    // the sun disc is left almost out of the sky lighting: the sun light already provides it
    const disc = game.sky.material.uniforms.disc;
    disc.value = 0.04;
    const env = pmrem.fromScene(envScene, 0.04).texture;
    disc.value = 1;
    pmrem.dispose();
    return env;
  },

  // ---------------------------------------------------------------- time of day
  // Each raid picks one of these. Sun direction/colour, sky gradient, haze and cloud cover change,
  // and the sky lighting (environment map) is rebuilt to match.
  TIMES: {
    morning: { label: 'MORNING', sun: [0.75, 0.3, -0.45], sunColor: 0xffd3a0, sunI: 2.5, top: 0x4f83c4, mid: 0xb5cbe0, bot: 0xe8d8c0, fog: 0xdfd3c0, fogD: 0.0062, hemiSky: 0xd8e2ee, hemiGround: 0x8a7656, hemiI: 0.4, cloud: 0.3, tint: [0.96, 0.99, 1.05], sat: 1.04 },
    midday: { label: 'MIDDAY', sun: [0.55, 0.62, -0.56], sunColor: 0xfff0d8, sunI: 3.0, top: 0x3a70b8, mid: 0x95b6d8, bot: 0xd9cbb0, fog: 0xd4c8b0, fogD: 0.0052, hemiSky: 0xdfe6ee, hemiGround: 0x8a7656, hemiI: 0.4, cloud: 0.22, tint: [0.95, 0.99, 1.06], sat: 1.05 },
    golden: { label: 'GOLDEN HOUR', sun: [-0.8, 0.17, 0.55], sunColor: 0xffa055, sunI: 2.7, top: 0x3d5f98, mid: 0xd9a888, bot: 0xf0bc86, fog: 0xe2b68a, fogD: 0.0062, hemiSky: 0xe8c8a8, hemiGround: 0x7a5a40, hemiI: 0.38, cloud: 0.35, tint: [0.95, 0.98, 1.06], sat: 1.06 },
    night: { label: 'NIGHT', night: true, sun: [0.35, 0.7, 0.3], sunColor: 0x9db4e0, sunI: 0.5, top: 0x03050b, mid: 0x08101e, bot: 0x111a28, fog: 0x0a0e16, fogD: 0.013, hemiSky: 0x3a4a66, hemiGround: 0x15130f, hemiI: 0.42, cloud: 0.2, tint: [0.82, 0.92, 1.15], sat: 0.85 },
    overcast: { label: 'DUSTY OVERCAST', sun: [0.3, 0.6, 0.4], sunColor: 0xefe6d6, sunI: 1.2, top: 0x8f9aa3, mid: 0xbdbab2, bot: 0xcfc3aa, fog: 0xc8bca6, fogD: 0.0105, hemiSky: 0xd8d2c6, hemiGround: 0x8a7a62, hemiI: 0.8, cloud: 0.95, tint: [0.97, 0.99, 1.03], sat: 0.9 },
  },

  setTimeOfDay(game, name) {
    const T = this.TIMES[name] || this.TIMES.midday;
    if (this.timeName === name && this.timeSet) return T;
    this.timeSet = true;
    this.timeName = name;
    const dir = new V3(...T.sun).normalize();
    this.sunOffset = dir.clone().multiplyScalar(110);
    game.sun.color.set(T.sunColor); game.sun.intensity = T.sunI;
    game.hemi.color.set(T.hemiSky); game.hemi.groundColor.set(T.hemiGround); game.hemi.intensity = T.hemiI;
    const u = game.sky.material.uniforms;
    u.top.value.set(T.top); u.mid.value.set(T.mid); u.bot.value.set(T.bot); u.sunDir.value.copy(dir); u.cloudCover.value = T.cloud;
    // sun (or moon) colour in the sky, and the lit and shaded sides of the clouds
    const k = T.night ? 0.12 : T.sunI / 2.6;
    u.sunColor.value.set(T.sunColor).multiplyScalar(k);
    u.night.value = T.night ? 1 : 0;
    u.cloudLit.value.set(T.sunColor).lerp(new THREE.Color(1, 1, 1), 0.45).multiplyScalar(T.night ? 0.1 : 0.55 + 0.4 * k);
    u.cloudDark.value.set(T.mid).lerp(new THREE.Color(0.55, 0.57, 0.62), 0.5).multiplyScalar(T.night ? 0.5 : 0.8);
    // dust and smoke take the colour of the light they hang in
    game.effects.dust.uniforms.uLight.value.set(T.sunColor).multiplyScalar(T.sunI / 3 * 0.8).add(new THREE.Color(T.hemiSky).multiplyScalar(T.hemiI * 0.5));
    if (Post.on) { Post.mOut.uniforms.tint.value.setRGB(...T.tint); Post.mOut.uniforms.sat.value = T.sat; }
    game.scene.fog.color.set(T.fog); game.scene.fog.density = T.fogD;
    game.scene.background = new THREE.Color(T.fog);
    // first-person weapon lighting follows the sun colour
    game.arsenal.scene.traverse(o => { if (o.isDirectionalLight) { o.color.set(T.sunColor); o.intensity = T.sunI; } });
    const env = this.environment(game);
    if (game.scene.environment) game.scene.environment.dispose();
    game.scene.environment = env; game.arsenal.scene.environment = env;
    return T;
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
    // tire tracks along the roads and oil stains under the parked cars
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetX = 0;
    const W = (x) => (x + half) * S;
    const track = (pts, gauge) => {
      for (const side of [-1, 1]) {
        g.beginPath();
        pts.forEach(([x, z, nx, nz], i) => { const px = W(x + nx * side * gauge), pz = W(z + nz * side * gauge); i ? g.lineTo(px, pz) : g.moveTo(px, pz); });
        g.strokeStyle = 'rgba(40,30,20,0.16)'; g.lineWidth = 0.22 * S; g.stroke();
      }
    };
    for (const rd of game.level.plan.roads) {
      const alongX = rd.x1 - rd.x0 > rd.z1 - rd.z0, cx = (rd.x0 + rd.x1) / 2, cz = (rd.z0 + rd.z1) / 2;
      const halfW = (alongX ? rd.z1 - rd.z0 : rd.x1 - rd.x0) / 2;
      for (let k = 0; k < 3; k++) {
        const off2 = rand(-halfW * 0.5, halfW * 0.5), wob = rand(0.3, 0.8), ph = rand(0, TAU), pts = [];
        const a0 = alongX ? rd.x0 : rd.z0, a1 = alongX ? rd.x1 : rd.z1;
        for (let t = a0; t <= a1; t += 2) {
          const o = off2 + Math.sin(t * 0.06 + ph) * wob;
          pts.push(alongX ? [t, cz + o, 0, 1] : [cx + o, t, 1, 0]);
        }
        track(pts, 0.78);
      }
    }
    for (const { x, z } of game.level.plan.cars) {
      for (let i = 0; i < 3; i++) {
        const gr = g.createRadialGradient(W(x + rand(-0.8, 0.8)), W(z + rand(-0.8, 0.8)), 0, W(x), W(z), rand(0.5, 1.1) * S);
        gr.addColorStop(0, 'rgba(15,12,10,0.4)'); gr.addColorStop(1, 'rgba(15,12,10,0)');
        g.fillStyle = gr; g.fillRect(W(x - 2), W(z - 2), 4 * S, 4 * S);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, opacity: 0.85,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    mesh.rotation.x = -Math.PI / 2; mesh.position.y = 0.04;
    mesh.renderOrder = 1;
    game.level.root.add(mesh);
  },

  // ---------------------------------------------------------------- scattered detail
  scatter(game, lite) {
    const nav = game.level.nav, M = game.level.materials;
    const rockMat = M.concrete.clone(); rockMat.color.set(0xc9b79a); rockMat.userData = { keep: false };
    const rubbleMat = M.plasterB.clone(); rubbleMat.userData = { keep: false };
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const brickGeo = new THREE.BoxGeometry(1, 0.5, 0.7);
    const dens = this.density || 1, nRocks = Math.round((lite ? 110 : 180) * dens), nRubble = Math.round((lite ? 90 : 160) * dens);
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, nRocks);
    const rubble = new THREE.InstancedMesh(brickGeo, rubbleMat, nRubble);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new V3(), s = new V3();
    const onRoad = (x, z) => game.level.plan.roads.some(rd => x > rd.x0 - 0.5 && x < rd.x1 + 0.5 && z > rd.z0 - 0.5 && z < rd.z1 + 0.5);
    let i = 0;
    for (let tries = 0; i < nRocks && tries < nRocks * 20; tries++) {
      // mostly outside the walls, some inside
      const inside = i < nRocks * 0.6;
      const x = inside ? rand(-48, 48) : rand(-140, 140), z = inside ? rand(-48, 48) : rand(-140, 140);
      if (inside ? (!nav.walkableAt(x, z) || onRoad(x, z)) : (Math.abs(x) < 52 && Math.abs(z) < 52)) continue;
      const sc = inside ? rand(0.05, 0.16) : rand(0.15, 0.9);
      p.set(x, terrainHeight(x, z) + sc * 0.25, z); e.set(rand(0, TAU), rand(0, TAU), rand(0, TAU)); q.setFromEuler(e); s.set(sc * rand(0.8, 1.5), sc * rand(0.5, 0.9), sc * rand(0.8, 1.5));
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
    for (const im of [rocks, rubble]) { im.receiveShadow = true; im.castShadow = false; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); game.level.root.add(im); }
  },

  // ---------------------------------------------------------------- shader patches
  // Small additions to three's standard material shader, chosen per material from userData flags:
  //   antiTile  ground/roads/dunes: blend two texture scales + slow large-scale variation
  //   grime     walls/crates/etc: darker and warmer toward the ground (vertical faces only)
  //   cloud     anything with antiTile or grime: drifting cloud shadows
  //   sway      palm trunks and fronds bend in the wind (fronds also flutter)
  //   cloth     awnings flap along their free edge
  // Vertex code is inserted right after <begin_vertex>; patches applied later run earlier,
  // so movement (sway/cloth) is applied last and runs before anything reads the position.
  wind: { time: { value: 0 } },
  WIND_GLSL: `
    uniform float windTime;
    vec3 windSway(vec3 p) {
      float s = sin(windTime * 1.3 + p.x * 0.15 + p.z * 0.11) + 0.5 * sin(windTime * 2.7 + p.x * 0.31);
      return vec3(0.85, 0.0, 0.35) * s;
    }`,
  PATCHES: {
    antiTile(sh) {
      sh.uniforms.macroMap = { value: this.noiseTex };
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
    },
    grime(sh) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vGrimeY;\nvarying float vGrimeUp;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vGrimeY = (modelMatrix * vec4(transformed, 1.0)).y;
          vGrimeUp = abs(normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz).y);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGrimeY;\nvarying float vGrimeUp;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            // weathering placed in world space, so no two stretches of wall look the same:
            // uneven fading, rain streaks, and dust thrown up around the base
            float vert = 1.0 - vGrimeUp;
            float along = vCloudXZ.x + vCloudXZ.y;
            float wallN = texture2D(cloudMap, vec2(along, vGrimeY) * 0.045).r;
            float streakN = texture2D(cloudMap, vec2(along * 0.55, vGrimeY * 0.028)).r;
            float base = 1.0 - smoothstep(0.0, 0.35 + wallN * 1.7, vGrimeY);
            vec3 gc = diffuseColor.rgb * mix(1.0, 0.72 + wallN * 0.5, vert * 0.85);
            gc *= 1.0 - vert * smoothstep(0.5, 0.8, streakN) * 0.2;
            diffuseColor.rgb = mix(gc, gc * vec3(0.7, 0.62, 0.5) + vec3(0.045, 0.036, 0.022), base * vert * 0.8);
          }`);
    },
    cloud(sh) {
      sh.uniforms.cloudMap = { value: this.noiseTex };
      sh.uniforms.windTime = this.wind.time;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCloudXZ;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vCloudXZ = (modelMatrix * vec4(transformed, 1.0)).xz;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCloudXZ;\nuniform sampler2D cloudMap;\nuniform float windTime;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float cloudN = texture2D(cloudMap, vCloudXZ * 0.0045 + vec2(windTime * 0.006, windTime * 0.0021)).r;
          diffuseColor.rgb *= mix(1.0, 0.8, smoothstep(0.52, 0.72, cloudN));`);
    },
    sway(sh, m) {
      sh.uniforms.windTime = this.wind.time;
      const frond = m.userData.sway === 'frond';
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + this.WIND_GLSL)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            float hgt = max(transformed.y, 0.0) / 8.0;
            transformed += windSway(transformed) * 0.13 * hgt * hgt;
            ${frond ? 'transformed.y += sin(windTime * 7.0 + transformed.x * 4.0 + transformed.z * 3.0) * 0.06 * smoothstep(4.0, 7.0, transformed.y);' : ''}
          }`);
    },
    cloth(sh) {
      sh.uniforms.windTime = this.wind.time;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float windTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
            float flap = sin(windTime * 6.0 + wp.x * 2.5 + wp.z * 1.7) * 0.5 + sin(windTime * 11.0 + wp.x * 5.0) * 0.25;
            transformed += objectNormal * flap * 0.07 * (1.0 - uv.y);
          }`);
    },
  },

  makeNoise() {
    return canvasTexture(256, (g, s) => {
      g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 70; i++) {
        const x = rnd() * s, y = rnd() * s, r = rand(18, 60), v = randi(60, 200);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(${v},${v},${v},0.45)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr;
        for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) { g.save(); g.translate(ox, oy); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.restore(); }
      }
    }, false);
  },

  patchScene(scene) {
    this.noiseTex = this.noiseTex || this.makeNoise();
    const byMat = new Map();
    scene.traverse(o => {
      const m = o.material;
      if (!o.isMesh || !m || !m.userData || byMat.has(m)) return;
      const u = m.userData, list = [];
      if (u.grime) list.push('grime');
      if (u.antiTile) list.push('antiTile');
      if (u.grime || u.antiTile) list.push('cloud');
      if (u.sway) list.push('sway');
      if (u.cloth) list.push('cloth');
      if (list.length) byMat.set(m, list);
    });
    for (const [m, list] of byMat) {
      m.onBeforeCompile = (sh) => { for (const n of list) this.PATCHES[n].call(this, sh, m); };
      const key = list.join('+') + ':' + (m.userData.sway || '');
      m.customProgramCacheKey = () => key;
      m.needsUpdate = true;
    }
  },

  // ---------------------------------------------------------------- ambient life
  // Birds circling overhead, blowing sand, an occasional dust devil, and burning barrels.
  makeBirds(scene) {
    const mat = new THREE.MeshBasicMaterial({ color: 0x2a2622, side: THREE.DoubleSide });
    const wingGeo = new THREE.PlaneGeometry(0.55, 0.16); wingGeo.translate(0.275, 0, 0); wingGeo.rotateX(-Math.PI / 2);
    this.birds = [];
    const cx = rand(-15, 15), cz = rand(-15, 15);
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.32), mat); g.add(body);
      const l = new THREE.Mesh(wingGeo, mat), r = new THREE.Mesh(wingGeo, mat); r.scale.x = -1; g.add(l); g.add(r);
      scene.add(g);
      this.birds.push({ g, l, r, cx: cx + rand(-6, 6), cz: cz + rand(-6, 6), rad: rand(14, 28), h: rand(24, 36), a: rand(0, TAU), w: rand(0.12, 0.22) * (rnd() < 0.5 ? -1 : 1), ph: rand(0, TAU) });
    }
  },

  ambient(game, dt) {
    const t = this.wind.time.value, fx = game.effects;
    // birds: slow circles, flapping in bursts then gliding
    for (const b of this.birds) {
      b.a += b.w * dt;
      b.g.position.set(b.cx + Math.cos(b.a) * b.rad, b.h + Math.sin(b.a * 2 + b.ph) * 1.5, b.cz + Math.sin(b.a) * b.rad);
      b.g.rotation.y = -b.a + (b.w > 0 ? 0 : Math.PI);
      b.g.rotation.z = -Math.sign(b.w) * 0.25;
      const flapping = Math.sin(t * 0.7 + b.ph) > 0.2;
      const ang = flapping ? Math.sin(t * 9 + b.ph) * 0.6 : 0.12;
      b.l.rotation.z = ang; b.r.rotation.z = -ang;
    }
    if (game.state !== 'playing' && game.state !== 'menu' && game.state !== 'hub') return;
    const P = game.player, lite = this.lite;
    // burning barrels: flames and a little smoke
    for (const f of this.fires) {
      if (Math.abs(f.x - P.pos.x) > 60 || Math.abs(f.z - P.pos.z) > 60) continue;
      for (let i = 0; i < (lite ? 1 : 2); i++) {
        const k = rand(0.8, 1);
        fx.glow.emit(f.x + rand(-0.15, 0.15), f.y, f.z + rand(-0.15, 0.15), rand(-0.2, 0.2), rand(1.2, 2.2), rand(-0.2, 0.2),
          rand(0.35, 0.6), rand(0.25, 0.45), -0.25, 1.0 * k, 0.5 * k, 0.12 * k, 0.75, -0.6, 1.2);
      }
      if (rnd() < (lite ? 0.15 : 0.3)) {
        const g = rand(0.1, 0.18);
        fx.dust.emit(f.x, f.y + 0.8, f.z, rand(0.2, 0.5), rand(0.8, 1.3), rand(-0.1, 0.2), rand(3, 4.5), rand(0.4, 0.6), 0.8, g, g, g, 0.3, -0.1, 0.1);
      }
    }
    if (game.state !== 'playing') return;
    // sand blowing low along the ground with the wind
    this.sandT = (this.sandT || 0) - dt;
    if (this.sandT <= 0) {
      this.sandT = lite ? 0.12 : 0.07;
      const a = rand(0, TAU), r = rand(2, 13);
      const k = rand(0.85, 1);
      fx.dust.emit(P.pos.x + Math.cos(a) * r, rand(0.05, 0.3), P.pos.z + Math.sin(a) * r, rand(2.5, 4.2), rand(0, 0.3), rand(0.8, 1.6),
        rand(1.2, 1.8), rand(0.2, 0.35), 0.6, 0.86 * k, 0.76 * k, 0.6 * k, 0.12, 0.15, 0.3);
    }
    // dust devil: every so often a spinning column wanders through
    this.devilT = (this.devilT === undefined ? rand(12, 25) : this.devilT) - dt;
    if (!this.devil && this.devilT <= 0) {
      const a = rand(0, TAU), r = rand(22, 38);
      this.devil = { x: P.pos.x + Math.cos(a) * r, z: P.pos.z + Math.sin(a) * r, life: 11, age: 0 };
      this.devilT = rand(30, 50);
    }
    if (this.devil) {
      const d = this.devil;
      d.age += dt; d.x += 2.6 * dt; d.z += 1.0 * dt;
      if (d.age > d.life) this.devil = null;
      else {
        const fade = Math.min(1, d.age / 1.5, (d.life - d.age) / 2);
        for (let i = 0; i < (lite ? 2 : 4); i++) {
          const h = rand(0, 7), rad = 0.35 + h * 0.22, ang = t * 7 + h * 1.3 + rand(0, TAU);
          const c = Math.cos(ang), sn = Math.sin(ang);
          fx.dust.emit(d.x + c * rad, h, d.z + sn * rad, -sn * 5 + 2.6, rand(1, 2.2), c * 5 + 1.0,
            rand(0.6, 1.0), rand(0.4, 0.8) * (0.6 + h * 0.08), 0.5, 0.82, 0.72, 0.56, 0.22 * fade, -0.2, 0.6);
        }
      }
    }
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
    this.setTimeOfDay(game, 'midday');
    game.scene.traverse(o => { if (o.isMesh && o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = 0.5; });
    this.aniso = aniso;
    this.patchScene(game.scene);
    this.makeBirds(game.scene);
    this.fires = [];

    const sun = game.sun;
    this.sunOffset = this.sunOffset || sun.position.clone().normalize().multiplyScalar(110);
    this.followExtent = 0;
    this.basePR = Math.min(devicePixelRatio, 1.5);
    this.scale = 1; this.ema = 16.7; this.evalT = 0; this.goodT = 0; this.trial = null; this.failed = 0; this.stuckAt = 0;
  },

  // Per-map setup, run after every new generated map: ground marks and contact shadows,
  // scattered rocks/rubble, shader patches and normal maps for the map's materials, fires.
  onMap(game) {
    const root = game.level.root;
    this.contactShadows(game);
    this.scatter(game, this.lite);
    this.addNormalMaps(root, this.aniso);
    root.traverse(o => { if (o.isMesh && o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = 0.5; });
    this.patchScene(root);
    this.fires = game.level.fires || [];
    this.devil = null;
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

    if (dt > 0 && game.state !== 'paused' && game.state !== 'talking') {
      this.wind.time.value += dt;
      this.ambient(game, dt);
    }
    if (playing && dt > 0 && game.state === 'playing') this.motes(game, dt);

    // dynamic resolution: drop pixel density when frames are slow, restore when there's headroom.
    // Every drop is a trial: if frames don't actually get faster (for example the browser is capped
    // at 30 fps by Low Power Mode, so frame time stays 33 ms whatever we render), it's undone, and
    // after two failed trials we stop lowering resolution unless things get much worse.
    if (dt <= 0 || dt > 0.25 || this.autoScale === false) return;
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
