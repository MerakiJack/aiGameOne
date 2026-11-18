import './missions.js';   // load order: see main.js
import { TAU, rand } from './util.js';
import { Sound } from './audio.js';
import { Enemy } from './enemies.js';
import { World } from './world.js';
import { LootCrate } from './survivors.js';
import { IS_TOUCH } from './touch.js';
import { Pad } from './gamepad.js';
// Guided first raid. On the very first Extraction raid of a new world, Marlow waits by the gate
// and the game walks the player through the loop one step at a time: move, talk, loot, fight,
// extract. It only runs once per world and can be skipped.

export const Tutorial = {
  active: false, step: 0, crate: null, target: null,

  shouldRun() { const s = World.s; return s.raids === 0 && !s.tutorialDone; },

  // called from Raid.start() after the usual setup
  begin(raid) {
    this.active = false;
    if (!this.pending) return;
    this.pending = false;
    const g = raid.g, L = g.level, nav = L.nav, P = g.player;
    const mar = raid.survivorById('marlow');
    if (!mar) return;
    this.active = true; this.step = 0; this.raid = raid; this.crate = null; this.target = null;
    // Marlow meets you a few metres inside the gate
    const fx = -Math.sin(L.startYaw), fz = -Math.cos(L.startYaw);
    const at = nav.randomWalkableNear(P.pos.x + fx * 9, P.pos.z + fz * 9, 2);
    mar.pos.copy(at); mar.home.copy(at); mar.homeYaw = L.startYaw + Math.PI; mar.yaw = mar.homeYaw;
    // a quiet town for the first few minutes
    for (const e of g.enemies) e.dispose();
    g.enemies = [];
    raid.reinforceT = 150;
    this.fwd = [fx, fz];
    g.timers.push({ t: 4.3, fn: () => this.show() });   // after the day banner clears
    g.timers.push({ t: 2.5, fn: () => { if (this.active && this.step === 0) raid.bark('MARLOW', 'Over here, operator. Come and talk before you walk into town.'); } });
  },

  STEPS() {
    const T = IS_TOUCH, G = Pad.active;
    if (G) return [
      ['Walk to <b>Marlow</b>, the blue dot on your map. Left stick moves, right stick looks.'],
      ['Press <b>X</b> to talk to Marlow. Pick replies with the d-pad and <b>A</b>. Ask him for work, then say goodbye.'],
      ['Marlow marked a crate for you: the yellow square on your map. Walk to it and press <b>X</b> to search it.'],
      ['A raider. <b>LT</b> aims, <b>RT</b> fires, <b>X</b> reloads.'],
      ['Now get out. Reach a <b>green flare</b> (green circle on your map), press <b>X</b> to call for exfil, and hold your ground until it arrives.'],
    ];
    return [
      [`Walk to <b>Marlow</b>, the blue dot on your map. ${T ? 'Left stick moves, drag the right side to look.' : 'WASD to move, mouse to look.'}`],
      [`${T ? 'Tap <b>USE</b>' : 'Press <b>E</b>'} to talk to Marlow. Ask him for work, then say goodbye.`],
      [`Marlow marked a crate for you: the yellow square on your map. Walk to it and ${T ? 'tap <b>USE</b>' : 'press <b>E</b>'} to search it.`],
      [`A raider. ${T ? 'Put your crosshair on him and hold it there: your gun fires by itself. Tap the screen to fire early.' : 'Left click to fire, right click to aim.'} ${T ? 'Tap the ammo counter' : 'Press <b>R</b>'} to reload.`],
      [`Now get out. Reach a <b>green flare</b> (green circle on your map), ${T ? 'tap <b>USE</b>' : 'press <b>E</b>'} to call for exfil, and hold your ground until it arrives.`],
    ];
  },

  show() {
    const el = document.getElementById('coach');
    if (!el) return;
    if (!this.active) { el.classList.remove('show'); return; }
    const steps = this.STEPS();
    el.innerHTML = `<div class="coachHead">FIRST RAID <span>${this.step + 1}/${steps.length}</span><button id="coachSkip">${Pad.active ? 'SKIP [BACK]' : IS_TOUCH ? 'SKIP' : 'SKIP [T]'}</button></div><div class="coachText">${steps[this.step][0]}</div>`;
    el.classList.add('show');
    for (const evName of ['click', 'touchend']) document.getElementById('coachSkip').addEventListener(evName, (ev) => { ev.stopPropagation(); ev.preventDefault(); this.finish(true); });
  },

  next() { this.step++; Sound.reward(); this.show(); },

  update(dt) {
    if (!this.active) return;
    const raid = this.raid, g = raid.g, P = g.player, L = g.level, nav = L.nav;
    const mar = raid.survivorById('marlow');
    if (g.input.pressed.has('KeyT') && g.state === 'playing') { this.finish(true); return; }
    if (this.step === 0) {
      if (!mar || mar.hostile) { this.finish(true); return; }
      if (mar.pos.distanceTo(P.pos) < 4.5) this.next();
    } else if (this.step === 1) {
      if (!mar || mar.hostile) { this.finish(true); return; }
      if (World.npc('marlow').met && g.state === 'playing' && !g.dialogue.sv) {
        // a marked crate a short walk further in
        const at = nav.randomWalkableNear(mar.pos.x + this.fwd[0] * 13, mar.pos.z + this.fwd[1] * 13, 3);
        this.crate = new LootCrate(g, at.x, at.z, { scrap: 3, medkit: 1 }, { label: 'MARKED CRATE', marked: true, yaw: rand(0, TAU) });
        raid.crates.push(this.crate);
        raid.bark('MARLOW', 'There\'s a crate up the street I haven\'t emptied. Call it a welcome gift.');
        this.next();
      }
    } else if (this.step === 2) {
      if (this.crate.opened || this.crate.touched) {   // searched and something taken (the rest can stay)
        // one raider, far enough away to see coming
        let at = null;
        for (const r of [26, 22, 18, 14]) { const q = nav.randomWalkableNear(P.pos.x + this.fwd[0] * r, P.pos.z + this.fwd[1] * r, 3); if (q && q.distanceTo(P.pos) > 10) { at = q; break; } }
        at = at || nav.randomWalkableNear(P.pos.x, P.pos.z, 14);
        const e = new Enemy(g, at.x, at.z, 0, 0);
        e.hp = 70; e.maxHp = 70; e.accuracy *= 0.5; e.patrol = false; e.state = 'combat'; e.lastSeen.copy(P.pos); e.seenT = 1;
        g.enemies.push(e); this.target = e;
        g.hud.banner('CONTACT', 'A raider is coming down the street.', 2.5);
        this.next();
      }
    } else if (this.step === 3) {
      if (this.target.dead) { raid.reinforceT = Math.min(raid.reinforceT, 60); this.next(); }
    }
    // step 4 ends when the raid does
  },

  // the raid ended (extracted or died), or the player skipped
  finish(skipped) {
    if (!this.active && !skipped) return;
    const was = this.active;
    this.active = false; this.pending = false;
    World.s.tutorialDone = true; World.save();
    this.show();
    if (was && skipped && this.raid && this.raid.active) {
      this.raid.g.hud.popup('TUTORIAL SKIPPED', '');
      this.raid.reinforceT = Math.min(this.raid.reinforceT, 40);
      for (let i = 0; i < 3; i++) this.raid.spawnRaider();
    }
  },
};
