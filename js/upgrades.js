import './progress.js';   // load order: see main.js
import { pick } from './util.js';
import { Sound } from './audio.js';
import { WEAPONS, weaponDef } from './weapons.js';
import { BAG_SIZE, ITEMS, World, bagAdd, bagTake } from './world.js';
import { Perks } from './progress.js';
import { IS_TOUCH } from './touch.js';
import { Pad } from './gamepad.js';
// Safehouse upgrades bought with stash items (Extraction only). Levels live in World.s.upgrades
// and survive death; NEW WORLD resets them.

export const UPGRADES = {
  // ---- stash house ----
  S1: { group: 'stash', name: 'Workbench', levels: [
    { cost: { scrap: 6, radio: 1 }, desc: 'Unlocks weapon attachments, Mk II guns and the SMG' },
    { cost: { scrap: 10, fuel: 2, watch: 1 }, desc: 'Unlocks Mk III guns and the Marksman rifle' },
  ] },
  S2: { group: 'stash', name: 'Med cabinet', levels: [
    { cost: { scrap: 4, antibiotics: 1 }, desc: 'Take up to 3 medkits from your stash into a raid' },
    { cost: { scrap: 6, antibiotics: 2 }, desc: 'Take up to 4 medkits into a raid' },
  ] },
  S3: { group: 'stash', name: 'Radio room', levels: [
    { cost: { radio: 3, scrap: 4 }, desc: 'The two richest crates are marked on your map when a raid starts' },
    { cost: { radio: 4, watch: 1 }, desc: 'Enforcers and Elites always show on your minimap' },
  ] },
  S4: { group: 'stash', name: 'Kitchen', levels: [
    { cost: { scrap: 5, food: 2 }, desc: 'Eat 1 Canned Food before a raid for +25 max health that raid' },
  ] },
  S5: { group: 'stash', name: 'Generator', levels: [
    { cost: { fuel: 3, scrap: 6 }, desc: '+1 Scrap in your stash every day' },
  ] },
  // ---- player ----
  P1: { group: 'player', name: 'Bigger backpack', levels: [
    { cost: { scrap: 8, food: 1 }, desc: 'Bag holds 18 items' },
    { cost: { scrap: 12, watch: 1 }, desc: 'Bag holds 22 items' },
  ] },
  P2: { group: 'player', name: 'Body armour', levels: [
    { cost: { scrap: 8, medkit: 1 }, desc: 'Max health 115' },
    { cost: { scrap: 12, antibiotics: 2 }, desc: 'Max health 130' },
  ] },
  P3: { group: 'player', name: 'Running shoes', levels: [
    { cost: { scrap: 6, food: 1 }, desc: 'Move and sprint 5% faster' },
    { cost: { scrap: 10, watch: 1 }, desc: 'Move and sprint 10% faster' },
  ] },
  P4: { group: 'player', name: 'Secure pouch', levels: [
    { cost: { scrap: 6, watch: 1 }, desc: 'If you die, your most valuable item is kept' },
    { cost: { watch: 2, antibiotics: 1 }, desc: 'If you die, your 2 most valuable items are kept' },
  ] },
  P5: { group: 'player', name: 'Signal beacon', levels: [
    { cost: { radio: 2, scrap: 4 }, desc: 'Extraction takes 10 s instead of 15 s' },
    { cost: { radio: 3, scrap: 6, watch: 1 }, desc: 'Extraction takes 7 s' },
  ] },
  // ---- weapons (need the workbench) ----
  W1: { group: 'weapons', name: 'Red-dot sight', levels: [
    { cost: { scrap: 4, radio: 1 }, req: ['S1', 1], desc: 'Carbine and SMG: dot sight, tighter aim down sights' },
  ] },
  W2: { group: 'weapons', name: 'Extended magazines', levels: [
    { cost: { scrap: 6, fuel: 1 }, req: ['S1', 1], desc: '+50% magazine size on every gun' },
  ] },
  W3: { group: 'weapons', name: 'Compensator', levels: [
    { cost: { scrap: 5 }, req: ['S1', 1], desc: 'Main gun: 30% less recoil' },
  ] },
  W4: { group: 'weapons', name: 'Foregrip', levels: [
    { cost: { scrap: 5, food: 1 }, req: ['S1', 1], desc: 'Main gun and shotgun: 25% less hip-fire spread, faster aiming' },
  ] },
  W5: { group: 'weapons', name: 'Choke', levels: [
    { cost: { scrap: 4 }, req: ['S1', 1], desc: 'Shotgun: tighter spread, longer effective range' },
  ] },
  G1: { group: 'weapons', name: 'Gun upgrade', levels: [
    { cost: { scrap: 8, radio: 1 }, req: ['S1', 1], desc: 'Mk II: +12% damage on every gun' },
    { cost: { scrap: 10, watch: 1, antibiotics: 1 }, req: ['S1', 2], desc: 'Mk III: +24% damage on every gun' },
  ] },
  G2: { group: 'weapons', name: 'SMG', levels: [
    { cost: { scrap: 10, radio: 2 }, req: ['S1', 1], desc: 'New main gun: very fast fire, strong up close' },
  ] },
  G3: { group: 'weapons', name: 'Marksman rifle', levels: [
    { cost: { scrap: 12, watch: 2 }, req: ['S1', 2], desc: 'New main gun: scoped, semi-auto, two headshots drop an Elite' },
  ] },
  W6: { group: 'weapons', name: 'Suppressor', levels: [
    { cost: { scrap: 6, radio: 1 }, req: ['S1', 1], kit: 'kit_sup', desc: 'Main gun (not the LMG) and pistol: raiders only hear a shot within 11 m instead of 45 m. Slightly shorter range.' },
  ] },
  G4: { group: 'weapons', name: 'Light machine gun', levels: [
    { cost: { scrap: 14, fuel: 3, gunparts: 2 }, req: ['S1', 2], desc: 'New main gun: 100-round belt, heavy, slow to reload. You move 10% slower carrying it.' },
  ] },
  G5: { group: 'weapons', name: 'Bolt-action rifle', levels: [
    { cost: { scrap: 12, watch: 2, gunparts: 2 }, req: ['S1', 2], desc: 'New main gun: 150 damage a round, long scope, one shot between each pull of the bolt.' },
  ] },
};
// attachment kits found in the field build their upgrade for nothing else
UPGRADES.W1.levels[0].kit = 'kit_optic'; UPGRADES.W2.levels[0].kit = 'kit_mag'; UPGRADES.W4.levels[0].kit = 'kit_grip';
export const UPGRADE_GROUPS = [['stash', 'STASH HOUSE'], ['player', 'PLAYER'], ['weapons', 'WEAPONS']];
export const PRIMARIES = { rifle: null, smg: 'G2', dmr: 'G3', lmg: 'G4', sniper: 'G5' };
export const GUN_UPGRADE = { G2: 'smg', G3: 'dmr', G4: 'lmg', G5: 'sniper' }; // main gun -> upgrade that unlocks it

export const Upg = {
  // Survival runs keep their own upgrades (earned per wave); everything else uses the safehouse's
  st() {
    if (typeof game !== 'undefined' && game && game.mode === 'survival' && game.survUpg) return game.survUpg;
    const s = World.s; if (!s.upgrades) s.upgrades = {}; return s.upgrades;
  },
  survival() { return typeof game !== 'undefined' && game && game.mode === 'survival'; },
  lvl(id) { return this.st()[id] || 0; },
  max(id) { return UPGRADES[id].levels.length; },
  next(id) { return UPGRADES[id].levels[this.lvl(id)] || null; },
  // why the next level can't be bought, or '' if it can
  blocker(id) {
    const L = this.next(id);
    if (!L) return 'MAXED';
    const stash = World.s.stash;
    if (L.kit && (stash[L.kit] || 0) > 0) return '';     // a kit needs no workbench and no parts
    if (L.req && this.lvl(L.req[0]) < L.req[1]) return `Needs ${UPGRADES[L.req[0]].name}${L.req[1] > 1 ? ' L' + L.req[1] : ''}`;
    if (Object.entries(L.cost).some(([k, n]) => (stash[k] || 0) < n)) return 'Not enough items';
    return '';
  },
  usesKit(id) { const L = this.next(id); return !!(L && L.kit && (World.s.stash[L.kit] || 0) > 0); },
  buy(id) {
    if (this.blocker(id)) return false;
    const L = this.next(id);
    if (this.usesKit(id)) bagTake(World.s.stash, L.kit);
    else for (const [k, n] of Object.entries(L.cost)) bagTake(World.s.stash, k, n);
    this.st()[id] = this.lvl(id) + 1;
    World.save();
    return true;
  },

  // everything still to pay for every upgrade not yet bought (safehouse upgrades)
  remainingCost() {
    const need = {}, st = World.s.upgrades || {};
    for (const [id, U] of Object.entries(UPGRADES)) for (const L of U.levels.slice(st[id] || 0)) for (const [k, n] of Object.entries(L.cost)) bagAdd(need, k, n);
    return need;
  },
  // cheat: top the stash up to exactly what the remaining upgrades cost
  grantRemaining() {
    const need = this.remainingCost(), stash = World.s.stash, added = {};
    for (const [k, n] of Object.entries(need)) { const short = n - (stash[k] || 0); if (short > 0) { bagAdd(stash, k, short); bagAdd(added, k, short); } }
    World.save();
    return { need, added };
  },

  // ---- effects (callers only use these in Extraction) ----
  bagSize() { return BAG_SIZE + 4 * this.lvl('P1') + Perks.val('bag'); },
  maxHealth(meal) { return 100 + 15 * this.lvl('P2') + (meal ? 25 : 0) + Perks.val('health'); },
  speedMult() { return 1 + 0.05 * this.lvl('P3'); },
  extractTime() { return [15, 10, 7][this.lvl('P5')]; },
  medsCarry() { return 2 + this.lvl('S2'); },
  pouch() { return this.lvl('P4'); },
  primary() {
    if (this.survival()) return game.survPrimary || 'rifle';
    // a gun picked up off a dead raider is yours until the raid ends
    if (typeof game !== 'undefined' && game && game.mode === 'raid' && game.raid && game.raid.fieldGun) return game.raid.fieldGun;
    const p = World.s.primary || 'rifle'; return PRIMARIES[p] === undefined || (PRIMARIES[p] && !this.lvl(PRIMARIES[p])) ? 'rifle' : p;
  },

  // Survival: after each cleared wave, one random upgrade (no costs, no workbench needed).
  // Only upgrades that matter in Survival are in the pool. A new gun becomes the main gun.
  SURVIVAL_POOL: ['P2', 'P3', 'W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'G1', 'G2', 'G3', 'G4', 'G5'],
  // Survival: take the offered gun as the new main gun
  takeGunOffer(g) {
    if (!g.gunOffer) return;
    const from = weaponDef(g.survPrimary, true).name;
    g.survPrimary = g.gunOffer; g.gunOffer = null;
    g.arsenal.refit(); g.arsenal.switchWeapon(0);
    g.hud.popup(`${weaponDef(g.survPrimary, true).name} EQUIPPED (${from} DROPPED)`, 'bonus');
    Sound.mech(1500, 0.5, 0.1);
  },
  grantRandomSurvival(g) {
    const open = this.SURVIVAL_POOL.filter(id => (g.survUpg[id] || 0) < this.max(id) && !(id === 'W1' && (g.survPrimary === 'dmr' || g.survPrimary === 'sniper')));
    if (!open.length) {   // everything maxed: a refill instead
      for (const w of g.arsenal.weapons) w.reserve = w.def.maxReserve;
      g.arsenal.nades = { frag: 4, smoke: 2, flash: 2 }; g.hud.ammoDirty = true;
      return { name: 'Full resupply', desc: 'Every upgrade is maxed. Ammo and frags refilled.' };
    }
    const id = pick(open), lv = (g.survUpg[id] || 0) + 1, U = UPGRADES[id];
    g.survUpg[id] = lv;
    // a new gun is an offer: take it (E / USE) before the next wave starts, or keep yours
    const gun = GUN_UPGRADE[id] || null;
    if (gun) {
      g.gunOffer = gun;
      return { title: `NEW GUN: ${WEAPONS[gun].name}`, desc: `${Pad.active ? 'Press X' : IS_TOUCH ? 'Tap USE' : 'Press E'} before the next wave to swap it for your ${weaponDef(g.survPrimary, true).name}, or ignore it to keep yours.` };
    }
    const P = g.player, oldMax = P.maxHealth;
    P.maxHealth = this.maxHealth(false); P.speedMult = this.speedMult();
    P.health = Math.min(P.maxHealth, P.health + (P.maxHealth - oldMax));
    g.arsenal.refit();
    return { name: U.levels.length > 1 ? `${U.name} ${lv}` : U.name, desc: U.levels[lv - 1].desc.replace(/^Mk I+: /, '') };
  },
};

// bag size for the current mode
export function bagLimit() { return typeof game !== 'undefined' && game.mode === 'raid' ? Upg.bagSize() : BAG_SIZE; }

// ---- safehouse WORKSHOP section (rendered inside the hub) ----
export const costText = (cost) => Object.entries(cost).map(([k, n]) => {
  const have = World.s.stash[k] || 0;
  return `<span class="${have >= n ? 'ok' : 'short'}">${n} ${ITEMS[k].name}</span>`;
}).join(' · ');
export const kitText = (L) => L.kit ? ` <span class="${(World.s.stash[L.kit] || 0) > 0 ? 'ok' : 'dimTxt'}">or 1 ${ITEMS[L.kit].name}</span>` : '';

export function renderWorkshop() {
  const s = World.s;
  const groups = UPGRADE_GROUPS.map(([g, title]) => {
    const cards = Object.entries(UPGRADES).filter(([, U]) => U.group === g).map(([id, U]) => {
      const lv = Upg.lvl(id), mx = Upg.max(id), L = Upg.next(id), why = Upg.blocker(id);
      const pips = mx > 1 ? `<span class="pips">${'<i class="on"></i>'.repeat(lv)}${'<i></i>'.repeat(mx - lv)}</span>` : '';
      const now = lv ? `<div class="upNow">✔ ${U.levels[lv - 1].desc}</div>` : '';
      const nxt = L ? `<div class="upNext">${lv ? 'Next: ' : ''}${L.desc}</div><div class="upCost">${costText(L.cost)}${kitText(L)}</div>` : '';
      const btn = L ? `<button class="small${why ? ' ghost' : ''}" data-buy="${id}" ${why ? 'disabled' : ''}>${why || (Upg.usesKit(id) ? 'FIT THE KIT' : lv ? 'UPGRADE' : 'BUILD')}</button>` : '<span class="maxed">MAXED</span>';
      return `<div class="upCard ${lv >= mx ? 'done' : ''}"><div class="upHead"><b>${U.name}</b>${pips}</div>${now}${nxt}<div class="upAct">${btn}</div></div>`;
    }).join('');
    return `<h3>${title}</h3><div class="upGrid">${cards}</div>`;
  }).join('');
  // loadout: main gun + kitchen meal
  const guns = Object.entries(PRIMARIES).filter(([, u]) => !u || Upg.lvl(u))
    .map(([k]) => `<button class="small ${Upg.primary() === k ? '' : 'ghost'}" data-primary="${k}">${weaponDef(k, true).name}</button>`).join('');
  const meal = Upg.lvl('S4') ? `<label class="meal"><input type="checkbox" data-meal ${s.meal ? 'checked' : ''}> Eat before deploying (1 Canned Food, +25 max health) · ${s.stash.food || 0} in stash</label>` : '';
  // where and when to raid
  const harbourOpen = s.extracted >= 2, refineryOpen = s.extracted >= 4, nightOpen = s.extracted >= 1, dest = World.dest(), night = nightOpen && !!s.night;
  const btn = (attr, val, label, on, open, why) => `<button class="small ${on ? '' : 'ghost'}" ${attr}="${val}" ${open ? '' : `disabled title="${why}"`}>${label}${open ? '' : ' 🔒'}</button>`;
  const where = `<div class="loadout"><span>DESTINATION</span>${btn('data-dest', 'town', 'AL-QASR TOWN', dest === 'town', true)}${btn('data-dest', 'harbour', 'HARBOUR', dest === 'harbour', harbourOpen, 'Extract twice to find the way to the harbour')}${btn('data-dest', 'refinery', 'REFINERY', dest === 'refinery', refineryOpen, 'Extract four times to hear about the refinery')}
    <span style="margin-left:14px">TIME</span>${btn('data-night', '0', 'DAY', !night, true)}${btn('data-night', '1', 'NIGHT', night, nightOpen, 'Extract once first')}</div>
    <div class="hint" style="margin-top:4px">${dest === 'harbour' ? 'Harbour: Sable\'s Dockers, the radio tower, fuel and parts in the stacks. Tougher raiders. Tower parts come with you from your stash.' : dest === 'refinery' ? 'Refinery: Okoro\'s Stillmen, storage tanks, pipe racks and a lot of fuel drums. Fuel and gun parts in the crates; the hardest raiders.' : 'Town: Marlow, Ines, Tamsin the gunsmith, old Haddad at the well, and the Rust Dogs.'} ${night ? 'Night: fewer raiders but tougher ones, they see less far, and crates hold more.' : ''}${harbourOpen ? '' : ' The harbour opens after 2 extractions.'}</div>`;
  return `<div class="workshop"><h3>NEXT RAID</h3>${where}<h3>LOADOUT</h3><div class="loadout"><span>MAIN GUN</span>${guns}</div>${meal}${groups}</div>`;
}
