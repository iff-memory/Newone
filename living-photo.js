/* living-photo.js: the living pixel photograph engine.
   - Razor-sharp HD photo once settled; thousands of spring-loaded pixels sampled from its real colours otherwise.
   - NEW: the first photo is formed by the blue orb's particles flowing outward and re-organising.
   - NEW: photo changes use a honeybee swarm (break apart -> coordinated figure-eight swarm -> re-form), never a crossfade.
   - Particle state lives in reusable typed arrays (no per-frame allocation, no per-particle objects).
   Public API: window.LIVING_PIXELS (see the bottom of the file). Settings: config.js. */
(() => {
  "use strict";
  const CP = window.CONTROL_PANEL;
  const $ = (id) => document.getElementById(id);
  const canvas = $("portrait"), ctx = canvas.getContext("2d"), glow = $("glow"), gctx = glow.getContext("2d");
  const pxCanvas = document.createElement("canvas"), pxCtx = pxCanvas.getContext("2d");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.18 : 1;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (v) => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };
  const rnd = Math.random;
  const rgb = (r, g, b, a = 255) => (((clamp(a | 0, 0, 255) << 24) | (clamp(b | 0, 0, 255) << 16) | (clamp(g | 0, 0, 255) << 8) | clamp(r | 0, 0, 255)) >>> 0);
  const now = () => performance.now() / 1000;
  // Fast sine table: the swarm needs a few trig calls per particle per frame.
  const SIN = new Float32Array(1024); for (let i = 0; i < 1024; i++) SIN[i] = Math.sin((i / 1024) * 6.283185307);
  const sn = (a) => SIN[((a * 162.97466) | 0) & 1023], cs = (a) => sn(a + 1.5707963);

  // ── Haptics: subtle, rate-limited, only where supported ───────────────────────────────────────
  let lastBuzz = 0;
  const PATTERNS = { tap: 8, burst: 18, switch: 14, done: 24 };
  function haptic(kind) {
    if (!CP.haptics || calm < 1 || !navigator.vibrate) return;
    const t = performance.now(); if (t - lastBuzz < 120) return; lastBuzz = t;
    try { navigator.vibrate(PATTERNS[kind] || 8); } catch (e) { /* unsupported */ }
  }

  // ── State ─────────────────────────────────────────────────────────────────────────────────────
  let W = 0, H = 0, S = 1, imgData = null, buf = null, step = 3, box = {};
  let N = 0, CAP = 0, A = null;                          // particle count, capacity, typed arrays
  let cur = null, prev = null;                           // { img, box, slide }
  let trans = null;                                      // active transition
  let slideIndex = 0, loadTok = 0, active = false, raf = 0, last = 0, settled = false;
  let theme = CP.theme, pixelStyle = CP.pixelStyle, autoOn = Boolean(CP.autoSlideshow), autoTimer = 0;
  let waveAt = -99, autoWaveLast = 0, burstAt = -99;
  const pointer = { x: -999, y: -999, on: false }, tilt = { x: 0, y: 0 }, rings = [];
  const stars = Array.from({ length: 120 }, () => ({ x: rnd(), y: rnd(), z: 0.25 + rnd() * 0.75 }));
  const motes = Array.from({ length: 28 }, () => ({ x: rnd(), y: rnd(), speed: 0.015 + rnd() * 0.025, phase: rnd() * 6.283, size: rnd() > 0.5 ? 2 : 3 }));
  const cache = new Map();
  const K = Math.max(2, Math.min(10, (CP.bee && CP.bee.swarms) | 0 || 6));
  const SW = { f1: new Float32Array(K), f2: new Float32Array(K), p1: new Float32Array(K), p2: new Float32Array(K), x: new Float32Array(K), y: new Float32Array(K) };
  let scr = null;                                        // scratch copy of the previous photo's pixels (for honeybee hand-over)

  // ── Photos ────────────────────────────────────────────────────────────────────────────────────
  function getImage(i) {                                 // decoded once, kept for instant slide changes
    const slide = CP.photos[i];
    let p = cache.get(slide.src);
    if (!p) {
      p = new Promise((res, rej) => {
        const im = new Image(); if (/^https?:\/\//i.test(slide.src)) im.crossOrigin = "anonymous";
        im.onload = () => res(im); im.onerror = () => rej(new Error("photo failed to load")); im.src = slide.src;
      });
      cache.set(slide.src, p);
    }
    return p;
  }

  // ── Layout ────────────────────────────────────────────────────────────────────────────────────
  function resize() {
    W = Math.max(1, innerWidth); H = Math.max(1, innerHeight); S = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * S); canvas.height = Math.round(H * S);
    ctx.setTransform(S, 0, 0, S, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    pxCanvas.width = canvas.width; pxCanvas.height = canvas.height;
    imgData = pxCtx.createImageData(pxCanvas.width, pxCanvas.height); buf = new Uint32Array(imgData.data.buffer);
    glow.width = Math.max(1, Math.ceil(W / 6)); glow.height = Math.max(1, Math.ceil(H / 6));
  }
  function applyTheme() { document.body.dataset.theme = theme === "paper" ? "paper" : "dark"; document.body.dataset.glow = CP.glowEnabled ? "on" : "off"; }
  function computeBox(im, slide) {
    const aspect = im.naturalWidth / im.naturalHeight, fit = slide.fitMode || CP.fitMode;
    if (fit === "cover") { const va = W / H, w = va > aspect ? W : H * aspect, h = va > aspect ? W / aspect : H; return { x: (W - w) / 2, y: (H - h) / 2, w, h, fit }; }
    const maxH = H * (W < 700 ? 0.94 : 0.96), maxW = W * (W < 700 ? 0.96 : 0.92), h = Math.min(maxH, maxW / aspect), w = h * aspect;
    return { x: (W - w) / 2, y: (H - h) / 2, w, h, fit };
  }
  const DETAIL = { ultra: [34000, 75000], high: [26000, 56000], normal: [18000, 40000] };
  const maxPixels = () => (DETAIL[CP.pixelDetail] || DETAIL.ultra)[W < 700 ? 0 : 1];

  function ensure(n) {                                   // (re)allocate the reusable buffers only when they must grow
    if (A && n <= CAP) return;
    CAP = Math.ceil(n * 1.04) + 64; A = {};
    for (const k of ["hx", "hy", "x", "y", "vx", "vy", "v", "sx", "sy", "th", "om", "rad", "cp", "sp", "dl", "gl", "cm"]) A[k] = new Float32Array(CAP);
    A.col = new Uint32Array(CAP); A.old = new Uint32Array(CAP); A.lum = new Uint8Array(CAP); A.kk = new Uint8Array(CAP);
  }

  // The orb's palette (deep sapphire -> ice blue -> silver-white), used for the particles' starting colours.
  function orbColor(depthCrest) {
    const c = clamp(depthCrest, 0, 1), s1 = ease((c - 0.2) / 0.58), s2 = ease((c - 0.72) / 0.33) * 0.88;
    let r = 23 + (92 - 23) * s1, g = 61 + (171 - 61) * s1, b = 158 + (255 - 158) * s1;
    r += (235 - r) * s2; g += (245 - g) * s2; b += (255 - b) * s2;
    return rgb(r, g, b, 255);
  }

  // ── Build the particle cloud for a photo ──────────────────────────────────────────────────────
  // kind: "direct" (already in place) | "orb" (flows out of the blue orb) | "bees" (honeybee swarm) | "fade" (reduced motion)
  function build(im, slide, kind, o = {}) {
    const prevN = N, wasBox = box, wasImg = cur;
    if (kind === "bees" && !prevN) { kind = "orb"; o = { tint: false }; }   // nothing to take apart yet: assemble instead
    if (kind === "bees" && prevN) {                      // keep where the old photo's pixels are right now
      scr = { x: Float32Array.from(A.x.subarray(0, prevN)), y: Float32Array.from(A.y.subarray(0, prevN)), c: Uint32Array.from(A.col.subarray(0, prevN)), n: prevN };
    }
    const nb = computeBox(im, slide), mp = maxPixels();
    step = Math.max(2.1, Math.sqrt((nb.w * nb.h) / mp));
    const cols = Math.max(16, Math.floor(nb.w / step)), rows = Math.max(16, Math.floor(nb.h / step));
    ensure(cols * rows);
    const off = document.createElement("canvas"); off.width = cols; off.height = rows;
    const oc = off.getContext("2d", { willReadFrequently: true }); oc.imageSmoothingEnabled = true; oc.imageSmoothingQuality = "high"; oc.drawImage(im, 0, 0, cols, rows);
    const d = oc.getImageData(0, 0, cols, rows).data;

    prev = (kind === "bees" || kind === "fade") && wasImg ? { img: wasImg.img, box: wasBox } : null;
    box = nb; N = cols * rows; cur = { img: im, box: nb, slide };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c, j = i * 4;
      A.hx[i] = nb.x + c * step; A.hy[i] = nb.y + r * step; A.v[i] = r / rows;
      A.lum[i] = ((d[j] * 0.3 + d[j + 1] * 0.59 + d[j + 2] * 0.11)) | 0; A.col[i] = rgb(d[j], d[j + 1], d[j + 2], 255);
      A.vx[i] = 0; A.vy[i] = 0;
    }

    rings.length = 0; settled = false; trans = null;
    const t0 = now();
    if (kind === "direct") {
      for (let i = 0; i < N; i++) { A.x[i] = A.hx[i]; A.y[i] = A.hy[i]; A.old[i] = A.col[i]; }
      return;
    }
    if (kind === "fade") {
      for (let i = 0; i < N; i++) { A.x[i] = A.hx[i]; A.y[i] = A.hy[i]; A.old[i] = A.col[i]; }
      trans = { kind, t0, end: 0.01, brk: 0, sw: 0, ga: 0 };
      return;
    }
    let cfg;
    if (kind === "bees") {
      const B = CP.bee || {};
      for (let i = 0; i < N; i++) {                      // each new pixel starts exactly on a pixel of the old photo
        const oi = Math.min(scr.n - 1, Math.floor((i * scr.n) / N));
        A.x[i] = A.sx[i] = scr.x[oi]; A.y[i] = A.sy[i] = scr.y[oi]; A.old[i] = scr.c[oi];
      }
      cfg = { brk: B.breakSeconds || 0.8, sw: B.swarmSeconds || 1.8, ga: B.gatherSeconds || 1.6, loop: B.loopSize || 70, spin: 1, jitter: 1, amp: 1 };
      scr = null;
    } else {                                             // "orb": start inside the orb's on-screen footprint
      const ob = o.orb || { cx: W / 2, cy: H / 2, r: Math.min(W, H) * 0.3, vr: 0 };
      for (let i = 0; i < N; i++) {
        const u = rnd() * 2 - 1, a = rnd() * 6.283, q = Math.sqrt(1 - u * u), sh = rnd() < 0.125 ? 0.72 + 0.28 * rnd() : 1;
        const x = ob.cx + Math.cos(a) * q * sh * ob.r, y = ob.cy + u * sh * ob.r, z = Math.sin(a) * q * sh;
        A.x[i] = A.sx[i] = x; A.y[i] = A.sy[i] = y;
        A.vx[i] = ((x - ob.cx) / ob.r) * ob.vr; A.vy[i] = ((y - ob.cy) / ob.r) * ob.vr;
        A.old[i] = o.tint === false ? A.col[i] : orbColor(0.25 + (1 - Math.abs(z)) * 0.3 + rnd() * 0.55);
      }
      cfg = { brk: 0.45, sw: 1.5, ga: 1.7, loop: Math.min(W, H) * 0.2, spin: 0.55, jitter: 0.5, amp: 1.25 };
    }
    plan(kind, cfg, t0);
  }

  // Give every particle its own beat in the three phases: break away -> swarm -> gather.
  function plan(kind, cfg, t0) {
    const cx = W / 2, cy = H / 2, ang = rnd() * 6.283, ca = Math.cos(ang), sa = Math.sin(ang), half = 0.5 * (W * Math.abs(ca) + H * Math.abs(sa)) || 1, maxR = Math.hypot(W, H) / 2;
    let gmax = 0;
    for (let i = 0; i < N; i++) {
      const u = clamp(((A.sx[i] - cx) * ca + (A.sy[i] - cy) * sa) / half * 0.5 + 0.5, 0, 1);      // erosion sweeps across the photo
      A.dl[i] = u * cfg.brk + rnd() * 0.12 * cfg.jitter;
      const dd = clamp(Math.hypot(A.hx[i] - cx, A.hy[i] - cy) / maxR, 0, 1);                       // the new photo forms centre-outward
      A.gl[i] = cfg.brk + cfg.sw + dd * cfg.ga * 0.6 + rnd() * cfg.ga * 0.4;
      A.cm[i] = kind === "bees" ? A.dl[i] + 0.4 + rnd() * 0.5 : A.gl[i] - 0.5 + rnd() * 0.3;      // when the colours change over
      if (A.gl[i] > gmax) gmax = A.gl[i];
      A.th[i] = rnd() * 6.283; A.om[i] = (1.6 + rnd() * 2.2) * (rnd() < 0.5 ? -1 : 1) * cfg.spin;
      A.rad[i] = cfg.loop * (0.35 + 0.65 * rnd()); const psi = rnd() * 6.283; A.cp[i] = Math.cos(psi); A.sp[i] = Math.sin(psi);
      A.kk[i] = (rnd() * K) | 0;
    }
    for (let k = 0; k < K; k++) { SW.f1[k] = 0.7 + rnd() * 0.8; SW.f2[k] = 0.6 + rnd() * 0.9; SW.p1[k] = rnd() * 6.283; SW.p2[k] = rnd() * 6.283; }
    trans = { kind, t0, end: gmax + 1.2, brk: cfg.brk, amp: cfg.amp };
  }

  // ── Drawing ───────────────────────────────────────────────────────────────────────────────────
  function dot(x, y, size, color) {
    const bw = pxCanvas.width, bh = pxCanvas.height, x0 = (x * S) | 0, y0 = (y * S) | 0;
    if (x0 < 0 || y0 < 0 || x0 + size >= bw || y0 + size >= bh) return;
    const round = pixelStyle === 1 && size > 2;
    for (let j = 0; j < size; j++) {
      const ro = (y0 + j) * bw + x0;
      for (let i = 0; i < size; i++) { if (round && (i === 0 || i === size - 1) && (j === 0 || j === size - 1)) continue; buf[ro + i] = color; }
    }
  }
  const photoScale = (t, b) => (CP.enableBreathing ? 1 + Math.sin(t * 1.1) * (b.fit === "cover" ? 0.018 : 0.008) * calm : 1) * (b.fit === "cover" ? 1.035 : 1);

  function drawPhoto(img, b, t, alpha, ox, oy, sweep) {
    if (!img || alpha <= 0.005) return;
    const sc = photoScale(t, b), dw = b.w * sc, dh = b.h * sc, dx = (W - dw) / 2 + ox, dy = (H - dh) / 2 + oy;
    ctx.save(); ctx.globalAlpha = clamp(alpha, 0, 1);
    if (b.fit === "contain" && theme === "dark") {       // soft ambient backdrop only behind a contained photo
      const r = Math.max(W / img.naturalWidth, H / img.naturalHeight) * 1.08, bw = img.naturalWidth * r, bh = img.naturalHeight * r;
      ctx.save(); ctx.filter = "blur(32px) brightness(0.28) saturate(1.15)"; ctx.drawImage(img, (W - bw) / 2 + ox * 0.2, (H - bh) / 2, bw, bh); ctx.restore();
    }
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high"; ctx.drawImage(img, dx, dy, dw, dh);
    if (sweep && CP.enableScanSweep) {                   // delicate silver-white scan sweep
      const sy = ((t % 7) / 1.8) * dh + dy, g = ctx.createLinearGradient(0, sy - 48, 0, sy + 48);
      g.addColorStop(0, "rgba(220,235,255,0)"); g.addColorStop(0.5, "rgba(225,238,255,0.08)"); g.addColorStop(1, "rgba(220,235,255,0)");
      ctx.fillStyle = g; ctx.fillRect(dx, sy - 48, dw, 96);
    }
    ctx.restore();
  }

  function frame(time) {
    raf = requestAnimationFrame(frame);
    if (time - last < 15) return; last = time;
    if (!active || !cur) { if (active) { ctx.fillStyle = theme === "dark" ? "#06060a" : "#f3f1ec"; ctx.fillRect(0, 0, W, H); } return; }
    const t = now(), dark = theme === "dark";
    ctx.fillStyle = dark ? "#06060a" : "#f3f1ec"; ctx.fillRect(0, 0, W, H);
    if (CP.autoWaveSeconds > 0 && t - autoWaveLast > CP.autoWaveSeconds) { autoWaveLast = t; waveAt = t; }

    const lookX = pointer.on && CP.enableParallax ? clamp((pointer.x - W / 2) / (W / 2), -1, 1) : Math.sin(t * 0.45) * 0.35;
    const lookY = pointer.on && CP.enableParallax ? clamp((pointer.y - H / 2) / (H / 2), -1, 1) : Math.sin(t * 0.33) * 0.2;
    tilt.x += (lookX - tilt.x) * 0.05; tilt.y += (lookY - tilt.y) * 0.05;
    const ox = CP.enableParallax ? -tilt.x * (box.fit === "cover" ? 12 : 6) * calm : 0, oy = CP.enableParallax ? -tilt.y * (box.fit === "cover" ? 8 : 4) * calm : 0;

    // Transition clock: how sharp is the photo, and how much of the old photo is still showing?
    let T = 0, hdIn = 1, prevA = 0;
    if (trans) {
      T = t - trans.t0; hdIn = clamp((T - trans.end) / 0.8, 0, 1);
      if (trans.kind === "bees") prevA = 1 - clamp(T / 0.35, 0, 1); else if (trans.kind === "fade") prevA = 1 - hdIn;
      if (hdIn >= 1) { trans = null; prev = null; onArrived(); }
    }
    const burstHide = t - burstAt < 0.7 ? (t - burstAt) / 0.7 : 1, sharpAlpha = hdIn * burstHide;

    buf.fill(0);
    if (CP.enableStars) for (let k = 0; k < stars.length; k++) {
      const s = stars[k], tw = 70 + 110 * s.z * (0.5 + 0.5 * Math.sin(t * 2 + s.x * 40)), g = dark ? tw | 0 : 210 - (tw | 0);
      dot(((s.x + t * 0.005 * s.z * calm) % 1) * W, (((s.y - t * 0.01 * s.z * calm) % 1) + 1) % 1 * H, s.z > 0.7 ? 3 : 2, rgb(g * 0.9, g, g + 24, 190));
    }
    if (prev && prevA > 0.005) drawPhoto(prev.img, prev.box, t, prevA, ox, oy, false);
    drawPhoto(cur.img, box, t, sharpAlpha, ox, oy, true);

    const inTrans = !!trans, swarm = inTrans && trans.kind !== "fade", moving = t - burstAt < 2.1 || t - waveAt < 1.8 || rings.length > 0 || pointer.on;
    if (inTrans || moving || !settled) stepParticles(t, T, swarm, inTrans, ox, oy, clamp(1 - sharpAlpha * 0.98, 0, 1));
    pxCtx.putImageData(imgData, 0, 0); ctx.drawImage(pxCanvas, 0, 0, W, H);

    if (CP.enableSparkles) {                             // small blue-white sparkles
      ctx.save();
      for (let m = 0; m < motes.length; m++) {
        const mt = motes[m], y = (((mt.y - t * mt.speed * calm) % 1) + 1) % 1 * H, x = ((mt.x + Math.sin(t * 0.6 + mt.phase) * 0.025 + 1) % 1) * W, tw = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.5 + mt.phase));
        ctx.fillStyle = dark ? `rgba(200, 225, 255, ${tw.toFixed(3)})` : `rgba(40, 70, 120, ${(tw * 0.45).toFixed(3)})`; ctx.fillRect(x, y, mt.size, mt.size);
      }
      ctx.restore();
    }
    if (dark && CP.glowEnabled) { gctx.clearRect(0, 0, glow.width, glow.height); gctx.drawImage(canvas, 0, 0, glow.width, glow.height); }
  }

  // ── The particle step: spring physics + swarm + interaction ───────────────────────────────────
  function stepParticles(t, T, swarm, inTrans, ox, oy, pixelAlpha) {
    const radius = Math.max(60, Math.min(W, H) * 0.13), baseSize = Math.max(2, Math.ceil(step * S * 0.98)), sc = photoScale(t, box), cx = W / 2, cy = H / 2;
    const { hx, hy, x, y, vx, vy, v, lum, col, old, dl, gl, cm, th, om, rad, cp, sp, kk, sx, sy } = A;
    while (rings.length && t - rings[0].t > 1.5) rings.shift();
    let anyMoving = inTrans;

    let amp = 0;
    if (swarm) {                                         // swarm centres wander on slow Lissajous paths
      amp = (0.5 + 0.5 * ease(T / (trans.brk + 0.8))) * trans.amp;
      for (let k = 0; k < K; k++) { SW.x[k] = cx + W * 0.34 * amp * Math.sin(0.55 * T * SW.f1[k] + SW.p1[k]); SW.y[k] = cy + H * 0.3 * amp * Math.sin(0.43 * T * SW.f2[k] + SW.p2[k]); }
    }
    const interactive = CP.enableInteraction && pointer.on;

    for (let i = 0; i < N; i++) {
      let tx = cx + (hx[i] - cx) * sc + ox, ty = cy + (hy[i] - cy) * sc + oy, ks = 0.085, damp = 0.8, lift = 0, displaced = false, color = col[i];
      if (swarm) {
        if (T < dl[i]) { tx = sx[i]; ty = sy[i]; ks = 0.12; }
        else if (T < gl[i]) {                            // honeybee: a figure-eight loop around a moving swarm centre
          const a = th[i] + om[i] * T, lx = cs(a) * rad[i], ly = sn(2 * a) * rad[i] * 0.55, k = kk[i];
          tx = SW.x[k] + lx * cp[i] - ly * sp[i] + sn(T * 23 + a * 3) * 2; ty = SW.y[k] + lx * sp[i] + ly * cp[i] + sn(T * 19 + a * 2 + 1.3) * 2;
          ks = 0.055; damp = 0.87;
        }
        const c0 = cm[i];
        if (T < c0) color = old[i];
        else if (T < c0 + 0.7) {                         // colours slide from the old photo (or orb) to the new one
          const f = (T - c0) / 0.7, o = old[i];
          color = rgb((o & 255) + ((color & 255) - (o & 255)) * f, ((o >> 8) & 255) + (((color >> 8) & 255) - ((o >> 8) & 255)) * f, ((o >> 16) & 255) + (((color >> 16) & 255) - ((o >> 16) & 255)) * f, 255);
        }
      }

      const wd = v[i] - (t - waveAt) * 0.85;             // wave ripple
      if (Math.abs(wd) < 0.12) { const k = 1 - Math.abs(wd) / 0.12; tx += Math.sin(v[i] * 38) * 24 * k; ty -= 12 * k; lift = k * 95; displaced = true; }
      if (interactive) {                                 // drag to swirl
        const dx = x[i] - pointer.x, dy = y[i] - pointer.y, d2 = dx * dx + dy * dy;
        if (d2 < radius * radius) { const dist = Math.sqrt(d2) || 1, k = (1 - dist / radius) * 4.5; vx[i] += (dx / dist) * k - (dy / dist) * k * 0.55; vy[i] += (dy / dist) * k + (dx / dist) * k * 0.55; displaced = true; }
      }
      for (let r = 0; r < rings.length; r++) {           // tap shockwave
        const ring = rings[r], dx = x[i] - ring.x, dy = y[i] - ring.y, dist = Math.hypot(dx, dy) || 1, band = 1 - Math.abs(dist - (t - ring.t) * 620) / 42;
        if (band > 0) { vx[i] += (dx / dist) * band * 3.4; vy[i] += (dy / dist) * band * 3.4; lift = Math.max(lift, band * 120); displaced = true; }
      }

      vx[i] = (vx[i] + (tx - x[i]) * ks) * damp; vy[i] = (vy[i] + (ty - y[i]) * ks) * damp; x[i] += vx[i]; y[i] += vy[i];
      const speed = Math.abs(vx[i]) + Math.abs(vy[i]);
      if (speed > 0.35 || displaced) anyMoving = true;

      if (!(pixelAlpha > 0.03 || speed > 0.6 || lift > 10)) continue;   // settled: only disturbed pixels are drawn on top of the sharp photo
      const alpha = speed > 0.6 || lift > 10 ? clamp(speed * 60 + lift * 2, 110, 255) : (pixelAlpha * 255) | 0;
      let c = color;
      if (lift) c = rgb((c & 255) + lift, ((c >> 8) & 255) + lift, ((c >> 16) & 255) + lift, alpha); else c = (c & 0x00ffffff) | (alpha << 24);
      dot(x[i], y[i], pixelStyle === 2 ? Math.max(1, Math.round(baseSize * (0.4 + (lum[i] / 255) * 0.8))) : baseSize, c);
    }
    if (!anyMoving && !inTrans) settled = true;
  }

  function onArrived() {                                 // the photograph is complete, sharp and stable
    settled = false; haptic("done"); scheduleNext();
  }

  // ── Slideshow ─────────────────────────────────────────────────────────────────────────────────
  function clearTimer() { if (autoTimer) { clearTimeout(autoTimer); autoTimer = 0; } }
  function scheduleNext() {
    clearTimer();
    if (autoOn && active && CP.photos.length > 1) autoTimer = setTimeout(() => { autoTimer = 0; if (autoOn) nextSlide(); }, Math.max(1800, CP.slideIntervalSeconds * 1000));
  }
  function setAutoSlideshow(on) { autoOn = Boolean(on); CP.autoSlideshow = autoOn; clearTimer(); if (autoOn && !trans) scheduleNext(); return autoOn; }
  const toggleAutoSlideshow = () => setAutoSlideshow(!autoOn);

  async function goTo(index, kind, o) {
    const list = CP.photos; if (!list.length) return;
    const wrapped = ((index % list.length) + list.length) % list.length, tok = ++loadTok;
    let im;
    try { im = await getImage(wrapped); } catch (e) { if (list.length > 1) setTimeout(() => { if (tok === loadTok) goTo(wrapped + 1, kind, o); }, 600); return; }
    if (tok !== loadTok) return;
    clearTimer(); slideIndex = wrapped;
    const k = calm < 1 && kind === "bees" ? "fade" : kind;
    build(im, list[wrapped], k, o);
    if (kind === "bees") haptic("switch");
    if (k === "direct") scheduleNext();
  }
  function nextSlide() {
    const n = CP.photos.length; if (n < 2) return;
    if (!CP.loopSlideshow && slideIndex >= n - 1) { setAutoSlideshow(false); return; }
    goTo(slideIndex + 1, "bees");
  }
  const prevSlide = () => { if (CP.photos.length > 1) goTo(slideIndex - 1, "bees"); };

  function burst() {
    burstAt = now(); settled = false; haptic("burst");
    for (let i = 0; i < N; i++) { const a = rnd() * 6.283, s = 6 + rnd() * 24; A.vx[i] += Math.cos(a) * s * calm; A.vy[i] += Math.sin(a) * s * calm; }
  }
  const wave = () => { waveAt = now(); settled = false; };
  const setTheme = (n) => { theme = n === "paper" ? "paper" : "dark"; CP.theme = theme; applyTheme(); };
  const setStyle = (n) => { pixelStyle = ((n % 3) + 3) % 3; CP.pixelStyle = pixelStyle; settled = false; };
  function toggleFit() {
    if (!cur) return; cur.slide.fitMode = (cur.slide.fitMode || CP.fitMode) === "cover" ? "contain" : "cover"; rebuild();
  }
  function rebuild() { if (cur) { build(cur.img, cur.slide, "direct"); scheduleNext(); } }
  function addPhotoLink(url, options = {}) {
    if (!url || typeof url !== "string") return false;
    CP.photos.push({ src: url.trim(), fitMode: options.fitMode || "cover" });
    if (autoOn && !autoTimer && !trans && CP.photos.length > 1) scheduleNext();
    return CP.photos.length;
  }

  // ── Input (all listeners are removed by destroy()) ────────────────────────────────────────────
  const L = [];
  const on = (target, type, fn, opt) => { target.addEventListener(type, fn, opt); L.push(() => target.removeEventListener(type, fn, opt)); };
  let down = null, lastTap = { t: 0, x: 0, y: 0 };
  const onMove = (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.on = true; settled = false; };
  const onLeave = () => { pointer.on = false; };
  on(canvas, "pointermove", onMove);
  on(canvas, "pointerdown", (e) => {
    if (!CP.enableInteraction || !active) return;
    onMove(e); rings.push({ x: e.clientX, y: e.clientY, t: now() }); settled = false; haptic("tap");
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (e.pointerType !== "mouse") {                     // double-tap = burst (touch has no reliable dblclick)
      const n = performance.now();
      if (n - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) { burst(); lastTap.t = 0; } else lastTap = { t: n, x: e.clientX, y: e.clientY };
    }
  });
  on(canvas, "pointerup", (e) => {
    if (e.pointerType !== "mouse") onLeave();
    if (down && e.pointerType !== "mouse") {             // swipe = previous / next photo
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (performance.now() - down.t < 600 && Math.abs(dx) > 70 && Math.abs(dy) < 60) { if (dx < 0) nextSlide(); else prevSlide(); }
    }
    down = null;
  });
  on(canvas, "pointercancel", onLeave); on(canvas, "pointerleave", onLeave);
  on(canvas, "dblclick", () => { if (CP.enableInteraction) burst(); });
  on(window, "keydown", (e) => {
    if (!active || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "arrowright") nextSlide(); else if (k === "arrowleft") prevSlide();
    else if (k === " ") { e.preventDefault(); toggleAutoSlideshow(); } else if (k === "b") burst(); else if (k === "w") wave();
    else if (k === "t") setTheme(theme === "dark" ? "paper" : "dark"); else if (k === "m") setStyle(pixelStyle + 1); else if (k === "v") toggleFit();
    else if (k === "f") { if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); }
    else if (k === "r" && window.replayIntro) window.replayIntro();
  });
  let rt = 0, ow = innerWidth, oh = innerHeight;
  on(window, "resize", () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      if (innerWidth === ow && Math.abs(innerHeight - oh) < 120) return;   // ignore a phone's address-bar jumps
      ow = innerWidth; oh = innerHeight; resize(); rebuild();
    }, 180);
  });

  // ── Lifecycle ─────────────────────────────────────────────────────────────────────────────────
  // begin({ kind: "orb"|"direct", orb: {cx, cy, r, vr}, tint }) is called by the intro; without an intro it is called at load.
  function begin(o = {}) {
    applyTheme(); resize(); active = true;
    if (!raf) raf = requestAnimationFrame(frame);
    goTo(0, o.kind || "orb", o);
  }
  function suspend() { active = false; clearTimer(); loadTok++; trans = null; prev = null; cur = null; N = 0; if (ctx) { ctx.fillStyle = "#06060a"; ctx.fillRect(0, 0, W, H); } }
  function destroy() { cancelAnimationFrame(raf); raf = 0; active = false; clearTimer(); L.splice(0).forEach((off) => off()); }

  // Preload and decode the photos while the intro plays, so the hand-over never waits.
  (CP.photos || []).forEach((_, i) => getImage(i).catch(() => {}));
  applyTheme(); resize();

  window.LIVING_PIXELS = {
    config: CP, begin, suspend, destroy, nextSlide, prevSlide, goToSlide: (i) => goTo(i, "bees"), setAutoSlideshow, toggleAutoSlideshow,
    addPhotoLink, setTheme, setStyle, burst, wave, toggleFit, haptic,
  };
  window.setAutoSlideshow = setAutoSlideshow; window.toggleAutoSlideshow = toggleAutoSlideshow;
})();
