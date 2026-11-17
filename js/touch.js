import './coop.js';   // load order: see main.js
import { Survivor } from './survivors.js';
import { Screens } from './screens.js';
import { Op } from './operator.js';
// Touch controls for phones and tablets: floating move stick, drag-to-look,
// and on-screen buttons that feed the same Input object the keyboard/mouse use.

export const IS_TOUCH = (() => {
  try {
    return matchMedia('(hover: none) and (pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
  } catch (e) { return false; }
})();
export const IS_STANDALONE = (() => {
  try {
    return !!navigator.standalone || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;
  } catch (e) { return false; }
})();
if (IS_TOUCH) document.documentElement.classList.add('touch');
if (IS_STANDALONE) document.documentElement.classList.add('standalone');

// Stop iOS pinch-zoom, double-tap zoom and long-press callouts anywhere in the page.
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault());

export class TouchControls {
  constructor(game) {
    this.g = game;
    this.inp = game.input;
    this.root = document.getElementById('touch');
    this.stickBase = document.getElementById('stickBase');
    this.stickKnob = document.getElementById('stickKnob');
    this.R = 56;              // stick radius in CSS px
    this.lookScale = 1.35;    // touch px -> "mouse" px
    this.tapMs = 350;         // a touch shorter than this, without dragging, counts as a tap (fire)
    this.autoDelay = 0.25;    // crosshair must rest on a hostile this long before auto-fire starts
    this.autoGrace = 0.12;    // brief flicks off target (recoil) don't break the lock
    this.confirmMs = 1800;    // second tap within this long confirms firing on a non-hostile NPC
    this.onT = 0; this.offT = 0; this.tapShots = 0;
    this.stick = null;        // { id, x0, y0 }
    this.looks = new Map();   // pointerId -> { x, y }
    this.ads = false;
    this.sprintLatched = false;

    // Swallow native touch behaviour (scroll, zoom, emulated mouse events) on the play layer.
    const block = e => { if (e.cancelable) e.preventDefault(); };
    for (const t of ['touchstart', 'touchmove', 'touchend']) this.root.addEventListener(t, block, { passive: false });

    this.root.addEventListener('pointerdown', e => this.onDown(e));
    this.root.addEventListener('pointermove', e => this.onMove(e));
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) this.root.addEventListener(t, e => this.onUp(e));

    this.btns = {};
    for (const b of this.root.querySelectorAll('.tbtn')) this.btns[b.dataset.act] = b;
  }

  onDown(e) {
    const btn = e.target.closest && e.target.closest('.tbtn');
    try { this.root.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (btn) { this.pressButton(btn, e); return; }
    const inp = this.inp;
    if (e.clientX < innerWidth * 0.42 && !this.stick) {
      this.stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY };
      this.stickBase.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      this.stickKnob.style.transform = 'translate(0px, 0px)';
      this.stickBase.classList.add('on');
      inp.moveX = inp.moveY = 0;
    } else {
      this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY, fire: false, t: performance.now(), moved: 0 });
    }
  }

  onMove(e) {
    const inp = this.inp;
    if (this.stick && e.pointerId === this.stick.id) {
      let dx = e.clientX - this.stick.x0, dy = e.clientY - this.stick.y0;
      const d = Math.hypot(dx, dy), R = this.R;
      // drag well past the ring and the stick follows the finger
      if (d > R * 1.6) {
        const k = (d - R * 1.6) / d;
        this.stick.x0 += dx * k; this.stick.y0 += dy * k;
        dx -= dx * k; dy -= dy * k;
        this.stickBase.style.transform = `translate(${this.stick.x0}px, ${this.stick.y0}px)`;
      }
      const dd = Math.hypot(dx, dy);
      const c = dd > R ? R / dd : 1;
      const kx = dx * c, ky = dy * c;
      this.stickKnob.style.transform = `translate(${kx}px, ${ky}px)`;
      inp.moveX = kx / R; inp.moveY = -ky / R;
      // push the stick up past the ring to sprint
      const sprint = -dy > R * 1.15 && Math.abs(dx) < -dy * 0.75;
      inp.touchSprint = sprint;
      if (sprint && this.ads) this.setAds(false);
      this.stickBase.classList.toggle('sprint', sprint);
      return;
    }
    const l = this.looks.get(e.pointerId);
    if (l) {
      inp.mdx += (e.clientX - l.x) * this.lookScale;
      inp.mdy += (e.clientY - l.y) * this.lookScale;
      l.moved += Math.abs(e.clientX - l.x) + Math.abs(e.clientY - l.y);
      l.x = e.clientX; l.y = e.clientY;
    }
  }

  // a button that acts while it's held (lean)
  holdKey(code, id, btn) { this.held = this.held || new Map(); this.held.set(id, { code, btn }); this.inp.keys.add(code); btn.classList.add('down'); }

  onUp(e) {
    const inp = this.inp;
    const h = this.held && this.held.get(e.pointerId);
    if (h) { inp.keys.delete(h.code); h.btn.classList.remove('down'); this.held.delete(e.pointerId); }
    if (this.stick && e.pointerId === this.stick.id) {
      this.stick = null; inp.moveX = inp.moveY = 0; inp.touchSprint = false;
      this.stickBase.classList.remove('on', 'sprint');
    }
    const l = this.looks.get(e.pointerId);
    if (l) {
      // a quick tap (no drag) on the look side of the screen fires one shot at whatever is aimed at
      if (e.type === 'pointerup' && l.moved < 12 && performance.now() - l.t < this.tapMs) this.tapFire();
      this.looks.delete(e.pointerId);
    }
  }

  pressButton(btn, e) {
    const inp = this.inp, act = btn.dataset.act;
    const tap = code => { inp.pressed.add(code); };
    btn.classList.add('flash');
    setTimeout(() => btn.classList.remove('flash'), 120);
    switch (act) {
      case 'reload': tap('KeyR'); break;
      case 'ads': this.setAds(!this.ads); break;
      case 'jump': tap('Space'); break;
      case 'swap': tap('KeyQ'); break;
      case 'strike': tap('KeyF'); break;
      case 'use': tap('KeyE'); break;
      case 'heal': tap('KeyH'); break;
      case 'field': tap('KeyN'); break;
      case 'nade': tap('KeyG'); break;
      case 'nadetype': tap('KeyB'); break;
      case 'melee': tap('KeyV'); break;
      case 'crouch': tap('KeyC'); break;
      case 'leanl': this.holdKey('KeyZ', e.pointerId, btn); break;
      case 'leanr': this.holdKey('KeyX', e.pointerId, btn); break;
      case 'map': Screens.toggleMap(); break;
      case 'bag': Screens.toggleInventory(); break;
      case 'pause': this.g.pause(); break;
    }
  }

  // Tap to fire. Aimed at a survivor who isn't hostile, the first tap only asks for
  // confirmation, so a stray tap while looking around can't start a fight.
  tapFire() {
    const g = this.g, now = performance.now();
    const t = g.state === 'playing' ? g.crosshairTarget(true) : null;
    if (t instanceof Survivor && !t.hostile && !(this.confirm === t && now - this.confirmAt < this.confirmMs)) {
      this.confirm = t; this.confirmAt = now;
      g.hud.popup(`TAP AGAIN TO FIRE ON ${t.isGuard ? 'THE RUST DOGS' : t.def.name.toUpperCase()}`, 'warn');
      return;
    }
    this.confirm = null;
    this.tapShots++;
  }

  setAds(on) {
    this.ads = on;
    this.btns.ads && this.btns.ads.classList.toggle('active', on);
  }

  reset() {
    const inp = this.inp;
    this.stick = null; this.looks.clear(); this.setAds(false);
    if (this.held) { for (const h of this.held.values()) inp.keys.delete(h.code); this.held.clear(); }
    this.onT = 0; this.offT = 0; this.tapShots = 0;
    inp.moveX = inp.moveY = 0; inp.touchSprint = false;
    this.stickBase.classList.remove('on', 'sprint');
    for (const b of Object.values(this.btns)) b.classList.remove('down');
  }

  // called once per frame before the player/weapons read input
  frame(dt) {
    const g = this.g, inp = this.inp, P = g.player, A = g.arsenal;
    inp.mouse[2] = this.ads;
    // auto-fire: only at hostiles, and only once the crosshair has rested on one briefly
    const tgt = P.dead ? null : g.crosshairTarget();
    if (tgt) { this.onT += dt; this.offT = 0; }
    else { this.offT += dt; if (this.offT > this.autoGrace) this.onT = 0; }
    const auto = this.onT >= this.autoDelay;
    g.hud.el.crosshair.classList.toggle('lock', !!tgt);
    let held = auto, press = auto && !A.reloading && A.w.mag > 0; // semi-auto weapons need a "press" per shot
    if (this.tapShots > 0) { this.tapShots--; held = true; press = true; }
    inp.mouse[0] = held;
    if (press) inp.mousePressed[0] = true;
    // context buttons
    const rs = g.level.resupply;
    const canUse = g.mode === 'raid' ? !!g.interactTarget : !!g.gunOffer || Math.hypot(P.pos.x - rs.x, P.pos.z - rs.z) < 2.6 && g.resupplyCd <= 0;
    this.btns.use.classList.toggle('show', canUse);
    this.btns.heal.classList.toggle('show', g.mode === 'raid' && !!g.raid.bag.medkit && P.health < P.maxHealth - 5);
    this.btns.strike.classList.toggle('show', g.airstrikes > 0);
    if (this.btns.field) this.btns.field.classList.toggle('show', g.mode === 'raid' && Op.has('fo1') && !(g.raid.fieldT > 0));
  }
}
