import './screens.js';   // load order: see main.js
import { Bus, clamp, pick, rand } from './util.js';
import { BOSSES } from './foes.js';
import { FACTIONS, NPCS, World } from './world.js';
import { Town } from './missions.js';
import { Tower } from './endgame.js';
import { Voice } from './voice.js';
import { Weather } from './events.js';
import { Coop } from './coop.js';
// Overheard conversations. When you're near a survivor and their people (and nobody is shooting),
// they talk to each other: about what they've heard about you, the war, the warlords, the tower,
// the weather. Everything they say comes from the world's actual state, so gossip you caused is
// gossip you get to hear repeated.

export const Chatter = {
  t: 14, busy: false,
  // [their guard says, the leader answers]; picked from whatever is true right now
  topics(id, g) {
    const s = World.s, n = s.npcs[id], def = NPCS[id], f = def.faction, out = [], L = def.name;
    const heard = n.memories.filter(m => !m.firsthand && m.trust).slice(-1)[0];
    if (heard) out.push([`Is it true, what ${NPCS[heard.by] ? NPCS[heard.by].name : 'they'} said about the operator?`, heard.trust < 0 ? 'I don\'t know yet. But I\'m watching.' : 'It seems so. Maybe we got lucky with this one.']);
    const good = n.memories.filter(m => m.firsthand && m.trust >= 10).slice(-1)[0];
    if (good) out.push(['The operator came through for us, then.', n.trust >= 30 ? 'They did. Remember that the next time someone talks them down.' : 'Once. Let\'s see if it happens twice.']);
    const bad = n.memories.filter(m => m.firsthand && m.trust <= -10).slice(-1)[0];
    if (bad) out.push(['After what the operator did, why are we still talking to them?', 'Because we need every pair of hands. For now.']);
    if (s.war && (s.war.a === f || s.war.b === f)) { const r = FACTIONS[s.war.a === f ? s.war.b : s.war.a].name; out.push([`The ${r} hit us again last night.`, `Over ${s.war.why}. They'll get tired before we do.${s.pledge === f ? ' And the operator stands with us.' : ''}`]); }
    if (s.pledge === f) out.push(['So the operator is one of ours now?', 'Said so in front of everyone. I intend to hold them to it.']);
    if (s.bounty) out.push(['Hunters are in town, asking about the operator.', s.bounty.by === id ? 'Good. I\'m the one paying them.' : `${NPCS[s.bounty.by].name}'s doing. Stay out of it.`]);
    const boss = Object.keys(BOSSES).find(k => BOSSES[k].district === g.level.biome);
    if (boss && s.bosses[boss]) out.push([`Still can't believe ${BOSSES[boss].name.replace(/"/g, '')} is dead.`, 'Believe it. Somebody finally did what the rest of us only talked about.']);
    else if (boss && s.day >= 3) out.push([`${BOSSES[boss].name.replace(/"/g, '')} is still out there.`, BOSSES[boss].line]);
    if (Tower.stage() > 0 && Tower.stage() < 5) out.push(['They say the old radio tower is humming again.', Tower.stage() >= 3 ? 'It\'s ready. When it speaks, every raider for miles will come running.' : 'Half-fixed. If it ever works, someone might actually come for us.']);
    const pw = Town.power(f);
    if (pw >= 3) out.push(['Feels different around here lately. More of us.', 'It does. Let\'s not waste it.']);
    if (pw <= 0) out.push(['There\'s hardly anyone left.', 'Then the ones left had better be worth it.']);
    if (typeof Weather !== 'undefined' && Weather.state !== 'clear') out.push(['This dust is getting into everything.', 'Raiders can\'t see in it either. Count your blessings.']);
    if (g.nightRaid) out.push(['Quiet night.', 'Quiet nights are when they come over the wall.']);
    out.push(...({
      traders: [['Stock\'s getting thin again.', 'Everything\'s thin. That\'s why it has a price.']],
      settlers: [['The little one\'s fever broke this morning.', 'Good. That\'s one. Go and sit with the others.']],
      dogs: [['When do we hit the raiders back?', 'When it pays. Not before.']],
      dockers: [['Stack six shifted in the night.', 'Mark it and keep clear. I\'m not digging anyone out.']],
      stillmen: [['Pressure\'s creeping on tank four.', 'Then bleed it, before it bleeds us.']],
    }[f] || []));
    return { leader: L, out };
  },
  update(g, dt) {
    if (g.mode !== 'raid' || !g.raid.active || g.state !== 'playing' || this.busy || Coop.guest || (g.combatLv || 0) > 0.08 || g.player.dead) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = rand(20, 34);
    const P = g.player;
    for (const sv of g.survivors) {
      if (!sv.npcId || sv.dead || sv.hostile || sv.companion || g.raid.hostile[sv.faction]) continue;
      const d = sv.pos.distanceTo(P.pos);
      if (d < 3.5 || d > 15) continue;
      const mate = g.survivors.find(o => o !== sv && !o.dead && !o.hostile && !o.ally && !o.captive && o.faction === sv.faction && o.pos.distanceTo(sv.pos) < 12);
      if (!mate) continue;
      const T = this.topics(sv.npcId, g), [a, b] = pick(T.out);
      const mateName = mate.npcId ? NPCS[mate.npcId].name.toUpperCase() : (mate.guardTitle || FACTIONS[sv.faction].name.toUpperCase());
      this.say(g, sv, mate, mateName, a, 0);
      this.say(g, sv, sv, T.leader.toUpperCase(), b, 3.6);
      this.busy = true; g.timers.push({ t: 7.5, fn: () => { this.busy = false; } });
      this.last = [a, b];
      return;
    }
  },
  say(g, anchor, who, name, text, delay) {
    g.timers.push({ t: delay, fn: () => {
      if (g.state !== 'playing' || who.dead || anchor.pos.distanceTo(g.player.pos) > 22) return;
      g.hud.subtitle(name, text, 3.4);
      Voice.overheard(who.npcId || 'raider', text, clamp(1 - anchor.pos.distanceTo(g.player.pos) / 24, 0.15, 1), g);
    } });
  },
};
Bus.on('update', (g, dt) => Chatter.update(g, dt));
Bus.on('reset', () => { Chatter.busy = false; Chatter.t = 14; });
