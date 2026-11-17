import './voice.js';   // load order: see main.js
import { World } from './world.js';
import { MISSION_LINES, Missions } from './missions.js';
// Classic (no-AI) dialogue: the player picks from preset replies, and every line is written
// in advance. What's offered, and how the survivor answers, branches on game state: trust,
// what they saw you do, what they've heard about you, jobs, your bag, your lost pack, your health.
// Answers go through the same permitted-action list as AI dialogue, so the rules are identical.

export const CLASSIC_LINES = {
  marlow: {
    intro: 'New face. I\'m Marlow. I trade, I don\'t do charity. What do you want?',
    tiers: ['You\'ve got a lot of nerve showing up here. Talk fast.', 'Operator. Your name\'s written in red in my ledger.', 'Back again. Buying or selling?', 'Ah, my reliable customer. What\'ll it be?', 'Good to see you breathing. Coffee\'s terrible, but it\'s hot.'],
    confront: 'I saw what you did. You\'ve got one chance to explain yourself.',
    heard: 'Word gets around, operator. I\'ve been hearing things about you.',
    jobs: { marlow_fuel: 'Generator\'s dying. Bring me two fuel cans and I\'ll pay you in scrap and a medkit.', marlow_radio: 'I need radio parts. The convoy channel is the only news we get out here.' },
    noWork: 'Nothing for you right now.', activeJob: 'You still owe me on our last deal. Finish that first.',
    trade: 'I can do business.', noTrade: 'You\'ve got nothing I want. Come back with scrap or something shiny.',
    lore: ['The Dogs hold the warehouse with the skull painted on it. Raiders own the streets. I own the prices.', 'Ines and I go back. You treat her right, you\'re treating me right.'],
    intel: 'There\'s a crate nobody\'s touched yet. I\'ll mark it for you. Call it an investment.',
    cacheNotYet: 'Maybe one day. Keep proving you\'re reliable.', cache: 'Alright. I\'ll mark it on your map. I don\'t say it twice, and you didn\'t hear it from me.',
    denyYes: 'Hm. People talk. I\'ll keep an open mind.', denyNo: 'Don\'t lie to me. I hate that more than theft.',
    sorryYes: 'Sorry doesn\'t balance a ledger. But it\'s a start.', sorryNo: 'Words are cheap, operator.',
    thanks: 'Pleasure doing business.', delivered: 'Exactly as agreed. Here\'s your cut.', gift: 'A gift? Now I\'m suspicious. ...Thank you.',
    bye: 'Don\'t get shot. Dead customers don\'t pay.',
  },
  ines: {
    intro: 'You\'re not a raider, are you? I\'m Ines. I keep the settlers alive, mostly.',
    tiers: ['Stay where you are. Say what you came to say.', 'I\'ve heard things about you. Please be quick.', 'Hey. Do you need something?', 'Good to see you in one piece.', 'There you are! The kids keep asking when you\'ll be back.'],
    confront: 'You took medicine meant for sick people. I watched you do it. Why?',
    heard: 'People are saying things about you. I\'d like to hear your side.',
    jobs: { ines_meds: 'There\'s a child burning up with fever. Find me antibiotics and I\'ll give you two medkits.', ines_food: 'We\'re down to our last cans. Two more would get us through the week.' },
    noWork: 'We\'re managing, for now.', activeJob: 'Any luck with what I asked for?',
    trade: 'I can spare medical supplies for the right things.', noTrade: 'I can\'t trade for nothing. I\'m sorry.',
    lore: ['Marlow\'s fair if you pay. The Dogs once took our water. Keep your distance from them.', 'We had forty people here last winter. Now it\'s eleven.'],
    intel: 'One of our kids spotted a supply crate nobody\'s opened. I\'ll mark it for you.',
    heal: 'Sit down. Hold still, this will sting.', healNo: 'I already patched you up today. Make it last.', healRefuse: 'After what you did? Find your own bandages.',
    denyYes: 'Alright. I want to believe you.', denyNo: 'Please don\'t lie to me.',
    sorryYes: 'Thank you for saying it. Just... do better.', sorryNo: 'I\'ll need more than words.',
    thanks: 'Thank you. Really.', delivered: 'You did it. You have no idea what this means to us.', gift: 'For us? Thank you. This will help someone.',
    bye: 'Stay safe out there.',
  },
  vex: {
    intro: 'Rust Dogs ground. You\'re either paying, trading, or leaving in a bag.',
    tiers: ['You\'ve got a death wish, walking in here.', 'The operator. Make it worth my time.', 'Talk.', 'Operator. The Dogs remember a friend.', 'Look who it is. Come in. Nobody\'s shooting you today.'],
    confront: 'You crossed the Dogs. Give me one reason not to settle it right now.',
    heard: 'Marlow\'s got a big mouth. I hear you\'re not as clean as you look.',
    jobs: { vex_raiders: 'Raiders hit us every week. Kill four in one run, then come and tell me about it.' },
    noWork: 'I don\'t need your help.', activeJob: 'Raiders aren\'t going to shoot themselves.',
    trade: 'I\'ve got things. Everything has a price.', noTrade: 'You\'re carrying nothing I want.',
    lore: ['Everything in this warehouse used to belong to someone.', 'Ines thinks we\'re monsters. We just don\'t pretend.'],
    intel: 'My boys saw a crate the raiders missed. I\'ll mark it. Don\'t say I never gave you anything.',
    pass: 'Fine. Walk through, hands where I can see them.', toll: 'Passage costs. Pay up.',
    threatYes: 'Big talk. ...Fine. Go, before I change my mind.', threatNo: 'Wrong answer. Dogs!',
    packFree: 'Keep your junk. Consider it a favour you owe me.', packSell: 'Finders keepers. But I\'ll sell it back to you.', packBroke: 'Come back with scrap, then we\'ll talk about your pack.',
    tollRefusedOk: 'Cheap. Fine, go. But I\'ll remember this.', tollRefusedBad: 'Then we do this the hard way.',
    denyYes: 'Maybe. I\'ll be watching you.', denyNo: 'You lie about as well as you shoot.',
    sorryYes: 'Respect. Don\'t make me regret it.', sorryNo: 'Sorry doesn\'t feed my crew.',
    thanks: 'Business is business.', delivered: 'Four raiders. You\'re useful. Here\'s your cut.', gift: 'Huh. Tribute. I like that.',
    bye: 'Walk away slow.',
  },
};

CLASSIC_LINES.sable = {
  intro: 'You\'re a long way from town. I\'m Sable. This harbour and everything stacked in it is mine to mind.',
  tiers: ['Turn around. You\'re not welcome on my quay.', 'You again. Keep your hands where my crew can see them.', 'Operator. What do you need?', 'Good to see you. Kettle\'s on, such as it is.', 'There\'s my favourite scavenger. Come in out of the wind.'],
  confront: 'I watched you do that. On my own quay. Explain.',
  heard: 'Word came down from town about you. I\'d like to hear your version.',
  jobs: {},
  noWork: 'Nothing I need doing today.', activeJob: 'You\'ve still got a job of mine open.',
  trade: 'I\'ve got fuel and parts. What have you got?', noTrade: 'You\'re carrying nothing I can use.',
  lore: ['That mast in the yard used to talk to ships. Fix the transmitter, feed the generator, rewire the antenna, and it might talk again.', 'When the tower broadcasts, every raider for miles will hear it too. You\'ll have to hold it.'],
  intel: 'There\'s a box in the stacks nobody\'s cracked. I\'ll mark it.',
  denyYes: 'Alright. Town does love a story.', denyNo: 'I\'ve read enough false manifests to know one.',
  sorryYes: 'Owned up to. Good. We move on.', sorryNo: 'That doesn\'t square it.',
  thanks: 'Fair dealing. I like that.', delivered: 'Done properly. Here\'s what I owe you.', gift: 'For the crew? Thank you. Truly.',
  bye: 'Mind the stacks. They shift.',
};

export const Classic = {
  tier(t) { return t <= -50 ? 0 : t <= -15 ? 1 : t < 15 ? 2 : t < 50 ? 3 : 4; },

  // the worst thing they remember that you haven't answered for yet
  grievance(n) {
    const a = n.addressed || {};
    const bad = n.memories.filter(m => m.trust <= -10 && !a[m.ev]);
    return bad.length ? bad[bad.length - 1] : null;
  },

  greet(c) {
    const L = CLASSIC_LINES[c.id];
    if (!c.met) return { say: L.intro };
    const g = this.grievance(c.n);
    if (g) return { say: g.firsthand ? L.confront : L.heard };
    return { say: L.tiers[this.tier(c.trust)] };
  },

  // the player's choices right now
  options(c) {
    const L = CLASSIC_LINES[c.id], o = [], has = c.has, asked = c.asked;
    const opt = (key, label, fn) => { if (!asked.has(key)) o.push({ key, label, fn }); };
    const g = this.grievance(c.n);
    if (g) {
      const answered = (text, trust) => { c.n.addressed = c.n.addressed || {}; c.n.addressed[g.ev] = true; World.remember(c.id, text, { trust }); };
      if (!g.firsthand) {
        opt('deny', '"That wasn\'t me. People are lying about me."', () => {
          const believed = c.trust >= 10;
          answered(believed ? 'The operator denied the rumours, and I believed them.' : 'The operator denied the rumours. I didn\'t buy it.', believed ? 2 : -4);
          return { say: believed ? L.denyYes : L.denyNo };
        });
      }
      opt('sorry', g.firsthand ? '"I was wrong. I\'m sorry."' : '"It\'s true. I\'m sorry."', () => {
        const ok = c.trust > -40;
        answered(ok ? 'The operator owned up to what they did and apologised.' : 'The operator apologised. It didn\'t mean much.', ok ? 5 : 1);
        return { say: ok ? L.sorryYes : L.sorryNo };
      });
    }
    if (c.id === 'vex' && !c.raid.parley) {
      opt('pass', '"I just want to pass through."', () => {
        const ok = has('let_pass') && (c.trust > -20 || c.raid.kills >= 2);
        if (ok) return { say: L.pass, action: 'let_pass' };
        return has('demand_toll') ? { say: L.toll, action: 'demand_toll' } : { say: L.pass, action: 'let_pass' };
      });
      opt('threat', '"Back off, or I start shooting."', () => {
        const ok = c.trust >= 0 || c.raid.kills >= 3;
        if (ok) { World.remember('vex', 'The operator threatened me and I let it slide. Once.', { trust: -5, gossip: 0.4 }); return { say: L.threatYes, action: 'let_pass' }; }
        return { say: L.threatNo, action: 'turn_hostile' };
      });
    }
    if (c.id === 'vex' && c.s.lostGear && c.s.lostGear.takenBy === 'vex') {
      opt('pack', '"You have my pack. I want it back."', () => {
        if (has('return_lost_gear') && c.trust >= 20) return { say: L.packFree, action: 'return_lost_gear' };
        if (has('sell_lost_gear')) return { say: L.packSell, action: 'sell_lost_gear' };
        return { say: L.packBroke };
      });
    }
    if (c.s.bounty && c.s.bounty.by === c.id) {
      opt('bounty', '"Call off the bounty."', () => {
        if (has('lift_bounty')) return { say: 'Fine. It\'s off. Don\'t make me regret it.', action: 'lift_bounty' };
        if (has('sell_bounty_lift')) return { say: 'Everything has a price. Even forgiveness.', action: 'sell_bounty_lift' };
        return { say: 'Come back with scrap. Then we\'ll talk.' };
      });
    }
    if (c.trust >= 25) {
      opt('ally', '"Can you spare someone to watch my back?"', () => has('send_ally')
        ? { say: 'Take one of mine. Bring them back breathing.', action: 'send_ally' }
        : { say: c.raid.allySent ? 'You already have one of mine out there.' : 'Not yet. I don\'t know you well enough to risk my people.' });
    }
    if (c.id === 'ines' && c.P.health < 70) {
      opt('heal', '"Can you patch me up?"', () => has('heal_player') ? { say: L.heal, action: 'heal_player' } : { say: c.raid.healed.ines ? L.healNo : L.healRefuse });
    }
    if (c.id === 'juno') {
      if (!c.s.companion) opt('join', '"Come with me. I could use a scout."', () => has('join_operator') ? { say: 'Alright. I\'m done sitting still. Lead on.', action: 'join_operator' } : { say: c.trust < 0 ? 'With you? No.' : 'Not on this leg. Get me back on my feet first, then ask.' });
      else if (has('wait_here')) opt('wait', '"Wait here."', () => ({ say: 'Holding. Don\'t be long.', action: 'wait_here' }));
      else if (has('follow_me')) opt('follow', '"On me."', () => ({ say: 'Right behind you.', action: 'follow_me' }));
    }
    if (c.id === 'haddad') {
      if (has('reveal_warlord')) opt('warlord', '"Where is the warlord?"', () => ({ say: 'He does not hide. I will mark where he sleeps. Do not go alone.', action: 'reveal_warlord' }));
      if (has('reveal_storeroom')) opt('store', '"What\'s behind the locked door?"', () => ({ say: 'The storeroom the raiders never opened. A rusted key will do it. Here, I will show you.', action: 'reveal_storeroom' }));
    }
    opt('work', '"Got any work?"', () => {
      const j = has('offer_job');
      if (j) return { say: L.jobs[j.id.split(':')[1]], action: j.id };
      const m = has('offer_mission');
      if (m) {
        const cand = Missions.candidates(c.game, c.id).find(x => 'offer_mission:' + x.key === m.id);
        return { say: (cand && MISSION_LINES[c.id][cand.block]) || 'There is something.', action: m.id };
      }
      return { say: World.activeJobs(c.id).length || Missions.active(c.id).length ? L.activeJob : L.noWork };
    });
    const trades = c.actions.filter(a => a.id.startsWith('offer_trade:') && !c.tradesShown.has(a.id));
    if (trades.length) o.push({ key: 'trade', label: c.tradesShown.size ? '"What else can you do?"' : '"Want to trade?"', fn: () => { c.tradesShown.add(trades[0].id); return { say: L.trade, action: trades[0].id }; } });
    else opt('trade', '"Want to trade?"', () => ({ say: L.noTrade }));
    opt('town', '"What do you know about this town?"', () => has('share_intel') ? { say: L.intel, action: 'share_intel' } : { say: L.lore[c.trust >= 15 ? 1 : 0] });
    if (c.id === 'marlow' && !c.s.cacheRevealed && c.trust >= 25) {
      opt('cache', '"Anything you keep back for friends?"', () => has('reveal_cache') ? { say: L.cache, action: 'reveal_cache', trust_shift: 1 } : { say: L.cacheNotYet });
    }
    o.push({ key: 'bye', label: '"Goodbye."', fn: () => ({ say: L.bye, action: 'end_conversation' }) });
    return o;
  },

  // reactions to things the player did (deliveries, gifts, refusing a toll)
  react(c, eventText) {
    const L = CLASSIC_LINES[c.id];
    if (/refuses to pay/.test(eventText)) return c.trust < -20 ? { say: L.tollRefusedBad, action: 'turn_hostile' } : { say: L.tollRefusedOk, action: 'let_pass' };
    if (/finished your job/.test(eventText)) return { say: c.id === 'vex' ? 'You did what you said you would. Here\'s your cut.' : L.delivered };
    if (/for your job/.test(eventText)) return { say: L.delivered };
    if (/thought was gone for good/.test(eventText)) return { say: 'You found it. After all this time... I don\'t have the words. Take this. Take it.' };
    if (/as a gift/.test(eventText)) return { say: L.gift, action: c.has('give_gift') && c.trust >= 60 ? 'give_gift' : 'none' };
    return { say: L.thanks };
  },
};
