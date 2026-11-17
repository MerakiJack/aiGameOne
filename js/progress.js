import './world.js';   // load order: see main.js
import { Bus, escHtml, seededRng } from './util.js';
import { DIFFICULTY } from './settings.js';
import { Sound } from './audio.js';
import { ITEMS, NPCS, World, bagAdd, bagCount } from './world.js';
// Progression that sits on top of the raids:
//   Perks      XP earns levels, each level a point to spend in a three-branch tree (per world)
//   Meta       lifetime records kept across worlds: achievements, contract progress, your name
//   Contracts  three daily and one weekly challenge, the same for everyone on a given day
// Everything here listens on the Bus; the core game doesn't call into it.

// ------------------------------------------------------------------ perks
export const PERKS = {
  fasthands:  { tree: 'GUNSLINGER', name: 'Fast hands',  desc: 'Reload 15% faster.' },
  steady:     { tree: 'GUNSLINGER', name: 'Steady aim',  desc: '20% less recoil and 20% tighter aim down sights.', req: 'fasthands' },
  deadeye:    { tree: 'GUNSLINGER', name: 'Deadeye',     desc: 'Headshots do 15% more damage.', req: 'steady' },
  thick:      { tree: 'SURVIVOR',   name: 'Thick skin',  desc: '+10 max health.' },
  medic:      { tree: 'SURVIVOR',   name: 'Field medic', desc: 'Medkits work twice as fast, and health starts coming back 25% sooner.', req: 'thick' },
  secondwind: { tree: 'SURVIVOR',   name: 'Second wind', desc: 'Once per raid, a killing blow leaves you standing on 12 health.', req: 'medic' },
  keeneye:    { tree: 'SCAVENGER',  name: 'Keen eye',    desc: 'Unopened crates show on the minimap from 30 m instead of 16 m.' },
  lightfeet:  { tree: 'SCAVENGER',  name: 'Light feet',  desc: 'Raiders are 30% slower to notice you.', req: 'keeneye' },
  haggler:    { tree: 'SCAVENGER',  name: 'Haggler',     desc: 'Every finished job pays 1 extra Scrap, and you carry one more item.', req: 'lightfeet' },
};
export const MAX_LEVEL = 10;

export const Perks = {
  st() { const s = World.s; if (!s.perks) s.perks = {}; if (!s.xp) s.xp = 0; return s; },
  // perks only apply in Extraction (Survival and the daily raid are the same for everyone)
  live() { return typeof game !== 'undefined' && game && game.mode === 'raid' && !World.sandbox; },
  has(id) { return this.live() && !!this.st().perks[id]; },
  owned(id) { return !!this.st().perks[id]; },
  val(k) {
    switch (k) {
      case 'reload': return this.has('fasthands') ? 0.85 : 1;
      case 'recoil': return this.has('steady') ? 0.8 : 1;
      case 'head': return this.has('deadeye') ? 1.15 : 1;
      case 'health': return this.has('thick') ? 10 : 0;
      case 'heal': return this.has('medic') ? 2 : 1;
      case 'regenDelay': return this.has('medic') ? 0.75 : 1;
      case 'crateRange': return this.has('keeneye') ? 30 : 16;
      case 'stealth': return this.has('lightfeet') ? 0.7 : 1;
      case 'bag': return this.has('haggler') ? 1 : 0;
    }
    return 1;
  },
  need(level) { return 100 * (level - 1) + 20 * (level - 1) * (level - 2); },   // total XP to reach a level
  level() { const xp = this.st().xp; let l = 1; while (l < MAX_LEVEL && xp >= this.need(l + 1)) l++; return l; },
  points() { return this.level() - 1 - Object.keys(this.st().perks).length; },
  canBuy(id) { const P = PERKS[id]; return !!P && !this.owned(id) && this.points() > 0 && (!P.req || this.owned(P.req)); },
  buy(id) { if (!this.canBuy(id)) return false; this.st().perks[id] = true; World.save(); return true; },
  // award XP; returns the amount actually given
  give(n, why) {
    if (World.sandbox || n <= 0) return 0;
    const s = this.st(), before = this.level();
    const mult = (DIFFICULTY[s.difficulty] || DIFFICULTY.veteran).xp * (1 + 0.15 * (s.mutators || []).length);
    const got = Math.round(n * mult);
    s.xp += got;
    if (typeof game !== 'undefined' && game && game.run) game.run.xp = (game.run.xp || 0) + got;
    const after = this.level();
    if (after > before && typeof game !== 'undefined' && game.hud && game.state === 'playing') { game.hud.banner(`LEVEL ${after}`, 'A perk point is waiting at the safehouse.', 3); Sound.reward(); }
    return got;
  },
  render() {
    const s = this.st(), lv = this.level(), pts = this.points();
    const lo = this.need(lv), hi = lv >= MAX_LEVEL ? lo : this.need(lv + 1), pct = lv >= MAX_LEVEL ? 100 : Math.round((s.xp - lo) / (hi - lo) * 100);
    const trees = ['GUNSLINGER', 'SURVIVOR', 'SCAVENGER'].map(tr => {
      const cards = Object.entries(PERKS).filter(([, P]) => P.tree === tr).map(([id, P]) => {
        const own = this.owned(id), can = this.canBuy(id);
        const why = own ? '' : P.req && !this.owned(P.req) ? `Needs ${PERKS[P.req].name}` : pts <= 0 ? 'No points' : '';
        return `<div class="upCard ${own ? 'done' : ''}"><div class="upHead"><b>${P.name}</b></div><div class="upNext">${P.desc}</div><div class="upAct">${own ? '<span class="maxed">LEARNED</span>' : `<button class="small${can ? '' : ' ghost'}" data-perk="${id}" ${can ? '' : 'disabled'}>${can ? 'LEARN' : why}</button>`}</div></div>`;
      }).join('');
      return `<div class="perkTree"><h4>${tr}</h4>${cards}</div>`;
    }).join('');
    return `<div class="workshop"><h3>PERKS <span>level ${lv}${lv >= MAX_LEVEL ? ' (max)' : ` · ${s.xp - lo}/${hi - lo} XP`} · ${pts} point${pts === 1 ? '' : 's'} to spend</span></h3>
      <div class="trust xpBar"><i style="width:${pct}%" class="pos"></i></div><div class="perkGrid">${trees}</div></div>`;
  },
};

// ------------------------------------------------------------------ lifetime records
export const ACHIEVEMENTS = [
  // [id, name, how, stat, target]
  ['first', 'First blood', 'Kill a raider.', 'kills', 1],
  ['kills100', 'Century', 'Kill 100 raiders.', 'kills', 100],
  ['heads50', 'Between the eyes', 'Get 50 headshot kills.', 'headshots', 50],
  ['quiet10', 'Ghost', 'Take down 10 raiders without being seen.', 'takedowns', 10],
  ['drums20', 'Demolition', 'Blow up 20 fuel drums.', 'drums', 20],
  ['extract1', 'Out alive', 'Extract from a raid.', 'extracts', 1],
  ['extract10', 'Regular', 'Extract 10 times.', 'extracts', 10],
  ['night3', 'Night owl', 'Extract from 3 night raids.', 'nightExtracts', 3],
  ['storm', 'Through the dust', 'Extract while a sandstorm is blowing.', 'stormExtracts', 1],
  ['roof', 'High ground', 'Search a crate on a rooftop.', 'roofCrates', 1],
  ['lock', 'Locksmith', 'Open a locked storeroom.', 'doors', 1],
  ['unique3', 'Collector', 'Find 3 different one-of-a-kind items.', 'uniques', 3],
  ['boss1', 'Kingslayer', 'Kill a district warlord.', 'bosses', 1],
  ['boss3', 'No kings', 'Kill all three warlords.', 'bossKinds', 3],
  ['wave10', 'Hold the line', 'Reach wave 10 in Survival.', 'bestWave', 10],
  ['wave20', 'Immovable', 'Reach wave 20 in Survival.', 'bestWave', 20],
  ['jobs10', 'Dependable', 'Finish 10 jobs for the survivors.', 'jobs', 10],
  ['trusted', 'One of us', 'Become Trusted by any survivor.', 'trusted', 1],
  ['juno', 'Not alone', 'Recruit a companion.', 'companions', 1],
  ['contracts10', 'Contractor', 'Complete 10 contracts.', 'contracts', 10],
  ['daily', 'Clocking in', 'Finish a daily raid.', 'dailies', 1],
  ['coop', 'Fireteam', 'Extract from a co-op raid.', 'coopExtracts', 1],
  ['ending', 'A way out', 'Reach any ending.', 'endings', 1],
  ['endings4', 'Every road', 'See all four endings.', 'endingKinds', 4],
  ['hardcore', 'The hard way', 'Reach an ending on Hardcore.', 'hardcoreEndings', 1],
  ['iron', 'One life', 'Reach an ending in a permadeath world.', 'ironEndings', 1],
  ['ngplus', 'Again', 'Start a New Game+.', 'ngplus', 1],
];

export const Meta = {
  KEY: 'iv_meta', d: null,
  load() {
    let d = {};
    try { d = JSON.parse(localStorage.getItem(this.KEY) || '{}') || {}; } catch (e) { /* ignore */ }
    this.d = Object.assign({ stats: {}, ach: {}, contracts: {}, name: '', sets: {}, daily: {} }, d);
    return this.d;
  },
  save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.d)); } catch (e) { /* ignore */ } },
  get(k) { return this.d.stats[k] || 0; },
  // add to a lifetime counter (and to today's contracts), then see what that unlocked
  stat(k, n = 1) { this.d.stats[k] = (this.d.stats[k] || 0) + n; Contracts.progress(k, n); this.check(); },
  best(k, v) { if (v > (this.d.stats[k] || 0)) { this.d.stats[k] = v; this.check(); } },
  // count distinct things (which bosses, which endings, which unique items)
  distinct(k, id) { const set = this.d.sets[k] || (this.d.sets[k] = {}); if (set[id]) return; set[id] = 1; this.d.stats[k] = Object.keys(set).length; this.check(); },
  check() {
    let any = false;
    for (const [id, name, , stat, n] of ACHIEVEMENTS) {
      if (this.d.ach[id] || (this.d.stats[stat] || 0) < n) continue;
      this.d.ach[id] = Date.now(); any = true;
      if (typeof game !== 'undefined' && game && game.hud) { game.hud.toast(`ACHIEVEMENT: ${name.toUpperCase()}`); if (game.run) (game.run.unlocked || (game.run.unlocked = [])).push(name); }
    }
    this.save();
    return any;
  },
  render() {
    const done = ACHIEVEMENTS.filter(a => this.d.ach[a[0]]).length;
    const cards = ACHIEVEMENTS.map(([id, name, how, stat, n]) => {
      const got = !!this.d.ach[id], v = Math.min(n, this.d.stats[stat] || 0);
      return `<div class="achCard ${got ? 'got' : ''}"><b>${got ? '★ ' : ''}${name}</b><span>${how}</span>${n > 1 ? `<div class="trust"><i style="width:${Math.round(v / n * 100)}%" class="${got ? 'pos' : ''}"></i></div><small>${v}/${n}</small>` : ''}</div>`;
    }).join('');
    const S = this.d.stats, row = (label, v) => `<div><span>${label}</span><b>${(v || 0).toLocaleString()}</b></div>`;
    return `<h3>ACHIEVEMENTS <span>${done}/${ACHIEVEMENTS.length}</span></h3><div class="achGrid">${cards}</div>
      <h3>LIFETIME</h3><div class="goStatsGrid">${row('RAIDER KILLS', S.kills)}${row('HEADSHOTS', S.headshots)}${row('SILENT TAKEDOWNS', S.takedowns)}${row('EXTRACTIONS', S.extracts)}${row('CRATES SEARCHED', S.crates)}${row('JOBS DONE', S.jobs)}${row('BEST SURVIVAL WAVE', S.bestWave)}${row('CONTRACTS', S.contracts)}</div>`;
  },
};
Meta.load();

// ------------------------------------------------------------------ rotating contracts
export const CONTRACT_KINDS = [
  { id: 'kills',  text: n => `Kill ${n} raiders`, n: [8, 12, 16], stat: 'kills', xp: 120 },
  { id: 'heads',  text: n => `Get ${n} headshot kills`, n: [4, 6, 8], stat: 'headshots', xp: 140 },
  { id: 'crates', text: n => `Search ${n} crates`, n: [10, 14], stat: 'crates', xp: 100 },
  { id: 'tough',  text: n => `Kill ${n} Enforcers or Elites`, n: [3, 5], stat: 'toughKills', xp: 160 },
  { id: 'quiet',  text: n => `Take down ${n} raiders silently`, n: [2, 3, 4], stat: 'takedowns', xp: 170 },
  { id: 'drums',  text: n => `Blow up ${n} fuel drums`, n: [3, 5], stat: 'drums', xp: 90 },
  { id: 'jobs',   text: n => `Finish ${n} job${n > 1 ? 's' : ''} for the survivors`, n: [1, 2], stat: 'jobs', xp: 150 },
  { id: 'value',  text: n => `Extract with loot worth ${n} or more in one raid`, n: [14, 20, 26], stat: 'bestValue', best: true, xp: 160 },
  { id: 'night',  text: () => 'Extract from a night raid', n: [1], stat: 'nightExtracts', xp: 150 },
  { id: 'clean',  text: () => 'Extract without using a medkit', n: [1], stat: 'cleanExtracts', xp: 130 },
  { id: 'waves',  text: n => `Reach wave ${n} in Survival`, n: [5, 7], stat: 'bestWave', best: true, xp: 130 },
  { id: 'arch',   text: n => `Kill ${n} specialists (snipers, rushers, heavies, shields)`, n: [3, 5], stat: 'archKills', xp: 150 },
];
export const Contracts = {
  dayId() { return Math.floor(Date.now() / 86400000); },
  weekId() { return Math.floor((this.dayId() + 3) / 7); },
  // the same three (and the same weekly) for everyone on a given day
  list() {
    const day = this.dayId(), wk = this.weekId();
    if (this.cache && this.cache.day === day) return this.cache.list;
    const mk = (rng, period, id, scale) => {
      const K = CONTRACT_KINDS[Math.floor(rng() * CONTRACT_KINDS.length)], n = K.n[Math.floor(rng() * K.n.length)] * (K.best ? 1 : scale);
      return { key: `${period}${id}`, kind: K, n, text: K.text(n), xp: K.xp * (scale > 1 ? 3 : 1), weekly: scale > 1 };
    };
    const rng = seededRng(day * 7919 + 13), out = [];
    while (out.length < 3) { const c = mk(rng, 'd' + day + '_', out.length, 1); if (!out.some(o => o.kind === c.kind)) out.push(c); }
    const wr = seededRng(wk * 104729 + 7);
    let w; do { w = mk(wr, 'w' + wk + '_', 0, 3); } while (w.kind.best || w.kind.n.length === 1);
    out.push(w);
    this.cache = { day, list: out };
    // forget finished days
    const keep = new Set(out.map(o => o.key));
    for (const k of Object.keys(Meta.d.contracts)) if (!keep.has(k)) delete Meta.d.contracts[k];
    return out;
  },
  st(c) { return Meta.d.contracts[c.key] || (Meta.d.contracts[c.key] = { v: 0, claimed: false }); },
  progress(stat, n) {
    for (const c of this.list()) {
      if (c.kind.stat !== stat || c.kind.best) continue;
      const st = this.st(c);
      if (st.v >= c.n) continue;
      st.v = Math.min(c.n, st.v + n);
      if (st.v >= c.n && typeof game !== 'undefined' && game && game.hud) game.hud.toast(`CONTRACT DONE: ${c.text.toUpperCase()}`);
    }
  },
  // "best in one go" contracts (loot value in one raid, a Survival wave) are reported directly
  report(stat, v) {
    for (const c of this.list()) {
      if (c.kind.stat !== stat || !c.kind.best) continue;
      const st = this.st(c), was = st.v;
      st.v = Math.max(st.v, Math.min(c.n, v));
      if (was < c.n && st.v >= c.n && typeof game !== 'undefined' && game && game.hud) game.hud.toast(`CONTRACT DONE: ${c.text.toUpperCase()}`);
    }
    Meta.save();
  },
  claim(key) {
    const c = this.list().find(x => x.key === key); if (!c) return false;
    const st = this.st(c);
    if (st.claimed || st.v < c.n) return false;
    st.claimed = true;
    Perks.give(c.xp, 'contract');
    bagAdd(World.s.stash, 'scrap', c.weekly ? 6 : 2);
    if (c.weekly) bagAdd(World.s.stash, 'plate', 1);
    Meta.stat('contracts'); World.save(); Meta.save();
    return true;
  },
  render() {
    const rows = this.list().map(c => {
      const st = this.st(c), done = st.v >= c.n;
      return `<li class="${done ? 'cDone' : ''}"><b>${c.weekly ? 'WEEKLY · ' : ''}${escHtml(c.text)}</b> <span class="dl">${Math.min(st.v, c.n)}/${c.n} · ${c.xp} XP + ${c.weekly ? '6 Scrap, 1 Armour Plate' : '2 Scrap'}</span>
        ${st.claimed ? '<span class="maxed">CLAIMED</span>' : done ? `<button class="small" data-claim="${c.key}">CLAIM</button>` : ''}</li>`;
    }).join('');
    return `<h3>CONTRACTS <span>new every day at 00:00 UTC</span></h3><ul class="jobs contracts">${rows}</ul>`;
  },
};

// ------------------------------------------------------------------ wiring
// Per-run tallies live on game.run (reset when a game starts); lifetime ones go to Meta.
Bus.on('start', (g) => { g.run = { kills: 0, headshots: 0, takedowns: 0, crates: 0, drums: 0, medkits: 0, xp: 0, tiers: [0, 0, 0], arch: 0, shotsFired: 0, hurt: 0, unlocked: [], trust0: {} }; if (g.mode === 'raid') for (const id in NPCS) g.run.trust0[id] = World.s.npcs[id] ? World.s.npcs[id].trust : 0; });
Bus.on('kill', (g, e, head, weapon) => {
  const r = g.run; if (!r) return;
  r.kills++; if (head) r.headshots++;
  r.tiers[e.tier || 0]++;
  Meta.stat('kills'); if (head) Meta.stat('headshots');
  if ((e.tier || 0) >= 1) Meta.stat('toughKills');
  if (e.arch) { r.arch++; Meta.stat('archKills'); }
  if (g.mode === 'raid') Perks.give(10 + [0, 6, 16][e.tier || 0] + (head ? 4 : 0) + (e.arch ? 6 : 0) + (e.boss ? 150 : 0), 'kill');
});
Bus.on('takedown', (g) => { if (g.run) g.run.takedowns++; Meta.stat('takedowns'); if (g.mode === 'raid') Perks.give(15, 'takedown'); });
Bus.on('loot', (g, crate, got) => {
  if (!bagCount(got)) return;
  if (g.run) g.run.crates++;
  Meta.stat('crates'); Perks.give(4, 'loot');
  if (crate.pos.y > 2) Meta.stat('roofCrates');
  for (const k of Object.keys(got)) if (ITEMS[k].unique) { Meta.distinct('uniques', k); World.s.found[k] = true; }
});
Bus.on('destroyed', (obj, byPlayer) => { if (obj.kind === 'fuel' && byPlayer) { const g = window.game; if (g && g.run) g.run.drums++; Meta.stat('drums'); } });
Bus.on('medkit', (g) => { if (g.run) g.run.medkits++; });
Bus.on('jobDone', () => { Meta.stat('jobs'); Perks.give(60, 'job'); });
Bus.on('playerHurt', (amt) => { const g = window.game; if (g && g.run) g.run.hurt += amt; });
Bus.on('bossKill', (g, boss) => { Meta.stat('bosses'); Meta.distinct('bossKinds', boss.bossId); });
