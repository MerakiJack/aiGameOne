import './nemesis.js';   // load order: see main.js
import { Bus, pick } from './util.js';
import { Sound } from './audio.js';
import { ITEMS, NPCS, World, bagAdd, bagCount, bagTake, bagValue } from './world.js';
import { Meta } from './progress.js';
import { bagLimit } from './upgrades.js';
import { Raid } from './raid.js';
import { Coop } from './coop.js';
import { IS_TOUCH } from './touch.js';
// Looting: searching a container takes time, and you choose what to carry.
// Opening a crate, a body's pack or a dropped bag brings up a screen beside the world (the raid
// keeps running: raiders can walk up on you). Its contents show up one item at a time, faster for
// cheap things and slower for valuable ones. Take items one at a time or all at once, best first,
// and leave anything from your bag in the container to make room. What has been searched stays
// searched, so coming back to a container is instant.

// seconds to find one item: a little longer the more it's worth
export const LOOT_SEARCH = { base: 0.4, perValue: 0.12, max: 1.4 };
export const searchTime = (k) => Math.min(LOOT_SEARCH.max, LOOT_SEARCH.base + LOOT_SEARCH.perValue * (ITEMS[k] ? ITEMS[k].value : 1));

export const Loot = {
  c: null, raid: null, theft: false,
  // tests and the co-op guest use the old one-press take-all (see the Raid.interact wrapper below)
  instant: false,

  // ---------------------------------------------------------------- the container
  // what has been found so far: never more than what's actually in there (rogues may have emptied it)
  found(c) {
    const f = c.found || (c.found = {});
    for (const k of Object.keys(f)) { f[k] = Math.min(f[k], c.loot[k] || 0); if (!f[k]) delete f[k]; }
    return f;
  },
  hidden(c) { const f = this.found(c); return Object.entries(c.loot).reduce((a, [k, n]) => a + Math.max(0, n - (f[k] || 0)), 0); },
  // the next item to turn up: any one of the units still hidden
  next(c) {
    if (c.nextK && (c.loot[c.nextK] || 0) > (this.found(c)[c.nextK] || 0)) return c.nextK;
    const f = this.found(c), left = [];
    for (const [k, n] of Object.entries(c.loot)) for (let i = f[k] || 0; i < n; i++) left.push(k);
    c.nextK = left.length ? pick(left) : null; c.searchT = 0;
    return c.nextK;
  },
  setOpened(c, opened) {
    if (c.opened === opened) return;
    c.opened = opened;
    if (opened) { c.marked = false; c.lid.material = c.mats.dim; c.lid.position.y += 0.25; c.lid.rotation.x = -0.9; }
    else { c.lid.material = c.mats.stripe; c.lid.position.y -= 0.25; c.lid.rotation.x = 0; }
  },

  // ---------------------------------------------------------------- open and close
  open(g, raid, t) {
    const c = t.c;
    if (g.state !== 'playing' || g.looting || g.player.dead) return;
    if (c.locked) { if (!bagTake(raid.bag, 'key')) return; c.locked = false; g.hud.popup('UNLOCKED', 'bonus'); Sound.mech(700, 0.6, 0.2); }
    // your own bags hold no surprises
    if (c.dropped || c.lostGear) c.found = Object.assign({}, c.loot);
    this.c = c; this.raid = raid; this.theft = !!t.theft; this.sig = '';
    g.looting = true;
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.touch) g.touch.reset();
    g.input.keys.clear(); g.input.mouse.fill(false);
    document.getElementById('lootScreen').classList.add('show');
    Sound.mech(1100, 0.35, 0.06);
    this.render();
  },
  close(g) {
    if (!g.looting) return;
    g.looting = false; this.c = null;
    document.getElementById('lootScreen').classList.remove('show');
    g.input.keys.clear(); g.input.mouse.fill(false);
    if (g.state === 'playing') g.requestLock();
  },

  // ---------------------------------------------------------------- moving items
  take(g, k) {
    const c = this.c, raid = this.raid;
    if (!c || !(this.found(c)[k] > 0)) return false;
    if (bagCount(raid.bag) >= bagLimit()) { g.hud.popup('BAG FULL', 'warn'); Sound.mech(300, 0.3, 0.1); return false; }
    if (this.theft) { raid.theft(c.owner); this.theft = false; }
    c.loot[k]--; c.found[k]--; if (!c.loot[k]) delete c.loot[k]; if (!c.found[k]) delete c.found[k];
    bagAdd(raid.bag, k);
    c.touched = true;
    // the crate counts as looted once (stats, XP, cash): putting things back and taking them again pays nothing
    if (!c.counted) { c.counted = true; Bus.emit('loot', g, c, { [k]: 1 }); }
    else if (ITEMS[k].unique) { Meta.distinct('uniques', k); World.s.found[k] = true; }
    if (ITEMS[k].unique) g.hud.banner(ITEMS[k].name.toUpperCase(), `One of a kind. ${NPCS[ITEMS[k].wants] ? NPCS[ITEMS[k].wants].name + ' would want to see this.' : ''}`, 4);
    g.hud.popup(`+1 ${ITEMS[k].name.toUpperCase()}`, 'ammo');
    Sound.mech(1600, 0.4, 0.06);
    if (!bagCount(c.loot)) {
      this.setOpened(c, true);
      if (c.isCache) { World.s.cacheLooted = true; World.save(); }
      if (c.lostGear) { World.s.lostGear = null; World.save(); }
    }
    g.hud.ammoDirty = true;
    return true;
  },
  // everything found so far, most valuable first, until the bag is full
  takeAll(g) {
    const c = this.c; if (!c) return 0;
    let n = 0;
    for (;;) {
      const f = this.found(c), best = Object.keys(f).sort((a, b) => ITEMS[b].value - ITEMS[a].value)[0];
      if (!best || bagCount(this.raid.bag) >= bagLimit() || !this.take(g, best)) break;
      n++;
    }
    return n;
  },
  // leave something from your bag here to make room
  put(g, k) {
    const c = this.c, raid = this.raid;
    if (!c || !ITEMS[k] || ITEMS[k].quest || !bagTake(raid.bag, k)) return false;
    bagAdd(c.loot, k); bagAdd(this.found(c), k);
    if (c.opened) this.setOpened(c, false);
    Sound.mech(700, 0.3, 0.05);
    g.hud.ammoDirty = true;
    return true;
  },

  // ---------------------------------------------------------------- every frame while it's open
  update(g, dt) {
    const c = this.c, P = g.player;
    if (!c) return;
    if (P.dead || P.downed || !g.raid.active || g.state !== 'playing' || !this.raid.crates.includes(c) || P.pos.distanceTo(c.pos) > 3) { this.close(g); return; }
    if (this.hidden(c) > 0) {
      const k = this.next(c);
      c.searchT = (c.searchT || 0) + dt;
      if (k && c.searchT >= searchTime(k)) {
        bagAdd(this.found(c), k); c.nextK = null; c.searchT = 0;
        Sound.beep(ITEMS[k].value >= 5 ? 1500 : 1100, 0.12, 0.03);
      }
      const bar = document.getElementById('lootBar');
      if (bar && k) bar.style.width = `${Math.min(100, (c.searchT / searchTime(k)) * 100)}%`;
    }
    // redraw when anything changed (an item found, something taken, rogues emptying it)
    const sig = JSON.stringify([c.loot, c.found, this.raid.bag]);
    if (sig !== this.sig) this.render();
  },

  // ---------------------------------------------------------------- the screen
  render() {
    const c = this.c, raid = this.raid;
    if (!c) return;
    this.sig = JSON.stringify([c.loot, this.found(c), raid.bag]);
    const f = this.found(c), hidden = this.hidden(c), full = bagCount(raid.bag) >= bagLimit();
    const name = (k) => `<b>${ITEMS[k].name}</b>${ITEMS[k].unique ? ' <i class="uniq">ONE OF A KIND</i>' : ''}${ITEMS[k].kit ? ' <i class="uniq">KIT</i>' : ''}`;
    const byValue = (o) => Object.entries(o).filter(([, n]) => n > 0).sort((a, b) => ITEMS[b[0]].value - ITEMS[a[0]].value);
    const found = byValue(f).map(([k, n]) => `<div class="invRow lootRow"><span>${name(k)}</span><span class="dl">x${n} · value ${ITEMS[k].value}</span>
      <div><button class="small${full ? ' ghost' : ''}" data-ltake="${k}" ${full ? 'disabled' : ''}>TAKE</button></div></div>`).join('');
    const searching = hidden ? `<div class="invRow lootRow lootHidden"><span><b>Searching…</b> <span class="dl">${hidden} more item${hidden > 1 ? 's' : ''}</span></span><div class="lootBarWrap"><div id="lootBar" style="width:${c.nextK ? Math.min(100, ((c.searchT || 0) / searchTime(c.nextK)) * 100) : 0}%"></div></div></div>` : '';
    const empty = !found && !hidden ? '<div class="hint">Empty. Anything you leave here stays here.</div>' : '';
    const mine = byValue(raid.bag).map(([k, n]) => `<div class="invRow lootRow"><span>${name(k)}</span><span class="dl">x${n} · value ${ITEMS[k].value}</span>
      <div>${ITEMS[k].quest ? '' : `<button class="small ghost" data-lput="${k}">LEAVE</button>`}</div></div>`).join('') || '<div class="hint">Your bag is empty.</div>';
    const keys = IS_TOUCH ? '' : '<span class="dl">SPACE take all · E / TAB / ESC close</span>';
    document.getElementById('lootTitle').textContent = c.label;
    document.getElementById('lootBody').innerHTML = `<div class="invCols lootCols">
      <div><h3>CONTENTS <span>${bagCount(c.loot)} item${bagCount(c.loot) === 1 ? '' : 's'}${hidden ? ` · ${hidden} not found yet` : ''}</span></h3>${found}${searching}${empty}
        <div class="opRow"><button class="small" data-ltakeall="1" ${!found || full ? 'disabled' : ''}>TAKE ALL</button> ${keys}</div></div>
      <div><h3>YOUR BAG <span class="${full ? 'warnTxt' : ''}">${bagCount(raid.bag)}/${bagLimit()} · value ${bagValue(raid.bag)}</span></h3>${mine}
        <div class="hint">Full? Leave your cheapest items here to make room. The raid doesn't stop while you search.</div></div></div>`;
  },
  click(g, ev) {
    const b = ev.target.closest('button'); if (!b || !this.c) return;
    const d = b.dataset;
    if (b.id === 'lootClose') this.close(g);
    else if (d.ltake) this.take(g, d.ltake);
    else if (d.ltakeall) this.takeAll(g);
    else if (d.lput) this.put(g, d.lput);
    if (this.c) this.render();
  },
};

// ------------------------------------------------------------------ wiring
// a container opens the loot screen; the old one-press take-all stays for co-op guests (their
// crates live in the host's game) and for tests
{
  const R = Raid.prototype, act = R.interact;
  R.interact = function (t) {
    if (t && t.kind === 'loot' && !Loot.instant && !Coop.guest) { Loot.open(this.g, this, t); return; }
    act.call(this, t);
  };
}
Bus.on('update', (g, dt) => { if (g.looting) Loot.update(g, dt); });
if (typeof document !== 'undefined') {
  const el = document.getElementById('lootScreen');
  if (el) el.addEventListener('click', (ev) => { const g = typeof game !== 'undefined' ? game : null; if (g) Loot.click(g, ev); });
}
