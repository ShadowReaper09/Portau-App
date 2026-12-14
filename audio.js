/* VEKTOR·13 – synthetischer Sound (Web Audio, keine Audiodateien) */
window.Sfx = (() => {
  'use strict';
  let ctx = null, master, fxBus, reverb, ambGain, ambNodes = null;
  let fxOn = true, ambOn = true;

  // D-Dorisch, schwebend und etwas fremd
  const N = { D3: 146.83, A3: 220, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, C6: 1046.5, D6: 1174.66, E6: 1318.5, A6: 1760 };

  function impulse(sec, decay) {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  function init() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    fxBus = ctx.createGain(); fxBus.gain.value = fxOn ? 1 : 0; fxBus.connect(master);
    reverb = ctx.createConvolver(); reverb.buffer = impulse(2.4, 3);
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    reverb.connect(wet).connect(fxBus);
    ambGain = ctx.createGain(); ambGain.gain.value = 0; ambGain.connect(master);
    return true;
  }

  function unlock() {
    if (!init()) return;
    if (ctx.state === 'suspended') ctx.resume();
    // iOS: stummer Puffer schaltet Audio frei
    const b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource();
    s.buffer = b; s.connect(ctx.destination); s.start(0);
  }

  /* ---------- Bausteine ---------- */
  function tone(f, { t = 0, dur = 0.3, type = 'sine', vol = 0.2, a = 0.005, wet = 0.4, f2 = null, detune = 0 } = {}) {
    if (!ctx || !fxOn) return;
    const now = ctx.currentTime + t;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, now); o.detune.value = detune;
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + a);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(fxBus);
    if (wet) { const w = ctx.createGain(); w.gain.value = wet; g.connect(w).connect(reverb); }
    o.start(now); o.stop(now + dur + 0.05);
  }

  // Glocke: Grundton + unharmonische Obertöne
  function bell(f, t = 0, vol = 0.12, dur = 1.2) {
    tone(f, { t, dur, vol, type: 'sine', wet: 0.6 });
    tone(f * 2.76, { t, dur: dur * 0.5, vol: vol * 0.35, type: 'sine', wet: 0.6 });
    tone(f * 5.4, { t, dur: dur * 0.25, vol: vol * 0.15, type: 'sine', wet: 0.7 });
  }

  function noise({ t = 0, dur = 0.2, vol = 0.15, from = 3000, to = 800, q = 1.2, wet = 0.15 } = {}) {
    if (!ctx || !fxOn) return;
    const now = ctx.currentTime + t;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(from, now); bp.frequency.exponentialRampToValueAtTime(to, now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp).connect(g).connect(fxBus);
    if (wet) { const w = ctx.createGain(); w.gain.value = wet; g.connect(w).connect(reverb); }
    src.start(now); src.stop(now + dur);
  }

  /* ---------- Spielklänge ---------- */
  const api = {
    unlock,
    tap() { tone(1800, { dur: 0.04, vol: 0.05, type: 'triangle', wet: 0 }); },
    select() {
      tone(N.A5, { dur: 0.09, vol: 0.16, type: 'triangle', wet: 0.2 });
      tone(N.E6, { t: 0.04, dur: 0.14, vol: 0.11, type: 'sine', wet: 0.3 });
    },
    invalid() { tone(140, { dur: 0.16, vol: 0.12, type: 'square', wet: 0, f2: 110 }); },

    place(pts, byOpp) {
      // Wusch + Aufprall
      noise({ dur: 0.34, vol: 0.1, from: 5000, to: 700 });
      tone(byOpp ? 120 : 160, { t: 0.35, dur: 0.24, vol: 0.34, type: 'sine', f2: 48, wet: 0.1 });
      noise({ t: 0.35, dur: 0.06, vol: 0.09, from: 2500, to: 1500, q: 3, wet: 0 });
      const T = 0.4;
      const up = byOpp ? [N.D4, N.F4, N.A4, N.C5, N.D5] : [N.D5, N.F5, N.A5, N.C6, N.D6];
      if (pts >= 7) {
        [N.A4, N.D5, N.F5, N.A5, N.D6].map((f) => byOpp ? f / 2 : f)
          .forEach((f, i) => bell(f, T + i * 0.07, 0.11, 1.6));
        tone(55, { t: T, dur: 1.2, vol: 0.3, type: 'sine', wet: 0.3 });
        for (let i = 0; i < 8; i++) tone(N.A6 * (1 + Math.random()), { t: T + 0.3 + i * 0.045, dur: 0.15, vol: 0.025, type: 'sine', wet: 0.9 });
      } else if (pts >= 4) {
        up.slice(0, 3).forEach((f, i) => bell(f, T + i * 0.08, 0.1, 1));
      } else if (pts >= 2) {
        up.slice(0, 2).forEach((f, i) => bell(f, T + i * 0.08, 0.09, 0.8));
      } else bell(up[0], T, 0.08, 0.7);
    },

    swap() {
      noise({ dur: 0.22, vol: 0.12, from: 700, to: 5000 });
      tone(N.E5, { t: 0.15, dur: 0.18, vol: 0.09, type: 'triangle' });
      tone(N.C5, { t: 0.27, dur: 0.3, vol: 0.09, type: 'triangle' });
    },
    shuffle() {
      for (let i = 0; i < 6; i++) noise({ t: i * 0.06, dur: 0.09, vol: 0.16, from: 5000 - i * 300, to: 1500, wet: 0.05 });
    },
    deal() { noise({ dur: 0.08, vol: 0.05, from: 6000, to: 2500, wet: 0 }); },
    turn() { tone(N.D6, { dur: 0.25, vol: 0.04, type: 'sine', wet: 0.5 }); tone(N.A5, { t: 0.08, dur: 0.3, vol: 0.035, type: 'sine', wet: 0.5 }); },

    roundEnd() {
      [N.D4, N.A4, N.D5, N.F5].forEach((f, i) => tone(f, { t: i * 0.02, dur: 2.2, vol: 0.06, type: 'triangle', a: 0.15, wet: 0.7 }));
      bell(N.A5, 0.3, 0.08, 1.8);
    },
    win() {
      [N.D5, N.F5, N.A5, N.D6].forEach((f, i) => bell(f, i * 0.13, 0.12, 1.4));
      [N.D4, N.A4, N.D5, N.E5, N.A5].forEach((f) => tone(f, { t: 0.55, dur: 2.6, vol: 0.05, type: 'sawtooth', a: 0.2, wet: 0.8 }));
      for (let i = 0; i < 14; i++) tone(N.A6 * (1 + Math.random()), { t: 0.6 + i * 0.06, dur: 0.18, vol: 0.02, wet: 0.9 });
    },
    lose() {
      [N.A4, N.F4, N.D4, N.A3].forEach((f, i) => bell(f, i * 0.18, 0.1, 1.4));
      [N.D3, N.A3, N.F4].forEach((f) => tone(f, { t: 0.7, dur: 2.4, vol: 0.05, type: 'triangle', a: 0.3, wet: 0.8 }));
    },

    setFx(on) { fxOn = on; if (fxBus) fxBus.gain.value = on ? 1 : 0; },
    setAmbient(on) { ambOn = on; if (!ctx) return; on ? startAmbient() : stopAmbient(); },
    suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); },
    resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); }
  };

  /* ---------- Atmosphäre: leiser Drone ---------- */
  function startAmbient() {
    if (!ctx || ambNodes) { if (ambGain) ambGain.gain.setTargetAtTime(0.05, ctx.currentTime, 1.5); return; }
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 2;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain();
    lfo.frequency.value = 0.05; lfoG.gain.value = 220; lfo.connect(lfoG).connect(lp.frequency);
    const oscs = [[73.42, -6, 'sawtooth'], [73.42, 7, 'sawtooth'], [110, 0, 'triangle'], [146.83, 3, 'sine'], [220, -4, 'sine']].map(([f, d, type]) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = d;
      const g = ctx.createGain(); g.gain.value = type === 'sawtooth' ? 0.18 : 0.25;
      o.connect(g).connect(lp); o.start(); return o;
    });
    const w = ctx.createGain(); w.gain.value = 0.5;
    lp.connect(ambGain); ambGain.connect(w).connect(reverb);
    lfo.start();
    ambNodes = { oscs, lfo };
    ambGain.gain.setValueAtTime(0, ctx.currentTime);
    ambGain.gain.setTargetAtTime(0.05, ctx.currentTime, 2);
  }
  function stopAmbient() {
    if (!ctx || !ambNodes) return;
    ambGain.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  }

  return api;
})();
