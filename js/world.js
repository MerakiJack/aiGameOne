'use strict';
// Persistent world for Extraction mode: items, survivors, jobs, trades, memories and gossip.
// Everything here is game rules. The AI never edits this state directly: it only picks
// from the actions that permittedActions() says are legal right now.

const ITEMS = {
  scrap:       { name: 'Scrap',        value: 1 },
  food:        { name: 'Canned Food',  value: 1 },
  fuel:        { name: 'Fuel Can',     value: 2 },
  medkit:      { name: 'Medkit',       value: 3 },
  radio:       { name: 'Radio Parts',  value: 3 },
  antibiotics: { name: 'Antibiotics',  value: 4 },
  watch:       { name: 'Gold Watch',   value: 5 },
  package:     { name: 'Sealed Package', value: 0, quest: true },   // mission item
};
const BAG_SIZE = 14;
const itemName = (k, n = 1) => (n > 1 ? `${n}× ` : '') + ITEMS[k].name;
const bagText = (bag) => Object.entries(bag).filter(([, n]) => n > 0).map(([k, n]) => itemName(k, n)).join(', ') || 'nothing';
const bagCount = (bag) => Object.values(bag).reduce((a, b) => a + b, 0);
const bagValue = (bag) => Object.entries(bag).reduce((a, [k, n]) => a + ITEMS[k].value * n, 0);
function bagAdd(bag, k, n = 1) { bag[k] = (bag[k] || 0) + n; }
function bagTake(bag, k, n = 1) { if ((bag[k] || 0) < n) return false; bag[k] -= n; if (!bag[k]) delete bag[k]; return true; }

const FACTIONS = {
  traders: { name: 'Traders' },
  settlers: { name: 'Settlers' },
  dogs: { name: 'Rust Dogs' },
  dockers: { name: 'Dockers' },
};

// Static survivor data. Personalities live server-side (api/_personas.js) so the AI prompt
// can't be edited from the browser; this is only what the game itself needs.
const NPCS = {
  marlow: {
    name: 'Marlow', title: 'Trader', faction: 'traders', civilian: true,
    color: 0x6b5a3a, cap: 0x3b4c5e,
    crateLoot: { scrap: 4, fuel: 1, watch: 1 },
  },
  ines: {
    name: 'Ines', title: 'Medic', faction: 'settlers', civilian: true,
    color: 0x5b6e7c, cap: 0xb8b0a0,
    crateLoot: { medkit: 2, antibiotics: 1, food: 1 },
  },
  vex: {
    name: 'Vex', title: 'Rust Dogs boss', faction: 'dogs', civilian: false, boss: true,
    color: 0x5a3328, cap: 0x8c1d14,
    crateLoot: { scrap: 5, radio: 1, watch: 1 },
  },
  // lives in the harbour district, not in town
  sable: {
    name: 'Sable', title: 'Harbour master', faction: 'dockers', civilian: false, harbour: true,
    color: 0x2f4a5c, cap: 0xd0a030,
    crateLoot: { fuel: 2, radio: 1, scrap: 3 },
  },
};
// who talks to whom, and how reliably word travels between them
const SOCIAL = [
  ['marlow', 'ines', 0.85],
  ['marlow', 'vex', 0.5],
  ['ines', 'vex', 0.25],
  ['sable', 'marlow', 0.6],
  ['sable', 'vex', 0.35],
];

const JOBS = {
  marlow_fuel: { giver: 'marlow', title: 'Generator fuel', desc: 'Bring Marlow 2 fuel cans for his generator.', need: { fuel: 2 }, reward: { scrap: 4, medkit: 1 }, trust: 20, minTrust: -10 },
  marlow_radio: { giver: 'marlow', title: 'Radio parts', desc: 'Bring Marlow radio parts so he can listen to the convoy channel.', need: { radio: 1 }, reward: { antibiotics: 1, scrap: 2 }, trust: 15, minTrust: 10 },
  ines_meds: { giver: 'ines', title: 'Medicine for the sick', desc: 'Bring Ines antibiotics for a feverish child at the settlement.', need: { antibiotics: 1 }, reward: { medkit: 2 }, trust: 25, minTrust: -20 },
  ines_food: { giver: 'ines', title: 'Food run', desc: 'Bring Ines 2 cans of food for the settlement.', need: { food: 2 }, reward: { medkit: 1 }, trust: 10, minTrust: -10 },
  vex_raiders: { giver: 'vex', title: 'Thin the raiders', desc: 'Kill 4 raiders in a single raid for the Rust Dogs, then come back to Vex.', kills: 4, reward: { scrap: 5 }, trust: 25, minTrust: -30 },
};
const JOB_DAYS = 3; // raids before an accepted job counts as abandoned

// Fixed price list. The AI may *offer* one of these; the player accepts or not.
const TRADES = {
  marlow_medkit: { npc: 'marlow', give: { scrap: 3 }, get: { medkit: 1 }, minTrust: -10 },
  marlow_watch: { npc: 'marlow', give: { watch: 1 }, get: { scrap: 6 }, minTrust: -20 },
  marlow_fuel: { npc: 'marlow', give: { scrap: 3 }, get: { fuel: 1 }, minTrust: 0 },
  ines_food: { npc: 'ines', give: { food: 2 }, get: { medkit: 1 }, minTrust: -10 },
  ines_radio: { npc: 'ines', give: { radio: 1 }, get: { antibiotics: 1 }, minTrust: 10 },
  vex_meds: { npc: 'vex', give: { scrap: 5 }, get: { antibiotics: 1 }, minTrust: -40 },
  vex_watch: { npc: 'vex', give: { watch: 1 }, get: { scrap: 5, food: 1 }, minTrust: -40 },
  sable_fuel: { npc: 'sable', give: { scrap: 4 }, get: { fuel: 2 }, minTrust: -10 },
  sable_radio: { npc: 'sable', give: { watch: 1 }, get: { radio: 2 }, minTrust: 0 },
  sable_meds: { npc: 'sable', give: { fuel: 2 }, get: { medkit: 1 }, minTrust: -20 },
};
const GIFTS = { marlow: 'scrap', ines: 'medkit', vex: 'scrap', sable: 'fuel' };

const CACHE_LOOT = { medkit: 2, antibiotics: 1, watch: 1, scrap: 4, radio: 1 };

// ------------------------------------------------------------------ persistent state
const World = {
  KEY: 'iv_world_v1',
  s: null,

  fresh() {
    const npcs = {};
    for (const id in NPCS) {
      npcs[id] = { trust: id === 'vex' ? -25 : 0, alive: true, met: false, memories: [], notes: [], heard: {}, giftDay: -1 };
    }
    return {
      v: 1, day: 1, raids: 0, extracted: 0, deaths: 0,
      stash: { medkit: 1, scrap: 2 },
      npcs, jobs: {},
      cacheRevealed: false, cacheLooted: false,
      lostGear: null,
      news: ['You arrive in Al-Qasr with an empty pack. Three groups still live here: Marlow\'s traders, Ines\'s settlers, and the Rust Dogs in the old warehouse.'],
      evId: 0,
    };
  },
  load() {
    try {
      const s = JSON.parse(localStorage.getItem(this.KEY) || 'null');
      if (s && s.v === 1) {
        // older saves: add survivors that didn't exist yet
        const f = this.fresh();
        for (const id in NPCS) if (!s.npcs[id]) s.npcs[id] = f.npcs[id];
        this.s = s; return;
      }
    } catch (e) { /* ignore */ }
    this.s = this.fresh();
  },
  save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.s)); } catch (e) { /* ignore */ } },
  reset() { this.s = this.fresh(); this.save(); },

  npc(id) { return this.s.npcs[id]; },
  trust(id) { return this.s.npcs[id].trust; },
  shiftTrust(id, d) { const n = this.npc(id); n.trust = clamp(Math.round(n.trust + d), -100, 100); },

  // A thing happened. `who` remembers it first-hand; if gossip, it spreads after the raid.
  remember(who, text, opts = {}) {
    const n = this.npc(who);
    const ev = { id: ++this.s.evId, day: this.s.day, text, gossip: opts.gossip || 0, trust: opts.trust || 0, src: who, about: opts.about || 'you' };
    n.memories.push({ day: this.s.day, text, firsthand: true, ev: ev.id, gossip: ev.gossip, trust: ev.trust, orig: text, by: who });
    n.heard[ev.id] = true;
    if (n.memories.length > 30) n.memories.splice(0, n.memories.length - 30);
    if (opts.trust) this.shiftTrust(who, opts.trust);
  },

  // ---- raid bookkeeping ----
  activeJobs(giver) { return Object.entries(this.s.jobs).filter(([id, j]) => j.state === 'active' && (!giver || JOBS[id].giver === giver)).map(([id]) => id); },

  // Called between raids: word spreads, deadlines expire, lost gear gets claimed.
  tick(report) {
    const s = this.s, news = [];
    s.day++;
    // gossip
    for (const [a, b, p] of SOCIAL) {
      for (const [from, to] of [[a, b], [b, a]]) {
        const F = s.npcs[from], T = s.npcs[to];
        if (!F.alive || !T.alive) continue;
        for (const m of F.memories) {
          if (!m.gossip || T.heard[m.ev] || Math.random() > p * m.gossip) continue;
          T.heard[m.ev] = true;
          const by = m.by || from, orig = m.orig || m.text;
          const text = by === from ? `${NPCS[from].name} told me: "${orig}"` : `${NPCS[from].name} told me that ${NPCS[by].name} said: "${orig}"`;
          T.memories.push({ day: s.day, text, firsthand: false, ev: m.ev, gossip: m.gossip * 0.5, trust: m.trust * 0.5, orig, by });
          if (T.memories.length > 30) T.memories.splice(0, T.memories.length - 30);
          if (m.trust) this.shiftTrust(to, m.trust * 0.5);
          if (Math.abs(m.trust) >= 10) news.push(`Word travels: ${NPCS[to].name} heard what ${NPCS[by].name} said: "${orig}"`);
        }
      }
    }
    // deadlines
    for (const [id, j] of Object.entries(s.jobs)) {
      if (j.state === 'active' && s.day - j.day > JOB_DAYS) {
        j.state = 'failed';
        const J = JOBS[id];
        this.remember(J.giver, `The operator took the "${J.title}" job and never came back with it.`, { trust: -15, gossip: 0.8 });
        news.push(`${NPCS[J.giver].name} gave up waiting on "${J.title}". That broken promise will get around.`);
      }
    }
    // lost gear: someone else may pick it up
    const lg = s.lostGear;
    if (lg && !lg.takenBy && lg.day < s.day && bagCount(lg.items)) {
      const vexAlive = s.npcs.vex.alive;
      if (vexAlive && Math.random() < 0.75) {
        lg.takenBy = 'vex';
        this.remember('vex', `My crew found a dead operator's pack and brought it in: ${bagText(lg.items)}. It's ours now unless they make it worth my while.`, { gossip: 0.6 });
        news.push('Your pack is gone from where you fell. Scavengers say the Rust Dogs hauled a bag into the warehouse.');
      } else if (Math.random() < 0.5) {
        news.push('Your pack is gone from where you fell. Raiders must have picked it clean.');
        s.lostGear = null;
      } else news.push('Your pack might still be where you fell. It\'s marked on your map.');
    }
    // missions, bounties and who holds the town
    Missions.tick(news); Bounty.tick(news); Town.tick(news, this.lastRaid);
    // generator
    if (typeof Upg !== 'undefined' && Upg.lvl('S5')) { bagAdd(s.stash, 'scrap'); news.push('The generator hummed all night: +1 Scrap.'); }
    if (report) news.unshift(report);
    s.news = news.length ? news : ['A quiet night. Nobody has much to say about you.'];
    this.save();
  },
};

// ------------------------------------------------------------------ actions the AI may choose
// Each returns {id, desc} for the model plus an apply() that the game runs.
// Some actions need the player's consent (offers); those return a card instead.
function permittedActions(game, id) {
  const W = World, s = W.s, n = W.npc(id), def = NPCS[id], raid = game.raid, bag = raid.bag;
  const trust = n.trust, out = [];
  const add = (aid, desc, run) => out.push({ id: aid, desc, run });
  const hostileFaction = raid.hostile[def.faction];
  add('none', 'Just talk. No game effect.', () => null);
  add('end_conversation', 'End the conversation and send the player away.', () => ({ end: true }));
  if (hostileFaction) return out;
  Missions.actions(game, id, add);
  add('turn_hostile', `Attack the player. You and your ${FACTIONS[def.faction].name} will open fire this raid. Only for real threats or betrayal.`, () => ({ hostile: true }));

  // jobs
  for (const [jid, J] of Object.entries(JOBS)) {
    if (J.giver !== id) continue;
    const st = s.jobs[jid];
    if (!st && trust >= J.minTrust) {
      add(`offer_job:${jid}`, `Offer the job "${J.title}": ${J.desc} Reward: ${bagText(J.reward)}.`, () => ({ card: { kind: 'job', job: jid } }));
    }
  }
  // trades
  for (const [tid, T] of Object.entries(TRADES)) {
    if (T.npc !== id || trust < T.minTrust) continue;
    const afford = Object.entries(T.give).every(([k, q]) => (bag[k] || 0) >= q);
    if (afford) add(`offer_trade:${tid}`, `Offer a trade: the player gives ${bagText(T.give)}, you give ${bagText(T.get)}.`, () => ({ card: { kind: 'trade', trade: tid } }));
  }
  // secrets & favours
  if (id === 'marlow' && !s.cacheRevealed && trust >= 40) {
    add('reveal_cache', 'Tell the player where your hidden supply cache is (the game marks it on their map; it is tucked behind cover somewhere in town). Only for someone you really trust.', () => {
      s.cacheRevealed = true; W.remember('marlow', 'I told the operator where my hidden cache is.', { gossip: 0 });
      game.raid.spawnCache(); return { toast: 'Hidden cache marked on your map' };
    });
  }
  const intel = game.raid.intelCandidates();
  if (intel.length && trust >= -10 && !raid.intelGiven[id]) {
    add('share_intel', 'Tell the player about a well-stocked supply crate you know of; the game will mark it on their map.', () => {
      raid.intelGiven[id] = true; game.raid.markIntel(intel[0]); return { toast: 'Supply crate marked on your map' };
    });
  }
  if (trust >= 50 && n.giftDay !== s.day && GIFTS[id]) {
    add('give_gift', `Give the player a small gift of 1 ${ITEMS[GIFTS[id]].name}, out of goodwill.`, () => {
      n.giftDay = s.day; game.raid.giveItems({ [GIFTS[id]]: 1 }); return { toast: `${def.name} gave you 1 ${ITEMS[GIFTS[id]].name}` };
    });
  }
  if (id === 'ines' && trust >= -10 && game.player.health < 70 && !raid.healed[id]) {
    add('heal_player', 'Patch up the operator\'s wounds for free, restoring their health.', () => {
      raid.healed[id] = true; game.player.health = game.player.maxHealth; return { toast: 'Ines patched you up' };
    });
  }
  // the Rust Dogs' checkpoint
  if (id === 'vex') {
    if (!raid.parley) {
      add('let_pass', 'Let the player move through Rust Dogs ground unharmed this raid.', () => { raid.parley = true; return { toast: 'The Rust Dogs stand down' }; });
      const tolls = [];
      if ((bag.scrap || 0) >= 2) tolls.push(['scrap', Math.min(4, bag.scrap)]);
      const best = Object.keys(bag).filter(k => k !== 'scrap' && bag[k] > 0 && !ITEMS[k].quest).sort((a, b) => ITEMS[b].value - ITEMS[a].value)[0];
      if (best) tolls.push([best, 1]);
      for (const [k, q] of tolls) add(`demand_toll:${k}`, `Demand a toll of ${itemName(k, q)} for safe passage. The player can pay or refuse.`, () => ({ card: { kind: 'toll', item: k, qty: q } }));
    }
    const lg = s.lostGear;
    if (lg && lg.takenBy === 'vex') {
      const price = Math.max(2, Math.ceil(bagValue(lg.items) / 3));
      add('return_lost_gear', `Hand back the operator's lost pack (${bagText(lg.items)}) for free.`, () => {
        game.raid.giveItems(lg.items); s.lostGear = null; W.remember('vex', 'I gave the operator their pack back.', { gossip: 0.5, trust: 0 });
        return { toast: 'You got your pack back' };
      });
      if ((bag.scrap || 0) >= price) add('sell_lost_gear', `Sell the operator's lost pack (${bagText(lg.items)}) back to them for ${price} scrap.`, () => ({ card: { kind: 'buyback', price } }));
    }
  }
  return out;
}

// Facts the game tells the model about this moment. Only true things go here.
function situationFor(game, id) {
  const s = World.s, raid = game.raid, def = NPCS[id], n = World.npc(id), out = [];
  out.push(`Day ${s.day}. The operator has done ${s.raids} raids into town.`);
  out.push(`The operator is carrying: ${bagText(raid.bag)}.`);
  out.push('The town shifts between visits: storms bury streets, and people move into whatever buildings are standing. Your own place this time: '
    + (id === 'sable' ? 'the old harbour office, with a HARBOUR OFFICE sign over the door, among the cranes and container stacks. The broken radio tower stands in your yard.' : id === 'vex' ? 'the warehouse on the far side of town, with the Rust Dogs emblem painted on every wall.' : id === 'marlow' ? 'a shop with your TRADING POST sign over the door.' : 'a building with your CLINIC sign over the door.'));
  const P = game.player;
  out.push(P.health < 40 ? 'The operator looks badly hurt.' : P.health < 80 ? 'The operator is bloodied.' : 'The operator looks healthy.');
  for (const jid of World.activeJobs(id)) {
    const J = JOBS[jid];
    if (J.need) out.push(`The operator agreed on day ${s.jobs[jid].day} to do your job "${J.title}" (${J.desc}) and hasn't delivered yet. Deadline: day ${s.jobs[jid].day + JOB_DAYS}.`);
    else out.push(`The operator is working your job "${J.title}": ${raid.jobKills} of ${J.kills} raider kills this raid.`);
  }
  for (const [jid, j] of Object.entries(s.jobs)) if (JOBS[jid].giver === id && j.state === 'done') out.push(`The operator completed your job "${JOBS[jid].title}".`);
  if (raid.hostile[def.faction]) out.push(`Your people are fighting the operator right now.`);
  if (id === 'vex') {
    out.push(raid.parley ? 'You already agreed to let the operator pass this raid.' : 'The operator has walked onto Rust Dogs ground without permission.');
    const lg = s.lostGear;
    if (lg && lg.takenBy === 'vex') out.push(`You hold the operator's lost pack from day ${lg.day}: ${bagText(lg.items)}.`);
  }
  if (id === 'marlow' && s.cacheRevealed) out.push('You already told the operator about your hidden cache.');
  if (raid.stoleSeen[id]) out.push('You saw the operator rob your supply crate during this raid.');
  Missions.situation(game, id, out);
  out.push('The harbour radio tower: ' + Tower.summary());
  if (raid.night) out.push('It is night. Few people risk the streets after dark.');
  if (!n.met) out.push('You have never met the operator before.');
  return out;
}
