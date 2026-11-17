import './endgame.js';   // load order: see main.js
import { clamp } from './util.js';
// Spoken survivor lines using the browser's built-in speech synthesis. Each character gets a
// different system voice (where the device has several), pitch and pace. Lines are quieter
// while guns are firing. Everything is optional: with no speech support this does nothing.

export const Voice = {
  enabled: true,
  list: [],
  // preferred voice names per character (first match wins), then pitch / rate
  CAST: {
    marlow: { want: [/daniel/i, /arthur/i, /george/i, /david/i, /male/i, /en-gb/i], pitch: 0.75, rate: 0.95 },
    ines: { want: [/samantha/i, /karen/i, /moira/i, /zira/i, /female/i, /en-au/i], pitch: 1.15, rate: 1.0 },
    sable: { want: [/tessa/i, /fiona/i, /victoria/i, /hazel/i, /en-za/i, /en-ie/i, /female/i], pitch: 0.9, rate: 0.92 },
    vex: { want: [/fred/i, /ralph/i, /alex/i, /mark/i, /rishi/i, /en-in/i, /male/i], pitch: 0.55, rate: 0.88 },
  },
  ok() { return this.enabled && typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'; },
  init() {
    if (typeof speechSynthesis === 'undefined') return;
    const load = () => { this.list = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)); this.pickCache = {}; };
    load();
    if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', load);
  },
  // call from a tap/click so mobile browsers allow speech later
  unlock() {
    if (!this.ok() || this.unlocked) return;
    this.unlocked = true;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) { /* ignore */ }
  },
  voiceFor(id) {
    this.pickCache = this.pickCache || {};
    if (this.pickCache[id] !== undefined) return this.pickCache[id];
    const cast = this.CAST[id], taken = Object.values(this.pickCache);
    let v = null;
    if (cast) for (const re of cast.want) { v = this.list.find(x => (re.test(x.name) || re.test(x.lang)) && !taken.includes(x)); if (v) break; }
    if (!v) v = this.list.find(x => !taken.includes(x)) || this.list[0] || null;
    this.pickCache[id] = v;
    return v;
  },
  say(id, text, game) {
    if (!this.ok() || !text) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text).replace(/…/g, '.').slice(0, 400));
      const cast = this.CAST[id] || { pitch: 0.9, rate: 1 };
      const v = this.voiceFor(id);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.pitch = cast.pitch; u.rate = cast.rate;
      // duck under gunfire
      const loud = game && game.arsenal && game.arsenal.sinceShot < 1.2;
      u.volume = clamp((game ? game.settings.vol * (game.settings.volVoice ?? 1) : 0.7) * 1.3, 0, 1) * (loud ? 0.4 : 1);
      speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  },
  // a raider's callout: spoken only if nobody else is talking, and quieter with distance
  shout(text, vol, game, who) {
    if (!this.ok() || !text || vol < 0.12) return;
    try {
      if (speechSynthesis.speaking || speechSynthesis.pending) return;
      const u = new SpeechSynthesisUtterance(String(text).slice(0, 80));
      const v = this.voiceFor(who && who.tier === 2 ? 'raider2' : 'raider');
      if (v) { u.voice = v; u.lang = v.lang; }
      u.pitch = who && who.tier === 2 ? 0.5 : 0.8; u.rate = 1.25;
      u.volume = clamp((game ? game.settings.vol * game.settings.volVoice : 0.7) * vol * 1.1, 0, 1);
      speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  },
  // two survivors talking to each other nearby: never interrupts a line already being spoken
  overheard(id, text, vol, game) {
    if (!this.ok() || !text) return;
    try {
      const u = new SpeechSynthesisUtterance(String(text).slice(0, 200));
      const cast = this.CAST[id] || { pitch: 0.9, rate: 1 }, v = this.voiceFor(id);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.pitch = cast.pitch; u.rate = cast.rate;
      u.volume = clamp((game ? game.settings.vol * (game.settings.volVoice ?? 1) : 0.7) * vol, 0, 1);
      speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  },
  stop() { try { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); } catch (e) { /* ignore */ } },
};
Voice.init();
