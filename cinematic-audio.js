/* cinematic-audio.js: an original, synthesized orchestral score (no samples, no licensing issues),
   scheduled on the Web Audio clock so it stays locked to the timeline in cinematic-camera.js.
   Optional: drop a licensed recording at assets/soundtrack.mp3 and it replaces the synthesized
   strings/timpani (whooshes, chimes and nature sounds are still layered on top). */
(() => {
  "use strict";
  const C = (window.Cine = window.Cine || {});
  const LEVEL = 0.85;
  const A = (C.audio = { ctx: null, master: null, mix: null, verb: null, noise: null, muted: false, raw: null, buf: null });
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const seeded = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // Optional licensed soundtrack: fetched now, decoded after the Begin tap.
  fetch("assets/soundtrack.mp3").then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => { A.raw = b; }).catch(() => {});

  const impulse = (ctx, sec, decay) => {
    const n = (ctx.sampleRate * sec) | 0, b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  };

  // Must be called inside the tap handler (browser autoplay rules).
  A.init = () => {
    if (A.ctx) { if (A.ctx.state === "suspended") A.ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      const ctx = (A.ctx = new AC());
      A.master = ctx.createGain(); A.master.gain.value = A.muted ? 0 : LEVEL;
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3;
      A.master.connect(comp); comp.connect(ctx.destination);
      A.mix = ctx.createGain(); A.mix.connect(A.master);
      A.verb = ctx.createConvolver(); A.verb.buffer = impulse(ctx, 3.4, 2.6);
      const wet = ctx.createGain(); wet.gain.value = 0.55; A.verb.connect(wet); wet.connect(A.master);
      const send = ctx.createGain(); send.gain.value = 0.32; A.mix.connect(send); send.connect(A.verb);
      const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      A.noise = nb;
      if (ctx.state === "suspended") ctx.resume();
      return true;
    } catch (e) { A.ctx = null; return false; }
  };

  A.prepare = async () => {
    if (!A.ctx || !A.raw || A.buf) return;
    const raw = A.raw.slice(0);
    const decode = new Promise((res, rej) => A.ctx.decodeAudioData(raw, res, rej));
    A.buf = await Promise.race([decode, new Promise((r) => setTimeout(() => r(null), 5000))]).catch(() => null);
  };

  A.setMuted = (m) => { A.muted = m; if (A.ctx) A.master.gain.setTargetAtTime(m ? 0 : LEVEL, A.ctx.currentTime, 0.05); };

  A.stop = (fade = 0.5) => {
    const ctx = A.ctx; if (!ctx) return;
    A.ctx = null;
    try { const g = A.master.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + fade); } catch (e) { /* ignore */ }
    setTimeout(() => ctx.close().catch(() => {}), fade * 1000 + 200);   // closing frees every scheduled voice
  };

  // ---- voices -------------------------------------------------------------------------------
  function osc(o) {
    const ctx = A.ctx, t = o.t, end = t + o.dur + o.rel;
    const s = ctx.createOscillator(), g = ctx.createGain();
    s.type = o.type || "sine"; s.frequency.value = o.f; if (o.det) s.detune.value = o.det;
    let n = s;
    if (o.cut) {
      const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.Q.value = 0.7;
      f.frequency.setValueAtTime(o.cut, t); f.frequency.linearRampToValueAtTime(o.cutTo || o.cut, t + o.dur);
      s.connect(f); n = f;
    }
    if (o.vib) {                                            // bowed-string vibrato
      const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 5.4; lg.gain.value = 14;
      l.connect(lg); lg.connect(s.detune); l.start(t); l.stop(end + 0.05);
    }
    n.connect(g); g.connect(A.mix);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.vol, t + o.att);
    g.gain.setValueAtTime(o.vol, t + Math.max(o.att, o.dur)); g.gain.linearRampToValueAtTime(0.0001, end);
    s.start(t); s.stop(end + 0.05);
  }
  const pad = (notes, t, dur, vol, bright = 1) => notes.forEach((m, i) => {
    const base = { f: hz(m), t, dur, att: Math.min(dur * 0.45, 2.4), rel: 1.6, vol: vol * 0.5, cut: 500 + bright * 1100, cutTo: (500 + bright * 1100) * 1.8 };
    osc({ ...base, type: "sawtooth", det: -8 }); osc({ ...base, type: "sawtooth", det: 8 });
    if (i === 0) osc({ ...base, type: "triangle", f: hz(m) / 2, vol: vol * 0.8, cut: 400, cutTo: 400 });
  });
  const bow = (m, t, dur, vol) => osc({ type: "sawtooth", f: hz(m), t, dur, att: 0.35, rel: 0.9, vol, cut: 2600, cutTo: 3200, vib: true });
  const sub = (m, t, dur, vol) => osc({ type: "sine", f: hz(m), t, dur, att: Math.min(1.6, dur * 0.5), rel: 1.5, vol });

  function noise(t, dur, o) {
    const ctx = A.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = A.noise; s.loop = true; f.type = o.ft; f.Q.value = o.q || 0.8;
    f.frequency.setValueAtTime(o.f0, t); f.frequency.exponentialRampToValueAtTime(o.f1 || o.f0, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.vol, t + (o.att || dur * 0.5)); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(A.mix); s.start(t); s.stop(t + dur + 0.1);
  }
  function timp(t, vol) {
    const ctx = A.ctx, s = ctx.createOscillator(), g = ctx.createGain();
    s.frequency.setValueAtTime(130, t); s.frequency.exponentialRampToValueAtTime(52, t + 0.35);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
    s.connect(g); g.connect(A.mix); s.start(t); s.stop(t + 1.9);
    noise(t, 0.14, { ft: "lowpass", f0: 420, vol: vol * 0.6, att: 0.01 });
  }
  const PARTIALS = [[1, 1, 3.8], [2.01, 0.5, 2.6], [2.76, 0.33, 1.9], [4.07, 0.18, 1.2], [5.4, 0.1, 0.8]];
  function chime(m, t, vol) {                                // bell: inharmonic partials, long decay, reverb send
    const ctx = A.ctx;
    PARTIALS.forEach(([r, a, dec]) => {
      const s = ctx.createOscillator(), g = ctx.createGain();
      s.frequency.value = hz(m) * r; g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * a, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
      s.connect(g); g.connect(A.mix); g.connect(A.verb); s.start(t); s.stop(t + dec + 0.05);
    });
  }
  function pluck(m, t, vol) {                                // harp-like
    const ctx = A.ctx, s = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.type = "triangle"; s.frequency.value = hz(m); f.type = "lowpass"; f.frequency.setValueAtTime(3400, t); f.frequency.exponentialRampToValueAtTime(700, t + 1.2);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    s.connect(f); f.connect(g); g.connect(A.mix); g.connect(A.verb); s.start(t); s.stop(t + 1.7);
  }
  function ping(m, t, vol) {
    const ctx = A.ctx, s = ctx.createOscillator(), g = ctx.createGain();
    s.frequency.value = hz(m); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    s.connect(g); g.connect(A.mix); g.connect(A.verb); s.start(t); s.stop(t + 1.9);
  }
  function chirp(t, f, vol) {                                // small bird
    const ctx = A.ctx;
    for (let i = 0; i < 3; i++) {
      const s = ctx.createOscillator(), g = ctx.createGain(), at = t + i * 0.11;
      s.frequency.setValueAtTime(f, at); s.frequency.exponentialRampToValueAtTime(f * 1.35, at + 0.07);
      g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(vol, at + 0.015); g.gain.linearRampToValueAtTime(0.0001, at + 0.08);
      s.connect(g); g.connect(A.mix); g.connect(A.verb); s.start(at); s.stop(at + 0.1);
    }
  }

  // ---- the score ----------------------------------------------------------------------------
  // `off` lets the fallback (no WebGL) start at 20.6 s and still hear the right music.
  A.start = (off = 0) => {
    const ctx = A.ctx; if (!ctx) return;
    if (ctx.state === "suspended") ctx.resume();
    const tl = C.timeline, S0 = ctx.currentTime + 0.25 - off, rnd = seeded(7);
    const at = (x, fn) => { if (x >= off - 0.05) fn(S0 + x); };
    const strings = !A.buf;
    if (A.buf) {
      const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = A.buf; g.gain.value = 0.9; src.connect(g); g.connect(A.master);
      src.start(ctx.currentTime + 0.25, Math.min(off, Math.max(0, A.buf.duration - 0.1)));
    }

    // 1 Moon: deep space ambience, glints as the dust gathers
    at(0, (t) => { sub(26, t, 7, 0.2); if (strings) pad([62, 69, 74, 81], t, 7, 0.035, 0.4); noise(t, 6.5, { ft: "lowpass", f0: 300, f1: 900, vol: 0.05, att: 3 }); });
    for (let i = 0; i < 16; i++) { const x = 0.6 + i * 0.33 + rnd() * 0.2, m = [86, 89, 91, 93, 98][(rnd() * 5) | 0], v = 0.025 + rnd() * 0.02; at(x, (t) => ping(m, t, v)); }
    at(4.3, (t) => noise(t, 2.4, { ft: "bandpass", f0: 200, f1: 2200, q: 0.8, vol: 0.09, att: 1.8 }));

    // 2 Earth: the emotional rise
    at(5.7, (t) => timp(t, 0.35));
    if (strings) {
      at(6, (t) => pad([38, 50, 57, 62, 65], t, 3.1, 0.075, 0.8)); at(9, (t) => pad([34, 46, 53, 58, 62], t, 3.1, 0.08, 1));
      at(6.4, (t) => bow(69, t, 2.4, 0.05)); at(9, (t) => bow(70, t, 1.5, 0.05)); at(10.6, (t) => bow(72, t, 1.6, 0.055));
    }
    at(9, (t) => timp(t, 0.3));

    // 3 India: cinematic transition and whooshes
    if (strings) {
      at(12, (t) => pad([41, 53, 60, 65, 69], t, 3.1, 0.085, 1.1)); at(15, (t) => pad([36, 48, 55, 60, 64], t, 3.1, 0.09, 1.2)); at(18, (t) => pad([33, 45, 52, 57, 60], t, 3.4, 0.09, 1.1));
      at(12.5, (t) => bow(77, t, 2.4, 0.055)); at(15, (t) => bow(76, t, 2.4, 0.055)); at(17.6, (t) => bow(72, t, 3.4, 0.06));
    }
    at(12, (t) => timp(t, 0.35)); at(15, (t) => timp(t, 0.32)); at(18, (t) => timp(t, 0.3)); at(20.4, (t) => timp(t, 0.4));
    at(12.4, (t) => noise(t, 3.6, { ft: "bandpass", f0: 180, f1: 2400, q: 0.9, vol: 0.12, att: 1.8 }));
    at(16.4, (t) => noise(t, 3.3, { ft: "bandpass", f0: 2600, f1: 260, q: 0.9, vol: 0.1, att: 1.4 }));
    at(19, (t) => noise(t, 2.6, { ft: "bandpass", f0: 300, f1: 5200, q: 0.7, vol: 0.14, att: 2 }));

    // 4 Garden: soft harp, light strings, leaves and birdsong
    const chords = [[65, 69, 72, 77], [62, 65, 69, 74], [70, 74, 77, 82], [72, 76, 79, 84]], roots = [41, 38, 34, 36], shape = [0, 1, 2, 3, 2, 1, 2, 3];
    chords.forEach((ch, c) => {
      at(21 + c * 2, (t) => { if (strings) pad([roots[c], roots[c] + 12, roots[c] + 19, roots[c] + 24], t, 2.6, 0.05, 1.4); shape.forEach((n, j) => pluck(ch[n], t + j * 0.25, 0.055)); });
    });
    at(21, (t) => noise(t, 8, { ft: "bandpass", f0: 2400, f1: 3200, q: 0.5, vol: 0.018, att: 3 }));
    [22.3, 23.4, 24.9, 26.2, 27.6].forEach((x, i) => at(x, (t) => chirp(t, [3300, 3900, 3000, 4200, 3600][i], 0.03)));

    // 5 Rose: a gentle build
    at(29, (t) => sub(34, t, 6, 0.14));
    if (strings) {
      at(29, (t) => pad([34, 46, 53, 58, 62], t, 2.3, 0.085, 1)); at(31.2, (t) => pad([43, 55, 58, 62, 67], t, 2.2, 0.09, 1.1)); at(33.3, (t) => pad([33, 45, 52, 57, 61], t, 2.2, 0.095, 1.3));
      at(29.2, (t) => bow(74, t, 2, 0.06)); at(31.3, (t) => bow(77, t, 1.8, 0.06)); at(33.3, (t) => bow(81, t, 2, 0.065));
    }
    [33, 33.6, 34.1, 34.5, 34.8].forEach((x, i) => at(x, (t) => timp(t, 0.2 + i * 0.07)));
    at(32.6, (t) => noise(t, 2.6, { ft: "bandpass", f0: 600, f1: 6000, q: 0.6, vol: 0.08, att: 2.2 }));

    // 6 Name: one bell per letter, exactly on the reveal
    at(35, (t) => { if (strings) pad([38, 50, 57, 62, 65, 69], t, 6.4, 0.07, 0.9); sub(26, t, 6, 0.12); });
    for (let i = 0; i < 5; i++) at(tl.nameStart + i * tl.step, (t) => { chime([74, 77, 81, 84, 86][i], t, 0.14); chime([62, 65, 69, 72, 74][i], t, 0.05); });
    at(40.2, (t) => [93, 96, 98, 100, 101].forEach((m, j) => ping(m, t + j * 0.09, 0.03)));

    // 7 Portrait: orchestral climax
    if (strings) { at(41, (t) => pad([38, 45, 50, 54, 57, 62, 66], t, 5.2, 0.11, 1.6)); at(41.3, (t) => bow(81, t, 1.5, 0.07)); at(42.7, (t) => bow(86, t, 3.2, 0.075)); }
    at(41, (t) => { timp(t, 0.5); noise(t, 2.3, { ft: "bandpass", f0: 300, f1: 6500, q: 0.6, vol: 0.12, att: 1.9 }); });
    at(43, (t) => timp(t, 0.5));
    at(43.2, (t) => { sub(26, t, 3, 0.3); noise(t, 3, { ft: "highpass", f0: 4500, vol: 0.07, att: 0.02 }); });
  };
})();
