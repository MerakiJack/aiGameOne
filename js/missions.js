import './raid.js';   // load order: see main.js
import { Bus, TAU, V3, angleDiff, clamp, damp, dampAngle, pick, rand, randi, rnd, shuffle } from './util.js';
import { Sound } from './audio.js';
import { planDepth } from './mapgen.js';
import { Enemy } from './enemies.js';
import { Dog, Foes } from './foes.js';
import { FACTIONS, ITEMS, NPCS, World, bagAdd, bagCount, bagTake, bagText, itemName } from './world.js';
import { Perks } from './progress.js';
import { LootCrate, Survivor } from './survivors.js';
import { esc, rollLoot } from './raid.js';
import { Companion } from './people.js';
// Things the survivors can set in motion beyond talk:
//  - Missions: built from a fixed set of blocks. The game works out which concrete missions are
//    possible right now and what they pay; the AI (or the classic script) only picks one, names it
//    and explains in character why it matters. Progress and rewards are all game rules.
//  - Allies: a survivor can send one of their people to fight beside you for a raid.
//  - Bounties: a survivor you've wronged can put a price on your head; hunters come for you.
//  - Faction power: what you do for or against a group changes how much of the town it holds.

export const MISSION_DAYS = 3;
export const MISSION_TITLES = { fetch: 'Supply run', kill: 'Thin them out', plant: 'Listening post', recover: 'Lost shipment', eliminate: 'Cut off the head', escort: 'Safe passage' };
export const PLACE_NAMES = { vex: 'the Rust Dogs\' warehouse', marlow: 'the trading post', ines: 'the clinic', sable: 'the harbour office' };
export const ESCORT_WHO = { marlow: 'runner', ines: 'settler', vex: 'courier', sable: 'deckhand' };
export const RECOVER_WHAT = { marlow: 'shipment', ines: 'medicine parcel', vex: 'strongbox', sable: 'manifest case' };
// what each survivor asks for, and what they pay with: [item, weight]
export const MISSION_FETCH = {
  marlow: [['fuel', 2], ['radio', 1], ['watch', 1], ['scrap', 5]],
  ines: [['antibiotics', 1], ['food', 3], ['medkit', 2], ['antibiotics', 2]],
  vex: [['watch', 1], ['radio', 2], ['fuel', 2]],
  sable: [['food', 3], ['medkit', 1], ['scrap', 6], ['antibiotics', 1]],
};
export const MISSION_PAY = {
  marlow: ['scrap', 'scrap', 'fuel', 'watch', 'medkit'],
  ines: ['medkit', 'food', 'antibiotics', 'medkit'],
  vex: ['scrap', 'scrap', 'radio', 'antibiotics'],
  sable: ['fuel', 'radio', 'scrap', 'fuel', 'watch'],
};
export const MISSION_BLOCKS_BY = {
  marlow: ['fetch', 'recover', 'plant', 'escort', 'kill'],
  ines: ['fetch', 'escort', 'recover', 'eliminate'],
  vex: ['kill', 'eliminate', 'plant', 'recover', 'fetch'],
  sable: ['fetch', 'recover', 'kill', 'eliminate', 'escort'],
};
// Classic (no-AI) pitch lines
export const MISSION_LINES = {
  marlow: {
    fetch: 'Stock\'s thin. Bring me what\'s on this list and I\'ll make it worth the walk.',
    recover: 'A shipment of mine never arrived. It\'s sitting in a crate deep in town. Bring it back sealed.',
    plant: 'I want ears on the Dogs. Stick this on their wall where nobody\'s looking, then come tell me.',
    escort: 'My runner needs to get out of town with the ledger. Walk them to a flare, alive.',
    kill: 'Raiders are bad for business. Put some of them in the ground and I\'ll pay per head.',
  },
  ines: {
    fetch: 'We\'re running out again. If you can find these, people here will live through the week.',
    escort: 'One of ours has family beyond the wall. Please, get them to a flare and out safely.',
    recover: 'A parcel of medicine was hidden when the raiders came. It\'s still out there. Bring it home.',
    eliminate: 'There\'s a raider lieutenant who keeps taking our water. I never thought I\'d ask this. Stop him.',
  },
  vex: {
    kill: 'Raiders think this is their town. Correct them. Then come and tell me the count.',
    eliminate: 'Their lieutenant owes me blood. Bring me word he\'s dead.',
    plant: 'Marlow hears things before I do. Put this on his wall, quietly, and report back.',
    recover: 'One of my strongboxes got left behind in a firefight. Fetch it. Don\'t open it.',
    fetch: 'The Dogs need supplies. Bring me what\'s on the list, and you eat with us.',
  },
  sable: {
    fetch: 'My crew can\'t eat diesel. Bring me what\'s on this list and I\'ll pay in fuel and parts.',
    recover: 'A manifest case went missing between the stacks. It says what\'s in every box here. Find it.',
    kill: 'Raiders are picking through my yard. Clear some of them out and tell me the count.',
    eliminate: 'One of them thinks he runs this harbour. Show him he doesn\'t.',
    escort: 'My deckhand\'s done here. Get them to a flare in one piece.',
  },
};

export const Missions = {
  all() { const s = World.s; if (!s.missions) s.missions = {}; return s.missions; },
  active(giver) { return Object.values(this.all()).filter(m => m.state === 'active' && (!giver || m.giver === giver)); },
  placeName(target) { return PLACE_NAMES[target] || 'the far road out of town'; },

  describe(m) {
    const G = NPCS[m.giver].name, p = m.p;
    switch (m.block) {
      case 'fetch': return `Bring ${G} ${itemName(p.item, p.qty)}.`;
      case 'kill': return `Kill ${p.n} ${p.minTier ? 'Enforcers or Elites' : 'raiders'} in a single raid, then report to ${G}.`;
      case 'plant': return `Plant ${G}'s listening device at ${this.placeName(p.target)} (marked on your map), then report to ${G}.`;
      case 'recover': return `Recover ${G}'s ${RECOVER_WHAT[m.giver]} from a marked crate deep in town and bring it back.`;
      case 'eliminate': return `Kill the raider lieutenant (marked on your map), then report to ${G}.`;
      case 'escort': return `Take ${G}'s ${ESCORT_WHO[m.giver]} with you and call exfil with them beside you, alive.`;
    }
    return '';
  },
  progress(m, raid) {
    const p = m.p, pr = m.prog;
    switch (m.block) {
      case 'fetch': return `${Math.min(p.qty, raid.bag[p.item] || 0)}/${p.qty} ${ITEMS[p.item].name}`;
      case 'kill': return pr.done ? `done, report to ${NPCS[m.giver].name}` : `${pr.n || 0}/${p.n} kills`;
      case 'plant': return pr.planted ? `planted, report to ${NPCS[m.giver].name}` : 'plant the device';
      case 'recover': return raid.bag.package ? `return it to ${NPCS[m.giver].name}` : 'find the marked crate';
      case 'eliminate': return pr.killed ? `done, report to ${NPCS[m.giver].name}` : 'kill the lieutenant';
      case 'escort': return pr.dead ? 'failed' : 'exfil together';
    }
    return '';
  },
  // can it be handed in to the giver right now?
  ready(m, raid) {
    const p = m.p, pr = m.prog;
    switch (m.block) {
      case 'fetch': return (raid.bag[p.item] || 0) >= p.qty;
      case 'kill': return !!pr.done;
      case 'plant': return !!pr.planted;
      case 'recover': return (raid.bag.package || 0) >= 1;
      case 'eliminate': return !!pr.killed;
    }
    return false;
  },

  // ---- rewards: points -> items the giver pays in ----
  points(block, p) {
    switch (block) {
      case 'fetch': return ITEMS[p.item].value * p.qty * 1.4 + 1;
      case 'kill': return p.n * (p.minTier ? 3 : 1.6);
      case 'plant': return 6;
      case 'recover': return 7;
      case 'eliminate': return 9;
      case 'escort': return 8;
    }
    return 4;
  },
  reward(giver, pts) {
    const out = {}, pool = MISSION_PAY[giver];
    let left = Math.max(2, pts), guard = 0;
    while (left >= 1 && guard++ < 20) {
      const fit = pool.filter(k => ITEMS[k].value <= left);
      if (!fit.length) break;
      const k = pick(fit); bagAdd(out, k); left -= ITEMS[k].value;
    }
    if (!bagCount(out)) bagAdd(out, 'scrap', 2);
    return out;
  },

  // ---- what could this survivor ask for right now? (two candidates per raid) ----
  candidates(game, id) {
    const raid = game.raid, s = World.s, L = game.level;
    raid.missionCands = raid.missionCands || {};
    if (raid.missionCands[id]) return raid.missionCands[id];
    const out = [];
    // don't ask for the same kind of job twice in a row
    const last = Object.values(this.all()).filter(m => m.giver === id && m.state !== 'active').pop();
    const blocks = shuffle(MISSION_BLOCKS_BY[id].filter(b => !last || b !== last.block));
    const hostileTo = (other) => World.trust(other) < -200;   // placeholder for future rules
    for (const block of blocks) {
      if (out.length >= 2) break;
      let p = null;
      if (block === 'fetch') { const [item, qty] = pick(MISSION_FETCH[id]); p = { item, qty }; }
      else if (block === 'kill') p = s.day >= 4 && rnd() < 0.4 ? { n: 2, minTier: 1 } : { n: randi(3, 5), minTier: 0 };
      else if (block === 'plant') {
        const target = id === 'vex' ? 'marlow' : 'vex';
        if (!L.sites[target] || !World.npc(target).alive || hostileTo(target)) continue;
        p = { target };
      } else if (block === 'recover') p = {};
      else if (block === 'eliminate') p = {};
      else if (block === 'escort') { if (!L.sites[id]) continue; p = {}; }
      out.push({ key: 'm' + 'abcdef'[out.length], block, p, pts: this.points(block, p) });
    }
    raid.missionCands[id] = out;
    return out;
  },

  accept(game, id, cand, title, tier) {
    const s = World.s, trust = World.trust(id);
    if (tier === 'high' && trust < 30) tier = 'fair';
    const mult = tier === 'high' ? 1.35 : tier === 'low' ? 0.75 : 1;
    const m = {
      id: 'x' + (++s.evId), giver: id, block: cand.block, p: cand.p, day: s.day, state: 'active', prog: {},
      title: String(title || MISSION_TITLES[cand.block]).replace(/[<>&"]/g, '').slice(0, 40) || MISSION_TITLES[cand.block],
      pts: cand.pts, reward: cand.reward || this.reward(id, cand.pts * mult),
    };
    this.all()[m.id] = m;
    World.remember(id, `The operator agreed to do a job for me: "${m.title}" (${this.describe(m)})`, { gossip: 0.3 });
    this.setup(game.raid, m);
    return m;
  },

  complete(game, m) {
    const raid = game.raid, p = m.p;
    if (m.block === 'fetch' && !bagTake(raid.bag, p.item, p.qty)) return false;
    if (m.block === 'recover' && !bagTake(raid.bag, 'package')) return false;
    raid.giveItems(m.reward);
    if (Perks.has('haggler')) raid.giveItems({ scrap: 1 });
    this.finish(m, true);
    Bus.emit('jobDone', m.giver);
    return true;
  },
  finish(m, ok, why) {
    m.state = ok ? 'done' : 'failed';
    const trust = ok ? Math.min(22, Math.round(10 + m.pts)) : -12;
    World.remember(m.giver, ok ? `The operator came through on "${m.title}", as promised.` : `The operator failed me on "${m.title}"${why ? ': ' + why : ''}.`, { trust, gossip: 0.7 });
    if (ok) Town.credit(NPCS[m.giver].faction, 1);
    // keep the log short
    const all = this.all(), old = Object.values(all).filter(x => x.state !== 'active');
    for (const x of old.slice(0, Math.max(0, old.length - 6))) delete all[x.id];
    World.save();
  },

  // ---- in-raid setup for one mission ----
  setup(raid, m) {
    if (!raid.active || m.state !== 'active') return;
    const g = raid.g, L = g.level, nav = L.nav, s = World.s;
    const deep = () => {
      const pts = L.spawnPoints.slice().sort((a, b) => planDepth(L.plan, b.x, b.z) - planDepth(L.plan, a.x, a.z));
      const sp = pts[randi(0, Math.min(5, pts.length - 1))] || L.playerStart;
      return nav.randomWalkableNear(sp.x, sp.z, 2);
    };
    if (m.block === 'kill' && !m.prog.done) m.prog.n = 0;
    if (m.block === 'recover') {
      const have = (raid.bag.package || 0) + (s.stash.package || 0) + ((s.lostGear && s.lostGear.items.package) || 0);
      if (!have) {
        const at = deep();
        const c = new LootCrate(g, at.x, at.z, { package: 1 }, { label: `${NPCS[m.giver].name.toUpperCase()}'S ${RECOVER_WHAT[m.giver].toUpperCase()}`, marked: true, yaw: rand(0, TAU) });
        c.mission = m.id; raid.crates.push(c);
      }
    }
    if (m.block === 'plant' && !m.prog.planted) {
      const st = L.sites[m.p.target];
      if (st) {
        // on the back wall, out of sight of the door (if you're careful)
        let pos = new V3(st.back[0], 0, st.back[1]);
        if (!nav.walkableAt(pos.x, pos.z)) pos = nav.randomWalkableNear(pos.x, pos.z, 2.5);
        raid.objectives.push(new ObjectiveMarker(g, pos, 'plant', m));
      }
    }
    if (m.block === 'eliminate' && !m.prog.killed) {
      const at = deep();
      const e = new Enemy(g, at.x, at.z, raid.diff, s.day >= 5 ? 2 : 1);
      e.hp *= 1.3; e.patrol = true; e.missionId = m.id; e.marked = true;
      nameTag(e, 'LIEUTENANT', 'RAIDER', '#ff5a48');
      g.enemies.push(e);
      for (let i = 0; i < 2; i++) { const q = nav.randomWalkableNear(at.x, at.z, 4); const b = new Enemy(g, q.x, q.z, raid.diff, 0); b.patrol = true; g.enemies.push(b); }
    }
    if (m.block === 'escort' && !m.prog.dead && !g.survivors.some(a => a.escort === m.id)) {
      const st = L.sites[m.giver];
      if (st && World.npc(m.giver).alive) {
        const at = nav.randomWalkableNear(st.door[0] + st.out[0] * 2.5, st.door[1] + st.out[1] * 2.5, 1.5);
        const a = new Ally(g, m.giver, at.x, at.z, { escort: m.id, title: ESCORT_WHO[m.giver].toUpperCase(), yaw: st.yaw });
        g.survivors.push(a);
      }
    }
  },

  onRaidStart(raid) {
    const s = World.s;
    raid.objectives = []; raid.missionCands = {};
    Companion.onRaidStart(raid.g, raid);
    if (s.stash.package) { bagAdd(raid.bag, 'package', s.stash.package); delete s.stash.package; }
    for (const m of this.active()) this.setup(raid, m);
    // a price on your head
    raid.bountyT = s.bounty ? rand(45, 85) : null; raid.hunters = [];
  },

  onKill(raid, e) {
    for (const m of this.active()) {
      if (m.block === 'kill' && !m.prog.done && (e.tier || 0) >= (m.p.minTier || 0) && !e.bounty) {
        m.prog.n = (m.prog.n || 0) + 1;
        raid.g.hud.popup(`${m.title.toUpperCase()} ${m.prog.n}/${m.p.n}`, 'bonus');
        if (m.prog.n >= m.p.n) { m.prog.done = true; raid.g.hud.popup(`JOB DONE — REPORT TO ${NPCS[m.giver].name.toUpperCase()}`, 'bonus'); World.save(); }
      }
      if (m.block === 'eliminate' && e.missionId === m.id) {
        m.prog.killed = true; World.save();
        raid.g.hud.banner('LIEUTENANT DOWN', `Report to ${NPCS[m.giver].name}.`, 3);
      }
    }
    if (e.bounty) Bounty.onHunterKilled(raid, e);
  },

  plant(raid, obj) {
    const g = raid.g, m = obj.m, P = g.player, target = m.p.target, def = NPCS[target];
    m.prog.planted = true; obj.dispose(); raid.objectives = raid.objectives.filter(o => o !== obj);
    g.hud.popup(`DEVICE PLANTED — REPORT TO ${NPCS[m.giver].name.toUpperCase()}`, 'bonus');
    Sound.mech(1900, 0.4, 0.08);
    // anyone from that faction watching?
    const witness = def && g.survivors.find(sv => sv.faction === def.faction && !sv.dead && !sv.ally &&
      sv.pos.distanceTo(P.pos) < 18 && g.lineClear(new V3(sv.pos.x, 1.6, sv.pos.z), P.eyePos));
    if (witness) {
      World.remember(target, `I caught the operator fixing some kind of device to our wall. Someone sent them to spy on us.`, { trust: -18, gossip: 0.8 });
      raid.bark(def.name.toUpperCase(), target === 'vex' ? 'What did you just stick on my wall, operator?' : 'Hey. What are you doing back there?');
    }
    World.save();
  },

  // called when the player extracts: escorts that made it out complete on the spot
  onExtract(raid) {
    const g = raid.g, P = g.player, lines = [];
    for (const m of this.active()) {
      if (m.block !== 'escort') continue;
      const a = g.survivors.find(x => x.escort === m.id && !x.dead);
      if (a && a.pos.distanceTo(P.pos) < 16) {
        for (const [k, n] of Object.entries(m.reward)) bagAdd(World.s.stash, k, n);
        this.finish(m, true);
        lines.push(`${NPCS[m.giver].name}'s ${ESCORT_WHO[m.giver]} made it out with you. ${NPCS[m.giver].name} sent ${bagText(m.reward)} to your stash.`);
      }
    }
    return lines;
  },
  onAllyDied(raid, a) {
    const m = a.escort && this.all()[a.escort];
    if (m && m.state === 'active') {
      m.prog.dead = true;
      this.finish(m, false, `my ${ESCORT_WHO[m.giver]} died under their protection`);
      raid.g.hud.banner('ESCORT LOST', `${NPCS[m.giver].name} will hear about this.`, 3);
    } else if (!a.escort) {
      World.remember(a.leaderId, 'I sent one of my people to watch the operator\'s back, and they didn\'t come home.', { trust: -8, gossip: 0.5 });
    }
  },

  // deadlines (called from World.tick)
  tick(news) {
    const s = World.s;
    for (const m of this.active()) {
      if (s.day - m.day > MISSION_DAYS) {
        this.finish(m, false, 'they never came back');
        news.push(`${NPCS[m.giver].name} gave up waiting on "${m.title}". That broken promise will get around.`);
      }
    }
  },

  // ---- actions offered to the AI / classic script ----
  actions(game, id, add) {
    const s = World.s, raid = game.raid, n = World.npc(id), def = NPCS[id], trust = n.trust;
    if (!this.active(id).length && trust >= -20) {
      for (const c of this.candidates(game, id)) {
        const probe = { giver: id, block: c.block, p: c.p };
        add(`offer_mission:${c.key}`, `Offer a new job you need done: ${this.describe(probe)} You name it and explain why you need it. Typical pay: about ${bagText(this.reward(id, c.pts))}.`,
          (res) => ({ card: { kind: 'mission', cand: c, title: res && res.mission_title, tier: res && res.mission_reward } }));
      }
    }
    // lend a fighter
    const minAlly = ({ ines: 30, marlow: 40, vex: 25, sable: 30, okoro: 30, tamsin: 45 }[id] ?? 999) - (s.pledge === def.faction ? 15 : 0);
    if (trust >= minAlly && !raid.allySent && Town.power(def.faction) >= 1 && !game.survivors.some(a => a.ally && !a.dead && !a.escort)) {
      add('send_ally', `Send one of your ${FACTIONS[def.faction].name} to follow the operator and fight beside them for the rest of this raid. Only for someone you trust.`, () => {
        raid.allySent = true;
        const P = game.player, at = game.level.nav.randomWalkableNear(P.pos.x, P.pos.z, 2.5);
        game.survivors.push(new Ally(game, id, at.x, at.z, { title: 'ALLY' }));
        World.remember(id, 'I sent one of my people to fight beside the operator.', { gossip: 0.3 });
        return { toast: `${def.name} sent a fighter with you` };
      });
    }
    // bounties
    if (!s.bounty && trust <= -30) {
      add('put_bounty', 'Put a price on the operator\'s head. Bounty hunters will come for them on their next raids. Only if they have truly wronged you.', () => {
        Bounty.place(id); return { toast: `${def.name} put a bounty on you` };
      });
    }
    if (s.bounty && s.bounty.by === id) {
      if (trust > -30) add('lift_bounty', 'Call off the bounty you put on the operator, for free.', () => { Bounty.lift('called'); return { toast: 'The bounty is lifted' }; });
      const price = Bounty.price();
      if ((raid.bag.scrap || 0) >= price) add('sell_bounty_lift', `Offer to call off the bounty if the operator pays ${price} scrap.`, () => ({ card: { kind: 'bounty', price } }));
    }
  },

  situation(game, id, out) {
    const s = World.s, raid = game.raid;
    for (const m of this.active(id)) out.push(`The operator agreed on day ${m.day} to do your job "${m.title}": ${this.describe(m)} Status: ${this.progress(m, raid)}. Deadline: day ${m.day + MISSION_DAYS}.`);
    const done = Object.values(this.all()).filter(m => m.giver === id && m.state !== 'active').slice(-2);
    for (const m of done) out.push(`Earlier job "${m.title}": the operator ${m.state === 'done' ? 'completed it' : 'failed it'}.`);
    if (s.bounty) out.push(s.bounty.by === id ? `You have a bounty out on the operator (${s.bounty.raids} more raids).` : `${NPCS[s.bounty.by].name} has put a bounty on the operator. Everyone knows.`);
    const ally = game.survivors.find(a => a.ally && !a.dead);
    if (ally) out.push(ally.leaderId === id ? 'One of your people is with the operator right now.' : `One of ${NPCS[ally.leaderId].name}'s people is following the operator.`);
    const pw = Town.power(NPCS[id].faction);
    out.push(['Your group is nearly finished: you are almost alone.', 'Your group is holding on, no more.', 'Your group is growing: more people, more buildings.', 'Your group is the strongest it has ever been.'][pw]);
    if (Town.raidersHoldWarehouse()) out.push('The Rust Dogs are gone. Raiders have taken over their warehouse.');
  },
};

// ------------------------------------------------------------------ bounties
export const Bounty = {
  price() { return 6; },
  place(by) {
    World.s.bounty = { by, raids: 3 };
    World.remember(by, 'I put a price on the operator\'s head.', { gossip: 1 });
    World.save();
  },
  lift(why) {
    const s = World.s, b = s.bounty; if (!b) return;
    s.bounty = null;
    if (why === 'paid') World.remember(b.by, 'The operator paid me to call off the bounty.', { trust: 6, gossip: 0.5 });
    else if (why === 'called') World.remember(b.by, 'I called off the bounty on the operator.', { gossip: 0.5 });
    World.save();
  },
  // Hunters start on the far side of town, apart from each other, and sweep toward you from
  // different directions: they know roughly where you are, not exactly, and have to find you.
  HUNTER_MIN_DIST: 45,      // never spawn closer than this to the player (if the map allows)
  HUNTER_GAP: 14,           // hunters' spawn points are at least this far apart
  farSpawns(g, n) {
    const P = g.player, camps = Object.values(g.level.sites).map(st => st.pos);
    const pts = g.level.spawnPoints.filter(p => camps.every(([x, z]) => Math.hypot(p.x - x, p.z - z) > 14))
      .map(p => ({ p, d: Math.hypot(p.x - P.pos.x, p.z - P.pos.z) })).sort((a, b) => b.d - a.d);
    if (!pts.length) return [];
    // the far side: the farthest 40% of spawn points, and none closer than HUNTER_MIN_DIST unless that's all there is
    const far = pts.filter(q => q.d >= this.HUNTER_MIN_DIST);
    const pool = (far.length >= n ? far : pts).slice(0, Math.max(n, Math.ceil(pts.length * 0.4)));
    const out = [pick(pool.slice(0, Math.min(3, pool.length))).p];
    while (out.length < n) {
      // the next one: as far as possible from the ones already picked
      let best = null, bd = -1;
      for (const { p } of pool) { if (out.includes(p)) continue; const m = Math.min(...out.map(o => Math.hypot(o.x - p.x, o.z - p.z))); if (m > bd) { bd = m; best = p; } }
      if (!best) break;
      out.push(best);
      if (bd < this.HUNTER_GAP && pool !== pts) break;
    }
    while (out.length < n) out.push(out[out.length - 1]);
    return out;
  },
  // each hunter searches its own slice of the area around you; the net tightens as time goes on
  search(raid, e) {
    const P = raid.g.player, nav = raid.g.level.nav;
    e.searchR = Math.max(8, (e.searchR || 26) - 4);
    const a = e.searchAngle + rand(-0.5, 0.5), r = e.searchR * rand(0.75, 1.1);
    const t = nav.randomWalkableNear(P.pos.x + Math.sin(a) * r, P.pos.z + Math.cos(a) * r, 4);
    e.investPos.set(t.x, 0, t.z); e.investT = 14; e.sus = Math.max(e.sus, 0.3); e.path = null; e.repathT = 0;
    e.searchT = rand(12, 17);
  },
  update(raid, dt) {
    for (const e of raid.hunters || []) {
      if (e.dead || !e.hunterSearch) continue;
      if (e.hunterDog && e.state === 'combat') { e.hunterDog = false; const g = raid.g, d = g.level.nav.randomWalkableNear(e.pos.x, e.pos.z, 2); g.enemies.push(new Dog(g, d.x, d.z, raid.diff)); }
      if (e.state === 'combat' || e.alertT > 0) continue;
      e.searchT -= dt;
      if (e.searchT <= 0) this.search(raid, e);
    }
    if (raid.bountyT === null || raid.bountyT === undefined) return;
    raid.bountyT -= dt;
    if (raid.bountyT > 0) return;
    raid.bountyT = null;
    const g = raid.g, s = World.s, P = g.player, b = s.bounty || (g.mut('hunted') ? { by: Object.keys(NPCS).find(id => s.npcs[id].alive) || 'vex' } : null);
    if (!b || P.dead) return;
    const n = s.day >= 6 ? 3 : 2, at = this.farSpawns(g, n);
    if (!at.length) return;
    // the directions they come from: spread round the player, starting from the side they spawned on
    const base = Math.atan2(at[0].x - P.pos.x, at[0].z - P.pos.z);
    for (let i = 0; i < n; i++) {
      const q = g.level.nav.randomWalkableNear(at[i].x, at[i].z, 2);
      const e = Foes.spawn(g, q.x, q.z, raid.diff, s.day >= 6 && i === 0 ? 2 : 1, null);
      // they have to spot you like anyone else, but they're actively looking and move quickly
      e.bounty = true; e.patrol = true; e.state = 'hunt'; e.alertT = 0; e.hunterSearch = true; e.investSpeed = 1.45;
      e.searchAngle = base + (i - (n - 1) / 2) * (TAU / Math.max(3, n + 1));
      e.searchR = 30; this.search(raid, e); e.searchT = 0.5 + i * rand(3, 6);
      nameTag(e, 'BOUNTY HUNTER', `${NPCS[b.by].name.toUpperCase()}'S CONTRACT`, '#ffb347');
      raid.hunters.push(e);
      // hunters working for the Dogs (and the better-paid ones later on) bring a dog, let loose once they've found you
      if (i === 0 && (b.by === 'vex' || s.day >= 5)) e.hunterDog = true;
    }
    g.hud.banner('BOUNTY HUNTERS', `${NPCS[b.by].name} put a price on your head. They're in town and searching for you.`, 4);
    Sound.horn();
  },
  onHunterKilled(raid, e) {
    const g = raid.g;
    // hunters carry good gear
    const loot = {}; for (let i = 0; i < 2; i++) bagAdd(loot, rollLoot('clinic', 1));
    raid.crates.push(new LootCrate(g, e.pos.x - 0.4, e.pos.z, loot, { kind: 'bag', label: 'HUNTER\'S PACK', yaw: rand(0, TAU) }));
    if (raid.hunters.length && raid.hunters.every(h => h.dead)) {
      const b = World.s.bounty;
      if (b) {
        World.remember(b.by, 'The operator killed every hunter I sent. Nobody will take that contract now.', { gossip: 0.8 });
        World.s.bounty = null; World.save();
        g.hud.banner('BOUNTY BROKEN', 'No one else will take the contract.', 3.5);
      }
    }
  },
  // between raids: contracts run out, and someone who hates you may take one out
  tick(news) {
    const s = World.s;
    if (s.bounty) {
      if (!World.npc(s.bounty.by).alive) { s.bounty = null; news.push('With no one left to pay it, the bounty on you is void.'); }
      else if (--s.bounty.raids <= 0) { news.push(`${NPCS[s.bounty.by].name}'s bounty on you has lapsed. Nobody collected.`); s.bounty = null; }
    }
    if (!s.bounty) {
      const hater = Object.keys(NPCS).filter(id => s.npcs[id].alive && s.npcs[id].trust <= -60).sort((a, b) => s.npcs[a].trust - s.npcs[b].trust)[0];
      if (hater) { this.place(hater); news.push(`${NPCS[hater].name} has put a price on your head. Hunters will be looking for you.`); }
    }
  },
};

// ------------------------------------------------------------------ faction power
// 0..3 per faction. It changes what the map generator and the raid put in town.
export const Town = {
  st() { const s = World.s; if (!s.power) s.power = { traders: 1, settlers: 1, dogs: 1, raiders: 1 }; if (!s.powerPts) s.powerPts = {}; return s.power; },
  power(f) { return this.st()[f] ?? 1; },
  leader(f) { return Object.keys(NPCS).find(id => NPCS[id].faction === f); },
  raidersHoldWarehouse() { const s = World.s; return this.power('dogs') === 0 && !s.npcs.vex.alive; },
  // partial credit that adds up to a level
  credit(f, pts) {
    this.st(); const P = World.s.powerPts;
    P[f] = (P[f] || 0) + pts;
  },
  tick(news, raid) {
    const pw = this.st(), P = World.s.powerPts, s = World.s;
    const NAMES = { traders: 'Marlow\'s traders', settlers: 'The settlers', dogs: 'The Rust Dogs', dockers: 'The Dockers', stillmen: 'The Stillmen' };
    const UP = {
      traders: ['', '', 'Marlow has hired a guard and is stocking better goods.', 'The trading post is thriving: two guards on the door now.'],
      settlers: ['', '', 'The settlers have moved into another house near the clinic.', 'The settlement has spread to a third building. Ines has people to spare.'],
      dogs: ['', '', 'The Rust Dogs are recruiting: another guard at the warehouse.', 'The Rust Dogs are at full strength. Four guns on the door.'],
      dockers: ['', '', 'Sable has taken on more hands at the harbour.', 'The Dockers are at full strength: the quay is theirs.'],
      stillmen: ['', '', 'Okoro has another still lit and more fitters on the floor.', 'The refinery is running flat out. The Stillmen have people to spare.'],
    };
    for (const f of ['traders', 'settlers', 'dogs', 'dockers', 'stillmen']) {
      if (pw[f] === undefined) pw[f] = 1;
      const lead = this.leader(f);
      if (!s.npcs[lead].alive) { if (pw[f] !== 0) { pw[f] = 0; news.push(`${NAMES[f]} have scattered without ${NPCS[lead].name}.`); } P[f] = 0; continue; }
      while ((P[f] || 0) >= 2 && pw[f] < 3) { P[f] -= 2; pw[f]++; news.push(UP[f][pw[f]]); }
      while ((P[f] || 0) <= -2 && pw[f] > 1) { P[f] += 2; pw[f]--; news.push(`${NAMES[f]} are weaker after what happened. Fewer of them hold their ground.`); }
    }
    // raiders fill whatever space is left
    const kills = raid ? raid.kills : 0;
    P.raiders = (P.raiders || 0) + (kills >= 5 ? -1 : kills <= 1 ? 0.5 : 0);
    if (P.raiders <= -2 && pw.raiders > 0) { P.raiders = 0; pw.raiders--; news.push('The raiders are thinning out. You\'ve made the streets cost them.'); }
    if (P.raiders >= 2 && pw.raiders < 3) { P.raiders = 0; pw.raiders++; news.push('More raiders have drifted into town. Nobody has been pushing them back.'); }
    if (this.raidersHoldWarehouse() && !s.warehouseNews) { s.warehouseNews = true; news.push('With the Rust Dogs gone, raiders have moved into the warehouse.'); }
  },

  // extra people in town for this raid, by faction power
  populate(raid) {
    const g = raid.g, L = g.level, nav = L.nav;
    const onNav = (x, z) => nav.walkableAt(x, z) ? new V3(x, 0, z) : nav.randomWalkableNear(x, z, 1.5);
    const guard = (leader, p, yaw, title) => {
      const q = onNav(p[0], p[1]);
      const sv = new Survivor(g, leader, q.x, q.z, { guard: true, difficulty: raid.diff, yaw });
      if (title) { sv.guardTitle = title; sv.tagState = ''; sv.drawTag(); }
      g.survivors.push(sv);
    };
    // Rust Dogs: 2 guards at power 1 (already placed), +1 per level; a lone guard at 0
    const vex = L.sites.vex, dogs = this.power('dogs');
    if (vex && World.npc('vex').alive && vex.posts) for (const p of vex.posts.slice(2, 1 + dogs)) guard('vex', p, vex.yaw);
    // Marlow hires guards at power 2 and 3
    const mar = L.sites.marlow, tr = this.power('traders');
    if (mar && World.npc('marlow').alive && mar.posts) for (const p of mar.posts.slice(0, Math.max(0, tr - 1))) guard('marlow', p, mar.yaw, 'HIRED GUARD');
    // settler outposts from the map plan
    for (const op of L.plan.outposts || []) {
      if (!World.npc(op.leader).alive) continue;
      guard(op.leader, op.pos, op.yaw, 'SETTLER');
      raid.crates.push(new LootCrate(g, op.crate[0], op.crate[1], { food: 1, medkit: 1 }, { owner: op.leader, label: 'SETTLERS\' SUPPLIES' }));
    }
    // the Dockers keep two on the harbour office door
    const sab = L.sites.sable;
    if (sab && World.npc('sable').alive && sab.posts) for (const p of sab.posts.slice(0, 1 + this.power('dockers'))) guard('sable', p, sab.yaw, 'DOCKER');
    // the Stillmen keep fitters with rifles on the control room
    const oko = L.sites.okoro;
    if (oko && World.npc('okoro').alive && oko.posts) for (const p of oko.posts.slice(0, 1 + this.power('stillmen'))) guard('okoro', p, oko.yaw, 'STILLMAN');
    // raiders squatting in the Dogs' warehouse
    if (vex && this.raidersHoldWarehouse()) {
      for (const p of (vex.posts || []).slice(0, 3)) { const q = onNav(p[0], p[1]); const e = new Enemy(g, q.x, q.z, raid.diff, World.s.day >= 4 ? 1 : 0); e.patrol = true; g.enemies.push(e); }
      raid.crates.push(new LootCrate(g, vex.crate[0], vex.crate[1], { scrap: 4, radio: 1, antibiotics: 1 }, { label: 'THE DOGS\' OLD STASH' }));
    }
  },
  raiderBonus() { return this.power('raiders') - 1; },
};

// ------------------------------------------------------------------ small helpers
// floating name over an enemy (lieutenants, bounty hunters)
export function nameTag(e, title, sub, col) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 28px Rajdhani, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.75)';
  g.strokeText(title, 128, 22); g.fillStyle = col; g.fillText(title, 128, 22);
  g.font = '600 18px Rajdhani, Arial, sans-serif';
  g.strokeText(sub, 128, 50); g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillText(sub, 128, 50);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(1.8, 0.45, 1); sp.position.y = 2.35;
  e.mesh.add(sp); e.nameTag = sp;
}

// a glowing ring on the ground where something has to be done
export class ObjectiveMarker {
  constructor(game, pos, kind, m) {
    this.g = game; this.pos = pos.clone(); this.kind = kind; this.m = m;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffc23a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 28), mat);
    ring.rotation.x = -Math.PI / 2; ring.position.set(pos.x, 0.05, pos.z);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5, 6), new THREE.MeshBasicMaterial({ color: 0xffc23a, transparent: true, opacity: 0.35, depthWrite: false }));
    beam.position.set(pos.x, 2.5, pos.z);
    game.scene.add(ring); game.scene.add(beam);
    this.meshes = [ring, beam];
  }
  dispose() { for (const m of this.meshes) { this.g.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } }
}

// ------------------------------------------------------------------ allies
// One of a survivor's people, following the operator and shooting at whoever shoots at them.
export class Ally extends Survivor {
  constructor(game, leader, x, z, opts = {}) {
    super(game, leader, x, z, { guard: true, difficulty: game.raid.diff, yaw: opts.yaw });
    this.ally = true; this.escort = opts.escort || null;
    this.guardTitle = opts.title || 'ALLY';
    this.hp = this.escort ? 140 : 170; this.maxHp = this.hp;
    this.target = null; this.scanT = 0; this.shootT = rand(0.3, 0.8); this.burst = 0;
    this.tagState = ''; this.drawTag();
  }
  status() { return this.hostile || this.g.raid.hostile[this.faction] ? 'hostile' : 'friendly'; }

  // damage from raiders (the player's bullets go through takeDamage and count as betrayal)
  hurt(amount, from) {
    if (this.dead) return;
    const dir = new V3(this.pos.x - from.x, 0, this.pos.z - from.z).normalize();
    const killed = Enemy.prototype.takeDamage.call(this, amount, false, dir, 'enemy');
    if (killed) {
      this.g.hud.feed(`<span class="foe">HOSTILE</span> <span class="wpn">killed</span> <span class="you">${this.guardTitle}</span>`);
      Missions.onAllyDied(this.g.raid, this);
    }
  }

  update(dt) {
    if (this.dead) { this.tag.visible = false; this.updateDeath(dt); return; }
    if (this.hostile || this.g.raid.hostile[this.faction]) { this.hostile = true; this.patrol = false; Enemy.prototype.update.call(this, dt); this.updateTag(); return; }
    const g = this.g, P = g.player;
    this.flinch -= dt;
    // pick a target: nearest hostile in sight
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 0.35;
      const eye = new V3(this.pos.x, 1.55, this.pos.z);
      let best = null, bd = 50;
      for (const e of g.actors()) {
        if (e.dead || e === this || (e instanceof Survivor && !e.hostile)) continue;
        const d = e.pos.distanceTo(this.pos);
        if (e.neutral) continue;
        if (d < bd && g.sightClear(eye, new V3(e.pos.x, e.pos.y + 1.3, e.pos.z))) { bd = d; best = e; }
      }
      this.target = best; this.targetD = bd;
    }
    const t = this.target && !this.target.dead ? this.target : null;
    let mvx = 0, mvz = 0, speed = 0, face = null;
    const dP = Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
    // stay close to the operator
    const want = t ? 11 : 4.5;
    if (dP > want && !P.dead) {
      this.repathT -= dt;
      if (this.repathT <= 0 || !this.path) { this.repathT = 0.8; this.setPath(P.pos); }
      const r = this.followPath();
      if (r) { mvx = r.x; mvz = r.z; speed = dP > 12 ? this.runSpeed * 1.15 : this.speed * 1.2; }
    } else this.path = null;
    if (t) {
      face = Math.atan2(-(t.pos.x - this.pos.x), -(t.pos.z - this.pos.z));
      this.shootT -= dt;
      if (this.shootT <= 0 && Math.abs(angleDiff(this.yaw, face)) < 0.35) {
        this.shootT = this.burst > 0 ? 0.12 : rand(0.7, 1.3);
        this.burst = this.burst > 0 ? this.burst - 1 : randi(2, 4);
        this.fireAt(t);
      }
    }
    if (this.flinch > 0) speed *= 0.3;
    this.vel.x = damp(this.vel.x, mvx * speed, 8, dt); this.vel.z = damp(this.vel.z, mvz * speed, 8, dt);
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    {
      const sx = this.pos.x - P.pos.x, sz = this.pos.z - P.pos.z, d2 = sx * sx + sz * sz;
      if (d2 < 0.64 && d2 > 1e-6) { const q = Math.sqrt(d2); this.pos.x += sx / q * (0.8 - q); this.pos.z += sz / q * (0.8 - q); }
    }
    g.resolveCircle(this.pos, 0.3);
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (face === null && hs > 0.3) face = Math.atan2(-this.vel.x, -this.vel.z);
    if (face !== null) this.yaw = dampAngle(this.yaw, face, 8, dt);
    this.crouch = damp(this.crouch, 0, 8, dt);
    this.canSee = false;
    this.animate(dt, hs);
    this.updateTag();
  }

  fireAt(t) {
    const g = this.g, P = g.player;
    const mz = Enemy._m; this.muzzle.getWorldPosition(mz);
    const d = this.targetD || 20;
    const hit = !t.shieldMesh || t.shieldDownT > 0 ? rnd() < clamp(0.62 - d / 90, 0.15, 0.6) * (this.escort ? 0.7 : 1) * (this.aimBonus || 1) : rnd() < 0.12;
    const to = new V3(t.pos.x + (hit ? 0 : rand(-1, 1)), 1.2 + (hit ? 0 : rand(-0.4, 0.8)), t.pos.z + (hit ? 0 : rand(-1, 1)));
    if (rnd() < 0.5) g.effects.tracer(mz, to, 260, 2.5);
    g.effects.muzzleFlash(mz, rand(0.5, 0.7));
    const s = Sound.spatial(P.pos, P.yaw, this.pos, 130);
    Sound.gun('rifle', 0.2 + s.vol * 0.5, s.pan, s.dist > 25);
    this.recoil = 0.06;
    if (!hit) return;
    const dir = new V3(t.pos.x - this.pos.x, 0, t.pos.z - this.pos.z).normalize();
    const killed = Enemy.prototype.takeDamage.call(t, 16, false, dir, 'ally');
    if (t instanceof Survivor) return;
    // the raider turns on whoever shot them, but still knows roughly where the operator is
    if (killed) {
      this.kills = (this.kills || 0) + 1;
      g.hud.feed(`<span class="you">${this.companion ? 'JUNO' : this.guardTitle}</span> <span class="wpn">killed</span> <span class="foe">${esc(t.label ? t.label() : 'HOSTILE')}</span>`);
      g.raid.onRaiderKilled(t, true);
    }
  }
}

// an ally a raider might shoot instead of the operator: closer than the operator and in view
export function allyTargetFor(g, enemy, playerDist) {
  if (g.mode !== 'raid') return null;
  for (const a of g.survivors) {
    if (!a.ally || a.dead || a.hostile) continue;
    const d = a.pos.distanceTo(enemy.pos);
    if (d < playerDist + 4 && d < 45) return a;
  }
  return null;
}
