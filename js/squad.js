import './foes.js';   // load order: see main.js
import { TAU, V3, clamp, rand, rnd } from './util.js';
import { Sound } from './audio.js';
import { esc } from './raid.js';
import { Voice } from './voice.js';
// Squad tactics for raiders. Each raider still runs its own update; this hands out short-lived
// roles to whoever is in the fight so they work together:
//   suppress  the closest one with eyes on you holds and keeps firing, even at where you were
//   flank     others circle round to come at you from the side
//   retreat   a badly hurt Raider or Enforcer breaks for cover once (Elites never do)
// It also punishes camping with a grenade and has Elites push while you reload.

export const Squad = {
  t: 0, campT: 0, anchor: null, sayT: 0, side: 1,

  reset() { this.t = 0; this.campT = 0; this.anchor = null; this.sayT = 0; },

  // a walkable point 9-18 m from `e` that the player can't see
  coverPoint(g, e) {
    const P = g.player, nav = g.level.nav;
    let best = null, bs = -1e9;
    for (let i = 0; i < 10; i++) {
      const a = rand(0, TAU), r = rand(9, 18);
      const x = clamp(e.pos.x + Math.cos(a) * r, -47, 47), z = clamp(e.pos.z + Math.sin(a) * r, -47, 47);
      if (!nav.walkableAt(x, z)) continue;
      const hidden = !g.lineClear(new V3(x, 1.4, z), P.eyePos);
      const sc = (hidden ? 100 : 0) + Math.hypot(x - P.pos.x, z - P.pos.z) - Math.hypot(x - e.pos.x, z - e.pos.z) * 0.5;
      if (sc > bs) { bs = sc; best = new V3(x, 0, z); }
    }
    return best;
  },

  // a point off to one side of the player, as seen from `e`
  flankPoint(g, e, side) {
    const P = g.player, nav = g.level.nav;
    const dx = P.pos.x - e.pos.x, dz = P.pos.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
    const px = -dz / d * side, pz = dx / d * side;
    for (const r of [14, 11, 8]) {
      const x = clamp(P.pos.x + px * r - dx / d * 3, -47, 47), z = clamp(P.pos.z + pz * r - dz / d * 3, -47, 47);
      if (nav.walkableAt(x, z)) return new V3(x, 0, z);
      const q = nav.randomWalkableNear(x, z, 3);
      if (q && Math.hypot(q.x - P.pos.x, q.z - P.pos.z) > 5) return q;
    }
    return null;
  },

  say(g, text, who) {
    if (this.sayT > 0 || g.state !== 'playing') return;
    this.sayT = rand(9, 15);
    this.callout(g, who, text);
  },
  // a raider shouts: you hear the voice from where they are (and the words, if speech is on),
  // and the line shows in the feed
  callout(g, who, text) {
    g.hud.feed(`<span class="foe">${who && who.label ? esc(who.label()) : 'RAIDER'}</span> <span class="wpn">${text}</span>`);
    const P = g.player, src = who ? who.pos : P.pos, s = Sound.spatial(P.pos, P.yaw, src, 70);
    if (who && s.vol > 0.02) Sound.shout(0.25 + s.vol * 0.6, s.pan, who.tier === 2 ? 0.8 : 1);
    Voice.shout(text, s.vol, g, who);
  },

  update(g, dt) {
    const P = g.player;
    this.sayT -= dt;
    // is the player sitting in one spot?
    if (!this.anchor || this.anchor.distanceTo(P.pos) > 4) { this.anchor = P.pos.clone(); this.campT = 0; }
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 1.1;
    if (P.dead) return;
    const fighters = g.enemies.filter(e => !e.dead && !e.puppet && e.state === 'combat' && e.seenT < 6 && !e.isDog && !e.fixed && e.blindT <= 0);
    if (!fighters.length) { this.campT = 0; return; }
    this.campT += 1.1;
    for (const e of fighters) e._d = e.pos.distanceTo(P.pos);
    fighters.sort((a, b) => a._d - b._d);

    for (const e of fighters) {
      // wounded: fall back to cover once
      if (!e.role && !e.retreated && !e.noRetreat && (e.tier || 0) < 2 && e.hp < e.maxHp * 0.35 && rnd() < 0.7) {
        const c = this.coverPoint(g, e);
        if (c) { e.setRole('retreat', c, 5); e.retreated = true; this.say(g, 'I\'m hit! Falling back!', e); }
      }
      // elites push while you reload
      if (e.tier === 2 && g.arsenal.reloading && e.canSee && e._d < 30 && !e.role) { e.mode = 'advance'; e.strafeT = 1.6; e.crouchWant = false; }
    }
    if (fighters.length >= 2) {
      const free = fighters.filter(e => !e.role);
      // one keeps your head down
      if (!fighters.some(e => e.role === 'suppress')) {
        const s = free.find(e => e.canSee && !e.pushes) || free.find(e => !e.pushes);
        if (s) { s.setRole('suppress', null, rand(4, 6)); free.splice(free.indexOf(s), 1); }
      }
      // the rest work round the sides (smarter tiers do it more often)
      const flankers = fighters.filter(e => e.role === 'flank').length;
      for (const e of free) {
        if (flankers >= 2) break;
        if (e._d < 8 || e._d > 45 || e.arch || rnd() > 0.35 + 0.2 * (e.tier || 0)) continue;
        this.side = -this.side;
        const f = this.flankPoint(g, e, this.side);
        if (f) { e.setRole('flank', f, 9); this.say(g, this.side > 0 ? 'Going right! Cover me!' : 'Flanking left!', e); break; }
      }
    }
    // camping gets a grenade
    if (this.campT > 7 && g.enemyGrenadeCount() < 2) {
      const t = fighters.find(e => e._d > 7 && e._d < 26 && e.role !== 'retreat');
      if (t) { t.throwGrenade(P.pos); t.nadeCd = rand(12, 20); this.campT = 2; this.say(g, 'Frag out!', t); }
    }
  },
};
