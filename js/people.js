import './dialogue.js';   // load order: see main.js
import { Bus, V3 } from './util.js';
import { Enemy } from './enemies.js';
import { GIFTS, JOBS, NPCS, SOCIAL, TRADES, World, bagText } from './world.js';
import { Meta } from './progress.js';
import { Ally, ESCORT_WHO, MISSION_BLOCKS_BY, MISSION_FETCH, MISSION_LINES, MISSION_PAY, PLACE_NAMES, RECOVER_WHAT } from './missions.js';
import { Tutorial } from './tutorial.js';
import { Voice } from './voice.js';
import { CLASSIC_LINES } from './classic.js';
import { LocalBrain } from './dialogue.js';
// The newer faces: Tamsin the gunsmith and old Haddad at the well (town), Okoro of the Stillmen
// (refinery), and Juno, a scout who can be talked into travelling with you and remembers every raid
// you run together. Everything they need is added here to the tables the older survivors use.

Object.assign(NPCS, {
  tamsin: { name: 'Tamsin', title: 'Gunsmith', faction: 'traders', civilian: true, color: 0x4a4a52, cap: 0xd9a441, crateLoot: { gunparts: 2, scrap: 3, plate: 1 } },
  haddad: { name: 'Haddad', title: 'Well keeper', faction: 'settlers', civilian: true, color: 0x7a6a50, cap: 0xe8dcc0, crateLoot: { food: 2, key: 1, scrap: 2 } },
  okoro:  { name: 'Okoro', title: 'Chief engineer', faction: 'stillmen', civilian: false, refinery: true, color: 0x9a6a1e, cap: 0xd7c24a, crateLoot: { fuel: 3, gunparts: 1, scrap: 3 } },
  juno:   { name: 'Juno', title: 'Scout', faction: 'settlers', civilian: false, companion: true, color: 0x3f5a4a, cap: 0x2f3a2a, crateLoot: {} },
});
SOCIAL.push(['tamsin', 'marlow', 0.8], ['tamsin', 'vex', 0.3], ['haddad', 'ines', 0.7], ['haddad', 'marlow', 0.5], ['okoro', 'sable', 0.6], ['okoro', 'marlow', 0.4], ['juno', 'ines', 0.8], ['juno', 'haddad', 0.4]);
Object.assign(JOBS, {
  tamsin_parts: { giver: 'tamsin', title: 'Spare parts', desc: 'Bring Tamsin 2 gun parts for her bench.', need: { gunparts: 2 }, reward: { plate: 1, scrap: 3 }, trust: 20, minTrust: -10 },
  haddad_pump:  { giver: 'haddad', title: 'Pump fuel', desc: 'Bring Haddad a fuel can to run the well pump.', need: { fuel: 1 }, reward: { key: 1, food: 1 }, trust: 18, minTrust: -20 },
  okoro_board:  { giver: 'okoro', title: 'Control board', desc: 'Bring Okoro 2 radio parts to repair the refinery control board.', need: { radio: 2 }, reward: { fuel: 3, gunparts: 1 }, trust: 22, minTrust: -10 },
  juno_meds:    { giver: 'juno', title: 'Back on her feet', desc: 'Bring Juno a medkit so she can travel again.', need: { medkit: 1 }, reward: { key: 1 }, trust: 25, minTrust: -20 },
});
Object.assign(TRADES, {
  tamsin_plate: { npc: 'tamsin', give: { scrap: 4 }, get: { plate: 1 }, minTrust: -10 },
  tamsin_parts: { npc: 'tamsin', give: { watch: 1 }, get: { gunparts: 2 }, minTrust: 0 },
  tamsin_kit:   { npc: 'tamsin', give: { gunparts: 3 }, get: { kit_sup: 1 }, minTrust: 15 },
  haddad_key:   { npc: 'haddad', give: { food: 2 }, get: { key: 1 }, minTrust: -10 },
  haddad_food:  { npc: 'haddad', give: { scrap: 3 }, get: { food: 2 }, minTrust: -20 },
  okoro_fuel:   { npc: 'okoro', give: { scrap: 3 }, get: { fuel: 2 }, minTrust: -10 },
  okoro_parts:  { npc: 'okoro', give: { radio: 1 }, get: { gunparts: 2 }, minTrust: 0 },
  okoro_plate:  { npc: 'okoro', give: { fuel: 2 }, get: { plate: 1 }, minTrust: -10 },
});
Object.assign(GIFTS, { tamsin: 'gunparts', haddad: 'food', okoro: 'fuel', juno: 'medkit' });
// what handing someone the one-of-a-kind thing they've been missing gets you
export const UNIQUE_REWARD = {
  marlow: { scrap: 8, watch: 1 }, sable: { fuel: 3, radio: 2 }, okoro: { fuel: 4, gunparts: 2 }, ines: { medkit: 3, antibiotics: 1 },
  haddad: { key: 2, food: 2 }, vex: { scrap: 6, plate: 1 }, tamsin: { kit_sup: 1, plate: 1 },
};

// ---- missions ----
Object.assign(PLACE_NAMES, { tamsin: 'the gunsmith\'s shed', haddad: 'the well', okoro: 'the refinery control room' });
Object.assign(ESCORT_WHO, { tamsin: 'apprentice', haddad: 'grandson', okoro: 'fitter', juno: 'friend' });
Object.assign(RECOVER_WHAT, { tamsin: 'tool roll', haddad: 'water ledger', okoro: 'valve key', juno: 'kit bag' });
Object.assign(MISSION_FETCH, {
  tamsin: [['gunparts', 2], ['scrap', 6], ['radio', 1], ['watch', 1]],
  haddad: [['fuel', 1], ['food', 3], ['scrap', 4]],
  okoro: [['radio', 2], ['scrap', 6], ['food', 3], ['medkit', 1]],
  juno: [],
});
Object.assign(MISSION_PAY, {
  tamsin: ['gunparts', 'plate', 'scrap', 'plate'], haddad: ['key', 'food', 'scrap', 'food'], okoro: ['fuel', 'fuel', 'gunparts', 'plate', 'scrap'], juno: ['scrap'],
});
Object.assign(MISSION_BLOCKS_BY, {
  tamsin: ['fetch', 'recover', 'eliminate', 'kill'], haddad: ['fetch', 'recover', 'escort'], okoro: ['fetch', 'kill', 'recover', 'eliminate', 'escort'], juno: [],
});
Object.assign(MISSION_LINES, {
  tamsin: {
    fetch: 'I can\'t build from nothing. Bring me what\'s on this list and I\'ll make it worth your while.',
    recover: 'My tool roll got left behind when the raiders came through. Thirty years of tools. Find it.',
    eliminate: 'There\'s a raider lieutenant carrying a rifle I built. He didn\'t pay for it. You understand me.',
    kill: 'Every raider you drop is one less shooting back with my work. Thin them out.',
  },
  haddad: {
    fetch: 'The pump is thirsty and so are the people. Bring me these and the water keeps coming.',
    recover: 'The water ledger says who is owed what. It was hidden when the raiders came. Bring it home.',
    escort: 'My grandson has kin beyond the wall. Walk him to a flare, please. I am too slow now.',
  },
  okoro: {
    fetch: 'A refinery runs on more than crude. Bring me what\'s on the sheet and the stills stay lit.',
    kill: 'Raiders keep tapping my lines. Reduce their headcount and report back.',
    recover: 'A valve key walked off with a dead fitter. Without it, tank four stays shut. Find it.',
    eliminate: 'One of them fancies himself foreman of my plant. Retire him.',
    escort: 'One of my fitters is done with this place. See them to a flare, breathing.',
  },
  juno: {},
});

// ---- classic dialogue ----
CLASSIC_LINES.tamsin = {
  intro: 'Mind the bench. I\'m Tamsin. I fix guns, and I build them when someone brings me the parts.',
  tiers: ['Out. I don\'t arm people like you.', 'You. Keep your hands off my bench.', 'What do you need fixed?', 'There\'s my best customer. What are we building?', 'Sit. Tea\'s hot. Show me what you found out there.'],
  confront: 'I watched you do that. Give me one reason I shouldn\'t put you out the door.',
  heard: 'Marlow tells me things. Some of them are about you.',
  jobs: { tamsin_parts: 'I\'m out of springs and pins. Two sets of gun parts and I\'ll plate you up for it.' },
  noWork: 'Nothing on the bench for you today.', activeJob: 'You\'ve still got a job of mine. Parts don\'t find themselves.',
  trade: 'Here\'s what I can do with what you\'re carrying.', noTrade: 'You\'ve nothing I can use. Scrap, parts or something gold.',
  lore: ['Bring me gun parts and I can build things Marlow can\'t sell you. Kits fit straight on, no bench needed.', 'The warlords carry the good steel. Kill one and bring me what\'s in his pack.'],
  intel: 'A crate of mine went missing before I could collect it. I\'ll mark it. Keep half.',
  denyYes: 'Hm. People do talk. Fine.', denyNo: 'I measure things for a living. That doesn\'t measure up.',
  sorryYes: 'Good. Then we\'re square enough.', sorryNo: 'Sorry doesn\'t true a bent barrel.',
  thanks: 'Clean work.', delivered: 'That\'s exactly what I needed. Here, as promised.', gift: 'For the bench? Ha. You know the way to my heart.',
  bye: 'Keep it oiled.', theft: 'That\'s my stock! I see you!', attacked: 'In my own shop?!',
};
CLASSIC_LINES.haddad = {
  intro: 'Sit, sit. I am Haddad. I have kept this well since before the walls. Everyone drinks, so everyone talks to me.',
  tiers: ['The well is closed to you.', 'I have heard your name, and not kindly.', 'Water is free. Talk costs a little more.', 'Ah, my young friend. Sit in the shade.', 'There you are! I was telling the well about you.'],
  confront: 'These old eyes still see. Why would you do that to me?',
  heard: 'People talk when they draw water. They have been talking about you.',
  jobs: { haddad_pump: 'The pump wants fuel. One can, and I will give you a key I have no more use for.' },
  noWork: 'Nothing today. Rest.', activeJob: 'You were going to bring me something, I think.',
  trade: 'I have little, but I trade fair.', noTrade: 'You carry nothing an old man needs.',
  lore: ['There is a storeroom in every district the raiders never opened. Rusted locks. I trade keys for food.', 'The warlord here does not hide. Ask me and I will tell you where he sleeps.'],
  intel: 'A child told me about a box nobody has touched. I will mark it for you.',
  denyYes: 'Then I am glad I asked.', denyNo: 'A well is deep, but not as deep as that lie.',
  sorryYes: 'It takes a strong back to bow. Good.', sorryNo: 'Hm. We will see.',
  thanks: 'Go well.', delivered: 'Listen: the pump runs. You did that. Take this.', gift: 'For me? You shame an old man with kindness.',
  bye: 'Walk in the shade.', theft: 'Thief! At the well, of all places!', attacked: 'I am an old man! Shame on you!',
};
CLASSIC_LINES.okoro = {
  intro: 'You\'re standing in a refinery, so don\'t smoke. Okoro. I run the stills, and the Stillmen answer to me.',
  tiers: ['Off my plant. Now.', 'You\'re a hazard, operator. Keep it short.', 'State your business.', 'Operator. Good. I\'ve got work and fuel.', 'Come up to the control room. You\'ve earned the good chair.'],
  confront: 'I saw that on my own floor. Explain it.',
  heard: 'Sable radios me the news. Your name came up.',
  jobs: { okoro_board: 'The control board is half dead. Two sets of radio parts and I can bring tank four back. I pay in fuel.' },
  noWork: 'Nothing that needs you today.', activeJob: 'You\'ve an open job with me. Close it.',
  trade: 'Fuel I have. Here\'s the rate.', noTrade: 'You\'re carrying nothing this plant needs.',
  lore: ['Those red drums go up if you so much as look at them. Useful, if the raiders are standing nearer than you are.', 'If the tower never broadcasts, there\'s another way out: my trucks, enough fuel, and people who trust you enough to ride.'],
  intel: 'There\'s a crate behind the tanks my people never got to. I\'ll mark it.',
  denyYes: 'Fine. I\'ll log it as hearsay.', denyNo: 'I read gauges all day. Yours is in the red.',
  sorryYes: 'Acknowledged. Don\'t repeat it.', sorryNo: 'Apology noted. Not accepted.',
  thanks: 'Good trade.', delivered: 'That\'s the part. The board\'s alive. Here\'s your fuel.', gift: 'For the plant? Appreciated, operator.',
  bye: 'Mind the drums.', theft: 'That\'s plant stores! Stop!', attacked: 'Stillmen! Shut them down!',
};
CLASSIC_LINES.juno = {
  intro: 'You\'re the operator. Juno. I scouted for a convoy until the raiders took it apart. Ines is putting me back together.',
  tiers: ['Stay away from me.', 'I know what you are. Keep walking.', 'Hey. Still breathing, then.', 'Good to see you. Where are we going?', 'About time. I was getting bored.'],
  confront: 'I saw that. I\'ve followed worse people, but not by choice.',
  heard: 'Ines told me something about you. Is it true?',
  jobs: { juno_meds: 'My leg\'s nearly right. One medkit and I can travel. I\'ll owe you.' },
  noWork: 'I don\'t have jobs. I have a rifle.', activeJob: 'Still waiting on that medkit.',
  trade: 'I travel light. Nothing to trade.', noTrade: 'I travel light. Nothing to trade.',
  lore: ['The roofs are the way to move in this town. Stairs on the houses, ladders on the sheds. Snipers know it too.', 'Crouch and they notice you slower. Come up behind one who hasn\'t seen you and you can drop him without a sound.'],
  intel: 'I saw a crate from the clinic roof. I\'ll mark it.',
  denyYes: 'Alright. I\'ll take your word.', denyNo: 'I track people for a living. Don\'t.',
  sorryYes: 'Okay. We\'re fine.', sorryNo: 'Maybe. Not today.',
  thanks: 'Sure.', delivered: 'That\'s the stuff. Give me a minute and I can walk anywhere.', gift: 'For me? Thanks. Really.',
  bye: 'Watch the roofs.', theft: 'Hey!', attacked: 'What are you doing?!',
};
export const PEOPLE_LINES = CLASSIC_LINES;
// typed lines in AI mode fall back to these when the server is down
for (const id of ['tamsin', 'haddad', 'okoro', 'juno']) {
  const L = CLASSIC_LINES[id];
  LocalBrain.lines[id] = { greetNew: [L.intro], greet: [L.tiers[2], L.tiers[3]], greetBad: [L.tiers[1]], noJob: [L.noWork], small: L.lore, bye: [L.bye], hurt: ['Careful how you talk to me.'] };
}
Object.assign(Voice.CAST, {
  tamsin: { want: [/kate/i, /serena/i, /susan/i, /hazel/i, /en-gb/i, /female/i], pitch: 0.95, rate: 1.05 },
  haddad: { want: [/oliver/i, /gordon/i, /lee/i, /thomas/i, /male/i], pitch: 0.6, rate: 0.82 },
  okoro: { want: [/aaron/i, /tom/i, /bruce/i, /en-ng/i, /en-za/i, /male/i], pitch: 0.7, rate: 0.95 },
  juno: { want: [/ava/i, /allison/i, /nicky/i, /zoe/i, /en-us/i, /female/i], pitch: 1.05, rate: 1.08 },
  raider: { want: [/junior/i, /fred/i, /albert/i, /male/i], pitch: 0.8, rate: 1.2 },
  raider2: { want: [/bad news/i, /zarvox/i, /ralph/i, /male/i], pitch: 0.5, rate: 1.1 },
});
// where each of them says they live (told to the AI as a fact)
export const PEOPLE_PLACE = {
  tamsin: 'a shed in town with a GUNSMITH sign over the door, full of benches and half-built rifles.',
  haddad: 'the old stone well in town, in the open, where everyone comes to draw water.',
  okoro: 'the refinery control room, with a CONTROL ROOM sign over the door, among storage tanks, pipe racks and the flare stack. Red fuel drums are everywhere and they explode when shot.',
  juno: 'nowhere fixed: you are either resting outside Ines\'s clinic or travelling with the operator.',
};

// ------------------------------------------------------------------ Juno, the companion
export const Companion = {
  MAX_LEVEL: 5,
  st() { return World.s.companion; },
  recruited() { return !!World.s.companion; },
  // is this survivor at their usual post this raid? (Juno isn't once she travels with you)
  atPost(id) { if (id !== 'juno') return true; const s = World.s; return !s.companion && s.day >= 2; },
  available() { const c = this.st(), s = World.s; return !!c && s.npcs.juno.alive && s.day >= (c.downUntil || 0); },
  setBring(v) { const c = this.st(); if (c) { c.bring = !!v; World.save(); } },
  level() { const c = this.st(); return c ? Math.min(this.MAX_LEVEL, 1 + Math.floor((c.raids || 0) / 3)) : 1; },
  recruit(game) {
    const s = World.s;
    if (s.companion) return;
    s.companion = { raids: 0, kills: 0, bring: true, downUntil: 0, since: s.day };
    World.remember('juno', `Day ${s.day}: I agreed to travel with the operator. Better than waiting at the clinic.`, { trust: 8, gossip: 0.4 });
    Meta.stat('companions'); World.save();
    // she walks out with you right now
    const raid = game.raid, post = raid.survivorById('juno');
    if (post && raid.active) {
      const at = post.pos.clone(); post.dispose(); game.survivors = game.survivors.filter(x => x !== post);
      raid.companion = new CompanionAlly(game, at.x, at.z); game.survivors.push(raid.companion);
    }
  },
  onRaidStart(g, raid) {
    raid.companion = null; raid.companionDown = false;
    const c = this.st();
    if (!c || !c.bring || !this.available() || g.daily || Tutorial.pending) return;
    const P = g.player, at = g.level.nav.randomWalkableNear(P.pos.x, P.pos.z, 2.5);
    raid.companion = new CompanionAlly(g, at.x, at.z);
    g.survivors.push(raid.companion);
  },
  // she remembers how every raid went
  onRaidEnd(g, raid, info) {
    const c = this.st(), a = raid.companion;
    if (!c || !a) return;
    const s = World.s, where = { town: 'the town', harbour: 'the harbour', refinery: 'the refinery' }[info.biome] || 'town', when = info.night ? ' by night' : '';
    c.raids++; c.kills = (c.kills || 0) + (a.kills || 0);
    if (a.dead && a.hostile) return;                                 // you turned on her: that memory is already written
    if (raid.companionDown || a.dead) {
      c.downUntil = s.day + 3;
      World.remember('juno', info.how === 'death' ? `Day ${s.day}: we both went down in ${where}${when}. I crawled out. I don't know how the operator did.` : `Day ${s.day}: I was hit in ${where}${when} and the operator got out without me. Ines says two days before I can walk.`, { trust: info.how === 'death' ? -2 : -6, gossip: 0.3 });
    } else if (info.how === 'extract') {
      World.remember('juno', `Day ${s.day}: ran ${where}${when} with the operator. ${info.kills} raider${info.kills === 1 ? '' : 's'} down between us${a.kills ? ` (${a.kills} mine)` : ''}, and we walked out with ${bagText(info.items)}.`, { trust: 4, gossip: 0.2 });
    } else {
      World.remember('juno', `Day ${s.day}: the operator was killed in ${where}${when}. I made it back alone. I hate walking back alone.`, { trust: -1, gossip: 0.3 });
    }
  },
  actions(game, id, add) {
    if (id !== 'juno') return;
    const s = World.s, raid = game.raid, n = World.npc('juno');
    if (!s.companion && n.trust >= 15) add('join_operator', 'Agree to travel with the operator from now on: you will come on their raids, fight beside them and remember each one. Only if you have decided to trust them.', () => { Companion.recruit(game); return { toast: 'Juno will travel with you', end: true }; });
    const a = raid.companion;
    if (a && !a.dead) {
      if (!a.hold) add('wait_here', 'Hold this position and wait until the operator comes back for you.', () => { a.hold = true; a.holdPos = a.pos.clone(); return { toast: 'Juno holds here', end: true }; });
      else add('follow_me', 'Go back to following the operator.', () => { a.hold = false; return { toast: 'Juno is following you', end: true }; });
    }
  },
  situation(game, id, out) {
    if (id !== 'juno') return;
    const c = this.st();
    if (!c) { out.push('You are resting outside Ines\'s clinic. You have NOT agreed to travel with the operator yet.'); return; }
    out.push(`You have been travelling with the operator since day ${c.since}: ${c.raids} raid${c.raids === 1 ? '' : 's'} together so far. Your memories of those raids are in your memory list; refer to them the way a friend would.`);
    const a = game.raid.companion;
    if (a) out.push(a.hold ? 'Right now you are holding position because the operator asked you to wait.' : 'Right now you are following the operator through the raid.');
  },
  render() {
    const c = this.st(), s = World.s;
    if (!c) return '';
    const dead = !s.npcs.juno.alive, down = !dead && s.day < (c.downUntil || 0);
    const state = dead ? 'Dead.' : down ? `Wounded. Back on her feet on day ${c.downUntil}.` : c.bring ? 'Coming on the next raid.' : 'Staying at the safehouse.';
    return `<h3>COMPANION</h3><div class="townState"><b>Juno</b> · level ${this.level()} · ${c.raids} raid${c.raids === 1 ? '' : 's'} together · ${c.kills || 0} kills. ${state}
      ${dead || down ? '' : `<button class="small ${c.bring ? '' : 'ghost'}" data-juno="1">BRING HER</button><button class="small ${c.bring ? 'ghost' : ''}" data-juno="0">LEAVE HER</button>`}</div>`;
  },
};

// Juno in a raid: an ally you can talk to, who gets better the longer you run together
// (built on first use: the Ally class is defined in a script that loads after this one)
export let CompanionAlly = null;
export function defineCompanion() {
  CompanionAlly = class CompanionAlly extends Ally {
    constructor(game, x, z) {
      super(game, 'juno', x, z, { title: 'COMPANION' });
      const lv = Companion.level();
      this.npcId = 'juno'; this.isGuard = false; this.companion = true; this.kills = 0;
      this.hp = this.maxHp = 150 + lv * 25; this.aimBonus = 1 + (lv - 1) * 0.08;
      this.hold = false; this.holdPos = null;
      this.tagState = ''; this.drawTag();
    }
    hurt(amount, from) {
      if (this.dead) return;
      const dir = new V3(this.pos.x - from.x, 0, this.pos.z - from.z).normalize();
      if (Enemy.prototype.takeDamage.call(this, amount * 0.8, false, dir, 'enemy')) {
        this.g.raid.companionDown = true;
        this.g.hud.banner('JUNO IS DOWN', 'She\'ll crawl out, but she is out of this fight.', 3.5);
        this.g.hud.feed('<span class="foe">HOSTILE</span> <span class="wpn">downed</span> <span class="you">JUNO</span>');
      }
    }
    update(dt) {
      if (this.hold && !this.dead && !this.hostile && this.holdPos) {
        // stay put: swap the player for the hold position while the usual follow logic runs
        const P = this.g.player, real = P.pos; P.pos = this.holdPos;
        try { super.update(dt); } finally { P.pos = real; }
        return;
      }
      super.update(dt);
    }
  };
}
defineCompanion();
Bus.on('raidEnd', (g, raid, info) => Companion.onRaidEnd(g, raid, info));
