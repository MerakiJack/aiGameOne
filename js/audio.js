import './settings.js';   // load order: see main.js
import { clamp, damp, pick, rand, randi, rnd } from './util.js';
import { IS_TOUCH } from './touch.js';
// Fully synthesized sound (no audio files): effects, a positional mix with HRTF panning, wall
// occlusion and indoor reverb, an ambient soundscape, and an adaptive music score.
//
// Signal path:  voice -> [occlusion lowpass] -> [HRTF panner] -> sfx bus --+--> muffle -> master -> compressor
//                                                             music bus ---+
//                                                 sfx bus -> reverb send --+

export const Sound = (() => {
  let ctx = null, master = null, sfx = null, musicBus = null, muffle = null, revWet = null, noiseBuf = null;
  let lastHit = 0, pending = null, indoor = 0, muffleK = 0, deafT = 0;
  const L = { x: 0, y: 0, z: 0, yaw: 0 };           // the listener (camera), updated every frame
  const vols = { master: 0.55, sfx: 1, music: 0.6 };
  const api = { occluder: null };
  const lite = () => typeof IS_TOUCH !== 'undefined' && IS_TOUCH;

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.15;
    comp.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = vols.master; master.connect(comp);
    muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 20000; muffle.Q.value = 0.5; muffle.connect(master);
    sfx = ctx.createGain(); sfx.gain.value = vols.sfx; sfx.connect(muffle);
    musicBus = ctx.createGain(); musicBus.gain.value = vols.music * 0.5; musicBus.connect(master);
    const len = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = rnd() * 2 - 1;
    // room reverb: a short burst of decaying noise as the impulse response
    try {
      const rl = Math.floor(ctx.sampleRate * 1.1), ir = ctx.createBuffer(2, rl, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const b = ir.getChannelData(ch); for (let i = 0; i < rl; i++) { const t = i / rl; b[i] = (rnd() * 2 - 1) * Math.pow(1 - t, 3.2) * (i < 400 ? i / 400 : 1); } }
      const conv = ctx.createConvolver(); conv.buffer = ir;
      revWet = ctx.createGain(); revWet.gain.value = 0.04;
      sfx.connect(conv); conv.connect(revWet); revWet.connect(muffle);
    } catch (e) { revWet = null; }
    Ambient.start(); Music.start();
  }

  function setVolume(v) { vols.master = v; if (master) master.gain.value = v; }
  function setBus(name, v) {
    vols[name] = v;
    if (name === 'sfx' && sfx) sfx.gain.value = v;
    if (name === 'music' && musicBus) musicBus.gain.value = v * 0.5;
  }
  // where the player's ears are
  function listener(pos, yaw, feet) { L.x = pos.x; L.y = pos.y; L.z = pos.z; L.yaw = yaw; L.feet = feet || pos; L.set = true; }
  // 0 outdoors .. 1 in a room: how much reverb the effects get
  function setIndoor(k) { indoor = k; if (revWet) revWet.gain.setTargetAtTime(0.04 + 0.42 * k, ctx.currentTime, 0.25); }
  // 0 clear .. 1 heavily muffled (sandstorm); deafen(t) is the ringing after a flashbang
  function setMuffle(k) { muffleK = k; }
  function deafen(t) { deafT = Math.max(deafT, t); if (ctx) { const o = out(0.22); tone(o, ctx.currentTime, Math.min(4, t + 0.5), { freq: 3900, gain: 0.5, attack: 0.02 }); } }

  // One voice's output. If the level was just worked out by spatial(), the voice is placed in 3D.
  function out(vol, pan, bus) {
    const g = ctx.createGain();
    g.gain.value = vol;
    let node = g;
    const p3 = pending && pending.pan === pan ? pending : null;
    pending = null;
    if (p3 && p3.occ) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 650; f.Q.value = 0.4;
      node.connect(f); node = f; g.gain.value = vol * 0.6;
    }
    if (p3 && ctx.createPanner) {
      const pn = ctx.createPanner();
      pn.panningModel = lite() ? 'equalpower' : 'HRTF'; pn.distanceModel = 'linear'; pn.rolloffFactor = 0;
      if (pn.positionX) { pn.positionX.value = p3.lx; pn.positionY.value = p3.ly; pn.positionZ.value = p3.lz; } else pn.setPosition(p3.lx, p3.ly, p3.lz);
      node.connect(pn); node = pn;
    } else if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      node.connect(p); node = p;
    }
    node.connect(bus || sfx);
    return g;
  }

  function env(g, t, dur, peak, attack) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  function noise(dest, t, dur, o) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = o.rate || 1;
    const f = ctx.createBiquadFilter();
    f.type = o.type || 'lowpass';
    f.frequency.setValueAtTime(o.freq || 1000, t);
    if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
    f.Q.value = o.q || 0.7;
    const g = ctx.createGain();
    env(g, t, dur, o.gain || 1, o.attack || 0.001);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, rnd() * Math.max(0, 1.9 - dur), dur + 0.05);
  }

  function tone(dest, t, dur, o) {
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
    if (o.detune) osc.detune.value = o.detune;
    const g = ctx.createGain();
    env(g, t, dur, o.gain || 1, o.attack || 0.001);
    osc.connect(g); g.connect(dest);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  // each gun: sharp crack, body, low thump, tail
  const GUNS = {
    rifle:   { crack: [2600, 0.07, 0.9], body: [1500, 300, 0.2, 1.0], thump: [150, 45, 0.12, 0.9], tail: [0.55, 0.25] },
    shotgun: { crack: [2000, 0.08, 1.0], body: [1100, 180, 0.35, 1.3], thump: [110, 35, 0.25, 1.3], tail: [0.95, 0.4] },
    pistol:  { crack: [3200, 0.05, 0.8], body: [1900, 400, 0.12, 0.7], thump: [190, 60, 0.08, 0.6], tail: [0.35, 0.15] },
    // SMG: light, clattery and fast, with almost no low end
    smg:     { crack: [3800, 0.035, 0.75], body: [2400, 600, 0.07, 0.6], thump: [230, 90, 0.05, 0.4], tail: [0.2, 0.1], rattle: 5200 },
    // marksman rifle: a hard supersonic snap and a long, rolling tail
    dmr:     { crack: [2100, 0.09, 1.1], body: [1250, 220, 0.28, 1.15], thump: [120, 38, 0.18, 1.1], tail: [1.1, 0.42], snap: 5200 },
    // bolt-action: the biggest single report in the game
    sniper:  { crack: [1700, 0.11, 1.25], body: [950, 150, 0.4, 1.4], thump: [85, 28, 0.3, 1.5], tail: [1.6, 0.55], snap: 4300 },
    // LMG: heavier and slower than the carbine, with a mechanical clank on each round
    lmg:     { crack: [2200, 0.08, 1.0], body: [1250, 240, 0.22, 1.15], thump: [125, 40, 0.15, 1.15], tail: [0.6, 0.3], rattle: 1700 },
  };

  function gun(kind, vol = 1, pan = 0, distant = false, suppressed = false) {
    if (!ctx) return;
    const s = GUNS[kind] || GUNS.rifle;
    const t = ctx.currentTime;
    if (suppressed) {
      // a suppressed shot: a dull cough, the action cycling, no echo
      const o = out(vol * 0.45, pan);
      noise(o, t, 0.09, { type: 'lowpass', freq: 900 * rand(0.9, 1.1), freqEnd: 240, gain: 1.1 });
      noise(o, t, 0.03, { type: 'bandpass', freq: 3200, q: 2, gain: 0.35 });
      tone(o, t, 0.07, { freq: 140, freqEnd: 60, gain: 0.5 });
      noise(o, t + 0.03, 0.04, { type: 'bandpass', freq: 2400, q: 3, gain: 0.25 });
      return;
    }
    const o = out(vol, pan);
    const df = distant ? 0.45 : 1;
    noise(o, t, s.crack[1], { type: 'bandpass', freq: s.crack[0] * (distant ? 0.6 : 1) * rand(0.92, 1.08), q: 0.8, gain: s.crack[2] * df });
    noise(o, t, s.body[2], { type: 'lowpass', freq: s.body[0] * df * rand(0.9, 1.1), freqEnd: s.body[1], gain: s.body[3] });
    tone(o, t, s.thump[2], { freq: s.thump[0] * rand(0.95, 1.05), freqEnd: s.thump[1], gain: s.thump[3] * (distant ? 0.5 : 1) });
    noise(o, t + 0.01, s.tail[0], { type: 'lowpass', freq: 700, freqEnd: 120, gain: s.tail[1], attack: 0.02 });
    if (s.snap && !distant) noise(o, t, 0.02, { type: 'highpass', freq: s.snap, gain: 0.9 });
    if (s.rattle && !distant) noise(o, t + 0.018, 0.03, { type: 'bandpass', freq: s.rattle * rand(0.9, 1.1), q: 4, gain: 0.3 });
    // slap-back off the buildings: two duller, quieter repeats (less of it indoors, where the room does the work)
    const e1 = rand(0.1, 0.16), e2 = e1 + rand(0.13, 0.22), k = (distant ? 0.5 : 1) * (1 - indoor * 0.7);
    noise(o, t + e1, 0.16, { type: 'bandpass', freq: 900 * rand(0.85, 1.15), q: 0.7, gain: s.crack[2] * 0.22 * k, attack: 0.012 });
    noise(o, t + e2, 0.26, { type: 'lowpass', freq: 520, freqEnd: 160, gain: s.body[3] * 0.16 * k, attack: 0.03 });
  }

  // a bullet hitting a body: dull thud, sharper on a headshot
  function flesh(head = false) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.5);
    noise(o, t, 0.07, { type: 'lowpass', freq: head ? 1400 : 700, freqEnd: 180, gain: 0.9 });
    tone(o, t, 0.06, { freq: head ? 260 : 150, freqEnd: 70, gain: 0.5 });
  }

  function explosion(vol = 1, pan = 0) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan);
    noise(o, t, 1.8, { type: 'lowpass', freq: 1400, freqEnd: 60, gain: 1.6, attack: 0.005 });
    noise(o, t, 0.25, { type: 'bandpass', freq: 900, q: 0.5, gain: 1.0 });
    tone(o, t, 0.9, { freq: 70, freqEnd: 22, gain: 1.5 });
    noise(o, t + 0.15, 1.6, { type: 'lowpass', freq: 400, freqEnd: 80, gain: 0.4, attack: 0.1 });
  }

  function hitmarker(kill = false) {
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - lastHit < 0.03 && !kill) return;
    lastHit = now;
    const o = out(0.5);
    noise(o, now, 0.04, { type: 'highpass', freq: 3000, gain: 0.8 });
    tone(o, now, 0.05, { type: 'square', freq: 1500, gain: 0.12 });
    if (kill) {
      tone(o, now + 0.02, 0.18, { type: 'triangle', freq: 900, freqEnd: 600, gain: 0.25 });
      noise(o, now, 0.12, { type: 'lowpass', freq: 600, gain: 0.6 });
    }
  }

  function headshot() {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.45);
    tone(o, t, 0.12, { type: 'triangle', freq: 2200, freqEnd: 1600, gain: 0.3 });
    noise(o, t, 0.06, { type: 'bandpass', freq: 5000, gain: 0.6 });
  }

  function click(vol = 0.5) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol);
    noise(o, t, 0.03, { type: 'bandpass', freq: 3500, q: 2, gain: 1 });
    tone(o, t, 0.02, { type: 'square', freq: 900, gain: 0.08 });
  }

  function mech(freq = 2500, vol = 0.5, dur = 0.06) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol);
    noise(o, t, dur, { type: 'bandpass', freq, q: 1.5, gain: 1 });
    noise(o, t + 0.015, dur * 0.8, { type: 'bandpass', freq: freq * 0.6, q: 1.5, gain: 0.6 });
  }

  // a footstep on sand, asphalt, concrete, wood or metal
  function step(vol = 0.25, surface = 'sand', pan = 0) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan);
    if (surface === 'asphalt') {
      noise(o, t, 0.05, { type: 'bandpass', freq: rand(1700, 2300), q: 1.2, gain: 0.7 });
      noise(o, t, 0.07, { type: 'lowpass', freq: 420, gain: 0.8 });
    } else if (surface === 'concrete') {
      noise(o, t, 0.06, { type: 'bandpass', freq: rand(1100, 1500), q: 0.9, gain: 0.8 });
      noise(o, t, 0.1, { type: 'lowpass', freq: 380, gain: 0.7 });
      noise(o, t + 0.05, 0.12, { type: 'bandpass', freq: 900, q: 0.6, gain: 0.12, attack: 0.02 });
    } else if (surface === 'wood') {
      tone(o, t, 0.09, { freq: rand(170, 210), freqEnd: 95, gain: 0.9 });
      noise(o, t, 0.05, { type: 'bandpass', freq: 850, q: 1.5, gain: 0.6 });
    } else if (surface === 'metal') {
      tone(o, t, 0.16, { type: 'triangle', freq: rand(390, 450), gain: 0.5 });
      tone(o, t, 0.1, { type: 'triangle', freq: rand(1050, 1200), gain: 0.2 });
      noise(o, t, 0.05, { type: 'bandpass', freq: 2600, q: 1.5, gain: 0.5 });
    } else {
      noise(o, t, 0.09, { type: 'lowpass', freq: rand(350, 550), gain: 1 });
      noise(o, t, 0.05, { type: 'bandpass', freq: 2500, q: 1, gain: 0.15 });
    }
  }

  function hurt() {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.6);
    noise(o, t, 0.15, { type: 'lowpass', freq: 500, gain: 1 });
    tone(o, t, 0.12, { freq: 90, freqEnd: 50, gain: 0.8 });
  }

  function whiz(pan = 0) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.35, pan);
    noise(o, t, 0.12, { type: 'bandpass', freq: 3500, freqEnd: 1200, q: 3, gain: 1, attack: 0.03 });
  }

  function impact(vol = 0.2, pan = 0) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan);
    noise(o, t, 0.06, { type: 'bandpass', freq: rand(1500, 3000), q: 1, gain: 1 });
  }

  function swoosh() {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.4);
    noise(o, t, 0.22, { type: 'bandpass', freq: 600, freqEnd: 2500, q: 2, gain: 1, attack: 0.05 });
  }

  function thud() {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.7);
    noise(o, t, 0.12, { type: 'lowpass', freq: 400, gain: 1 });
    tone(o, t, 0.1, { freq: 120, freqEnd: 50, gain: 0.8 });
  }

  function clink(vol = 0.3, pan = 0) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan);
    tone(o, t, 0.08, { type: 'triangle', freq: rand(2400, 3200), gain: 0.5 });
    noise(o, t, 0.03, { type: 'highpass', freq: 4000, gain: 0.4 });
  }
  // a spent case landing: a bright tinkle on hard ground, a soft tick on sand
  function casing(surface = 'sand', vol = 0.2) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol * (surface === 'sand' ? 0.45 : 1), rand(0.1, 0.5));
    if (surface === 'sand') { noise(o, t, 0.03, { type: 'bandpass', freq: 1800, q: 1, gain: 0.5 }); return; }
    const f = rand(4200, 5600);
    tone(o, t, 0.07, { type: 'triangle', freq: f, gain: 0.4 });
    tone(o, t + 0.06, 0.05, { type: 'triangle', freq: f * 1.12, gain: 0.22 });
  }

  function beep(freq = 1200, vol = 0.3, dur = 0.12) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol);
    tone(o, t, dur, { type: 'square', freq, gain: 0.25 });
  }

  function jet() {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.8);
    noise(o, t, 3.0, { type: 'bandpass', freq: 300, freqEnd: 2000, q: 0.6, gain: 1.2, attack: 1.2 });
    noise(o, t + 0.8, 2.2, { type: 'lowpass', freq: 800, freqEnd: 100, gain: 1.0, attack: 0.4 });
  }

  function horn() {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.25);
    tone(o, t, 0.5, { type: 'sawtooth', freq: 220, gain: 0.3, attack: 0.05 });
    tone(o, t + 0.55, 0.8, { type: 'sawtooth', freq: 165, gain: 0.3, attack: 0.05 });
  }

  function reward() {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.3);
    [660, 880, 1320].forEach((f, i) => tone(o, t + i * 0.09, 0.2, { type: 'triangle', freq: f, gain: 0.4 }));
  }

  function heartbeat() {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.5);
    tone(o, t, 0.12, { freq: 55, freqEnd: 40, gain: 1 });
    tone(o, t + 0.18, 0.12, { freq: 50, freqEnd: 38, gain: 0.7 });
  }

  // ---- new effects ----
  function woodBreak(vol = 0.6, pan = 0) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan);
    noise(o, t, 0.25, { type: 'bandpass', freq: 1100, freqEnd: 400, q: 0.8, gain: 1.2 });
    for (let i = 0; i < 4; i++) noise(o, t + rand(0.02, 0.22), 0.04, { type: 'bandpass', freq: rand(1800, 3600), q: 3, gain: 0.5 });
    tone(o, t, 0.12, { freq: 190, freqEnd: 80, gain: 0.7 });
  }
  // a shouted word, without the word: two formants over a rough voice. Raiders calling to each other.
  function shout(vol = 0.5, pan = 0, pitch = 1) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan), dur = rand(0.22, 0.4);
    const f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), g = ctx.createGain();
    f1.type = 'bandpass'; f1.frequency.setValueAtTime(rand(550, 800), t); f1.frequency.linearRampToValueAtTime(rand(400, 700), t + dur); f1.Q.value = 5;
    f2.type = 'bandpass'; f2.frequency.setValueAtTime(rand(1100, 1700), t); f2.frequency.linearRampToValueAtTime(rand(900, 1500), t + dur); f2.Q.value = 7;
    env(g, t, dur, 1, 0.03);
    const osc = ctx.createOscillator(); osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(rand(120, 150) * pitch, t); osc.frequency.linearRampToValueAtTime(rand(95, 130) * pitch, t + dur);
    osc.connect(f1); osc.connect(f2); f1.connect(g); f2.connect(g); g.connect(o);
    osc.start(t); osc.stop(t + dur + 0.05);
    noise(o, t, dur * 0.5, { type: 'bandpass', freq: 2600, q: 1, gain: 0.12 });
  }
  function bark(vol = 0.5, pan = 0, growl = false) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan);
    if (growl) { tone(o, t, 0.7, { type: 'sawtooth', freq: 70, freqEnd: 55, gain: 0.35, attack: 0.1 }); noise(o, t, 0.7, { type: 'bandpass', freq: 260, q: 2, gain: 0.5, attack: 0.1 }); return; }
    for (const dt of [0, 0.19]) {
      tone(o, t + dt, 0.11, { type: 'sawtooth', freq: rand(330, 390), freqEnd: 170, gain: 0.5 });
      noise(o, t + dt, 0.1, { type: 'bandpass', freq: 1100, q: 1.2, gain: 0.9 });
    }
  }
  function clank(vol = 0.5, pan = 0) {   // a bullet stopped by a riot shield or armour plate
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan);
    tone(o, t, 0.2, { type: 'triangle', freq: rand(700, 900), gain: 0.5 });
    tone(o, t, 0.12, { type: 'square', freq: rand(1900, 2300), gain: 0.12 });
    noise(o, t, 0.04, { type: 'highpass', freq: 3000, gain: 0.7 });
  }
  function flashbang(vol = 1, pan = 0) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan);
    noise(o, t, 0.25, { type: 'highpass', freq: 1800, gain: 1.6 });
    tone(o, t, 0.3, { freq: 180, freqEnd: 60, gain: 1 });
  }
  function hiss(vol = 0.4, pan = 0, dur = 1.5) {   // a smoke grenade venting
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan);
    noise(o, t, dur, { type: 'highpass', freq: 3200, gain: 0.5, attack: 0.05 });
  }
  function fire(vol = 0.4, pan = 0) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol, pan);
    noise(o, t, 0.6, { type: 'lowpass', freq: 900, freqEnd: 300, gain: 0.9, attack: 0.05 });
  }
  function sting(kind = 'up') {      // short musical cue on the music bus
    if (!ctx) return;
    const t = ctx.currentTime, o = out(0.5, 0, musicBus);
    const notes = kind === 'down' ? [293.7, 233.1, 174.6] : kind === 'boss' ? [146.8, 155.6, 146.8, 110] : [293.7, 349.2, 440];
    notes.forEach((f, i) => tone(o, t + i * 0.16, 0.7, { type: 'sawtooth', freq: f, gain: 0.14, attack: 0.03 }));
  }

  // Positional helper: volume + pan from the listener. Also arms the next voice (the one that is
  // passed this pan) to be placed in 3D and muffled if a wall is in the way.
  function spatial(listenerPos, yaw, srcPos, maxDist = 120) {
    // (the listener is always the local player: in co-op a raider may be thinking about someone else)
    if (L.set) { listenerPos = L.feet; yaw = L.yaw; }
    const dx = srcPos.x - listenerPos.x, dz = srcPos.z - listenerPos.z, dy = (srcPos.y || 0) - (listenerPos.y || 0);
    const d = Math.hypot(dx, dz, dy);
    const vol = clamp(1 - d / maxDist, 0, 1) ** 1.6;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const pan = (d > 0.1 ? (dx * rx + dz * rz) / d : 0) * 0.8 + 1e-7 * rnd();   // unique, so out() can match it
    if (ctx && d > 0.5) {
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw), k = 2 / d;
      pending = { pan, lx: (dx * rx + dz * rz) * k, ly: dy * k, lz: -(dx * fx + dz * fz) * k, occ: false };
      if (api.occluder && d > 4 && d < 95) pending.occ = !!api.occluder(listenerPos, srcPos);
    } else pending = null;
    return { vol, pan, dist: d };
  }

  // ------------------------------------------------------------------ ambient soundscape
  // Wind that rises and falls, insects at night, far-off gunfire, and one positional hum that follows
  // whichever generator (or the refinery flare) is nearest.
  const Ambient = {
    wind: null, hum: null, t: 0, shotT: 12, chirpT: 2, state: { on: false, night: false, storm: 0, calm: true, hums: [], flare: null },
    start() {
      const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.6;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(sfx); src.start();
      this.wind = { f, g };
      // generator / flare hum
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), hg = ctx.createGain(), hp = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      o1.type = 'sawtooth'; o1.frequency.value = 55; o2.type = 'square'; o2.frequency.value = 110.7;
      const hf = ctx.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 320;
      const n2 = ctx.createBufferSource(); n2.buffer = noiseBuf; n2.loop = true; const ng = ctx.createGain(); ng.gain.value = 0.25;
      o1.connect(hf); o2.connect(hf); n2.connect(ng); ng.connect(hf); hf.connect(hg);
      hg.gain.value = 0;
      if (hp) { hg.connect(hp); hp.connect(sfx); } else hg.connect(sfx);
      o1.start(); o2.start(); n2.start();
      this.hum = { g: hg, pan: hp, f: hf };
    },
    update(dt) {
      if (!ctx || !this.wind) return;
      const s = this.state, now = ctx.currentTime;
      this.t += dt;
      // wind: slow gusts; much louder and higher in a sandstorm
      const gust = 0.5 + 0.5 * Math.sin(this.t * 0.23) * Math.sin(this.t * 0.071 + 1.3);
      const level = s.on ? 0.035 + 0.05 * gust + s.storm * 0.42 : 0;
      this.wind.g.gain.setTargetAtTime(level * (1 - indoor * 0.55), now, 0.4);
      this.wind.f.frequency.setTargetAtTime(320 + 260 * gust + s.storm * 700, now, 0.5);
      // nearest hum source
      let best = null, bd = 1e9;
      for (const h of s.hums) { const d = Math.hypot(h.x - L.x, h.z - L.z); if (d < bd) { bd = d; best = h; } }
      if (best && s.on && bd < 34) {
        const k = clamp(1 - bd / 34, 0, 1) ** 2;
        this.hum.g.gain.setTargetAtTime(k * (best.roar ? 0.26 : 0.13), now, 0.2);
        this.hum.f.frequency.setTargetAtTime(best.roar ? 700 : 320, now, 0.2);
        if (this.hum.pan) { const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw); this.hum.pan.pan.setTargetAtTime(clamp(((best.x - L.x) * rx + (best.z - L.z) * rz) / Math.max(bd, 1), -1, 1) * 0.8, now, 0.1); }
      } else this.hum.g.gain.setTargetAtTime(0, now, 0.3);
      if (!s.on) return;
      // crickets after dark
      if (s.night && s.storm < 0.3) {
        this.chirpT -= dt;
        if (this.chirpT <= 0) {
          this.chirpT = rand(0.5, 2.6);
          const o = out(0.05 * (1 - indoor * 0.6), rand(-0.8, 0.8)), f = rand(4300, 5200), n = randi(2, 4);
          for (let i = 0; i < n; i++) tone(o, now + i * 0.07, 0.045, { type: 'sine', freq: f, gain: 0.6, attack: 0.01 });
        }
      }
      // someone else's fight, far away
      this.shotT -= dt;
      if (this.shotT <= 0) {
        this.shotT = s.calm ? rand(7, 22) : rand(20, 45);
        const n = randi(1, 5), pan = rand(-0.9, 0.9), v = rand(0.05, 0.12) * (1 - s.storm * 0.7);
        for (let i = 0; i < n; i++) {
          const o = out(v, pan), t = now + i * rand(0.09, 0.16);
          noise(o, t, 0.25, { type: 'lowpass', freq: 520, freqEnd: 140, gain: 1, attack: 0.01 });
          tone(o, t, 0.12, { freq: 95, freqEnd: 40, gain: 0.5 });
        }
      }
    },
  };

  // ------------------------------------------------------------------ adaptive music
  // A small generative score in D Phrygian. Layers fade in and out with what's happening:
  //   pad     always there (menus, exploring): slow chords
  //   pulse   tension: a low heartbeat when raiders are near or hunting
  //   drums + bass  combat
  //   arp     the exfil countdown (and a broadcast being held): a climbing figure and a tick
  const Music = {
    on: true, step: 0, next: 0, bar: 0, lv: { pad: 0, pulse: 0, drums: 0, arp: 0 }, want: { pad: 0, pulse: 0, drums: 0, arp: 0 },
    state: { mode: 'menu', combat: 0, tension: 0, exfil: 0, boss: false },
    BPM: 92,
    // chord roots (Hz) and the scale degrees stacked on each
    CHORDS: [[73.42, [0, 3, 7, 10]], [58.27, [0, 4, 7, 11]], [65.41, [0, 3, 7, 10]], [77.78, [0, 4, 7, 9]]],
    SCALE: [0, 1, 3, 5, 7, 8, 10],
    start() { this.next = ctx.currentTime + 0.2; },
    hz(root, semi) { return root * Math.pow(2, semi / 12); },
    update(dt) {
      if (!ctx || !musicBus) return;
      const s = this.state, w = this.want, on = this.on && vols.music > 0.001;
      w.pad = !on ? 0 : s.mode === 'menu' ? 0.9 : s.mode === 'quiet' ? 0 : 0.55 - s.combat * 0.2;
      w.pulse = on && s.mode === 'play' ? Math.max(s.tension, s.combat * 0.6) : 0;
      w.drums = on && s.mode === 'play' ? s.combat : 0;
      w.arp = on && s.mode === 'play' ? s.exfil : 0;
      for (const k in w) this.lv[k] = damp(this.lv[k], w[k], w[k] > this.lv[k] ? 1.6 : 0.7, dt);
      const spb = 60 / (this.BPM + (s.boss ? 12 : 0)) / 4;   // a sixteenth
      let guard = 0;
      while (this.next < ctx.currentTime + 0.18 && guard++ < 16) { this.note(this.step, this.next, spb); this.step = (this.step + 1) % 64; if (this.step % 16 === 0) this.bar++; this.next += spb; }
      if (this.next < ctx.currentTime - 1) this.next = ctx.currentTime + 0.1;   // the tab was asleep
    },
    note(i, t, spb) {
      const lv = this.lv, ch = this.CHORDS[Math.floor(i / 16) % 4], root = ch[0], bar = i % 16;
      // pad: a new chord each bar, long and soft
      if (bar === 0 && lv.pad > 0.02) {
        const o = out(lv.pad * 0.16, 0, musicBus), dur = spb * 18;
        for (const [k, semi] of ch[1].entries()) {
          const f = this.hz(root * 2, semi);
          tone(o, t, dur, { type: 'sawtooth', freq: f, gain: 0.16, attack: spb * 5, detune: -7 + k * 4 });
          tone(o, t, dur, { type: 'triangle', freq: f * 2.003, gain: 0.07, attack: spb * 6 });
        }
        // a slow, breathy line on top, most bars
        if (rnd() < 0.7) { const deg = pick(this.SCALE); tone(o, t + spb * pick([4, 6, 8]), spb * 9, { type: 'sine', freq: this.hz(293.66, deg), gain: 0.2, attack: spb * 2 }); }
      }
      // pulse: two low thumps a bar
      if ((bar === 0 || bar === 6) && lv.pulse > 0.03) {
        const o = out(lv.pulse * 0.5, 0, musicBus);
        tone(o, t, 0.22, { freq: 62, freqEnd: 40, gain: 0.9 });
        tone(o, t, 0.5, { type: 'sawtooth', freq: root, gain: 0.12, attack: 0.02 });
      }
      if (lv.drums > 0.04) {
        const o = out(lv.drums * 0.42, 0, musicBus);
        if (bar % 8 === 0 || bar === 10) { tone(o, t, 0.16, { freq: 120, freqEnd: 42, gain: 1.1 }); noise(o, t, 0.03, { type: 'lowpass', freq: 900, gain: 0.5 }); }
        if (bar % 8 === 4) { noise(o, t, 0.14, { type: 'bandpass', freq: 1700, q: 0.7, gain: 0.8 }); tone(o, t, 0.08, { freq: 210, freqEnd: 140, gain: 0.4 }); }
        if (bar % 2 === 0) noise(o, t, 0.025, { type: 'highpass', freq: 7000, gain: bar % 4 === 2 ? 0.28 : 0.16 });
        // driving bass: root, root, fifth, flat second
        const pat = [0, 0, 12, 0, 0, 7, 0, 1, 0, 0, 12, 0, 7, 0, 3, 1];
        if (bar % 2 === 0 || lv.drums > 0.7) tone(o, t, spb * 0.9, { type: 'sawtooth', freq: this.hz(root, pat[bar]), gain: 0.34, attack: 0.005 });
      }
      if (lv.arp > 0.04) {
        const o = out(lv.arp * 0.3, 0, musicBus);
        const seq = [0, 3, 7, 10, 12, 10, 7, 3], semi = seq[bar % 8] + (Math.floor(bar / 8) ? 12 : 0);
        tone(o, t, spb * 0.8, { type: 'square', freq: this.hz(root * 4, semi), gain: 0.12 + 0.1 * lv.arp, attack: 0.004 });
        if (bar % 4 === 0) noise(o, t, 0.02, { type: 'bandpass', freq: 3800, q: 6, gain: 0.5 });
      }
    },
  };

  // once a frame from the game loop
  function update(dt) {
    if (!ctx) return;
    // muffling: sandstorm and flash-deafness close a lowpass over everything but the music
    deafT = Math.max(0, deafT - dt);
    const k = Math.max(muffleK, clamp(deafT / 2.5, 0, 1));
    const target = 20000 * Math.pow(0.03, k);
    if (Math.abs(muffle.frequency.value - target) > 20) muffle.frequency.setTargetAtTime(target, ctx.currentTime, 0.15);
    Ambient.update(dt); Music.update(dt);
  }

  return Object.assign(api, {
    init, setVolume, setBus, listener, setIndoor, setMuffle, deafen, update,
    gun, flesh, explosion, hitmarker, headshot, click, mech, step, hurt, whiz, impact, swoosh, thud, clink, casing, beep, jet, horn, reward, heartbeat,
    woodBreak, shout, bark, clank, flashbang, hiss, fire, sting, spatial,
    music: Music, ambient: Ambient, get ctx() { return ctx; }, guns: GUNS,
  });
})();
