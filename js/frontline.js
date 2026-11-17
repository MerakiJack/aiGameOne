import './operator.js';   // load order: see main.js
import { Bus, TAU, escHtml, pick, rand, rnd } from './util.js';
import { Sound } from './audio.js';
import { WEAPONS, WEAPON_HOOKS } from './weapons.js';
import { Foes } from './foes.js';
import { World, bagAdd, bagCount } from './world.js';
import { ACHIEVEMENTS, Meta, Perks } from './progress.js';
import { LootCrate } from './survivors.js';
import { Raid, pickUnique, renderHub, richLoot } from './raid.js';
import { Ally, Missions, nameTag } from './missions.js';
import { Tutorial } from './tutorial.js';
import { Debrief } from './screens.js';
import { Op } from './operator.js';
// The front line: what keeps a single-player run going between raids.
//   Missions     three tiers of five, each tier paying out (cash, operator points, an insurance slot, a free merc)
//   Gun levels   every gun levels up with its own kills and unlocks upgrades for that gun
//   Contraband   guns taken off dead specialists and extracted go into your armory; take one in as your
//                main gun. Lose it if you die, unless it's insured (it comes back after two raids)
//   Modifiers    opt-in raid conditions (radiation, blackout, a high-value target, hardened raiders,
//                rogue squads) that pay more cash and XP
//   Mercs        hire a fighter at the safehouse to follow you for a raid
//   Rogues       rival operator squads that move through town looting crates, and fight back hard
// Like the operator module, it hooks in from outside.

// ------------------------------------------------------------------ data
export const FL_GUN_XP = [0, 10, 25, 50, 90];           // kills to reach levels 1..5
export const FL_GUN_PERKS = [
  null,
  { name: 'Tuned', desc: '10% less recoil' },
  { name: 'Extended', desc: '+20% magazine' },
  { name: 'Match barrel', desc: '+8% damage' },
  { name: 'Mastered', desc: '15% faster reload and aim' },
];
export const FL_MODS = {
  radiation: { name: 'Radiation storm', desc: 'From 7:00 everywhere but an exfil flare burns 4 health a second. Get out in time.', bonus: 0.4 },
  blackout: { name: 'Blackout', desc: 'Always night, and the minimap is down.', bonus: 0.35 },
  hvt: { name: 'High-value target', desc: 'A heavily armoured Elite roams town with an escort. He carries something rare.', bonus: 0.25 },
  hardened: { name: 'Hardened', desc: 'Enforcers and Elites arrive two and a half minutes sooner.', bonus: 0.3 },
  rogues: { name: 'Contested', desc: 'Two rogue operator squads are working the same town.', bonus: 0.35 },
};
export const FL_INSURE_COST = 1000;
export const FL_MERC_COST = 1200;
// mission tiers: each mission is [id, text, n, test(ctx)], counted from the events below
export const FL_TIERS = [
  {
    name: 'RECRUIT', reward: 'Pays $2,500 and an operator skill point.', cash: 2500, points: 1,
    list: [
      ['heads', 'Get 10 headshot kills', 10, c => c.ev === 'kill' && c.head],
      ['contracts', 'Finish 2 field contracts', 2, c => c.ev === 'contract'],
      ['shotgun', 'Kill 5 raiders with the shotgun', 5, c => c.ev === 'kill' && c.gun === 'shotgun'],
      ['rich', 'Extract with $1,500 or more of raid cash', 1, c => c.ev === 'extract' && c.cash >= 1500],
      ['mod', 'Extract from a raid with a modifier on', 1, c => c.ev === 'extract' && c.mods >= 1],
    ],
  },
  {
    name: 'VETERAN', reward: 'Pays $5,000, an operator skill point, and a second insurance slot.', cash: 5000, points: 1, slot: true,
    list: [
      ['tough', 'Kill 8 Enforcers or Elites', 8, c => c.ev === 'kill' && c.tier >= 1],
      ['rogue', 'Kill 3 rogue operators', 3, c => c.ev === 'kill' && c.rogue],
      ['merc', 'Extract with a hired merc still alive', 1, c => c.ev === 'extract' && c.merc],
      ['gun3', 'Get any gun to level 3', 1, c => c.ev === 'gun' && c.level >= 3],
      ['night', 'Extract from a night raid', 1, c => c.ev === 'extract' && c.night],
    ],
  },
  {
    name: 'ELITE', reward: 'Pays $10,000, two operator skill points, and a free merc on every raid.', cash: 10000, points: 2, merc: true,
    list: [
      ['hvt', 'Kill a high-value target', 1, c => c.ev === 'kill' && c.hvt],
      ['wanted', 'Survive a Most Wanted contract', 1, c => c.ev === 'contract' && c.kind === 'wanted'],
      ['contraband', 'Extract with a contraband or insured gun in your hands', 1, c => c.ev === 'extract' && c.contraband],
      ['wipe', 'Wipe out a whole rogue squad in one raid', 1, c => c.ev === 'wipe'],
      ['mods3', 'Extract from a raid with 3 modifiers on', 1, c => c.ev === 'extract' && c.mods >= 3],
    ],
  },
];
ACHIEVEMENTS.push(
  ['flmaster', 'Weapon master', 'Get a gun to level 5.', 'gunMaster', 1],
  ['fltiers', 'Career soldier', 'Finish every mission tier.', 'flTiers', 3],
  ['flrogue', 'Rogue hunter', 'Kill 15 rogue operators.', 'rogueKills', 15],
);

const flMoney = n => '$' + Math.round(n).toLocaleString('en-US');
const flGame = () => (typeof game !== 'undefined' ? game : null);
const flGunName = k => (WEAPONS[k] ? WEAPONS[k].name : k);

export const Fl = {
  st() {
    const s = World.s;
    if (!s.fl) s.fl = { tier: 0, prog: {}, guns: {}, armory: {}, insured: [], insCd: {}, carry: null, mods: {}, merc: false };
    return s.fl;
  },
  live() { return Op.live(); },
  raidLive() { const g = flGame(); return this.live() && g.raid.active && !g.raid.flTutorial; },

  // ---------------------------------------------------------------- missions
  tier() { return Math.min(this.st().tier, FL_TIERS.length - 1); },
  allDone() { return this.st().tier >= FL_TIERS.length; },
  progress(ctx) {
    if (World.sandbox || this.allDone()) return;
    const f = this.st(), T = FL_TIERS[f.tier];
    for (const [id, text, n, test] of T.list) {
      const k = `${f.tier}:${id}`, v = f.prog[k] || 0;
      if (v >= n || !test(ctx)) continue;
      f.prog[k] = v + 1;
      const g = flGame();
      if (f.prog[k] >= n && g && g.hud) { g.hud.toast(`MISSION DONE: ${text.toUpperCase()}`); Sound.reward(); }
    }
    World.save();
  },
  tierComplete() { const f = this.st(); if (this.allDone()) return false; return FL_TIERS[f.tier].list.every(([id, , n]) => (f.prog[`${f.tier}:${id}`] || 0) >= n); },
  claimTier() {
    if (!this.tierComplete()) return false;
    const f = this.st(), T = FL_TIERS[f.tier], o = Op.st();
    o.cash += T.cash; o.earned += T.points;
    if (T.slot) f.slots = 2;
    if (T.merc) f.freeMerc = true;
    f.tier++; Meta.stat('flTiers');
    World.s.news.unshift(`Mission tier ${T.name} complete. ${T.reward}`);
    World.save(); return true;
  },

  // ---------------------------------------------------------------- gun levels
  gunLevel(k) { const x = this.st().guns[k] || 0; let l = 1; while (l < 5 && x >= FL_GUN_XP[l]) l++; return l; },
  // applied inside weaponDef (Extraction only)
  applyGun(key, d) {
    if (!this.live()) return;
    const l = this.gunLevel(key);
    if (l >= 2) { d.recoilV *= 0.9; d.recoilH *= 0.9; }
    if (l >= 3) { const m = Math.round(d.mag * 1.2); if (d.shellReload) d.reserve += m - d.mag; d.mag = m; }
    if (l >= 4) d.dmg *= 1.08;
    if (l >= 5) { d.reload *= 0.85; if (d.reloadEmpty) d.reloadEmpty *= 0.85; d.adsTime = (d.adsTime || 0.2) * 0.85; d.name = '★ ' + d.name; }
  },
  gunKill(g, key) {
    const f = this.st(), before = this.gunLevel(key);
    f.guns[key] = (f.guns[key] || 0) + 1;
    const after = this.gunLevel(key);
    if (after > before) {
      const P = FL_GUN_PERKS[after - 1];
      g.hud.banner(`${flGunName(key)} LEVEL ${after}`, `${P.name}: ${P.desc}.`, 3); Sound.reward();
      g.arsenal.refit();
      this.progress({ ev: 'gun', level: after });
      if (after >= 5) Meta.best('gunMaster', 1);
    }
  },

  // ---------------------------------------------------------------- contraband and insurance
  slots() { return this.st().slots || 1; },
  canCarry(k) { const f = this.st(); return (f.armory[k] || 0) > 0 || (f.insured.includes(k) && !f.insCd[k]); },
  setCarry(k) { const f = this.st(); f.carry = k && this.canCarry(k) ? k : null; World.save(); },
  insure(k) {
    const f = this.st(), o = Op.st();
    if (!(f.armory[k] > 0) || f.insured.includes(k) || f.insured.length >= this.slots() || o.cash < FL_INSURE_COST) return false;
    o.cash -= FL_INSURE_COST; f.armory[k]--; if (!f.armory[k]) delete f.armory[k]; f.insured.push(k); World.save(); return true;
  },
  // at deploy: the chosen gun goes in your hands; a contraband copy leaves the armory
  deployGun(g) {
    const f = this.st(), raid = g.raid, k = f.carry;
    raid.flCarry = null; raid.flInsured = false;
    if (!k || !this.canCarry(k)) { f.carry = null; return; }
    raid.flInsured = f.insured.includes(k) && !f.insCd[k];
    if (!raid.flInsured) { f.armory[k]--; if (!f.armory[k]) delete f.armory[k]; if (!f.armory[k]) f.carry = null; }
    raid.flCarry = k; raid.fieldGun = k;
    g.arsenal.refit(); g.arsenal.switchWeapon(0);
    const w = g.arsenal.weapons[0]; w.mag = w.def.mag; w.reserve = Math.round(w.def.reserve * 0.55);
    World.save();
  },

  // ---------------------------------------------------------------- modifiers
  mods() { return Object.keys(this.st().mods).filter(k => this.st().mods[k] && FL_MODS[k]); },
  active(id) { const g = flGame(); return !!g && g.raid && g.raid.flMods && g.raid.flMods.includes(id); },
  bonus() { const g = flGame(); if (!g || !g.raid || !g.raid.flMods || !this.live()) return 0; return g.raid.flMods.reduce((a, k) => a + FL_MODS[k].bonus, 0); },
  toggleMod(id) { const f = this.st(); if (!FL_MODS[id]) return; f.mods[id] = !f.mods[id]; World.save(); },

  // ---------------------------------------------------------------- the raid
  setup(g, raid) {
    raid.flMods = []; raid.flRogues = []; raid.flHvt = null; raid.flMerc = null; raid.flRogueT = null; raid.flRad = 0; raid.flTutorial = !!Tutorial.pending;
    if (!this.live()) return;
    const f = this.st();
    // insured guns off cooldown count down a raid
    for (const k of Object.keys(f.insCd)) if (--f.insCd[k] <= 0) delete f.insCd[k];
    if (raid.flTutorial) return;
    raid.flMods = this.mods();
    if (this.active('hardened')) raid.clockBonus += 150;
    if (this.active('hvt')) this.spawnHvt(g, raid);
    // rogues: often one squad from day 3; two when the town is contested
    const squads = this.active('rogues') ? 2 : World.s.day >= 3 && rnd() < 0.5 ? 1 : 0;
    raid.flRogueT = []; for (let i = 0; i < squads; i++) raid.flRogueT.push(rand(70, 130) + i * 90);
    // a merc, hired or free
    if (f.merc || f.freeMerc) {
      const P = g.player, at = g.level.nav.randomWalkableNear(P.pos.x, P.pos.z, 2.5);
      const m = new Ally(g, 'marlow', at.x, at.z, { title: 'MERC' });
      m.merc = true; m.hp = m.maxHp = 230; m.guardTitle = 'MERC'; m.tagState = ''; m.drawTag();
      g.survivors.push(m); raid.flMerc = m; f.merc = false;
    }
    World.save();
  },
  afterStart(g) {
    const raid = g.raid;
    if (!this.live() || !raid.active) return;
    this.deployGun(g);
    if (raid.flMods.length) g.timers.push({ t: 4.6, fn: () => { if (raid.active) g.hud.banner('RAID MODIFIERS', `${raid.flMods.map(k => FL_MODS[k].name).join(' · ')} · +${Math.round(this.bonus() * 100)}% cash`, 3.5); } });
    if (raid.flMerc) g.hud.toast('A MERC IS WITH YOU THIS RAID');
    // blackout: no minimap
    if (!g.flMut) { const m = g.mut.bind(g); g.mut = id => m(id) || (id === 'fog' && Fl.active('blackout')); g.flMut = true; }
  },
  spawnHvt(g, raid) {
    const e = raid.spawnRaider(2, null, null);
    e.hp *= 3; e.maxHp = e.hp; e.hvt = true; e.marked = true; e.noRetreat = true;
    nameTag(e, 'HIGH-VALUE TARGET', 'ARMOURED · CARRYING RARE LOOT', '#ff5a3a');
    for (let i = 0; i < 2; i++) { const q = g.level.nav.randomWalkableNear(e.pos.x, e.pos.z, 4); const x = Foes.spawn(g, q.x, q.z, raid.diff, 1, null); x.patrol = true; }
    raid.flHvt = e;
  },
  spawnRogues(g, raid) {
    const squad = { members: [], pack: {}, dropped: 0, id: raid.flRogues.length };
    const lead = raid.spawnRaider(World.s.day >= 5 ? 2 : 1, [40, 120], null);
    squad.members.push(lead);
    for (let i = 0; i < 2; i++) { const q = g.level.nav.randomWalkableNear(lead.pos.x, lead.pos.z, 3); squad.members.push(Foes.spawn(g, q.x, q.z, raid.diff, 1, null)); }
    for (const e of squad.members) {
      e.rogue = squad; e.hp += 80; e.maxHp = e.hp; e.patrol = true; e.noRetreat = true;
      nameTag(e, 'ROGUE OPERATOR', 'PLATED · LOOTING', '#ff9a1f');
    }
    raid.flRogues.push(squad);
    g.hud.banner('ROGUE OPERATORS', 'A rival squad is in town, cleaning out crates. Their packs fill up as they go.', 3.5);
    Sound.mech(300, 0.5, 0.2);
  },
  updateRogues(g, raid, dt) {
    for (const sq of raid.flRogues) {
      const alive = sq.members.filter(e => !e.dead);
      // the dead drop their share of what the squad has taken, plus their own kit
      for (const e of sq.members) {
        if (!e.dead || e.flDropped) continue;
        e.flDropped = true;
        const loot = { plate: 1 }, keys = Object.keys(sq.pack), share = Math.max(1, Math.ceil(bagCount(sq.pack) / Math.max(1, alive.length + 1)));
        for (let i = 0; i < share && keys.length; i++) { const k = pick(keys); bagAdd(loot, k); if (!--sq.pack[k]) { delete sq.pack[k]; keys.splice(keys.indexOf(k), 1); } }
        if (rnd() < 0.4) bagAdd(loot, 'key');
        raid.crates.push(new LootCrate(g, e.pos.x + 0.4, e.pos.z, loot, { kind: 'bag', label: 'ROGUE OPERATOR PACK', yaw: rand(0, TAU) }));
        Op.earn(raid, 400, 'ROGUE');
        Meta.stat('rogueKills');
      }
      if (!alive.length) { if (!sq.wiped) { sq.wiped = true; g.hud.banner('ROGUE SQUAD WIPED', 'Their packs are on the ground.', 3); Sound.reward(); this.progress({ ev: 'wipe' }); } continue; }
      // the squad looks for the nearest crate nobody has opened, and empties it
      sq.lootT = (sq.lootT || 0) - dt;
      const lead = alive[0];
      if (sq.lootT <= 0) {
        sq.lootT = 2;
        let best = null, bd = 1e9;
        for (const c of raid.crates) {
          if (c.opened || c.owner || c.isCache || c.opTags || c.pos.y > 1 || c.locked) continue;
          const d = c.pos.distanceTo(lead.pos); if (d < bd) { bd = d; best = c; }
        }
        sq.target = best;
        for (const e of alive) if (best && e.state !== 'combat' && e.alertT <= 0) { e.investT = 6; e.investPos.set(best.pos.x + rand(-1.5, 1.5), 0, best.pos.z + rand(-1.5, 1.5)); }
      }
      const c = sq.target;
      if (c && !c.opened && alive.some(e => e.pos.distanceTo(c.pos) < 2.4)) {
        const got = {}; for (const [k, n] of Object.entries(c.loot)) bagAdd(got, k, n);
        c.loot = {}; c.take({});
        for (const [k, n] of Object.entries(got)) bagAdd(sq.pack, k, n);
        sq.target = null; sq.lootT = 0;
        if (c.pos.distanceTo(g.player.pos) < 45) g.hud.feed('<span class="foe">ROGUES</span> <span class="wpn">looted</span> a crate nearby');
      }
    }
  },
  updateRadiation(g, raid, dt) {
    if (!this.active('radiation')) return;
    const t = raid.time;
    if (t >= 330 && !raid.flRadWarn) { raid.flRadWarn = true; g.hud.banner('RADIATION STORM', 'It hits at 7:00. Be on an exfil flare, or be gone.', 4); Sound.mech(220, 0.7, 0.3); }
    if (t < 420) return;
    if (!raid.flRadOn) { raid.flRadOn = true; g.hud.banner('RADIATION', 'Only the exfil flares are safe now.', 3); }
    const P = g.player;
    if (P.dead || raid.zones.some(z => z.inside(P.pos))) return;
    raid.flRad += dt;
    if (raid.flRad >= 1) { raid.flRad -= 1; P.damage(4, P.pos); }
  },
  update(g, dt) {
    const raid = g.raid;
    if (!this.raidLive() || g.state !== 'playing') return;
    if (raid.flRogueT) for (let i = raid.flRogueT.length - 1; i >= 0; i--) if (raid.time >= raid.flRogueT[i]) { raid.flRogueT.splice(i, 1); this.spawnRogues(g, raid); }
    this.updateRogues(g, raid, dt);
    this.updateRadiation(g, raid, dt);
    const h = raid.flHvt;
    if (h && h.dead && !h.flDropped) {
      h.flDropped = true;
      const loot = richLoot(3), u = pickUnique(); bagAdd(loot, u || 'watch'); bagAdd(loot, 'plate');
      raid.crates.push(new LootCrate(g, h.pos.x + 0.5, h.pos.z, loot, { kind: 'bag', label: 'HIGH-VALUE PACK', marked: true, yaw: rand(0, TAU) }));
      Op.earn(raid, 2000, 'HVT'); g.hud.banner('HIGH-VALUE TARGET DOWN', 'His pack is marked on your map.', 3.5); Sound.reward();
    }
  },
  hudText(raid) {
    const parts = [];
    if (raid.flMods && raid.flMods.length) parts.push(raid.flMods.map(k => FL_MODS[k].name.toUpperCase()).join(' · '));
    if (this.active('radiation')) { const left = 420 - raid.time; parts.push(left > 0 ? `RADIATION IN ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : '<span class="warnTxt">RADIATION: GET TO A FLARE</span>'); }
    if (raid.flMerc) parts.push(raid.flMerc.dead ? 'MERC DOWN' : 'MERC WITH YOU');
    return parts.join('<br>');
  },

  // ---------------------------------------------------------------- end of a raid
  onExtract(g, raid) {
    const f = this.st(), k = raid.fieldGun;
    const contraband = !!k && (raid.flCarry === k);
    // whatever gun you walk out with goes in the armory (an insured one is already yours)
    if (k && !(raid.flInsured && raid.flCarry === k)) { f.armory[k] = (f.armory[k] || 0) + 1; g.hud.toast(`${flGunName(k).toUpperCase()} ADDED TO YOUR ARMORY`); }
    this.progress({ ev: 'extract', cash: raid.cash || 0, mods: (raid.flMods || []).length, merc: !!(raid.flMerc && !raid.flMerc.dead), night: !!raid.night, contraband });
  },
  onDeath(raid) {
    const f = this.st(), k = raid.fieldGun;
    if (k && raid.flInsured && raid.flCarry === k) { f.insCd[k] = 2; this.lastLoss = `Your insured ${flGunName(k)} is lost; it comes back in 2 raids.`; }
    else if (k) this.lastLoss = `The ${flGunName(k)} in your hands is lost.`;
    else this.lastLoss = '';
    if (f.carry && !this.canCarry(f.carry)) f.carry = null;
  },

  // ---------------------------------------------------------------- safehouse
  render() {
    const f = this.st(), o = Op.st();
    // missions
    let ms;
    if (this.allDone()) ms = '<p class="goText">Every mission tier is done. You\'re a legend in Al-Qasr.</p>';
    else {
      const T = FL_TIERS[f.tier];
      const rows = T.list.map(([id, text, n]) => { const v = Math.min(n, f.prog[`${f.tier}:${id}`] || 0); return `<li class="${v >= n ? 'cDone' : ''}"><b>${escHtml(text)}</b> <span class="dl">${v}/${n}</span></li>`; }).join('');
      ms = `<div class="hint">Tier ${f.tier + 1} of ${FL_TIERS.length}: <b>${T.name}</b>. ${T.reward}</div><ul class="jobs contracts">${rows}</ul>${this.tierComplete() ? '<button class="small" data-fltier="1">CLAIM TIER REWARD</button>' : ''}`;
    }
    // modifiers
    const mods = Object.entries(FL_MODS).map(([id, M]) => `<label class="flMod ${f.mods[id] ? 'on' : ''}"><input type="checkbox" data-flmod="${id}" ${f.mods[id] ? 'checked' : ''}> <b>${M.name}</b> <span class="dl">+${Math.round(M.bonus * 100)}% · ${escHtml(M.desc)}</span></label>`).join('');
    const tot = Object.keys(FL_MODS).filter(k => f.mods[k]).reduce((a, k) => a + FL_MODS[k].bonus, 0);
    // armory
    const owned = new Set([...Object.keys(f.armory), ...f.insured]);
    const guns = [...owned].map(k => {
      const ins = f.insured.includes(k), cd = f.insCd[k], n = f.armory[k] || 0, sel = f.carry === k;
      const can = this.canCarry(k), canIns = !ins && n > 0 && f.insured.length < this.slots() && o.cash >= FL_INSURE_COST;
      return `<div class="invRow"><span><b>${flGunName(k)}</b> ${ins ? `<i class="uniq">INSURED${cd ? ` · BACK IN ${cd} RAID${cd > 1 ? 'S' : ''}` : ''}</i>` : ''} <span class="dl">${n ? `${n} contraband` : ''}</span></span>
        <div>${can ? `<button class="small${sel ? '' : ' ghost'}" data-flcarry="${sel ? '' : k}">${sel ? 'TAKING IT ✓' : 'TAKE IN'}</button>` : ''}${!ins && n ? ` <button class="small ghost" data-flinsure="${k}" ${canIns ? '' : 'disabled'}>INSURE ${flMoney(FL_INSURE_COST)}</button>` : ''}</div></div>`;
    }).join('') || '<div class="hint">Empty. Guns you take off dead specialists (snipers, heavies, rushers, warlords) and carry out end up here.</div>';
    // gun levels
    const levels = Object.keys(WEAPONS).map(k => { const l = this.gunLevel(k), x = f.guns[k] || 0, next = FL_GUN_XP[l]; return `<span class="flGun"><b>${flGunName(k)}</b> L${l}${l < 5 ? ` · ${x}/${next}` : ' ★'}</span>`; }).join('');
    const mercBtn = f.freeMerc ? '<span class="maxed">A MERC COMES FREE EVERY RAID</span>' : f.merc ? '<span class="maxed">MERC HIRED FOR THE NEXT RAID</span>' : `<button class="small${o.cash >= FL_MERC_COST ? '' : ' ghost'}" data-flmerc="1" ${o.cash >= FL_MERC_COST ? '' : 'disabled'}>HIRE A MERC ${flMoney(FL_MERC_COST)}</button>`;
    return `<div class="workshop flFront">
      <h3>MISSIONS <span>three tiers of five</span></h3>${ms}
      <h3>RAID MODIFIERS <span>next raid · ${tot ? `+${Math.round(tot * 100)}% cash, +${Math.round(tot * 50)}% XP` : 'none on'}</span></h3><div class="flMods">${mods}</div>
      <h3>ARMORY <span>${f.insured.length}/${this.slots()} insurance slot${this.slots() > 1 ? 's' : ''} · ${flMoney(o.cash)} banked</span></h3>
      <div class="hint">Take a contraband gun in as your main gun. If you die it's gone, unless it's insured: then it's back after two raids.</div>${guns}
      <h3>GUN LEVELS <span>each gun levels with its own kills: ${FL_GUN_PERKS.slice(1).map(p => p.name).join(' → ')}</span></h3><div class="flGuns">${levels}</div>
      <h3>MERCS</h3><div class="opRow">${mercBtn} <span class="dl">A hired gun follows you for one raid and fights anything that shoots at you.</span></div>
    </div>`;
  },
};

// ------------------------------------------------------------------ wiring
WEAPON_HOOKS.push((key, d) => Fl.applyGun(key, d));
// modifiers pay more cash and XP
{
  const cm = Op.cashMult;
  Op.cashMult = function () { return cm.call(this) * (1 + Fl.bonus()); };
  const give = Perks.give;
  Perks.give = function (n, why) { return give.call(this, Fl.raidLive() ? n * (1 + Fl.bonus() / 2) : n, why); };
}
// mercs aren't anybody's people: shooting or losing one isn't news in town
{
  const R = Raid.prototype, att = R.onSurvivorAttacked, kld = R.onSurvivorKilled, ext = R.extract, die = R.onDeath;
  R.onSurvivorAttacked = function (sv) { if (sv.merc) return; att.call(this, sv); };
  R.onSurvivorKilled = function (sv) { if (sv.merc) { this.g.hud.feed('<span class="you">MERC</span> <span class="wpn">down</span>'); return; } kld.call(this, sv); };
  R.extract = function () { if (Fl.live() && this.active) Fl.onExtract(this.g, this); ext.call(this); };
  R.onDeath = function () { if (Fl.live()) Fl.onDeath(this); die.call(this); };
  const allyDied = Missions.onAllyDied;
  Missions.onAllyDied = function (raid, a) { if (a.merc) { raid.g.hud.banner('MERC DOWN', 'Your hired gun is dead.', 2.5); return; } allyDied.call(this, raid, a); };
}
Bus.on('raidStart', (g, raid) => Fl.setup(g, raid));
Bus.on('start', (g, mode) => { if (mode === 'raid') Fl.afterStart(g); });
// blackout: always night (the map is built before the raid starts)
Bus.on('map', (g) => { if (g.mapOpts && g.mapOpts.power && !g.daily && !World.sandbox && Fl.st().mods.blackout && !Tutorial.shouldRun()) g.nightRaid = true; });
Bus.on('kill', (g, e, head, weapon) => {
  if (g.mode !== 'raid' || !Fl.live() || e.isDog) return;
  const w = g.arsenal.w, gun = w && weapon === w.def.name ? w.key : null;
  if (gun) Fl.gunKill(g, gun);
  Fl.progress({ ev: 'kill', head, tier: e.tier || 0, rogue: !!e.rogue, hvt: !!e.hvt, gun });
});
Bus.on('opContract', (g, kind) => Fl.progress({ ev: 'contract', kind }));
Bus.on('update', (g, dt) => { if (g.mode === 'raid' && g.raid.active) Fl.update(g, dt); });
// the HUD: under the operator line
Bus.on('frame', (g) => {
  const el = Fl.hudEl || (Fl.hudEl = document.getElementById('flHud'));
  if (!el) return;
  const txt = g.mode === 'raid' && g.raid.active && Fl.live() && g.state !== 'menu' && g.state !== 'hub' ? Fl.hudText(g.raid) : '';
  if (txt !== Fl.hudTxt) { Fl.hudTxt = txt; el.innerHTML = txt; el.style.display = txt ? '' : 'none'; }
});
Bus.on('hubExtras', (g, out) => { if (!World.sandbox) out.html += Fl.render(); });
// the death report says what happened to the gun
{
  const html = Debrief.html;
  Debrief.html = function (g, how) { const h = html.call(this, g, how); return how === 'death' && g.mode === 'raid' && !g.daily && Fl.live() && Fl.lastLoss ? h + `<p class="goText">${escHtml(Fl.lastLoss)}</p>` : h; };
}
if (typeof document !== 'undefined') {
  const hub = document.getElementById('hubBody');
  const rerender = () => { const ov = hub.closest('.overlay'), y = ov ? ov.scrollTop : 0; renderHub(flGame()); if (ov) ov.scrollTop = y; };
  if (hub) {
    hub.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-fltier],[data-flcarry],[data-flinsure],[data-flmerc]'); if (!b) return;
      const d = b.dataset;
      if (d.fltier) { if (Fl.claimTier()) Sound.reward(); }
      else if (d.flinsure) { if (Fl.insure(d.flinsure)) Sound.reward(); }
      else if (d.flmerc) { const o = Op.st(); if (o.cash >= FL_MERC_COST && !Fl.st().merc) { o.cash -= FL_MERC_COST; Fl.st().merc = true; World.save(); Sound.reward(); } }
      else Fl.setCarry(d.flcarry || null);
      rerender();
    });
    hub.addEventListener('change', (ev) => { const t = ev.target.closest('[data-flmod]'); if (!t) return; Fl.toggleMod(t.dataset.flmod); rerender(); });
  }
}
