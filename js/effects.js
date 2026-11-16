import './props.js';   // load order: see main.js
import { TAU, V3, canvasTexture, radialTexture, rand } from './util.js';
// Particles, decals, tracers, flashes, explosions

export class Particles {
  constructor(scene, max, additive) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.next = 0;
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('color', this.aCol);
    geo.setAttribute('size', this.aSize);
    geo.setAttribute('alpha', this.aAlpha);
    geo.boundingSphere = new THREE.Sphere(new V3(), 1e5);
    // uLight: smoke and dust are lit by the time of day (set by Graphics); sparks and flames are not
    this.uniforms = { uScale: { value: 500 }, uLight: { value: new THREE.Color(1, 1, 1) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color;
        varying vec3 vC; varying float vA;
        uniform float uScale;
        void main(){
          vC = color; vA = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vC; varying float vA; uniform vec3 uLight;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          if (d > 0.5) discard;
          float a = smoothstep(0.5, 0.0, d) * vA;
          gl_FragColor = vec4(vC * GAIN * uLight, a);
        }`,
      defines: { GAIN: additive ? '3.5' : '1.0' },   // sparks and flames are brighter than white, so they bloom
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, r, g, b, alpha, grav, drag) {
    const i = this.next; this.next = (this.next + 1) % this.max;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.life[i] = life; this.maxLife[i] = life;
    this.size[i] = size; this.grow[i] = grow;
    this.alpha[i] = alpha; this.a0[i] = alpha;
    this.grav[i] = grav; this.drag[i] = drag;
  }
  update(dt, scale) {
    this.uniforms.uScale.value = scale;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.size[i] = 0; } continue; }
      this.life[i] -= dt;
      const i3 = i * 3;
      const dr = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= dr; this.vel[i3 + 1] = this.vel[i3 + 1] * dr - this.grav[i] * dt; this.vel[i3 + 2] *= dr;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.pos[i3 + 1] < 0.02) { this.pos[i3 + 1] = 0.02; this.vel[i3 + 1] *= -0.3; this.vel[i3] *= 0.6; this.vel[i3 + 2] *= 0.6; }
      this.size[i] += this.grow[i] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = this.a0[i] * Math.min(1, t * 2.5) * (t > 0 ? 1 : 0);
    }
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aAlpha.needsUpdate = true;
  }
  clear() { this.life.fill(0); }
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.dust = new Particles(scene, 2500, false);
    this.glow = new Particles(scene, 1200, true);

    // bullet hole decals
    const holeTex = canvasTexture(64, (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(10,8,6,1)'); gr.addColorStop(0.25, 'rgba(20,16,12,0.95)');
      gr.addColorStop(0.45, 'rgba(50,40,30,0.5)'); gr.addColorStop(1, 'rgba(60,50,40,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    });
    const decalMat = new THREE.MeshBasicMaterial({ map: holeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    const decalGeo = new THREE.PlaneGeometry(0.13, 0.13);
    this.decals = [];
    for (let i = 0; i < 120; i++) {
      const m = new THREE.Mesh(decalGeo, decalMat);
      m.visible = false; m.renderOrder = 1;
      scene.add(m); this.decals.push(m);
    }
    this.decalIdx = 0;
    const scorchTex = radialTexture('rgba(15,12,10,0.85)', 'rgba(15,12,10,0)', 128);
    this.scorchMat = new THREE.MeshBasicMaterial({ map: scorchTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.scorches = [];

    // tracers
    const trGeo = new THREE.BoxGeometry(0.018, 0.018, 1);
    trGeo.translate(0, 0, -0.5);
    this.tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd890, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false });
    this.tracerMat.color.multiplyScalar(5);   // brighter than white: the bloom turns it into a streak of light
    this.tracers = [];
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(trGeo, this.tracerMat);
      m.visible = false; scene.add(m);
      this.tracers.push({ mesh: m, from: new V3(), dir: new V3(), dist: 0, t: 0, len: 3, speed: 300, active: false });
    }

    // lights (always in scene to avoid shader recompiles)
    this.flashLight = new THREE.PointLight(0xffc070, 0, 12, 2);
    scene.add(this.flashLight);
    this.boomLight = new THREE.PointLight(0xff8a40, 0, 40, 2);
    scene.add(this.boomLight);

    // enemy muzzle flash sprites
    const flashTex = canvasTexture(64, (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.3, 'rgba(255,190,90,0.8)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    });
    this.flashTex = flashTex;
    this.sprites = [];
    for (let i = 0; i < 16; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      sp.material.color.setScalar(4);
      sp.visible = false; sp.scale.set(0.6, 0.6, 1);
      scene.add(sp); this.sprites.push({ sp, t: 0 });
    }
    this.spriteIdx = 0;
    this.smokeColumns = [];
  }

  bulletHole(p, n) {
    const m = this.decals[this.decalIdx]; this.decalIdx = (this.decalIdx + 1) % this.decals.length;
    m.position.copy(p).addScaledVector(n, 0.005);
    m.lookAt(p.x + n.x, p.y + n.y, p.z + n.z);
    m.rotateZ(rand(0, TAU));
    const s = rand(0.8, 1.3); m.scale.set(s, s, s);
    m.visible = true;
  }

  impact(p, n, strong = false) {
    // dust puff
    const k = strong ? 2 : 1;
    for (let i = 0; i < 7 * k; i++) {
      this.dust.emit(p.x, p.y, p.z,
        n.x * rand(0.5, 2.5) + rand(-0.6, 0.6), n.y * rand(0.5, 2.5) + rand(0, 1), n.z * rand(0.5, 2.5) + rand(-0.6, 0.6),
        rand(0.4, 0.9), rand(0.08, 0.16), rand(0.4, 0.8), 0.62, 0.55, 0.45, 0.55, 1.5, 3);
    }
    // debris chunks
    for (let i = 0; i < 4; i++) {
      this.dust.emit(p.x, p.y, p.z, n.x * rand(1, 4) + rand(-1.5, 1.5), n.y * rand(1, 3) + rand(1, 3), n.z * rand(1, 4) + rand(-1.5, 1.5),
        rand(0.5, 0.8), 0.03, 0, 0.25, 0.22, 0.18, 1, 12, 0.5);
    }
    // sparks
    for (let i = 0; i < 4 * k; i++) {
      this.glow.emit(p.x, p.y, p.z, n.x * rand(2, 6) + rand(-3, 3), n.y * rand(2, 6) + rand(-1, 3), n.z * rand(2, 6) + rand(-3, 3),
        rand(0.06, 0.18), 0.035, 0, 1, 0.75, 0.35, 1, 9, 1);
    }
    this.bulletHole(p, n);
  }

  blood(p, dir, head) {
    const n = head ? 16 : 9;
    for (let i = 0; i < n; i++) {
      this.dust.emit(p.x, p.y, p.z, dir.x * rand(0.5, 3) + rand(-1, 1), rand(-0.5, 1.8), dir.z * rand(0.5, 3) + rand(-1, 1),
        rand(0.3, 0.7), rand(0.05, 0.12), rand(0.1, 0.4), rand(0.4, 0.6), 0.03, 0.02, 0.9, 6, 2);
    }
    for (let i = 0; i < 4; i++) {
      this.dust.emit(p.x, p.y, p.z, dir.x * 0.8, 0.3, dir.z * 0.8, rand(0.3, 0.5), 0.2, 0.8, 0.35, 0.02, 0.02, 0.5, 0, 3);
    }
  }

  dustKick(p) {
    for (let i = 0; i < 5; i++)
      this.dust.emit(p.x, p.y + 0.05, p.z, rand(-0.8, 0.8), rand(0.5, 2.2), rand(-0.8, 0.8), rand(0.5, 0.9), rand(0.1, 0.2), 0.6, 0.66, 0.58, 0.46, 0.6, 2, 3);
  }

  tracer(from, to, speed = 320, len = 3.5, skip = 0) {
    const tr = this.tracers.find(t => !t.active) || this.tracers[0];
    tr.dir.copy(to).sub(from);
    tr.dist = tr.dir.length() - skip;
    if (tr.dist < 1) return;
    tr.dir.normalize();
    tr.from.copy(from).addScaledVector(tr.dir, skip);
    tr.t = 0; tr.speed = speed; tr.len = Math.min(len, tr.dist); tr.active = true;
    tr.mesh.visible = true;
    tr.mesh.position.copy(tr.from);
    tr.mesh.lookAt(tr.from.x + tr.dir.x, tr.from.y + tr.dir.y, tr.from.z + tr.dir.z);
    tr.mesh.scale.set(1, 1, 0.01);
  }

  muzzleFlash(p, scale = 0.6) {
    const s = this.sprites[this.spriteIdx]; this.spriteIdx = (this.spriteIdx + 1) % this.sprites.length;
    s.sp.position.copy(p); s.sp.scale.set(scale, scale, 1); s.sp.material.rotation = rand(0, TAU);
    s.sp.visible = true; s.t = 0.05;
  }

  playerFlash(p, k = 1) {
    this.flashLight.position.copy(p);
    this.flashLight.intensity = 6 * k;
  }

  explosion(p) {
    for (let i = 0; i < 50; i++) {
      const a = rand(0, TAU), up = rand(0.2, 1), sp = rand(2, 11);
      this.glow.emit(p.x, p.y + 0.3, p.z, Math.cos(a) * sp * (1 - up * 0.5), up * sp, Math.sin(a) * sp * (1 - up * 0.5),
        rand(0.2, 0.55), rand(0.6, 1.4), rand(1, 3), 1, rand(0.45, 0.7), 0.2, 1, -1, 4);
    }
    for (let i = 0; i < 40; i++) {
      const a = rand(0, TAU), sp = rand(1, 5);
      const c = rand(0.18, 0.32);
      this.dust.emit(p.x + rand(-0.5, 0.5), p.y + rand(0.2, 1.5), p.z + rand(-0.5, 0.5), Math.cos(a) * sp, rand(1, 4), Math.sin(a) * sp,
        rand(2, 4.5), rand(1, 2), rand(1, 2.5), c, c * 0.95, c * 0.9, 0.75, -0.3, 1.2);
    }
    for (let i = 0; i < 30; i++) {
      const a = rand(0, TAU), sp = rand(4, 14);
      this.dust.emit(p.x, p.y + 0.3, p.z, Math.cos(a) * sp, rand(3, 12), Math.sin(a) * sp, rand(0.8, 1.6), rand(0.05, 0.1), 0, 0.2, 0.17, 0.14, 1, 18, 0.3);
    }
    for (let i = 0; i < 20; i++) {
      const a = rand(0, TAU), sp = rand(2, 7);
      this.dust.emit(p.x, 0.2, p.z, Math.cos(a) * sp, rand(0.2, 1), Math.sin(a) * sp, rand(1, 2), rand(0.6, 1.2), 1.5, 0.7, 0.62, 0.5, 0.6, 0, 2);
    }
    this.boomLight.position.set(p.x, p.y + 1.5, p.z);
    this.boomLight.intensity = 60;
    if (p.y < 0.6) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), this.scorchMat);
      m.rotation.x = -Math.PI / 2; m.rotation.z = rand(0, TAU);
      m.position.set(p.x, 0.02, p.z);
      this.scene.add(m); this.scorches.push(m);
      if (this.scorches.length > 15) this.scene.remove(this.scorches.shift());
    }
  }

  smokeMarker(p) {
    this.dust.emit(p.x + rand(-0.2, 0.2), p.y + 0.2, p.z + rand(-0.2, 0.2), rand(-0.3, 0.3), rand(1.5, 3), rand(-0.3, 0.3),
      rand(1.5, 2.5), 0.4, 1.4, 0.85, 0.15, 0.12, 0.7, -0.2, 0.6);
  }

  addSmokeColumn(p, color) { const c = { p, t: 0, color }; this.smokeColumns.push(c); return c; }
  removeSmokeColumn(c) { this.smokeColumns = this.smokeColumns.filter(x => x !== c); }

  update(dt, camera, viewH) {
    const scale = viewH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    for (const c of this.smokeColumns) {
      c.t -= dt;
      if (c.t <= 0) {
        c.t = 0.12;
        if (c.color) {
          // coloured flare smoke: thinner, brighter, rises straight up
          const k = rand(0.8, 1.1), col = c.color;
          this.dust.emit(c.p.x + rand(-0.3, 0.3), 0.3, c.p.z + rand(-0.3, 0.3), rand(-0.3, 0.3), rand(2.5, 4), rand(-0.3, 0.3), rand(5, 7), rand(1, 1.6), 1.6, col[0] * k, col[1] * k, col[2] * k, 0.55, -0.05, 0.05);
          continue;
        }
        const g = rand(0.12, 0.22);
        this.dust.emit(c.p.x + rand(-2, 2), c.p.y, c.p.z + rand(-2, 2), rand(0.5, 1.5), rand(3, 5), rand(-0.3, 0.3), rand(8, 12), rand(4, 6), 2.2, g, g, g * 0.95, 0.5, -0.05, 0.05);
      }
    }
    this.dust.update(dt, scale);
    this.glow.update(dt, scale);
    for (const tr of this.tracers) {
      if (!tr.active) continue;
      tr.t += dt * tr.speed;
      const head = Math.min(tr.t, tr.dist);
      const tail = Math.max(0, head - tr.len);
      if (tail >= tr.dist - 0.01) { tr.active = false; tr.mesh.visible = false; continue; }
      tr.mesh.position.copy(tr.from).addScaledVector(tr.dir, head);
      tr.mesh.scale.z = Math.max(0.01, head - tail);
    }
    for (const s of this.sprites) {
      if (s.t > 0) { s.t -= dt; if (s.t <= 0) s.sp.visible = false; }
    }
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 120);
    this.boomLight.intensity = Math.max(0, this.boomLight.intensity - dt * 120);
  }

  reset() {
    this.dust.clear(); this.glow.clear();
    for (const d of this.decals) d.visible = false;
    for (const s of this.scorches) this.scene.remove(s);
    this.scorches = [];
    for (const t of this.tracers) { t.active = false; t.mesh.visible = false; }
  }
}
