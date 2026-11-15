'use strict';
// Procedural surface textures. Every surface gets three maps built from the same data:
// colour, a normal map from a floating-point height field (so slopes are smooth, not banded),
// and a roughness map. Noise is tileable; details that are easier to draw than to compute
// (cracks, pebbles, nail heads) are drawn with the 2D canvas and folded into the height.

const Tex = (() => {
  const lerpN = (a, b, t) => a + (b - a) * t;
  const sat = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
  const step = (lo, hi, v) => { const t = sat((v - lo) / (hi - lo)); return t * t * (3 - 2 * t); };

  // one octave of tileable value noise added into `out` (fx by fy lattice cells across the tile)
  function octave(out, S, fx, fy, amp) {
    const L = new Float32Array(fx * fy);
    for (let i = 0; i < L.length; i++) L[i] = Math.random();
    const x0 = new Int32Array(S), x1 = new Int32Array(S), tx = new Float32Array(S);
    for (let x = 0; x < S; x++) { const f = x * fx / S, i = Math.floor(f), t = f - i; x0[x] = i % fx; x1[x] = (i + 1) % fx; tx[x] = t * t * (3 - 2 * t); }
    for (let y = 0; y < S; y++) {
      const f = y * fy / S, j = Math.floor(f), t0 = f - j, ty = t0 * t0 * (3 - 2 * t0);
      const r0 = (j % fy) * fx, r1 = ((j + 1) % fy) * fx, o = y * S;
      for (let x = 0; x < S; x++) {
        const a = L[r0 + x0[x]], b = L[r0 + x1[x]], c = L[r1 + x0[x]], d = L[r1 + x1[x]], t = tx[x];
        const top = a + (b - a) * t;
        out[o + x] += amp * (top + (c + (d - c) * t - top) * ty);
      }
    }
  }
  // fractal noise in 0..1; fx and fy are the lattice cells across the tile in the first octave.
  // Unequal values stretch the features (fx > fy: vertical streaks; fx < fy: horizontal).
  function fbm2(S, fx, fy, octaves, gain = 0.5) {
    const out = new Float32Array(S * S);
    let amp = 1, tot = 0;
    fx = Math.max(1, Math.round(fx)); fy = Math.max(1, Math.round(fy));
    for (let i = 0; i < octaves && (i === 0 || Math.max(fx, fy) <= S / 2); i++) { octave(out, S, Math.min(fx, S / 2), Math.min(fy, S / 2), amp); tot += amp; amp *= gain; fx *= 2; fy *= 2; }
    for (let i = 0; i < out.length; i++) out[i] /= tot;
    return out;
  }
  const fbm = (S, f, octaves, gain) => fbm2(S, f, f, octaves, gain);

  const tiled = new WeakMap();   // colour map with its own tiling -> matching clones of the other maps
  const extra = new WeakMap();   // colour map -> its normal and roughness maps
  const newCanvas = (S) => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };

  // Run `draw(gColour, gRelief)` once per wrap offset so shapes crossing an edge tile correctly.
  // The relief canvas uses red = raised, green = sunk.
  function drawWrapped(S, gC, gR, edge, draw) {
    for (const ox of edge ? [-S, 0, S] : [0]) for (const oy of edge ? [-S, 0, S] : [0]) {
      gC.save(); gR.save(); gC.translate(ox, oy); gR.translate(ox, oy);
      draw(gC, gR);
      gC.restore(); gR.restore();
    }
  }

  // height field -> tangent-space normal map canvas
  function normalMap(h, S, strength) {
    const c = newCanvas(S), g = c.getContext('2d'), img = g.createImageData(S, S), o = img.data;
    const k = strength * S / 256;
    for (let y = 0; y < S; y++) {
      const yu = ((y + S - 1) % S) * S, yd = ((y + 1) % S) * S, yc = y * S;
      for (let x = 0; x < S; x++) {
        const xl = (x + S - 1) % S, xr = (x + 1) % S;
        const dx = (h[yc + xr] - h[yc + xl]) * k, dy = (h[yd + x] - h[yu + x]) * k;
        const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1), i = (yc + x) * 4;
        o[i] = (-dx * inv * 0.5 + 0.5) * 255; o[i + 1] = (dy * inv * 0.5 + 0.5) * 255; o[i + 2] = (inv * 0.5 + 0.5) * 255; o[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // Build one surface. `shade(i, x, y, px)` writes px = [r, g, b, height, roughness, metal] for a pixel
  // (colour 0..255, the rest 0..1). `detail(gColour, gRelief, S)` then draws on top.
  function surface(S, shade, detail, opts = {}) {
    const col = newCanvas(S), gC = col.getContext('2d'), img = gC.createImageData(S, S), d = img.data;
    const h = new Float32Array(S * S), rough = new Uint8ClampedArray(S * S), metal = opts.metal ? new Uint8ClampedArray(S * S) : null;
    const px = [0, 0, 0, 0, 0.9, 0];
    for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
      px[5] = 0;
      shade(i, x, y, px);
      const j = i * 4;
      d[j] = px[0]; d[j + 1] = px[1]; d[j + 2] = px[2]; d[j + 3] = 255;
      h[i] = px[3]; rough[i] = px[4] * 255; if (metal) metal[i] = px[5] * 255;
    }
    gC.putImageData(img, 0, 0);
    if (detail) {
      const rel = newCanvas(S), gR = rel.getContext('2d', { willReadFrequently: true });
      gR.fillStyle = '#000'; gR.fillRect(0, 0, S, S);
      detail(gC, gR, S);
      const r = gR.getImageData(0, 0, S, S).data, depth = opts.relief || 0.3;
      for (let i = 0; i < h.length; i++) {
        const up = r[i * 4] / 255, down = r[i * 4 + 1] / 255;
        h[i] += (up - down) * depth;
        if (r[i * 4 + 2]) rough[i] = lerpN(rough[i], opts.detailRough === undefined ? 255 : opts.detailRough * 255, r[i * 4 + 2] / 255);
      }
    }
    const rc = newCanvas(S), gRo = rc.getContext('2d'), ri = gRo.createImageData(S, S), rd = ri.data;
    for (let i = 0; i < rough.length; i++) { rd[i * 4] = 255; rd[i * 4 + 1] = rough[i]; rd[i * 4 + 2] = metal ? metal[i] : 0; rd[i * 4 + 3] = 255; }
    gRo.putImageData(ri, 0, 0);
    const wrap = (canvas, srgb) => {
      const t = new THREE.CanvasTexture(canvas);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.userData.keep = true;
      return t;
    };
    const map = wrap(col, true);
    extra.set(map, { normal: wrap(normalMap(h, S, opts.normal || 3), false), rough: wrap(rc, false), metal: !!opts.metal });
    return map;
  }

  // a wandering hairline crack
  function crack(gC, gR, x, y, len, ang, w, alpha) {
    const pts = [[x, y]];
    for (let i = 0; i < len; i++) { ang += (Math.random() - 0.5) * 0.9; x += Math.cos(ang) * 9; y += Math.sin(ang) * 9; pts.push([x, y]); }
    for (const [g, style, lw] of [[gC, `rgba(38,30,24,${alpha})`, w], [gR, 'rgb(0,255,0)', w + 1]]) {
      g.strokeStyle = style; g.lineWidth = lw; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath(); pts.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py)); g.stroke();
    }
    return [x, y, ang];
  }

  // ---------------------------------------------------------------- surfaces
  const make = {
    // wind-blown desert sand: fine grain, patches of ripples, scattered stones
    sand(S) {
      const big = fbm(S, 3, 5), mid = fbm(S, 12, 4), fine = fbm(S, S / 8, 3, 0.6), patch = fbm(S, 4, 3);
      return surface(S, (i, x, y, px) => {
        const b = big[i], f = fine[i];
        const warp = (mid[i] - 0.5) * 0.12 + (b - 0.5) * 0.25;
        const rip = Math.sin((y / S + warp) * Math.PI * 2 * 22 + Math.sin(x / S * Math.PI * 4) * 0.8);
        const ripK = step(0.5, 0.68, patch[i]);
        const t = sat(0.5 + (b - 0.5) * 1.7 + (mid[i] - 0.5) * 0.7);
        const g = 0.86 + f * 0.28 + rip * 0.035 * ripK;
        px[0] = lerpN(170, 205, t) * g; px[1] = lerpN(146, 182, t) * g; px[2] = lerpN(112, 146, t) * g;
        px[3] = b * 0.35 + mid[i] * 0.2 + f * 0.1 + rip * 0.07 * ripK;
        px[4] = 0.9 + f * 0.1;
      }, (gC, gR) => {
        const n = Math.round(240 * (S / 1024) ** 2);
        for (let k = 0; k < n; k++) {
          const x = Math.random() * S, y = Math.random() * S, r = 1.2 + Math.random() ** 3 * 6 * S / 1024, a = Math.random() * TAU, sq = 0.6 + Math.random() * 0.4;
          const v = 85 + Math.random() * 90, warm = Math.random() * 14;
          drawWrapped(S, gC, gR, x < 12 || y < 12 || x > S - 12 || y > S - 12, (c, rl) => {
            c.fillStyle = `rgba(40,30,20,0.35)`; c.beginPath(); c.ellipse(x + r * 0.35, y + r * 0.35, r * 1.15, r * sq * 1.15, a, 0, TAU); c.fill();
            c.fillStyle = `rgb(${v + warm},${v + warm * 0.5},${v - 8})`; c.beginPath(); c.ellipse(x, y, r, r * sq, a, 0, TAU); c.fill();
            const gr = rl.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgb(255,0,90)'); gr.addColorStop(1, 'rgb(60,0,90)');
            rl.fillStyle = gr; rl.beginPath(); rl.ellipse(x, y, r, r * sq, a, 0, TAU); rl.fill();
          });
        }
      }, { normal: 2.6, relief: 0.22, detailRough: 0.7 });
    },

    // rendered wall: stucco grain, water stains, hairline cracks, a few patches fallen away to brick
    plaster(S) {
      const big = fbm(S, 2, 5), mid = fbm(S, 9, 4), fine = fbm(S, S / 10, 3, 0.65), dmg = fbm(S, 5, 5, 0.55), trowel = fbm2(S, 6, 40, 3);
      const rowH = S / 20, brW = S / 8;
      return surface(S, (i, x, y, px) => {
        const stain = (big[i] - 0.5) * 0.26 + (mid[i] - 0.5) * 0.14;
        const g = 0.93 + stain + (fine[i] - 0.5) * 0.1 + (trowel[i] - 0.5) * 0.06;
        const hole = step(0.735, 0.75, dmg[i] + (fine[i] - 0.5) * 0.05), edge = step(0.7, 0.735, dmg[i]) * (1 - hole);
        let r = 226 * g, gg = 217 * g, b = 201 * g + stain * -18;
        let h = 0.55 + (fine[i] - 0.5) * 0.16 + (trowel[i] - 0.5) * 0.12 + (mid[i] - 0.5) * 0.1, ro = 0.9;
        if (hole > 0) {
          const row = Math.floor(y / rowH), xx = (x + (row % 2) * brW / 2) % brW, yy = y % rowH;
          const mortar = xx < 3 || yy < 3;
          const tone = 0.8 + ((row * 7 + Math.floor((x + (row % 2) * brW / 2) / brW) * 13) % 5) * 0.06 + (fine[i] - 0.5) * 0.3;
          const br = mortar ? [150, 140, 124] : [158 * tone, 118 * tone, 88 * tone];
          r = lerpN(r, br[0], hole); gg = lerpN(gg, br[1], hole); b = lerpN(b, br[2], hole);
          h = lerpN(h, 0.18 + (mortar ? -0.07 : 0) + (fine[i] - 0.5) * 0.1, hole); ro = 0.98;
        }
        const e = 1 - edge * 0.2;
        px[0] = r * e; px[1] = gg * e; px[2] = b * e; px[3] = h; px[4] = ro;
      }, (gC, gR) => {
        for (let k = 0; k < 5; k++) {
          const x = Math.random() * S, y = Math.random() * S, a = Math.random() * TAU, len = 10 + Math.random() * 22;
          drawWrapped(S, gC, gR, true, (c, rl) => {
            const sv = Math.random; Math.random = mulberry(k * 977 + 13);
            const [ex, ey, ea] = crack(c, rl, x, y, len, a, 1.3, 0.5);
            if (k % 2) crack(c, rl, ex, ey, len * 0.5, ea + 0.9, 1, 0.4);
            Math.random = sv;
          });
        }
      }, { normal: 3.4, relief: 0.2 });
    },

    // cast concrete: pores, aggregate, stains, form seams and tie holes at the panel edges
    concrete(S) {
      const big = fbm(S, 2, 5), mid = fbm(S, 10, 4), fine = fbm(S, S / 6, 3, 0.7), streak = fbm2(S, 48, 5, 3);
      return surface(S, (i, x, y, px) => {
        const g = 0.9 + (big[i] - 0.5) * 0.3 + (mid[i] - 0.5) * 0.16 + (fine[i] - 0.5) * 0.14 - step(0.55, 0.8, streak[i]) * 0.07;
        const warm = (big[i] - 0.5) * 14;
        px[0] = (150 + warm) * g; px[1] = (147 + warm * 0.4) * g; px[2] = (140 - warm) * g;
        px[3] = 0.5 + (fine[i] - 0.5) * 0.14 + (mid[i] - 0.5) * 0.1;
        px[4] = 0.82 + (mid[i] - 0.5) * 0.2;
      }, (gC, gR) => {
        const n = Math.round(900 * (S / 1024) ** 2);
        for (let k = 0; k < n; k++) {
          const x = Math.random() * S, y = Math.random() * S, r = 0.6 + Math.random() ** 4 * 3.5;
          gC.fillStyle = `rgba(40,38,34,${0.25 + Math.random() * 0.4})`; gC.beginPath(); gC.arc(x, y, r, 0, TAU); gC.fill();
          gR.fillStyle = 'rgb(0,200,0)'; gR.beginPath(); gR.arc(x, y, r, 0, TAU); gR.fill();
        }
        drawWrapped(S, gC, gR, true, (c, rl) => {
          c.fillStyle = 'rgba(40,38,34,0.5)'; c.fillRect(-2, 0, 4, S); c.fillRect(0, -2, S, 4);
          rl.fillStyle = 'rgb(0,255,0)'; rl.fillRect(-2.5, 0, 5, S); rl.fillRect(0, -2.5, S, 5);
          for (const [tx, ty] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
            c.fillStyle = 'rgba(30,28,26,0.75)'; c.beginPath(); c.arc(tx * S, ty * S, S / 150, 0, TAU); c.fill();
            rl.fillStyle = 'rgb(0,255,0)'; rl.beginPath(); rl.arc(tx * S, ty * S, S / 140, 0, TAU); rl.fill();
          }
        });
        const sv = Math.random;
        for (let k = 0; k < 2; k++) {
          const x = Math.random() * S, y = Math.random() * S, a = Math.random() * TAU;
          drawWrapped(S, gC, gR, true, (c, rl) => { Math.random = mulberry(k * 31 + 5); crack(c, rl, x, y, 26, a, 1.2, 0.45); Math.random = sv; });
        }
      }, { normal: 2.8, relief: 0.25 });
    },

    // sun-bleached road surface: stone chips in tar, cracks, sand worked into the low spots
    asphalt(S) {
      const big = fbm(S, 3, 5), mid = fbm(S, 14, 4), chips = fbm(S, S / 5, 2, 0.5), fine = fbm(S, S / 3, 1);
      return surface(S, (i, x, y, px) => {
        const chip = step(0.55, 0.7, chips[i]), dust = step(0.5, 0.78, big[i] * 0.7 + mid[i] * 0.3);
        const g = 0.88 + (mid[i] - 0.5) * 0.2 + (fine[i] - 0.5) * 0.13 + chip * 0.18;
        px[0] = lerpN(112 * g, 176, dust * 0.5); px[1] = lerpN(110 * g, 158, dust * 0.5); px[2] = lerpN(105 * g, 130, dust * 0.5);
        px[3] = 0.4 + chip * 0.22 + (fine[i] - 0.5) * 0.2 + dust * 0.08;
        px[4] = 0.86 - chip * 0.12 + dust * 0.1;
      }, (gC, gR) => {
        const sv = Math.random;
        for (let k = 0; k < 5; k++) {
          const x = Math.random() * S, y = Math.random() * S, a = Math.random() * TAU, len = 22 + Math.random() * 30;
          drawWrapped(S, gC, gR, true, (c, rl) => { Math.random = mulberry(k * 53 + 7); const [ex, ey, ea] = crack(c, rl, x, y, len, a, 2.2, 0.75); crack(c, rl, ex, ey, len * 0.4, ea - 1, 1.4, 0.6); Math.random = sv; });
        }
      }, { normal: 3.2, relief: 0.35 });
    },

    // weathered boards in a frame (one tile = one crate face)
    wood(S) {
      const grainV = fbm2(S, 48, 3, 3, 0.6), grainH = fbm2(S, 3, 48, 3, 0.6), mid = fbm(S, 8, 4), fine = fbm(S, S / 4, 2);
      const N = 6, fw = S * 0.1;
      const tones = Array.from({ length: N + 4 }, () => 0.82 + Math.random() * 0.3);
      return surface(S, (i, x, y, px) => {
        const frame = x < fw || x > S - fw || y < fw || y > S - fw;
        let gr, tone, gap = 0, h;
        if (frame) {
          const horiz = y < fw || y > S - fw;
          gr = horiz ? grainH[i] : grainV[i]; tone = tones[N + (horiz ? (y < fw ? 0 : 1) : (x < fw ? 2 : 3))];
          const d = Math.min(horiz ? Math.min(y, S - y, Math.abs(y - fw), Math.abs(S - fw - y)) : Math.min(x, S - x, Math.abs(x - fw), Math.abs(S - fw - x)));
          gap = d < 2 ? 1 : 0; h = 0.72;
        } else {
          const pw = (S - 2 * fw) / N, k = Math.floor((x - fw) / pw), xx = (x - fw) - k * pw;
          gr = grainV[(i + k * 97 * S) % (S * S)]; tone = tones[k];
          gap = xx < 2.5 || xx > pw - 1 ? 1 : 0; h = 0.45;
        }
        const ring = Math.pow(Math.abs(Math.sin(gr * 28)), 3);
        const g = tone * (0.8 + gr * 0.3 - ring * 0.14 + (mid[i] - 0.5) * 0.25 + (fine[i] - 0.5) * 0.1) * (gap ? 0.3 : 1);
        px[0] = 148 * g; px[1] = 118 * g; px[2] = 84 * g;
        px[3] = h - ring * 0.06 + gr * 0.06 - gap * 0.3;
        px[4] = 0.78 + gr * 0.2;
      }, (gC, gR) => {
        for (const cx of [fw / 2, S - fw / 2]) for (const cy of [fw / 2, S - fw / 2, S / 2]) {
          gC.fillStyle = 'rgba(40,34,30,0.9)'; gC.beginPath(); gC.arc(cx, cy, S / 110, 0, TAU); gC.fill();
          gC.fillStyle = 'rgba(120,110,100,0.7)'; gC.beginPath(); gC.arc(cx - 0.5, cy - 0.5, S / 220, 0, TAU); gC.fill();
          gR.fillStyle = 'rgb(160,0,0)'; gR.beginPath(); gR.arc(cx, cy, S / 110, 0, TAU); gR.fill();
        }
      }, { normal: 3.5, relief: 0.1 });
    },

    // corrugated container wall, drawn white so each container tints it: dust, chipped paint, rust
    container(S) {
      const big = fbm(S, 3, 5), mid = fbm(S, 14, 4), fine = fbm(S, S / 4, 2), drip = fbm2(S, 40, 4, 3);
      const ribs = 9;
      return surface(S, (i, x, y, px) => {
        const u = (x / S * ribs) % 1, tri = Math.abs(u - 0.5) * 2;        // 0 mid-rib .. 1 valley
        const prof = 1 - step(0.45, 0.8, tri);
        const rustN = big[i] * 0.55 + mid[i] * 0.3 + drip[i] * 0.25 + (1 - prof) * 0.04;
        const rust = step(0.6, 0.66, rustN), halo = step(0.52, 0.62, rustN) * (1 - rust);
        const g = 0.86 + (mid[i] - 0.5) * 0.16 + (fine[i] - 0.5) * 0.08 + prof * 0.06 - halo * 0.2;
        const rt = 0.75 + fine[i] * 0.5;
        px[0] = lerpN(238 * g, 120 * rt, rust); px[1] = lerpN(236 * g, 70 * rt, rust); px[2] = lerpN(230 * g, 42 * rt, rust);
        px[3] = prof * 0.6 + rust * (fine[i] - 0.5) * 0.12 - rust * 0.02;
        px[4] = lerpN(0.5 + mid[i] * 0.22, 0.97, Math.max(rust, halo * 0.6));
        px[5] = lerpN(0.25, 0, rust);
      }, null, { normal: 4.2, metal: true });
    },

    // stacked burlap sandbags, rows offset like brickwork
    sandbag(S) {
      const mid = fbm(S, 10, 4), fine = fbm(S, S / 4, 2), rows = 4, cols = 2, rh = S / rows, bw = S / cols;
      return surface(S, (i, x, y, px) => {
        const row = Math.floor(y / rh), xs = (x + (row % 2) * bw / 2) % bw;
        const u = xs / bw * 2 - 1, v = (y % rh) / rh * 2 - 1;
        const pill = Math.max(0, 1 - Math.pow(Math.abs(u), 5)) * Math.max(0, 1 - Math.pow(Math.abs(v), 3.2));
        const pillow = Math.pow(pill, 0.45);
        const weave = Math.sin(x * Math.PI * 2 * 52 / S) * Math.sin(y * Math.PI * 2 * 52 / S);
        const tone = 0.86 + ((row * 3 + Math.floor((x + (row % 2) * bw / 2) / bw)) % 3) * 0.07;
        const g = tone * (0.42 + pillow * 0.6) * (0.92 + (mid[i] - 0.5) * 0.3 + (fine[i] - 0.5) * 0.14 + weave * 0.05);
        px[0] = 176 * g; px[1] = 158 * g; px[2] = 124 * g;
        px[3] = pillow * 0.85 + weave * 0.02 + (mid[i] - 0.5) * 0.08;
        px[4] = 0.95;
      }, null, { normal: 4.5 });
    },

    // plain sawn boards with no frame: shutters, sign boards, power poles
    timber(S) {
      const grain = fbm2(S, 48, 3, 3, 0.6), mid = fbm(S, 8, 4), fine = fbm(S, S / 4, 2), N = 4, pw = S / N;
      const tones = Array.from({ length: N }, () => 0.85 + Math.random() * 0.25);
      return surface(S, (i, x, y, px) => {
        const k = Math.floor(x / pw), xx = x - k * pw, gap = xx < 2 ? 1 : 0;
        const gr = grain[(i + k * 131 * S) % (S * S)], ring = Math.pow(Math.abs(Math.sin(gr * 26)), 3);
        const g = tones[k] * (0.82 + gr * 0.3 - ring * 0.13 + (mid[i] - 0.5) * 0.22 + (fine[i] - 0.5) * 0.1) * (gap ? 0.35 : 1);
        px[0] = 205 * g; px[1] = 190 * g; px[2] = 170 * g;
        px[3] = 0.5 - ring * 0.07 + gr * 0.07 - gap * 0.3; px[4] = 0.8 + gr * 0.18;
      }, null, { normal: 3.2 });
    },

    // palm trunk: rings of old frond scars
    bark(S) {
      const mid = fbm(S, 8, 4), fib = fbm2(S, 48, 4, 3, 0.6), rings = 8;
      return surface(S, (i, x, y, px) => {
        const v = ((y / S * rings) + (mid[i] - 0.5) * 0.25) % 1, saw = v < 0.82 ? v / 0.82 : 0;
        const g = 0.55 + saw * 0.5 + (fib[i] - 0.5) * 0.4 + (mid[i] - 0.5) * 0.2;
        px[0] = 128 * g; px[1] = 108 * g; px[2] = 86 * g;
        px[3] = saw * 0.7 + fib[i] * 0.2; px[4] = 0.95;
      }, null, { normal: 4 });
    },

    // near-white woven cloth for uniforms and gloves (materials tint it)
    fabric(S) {
      const mid = fbm(S, 6, 4), fine = fbm(S, S / 4, 2);
      return surface(S, (i, x, y, px) => {
        const n = S / 4, a = Math.sin(x * Math.PI * 2 * n / S), b = Math.sin(y * Math.PI * 2 * n / S), w = a * b;
        const g = 0.88 + (mid[i] - 0.5) * 0.26 + (fine[i] - 0.5) * 0.1 + w * 0.05;
        px[0] = px[1] = px[2] = 235 * g;
        px[3] = 0.5 + w * 0.12 + (mid[i] - 0.5) * 0.6; px[4] = 0.9 + fine[i] * 0.1;
      }, null, { normal: 1.2 });
    },

    // near-white fine grain for moulded polymer and worn steel: scuffs and uneven sheen
    grain(S) {
      const mid = fbm(S, 5, 5), fine = fbm(S, S / 3, 2), scr = fbm2(S, 4, 48, 3, 0.6);
      return surface(S, (i, x, y, px) => {
        const wear = step(0.6, 0.75, scr[i] * 0.6 + mid[i] * 0.5);
        const g = 0.9 + (mid[i] - 0.5) * 0.2 + wear * 0.12;
        px[0] = px[1] = px[2] = 232 * g;
        px[3] = 0.5 + (fine[i] - 0.5) * 0.3 + (mid[i] - 0.5) * 0.3; px[4] = sat(0.78 + (mid[i] - 0.5) * 0.5 - wear * 0.3 + (fine[i] - 0.5) * 0.15);
      }, null, { normal: 0.4 });
    },

    // dusty paint for car bodies and barrels: white base with dirt and rust speckle
    paint(S) {
      const big = fbm(S, 3, 5), mid = fbm(S, 16, 4), fine = fbm(S, S / 4, 2);
      return surface(S, (i, x, y, px) => {
        const dust = step(0.45, 0.75, big[i]), rust = step(0.69, 0.73, mid[i] * 0.6 + big[i] * 0.45);
        const g = 0.92 + (mid[i] - 0.5) * 0.1;
        px[0] = lerpN(lerpN(240 * g, 196, dust * 0.45), 110, rust); px[1] = lerpN(lerpN(240 * g, 178, dust * 0.45), 64, rust); px[2] = lerpN(lerpN(240 * g, 150, dust * 0.45), 40, rust);
        px[3] = 0.5 + rust * (fine[i] - 0.5) * 0.4;
        px[4] = sat(0.34 + dust * 0.4 + rust * 0.6 + (fine[i] - 0.5) * 0.08);
      }, null, { normal: 1.5 });
    },
  };

  // small deterministic generator (keeps each wrapped copy of a crack identical)
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  const cache = {};
  return {
    // lite (phones): half the resolution in each direction
    get(name, size, lite) {
      const S = lite ? size / 2 : size, key = name + S;
      return cache[key] || (cache[key] = make[name](S));
    },
    // Attach a colour map's normal/roughness maps to a standard material (sharing the map's tiling).
    // A map that was cloned for a different repeat gets its own clones of the other two.
    apply(m, map, normalScale = 1) {
      const src = extra.get(map);
      m.map = map;
      if (!src) return m;
      let own = src;
      if (map.repeat.x !== 1 || map.repeat.y !== 1) {
        own = tiled.get(map);
        if (!own) {
          const share = (t) => { const c = t.clone(); c.repeat.copy(map.repeat); c.offset.copy(map.offset); c.userData.keep = true; c.needsUpdate = true; return c; };
          tiled.set(map, own = { normal: share(src.normal), rough: share(src.rough) });
        }
      }
      m.normalMap = own.normal; m.normalScale.set(normalScale, normalScale);
      m.roughnessMap = own.rough; m.roughness = 1;
      if (src.metal) { m.metalnessMap = own.rough; m.metalness = 1; }
      return m;
    },
    // a clone of a colour map (different tiling) uses the original's other maps
    link(clone, original) { extra.set(clone, extra.get(original)); return clone; },
    fbm,
  };
})();
