import './events.js';   // load order: see main.js
import { Bus, pick, randi, rnd } from './util.js';
import { Sound } from './audio.js';
import { FACTIONS, NPCS, World, bagTake } from './world.js';
import { Meta, Perks } from './progress.js';
import { Town } from './missions.js';
import { Tower } from './endgame.js';
// The long game between the groups:
//   Factions  old grudges turn into open war between raids, and you can throw in with one side
//   Endings   four ways for it to finish, depending on who you backed and who is still standing

// who has it in for whom, and over what
export const RIVALS = [
  ['dogs', 'settlers', 'the settlement\'s water'], ['dogs', 'traders', 'tolls on Marlow\'s runners'],
  ['dockers', 'dogs', 'who owns the quay'], ['stillmen', 'dogs', 'fuel siphoned off the lines'], ['traders', 'stillmen', 'the price of fuel'],
];

export const Factions = {
  alive(f) { const id = Town.leader(f); return !!id && World.s.npcs[id].alive; },
  list() { return Object.keys(FACTIONS).filter(f => this.alive(f)); },
  rivalsOf(f) { return RIVALS.filter(r => r[0] === f || r[1] === f).map(r => (r[0] === f ? r[1] : r[0])); },

  // throw in with one group (or none). Their leader notices; so does whoever you just walked away from.
  pledge(f) {
    const s = World.s, old = s.pledge || null;
    f = f && this.alive(f) ? f : null;
    if (f === old) return;
    if (old && this.alive(old)) World.remember(Town.leader(old), 'The operator stood with us, then walked away.', { trust: -15, gossip: 0.6 });
    if (f) World.remember(Town.leader(f), 'The operator has thrown in with us. One of ours now.', { trust: 10, gossip: 0.8 });
    s.pledge = f; World.save();
  },

  // between raids (Bus 'tick')
  tick(news, lastRaid) {
    const s = World.s, pw = Town.st();
    // standing with a group slowly makes its friends yours, and its enemies too
    if (s.pledge && this.alive(s.pledge)) {
      World.shiftTrust(Town.leader(s.pledge), 2);
      for (const r of this.rivalsOf(s.pledge)) if (this.alive(r)) World.shiftTrust(Town.leader(r), -2);
    } else if (s.pledge) s.pledge = null;
    const name = f => ({ traders: 'Marlow\'s traders', settlers: 'the settlers', dogs: 'the Rust Dogs', dockers: 'the Dockers', stillmen: 'the Stillmen' }[f]);
    if (s.war) {
      const w = s.war;
      if (!this.alive(w.a) || !this.alive(w.b)) { news.push(`The war over ${w.why} is finished: there is nobody left on one side to fight it.`); s.war = null; return; }
      // one clash a day. Strength, a little luck, and whichever side you stand with gets your weight.
      const str = f => Town.power(f) + (s.pledge === f ? 1.2 : 0) + rnd() * 2;
      const a = str(w.a), b = str(w.b), win = a >= b ? w.a : w.b, lose = win === w.a ? w.b : w.a;
      Town.credit(lose, -2); Town.credit(win, 0.5);
      w.score[win] = (w.score[win] || 0) + 1;
      news.push(`War: ${name(win)} got the better of ${name(lose)} last night${s.pledge === win ? ', with your name on their side' : ''}.`);
      if (--w.days <= 0 || pw[lose] <= 0) {
        const top = (w.score[w.a] || 0) >= (w.score[w.b] || 0) ? w.a : w.b;
        news.push(`${name(w.a)[0].toUpperCase() + name(w.a).slice(1)} and ${name(w.b)} have stopped shooting. ${name(top)[0].toUpperCase() + name(top).slice(1)} came out ahead.`);
        if (s.pledge === top) Perks.give(80, 'war');
        s.war = null;
      }
    } else if (s.day >= 4 && rnd() < 0.2) {
      const open = RIVALS.filter(r => this.alive(r[0]) && this.alive(r[1]) && Town.power(r[0]) >= 1 && Town.power(r[1]) >= 1);
      if (open.length) {
        const [a, b, why] = pick(open);
        s.war = { a, b, why, days: randi(3, 4), score: {} };
        news.push(`It has come to shooting between ${name(a)} and ${name(b)} over ${why}. Each side will remember who stood where.`);
      }
    }
  },

  render() {
    const s = World.s;
    const btns = [`<button class="small ${s.pledge ? 'ghost' : ''}" data-pledge="">NOBODY</button>`]
      .concat(this.list().map(f => `<button class="small ${s.pledge === f ? '' : 'ghost'}" data-pledge="${f}">${FACTIONS[f].name.toUpperCase()}</button>`)).join('');
    const w = s.war;
    const war = w ? `<div class="townState"><b class="warnTxt">WAR</b> · ${FACTIONS[w.a].name} against ${FACTIONS[w.b].name}, over ${w.why}. ${w.days} more day${w.days === 1 ? '' : 's'} of it. Whoever you stand with fights harder; raids may run into the shooting.</div>` : '';
    return `<h3>ALLEGIANCE <span>who you stand with</span></h3><div class="loadout">${btns}</div>
      <div class="hint" style="margin-top:4px">${s.pledge ? `You stand with the ${FACTIONS[s.pledge].name}. Their leader warms to you a little every day, their rivals (${this.rivalsOf(s.pledge).map(r => FACTIONS[r].name).join(', ') || 'none'}) cool, and they fight harder in a war.` : 'Stand with a group and its leader warms to you every day, while its rivals cool. It also decides which endings are open to you.'}</div>${war}`;
  },
};
Bus.on('tick', (news, lastRaid) => Factions.tick(news, lastRaid));

// ------------------------------------------------------------------ endings
export const ENDINGS = {
  evac:   { eyebrow: 'EVACUATED', title: 'YOU GOT OUT', how: 'Repair the harbour radio tower, hold the broadcast for two minutes, then extract.' },
  convoy: { eyebrow: 'THE ROAD OUT', title: 'THE TRUCKS ROLL AT DAWN', how: 'Okoro has trucks. Fill them, and bring people who trust you enough to ride.' },
  dogs:   { eyebrow: 'THE DOGS\' TOWN', title: 'NOBODY LEAVES. NOBODY NEEDS TO.', how: 'Stand with the Rust Dogs until the town is theirs, and yours.' },
  stand:  { eyebrow: 'AL-QASR STANDS', title: 'THE TOWN THAT STAYED', how: 'Make the town safe enough that leaving stops being the point.' },
};
export const Endings = {
  reqs(id) {
    const s = World.s, T = k => (s.npcs[k].alive ? s.npcs[k].trust : -999), pw = f => Town.power(f), R = (text, ok) => ({ text, ok: !!ok });
    if (id === 'evac') return [R('Radio tower repaired', Tower.stage() >= 3), R('Broadcast held', Tower.stage() >= 4), R('Extract after the signal', Tower.stage() >= 5)];
    if (id === 'convoy') return [R('Okoro trusts you (50+)', T('okoro') >= 50), R('Marlow is on board (40+)', T('marlow') >= 40), R('8 Fuel Cans in your stash for the trucks', (s.stash.fuel || 0) >= 8), R('The Stillmen are holding their plant', s.npcs.okoro.alive && pw('stillmen') >= 1)];
    if (id === 'dogs') return [R('You stand with the Rust Dogs', s.pledge === 'dogs'), R('Vex trusts you (60+)', T('vex') >= 60), R('The Rust Dogs are at full strength', pw('dogs') >= 3), R('The Butcher is dead', !!s.bosses.butcher)];
    if (id === 'stand') return [R('Ines trusts you (60+)', T('ines') >= 60), R('The settlement has grown to full strength', pw('settlers') >= 3), R('The raiders have been driven off (few left)', pw('raiders') <= 0), R('The Butcher is dead', !!s.bosses.butcher)];
    return [];
  },
  open(id) { return id !== 'evac' && !World.s.ending && this.reqs(id).every(r => r.ok); },
  render() {
    const s = World.s;
    if (s.ending) return `<h3>WAYS OUT</h3><div class="townState">This world reached its ending on day ${s.endDay}: <b>${ENDINGS[s.ending].eyebrow}</b>. You can keep playing it, or start a New Game+ from the SAVES screen.</div>`;
    const cards = Object.entries(ENDINGS).map(([id, E]) => {
      const rq = this.reqs(id), ok = this.open(id);
      return `<div class="upCard ${ok ? 'done' : ''}"><div class="upHead"><b>${E.eyebrow}</b></div><div class="upNext">${E.how}</div>
        <ul class="reqs">${rq.map(r => `<li class="${r.ok ? 'ok' : ''}">${r.ok ? '✔' : '○'} ${r.text}</li>`).join('')}</ul>
        <div class="upAct">${ok ? `<button class="small" data-ending="${id}">END IT THIS WAY</button>` : id === 'evac' ? '<span class="dimTxt">Happens at the tower</span>' : ''}</div></div>`;
    }).join('');
    return `<h3>WAYS OUT <span>four endings; who you backed decides which</span></h3><div class="upGrid">${cards}</div>`;
  },
  trigger(game, id) {
    if (!this.open(id)) return;
    const s = World.s;
    if (id === 'convoy') bagTake(s.stash, 'fuel', 8);
    this.show(game, id);
  },
  text(id) {
    const s = World.s, alive = k => s.npcs[k].alive, names = (ids) => ids.map(k => NPCS[k].name);
    const friends = names(Object.keys(NPCS).filter(k => alive(k) && s.npcs[k].trust >= 30)), dead = names(Object.keys(NPCS).filter(k => !alive(k)));
    const list = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || '';
    const gone = dead.length ? `<p>${list(dead)} did not live to see it.</p>` : '';
    if (id === 'evac') return `<p>The signal reached a relief convoy two valleys over. On day ${s.day} a helicopter set down on your flare.</p><p>${friends.length ? `${list(friends)} ${friends.length === 1 ? 'was' : 'were'} on it with you.` : 'Nobody from town trusted you enough to come along.'}</p>${gone}`;
    if (id === 'convoy') return `<p>Okoro's fitters worked through the night. At first light on day ${s.day}, six trucks rolled out of the refinery gate with every fuel can you had carried home lashed to their beds.</p><p>${friends.length ? `${list(friends)} rode with you.` : 'You drove out alone.'} Marlow kept the ledger of who sat where, and for once nobody owed anybody.</p><p>The tower never spoke. It turned out you did not need anyone to come for you.</p>${gone}`;
    if (id === 'dogs') return `<p>With the Butcher dead there was nobody left to tell Vex no. By day ${s.day} the dog-skull was painted on the gate, the clinic and the trading post, and the tolls went to the warehouse.</p><p>Vex gave you the room above the loading doors and a say in who eats. ${alive('ines') ? 'Ines still treats the sick. She does not look at you when you walk past.' : 'There is no clinic any more.'}</p><p>Nobody raids Al-Qasr now. Nobody leaves it either.</p>${gone}`;
    return `<p>It happened slowly and then it was simply true: by day ${s.day} there were more lamps in the windows than there were raiders on the roads.</p><p>${alive('ines') ? 'Ines' : 'The settlers'} planted the first rows by the well${alive('haddad') ? ', and Haddad complained about the water it took' : ''}. ${friends.length ? `${list(friends)} stayed.` : ''} When the helicopter finally came looking, somebody waved it on.</p><p>You hung your rifle by the door. You still check the roofs.</p>${gone}`;
  },
  show(game, id) {
    const s = World.s, E = ENDINGS[id], first = !s.ending;
    if (first) {
      s.ending = id; s.endDay = s.day;
      Meta.stat('endings'); Meta.distinct('endingKinds', id);
      if (s.difficulty === 'hardcore') Meta.stat('hardcoreEndings');
      if (s.permadeath) Meta.stat('ironEndings');
      Perks.give(300, 'ending');
      World.save();
    }
    const el = document.getElementById('ending');
    el.querySelector('.eyebrow').textContent = E.eyebrow; el.querySelector('h2').textContent = E.title;
    document.getElementById('endingBody').innerHTML = `${this.text(id)}
      <div class="endStats"><div><span>DAYS</span><b>${s.day}</b></div><div><span>RAIDS</span><b>${s.raids}</b></div><div><span>EXTRACTED</span><b>${s.extracted}</b></div><div><span>K.I.A.</span><b>${s.deaths}</b></div></div>
      <p class="hint">Keep playing this world, start a fresh one, or take your workshop, perks and companion into a harder New Game+.</p>`;
    game.hideOverlays();
    el.classList.add('show');
    game.state = 'hub';
    Sound.sting('up');
  },
};
