import './entities.js';   // load order: see main.js
import { Bus, TAU, V3, clamp, lerp } from './util.js';
import { Settings } from './settings.js';
import { Sound } from './audio.js';
import { GRENADE_NAMES, GRENADE_TYPES, WEAPONS } from './weapons.js';
import { ITEMS, JOBS, MUTATORS, NPCS, World, bagCount } from './world.js';
import { Perks } from './progress.js';
import { Upg, bagLimit } from './upgrades.js';
import { esc } from './raid.js';
import { Missions } from './missions.js';
import { Tower } from './endgame.js';
import { RaidEvents, Weather } from './events.js';
import { Coop } from './coop.js';
import { IS_TOUCH } from './touch.js';
import { Pad, useHint } from './gamepad.js';
import { Op } from './operator.js';
// Heads-up display: crosshair, ammo, minimap, prompts, banners, indicators.

// ------------------------------------------------------------------ HUD
export class HUD {
  constructor(game) {
    this.g = game;
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'), crosshair: $('crosshair'), hit: $('hitmarker'), vignette: $('vignette'), blood: $('blood'),
      dmg: $('dmgIndicators'), wave: $('waveLabel'), enemies: $('enemyCount'), score: $('score'), scoreLbl: $('scoreLbl'),
      points: $('points'), feed: $('killfeed'), banner: $('banner'), bannerBig: $('bannerBig'), bannerSmall: $('bannerSmall'),
      mm: $('minimap'), wname: $('weaponName'), mag: $('mag'), reserve: $('reserve'), nades: $('nades'),
      streak: $('streak'), prompt: $('prompt'), subtitle: $('subtitle'), nadeInd: $('nadeIndicators'), lowAmmo: $('lowAmmo'),
    };
    this.mmCtx = this.el.mm.getContext('2d');
    this.ammoDirty = true;
    this.hmT = 0; this.bannerT = 0; this.dmgList = [];
    this.nadeEls = [];
    for (let i = 0; i < 4; i++) {
      const d = document.createElement('div'); d.className = 'nadeInd'; d.innerHTML = '<div class="icon">✹</div>';
      this.el.nadeInd.appendChild(d); this.nadeEls.push(d);
    }
    this.lastScore = -1; this.lastWave = ''; this.lastEnemies = '';
    Object.assign(this.el, { hp: $('hpFill'), hpNum: $('hpNum'), armor: $('armorFill'), armorRow: $('armorRow'), flash: $('flashOv'), detect: $('detect'), boss: $('bossBar'), bossName: $('bossName'), bossFill: $('bossFill'), toasts: $('toasts'), mark: $('worldMark'), coop: $('coopInfo') });
    this.detEls = [];
    for (let i = 0; i < 3; i++) { const d = document.createElement('div'); d.className = 'det'; d.innerHTML = '<i></i>'; this.el.detect.appendChild(d); this.detEls.push(d); }
    this.flashT = 0; this.flashK = 0;
  }

  // marker colours; the colourblind-safe set swaps red-against-green for orange-against-blue
  pal() {
    return this.g.settings.colorblind
      ? { foe: '#ff9a1f', friend: '#3aa0ff', ally: '#3aa0ff', wary: '#ffe14a', mark: '#ffffff', bounty: '#ff5fd0', zone: '#3aa0ff', zoneFill: 'rgba(58,160,255,0.35)' }
      : { foe: '#ff3b2f', friend: '#4fb4ff', ally: '#7dffb0', wary: '#ffb347', mark: '#ffc23a', bounty: '#ff8a1e', zone: '#5dff7a', zoneFill: 'rgba(93,255,122,0.35)' };
  }

  // a longer-lived notice than a score popup (achievements, contracts)
  toast(text) {
    const d = document.createElement('div'); d.className = 'toast'; d.textContent = text;
    this.el.toasts.appendChild(d);
    setTimeout(() => d.classList.add('fade'), 4200); setTimeout(() => d.remove(), 5000);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
    Sound.reward();
  }

  // a flashbang went off in your face: k 0..1
  flash(k) { this.flashK = Math.max(this.flashK, k); this.flashT = 0.5 + 3 * k; this.flashDur = this.flashT; }

  reset() {
    this.el.feed.innerHTML = ''; this.el.points.innerHTML = ''; this.el.dmg.innerHTML = '';
    this.dmgList = []; this.ammoDirty = true; this.bannerT = 0; this.el.banner.classList.remove('show');
    this.subT = 0; this.el.subtitle.classList.remove('show');
    this.flashT = 0; this.flashK = 0; this.el.flash.style.opacity = 0; this.el.toasts.innerHTML = '';
    this.el.boss.classList.remove('show'); this.lastVitals = '';
  }

  weaponChanged() { this.ammoDirty = true; }

  subtitle(who, text, dur = 3.5) {
    this.el.subtitle.innerHTML = `<b>${esc(who)}</b> ${esc(text)}`;
    this.el.subtitle.classList.add('show');
    this.subT = dur;
  }

  hitmarker(kill, head) {
    this.hmT = kill ? 0.3 : 0.15;
    this.el.hit.className = 'show' + (kill ? ' kill' : '') + (head ? ' head' : '');
  }

  popup(text, cls = '') {
    const d = document.createElement('div');
    d.className = 'pop ' + cls; d.textContent = text;
    this.el.points.appendChild(d);
    setTimeout(() => d.remove(), 1400);
    while (this.el.points.children.length > 5) this.el.points.firstChild.remove();
  }

  feed(html) {
    const d = document.createElement('div');
    d.className = 'feedItem'; d.innerHTML = html;
    this.el.feed.prepend(d);
    setTimeout(() => d.classList.add('fade'), 4000);
    setTimeout(() => d.remove(), 5000);
    while (this.el.feed.children.length > 5) this.el.feed.lastChild.remove();
  }

  banner(big, small, dur = 3, fromNet = false) {
    if (!fromNet) Bus.emit('banner', big, small, dur);
    this.el.bannerBig.textContent = big; this.el.bannerSmall.textContent = small;
    this.el.banner.classList.remove('show'); void this.el.banner.offsetWidth;
    this.el.banner.classList.add('show');
    this.bannerT = dur;
  }

  damageFrom(pos) {
    const d = document.createElement('div');
    d.className = 'dmg';
    this.el.dmg.appendChild(d);
    this.dmgList.push({ el: d, pos: pos.clone(), t: 1.6 });
    if (this.dmgList.length > 6) { const o = this.dmgList.shift(); o.el.remove(); }
  }

  screenAngle(pos) {
    const P = this.g.player;
    const dx = pos.x - P.pos.x, dz = pos.z - P.pos.z;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    return Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
  }

  update(dt) {
    const g = this.g, P = g.player, A = g.arsenal, w = A.w, el = this.el;
    // crosshair
    const fovR = THREE.MathUtils.degToRad(g.camera.fov);
    const focal = (innerHeight / 2) / Math.tan(fovR / 2);
    const gap = Math.max(4, Math.tan(A.spread(P)) * focal);
    el.crosshair.style.setProperty('--gap', gap.toFixed(1) + 'px');
    const chVis = A.adsT < 0.5 && A.sprintT < 0.5 && !P.dead;
    el.crosshair.style.opacity = chVis ? 1 : 0;
    if (A.scoped !== this.lastScoped) { this.lastScoped = A.scoped; document.getElementById('scopeOv').classList.toggle('on', A.scoped); }
    // hitmarker
    if (this.hmT > 0) { this.hmT -= dt; if (this.hmT <= 0) el.hit.className = ''; }
    // vignette / blood
    const hurt = clamp(1 - P.health / 100, 0, 1);
    el.blood.style.opacity = (Math.pow(hurt, 0.9) * 0.95).toFixed(3);
    el.vignette.style.opacity = (0.35 + hurt * 0.4).toFixed(3);
    const sat = P.health < 60 ? lerp(0.25, 1, P.health / 60) : 1;
    const f = sat < 0.99 ? `saturate(${sat.toFixed(2)})` : '';
    if (f !== this.lastFilter) { g.renderer.domElement.style.filter = f; this.lastFilter = f; }
    // ammo
    if (this.ammoDirty) {
      this.ammoDirty = false;
      el.wname.textContent = w.def.name;
      el.mag.textContent = w.mag;
      el.reserve.textContent = w.reserve;
      el.mag.classList.toggle('low', w.mag <= Math.ceil(w.def.mag * 0.25));
      // grenades by type; the selected type is lit
      el.nades.innerHTML = GRENADE_TYPES.map(k => `<span class="nd ${k}${A.nadeType === k ? ' sel' : ''}${A.nades[k] ? '' : ' none'}">${GRENADE_NAMES[k]} ${A.nades[k]}</span>`).join('');
    }
    // health and armour
    const vit = `${Math.ceil(P.health)}|${Math.ceil(P.maxHealth)}|${Math.ceil(P.armor)}`;
    if (vit !== this.lastVitals) {
      this.lastVitals = vit;
      el.hp.style.width = clamp(P.health / P.maxHealth * 100, 0, 100) + '%';
      el.hp.className = P.health < 35 ? 'low' : '';
      el.hpNum.textContent = Math.ceil(P.health);
      el.armorRow.style.display = P.armor > 0 ? '' : 'none';
      el.armor.style.width = clamp(P.armor / P.maxArmor * 100, 0, 100) + '%';
    }
    // flashbang white-out (or a dim, with "reduce flashes" on)
    if (this.flashT > 0) {
      this.flashT -= dt;
      const k = this.flashK * clamp(this.flashT / Math.max(0.6, this.flashDur * 0.6), 0, 1);
      el.flash.style.background = g.settings.reduceFlash ? '#000' : '#fff';
      el.flash.style.opacity = (g.settings.reduceFlash ? k * 0.7 : k).toFixed(3);
      if (this.flashT <= 0) { this.flashK = 0; el.flash.style.opacity = 0; }
    }
    let lowTxt = '';
    if (A.reloading) lowTxt = 'RELOADING';
    else if (w.mag === 0 && w.reserve === 0) lowTxt = 'NO AMMO';
    else if (w.mag <= Math.ceil(w.def.mag * 0.25)) lowTxt = w.reserve > 0 ? (IS_TOUCH && !Pad.active ? 'TAP AMMO TO RELOAD' : `PRESS ${Settings.hint(Pad.active ? 'use' : 'reload')} TO RELOAD`) : 'LOW AMMO';
    if (lowTxt !== this.lastLow) { el.lowAmmo.textContent = lowTxt; el.lowAmmo.className = lowTxt ? 'show' + (lowTxt === 'RELOADING' ? ' rl' : '') : ''; this.lastLow = lowTxt; }
    // score / wave (or raid status)
    const raid = g.mode === 'raid' ? g.raid : null;
    const sc = raid ? `${bagCount(raid.bag)}/${bagLimit()}` : g.score.toLocaleString();
    if (sc !== this.lastScore) { el.score.textContent = sc; this.lastScore = sc; el.scoreLbl.textContent = raid ? 'BAG' : 'SCORE'; }
    const wl = raid ? (g.daily ? 'DAILY RAID' : `DAY ${World.s.day}`) : g.wave ? 'WAVE ' + g.wave : 'GET READY';
    if (wl !== this.lastWave) { el.wave.textContent = wl; this.lastWave = wl; }
    let et;
    if (raid) {
      et = raid.exfilZone ? `EXTRACTING ${Math.max(0, raid.extractTime - raid.extractT).toFixed(1)}s` : Tower.status(raid) || (typeof RaidEvents !== 'undefined' && RaidEvents.status(raid)) || 'REACH A GREEN FLARE TO EXTRACT';
    } else {
      const remaining = g.waveState === 'active' ? g.toSpawn + g.enemies.filter(e => !e.dead).length : 0;
      et = g.waveState === 'active' ? `HOSTILES ${remaining}` : `NEXT WAVE ${Math.ceil(g.intermission)}`;
    }
    if (et !== this.lastEnemies) { el.enemies.textContent = et; this.lastEnemies = et; }
    // streak panel
    const parts = [];
    if (g.uavT > 0) parts.push(`<div class="sk on">UAV ONLINE <b>${Math.ceil(g.uavT)}</b></div>`);
    if (g.airstrikes > 0) parts.push(`<div class="sk ready">AIRSTRIKE x${g.airstrikes} <b>${IS_TOUCH && !Pad.active ? '' : '[' + Settings.hint('airstrike') + ']'}</b></div>`);
    if (raid) {
      for (const jid of World.activeJobs()) {
        const J = JOBS[jid], st = World.s.jobs[jid];
        let prog;
        if (J.need) prog = Object.entries(J.need).map(([k, q]) => `${Math.min(q, raid.bag[k] || 0)}/${q} ${ITEMS[k].name}`).join(', ');
        else prog = st.killsDone ? 'done, report to Vex' : `${raid.jobKills}/${J.kills} kills`;
        parts.push(`<div class="sk job">${J.title.toUpperCase()} <span>${prog}</span></div>`);
      }
      for (const m of Missions.active()) parts.push(`<div class="sk job">${esc(m.title.toUpperCase())} <span>${esc(Missions.progress(m, raid))}</span></div>`);
      if (World.s.bounty) parts.push(`<div class="sk warnTxt">BOUNTY ON YOU <span>${NPCS[World.s.bounty.by].name}</span></div>`);
      if (raid.bag.medkit && P.health < 70) parts.push(`<div class="sk">MEDKIT x${raid.bag.medkit} <span>${IS_TOUCH && !Pad.active ? 'tap HEAL' : '[' + Settings.hint('medkit') + ']'}</span></div>`);
      if (raid.bag.plate && P.armor < 40) parts.push(`<div class="sk">ARMOUR PLATE x${raid.bag.plate} <span>${IS_TOUCH && !Pad.active ? 'in your bag' : '[' + Settings.hint('plate') + ']'}</span></div>`);
      if (raid.fieldGun) parts.push(`<div class="sk">FIELD PICKUP <span>${esc(WEAPONS[raid.fieldGun].name)}</span></div>`);
      if (typeof Weather !== 'undefined' && Weather.label()) parts.push(`<div class="sk warnTxt">${Weather.label()}</div>`);
      for (const mu of World.s.mutators || []) parts.push(`<div class="sk warnTxt">${MUTATORS[mu].name.toUpperCase()}</div>`);
    }
    if (typeof Coop !== 'undefined' && Coop.active) parts.push(`<div class="sk on">CO-OP <span>${esc(Coop.status())}</span></div>`);
    if (g.cheats.god) parts.push('<div class="sk warnTxt">GOD MODE</div>');
    const [ue, ae] = Op.streakEvery(); let nextAt = g.streak + 1; while (nextAt % ue && nextAt % ae) nextAt++;
    parts.push(`<div class="sk">STREAK ${g.streak} <span>→ ${nextAt % ae === 0 ? 'AIRSTRIKE' : 'UAV'} @${nextAt}</span></div>`);
    const sh = parts.join('');
    if (sh !== this.lastStreak) { el.streak.innerHTML = sh; this.lastStreak = sh; }
    // prompt
    let pr = '';
    const rs = g.level.resupply;
    if (raid) {
      const t = g.interactTarget;
      if (t && t.passive) pr = esc(t.text);
      else if (t) pr = `${useHint()}: ${esc(t.text)}${t.theft ? ' <span class="warnTxt">(THEFT)</span>' : ''}`;
      if (raid.checkpointLeft !== null) {
        const warn = `<span class="warnTxt">RUST DOGS: TALK OR LEAVE (${Math.ceil(raid.checkpointLeft)})</span>`;
        pr = pr ? `${warn}<br>${pr}` : warn;
      }
    }
    const gp = g.nearGun && g.nearGun();
    if (gp && !(raid && g.interactTarget && !g.interactTarget.passive)) pr = `${useHint()}: TAKE THE <b>${esc(WEAPONS[gp.key].name)}</b> <span class="warnTxt">(replaces your ${esc(A.weapons[0].def.name)})</span>`;
    else if (raid) { /* prompt already set */ }
    else if (g.gunOffer) pr = `NEW GUN: <b>${esc(WEAPONS[g.gunOffer].name)}</b> · ${useHint()} TO SWAP FOR YOUR ${esc(A.weapons[0].def.name)} <span class="warnTxt">(UNTIL NEXT WAVE)</span>`;
    else if (Math.hypot(P.pos.x - rs.x, P.pos.z - rs.z) < 2.6) pr = g.resupplyCd > 0 ? `RESUPPLY RECHARGING ${Math.ceil(g.resupplyCd)}s` : `${useHint()} TO RESUPPLY`;
    if (pr !== this.lastPrompt) { el.prompt.innerHTML = pr; el.prompt.style.opacity = pr ? 1 : 0; this.lastPrompt = pr; }
    // damage indicators
    for (let i = this.dmgList.length - 1; i >= 0; i--) {
      const d = this.dmgList[i];
      d.t -= dt;
      if (d.t <= 0) { d.el.remove(); this.dmgList.splice(i, 1); continue; }
      d.el.style.transform = `rotate(${this.screenAngle(d.pos)}rad)`;
      d.el.style.opacity = Math.min(1, d.t / 0.6);
    }
    // grenade indicators
    let ni = 0;
    for (const gr of g.grenades) {
      if (ni >= this.nadeEls.length) break;
      const dd = gr.pos.distanceTo(P.pos);
      if (dd > 8 || P.dead) continue;
      const e = this.nadeEls[ni++];
      e.style.display = 'block';
      e.style.transform = `rotate(${this.screenAngle(gr.pos)}rad)`;
      e.firstChild.style.transform = `rotate(${-this.screenAngle(gr.pos)}rad)`;
      e.classList.toggle('close', dd < 4.5);
    }
    for (; ni < this.nadeEls.length; ni++) this.nadeEls[ni].style.display = 'none';
    // banner
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) el.banner.classList.remove('show'); }
    if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) el.subtitle.classList.remove('show'); }
    this.drawDetection();
    this.drawBoss();
    this.drawMark();
    const fogged = g.mut('fog');
    if (fogged !== this.lastFog) { this.lastFog = fogged; el.mm.style.visibility = fogged ? 'hidden' : ''; }
    if (!fogged) this.drawMinimap();
  }

  // stealth: an eye for each raider who is starting to notice you, pointing their way.
  // It fills as they grow suspicious and turns red when they've made you.
  drawDetection() {
    const g = this.g, P = g.player;
    let n = 0;
    if (!P.dead) {
      const list = g.enemies.filter(e => !e.dead && e.sus > 0.04 && e.sus < 1 && e.state !== 'combat').sort((a, b) => b.sus - a.sus);
      for (const e of list) {
        if (n >= this.detEls.length) break;
        const d = this.detEls[n++], a = this.screenAngle(e.pos);
        d.style.display = 'block';
        d.style.transform = `rotate(${a}rad)`;
        d.firstChild.style.transform = `rotate(${-a}rad) scale(${0.7 + e.sus * 0.6})`;
        d.firstChild.style.opacity = 0.35 + e.sus * 0.65;
        d.className = 'det' + (e.sus > 0.5 ? ' hot' : '');
      }
    }
    for (; n < this.detEls.length; n++) this.detEls[n].style.display = 'none';
  }

  drawBoss() {
    const g = this.g, b = g.enemies.find(e => e.boss && !e.dead && (e.state === 'combat' || e.bossSeen));
    const on = !!b;
    if (on !== this.bossOn) { this.bossOn = on; this.el.boss.classList.toggle('show', on); }
    if (!b) return;
    b.bossSeen = true;
    if (this.bossFor !== b) { this.bossFor = b; this.el.bossName.textContent = b.bossName; }
    this.el.bossFill.style.width = clamp(b.hp / b.maxHp * 100, 0, 100) + '%';
  }

  // the point you pinged on the map, drawn in the world with its distance
  drawMark() {
    const g = this.g, m = g.ping, el = this.el.mark;
    if (!m || g.player.dead) { if (this.markOn) { this.markOn = false; el.style.display = 'none'; } return; }
    const v = HUD._v.set(m.x, (m.y || 0) + 1.6, m.z).project(g.camera);
    const behind = v.z > 1;
    let x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight;
    if (behind) { x = innerWidth - x; y = innerHeight - 40; }
    x = clamp(x, 30, innerWidth - 30); y = clamp(y, 60, innerHeight - 60);
    const d = Math.hypot(m.x - g.player.pos.x, m.z - g.player.pos.z);
    if (d < 2.5) { g.ping = null; return; }
    if (!this.markOn) { this.markOn = true; el.style.display = 'block'; }
    el.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
    const txt = Math.round(d) + ' m';
    if (txt !== this.markTxt) { this.markTxt = txt; el.lastChild.textContent = txt; }
  }

  drawMinimap() {
    const g = this.g, P = g.player, c = this.mmCtx, W = this.el.mm.width;
    const S = g.level.mapScale, viewR = 38, scale = (W / 2) / viewR, C = this.pal(), crateR = Perks.val('crateRange');
    const diamond = (x, y, r) => { c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fill(); };
    c.save();
    c.clearRect(0, 0, W, W);
    c.beginPath(); c.arc(W / 2, W / 2, W / 2 - 2, 0, TAU); c.clip();
    c.fillStyle = '#1a1d18'; c.fillRect(0, 0, W, W);
    c.translate(W / 2, W / 2);
    c.rotate(P.yaw);
    c.scale(scale / S, scale / S);
    c.translate(-(P.pos.x + 50) * S, -(P.pos.z + 50) * S);
    c.drawImage(g.level.mapCanvas, 0, 0);
    const rs = g.level.resupply;
    if (g.mode === 'raid') {
      const raid = g.raid, at = (p) => [(p.x + 50) * S, (p.z + 50) * S];
      for (const z of raid.zones) {
        const [x, y] = at(z.pos);
        c.fillStyle = C.zoneFill; c.beginPath(); c.arc(x, y, z.r * S, 0, TAU); c.fill();
        c.strokeStyle = C.zone; c.lineWidth = 3; c.stroke();
      }
      for (const cr of raid.crates) {
        if (cr.opened) continue;
        const [x, y] = at(cr.pos);
        const near = Math.hypot(cr.pos.x - P.pos.x, cr.pos.z - P.pos.z) < crateR;
        if (cr.isCache || cr.lostGear) { c.fillStyle = '#ffd34a'; c.beginPath(); c.arc(x, y, 7, 0, TAU); c.fill(); c.strokeStyle = '#000'; c.lineWidth = 2; c.stroke(); }
        else if (cr.marked) { c.strokeStyle = '#ffd34a'; c.lineWidth = 3; c.strokeRect(x - 6, y - 6, 12, 12); }
        else if (near && !cr.owner) { c.fillStyle = 'rgba(255,211,74,0.7)'; c.fillRect(x - 3, y - 3, 6, 6); }
      }
      if (g.level.tower && Tower.stage() < 5) {
        const [x, y] = at(g.level.tower);
        c.fillStyle = '#e8f0ff'; c.beginPath(); c.moveTo(x, y - 11); c.lineTo(x + 8, y + 8); c.lineTo(x - 8, y + 8); c.closePath(); c.fill();
      }
      for (const o of raid.objectives) {
        const [x, y] = at(o.pos);
        c.strokeStyle = '#ffc23a'; c.lineWidth = 3; c.beginPath(); c.moveTo(x, y - 9); c.lineTo(x + 9, y); c.lineTo(x, y + 9); c.lineTo(x - 9, y); c.closePath(); c.stroke();
      }
      for (const sv of g.survivors) {
        if (sv.dead) continue;
        const st = sv.status();
        c.fillStyle = st === 'hostile' ? C.foe : st === 'wary' ? C.wary : sv.ally ? C.ally : C.friend;
        const [x, y] = at(sv.pos);
        if (st === 'hostile') diamond(x, y, sv.isGuard ? 5 : 7); else { c.beginPath(); c.arc(x, y, sv.isGuard ? 4 : 6, 0, TAU); c.fill(); }
      }
      if (typeof RaidEvents !== 'undefined') RaidEvents.drawMap(c, at, raid, C);
    } else {
      // resupply marker
      c.fillStyle = '#7fd36a';
      c.fillRect((rs.x + 50) * S - 4, (rs.z + 50) * S - 4, 8, 8);
    }
    // enemies
    const uav = g.uavT > 0;
    for (const e of g.enemies) {
      if (e.dead) continue;
      if (!uav && e.revealT <= 0 && !e.marked && !e.bounty && !(e.tier && g.mode === 'raid' && Upg.lvl('S3') >= 2)) continue;
      if (e.neutral) continue;
      c.fillStyle = e.marked ? C.mark : e.bounty ? C.bounty : C.foe;
      diamond((e.pos.x + 50) * S, (e.pos.z + 50) * S, e.boss ? 9 : 6);
    }
    for (const gp of g.gunPickups || []) { if (gp.done) continue; c.fillStyle = '#ffd34a'; c.fillRect((gp.pos.x + 50) * S - 5, (gp.pos.z + 50) * S - 2, 10, 4); }
    if (g.ping) { c.strokeStyle = '#fff'; c.lineWidth = 3; c.beginPath(); c.arc((g.ping.x + 50) * S, (g.ping.z + 50) * S, 8, 0, TAU); c.stroke(); }
    if (typeof Coop !== 'undefined' && Coop.active) Coop.drawMap(c, S, C);
    for (const gr of g.grenades) {
      c.fillStyle = '#ffb347';
      c.beginPath(); c.arc((gr.pos.x + 50) * S, (gr.pos.z + 50) * S, 3.5, 0, TAU); c.fill();
    }
    if (g.strikeMarker) {
      c.strokeStyle = '#ff5040'; c.lineWidth = 3;
      c.beginPath(); c.arc((g.strikeMarker.x + 50) * S, (g.strikeMarker.z + 50) * S, 18, 0, TAU); c.stroke();
    }
    c.restore();
    // view cone + player arrow
    c.save();
    c.translate(W / 2, W / 2);
    const fov = THREE.MathUtils.degToRad(g.camera.fov) * g.camera.aspect * 0.5;
    const grd = c.createRadialGradient(0, 0, 0, 0, 0, W / 2);
    grd.addColorStop(0, 'rgba(255,255,255,0.22)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = grd;
    c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, W / 2, -Math.PI / 2 - fov / 2, -Math.PI / 2 + fov / 2); c.closePath(); c.fill();
    c.fillStyle = '#ffe36e';
    c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 6); c.lineTo(0, 3); c.lineTo(-5, 6); c.closePath(); c.fill();
    c.restore();
    // ring + compass N
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 2;
    c.beginPath(); c.arc(W / 2, W / 2, W / 2 - 2, 0, TAU); c.stroke();
    // world north (-z) after the map is rotated by yaw
    const nx = W / 2 + Math.sin(P.yaw) * (W / 2 - 12);
    const ny = W / 2 - Math.cos(P.yaw) * (W / 2 - 12);
    c.fillStyle = '#fff'; c.font = 'bold 12px Rajdhani, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('N', nx, ny);
  }
}
HUD._v = new V3();
