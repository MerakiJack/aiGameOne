import './util.js';   // load order: see main.js
import { IS_TOUCH } from './touch.js';
import { Pad } from './gamepad.js';
import { AimAssist } from './aimassist.js';
import { Stats } from './stats.js';
// Player settings: one saved object, the key and controller bindings, and the SETTINGS screen
// (reachable from the main menu and from the pause menu).

export const DIFFICULTY = {
  recruit:  { name: 'RECRUIT',  dmg: 0.65, acc: 0.88, regenDelay: 2.8, regen: 46, loot: 1.0, xp: 0.8,  desc: 'Raiders hit softer and miss more. Health comes back quickly.' },
  veteran:  { name: 'VETERAN',  dmg: 1.0,  acc: 1.0,  regenDelay: 3.6, regen: 38, loot: 1.0, xp: 1.0,  desc: 'The game as designed.' },
  hardcore: { name: 'HARDCORE', dmg: 1.4,  acc: 1.1,  regenDelay: 6.0, regen: 22, loot: 1.15, xp: 1.4, desc: 'Raiders hit hard and health comes back slowly. Crates hold a little more.' },
};

// action -> [label, default key]. Game code reads the DEFAULT key code; a rebound physical key is
// translated to it when the key event arrives, so touch and controller input need no changes.
export const ACTIONS = {
  forward: ['Move forward', 'KeyW'], back: ['Move back', 'KeyS'], left: ['Move left', 'KeyA'], right: ['Move right', 'KeyD'],
  sprint: ['Sprint', 'ShiftLeft'], crouch: ['Crouch / slide', 'KeyC'], jump: ['Jump / climb over', 'Space'],
  leanL: ['Lean left', 'KeyZ'], leanR: ['Lean right', 'KeyX'],
  reload: ['Reload', 'KeyR'], nextWeapon: ['Next weapon', 'KeyQ'], melee: ['Melee / takedown', 'KeyV'],
  grenade: ['Throw grenade', 'KeyG'], nadeType: ['Change grenade type', 'KeyB'], airstrike: ['Call airstrike', 'KeyF'],
  use: ['Use / talk / search', 'KeyE'], medkit: ['Use medkit', 'KeyH'], plate: ['Fit armour plate', 'KeyJ'], field: ['Field upgrade (drone)', 'KeyN'],
  inventory: ['Inventory', 'Tab'], map: ['Map', 'KeyM'], inspect: ['Inspect weapon', 'KeyY'],
  pause: ['Pause', 'KeyP'], skip: ['Skip tutorial', 'KeyT'],
  // key stand-ins for the mouse buttons, unbound by default: 'Act…' is a code no physical key sends
  fire: ['Fire (key)', 'ActFire'], ads: ['Aim (key)', 'ActAim'],
};
// one click in SETTINGS -> CONTROLS for laptop trackpads: a two-finger (right) click can't be held
// while looking, and a two-finger swipe scrolls, so aim goes on a key as a toggle and the wheel is off
export const TRACKPAD_PRESET = { toggleAds: true, wheelSwitch: false, adsKey: 'AltLeft' };
// controller: action -> [label, default button index in the standard mapping]
export const PAD_ACTIONS = {
  jump: ['Jump / climb over', 0], crouch: ['Crouch / slide', 1], use: ['Use, or reload', 2], nextWeapon: ['Next weapon', 3],
  airstrike: ['Airstrike', 4], grenade: ['Grenade', 5], ads: ['Aim', 6], fire: ['Fire', 7], skip: ['Skip tutorial', 8], pause: ['Pause', 9],
  sprint: ['Sprint', 10], melee: ['Melee / takedown', 11], medkit: ['Medkit', 12], reload: ['Reload', 13], nadeType: ['Change grenade type', 14], map: ['Map', 15],
};
export const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'BACK', 'START', 'L-STICK', 'R-STICK', 'D-UP', 'D-DOWN', 'D-LEFT', 'D-RIGHT'];

export const Settings = {
  KEY: 'iv_settings',
  DEFAULTS: {
    sens: 1, vol: 0.7, volMusic: 0.6, volSfx: 1, volVoice: 1, fov: 78, invertY: false, quality: 'auto', artStyle: 'realistic',
    padSens: 1, difficulty: 'veteran', toggleAds: false, holdCrouch: false, wheelSwitch: true,
    colorblind: false, subScale: 1, reduceShake: false, reduceFlash: false, music: true,
  },
  data: null, binds: {}, pad: {}, listeners: [],

  load() {
    this.data = Object.assign({}, this.DEFAULTS);
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(this.KEY) || '{}') || {}; } catch (e) { /* ignore */ }
    Object.assign(this.data, saved);
    this.binds = {}; this.pad = {};
    for (const a in ACTIONS) this.binds[a] = (saved.binds && typeof saved.binds[a] === 'string') ? saved.binds[a] : ACTIONS[a][1];
    for (const a in PAD_ACTIONS) this.pad[a] = (saved.padBinds && Number.isInteger(saved.padBinds[a])) ? saved.padBinds[a] : PAD_ACTIONS[a][1];
    if (!DIFFICULTY[this.data.difficulty]) this.data.difficulty = 'veteran';
    if (this.data.artStyle !== 'anime') this.data.artStyle = 'realistic';
    this.remap();
    return this.data;
  },
  save() {
    this.data.binds = this.binds; this.data.padBinds = this.pad;
    try { localStorage.setItem(this.KEY, JSON.stringify(this.data)); } catch (e) { /* ignore */ }
  },
  set(k, v) { this.data[k] = v; this.save(); this.apply(k); },
  onChange(fn) { this.listeners.push(fn); },
  apply(k) { for (const fn of this.listeners) fn(k, this.data); },

  // ---- keyboard bindings ----
  remap() {
    this.toLogical = {}; this.defaults = {};
    for (const a in ACTIONS) this.defaults[ACTIONS[a][1]] = a;
    for (const a in ACTIONS) this.toLogical[this.binds[a]] = ACTIONS[a][1];
  },
  // the code the game should see for a physical key (null: this key's default action moved elsewhere)
  logical(code) {
    if (this.toLogical[code]) return this.toLogical[code];
    if (this.defaults[code]) return null;
    return code;
  },
  bind(action, code) {
    // a key can only do one thing: whoever had it gets this action's old key
    const other = Object.keys(this.binds).find(a => a !== action && this.binds[a] === code);
    // (fire and aim may have no key to hand over: then the other action is left unbound)
    if (other) this.binds[other] = this.binds[action].startsWith('Act') ? '' : this.binds[action];
    this.binds[action] = code;
    this.remap(); this.save();
  },
  bindPad(action, btn) {
    const other = Object.keys(this.pad).find(a => a !== action && this.pad[a] === btn);
    if (other) this.pad[other] = this.pad[action];
    this.pad[action] = btn; this.save();
  },
  // take an action's key away (only fire and aim start without one)
  unbind(action) { this.binds[action] = ACTIONS[action][1]; this.remap(); this.save(); },
  trackpadPreset() {
    this.bind('ads', TRACKPAD_PRESET.adsKey);
    this.set('toggleAds', TRACKPAD_PRESET.toggleAds); this.set('wheelSwitch', TRACKPAD_PRESET.wheelSwitch);
  },
  trackpadOn() { return this.data.toggleAds === TRACKPAD_PRESET.toggleAds && this.data.wheelSwitch === TRACKPAD_PRESET.wheelSwitch && !this.binds.ads.startsWith('Act'); },
  resetBinds() {
    for (const a in ACTIONS) this.binds[a] = ACTIONS[a][1];
    for (const a in PAD_ACTIONS) this.pad[a] = PAD_ACTIONS[a][1];
    this.remap(); this.save();
  },
  keyName(code) {
    if (!code || code.startsWith('Act')) return '—';
    return code.replace(/^Key/, '').replace(/^Digit/, '').replace('ShiftLeft', 'L-SHIFT').replace('ShiftRight', 'R-SHIFT').replace('ControlLeft', 'L-CTRL').replace('ControlRight', 'R-CTRL')
      .replace('AltLeft', 'L-ALT').replace('AltRight', 'R-ALT').replace(/^Arrow/, '').toUpperCase();
  },
  // label for prompts: the key (or controller button) currently bound to an action
  hint(action) {
    if (typeof Pad !== 'undefined' && Pad.active && this.pad[action] !== undefined) return PAD_NAMES[this.pad[action]] || '?';
    return this.keyName(this.binds[action]);
  },
  diff() { return DIFFICULTY[this.data.difficulty] || DIFFICULTY.veteran; },
};
Settings.load();

// ------------------------------------------------------------------ the SETTINGS screen
export const SettingsUI = {
  tab: 'game', from: null, capture: null,
  TABS: [['game', 'GAME'], ['controls', 'CONTROLS'], ['audio', 'AUDIO'], ['video', 'VIDEO'], ['access', 'ACCESSIBILITY']],

  init(game) {
    this.g = game;
    const el = document.getElementById('settings');
    el.addEventListener('click', (ev) => this.click(ev));
    el.addEventListener('input', (ev) => this.input(ev));
    // key capture for rebinding (capture phase so the game never sees the key)
    addEventListener('keydown', (e) => {
      if (!this.capture || this.capture.pad) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const act = this.capture.action;
      if ((e.code === 'Backspace' || e.code === 'Delete') && ACTIONS[act][1].startsWith('Act')) Settings.unbind(act);
      else if (e.code !== 'Escape') Settings.bind(act, e.code);
      this.capture = null; this.render();
    }, true);
  },
  open(from) {
    this.from = from || (this.g.state === 'paused' ? 'pause' : 'menu');
    this.g.hideOverlays();
    document.getElementById('settings').classList.add('show');
    this.render();
  },
  close() {
    this.capture = null;
    document.getElementById('settings').classList.remove('show');
    if (this.from) document.getElementById(this.from).classList.add('show');
  },
  isOpen() { return document.getElementById('settings').classList.contains('show'); },

  // called every frame while open: a controller button being captured for a rebind
  padCapture(buttons, prev) {
    if (!this.capture || !this.capture.pad) return false;
    const i = buttons.findIndex((b, k) => b && !prev[k]);
    if (i < 0) return true;
    if (this.capture.armed) { Settings.bindPad(this.capture.action, i); this.capture = null; this.render(); }
    return true;
  },

  row(label, control, hint = '') { return `<div class="setRow"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span><div>${control}</div></div>`; },
  slider(k, min, max, step, fmt) { const v = Settings.data[k]; return `<input type="range" data-set="${k}" min="${min}" max="${max}" step="${step}" value="${v}"><b data-val="${k}">${fmt(v)}</b>`; },
  check(k) { return `<input type="checkbox" data-set="${k}" ${Settings.data[k] ? 'checked' : ''}>`; },
  cycle(k, opts) { const cur = opts.find(o => o[0] === Settings.data[k]) || opts[0]; return `<button class="small ghost" data-cycle="${k}" data-opts="${opts.map(o => o[0]).join(',')}">${cur[1]}</button>`; },

  render() {
    const S = Settings, d = S.data, pct = v => Math.round(v * 100) + '%';
    const tabs = this.TABS.map(([id, name]) => `<button class="small ${this.tab === id ? '' : 'ghost'}" data-tab="${id}">${name}</button>`).join('');
    let body = '';
    if (this.tab === 'game') {
      const D = S.diff();
      body = this.row('DIFFICULTY', this.cycle('difficulty', Object.entries(DIFFICULTY).map(([k, v]) => [k, v.name])), `${D.desc} Applies to Survival and to new worlds; a world keeps the difficulty it was started on.`)
        + this.row(IS_TOUCH ? 'LOOK SENSITIVITY' : 'MOUSE SENSITIVITY', this.slider('sens', 0.2, 3, 0.05, v => (+v).toFixed(2)))
        + this.row('CONTROLLER SENSITIVITY', this.slider('padSens', 0.3, 2.5, 0.05, v => (+v).toFixed(2)))
        + this.row('INVERT LOOK (Y AXIS)', this.check('invertY'))
        + this.row('AIM ASSIST', `<input type="checkbox" data-set="aimAssist" ${AimAssist.enabled(this.g) ? 'checked' : ''}>`, 'On by default on phones and with a controller.')
        + this.row('SHOW PERFORMANCE STATS', `<input type="checkbox" data-set="showStats" ${Stats.enabled(this.g) ? 'checked' : ''}>`);
    } else if (this.tab === 'controls') {
      const keys = Object.entries(ACTIONS).map(([a, [label]]) => {
        const cap = this.capture && !this.capture.pad && this.capture.action === a;
        return `<div class="bindRow"><span>${label}</span><button class="small ${cap ? '' : 'ghost'}" data-bind="${a}">${cap ? 'PRESS A KEY…' : S.keyName(S.binds[a])}</button></div>`;
      }).join('');
      const pads = Object.entries(PAD_ACTIONS).map(([a, [label]]) => {
        const cap = this.capture && this.capture.pad && this.capture.action === a;
        return `<div class="bindRow"><span>${label}</span><button class="small ${cap ? '' : 'ghost'}" data-padbind="${a}">${cap ? 'PRESS A BUTTON…' : PAD_NAMES[S.pad[a]] || 'BTN ' + S.pad[a]}</button></div>`;
      }).join('');
      body = this.row('TRACKPAD', `<button class="small ${S.trackpadOn() ? '' : 'ghost'}" data-trackpad>${S.trackpadOn() ? 'PRESET APPLIED' : 'APPLY PRESET'}</button>`, `For a laptop trackpad: aim moves to ${S.keyName(TRACKPAD_PRESET.adsKey)} as a toggle and scrolling no longer switches weapon. Fire stays on click (press, don't tap).`)
        + this.row('HOLD TO AIM', `<button class="small ghost" data-toggle="toggleAds">${d.toggleAds ? 'TOGGLE' : 'HOLD'}</button>`, 'Hold: aim while the button is down. Toggle: press once to aim, again to stop.')
        + this.row('CROUCH', `<button class="small ghost" data-toggle="holdCrouch">${d.holdCrouch ? 'HOLD' : 'TOGGLE'}</button>`)
        + this.row('SCROLL TO SWITCH WEAPON', this.check('wheelSwitch'), 'One weapon per scroll or swipe.')
        + `<h3>KEYBOARD</h3><div class="bindGrid">${keys}</div><div class="hint">Weapon slots stay on 1, 2, 3. The mouse buttons always fire and aim; Fire (key) and Aim (key) add a key for each — Backspace while rebinding clears it.</div>`
        + `<h3>CONTROLLER</h3><div class="bindGrid">${pads}</div><div class="hint">Sticks stay as they are: left moves, right looks.</div>`
        + `<div class="setFoot"><button class="small ghost" data-resetbinds>RESET ALL BINDINGS</button></div>`;
    } else if (this.tab === 'audio') {
      body = this.row('MASTER VOLUME', this.slider('vol', 0, 1, 0.05, pct))
        + this.row('MUSIC', this.slider('volMusic', 0, 1, 0.05, pct))
        + this.row('EFFECTS', this.slider('volSfx', 0, 1, 0.05, pct))
        + this.row('VOICES', this.slider('volVoice', 0, 1, 0.05, pct), 'Survivors and raiders speaking aloud. 0% turns speech off.');
    } else if (this.tab === 'video') {
      body = this.row('FIELD OF VIEW', this.slider('fov', 60, 110, 1, v => v + '°'))
        + this.row('GRAPHICS', this.cycle('quality', [['auto', 'AUTO'], ['low', 'LOW'], ['medium', 'MEDIUM'], ['high', 'HIGH']]),
          { auto: 'Auto: full effects, with resolution lowered automatically when frames are slow.', low: 'Low: no post-processing, small shadow map, lower resolution, fewer scattered rocks.', medium: 'Medium: bloom and tone mapping without ambient occlusion.', high: 'High: everything on at full resolution. No automatic scaling.' }[d.quality] || '')
        + this.row('ART STYLE', this.cycle('artStyle', [['realistic', 'REALISTIC'], ['anime', 'ANIME MMO']]),
          d.artStyle === 'anime' ? 'Anime MMO: cel shading, ink outlines, bright colour and damage numbers, and everyone you meet is an anime heroine. Looks only: the fight is the same. People already on the map change at the next deployment.' : 'Realistic: the game as designed.');
    } else {
      body = this.row('COLOURBLIND-SAFE MARKERS', this.check('colorblind'), 'Hostiles become orange diamonds and friendlies blue circles on the map, name tags and hit markers, instead of red against green.')
        + this.row('SUBTITLE SIZE', this.cycle('subScale', [[1, 'NORMAL'], [1.3, 'LARGE'], [1.7, 'VERY LARGE']]))
        + this.row('REDUCE CAMERA SHAKE', this.check('reduceShake'), 'Cuts shake from hits, explosions and recoil to a quarter, and removes head bob.')
        + this.row('REDUCE FLASHES', this.check('reduceFlash'), 'Flashbangs dim the screen instead of whiting it out; muzzle flashes and the damage pulse are toned down.')
        + this.row('AIM', `<button class="small ghost" data-toggle="toggleAds">${d.toggleAds ? 'TOGGLE' : 'HOLD'}</button>`)
        + this.row('CROUCH', `<button class="small ghost" data-toggle="holdCrouch">${d.holdCrouch ? 'HOLD' : 'TOGGLE'}</button>`);
    }
    document.getElementById('settingsBody').innerHTML = `<div class="setTabs">${tabs}</div><div class="setBody">${body}</div>`;
  },

  click(ev) {
    const t = ev.target.closest('button'); if (!t) return;
    const ds = t.dataset, S = Settings;
    if (ds.tab) { this.tab = ds.tab; this.capture = null; }
    else if (ds.cycle) {
      const opts = ds.opts.split(','), cur = String(S.data[ds.cycle]);
      let v = opts[(opts.indexOf(cur) + 1) % opts.length];
      if (ds.cycle === 'subScale') v = +v;
      S.set(ds.cycle, v);
    } else if (ds.toggle) S.set(ds.toggle, !S.data[ds.toggle]);
    else if (ds.bind) this.capture = { action: ds.bind };
    else if (ds.padbind) { this.capture = { action: ds.padbind, pad: true, armed: false }; setTimeout(() => { if (this.capture) this.capture.armed = true; }, 250); }
    else if (ds.trackpad !== undefined) S.trackpadPreset();
    else if (ds.resetbinds !== undefined) S.resetBinds();
    else if (t.id === 'settingsBack') { this.close(); return; }
    else return;
    this.render();
  },
  input(ev) {
    const t = ev.target, k = t.dataset && t.dataset.set; if (!k) return;
    const v = t.type === 'checkbox' ? t.checked : +t.value;
    Settings.set(k, v);
    const out = document.querySelector(`#settings [data-val="${k}"]`);
    if (out) out.textContent = k === 'fov' ? v + '°' : k === 'sens' || k === 'padSens' ? v.toFixed(2) : Math.round(v * 100) + '%';
  },
};
