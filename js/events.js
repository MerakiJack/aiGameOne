import './people.js';   // load order: see main.js
import { Bus, TAU, V3, damp, lerp, pick, rand, rnd } from './util.js';
import { Sound } from './audio.js';
import { Enemy } from './enemies.js';
import { Foes } from './foes.js';
import { FACTIONS, NPCS, World, bagAdd } from './world.js';
import { Meta, Perks } from './progress.js';
import { LootCrate, Survivor } from './survivors.js';
import { esc, richLoot, tierFor } from './raid.js';
import { Town, nameTag } from './missions.js';
import { Tutorial } from './tutorial.js';
// Things that happen to a raid whether you like it or not:
//   Weather     a sandstorm can roll in part-way through: you can't see, and neither can they
//   RaidEvents  one random event in most raids: a supply drop, raiders hitting a faction's door,
//               a convoy crossing town, or someone taken captive

// ------------------------------------------------------------------ sandstorms
export const Weather = {
  k: 0, state: 'clear', t: 0, at: null, base: null, emitT: 0,
  STORM: new THREE.Color(0xb48a56),

  reset(g) {
    if (this.base && g) this.apply(g, 0);
    this.k = 0; this.state = 'clear'; this.at = null; this.base = null;
  },
  plan(g, raid) {
    this.k = 0; this.state = 'clear'; this.base = null;
    const chance = raid.refinery ? 0.5 : raid.night ? 0.25 : 0.4;
    this.at = !Tutorial.pending && !g.daily && rnd() < chance ? rand(45, 170) : g.daily && g.dailyRng() < 0.4 ? 90 : null;
  },
  // how far raiders can see (1 clear .. 0.32 in the thick of it)
  sight() { return 1 - 0.68 * this.k; },
  label() { return this.state === 'storm' ? 'SANDSTORM' : this.state === 'warning' ? 'SANDSTORM COMING' : ''; },
  force(g) { this.at = 0; },      // tests and the trailer

  apply(g, k) {
    const b = this.base; if (!b) return;
    g.scene.fog.density = b.d * (1 + k * 10);
    g.scene.fog.color.copy(b.c).lerp(this.STORM, k * 0.85);
    if (g.scene.background && g.scene.background.isColor) g.scene.background.copy(g.scene.fog.color);
    g.sun.intensity = b.sun * (1 - 0.7 * k); g.hemi.intensity = b.hemi * (1 - 0.3 * k);
    const u = g.sky.material.uniforms; u.disc.value = 1 - k; u.cloudCover.value = lerp(b.cloud, 1, k);
  },
  update(g, dt) {
    if (g.mode !== 'raid' || !g.raid.active) return;
    const raid = g.raid, P = g.player;
    if (!this.base) this.base = { d: g.scene.fog.density, c: g.scene.fog.color.clone(), sun: g.sun.intensity, hemi: g.hemi.intensity, cloud: g.sky.material.uniforms.cloudCover.value };
    if (this.state === 'clear') {
      if (this.at !== null && raid.time >= this.at) { this.state = 'warning'; this.t = 12; g.hud.banner('SANDSTORM COMING', 'Visibility is about to drop. The raiders will be as blind as you are.', 4); Sound.sting('down'); }
      return;
    }
    let want = 0;
    if (this.state === 'warning') { want = 0.25; this.t -= dt; if (this.t <= 0) { this.state = 'storm'; this.t = rand(55, 85); } }
    else if (this.state === 'storm') { want = 1; this.t -= dt; if (this.t <= 0) { this.state = 'clearing'; g.hud.popup('THE STORM IS PASSING', ''); } }
    else if (this.k < 0.02) { this.state = 'clear'; this.at = null; this.k = 0; this.apply(g, 0); return; }
    this.k = damp(this.k, want, want > this.k ? 0.35 : 0.22, dt);
    this.apply(g, this.k);
    // sand streaming past, thinner under a roof
    this.emitT -= dt;
    if (this.emitT <= 0 && this.k > 0.08) {
      this.emitT = 0.03;
      const n = Math.round(this.k * (g.level.indoor(P.pos) ? 1 : 5)), wx = 13, wz = 4;
      for (let i = 0; i < n; i++) {
        const c = rand(0.62, 0.8);
        g.effects.dust.emit(P.pos.x - wx * 0.9 + rand(-14, 14), P.pos.y + rand(0.1, 4), P.pos.z - wz * 0.9 + rand(-14, 14), wx + rand(-2, 2), rand(-0.3, 0.6), wz + rand(-2, 2), rand(1.2, 2), rand(0.5, 1.4), 0.4, c, c * 0.84, c * 0.6, 0.32 * this.k, 0, 0);
      }
    }
  },
};
Bus.on('reset', (g) => Weather.reset(g));
Bus.on('raidStart', (g, raid) => Weather.plan(g, raid));
Bus.on('update', (g, dt) => Weather.update(g, dt));
Bus.on('raidEnd', (g, raid, info) => { if (info.how === 'extract' && Weather.state === 'storm') Meta.stat('stormExtracts'); });

// ------------------------------------------------------------------ random raid events
export const EVENT_NAMES = { drop: 'SUPPLY DROP', fight: 'FIREFIGHT', convoy: 'CONVOY', hostage: 'CAPTIVE' };
export const RaidEvents = {
  plan(g, raid) {
    raid.ev = null; raid.evDone = false;
    const roll = g.daily ? g.dailyRng : rnd;
    raid.evAt = Tutorial.pending ? null : roll() < 0.7 ? 40 + roll() * 110 : null;
    const kinds = ['drop', 'fight', 'convoy', 'hostage'];
    raid.evKind = kinds[Math.floor(roll() * kinds.length)];
  },
  // a reachable spot some way from the player
  spot(raid, min, max) {
    const g = raid.g, P = g.player, c = g.level.spawnPoints.filter(p => { const d = p.distanceTo(P.pos); return d > min && d < max; });
    const p = pick(c.length ? c : g.level.spawnPoints);
    return g.level.nav.randomWalkableNear(p.x, p.z, 2);
  },
  // send a raider to walk somewhere and hang about there (they still fight if they see you)
  send(e, to) { e.patrol = true; e.investT = 999; e.investPos.copy(to); e.sus = Math.max(e.sus, 0.2); e.path = null; e.repathT = 0; },
  // the survivor whose people a district's event is about
  localLeader(raid) { const L = raid.g.level; return L.biome === 'harbour' ? 'sable' : L.biome === 'refinery' ? 'okoro' : 'ines'; },

  start(raid, kind) {
    const g = raid.g, s = World.s, L = g.level, nav = L.nav;
    const ev = { kind, t: 0, done: false };
    if (kind === 'drop') {
      const at = this.spot(raid, 22, 60);
      ev.pos = at; ev.fallY = 46;
      const m = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 0.8), new THREE.MeshStandardMaterial({ color: 0x8a5a1e, roughness: 0.7 })); box.castShadow = true; m.add(box);
      const chute = new THREE.Mesh(new THREE.SphereGeometry(1.9, 12, 6, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8d2bc, roughness: 1, side: THREE.DoubleSide })); chute.position.y = 2.6; chute.scale.y = 0.6; m.add(chute);
      for (const a of [0, 1.57, 3.14, 4.71]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 2.9, 3), chute.material); l.position.set(Math.cos(a) * 0.9, 1.5, Math.sin(a) * 0.9); l.rotation.set(Math.sin(a) * 0.32, 0, -Math.cos(a) * 0.32); m.add(l); }
      m.position.set(at.x, ev.fallY, at.z); g.scene.add(m); ev.mesh = m;
      ev.smoke = g.effects.addSmokeColumn(new V3(at.x, 0, at.z), [1, 0.5, 0.1]);
      Sound.jet();
      g.hud.banner('SUPPLY DROP INBOUND', 'Orange smoke marks it. The raiders have seen it too.', 4);
    } else if (kind === 'fight') {
      // raiders hit a faction's door. At war, the other side paid for it.
      const ids = Object.keys(L.sites).filter(id => id !== 'juno' && id !== 'haddad' && s.npcs[id] && s.npcs[id].alive && !raid.hostile[NPCS[id].faction] && raid.survivorById(id));
      if (!ids.length) return null;
      const war = s.war && ids.find(id => NPCS[id].faction === s.war.b || NPCS[id].faction === s.war.a);
      const id = war || pick(ids), st = L.sites[id], f = NPCS[id].faction;
      ev.leader = id; ev.faction = f; ev.site = new V3(st.door[0] + st.out[0] * 6, 0, st.door[1] + st.out[1] * 6);
      ev.paidBy = war ? (s.war.a === f ? s.war.b : s.war.a) : null;
      ev.attackers = []; ev.playerKills = 0; ev.lost = 0; ev.shotT = 2;
      const n = 3 + (s.day >= 5 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const from = nav.randomWalkableNear(ev.site.x + st.out[0] * 16 + rand(-8, 8), ev.site.z + st.out[1] * 16 + rand(-8, 8), 4);
        const e = Foes.spawn(g, from.x, from.z, raid.diff, i === 0 && s.day >= 3 ? 1 : 0, null);
        this.send(e, ev.site); e.eventFight = true; ev.attackers.push(e);
      }
      g.hud.banner(`${FACTIONS[f].name.toUpperCase()} UNDER ATTACK`, ev.paidBy ? `Raiders paid by the ${FACTIONS[ev.paidBy].name} are hitting ${NPCS[id].name}'s door. Whose side are you on?` : `Raiders are hitting ${NPCS[id].name}'s door. Help, or stay out of it.`, 5);
      Sound.horn();
    } else if (kind === 'convoy') {
      const E = L.plan.entry, pt = (dp) => E.axis === 'x' ? new V3(E.s * (49.5 - dp), 0, E.off) : new V3(E.off, 0, E.s * (49.5 - dp));
      const from = pt(92), to = pt(16);
      ev.to = to; ev.members = [];
      for (let i = 0; i < 4; i++) {
        const q = nav.randomWalkableNear(from.x, from.z, 4);
        const e = Foes.spawn(g, q.x, q.z, raid.diff, i === 1 ? 1 : 0, i === 0 ? 'heavy' : null);
        this.send(e, to);
        if (i === 0) { e.mule = true; e.dropGun = null; e.marked = true; nameTag(e, 'CONVOY MULE', 'CARRYING THE STRONGBOX', '#ffc23a'); ev.mule = e; }
        ev.members.push(e);
      }
      g.hud.banner('CONVOY ON THE MAIN ROAD', 'Raiders are moving a strongbox through. It won\'t be here for long.', 4.5);
      Sound.mech(260, 0.7, 0.25);
    } else if (kind === 'hostage') {
      const id = this.localLeader(raid);
      if (!s.npcs[id].alive || raid.hostile[NPCS[id].faction]) return null;
      const at = this.spot(raid, 28, 70);
      const cap = new Survivor(g, id, at.x, at.z, { guard: true, difficulty: 1, yaw: rand(0, TAU) });
      cap.captive = true; cap.guardTitle = 'CAPTIVE'; cap.tagState = ''; cap.drawTag(); cap.hp = cap.maxHp = 400;
      g.survivors.push(cap);
      ev.captive = cap; ev.leader = id; ev.pos = at.clone(); ev.captors = [];
      for (let i = 0; i < 3; i++) { const q = nav.randomWalkableNear(at.x, at.z, 4); const e = Foes.spawn(g, q.x, q.z, raid.diff, i === 0 && s.day >= 3 ? 1 : 0, null); this.send(e, at); ev.captors.push(e); }
      g.hud.banner('SOMEONE HAS BEEN TAKEN', `Raiders are holding one of ${NPCS[id].name}'s people. They're marked on your map.`, 4.5);
      Sound.sting('down');
    }
    return ev;
  },

  update(raid, dt) {
    const g = raid.g, P = g.player;
    if (!raid.ev) {
      if (raid.evAt !== null && raid.evAt !== undefined && !raid.evDone && raid.time >= raid.evAt) { raid.evDone = true; raid.ev = this.start(raid, raid.evKind); }
      return;
    }
    const ev = raid.ev; ev.t += dt;
    if (ev.done) return;
    if (ev.kind === 'drop') {
      if (ev.mesh) {
        ev.fallY = Math.max(0.4, ev.fallY - 6.5 * dt);
        ev.mesh.position.y = ev.fallY; ev.mesh.rotation.y += dt * 0.4;
        if (ev.fallY <= 0.4) {
          g.scene.remove(ev.mesh); ev.mesh = null; g.effects.dustKick(ev.pos);
          const loot = richLoot(3); bagAdd(loot, 'plate'); bagAdd(loot, 'medkit');
          ev.crate = new LootCrate(g, ev.pos.x, ev.pos.z, loot, { kind: 'drop', label: 'SUPPLY DROP', marked: true });
          raid.crates.push(ev.crate);
          const sn = Sound.spatial(P.pos, P.yaw, ev.pos, 90); Sound.thud(); Sound.woodBreak(0.2 + sn.vol * 0.4, sn.pan);
          // they want it too
          for (let i = 0; i < 3; i++) { const e = raid.spawnRaider(tierFor(raid.time + raid.clockBonus), null, i === 2 ? raid.rollArch() : null); this.send(e, ev.pos); }
        }
      } else if (ev.crate.opened || ev.crate.touched || ev.t > 240) { ev.done = true; g.effects.removeSmokeColumn(ev.smoke); }
    } else if (ev.kind === 'fight') {
      const atk = ev.attackers.filter(e => !e.dead), def = g.survivors.filter(sv => sv.faction === ev.faction && sv.isGuard && !sv.dead && !sv.ally && !sv.captive);
      ev.shotT -= dt;
      // the two sides trade fire for real: tracers, noise, and people going down
      if (ev.shotT <= 0 && atk.length && def.length) {
        ev.shotT = rand(0.35, 0.8);
        const a = pick(atk), d = pick(def), aTurn = rnd() < 0.5;
        const from = aTurn ? a : d, to = aTurn ? d : a;
        if (from.pos.distanceTo(to.pos) < 42 && from.state !== 'combat' && g.lineClear(from.chest(new V3()), to.chest(new V3()))) {
          const mz = new V3(); from.muzzle.getWorldPosition(mz);
          const hit = rnd() < 0.2, tp = to.chest(new V3()); if (!hit) tp.add(new V3(rand(-1, 1), rand(-0.4, 0.8), rand(-1, 1)));
          g.effects.tracer(mz, tp, 260, 2.5); g.effects.muzzleFlash(mz, 0.6);
          const sn = Sound.spatial(P.pos, P.yaw, from.pos, 130); Sound.gun('rifle', 0.2 + sn.vol * 0.5, sn.pan, sn.dist > 25);
          from.yaw = Math.atan2(-(to.pos.x - from.pos.x), -(to.pos.z - from.pos.z)); from.recoil = 0.06;
          if (hit) {
            const dir = new V3(to.pos.x - from.pos.x, 0, to.pos.z - from.pos.z).normalize();
            const hp0 = to.hp, state0 = to.state, seen0 = to.seenT;
            if (Enemy.prototype.takeDamage.call(to, 30, false, dir, 'ally')) {
              if (to instanceof Survivor) { ev.lost++; g.hud.feed(`<span class="foe">RAIDER</span> <span class="wpn">killed</span> <span class="you">${FACTIONS[ev.faction].name.toUpperCase()} GUARD</span>`); }
              else { raid.onRaiderKilled(to, true); g.hud.feed(`<span class="you">${FACTIONS[ev.faction].name.toUpperCase()}</span> <span class="wpn">killed</span> <span class="foe">${esc(to.label())}</span>`); }
            } else if (!(to instanceof Survivor) && state0 !== 'combat') { to.state = state0; to.seenT = seen0; }   // shot by a guard: it doesn't tell them where YOU are
            void hp0;
          }
        }
      }
      if (!atk.length || ev.t > 150) {
        ev.done = true;
        const won = !atk.length, helped = ev.playerKills > 0;
        if (won && helped) {
          World.remember(ev.leader, 'Raiders hit our door and the operator stood with us until they were all down.', { trust: 14, gossip: 0.8 });
          Town.credit(ev.faction, 1);
          if (ev.paidBy) { const rival = Town.leader(ev.paidBy); if (rival && World.s.npcs[rival].alive) World.remember(rival, `The raiders I paid to hit ${NPCS[ev.leader].name} were cut down by the operator.`, { trust: -8, gossip: 0.4 }); }
          g.hud.banner('ATTACK BEATEN OFF', `${NPCS[ev.leader].name} saw whose side you were on.`, 4); Sound.reward(); Perks.give(50, 'event');
        } else if (won) g.hud.popup(`${FACTIONS[ev.faction].name.toUpperCase()} HELD THEIR GROUND`, '');
        else for (const e of atk) { e.investT = 0; e.eventFight = false; }
        if (ev.lost >= 2) { Town.credit(ev.faction, -1); if (!helped) World.remember(ev.leader, 'Raiders hit us and we buried two. The operator was in town and did nothing.', { trust: -4, gossip: 0.3 }); }
      }
    } else if (ev.kind === 'convoy') {
      for (const e of ev.members) {
        if (e.dead || e.gone || e.state === 'combat' || e.sus >= 1) continue;
        if (e.pos.distanceTo(ev.to) < 5) e.dispose();            // through the gate and gone
      }
      if (ev.mule.dead && !ev.paid) {
        ev.paid = true; ev.done = true;
        const loot = richLoot(4), u = rnd() < 0.5 && !World.s.found.blackbox ? 'blackbox' : null; if (u) bagAdd(loot, u);
        raid.crates.push(new LootCrate(g, ev.mule.pos.x - 0.5, ev.mule.pos.z, loot, { kind: 'strongbox', label: 'CONVOY STRONGBOX', marked: true }));
        g.hud.banner('THE MULE IS DOWN', 'The convoy\'s strongbox is on the road.', 3.5); Perks.give(40, 'event');
      } else if (ev.mule.gone && !ev.mule.dead) { ev.done = true; g.hud.popup('THE CONVOY GOT THROUGH', 'warn'); }
    } else if (ev.kind === 'hostage') {
      if (ev.captive.dead) { ev.done = true; return; }
      if (ev.freed) {
        ev.freed -= dt;
        if (ev.freed <= 0) { ev.captive.dispose(); g.survivors = g.survivors.filter(x => x !== ev.captive); ev.done = true; }
      }
    }
  },

  // HUD status line while an event is on
  status(raid) {
    const ev = raid.ev; if (!ev || ev.done) return null;
    if (ev.kind === 'fight') return `${FACTIONS[ev.faction].name.toUpperCase()} UNDER ATTACK · ${ev.attackers.filter(e => !e.dead).length} RAIDERS LEFT`;
    if (ev.kind === 'hostage' && !ev.freed) return ev.captors.some(e => !e.dead) ? 'CAPTIVE HELD BY RAIDERS' : 'CAPTORS DOWN · CUT THE CAPTIVE LOOSE';
    if (ev.kind === 'drop' && ev.mesh) return 'SUPPLY DROP DESCENDING';
    if (ev.kind === 'convoy') return 'CONVOY CROSSING TOWN';
    return null;
  },
  target(raid) {
    const ev = raid.ev, P = raid.g.player;
    if (!ev || ev.done || ev.kind !== 'hostage' || ev.freed || ev.captive.dead) return null;
    if (Math.hypot(P.pos.x - ev.captive.pos.x, P.pos.z - ev.captive.pos.z) > 2.6) return null;
    return ev.captors.some(e => !e.dead) ? { kind: 'info', text: 'DEAL WITH THE CAPTORS FIRST', passive: true } : { kind: 'event', act: 'free', text: 'CUT THE CAPTIVE LOOSE' };
  },
  interact(raid, t) {
    const ev = raid.ev, g = raid.g;
    if (!ev || t.act !== 'free' || ev.freed) return;
    ev.freed = 7; ev.captive.captive = false; ev.captive.guardTitle = 'FREED'; ev.captive.tagState = ''; ev.captive.drawTag();
    World.remember(ev.leader, 'Raiders took one of ours. The operator killed them and cut our person loose.', { trust: 16, gossip: 0.9 });
    Town.credit(NPCS[ev.leader].faction, 1);
    raid.giveItems({ key: 1 });
    raid.bark('CAPTIVE', 'Thank you. Thank you. I took this off one of them. It\'s yours.');
    g.hud.popup('CAPTIVE FREED · +1 RUSTED KEY', 'bonus'); Sound.reward(); Perks.give(60, 'event'); Bus.emit('jobDone', ev.leader);
  },
  // fights count the raiders you put down yourself
  onKill(g, e) { const ev = g.mode === 'raid' && g.raid.ev; if (ev && ev.kind === 'fight' && e.eventFight) ev.playerKills++; },
  onRaidEnd(g, raid, info) {
    const ev = raid.ev;
    if (ev && ev.kind === 'hostage' && !ev.freed && !ev.captive.dead && World.s.npcs[ev.leader].alive) {
      Town.credit(NPCS[ev.leader].faction, -1);
      World.remember(ev.leader, 'Raiders carried off one of ours and nobody stopped them.', { trust: 0, gossip: 0 });
    }
    if (ev && ev.mesh) g.scene.remove(ev.mesh);
    if (ev && ev.smoke) g.effects.removeSmokeColumn(ev.smoke);
  },
  drawMap(c, at, raid, C) {
    const ev = raid.ev; if (!ev || ev.done) return;
    const mark = (p, col, ch) => { const [x, y] = at(p); c.fillStyle = col; c.beginPath(); c.arc(x, y, 9, 0, TAU); c.fill(); c.fillStyle = '#000'; c.font = 'bold 14px Rajdhani, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(ch, x, y + 1); };
    if (ev.kind === 'drop') mark(ev.pos, '#ff9a1f', '▼');
    else if (ev.kind === 'fight') mark(ev.site, C.foe, '!');
    else if (ev.kind === 'hostage' && !ev.freed) mark(ev.captive.pos, C.friend, '?');
  },
};
Bus.on('raidStart', (g, raid) => RaidEvents.plan(g, raid));
Bus.on('kill', (g, e) => RaidEvents.onKill(g, e));
Bus.on('raidEnd', (g, raid, info) => RaidEvents.onRaidEnd(g, raid, info));
Bus.on('reset', (g) => { const ev = g.raid && g.raid.ev; if (ev) { if (ev.mesh) g.scene.remove(ev.mesh); if (ev.smoke) g.effects.removeSmokeColumn(ev.smoke); g.raid.ev = null; } });
