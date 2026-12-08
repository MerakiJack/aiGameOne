import './hud.js';   // load order: see main.js
import { Bus, TAU, V3, clamp, damp, lerp, pick, rand, rayBox, rnd, smooth } from './util.js';
import { DIFFICULTY, Settings, SettingsUI } from './settings.js';
import { Sound } from './audio.js';
import { generateMap, newSeed, withSeed } from './mapgen.js';
import { Tex } from './textures.js';
import { Destruct } from './destruct.js';
import { buildMap, buildStatic, disposeMap, validateLevel } from './level.js';
import { Effects } from './effects.js';
import { Graphics } from './graphics.js';
import { Post } from './post.js';
import { Anime } from './anime.js';
import { Arsenal } from './weapons.js';
import { ENEMY_TIERS } from './enemies.js';
import { BOSSES, Foes } from './foes.js';
import { Squad } from './squad.js';
import { JOBS, NPCS, World, bagCount, bagTake, bagText } from './world.js';
import { Contracts, Meta, Perks } from './progress.js';
import { Upg, bagLimit } from './upgrades.js';
import { Survivor } from './survivors.js';
import { Raid, esc, renderHub } from './raid.js';
import { Town } from './missions.js';
import { Tutorial } from './tutorial.js';
import { Tower } from './endgame.js';
import { Voice } from './voice.js';
import { AI, Dialogue } from './dialogue.js';
import { Companion } from './people.js';
import { Weather } from './events.js';
import { Endings, Factions } from './factions.js';
import { Debrief, Screens } from './screens.js';
import { Op } from './operator.js';
import { Coop } from './coop.js';
import { Loot } from './loot.js';
import { IS_TOUCH, TouchControls } from './touch.js';
import { Pad } from './gamepad.js';
import { Stats } from './stats.js';
import { Input } from './input.js';
import { Player } from './player.js';
import { GRENADE_FUSE, Grenade, GunPickup, Pickup } from './entities.js';
import { HUD } from './hud.js';
// Main game: world queries, combat, waves, killstreaks, the render loop.

// ------------------------------------------------------------------ Game
// what the game reads instead of the keyboard and mouse while the loot screen is open
const IDLE_INPUT = { keys: new Set(), pressed: new Set(), mouse: [false, false, false], mousePressed: [false, false, false], mdx: 0, mdy: 0, wheel: 0, moveX: 0, moveY: 0, touchSprint: false, key: () => false, endFrame() {} };

export class GameApp {
  constructor() {
    this.state = 'menu';
    this.time = 0;
    this.noRender = new URLSearchParams(location.search).has('norender');
    if (new URLSearchParams(location.search).has('clean')) document.body.classList.add('clean');   // no HUD or menus: for trailer capture (toggle the class to bring them back)
    this.settings = Settings.data;
    try { this.best = +localStorage.getItem('iv_best') || 0; } catch (e) { this.best = 0; }

    const renderer = new THREE.WebGLRenderer({ antialias: !Post.supported(), powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // AgX handles bright sun and highlights more naturally than ACES (less orange, less clipping)
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.autoClear = false;
    renderer.info.autoReset = false;
    document.getElementById('game').appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    const horizon = 0xd8c3a0;
    // exponential haze: barely there across the compound, thick by the far dunes
    scene.fog = new THREE.FogExp2(horizon, 0.0058);
    scene.background = new THREE.Color(horizon);
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, innerWidth / innerHeight, 0.1, 900);
    this.camera.rotation.order = 'YXZ';

    // sky dome: a three-colour gradient with a haze band, a real (very bright) sun disc and glow
    // for the bloom to pick up, sun-lit drifting clouds, and stars at night
    const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      defines: { OCT: IS_TOUCH ? 3 : 5 },
      uniforms: {
        top: { value: new THREE.Color(0x3f74b8) }, mid: { value: new THREE.Color(0x9fbcd8) }, bot: { value: new THREE.Color(horizon) },
        sunDir: { value: new V3(0.55, 0.45, -0.7).normalize() }, sunColor: { value: new THREE.Color(1, 0.9, 0.75) },
        cloudLit: { value: new THREE.Color(1.5, 1.45, 1.35) }, cloudDark: { value: new THREE.Color(0.5, 0.55, 0.65) },
        time: { value: 0 }, cloudCover: { value: 0.25 }, night: { value: 0 }, disc: { value: 1 },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunColor; uniform vec3 cloudLit; uniform vec3 cloudDark;
        uniform float time; uniform float cloudCover; uniform float night; uniform float disc; varying vec3 vP;
        float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
        float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < OCT; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + vec2(1.7, 9.2); a *= 0.5; } return v; }
        void main(){
          vec3 d = normalize(vP);
          float h = d.y;
          vec3 c = mix(bot, mid, smoothstep(-0.04, 0.2, h));
          c = mix(c, top, smoothstep(0.08, 0.8, h));
          float s = max(dot(d, sunDir), 0.0);
          // forward scattering: the sky brightens and warms toward the sun, most of all near the horizon
          float low = 1.0 - smoothstep(0.0, 0.5, h);
          c += sunColor * (pow(s, 6.0) * (0.1 + 0.25 * low) + pow(s, 48.0) * 0.3);
          float dens = 0.0;
          if (h > 0.0) {
            vec2 uv = d.xz / (h + 0.1) * 0.7 + vec2(time * 0.0035, time * 0.0014);
            float n = fbm(uv * 1.4);
            float thr = 0.66 - cloudCover * 0.4;
            dens = smoothstep(thr, thr + 0.3, n) * smoothstep(0.0, 0.16, h);
            if (dens > 0.001) {
              // light the clouds: thinner toward the sun = brighter, thick cores and far sides go grey
              float n2 = fbm((uv + normalize(sunDir.xz + 1e-4) * 0.22) * 1.4);
              float lit = clamp(0.55 + (n - n2) * 3.0 - dens * 0.25, 0.0, 1.0);
              vec3 cc = mix(cloudDark, cloudLit, lit) + sunColor * pow(s, 10.0) * 0.5 * (1.0 - dens * 0.6);
              c = mix(c, cc, dens * 0.92);
            }
          }
          // dusty haze band along the horizon
          c = mix(c, bot * 1.04, (1.0 - smoothstep(0.0, 0.16, abs(h))) * 0.55);
          // the disc itself: far brighter than white so it blooms; dimmed behind cloud
          c += sunColor * (smoothstep(0.99955, 0.99975, s) * 45.0 * disc + pow(s, 900.0) * 3.0) * (1.0 - dens * 0.95);
          if (night > 0.0 && h > 0.0) {
            vec3 q = d * 260.0; vec3 g = floor(q); vec3 f = fract(q) - 0.5;
            float st = hash(g.xy + g.z * 17.0);
            c += vec3(0.9, 0.95, 1.0) * step(0.9965, st) * smoothstep(0.35, 0.0, length(f)) * 2.5 * night * smoothstep(0.02, 0.3, h) * (1.0 - dens) * (0.6 + 0.4 * sin(time * 2.0 + st * 80.0));
          }
          gl_FragColor = vec4(c, 1.0); }`,
    }));
    sky.renderOrder = -1;
    scene.add(sky);
    this.sky = sky;

    // lights
    this.hemi = new THREE.HemisphereLight(0xcfdcec, 0x8a7656, 1.15);
    scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffe0b5, 2.6);
    sun.position.set(55, 45, -70);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -76; sc.right = 76; sc.top = 76; sc.bottom = -76; sc.near = 1; sc.far = 220;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    scene.add(sun); scene.add(sun.target);
    this.sun = sun;

    this.staticLevel = buildStatic(scene);
    this.effects = new Effects(scene);
    this.effects.addSmokeColumn(new V3(75, 0, -120));
    this.effects.addSmokeColumn(new V3(-110, 0, -70));
    this.input = new Input(this);
    this.player = new Player(this);
    this.hud = new HUD(this);
    this.arsenal = new Arsenal(this);
    this.touch = IS_TOUCH ? new TouchControls(this) : null;
    this.gunPickups = []; this.smokes = []; this.firePools = []; this.ping = null; this.cheats = { god: false };
    this.run = { kills: 0, headshots: 0, takedowns: 0, crates: 0, drums: 0, medkits: 0, xp: 0, tiers: [0, 0, 0], arch: 0, hurt: 0, unlocked: [], trust0: {} };
    Post.init(this);
    Graphics.setup(this);
    this.applyQuality();
    // sounds behind a wall are muffled
    Sound.occluder = (a, b) => this.level && !this.lineClear(GameApp._oa.set(a.x, (a.y || 0) + 1.5, a.z), GameApp._ob.set(b.x, Math.max(b.y || 0, 0) + 1.3, b.z));
    this.newMap();
    this.mode = 'survival';
    this.survivors = [];
    World.load();
    this.raid = new Raid(this);
    this.dialogue = new Dialogue(this);
    this.interactTarget = null;
    AI.check();
    this.enemies = []; this.grenades = []; this.pickups = []; this.timers = [];
    this.resetRun();

    addEventListener('resize', () => this.onResize());
    // iOS reports the new size a little after rotating
    addEventListener('orientationchange', () => setTimeout(() => this.onResize(), 300));
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    document.addEventListener('pointerlockchange', () => this.onLockChange());
    this.bindUI();
    this.last = performance.now();
    requestAnimationFrame(t => this.loop(t));
  }

  // ---------- setup ----------
  bindUI() {
    const $ = (id) => document.getElementById(id);
    // leaving the main menu locks the cheats in for that game
    const lockCheats = () => { this.cheats.god = $('cheatGod').checked; };
    $('deployBtn').addEventListener('click', () => { lockCheats(); Sound.init(); this.toHub(); });
    $('survivalBtn').addEventListener('click', () => { lockCheats(); this.deploy('survival'); });
    $('retryBtn').addEventListener('click', () => { if (typeof Coop !== 'undefined' && Coop.active) Coop.afterDeath(); else if (this.mode === 'raid') this.raid.afterDeath(); else this.deploy('survival'); });
    $('hubDeploy').addEventListener('click', () => this.deploy('raid'));
    // workshop: buy upgrades, pick the main gun, toggle the kitchen meal
    $('hubBody').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-buy],[data-primary],[data-dest],[data-night],[data-perk],[data-claim],[data-pledge],[data-juno],[data-ending]');
      if (!b) return;
      if (b.dataset.perk) { if (Perks.buy(b.dataset.perk)) Sound.reward(); }
      else if (b.dataset.claim) { if (Contracts.claim(b.dataset.claim)) Sound.reward(); }
      else if (b.dataset.pledge !== undefined) Factions.pledge(b.dataset.pledge || null);
      else if (b.dataset.juno) { Companion.setBring(b.dataset.juno === '1'); }
      else if (b.dataset.ending) { Endings.trigger(this, b.dataset.ending); return; }
      else if (b.dataset.dest) { World.s.dest = b.dataset.dest; World.save(); }
      else if (b.dataset.night) { World.s.night = b.dataset.night === '1'; World.save(); }
      else if (b.dataset.buy) { if (Upg.buy(b.dataset.buy)) Sound.reward(); }
      else { World.s.primary = b.dataset.primary; World.save(); }
      const y = $('hubBody').closest('.overlay').scrollTop;
      renderHub(this);
      $('hubBody').closest('.overlay').scrollTop = y;
    });
    $('hubBody').addEventListener('change', (ev) => {
      if (ev.target.matches('[data-meal]')) { World.s.meal = ev.target.checked; World.save(); }
    });
    $('hubMenu').addEventListener('click', () => this.toMenu());
    $('endContinue').addEventListener('click', () => this.toHub());
    $('endNew').addEventListener('click', () => Screens.openNewWorld({ from: 'ending' }));
    $('hubReset').addEventListener('click', () => { Screens.worldsFrom = 'hub'; Screens.openNewWorld({ from: 'worlds' }); });
    $('coopBtn').addEventListener('click', () => Coop.open());
    $('coopBack').addEventListener('click', () => Coop.close());
    $('abandonBtn').addEventListener('click', () => { if (this.mode === 'raid' && confirm('Abandon the raid? You lose everything you are carrying.')) { this.hideOverlays(); this.state = 'playing'; this.player.damage(999, this.player.pos, true); } });
    $('aiCodeSave').addEventListener('click', () => { AI.setCode($('aiCode').value.trim()); AI.check(); });
    $('dlgMode').addEventListener('click', () => AI.setPref(AI.useAI() ? 'classic' : 'ai'));
    $('resumeBtn').addEventListener('click', () => this.resume());
    this.renderer.domElement.addEventListener('click', () => { if (this.state === 'playing' && !this.looting && !document.pointerLockElement) this.requestLock(); });
    // settings: one screen, opened from the main menu or the pause menu; changes apply at once
    SettingsUI.init(this);
    $('settingsBtn').addEventListener('click', () => SettingsUI.open('menu'));
    $('pauseSettings').addEventListener('click', () => SettingsUI.open('pause'));
    Settings.onChange((k) => this.applySetting(k));
    this.applySetting();
    Stats.apply(this);
    Screens.init(this);
    $('cheatMats').addEventListener('click', () => {
      if (this.state !== 'menu') return;
      const r = Upg.grantRemaining();
      $('cheatMsg').textContent = bagCount(r.added) ? `Added to your stash: ${bagText(r.added)}.` : bagCount(r.need) ? 'Your stash already covers every remaining upgrade.' : 'Every upgrade is already bought.';
    });
    $('bestScore').textContent = this.best ? `BEST SCORE ${this.best.toLocaleString()}` : '';
    addEventListener('keydown', e => {
      if (this.state === 'talking' || SettingsUI.capture) return;
      const code = Settings.logical(e.code);
      // the loot screen: E, Tab or Esc closes it, Space takes everything found so far
      if (this.looting) {
        if (e.repeat) return;
        if (e.code === 'Escape' || code === 'Tab' || code === 'KeyE') Loot.close(this);
        else if (code === 'Space') { Loot.takeAll(this); Loot.render(); }
        return;
      }
      if (code === 'KeyP' && (this.state === 'playing' || this.state === 'paused')) this.state === 'playing' ? this.pause() : this.resume();
      if (code === 'Tab' && (this.state === 'playing' || this.state === 'inventory')) Screens.toggleInventory();
      if (code === 'KeyM' && (this.state === 'playing' || this.state === 'map')) Screens.toggleMap();
      if (e.code === 'Escape' && (this.state === 'inventory' || this.state === 'map')) Screens.closePlayScreens();
      if (e.code === 'Enter' && this.state === 'dead' && this.player.deathT > 1.5) this.mode === 'raid' ? this.raid.afterDeath() : this.deploy('survival');
    });
  }

  actors() { return this.survivors.length ? this.enemies.concat(this.survivors) : this.enemies; }

  resetRun() {
    this.raid.clear();
    this.survUpg = {}; this.survPrimary = 'rifle'; this.gunOffer = null;   // Survival: upgrades earned this run
    for (const e of this.enemies) e.dispose();
    for (const gr of this.grenades) if (!gr.done) gr.release();
    for (const p of this.pickups) p.kill();
    for (const p of this.gunPickups) p.kill();
    this.enemies = []; this.grenades = []; this.pickups = []; this.timers = []; this.gunPickups = []; this.smokes = []; this.firePools = []; this.ping = null;
    Bus.emit('reset', this);
    this.effects.reset(); Squad.reset(); this.killPunch = 0;
    Tutorial.active = false; Tutorial.show();
    this.player.reset(this.level.playerStart);
    this.player.yaw = this.level.startYaw || 0;
    this.arsenal.reset();
    this.hud.reset();
    this.score = 0; this.wave = 0; this.streak = 0; this.uavT = 0; this.airstrikes = 0; this.strikeMarker = null;
    this.stats = { kills: 0, headshots: 0, shots: 0, hits: 0, time: 0 };
    this.waveState = 'intermission'; this.intermission = 4; this.toSpawn = 0; this.spawnT = 0; this.maxAlive = 4;
    this.resupplyCd = 0;
    this.accuracyMult = 1; this.reactionMult = 1;
  }

  // A new town for every deploy. Shows a short loading screen while the map is generated;
  // pointer lock is requested right away because browsers only grant it during the click.
  deploy(mode) {
    Sound.init();
    Voice.unlock();
    this.requestLock();
    this.hideOverlays();
    this.el('loading').classList.add('show');
    const first = mode === 'raid' && Tutorial.shouldRun();   // the guided first raid is always the town by day
    this.mapOpts = mode === 'raid' ? { power: Object.assign({}, Town.st()), biome: first ? 'town' : World.dest() } : {};
    this.nightRaid = mode === 'raid' && !first && !!World.s.night && World.s.extracted >= 1;
    if (Coop.guest) { this.mapOpts = Coop.mapOpts || {}; this.nightRaid = !!Coop.night; }
    setTimeout(() => {
      this.newMap();
      this.el('loading').classList.remove('show');
      this.start(mode);
    }, 40);
  }

  // Generate and build a map. The seed comes from ?seed= in the URL if given, else it's random.
  // If the playability check fails, the next seed is tried.
  newMap(seed) {
    const forced = new URLSearchParams(location.search).get('seed');
    // a seed someone else chose: the daily raid's (kept for the whole run) or a co-op host's (used once)
    if (seed === undefined && this.forceSeed !== undefined && this.forceSeed !== null) { seed = this.forceSeed; if (!this.daily) this.forceSeed = null; }
    const base = seed !== undefined ? seed : forced !== null ? (parseInt(forced, 10) >>> 0) : newSeed();
    const t0 = performance.now();
    for (let tries = 0; tries < 8; tries++) {
      const sd = (base + tries) >>> 0;
      if (this.level) disposeMap(this.scene, this.level);
      const plan = withSeed(sd, () => generateMap(sd, this.mapOpts || {}));
      const root = new THREE.Group();
      this.scene.add(root);
      this.level = withSeed(sd ^ 0x5bd1e995, () => buildMap(root, plan, this.staticLevel.colliders));
      this.level.tries = tries + 1;
      if (validateLevel(this.level)) break;
      console.warn(`map ${sd} rejected: ${this.level.problems.join('; ')}`);
    }
    this.level.buildMs = Math.round(performance.now() - t0);
    for (const e of this.enemies || []) e.dispose();
    this.enemies = [];
    Graphics.onMap(this);
    Anime.apply(this);
    Bus.emit('map', this);
  }

  // torch on the camera for night raids
  setFlashlight(on) {
    if (!this.flash) {
      if (!on) return;
      const f = new THREE.SpotLight(0xfff0d0, 0, 55, 0.5, 0.55, 1.4);
      f.position.set(0.12, -0.1, 0); f.target.position.set(0, -0.02, -1);
      this.camera.add(f); this.camera.add(f.target);
      if (!this.camera.parent) this.scene.add(this.camera);
      this.flash = f;
    }
    this.flash.visible = on; this.flash.intensity = on ? 190 : 0;
  }

  start(mode = 'survival') {
    if (mode !== 'raid') this.nightRaid = false;
    this.sightMult = this.nightRaid ? 0.5 : 1;
    this.setFlashlight(!!this.nightRaid);
    Sound.init();
    this.applySetting('vol');
    this.mode = mode;
    this.resetRun();
    if (this.touch) this.touch.reset();
    this.hideOverlays();
    this.state = 'playing';
    this.requestLock();
    document.documentElement.classList.toggle('raidMode', mode === 'raid');
    if (mode === 'raid') {
      this.arsenal.nades = { frag: 2, smoke: 1, flash: 1 };
      for (const w of this.arsenal.weapons) w.reserve = Math.round(w.def.reserve * 0.55);
      if (Coop.guest) { Tutorial.pending = false; Coop.guestRaidStart(this); }
      else if (this.daily) withSeed((this.forceSeed ^ 0x51ed) >>> 0, () => this.raid.start()); else this.raid.start();
      const P = this.player;
      P.maxHealth = Upg.maxHealth(this.raid.meal); P.health = P.maxHealth; P.speedMult = Upg.speedMult();
      const tod = Graphics.setTimeOfDay(this, Coop.guest && Graphics.TIMES[Coop.info.tod] ? Coop.info.tod : this.nightRaid ? 'night' : pick(Object.keys(Graphics.TIMES).filter(k => !Graphics.TIMES[k].night)));
      const lg = World.s.lostGear;
      this.hud.banner(`DAY ${World.s.day} · ${tod.label}`, lg && !lg.takenBy ? 'Your lost pack is marked on the map. Scavenge, then reach a green flare.' : 'Scavenge, meet the survivors, then reach a green flare to extract.', 4);
    } else {
      Graphics.setTimeOfDay(this, 'midday');
      this.hud.banner('OPERATION DUSTLINE', 'Hold the compound. Survive the waves.', 3.5);
    }
    this.camera.fov = this.settings.fov;
    // things that hum: Marlow's generator, the tower once it has power, the control room, the refinery flare
    const hums = [], L = this.level;
    if (mode === 'raid') {
      for (const id of ['marlow', 'okoro']) if (L.sites[id]) hums.push({ x: L.sites[id].crate[0], z: L.sites[id].crate[1] });
      if (L.tower && Tower.stage() >= 2) hums.push({ x: L.tower.x, z: L.tower.z });
      if (L.flare) hums.push({ x: L.flare.x, z: L.flare.z, roar: true });
    }
    Sound.ambient.state.hums = hums;
    this.el('hud').classList.add('on');
    Bus.emit('start', this, mode);
  }

  // ---------- settings, difficulty and mutators ----------
  // the difficulty in force: a world keeps the one it was started on; Survival uses the setting
  diffMods() { return this.mode === 'raid' ? (DIFFICULTY[World.s.difficulty] || DIFFICULTY.veteran) : Settings.diff(); }
  mut(id) { return this.mode === 'raid' && !!World.s.mutators && World.s.mutators.includes(id); }
  applySetting(k) {
    const s = this.settings;
    Sound.setVolume(s.vol * 0.8); Sound.setBus('music', s.volMusic); Sound.setBus('sfx', s.volSfx);
    Voice.enabled = s.volVoice > 0.01 && s.voices !== false;
    if (!Voice.enabled) Voice.stop();
    document.documentElement.classList.toggle('cb', !!s.colorblind);
    document.documentElement.style.setProperty('--subScale', s.subScale || 1);
    if (!k || k === 'quality' || k === 'artStyle') this.applyQuality();
    if (k === 'showStats') Stats.apply(this);
    if (this.hud) { this.hud.lastPrompt = null; this.hud.lastLow = null; this.hud.lastStreak = null; this.hud.ammoDirty = true; }
    for (const sv of this.survivors || []) { sv.tagState = ''; }
  }
  // graphics presets: what gets drawn, at what resolution
  applyQuality() {
    const q = this.settings.quality || 'auto', r = this.renderer, G = Graphics;
    if (!G.basePR0) G.basePR0 = Math.min(devicePixelRatio, 1.5);
    const pr = { auto: G.basePR0, low: Math.min(devicePixelRatio, 1) * 0.8, medium: Math.min(devicePixelRatio, 1.25), high: Math.min(devicePixelRatio, 2) }[q];
    G.basePR = pr; G.autoScale = q === 'auto'; G.scale = 1; G.trial = null; G.failed = 0; G.density = q === 'low' ? 0.4 : q === 'medium' ? 0.75 : 1;
    r.setPixelRatio(pr); r.setSize(innerWidth, innerHeight);
    if (Post.available) {
      Post.on = q !== 'low' || Anime.on;   // the anime style is mostly post-processing (outlines, grade)
      const ao = (q === 'high' || q === 'auto') && !Post.lite;
      if (ao !== Post.ao) { Post.ao = ao; Post.size.set(0, 0); }
      if (!ao) Post.mOut.uniforms.aoOn.value = 0;
    }
    const size = q === 'low' ? 1024 : q === 'high' ? 4096 : 2048;
    Anime.apply(this);
    if (this.sun && this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
  }

  toHub() {
    this.state = 'hub';
    this.mode = 'raid';
    this.raid.clear();
    for (const e of this.enemies) e.dispose();
    this.enemies = [];
    this.hideOverlays();
    this.el('hud').classList.remove('on');
    if (document.pointerLockElement) document.exitPointerLock();
    this.renderer.domElement.style.filter = ''; this.hud.lastFilter = '';
    renderHub(this);
    this.el('hub').classList.add('show');
    this.el('hub').scrollTop = 0;
  }

  toMenu() {
    if (document.pointerLockElement) document.exitPointerLock();
    this.state = 'menu';
    this.hideOverlays();
    this.el('hud').classList.remove('on');
    this.el('menu').classList.add('show');
  }

  el(id) { return document.getElementById(id); }
  hideOverlays() { for (const id of ['menu', 'pause', 'gameover', 'hub', 'ending', 'settings', 'records', 'worlds', 'debrief', 'inventory', 'mapScreen', 'newWorld', 'coop']) { const e = this.el(id); if (e) e.classList.remove('show'); } }
  isFrozen() { return this.state === 'paused' || this.state === 'talking' || this.state === 'inventory' || this.state === 'map'; }

  requestLock() {
    if (IS_TOUCH) return;
    const c = this.renderer.domElement;
    try {
      const p = c.requestPointerLock && c.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => { try { const q = c.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } catch (e) { /* ignore */ } });
    } catch (e) { /* pointer lock unavailable */ }
  }

  onLockChange() {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (locked) this.hadLock = true;
    if (!locked && this.state === 'playing' && this.hadLock && !this.looting) this.pause();
  }

  pause() {
    if (this.state !== 'playing') return;
    if (typeof Coop !== 'undefined' && Coop.active) { Coop.onPause(true); }
    this.state = 'paused';
    this.el('pause').classList.add('show');
    const pi = this.el('pauseInfo');
    if (this.mode === 'raid' && this.raid.active) {
      const jobs = World.activeJobs().map(id => `<li>${JOBS[id].title} <span>for ${NPCS[JOBS[id].giver].name}</span></li>`).join('');
      pi.innerHTML = `<h3>BAG ${bagCount(this.raid.bag)}/${bagLimit()}</h3><p>${esc(bagText(this.raid.bag))}</p>${jobs ? `<h3>JOBS</h3><ul>${jobs}</ul>` : ''}`;
    } else pi.innerHTML = '';
    this.el('abandonBtn').style.display = this.mode === 'raid' && this.raid.active ? '' : 'none';
    if (this.touch) this.touch.reset();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resume() {
    if (this.state !== 'paused') return;
    if (typeof Coop !== 'undefined') Coop.onPause(false);
    this.hideOverlays();
    this.state = 'playing';
    this.input.keys.clear(); this.input.mouse.fill(false);
    if (this.touch) this.touch.reset();
    this.requestLock();
  }

  onResize() {
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.arsenal.cam.aspect = innerWidth / innerHeight; this.arsenal.cam.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    if (IS_TOUCH && innerHeight > innerWidth) this.pause();
  }

  // ---------- world queries ----------
  raycastWorld(o, d, maxT) {
    let best = maxT, bn = null, hc = null;
    const n = GameApp._n;
    for (const c of this.level.colliders) {
      const t = rayBox(o, d, c.min, c.max, best, n);
      if (t >= 0 && t < best) { best = t; bn = n.clone(); hc = c; }
    }
    if (d.y < -1e-6) {
      const t = -o.y / d.y;
      if (t >= 0 && t < best) { best = t; bn = new V3(0, 1, 0); hc = null; }
    }
    return bn ? { t: best, normal: bn, c: hc } : null;
  }

  // can one point see another? walls block it, and so does smoke
  sightClear(a, b) { return this.lineClear(a, b) && !this.smokeBlocks(a, b); }
  smokeBlocks(a, b) {
    if (!this.smokes.length) return false;
    const ab = GameApp._d.copy(b).sub(a), len2 = ab.lengthSq() || 1;
    for (const s of this.smokes) {
      if (s.r < 1.5) continue;
      const t = clamp(((s.pos.x - a.x) * ab.x + (s.pos.y + 1.2 - a.y) * ab.y + (s.pos.z - a.z) * ab.z) / len2, 0, 1);
      const dx = a.x + ab.x * t - s.pos.x, dy = a.y + ab.y * t - s.pos.y - 1.2, dz = a.z + ab.z * t - s.pos.z;
      if (dx * dx + dy * dy * 1.6 + dz * dz < s.r * s.r * 0.72) return true;
    }
    return false;
  }

  lineClear(a, b) {
    const d = GameApp._d.copy(b).sub(a);
    const len = d.length();
    d.divideScalar(len);
    for (const c of this.level.colliders) {
      if (rayBox(a, d, c.min, c.max, len - 0.05, null) >= 0) return false;
    }
    return true;
  }

  resolveCircle(p, r) {
    for (const c of this.level.colliders) {
      if (c.min.y > 1.5 || c.max.y < 0.1) continue;
      const cx = clamp(p.x, c.min.x, c.max.x), cz = clamp(p.z, c.min.z, c.max.z);
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = cx + dx / d * r; p.z = cz + dz / d * r; }
      else {
        // centre inside the box: push out along the shallowest axis
        const pen = [p.x - c.min.x, c.max.x - p.x, p.z - c.min.z, c.max.z - p.z];
        const m = pen.indexOf(Math.min(...pen));
        if (m === 0) p.x = c.min.x - r; else if (m === 1) p.x = c.max.x + r; else if (m === 2) p.z = c.min.z - r; else p.z = c.max.z + r;
      }
    }
  }

  // ---------- combat ----------
  fireBullet(o, dir, def) {
    const w = this.raycastWorld(o, dir, def.range);
    const maxT = w ? w.t : def.range;
    let best = null, bestE = null;
    for (const e of this.actors()) {
      const h = e.rayHit(o, dir, maxT);
      if (h && (!best || h.t < best.t)) { best = h; bestE = e; }
    }
    if (bestE) {
      const pt = o.clone().addScaledVector(dir, best.t);
      // stopped by a riot shield or a heavy's plate: sparks, a clang, nothing else
      if (best.shield) {
        this.effects.impact(pt, GameApp._n.copy(dir).negate(), true);
        const sp = Sound.spatial(this.player.pos, this.player.yaw, pt, 60); Sound.clank(0.25 + sp.vol * 0.5, sp.pan);
        bestE.onShieldHit && bestE.onShieldHit(def.dmg);
        return { point: pt };
      }
      const [near, far, minM] = def.falloff;
      const fo = best.t < near ? 1 : best.t > far ? minM : lerp(1, minM, (best.t - near) / (far - near));
      const dmg = def.dmg * fo * (best.head ? def.headMult : 1);
      this.effects.blood(pt, dir, best.head);
      Sound.flesh(best.head);
      const killed = bestE.takeDamage(dmg, best.head, dir, 'bullet');
      Anime.hit(this, pt, dmg, best.head, killed);
      this.hud.hitmarker(killed, best.head);
      Sound.hitmarker(killed);
      if (killed && !(bestE instanceof Survivor)) this.onKill(bestE, best.head, def.name);
      return { point: pt, enemy: bestE };
    }
    if (w) {
      const pt = o.clone().addScaledVector(dir, w.t);
      this.effects.impact(pt, w.normal);
      if (w.c && w.c.obj) Destruct.hit(w.c.obj, def.dmg, pt, dir, true);
      return { point: pt };
    }
    return { point: o.clone().addScaledVector(dir, def.range) };
  }

  doMelee() {
    const P = this.player;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    let target = null, bd = 2.4;
    for (const e of this.actors()) {
      if (e.dead) continue;
      const dx = e.pos.x - P.pos.x, dz = e.pos.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d < bd && (dx * fx + dz * fz) / d > 0.55) { bd = d; target = e; }
    }
    if (target) {
      const dir = new V3(target.pos.x - P.pos.x, 0, target.pos.z - P.pos.z).normalize();
      // from behind, on someone who hasn't made you: a silent takedown, whatever their armour
      const behind = dir.x * -Math.sin(target.yaw) + dir.z * -Math.cos(target.yaw) > 0.25;
      const quiet = !(target instanceof Survivor) && !target.boss && !target.isDog && target.state !== 'combat' && (target.sus || 0) < 1 && behind;
      Sound.thud();
      this.effects.blood(target.chest(new V3()), dir, false);
      const killed = target.takeDamage(quiet ? 9999 : 200, false, dir, quiet ? 'takedown' : 'melee');
      this.hud.hitmarker(killed, false);
      if (killed && !(target instanceof Survivor)) { if (quiet) { this.hud.popup('SILENT TAKEDOWN +75', 'head'); this.score += 75; Bus.emit('takedown', this, target); } this.onKill(target, false, quiet ? 'TAKEDOWN' : 'MELEE'); }
      P.shake = Math.max(P.shake, 0.25);
      return;
    }
    // nothing alive in reach: a rifle butt still splinters a crate
    const cam = this.camera, f = GameApp._aim.set(0, 0, -1).applyQuaternion(cam.quaternion), hit = this.raycastWorld(cam.position, f, 2.3);
    if (hit && hit.c && hit.c.obj) { Sound.thud(); Destruct.hit(hit.c.obj, 75, cam.position.clone().addScaledVector(f, hit.t), f, true); P.shake = Math.max(P.shake, 0.2); }
  }

  throwPlayerGrenade(kind = 'frag') {
    const cam = this.camera;
    const fwd = new V3(0, 0, -1).applyQuaternion(cam.quaternion);
    const from = cam.position.clone().addScaledVector(fwd, 0.5);
    from.y -= 0.1;
    const vel = fwd.multiplyScalar(17).add(new V3(0, 3.5, 0)).add(new V3(this.player.vel.x, 0, this.player.vel.z).multiplyScalar(0.6));
    this.spawnGrenade(from, vel, true, GRENADE_FUSE[kind] || 2.6, kind);
    Sound.swoosh();
    Bus.emit('grenade', this, from, vel, kind);
  }

  spawnGrenade(from, vel, byPlayer, fuse, kind = 'frag') {
    this.grenades.push(new Grenade(this, from, vel, byPlayer, fuse, kind));
    if (!byPlayer) Bus.emit('enemyGrenade', this, from, vel, fuse, kind);
  }

  // ---------- smoke, flashbangs, fire ----------
  addSmoke(pos) {
    this.smokes.push({ pos: pos.clone().setY(Math.max(0, pos.y - 0.08)), r: 0.3, R: 5.6, t: 17, e: 0 });
    const s = Sound.spatial(this.player.pos, this.player.yaw, pos, 50); Sound.hiss(0.2 + s.vol * 0.5, s.pan, 2.2);
  }
  flashBang(pos, byPlayer) {
    const P = this.player, src = pos.clone(); src.y = Math.max(src.y, 0.4);
    for (let i = 0; i < 26; i++) { const a = rand(0, TAU), u = rand(-0.3, 1), sp = rand(4, 16); this.effects.glow.emit(src.x, src.y, src.z, Math.cos(a) * sp, u * sp, Math.sin(a) * sp, rand(0.08, 0.2), rand(0.3, 0.9), 0, 1, 1, 0.95, 1, 0, 6); }
    this.effects.boomLight.position.set(src.x, src.y + 0.5, src.z); this.effects.boomLight.intensity = this.settings.reduceFlash ? 30 : 140;
    const s = Sound.spatial(P.pos, P.yaw, src, 90); Sound.flashbang(0.3 + s.vol * 0.9, s.pan);
    const tmp = new V3();
    for (const e of this.actors()) {
      if (e.dead || (e instanceof Survivor && !e.hostile)) continue;
      e.chest(tmp);
      const d = tmp.distanceTo(src);
      if (d > 11 || !this.lineClear(src, tmp)) continue;
      e.blind((e.tier === 2 ? 2.4 : 4) * (1 - d / 16), src);
    }
    if (!P.dead) {
      const d = P.eyePos.distanceTo(src);
      if (d < 14 && this.lineClear(src, P.eyePos)) {
        const f = GameApp._aim.set(0, 0, -1).applyQuaternion(this.camera.quaternion), to = tmp.copy(src).sub(P.eyePos).normalize();
        const k = clamp((1 - d / 14) * (0.35 + 0.65 * clamp(f.dot(to) + 0.3, 0, 1)), 0, 1);
        if (k > 0.08) { P.blindT = 0.5 + 3 * k; this.hud.flash(k); Sound.deafen(1 + 3 * k); }
      }
    }
    this.alertEnemies(src, 30);
    Bus.emit('flash', this, src, byPlayer);
  }
  addFire(pos, r, t) {
    this.firePools.push({ pos: new V3(pos.x, Math.max(0, pos.y - 0.1), pos.z), r, t, tick: 0, e: 0 });
    const s = Sound.spatial(this.player.pos, this.player.yaw, pos, 50); Sound.fire(0.3 + s.vol * 0.6, s.pan);
  }
  updateHazards(dt) {
    const P = this.player, fx = this.effects;
    for (const s of this.smokes) {
      s.t -= dt; s.r = Math.min(s.R, s.r + dt * 3.2) * (s.t < 3 ? Math.max(0.3, s.t / 3) : 1); s.e -= dt;
      if (s.e <= 0 && s.t > 1) {
        s.e = 0.07;
        for (let i = 0; i < 3; i++) { const a = rand(0, TAU), d = Math.sqrt(rnd()) * s.r * 0.85, c = rand(0.62, 0.78); fx.dust.emit(s.pos.x + Math.cos(a) * d, s.pos.y + rand(0.2, 2.6), s.pos.z + Math.sin(a) * d, rand(-0.25, 0.25), rand(0.05, 0.4), rand(-0.25, 0.25), rand(2.2, 3.4), rand(2.2, 3.6), 0.5, c, c, c * 1.02, 0.6, -0.02, 0.4); }
      }
    }
    this.smokes = this.smokes.filter(s => s.t > 0);
    for (const f of this.firePools) {
      f.t -= dt; f.e -= dt; f.tick -= dt;
      if (f.e <= 0) { f.e = 0.04; for (let i = 0; i < 3; i++) { const a = rand(0, TAU), d = Math.sqrt(rnd()) * f.r; fx.glow.emit(f.pos.x + Math.cos(a) * d, f.pos.y + 0.1, f.pos.z + Math.sin(a) * d, rand(-0.3, 0.3), rand(1.2, 3), rand(-0.3, 0.3), rand(0.25, 0.5), rand(0.3, 0.6), 0.6, 1, rand(0.35, 0.6), 0.1, 0.9, -1, 2); } }
      if (f.tick <= 0) {
        f.tick = 0.25;
        if (!P.dead && Math.hypot(P.pos.x - f.pos.x, P.pos.z - f.pos.z) < f.r && Math.abs(P.pos.y - f.pos.y) < 1.5) P.damage(5, f.pos);
        if (rnd() < 0.3) { const s = Sound.spatial(P.pos, P.yaw, f.pos, 30); Sound.fire(s.vol * 0.4, s.pan); }
      }
    }
    this.firePools = this.firePools.filter(f => f.t > 0);
    for (const p of this.gunPickups) p.update(dt);
    this.gunPickups = this.gunPickups.filter(p => !p.done);
    Destruct.update(this, dt);
  }
  nearGun() { const P = this.player; return P.dead ? null : this.gunPickups.find(p => p.near(P)) || null; }
  // fit an armour plate from the bag (Extraction)
  usePlate() {
    const P = this.player, raid = this.raid;
    if (this.mode !== 'raid' || P.dead) return false;
    if (P.armor >= P.maxArmor - 5) { this.hud.popup('ARMOUR IS ALREADY FULL', 'warn'); return false; }
    if (!bagTake(raid.bag, 'plate')) { this.hud.popup('NO ARMOUR PLATES', 'warn'); return false; }
    const amt = Op.plate();
    P.armor = Math.min(P.maxArmor, P.armor + amt);
    this.hud.popup(`+${amt} ARMOUR`, 'ammo'); Sound.mech(700, 0.6, 0.18);
    return true;
  }

  enemyGrenadeCount() { return this.grenades.filter(g => !g.byPlayer).length; }

  explode(pos, radius, maxDmg, byPlayer, kind) {
    this.effects.explosion(pos);
    Destruct.blast(pos, radius * 0.9, maxDmg, byPlayer);
    Bus.emit('explosion', this, pos, radius, kind);
    const P = this.player;
    const s = Sound.spatial(P.pos, P.yaw, pos, 200);
    Sound.explosion(0.35 + s.vol * 0.9, s.pan);
    P.shake = Math.max(P.shake, clamp(1.1 - s.dist / 35, 0, 1));
    const src = pos.clone(); src.y = Math.max(src.y, 0.3);
    const tmp = new V3();
    let kills = 0;
    for (const e of this.actors()) {
      if (e.dead) continue;
      if (e instanceof Survivor && !byPlayer) continue;
      e.chest(tmp);
      const d = tmp.distanceTo(src);
      if (d < radius && this.lineClear(src, tmp)) {
        const dmg = maxDmg * Math.pow(1 - d / radius, 0.6);
        const dir = tmp.clone().sub(src).setY(0.3).normalize();
        if (byPlayer) this.hud.hitmarker(false, false);
        if (e.takeDamage(dmg, false, dir, 'explosive')) {
          if (e instanceof Survivor) continue;
          if (byPlayer) { this.onKill(e, false, kind === 'airstrike' ? 'AIRSTRIKE' : kind === 'barrel' ? 'FUEL DRUM' : 'FRAG'); kills++; }
          else this.onEnemyLost(e);
        }
      } else if (d < radius * 3 && !(e instanceof Survivor)) { e.alertT = e.patrol ? 12 : 4; e.state = 'combat'; e.lastSeen.copy(P.pos); }
    }
    if (kills > 1) this.hud.popup(`MULTI KILL x${kills}`, 'bonus');
    if (!P.dead) {
      const d = P.eyePos.distanceTo(src);
      const pr = radius * 0.85;
      if (d < pr && this.lineClear(src, P.eyePos)) P.damage(130 * Math.pow(1 - d / pr, 0.8) * (kind === 'airstrike' ? 1.2 : 1), pos);
    }
  }

  alertEnemies(pos, r) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.neutral || e.pos.distanceTo(pos) >= r) continue;
      // patrols that haven't seen you go and look where the noise came from; everyone else already knows
      if (e.patrol && e.state !== 'combat' && e.hear) e.hear(pos, 1);
      else { e.alertT = e.patrol ? 12 : 3; if (e.state !== 'combat') { e.lastSeen.copy(pos); } }
    }
  }

  // The actor straight down the crosshair, if it's a hostile in line of sight (touch auto-fire).
  crosshairTarget(includeFriendly = false) {
    const cam = this.camera, o = cam.position;
    const d = GameApp._aim.set(0, 0, -1).applyQuaternion(cam.quaternion);
    const w = this.raycastWorld(o, d, 120);
    let best = null, bt = w ? w.t : 120;
    for (const e of this.actors()) {
      const h = e.rayHit(o, d, bt);
      if (h && h.t < bt) { bt = h.t; best = e; }
    }
    if (!best || best.dead) return null;
    if (!includeFriendly && ((best instanceof Survivor && !best.hostile) || best.neutral)) return null;
    return best;
  }

  onEnemySpotted() { /* hook for callouts */ }
  onEnemyLost() { /* enemy killed by friendly fire */ }

  // `peer`: the kill was the co-op partner's (it counts for the raid, the feed says whose it was)
  onKill(e, head, weapon, peer = false) {
    if (peer) {
      this.score += 100 + ((ENEMY_TIERS[e.tier || 0] || {}).pts || 0);
      this.hud.feed(`<span class="you">${esc((Coop.peer && Coop.peer.name) || 'PARTNER')}</span> <span class="wpn">killed</span> <span class="foe">${esc(e.label ? e.label() : 'HOSTILE')}</span>${head ? ' <span class="hs">◉</span>' : ''}`);
      if (this.mode === 'raid') this.raid.onRaiderKilled(e);
      return;
    }
    this.stats.kills++;
    this.killPunch = head ? 1 : 0.6;   // brief zoom punch on a kill
    if (head) this.stats.headshots++;
    const tier = (typeof ENEMY_TIERS !== 'undefined' && ENEMY_TIERS[e.tier || 0]) || { name: 'HOSTILE', pts: 0 };
    const label = e.label ? e.label() : (e.tier ? tier.name : 'HOSTILE');
    let pts = 100 + tier.pts + (e.arch ? 75 : 0) + (e.boss ? 1000 : 0);
    this.hud.popup(pts > 100 ? `${label} +${pts}` : '+100', pts > 100 ? 'bonus' : '');
    if (head) { pts += 50; this.hud.popup('HEADSHOT +50', 'head'); Sound.headshot(); }
    if (weapon === 'MELEE') { pts += 50; this.hud.popup('MELEE +50', 'head'); }
    this.score += pts;
    this.streak++;
    this.hud.feed(`<span class="you">YOU</span> <span class="wpn">[${weapon}]</span> <span class="foe">${esc(label)}</span>${head ? ' <span class="hs">◉</span>' : ''}`);
    if (!e.isDog && rnd() < 0.55) this.pickups.push(new Pickup(this, e.pos));
    // specialists drop what they were carrying
    if (e.dropGun && rnd() < (e.boss ? 1 : 0.6)) this.gunPickups.push(new GunPickup(this, e.pos.clone().add(new V3(rand(-0.5, 0.5), 0, rand(-0.5, 0.5))), e.dropGun));
    Bus.emit('kill', this, e, head, weapon);
    if (this.mode === 'raid') this.raid.onRaiderKilled(e);
    const [uavEvery, strikeEvery] = Op.streakEvery();
    if (this.streak % strikeEvery === 0) {
      this.airstrikes++;
      this.hud.banner('AIRSTRIKE READY', Pad.active ? 'Press LB to mark a target' : IS_TOUCH ? 'Tap STRIKE to mark a target' : 'Press F to mark a target', 2.5);
      Sound.reward();
    } else if (this.streak % uavEvery === 0) {
      this.uavT = 30;
      this.hud.banner('UAV ONLINE', 'Enemy positions revealed on minimap', 2.5);
      Sound.reward();
    }
  }

  callAirstrike() {
    if (this.airstrikes <= 0) return;
    const cam = this.camera;
    const fwd = new V3(0, 0, -1).applyQuaternion(cam.quaternion);
    const hit = this.raycastWorld(cam.position, fwd, 250);
    if (!hit) { this.hud.popup('INVALID TARGET', 'warn'); return; }
    const pt = cam.position.clone().addScaledVector(fwd, hit.t);
    pt.y = 0;
    this.airstrikes--;
    this.strikeMarker = pt.clone();
    this.hud.popup('AIRSTRIKE INBOUND', 'bonus');
    Sound.beep(900, 0.4, 0.2);
    const dir = new V3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
    let smokeT = 0;
    this.timers.push({ t: 0, every: true, fn: (dt) => { smokeT -= dt; if (smokeT <= 0) { smokeT = 0.05; this.effects.smokeMarker(pt); } return this.strikeMarker !== null; } });
    this.timers.push({ t: 2.2, fn: () => Sound.jet() });
    for (let i = 0; i < 7; i++) {
      const p = pt.clone().addScaledVector(dir, (i - 3) * 3.2).add(new V3(rand(-1, 1), 0, rand(-1, 1)));
      this.timers.push({ t: 3.2 + i * 0.14, fn: () => this.explode(p, 8, 400, true, 'airstrike') });
    }
    this.timers.push({ t: 4.5, fn: () => { this.strikeMarker = null; } });
  }

  // ---------- waves ----------
  startWave(n) {
    this.wave = n;
    this.waveState = 'active';
    this.gunOffer = null;   // an untaken gun offer expires when the next wave starts
    this.toSpawn = 4 + n * 3;
    this.maxAlive = Math.min(3 + n, 11);
    this.spawnT = 0.5;
    this.accuracyMult = 1 + Math.min(n - 1, 8) * 0.04;
    this.reactionMult = Math.max(0.6, 1 - (n - 1) * 0.05);
    this.bossPending = n % 5 === 0;
    if (this.bossPending) { this.toSpawn++; this.hud.banner(`WAVE ${n} — WARLORD`, 'A warlord is leading this one. Bring him down.', 4); Sound.sting('boss'); }
    else this.hud.banner(`WAVE ${n}`, n === 1 ? 'Hostiles inbound — defend the compound' : `${this.toSpawn} hostiles inbound`, 3);
    Sound.horn();
    Meta.best('bestWave', n); Contracts.report('bestWave', n);
    Bus.emit('wave', this, n);
  }

  // Survival now gets everything a raid gets: tiers as the waves climb, specialists from wave 3,
  // and a warlord every fifth wave.
  survivalTier() {
    const n = this.wave, r = rnd();
    if (n >= 7 && r < Math.min(0.35, (n - 6) * 0.07)) return 2;
    if (n >= 4 && r < Math.min(0.6, 0.15 + (n - 3) * 0.08)) return 1;
    return 0;
  }
  spawnEnemy() {
    const P = this.player;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    let cands = this.level.spawnPoints.filter(s => {
      const dx = s.x - P.pos.x, dz = s.z - P.pos.z, d = Math.hypot(dx, dz);
      return d > 24 && (dx * fx + dz * fz) / d < 0.5;
    });
    if (!cands.length) cands = this.level.spawnPoints.filter(s => s.distanceTo(P.pos) > 18);
    if (!cands.length) cands = this.level.spawnPoints;
    const s = pick(cands);
    const p = this.level.nav.randomWalkableNear(s.x, s.z, 2);
    if (this.bossPending) { this.bossPending = false; Foes.spawnBoss(this, pick(Object.keys(BOSSES)), p, this.wave, true); return; }
    const arch = this.wave >= 3 && rnd() < Math.min(0.32, 0.1 + this.wave * 0.02) ? Foes.pickArch(this, true) : null;
    const e = Foes.spawn(this, p.x, p.z, this.wave, this.survivalTier(), arch);
    if (e.arch === 'sniper') { e.patrol = false; }
  }

  updateWaves(dt) {
    if (this.waveState === 'intermission') {
      this.intermission -= dt;
      if (this.intermission <= 0) this.startWave(this.wave + 1);
      return;
    }
    if (typeof Coop !== 'undefined' && Coop.guest) return;     // the host runs the waves
    const alive = this.enemies.filter(e => !e.dead).length;
    this.spawnT -= dt;
    if (this.toSpawn > 0 && alive < this.maxAlive && this.spawnT <= 0) {
      this.spawnEnemy(); this.toSpawn--; this.spawnT = rand(0.8, 2.2);
    }
    if (this.toSpawn === 0 && alive === 0) {
      const bonus = 250 * this.wave;
      this.score += bonus;
      this.waveState = 'intermission';
      this.intermission = 12;
      const N = this.arsenal.nades;
      N.frag = Math.min(4, N.frag + 2); N.smoke = Math.min(2, N.smoke + 1); N.flash = Math.min(2, N.flash + 1);
      if (this.wave % 5 === 0) { this.airstrikes++; }
      this.hud.ammoDirty = true;
      Bus.emit('waveCleared', this, this.wave);
      this.hud.banner(`WAVE ${this.wave} CLEARED`, `+${bonus} — regroup and resupply`, 4);
      Sound.reward();
      // a random upgrade for the rest of this run
      this.timers.push({ t: 4.2, fn: () => { if (this.mode !== 'survival' || this.player.dead) return; const u = Upg.grantRandomSurvival(this); if (u) this.hud.banner(u.title || `UPGRADE: ${u.name.toUpperCase()}`, u.desc, u.title ? 6 : 4); Sound.reward(); } });
    }
  }

  onPlayerDeath() {
    this.state = 'dead';
    this.arsenal.root.visible = false;
    Bus.emit('playerDeath', this);
    if (Coop.guest) {
      // down, not out: the host's game goes on, and you can get back into it
      setTimeout(() => {
        if (this.state !== 'dead' || !Coop.guest) return;
        this.el('goSub').textContent = 'YOU ARE DOWN';
        this.el('goStats').innerHTML = `<p class="goText">Your partner is still fighting.${this.mode === 'raid' ? ' Whatever was in your bag is gone.' : ''}</p>`;
        this.el('retryBtn').textContent = 'REJOIN';
        this.el('gameover').classList.add('show');
        if (document.pointerLockElement) document.exitPointerLock();
      }, 1600);
      return;
    }
    if (this.mode === 'raid') {
      this.raid.onDeath();
      setTimeout(() => {
        if (this.state !== 'dead') return;
        this.el('goSub').textContent = this.daily ? 'DAILY RAID OVER' : this.raid.worldLost ? 'PERMADEATH — THIS WORLD IS OVER' : 'YOUR PACK IS LOST';
        this.el('goStats').innerHTML = Debrief.html(this, 'death');
        this.el('retryBtn').textContent = this.daily ? 'MENU' : this.raid.worldLost ? 'NEW WORLD' : 'SAFEHOUSE';
        this.el('gameover').classList.add('show');
        if (document.pointerLockElement) document.exitPointerLock();
      }, 1600);
      return;
    }
    this.el('goSub').textContent = 'MISSION FAILED';
    this.el('retryBtn').textContent = 'REDEPLOY';
    if (this.score > this.best) { this.best = this.score; try { localStorage.setItem('iv_best', this.best); } catch (e) { /* ignore */ } }
    setTimeout(() => {
      const s = this.stats;
      const acc = s.shots ? Math.round(s.hits / s.shots * 100) : 0;
      this.el('goStats').innerHTML = `
        <div><span>WAVE REACHED</span><b>${this.wave}</b></div>
        <div><span>SCORE</span><b>${this.score.toLocaleString()}</b></div>
        <div><span>KILLS</span><b>${s.kills}</b></div>
        <div><span>HEADSHOTS</span><b>${s.headshots}</b></div>
        <div><span>ACCURACY</span><b>${acc}%</b></div>
        <div><span>TIME</span><b>${Math.floor(s.time / 60)}:${String(Math.floor(s.time % 60)).padStart(2, '0')}</b></div>
        <div><span>BEST</span><b>${this.best.toLocaleString()}</b></div>`;
      this.el('gameover').classList.add('show');
      if (document.pointerLockElement) document.exitPointerLock();
    }, 1600);
  }

  // ---------- loop ----------
  update(dt) {
    this.time += dt;
    this.stats.time += dt;
    if (this.touch) this.touch.frame(dt);
    // while the loot screen is open you stand still and hold your fire; the world carries on
    const inp = this.looting ? IDLE_INPUT : this.input, P = this.player;
    P.update(dt, inp);
    if (!P.dead && !P.downed) {
      this.arsenal.root.visible = true;
      this.arsenal.update(dt, inp, P);
      if (inp.pressed.has('KeyF')) this.callAirstrike();
      const gun = inp.pressed.has('KeyE') ? this.nearGun() : null;
      if (gun && !(this.mode === 'raid' && this.interactTarget && !this.interactTarget.passive)) gun.take();
      else if (this.mode === 'raid') {
        if (inp.pressed.has('KeyE')) this.raid.interact(this.interactTarget);
        if (inp.pressed.has('KeyH')) this.raid.useMedkit();
        if (inp.pressed.has('KeyJ')) this.usePlate();
      } else if (inp.pressed.has('KeyE')) {
        const rs = this.level.resupply;
        if (this.gunOffer) Upg.takeGunOffer(this);
        else if (Math.hypot(P.pos.x - rs.x, P.pos.z - rs.z) < 2.6 && this.resupplyCd <= 0) {
          for (const w of this.arsenal.weapons) { w.reserve = w.def.maxReserve; }
          this.arsenal.nades = { frag: 4, smoke: 2, flash: 2 };
          this.resupplyCd = 45;
          this.hud.ammoDirty = true;
          this.hud.popup('RESUPPLIED', 'ammo');
          Sound.mech(1800, 0.6, 0.12);
        }
      }
    }
    this.resupplyCd = Math.max(0, this.resupplyCd - dt);
    this.uavT = Math.max(0, this.uavT - dt);
    this.pathBudget = 1;
    Squad.update(this, dt);
    // far-off raiders who aren't in the fight think at a third of the rate (same total time)
    this.lodTick = ((this.lodTick || 0) + 1) % 3;
    const coHost = Coop.active && Coop.host;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!coHost && !e.dead && e.state !== 'combat' && !e.puppet && e.investT <= 0 && (e.sus || 0) < 0.05) {
        const dx = e.pos.x - P.pos.x, dz = e.pos.z - P.pos.z;
        if (dx * dx + dz * dz > 2500) { e.lodDt = (e.lodDt || 0) + dt; if ((i + this.lodTick) % 3) { if (!e.lodFar) Foes.setLod(e, true); continue; } e.update(Math.min(0.12, e.lodDt)); e.lodDt = 0; continue; }
      }
      if (e.lodFar) Foes.setLod(e, false);
      // co-op host: this raider may be hunting the other operator
      if (coHost && !e.dead && Coop.chooseTarget(this, e, dt)) Coop.asPeer(this, () => e.update(dt)); else e.update(dt);
    }
    this.enemies = this.enemies.filter(e => !e.gone);
    for (const sv of this.survivors) { if (coHost && sv.hostile && !sv.dead && Coop.chooseTarget(this, sv, dt)) Coop.asPeer(this, () => sv.update(dt)); else sv.update(dt); }
    for (const g of this.grenades) g.update(dt);
    this.grenades = this.grenades.filter(g => !g.done);
    this.updateHazards(dt);
    for (const p of this.pickups) p.update(dt);
    this.pickups = this.pickups.filter(p => !p.done);
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      if (t.every) { if (!t.fn(dt)) this.timers.splice(i, 1); continue; }
      t.t -= dt;
      if (t.t <= 0) { this.timers.splice(i, 1); t.fn(); }
    }
    // (in co-op a host who has paused or is talking still runs the raid for both players)
    if (this.state === 'playing' || (Coop.active && this.isFrozen())) { if (this.mode === 'raid') { if (this.raid.active) this.raid.update(dt); } else this.updateWaves(dt); }
    Bus.emit('update', this, dt);
    // FOV: the player's setting at the hip; sights scale with it
    const A = this.arsenal, base = this.settings.fov;
    this.killPunch = Math.max(0, (this.killPunch || 0) - dt * 5);
    const targetFov = lerp(base, A.w.def.adsFov * (A.w.def.scope ? 1 : base / 78), smooth(A.adsT)) + (P.sprinting ? 6 : 0) + (P.slideT > 0 ? 8 : 0) - this.killPunch * 2.5;
    this.camera.fov = damp(this.camera.fov, targetFov, 14, dt);
    this.camera.updateProjectionMatrix();
  }

  menuCamera(dt) {
    this.time += dt;
    const a = this.time * 0.05;
    this.camera.position.set(Math.cos(a) * 38, 16, Math.sin(a) * 38);
    this.camera.lookAt(0, 2, 0);
    this.camera.fov = 70; this.camera.updateProjectionMatrix();
  }

  loop(t) {
    requestAnimationFrame(tt => this.loop(tt));
    const raw = (t - this.last) / 1000;
    const dt = Math.min(0.05, raw);
    this.last = t;
    Pad.update(this, dt);
    Stats.frame(this, raw);
    // in co-op the world can't stop for one player's menu: it keeps running while you stand still
    const co = Coop.active && this.isFrozen();
    if (this.state === 'playing') this.update(dt);
    else if (this.state === 'dead' || co) { this.update(dt); }
    else if (this.state === 'menu' || this.state === 'hub') this.menuCamera(dt);
    const frozen = this.isFrozen() && !co;
    this.updateAudio(dt, frozen);
    Bus.emit('frame', this, dt);
    Graphics.update(this, dt);
    this.effects.update(frozen ? 0 : dt, this.camera, this.renderer.domElement.height);
    if (this.state !== 'menu' && this.state !== 'hub') this.hud.update(frozen ? 0 : dt);
    this.sky.position.copy(this.camera.position);
    this.sky.material.uniforms.time.value += frozen ? 0 : dt;
    // (?norender: run the game without drawing it. For automated tests, where several software-rendered pages would starve each other)
    if (this.noRender) { this.input.endFrame(); return; }
    // render
    const r = this.renderer;
    const weapon = this.state === 'playing' || frozen;
    r.info.reset();
    if (Post.on) Post.render(this, weapon);
    else {
      r.clear();
      r.render(this.scene, this.camera);
      if (weapon) { r.clearDepth(); r.render(this.arsenal.scene, this.arsenal.cam); }
    }
    Stats.countRender(r, true);
    this.input.endFrame();
  }

  // what the music and the ambient bed should be doing, from what's going on
  updateAudio(dt, frozen) {
    const P = this.player, M = Sound.music.state, A = Sound.ambient.state, inGame = this.state === 'playing' || this.state === 'dead' || frozen;
    Sound.listener(this.camera.position, P.yaw, P.pos);
    if (inGame) {
      let fight = 0, tense = 0, boss = false;
      for (const e of this.enemies) {
        if (e.dead || e.neutral) continue;
        if (e.state === 'combat' && e.seenT < 6) { fight++; if (e.boss) boss = true; }
        else if ((e.sus || 0) > 0.3 || e.alertT > 0) tense++;
      }
      for (const s of this.survivors) if (!s.dead && s.hostile) fight++;
      const raid = this.mode === 'raid' && this.raid.active ? this.raid : null;
      this.combatLv = damp(this.combatLv || 0, fight ? clamp(0.55 + fight * 0.12, 0, 1) : 0, fight ? 3 : 0.35, dt);
      M.mode = 'play'; M.combat = this.combatLv; M.tension = tense ? 0.7 : 0.15; M.boss = boss;
      M.exfil = raid && (raid.exfilZone || (raid.broadcastT !== null && raid.broadcastT !== undefined)) ? 1 : 0;
      A.on = true; A.night = !!this.nightRaid; A.calm = !fight; A.storm = typeof Weather !== 'undefined' ? Weather.k : 0;
      const ind = this.level.indoor && this.level.indoor(P.pos) ? 1 : 0;
      if (ind !== this.indoorNow) { this.indoorNow = ind; Sound.setIndoor(ind); }
      Sound.setMuffle(A.storm * 0.55);
    } else { M.mode = 'menu'; M.combat = 0; M.tension = 0; M.exfil = 0; A.on = false; A.storm = 0; Sound.setMuffle(0); if (this.indoorNow) { this.indoorNow = 0; Sound.setIndoor(0); } }
    Sound.update(dt);
  }
}
GameApp._n = new V3(); GameApp._d = new V3(); GameApp._aim = new V3(); GameApp._oa = new V3(); GameApp._ob = new V3();

// Boot. The surface textures take about a second to generate, so they are made one per frame
// behind a progress bar instead of freezing a blank page.
window.addEventListener('load', () => {
  const bar = document.getElementById('bootFill'), box = document.getElementById('boot'), label = document.getElementById('bootLabel');
  const names = ['sand', 'plaster', 'concrete', 'asphalt', 'wood', 'timber', 'container', 'sandbag', 'paint', 'grain', 'fabric', 'bark'];
  const sizes = { sand: 1024, plaster: 1024, concrete: 1024, asphalt: 1024, bark: 256 };
  let i = 0;
  const finish = () => {
    try { window.game = new GameApp(); }
    catch (err) { console.error(err); document.getElementById('menuErr').textContent = 'Failed to start WebGL: ' + err.message; }
    if (box) box.classList.remove('show');
  };
  const stepBoot = () => {
    if (i < names.length) {
      try { Tex.get(names[i], sizes[names[i]] || 512, IS_TOUCH); } catch (e) { /* the level builder will report it */ }
      i++;
      if (bar) bar.style.width = Math.round(i / (names.length + 1) * 100) + '%';
      if (label) label.textContent = i < names.length ? 'MIXING THE DUST… ' + names[i].toUpperCase() : 'BUILDING AL-QASR…';
      setTimeout(stepBoot, 0);
    } else finish();
  };
  if (new URLSearchParams(location.search).has('fastboot') || !box) finish(); else setTimeout(stepBoot, 30);
});
