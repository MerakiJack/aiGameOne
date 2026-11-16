import './stats.js';   // load order: see main.js
import { Settings } from './settings.js';
// Keyboard and mouse. Physical keys are translated through the player's bindings (Settings) into
// the default key codes the game logic reads; touch and controller input write those codes directly.

export class Input {
  constructor(game) {
    this.g = game;
    this.keys = new Set(); this.pressed = new Set();
    this.mouse = [false, false, false]; this.mousePressed = [false, false, false];
    this.mdx = 0; this.mdy = 0; this.wheel = 0;
    this.moveX = 0; this.moveY = 0; this.touchSprint = false; // analog stick (touch / controller)
    addEventListener('keydown', e => {
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code) && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) e.preventDefault();
      const c = Settings.logical(e.code);
      if (!c) return;
      if (!this.keys.has(c)) this.pressed.add(c);
      this.keys.add(c);
    });
    addEventListener('keyup', e => { const c = Settings.logical(e.code); if (c) this.keys.delete(c); this.keys.delete(e.code); });
    addEventListener('mousedown', e => {
      if (e.button > 2) return;
      this.mousePressed[e.button] = true;
      // aim can be hold or toggle
      if (e.button === 2 && Settings.data.toggleAds) { if (this.g.state === 'playing') this.mouse[2] = !this.mouse[2]; return; }
      this.mouse[e.button] = true;
    });
    addEventListener('mouseup', e => { if (e.button <= 2 && !(e.button === 2 && Settings.data.toggleAds)) this.mouse[e.button] = false; });
    addEventListener('mousemove', e => {
      if (this.g.state !== 'playing') return;
      // ignore the occasional huge spike some browsers emit on lock
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mdx += e.movementX; this.mdy += e.movementY;
    });
    addEventListener('wheel', e => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('blur', () => { this.keys.clear(); this.mouse.fill(false); });
  }
  key(c) { return this.keys.has(c); }
  endFrame() { this.pressed.clear(); this.mousePressed.fill(false); this.mdx = this.mdy = 0; this.wheel = 0; }
}
