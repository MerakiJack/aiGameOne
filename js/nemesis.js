import './frontline.js';   // load order: see main.js
import { Bus, TAU, escHtml, pick, rand, rnd } from './util.js';
import { Sound } from './audio.js';
import { Enemy } from './enemies.js';
import { BOSSES, Foes } from './foes.js';
import { NPCS, World } from './world.js';
import { ACHIEVEMENTS, Meta, Perks } from './progress.js';
import { LootCrate } from './survivors.js';
import { richLoot } from './raid.js';
import { nameTag } from './missions.js';
import { Tutorial } from './tutorial.js';
import { Voice } from './voice.js';
import { AI } from './dialogue.js';
import { Debrief } from './screens.js';
import { Op } from './operator.js';
// Nemeses: raiders who remember you.
//   A raider who kills you, or one you badly hurt who is still standing when you extract, gets a
//   name and a place in his district's hierarchy. Each one learns a counter to how you fought him
//   (a helmet if you shot him in the head, speed if you shot him from far away, ...) and comes back
//   for you in later raids. Left alone, they rise through the ranks. Kill one for good and he's gone.
// Everything here is game rules and works with AI dialogue off: what a nemesis says comes from the
// written lines below, built from his own record. With AI on, Claude rewrites those lines from the
// same record between raids (never during a fight), and the written ones stay as the fallback.

// ------------------------------------------------------------------ data
export const NEM_RANKS = ['MARKED', 'SERGEANT', 'LIEUTENANT', 'CAPTAIN'];
export const NEM_MAX = 6;               // living nemeses at once; the weakest is pushed out
export const NEM_TRAITS = {
  hunter:    { tag: 'HUNTER',       why: 'He killed you. Every so often he heads straight for wherever you are.' },
  helmet:    { tag: 'HEAVY HELMET', why: 'You shot him in the head and he lived. Headshots do 45% less to him now.' },
  plated:    { tag: 'PLATED',       why: 'He took your rounds in the chest. Body shots do 30% less now.' },
  closer:    { tag: 'CLOSES IN',    why: 'You hurt him from long range. He runs at you a lot faster now.' },
  marksman:  { tag: 'MARKSMAN',     why: 'You fought him up close. He shoots a lot straighter now.' },
  grenadier: { tag: 'GRENADIER',    why: 'You fought him from a rooftop. He throws grenades far more often now.' },
  tough:     { tag: 'TOUGH',        why: 'He has walked away from you before. +25% health.' },
};
const NAMES = ['Kessler', 'Dragan', 'Rafik', 'Orsini', 'Vance', 'Mako', 'Teodor', 'Bashir', 'Quill', 'Harlan', 'Sorin', 'Zeke', 'Ivo', 'Malik', 'Rook', 'Brann', 'Tarek', 'Lazlo', 'Cutter', 'Novak'];
const EPITHETS = {
  hunter: ['Gravedigger', 'the Undertaker', 'Tagtaker', 'Last Light'],
  helmet: ['Ironhead', 'Bucket', 'the Anvil'],
  escaped: ['Lucky', 'Second Chance', 'the Rabbit', 'Stitches'],
  any: ['the Jackal', 'Scorch', 'Two-Shots', 'Dust', 'the Wolf'],
};
const DISTRICT = { town: 'town', harbour: 'harbour', refinery: 'refinery' };
ACHIEVEMENTS.push(['nemslayer', 'Settled scores', 'Kill 5 nemeses.', 'nemesisKills', 5]);
Voice.CAST.nemesis = { want: [/fred/i, /ralph/i, /daniel/i, /male/i], pitch: 0.5, rate: 0.9 };

const nGame = () => (typeof game !== 'undefined' ? game : null);
// the same nemesis says the same thing about the same event: pick by a hash, not at random
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const choose = (arr, key) => arr[hash(key) % arr.length];
// each district's warlord, as the raiders talk about him: [full name, what they call him]
const WARLORDS = { butcher: ['Kresnik "the Butcher"', 'the Butcher'], moroz: ['Captain Moroz', 'Moroz'], foreman: ['the Foreman', 'the Foreman'] };
const warlordOf = (d) => { const id = Object.keys(BOSSES).find(k => BOSSES[k].district === d); if (!id) return null; const [name, short] = WARLORDS[id] || [BOSSES[id].name, 'the boss']; return { id, name, short }; };
const shortWarlord = (d) => { const w = warlordOf(d); return w ? w.short : 'the boss'; };
const eligible = (e) => !!e && !e.dead && !e.puppet && !e.boss && !e.bossName && !e.isDog && !e.rogue && !e.hvt && !e.npcId && !e.merc;

export const Nem = {
  pending: [], lastNote: '', busy: false,
  st() {
    const s = World.s;
    if (!s.nem) s.nem = { list: [], next: 1 };
    return s.nem;
  },
  live() { return Op.live(); },
  byId(id) { return this.st().list.find(n => n.id === id) || null; },
  alive() { return this.st().list.filter(n => n.alive); },
  full(n) { return `${n.name} "${n.epithet}"`; },
  has(n, t) { return n.traits.includes(t); },

  // ---------------------------------------------------------------- the record
  create(district, opts = {}) {
    const st = this.st(), taken = new Set(this.alive().map(n => n.name));
    const name = pick(NAMES.filter(x => !taken.has(x)).length ? NAMES.filter(x => !taken.has(x)) : NAMES);
    const ep = pick(EPITHETS[opts.why] || EPITHETS.any);
    const n = { id: 'n' + st.next++, name, epithet: ep, rank: 0, district: DISTRICT[district] || 'town', alive: true, born: World.s.day, rise: World.s.day, seen: World.s.day, traits: [], hist: [], kills: 0, escapes: 0, trophy: null, vendetta: false, lines: null, slain: null };
    st.list.push(n);
    return n;
  },
  log(n, kind, text) { n.hist.push({ day: World.s.day, kind, text }); if (n.hist.length > 8) n.hist.splice(0, n.hist.length - 8); },
  rankUp(n) { if (n.rank >= NEM_RANKS.length - 1) return false; n.rank++; n.rise = World.s.day; return true; },
  // the counter he learns from how you hurt him (rec: what the game saw of your hits on him)
  learn(n, rec) {
    const want = [];
    if (rec && rec.hits) {
      if (rec.head) want.push('helmet');
      if (rec.high * 2 >= rec.hits) want.push('grenadier');
      if (rec.far * 2 >= rec.hits) want.push('closer');
      if (rec.near * 2 >= rec.hits) want.push('marksman');
      want.push('plated');
    }
    want.push('tough');
    const t = want.find(x => !this.has(n, x));
    if (t) n.traits.push(t);
    return t || null;
  },
  // too many: the weakest one doesn't survive the competition
  cull(news) {
    const alive = this.alive().sort((a, b) => a.rank - b.rank || a.born - b.born);
    for (const weak of alive.slice(0, Math.max(0, alive.length - NEM_MAX))) {
      weak.alive = false; weak.slain = { day: World.s.day, by: 'rivals' };
      news.push(`${this.full(weak)} was found dead in the ${weak.district}. His own side settled that one.`);
    }
  },
  // a survivor in town hears about it, and it becomes part of what they remember (and of AI dialogue)
  gossip(text, trust = 0) {
    const ids = Object.keys(NPCS).filter(id => World.npc(id).alive && World.npc(id).met);
    if (!ids.length) return;
    World.remember(pick(ids), text, { gossip: 0.5, trust, about: 'nemesis' });
  },

  // ---------------------------------------------------------------- written lines
  story(n) {
    const last = n.hist[n.hist.length - 1];
    return last ? last.kind : 'rose';
  },
  classic(n, kind) {
    const w = shortWarlord(n.district), k = `${n.id}:${kind}:${n.hist.length}`, trophy = n.trophy ? ` and walked off with your ${n.trophy}` : '';
    if (kind === 'kill') return choose([
      'Stay down this time, operator.',
      `That's ${n.kills + 1}. Keep count.`,
      `Tell them ${n.name} did it.`,
      'I know how you move now. I always will.',
    ], k);
    if (kind === 'death') return choose([
      'You got lucky. That\'s all it was.',
      `Tell ${w}... I had you.`,
      'Not like this...',
      'Somebody else will wear my rank tomorrow.',
    ], k);
    // intro: what he says over the radio when he shows up, built from his latest story
    const s = this.story(n), lines = [];
    if (s === 'killed' || n.vendetta) lines.push(
      `Back for more? Last time I left you in the dust${trophy}.`,
      n.kills > 1 ? `${n.kills} times I've put you down. Let's make it ${n.kills + 1}.` : 'I told the boys you\'d come back. They owe me a drink.',
      'I know which way you run, operator. I\'m already there.');
    else if (s === 'escaped' || s === 'fought') {
      if (this.has(n, 'helmet')) lines.push('You put one in my head and I got back up. New helmet. Try again.');
      if (this.has(n, 'closer')) lines.push('Shoot me from far away again. See what happens when I get close.');
      if (this.has(n, 'marksman')) lines.push('Up close you\'re quick. Let\'s see you at a hundred metres.');
      if (this.has(n, 'grenadier')) lines.push('Get comfortable on your roof. I brought something for it.');
      lines.push('Remember me? You should have finished it.', 'Still carrying your bullet, operator. Came to give it back.');
    } else lines.push(
      `${w} says you're mine now.`,
      `${NEM_RANKS[n.rank].charAt(0) + NEM_RANKS[n.rank].slice(1).toLowerCase()} ${n.name}. Bring me the operator's tags, he says. Easy.`);
    return choose(lines, k);
  },
  // Claude's version when there is a fresh one for his current record, else the written one
  line(n, kind) {
    const L = n.lines;
    if (L && L.v === n.hist.length && typeof L[kind] === 'string' && L[kind].trim()) return L[kind];
    return this.classic(n, kind);
  },
  aiLine(n) { return !!(n.lines && n.lines.v === n.hist.length); },

  // ---------------------------------------------------------------- AI: lines written between raids
  facts(n) {
    const w = warlordOf(n.district);
    return {
      id: n.id, name: this.full(n), rank: NEM_RANKS[n.rank], district: n.district,
      boss: w ? w.name : '',
      traits: n.traits.map(t => NEM_TRAITS[t].why),
      history: n.hist.map(h => `Day ${h.day}: ${h.text}`),
    };
  },
  async refreshLines() {
    if (this.busy || World.sandbox || !AI.useAI()) return;
    const s = World.s, stale = this.alive().filter(n => !this.aiLine(n) && n.aiTry !== n.hist.length).sort((a, b) => b.rank - a.rank).slice(0, 4);
    if (!stale.length) return;
    this.busy = true;
    for (const n of stale) n.aiTry = n.hist.length;   // one try per new event, not one per safehouse visit
    try {
      const j = await AI.ask({ kind: 'nemesis', day: s.day, nemeses: stale.map(n => this.facts(n)) });
      if (World.s !== s || !j || !Array.isArray(j.lines)) return;
      for (const L of j.lines) {
        const n = L && stale.find(x => x.id === L.id);
        const ok = (t) => typeof t === 'string' && t.trim().length > 0;
        if (n && n.alive && ok(L.intro) && ok(L.kill) && ok(L.death)) n.lines = { v: n.hist.length, intro: L.intro.slice(0, 200), kill: L.kill.slice(0, 200), death: L.death.slice(0, 200) };
      }
      World.save();
    } catch (e) { for (const n of stale) n.aiTry = null; /* the written lines stay; try again next visit */ } finally { this.busy = false; }
  },

  // ---------------------------------------------------------------- a raid
  setup(g, raid) {
    raid.nem = { queue: [], live: [], lastHit: null };
    if (!this.live() || g.daily || Tutorial.pending || World.sandbox) return;
    const d = g.level.biome, here = this.alive().filter(n => n.district === d).sort((a, b) => b.rank - a.rank);
    const go = [];
    for (const n of here) if (n.vendetta) go.push(n);
    for (const n of here) if (!go.includes(n) && rnd() < 0.3 + 0.15 * n.rank) go.push(n);
    go.slice(0, 2).forEach((n, i) => raid.nem.queue.push({ id: n.id, t: rand(35, 80) + i * 70 }));
    this.refreshLines();
  },
  spawn(g, raid, n) {
    const P = g.player, tier = [1, 1, 2, 2][n.rank];
    const e = raid.spawnRaider(tier, [30, 60], null);
    e.nemId = n.id;
    let hp = e.hp * (1.3 + 0.3 * n.rank);
    for (const t of n.traits) {
      if (t === 'helmet') e.nemHelmet = 0.55;
      if (t === 'plated') e.armor = Math.min(e.armor || 1, 0.7);
      if (t === 'closer') { e.speed *= 1.2; e.runSpeed *= 1.25; }
      if (t === 'marksman') e.accuracy = Math.min(0.85, e.accuracy * 1.25);
      if (t === 'grenadier') { e.nadeMult *= 0.5; e.nadeCd = rand(3, 6); }
      if (t === 'hunter') e.nemHunter = true;
      if (t === 'tough') hp *= 1.25;
    }
    e.hp = e.maxHp = Math.round(hp);
    if (e.nemHelmet) { const base = e.takeDamage; e.takeDamage = function (a, head, dir, cause) { return base.call(this, head ? a * this.nemHelmet : a, head, dir, cause); }; }
    // he comes looking for you
    e.patrol = false; e.investT = 14; e.investPos.set(P.pos.x + rand(-6, 6), 0, P.pos.z + rand(-6, 6)); e.sus = Math.max(e.sus, 0.4);
    if (typeof document !== 'undefined') nameTag(e, n.name.toUpperCase(), [NEM_RANKS[n.rank], ...n.traits.map(t => NEM_TRAITS[t].tag)].slice(0, 3).join(' · '), '#ff3b5c');
    for (let i = 0; i < 1 + (n.rank >= 2 ? 1 : 0); i++) { const q = g.level.nav.randomWalkableNear(e.pos.x, e.pos.z, 3); const x = Foes.spawn(g, q.x, q.z, raid.diff, 1, null); x.investT = e.investT; x.investPos.copy(e.investPos); }
    raid.nem.live.push(e);
    n.vendetta = false; n.seen = World.s.day;
    const line = this.line(n, 'intro');
    g.hud.banner(this.full(n).toUpperCase(), `“${line}”`, 4.5);
    g.hud.feed(`<span class="foe">${escHtml(n.name.toUpperCase())}</span> <span class="wpn">${NEM_RANKS[n.rank]} · on the radio</span>`);
    Voice.say('nemesis', line, g);
    Sound.mech(200, 0.6, 0.25);
    World.save();
    return e;
  },
  update(g, dt) {
    const raid = g.raid, R = raid.nem;
    if (!R) return;
    for (let i = R.queue.length - 1; i >= 0; i--) {
      if (raid.time < R.queue[i].t) continue;
      const n = this.byId(R.queue[i].id); R.queue.splice(i, 1);
      if (n && n.alive) this.spawn(g, raid, n);
    }
    const P = g.player;
    for (const e of R.live) {
      if (e.dead) { if (!e.nemDone) this.lost(g, e); continue; }
      // a hunter knows how you move: every so often he heads for where you are now
      if (e.nemHunter && e.state !== 'combat') {
        e.nemHuntT = (e.nemHuntT || 0) - dt;
        if (e.nemHuntT <= 0) { e.nemHuntT = rand(12, 18); e.investT = 10; e.investPos.set(P.pos.x + rand(-4, 4), 0, P.pos.z + rand(-4, 4)); e.path = null; e.repathT = 0; e.sus = Math.max(e.sus, 0.45); }
      }
    }
  },
  // you killed him
  slay(g, e, head, weapon) {
    const n = this.byId(e.nemId), raid = g.raid;
    e.nemDone = true;
    if (!n || !n.alive) return;
    n.alive = false; n.slain = { day: World.s.day, by: 'you', weapon: weapon || '' };
    this.log(n, 'slain', `Killed by the operator${weapon ? ` (${String(weapon).toLowerCase()})` : ''}${head ? ', headshot' : ''}.`);
    const line = this.line(n, 'death');
    Op.earn(raid, 400 + 400 * n.rank + 300 * n.kills, 'NEMESIS');
    Perks.give(60 + 40 * n.rank, 'kill');
    raid.crates.push(new LootCrate(g, e.pos.x + 0.5, e.pos.z, richLoot(1 + n.rank), { kind: 'bag', label: `${n.name.toUpperCase()}'S PACK`, marked: true, yaw: rand(0, TAU) }));
    g.hud.banner(`${n.name.toUpperCase()} IS DEAD`, `“${line}”`, 4);
    Sound.reward();
    Meta.stat('nemesisKills');
    this.pending.push(`${this.full(n)}, ${NEM_RANKS[n.rank].toLowerCase()} in the ${n.district}, is dead. The operator settled that one.`);
    this.gossip(`The operator killed ${this.full(n)}, the raider who ${n.kills ? 'had killed them before' : 'kept coming after them'}. Good riddance.`, 3);
    World.save();
  },
  // dead some other way (an ally, a fuel drum someone else set off)
  lost(g, e) {
    e.nemDone = true;
    const n = this.byId(e.nemId);
    if (!n || !n.alive) return;
    n.alive = false; n.slain = { day: World.s.day, by: 'crossfire' };
    this.log(n, 'slain', 'Killed in the crossfire.');
    this.pending.push(`${this.full(n)} died in the crossfire. Nobody is claiming that one.`);
    World.save();
  },

  // ---------------------------------------------------------------- end of a raid
  onRaidEnd(g, raid, info) {
    this.lastNote = '';
    const R = raid.nem;
    if (!R || !this.live() || g.daily || World.sandbox || raid.flTutorial || Tutorial.pending) return;
    const d = g.level.biome, notes = [], ranked = new Set();
    const where = { town: 'in town', harbour: 'at the harbour', refinery: 'at the refinery' }[d] || 'in town';
    // nemeses who were in this raid and are still standing
    for (const e of R.live) {
      if (e.dead) continue;
      const n = this.byId(e.nemId); if (!n || !n.alive) continue;
      if ((e.nm && e.nm.dmg > 0) || e.nemHurtYou) {
        n.escapes++;
        const t = this.learn(n, e.nm);
        if (this.rankUp(n)) ranked.add(n);
        this.log(n, 'fought', `Fought the operator ${where} and lived${t ? `; now ${NEM_TRAITS[t].tag.toLowerCase()}` : ''}.`);
        if (info.how === 'extract') notes.push(`${this.full(n)} is still out there. He'll remember this${t ? ` (${NEM_TRAITS[t].tag.toLowerCase()})` : ''}.`);
      }
    }
    if (info.how === 'death') {
      const lh = R.lastHit, killer = lh && raid.time - lh.t < 6 ? lh.e : null;
      const gun = g.arsenal && g.arsenal.w ? g.arsenal.w.def.name : null;
      if (killer && killer.nemId) {
        const n = this.byId(killer.nemId);
        if (n && n.alive) {
          const kill = this.line(n, 'kill');
          n.kills++; n.vendetta = true; n.trophy = gun || n.trophy;
          if (!this.has(n, 'hunter')) n.traits.push('hunter');
          if (!ranked.has(n) && this.rankUp(n)) ranked.add(n);
          this.log(n, 'killed', `Killed the operator ${where}${gun ? ` and took their ${gun}` : ''}.`);
          notes.push(`${this.full(n)}: “${kill}”`);
          if (ranked.has(n)) notes.push(`He's ${NEM_RANKS[n.rank].toLowerCase()} now.`);
          this.pending.push(`Raiders ${where} are drinking to ${this.full(n)}. He says he killed the operator${n.kills > 1 ? ` again, ${n.kills} times now` : ''}.`);
          this.gossip(`Raiders are bragging that ${this.full(n)} killed the operator ${where}.`);
        }
      } else if (eligible(killer)) {
        const n = this.create(d, { why: 'hunter' });
        n.kills = 1; n.vendetta = true; n.trophy = gun; n.traits.push('hunter');
        this.learn(n, killer.nm);
        this.log(n, 'killed', `Killed the operator ${where}${gun ? ` and took their ${gun}` : ''}.`);
        notes.push(`The raider who killed you has a name now: ${this.full(n)}. He'll be waiting next time you come ${where}.`);
        this.pending.push(`A raider ${where} is calling himself ${this.full(n)} since he killed the operator.`);
        this.gossip(`There's a raider ${where} who calls himself ${this.full(n)}. Says he killed the operator.`);
      }
    } else if (info.how === 'extract') {
      // the one you hurt worst and left standing
      let best = null;
      for (const e of g.enemies) if (eligible(e) && !e.nemId && e.nm && e.nm.dmg >= e.maxHp * 0.4 && (!best || e.nm.dmg > best.nm.dmg)) best = e;
      if (best) {
        const n = this.create(d, { why: best.nm.head ? 'helmet' : 'escaped' });
        n.escapes = 1;
        const t = this.learn(n, best.nm);
        this.log(n, 'escaped', `Took ${best.nm.head ? 'a bullet to the head' : 'the operator\'s bullets'} ${where} and walked away.`);
        notes.push(`One that got away: ${this.full(n)}${t ? `, ${NEM_TRAITS[t].tag.toLowerCase()}` : ''}. He'll be back.`);
        this.pending.push(`A raider ${where} took the operator's bullets and lived. He goes by ${this.full(n)} now.`);
      }
    }
    for (const n of ranked) this.pending.push(`Word is ${this.full(n)} made ${NEM_RANKS[n.rank].toLowerCase()}${warlordOf(n.district) ? ` under ${warlordOf(n.district).name}` : ''}.`);
    this.cull(this.pending);
    this.lastNote = notes.join(' ');
    World.save();
  },
  // between raids: the ones you leave alone climb
  tick(news) {
    if (World.sandbox) return;
    const s = World.s;
    for (const n of this.alive()) {
      if (n.rank < NEM_RANKS.length - 1 && s.day - n.rise >= 3 && rnd() < 0.35) {
        this.rankUp(n);
        this.log(n, 'rose', `Rose to ${NEM_RANKS[n.rank].toLowerCase()} while the operator was elsewhere.`);
        news.push(`Word on the street: ${this.full(n)} made ${NEM_RANKS[n.rank].toLowerCase()} in the ${n.district}. Nobody has been thinning his crew.`);
      }
    }
    news.push(...this.pending); this.pending = [];
  },

  // ---------------------------------------------------------------- safehouse
  render() {
    const st = this.st(), alive = this.alive().sort((a, b) => b.rank - a.rank || a.born - b.born);
    const fallen = st.list.filter(n => !n.alive).slice(-4).reverse();
    const row = (n) => {
      const rec = [n.kills ? `killed you ${n.kills}×` : '', n.escapes ? `got away ${n.escapes}×` : ''].filter(Boolean).join(' · ') || 'hasn\'t met you yet';
      const traits = n.traits.map(t => `<i class="uniq" title="${escHtml(NEM_TRAITS[t].why)}">${NEM_TRAITS[t].tag}</i>`).join(' ');
      return `<div class="invRow nemRow"><span><b>${escHtml(this.full(n))}</b> <span class="dl">${NEM_RANKS[n.rank]} · ${escHtml(n.district)} · ${rec}${n.vendetta ? ' · <b>waiting for you</b>' : ''}</span><br>${traits}
        <span class="dl nemLine">“${escHtml(this.line(n, 'intro'))}”${this.aiLine(n) ? ' <i>· written by Claude</i>' : ''}</span></span></div>`;
    };
    const byDistrict = ['town', 'harbour', 'refinery'].map(d => {
      const ns = alive.filter(n => n.district === d); if (!ns.length) return '';
      const w = warlordOf(d), dead = w && World.s.bosses && World.s.bosses[w.id];
      return `<div class="hint"><b>${d.toUpperCase()}</b> · ${w ? (dead ? `${escHtml(w.name)} is dead; his lieutenants run it now` : `under ${escHtml(w.name)}`) : ''}</div>${ns.map(row).join('')}`;
    }).join('');
    const gone = fallen.length ? `<div class="hint">Gone: ${fallen.map(n => `${escHtml(this.full(n))} (day ${n.slain ? n.slain.day : '?'}${n.slain && n.slain.by === 'you' ? ', by you' : ''})`).join(' · ')}</div>` : '';
    return `<div class="workshop nemBoard">
      <h3>NEMESES <span>raiders who know your face</span></h3>
      <div class="hint">A raider who kills you, or one you badly hurt and leave standing, gets a name. He learns a counter to how you fought him and comes back for you. Left alone, he rises through the ranks.</div>
      ${byDistrict || '<div class="hint">Nobody in Al-Qasr knows your face yet.</div>'}${gone}
    </div>`;
  },
};

// ------------------------------------------------------------------ wiring
// what the game saw of each of your hits: how much, where from, and on which part of him
{
  const base = Enemy.prototype.takeDamage;
  Enemy.prototype.takeDamage = function (amount, head, dir, cause) {
    const g = this.g;
    if (!this.dead && !this.puppet && !this.npcId && g && g.mode === 'raid' && g.raid && g.raid.active && g.raid.nem && cause !== undefined) {
      const P = g.player, r = this.nm || (this.nm = { dmg: 0, hits: 0, head: 0, far: 0, near: 0, high: 0 });
      r.dmg += Math.max(0, Math.min(amount, this.hp));
      if (cause === 'bullet' || cause === 'melee') {
        const d = Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
        r.hits++; if (head) r.head++; if (d > 25) r.far++; if (d < 10) r.near++; if (P.pos.y > 2.2) r.high++;
      }
    }
    return base.call(this, amount, head, dir, cause);
  };
}
Bus.on('raidStart', (g, raid) => { if (g.mode === 'raid') Nem.setup(g, raid); });
Bus.on('update', (g, dt) => { if (g.mode === 'raid' && g.raid.active && g.state === 'playing') Nem.update(g, dt); });
// who hurt you last (enemy shots pass their own position as where the hit came from)
Bus.on('playerHurt', (amt, from) => {
  const g = nGame();
  if (!g || g.mode !== 'raid' || !g.raid || !g.raid.nem || !from) return;
  const e = g.enemies.find(x => x.pos === from && !x.dead);
  if (e) { g.raid.nem.lastHit = { e, t: g.raid.time }; if (e.nemId) e.nemHurtYou = true; }
});
Bus.on('kill', (g, e, head, weapon) => { if (g.mode === 'raid' && e.nemId) Nem.slay(g, e, head, weapon); });
Bus.on('raidEnd', (g, raid, info) => Nem.onRaidEnd(g, raid, info));
Bus.on('tick', (news) => Nem.tick(news));
Bus.on('hubExtras', (g, out) => { if (!World.sandbox) { out.html += Nem.render(); Nem.refreshLines(); } });
// the end-of-raid report says who is out there now
{
  const html = Debrief.html;
  Debrief.html = function (g, how) { const h = html.call(this, g, how); return g.mode === 'raid' && !g.daily && Nem.lastNote ? h + `<p class="goText nemNote">${escHtml(Nem.lastNote)}</p>` : h; };
}
