/* cinematic-intro.js: the director. One requestAnimationFrame loop drives the 3D world (scenes 1-3),
   the 2D layers (garden, rose, name, particles: scenes 4-7), the audio, and finally hands over to the
   untouched portrait through window.portraitStart(points).
   Public API: playIntro(), replayIntro(), skipIntro(), finishIntro(). */
(() => {
  "use strict";
  const C = window.Cine, TL = C.timeline, NAME = "Sanvi";
  const FONT = '"Great Vibes","Snell Roundhand","Brush Script MT","Segoe Script",cursive';
  const ROSE_FOCUS = window.CINE_ROSE_FOCUS || { x: 0.5, y: 0.5 };   // where the rose sits in assets/rose.jpg (0-1)

  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {      // respect reduced motion: no intro, portrait as usual
    window.playIntro = window.replayIntro = () => window.portraitStart && window.portraitStart();
    window.skipIntro = window.finishIntro = () => {};
    return;
  }

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const ease = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  const mix = (a, b, k) => a + (b - a) * k;
  const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const cv = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const mk = (tag, id) => { const e = document.createElement(tag); if (id) e.id = id; return e; };

  // ---- DOM ----------------------------------------------------------------------------------
  const root = mk("div", "cine"), c2 = mk("canvas", "cine-2d"), vig = mk("div", "cine-vig");
  const startBtn = mk("button", "cine-start"), skipBtn = mk("button", "cine-skip"), muteBtn = mk("button", "cine-mute");
  startBtn.type = skipBtn.type = muteBtn.type = "button";
  startBtn.innerHTML = '<i class="ring"></i><span>Begin</span>'; startBtn.disabled = true; startBtn.setAttribute("aria-label", "Begin");
  skipBtn.textContent = "Skip";
  muteBtn.setAttribute("aria-label", "Mute or unmute");
  muteBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path class="on" d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/><path class="off" d="M16 9l6 6M22 9l-6 6"/></svg>';
  root.append(c2, vig, startBtn, skipBtn, muteBtn);

  const g = c2.getContext("2d"), fx = cv(1, 1), fxg = fx.getContext("2d"), probe = cv(1, 1).getContext("2d");
  const S = { mode: "idle", raf: 0, t0: 0, off: 0, last: 0, gl: null, world: null, W: 0, H: 0, k: 1, name: null, dots: null, blur: {}, cloud: null, sparks: [], fadeT: 0, fxs: null, font: null };

  // ---- small helpers ------------------------------------------------------------------------
  const sprite = (rgb) => { const c = cv(64, 64), x = c.getContext("2d"), r = x.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, `rgba(${rgb},1)`); r.addColorStop(0.45, `rgba(${rgb},.55)`); r.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = r; x.fillRect(0, 0, 64, 64); return c; };
  const SP = { warm: sprite("255,228,170"), green: sprite("190,255,190"), crimson: sprite("255,70,90"), gold: sprite("255,214,130") };

  function seedFx() {
    const r = rng(11), n = C.mobile ? 0.55 : 1;
    S.fxs = {
      bokeh: Array.from({ length: Math.round(26 * n) }, () => ({ x: r(), y: r(), r: 22 + r() * 74, s: 0.004 + r() * 0.012, p: r() * 6.28 })),
      pollen: Array.from({ length: Math.round(80 * n) }, () => ({ x: r(), y: r(), z: r(), p: r() * 6.28 })),
      motes: Array.from({ length: Math.round(70 * n) }, () => ({ x: r(), y: r(), z: r(), p: r() * 6.28 })),
    };
  }

  function size() {
    const W = (S.W = innerWidth), H = (S.H = innerHeight), dpr = devicePixelRatio || 1, cap = C.mobile ? 1.5 : 2;
    S.k = Math.min(dpr, cap);
    for (const c of [c2, fx]) { c.width = Math.round(W * S.k); c.height = Math.round(H * S.k); }
    g.setTransform(S.k, 0, 0, S.k, 0, 0); fxg.setTransform(S.k, 0, 0, S.k, 0, 0);
    if (S.gl) { S.gl.setPixelRatio(Math.min(dpr, cap)); S.gl.setSize(W, H, false); if (S.world) S.world.resize(W / H); }
    layoutName();
  }

  // The name, pre-rendered once: champagne-gold gradient with a soft glow. Plus the pixel dots sampled from it.
  function layoutName() {
    const W = S.W, H = S.H;
    let px = Math.min(W * 0.3, 220); probe.font = `${px}px ${FONT}`;
    let w = probe.measureText(NAME).width;
    if (w > W * 0.84) { px *= (W * 0.84) / w; probe.font = `${px}px ${FONT}`; w = probe.measureText(NAME).width; }
    const x0 = (W - w) / 2, cy = H * 0.5, bounds = [];
    for (let i = 0; i <= NAME.length; i++) bounds.push(x0 + probe.measureText(NAME.slice(0, i)).width);
    const layer = cv(c2.width, c2.height), x = layer.getContext("2d");
    x.scale(S.k, S.k); x.font = probe.font; x.textBaseline = "middle"; x.textAlign = "left";
    const gr = x.createLinearGradient(0, cy - px * 0.45, 0, cy + px * 0.45); gr.addColorStop(0, "#fff6dc"); gr.addColorStop(0.5, "#f0d7a0"); gr.addColorStop(1, "#c99f55");
    x.fillStyle = gr; x.shadowColor = "rgba(240,186,90,.85)";
    x.shadowBlur = px * 0.22 * S.k; x.fillText(NAME, x0, cy); x.shadowBlur = px * 0.07 * S.k; x.fillText(NAME, x0, cy); x.shadowBlur = 0; x.fillText(NAME, x0, cy);
    S.name = { cv: layer, x0, cy, px, w, bounds };

    // Sample the letter shapes into pixel-sized dots (these become the particles of scene 7).
    const pad = 16, X = Math.max(0, Math.floor(x0 - pad)), Y = Math.max(0, Math.floor(cy - px * 0.8));
    const RW = Math.max(1, Math.min(W - X, Math.ceil(w + pad * 2))), RH = Math.max(1, Math.min(H - Y, Math.ceil(px * 1.6)));
    const sc = cv(RW, RH), sx = sc.getContext("2d", { willReadFrequently: true });
    sx.font = probe.font; sx.textBaseline = "middle"; sx.fillStyle = "#fff"; sx.fillText(NAME, x0 - X, cy - Y);
    const d = sx.getImageData(0, 0, RW, RH).data, all = [];
    for (let j = 0; j < RH; j += 2) for (let i = 0; i < RW; i += 2) if (d[(j * RW + i) * 4 + 3] > 110) all.push(X + i, Y + j);
    const total = all.length / 2, want = C.mobile ? 4500 : 9000, n = Math.min(want, total), r = rng(5);
    const idx = Array.from({ length: total }, (_, i) => i);
    for (let i = 0; i < n; i++) { const j = i + ((r() * (total - i)) | 0), t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
    const dots = { n, hx: new Float32Array(n), hy: new Float32Array(n), a: new Float32Array(n), b: new Float32Array(n), c: new Float32Array(n) };
    for (let i = 0; i < n; i++) { dots.hx[i] = all[idx[i] * 2]; dots.hy[i] = all[idx[i] * 2 + 1]; dots.a[i] = r(); dots.b[i] = r(); dots.c[i] = r(); }
    S.dots = dots;
  }

  // Where dot i is at time t: it starts on its letter, then swirls outward and drifts.
  const spread = () => Math.max(S.W, S.H) * 0.45;
  function dotAt(i, t, out) {
    const D = S.dots, k = clamp((t - TL.disperse) / (TL.handoff - TL.disperse)), e = 1 - (1 - k) * (1 - k);
    const ang = D.a[i] * 6.283 + k * (D.c[i] - 0.5) * 3, R = spread() * (0.15 + 0.85 * D.b[i]) * e;
    out.x = D.hx[i] + Math.cos(ang) * R + Math.sin(t * 1.6 + D.a[i] * 30) * 5 * k;
    out.y = D.hy[i] + Math.sin(ang) * R - 40 * k * D.c[i];
    return out;
  }

  // ---- 2D drawing ---------------------------------------------------------------------------
  const rectFor = (im, zoom, ax, ay, ox = 0, oy = 0) => {
    const s = Math.max(S.W / im.width, S.H / im.height) * zoom, w = im.width * s, h = im.height * s;
    return { x: (S.W - w) * ax + ox, y: (S.H - h) * ay + oy, w, h };
  };
  function blurOf(key) {                                             // cheap blur that works on every browser (iOS has no ctx.filter)
    if (S.blur[key]) return S.blur[key];
    const im = C.images[key], w = Math.max(48, Math.round(im.width / (C.mobile ? 12 : 16))), h = Math.max(32, Math.round((w * im.height) / im.width));
    const a = cv(w, h), ax = a.getContext("2d"); ax.imageSmoothingQuality = "high"; ax.drawImage(im, 0, 0, w, h);
    const W2 = Math.min(im.width, w * 4), H2 = Math.round((W2 * im.height) / im.width), b = cv(W2, H2), bx = b.getContext("2d");
    bx.imageSmoothingQuality = "high"; if ("filter" in bx) bx.filter = "blur(5px)"; bx.drawImage(a, 0, 0, W2, H2);
    return (S.blur[key] = b);
  }
  // Depth of field: a blurred copy underneath, the sharp photo on top through a mask (the focal plane).
  function dof(key, zoom, ax, ay, ox, oy, mask) {
    const im = C.images[key], r = rectFor(im, zoom, ax, ay, ox, oy);
    g.drawImage(blurOf(key), r.x, r.y, r.w, r.h);
    fxg.save(); fxg.clearRect(0, 0, S.W, S.H); fxg.drawImage(im, r.x, r.y, r.w, r.h);
    fxg.globalCompositeOperation = "destination-in"; mask(fxg, r); fxg.restore();
    g.drawImage(fx, 0, 0, S.W, S.H);
  }
  function bokeh(t, tint, scale) {
    g.save(); g.globalCompositeOperation = "lighter";
    for (const b of S.fxs.bokeh) {
      const x = ((b.x + t * b.s * 0.4) % 1) * S.W, y = (1 - ((b.y + t * b.s) % 1)) * S.H, r = b.r * (0.8 + 0.2 * Math.sin(t * 0.7 + b.p));
      g.globalAlpha = scale * (0.1 + 0.08 * Math.sin(t * 0.9 + b.p)); g.drawImage(SP[tint], x - r, y - r, r * 2, r * 2);
    }
    g.restore();
  }
  function pollen(t, tint) {                                         // drifting motes, near ones larger and softer
    g.save(); g.globalCompositeOperation = "lighter";
    for (const p of S.fxs.pollen) {
      const x = (((p.x + t * 0.004 * (0.3 + p.z) + Math.sin(t * 0.6 + p.p) * 0.01) % 1) + 1) % 1 * S.W, y = (1 - ((p.y + t * 0.012 * (0.3 + p.z)) % 1)) * S.H, r = 3 + p.z * 11;
      g.globalAlpha = (0.2 + 0.35 * p.z) * (0.6 + 0.4 * Math.sin(t * 1.7 + p.p)); g.drawImage(SP[tint], x - r, y - r, r * 2, r * 2);
    }
    g.restore();
  }
  function shafts(t, a) {                                            // sunlight breaking through leaves
    g.save(); g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 5; i++) {
      const w = S.W * (0.1 + 0.05 * Math.sin(t * 0.3 + i)), al = a * (0.05 + 0.04 * Math.sin(t * 0.7 + i * 2));
      g.save(); g.translate(S.W * (0.1 + i * 0.2) + Math.sin(t * 0.2 + i) * 30 + S.W * 0.2, -S.H * 0.1); g.rotate(0.38);
      const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, "rgba(255,226,160,0)"); gr.addColorStop(0.5, `rgba(255,226,160,${al})`); gr.addColorStop(1, "rgba(255,226,160,0)");
      g.fillStyle = gr; g.fillRect(0, 0, w, S.H * 1.6); g.restore();
    }
    g.restore();
  }

  function garden(t, a) {
    const lt = clamp((t - 20.8) / 8.6);
    g.save(); g.globalAlpha = a;
    if (C.images.garden) {
      dof("garden", 1.06 + 0.22 * lt, 0.3 + 0.4 * lt, 0.55, Math.sin(t * 0.5) * 8, 0, (c) => {
        const gr = c.createLinearGradient(0, 0, 0, S.H); gr.addColorStop(0, "rgba(0,0,0,.05)"); gr.addColorStop(0.28, "#000"); gr.addColorStop(0.7, "#000"); gr.addColorStop(1, "rgba(0,0,0,.1)");
        c.fillStyle = gr; c.fillRect(0, 0, S.W, S.H);
      });
    } else {                                                         // clearly a stand-in: add assets/garden.jpg for the real scene
      const gr = g.createLinearGradient(0, 0, 0, S.H); gr.addColorStop(0, "#16331c"); gr.addColorStop(0.55, "#0d2314"); gr.addColorStop(1, "#050d08");
      g.fillStyle = gr; g.fillRect(0, 0, S.W, S.H); bokeh(t, "green", 2);
    }
    shafts(t, 0.9); pollen(t, "warm"); g.restore();
  }
  function rose(t, a) {
    const lt = clamp((t - 28.4) / 6.6);
    g.save(); g.globalAlpha = a;
    if (C.images.rose) {
      const im = C.images.rose, z = 1 + 0.4 * ease(lt), r0 = rectFor(im, z, 0.5, 0.5);
      const ox = (S.W / 2 - (r0.x + r0.w * ROSE_FOCUS.x)) * ease(lt), oy = (S.H / 2 - (r0.y + r0.h * ROSE_FOCUS.y)) * ease(lt);   // the camera drifts onto the rose
      const R = Math.min(S.W, S.H) * (0.3 + 0.55 * (1 - ease((t - 28.8) / 2.6)));                                                  // rack focus: shallow depth of field
      dof("rose", z, 0.5, 0.5, ox + Math.sin(t * 0.4) * 5, oy, (c, r) => {
        const cx = r.x + r.w * ROSE_FOCUS.x, cy = r.y + r.h * ROSE_FOCUS.y, gr = c.createRadialGradient(cx, cy, R * 0.3, cx, cy, R);
        gr.addColorStop(0, "#000"); gr.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = gr; c.fillRect(0, 0, S.W, S.H);
      });
    } else {                                                         // stand-in only: add assets/rose.jpg for the real macro shot
      const gr = g.createRadialGradient(S.W / 2, S.H * 0.48, 0, S.W / 2, S.H * 0.48, S.H * 0.65); gr.addColorStop(0, "#7a0f1f"); gr.addColorStop(0.5, "#2b050c"); gr.addColorStop(1, "#07070a");
      g.fillStyle = gr; g.fillRect(0, 0, S.W, S.H); bokeh(t, "crimson", 1.4);
    }
    pollen(t, "gold"); g.restore();
  }
  function veil(t, a) {                                              // passing through cloud on the way down
    if (!S.cloud) {
      const c = (S.cloud = cv(512, 512)), x = c.getContext("2d"), r = rng(3);
      for (let i = 0; i < 70; i++) { const px = r() * 512, py = r() * 512, pr = 40 + r() * 100, gr = x.createRadialGradient(px, py, 0, px, py, pr); gr.addColorStop(0, "rgba(255,255,255,.3)"); gr.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = gr; x.fillRect(px - pr, py - pr, pr * 2, pr * 2); }
    }
    const s = Math.max(S.W, S.H) * (1 + (t - 19.4) * 0.35) * 1.2;
    g.save(); g.globalAlpha = a; g.drawImage(S.cloud, S.W / 2 - s / 2 - (t - 19.4) * 6, S.H / 2 - s / 2, s, s);
    g.globalAlpha = a * 0.7; g.fillStyle = "rgb(232,240,248)"; g.fillRect(0, 0, S.W, S.H); g.restore();
  }

  function edge(t) {                                                 // reveal edge: one letter at a time, left to right
    const n = S.name, b = n.bounds;
    if (t < TL.nameStart) return n.x0 - 20;
    for (let i = NAME.length - 1; i >= 0; i--) { const ti = TL.nameStart + i * TL.step; if (t >= ti) return mix(b[i], b[i + 1], ease((t - ti) / TL.letter)); }
    return n.x0 - 20;
  }
  function nameStage(t, dt) {
    const n = S.name, W = S.W, H = S.H, glow = ease((t - 35) / 1.5);
    const bg = g.createRadialGradient(W / 2, n.cy, 0, W / 2, n.cy, Math.max(W, H) * 0.5); bg.addColorStop(0, `rgba(120,86,30,${0.2 * glow})`); bg.addColorStop(1, "rgba(5,6,10,0)");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.save(); g.globalCompositeOperation = "lighter";                // fine golden motes
    for (const m of S.fxs.motes) {
      const x = (((m.x + Math.sin(t * 0.3 + m.p) * 0.02) % 1) + 1) % 1 * W, y = (1 - ((m.y + t * 0.01 * (0.3 + m.z)) % 1)) * H, r = 3 + m.z * 8;
      g.globalAlpha = glow * (0.15 + 0.3 * m.z) * (0.6 + 0.4 * Math.sin(t * 1.4 + m.p)); g.drawImage(SP.gold, x - r, y - r, r * 2, r * 2);
    }
    g.restore();

    const nameA = 1 - ease((t - TL.disperse) / 0.7);
    if (nameA > 0 && t >= TL.nameStart - 0.1) {
      const done = TL.revealEnd, e = edge(t) + ease((t - done) / 0.6) * n.px * 1.4;
      fxg.save(); fxg.clearRect(0, 0, W, H); fxg.drawImage(n.cv, 0, 0, W, H); fxg.globalCompositeOperation = "destination-in";
      const gr = fxg.createLinearGradient(e - 70, 0, e + 6, 0); gr.addColorStop(0, "#000"); gr.addColorStop(1, "rgba(0,0,0,0)"); fxg.fillStyle = gr; fxg.fillRect(0, 0, e + 6, H); fxg.restore();
      g.save(); g.globalAlpha = nameA; g.drawImage(fx, 0, 0, W, H); g.restore();
      if (t < done + 0.2 && S.sparks.length < 220) for (let i = 0; i < 3; i++) S.sparks.push({ x: e - Math.random() * 18, y: n.cy + (Math.random() - 0.5) * n.px * 0.9, vx: (Math.random() - 0.5) * 30, vy: -10 - Math.random() * 40, life: 1, r: 5 + Math.random() * 9 });
    }
    g.save(); g.globalCompositeOperation = "lighter";
    for (let i = S.sparks.length - 1; i >= 0; i--) {
      const s = S.sparks[i]; s.life -= dt * 1.1; if (s.life <= 0) { S.sparks.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y += s.vy * dt; g.globalAlpha = s.life * 0.8; g.drawImage(SP.gold, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
    }
    g.restore();

    if (t >= TL.disperse - 0.1) drawDots(t, ease((t - (TL.disperse - 0.1)) / 0.4));
  }
  const GOLD = ["#fff3cf", "#f4d890", "#e1b565", "#fff9e8"], p2 = { x: 0, y: 0 };
  function drawDots(t, alpha) {
    const D = S.dots, k = clamp((t - TL.disperse) / (TL.handoff - TL.disperse)), sz = mix(3.4, 2.8, k);
    g.save(); g.globalAlpha = alpha;
    for (let q = 0; q < 4; q++) { g.fillStyle = GOLD[q]; for (let i = q; i < D.n; i += 4) { dotAt(i, t, p2); g.fillRect(p2.x, p2.y, sz, sz); } }
    g.restore();
  }

  function frame2D(t, dt) {
    const W = S.W, H = S.H; g.clearRect(0, 0, W, H);
    const gA = ease((t - 20.8) / 1.6) * (1 - ease((t - 29) / 1.2)), rA = ease((t - 28.4) / 1.8), dark = ease((t - 34.4) / 1.3), v = ease((t - 19.4) / 1.4) * (1 - ease((t - 21.4) / 1.8));
    if (gA > 0) garden(t, gA);
    if (rA > 0 && t < 36) rose(t, rA);
    if (dark > 0) { g.fillStyle = `rgba(5,6,10,${dark})`; g.fillRect(0, 0, W, H); }
    if (t >= 34.8) nameStage(t, dt);
    if (v > 0) veil(t, v);
  }

  // ---- lifecycle ----------------------------------------------------------------------------
  function dropWorld() {                                             // free every GPU resource of scenes 1-3
    if (S.world) { try { S.world.dispose(); } catch (e) { /* ignore */ } S.world = null; }
    if (S.gl) { const el = S.gl.domElement; try { S.gl.dispose(); S.gl.forceContextLoss && S.gl.forceContextLoss(); } catch (e) { /* ignore */ } el.remove(); S.gl = null; }
  }
  function afterFade() {
    root.hidden = true; root.classList.remove("playing"); root.style.cssText = "";
    c2.width = c2.height = fx.width = fx.height = 1;
    S.blur = {}; S.cloud = null; S.name = null; S.dots = null; S.sparks.length = 0; S.fxs = null; S.mode = "idle";
  }
  function finish(points, ms, audioFade) {
    if (S.mode !== "play" && S.mode !== "starting") return;
    cancelAnimationFrame(S.raf); S.mode = "fading"; dropWorld(); C.audio.stop(audioFade);
    window.INTRO_ACTIVE = false; document.body.classList.remove("intro");
    try { if (window.portraitStart) window.portraitStart(points); } catch (e) { console.error(e); }
    root.style.pointerEvents = "none"; root.style.transition = `opacity ${ms}ms ease`; root.style.opacity = "0";
    S.fadeT = setTimeout(afterFade, ms + 80);
  }
  function tick() {
    S.raf = requestAnimationFrame(tick);
    const now = performance.now(), t = (now - S.t0) / 1000 + S.off, dt = Math.min(0.1, (now - S.last) / 1000); S.last = now;
    if (S.world) {
      if (t < 21.7) { S.world.update(t); S.gl.render(S.world.scene, S.world.camera); } else dropWorld();   // scenes 1-3 are done: release the GPU
    }
    frame2D(t, dt);
    if (t >= TL.handoff) {                                           // golden dust becomes the portrait's pixels
      const pts = [], D = S.dots;
      for (let i = 0; i < D.n; i++) { const p = dotAt(i, TL.handoff, { x: 0, y: 0 }); pts.push({ x: p.x, y: p.y }); }
      finish(pts, 1500, 3.2);
    }
  }

  async function playIntro() {
    if (S.mode === "starting") return;
    if (S.mode === "play") { cancelAnimationFrame(S.raf); dropWorld(); C.audio.stop(0.3); S.mode = "idle"; }
    if (S.mode === "fading") { clearTimeout(S.fadeT); afterFade(); }
    S.mode = "starting";
    const replay = startBtn.hidden;
    C.audio.init();                                                  // inside the tap: satisfies autoplay rules
    window.INTRO_ACTIVE = true; document.body.classList.add("intro");
    root.hidden = false; root.classList.add("playing"); startBtn.hidden = true;
    if (replay) { root.style.opacity = "0"; root.offsetWidth; root.style.transition = "opacity .5s ease"; root.style.opacity = "1"; }
    await S.font;
    if (S.mode !== "starting") return;                               // skipped while preparing
    S.off = 0;
    try {
      if (!window.THREE) throw new Error("three.js unavailable");
      S.gl = new THREE.WebGLRenderer({ antialias: !C.mobile, powerPreference: "high-performance" });
      S.gl.domElement.id = "cine-gl"; root.insertBefore(S.gl.domElement, c2);
      S.gl.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); dropWorld(); });
      S.world = C.buildWorld(THREE, S.gl);
    } catch (e) {                                                    // no WebGL: skip space, start at the garden
      console.warn("[cinematic] 3D unavailable, starting at the garden:", e && e.message); dropWorld(); S.off = 20.6;
    }
    seedFx(); size();
    await C.audio.prepare();
    if (S.mode !== "starting") return;
    C.audio.start(S.off); S.t0 = performance.now(); S.last = S.t0; S.mode = "play";
    S.raf = requestAnimationFrame(tick);
  }
  const finishIntro = (ms = 700) => finish([], ms, Math.min(0.8, ms / 1000));
  window.playIntro = playIntro; window.replayIntro = playIntro; window.skipIntro = () => finishIntro(700); window.finishIntro = finishIntro;

  startBtn.onclick = () => playIntro();
  skipBtn.onclick = () => finishIntro(700);
  muteBtn.onclick = () => { C.audio.setMuted(!C.audio.muted); muteBtn.classList.toggle("muted", C.audio.muted); };
  addEventListener("resize", () => { if (S.mode === "play" || S.mode === "starting") size(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && (S.mode === "play" || S.mode === "starting")) finishIntro(700); });

  // ---- boot: show the gate, load assets, keep the portrait idle underneath -----------------------
  try {
    window.INTRO_ACTIVE = true; document.body.classList.add("intro"); document.body.appendChild(root);
    S.font = Promise.race([document.fonts ? document.fonts.load('100px "Great Vibes"').catch(() => {}) : 0, new Promise((r) => setTimeout(r, 2500))]);
    C.preload((f) => startBtn.style.setProperty("--p", f.toFixed(3))).then(() => { startBtn.disabled = false; startBtn.classList.add("ready"); startBtn.style.setProperty("--p", 1); });
  } catch (e) {                                                      // never leave the portrait blocked
    console.error("[cinematic] failed to start:", e); window.INTRO_ACTIVE = false; document.body.classList.remove("intro"); root.remove();
  }
})();
