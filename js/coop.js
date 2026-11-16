import './chatter.js';   // load order: see main.js
import { Bus, TAU, V3, clamp, damp, dampAngle, escHtml, rand, rnd } from './util.js';
import { Settings } from './settings.js';
import { Sound } from './audio.js';
import { Destruct } from './destruct.js';
import { Graphics } from './graphics.js';
import { Enemy } from './enemies.js';
import { ARCH_NAMES, BOSSES, Dog, Foes } from './foes.js';
import { ITEMS, NPCS, World, bagAdd, bagCount, bagTake, bagText, bagValue } from './world.js';
import { Meta } from './progress.js';
import { Upg } from './upgrades.js';
import { ExtractZone, LootCrate, Survivor } from './survivors.js';
import { esc, renderHub } from './raid.js';
import { nameTag } from './missions.js';
import { Weather } from './events.js';
import { Debrief } from './screens.js';
import { GRENADE_FUSE, Grenade, GunPickup, Pickup } from './entities.js';
// Two-player co-op over WebRTC. One player hosts; the other joins with a room code (when the server
// has signalling storage) or by swapping two pasted codes. After that the two browsers talk directly.
//
// The host runs the world: raiders, survivors, crates, waves, weather, extraction. The guest runs
// only their own operator. What crosses the wire:
//   host  -> guest   snapshots (raiders, survivors, the host's operator, raid status), spawns,
//                    crate lists, banners, explosions, hits on the guest, the end of the raid
//   guest -> host    their operator's pose, hits they land, grenades, loot requests
// On the guest every raider and survivor is a puppet that follows the snapshots; shooting one sends
// the hit to the host, which decides what it did. Both sides build the same town from the same seed.
//
// Extraction co-op uses the HOST's world: the guest is a second gun. Only the host talks to
// survivors and calls the exfil; whatever the guest is carrying at extraction goes into the host's
// stash. The guest plays on a throwaway world, so their own save is never touched.

export const Coop = {
  active: false, host: false, guest: false, pc: null, dc: null, connected: false,
  peer: null, avatar: null, proxy: null, puppets: new Map(), nextId: 0, sendT: 0, snapT: 0, lastSnap: 0, cratesKey: '', room: '', info: null,
  ICE: [{ urls: 'stun:stun.l.google.com:19302' }],

  // ---------------------------------------------------------------- connecting
  async pack(text) {
    try {
      if (typeof CompressionStream === 'undefined') throw 0;
      const buf = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
      return 'Z' + btoa(String.fromCharCode(...new Uint8Array(buf)));
    } catch (e) { return 'P' + btoa(unescape(encodeURIComponent(text))); }
  },
  async unpack(code) {
    code = String(code || '').trim().replace(/\s+/g, '');
    const bin = atob(code.slice(1));
    if (code[0] === 'P') return decodeURIComponent(escape(bin));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  },
  iceDone(pc) {
    return new Promise(res => {
      if (pc.iceGatheringState === 'complete') return res();
      const t = setTimeout(res, 4000);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  },
  newPc() {
    this.teardown();
    const pc = new RTCPeerConnection({ iceServers: this.ICE });
    pc.addEventListener('connectionstatechange', () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState) && this.pc === pc && this.connected) this.lost(); });
    this.pc = pc; return pc;
  },
  wire(dc) {
    this.dc = dc;
    const opened = () => { if (this.connected) return; this.connected = true; this.active = true; this.onConnected(); };
    dc.onopen = opened;
    if (dc.readyState === 'open') opened();      // (a channel can arrive already open)
    dc.onclose = () => { if (this.connected) this.lost(); };
    dc.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } try { this.recv(m); } catch (e) { console.error('co-op message failed', m && m.t, e); } };
  },
  send(m) { if (this.dc && this.dc.readyState === 'open') { try { this.dc.send(JSON.stringify(m)); } catch (e) { /* dropped */ } } },

  // host: make an invite. Returns the long invite code (and posts it under a room code if the server can hold it)
  async hostCreate() {
    const pc = this.newPc(); this.host = true; this.guest = false;
    this.wire(pc.createDataChannel('game', { ordered: true }));
    await pc.setLocalDescription(await pc.createOffer());
    await this.iceDone(pc);
    const invite = await this.pack(pc.localDescription.sdp);
    this.room = '';
    if (await this.signalOn()) {
      const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let room = '';
      for (let i = 0; i < 5; i++) room += A[Math.floor(rnd() * A.length)];
      try { const r = await fetch('api/signal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room, kind: 'offer', sdp: invite }) }); if (r.ok) { this.room = room; this.pollAnswer(room, pc); } } catch (e) { /* manual codes it is */ }
    }
    return invite;
  },
  async pollAnswer(room, pc) {
    for (let i = 0; i < 300 && this.pc === pc && !this.connected; i++) {
      await new Promise(r => setTimeout(r, 2000));
      try { const j = await (await fetch(`api/signal?room=${room}&kind=answer`)).json(); if (j.sdp) { await this.hostAccept(j.sdp); return; } } catch (e) { /* keep trying */ }
    }
  },
  async hostAccept(reply) { await this.pc.setRemoteDescription({ type: 'answer', sdp: await this.unpack(reply) }); },
  // guest: take an invite (or a 5-letter room code) and produce the reply
  async join(code) {
    code = String(code || '').trim();
    let room = '';
    if (/^[A-Za-z2-9]{5}$/.test(code)) {
      room = code.toUpperCase();
      const j = await (await fetch(`api/signal?room=${room}&kind=offer`)).json();
      if (!j.sdp) throw new Error(j.enabled === false ? 'This server has no room codes. Ask the host for the long invite code.' : 'No game is waiting under that room code.');
      code = j.sdp;
    }
    const pc = this.newPc(); this.host = false; this.guest = true;
    pc.ondatachannel = (e) => this.wire(e.channel);
    await pc.setRemoteDescription({ type: 'offer', sdp: await this.unpack(code) });
    await pc.setLocalDescription(await pc.createAnswer());
    await this.iceDone(pc);
    const reply = await this.pack(pc.localDescription.sdp);
    if (room) { await fetch('api/signal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room, kind: 'answer', sdp: reply }) }); return ''; }
    return reply;
  },
  async signalOn() {
    if (location.protocol === 'file:') return false;
    try { const j = await (await fetch('api/signal')).json(); return !!j.enabled; } catch (e) { return false; }
  },
  teardown() {
    const pc = this.pc, dc = this.dc; this.pc = null; this.dc = null; this.connected = false;
    try { if (dc) dc.close(); } catch (e) { /* ignore */ }
    try { if (pc) pc.close(); } catch (e) { /* ignore */ }
  },

  // ---------------------------------------------------------------- the CO-OP screen
  open() { const g = window.game; g.hideOverlays(); document.getElementById('coop').classList.add('show'); this.render(); },
  close() {
    const g = window.game;
    if (this.connected && !confirm('Leave the co-op session?')) return;
    this.end(); g.hideOverlays(); document.getElementById('menu').classList.add('show');
  },
  render(msg = '') {
    const el = document.getElementById('coopBody'); if (!el) return;
    if (this.connected) {
      el.innerHTML = this.host
        ? `<p class="goText">Your partner is connected.</p><div class="modeBtns"><button id="coopSurv">START SURVIVAL</button><button id="coopRaid" class="ghost">START A RAID</button></div>
           <p class="hint">Survival: hold the compound together. Raid: your partner joins the next raid in YOUR world (slot ${World.slot + 1}, day ${World.s.day}, ${World.dest() === 'town' ? 'the town' : 'the ' + World.dest()}). Only you can talk to survivors and call the exfil; what they carry out goes into your stash.</p>`
        : '<p class="goText">Connected. Waiting for the host to start…</p><p class="hint">You\'ll play on a temporary world: your own saves are not touched.</p>';
      if (this.host) { document.getElementById('coopSurv').onclick = () => this.launch('survival'); document.getElementById('coopRaid').onclick = () => this.launch('raid'); }
      return;
    }
    el.innerHTML = `<div class="invCols"><div><h3>HOST</h3><button id="coopHost" class="small">CREATE A GAME</button><div id="coopHostBox"></div></div>
      <div><h3>JOIN</h3><textarea id="coopCode" class="coopCode" placeholder="Room code (5 letters) or the host's invite code"></textarea><button id="coopJoin" class="small">JOIN</button><div id="coopJoinBox"></div></div></div>
      <div class="hint" id="coopMsg">${escHtml(msg || 'Two players, connected directly to each other. Works best on the same kind of network; some strict firewalls block it.')}</div>`;
    document.getElementById('coopHost').onclick = async () => {
      const box = document.getElementById('coopHostBox'); box.innerHTML = '<div class="hint">Setting up…</div>';
      try {
        const invite = await this.hostCreate();
        box.innerHTML = `${this.room ? `<p class="goText">ROOM CODE <b style="font-size:30px;letter-spacing:6px;color:var(--accent)">${this.room}</b></p><div class="hint">Give your partner this code. Or, if it doesn't work:</div>` : ''}
          <div class="hint">1. Send your partner this invite:</div><textarea class="coopCode" readonly id="coopInvite">${invite}</textarea><button class="small ghost" id="coopCopy">COPY</button>
          <div class="hint">2. Paste the reply they send back:</div><textarea class="coopCode" id="coopReply"></textarea><button class="small" id="coopAccept">CONNECT</button>`;
        document.getElementById('coopCopy').onclick = () => { try { navigator.clipboard.writeText(invite); } catch (e) { document.getElementById('coopInvite').select(); } };
        document.getElementById('coopAccept').onclick = async () => { try { await this.hostAccept(document.getElementById('coopReply').value); } catch (e) { document.getElementById('coopMsg').textContent = 'That reply code didn\'t work. Ask them to copy all of it.'; } };
      } catch (e) { box.innerHTML = '<div class="hint">Could not create a game in this browser.</div>'; }
    };
    document.getElementById('coopJoin').onclick = async () => {
      const box = document.getElementById('coopJoinBox');
      try {
        const reply = await this.join(document.getElementById('coopCode').value);
        box.innerHTML = reply ? `<div class="hint">Send this reply back to the host:</div><textarea class="coopCode" readonly id="coopMyReply">${reply}</textarea><button class="small ghost" id="coopCopy2">COPY</button>` : '<div class="hint">Joining…</div>';
        if (reply) document.getElementById('coopCopy2').onclick = () => { try { navigator.clipboard.writeText(reply); } catch (e) { document.getElementById('coopMyReply').select(); } };
      } catch (e) { document.getElementById('coopMsg').textContent = e.message && e.message.length < 120 ? e.message : 'That code didn\'t work. Check it and try again.'; }
    };
  },
  onConnected() {
    Sound.reward();
    if (!this.peer) this.peer = { pos: new V3(), yaw: 0, pitch: 0, crouch: 0, dead: false, hp: 100, name: this.host ? 'PARTNER' : 'HOST', seen: false };
    this.send({ t: 'hello', name: Meta.d.name || (this.host ? 'HOST' : 'PARTNER') });
    if (document.getElementById('coop').classList.contains('show')) this.render();
  },
  status() { const p = this.peer; return !this.connected ? 'connecting' : !p ? 'linked' : p.dead ? `${p.name} is down` : `${p.name} · ${Math.max(0, Math.ceil(p.hp))} HP`; },
  onPause() { /* the world keeps running in co-op: see GameApp.loop */ },

  // ---------------------------------------------------------------- starting and ending
  launch(mode) {
    const g = window.game;
    if (!this.host || !this.connected) return;
    this.resetSession();
    g.cheats.god = false;
    if (mode === 'raid') { g.mode = 'raid'; World.s.tutorialDone = true; }
    g.deploy(mode);
  },
  resetSession() {
    const g = window.game;
    for (const e of this.puppets.values()) if (!e.gone) e.dispose();
    this.puppets = new Map(); this.nextId = 0; this.cratesKey = ''; this.lastSnap = 0;
    if (this.avatar) { this.avatar.dispose(); this.avatar = null; }
    this.peer = { pos: new V3(), yaw: 0, pitch: 0, crouch: 0, dead: false, hp: 100, name: (this.peer && this.peer.name) || 'PARTNER', seen: false };
    const self = this;
    // what a raider sees when it's hunting the other operator instead of the local one
    this.proxy = {
      pos: new V3(), eyePos: new V3(), vel: new V3(), yaw: 0, pitch: 0, dead: true, health: 100, maxHealth: 100, sprinting: false, crouchT: 0, crouched: false, slideT: 0,
      onGround: true, lean: 0, noise: 0, shake: 0, blindT: 0, roll: 0,
      damage(amt, from) { if (!this.dead) self.send({ t: 'hurt', a: +amt.toFixed(1), f: from ? [from.x, from.y || 0, from.z] : null }); },
    };
    void g;
  },
  // the host's game has started: tell the guest everything it needs to build the same one
  onStart(g, mode) {
    if (!this.active) return;
    if (this.host) {
      this.send({ t: 'start', mode, seed: g.level.seed, opts: g.mapOpts || {}, night: !!g.nightRaid, tod: Graphics.timeName, diff: g.mode === 'raid' ? World.s.difficulty : Settings.data.difficulty, day: World.s.day, raid: mode === 'raid' ? this.raidInfo(g) : null });
      this.spawnAvatar(g);
    } else {
      // the guest's town is built: ask the host for anything that changed while it was loading
      this.ready = true; this.send({ t: 'ready' });
    }
  },
  // host: what has been broken or opened since the raid began
  syncState(g) {
    const dyn = g.level.dyn; if (!dyn) return;
    this.send({ t: 'sync', dead: dyn.all.map((o, i) => (o.dead && o.kind !== 'door' ? i : -1)).filter(i => i >= 0), door: !!(dyn.door && dyn.door.dead) });
    this.cratesKey = '';
  },
  raidInfo(g) {
    const raid = g.raid;
    return { zones: raid.zones.map(z => [z.pos.x, z.pos.z]), crates: this.crateList(raid), sv: g.survivors.map(s => [s.leaderId, +s.pos.x.toFixed(2), +s.pos.z.toFixed(2), +s.yaw.toFixed(2), s.isGuard ? 1 : 0, s.guardTitle || '', s.ally ? 1 : 0]) };
  },
  crateList(raid) { return raid.crates.map(c => [+c.pos.x.toFixed(2), +c.pos.y.toFixed(2), +c.pos.z.toFixed(2), c.kind, c.label, c.owner || '', (c.locked ? 1 : 0) | (c.marked ? 2 : 0) | (c.opened ? 4 : 0)]); },
  // guest: build the host's game
  guestStart(m) {
    const g = window.game;
    this.resetSession(); this.info = m; this.ready = false;
    if (!World.sandbox) { const w = World.fresh({ difficulty: m.diff }); w.tutorialDone = true; w.day = m.day || 3; World.enterSandbox(w); }
    this.mapOpts = m.opts || {}; this.night = !!m.night;
    g.forceSeed = m.seed; g.cheats.god = false; g.daily = false;
    g.deploy(m.mode);
  },
  // guest: populate a raid from what the host sent, instead of rolling one
  guestRaidStart(g) {
    const raid = g.raid, m = this.info.raid;
    raid.clear(); raid.active = true; raid.bag = {};
    Object.assign(raid, { hostile: {}, parley: true, stole: {}, stoleSeen: {}, intelGiven: {}, healed: {}, jobKills: 0, kills: 0, killed: [], extractT: 0, warnT: 0, warned: true, talkedVex: true, checkpointLeft: null, reinforceT: 1e9, tierSeen: 0, tierKills: {}, alarmT: -99, exfilZone: null, allySent: true, broadcastT: null, extractTime: 15, healT: 0, time: 0, objectives: [], missionCands: {}, bountyT: null, hunters: [], evAt: null, ev: null, fieldGun: null, companion: null, diff: 3, clockBonus: 0 });
    for (const [x, z] of m.zones) raid.zones.push(new ExtractZone(g, x, z));
    this.applyCrates(g, m.crates);
    m.sv.forEach(([id, x, z, yaw, guard, title, ally], i) => {
      const sv = new Survivor(g, id, x, z, { guard: !!guard, yaw, difficulty: 3 });
      if (title) { sv.guardTitle = title; sv.tagState = ''; sv.drawTag(); }
      sv.puppet = true; sv.nid = 's' + i; sv.net = { x, y: 0, z, yaw, t: performance.now() }; sv.ally = !!ally;
      g.survivors.push(sv); this.puppets.set(sv.nid, sv);
    });
  },
  applyCrates(g, list) {
    const raid = g.raid;
    list.forEach(([x, y, z, kind, label, owner, f], i) => {
      let c = raid.crates[i];
      if (!c) { c = new LootCrate(g, x, z, { scrap: 1 }, { y, kind, label, owner: owner || null, locked: !!(f & 1), marked: !!(f & 2) }); c.remote = true; raid.crates.push(c); }
      c.locked = !!(f & 1); c.marked = !!(f & 2);
      if ((f & 4) && !c.opened) { c.loot = {}; c.opened = true; c.marked = false; c.lid.material = c.mats.dim; c.lid.position.y += 0.25; c.lid.rotation.x = -0.9; }
    });
  },
  spawnAvatar(g) {
    if (this.avatar) this.avatar.dispose();
    const a = new Enemy(g, g.player.pos.x, g.player.pos.z, 1, 0), M = Foes.mats();
    const blue = Coop.blue || (Coop.blue = new THREE.MeshStandardMaterial({ color: 0x2f5f8a, roughness: 0.85 })); blue.userData.keep = true;
    Foes.recolor(a, blue, null); void M;
    nameTag(a, (this.peer && this.peer.name) || 'PARTNER', 'OPERATOR', g.hud.pal().friend);
    a.puppet = true; this.avatar = a;
  },
  // the raid (or run) is over on the host
  onRaidEnd(g, raid, info) {
    if (!this.active || !this.host) return;
    const z = raid.exfilZone, p = this.peer;
    const together = info.how === 'extract' && p && !p.dead && z && Math.hypot(p.pos.x - z.pos.x, p.pos.z - z.pos.z) < z.r + 6;
    this.send({ t: 'end', how: info.how, together: !!together, kills: raid.kills });
  },
  afterDeath() {
    const g = window.game;
    if (this.guest) {
      // back on your feet next to your partner, with nothing in your bag
      const at = this.peer && this.peer.seen ? g.level.nav.randomWalkableNear(this.peer.pos.x, this.peer.pos.z, 3) : g.level.playerStart;
      const yaw = g.player.yaw;
      g.hideOverlays(); g.player.reset(at); g.player.yaw = yaw; g.player.maxHealth = 100; g.arsenal.root.visible = true;
      for (const w of g.arsenal.weapons) { w.mag = w.def.mag; w.reserve = Math.max(w.reserve, Math.round(w.def.reserve * 0.5)); }
      if (g.mode === 'raid') g.raid.bag = {};
      g.state = 'playing'; g.hud.ammoDirty = true; g.requestLock();
      return;
    }
    this.send({ t: 'end', how: 'death' });
    if (g.mode === 'raid') g.raid.afterDeath(); else g.toMenu();
  },
  lost() { const g = window.game; this.end(); if (g && g.hud) g.hud.toast('CO-OP: CONNECTION LOST'); },
  end() {
    const g = window.game, wasGuest = this.guest, was = this.active;
    this.teardown();
    for (const e of this.puppets.values()) if (!e.gone) e.dispose();
    this.puppets = new Map();
    if (this.avatar) { this.avatar.dispose(); this.avatar = null; }
    this.active = false; this.host = false; this.guest = false; this.peer = null; this.proxy = null;
    if (was && wasGuest && g) {
      // the guest's game can't go on without its host
      g.enemies = g.enemies.filter(e => !e.puppet); g.survivors = g.survivors.filter(s => !s.puppet);
      g.raid.clear(); World.leaveSandbox();
      if (g.state !== 'menu') g.toMenu();
    }
  },

  // ---------------------------------------------------------------- every frame
  tick(g, dt) {
    if (!this.active || !this.connected) return;
    const P = g.player, playing = g.state !== 'menu' && g.state !== 'hub';
    if (this.avatar && this.peer) this.updateAvatar(g, dt);
    if (!playing) return;
    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 1 / 15;
      const pose = [+P.pos.x.toFixed(2), +P.pos.y.toFixed(2), +P.pos.z.toFixed(2), +P.yaw.toFixed(3), +P.pitch.toFixed(2), (P.crouched ? 1 : 0) | (P.dead ? 2 : 0) | (P.sprinting ? 4 : 0) | (P.slideT > 0 ? 8 : 0), Math.round(P.health), +P.vel.x.toFixed(1), +P.vel.z.toFixed(1)];
      if (this.guest) this.send({ t: 'p', p: pose });
      else this.hostPose = pose;
    }
    if (this.host) {
      this.snapT -= dt;
      if (this.snapT <= 0) { this.snapT = 1 / 12; this.sendSnapshot(g); }
    } else {
      // puppets nobody has mentioned for a while are gone
      const now = performance.now();
      for (const [id, e] of this.puppets) if (!e.dead && typeof id === 'number' && now - e.net.t > 1500) { e.dispose(); this.puppets.delete(id); }
      g.enemies = g.enemies.filter(e => !e.gone);
    }
  },
  sendSnapshot(g) {
    const es = [], fresh = [];
    for (const e of g.enemies) {
      if (e.gone) continue;
      if (!e.nid) { e.nid = ++this.nextId; fresh.push([e.nid, e.isDog ? 'dog' : e.boss ? 'boss' : 'e', e.tier || 0, e.boss ? (BOSSES[e.bossId].arch || '') : (e.arch || ''), e.bossId || '', e.mule ? 1 : 0]); }
      if (e.dead && e.netDead) continue;
      if (e.dead) e.netDead = true;
      es.push([e.nid, +e.pos.x.toFixed(2), +e.pos.y.toFixed(2), +e.pos.z.toFixed(2), +e.yaw.toFixed(2), +e.crouch.toFixed(1),
        (e.dead ? 1 : 0) | (e.state === 'combat' ? 2 : 0) | (e.blindT > 0 ? 4 : 0) | (e.marked ? 8 : 0) | (e.bounty ? 16 : 0) | (e.neutral ? 32 : 0) | (e.shieldDownT > 0 ? 64 : 0) | (e.revealT > 0 ? 128 : 0), Math.max(0, Math.round(e.hp))]);
    }
    const m = { t: 's', e: es, p: this.hostPose, sc: g.score };
    if (fresh.length) m.n = fresh;
    if (g.mode === 'raid') {
      const raid = g.raid;
      m.sv = g.survivors.map(s => [+s.pos.x.toFixed(2), +s.pos.z.toFixed(2), +s.yaw.toFixed(2), (s.dead ? 1 : 0) | (s.hostile ? 2 : 0) | (s.captive ? 4 : 0)]);
      m.r = [+raid.time.toFixed(1), raid.exfilZone ? raid.zones.indexOf(raid.exfilZone) : -1, +raid.extractT.toFixed(1), raid.extractTime, +Weather.k.toFixed(2), Weather.state, Object.keys(raid.hostile).filter(k => raid.hostile[k])];
      const key = raid.crates.length + ':' + raid.crates.map(c => (c.opened ? 1 : 0) + (c.locked ? 2 : 0) + (c.marked ? 4 : 0)).join('');
      if (key !== this.cratesKey) { this.cratesKey = key; this.send({ t: 'crates', list: this.crateList(raid) }); }
      if (g.survivors.length !== this.svCount) { this.svCount = g.survivors.length; }
    } else m.w = [g.wave, g.waveState, g.toSpawn, +g.intermission.toFixed(1), g.airstrikes];
    this.send(m);
  },
  updateAvatar(g, dt) {
    const a = this.avatar, p = this.peer;
    if (!p.seen) { a.mesh.visible = false; return; }
    a.mesh.visible = !p.dead || a.dead;
    if (p.dead) { if (!a.dead) { a.dead = true; a.die(new V3(0, 0, 1), false, 'bullet'); } a.updateDeath(dt); return; }
    if (a.dead) { this.spawnAvatar(g); return; }
    const d = a.pos.distanceTo(p.pos), k = d > 6 ? 1 : 1 - Math.exp(-14 * dt), ox = a.pos.x, oz = a.pos.z;
    a.pos.lerp(p.pos, k); a.yaw = dampAngle(a.yaw, p.yaw, 14, dt); a.crouch = damp(a.crouch, p.crouch, 10, dt);
    a.canSee = false; a.animate(dt, Math.hypot(a.pos.x - ox, a.pos.z - oz) / Math.max(dt, 1e-3));
    a.torso.rotation.x = -p.pitch * 0.5;
  },

  // host: which operator should this raider be hunting?
  chooseTarget(g, e, dt) {
    const p = this.peer;
    if (!p || !p.seen || p.dead) { e.tgtPeer = false; return false; }
    if (g.player.dead) { e.tgtPeer = true; return true; }
    e.tgtT = (e.tgtT || 0) - dt;
    if (e.tgtT > 0) return !!e.tgtPeer;
    e.tgtT = 0.7 + rnd() * 0.4;
    const eye = Coop._a.set(e.pos.x, e.pos.y + 1.5, e.pos.z), P = g.player;
    const dL = e.pos.distanceTo(P.pos), dP = e.pos.distanceTo(p.pos);
    const sL = dL < 70 && g.sightClear(eye, P.eyePos), sP = dP < 70 && g.sightClear(eye, this.proxy.eyePos);
    e.tgtPeer = sL === sP ? dP < dL * (e.tgtPeer ? 1.15 : 0.87) : sP;
    return e.tgtPeer;
  },
  // host: run something with the other operator standing in for the local player
  asPeer(g, fn) { const real = g.player; g.player = this.proxy; try { return fn(); } finally { g.player = real; } },

  // guest: a raider or survivor follows the last snapshot
  puppet(e, dt) {
    const n = e.net; if (!n) return;
    const ox = e.pos.x, oz = e.pos.z, far = Math.hypot(n.x - ox, n.z - oz) > 6;
    const k = far ? 1 : 1 - Math.exp(-12 * dt);
    e.pos.x += (n.x - ox) * k; e.pos.z += (n.z - oz) * k; e.pos.y += ((n.y || 0) - e.pos.y) * k;
    e.yaw = dampAngle(e.yaw, n.yaw, 12, dt);
    if (n.crouch !== undefined) e.crouch = damp(e.crouch, n.crouch, 8, dt);
    e.flinch -= dt; e.revealT -= dt; if (e.blindT > 0) e.blindT -= dt;
    const hs = Math.hypot(e.pos.x - ox, e.pos.z - oz) / Math.max(dt, 1e-3);
    if (e.isDog) {
      e.walkPhase += dt * (3 + hs * 2.4) * (hs > 0.2 ? 1 : 0);
      const sw = Math.sin(e.walkPhase) * clamp(hs / 4, 0, 1) * 0.9;
      e.legs[0].hip.rotation.x = sw; e.legs[1].hip.rotation.x = -sw; e.mesh.position.copy(e.pos); e.mesh.rotation.y = e.yaw;
    } else { e.canSee = e.state === 'combat'; e.animate(dt, Math.min(hs, 6)); }
    if (e.updateTag) e.updateTag();
    if (e.laser) e.laser.visible = false;
  },

  // ---------------------------------------------------------------- messages
  recv(m) {
    const g = window.game, P = g.player;
    switch (m.t) {
      case 'hello': if (!m.ack) this.send({ t: 'hello', ack: 1, name: Meta.d.name || (this.host ? 'HOST' : 'PARTNER') });
        if (this.peer) this.peer.name = String(m.name || 'PARTNER').replace(/[^\w \-]/g, '').slice(0, 12).toUpperCase() || 'PARTNER'; else this.peer = { pos: new V3(), yaw: 0, pitch: 0, crouch: 0, dead: false, hp: 100, name: String(m.name || 'PARTNER').replace(/[^\w \-]/g, '').slice(0, 12).toUpperCase() || 'PARTNER', seen: false }; break;
      case 'start': if (this.guest) this.guestStart(m); break;
      case 'p': this.pose(m.p); break;
      case 's': if (this.guest && this.ready) this.snapshot(g, m); break;
      case 'crates': if (this.guest && this.ready && g.mode === 'raid') this.applyCrates(g, m.list); break;
      case 'hit': if (this.host) this.onHit(g, m); break;
      case 'dhit': if (this.host) { const o = g.level.dyn.all[m.i]; if (o) Destruct.hit(o, m.d, null, null, true); } break;
      case 'ready': if (this.host) this.syncState(g); break;
      case 'sync': if (this.guest && this.ready) { this.applying = true; try { for (const i of m.dead || []) { const o = g.level.dyn.all[i]; if (o && !o.dead) Destruct.destroy(o, false); } } finally { this.applying = false; } if (m.door) Destruct.openDoor(g); } break;
      case 'destroy': if (this.guest && this.ready) { const o = g.level.dyn.all[m.i]; if (o && !o.dead) { this.applying = true; try { Destruct.destroy(o, false); } finally { this.applying = false; } } } break;
      case 'door': if (this.guest && this.ready) Destruct.openDoor(g); break;
      case 'kill': if (this.guest) this.onKillMsg(g, m); break;
      case 'hurt': if (!P.dead) P.damage(m.a, m.f ? new V3(m.f[0], m.f[1], m.f[2]) : P.pos); break;
      case 'efire': if (this.guest) this.onEnemyFire(g, m); break;
      case 'shot': this.onPeerShot(g, m); break;
      case 'nade': { const gr = new Grenade(g, new V3(...m.p), new V3(...m.v), false, m.f, m.k); gr.ghost = true; gr.fromPeer = true; g.grenades.push(gr); break; }
      case 'boom': if (this.guest) { const p = new V3(...m.p); g.effects.explosion(p); const s = Sound.spatial(P.pos, P.yaw, p, 200); Sound.explosion(0.35 + s.vol * 0.9, s.pan); P.shake = Math.max(P.shake, clamp(1.1 - s.dist / 35, 0, 1)); } break;
      case 'banner': if (this.guest) g.hud.banner(String(m.b).slice(0, 80), String(m.s).slice(0, 200), +m.d || 3, true); break;
      case 'wave': if (this.guest) this.onWave(g, m); break;
      case 'loot': this.host ? this.onLootRequest(g, m) : this.onLootReply(g, m); break;
      case 'bag': if (this.host) this.onPartnerBag(g, m); break;
      case 'end': if (this.guest) this.onEnd(g, m); else if (m.how === 'left') this.lost(); break;
    }
  },
  pose(a) {
    const p = this.peer; if (!p || !a) return;
    p.pos.set(a[0], a[1], a[2]); p.yaw = a[3]; p.pitch = a[4]; p.crouch = a[5] & 1 ? 1 : 0; p.dead = !!(a[5] & 2); p.hp = a[6]; p.seen = true;
    const x = this.proxy; if (!x) return;
    x.pos.copy(p.pos); x.eyePos.set(a[0], a[1] + (p.crouch ? 1.02 : 1.62), a[2]); x.yaw = a[3]; x.pitch = a[4]; x.dead = p.dead; x.health = a[6];
    x.crouched = !!p.crouch; x.crouchT = p.crouch; x.sprinting = !!(a[5] & 4); x.slideT = a[5] & 8 ? 0.3 : 0; x.vel.set(a[7] || 0, 0, a[8] || 0); x.noise = x.sprinting ? 2 : Math.hypot(x.vel.x, x.vel.z) > 1.2 && !x.crouched ? 1 : 0;
  },
  snapshot(g, m) {
    const now = performance.now();
    if (m.p) this.pose(m.p);
    if (!this.avatar && this.peer && this.peer.seen) this.spawnAvatar(g);
    g.score = m.sc || 0;
    for (const [id, kind, tier, arch, bossId, mule] of m.n || []) {
      if (this.puppets.has(id)) continue;
      let e;
      if (kind === 'dog') { e = new Dog(g, 0, 0, 3); g.enemies.push(e); }
      else if (kind === 'boss' && BOSSES[bossId]) e = Foes.spawnBoss(g, bossId, { x: 0, z: 0 }, 3);
      else { e = new Enemy(g, 0, 0, 3, tier); if (arch && ARCH_NAMES[arch]) Foes.apply(e, arch); g.enemies.push(e); }
      if (mule) { e.mule = true; e.marked = true; nameTag(e, 'CONVOY MULE', 'CARRYING THE STRONGBOX', '#ffc23a'); }
      e.puppet = true; e.nid = id; e.think = null; e.net = null; e.mesh.visible = false;
      this.puppets.set(id, e);
    }
    for (const [id, x, y, z, yaw, crouch, f, hp] of m.e) {
      const e = this.puppets.get(id); if (!e) continue;
      const first = !e.net;
      e.net = { x, y, z, yaw, crouch, t: now };
      if (first) { e.pos.set(x, y, z); e.yaw = yaw; e.mesh.visible = true; e.mesh.position.copy(e.pos); }
      e.hp = hp; e.state = f & 2 ? 'combat' : 'hunt'; e.sus = f & 2 ? 1 : 0; e.marked = !!(f & 8) || !!e.mule; e.bounty = !!(f & 16); e.neutral = !!(f & 32);
      if (f & 4) e.blindT = Math.max(e.blindT, 0.3); if (f & 128) e.revealT = Math.max(e.revealT, 0.4);
      if (e.shieldMesh) e.shieldDownT = f & 64 ? 1 : 0;
      if ((f & 1) && !e.dead) { e.pos.set(x, y, z); e.die(e.lastHitDir || new V3(Math.sin(yaw), 0, Math.cos(yaw)), !!e.lastHitHead, e.lastHitCause || 'bullet'); }
    }
    if (m.sv && g.mode === 'raid') {
      m.sv.forEach(([x, z, yaw, f], i) => {
        const sv = this.puppets.get('s' + i); if (!sv) return;
        sv.net = { x, y: 0, z, yaw, t: now }; sv.hostile = !!(f & 2); sv.captive = !!(f & 4);
        if ((f & 1) && !sv.dead) { sv.dead = true; Enemy.prototype.die.call(sv, new V3(0, 0, 1), false, 'bullet'); }
      });
      const raid = g.raid, r = m.r;
      raid.time = r[0]; raid.exfilZone = r[1] >= 0 ? raid.zones[r[1]] || null : null; raid.extractT = r[2]; raid.extractTime = r[3];
      raid.hostile = {}; for (const f of r[6]) raid.hostile[f] = true;
      if (!Weather.base) Weather.base = { d: g.scene.fog.density, c: g.scene.fog.color.clone(), sun: g.sun.intensity, hemi: g.hemi.intensity, cloud: g.sky.material.uniforms.cloudCover.value };
      if (Math.abs(Weather.k - r[4]) > 0.005 || Weather.state !== r[5]) { Weather.k = r[4]; Weather.state = r[5]; Weather.apply(g, r[4]); }
    } else if (m.w) { g.wave = m.w[0]; g.waveState = m.w[1]; g.toSpawn = m.w[2]; g.intermission = m.w[3]; }
    this.lastSnap = now;
  },
  // host: the guest hit something
  onHit(g, m) {
    const e = typeof m.i === 'string' ? g.survivors[+m.i.slice(1)] : g.enemies.find(x => x.nid === m.i);
    if (!e || e.dead) return;
    const dir = new V3(m.x || 0, 0, m.z || 1).normalize(), dmg = clamp(+m.d || 0, 0, m.c === 'takedown' ? 99999 : 1500);
    const quiet = m.c === 'takedown' && e.state !== 'combat' && !e.boss && !e.isDog;
    const killed = this.asPeer(g, () => e.takeDamage(m.c === 'takedown' && !quiet ? 200 : dmg, !!m.h, dir, quiet ? 'takedown' : m.c === 'takedown' ? 'melee' : m.c || 'bullet'));
    e.tgtPeer = true; e.tgtT = 2;
    if (killed && !(e instanceof Survivor)) { g.onKill(e, !!m.h, 'PARTNER', true); this.send({ t: 'kill', i: e.nid, h: !!m.h, a: e.arch || '', d: e.dropGun || '', q: quiet ? 1 : 0 }); }
  },
  onKillMsg(g, m) {
    const e = this.puppets.get(m.i); if (!e) return;
    g.hud.hitmarker(true, !!m.h); Sound.hitmarker(true); if (m.h) Sound.headshot();
    g.stats.kills++; g.killPunch = m.h ? 1 : 0.6; if (m.h) g.stats.headshots++;
    g.hud.popup(m.q ? 'SILENT TAKEDOWN' : m.h ? 'HEADSHOT' : 'KILL', m.h ? 'head' : '');
    g.hud.feed(`<span class="you">YOU</span> <span class="wpn">killed</span> <span class="foe">${esc(e.label())}</span>${m.h ? ' <span class="hs">◉</span>' : ''}`);
    Bus.emit('kill', g, e, !!m.h, 'CO-OP');
    if (m.q) Bus.emit('takedown', g, e);
    if (!e.isDog && rnd() < 0.55) g.pickups.push(new Pickup(g, e.pos));
    if (m.d && rnd() < 0.6) g.gunPickups.push(new GunPickup(g, e.pos.clone().add(new V3(0.4, 0, 0.3)), m.d));
  },
  onEnemyFire(g, m) {
    const e = this.puppets.get(m.i); if (!e || e.dead || !e.muzzle) return;
    const P = g.player, mz = new V3(); e.muzzle.getWorldPosition(mz);
    const to = new V3(...m.to);
    if (rnd() < 0.6 || m.k) g.effects.tracer(mz, to, m.k === 'sniper' ? 520 : 260, m.k === 'sniper' ? 9 : 2.5);
    g.effects.muzzleFlash(mz, 0.6);
    const s = Sound.spatial(P.pos, P.yaw, e.pos, m.k === 'sniper' ? 220 : 130); Sound.gun(e.gunSound || 'rifle', 0.25 + s.vol * 0.6, s.pan, s.dist > 25);
    if (to.distanceTo(P.eyePos) < 3 && rnd() < 0.5) Sound.whiz(rand(-0.6, 0.6));
    e.recoil = 0.06; e.revealT = 1.5;
  },
  onPeerShot(g, m) {
    const a = this.avatar, P = g.player; if (!a || !this.peer || !this.peer.seen) return;
    const from = new V3(...m.o), dir = new V3(...m.d), hit = g.raycastWorld(from, dir, 80), to = from.clone().addScaledVector(dir, hit ? hit.t : 80);
    const mz = new V3(); a.muzzle.getWorldPosition(mz);
    g.effects.tracer(mz, to, 380, 4); g.effects.muzzleFlash(mz, 0.6);
    if (hit) g.effects.impact(to, hit.normal);
    const s = Sound.spatial(P.pos, P.yaw, a.pos, 130); Sound.gun(m.k, 0.25 + s.vol * 0.6, s.pan, s.dist > 25, !!m.s);
    a.recoil = 0.06;
    if (this.host && !m.s) g.alertEnemies(a.pos, m.n || 45);
  },
  onWave(g, m) {
    if (!m.cleared) return;
    const N = g.arsenal.nades; N.frag = Math.min(4, N.frag + 2); N.smoke = Math.min(2, N.smoke + 1); N.flash = Math.min(2, N.flash + 1);
    g.hud.ammoDirty = true;
    g.timers.push({ t: 4.2, fn: () => { if (g.player.dead || !this.active) return; const u = Upg.grantRandomSurvival(g); if (u) g.hud.banner(u.title || `UPGRADE: ${u.name.toUpperCase()}`, u.desc, u.title ? 6 : 4, true); Sound.reward(); } });
  },
  // ---- loot: the host owns the crates
  onLootRequest(g, m) {
    const raid = g.raid, c = raid.crates[m.i];
    if (!c || c.opened) { this.send({ t: 'loot', i: m.i, got: {}, opened: true }); return; }
    if (c.locked) { if (!m.key) return; c.locked = false; }
    if (c.owner && World.npc(c.owner).alive && !raid.hostile[NPCS[c.owner].faction]) this.asPeer(g, () => raid.theft(c.owner));
    const tmp = {}, room = Math.max(0, +m.room || 0), got = {};
    for (const [k, n] of Object.entries(c.loot)) for (let j = 0; j < n && bagCount(tmp) < room; j++) { bagAdd(tmp, k); bagAdd(got, k); c.loot[k]--; }
    for (const k of Object.keys(c.loot)) if (!c.loot[k]) delete c.loot[k];
    if (!bagCount(c.loot)) { c.opened = true; c.marked = false; c.lid.material = c.mats.dim; c.lid.position.y += 0.25; c.lid.rotation.x = -0.9; if (c.isCache) { World.s.cacheLooted = true; World.save(); } if (c.lostGear) { World.s.lostGear = null; World.save(); } }
    this.send({ t: 'loot', i: m.i, got, opened: c.opened, usedKey: !!m.key });
  },
  onLootReply(g, m) {
    const raid = g.raid, c = raid.crates[m.i];
    this.lootWait = false;
    if (m.usedKey) bagTake(raid.bag, 'key');
    for (const [k, n] of Object.entries(m.got || {})) { if (!ITEMS[k]) continue; bagAdd(raid.bag, k, n); g.hud.popup(`+${n} ${ITEMS[k].name.toUpperCase()}`, 'ammo'); }
    if (!bagCount(m.got || {})) g.hud.popup(m.opened ? 'EMPTY' : 'BAG FULL', m.opened ? '' : 'warn'); else { Sound.mech(1600, 0.4, 0.08); if (c) Bus.emit('loot', g, c, m.got); }
  },
  onPartnerBag(g, m) {
    const items = {}; for (const [k, n] of Object.entries(m.items || {})) if (ITEMS[k] && n > 0 && n < 60 && !ITEMS[k].quest) items[k] = Math.round(n);
    if (!bagCount(items)) return;
    for (const [k, n] of Object.entries(items)) bagAdd(World.s.stash, k, n);
    World.save(); g.hud.toast(`YOUR PARTNER BROUGHT OUT ${bagText(items).toUpperCase()}`);
    if (g.state === 'hub' && document.getElementById('hub').classList.contains('show')) renderHub(g);
  },
  onEnd(g, m) {
    const raidMode = g.mode === 'raid', bag = raidMode ? Object.assign({}, g.raid.bag) : {}, out = m.how === 'extract' && m.together && !g.player.dead;
    if (raidMode && out) { this.send({ t: 'bag', items: bag }); Meta.stat('coopExtracts'); Meta.stat('extracts'); }
    const html = `<div class="goStatsGrid"><div><span>YOUR KILLS</span><b>${g.stats.kills}</b></div><div><span>HEADSHOTS</span><b>${g.stats.headshots}</b></div>${raidMode ? `<div><span>CARRIED OUT</span><b>${out ? bagValue(bag) : 0}</b></div>` : `<div><span>WAVE</span><b>${g.wave}</b></div>`}</div>
      <p class="goText">${raidMode ? (out ? `You extracted together. Your ${bagCount(bag) ? bagText(bag) : 'empty bag'} went into the host's stash.` : m.how === 'extract' ? 'The host extracted without you: you weren\'t at the flare.' : 'Your partner was killed. The raid is over.') : 'The host went down. The run is over.'}</p>`;
    for (const e of this.puppets.values()) if (!e.gone) e.dispose();
    this.puppets = new Map(); g.enemies = []; g.survivors = [];
    g.raid.clear();
    Debrief.show(g, { title: out ? 'EXTRACTED TOGETHER' : m.how === 'extract' ? 'LEFT BEHIND' : 'RAID OVER', sub: 'CO-OP', html, btn: 'BACK TO THE LOBBY', onNext: () => { g.toMenu(); if (this.connected) this.open(); } });
  },
  drawMap(c, S, C) {
    const p = this.peer; if (!p || !p.seen || p.dead) return;
    c.fillStyle = C.friend; c.strokeStyle = '#fff'; c.lineWidth = 2;
    c.beginPath(); c.arc((p.pos.x + 50) * S, (p.pos.z + 50) * S, 6, 0, TAU); c.fill(); c.stroke();
  },
};
Coop._a = new V3();

// ---- hooks into the game ----
Bus.on('frame', (g, dt) => Coop.tick(g, dt));
Bus.on('start', (g, mode) => Coop.onStart(g, mode));
Bus.on('raidEnd', (g, raid, info) => Coop.onRaidEnd(g, raid, info));
Bus.on('playerDeath', (g) => { if (Coop.active && Coop.host && g.mode !== 'raid') Coop.send({ t: 'end', how: 'death' }); });
Bus.on('explosion', (g, pos, radius, kind) => {
  if (!Coop.active || !Coop.host) return;
  Coop.send({ t: 'boom', p: [pos.x, pos.y, pos.z] });
  // the blast reaches the other operator too
  const x = Coop.proxy; if (!x || x.dead) return;
  const src = pos.clone(); src.y = Math.max(src.y, 0.3);
  const d = x.eyePos.distanceTo(src), pr = radius * 0.85;
  if (d < pr && g.lineClear(src, x.eyePos)) x.damage(130 * Math.pow(1 - d / pr, 0.8) * (kind === 'airstrike' ? 1.2 : 1), pos);
});
Bus.on('efire', (e, to, kind) => { if (Coop.active && Coop.host && e.nid) Coop.send({ t: 'efire', i: e.nid, to: [+to.x.toFixed(1), +to.y.toFixed(1), +to.z.toFixed(1)], k: kind || '' }); });
Bus.on('shot', (g, w) => {
  if (!Coop.active) return;
  const cam = g.camera, d = new V3(0, 0, -1).applyQuaternion(cam.quaternion);
  Coop.send({ t: 'shot', k: w.def.sound, s: w.def.sup ? 1 : 0, n: w.def.noise, o: [+cam.position.x.toFixed(2), +cam.position.y.toFixed(2), +cam.position.z.toFixed(2)], d: [+d.x.toFixed(3), +d.y.toFixed(3), +d.z.toFixed(3)] });
});
Bus.on('grenade', (g, from, vel, kind) => { if (Coop.active) Coop.send({ t: 'nade', p: [from.x, from.y, from.z], v: [vel.x, vel.y, vel.z], k: kind, f: GRENADE_FUSE[kind] || 2.6 }); });
Bus.on('enemyGrenade', (g, from, vel, fuse, kind) => { if (Coop.active && Coop.host) Coop.send({ t: 'nade', p: [from.x, from.y, from.z], v: [vel.x, vel.y, vel.z], k: kind, f: fuse }); });
Bus.on('destroyed', (obj) => { const g = window.game; if (Coop.active && Coop.host && g.level.dyn) Coop.send({ t: 'destroy', i: g.level.dyn.all.indexOf(obj) }); });
Bus.on('banner', (big, small, dur) => { if (Coop.active && Coop.host) Coop.send({ t: 'banner', b: big, s: small, d: dur }); });
Bus.on('waveCleared', (g, n) => { if (Coop.active && Coop.host) Coop.send({ t: 'wave', n, cleared: true }); });
Bus.on('doorOpened', () => { if (Coop.active && Coop.host) Coop.send({ t: 'door' }); });
addEventListener('beforeunload', () => { if (Coop.active) Coop.send({ t: 'end', how: 'left' }); });
