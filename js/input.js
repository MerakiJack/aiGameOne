import './stats.js';   // load order: see main.js
import { Settings } from './settings.js';
// Keyboard and mouse. Physical keys are translated through the player's bindings (Settings) into
// the default key codes the game logic reads; touch and controller input write those codes directly.
// Fire and aim can also sit on keys (for trackpads, where a right-button hold can't be combined
// with looking): those keys drive the same mouse[] flags the buttons do.

const KEY_BUTTON = { ActFire: 0, ActAim: 2 }; // logical key code -> mouse button it stands in for
const WHEEL_GAP = 180, WHEEL_REPEAT = 350;   // ms

export class Input {
  constructor(game) {
    this.g = game;
    this.keys = new Set(); this.pressed = new Set();
    this.mouse = [false, false, false]; this.mousePressed = [false, false, false];
    this.mdx = 0; this.mdy = 0; this.wheel = 0;
    this.wheelAt = -1e9; this.wheelStepAt = -1e9; // last wheel event / last weapon step (ms)
    this.moveX = 0; this.moveY = 0; this.touchSprint = false; // analog stick (touch / controller)
    addEventListener('keydown', e => {
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code) && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) e.preventDefault();
      const c = Settings.logical(e.code);
      if (!c) return;
      const b = KEY_BUTTON[c];
      if (b !== undefined && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) {
        e.preventDefault(); // Alt would otherwise open the browser menu on some systems
        if (!this.keys.has(c)) this.buttonDown(b);
      }
      if (!this.keys.has(c)) this.pressed.add(c);
      this.keys.add(c);
    });
    addEventListener('keyup', e => {
      const c = Settings.logical(e.code);
      if (c && this.keys.has(c) && KEY_BUTTON[c] !== undefined) this.buttonUp(KEY_BUTTON[c]);
      if (c) this.keys.delete(c);
      this.keys.delete(e.code);
    });
    addEventListener('mousedown', e => { if (e.button <= 2) this.buttonDown(e.button); });
    addEventListener('mouseup', e => { if (e.button <= 2) this.buttonUp(e.button); });
    addEventListener('mousemove', e => {
      if (this.g.state !== 'playing') return;
      // ignore the occasional huge spike some browsers emit on lock
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mdx += e.movementX; this.mdy += e.movementY;
    });
    addEventListener('wheel', e => this.onWheel(e), { passive: true });
    addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('blur', () => { this.keys.clear(); this.mouse.fill(false); });
  }
  buttonDown(b) {
    this.mousePressed[b] = true;
    // aim can be hold or toggle
    if (b === 2 && Settings.data.toggleAds) { if (this.g.state === 'playing') this.mouse[2] = !this.mouse[2]; return; }
    this.mouse[b] = true;
  }
  buttonUp(b) { if (!(b === 2 && Settings.data.toggleAds)) this.mouse[b] = false; }
  // One weapon step per scroll gesture. A trackpad swipe is a long stream of small events with an
  // inertia tail, so counting events (as a notched wheel invites) would spin through every weapon.
  // A gesture is a run of events with no WHEEL_GAP pause; a wheel that keeps turning hard steps
  // again every WHEEL_REPEAT.
  onWheel(e) {
    if (e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // pinch-zoom, sideways swipe
    const t = e.timeStamp, px = Math.abs(e.deltaY) * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1);
    const fresh = t - this.wheelAt > WHEEL_GAP;
    this.wheelAt = t;
    if (!Settings.data.wheelSwitch) return;
    if (!fresh && !(px >= 50 && t - this.wheelStepAt > WHEEL_REPEAT)) return;
    this.wheelStepAt = t;
    this.wheel = Math.sign(e.deltaY);
  }
  key(c) { return this.keys.has(c); }
  endFrame() { this.pressed.clear(); this.mousePressed.fill(false); this.mdx = this.mdy = 0; this.wheel = 0; }
}
