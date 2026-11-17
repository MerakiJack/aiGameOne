import './survivors.js';   // load order: see main.js
import { Bus, TAU, V3, clamp, pick, rand, rnd, shuffle } from './util.js';
import { DIFFICULTY } from './settings.js';
import { Sound } from './audio.js';
import { planDepth } from './mapgen.js';
import { Destruct } from './destruct.js';
import { BOSSES, Dog, Foes } from './foes.js';
import { CACHE_LOOT, FACTIONS, ITEMS, JOBS, JOB_DAYS, MUTATORS, NPCS, SOCIAL, World, bagAdd, bagCount, bagTake, bagText, bagValue } from './world.js';
import { Meta, Perks } from './progress.js';
import { Upg, bagLimit, renderWorkshop } from './upgrades.js';
import { ExtractZone, LootCrate, Survivor } from './survivors.js';
import { Bounty, MISSION_DAYS, Missions, Town } from './missions.js';
import { Tutorial } from './tutorial.js';
import { Tower } from './endgame.js';
import { Voice } from './voice.js';
import { Companion, PEOPLE_LINES } from './people.js';
import { RaidEvents } from './events.js';
import { Bulletin, Daily, Debrief, hubExtras } from './screens.js';
import { Coop } from './coop.js';
// Extraction mode: one raid into town, and the safehouse screen between raids.

export const LOOT_TABLE = [['scrap', 35], ['food', 18], ['fuel', 12], ['medkit', 9], ['radio', 9], ['antibiotics', 6], ['watch', 7]];
// What a crate tends to hold depends on where it is (tags come from the map generator).
export const LOOT_BY_TAG = {
  house: [['food', 24], ['scrap', 22], ['medkit', 10], ['radio', 10], ['watch', 10], ['antibiotics', 6], ['fuel', 4]],
  warehouse: [['scrap', 40], ['radio', 16], ['fuel', 14], ['food', 10], ['watch', 6], ['medkit', 6]],
  yard: [['scrap', 38], ['fuel', 16], ['radio', 12], ['food', 12], ['watch', 6], ['medkit', 6]],
  car: [['fuel', 38], ['scrap', 26], ['radio', 10], ['watch', 8], ['food', 8]],
  clinic: [['medkit', 28], ['antibiotics', 18], ['food', 18], ['scrap', 20]],
  open: LOOT_TABLE,
};
export const RARE = { medkit: 1, radio: 1, antibiotics: 1, watch: 1, plate: 1, key: 1, gunparts: 1 };
// a little of the deeper loot turns up everywhere
export const LOOT_EXTRA = [['plate', 5], ['key', 3], ['gunparts', 4]];
// what's worth a key or a climb: strongboxes, the storeroom, rooftop stashes, supply drops, warlords
export const LOOT_RICH = [['plate', 20], ['gunparts', 20], ['watch', 14], ['antibiotics', 10], ['radio', 10], ['key', 5], ['kit_sup', 6], ['kit_optic', 6], ['kit_mag', 6], ['kit_grip', 6]];
export function rollRich() { const tot = LOOT_RICH.reduce((a, [, w]) => a + w, 0); let r = rnd() * tot; for (const [k, w] of LOOT_RICH) { if ((r -= w) <= 0) return k; } return 'plate'; }
export function richLoot(n) { const out = {}; for (let i = 0; i < n; i++) bagAdd(out, rollRich()); return out; }
// a one-of-a-kind item this world hasn't turned up yet (the warlords carry their own)
export function pickUnique() { const open = ['locket', 'blackbox', 'dogtags', 'schematic'].filter(k => !World.s.found[k]); return open.length ? pick(open) : null; }
// the harbour: fuel, parts and valuables in the stacks; little food or medicine
export const LOOT_HARBOUR = [['fuel', 26], ['scrap', 26], ['radio', 20], ['watch', 12], ['medkit', 6], ['antibiotics', 4], ['food', 6]];
export const LOOT_REFINERY = [['fuel', 34], ['scrap', 24], ['gunparts', 12], ['radio', 10], ['watch', 8], ['medkit', 6], ['food', 6]];
export const RAID_CRATES = 13;
// Raider tiers by time in the raid (seconds): Enforcers start arriving after TIER_TIMES[1],
// Elites after TIER_TIMES[2]. Their share of each reinforcement grows the longer you stay.
export const TIER_TIMES = [0, 150, 300];
export function tierFor(t) {
  const p1 = clamp((t - TIER_TIMES[1]) / 150, 0, 1) * 0.6;
  const p2 = clamp((t - TIER_TIMES[2]) / 180, 0, 1) * 0.55;
  const r = rnd();
  if (t >= TIER_TIMES[2] && r < Math.max(p2, 0.15)) return 2;
  if (t >= TIER_TIMES[1] && r < Math.max(p2, 0.15) + Math.max(p1, 0.3)) return 1;
  return 0;
}
// what a dead raider carries: [chance of a pack, items, risk for rollLoot]
export const TIER_DROPS = [[0.4, 1, 0.5], [0.75, 2, 0.75], [1, 3, 1]];
export const TIER_PACK = ['RAIDER PACK', 'ENFORCER PACK', 'ELITE PACK'];
export const CHECKPOINT_TIME = 15; // seconds you can stand on Rust Dogs ground without talking to Vex

// risk 0..1: deeper into town rolls rare items more often
export function rollLoot(tag = 'open', risk = 0.5) {
  const harbour = typeof game !== 'undefined' && game && game.level && game.level.biome === 'harbour';
  const refinery = typeof game !== 'undefined' && game && game.level && game.level.biome === 'refinery';
  const table = (harbour ? LOOT_HARBOUR : refinery ? LOOT_REFINERY : LOOT_BY_TAG[tag] || LOOT_TABLE).concat(LOOT_EXTRA).map(([k, w]) => [k, w * (RARE[k] ? 0.7 + risk * 1.1 : 1)]);
  const tot = table.reduce((a, [, w]) => a + w, 0);
  let r = rnd() * tot;
  for (const [k, w] of table) { if ((r -= w) <= 0) return k; }
  return 'scrap';
}

export class Raid {
  constructor(game) {
    this.g = game;
    this.active = false;
    this.crates = []; this.zones = [];
    this.bag = {}; this.hostile = {}; this.stole = {}; this.stoleSeen = {}; this.intelGiven = {}; this.healed = {};
    this.parley = false; this.jobKills = 0;
  }

  clear() {
    for (const o of this.objectives || []) o.dispose();
    this.objectives = [];
    for (const c of this.crates) c.dispose();
    for (const z of this.zones) z.dispose();
    this.crates = []; this.zones = []; this.cache = null;
    for (const s of this.g.survivors) s.dispose();
    this.g.survivors = [];
    this.active = false;
  }

  // ---------------------------------------------------------------- setup
  start() {
    const g = this.g, s = World.s, nav = g.level.nav;
    Tutorial.pending = Tutorial.shouldRun();
    this.clear();
    this.active = true;
    this.bag = {};
    const meds = Math.min(Upg.medsCarry(), s.stash.medkit || 0);
    if (meds) { bagTake(s.stash, 'medkit', meds); bagAdd(this.bag, 'medkit', meds); }
    this.night = !!g.nightRaid; this.harbour = g.level.biome === 'harbour'; this.refinery = g.level.biome === 'refinery';
    this.fieldGun = null; this.worldLost = false; this.boss = null;
    // later-game conditions bring tougher raiders sooner
    this.clockBonus = (this.night ? 120 : 0) + (this.harbour ? 90 : 0) + (this.refinery ? 150 : 0) + (g.mut('elite') ? 120 : 0) + (s.ngPlus || 0) * 60;
    Tower.packParts(this);
    // kitchen: a meal before deploying
    this.meal = false;
    if (Upg.lvl('S4') && s.meal && (s.stash.food || 0) > 0) { bagTake(s.stash, 'food'); this.meal = true; }
    s.raids++;
    World.save();
    Object.assign(this, {
      hostile: {}, parley: false, stole: {}, stoleSeen: {}, intelGiven: {}, healed: {}, jobKills: 0, kills: 0, killed: [],
      extractT: 0, warnT: 0, warned: false, talkedVex: false, checkpointLeft: null, reinforceT: 50, tierSeen: 0, tierKills: {}, alarmT: -99, exfilZone: null, allySent: false, broadcastT: null, extractTime: Upg.extractTime(), healT: 0, startStash: bagValue(s.stash), time: 0,
    });
    this.diff = Math.min(1 + s.day * 0.7 + (s.ngPlus || 0) * 2, 10);
    g.accuracyMult = 1 + Math.min(s.day - 1, 8) * 0.03;

    // survivors at their posts in this map
    const L = g.level, onNav = (x, z) => nav.walkableAt(x, z) ? new V3(x, 0, z) : nav.randomWalkableNear(x, z, 1.5);
    for (const [id, def] of Object.entries(NPCS)) {
      const site = L.sites[id];
      if (!World.npc(id).alive || !site || !Companion.atPost(id)) continue;
      const p = onNav(site.pos[0], site.pos[1]);
      g.survivors.push(new Survivor(g, id, p.x, p.z, { difficulty: this.diff, yaw: site.yaw }));
      for (const [gx, gz] of site.guards || []) {
        const q = onNav(gx, gz);
        g.survivors.push(new Survivor(g, id, q.x, q.z, { guard: true, difficulty: this.diff, yaw: site.yaw }));
      }
      if (!site.crate) continue;
      const stock = Object.assign({}, def.crateLoot);
      if (id === 'marlow' && Town.power('traders') >= 2) { bagAdd(stock, 'scrap', 2); bagAdd(stock, Town.power('traders') >= 3 ? 'watch' : 'fuel'); }
      this.crates.push(new LootCrate(g, site.crate[0], site.crate[1], stock, { owner: id, label: `${def.name.toUpperCase()}'S SUPPLIES` }));
    }
    Town.populate(this);

    // scavenging crates at this map's loot spots. Deeper into town (risk) means more and rarer loot;
    // what's inside depends on the spot (houses, yards, cars, the warehouse, near the clinic).
    const risk = (x, z) => clamp(planDepth(L.plan, x, z) / 95 + (this.night ? 0.3 : 0), 0, 1);
    const ines = L.sites.ines;
    const spots = L.crateSpots.map(sp => ({ ...sp, tag: ines && Math.hypot(sp.x - ines.pos[0], sp.z - ines.pos[1]) < 14 && sp.tag !== 'warehouse' ? 'clinic' : sp.tag, w: risk(sp.x, sp.z) * 0.6 + rnd() }))
      .sort((a, b) => b.w - a.w).slice(0, g.mut('scarce') ? Math.round(RAID_CRATES * 0.67) : RAID_CRATES);
    shuffle(spots);
    const must = ['fuel', 'fuel', 'radio', 'antibiotics', 'food', 'food'];   // job items always exist somewhere
    spots.forEach((sp, i) => {
      const loot = {}, rk = risk(sp.x, sp.z);
      if (must[i]) bagAdd(loot, must[i]);
      const extra = (must[i] ? 0 : 1) + (rk > 0.55 ? 1 : 0) + (rnd() < rk * 0.5 ? 1 : 0) + (this.night && rnd() < 0.5 ? 1 : 0) + (rnd() < g.diffMods().loot - 1 ? 1 : 0);
      for (let k = 0; k < extra; k++) bagAdd(loot, rollLoot(sp.tag, rk));
      if (!bagCount(loot)) bagAdd(loot, rollLoot(sp.tag, rk));
      this.crates.push(new LootCrate(g, sp.x, sp.z, loot, { yaw: rand(0, TAU) }));
    });

    // worth the climb: a stash on some of the roofs that have a way up
    const roofs = shuffle(L.roofLoot.slice()).slice(0, 3);
    roofs.forEach((r, i) => {
      const loot = richLoot(1); for (let k = 0; k < 2; k++) bagAdd(loot, rollLoot('house', 1));
      // one of them is a strongbox that wants a key
      if (i === 0) { const u = rnd() < 0.4 ? pickUnique() : null; if (u) bagAdd(loot, u); bagAdd(loot, rollRich()); this.crates.push(new LootCrate(g, r.x, r.z, loot, { y: r.y, kind: 'strongbox', label: 'STRONGBOX', locked: true })); }
      else this.crates.push(new LootCrate(g, r.x, r.z, loot, { y: r.y, label: 'ROOFTOP STASH', yaw: rand(0, TAU) }));
    });
    // the locked storeroom: two good crates and a strongbox behind a door that needs a key
    if (L.locked && L.dyn.door) {
      for (const [x, z] of L.locked.crates) this.crates.push(new LootCrate(g, x, z, richLoot(2), { label: 'STOREROOM CRATE' }));
      const sb = richLoot(2), u = rnd() < 0.55 ? pickUnique() : null; if (u) bagAdd(sb, u);
      this.crates.push(new LootCrate(g, L.locked.strongbox[0], L.locked.strongbox[1], sb, { kind: 'strongbox', label: 'STOREROOM STRONGBOX' }));
    }
    this.spawnCache();
    const lg = s.lostGear;
    if (lg && !lg.takenBy && bagCount(lg.items)) {
      // the town has changed since you fell: the pack turns up at the nearest reachable spot
      const k = nav.nearestFree(nav.idx(clamp(lg.pos[0], -47, 47), clamp(lg.pos[1], -47, 47)));
      const at = k >= 0 ? nav.center(k, new V3()) : L.playerStart.clone();
      const c = new LootCrate(g, at.x, at.z, lg.items, { kind: 'bag', label: 'YOUR LOST PACK', marked: true });
      c.lostGear = true; this.crates.push(c);
    }

    // extraction: two of this map's exits on the far side are open
    const ex = shuffle(L.extracts.slice()).slice(0, 2);
    for (const [x, z] of ex) this.zones.push(new ExtractZone(g, x, z));

    // radio room: the two richest crates are marked from the start
    if (Upg.lvl('S3')) for (const c of this.intelCandidates().slice(0, 2)) c.marked = true;

    // night: fewer on the streets, but the ones out there are the dangerous kind
    const n0 = Math.max(2, 3 + Math.min(2, Math.floor(s.day / 3)) + Town.raiderBonus() + (this.harbour ? 1 : 0) - (this.night ? 1 : 0));
    for (let i = 0; i < n0; i++) this.spawnRaider(this.night && i < 2 ? 1 : (this.harbour || this.refinery) && i === 0 ? 1 : 0, null, i > 1 ? this.rollArch() : null);
    if (!Tutorial.pending) {
      // someone is usually watching from a roof
      if (s.day >= 2 && rnd() < 0.55) this.spawnRaider(0, null, 'sniper');
      // the district's warlord, until somebody kills him
      const bid = Object.keys(BOSSES).find(k => BOSSES[k].district === L.biome);
      if (bid && !s.bosses[bid] && s.day >= 3 && L.bossSpot) {
        const at = nav.randomWalkableNear(L.bossSpot[0], L.bossSpot[1], 1.5);
        this.boss = Foes.spawnBoss(g, bid, at, this.diff);
        for (let i = 0; i < 2; i++) { const q = nav.randomWalkableNear(at.x, at.z, 5); const e = Foes.spawn(g, q.x, q.z, this.diff, 1, null); e.patrol = true; }
      }
      // the Rust Dogs keep dogs on the warehouse door
      const vs = L.sites.vex;
      if (vs && World.npc('vex').alive && vs.posts) for (const p of vs.posts.slice(2, 2 + Math.max(1, Town.power('dogs') - 1))) { const q = onNav(p[0] + vs.out[0] * 1.5, p[1] + vs.out[1] * 1.5); g.enemies.push(new Dog(g, q.x, q.z, this.diff, { faction: 'dogs', yaw: vs.yaw })); }
    }
    Missions.onRaidStart(this);
    if (g.mut('hunted') && !s.bounty) this.bountyT = rand(60, 100);
    Bus.emit('raidStart', g, this);
    Tutorial.begin(this);
  }

  spawnCache() {
    const s = World.s;
    if (!this.active || !s.cacheRevealed || s.cacheLooted || this.cache) return;
    const spot = this.g.level.cacheSpot;
    if (!spot) return;
    this.cache = new LootCrate(this.g, spot[0], spot[1], CACHE_LOOT, { kind: 'cache', label: "MARLOW'S HIDDEN CACHE", marked: true });
    this.cache.isCache = true;
    this.crates.push(this.cache);
  }

  // near: [min, max] distance from the player (extraction alarm), else far away
  // which specialist (if any) comes with a reinforcement: more of them as the days go by
  rollArch() {
    const s = World.s;
    if (Tutorial.pending || Tutorial.active || s.day < 2) return null;
    return rnd() < Math.min(0.36, 0.12 + s.day * 0.025 + (s.ngPlus || 0) * 0.06) ? Foes.pickArch(this.g) : null;
  }

  spawnRaider(tier = 0, near = null, arch = null) {
    const g = this.g, P = g.player;
    const camps = Object.values(g.level.sites).map(st => st.pos);
    const ok = near ? (d) => d > near[0] && d < near[1] : (d) => d > 32;
    let c = g.level.spawnPoints.filter(p => ok(p.distanceTo(P.pos)) && camps.every(([x, z]) => Math.hypot(p.x - x, p.z - z) > 14));
    if (!c.length) c = g.level.spawnPoints.filter(p => p.distanceTo(P.pos) > 20);
    const sp = pick(c.length ? c : g.level.spawnPoints);
    const p = g.level.nav.randomWalkableNear(sp.x, sp.z, 2);
    const e = Foes.spawn(g, p.x, p.z, this.diff, tier, arch);
    e.patrol = true;
    return e;
  }

  // Standing on a flare draws attention: a squad heads for you (at most once every 30 s).
  extractAlarm() {
    if (this.time - this.alarmT < (this.alarmGap || 30)) return;
    this.alarmT = this.time;
    const g = this.g, P = g.player;
    const n = 2 + (this.time > TIER_TIMES[1] ? 1 : 0) + (this.time > TIER_TIMES[2] ? 1 : 0) - (this.alarmLess || 0);
    for (let i = 0; i < n; i++) {
      const e = this.spawnRaider(tierFor(this.time + this.clockBonus), [18, 38]);
      e.state = 'combat'; e.lastSeen.copy(P.pos); e.seenT = 1; e.alertT = 20; e.patrol = false;
    }
    g.hud.banner('FLARE SPOTTED', 'Raiders are converging on the extraction point. Hold on.', 3);
    Sound.mech(260, 0.7, 0.25);
  }

  // ---------------------------------------------------------------- queries for dialogue
  intelCandidates() {
    return this.crates.filter(c => !c.opened && !c.marked && !c.owner && !c.isCache && c.kind === 'crate')
      .sort((a, b) => bagValue(b.loot) - bagValue(a.loot));
  }
  markIntel(c) { c.marked = true; }
  giveItems(items) { for (const [k, n] of Object.entries(items)) bagAdd(this.bag, k, n); this.g.hud.ammoDirty = true; }
  survivorById(id) { return this.g.survivors.find(s => s.npcId === id && !s.dead); }

  bark(who, text, dur = 3.5) { this.g.hud.subtitle(who, text, dur); Voice.say(String(who).toLowerCase(), text, this.g); }

  // ---------------------------------------------------------------- events
  setHostile(faction, why) {
    if (this.hostile[faction]) return;
    this.hostile[faction] = true;
    for (const s of this.g.survivors) {
      if (s.faction !== faction || s.dead) continue;
      s.hostile = true; s.state = 'combat'; s.lastSeen.copy(this.g.player.pos); s.seenT = 0; s.alertT = 8;
      s.reaction = rand(0.3, 0.6);
    }
    if (why) this.bark(why[0], why[1]);
  }

  onSurvivorAttacked(sv) {
    if (this.hostile[sv.faction]) return;
    const leader = sv.leaderId, def = NPCS[leader];
    const who = sv.isGuard ? `one of my ${FACTIONS[sv.faction].name}` : 'me';
    World.remember(leader, `The operator opened fire on ${who} without warning.`, { trust: -60, gossip: 1 });
    const lines = { marlow: 'What the hell are you doing?!', ines: 'Stop! I patched you up, and this is what I get?', vex: 'Wrong move, operator. Dogs, light them up!' };
    this.setHostile(sv.faction, [def.name.toUpperCase(), lines[leader] || (PEOPLE_LINES[leader] && PEOPLE_LINES[leader].attacked) || 'Traitor!']);
  }

  onSurvivorKilled(sv) {
    this.killed.push(sv);
    const name = sv.isGuard ? `a ${FACTIONS[sv.faction].name} guard` : NPCS[sv.leaderId].name;
    this.g.hud.feed(`<span class="you">YOU</span> <span class="wpn">killed</span> <span class="foe">${name.toUpperCase()}</span>`);
    if (!sv.isGuard) { World.npc(sv.leaderId).alive = false; World.save(); }
  }

  // the Dogs' dogs: shoot one and you've picked a fight with all of them
  onDogAttacked(dog) {
    if (this.hostile.dogs) return;
    World.remember('vex', 'The operator shot one of our dogs.', { trust: -35, gossip: 0.8 });
    this.setHostile('dogs', ['VEX', 'You shot my dog. Dogs! Tear them apart!']);
  }

  onRaiderKilled(e, byAlly) {
    if (e.boss && !e.bossPaid) {
      // a warlord: his pack, and everyone in town hears about it
      e.bossPaid = true;
      const s = World.s, B = BOSSES[e.bossId], loot = richLoot(2);
      bagAdd(loot, B.drop); bagAdd(loot, 'key'); bagAdd(loot, 'plate');
      this.crates.push(new LootCrate(this.g, e.pos.x + 0.5, e.pos.z, loot, { kind: 'bag', label: 'THE WARLORD\'S PACK', marked: true, yaw: rand(0, TAU) }));
      s.bosses[e.bossId] = s.day; this.bossKilled = e.bossName;
      Town.st(); s.powerPts.raiders = (s.powerPts.raiders || 0) - 2;
      for (const id of Object.keys(NPCS)) if (s.npcs[id].alive) World.remember(id, `The operator killed ${B.name.replace(/"/g, '')}, the warlord.`, { trust: 6, gossip: 0 });
      this.g.hud.banner('WARLORD DOWN', `${e.bossName} is dead. His pack is on the ground.`, 4.5); Sound.sting('up');
      World.save();
    }
    if (e.isDog) return;
    if (!byAlly) { this.kills++; Missions.onKill(this, e); }
    else if (e.missionId || e.bounty) Missions.onKill(this, e);
    if (byAlly) return;
    const s = World.s, j = s.jobs.vex_raiders;
    if (j && j.state === 'active' && !j.killsDone) {
      this.jobKills++;
      this.g.hud.popup(`RUST DOGS JOB ${this.jobKills}/${JOBS.vex_raiders.kills}`, 'bonus');
      if (this.jobKills >= JOBS.vex_raiders.kills) { j.killsDone = true; World.save(); this.g.hud.popup('JOB DONE — REPORT TO VEX', 'bonus'); }
    }
    const T = e.tier || 0, [chance, n, risk] = TIER_DROPS[T];
    if (T) this.tierKills[T] = (this.tierKills[T] || 0) + 1;
    if (e.boss) return;
    if (rnd() < chance + (e.arch ? 0.25 : 0)) {
      const loot = {};
      for (let i = 0; i < n; i++) bagAdd(loot, rollLoot(pick(['open', 'house', 'clinic']), risk));
      // tougher raiders sometimes carry a key or a plate
      if (T >= 1 && rnd() < 0.3) bagAdd(loot, 'key');
      if ((e.arch === 'heavy' || T === 2) && rnd() < 0.4) bagAdd(loot, 'plate');
      this.crates.push(new LootCrate(this.g, e.pos.x + 0.4, e.pos.z, loot, { kind: 'bag', label: TIER_PACK[T], yaw: rand(0, TAU) }));
    }
  }

  // ---------------------------------------------------------------- interaction
  // co-op guest: you can search crates; the host does the talking and calls the exfil
  findTargetGuest() {
    const P = this.g.player;
    let best = null, bd = 1e9;
    for (const c of this.crates) {
      if (c.opened) continue;
      const d = Math.hypot(P.pos.x - c.pos.x, P.pos.z - c.pos.z);
      if (d < 1.9 && d < bd && Math.abs(P.pos.y - c.pos.y) < 1.6) { bd = d; best = c.locked && !this.bag.key ? { kind: 'info', text: `${c.label}: LOCKED. NEEDS A RUSTED KEY`, passive: true } : { kind: 'loot', c, text: (c.locked ? 'UNLOCK THE ' : 'SEARCH ') + c.label }; }
    }
    if (!best) { const s = this.g.survivors.find(s => s.npcId && !s.dead && !s.hostile && Math.hypot(P.pos.x - s.pos.x, P.pos.z - s.pos.z) < 3.2); if (s) best = { kind: 'info', text: `ONLY THE HOST CAN TALK TO ${s.def.name.toUpperCase()}`, passive: true }; }
    if (!best && !this.exfilZone && this.zones.some(z => z.inside(P.pos))) best = { kind: 'info', text: 'THE HOST CALLS THE EXFIL. BE ON THE FLARE WHEN IT LANDS', passive: true };
    return best;
  }

  findTarget() {
    if (Coop.guest) return this.findTargetGuest();
    const P = this.g.player;
    let best = null, bd = 1e9;
    for (const s of this.g.survivors) {
      if (!s.npcId || s.dead || s.hostile) continue;
      const d = Math.hypot(P.pos.x - s.pos.x, P.pos.z - s.pos.z);
      const range = s.npcId === 'vex' ? 9 : 3.2;
      if (d < range && d < bd) { bd = d; best = { kind: 'talk', s, text: `TALK TO ${s.def.name.toUpperCase()}` }; }
    }
    for (const c of this.crates) {
      if (c.opened) continue;
      const d = Math.hypot(P.pos.x - c.pos.x, P.pos.z - c.pos.z);
      if (d < 1.9 && d < bd + 1 && Math.abs(P.pos.y - c.pos.y) < 1.6) {
        bd = d;
        const theft = c.owner && World.npc(c.owner).alive && !this.hostile[NPCS[c.owner].faction];
        if (c.locked) best = this.bag.key ? { kind: 'loot', c, text: `UNLOCK THE ${c.label} (1 RUSTED KEY)` } : { kind: 'info', text: `${c.label}: LOCKED. NEEDS A RUSTED KEY`, passive: true };
        else best = { kind: 'loot', c, text: theft ? `STEAL ${c.label}` : `SEARCH ${c.label}`, theft };
      }
    }
    // the storeroom door
    const door = this.g.level.dyn && this.g.level.dyn.door, lk = this.g.level.locked;
    if (door && !door.dead && lk && P.pos.y < 1.5 && Math.hypot(P.pos.x - (lk.x + lk.nx), P.pos.z - (lk.z + lk.nz)) < 2 && (!best || best.kind !== 'talk')) {   // (not from the roof above it)
      best = this.bag.key ? { kind: 'door', text: 'UNLOCK THE STOREROOM (1 RUSTED KEY)' } : { kind: 'info', text: 'STOREROOM: LOCKED. NEEDS A RUSTED KEY', passive: true };
    }
    const ev = RaidEvents.target(this); if (ev && (!best || best.passive || !ev.passive)) best = ev;   // cutting someone loose beats a crate or a chat
    for (const o of this.objectives) {   // standing on an objective beats talking from a distance
      if (Math.hypot(P.pos.x - o.pos.x, P.pos.z - o.pos.z) < 1.8) best = { kind: 'plant', o, text: 'PLANT THE DEVICE' };
    }
    if (!best) best = Tower.target(this);
    // standing on a flare: extraction only starts when you call it in
    if (!best && !this.exfilZone && !P.dead) {
      const z = this.zones.find(z => z.inside(P.pos));
      if (z) best = { kind: 'exfil', z, text: 'CALL FOR EXFIL' };
    }
    return best;
  }

  interact(t) {
    if (!t) return;
    if (t.kind === 'talk') { this.g.dialogue.open(t.s); return; }
    if (t.kind === 'plant') { Missions.plant(this, t.o); return; }
    if (t.kind === 'info' || t.passive) return;
    if (t.kind === 'event') { RaidEvents.interact(this, t); return; }
    if (t.kind === 'door') {
      if (!bagTake(this.bag, 'key')) return;
      Destruct.openDoor(this.g); Meta.stat('doors');
      this.g.hud.popup('STOREROOM UNLOCKED', 'bonus');
      return;
    }
    if (t.kind === 'tower') { Tower.interact(this); return; }
    if (t.kind === 'towerInfo') return;
    if (t.kind === 'exfil') {
      this.exfilZone = t.z; this.extractT = 0;
      this.g.hud.popup('EXFIL CALLED — HOLD POSITION', 'bonus');
      this.extractAlarm();
      return;
    }
    const c = t.c, g = this.g;
    if (Coop.guest) {
      const room = bagLimit() - bagCount(this.bag);
      if (room <= 0) { g.hud.popup('BAG FULL', 'warn'); return; }
      if (!Coop.lootWait) { Coop.lootWait = true; Coop.send({ t: 'loot', i: this.crates.indexOf(c), room, key: c.locked && this.bag.key ? 1 : 0 }); setTimeout(() => { Coop.lootWait = false; }, 1500); }
      return;
    }
    if (c.locked) { if (!bagTake(this.bag, 'key')) return; c.locked = false; g.hud.popup('UNLOCKED', 'bonus'); Sound.mech(700, 0.6, 0.2); }
    if (bagCount(this.bag) >= bagLimit()) { g.hud.popup('BAG FULL', 'warn'); return; }
    if (t.theft) this.theft(c.owner);
    const got = c.take(this.bag);
    Bus.emit('loot', g, c, got);
    for (const k of Object.keys(got)) if (ITEMS[k].unique) g.hud.banner(ITEMS[k].name.toUpperCase(), `One of a kind. ${NPCS[ITEMS[k].wants] ? NPCS[ITEMS[k].wants].name + ' would want to see this.' : ''}`, 4);
    for (const [k, n] of Object.entries(got)) g.hud.popup(`+${n} ${ITEMS[k].name.toUpperCase()}`, 'ammo');
    if (!bagCount(got)) g.hud.popup('EMPTY', '');
    else Sound.mech(1600, 0.4, 0.08);
    if (bagCount(c.loot)) g.hud.popup('BAG FULL — SOME LEFT BEHIND', 'warn');
    if (c.isCache && c.opened) { World.s.cacheLooted = true; World.save(); }
    if (c.lostGear && c.opened) { World.s.lostGear = null; World.save(); }
  }

  theft(owner) {
    if (this.stole[owner]) return;
    this.stole[owner] = true;
    const g = this.g, P = g.player, def = NPCS[owner];
    const witness = g.survivors.find(s => s.faction === def.faction && !s.dead &&
      s.pos.distanceTo(P.pos) < 25 && g.lineClear(new V3(s.pos.x, 1.6, s.pos.z), P.eyePos));
    if (!witness) return;
    this.stoleSeen[owner] = true;
    World.remember(owner, 'The operator robbed my supply crate right in front of me.', { trust: -35, gossip: 1 });
    Town.credit(def.faction, -1);
    const lines = { marlow: 'Hey! That\'s mine. I won\'t forget this.', ines: 'Those are medicines for sick people! How could you?', vex: 'Hands off the Dogs\' stash. You just made this personal.', sable: 'That\'s crew stores. I saw you, operator.' };
    this.bark(def.name.toUpperCase(), lines[owner] || (PEOPLE_LINES[owner] && PEOPLE_LINES[owner].theft) || 'Hey! Put that back!');
    if (def.faction === 'dogs') this.setHostile('dogs');
  }

  useMedkit() {
    const P = this.g.player;
    if (this.healT > 0 || P.health >= P.maxHealth - 1 || P.dead) return;
    if (!bagTake(this.bag, 'medkit')) { this.g.hud.popup('NO MEDKITS', 'warn'); return; }
    this.healT = 2.5 / Perks.val('heal'); this.healRate = 28 * Perks.val('heal');
    Bus.emit('medkit', this.g);
    this.g.hud.popup('+HEALTH', 'ammo');
    Sound.mech(900, 0.4, 0.15);
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    const g = this.g, P = g.player, s = World.s;
    this.time += dt;
    g.interactTarget = P.dead ? null : this.findTarget();
    if (this.healT > 0) { this.healT -= dt; P.health = Math.min(P.maxHealth, P.health + (this.healRate || 28) * dt); }

    // raider reinforcements; a new tier unlocking brings the next wave in right away
    const unlock = TIER_TIMES[this.tierSeen + 1];
    if (unlock !== undefined && this.time - dt < unlock && this.time >= unlock) this.reinforceT = Math.min(this.reinforceT, 3);
    this.reinforceT -= dt;
    if (this.reinforceT <= 0) {
      this.reinforceT = rand(55, 80);
      const alive = g.enemies.filter(e => !e.dead && !e.neutral && !e.isDog).length;
      const cap = 4 + Math.min(4, Math.floor(s.day / 2)) + Town.raiderBonus() - (this.night ? 1 : 0) + (s.ngPlus || 0);
      for (let i = 0; i < 2 && alive + i < cap; i++) {
        let tier = tierFor(this.time + this.clockBonus);
        // the first wave after a tier unlocks always brings one, with a warning
        if (this.tierSeen < 2 && this.time >= TIER_TIMES[this.tierSeen + 1] && i === 0) tier = this.tierSeen + 1;
        if (tier > this.tierSeen) {
          this.tierSeen = tier;
          if (tier === 1) g.hud.banner('ENFORCERS INBOUND', 'Armoured raiders are moving in. Tougher, but better loot.', 3.5);
          else g.hud.banner('ELITES INBOUND', 'Red visors. Hit hard, carry the best gear. Extract or fight.', 3.5);
          Sound.mech(320, 0.6, 0.2);
        }
        this.spawnRaider(tier, null, i === 1 ? this.rollArch() : null);
      }
    }
    RaidEvents.update(this, dt);

    Bounty.update(this, dt);
    Tower.update(this, dt);
    Tutorial.update(dt);

    // Rust Dogs checkpoint: talk or leave. Once you've talked to Vex this raid, the
    // conversation decides how it goes and standing around no longer counts against you.
    const vex = this.survivorById('vex');
    this.checkpointLeft = null;
    if (vex && !this.parley && !this.hostile.dogs && !P.dead && !this.talkedVex) {
      const d = Math.hypot(P.pos.x - vex.home.x, P.pos.z - vex.home.z);
      if (d < 26 && !this.warned) { this.warned = true; this.bark('VEX', 'That\'s far enough, operator. Come talk, or turn around.'); }
      if (d < 11) {
        this.warnT += dt;
        if (this.warnT > 5 && this.warnT - dt <= 5) this.bark('VEX', 'I\'m not asking twice. Talk.');
        this.checkpointLeft = Math.max(0, CHECKPOINT_TIME - this.warnT);
        if (this.warnT > CHECKPOINT_TIME) {
          World.remember('vex', 'The operator barged into our ground and ignored my warnings.', { trust: -15, gossip: 0.5 });
          this.setHostile('dogs', ['VEX', 'Had your chance. Dogs!']);
        }
      } else this.warnT = Math.max(0, this.warnT - dt);
    }

    if (Coop.guest) return;      // the host's clock decides the extraction
    // extraction
    if (this.exfilZone) {
      if (!P.dead && this.exfilZone.inside(P.pos)) {
        this.extractT += dt;
        if (this.extractT >= this.extractTime) this.extract();
      } else {
        this.exfilZone = null; this.extractT = 0;
        if (!P.dead) g.hud.popup('EXFIL ABORTED — CALL IT AGAIN ON A FLARE', 'warn');
      }
    }
  }

  // ---------------------------------------------------------------- end of raid
  wrapUp() {
    const s = World.s;
    Tutorial.finish(false); s.tutorialDone = true;
    // unseen theft: they notice something is missing
    for (const owner of Object.keys(this.stole)) {
      if (this.stoleSeen[owner] || !s.npcs[owner].alive) continue;
      World.remember(owner, `Someone cleaned out my supply crate on day ${s.day}. The operator was in town that day.`, { trust: -6, gossip: 0.4 });
    }
    World.lastRaid = { kills: this.kills };
    // killings are news everyone hears, and they weaken the group
    for (const sv of this.killed) {
      if (sv.ally) continue;
      Town.credit(sv.faction, sv.isGuard ? -2 : 0);
      for (const id of Object.keys(NPCS)) {
        if (!s.npcs[id].alive) continue;
        if (sv.isGuard) { if (id === sv.leaderId) World.remember(id, 'The operator killed one of my crew.', { trust: -40, gossip: 0.8 }); continue; }
        if (id === sv.leaderId) continue;
        const link = SOCIAL.find(([a, b]) => (a === id && b === sv.leaderId) || (b === id && a === sv.leaderId));
        World.remember(id, `The operator killed ${NPCS[sv.leaderId].name}.`, { trust: -25 - (link ? link[2] * 40 : 0), gossip: 0 });
      }
    }
    this.clear();
  }

  extract() {
    const g = this.g, s = World.s;
    const info = { how: 'extract', items: Object.assign({}, this.bag), value: bagValue(this.bag), day: s.day, night: this.night, biome: g.level.biome, kills: this.kills, time: this.time };
    if (g.daily) { Daily.finish(g, info); return; }
    for (const [k, n] of Object.entries(this.bag)) bagAdd(s.stash, k, n);
    s.extracted++;
    const escorted = Missions.onExtract(this);
    const evac = Tower.onExtract(this);
    const report = `Extracted on day ${s.day} with ${bagText(this.bag)} (${this.kills} raider${this.kills === 1 ? '' : 's'} down).` + (escorted.length ? ' ' + escorted.join(' ') : '');
    info.report = report; info.evac = evac;
    Perks.give(40 + info.value * 3, 'extract');
    Bus.emit('raidEnd', g, this, info);
    this.wrapUp();
    World.tick(report);
    Sound.reward();
    Debrief.show(g, info);
  }

  onDeath() {
    const s = World.s, P = this.g.player;
    const info = { how: 'death', items: {}, value: 0, day: s.day, night: this.night, biome: this.g.level.biome, kills: this.kills, time: this.time, lost: Object.assign({}, this.bag) };
    this.endInfo = info;
    if (this.g.daily) { this.deathReport = 'The daily raid ends where you fell.'; Daily.finish(this.g, info); return; }
    Bus.emit('raidEnd', this.g, this, info);
    // permadeath worlds end here
    if (s.permadeath) { this.worldLost = true; s.deaths++; this.deathReport = `You were killed on day ${s.day}. This was a permadeath world: it ends with you.`; this.bag = {}; World.save(); return; }
    // secure pouch: the most valuable items come home with you
    let kept = {};
    for (let i = 0; i < Upg.pouch(); i++) {
      const best = Object.keys(this.bag).filter(k => this.bag[k] > 0).sort((a, b) => ITEMS[b].value - ITEMS[a].value)[0];
      if (!best) break;
      bagTake(this.bag, best); bagAdd(kept, best); bagAdd(s.stash, best);
    }
    if (bagCount(this.bag)) s.lostGear = { items: Object.assign({}, this.bag), day: s.day, pos: [P.pos.x, P.pos.z], takenBy: null };
    s.deaths++;
    this.deathReport = `You were killed on day ${s.day}.` + (bagCount(this.bag) ? ` Your pack (${bagText(this.bag)}) was left where you fell.` : '') + (bagCount(kept) ? ` Your secure pouch kept ${bagText(kept)}.` : '');
    this.bag = {};
    World.save();
  }

  afterDeath() {
    const g = this.g;
    if (g.daily) { Daily.leave(g); return; }
    if (this.worldLost) {
      // a new operator, same rules
      const old = World.s;
      this.clear();
      World.reset({ difficulty: old.difficulty, permadeath: true, mutators: old.mutators, ngPlus: old.ngPlus });
      World.s.news = [`The last operator died on day ${old.day} after ${old.extracted} extraction${old.extracted === 1 ? '' : 's'}. You are the next one through the gate.`];
      World.save();
      g.toHub();
      return;
    }
    this.wrapUp();
    World.tick(this.deathReport);
    g.toHub();
  }
}

// ------------------------------------------------------------------ safehouse screen
export const trustLabel = t => t <= -50 ? 'Hostile' : t <= -15 ? 'Distrustful' : t < 15 ? 'Neutral' : t < 50 ? 'Friendly' : 'Trusted';
export const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function renderHub(game) {
  const s = World.s, el = document.getElementById('hubBody');
  const stash = Object.entries(s.stash).filter(([, n]) => n > 0);
  const npcCards = Object.entries(NPCS).map(([id, def]) => {
    const n = s.npcs[id];
    const t = n.trust, pct = (t + 100) / 2;
    const mems = n.memories.slice(-3).reverse().map(m => `<li class="${m.firsthand ? '' : 'heard'}">${m.firsthand ? '' : '<b>heard</b> '}${esc(m.text)}</li>`).join('');
    const notes = n.notes.slice(-2).reverse().map(x => `<li class="note">“${esc(x)}”</li>`).join('');
    return `<div class="npcCard ${n.alive ? '' : 'dead'}">
      <div class="npcHead"><b>${def.name}</b><span>${def.title} · ${FACTIONS[def.faction].name}</span></div>
      ${n.alive ? `<div class="trust"><i style="width:${pct}%" class="${t < -15 ? 'neg' : t >= 15 ? 'pos' : ''}"></i></div>
      <div class="trustLbl">${trustLabel(t)} (${t > 0 ? '+' : ''}${t})${n.met ? '' : ' · not met yet'}</div>` : '<div class="trustLbl">DEAD</div>'}
      <ul>${mems || '<li class="heard">Doesn\'t know anything about you yet.</li>'}${notes}</ul>
    </div>`;
  }).join('');
  const jobs = Object.entries(s.jobs).filter(([, j]) => j.state === 'active').map(([id, j]) => {
    const J = JOBS[id];
    return `<li><b>${J.title}</b> for ${NPCS[J.giver].name}: ${J.desc} <span class="dl">Due day ${j.day + JOB_DAYS}${j.killsDone ? ' · kills done' : ''}</span></li>`;
  }).join('');
  const missions = Missions.active().map(m => `<li><b>${esc(m.title)}</b> for ${NPCS[m.giver].name}: ${esc(Missions.describe(m))} <span class="dl">Reward ${esc(bagText(m.reward))} · due day ${m.day + MISSION_DAYS}</span></li>`).join('');
  const pw = Town.st(), PW = ['gone', 'holding on', 'growing', 'strong'];
  const D = DIFFICULTY[s.difficulty] || DIFFICULTY.veteran;
  const town = `<div class="townState">${D.name}${s.permadeath ? ' · PERMADEATH' : ''}${s.ngPlus ? ` · NEW GAME+${s.ngPlus > 1 ? ' ' + s.ngPlus : ''}` : ''}${(s.mutators || []).length ? ' · ' + s.mutators.map(m => MUTATORS[m].name).join(', ') : ''} · slot ${World.slot + 1}</div><div class="townState">${s.bounty ? `<b class="warnTxt">Bounty on you from ${NPCS[s.bounty.by].name} (${s.bounty.raids} more raid${s.bounty.raids === 1 ? '' : 's'})</b> · ` : ''}Traders: ${PW[pw.traders]} · Settlers: ${PW[pw.settlers]} · Rust Dogs: ${PW[pw.dogs]} · Dockers: ${PW[pw.dockers ?? 1]} · Stillmen: ${PW[pw.stillmen ?? 1]} · Raiders: ${['few', 'the usual', 'many', 'everywhere'][pw.raiders]}</div>`;
  const towerLine = `<div class="townState">Radio tower (harbour): ${esc(Tower.summary())}</div>`;
  const lg = s.lostGear;
  el.innerHTML = `
    <div class="hubTop"><div><div class="eyebrow">SAFEHOUSE</div><h2>DAY ${s.day}</h2></div>
      <div class="hubStats">${s.extracted} extracted · ${s.deaths} K.I.A.<br><span id="aiStatus"></span></div></div>
    <div class="news">${s.news.map(x => `<p>${esc(x)}</p>`).join('')}</div>
    ${Bulletin.html()}
    ${town}${towerLine}${hubExtras(game)}
    <div class="hubGrid">
      <div class="hubCol">
        <h3>STASH <span>value ${bagValue(s.stash)}</span></h3>
        <ul class="stash">${stash.map(([k, n]) => `<li><span>${ITEMS[k].name}</span><b>${n}</b></li>`).join('') || '<li><span>Empty</span></li>'}</ul>
        <div class="hint">Up to ${Upg.medsCarry()} medkits go with you on each raid. Anything you carry is lost if you die${Upg.pouch() ? `, except ${Upg.pouch()} item${Upg.pouch() > 1 ? 's' : ''} in your secure pouch` : ''}.</div>
        ${lg ? `<div class="lost">Lost pack: ${esc(bagText(lg.items))}${lg.takenBy ? ' (Rust Dogs have it)' : ' (still where you fell)'}</div>` : ''}
        <h3>JOBS</h3>
        <ul class="jobs">${jobs + missions || '<li>No jobs. Talk to the survivors in town.</li>'}</ul>
      </div>
      <div class="hubCol wide"><h3>SURVIVORS</h3><div class="npcs">${npcCards}</div></div>
    </div>
    ${renderWorkshop()}${Perks.render()}`;
  game.dialogue.ai.renderStatus();
  Bulletin.refresh(game);
}
