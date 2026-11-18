import './touch.js';   // load order: see main.js
import { clamp } from './util.js';
import { Settings, SettingsUI } from './settings.js';
import { Screens } from './screens.js';
import { IS_TOUCH } from './touch.js';
import { Op } from './operator.js';
import { Loot } from './loot.js';
// Controller support through the browser Gamepad API (Xbox, PlayStation, Steam Deck, clip-on
// phone pads: anything that reports the "standard" layout). In a raid the pad feeds the same
// Input object the keyboard, mouse and touch controls use. In menus it moves a focus ring.
//
//   Left stick   move (click: sprint)      Right stick  look (click: melee)
//   RT fire      LT aim                    RB grenade   LB airstrike
//   A jump       B crouch / slide          X use, or reload when there's nothing to use
//   Y switch weapon                        D-pad up: medkit   D-pad down: reload
//   Start pause                            Back: skip the tutorial

export const Pad = {
  active: false,      // the pad was the last thing the player used (prompts show pad buttons)
  connected: false,
  prev: [], focus: null, navT: 0, sprint: false,
  DEAD: 0.16,

  pad() {
    if (!navigator.getGamepads) return null;
    const list = navigator.getGamepads();
    for (const p of list) if (p && p.connected && p.mapping === 'standard') return p;
    for (const p of list) if (p && p.connected && p.buttons.length >= 10) return p;
    return null;
  },
  axis(v) { const a = Math.abs(v); return a < this.DEAD ? 0 : Math.sign(v) * (a - this.DEAD) / (1 - this.DEAD); },
  rumble(strong, weak, ms) {
    const p = this.active && this.pad();
    try { if (p && p.vibrationActuator && p.vibrationActuator.playEffect) p.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }); } catch (e) { /* ignore */ }
  },

  // once per frame, before the game reads input
  update(g, dt) {
    const p = this.pad();
    if (!p) { if (this.connected) { this.connected = false; this.active = false; this.clearFocus(); } return; }
    if (!this.connected) { this.connected = true; }
    const b = p.buttons.map(x => x.pressed || x.value > 0.5), B = Settings.pad;
    const hit = (i) => b[i] && !this.prev[i];
    // a button being chosen on the SETTINGS screen goes there and nowhere else
    if (SettingsUI.padCapture(b, this.prev)) { this.prev = b; return; }
    const lx = this.axis(p.axes[0] || 0), ly = this.axis(p.axes[1] || 0), rx = this.axis(p.axes[2] || 0), ry = this.axis(p.axes[3] || 0);
    if (b.some((v, i) => v && !this.prev[i]) || lx || ly || rx || ry) { if (!this.active) { this.active = true; document.documentElement.classList.add('pad'); g.hud.lastPrompt = null; } }
    const inp = g.input;

    if (g.state === 'playing' && !g.player.dead && !g.looting) {
      this.clearFocus();
      // move and look
      inp.moveX = clamp(inp.moveX + lx, -1, 1); inp.moveY = clamp(inp.moveY - ly, -1, 1);
      this.padMove = true;
      const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.7);
      const speed = 620 * dt * (g.settings.padSens || 1);          // pixels of "mouse" per frame at full tilt
      inp.mdx += curve(rx) * speed; inp.mdy += curve(ry) * speed * 0.7;
      // sprint: click the stick, stays on while pushing forward
      if (hit(B.sprint)) this.sprint = true;
      if (ly > -0.5) this.sprint = false;
      inp.touchSprint = this.sprint;
      // triggers
      if (b[B.fire]) { inp.mouse[0] = true; if (!this.prev[B.fire]) inp.mousePressed[0] = true; } else if (this.prev[B.fire]) inp.mouse[0] = false;
      if (g.settings.toggleAds) { if (hit(B.ads)) inp.mouse[2] = !inp.mouse[2]; } else if (b[B.ads]) inp.mouse[2] = true; else if (this.prev[B.ads]) inp.mouse[2] = false;
      // buttons
      const tap = (c) => inp.pressed.add(c);
      if (hit(B.jump)) tap('Space');
      if (hit(B.crouch)) tap('KeyC');
      if (hit(B.use)) {
        const rs = g.level.resupply, P = g.player;
        const usable = !!g.nearGun() || (g.mode === 'raid' ? !!(g.interactTarget && !g.interactTarget.passive) : !!g.gunOffer || (Math.hypot(P.pos.x - rs.x, P.pos.z - rs.z) < 2.6 && g.resupplyCd <= 0));
        tap(usable ? 'KeyE' : 'KeyR');
      }
      if (hit(B.nextWeapon)) tap('KeyQ');
      if (hit(B.grenade)) tap('KeyG');
      if (hit(B.airstrike)) tap(g.airstrikes > 0 || !Op.has('fo1') ? 'KeyF' : 'KeyN');   // LB: airstrike, or the drone when there's none
      if (hit(B.melee)) tap('KeyV');
      if (hit(B.medkit)) tap('KeyH');
      if (hit(B.reload)) tap('KeyR');
      if (hit(B.nadeType)) tap('KeyB');
      if (hit(B.map)) Screens.toggleMap();
      if (hit(B.skip)) tap('KeyT');
      if (hit(B.pause)) g.pause();
    } else {
      if (this.padMove) { this.padMove = false; inp.touchSprint = false; }
      this.menu(g, dt, b, hit, lx, ly);
    }
    this.prev = b;
  },

  // ---- menus: a focus ring over the buttons of whichever screen is on top ----
  screen(g) {
    for (const id of ['settings', 'newWorld', 'coop', 'worlds', 'records', 'debrief', 'lootScreen', 'inventory', 'mapScreen', 'talk', 'ending', 'pause', 'gameover', 'hub', 'menu']) { const el = document.getElementById(id); if (el && el.classList.contains('show')) return el; }
    return null;
  },
  items(root) {
    return [...root.querySelectorAll('button, input[type=checkbox], input[type=range]')].filter(e => !e.disabled && e.offsetParent !== null);
  },
  clearFocus() { if (this.focus) { this.focus.classList.remove('padFocus'); this.focus = null; } },
  setFocus(el) {
    this.clearFocus();
    this.focus = el;
    if (el) { el.classList.add('padFocus'); if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
  },
  menu(g, dt, b, hit, lx, ly) {
    if (!this.active) return;
    const root = this.screen(g);
    if (!root) { this.clearFocus(); if (g.state === 'paused' && hit(9)) g.resume(); return; }
    const items = this.items(root);
    if (!items.length) return;
    if (!this.focus || !items.includes(this.focus)) this.setFocus(root.querySelector('#hubDeploy, #resumeBtn, #endContinue') && items.includes(root.querySelector('#hubDeploy, #resumeBtn, #endContinue')) ? root.querySelector('#hubDeploy, #resumeBtn, #endContinue') : items[0]);
    // step with the d-pad or stick (with repeat)
    let dir = (b[13] || b[15] || ly > 0.6 || lx > 0.6 ? 1 : 0) - (b[12] || b[14] || ly < -0.6 || lx < -0.6 ? 1 : 0);
    const range = this.focus && this.focus.type === 'range';
    if (range && (b[14] || b[15] || Math.abs(lx) > 0.6) && !(b[12] || b[13] || Math.abs(ly) > 0.6)) {
      // left/right on a slider changes its value
      this.navT -= dt;
      if (this.navT <= 0) {
        this.navT = 0.08;
        const el = this.focus, step = (+el.step || 0.05) * (b[15] || lx > 0.6 ? 1 : -1);
        el.value = clamp(+el.value + step, +el.min, +el.max); el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      dir = 0;
    } else if (dir) {
      this.navT -= dt;
      if (this.navT <= 0) {
        this.navT = this.moved ? 0.11 : 0.3; this.moved = true;
        const i = items.indexOf(this.focus);
        this.setFocus(items[(i + dir + items.length) % items.length]);
      }
    } else { this.navT = 0; this.moved = false; }
    if (hit(0) && this.focus) this.focus.click();
    if (hit(3) && root.id === 'talk') { const m = document.getElementById('talkMic'); if (m && m.offsetParent !== null) m.click(); }   // Y: speak your line
    if (hit(1)) {   // back
      if (root.id === 'pause') g.resume();
      else if (root.id === 'settings') SettingsUI.close();
      else if (root.id === 'inventory' || root.id === 'mapScreen') Screens.closePlayScreens();
      else if (root.id === 'lootScreen') Loot.close(g);
      else if (root.id === 'talk') g.dialogue.close();
      else if (root.id === 'hub') g.toMenu();
    }
    if (hit(9) && root.id === 'pause') g.resume();
  },
};

// the right words for "use" on whatever the player is holding
export function useHint() { return IS_TOUCH && !Pad.active ? 'TAP <b>USE</b>' : `PRESS <b>${Settings.hint('use')}</b>`; }
