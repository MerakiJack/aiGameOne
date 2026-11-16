import './classic.js';   // load order: see main.js
import { Bus, clamp, pick, rnd } from './util.js';
import { FACTIONS, ITEMS, JOBS, NPCS, TRADES, World, bagTake, bagText, itemName, permittedActions, situationFor } from './world.js';
import { Perks } from './progress.js';
import { esc, trustLabel } from './raid.js';
import { Bounty, MISSION_DAYS, MISSION_LINES, MISSION_TITLES, Missions, Town } from './missions.js';
import { Voice } from './voice.js';
import { Classic } from './classic.js';
import { UNIQUE_REWARD } from './people.js';
// Conversations with survivors.
// The game builds the context and the list of legal actions; the "brain" (Claude through
// /api/npc, or the offline script below) returns {say, action, trust_shift, remember}.
// Whatever comes back is validated here before anything happens in the game.

export const AI = {
  state: 'checking', // checking | online | offline | locked
  model: '',
  failures: 0,
  code() { try { return localStorage.getItem('iv_ai_code') || ''; } catch (e) { return ''; } },
  // player preference: 'ai' (use AI when the server has a key) or 'classic' (never call AI)
  pref() { try { return localStorage.getItem('iv_dialogue') || 'ai'; } catch (e) { return 'ai'; } },
  setPref(p) { try { localStorage.setItem('iv_dialogue', p); } catch (e) { /* ignore */ } this.renderStatus(); },
  useAI() { return this.state === 'online' && this.pref() === 'ai'; },
  setCode(c) { try { localStorage.setItem('iv_ai_code', c); } catch (e) { /* ignore */ } },
  async check() {
    if (location.protocol === 'file:') { this.state = 'offline'; this.renderStatus(); return; }
    try {
      const r = await fetch('api/npc', { headers: { 'x-game-code': this.code() } });
      const j = r.ok ? await r.json() : null;
      this.capped = !!(j && j.capped);
      if (j && j.ai) { this.state = j.locked ? 'locked' : 'online'; this.model = j.model || ''; }
      else this.state = 'offline';
    } catch (e) { this.state = 'offline'; }
    this.renderStatus();
  },
  label() {
    return { checking: 'AI: checking…', online: 'AI DIALOGUE ONLINE', offline: 'AI OFFLINE · scripted dialogue', locked: 'AI LOCKED · enter access code' }[this.state];
  },
  renderStatus() {
    const el = document.getElementById('aiStatus');
    if (!el) return;
    el.textContent = this.capped && this.state === 'offline' ? 'AI PAUSED · today\'s budget is spent · scripted dialogue' : this.label();
    el.className = 'ai-' + this.state;
    if (this.state === 'online' && this.pref() === 'classic') el.textContent = 'AI AVAILABLE · classic dialogue selected';
    const box = document.getElementById('aiCodeBox');
    if (box) box.style.display = this.state === 'locked' && this.pref() === 'ai' ? 'flex' : 'none';
    const btn = document.getElementById('dlgMode');
    if (btn) {
      const canAI = this.state === 'online' || this.state === 'locked';
      btn.textContent = 'DIALOGUE: ' + (this.useAI() ? 'AI' : 'CLASSIC');
      btn.disabled = !canAI;
      btn.title = canAI ? 'Switch between AI and classic dialogue' : 'AI dialogue is not set up on this server';
    }
  },
  // The "say" string as far as it has been written, read out of a half-finished JSON reply.
  partialSay(raw) {
    const m = /"say"\s*:\s*"/.exec(raw);
    if (!m) return '';
    let out = '';
    for (let i = m.index + m[0].length; i < raw.length; i++) {
      const c = raw[i];
      if (c === '"') break;
      if (c !== '\\') { out += c; continue; }
      const n = raw[i + 1];
      if (n === undefined) break;
      if (n === 'u') { const h = raw.slice(i + 2, i + 6); if (h.length < 4) break; out += String.fromCharCode(parseInt(h, 16)); i += 5; }
      else { out += ({ n: ' ', t: ' ', r: '', b: '', f: '' }[n] ?? n); i++; }
    }
    return out;
  },
  // One request to the dialogue function. With `onText`, the reply is streamed and onText is
  // called with the line so far each time more of it arrives.
  async ask(payload, onText) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), onText ? 40000 : 25000);
    try {
      const streaming = !!onText && !payload.kind;
      const r = await fetch('api/npc', {
        method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json', 'x-game-code': this.code() },
        body: JSON.stringify(streaming ? Object.assign({}, payload, { stream: true }) : payload),
      });
      if (r.status === 401) { this.state = 'locked'; this.renderStatus(); throw new Error('locked'); }
      if (r.status === 429) { const j = await r.json().catch(() => ({})); if (j.capped) { this.capped = true; this.state = 'offline'; this.renderStatus(); } throw new Error('http 429'); }
      if (!r.ok) throw new Error('http ' + r.status);
      if (!streaming || !/event-stream/.test(r.headers.get('content-type') || '') || !r.body) { const j = await r.json(); this.failures = 0; return j; }
      const reader = r.body.getReader(), dec = new TextDecoder();
      let buf = '', raw = '', final = null, err = null;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let k;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const line = buf.slice(0, k); buf = buf.slice(k + 2);
          if (!line.startsWith('data:')) continue;
          let ev; try { ev = JSON.parse(line.slice(5)); } catch (e) { continue; }
          if (ev.reset) { raw = ''; onText(''); }                 // a fallback model took over: start the line again
          else if (ev.delta) { raw += ev.delta; onText(this.partialSay(raw)); }
          else if (ev.final) final = ev.final;
          else if (ev.error) err = ev.error;
        }
      }
      if (!final) throw new Error(err || 'stream ended early');
      this.failures = 0;
      return final;
    } catch (e) {
      if (++this.failures >= 2 && this.state === 'online') { this.state = 'offline'; this.renderStatus(); }
      throw e;
    } finally { clearTimeout(to); }
  },
};

// ------------------------------------------------------------------ offline brain
export const LocalBrain = {
  lines: {
    marlow: {
      greetNew: ['New face. I\'m Marlow. I trade, I don\'t charity. What do you want?'],
      greet: ['Back again. What are you buying?', 'Operator. Make it quick, the generator\'s running on fumes.'],
      greetBad: ['You\'ve got some nerve showing your face here.'],
      noJob: ['Nothing for you right now.'], small: ['Everything in this town costs something. Remember that.', 'The Dogs control the north. Raiders own the streets. I own the prices.'],
      bye: ['Don\'t get shot. Dead customers don\'t pay.'], hurt: ['Watch your mouth.'],
    },
    ines: {
      greetNew: ['You\'re not a raider, are you? I\'m Ines. I keep the settlers alive, mostly.'],
      greet: ['Good to see you in one piece.', 'Hey. Come to help, or need patching up?'],
      greetBad: ['I heard what you did. Say what you came to say.'],
      noJob: ['We\'re managing, for now.'], small: ['There\'s a kid with a fever in the back. Antibiotics are worth more than gold here.', 'Marlow\'s fair, if you pay. The Dogs... keep your distance.'],
      bye: ['Stay safe out there.'], hurt: ['There\'s no need for that.'],
    },
    sable: {
      greetNew: ['You\'re a long way from town. I\'m Sable. This harbour is mine to mind.'],
      greet: ['Operator. What do you need?', 'Back on my quay. Talk.'],
      greetBad: ['You\'ve got a nerve, coming back here.'],
      noJob: ['Nothing I need doing today.'], small: ['That mast in the yard used to talk to ships. Fix it and it might again.', 'When that tower broadcasts, every raider for miles will hear it.'],
      bye: ['Mind the stacks. They shift.'], hurt: ['Not on my quay.'],
    },
    vex: {
      greetNew: ['Rust Dogs ground. You\'re either paying, trading, or leaving in a bag.'],
      greet: ['The operator again. Talk.', 'What now?'],
      greetBad: ['Bold, walking in here after what you did.'],
      noJob: ['I don\'t need your help.'], small: ['Raiders hit us every week. Anyone who kills raiders is someone I can work with.', 'Everything in this warehouse used to belong to someone.'],
      bye: ['Walk away slow.'], hurt: ['Say that again. I dare you.'],
    },
  },
  think(id, text, actions, ctx) {
    const L = this.lines[id], has = a => actions.find(x => x.id === a || x.id.startsWith(a + ':'));
    const t = (text || '').toLowerCase();
    const out = (say, action = 'none', trust_shift = 0) => ({ say: Array.isArray(say) ? pick(say) : say, action: (has(action) || {}).id || 'none', trust_shift, remember: '' });
    if (ctx.opening) return out(ctx.trust <= -15 && ctx.grudge ? L.greetBad : ctx.met ? L.greet : L.greetNew);
    if (/refuses to pay/.test(t)) return ctx.trust < -20 ? out('Then we do this the hard way.', 'turn_hostile') : out('Cheap. Fine. Walk through, but I\'ll remember this.', 'let_pass');
    if (/finished your job/.test(t)) return out('Done, and done right. Here\'s what I owe you.');
    if (/^\[/.test(t)) return out(ctx.trust >= 0 ? 'Good. That\'s how this works.' : 'Hm. Noted.', 'none');
    if (/\b(kill you|shoot you|threat|die|idiot|stupid|f+u+c*k|shut up)\b/.test(t)) return out(L.hurt, ctx.trust < -30 && has('turn_hostile') ? 'turn_hostile' : 'none', -2);
    if (/\b(bye|leave|later|go now|see you|goodbye)\b/.test(t)) return out(L.bye, 'end_conversation');
    if (/\b(pack|bag|gear|my stuff|my things)\b/.test(t)) {
      if (has('return_lost_gear') && ctx.trust >= 20) return out('Fine. Take your junk back.', 'return_lost_gear');
      if (has('sell_lost_gear')) return out('Finders keepers. But I\'ll sell it back.', 'sell_lost_gear');
    }
    if (/\b(pass|through|truce|peace|deal|let me|no trouble)\b/.test(t) && id === 'vex') {
      if (has('let_pass') && ctx.trust > -20) return out('Alright. Walk through. Don\'t touch anything.', 'let_pass');
      if (has('demand_toll')) return out('Passage costs. Pay up.', 'demand_toll');
      if (has('let_pass')) return out('Fine. Just this once.', 'let_pass');
    }
    if (/\b(come with|join me|travel with|with me|scout for)\b/.test(t) && id === 'juno') return has('join_operator') ? out('Alright. I\'m done sitting still. Lead on.', 'join_operator', 1) : out(ctx.trust < 0 ? 'With you? No.' : 'Not yet. Get me back on my feet first.');
    if (/\b(wait|stay|hold) (here|there|put)\b/.test(t) && has('wait_here')) return out('Holding. Don\'t be long.', 'wait_here');
    if (/\b(follow|on me|let\'s go|move out)\b/.test(t) && has('follow_me')) return out('Right behind you.', 'follow_me');
    if (/\b(warlord|boss|butcher|moroz|foreman)\b/.test(t) && has('reveal_warlord')) return out('He does not hide. I will mark where he sleeps.', 'reveal_warlord');
    if (/\b(storeroom|locked|door|key)\b/.test(t) && has('reveal_storeroom')) return out('A rusted key opens it. Here, I will show you where.', 'reveal_storeroom');
    if (/(cache|secret|hidden|stash)/.test(t) && has('reveal_cache')) return out('You\'ve earned it. I\'ll mark it on your map. Don\'t tell the Dogs.', 'reveal_cache', 1);
    if (/\b(bounty|price on my head|hunters)\b/.test(t)) { if (has('lift_bounty')) return out('Fine. It\'s off.', 'lift_bounty'); if (has('sell_bounty_lift')) return out('Everything has a price. Even forgiveness.', 'sell_bounty_lift'); }
    if (/\b(watch my back|spare someone|backup|come with|ally|fighter)\b/.test(t)) return has('send_ally') ? out('Take one of mine. Bring them back breathing.', 'send_ally') : out('I can\'t spare anyone for you.');
    if (/\b(job|work|help|task|need|anything)\b/.test(t)) { const j = has('offer_job') || has('offer_mission'); return j ? out(j.id.startsWith('offer_mission') ? (MISSION_LINES[id][(Missions.candidates(ctx.game, id).find(c => 'offer_mission:' + c.key === j.id) || {}).block] || 'There is something.') : 'There is something.', j.id) : out(L.noJob); }
    if (/\b(trade|buy|sell|swap|price|medkit|med)\b/.test(t)) { const tr = has('offer_trade'); return tr ? out('Here\'s what I can do.', tr.id) : out('You\'ve got nothing I want right now. Come back with something worth trading.'); }
    if (/\b(loot|supplies|where|crate|intel|tip)\b/.test(t) && has('share_intel')) return out('There\'s a crate nobody\'s touched yet. I\'ll mark it for you.', 'share_intel');
    if (/\b(thank|thanks|appreciate)\b/.test(t)) return out(ctx.trust >= 15 ? 'Anytime.' : 'Don\'t mention it.', has('give_gift') && rnd() < 0.4 ? 'give_gift' : 'none', 1);
    return out(L.small);
  },
};

// ------------------------------------------------------------------ conversation UI
export class Dialogue {
  constructor(game) {
    this.g = game;
    this.ai = AI;
    const $ = id => document.getElementById(id);
    this.el = { root: $('talk'), name: $('talkName'), sub: $('talkSub'), trust: $('talkTrust'), log: $('talkLog'), card: $('talkCard'), chips: $('talkChips'), input: $('talkInput'), send: $('talkSend'), leave: $('talkLeave'), give: $('talkGive'), mode: $('talkMode') };
    this.el.send.addEventListener('click', () => this.submit());
    this.el.input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') this.submit(); if (e.key === 'Escape') this.close(); });
    this.el.input.addEventListener('keyup', e => e.stopPropagation());
    this.el.leave.addEventListener('click', () => this.close());
    this.el.give.addEventListener('click', () => { this.giveMode = !this.giveMode; this.renderChips(); });
    this.busy = false;
    this.initMic();
  }

  // Speak your line instead of typing it (browsers with speech recognition: Chrome, Edge, Safari).
  // What you say appears in the box as it's heard and is sent when you stop.
  initMic() {
    const btn = document.getElementById('talkMic'), SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.mic = { btn, on: false, rec: null, ok: !!SR };
    if (!SR) { btn.style.display = 'none'; return; }
    btn.addEventListener('click', () => this.toggleMic());
  }
  toggleMic() {
    const m = this.mic, SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!m.ok || this.busy || this.classic) return;
    if (m.on) { try { m.rec.stop(); } catch (e) { /* ignore */ } return; }
    const rec = new SR(); m.rec = rec;
    rec.lang = 'en-US'; rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = false;
    let final = '';
    rec.onstart = () => { m.on = true; m.btn.classList.add('rec'); Voice.stop(); this.el.input.placeholder = 'Listening…'; };
    rec.onresult = (ev) => { let t = ''; for (const r of ev.results) { t += r[0].transcript; if (r.isFinal) final = t; } this.el.input.value = t.slice(0, 300); };
    rec.onerror = (ev) => { this.el.input.placeholder = ev.error === 'not-allowed' ? 'Microphone blocked: allow it in your browser, or type' : 'Didn\'t catch that. Say something…'; };
    rec.onend = () => { m.on = false; m.btn.classList.remove('rec'); if (this.el.input.placeholder === 'Listening…') this.el.input.placeholder = 'Say something…'; if ((final || this.el.input.value).trim() && this.sv) this.submit(); };
    try { rec.start(); } catch (e) { m.on = false; }
  }

  open(sv) {
    const g = this.g, id = sv.npcId;
    this.sv = sv; this.id = id; this.def = NPCS[id];
    if (id === 'vex') g.raid.talkedVex = true;
    this.history = []; this.shift = 0; this.giveMode = false; this.pendingCard = null; this.ended = false;
    g.state = 'talking';
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.touch) g.touch.reset();
    g.input.keys.clear(); g.input.mouse.fill(false);
    this.el.root.classList.add('show');
    g.hud.bannerT = 0; g.hud.el.banner.classList.remove('show');
    g.hud.subT = 0; g.hud.el.subtitle.classList.remove('show');
    this.el.log.innerHTML = '';
    this.el.card.innerHTML = '';
    this.el.input.value = '';
    this.classic = !AI.useAI();
    this.asked = new Set(); this.tradesShown = new Set();
    this.el.root.classList.toggle('classic', this.classic);
    if (this.mic && this.mic.ok) this.mic.btn.style.display = this.classic ? 'none' : '';
    this.el.mode.textContent = this.classic ? 'CLASSIC' : 'AI';
    this.el.mode.className = this.classic ? '' : 'on';
    this.renderHead();
    this.renderChips();
    const n = World.npc(id);
    this.metBefore = n.met;
    this.turn(null, { opening: true, met: n.met });
    n.met = true;
  }

  close() {
    if (!this.sv) return;
    const g = this.g;
    this.el.root.classList.remove('show');
    this.el.input.blur();
    if (this.mic && this.mic.on) { try { this.mic.rec.abort(); } catch (e) { /* ignore */ } }
    Voice.stop();
    this.sv = null;
    World.save();
    if (g.state === 'talking') { g.state = 'playing'; g.requestLock(); }
  }

  renderHead() {
    const t = World.trust(this.id);
    this.el.name.textContent = this.def.name.toUpperCase();
    this.el.sub.textContent = `${this.def.title} · ${FACTIONS[this.def.faction].name}`;
    this.el.trust.innerHTML = `<i style="width:${(t + 100) / 2}%" class="${t < -15 ? 'neg' : t >= 15 ? 'pos' : ''}"></i><span>${trustLabel(t)}</span>`;
  }

  line(who, text, cls = '') {
    const d = document.createElement('div');
    d.className = 'tl ' + who + ' ' + cls;
    if (who === 'npc') d.innerHTML = `<b>${this.def.name}</b> ${esc(text)}`;
    else if (who === 'you') d.innerHTML = `<b>You</b> ${esc(text)}`;
    else d.textContent = text;
    this.el.log.appendChild(d);
    this.el.log.scrollTop = this.el.log.scrollHeight;
    return d;
  }

  // quick replies, deliveries and gifts
  renderChips() {
    const raid = this.g.raid, s = World.s, chips = [];
    if (this.giveMode) {
      for (const [k, n] of Object.entries(raid.bag)) if (n > 0 && !ITEMS[k].quest) chips.push([`Give ${ITEMS[k].name} (${n})`, () => this.give(k), 'give']);
      if (!chips.length) chips.push(['Your bag is empty', () => {}, 'dim']);
    } else {
      for (const jid of World.activeJobs(this.id)) {
        const J = JOBS[jid];
        const ready = J.need ? Object.entries(J.need).every(([k, q]) => (raid.bag[k] || 0) >= q) : s.jobs[jid].killsDone;
        if (ready) chips.push([`Deliver: ${J.title}`, () => this.deliver(jid), 'deliver']);
      }
      for (const m of Missions.active(this.id)) {
        if (Missions.ready(m, raid)) chips.push([`Report: ${m.title}`, () => this.report(m), 'deliver']);
      }
      if (this.classic) {
        for (const o of Classic.options(this.classicCtx(permittedActions(this.g, this.id)))) chips.push([o.label, () => this.choose(o), 'choice']);
      }
      const q = this.classic ? [] : ['Got any work?', 'Want to trade?', 'What do you know about this town?'];
      if (!this.classic) {
        if (this.id === 'vex') q.unshift('I just want to pass through.');
        if (World.trust(this.id) >= 25) q.push('Can you spare someone to watch my back?');
        if (s.bounty && s.bounty.by === this.id) q.unshift('Call off the bounty.');
        if (this.id === 'vex' && s.lostGear && s.lostGear.takenBy === 'vex') q.unshift('You have my pack.');
        if (this.id === 'marlow' && World.trust('marlow') >= 25 && !s.cacheRevealed) q.push('Got anything stashed away?');
        if (this.id === 'juno' && !s.companion) q.unshift('Come with me.');
        if (this.id === 'juno' && raid.companion) q.unshift(raid.companion.hold ? 'Follow me.' : 'Wait here.');
        if (this.id === 'haddad') q.push('Where is the warlord?');
      }
      for (const x of q) chips.push([x, () => this.say(x), '']);
    }
    this.el.chips.innerHTML = '';
    for (const [label, fn, cls] of chips) {
      const b = document.createElement('button'); b.className = 'chip ' + cls; b.textContent = label;
      b.addEventListener('click', () => { if (!this.busy) fn(); });
      this.el.chips.appendChild(b);
    }
    this.el.give.classList.toggle('active', !!this.giveMode);
  }

  classicCtx(actions) {
    const g = this.g, n = World.npc(this.id);
    return {
      id: this.id, n, trust: n.trust, met: this.metBefore, s: World.s, raid: g.raid, P: g.player, actions, game: g,
      has: p => actions.find(a => a.id === p || a.id.startsWith(p + ':')),
      asked: this.asked, tradesShown: this.tradesShown,
    };
  }

  // classic mode: the player picked a preset reply
  choose(o) {
    if (this.busy || this.ended) return;
    this.asked.add(o.key);
    const text = o.label.replace(/^"|"$/g, '');
    this.line('you', text);
    this.history.push({ who: 'player', text });
    const actions = permittedActions(this.g, this.id);
    const res = o.fn();
    this.classicReply(res, actions);
  }

  classicReply(res, actions) {
    const c = this.classicCtx(actions);
    const a = res.action ? c.has(res.action) : null;
    const out = { say: res.say, action: a ? a.id : 'none', trust_shift: res.trust_shift || 0, remember: '' };
    this.busy = true;
    const typing = this.line('npc', '…', 'typing');
    const id = this.id;
    setTimeout(() => {
      if (!this.sv || this.id !== id) return;
      typing.remove(); this.busy = false;
      this.apply(out, permittedActions(this.g, id));
    }, 350);
  }

  submit() {
    const t = this.el.input.value.trim().slice(0, 300);
    if (!t || this.busy) return;
    this.el.input.value = '';
    this.say(t);
  }

  say(text) {
    if (this.busy || this.ended) return;
    this.line('you', text);
    this.history.push({ who: 'player', text });
    this.turn(text, {});
  }

  // something the player did, narrated to the NPC so it can react
  event(text) {
    this.line('sys', text);
    this.history.push({ who: 'event', text });
  }

  async turn(text, ctx) {
    const id = this.id, g = this.g;
    const actions = permittedActions(g, id);
    const n = World.npc(id);
    if (this.classic) {
      // no AI: greet, or react to what the player just did
      const c = this.classicCtx(actions);
      const last = this.history.length ? this.history[this.history.length - 1].text : '';
      this.classicReply(ctx.opening ? Classic.greet(c) : Classic.react(c, text || last), actions);
      return;
    }
    this.busy = true;
    const typing = this.line('npc', '…', 'typing');
    let res = null;
    if (AI.useAI()) {
      try {
        res = await AI.ask({
          npc: id,
          trust: n.trust,
          memories: n.memories.slice(-14).map(m => `Day ${m.day}${m.firsthand ? '' : ' (secondhand)'}: ${m.text}`),
          notes: n.notes.slice(-8),
          situation: situationFor(g, id),
          actions: actions.map(a => ({ id: a.id, desc: a.desc })),
          history: this.history.slice(-12),
          opening: !!ctx.opening,
        }, (soFar) => {
          // the line appears as it is written
          if (!this.sv || this.id !== id || !soFar) return;
          typing.classList.remove('typing'); typing.classList.add('streaming');
          typing.innerHTML = `<b>${this.def.name}</b> ${esc(soFar)}`;
          this.el.log.scrollTop = this.el.log.scrollHeight;
        });
        if (res) { res.mission_title = String(res.mission_title || ''); }
      } catch (e) { res = null; }
    }
    if (!this.sv || this.id !== id) return; // closed while waiting
    if (!res) res = LocalBrain.think(id, text || (this.history.length ? this.history[this.history.length - 1].text : ''), actions, { opening: ctx.opening, met: ctx.met, trust: n.trust, grudge: n.memories.some(m => m.trust < 0), game: g });
    typing.remove();
    this.busy = false;
    this.apply(res, actions);
  }

  apply(res, actions) {
    const id = this.id, n = World.npc(id), g = this.g;
    const say = String(res.say || '…').slice(0, 400);
    const act = actions.find(a => a.id === res.action) || actions[0]; // unknown action -> 'none'
    // bounded opinion change, at most ±8 per conversation
    const ts = clamp(Math.round(+res.trust_shift || 0), -2, 2);
    const d = clamp(ts * 2 + (ts === 2 ? 1 : ts === -2 ? -1 : 0), -8 - this.shift, 8 - this.shift);
    if (d) { World.shiftTrust(id, d); this.shift += d; }
    if (res.remember && typeof res.remember === 'string' && res.remember.trim()) {
      n.notes.push(res.remember.trim().slice(0, 160));
      if (n.notes.length > 10) n.notes.shift();
    }
    this.line('npc', say);
    Voice.say(id, say, g);
    this.history.push({ who: 'npc', text: say });
    const r = act.run(res) || {};
    this.history[this.history.length - 1].action = act.id;
    if (r.toast) { this.line('sys', r.toast, 'good'); g.hud.popup(r.toast.toUpperCase(), 'bonus'); }
    if (r.card) this.showCard(r.card);
    this.renderHead();
    this.renderChips();
    World.save();
    if (r.hostile) {
      World.remember(id, 'Talks with the operator broke down and we opened fire.', { gossip: 0.7, trust: -10 });
      this.ended = true;
      setTimeout(() => { this.close(); g.raid.setHostile(this.def.faction, [this.def.name.toUpperCase(), say]); }, 900);
    } else if (r.end) {
      this.ended = true;
      setTimeout(() => this.close(), 1600);
    }
  }

  showCard(card) {
    const raid = this.g.raid, s = World.s, id = this.id, el = this.el.card;
    let title = '', yes = 'ACCEPT', no = 'DECLINE', onYes, onNo;
    if (card.kind === 'job') {
      const J = JOBS[card.job];
      title = `<b>JOB: ${J.title}</b>${esc(J.desc)}<br>Reward: ${esc(bagText(J.reward))}`;
      onYes = () => { s.jobs[card.job] = { state: 'active', day: s.day }; World.remember(id, `The operator agreed to do the "${J.title}" job.`, { gossip: 0.3 }); return `You took the job "${J.title}".`; };
      onNo = () => 'You turned the job down.';
    } else if (card.kind === 'trade') {
      const T = TRADES[card.trade];
      title = `<b>TRADE</b>You give ${esc(bagText(T.give))} · You get ${esc(bagText(T.get))}`;
      yes = 'TRADE';
      onYes = () => {
        for (const [k, q] of Object.entries(T.give)) if ((raid.bag[k] || 0) < q) return 'You don\'t have that any more.';
        for (const [k, q] of Object.entries(T.give)) bagTake(raid.bag, k, q);
        raid.giveItems(T.get);
        World.remember(id, `Traded with the operator: got ${bagText(T.give)} for ${bagText(T.get)}.`, { trust: 2 });
        return `Traded ${bagText(T.give)} for ${bagText(T.get)}.`;
      };
      onNo = () => 'You passed on the trade.';
    } else if (card.kind === 'toll') {
      title = `<b>TOLL</b>Vex wants ${esc(itemName(card.item, card.qty))} to let you pass.`;
      yes = 'PAY'; no = 'REFUSE';
      onYes = () => {
        if (!bagTake(raid.bag, card.item, card.qty)) return 'You can\'t pay that.';
        raid.parley = true;
        World.remember('vex', `The operator paid a toll of ${itemName(card.item, card.qty)} without a fight.`, { trust: 8, gossip: 0.4 });
        this.g.hud.popup('THE RUST DOGS STAND DOWN', 'bonus');
        return `You paid ${itemName(card.item, card.qty)}. The Dogs stand down.`;
      };
      onNo = () => { setTimeout(() => this.turn('[The operator refuses to pay the toll]', {}), 50); return 'You refused to pay.'; };
    } else if (card.kind === 'mission') {
      const c = card.cand, trust = World.trust(id);
      const tier = card.tier === 'high' && trust >= 30 ? 'high' : card.tier === 'low' ? 'low' : card.tier ? 'fair' : trust >= 30 ? 'high' : trust < 0 ? 'low' : 'fair';
      const mult = tier === 'high' ? 1.35 : tier === 'low' ? 0.75 : 1;
      c.reward = c.reward || Missions.reward(id, c.pts * mult);   // fixed once shown
      const name = String(card.title || MISSION_TITLES[c.block]).replace(/[<>&"]/g, '').slice(0, 40) || MISSION_TITLES[c.block];
      title = `<b>JOB: ${esc(name)}</b>${esc(Missions.describe({ giver: id, block: c.block, p: c.p }))}<br>Reward: ${esc(bagText(c.reward))} · ${MISSION_DAYS} days`;
      onYes = () => { const m = Missions.accept(this.g, id, c, name, tier); this.g.raid.missionCands[id] = []; return `You took the job "${m.title}".`; };
      onNo = () => 'You turned the job down.';
    } else if (card.kind === 'bounty') {
      title = `<b>BOUNTY</b>${esc(this.def.name)} will call off the hunters for ${card.price} scrap.`;
      yes = 'PAY';
      onYes = () => {
        if (!s.bounty || !bagTake(raid.bag, 'scrap', card.price)) return 'You can\'t afford it.';
        Bounty.lift('paid'); this.g.hud.popup('BOUNTY LIFTED', 'bonus');
        return `You paid ${card.price} scrap. The bounty is off.`;
      };
      onNo = () => 'You kept your scrap. The bounty stands.';
    } else if (card.kind === 'buyback') {
      title = `<b>YOUR PACK</b>${esc(bagText(s.lostGear.items))} for ${card.price} scrap`;
      yes = 'BUY BACK';
      onYes = () => {
        if (!s.lostGear || !bagTake(raid.bag, 'scrap', card.price)) return 'You can\'t afford it.';
        raid.giveItems(s.lostGear.items); s.lostGear = null;
        World.remember('vex', `Sold the operator their own pack back for ${card.price} scrap.`, { trust: 5, gossip: 0.3 });
        return 'You bought your pack back.';
      };
      onNo = () => 'You left your pack with the Dogs.';
    }
    el.innerHTML = `<div class="offer">${title}<div class="btns"><button class="yes">${yes}</button><button class="no">${no}</button></div></div>`;
    const done = (fn) => { const msg = fn(); el.innerHTML = ''; if (msg) this.event(msg); this.renderHead(); this.renderChips(); World.save(); };
    el.querySelector('.yes').addEventListener('click', () => done(onYes));
    el.querySelector('.no').addEventListener('click', () => done(onNo));
  }

  deliver(jid) {
    const J = JOBS[jid], raid = this.g.raid, s = World.s;
    if (J.need) for (const [k, q] of Object.entries(J.need)) if (!bagTake(raid.bag, k, q)) return;
    raid.giveItems(J.reward);
    s.jobs[jid].state = 'done';
    Town.credit(NPCS[J.giver].faction, 1);
    if (Perks.has('haggler')) raid.giveItems({ scrap: 1 });
    Bus.emit('jobDone', J.giver);
    World.remember(J.giver, `The operator delivered on the "${J.title}" job, as promised.`, { trust: J.trust, gossip: 0.7 });
    this.g.hud.popup('JOB COMPLETE', 'bonus');
    const what = J.need ? `hands over ${bagText(J.need)}` : `reports ${J.kills} raiders dead`;
    this.event(`You ${what.replace('hands', 'hand').replace('reports', 'report')} for "${J.title}" and receive ${bagText(J.reward)}.`);
    this.renderHead(); this.renderChips();
    this.history[this.history.length - 1].text = `[The operator ${what} for your job "${J.title}". The job is complete and the game already paid them ${bagText(J.reward)}.]`;
    this.turn(null, {});
  }

  // hand in a finished mission
  report(m) {
    const before = Missions.progress(m, this.g.raid);
    if (!Missions.complete(this.g, m)) return;
    this.g.hud.popup('JOB COMPLETE', 'bonus');
    this.event(`You report "${m.title}" done and receive ${bagText(m.reward)}.`);
    this.renderHead(); this.renderChips();
    this.history[this.history.length - 1].text = `[The operator has finished your job "${m.title}" (${Missions.describe(m)}). It is complete and the game already paid them ${bagText(m.reward)}.]`;
    this.turn(null, {});
  }

  give(k) {
    const raid = this.g.raid;
    if (!bagTake(raid.bag, k)) return;
    const v = ITEMS[k].value, mine = ITEMS[k].unique && ITEMS[k].wants === this.id;
    this.giveMode = false;
    if (mine) {
      // the one thing this person has been missing: it changes how they see you
      const pay = UNIQUE_REWARD[this.id] || { scrap: 6 };
      World.remember(this.id, `The operator brought me ${ITEMS[k].name}. I had given it up for lost. I won't forget that.`, { trust: 30, gossip: 0.9 });
      Town.credit(this.def.faction, 1); raid.giveItems(pay); Perks.give(80, 'unique');
      this.event(`You hand ${this.def.name} ${ITEMS[k].name}. They press ${bagText(pay)} on you.`);
      this.history[this.history.length - 1].text = `[The operator hands you ${ITEMS[k].name}, which you thought was gone for good. You are deeply moved and grateful. The game has already given them ${bagText(pay)} from you in thanks.]`;
    } else {
    World.remember(this.id, `The operator gave me 1 ${ITEMS[k].name} for nothing in return.`, { trust: Math.min(10, 2 + v * 2), gossip: 0.4 });
    Town.credit(this.def.faction, 0.34);
    this.event(`You hand ${this.def.name} 1 ${ITEMS[k].name}.`);
    this.history[this.history.length - 1].text = `[The operator gives you 1 ${ITEMS[k].name} as a gift.]`;
    }
    this.renderHead(); this.renderChips();
    this.turn(null, {});
  }
}
