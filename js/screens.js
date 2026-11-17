import './factions.js';   // load order: see main.js
import { Bus, TAU, clamp, escHtml, pick, rand, seededRng } from './util.js';
import { DIFFICULTY, Settings } from './settings.js';
import { Sound } from './audio.js';
import { GRENADE_NAMES, GRENADE_TYPES } from './weapons.js';
import { BOSSES } from './foes.js';
import { FACTIONS, ITEMS, MUTATORS, NPCS, World, bagAdd, bagCount, bagTake, bagText, bagValue } from './world.js';
import { Contracts, Meta, Perks } from './progress.js';
import { Upg, bagLimit } from './upgrades.js';
import { LootCrate } from './survivors.js';
import { esc, trustLabel } from './raid.js';
import { Town } from './missions.js';
import { Tower } from './endgame.js';
import { AI } from './dialogue.js';
import { Companion } from './people.js';
import { RaidEvents } from './events.js';
import { ENDINGS, Endings, Factions } from './factions.js';
import { Coop } from './coop.js';
// Screens that sit around the raids: the in-raid inventory and full map, the saves and new-world
// screens, records, the after-action report, the daily raid and the radio bulletin.

export const Screens = {
  init(g) {
    this.g = g;
    const $ = id => document.getElementById(id), on = (id, fn) => { const e = $(id); if (e) e.addEventListener('click', fn); };
    on('recordsBtn', () => this.openRecords());
    on('recordsBack', () => { g.hideOverlays(); $('menu').classList.add('show'); });
    on('worldsBtn', () => this.openWorlds('menu')); on('hubWorlds', () => this.openWorlds('hub'));
    on('worldsBack', () => { g.hideOverlays(); if (this.worldsFrom === 'hub') g.toHub(); else $('menu').classList.add('show'); });
    on('dailyBtn', () => Daily.start(g));
    on('invClose', () => this.closePlayScreens()); on('mapClose', () => this.closePlayScreens());
    on('debriefBtn', () => Debrief.next(g));
    on('endNGPlus', () => this.openNewWorld({ ngPlus: true, from: 'ending' }));
    on('nwStart', () => this.startNewWorld()); on('nwCancel', () => { g.hideOverlays(); if (this.nw.from === 'ending') $('ending').classList.add('show'); else this.openWorlds(this.worldsFrom); });
    $('inventory').addEventListener('click', ev => this.invClick(ev));
    $('worldsBody').addEventListener('click', ev => this.worldsClick(ev));
    $('newWorldBody').addEventListener('click', ev => this.nwClick(ev));
    $('worldImport').addEventListener('change', ev => this.importFile(ev));
    const mc = $('mapCanvas');
    mc.addEventListener('click', ev => this.mapClick(ev, false));
    mc.addEventListener('contextmenu', ev => { ev.preventDefault(); this.mapClick(ev, true); });
  },

  // ---------------------------------------------------------------- inventory (in a raid)
  toggleInventory() { this.g.state === 'inventory' ? this.closePlayScreens() : this.openPlay('inventory'); },
  toggleMap() { this.g.state === 'map' ? this.closePlayScreens() : this.openPlay('map'); },
  openPlay(which) {
    const g = this.g;
    if (g.state !== 'playing' || g.player.dead) return;
    g.state = which;
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.touch) g.touch.reset();
    g.input.keys.clear(); g.input.mouse.fill(false);
    document.getElementById(which === 'map' ? 'mapScreen' : 'inventory').classList.add('show');
    if (which === 'map') this.drawMap(); else this.renderInventory();
  },
  closePlayScreens() {
    const g = this.g;
    if (g.state !== 'inventory' && g.state !== 'map') return;
    document.getElementById('inventory').classList.remove('show'); document.getElementById('mapScreen').classList.remove('show');
    g.state = 'playing'; g.input.keys.clear(); g.input.mouse.fill(false);
    g.requestLock();
  },
  renderInventory() {
    const g = this.g, P = g.player, A = g.arsenal, raid = g.mode === 'raid' ? g.raid : null, bag = raid ? raid.bag : {};
    const rows = Object.entries(bag).filter(([, n]) => n > 0).map(([k, n]) => {
      const I = ITEMS[k], use = k === 'medkit' ? 'USE' : k === 'plate' ? 'FIT' : k === 'food' ? 'EAT' : '';
      return `<div class="invRow"><span><b>${I.name}</b>${I.unique ? ' <i class="uniq">ONE OF A KIND</i>' : ''}${I.kit ? ' <i class="uniq">FITS AT THE WORKSHOP</i>' : ''}</span><span class="dl">x${n} · value ${I.value * n}</span>
        <div>${use ? `<button class="small" data-use="${k}">${use}</button>` : ''}${I.quest ? '' : `<button class="small ghost" data-drop="${k}">DROP</button>`}</div></div>`;
    }).join('') || '<div class="hint">Your bag is empty.</div>';
    const guns = A.weapons.map((w, i) => `<div class="invRow"><span><b>${i + 1}. ${escHtml(w.def.name)}</b></span><span class="dl">${w.mag} / ${w.reserve}</span><div></div></div>`).join('');
    document.getElementById('invBody').innerHTML = `
      <div class="invCols"><div><h3>BAG <span>${bagCount(bag)}/${bagLimit()} · value ${bagValue(bag)}</span></h3>${raid ? rows : '<div class="hint">Survival has no bag: only what you\'re holding.</div>'}</div>
      <div><h3>CARRIED</h3>${guns}
        <div class="invRow"><span><b>Grenades</b></span><span class="dl">${GRENADE_TYPES.map(k => `${GRENADE_NAMES[k]} ${A.nades[k]}`).join(' · ')}</span><div></div></div>
        <div class="invRow"><span><b>Health</b></span><span class="dl">${Math.ceil(P.health)} / ${P.maxHealth}</span><div></div></div>
        <div class="invRow"><span><b>Armour</b></span><span class="dl">${Math.ceil(P.armor)} / ${P.maxArmor}</span><div></div></div>
        <div class="hint">Dropped items go into a bag at your feet. Anything in your bag is lost if you die, and goes to your stash if you extract.</div></div></div>`;
  },
  invClick(ev) {
    const b = ev.target.closest('button'); if (!b) return;
    const g = this.g, raid = g.raid, P = g.player, k = b.dataset.use || b.dataset.drop;
    if (!k || g.mode !== 'raid') return;
    if (b.dataset.use) {
      if (k === 'medkit') { g.state = 'playing'; raid.useMedkit(); g.state = 'inventory'; }
      else if (k === 'plate') { g.state = 'playing'; g.usePlate(); g.state = 'inventory'; }
      else if (k === 'food' && bagTake(raid.bag, 'food')) { P.health = Math.min(P.maxHealth, P.health + 15); g.hud.popup('+15 HEALTH', 'ammo'); Sound.mech(900, 0.3, 0.1); }
    } else if (bagTake(raid.bag, k)) {
      // into a bag at your feet (or the one you just dropped beside it)
      let c = raid.crates.find(x => x.dropped && !x.opened && x.pos.distanceTo(P.pos) < 1.2);
      if (c) bagAdd(c.loot, k);
      else { c = new LootCrate(g, P.pos.x, P.pos.z, { [k]: 1 }, { kind: 'bag', label: 'DROPPED PACK', y: P.pos.y, yaw: rand(0, TAU) }); c.dropped = true; raid.crates.push(c); }
    }
    g.hud.ammoDirty = true;
    this.renderInventory();
  },

  // ---------------------------------------------------------------- full map
  mapXf() { const c = document.getElementById('mapCanvas'), W = c.width; return { c, W, k: W / 100 }; },
  drawMap() {
    const g = this.g, { c: cv, W, k } = this.mapXf(), c = cv.getContext('2d'), P = g.player, L = g.level, C = g.hud.pal();
    const X = x => (x + 50) * k, raid = g.mode === 'raid' ? g.raid : null;
    c.clearRect(0, 0, W, W);
    c.drawImage(L.mapCanvas, 0, 0, W, W);
    const dot = (p, col, r = 6) => { c.fillStyle = col; c.beginPath(); c.arc(X(p.x), X(p.z), r, 0, TAU); c.fill(); };
    const label = (p, text, col = '#fff') => { c.font = 'bold 13px Rajdhani, sans-serif'; c.textAlign = 'center'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.8)'; c.strokeText(text, X(p.x), X(p.z) - 11); c.fillStyle = col; c.fillText(text, X(p.x), X(p.z) - 11); };
    // ways up
    c.strokeStyle = '#9fd0ff'; c.lineWidth = 2;
    for (const l of L.ladders) { c.strokeRect(X(l.x) - 3, X(l.z) - 3, 6, 6); }
    for (const st of L.plan.stairs) { const a = st.a0 + st.run / 2, m = (st.c0 + st.c1) / 2; c.strokeRect(X(st.alongX ? a : m) - 4, X(st.alongX ? m : a) - 4, 8, 8); }
    if (raid) {
      for (const z of raid.zones) { c.fillStyle = C.zoneFill; c.beginPath(); c.arc(X(z.pos.x), X(z.pos.z), z.r * k, 0, TAU); c.fill(); c.strokeStyle = C.zone; c.lineWidth = 2; c.stroke(); label(z.pos, 'EXFIL', C.zone); }
      for (const cr of raid.crates) {
        if (cr.opened) continue;
        if (cr.isCache || cr.lostGear || cr.marked) { dot(cr.pos, '#ffd34a', 6); label(cr.pos, cr.label, '#ffd34a'); }
        else if (!cr.owner && Math.hypot(cr.pos.x - P.pos.x, cr.pos.z - P.pos.z) < Perks.val('crateRange')) { c.fillStyle = 'rgba(255,211,74,0.8)'; c.fillRect(X(cr.pos.x) - 3, X(cr.pos.z) - 3, 6, 6); }
      }
      for (const sv of g.survivors) {
        if (sv.dead) continue;
        const st = sv.status();
        dot(sv.pos, st === 'hostile' ? C.foe : st === 'wary' ? C.wary : sv.ally ? C.ally : C.friend, sv.isGuard ? 4 : 7);
        if (sv.npcId && World.npc(sv.npcId).met) label(sv.pos, sv.def.name.toUpperCase());
      }
      for (const o of raid.objectives) { c.strokeStyle = '#ffc23a'; c.lineWidth = 3; c.strokeRect(X(o.pos.x) - 6, X(o.pos.z) - 6, 12, 12); label(o.pos, 'OBJECTIVE', '#ffc23a'); }
      if (L.tower && Tower.stage() < 5) { dot(L.tower, '#e8f0ff', 7); label(L.tower, 'RADIO TOWER'); }
      if (L.dyn.door && !L.dyn.door.dead && L.locked) label({ x: L.locked.cx, z: L.locked.cz }, 'LOCKED', '#ffd34a');
      RaidEvents.drawMap(c, p => [X(p.x), X(p.z)], raid, C);
    } else { dot(L.resupply, '#7fd36a', 6); label(L.resupply, 'RESUPPLY', '#7fd36a'); }
    const uav = g.uavT > 0;
    for (const e of g.enemies) {
      if (e.dead || e.neutral) continue;
      if (!uav && e.revealT <= 0 && !e.marked && !e.bounty && !(e.boss && e.bossSeen) && !(e.tier && raid && Upg.lvl('S3') >= 2)) continue;
      dot(e.pos, e.marked ? C.mark : e.bounty ? C.bounty : C.foe, e.boss ? 8 : 5);
      if (e.boss || e.marked) label(e.pos, e.bossName || 'TARGET', C.foe);
    }
    if (g.ping) { c.strokeStyle = '#fff'; c.lineWidth = 3; c.beginPath(); c.arc(X(g.ping.x), X(g.ping.z), 9, 0, TAU); c.stroke(); label(g.ping, 'PING'); }
    if (typeof Coop !== 'undefined' && Coop.active) Coop.drawMap(c, k, C);
    // you
    c.save(); c.translate(X(P.pos.x), X(P.pos.z)); c.rotate(-P.yaw);
    c.fillStyle = '#ffe36e'; c.beginPath(); c.moveTo(0, -11); c.lineTo(8, 9); c.lineTo(0, 4); c.lineTo(-8, 9); c.closePath(); c.fill(); c.restore();
    document.getElementById('mapInfo').textContent = `${{ town: 'AL-QASR TOWN', harbour: 'THE HARBOUR', refinery: 'THE REFINERY' }[L.biome]} · seed ${L.seed} · click to ping, right-click to clear · blue squares are stairs and ladders`;
  },
  mapClick(ev, clear) {
    const g = this.g, { c, k } = this.mapXf(), r = c.getBoundingClientRect();
    if (clear) g.ping = null;
    else { const x = (ev.clientX - r.left) / r.width * c.width / k - 50, z = (ev.clientY - r.top) / r.height * c.height / k - 50; g.ping = { x: clamp(x, -49, 49), y: 0, z: clamp(z, -49, 49) }; Sound.beep(1400, 0.2, 0.06); Bus.emit('ping', g, g.ping); }
    this.drawMap();
  },

  // ---------------------------------------------------------------- records
  openRecords() {
    const g = this.g; g.hideOverlays();
    document.getElementById('recordsBody').innerHTML = `${Contracts.render()}${Meta.render()}<h3>DAILY RAID</h3><div id="lbBox" class="hint">Loading today's board…</div>`;
    document.getElementById('records').classList.add('show');
    Daily.board().then(html => { const el = document.getElementById('lbBox'); if (el) el.innerHTML = html; });
  },

  // ---------------------------------------------------------------- saves
  openWorlds(from) {
    this.worldsFrom = from || this.worldsFrom || 'menu';
    const g = this.g; g.hideOverlays(); World.save();
    const cards = [];
    for (let i = 0; i < World.SLOTS; i++) {
      const s = i === World.slot ? World.s : World.read(i), cur = i === World.slot;
      const sum = s ? `Day ${s.day} · ${s.extracted} extracted · ${s.deaths} K.I.A. · ${(DIFFICULTY[s.difficulty] || DIFFICULTY.veteran).name}${s.permadeath ? ' · PERMADEATH' : ''}${s.ngPlus ? ' · NG+' + s.ngPlus : ''}${s.ending ? ' · ended: ' + ENDINGS[s.ending].eyebrow : ''}` : 'Empty';
      cards.push(`<div class="slotCard ${cur ? 'cur' : ''}"><div><b>SLOT ${i + 1}${cur ? ' · IN USE' : ''}</b><span>${sum}</span></div><div class="slotBtns">
        ${cur ? '' : `<button class="small" data-slot="${i}">${s ? 'LOAD' : 'USE'}</button>`}
        <button class="small ghost" data-new="${i}">NEW WORLD</button>
        ${s && s.ending ? `<button class="small ghost" data-ngp="${i}">NEW GAME+</button>` : ''}
        ${s ? `<button class="small ghost" data-export="${i}">EXPORT</button>` : ''}<button class="small ghost" data-import="${i}">IMPORT</button>
        ${s && !cur ? `<button class="small ghost" data-del="${i}">DELETE</button>` : ''}</div></div>`);
    }
    document.getElementById('worldsBody').innerHTML = cards.join('') + '<div id="worldsMsg" class="hint">A save is one file. Export it to move a world to another device, then Import it there.</div>';
    document.getElementById('worlds').classList.add('show');
  },
  worldsClick(ev) {
    const b = ev.target.closest('button'); if (!b) return;
    const d = b.dataset, msg = t => { document.getElementById('worldsMsg').textContent = t; };
    if (d.slot !== undefined) { World.useSlot(+d.slot); this.openWorlds(); }
    else if (d.new !== undefined) this.openNewWorld({ slot: +d.new, from: 'worlds' });
    else if (d.ngp !== undefined) { if (+d.ngp !== World.slot) World.useSlot(+d.ngp); this.openNewWorld({ ngPlus: true, from: 'worlds' }); }
    else if (d.del !== undefined) { if (confirm(`Delete the world in slot ${+d.del + 1}? This can't be undone.`)) { World.deleteSlot(+d.del); this.openWorlds(); } }
    else if (d.export !== undefined) {
      const i = +d.export, s = i === World.slot ? World.s : World.read(i);
      const text = JSON.stringify({ game: 'iron-vanguard', v: 1, saved: new Date().toISOString(), world: s });
      try {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        a.download = `iron-vanguard-slot${i + 1}-day${s.day}.json`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        msg(`Slot ${i + 1} exported as ${a.download}.`);
      } catch (e) { msg('Could not create the file on this device.'); }
      this.lastExport = text;
    } else if (d.import !== undefined) { this.importSlot = +d.import; document.getElementById('worldImport').click(); }
  },
  importFile(ev) {
    const f = ev.target.files && ev.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const err = World.importText(String(r.result), this.importSlot);
      this.openWorlds();
      document.getElementById('worldsMsg').textContent = err || `Imported into slot ${this.importSlot + 1}.`;
    };
    r.readAsText(f); ev.target.value = '';
  },

  // ---------------------------------------------------------------- starting a world
  openNewWorld(opts = {}) {
    const g = this.g, old = World.s;
    this.nw = { slot: opts.slot ?? World.slot, ngPlus: !!opts.ngPlus, from: opts.from || 'worlds', difficulty: opts.ngPlus ? old.difficulty : Settings.data.difficulty, permadeath: opts.ngPlus ? !!old.permadeath : false, mutators: [] };
    g.hideOverlays(); this.renderNewWorld();
    document.getElementById('newWorld').classList.add('show');
  },
  renderNewWorld() {
    const n = this.nw, D = DIFFICULTY[n.difficulty];
    const diffs = Object.entries(DIFFICULTY).map(([k, v]) => `<button class="small ${n.difficulty === k ? '' : 'ghost'}" data-diff="${k}">${v.name}</button>`).join('');
    const muts = Object.entries(MUTATORS).map(([k, M]) => `<label class="mutRow"><input type="checkbox" data-mut="${k}" ${n.mutators.includes(k) ? 'checked' : ''}> <b>${M.name}</b> <span>${M.desc}</span></label>`).join('');
    document.getElementById('newWorldBody').innerHTML = `
      <h2>${n.ngPlus ? 'NEW GAME+' : 'NEW WORLD'} <span class="dimTxt">slot ${n.slot + 1}</span></h2>
      ${n.ngPlus ? '<p class="hint">You keep your workshop upgrades, perks, XP and Juno. Everything else starts again: day 1, an empty stash, strangers in town, the warlords alive. Raiders are tougher, more of them are specialists, and the mutators below are yours to add.</p>' : '<p class="hint">A new world replaces whatever is in this slot: stash, jobs, upgrades and every survivor\'s memory of you.</p>'}
      <h3>DIFFICULTY</h3><div class="loadout">${diffs}</div><div class="hint">${D.desc}</div>
      <h3>PERMADEATH</h3><label class="mutRow"><input type="checkbox" data-perma ${n.permadeath ? 'checked' : ''}> <b>One life</b> <span>If you die in a raid, this world is over and a new operator starts from day 1.</span></label>
      ${n.ngPlus ? `<h3>MUTATORS <span>+15% XP each</span></h3>${muts}` : ''}`;
  },
  nwClick(ev) {
    const t = ev.target, n = this.nw;
    if (t.dataset.diff) n.difficulty = t.dataset.diff;
    else if (t.dataset.mut) { n.mutators = n.mutators.filter(m => m !== t.dataset.mut); if (t.checked) n.mutators.push(t.dataset.mut); return; }
    else if (t.dataset.perma !== undefined) { n.permadeath = t.checked; return; }
    else return;
    this.renderNewWorld();
  },
  startNewWorld() {
    const g = this.g, n = this.nw, old = World.s;
    if (n.slot !== World.slot) World.useSlot(n.slot);
    const carry = n.ngPlus ? { upgrades: old.upgrades, xp: old.xp, perks: old.perks, companion: old.companion && old.npcs.juno.alive ? Object.assign({}, old.companion, { downUntil: 0 }) : null, primary: old.primary, junoMem: old.npcs.juno } : null;
    World.reset({ difficulty: n.difficulty, permadeath: n.permadeath, mutators: n.mutators, ngPlus: n.ngPlus ? (old.ngPlus || 0) + 1 : 0 });
    if (carry) {
      const s = World.s;
      s.upgrades = carry.upgrades || {}; s.xp = carry.xp || 0; s.perks = carry.perks || {}; s.primary = carry.primary; s.tutorialDone = true;
      if (carry.companion) { s.companion = carry.companion; s.npcs.juno = carry.junoMem; }
      s.news = ['You walk back in through the same gate. The town looks the same. It isn\'t: nobody here knows you, and the raiders have had time to dig in.'];
      Meta.stat('ngplus');
    }
    World.save();
    g.toHub();
  },
};

// the extra hub sections: contracts, who you stand with, the ways out, your companion
export function hubExtras(game) { const out = { html: '' }; Bus.emit('hubExtras', game, out); return `${out.html}${Contracts.render()}${Factions.render()}${Endings.render()}${Companion.render()}`; }

// ------------------------------------------------------------------ after-action report
export const Debrief = {
  html(g, how) {
    const r = g.run || {}, s = g.stats, raid = g.raid, info = raid.endInfo || {};
    const acc = s.shots ? Math.round(s.hits / s.shots * 100) : 0, t = Math.floor(s.time);
    const cell = (label, v) => `<div><span>${label}</span><b>${v}</b></div>`;
    const tiers = r.tiers || [0, 0, 0];
    let trust = '';
    for (const id in r.trust0 || {}) {
      const n = World.s.npcs[id]; if (!n) continue;
      const d = n.trust - r.trust0[id];
      if (d) trust += `<li class="${d > 0 ? 'up' : 'down'}"><b>${NPCS[id].name}</b> ${d > 0 ? '+' : ''}${d} <span class="dl">${trustLabel(n.trust)}</span></li>`;
    }
    const items = how === 'extract' ? this.info.items : info.lost || {};
    const lv = Perks.level();
    return `${how === 'death' && raid.deathReport ? `<p class="goText">${esc(raid.deathReport)}</p>` : ''}
      <div class="goStatsGrid">${cell(how === 'extract' ? 'LOOT VALUE' : 'LOOT LOST', bagValue(items))}${cell('RAIDERS DOWN', r.kills || 0)}${cell('ENFORCERS / ELITES', `${tiers[1]} / ${tiers[2]}`)}${cell('SPECIALISTS', r.arch || 0)}
        ${cell('HEADSHOTS', r.headshots || 0)}${cell('SILENT TAKEDOWNS', r.takedowns || 0)}${cell('ACCURACY', acc + '%')}${cell('CRATES', r.crates || 0)}${cell('TIME', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`)}${cell('XP EARNED', `+${r.xp || 0}`)}</div>
      ${bagCount(items) ? `<h3>${how === 'extract' ? 'BROUGHT HOME' : 'LEFT WHERE YOU FELL'}</h3><p class="goText">${esc(bagText(items))}</p>` : ''}
      ${trust ? `<h3>WHAT THEY THINK OF YOU NOW</h3><ul class="trustDelta">${trust}</ul>` : ''}
      ${(r.unlocked || []).length ? `<h3>ACHIEVEMENTS</h3><p class="goText">${r.unlocked.map(esc).join(' · ')}</p>` : ''}
      <p class="goText dim">Level ${lv}${Perks.points() > 0 ? ` · ${Perks.points()} perk point${Perks.points() === 1 ? '' : 's'} to spend at the safehouse` : ''}</p>`;
  },
  show(g, info) {
    this.info = info;
    g.state = 'hub'; g.hideOverlays(); g.el('hud').classList.remove('on');
    if (document.pointerLockElement) document.exitPointerLock();
    g.renderer.domElement.style.filter = ''; g.hud.lastFilter = '';
    document.getElementById('debriefTitle').textContent = info.title || 'EXTRACTED';
    document.getElementById('debriefSub').textContent = info.sub || `DAY ${info.day} · ${{ town: 'AL-QASR TOWN', harbour: 'THE HARBOUR', refinery: 'THE REFINERY' }[info.biome] || ''}${info.night ? ' · NIGHT' : ''}`;
    document.getElementById('debriefBody').innerHTML = info.html || this.html(g, 'extract');
    document.getElementById('debriefBtn').textContent = info.btn || 'SAFEHOUSE';
    document.getElementById('debrief').classList.add('show');
  },
  next(g) {
    const info = this.info || {};
    if (info.onNext) { info.onNext(); return; }
    g.toHub();
    if (info.evac) Endings.show(g, 'evac');
  },
};
// what an extraction means for the records
Bus.on('raidEnd', (g, raid, info) => {
  if (info.how !== 'extract') return;
  Meta.stat('extracts');
  if (info.night) Meta.stat('nightExtracts');
  if (g.run && !g.run.medkits) Meta.stat('cleanExtracts');
  Contracts.report('bestValue', info.value);
  if (typeof Coop !== 'undefined' && Coop.active) Meta.stat('coopExtracts');
  if (Object.keys(NPCS).some(id => World.s.npcs[id].alive && World.s.npcs[id].trust >= 50)) Meta.best('trusted', 1);
});

// ------------------------------------------------------------------ the daily raid
// The same town for everyone, once a day: standard kit, no upgrades, no perks, day-3 raiders.
// Score is what you carry out, how you fought and how fast you were. It never touches your world.
export const Daily = {
  id() { return Contracts.dayId(); },
  seed() { return (this.id() * 2654435761) >>> 0; },
  start(g) {
    const fresh = World.fresh({ difficulty: 'veteran' });
    fresh.tutorialDone = true; fresh.day = 3; fresh.daily = true;
    World.enterSandbox(fresh);
    g.daily = true; g.forceSeed = this.seed(); g.dailyRng = seededRng(this.seed() ^ 0x9e3779b9);
    g.cheats.god = false;
    g.mode = 'raid';
    g.deploy('raid');
  },
  score(g, info) {
    const r = g.run || {}, t = info.time || 0;
    const loot = info.how === 'extract' ? info.value * 100 : 0, speed = info.how === 'extract' ? Math.max(0, Math.round((600 - t) * 2)) : 0;
    return { loot, kills: (r.kills || 0) * 50, heads: (r.headshots || 0) * 25, quiet: (r.takedowns || 0) * 60, speed, total: loot + (r.kills || 0) * 50 + (r.headshots || 0) * 25 + (r.takedowns || 0) * 60 + speed };
  },
  finish(g, info) {
    const sc = this.score(g, info), day = this.id(), prev = Meta.d.daily[day] || 0, best = Math.max(prev, sc.total);
    Meta.d.daily = { [day]: best };
    if (info.how === 'extract') Meta.stat('dailies'); else Meta.save();
    this.last = { sc, info, best };
    g.raid.clear();
    const row = (l, v) => `<div><span>${l}</span><b>${v.toLocaleString()}</b></div>`;
    const html = `<div class="goStatsGrid">${row('LOOT', sc.loot)}${row('KILLS', sc.kills)}${row('HEADSHOTS', sc.heads)}${row('TAKEDOWNS', sc.quiet)}${row('SPEED', sc.speed)}${row('SCORE', sc.total)}${row('YOUR BEST TODAY', best)}</div>
      <div class="nameRow"><input id="lbName" maxlength="12" placeholder="Name for the board" value="${escHtml(Meta.d.name || '')}"><button id="lbSend" class="small">POST SCORE</button></div>
      <h3>TODAY'S BOARD</h3><div id="lbBox" class="hint">Loading…</div>`;
    const show = () => {
      Debrief.show(g, { title: info.how === 'extract' ? 'DAILY RAID COMPLETE' : 'DAILY RAID: K.I.A.', sub: `SEED ${this.seed()} · EVERYONE PLAYS THE SAME TOWN TODAY`, html, btn: 'MENU', onNext: () => this.leave(g) });
      document.getElementById('lbSend').addEventListener('click', () => this.post(best));
      this.board().then(h => { const el = document.getElementById('lbBox'); if (el) el.innerHTML = h; });
    };
    if (info.how === 'extract') show(); else this.pendingShow = show;   // on death the K.I.A. screen comes first
  },
  leave(g) {
    if (this.pendingShow) { const f = this.pendingShow; this.pendingShow = null; f(); return; }
    g.daily = false; g.forceSeed = null; g.dailyRng = null;
    World.leaveSandbox();
    g.raid.clear();
    g.toMenu();
  },
  // the online board is optional: without a server (or its storage) the game keeps your own best
  async board() {
    const mine = Meta.d.daily[this.id()], own = mine ? `Your best today: <b>${mine.toLocaleString()}</b>.` : 'You haven\'t run today\'s raid yet.';
    if (location.protocol === 'file:') return `${own} The online board needs the game to be served from a site.`;
    try {
      const r = await fetch(`api/leaderboard?day=${this.id()}`), j = r.ok ? await r.json() : null;
      if (!j || !j.enabled) return `${own} The online board isn't set up on this server.`;
      if (!j.top.length) return `${own} Nobody has posted a score today. Be the first.`;
      return `<ol class="board">${j.top.map(e => `<li${e.name === Meta.d.name ? ' class="me"' : ''}><span>${escHtml(e.name)}</span><b>${(+e.score).toLocaleString()}</b></li>`).join('')}</ol><div>${own}</div>`;
    } catch (e) { return `${own} The online board couldn't be reached.`; }
  },
  async post(score) {
    const name = (document.getElementById('lbName').value || '').replace(/[^\w -]/g, '').trim().slice(0, 12), box = document.getElementById('lbBox');
    if (name.length < 2) { box.textContent = 'Pick a name of at least 2 letters.'; return; }
    Meta.d.name = name; Meta.save();
    try {
      const r = await fetch('api/leaderboard', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ day: this.id(), name, score }) });
      const j = await r.json().catch(() => ({}));
      box.innerHTML = r.ok ? await this.board() : `Couldn't post: ${escHtml(j.error || 'the board isn\'t available')}.`;
    } catch (e) { box.textContent = 'Couldn\'t reach the board.'; }
  },
};

// ------------------------------------------------------------------ Radio Al-Qasr
// A short bulletin about your last raid, built from what the world actually remembers. With AI
// dialogue on, Claude writes it from the same facts; otherwise it's assembled from written lines.
export const Bulletin = {
  facts() {
    const s = World.s, f = [];
    for (const n of s.news.slice(0, 5)) f.push(n);
    const pw = Town.st(), words = ['all but gone', 'holding on', 'growing', 'at full strength'];
    for (const fa of Factions.list()) f.push(`${FACTIONS[fa].name}: ${words[pw[fa] ?? 1]}.`);
    f.push(`Raiders: ${['few left', 'the usual number', 'many', 'everywhere'][pw.raiders ?? 1]}.`);
    if (s.war) f.push(`${FACTIONS[s.war.a].name} and ${FACTIONS[s.war.b].name} are at war over ${s.war.why}.`);
    if (s.bounty) f.push(`${NPCS[s.bounty.by].name} has a bounty out on the operator.`);
    for (const id of Object.keys(s.bosses || {})) f.push(`The warlord ${BOSSES[id].name.replace(/"/g, '')} was killed on day ${s.bosses[id]}.`);
    f.push('Radio tower: ' + Tower.summary());
    if (s.pledge) f.push(`The operator stands with the ${FACTIONS[s.pledge].name}.`);
    return f;
  },
  classic() {
    const s = World.s, pw = Town.st(), out = [`This is Radio Al-Qasr, day ${s.day}, for anyone still listening.`];
    const lead = s.news[0] || '';
    if (/^Extracted/.test(lead)) out.push('The operator walked back out of the dust last night with a full pack. Somebody is eating well.');
    else if (/killed|K\.I\.A|were killed/.test(lead)) out.push('Word is the operator went down in the streets yesterday. They say that one gets back up. We will see.');
    else out.push('A quiet night, by our standards.');
    if (s.war) out.push(`Keep clear of the ${FACTIONS[s.war.a].name} and the ${FACTIONS[s.war.b].name}: they are settling ${s.war.why} with rifles.`);
    else if ((pw.raiders ?? 1) >= 2) out.push('Raiders are thick on the roads. Travel by the roofs if you can find a ladder.');
    else if ((pw.raiders ?? 1) === 0) out.push('The raiders are thin on the ground this week. Somebody has been busy.');
    const last = Object.keys(s.bosses || {}).sort((a, b) => s.bosses[b] - s.bosses[a])[0];
    if (last && s.day - s.bosses[last] <= 2) out.push(`And raise a cup: ${BOSSES[last].name.replace(/"/g, '')} is dead, and nobody is sorry.`);
    if (s.bounty) out.push(`A reminder that ${NPCS[s.bounty.by].name} is paying for the operator's head. We don't take sides. We just read the notices.`);
    out.push(pick(['Water at the well before noon. Stay low.', 'Sand in the air by evening, the old man says. Stay low.', 'If you can hear this, you are doing better than most. Stay low.']));
    return out.join(' ');
  },
  html() {
    const b = World.s.bulletin;
    return b && b.day === World.s.day ? `<div class="bulletin"><b>RADIO AL-QASR${b.ai ? ' <i>· written by Claude</i>' : ''}</b><p id="bulletinText">${esc(b.text)}</p></div>` : '<div class="bulletin"><b>RADIO AL-QASR</b><p id="bulletinText">…</p></div>';
  },
  async refresh(game) {
    const s = World.s;
    if (!s.bulletin || s.bulletin.day !== s.day) {
      s.bulletin = { day: s.day, text: this.classic(), ai: false }; World.save();
      const el = document.getElementById('bulletinText'); if (el) el.textContent = s.bulletin.text;
    }
    if (s.bulletin.ai || !AI.useAI() || this.busy) return;
    this.busy = true;
    try {
      const j = await AI.ask({ kind: 'bulletin', day: s.day, facts: this.facts() });
      if (j && j.say && World.s === s && s.bulletin.day === s.day) {
        s.bulletin = { day: s.day, text: String(j.say).slice(0, 700), ai: true }; World.save();
        const el = document.getElementById('bulletinText'); if (el) { el.textContent = s.bulletin.text; el.parentNode.firstChild.innerHTML = 'RADIO AL-QASR <i>· written by Claude</i>'; }
      }
    } catch (e) { /* the written bulletin stays */ } finally { this.busy = false; }
  },
};
