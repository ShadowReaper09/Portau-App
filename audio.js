/* VEKTOR·13 – synthetischer Sound (Web Audio, keine Audiodateien) */
window.Sfx = (() => {
  'use strict';
  let ctx = null, master, fxBus, reverb;
  let fxOn = true;

  /* ---------- Hintergrundmusik: eine vom Nutzer gewählte Datei, nur lokal ----------
     Weg 1: <audio>-Element (spart Speicher, spielt alles, was der Browser kann).
     Weg 2: Datei selbst dekodieren (decodeAudioData) und als Schleife abspielen,
            falls Weg 1 scheitert. Kann keiner der beiden Wege das Format, gibt es
            eine klare Fehlermeldung statt Stille. */
  const MIME = {
    mp3: 'audio/mpeg', mpga: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', mp4: 'video/mp4', m4v: 'video/mp4',
    aac: 'audio/aac', adts: 'audio/aac', wav: 'audio/wav', wave: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg',
    opus: 'audio/ogg', flac: 'audio/flac', webm: 'audio/webm', weba: 'audio/webm', aif: 'audio/aiff', aiff: 'audio/aiff',
    aifc: 'audio/aiff', caf: 'audio/x-caf', mov: 'video/quicktime', '3gp': 'audio/3gpp', '3g2': 'audio/3gpp2',
    amr: 'audio/amr', mka: 'audio/x-matroska', mkv: 'video/x-matroska'
  };
  const music = new Audio();
  music.loop = true; music.preload = 'auto';
  music.setAttribute('playsinline', '');
  let musicUrl = null, musicWanted = false, musicVol = 0.6;
  let mode = 'none';                 // none | element | decoding | buffer | error
  let musicBlob = null, loadId = 0, pendingDecode = false;
  let musicGain = null, routed = false, bufSrc = null, buffer = null, bufOffset = 0, bufStarted = 0;
  let statusCb = () => { };
  const status = (st, info) => { try { statusCb(st, info); } catch { } };

  function applyVolume() {
    if (musicGain) musicGain.gain.value = musicVol;
    music.volume = routed ? 1 : musicVol;   // iOS ignoriert .volume, deshalb läuft sie dort über musicGain
  }
  function startBuffer() {
    if (!ctx || !buffer || bufSrc) return;
    bufSrc = ctx.createBufferSource();
    bufSrc.buffer = buffer; bufSrc.loop = true;
    bufSrc.connect(musicGain);
    bufSrc.start(0, bufOffset % buffer.duration);
    bufStarted = ctx.currentTime;
  }
  function stopBuffer() {
    if (!bufSrc) return;
    bufOffset = (bufOffset + ctx.currentTime - bufStarted) % buffer.duration;
    try { bufSrc.stop(); } catch { }
    bufSrc.disconnect(); bufSrc = null;
  }
  function playMusic() {
    if (!musicWanted) return;
    if (mode === 'element' && musicUrl && music.paused) {
      music.play().catch((e) => { if (e && e.name === 'NotSupportedError') decodeFallback(loadId); });
    } else if (mode === 'buffer') startBuffer();
  }
  function stopMusic() { music.pause(); stopBuffer(); }

  // Eigener Leser für AIFF/AIFC (unkomprimiertes PCM), das Chrome & Co. nicht selbst können
  function parseAiff(ab) {
    const v = new DataView(ab), tag = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    if (ab.byteLength < 12 || tag(0) !== 'FORM' || !/^AIF[FC]$/.test(tag(8))) return null;
    let o = 12, ch = 0, frames = 0, bits = 0, rate = 0, little = false, data = -1;
    while (o + 8 <= ab.byteLength) {
      const id = tag(o), size = v.getUint32(o + 4);
      if (id === 'COMM') {
        ch = v.getUint16(o + 8); frames = v.getUint32(o + 10); bits = v.getUint16(o + 14);
        const e = v.getUint16(o + 16), hi = v.getUint32(o + 18), lo = v.getUint32(o + 22);
        rate = (hi * 4294967296 + lo) * Math.pow(2, (e & 0x7fff) - 16383 - 63);
        if (tag(8) === 'AIFC' && size >= 22) {
          const comp = tag(o + 26);
          if (comp === 'sowt') little = true; else if (comp !== 'NONE' && comp !== 'twos') return null;
        }
      } else if (id === 'SSND') data = o + 16 + v.getUint32(o + 8);
      o += 8 + size + (size & 1);
    }
    if (!ch || !frames || !rate || data < 0 || ![8, 16, 24, 32].includes(bits)) return null;
    const bps = bits / 8, buf = ctx.createBuffer(ch, frames, Math.round(rate));
    const out = []; for (let c = 0; c < ch; c++) out.push(buf.getChannelData(c));
    for (let f = 0, p = data; f < frames && p + ch * bps <= ab.byteLength; f++) {
      for (let c = 0; c < ch; c++, p += bps) {
        let x;
        if (bits === 8) x = v.getInt8(p) / 128;
        else if (bits === 16) x = v.getInt16(p, little) / 32768;
        else if (bits === 24) { const b0 = v.getUint8(p), b1 = v.getUint8(p + 1), b2 = v.getUint8(p + 2); let n = little ? (b2 << 16) | (b1 << 8) | b0 : (b0 << 16) | (b1 << 8) | b2; if (n & 0x800000) n -= 0x1000000; x = n / 8388608; }
        else x = v.getInt32(p, little) / 2147483648;
        out[c][f] = x;
      }
    }
    return buf;
  }

  function hasFourcc(ab, cc) {
    const u = new Uint8Array(ab), a = cc.charCodeAt(0), b = cc.charCodeAt(1), c = cc.charCodeAt(2), d = cc.charCodeAt(3);
    for (let i = 4; i < u.length - 3; i++) if (u[i] === a && u[i + 1] === b && u[i + 2] === c && u[i + 3] === d && u[i - 4] === 0) return true;
    return false;
  }

  function decodeFallback(id) {
    if (id !== loadId || !musicBlob || mode === 'buffer' || mode === 'decoding') return;
    music.pause(); music.removeAttribute('src'); music.load();
    if (!ctx) { pendingDecode = true; status('loading'); return; }   // wartet auf die erste Berührung
    pendingDecode = false; mode = 'decoding';
    status('loading');
    let raw = null;
    musicBlob.arrayBuffer()
      .then((ab) => new Promise((res, rej) => {
        const copy = ab.slice(0); raw = copy;                              // decodeAudioData leert den Puffer
        const p = ctx.decodeAudioData(ab, res, () => { const a = parseAiff(copy); a ? res(a) : rej(); });   // Callback-Form für ältere Safari-Versionen
        if (p && p.catch) p.catch(() => { const a = parseAiff(copy); a ? res(a) : rej(); });
      }))
      .then((buf) => {
        if (id !== loadId) return;
        buffer = buf; bufOffset = 0; mode = 'buffer';
        status('ok', 'decoded'); playMusic();
      })
      .catch(() => {
        if (id !== loadId) return;
        mode = 'error';
        // Apple Lossless steckt in .m4a-Dateien und ist nur an seiner Kennung zu erkennen
        if (raw && hasFourcc(raw, 'alac')) return status('error', 'alac');
        // Kennt das Gerät das Format grundsätzlich, ist die Datei kaputt oder kopiergeschützt
        status('error', musicBlob.type && music.canPlayType(musicBlob.type) !== '' ? 'broken' : 'format');
      });
  }
  music.addEventListener('error', () => { if (mode === 'element') decodeFallback(loadId); });
  music.addEventListener('canplay', () => { if (mode === 'element') status('ok', 'native'); });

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
    musicGain = ctx.createGain(); musicGain.connect(ctx.destination);
    try { ctx.createMediaElementSource(music).connect(musicGain); routed = true; } catch { routed = false; }
    applyVolume();
    return true;
  }

  function unlock() {
    if (!init()) { playMusic(); return; }
    if (ctx.state === 'suspended') ctx.resume();
    if (pendingDecode) decodeFallback(loadId);
    playMusic();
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
    // Setzt einen passenden MIME-Typ, falls die Datei ohne Typ kommt (häufig bei der iPhone-Dateien-App)
    normalizeMusic(blob, fileName) {
      const ext = String(fileName || '').split('.').pop().toLowerCase();
      const type = blob.type && blob.type !== 'application/octet-stream' ? blob.type : (MIME[ext] || 'audio/mpeg');
      return type === blob.type ? blob : new Blob([blob], { type });
    },
    setMusicSource(blob) {
      loadId++; stopMusic(); buffer = null; bufOffset = 0; pendingDecode = false;
      if (musicUrl) { URL.revokeObjectURL(musicUrl); musicUrl = null; }
      musicBlob = blob || null;
      if (!blob) { mode = 'none'; music.removeAttribute('src'); music.load(); status('none'); return; }
      status('loading');
      const native = !api._forceDecode && (!blob.type || music.canPlayType(blob.type) !== '');
      if (native) {
        mode = 'element';
        musicUrl = URL.createObjectURL(blob);
        music.src = musicUrl; music.load();
        playMusic();
      } else { mode = 'element'; decodeFallback(loadId); }
    },
    setMusic(on) { musicWanted = on; on ? playMusic() : stopMusic(); },
    setMusicVolume(v) { musicVol = Math.max(0, Math.min(1, v)); applyVolume(); },
    onMusicStatus(fn) { statusCb = fn; },
    get musicPlaying() { return mode === 'buffer' ? !!bufSrc : !music.paused; },
    get musicMode() { return mode; },
    get _musicInfo() { return buffer ? { rate: buffer.sampleRate, ch: buffer.numberOfChannels, sec: +buffer.duration.toFixed(2), peak: +Math.max(...buffer.getChannelData(0).slice(0, 22050).map(Math.abs)).toFixed(2) } : null; },
    suspend() { stopMusic(); if (ctx && ctx.state === 'running') ctx.suspend(); },
    resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); playMusic(); }
  };

  return api;
})();
