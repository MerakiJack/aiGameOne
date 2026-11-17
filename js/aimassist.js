import './gamepad.js';   // load order: see main.js
import { V3, angleDiff, clamp, lerp, smooth } from './util.js';
import { Survivor } from './survivors.js';
import { IS_TOUCH } from './touch.js';
import { Pad } from './gamepad.js';
// Light aim assist (on by default for touch, off for mouse; toggle in the menu).
//  - slowdown: look sensitivity eases off while the crosshair is over an enemy
//  - pull: while the player is moving, turning, firing or aiming, the view drifts gently
//    toward the enemy nearest the crosshair
//  - ADS nudge: a brief, stronger pull right after aiming down sights
// Only visible hostiles count: no assist through walls, and never toward friendly survivors.

export const AimAssist = {
  target: null,      // { e, yawT, pitchT, score } for this frame
  losFor: null, losOk: false, losT: 0,
  adsT: 0,           // seconds since aim-down-sights started
  wasAds: false,

  enabled(g) {
    const s = g.settings.aimAssist;
    return s === undefined || s === null ? IS_TOUCH || Pad.active : !!s;
  },

  // Find the best target near the crosshair. score < 1 means inside its assist cone.
  find(g, dt) {
    const P = g.player, eye = P.eyePos;
    let best = null;
    for (const e of g.actors()) {
      if (e.dead || (e instanceof Survivor && !e.hostile)) continue;
      const tx = e.pos.x, ty = e.pos.y + e.headY() - 0.45, tz = e.pos.z; // upper chest
      const dx = tx - eye.x, dy = ty - eye.y, dz = tz - eye.z;
      const hd = Math.hypot(dx, dz), dist = Math.hypot(hd, dy);
      if (dist < 1 || dist > 70) continue;
      const yawT = Math.atan2(-dx, -dz), pitchT = Math.atan2(dy, hd);
      const err = Math.hypot(angleDiff(P.yaw, yawT) * Math.cos(P.pitch), pitchT - P.pitch);
      // cone roughly a body-width either side, but never tiny far away or huge up close
      const cone = clamp(Math.atan(0.8 / dist), 0.045, 0.15);
      const score = err / cone;
      if (score < 1 && (!best || score < best.score)) best = { e, yawT, pitchT, score, tx, ty, tz };
    }
    // line of sight, checked a few times a second for the current target
    if (best) {
      this.losT -= dt;
      if (this.losFor !== best.e || this.losT <= 0) {
        this.losFor = best.e; this.losT = 0.12;
        this.losOk = g.lineClear(eye, new V3(best.tx, best.ty, best.tz));
      }
      if (!this.losOk) best = null;
    }
    return best;
  },

  // Called before the player's look input is applied. Returns a sensitivity multiplier.
  before(g, dt) {
    const ads = g.arsenal.adsT > 0.5;
    this.adsT = ads ? (this.wasAds ? this.adsT + dt : 0) : 0;
    this.wasAds = ads;
    if (!this.enabled(g) || g.player.dead) { this.target = null; return 1; }
    this.target = this.find(g, dt);
    if (!this.target) return 1;
    // slow down most when right on target
    return lerp(0.55, 1, smooth(this.target.score));
  },

  // Called after look input: gently rotate toward the target.
  after(g, dt, inp) {
    const t = this.target, P = g.player;
    if (!t) return;
    const ads = g.arsenal.adsT > 0.5;
    const turning = Math.abs(inp.mdx) + Math.abs(inp.mdy) > 0.5;
    const moving = Math.hypot(P.vel.x, P.vel.z) > 0.6;
    const firing = inp.mouse[0];
    let rate = 0;
    if (ads && this.adsT < 0.3) rate = 9;          // the moment you aim down sights
    else if (ads) rate = 3.2;
    else if (turning || moving || firing) rate = 2.0;
    if (!rate) return;
    const k = (1 - Math.exp(-rate * dt)) * (1 - 0.5 * t.score);
    P.yaw += angleDiff(P.yaw, t.yawT) * k;
    P.pitch += (t.pitchT - P.pitch) * k;
  },
};
