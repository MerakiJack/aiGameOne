import './graphics.js';   // load order: see main.js
import { IS_TOUCH } from './touch.js';
// Post-processing: the world and the first-person weapon are drawn into one HDR, multisampled
// target, then a short chain of full-screen passes turns that into the final picture:
//   - ambient occlusion from the depth buffer (half resolution, blurred, skipped on phones)
//   - bloom: a downsample/upsample chain over the bright parts of the frame
//   - composite: occlusion + bloom, tone mapping, a mild film grade, grain and vignette
// If the device can't render to float textures, Post.on stays false and the game draws
// straight to the screen as before.

export const Post = {
  on: false,

  canFloat(gl) { return !!(gl && (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))); },
  // Asked before the renderer exists: when the HDR target does the anti-aliasing,
  // the canvas itself doesn't need a multisampled buffer as well.
  supported() {
    try { return this.canFloat(document.createElement('canvas').getContext('webgl2')); } catch (e) { return false; }
  },

  init(game) {
    const r = game.renderer;
    this.lite = IS_TOUCH;
    if (!r.capabilities.isWebGL2 || !this.canFloat(r.getContext())) return;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.tri = new THREE.Mesh(new THREE.BufferGeometry(), null);
    this.tri.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.tri.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.tri.frustumCulled = false;
    this.size = new THREE.Vector2(0, 0);
    this.levels = this.lite ? 4 : 5;
    this.ao = !this.lite;
    const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this._mat = mat;

    // bright-pass + first downsample. Weights by 1/(1+luma) so one very bright pixel
    // (the sun's edge, a spark) doesn't flicker as a big blob.
    this.mPre = mat(`uniform sampler2D tex; uniform vec2 px; varying vec2 vUv;
      vec3 pre(vec2 uv, out float w) { vec3 c = min(texture2D(tex, uv).rgb, vec3(60.0)); float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c *= smoothstep(0.75, 1.9, l); w = 1.0 / (1.0 + l); return c * w; }
      void main(){ float w, ws = 0.0; vec3 c = vec3(0.0);
        c += pre(vUv + px * vec2(-1.0, -1.0), w); ws += w; c += pre(vUv + px * vec2(1.0, -1.0), w); ws += w;
        c += pre(vUv + px * vec2(-1.0, 1.0), w); ws += w; c += pre(vUv + px * vec2(1.0, 1.0), w); ws += w;
        gl_FragColor = vec4(c / max(ws, 1e-4), 1.0); }`, { tex: { value: null }, px: { value: new THREE.Vector2() } });
    this.mDown = mat(`uniform sampler2D tex; uniform vec2 px; varying vec2 vUv;
      void main(){ vec3 c = texture2D(tex, vUv).rgb * 4.0;
        c += texture2D(tex, vUv + px * vec2(-1.0, -1.0)).rgb + texture2D(tex, vUv + px * vec2(1.0, -1.0)).rgb
           + texture2D(tex, vUv + px * vec2(-1.0, 1.0)).rgb + texture2D(tex, vUv + px * vec2(1.0, 1.0)).rgb;
        gl_FragColor = vec4(c / 8.0, 1.0); }`, { tex: { value: null }, px: { value: new THREE.Vector2() } });
    // tent upsample of the smaller level, added to the level above it
    this.mUp = mat(`uniform sampler2D tex; uniform sampler2D add; uniform vec2 px; uniform float spread; varying vec2 vUv;
      void main(){ vec3 c = texture2D(tex, vUv).rgb * 4.0;
        c += (texture2D(tex, vUv + px * vec2(-1.0, 0.0)).rgb + texture2D(tex, vUv + px * vec2(1.0, 0.0)).rgb
            + texture2D(tex, vUv + px * vec2(0.0, -1.0)).rgb + texture2D(tex, vUv + px * vec2(0.0, 1.0)).rgb) * 2.0;
        c += texture2D(tex, vUv + px * vec2(-1.0, -1.0)).rgb + texture2D(tex, vUv + px * vec2(1.0, -1.0)).rgb
           + texture2D(tex, vUv + px * vec2(-1.0, 1.0)).rgb + texture2D(tex, vUv + px * vec2(1.0, 1.0)).rgb;
        gl_FragColor = vec4(texture2D(add, vUv).rgb + c / 16.0 * spread, 1.0); }`,
      { tex: { value: null }, add: { value: null }, px: { value: new THREE.Vector2() }, spread: { value: 0.85 } });

    // ambient occlusion: view-space position from depth, normal from neighbouring depths,
    // a rotated spiral of samples in a ~0.7 m radius
    const DEPTH = `uniform sampler2D tDepth; uniform vec2 nearFar; uniform vec4 proj; // proj: 1/P00, 1/P11
      float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).x; float z = d * 2.0 - 1.0;
        return 2.0 * nearFar.x * nearFar.y / (nearFar.y + nearFar.x - z * (nearFar.y - nearFar.x)); }
      vec3 viewPos(vec2 uv) { float z = viewZ(uv); return vec3((uv * 2.0 - 1.0) * proj.xy * z, -z); }`;
    this.mAO = mat(`${DEPTH} uniform vec2 px; uniform float radius; varying vec2 vUv;
      void main(){
        vec3 p = viewPos(vUv);
        float dist = -p.z;
        if (dist > 70.0 || dist < 0.105) { gl_FragColor = vec4(1.0, dist, 0.0, 1.0); return; }
        vec3 px1 = viewPos(vUv + vec2(px.x, 0.0)), px0 = viewPos(vUv - vec2(px.x, 0.0));
        vec3 py1 = viewPos(vUv + vec2(0.0, px.y)), py0 = viewPos(vUv - vec2(0.0, px.y));
        vec3 dx = abs(px1.z - p.z) < abs(px0.z - p.z) ? px1 - p : p - px0;
        vec3 dy = abs(py1.z - p.z) < abs(py0.z - p.z) ? py1 - p : p - py0;
        vec3 n = normalize(cross(dx, dy));
        float rot = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
        float rScreen = radius / (dist * proj.x) * 0.5;      // world radius -> uv units (x)
        float occ = 0.0;
        for (int i = 0; i < AO_SAMPLES; i++) {
          float f = (float(i) + 0.5) / float(AO_SAMPLES);
          float a = rot + f * 6.2831853 * 2.4;
          vec2 o = vec2(cos(a), sin(a)) * rScreen * sqrt(f);
          o.y *= proj.x / proj.y;
          vec3 v = viewPos(vUv + o) - p;
          float d2 = dot(v, v);
          float vn = dot(v, n) - 0.02 * dist * 0.3 - 0.012;
          occ += max(vn, 0.0) / (d2 + 0.01) * smoothstep(radius * radius * 1.6, radius * radius * 0.4, d2);
        }
        occ = clamp(1.0 - occ * (2.4 / float(AO_SAMPLES)) * radius, 0.0, 1.0);
        occ = mix(occ, 1.0, smoothstep(40.0, 70.0, dist));
        gl_FragColor = vec4(occ, dist, 0.0, 1.0); }`,
      { tDepth: { value: null }, nearFar: { value: new THREE.Vector2() }, proj: { value: new THREE.Vector4() }, px: { value: new THREE.Vector2() }, radius: { value: 0.7 } });
    this.mAO.defines = { AO_SAMPLES: 9 };
    // depth-aware blur (the same shader runs across, then down)
    this.mBlur = mat(`uniform sampler2D tex; uniform vec2 dir; varying vec2 vUv;
      void main(){ vec2 c = texture2D(tex, vUv).xy; float sum = c.x * 2.0, ws = 2.0;
        for (int i = -3; i <= 3; i++) { if (i == 0) continue;
          vec2 s = texture2D(tex, vUv + dir * float(i)).xy;
          float w = (1.0 - abs(float(i)) * 0.2) * max(0.0, 1.0 - abs(s.y - c.y) / (0.06 * c.y + 0.04));
          sum += s.x * w; ws += w; }
        gl_FragColor = vec4(sum / ws, c.y, 0.0, 1.0); }`, { tex: { value: null }, dir: { value: new THREE.Vector2() } });

    // final picture
    this.mOut = mat(`uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tAO; uniform sampler2D tDepth;
      uniform float bloom; uniform float aoOn; uniform float time; uniform float sat; uniform float grain; uniform vec3 tint; uniform float vig;
      uniform float anime; uniform vec2 nearFar; uniform vec2 px;
      varying vec2 vUv;
      // 1 / view depth: linear across the screen on any flat surface, so only real edges stand out
      float invZ(vec2 uv) { float z = texture2D(tDepth, uv).x * 2.0 - 1.0; return (nearFar.y + nearFar.x - z * (nearFar.y - nearFar.x)) / (2.0 * nearFar.x * nearFar.y); }
      float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main(){
        vec3 c = texture2D(tScene, vUv).rgb;
        if (aoOn > 0.5) {
          float ao = texture2D(tAO, vUv).x;
          // occlusion blocks sky light, not direct sun: fade it out of the brightest pixels
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c *= mix(ao, 1.0, smoothstep(0.9, 2.6, l) * 0.6);
        }
        c += texture2D(tBloom, vUv).rgb * bloom;
        #ifdef TONE_MAPPING
          c = toneMapping(c);
        #endif
        c = clamp(c, 0.0, 1.0);
        float l2;
        if (anime > 0.5) {
          // anime grade: lifted shadows, strong clean colour, then ink lines wherever depth breaks
          c = pow(c, vec3(0.84));
          l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = clamp(mix(vec3(l2), c, 1.42 * sat), 0.0, 1.0);
          float wc = invZ(vUv), wl = invZ(vUv - vec2(px.x, 0.0)), wr = invZ(vUv + vec2(px.x, 0.0)), wd = invZ(vUv - vec2(0.0, px.y)), wu = invZ(vUv + vec2(0.0, px.y));
          float near = max(max(max(wl, wr), max(wd, wu)), wc);
          float edge = smoothstep(0.006, 0.02, (abs(wl + wr - 2.0 * wc) + abs(wd + wu - 2.0 * wc)) / near);
          edge *= smoothstep(1.0 / 130.0, 1.0 / 55.0, near);
          c = mix(c, c * vec3(0.16, 0.1, 0.2), edge * 0.88);
        } else {
          // film grade: a touch more contrast through the mid-tones, a time-of-day tint in the shadows
          vec3 s = c * c * (3.0 - 2.0 * c);
          c = mix(c, s, 0.38);
          l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(c, c * tint, (1.0 - l2) * 0.5);
          c = mix(vec3(l2), c, sat);
        }
        vec2 q = vUv - 0.5;
        c *= 1.0 - vig * smoothstep(0.25, 0.95, dot(q, q) * 2.0);
        gl_FragColor = linearToOutputTexel(vec4(c, 1.0));
        float g = hash(gl_FragCoord.xy + fract(time) * 517.0) - 0.5;
        gl_FragColor.rgb += g * grain * (1.0 - 0.6 * l2);
      }`, {
      tScene: { value: null }, tBloom: { value: null }, tAO: { value: null }, tDepth: { value: null },
      bloom: { value: 0.55 }, aoOn: { value: 0 }, time: { value: 0 }, sat: { value: 1.04 }, grain: { value: this.lite ? 0.0 : 0.028 },
      tint: { value: new THREE.Color(1, 1, 1) }, vig: { value: 0.22 },
      anime: { value: 0 }, nearFar: { value: new THREE.Vector2(0.1, 400) }, px: { value: new THREE.Vector2() },
    });
    this.baseGrain = this.mOut.uniforms.grain.value;
    this.mOut.toneMapped = true;
    this.on = true; this.available = true;
    this.resize(game);
    this._projSave = new Float32Array(16);
  },

  // (re)allocate every target for the renderer's current drawing-buffer size
  resize(game) {
    const r = game.renderer, s = r.getDrawingBufferSize(new THREE.Vector2());
    if (s.x === this.size.x && s.y === this.size.y) return;
    this.size.copy(s);
    const w = s.x, h = s.y;
    for (const t of this.targets || []) t.dispose();
    const rt = (tw, th, opts) => { const t = new THREE.WebGLRenderTarget(Math.max(1, tw | 0), Math.max(1, th | 0), Object.assign({ type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }, opts)); this.targets.push(t); return t; };
    this.targets = [];
    this.scene = rt(w, h, { depthBuffer: true, samples: this.lite ? 2 : 4 });
    if (this.ao || this.outline) {
      this.scene.depthTexture = new THREE.DepthTexture(w, h);
      this.scene.depthTexture.minFilter = this.scene.depthTexture.magFilter = THREE.NearestFilter;
    }
    if (this.ao) {
      const nf = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
      this.aoA = rt(w / 2, h / 2, nf); this.aoB = rt(w / 2, h / 2, nf);
    }
    this.chain = [];
    let bw = w / 2, bh = h / 2;
    for (let i = 0; i < this.levels; i++) { this.chain.push({ down: rt(bw, bh), up: i < this.levels - 1 ? rt(bw, bh) : null }); bw /= 2; bh /= 2; }
  },

  // The anime art style: ink outlines from the depth buffer and a brighter, more saturated grade,
  // with the film grain and most of the vignette taken off.
  setAnime(on) {
    if (!this.available) return;
    const U = this.mOut.uniforms;
    if (on !== !!this.outline) { this.outline = on; this.size.set(0, 0); }   // the outlines need the depth texture: reallocate
    U.anime.value = on ? 1 : 0; U.grain.value = on ? 0 : this.baseGrain; U.vig.value = on ? 0.1 : 0.22; U.bloom.value = on ? 0.7 : 0.55;
  },

  pass(r, material, target) {
    this.tri.material = material;
    r.setRenderTarget(target);
    r.render(this.tri, this.cam);
  },

  // Draw one frame. `weapon` is true while the first-person weapon should be shown.
  render(game, weapon) {
    const r = game.renderer, A = game.arsenal;
    this.resize(game);
    r.setRenderTarget(this.scene);
    r.clear();
    r.render(game.scene, game.camera);
    if (weapon) {
      // The weapon shares the world's depth buffer but is squeezed into the nearest 1% of it,
      // so it never clips into a wall and the world's depth stays readable for occlusion.
      const e = A.cam.projectionMatrix.elements, k = 0.01;
      for (let i = 0; i < 16; i++) this._projSave[i] = e[i];
      e[2] = k * e[2] + (k - 1) * e[3]; e[6] = k * e[6] + (k - 1) * e[7]; e[10] = k * e[10] + (k - 1) * e[11]; e[14] = k * e[14] + (k - 1) * e[15];
      r.render(A.scene, A.cam);
      for (let i = 0; i < 16; i++) e[i] = this._projSave[i];
    }

    const U = this.mOut.uniforms;
    if (this.ao) {
      const c = game.camera, pe = c.projectionMatrix.elements, u = this.mAO.uniforms;
      u.tDepth.value = this.scene.depthTexture;
      u.nearFar.value.set(c.near, c.far);
      u.proj.value.set(1 / pe[0], 1 / pe[5], 0, 0);
      u.px.value.set(1 / this.aoA.width, 1 / this.aoA.height);
      this.pass(r, this.mAO, this.aoA);
      const b = this.mBlur.uniforms;
      b.tex.value = this.aoA.texture; b.dir.value.set(1 / this.aoA.width, 0); this.pass(r, this.mBlur, this.aoB);
      b.tex.value = this.aoB.texture; b.dir.value.set(0, 1 / this.aoA.height); this.pass(r, this.mBlur, this.aoA);
      U.tAO.value = this.aoA.texture; U.aoOn.value = 1;
    }

    // bloom
    const ch = this.chain;
    let src = this.scene.texture, sw = this.size.x, sh = this.size.y;
    for (let i = 0; i < ch.length; i++) {
      const m = i === 0 ? this.mPre : this.mDown;
      m.uniforms.tex.value = src; m.uniforms.px.value.set(0.5 / sw * (i === 0 ? 1 : 2), 0.5 / sh * (i === 0 ? 1 : 2));
      this.pass(r, m, ch[i].down);
      src = ch[i].down.texture; sw = ch[i].down.width; sh = ch[i].down.height;
    }
    let small = ch[ch.length - 1].down;
    for (let i = ch.length - 2; i >= 0; i--) {
      const u = this.mUp.uniforms;
      u.tex.value = small.texture; u.add.value = ch[i].down.texture; u.px.value.set(1 / small.width, 1 / small.height);
      this.pass(r, this.mUp, ch[i].up);
      small = ch[i].up;
    }

    U.tScene.value = this.scene.texture; U.tBloom.value = small.texture;
    if (this.outline) { U.tDepth.value = this.scene.depthTexture; U.nearFar.value.set(game.camera.near, game.camera.far); U.px.value.set(0.0027 * this.size.y / this.size.x, 0.0027); }   // line weight follows the picture's height, not its pixel count
    U.time.value = (U.time.value + 0.016) % 100;
    this.pass(r, this.mOut, null);
  },
};
