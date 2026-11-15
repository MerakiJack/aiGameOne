'use strict';
// Fully synthesized sound effects (no audio files needed)

const Sound = (() => {
  let ctx = null, master = null, noiseBuf = null;
  let lastHit = 0;

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.15;
    comp.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(comp);
    const len = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  function setVolume(v) { if (master) master.gain.value = v; }

  function out(vol, pan) {
    const g = ctx.createGain();
    g.gain.value = vol;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      g.connect(p); p.connect(master);
    } else g.connect(master);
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
    src.start(t, Math.random() * Math.max(0, 1.9 - dur), dur + 0.05);
  }

  function tone(dest, t, dur, o) {
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
    const g = ctx.createGain();
    env(g, t, dur, o.gain || 1, o.attack || 0.001);
    osc.connect(g); g.connect(dest);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  const GUNS = {
    rifle:   { crack: [2600, 0.07, 0.9], body: [1500, 300, 0.2, 1.0], thump: [150, 45, 0.12, 0.9], tail: [0.55, 0.25] },
    shotgun: { crack: [2000, 0.08, 1.0], body: [1100, 180, 0.35, 1.3], thump: [110, 35, 0.25, 1.3], tail: [0.95, 0.4] },
    pistol:  { crack: [3200, 0.05, 0.8], body: [1900, 400, 0.12, 0.7], thump: [190, 60, 0.08, 0.6], tail: [0.35, 0.15] },
  };

  function gun(kind, vol = 1, pan = 0, distant = false) {
    if (!ctx) return;
    const s = GUNS[kind] || GUNS.rifle;
    const t = ctx.currentTime;
    const o = out(vol, pan);
    const df = distant ? 0.45 : 1;
    noise(o, t, s.crack[1], { type: 'bandpass', freq: s.crack[0] * (distant ? 0.6 : 1) * rand(0.92, 1.08), q: 0.8, gain: s.crack[2] * df });
    noise(o, t, s.body[2], { type: 'lowpass', freq: s.body[0] * df * rand(0.9, 1.1), freqEnd: s.body[1], gain: s.body[3] });
    tone(o, t, s.thump[2], { freq: s.thump[0] * rand(0.95, 1.05), freqEnd: s.thump[1], gain: s.thump[3] * (distant ? 0.5 : 1) });
    noise(o, t + 0.01, s.tail[0], { type: 'lowpass', freq: 700, freqEnd: 120, gain: s.tail[1], attack: 0.02 });
    // slap-back off the buildings: two duller, quieter repeats
    const e1 = rand(0.1, 0.16), e2 = e1 + rand(0.13, 0.22), k = distant ? 0.5 : 1;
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

  function step(vol = 0.25) {
    if (!ctx) return;
    const t = ctx.currentTime, o = out(vol);
    noise(o, t, 0.09, { type: 'lowpass', freq: rand(350, 550), gain: 1 });
    noise(o, t, 0.05, { type: 'bandpass', freq: 2500, q: 1, gain: 0.15 });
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

  // Positional helper: volume + pan from listener
  function spatial(listenerPos, yaw, srcPos, maxDist = 120) {
    const dx = srcPos.x - listenerPos.x, dz = srcPos.z - listenerPos.z;
    const d = Math.hypot(dx, dz, srcPos.y - listenerPos.y);
    const vol = clamp(1 - d / maxDist, 0, 1) ** 1.6;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const pan = d > 0.1 ? (dx * rx + dz * rz) / d : 0;
    return { vol, pan: pan * 0.8, dist: d };
  }

  return { init, setVolume, gun, flesh, explosion, hitmarker, headshot, click, mech, step, hurt, whiz, impact, swoosh, thud, clink, beep, jet, horn, reward, heartbeat, spatial };
})();
