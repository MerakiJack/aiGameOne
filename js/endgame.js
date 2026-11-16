import './tutorial.js';   // load order: see main.js
import { Sound } from './audio.js';
import { ITEMS, NPCS, World, bagAdd, bagCount, bagTake, bagText } from './world.js';
import { Upg } from './upgrades.js';
import { tierFor } from './raid.js';
import { Endings } from './factions.js';
// The long game: repair the harbour's radio tower over several raids, hold it while the
// distress call goes out, then extract one last time to be evacuated.

export const TOWER_STAGES = [
  { name: 'Transmitter', need: { radio: 4 }, done: 'The transmitter hums. It needs power.' },
  { name: 'Generator', need: { fuel: 4 }, done: 'The generator turns over. The antenna is still dead.' },
  { name: 'Antenna', need: { scrap: 8, watch: 2 }, done: 'The antenna is rewired with gold contacts. The tower is ready to broadcast.' },
];
export const BROADCAST_TIME = 120;

export const Tower = {
  st() { const s = World.s; if (!s.tower) s.tower = { stage: 0, given: {} }; return s.tower; },
  // 0-2 repairing, 3 ready to broadcast, 4 signal sent (extract to win), 5 evacuated
  stage() { return this.st().stage; },
  needs() {
    const t = this.st(), S = TOWER_STAGES[t.stage];
    if (!S) return {};
    const out = {};
    for (const [k, n] of Object.entries(S.need)) { const left = n - (t.given[k] || 0); if (left > 0) out[k] = left; }
    return out;
  },
  summary() {
    const t = this.st();
    if (t.stage >= 5) return 'You were evacuated. The tower still stands.';
    if (t.stage === 4) return 'Signal sent. Reach any flare and call for exfil to be evacuated.';
    if (t.stage === 3) return 'Repaired. Start the broadcast at the tower and hold it for two minutes.';
    return `Stage ${t.stage + 1}/3, ${TOWER_STAGES[t.stage].name}: needs ${bagText(this.needs())}.`;
  },

  // harbour raids bring the parts the current stage needs out of the stash
  packParts(raid) {
    if (raid.g.level.biome !== 'harbour') return;
    const s = World.s, packed = {};
    for (const [k, n] of Object.entries(this.needs())) {
      const take = Math.min(n, s.stash[k] || 0, Math.max(0, Upg.bagSize() - bagCount(raid.bag)));
      if (take > 0) { bagTake(s.stash, k, take); bagAdd(raid.bag, k, take); bagAdd(packed, k, take); }
    }
    raid.packedForTower = packed;
  },

  target(raid) {
    const g = raid.g, T = g.level.tower, P = g.player;
    if (!T || Math.hypot(P.pos.x - T.x, P.pos.z - T.z) > 4.2) return null;
    const t = this.st();
    if (t.stage < 3) {
      const need = this.needs(), have = Object.keys(need).filter(k => (raid.bag[k] || 0) > 0);
      if (have.length) return { kind: 'tower', text: `INSTALL ${have.map(k => ITEMS[k].name.toUpperCase()).join(' + ')} IN THE TOWER` };
      return { kind: 'towerInfo', text: `RADIO TOWER — NEEDS ${bagText(need).toUpperCase()}`, passive: true };
    }
    if (t.stage === 3 && raid.broadcastT === null) return { kind: 'tower', text: 'START THE BROADCAST (HOLD THE TOWER 2:00)' };
    return null;
  },

  interact(raid) {
    const g = raid.g, t = this.st();
    if (t.stage < 3) {
      const need = this.needs(); let any = false;
      for (const [k, n] of Object.entries(need)) {
        const give = Math.min(n, raid.bag[k] || 0);
        if (give > 0) { bagTake(raid.bag, k, give); t.given[k] = (t.given[k] || 0) + give; g.hud.popup(`INSTALLED ${give} ${ITEMS[k].name.toUpperCase()}`, 'bonus'); any = true; }
      }
      if (!any) return;
      Sound.mech(1400, 0.5, 0.12);
      if (!Object.keys(this.needs()).length) {
        const S = TOWER_STAGES[t.stage];
        t.stage++; t.given = {};
        g.hud.banner(`${S.name.toUpperCase()} REPAIRED`, S.done, 4.5);
        Sound.reward();
        for (const id of Object.keys(NPCS)) if (World.npc(id).alive) World.remember(id, `The operator is repairing the old harbour radio tower (${S.name.toLowerCase()} fixed). If it works, help might actually come.`, { trust: 4, gossip: 0 });
      }
      World.save();
    } else if (t.stage === 3 && raid.broadcastT === null) {
      raid.broadcastT = 0; raid.broadcastWave = 0;
      g.hud.banner('BROADCASTING', 'Every raider in the harbour can hear it. Hold the tower.', 4);
      Sound.horn();
    }
  },

  update(raid, dt) {
    if (raid.broadcastT === null || raid.broadcastT === undefined) return;
    const g = raid.g, T = g.level.tower, P = g.player, t = this.st();
    if (!T || t.stage !== 3 || P.dead) return;
    const near = Math.hypot(P.pos.x - T.x, P.pos.z - T.z) < 14;
    raid.broadcastNear = near;
    if (near) raid.broadcastT += dt;
    // waves converge on the tower
    raid.broadcastWave -= dt;
    if (raid.broadcastWave <= 0) {
      raid.broadcastWave = 18;
      const alive = g.enemies.filter(e => !e.dead).length;
      for (let i = 0; i < 3 && alive + i < 9; i++) {
        const e = raid.spawnRaider(tierFor(raid.time + 150), [20, 40]);
        e.state = 'combat'; e.lastSeen.copy(P.pos); e.seenT = 1; e.alertT = 40; e.patrol = false;
      }
    }
    if (raid.broadcastT >= BROADCAST_TIME) {
      raid.broadcastT = null;
      t.stage = 4; World.save();
      g.hud.banner('SIGNAL SENT', 'Evacuation is inbound. Reach a flare and call for exfil.', 6);
      Sound.reward();
    }
  },

  status(raid) {
    if (raid.broadcastT === null || raid.broadcastT === undefined) return this.stage() === 4 ? 'EVAC INBOUND — REACH A FLARE' : null;
    const left = Math.max(0, BROADCAST_TIME - raid.broadcastT);
    return raid.broadcastNear === false ? 'RETURN TO THE TOWER — BROADCAST PAUSED' : `BROADCASTING ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  },

  // called on extraction: true if this was the evacuation
  onExtract(raid) {
    const t = this.st();
    if (t.stage !== 4) return false;
    t.stage = 5; World.s.evacDay = World.s.day; World.save();
    return true;
  },

  showEnding(game) {
    if (typeof Endings !== 'undefined') { Endings.show(game, 'evac'); return; }
    const s = World.s, el = document.getElementById('ending');
    const friends = Object.keys(NPCS).filter(id => s.npcs[id].alive && s.npcs[id].trust >= 30).map(id => NPCS[id].name);
    const dead = Object.keys(NPCS).filter(id => !s.npcs[id].alive).map(id => NPCS[id].name);
    const who = friends.length ? `${friends.join(', ')} ${friends.length === 1 ? 'was' : 'were'} on the helicopter with you.` : 'Nobody from town trusted you enough to come along.';
    document.getElementById('endingBody').innerHTML = `
      <p>The signal reached a relief convoy two valleys over. On day ${s.day} a helicopter set down on your flare.</p>
      <p>${who}${dead.length ? ` ${dead.join(', ')} did not live to see it.` : ''}</p>
      <div class="endStats"><div><span>DAYS</span><b>${s.day}</b></div><div><span>RAIDS</span><b>${s.raids}</b></div><div><span>EXTRACTED</span><b>${s.extracted}</b></div><div><span>K.I.A.</span><b>${s.deaths}</b></div></div>
      <p class="hint">You can keep playing this world, or start a new one.</p>`;
    game.hideOverlays();
    el.classList.add('show');
    game.state = 'hub';
  },
};
