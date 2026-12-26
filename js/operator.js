import './chatter.js';   // load order: see main.js
import { Bus, TAU, V3, escHtml, pick, rand, rnd } from './util.js';
import { Sound } from './audio.js';
import { Foes } from './foes.js';
import { ITEMS, World, bagAdd, bagCount, bagTake } from './world.js';
import { ACHIEVEMENTS, Meta, Perks } from './progress.js';
import { Upg, bagLimit } from './upgrades.js';
import { ExtractZone, LootCrate } from './survivors.js';
import { Raid, renderHub, richLoot, tierFor } from './raid.js';
import { Tutorial } from './tutorial.js';
import { RaidEvents } from './events.js';
import { Debrief, Screens } from './screens.js';
import { Models } from './models.js';
// The operator: a second skill tree that sits beside the XP perks, plus the field economy around it.
//   Skills      one point for every extraction, spent in five branches of four
//   MIA         die and the operator's skills go missing with your dog tags. Walk back in, pick the
//               tags up where you fell and extract with them, or pay a broker the ransom
//   Cash        earned in the raid (kills, crates, contracts), banked when you extract, lost if you die
//   Buy stations   spend raid cash on plates, kits, ammo, a UAV, an airstrike or a private exfil
//   Contract phones   pick up a field contract: hunt a squad, secure intel, raid a cache, or be Most Wanted
//   Self-revive    a kit puts you on the ground instead of in it, and you get back up
//   Field upgrade  a recon drone on a cooldown (N, the FIELD button, or LB with no airstrike ready)
// It only hooks in from outside: Bus events, and wrappers around a few methods of earlier modules.

export const OP_BRANCHES = ['POINT MAN', 'GHOST', 'FIELD MEDIC', 'QUARTERMASTER', 'FIELD OPS'];
export const OP_SKILLS = {
  pm1: { tree: 'POINT MAN', name: 'Bandolier', desc: 'Deploy with 50% more reserve ammo and an extra frag.' },
  pm2: { tree: 'POINT MAN', name: 'Hardline', desc: 'Kill streaks need fewer kills: a UAV every 2, an airstrike every 5.', req: 'pm1' },
  pm3: { tree: 'POINT MAN', name: 'Bloodlust', desc: 'Every kill gives you back 15 health.', req: 'pm2' },
  pm4: { tree: 'POINT MAN', name: 'Overkill', desc: 'Every gun does 15% more damage.', req: 'pm3', cap: true },
  gh1: { tree: 'GHOST', name: 'Soft step', desc: 'Raiders are 25% slower to notice you.' },
  gh2: { tree: 'GHOST', name: 'Cold-blooded', desc: 'Calling exfil draws one fewer raider, and the flare draws a squad every 45 s instead of every 30 s.', req: 'gh1' },
  gh3: { tree: 'GHOST', name: 'Executioner', desc: 'Silent takedowns pay $250 and hand you a frag.', req: 'gh2' },
  gh4: { tree: 'GHOST', name: 'Ghost', desc: 'Crouched, you can\'t be noticed from more than 12 m away, and your running footsteps are silent.', req: 'gh3', cap: true },
  md1: { tree: 'FIELD MEDIC', name: 'Tough', desc: '+15 max health.' },
  md2: { tree: 'FIELD MEDIC', name: 'Plate carrier', desc: 'Armour plates give 90 armour instead of 60, and you can wear 150.', req: 'md1' },
  md3: { tree: 'FIELD MEDIC', name: 'Self-revive', desc: 'Deploy with a self-revive kit: a killing blow puts you down instead, and you get back up.', req: 'md2' },
  md4: { tree: 'FIELD MEDIC', name: 'Combat medic', desc: 'Health comes back twice as fast and twice as soon. A self-revive gets you up on full health.', req: 'md3', cap: true },
  qm1: { tree: 'QUARTERMASTER', name: 'Deep pockets', desc: 'Your bag holds 3 more items.' },
  qm2: { tree: 'QUARTERMASTER', name: 'Cash flow', desc: '50% more cash from everything.', req: 'qm1' },
  qm3: { tree: 'QUARTERMASTER', name: 'Connections', desc: 'Buy stations are 30% cheaper.', req: 'qm2' },
  qm4: { tree: 'QUARTERMASTER', name: 'Loot magnet', desc: 'Crates you search have a 40% chance of an extra item, and your secure pouch keeps one more.', req: 'qm3', cap: true },
  fo1: { tree: 'FIELD OPS', name: 'Recon drone', desc: 'Field upgrade: shows every raider within 45 m on the minimap for 12 s. Recharges in 100 s.' },
  fo2: { tree: 'FIELD OPS', name: 'Quick exfil', desc: 'Extraction takes 35% less time.', req: 'fo1' },
  fo3: { tree: 'FIELD OPS', name: 'Supply drone', desc: 'The drone also tops up your reserve ammo and drops you a frag.', req: 'fo2' },
  fo4: { tree: 'FIELD OPS', name: 'Overwatch', desc: 'The drone recharges twice as fast and marks every unopened crate it flies over.', req: 'fo3', cap: true },
};
export const OP_MAX = Object.keys(OP_SKILLS).length;

// what the buy stations sell, in raid cash
export const OP_SHOP = [
  { id: 'plate', name: 'Armour plate', desc: 'Into your bag.', cost: 400 },
  { id: 'medkit', name: 'Medkit', desc: 'Into your bag.', cost: 300 },
  { id: 'key', name: 'Rusted key', desc: 'Opens a strongbox or the storeroom.', cost: 350 },
  { id: 'ammo', name: 'Ammo resupply', desc: 'Every gun\'s reserve to full, and 2 frags.', cost: 250 },
  { id: 'revive', name: 'Self-revive kit', desc: 'Get back up from a killing blow. Carry one.', cost: 1200 },
  { id: 'uav', name: 'UAV', desc: 'Every raider on the minimap for 30 s.', cost: 700 },
  { id: 'strike', name: 'Airstrike', desc: 'Mark a target with F / STRIKE / LB.', cost: 1500 },
  { id: 'exfil', name: 'Private exfil', desc: 'A chopper lands beside this station. Call it like any flare.', cost: 2500 },
];

// what the broker packs for your next raid, paid from banked cash
export const OP_KIT = [
  { id: 'revive', name: 'Self-revive kit', cost: 1500, max: 1 },
  { id: 'plate', name: 'Armour plate', cost: 450, max: 3 },
  { id: 'key', name: 'Rusted key', cost: 400, max: 2 },
  { id: 'uav', name: 'UAV on arrival', cost: 900, max: 1 },
];

// field contracts from the phones
export const OP_CONTRACTS = {
  hunt: { name: 'Hunt squad', pay: 1200, brief: 'A raider squad is marked on your map. Put all three down.' },
  intel: { name: 'Secure intel', pay: 1500, brief: 'Get to the marked uplink and stay within 5 m for 30 s while it uploads.' },
  cache: { name: 'Supply cache', pay: 800, brief: 'A cache is marked on your map. Get to it and open it.' },
  wanted: { name: 'Most Wanted', pay: 2500, brief: 'Every raider in town has your position. Survive for 2 minutes.' },
};

// a few new things to aim for
ACHIEVEMENTS.push(
  ['tags', 'Back from the dead', 'Recover your own dog tags.', 'tagRecoveries', 1],
  ['opc10', 'Freelancer', 'Finish 10 field contracts.', 'opContracts', 10],
  ['wanted', 'Most Wanted', 'Survive a Most Wanted contract.', 'mostWanted', 1],
  ['opall', 'Fully kitted', 'Learn every operator skill.', 'opSkills', OP_MAX],
  ['cash25', 'Deep pockets', 'Bank $25,000 over your career.', 'cashBanked', 25000],
);
// the dog tags you go back for
ITEMS.optags = { name: 'Your Dog Tags', value: 0, quest: true };

const money = n => '$' + Math.round(n).toLocaleString('en-US');
const g0 = () => (typeof game !== 'undefined' ? game : null);

export const Op = {
  // ---------------------------------------------------------------- state
  // extractions made before this existed count: an old save starts with its points waiting
  st() { const s = World.s; if (!s.op) s.op = { earned: Math.min(s.extracted || 0, OP_MAX), skills: {}, mia: null, cash: 0 }; return s.op; },
  live() { const g = g0(); return !!g && g.mode === 'raid' && !World.sandbox; },
  has(id) { return this.live() && !!this.st().skills[id]; },
  owned(id) { return !!this.st().skills[id]; },
  miaHas(id) { const m = this.st().mia; return !!(m && m.skills[id]); },
  count(o) { return Object.keys(o || {}).length; },
  points() { const o = this.st(); return Math.max(0, o.earned - this.count(o.skills) - (o.mia ? this.count(o.mia.skills) : 0)); },
  canLearn(id) { const S = OP_SKILLS[id]; return !!S && !this.owned(id) && !this.miaHas(id) && this.points() > 0 && (!S.req || this.owned(S.req)); },
  learn(id) {
    if (!this.canLearn(id)) return false;
    this.st().skills[id] = true; Meta.best('opSkills', this.count(this.st().skills)); World.save(); return true;
  },
  ransom() { const m = this.st().mia; if (!m) return 0; return Math.round((300 + 250 * this.count(m.skills)) * (1 + 0.5 * ((m.deaths || 1) - 1)) / 50) * 50; },
  payRansom() {
    const o = this.st(), r = this.ransom();
    if (!o.mia || o.cash < r) return false;
    o.cash -= r; this.restore(); World.s.news.unshift(`You paid a broker ${money(r)} and your operator's skills came back to you.`); World.save();
    return true;
  },
  restore() { const o = this.st(); if (!o.mia) return; Object.assign(o.skills, o.mia.skills); o.mia = null; Meta.best('opSkills', this.count(o.skills)); },
  // active duty: every extraction in a row adds 10% to the cash you make, up to +50%
  streakBonus() { return Math.min(5, this.st().streak || 0) * 0.1; },
  cashMult() { return (this.has('qm2') ? 1.5 : 1) * (1 + this.streakBonus()); },
  price(it) { return Math.round(it.cost * (this.has('qm3') ? 0.7 : 1) / 10) * 10; },
  // pay out raid cash
  earn(raid, n, why) {
    if (!this.live() || !raid || !raid.active || n <= 0) return 0;
    const got = Math.round(n * this.cashMult());
    raid.cash = (raid.cash || 0) + got;
    const g = g0(); if (g && why !== false) g.hud.popup(`+${money(got)}${why ? ' ' + why : ''}`, 'bonus');
    return got;
  },

  // ---------------------------------------------------------------- what the skills change
  // (the XP perks run through Perks.val; the operator's skills ride along on the same numbers)
  val(k) {
    switch (k) {
      case 'dmg': return this.has('pm4') ? 1.15 : 1;
      case 'stealth': return this.has('gh1') ? 0.75 : 1;
      case 'health': return this.has('md1') ? 15 : 0;
      case 'regenDelay': return this.has('md4') ? 0.5 : 1;
      case 'bag': return this.has('qm1') ? 3 : 0;
    }
    return null;
  },
  regenMult() { return this.has('md4') ? 2 : 1; },
  streakEvery() { return this.has('pm2') ? [2, 5] : [3, 6]; },
  plate() { return this.has('md2') ? 90 : 60; },
  maxArmor() { return this.has('md2') ? 150 : 100; },

  // ---------------------------------------------------------------- self-revive
  // a killing blow with a kit in the bag: you go down, crawl, and get back up unless they finish you
  tryDown(P) {
    const g = P.g, raid = g.raid;
    if (!this.live() || !raid.active || P.downed || !(raid.revives > 0)) return false;
    raid.revives--;
    P.downed = { t: 4, hp: 70 }; P.health = 1; P.invulnT = 0.6; P.ladder = null; P.mantle = null;
    g.hud.banner('DOWNED', 'Self-revive kit: crawl for cover. You\'re back up in 4 seconds unless they finish you.', 3);
    Sound.heartbeat(); g.streak = 0;
    return true;
  },
  downHit(P, amt, from) {
    const g = P.g;
    if (P.invulnT > 0) return;
    P.downed.hp -= amt * g.diffMods().dmg;
    if (from) g.hud.damageFrom(from); Sound.hurt();
    if (P.downed.hp <= 0) { P.downed = null; P.health = 0; P.die(); }
  },
  updateDowned(g, dt) {
    const P = g.player;
    if (!P.downed || P.dead) return;
    P.downed.t -= dt;
    g.arsenal.root.visible = false;
    if (P.downed.t <= 0) {
      P.downed = null; P.health = this.has('md4') ? P.maxHealth : Math.min(P.maxHealth, 40); P.invulnT = 1.5; P.lastHurt = 0;
      g.hud.banner('BACK UP', 'Self-revive used.', 2); Sound.reward();
    }
  },

  // ---------------------------------------------------------------- field upgrade
  fieldCd() { return this.has('fo4') ? 50 : 100; },
  useField(g) {
    const raid = g.raid, P = g.player;
    if (!this.has('fo1') || !raid.active || P.dead || P.downed) return;
    if (raid.fieldT > 0) { g.hud.popup(`DRONE RECHARGING · ${Math.ceil(raid.fieldT)} S`, 'warn'); return; }
    raid.fieldT = this.fieldCd();
    let seen = 0;
    for (const e of g.enemies) if (!e.dead && !e.neutral && e.pos.distanceTo(P.pos) < 45) { e.revealT = 12; seen++; }
    if (this.has('fo3')) {
      for (const w of g.arsenal.weapons) w.reserve = Math.max(w.reserve, w.def.reserve);
      g.arsenal.nades.frag = Math.min(4, g.arsenal.nades.frag + 1); g.hud.ammoDirty = true;
    }
    let crates = 0;
    if (this.has('fo4')) for (const c of raid.crates) if (!c.opened && !c.owner && !c.marked && c.pos.distanceTo(P.pos) < 45) { c.marked = true; crates++; }
    g.hud.banner('RECON DRONE', `${seen} raider${seen === 1 ? '' : 's'} within 45 m${crates ? ` · ${crates} crate${crates === 1 ? '' : 's'} marked` : ''}${this.has('fo3') ? ' · ammo topped up' : ''}`, 2.5);
    Sound.beep(1200, 0.3, 0.15);
  },

  // ---------------------------------------------------------------- the things in town
  mats() {
    return this._mats || (this._mats = {
      body: Models.flat(0xffffff, 0.55, 0.35),
      screen: new THREE.MeshStandardMaterial({ color: 0x103018, emissive: 0x3cff6a, emissiveIntensity: 1.6 }),
      phone: Models.flat(0xffffff, 0.6, 0.25),
      blink: new THREE.MeshStandardMaterial({ color: 0x301a00, emissive: 0xffa21f, emissiveIntensity: 2 }),
      used: new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.9 }),
      ring: new THREE.MeshBasicMaterial({ color: 0xffb030, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
    });
  },
  box(grp, w, h, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; grp.add(m); return m; },
  place(g, obj) { obj.mesh.position.copy(obj.pos); g.scene.add(obj.mesh); return obj; },
  station(g, p) {
    // a ruggedised field terminal (Blender model, js/models.js); the screen is the lit part
    const M = this.mats(), grp = new THREE.Group();
    Models.add(grp, 'opstation', 'body', { flat: M.body, screen: M.screen });
    return this.place(g, { kind: 'station', pos: new V3(p.x, 0, p.z), mesh: grp });
  },
  phone(g, p) {
    // a field telephone on a post; the beacon on top is its own mesh so it can blink
    const M = this.mats(), grp = new THREE.Group();
    Models.add(grp, 'opphone', 'body', { flat: M.phone });
    const light = new THREE.Mesh(Models.geo('opphone', 'light', 'flat'), M.blink);
    light.position.fromArray(Models.pivot('opphone', 'light')); grp.add(light);
    return this.place(g, { kind: 'phone', pos: new V3(p.x, 0, p.z), mesh: grp, light, used: false });
  },
  ring(g, p, r) {
    const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.2, r, 40), this.mats().ring);
    m.rotation.x = -Math.PI / 2; m.position.set(p.x, 0.05, p.z); g.scene.add(m);
    return m;
  },
  // somewhere walkable at least `min` m from you
  spotFar(g, min = 30) {
    const P = g.player, nav = g.level.nav;
    let c = g.level.spawnPoints.filter(p => p.distanceTo(P.pos) > min);
    if (!c.length) c = g.level.spawnPoints;
    const sp = pick(c);
    return nav.randomWalkableNear(sp.x, sp.z, 2);
  },

  setupRaid(g, raid) {
    raid.cash = 0; raid.opThings = []; raid.contract = null; raid.fieldT = 0; raid.opDone = {};
    raid.revives = this.has('md3') ? 1 : 0;
    // what you bought from the broker goes in with you
    const kit = this.live() ? this.st().kit : null;
    if (kit) {
      raid.revives += kit.revive || 0;
      for (const k of ['plate', 'key']) if (kit[k]) bagAdd(raid.bag, k, kit[k]);
      if (kit.uav) g.timers.push({ t: 6, fn: () => { if (raid.active) { g.uavT = 30; g.hud.banner('UAV ONLINE', 'Paid for at the safehouse.', 2); } } });
      this.st().kit = null;
    }
    if (!this.live()) return;
    const L = g.level, nav = L.nav, st = L.playerStart;
    // a buy station near the gate and one in the middle of town
    raid.opThings.push(this.station(g, nav.randomWalkableNear(st.x, st.z, 7)));
    raid.opThings.push(this.station(g, nav.randomWalkableNear(0, 0, 8)));
    // two contract phones out in town (not on the guided first raid)
    if (!Tutorial.pending) for (let i = 0; i < 2; i++) raid.opThings.push(this.phone(g, this.spotFar(g, 22)));
    // your dog tags, where you fell
    const m = this.st().mia;
    if (m && m.pos) {
      const k = nav.nearestFree(nav.idx(Math.max(-47, Math.min(47, m.pos[0])), Math.max(-47, Math.min(47, m.pos[1]))));
      const at = k >= 0 ? nav.center(k, new V3()) : st.clone();
      const c = new LootCrate(g, at.x + 0.3, at.z, { optags: 1 }, { kind: 'bag', label: 'YOUR DOG TAGS', marked: true });
      c.opTags = true; raid.crates.push(c);
    }
  },
  startPlayer(g) {
    const P = g.player, raid = g.raid;
    P.downed = null; P.maxArmor = 100; P.ghost = false;
    if (!this.live()) return;
    P.maxArmor = this.maxArmor(); P.ghost = this.has('gh4');
    P.maxHealth = Upg.maxHealth(raid.meal); P.health = P.maxHealth;
    if (this.has('pm1')) { for (const w of g.arsenal.weapons) w.reserve = Math.round(w.reserve * 1.5); g.arsenal.nades.frag++; g.hud.ammoDirty = true; }
    // Cold-blooded: the flare draws less
    raid.alarmLess = this.has('gh2') ? 1 : 0; raid.alarmGap = this.has('gh2') ? 45 : 30;
    const m = this.st().mia;
    if (m) g.timers.push({ t: 4.5, fn: () => { if (g.state === 'playing' && raid.active) g.hud.banner('OPERATOR MIA', 'Your dog tags are marked on the map. Pick them up and extract to get your skills back.', 4); } });
  },
  clearRaid(raid) {
    for (const o of raid.opThings || []) raid.g.scene.remove(o.mesh);
    const c = raid.contract; if (c && c.ringMesh) raid.g.scene.remove(c.ringMesh);
    raid.opThings = []; raid.contract = null;
  },

  // ---------------------------------------------------------------- interaction
  target(raid) {
    const P = raid.g.player;
    for (const o of raid.opThings || []) {
      if (Math.hypot(P.pos.x - o.pos.x, P.pos.z - o.pos.z) > 2.1 || P.pos.y > 1.5) continue;
      if (o.kind === 'station') return { kind: 'opshop', o, text: `BUY STATION · ${money(raid.cash || 0)}` };
      if (o.used) return { kind: 'info', text: 'THE LINE IS DEAD', passive: true };
      if (raid.contract) return { kind: 'info', text: 'FINISH YOUR CURRENT CONTRACT FIRST', passive: true };
      return { kind: 'opphone', o, text: 'ANSWER THE CONTRACT PHONE' };
    }
    return null;
  },
  interact(raid, t) {
    if (t.kind === 'opshop') this.openShop(raid.g);
    else if (t.kind === 'opphone') this.takeContract(raid, t.o);
  },

  // ---------------------------------------------------------------- buy station
  openShop(g) {
    if (g.state !== 'playing') return;
    Screens.openPlay('inventory');
    this.shopOpen = true;
    this.renderShop(g);
  },
  renderShop(g) {
    const raid = g.raid, rows = OP_SHOP.map(it => {
      const p = this.price(it), why = this.cantBuy(g, it);
      return `<div class="invRow"><span><b>${it.name}</b> <span class="dl">${escHtml(it.desc)}</span></span><span class="dl">${money(p)}</span>
        <div><button class="small${why ? ' ghost' : ''}" data-opshop="${it.id}" ${why ? 'disabled' : ''}>${why || 'BUY'}</button></div></div>`;
    }).join('');
    const h = document.querySelector('#inventory h2'); if (h) h.textContent = 'BUY STATION';
    document.getElementById('invBody').innerHTML = `<div class="opShop"><h3>RAID CASH <span>${money(raid.cash || 0)}${this.has('qm3') ? ' · Connections: 30% off' : ''}</span></h3>${rows}
      <div class="hint">Cash comes from kills, crates and contract phones. It's banked when you extract and lost if you die. Self-revive kits carried: ${raid.revives || 0}.</div></div>`;
  },
  cantBuy(g, it) {
    const raid = g.raid;
    if ((raid.cash || 0) < this.price(it)) return 'NOT ENOUGH';
    if ((it.id === 'plate' || it.id === 'medkit' || it.id === 'key') && bagCount(raid.bag) >= bagLimit()) return 'BAG FULL';
    if (it.id === 'revive' && raid.revives > 0) return 'CARRYING ONE';
    if (it.id === 'exfil' && raid.privateExfil) return 'ON ITS WAY';
    return '';
  },
  buy(g, id) {
    const raid = g.raid, it = OP_SHOP.find(x => x.id === id);
    if (!it || this.cantBuy(g, it)) return false;
    raid.cash -= this.price(it);
    const A = g.arsenal;
    switch (id) {
      case 'plate': case 'medkit': case 'key': bagAdd(raid.bag, id); break;
      case 'ammo': for (const w of A.weapons) w.reserve = Math.max(w.reserve, w.def.maxReserve); A.nades.frag = Math.min(4, A.nades.frag + 2); break;
      case 'revive': raid.revives = (raid.revives || 0) + 1; break;
      case 'uav': g.uavT = 30; break;
      case 'strike': g.airstrikes++; break;
      case 'exfil': {
        const st = raid.opThings.filter(o => o.kind === 'station').sort((a, b) => a.pos.distanceTo(g.player.pos) - b.pos.distanceTo(g.player.pos))[0];
        const at = g.level.nav.randomWalkableNear(st.pos.x + 3.5, st.pos.z, 1.5);
        raid.privateExfil = true;
        g.timers.push({ t: 8, fn: () => { if (!raid.active) return; raid.zones.push(new ExtractZone(g, at.x, at.z)); g.hud.banner('PRIVATE EXFIL', 'Your chopper\'s flare is lit beside the buy station.', 3); Sound.reward(); } });
        break;
      }
    }
    g.hud.ammoDirty = true;
    Sound.mech(1500, 0.5, 0.12);
    return true;
  },

  // ---------------------------------------------------------------- contracts
  takeContract(raid, phone) {
    const g = raid.g, open = Object.keys(OP_CONTRACTS).filter(k => !raid.opDone[k]);
    const kind = pick(open.length ? open : Object.keys(OP_CONTRACTS)), C = OP_CONTRACTS[kind];
    phone.used = true; phone.light.material = this.mats().used;
    const c = { kind, t: 0 };
    if (kind === 'hunt') {
      const tier = World.s.day >= 3 ? 1 : 0, lead = raid.spawnRaider(tier, [35, 95]);
      c.targets = [lead];
      for (let i = 0; i < 2; i++) { const q = g.level.nav.randomWalkableNear(lead.pos.x, lead.pos.z, 4); c.targets.push(Foes.spawn(g, q.x, q.z, raid.diff, 0, null)); }
      for (const e of c.targets) { e.marked = true; e.patrol = true; }
    } else if (kind === 'intel') {
      c.pos = this.spotFar(g, 30); c.ringMesh = this.ring(g, c.pos, 5); c.need = 30;
    } else if (kind === 'cache') {
      const p = this.spotFar(g, 30);
      c.crate = new LootCrate(g, p.x, p.z, richLoot(2), { kind: 'cache', label: 'CONTRACT CACHE', marked: true }); raid.crates.push(c.crate);
    } else if (kind === 'wanted') {
      c.left = 120; c.waveT = 3;
    }
    raid.contract = c;
    g.hud.banner(`CONTRACT: ${C.name.toUpperCase()}`, `${C.brief} Pays ${money(C.pay * this.cashMult())}.`, 4.5);
    Sound.beep(700, 0.35, 0.2);
  },
  updateContract(g, raid, dt) {
    const c = raid.contract, P = g.player;
    if (!c || P.dead) return;
    c.t += dt;
    if (c.kind === 'hunt') { if (c.targets.every(e => e.dead)) this.finishContract(g, raid); }
    else if (c.kind === 'cache') { if (c.crate.opened || c.crate.touched || !bagCount(c.crate.loot)) this.finishContract(g, raid); }
    else if (c.kind === 'intel') {
      const inside = Math.hypot(P.pos.x - c.pos.x, P.pos.z - c.pos.z) < 5;
      if (inside) {
        if (!c.started) { c.started = true; this.hunters(g, raid, 3, 'UPLINK DETECTED', 'Raiders are coming for the upload. Hold the ring.'); }
        c.prog = (c.prog || 0) + dt;
        if (c.prog >= c.need) this.finishContract(g, raid);
      }
    } else if (c.kind === 'wanted') {
      c.left -= dt; c.waveT -= dt;
      if (c.waveT <= 0) { c.waveT = 24; this.hunters(g, raid, 2 + (c.t > 60 ? 1 : 0), c.t < 5 ? 'MOST WANTED' : '', c.t < 5 ? 'Every raider in town knows where you are. Stay alive.' : ''); }
      if (c.left <= 0) { Meta.stat('mostWanted'); this.finishContract(g, raid); }
    }
  },
  hunters(g, raid, n, title, sub) {
    const P = g.player;
    for (let i = 0; i < n; i++) {
      const e = raid.spawnRaider(tierFor(raid.time + raid.clockBonus), [18, 40]);
      e.state = 'combat'; e.lastSeen.copy(P.pos); e.seenT = 1; e.alertT = 20; e.patrol = false;
    }
    if (title) g.hud.banner(title, sub, 3);
  },
  finishContract(g, raid) {
    const c = raid.contract, C = OP_CONTRACTS[c.kind];
    if (c.ringMesh) g.scene.remove(c.ringMesh);
    raid.contract = null; raid.opDone[c.kind] = true;
    const got = this.earn(raid, C.pay, false);
    g.hud.banner('CONTRACT COMPLETE', `${C.name}: +${money(got)}`, 3.5);
    Sound.reward(); Meta.stat('opContracts'); Perks.give(90, 'contract');
    Bus.emit('opContract', g, c.kind);
  },
  hudText(raid) {
    const c = raid.contract; if (!c) return '';
    const C = OP_CONTRACTS[c.kind], tm = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    if (c.kind === 'hunt') return `${C.name}: ${c.targets.filter(e => e.dead).length}/${c.targets.length}`;
    if (c.kind === 'intel') return `${C.name}: ${c.started ? `uploading ${Math.floor((c.prog || 0) / c.need * 100)}%` : 'get to the uplink'}`;
    if (c.kind === 'wanted') return `${C.name}: survive ${tm(Math.max(0, c.left))}`;
    return `${C.name}: open the cache`;
  },
  drawMap(c, at, raid) {
    const icon = (p, col, ch) => { const [x, y] = at(p); c.fillStyle = col; c.beginPath(); c.arc(x, y, 8, 0, TAU); c.fill(); c.fillStyle = '#000'; c.font = 'bold 12px Rajdhani, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(ch, x, y + 1); };
    for (const o of raid.opThings || []) {
      if (o.kind === 'station') icon(o.pos, '#3cff6a', '$');
      else if (!o.used) icon(o.pos, '#ffa21f', '☎');
    }
    const k = raid.contract;
    if (k && k.kind === 'intel') { const [x, y] = at(k.pos); c.strokeStyle = '#ffb030'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, 10, 0, TAU); c.stroke(); }
  },

  // ---------------------------------------------------------------- end of raid
  onExtract(raid) {
    const o = this.st(), tags = bagTake(raid.bag, 'optags');
    const res = { cash: raid.cash || 0, point: false, restored: false };
    o.cash += res.cash; if (res.cash) Meta.stat('cashBanked', res.cash);
    o.streak = (o.streak || 0) + 1; res.streak = o.streak;
    if (o.earned < OP_MAX) { o.earned++; res.point = true; }
    if (tags && o.mia) { this.restore(); res.restored = true; Meta.stat('tagRecoveries'); World.s.news.unshift('You brought your dog tags home. Your operator is back on active duty.'); }
    this.last = { how: 'extract', ...res };
  },
  onDeath(raid) {
    const o = this.st(), P = raid.g.player;
    bagTake(raid.bag, 'optags');
    const lost = raid.cash || 0; raid.cash = 0;
    const res = { how: 'death', cash: lost, mia: false, streak: o.streak || 0 };
    o.streak = 0;
    if (!World.s.permadeath && (this.count(o.skills) || o.mia)) {
      const m = o.mia || (o.mia = { skills: {}, deaths: 0 });
      Object.assign(m.skills, o.skills); o.skills = {};
      m.deaths++; m.pos = [P.pos.x, P.pos.z]; m.day = World.s.day;
      res.mia = true; res.n = this.count(m.skills);
    }
    this.last = res;
  },
  report(how) {
    const L = this.last;
    if (!L || L.how !== how) return '';
    if (how === 'extract') return `<h3>OPERATOR</h3><p class="goText">${L.cash ? `Banked ${money(L.cash)} (${money(this.st().cash)} total). ` : ''}${L.point ? 'You earned an operator skill point. ' : ''}${L.restored ? 'Dog tags recovered: your operator skills are back. ' : ''}Active duty streak: ${L.streak} (+${Math.min(5, L.streak) * 10}% cash next raid).</p>`;
    return `<h3>OPERATOR</h3><p class="goText">${L.cash ? `${money(L.cash)} of raid cash lost. ` : ''}${L.streak ? `Your ${L.streak}-raid active duty streak is over. ` : ''}${L.mia ? `Your operator is MIA: ${L.n} skill${L.n === 1 ? ' is' : 's are'} locked until you recover your dog tags from where you fell and extract with them, or pay the ${money(this.ransom())} ransom at the safehouse.` : ''}</p>`;
  },

  // ---------------------------------------------------------------- the broker (safehouse)
  sellPrice(k) { return ITEMS[k] && !ITEMS[k].quest && !ITEMS[k].unique && !ITEMS[k].kit ? ITEMS[k].value * 70 : 0; },
  sell(k) {
    const p = this.sellPrice(k);
    if (!p || !bagTake(World.s.stash, k)) return false;
    this.st().cash += p; World.save(); return true;
  },
  kitCount(id) { const k = this.st().kit; return (k && k[id]) || 0; },
  orderKit(id) {
    const it = OP_KIT.find(x => x.id === id), o = this.st();
    if (!it || o.cash < it.cost || this.kitCount(id) >= it.max) return false;
    o.cash -= it.cost; o.kit = o.kit || {}; o.kit[id] = (o.kit[id] || 0) + 1; World.save(); return true;
  },
  renderBroker() {
    const o = this.st(), s = World.s;
    const sells = Object.keys(s.stash).filter(k => s.stash[k] > 0 && this.sellPrice(k)).map(k => `<button class="small ghost" data-opsell="${k}">${ITEMS[k].name} ×${s.stash[k]} · ${money(this.sellPrice(k))}</button>`).join(' ');
    const kit = OP_KIT.map(it => { const n = this.kitCount(it.id), ok = o.cash >= it.cost && n < it.max; return `<button class="small${ok ? '' : ' ghost'}" data-opkit="${it.id}" ${ok ? '' : 'disabled'}>${it.name} ${money(it.cost)}${n ? ` (${n} packed)` : ''}</button>`; }).join(' ');
    return `<div class="workshop opBroker"><h3>BROKER <span>${money(o.cash)} banked · active duty streak ${o.streak || 0} (+${Math.round(this.streakBonus() * 100)}% cash)</span></h3>
      <div class="hint">Sell stash items for cash, or pay for gear that's waiting in your pack when you deploy. You lose packed gear if you die, like anything else you carry.</div>
      <div class="opRow"><b>PACK FOR THE NEXT RAID</b> ${kit}</div><div class="opRow"><b>SELL</b> ${sells || '<span class="dl">Nothing in the stash the broker wants.</span>'}</div></div>`;
  },

  // ---------------------------------------------------------------- safehouse
  render() {
    const o = this.st(), pts = this.points(), m = o.mia, R = this.ransom();
    const trees = OP_BRANCHES.map(tr => {
      const cards = Object.entries(OP_SKILLS).filter(([, S]) => S.tree === tr).map(([id, S]) => {
        const own = this.owned(id), mia = this.miaHas(id), can = this.canLearn(id);
        const why = S.req && !this.owned(S.req) ? `Needs ${OP_SKILLS[S.req].name}` : pts <= 0 ? 'No points' : '';
        return `<div class="upCard ${own ? 'done' : ''} ${mia ? 'mia' : ''} ${S.cap ? 'cap' : ''}"><div class="upHead"><b>${S.name}</b>${S.cap ? ' <i class="uniq">CAPSTONE</i>' : ''}</div><div class="upNext">${S.desc}</div>
          <div class="upAct">${own ? '<span class="maxed">ACTIVE</span>' : mia ? '<span class="warnTxt">MIA</span>' : `<button class="small${can ? '' : ' ghost'}" data-opskill="${id}" ${can ? '' : 'disabled'}>${can ? 'LEARN' : why}</button>`}</div></div>`;
      }).join('');
      return `<div class="perkTree"><h4>${tr}</h4>${cards}</div>`;
    }).join('');
    const miaBox = m ? `<div class="opMia"><b>OPERATOR MIA</b> · ${this.count(m.skills)} skill${this.count(m.skills) === 1 ? '' : 's'} locked since day ${m.day}${m.deaths > 1 ? ` (lost ${m.deaths} times: the broker charges more)` : ''}.
      Go back in, pick up your dog tags (marked on the map where you fell) and extract with them, or pay the ransom.
      <button class="small${o.cash >= R ? '' : ' ghost'}" data-opransom="1" ${o.cash >= R ? '' : 'disabled'}>PAY RANSOM ${money(R)}</button></div>` : '';
    return `<div class="workshop opTree"><h3>OPERATOR SKILLS <span>1 point per extraction · ${pts} point${pts === 1 ? '' : 's'} to spend · ${this.count(o.skills)}/${OP_MAX} active · ${money(o.cash)} banked</span></h3>
      ${miaBox}<div class="hint">These ride on top of your XP perks. Die and they go MIA with your dog tags.</div><div class="perkGrid opGrid">${trees}</div></div>${this.renderBroker()}`;
  },
};

// ------------------------------------------------------------------ wiring
// the XP perks' numbers carry the operator's skills too
{
  const val = Perks.val;
  Perks.val = function (k) {
    const v = val.call(this, k), o = Op.val(k);
    if (o === null) return v;
    return k === 'health' || k === 'bag' ? v + o : v * o;
  };
  const pouch = Upg.pouch, ext = Upg.extractTime;
  Upg.pouch = function () { return pouch.call(this) + (Op.has('qm4') ? 1 : 0); };
  Upg.extractTime = function () { return ext.call(this) * (Op.has('fo2') ? 0.65 : 1); };
}
// the raid: interaction, the end of it, and clean-up
{
  const R = Raid.prototype, find = R.findTarget, act = R.interact, ext = R.extract, die = R.onDeath, clr = R.clear;
  R.findTarget = function () {
    const best = find.call(this);
    if (best && !best.passive) return best;
    return (this.g.player.dead ? null : Op.target(this)) || best;
  };
  R.interact = function (t) { if (t && (t.kind === 'opshop' || t.kind === 'opphone')) { Op.interact(this, t); return; } act.call(this, t); };
  R.extract = function () { if (Op.live()) Op.onExtract(this); else Op.last = null; ext.call(this); };
  R.onDeath = function () { if (Op.live()) Op.onDeath(this); else Op.last = null; die.call(this); };
  R.clear = function () { Op.clearRaid(this); clr.call(this); };
}
{
  const draw = RaidEvents.drawMap;
  RaidEvents.drawMap = function (c, at, raid, C) { draw.call(this, c, at, raid, C); Op.drawMap(c, at, raid); };
  const html = Debrief.html;
  Debrief.html = function (g, how) { return html.call(this, g, how) + (g.mode === 'raid' && !g.daily ? Op.report(how) : ''); };
  const inv = Screens.renderInventory;
  Screens.renderInventory = function () { Op.shopOpen = false; const h = document.querySelector('#inventory h2'); if (h) h.textContent = 'INVENTORY'; inv.call(this); };
}
Bus.on('raidStart', (g, raid) => Op.setupRaid(g, raid));
Bus.on('start', (g, mode) => { if (mode === 'raid') Op.startPlayer(g); else { g.player.downed = null; g.player.ghost = false; } });
Bus.on('kill', (g, e, head) => {
  if (g.mode !== 'raid' || !Op.live() || e.isDog) return;
  const raid = g.raid;
  Op.earn(raid, [60, 140, 260][e.tier || 0] + (e.arch ? 100 : 0) + (e.boss ? 1500 : 0) + (head ? 20 : 0), false);
  if (Op.has('pm3')) g.player.health = Math.min(g.player.maxHealth, g.player.health + 15);
});
Bus.on('takedown', (g) => { if (Op.has('gh3')) { Op.earn(g.raid, 250, 'TAKEDOWN'); g.arsenal.nades.frag = Math.min(4, g.arsenal.nades.frag + 1); g.hud.ammoDirty = true; } });
Bus.on('loot', (g, crate, got) => {
  if (!Op.live() || !bagCount(got) || crate.opTags) return;
  Op.earn(g.raid, Math.round(rand(20, 80)), false);
  if (Op.has('qm4') && !crate.extraRolled && crate.kind !== 'bag') {
    crate.extraRolled = true;
    if (rnd() < 0.4 && bagCount(g.raid.bag) < bagLimit()) { const k = pick(['scrap', 'medkit', 'radio', 'plate', 'watch', 'gunparts']); bagAdd(g.raid.bag, k); g.hud.popup(`LOOT MAGNET +1 ${ITEMS[k].name.toUpperCase()}`, 'ammo'); }
  }
});
Bus.on('update', (g, dt) => {
  if (g.mode !== 'raid' || !g.raid.active) return;
  const raid = g.raid;
  Op.updateDowned(g, dt);
  raid.fieldT = Math.max(0, (raid.fieldT || 0) - dt);
  if (g.input.pressed.has('KeyN')) Op.useField(g);
  if (g.state === 'playing') Op.updateContract(g, raid, dt);
  // phones blink
  const on = Math.sin(g.time * 6) > 0;
  for (const o of raid.opThings || []) if (o.kind === 'phone' && !o.used) o.light.visible = on;
});
// the HUD line: cash, kits, the drone, the contract
Bus.on('frame', (g) => {
  const el = Op.hudEl || (Op.hudEl = document.getElementById('opHud'));
  if (!el) return;
  let txt = '';
  if (g.mode === 'raid' && g.raid.active && Op.live() && g.state !== 'menu' && g.state !== 'hub') {
    const raid = g.raid, parts = [`<b>${money(raid.cash || 0)}</b>`];
    if (raid.revives) parts.push(`REVIVE ×${raid.revives}`);
    if (Op.has('fo1')) parts.push(raid.fieldT > 0 ? `DRONE ${Math.ceil(raid.fieldT)}s` : '<span class="ok">DRONE READY</span>');
    if (raid.bag.optags) parts.push('<span class="ok">DOG TAGS</span>');
    else if (Op.st().mia) parts.push('<span class="warnTxt">OPERATOR MIA</span>');
    if (g.player.downed) parts.push(`<span class="warnTxt">DOWNED ${Math.ceil(g.player.downed.t)}</span>`);
    txt = parts.join(' · ') + (raid.contract ? `<br>${escHtml(Op.hudText(raid))}` : '');
  }
  if (txt !== Op.hudTxt) { Op.hudTxt = txt; el.innerHTML = txt; el.style.display = txt ? '' : 'none'; }
});
// safehouse and the buy station's buttons
if (typeof document !== 'undefined') {
  const hub = document.getElementById('hubBody');
  if (hub) hub.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-opskill],[data-opransom],[data-opsell],[data-opkit]'); if (!b) return;
    const d = b.dataset, ok = d.opskill ? Op.learn(d.opskill) : d.opsell ? Op.sell(d.opsell) : d.opkit ? Op.orderKit(d.opkit) : Op.payRansom();
    if (ok) Sound.reward();
    const ov = hub.closest('.overlay'), y = ov ? ov.scrollTop : 0;
    renderHub(g0()); if (ov) ov.scrollTop = y;
  });
  const inv = document.getElementById('inventory');
  if (inv) inv.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-opshop]'); if (!b) return;
    const g = g0(); if (!g || g.mode !== 'raid') return;
    if (Op.buy(g, b.dataset.opshop)) Op.renderShop(g); else Sound.mech(300, 0.3, 0.1);
  });
}
Bus.on('hubExtras', (g, out) => { if (!World.sandbox) out.html += Op.render(); });
