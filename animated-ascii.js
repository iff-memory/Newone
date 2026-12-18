/* Living Pixel Portrait: the photo becomes thousands of spring-loaded pixels. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const canvas = $("portrait"), ctx = canvas.getContext("2d");
  const toast = $("toast"), welcome = $("welcome"), picker = $("picker");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.15 : 1;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = Math.random;
  const rgb = (r, g, b) => (0xff000000 | (clamp(b, 0, 255) << 16) | (clamp(g, 0, 255) << 8) | clamp(r, 0, 255)) >>> 0;

  let settings = window.PORTRAIT_SETTINGS || {};
  let theme = "dark", style = 0, image = null, fill = true, energy = 0, holdUntil = 0, P = [], grid = [], eyes = [];
  let W = 0, H = 0, S = 1, img, buf, step = 4, box = {};
  let start = 0, last = 0, calib = null, waveAt = -9, shown = "";
  const pointer = { x: -999, y: -999, on: false }, tilt = { x: 0, y: 0 };
  const rings = [];
  const stars = Array.from({ length: 160 }, () => ({ x: rnd(), y: rnd(), z: 0.2 + rnd() * 0.8 }));
  const now = () => (performance.now() - start) / 1000;

  function resize() {
    W = innerWidth; H = innerHeight;
    S = Math.min(devicePixelRatio || 1, 3);
    canvas.width = Math.round(W * S); canvas.height = Math.round(H * S);
    img = ctx.createImageData(canvas.width, canvas.height);
    buf = new Uint32Array(img.data.buffer);
  }

  // Wake the particles; they melt back into the sharp photo afterwards.
  const stir = (sec = 1.2) => { holdUntil = Math.max(holdUntil, now() + sec); };

  function build(instant) {
    resize();
    if (!image) return;
    const aspect = image.width / image.height;
    // Fill covers the whole screen (crops the edges); Fit shows the whole photo.
    const scale = (fill ? Math.max : Math.min)(W / image.width, H / image.height);
    const w = image.width * scale, h = image.height * scale;
    const fx = settings.face?.x ?? 0.5;
    box = { x: clamp(W / 2 - fx * w, Math.min(0, W - w), Math.max(0, W - w)), y: (H - h) / 2, w, h };
    const max = W < 700 ? 40000 : 90000;   // pixel budget keeps phones smooth
    step = Math.max(2.6, Math.sqrt((w * h) / max));
    const cols = Math.floor(w / step), rows = Math.floor(h / step);

    const off = document.createElement("canvas");
    off.width = cols; off.height = rows;
    const o = off.getContext("2d", { willReadFrequently: true });
    o.drawImage(image, 0, 0, cols, rows);
    const d = o.getImageData(0, 0, cols, rows).data;

    // Remove transparent / near-white pixels connected to the border.
    const gone = new Uint8Array(cols * rows), stack = [];
    for (let c = 0; c < cols; c++) stack.push(c, c + (rows - 1) * cols);
    for (let r = 0; r < rows; r++) stack.push(r * cols, r * cols + cols - 1);
    while (stack.length) {
      const i = stack.pop(), j = i * 4;
      if (i < 0 || i >= gone.length || gone[i]) continue;
      const lo = Math.min(d[j], d[j + 1], d[j + 2]), hi = Math.max(d[j], d[j + 1], d[j + 2]);
      if (d[j + 3] > 200 && !(lo > 195 && hi - lo < 30)) continue;
      gone[i] = 1;
      if (i % cols) stack.push(i - 1);
      if (i % cols < cols - 1) stack.push(i + 1);
      stack.push(i - cols, i + cols);
    }

    const f = settings.face || { x: 0.5, y: 0.42, w: 0.18, h: 0.28 };
    const body = settings.body || [];
    const inPoly = (x, y, p) => p.reduce((inside, [ax, ay], i) => {
      const [bx, by] = p[(i + p.length - 1) % p.length];
      return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
    }, false);
    P = []; grid = new Array(cols * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c, j = i * 4;
      if (gone[i]) continue;
      const u = c / cols, v = r / rows, R = d[j], G = d[j + 1], B = d[j + 2];
      const lum = (R * 0.3 + G * 0.59 + B * 0.11) / 255;
      const fd = Math.hypot((u - f.x) / f.w, (v - f.y) / f.h);
      const edge = 1;
      const hx = box.x + c * step, hy = box.y + r * step;
      const a = rnd() * 6.283, far = Math.max(W, H) * (0.4 + rnd() * 0.5);
      const p = {
        hx, hy, x: instant ? hx : W / 2 + Math.cos(a) * far, y: instant ? hy : H / 2 + Math.sin(a) * far, vx: 0, vy: 0, v, lum, edge,
        hair: fd > 1 && lum < 0.35 && v < 0.85 && !body.some((q) => inPoly(u, v, q)) ? clamp(fd - 1, 0, 1) : 0,
        depth: clamp(1 - fd / 2.5, 0, 1), phase: Math.floor(c / 3) * 1.7,
        delay: instant || calm < 1 ? 0 : clamp(fd / 3, 0, 1) * 1.6 + rnd() * 0.5,
        dark: rgb(R * edge, G * edge, B * edge),
        paper: rgb(R * 0.92, G * 0.92, B * 0.92),
      };
      P.push(p); grid[i] = p;
    }

    eyes = [];
    for (const e of settings.eyes || []) {
      const cx = e.x * cols, cy = e.y * rows, rx = (e.w * cols) / 2, ry = (e.h * rows) / 2;
      const lid = grid[Math.round(cy - ry - 2) * cols + Math.round(cx)];
      for (let r = Math.floor(cy - ry); r <= cy + ry; r++) for (let c = Math.floor(cx - rx); c <= cx + rx; c++) {
        const p = grid[r * cols + c], u = (c - cx) / rx, v = (r - cy) / ry;
        if (p && u * u + v * v <= 1) { p.eye = { u, v, c, r, lid: lid || p }; eyes.push(p); }
      }
    }
    grid.cols = cols;
    start = performance.now(); rings.length = 0; waveAt = -9;
    energy = instant ? 0 : 1; holdUntil = instant || calm < 1 ? 0 : 2.6;
  }

  function burst() {
    stir(0.8);
    for (const p of P) { const a = rnd() * 6.283, s = 6 + rnd() * 28; p.vx += Math.cos(a) * s * calm; p.vy += Math.sin(a) * s * calm; }
  }

  function dot(x, y, size, color) {
    const bw = canvas.width;
    const x0 = (x * S) | 0, y0 = (y * S) | 0;
    if (x0 < 0 || y0 < 0 || x0 + size >= bw || y0 + size >= canvas.height) return;
    const round = style === 2 && size > 3;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      if (round && (i === 0 || i === size - 1) && (j === 0 || j === size - 1)) continue;
      buf[(y0 + j) * bw + x0 + i] = color;
    }
  }

  function frame(time) {
    requestAnimationFrame(frame);
    if (time - last < 15) return;   // same speed on 60 Hz and 120 Hz screens
    last = time;
    if (window.INTRO_ACTIVE) return;
    const t = now(), dark = theme === "dark";
    // Style 0 is the sharp photo; particles show only while something is moving.
    const hd = style === 0 && image;
    energy = t < holdUntil ? Math.min(1, energy + 0.2) : Math.max(0, energy - 0.025);
    if (hd && energy === 0) {
      ctx.fillStyle = dark ? "#06060a" : "#f3f1ec";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return photo(1);
    }
    buf.fill(dark ? rgb(6, 6, 10) : rgb(243, 241, 236));

    // Drifting pixel stars
    for (const s of stars) {
      const tw = 60 + 90 * s.z * (0.5 + 0.5 * Math.sin(t * 2 + s.x * 40));
      const g = dark ? tw | 0 : 230 - (tw | 0);
      dot(((s.x + t * 0.006 * s.z * calm) % 1) * W, ((s.y - t * 0.012 * s.z * calm) % 1 + 1) % 1 * H, s.z > 0.7 ? 3 : 2, rgb(g, g, g + 20));
    }

    const still = calib ? 0 : calm;
    const wind = settings.wind || { x: 1, y: -0.2 };
    const breath = Math.sin(t * 1.3) * still;
    const lookX = pointer.on ? clamp((pointer.x - W / 2) / (W / 2), -1, 1) : Math.sin(t * 0.5) * 0.6;
    const lookY = pointer.on ? clamp((pointer.y - H / 2) / (H / 2), -1, 1) : Math.sin(t * 0.37) * 0.3;
    tilt.x += (lookX - tilt.x) * 0.05; tilt.y += (lookY - tilt.y) * 0.05;
    const bt = t % 4.3, blink = bt < 0.24 ? Math.sin((bt / 0.24) * Math.PI) : 0;
    const scan = ((t % 7) / 1.6) * box.h + box.y;   // light sweep every 7 s
    const radius = Math.max(60, Math.min(W, H) * 0.12);
    const size = Math.max(2, Math.ceil(step * S * (style === 0 ? 1 : 0.9)));
    while (rings.length && t - rings[0].t > 1.6) rings.shift();

    // Loose embers peel off the hair in the wind.
    for (let n = 0; n < 40 && P.length && still === 1; n++) {
      const p = P[(rnd() * P.length) | 0];
      if (p.hair > 0.2 && n < 8) { p.vx += wind.x * (3 + rnd() * 5); p.vy += wind.y * 8 - rnd() * 2; }
    }

    for (const p of P) {
      if (t < p.delay) continue;
      let tx = p.hx, ty = p.hy, color = dark ? p.dark : p.paper, lift = 0;
      const low = clamp((p.v - 0.5) * 2, 0, 1);
      ty -= breath * 4 * low;
      tx += (p.hx - W / 2) * 0.008 * breath * low;
      if (p.hair) {
        const gust = (0.5 + 0.5 * Math.sin(t * 1.4 - p.v * 9 + p.phase * 0.12)) ** 2;
        const k = p.hair * still;
        tx += (wind.x * gust * 11 + Math.sin(t * 4 + p.phase + p.v * 30) * 2) * k;
        ty += wind.y * gust * 11 * k;
      }
      tx += tilt.x * (p.depth - 0.4) * 12 * still;   // 3D parallax
      ty += tilt.y * (p.depth - 0.4) * 8 * still;

      // Wave button: a ripple runs from top to bottom.
      const wd = p.v - (t - waveAt) * 0.8;
      if (Math.abs(wd) < 0.12) { const k = 1 - Math.abs(wd) / 0.12; tx += Math.sin(p.v * 40) * 26 * k; ty -= 14 * k; lift = k * 90; }

      if (p.eye) {
        const e = p.eye, src = grid[(e.r - Math.round(tilt.y * 1.2)) * grid.cols + e.c - Math.round(tilt.x * 2)];
        if (src && src.eye && Math.abs(e.u) < 0.8) color = dark ? src.dark : src.paper;
        if (e.v < -1.2 + 2.4 * blink) color = dark ? e.lid.dark : e.lid.paper;
      }

      if (pointer.on && !calib) {
        const dx = p.x - pointer.x, dy = p.y - pointer.y, d2 = dx * dx + dy * dy;
        if (d2 < radius * radius) {
          const dist = Math.sqrt(d2) || 1, k = (1 - dist / radius) * 5;
          p.vx += (dx / dist) * k - (dy / dist) * k * 0.6;   // push and swirl
          p.vy += (dy / dist) * k + (dx / dist) * k * 0.6;
        }
      }
      for (const r of rings) {
        const dx = p.x - r.x, dy = p.y - r.y, dist = Math.hypot(dx, dy) || 1;
        const band = 1 - Math.abs(dist - (t - r.t) * 600) / 40;
        if (band > 0) { p.vx += (dx / dist) * band * 3; p.vy += (dy / dist) * band * 3; lift = band * 120; }
      }

      p.vx = (p.vx + (tx - p.x) * 0.07) * 0.82;
      p.vy = (p.vy + (ty - p.y) * 0.07) * 0.82;
      p.x += p.vx; p.y += p.vy;

      const sd = Math.abs(p.hy - scan);
      if (sd < 24) lift = Math.max(lift, (1 - sd / 24) * 55);
      if (!hd && rnd() < 0.0006) lift = 130;   // sparkle
      if (lift) color = rgb((color & 255) + lift, ((color >> 8) & 255) + lift, ((color >> 16) & 255) + lift);

      // Halftone style: brighter areas get bigger pixels.
      const sz = style === 3 ? Math.max(1, Math.round(size * (0.35 + (dark ? p.lum : 1 - p.lum) * 0.9))) : size;
      dot(p.x, p.y, sz, color);
    }
    ctx.putImageData(img, 0, 0);
    if (hd && energy < 1) photo(1 - energy);
  }

  function photo(alpha) {
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, box.x * S, box.y * S, box.w * S, box.h * S);
    ctx.globalAlpha = 1;
  }

  const say = (html, ms) => {
    toast.innerHTML = html; toast.hidden = !html; shown = html;
    if (ms) setTimeout(() => { if (shown === html) toast.hidden = true; }, ms);
  };

  function load(src, fresh) {
    const im = new Image();
    im.onload = () => { image = im; if (fresh) settings = fresh; welcome.hidden = true; build(); say("Drag to swirl, tap for a shockwave.", 5000); };
    im.src = src;
  }
  function loadFile(file) {
    if (!file || !file.type.startsWith("image/")) return;
    const rd = new FileReader();
    rd.onload = () => load(rd.result, { wind: settings.wind, face: { x: 0.5, y: 0.42, w: 0.18, h: 0.28 } });
    rd.readAsDataURL(file);
  }

  const ask = ["the eye on the left", "the eye on the right", "the bottom of the chin"];
  function calibTap(x, y) {
    calib.push([(x - box.x) / box.w, (y - box.y) / box.h]);
    if (calib.length < 3) return say("Now tap " + ask[calib.length]);
    const [[lx, ly], [rx, ry], [, chin]] = calib;
    const gap = Math.abs(rx - lx), ey = (ly + ry) / 2, n = (v) => +v.toFixed(3);
    const eye = (x, y) => ({ x: n(x), y: n(y), w: n(gap * 0.45), h: n(gap * 0.19 * image.width / image.height) });
    const set = { eyes: [eye(lx, ly), eye(rx, ry)], face: { x: n((lx + rx) / 2), y: n(ey + (chin - ey) * 0.25), w: n(gap), h: n((chin - ey) * 0.83) } };
    settings = { ...settings, ...set };
    calib = null; build(true);
    say(`Eyes set. To keep them, paste into my-portrait.js:<pre>eyes: ${JSON.stringify(set.eyes)},\nface: ${JSON.stringify(set.face)},</pre>Tap to close.`);
  }

  // Name-to-face: particles begin on the letters of the intro.
  window.portraitStart = (from) => {
    if (!image) return;
    build(true);
    if (from && from.length) {
      for (const p of P) { const q = from[(rnd() * from.length) | 0]; p.x = q.x; p.y = q.y; p.delay = rnd() * 0.5; }
      for (const p of P) p.delay = 0;
      energy = 1; holdUntil = 2.2;
    }
  };

  const acts = {
    replay: () => window.replayIntro?.(),
    burst,
    wave: () => { waveAt = now(); stir(2); },
    fit: () => { fill = !fill; build(true); say(fill ? "Fill screen" : "Whole photo", 1500); },
    full: () => {
      const el = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen();
      else if (el.requestFullscreen) el.requestFullscreen().catch(() => say("Full screen was blocked.", 2000));
      else say("This browser has no full screen. Try Add to Home screen.", 3000);
    },
    style: () => { style = (style + 1) % 4; stir(1); say(["HD photo", "Square pixels", "Round dots", "Halftone"][style], 1500); },
    theme: () => { theme = theme === "dark" ? "paper" : "dark"; document.body.dataset.theme = theme; },
    eyes: () => { if (image) { if (!style) style = 1; calib = []; say("Tap " + ask[0]); } },
    photo: () => picker.click(),
    save: () => { const a = document.createElement("a"); a.download = "pixel-portrait.png"; a.href = canvas.toDataURL(); a.click(); },
  };
  $("bar").addEventListener("click", (e) => acts[e.target.dataset.act]?.());

  const move = (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.on = true; };
  const leave = () => { pointer.on = false; };
  canvas.addEventListener("pointermove", (e) => { move(e); if (e.buttons) stir(0.6); });
  canvas.addEventListener("pointerdown", (e) => {
    if (calib) return calibTap(e.clientX, e.clientY);
    toast.hidden = true; move(e); stir();
    rings.push({ x: e.clientX, y: e.clientY, t: now() });
  });
  canvas.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") leave(); });
  canvas.addEventListener("pointercancel", leave);
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("dblclick", burst);
  addEventListener("keydown", (e) => {
    const k = { b: "burst", w: "wave", m: "style", t: "theme", c: "eyes", s: "save", f: "full" }[e.key.toLowerCase()];
    if (k) acts[k]();
    if (e.key === "Escape") { calib = null; say(""); }
  });
  addEventListener("dragover", (e) => e.preventDefault());
  addEventListener("drop", (e) => { e.preventDefault(); loadFile(e.dataTransfer.files[0]); });
  picker.addEventListener("change", () => loadFile(picker.files[0]));
  let timer;
  addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {   // ignore the small jumps of a phone's address bar
      if (innerWidth === W && innerHeight === H) return;
      build(true);
    }, 200);
  });

  resize();
  if (window.PORTRAIT_SRC) load(window.PORTRAIT_SRC); else welcome.hidden = false;
  requestAnimationFrame(frame);
})();
