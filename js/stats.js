import './aimassist.js';   // load order: see main.js
import { Graphics } from './graphics.js';
// Optional debug readout across the top of the screen (menu: SHOW STATS).
// Frame rate, frame time (average and worst), the actual render resolution after
// automatic scaling, the scale and pixel ratio, draw calls and triangles.

export const Stats = {
  el: null,
  frames: 0, sum: 0, worst: 0, t: 0,
  calls: 0, tris: 0,

  enabled(g) { return !!g.settings.showStats; },

  apply(g) {
    const on = this.enabled(g);
    document.documentElement.classList.toggle('showStats', on);
    if (!this.el) this.el = document.getElementById('stats');
    this.el.style.display = on ? 'flex' : 'none';
    this.frames = 0; this.sum = 0; this.worst = 0; this.t = 0;
  },

  // raw (unclamped) frame time in seconds
  frame(g, raw) {
    if (!this.enabled(g) || raw <= 0 || raw > 2) return;
    this.frames++; this.sum += raw; this.worst = Math.max(this.worst, raw); this.t += raw;
    if (this.t < 0.5) return;
    const r = g.renderer, c = r.domElement;
    const fps = this.frames / this.t, avg = this.sum / this.frames * 1000, worst = this.worst * 1000;
    const scale = Math.round((Graphics.scale || 1) * 100);
    const cell = (k, v, cls = '') => `<span class="${cls}"><b>${k}</b>${v}</span>`;
    this.el.innerHTML =
      cell('FPS ', fps.toFixed(0), fps < 30 ? 'bad' : fps < 50 ? 'warn' : 'good') +
      cell('MS ', `${avg.toFixed(1)} / ${worst.toFixed(0)}`) +
      cell('RES ', `${c.width}×${c.height}`) +
      cell('SCALE ', `${scale}%`, scale < 100 ? 'warn' : '') +
      cell('DPR ', r.getPixelRatio().toFixed(2)) +
      cell('CALLS ', this.calls) +
      cell('TRIS ', (this.tris / 1000).toFixed(1) + 'k') +
      (g.level ? cell('MAP ', g.level.seed) : '') +
      (Graphics.failed >= 2 ? cell('', `CAPPED ~${Math.round(1000 / Graphics.stuckAt)} FPS`, 'warn') : '');
    this.frames = 0; this.sum = 0; this.worst = 0; this.t = 0;
  },

  // called after each render() so both the world and the weapon pass are counted
  countRender(r, first) {
    const i = r.info.render;
    if (first) { this.calls = i.calls; this.tris = i.triangles; }
    else { this.calls += i.calls; this.tris += i.triangles; }
  },
};
