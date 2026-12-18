/* cinematic-intro.js: the director. One requestAnimationFrame loop drives the 3D film (Moon, Earth, orb, name),
   the audio, and the hand-over to the photo engine (living-photo.js).
   Public API: playIntro(), replayIntro(), skipIntro(), finishIntro(). Settings: config.js. */
(() => {
  "use strict";
  const C = window.Cine, TL = C.timeline, CP = window.CONTROL_PANEL, LP = window.LIVING_PIXELS;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NAME = CP.introName || "Sanvi", FONT = CP.introNameFont || '"Great Vibes",cursive';
  const gateEl = document.getElementById("gate");

  // No intro: reduced motion, or switched off in config.js. The photo engine starts straight away.
  if (reduced || CP.enableIntro === false) {
    if (gateEl) gateEl.remove();
    window.playIntro = window.replayIntro = () => { LP.suspend(); LP.begin({ kind: reduced ? "direct" : "orb", tint: false, orb: { cx: innerWidth / 2, cy: innerHeight / 2, r: Math.max(innerWidth, innerHeight) * 0.5, vr: 0 } }); };
    window.skipIntro = window.finishIntro = () => {};
    window.playIntro();
    return;
  }

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const mk = (tag, id) => { const e = document.createElement(tag); if (id) e.id = id; return e; };

  // ---- DOM (the gate already exists in index.html; skip and mute are added here) ------------
  const root = gateEl, startBtn = mk("button", "gate-start"), skipBtn = mk("button", "gate-skip"), muteBtn = mk("button", "gate-mute");
  startBtn.type = skipBtn.type = muteBtn.type = "button";
  startBtn.innerHTML = '<i class="ring"></i><span>Begin</span>'; startBtn.disabled = true; startBtn.setAttribute("aria-label", "Begin");
  skipBtn.textContent = "Skip"; muteBtn.setAttribute("aria-label", "Mute or unmute");
  muteBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path class="on" d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/><path class="off" d="M16 9l6 6M22 9l-6 6"/></svg>';
  root.append(startBtn, skipBtn, muteBtn);

  const S = { mode: "idle", raf: 0, t0: 0, off: 0, gl: null, world: null, canvas: null, began: false, endT: 0, W: 0, H: 0, font: null, fadeT: 0 };
  const listeners = [];
  const on = (target, type, fn, opt) => { target.addEventListener(type, fn, opt); listeners.push(() => target.removeEventListener(type, fn, opt)); };

  // ---- the name as thousands of target points ------------------------------------------------
  function nameBlob() {
    const W = S.W, H = S.H, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const x = cv.getContext("2d", { willReadFrequently: true });
    let px = Math.min(W * 0.3, 220); x.font = `${px}px ${FONT}`;
    const w = x.measureText(NAME).width; if (w > W * 0.84) { px *= (W * 0.84) / w; x.font = `${px}px ${FONT}`; }
    x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#fff"; x.strokeStyle = "#fff"; x.lineJoin = "round";
    x.lineWidth = Math.max(1.5, px * 0.03);               // thicken hairline strokes so the particles can hold them
    x.strokeText(NAME, W / 2, H * 0.5); x.fillText(NAME, W / 2, H * 0.5);
    const d = x.getImageData(0, 0, W, H).data, pts = [];
    const want = C.mobile ? 12000 : 24000;
    let stride = 1; for (let y = 0; y < H; y += 2) for (let xx = 0; xx < W; xx += 2) if (d[(y * W + xx) * 4 + 3] > 110) stride++;
    stride = stride * 4 > want ? 2 : 1;                   // very large names are sampled more coarsely
    for (let y = 0; y < H; y += stride) for (let xx = 0; xx < W; xx += stride) if (d[(y * W + xx) * 4 + 3] > 110) pts.push(xx, y);
    return Float32Array.from(pts);
  }

  // ---- sizing --------------------------------------------------------------------------------
  const dprCap = () => Math.min(devicePixelRatio || 1, C.mobile ? 1.5 : 2);
  function size() {
    S.W = innerWidth; S.H = innerHeight;
    if (S.gl) { S.gl.setPixelRatio(dprCap()); S.gl.setSize(S.W, S.H, false); }
    if (S.world) { S.world.resize(S.W / S.H); const p = nameBlob(); if (p.length) S.world.setName(p, S.W, S.H); }
  }

  // ---- the orb's footprint on screen, so the photo's particles can start exactly where it is ----
  function footprint(t) {
    const fov = C.fovFor(C.world.FOV, S.W / S.H) * Math.PI / 180, ppw = (S.H / 2) / (C.world.CAM_Z * Math.tan(fov / 2));
    const r = (tt) => S.world.orbScale(tt) * ppw * 1.04;
    return { cx: S.W / 2, cy: S.H / 2, r: r(t), vr: (r(t + 0.05) - r(t)) / 3 };   // px per 60 Hz frame
  }

  // ---- lifecycle -----------------------------------------------------------------------------
  function dropWorld() {                                  // free every GPU resource
    if (S.world) { try { S.world.dispose(); } catch (e) { /* ignore */ } S.world = null; }
    if (S.gl) { try { S.gl.dispose(); S.gl.forceContextLoss && S.gl.forceContextLoss(); } catch (e) { /* ignore */ } S.gl = null; }
    if (S.canvas) { S.canvas.remove(); S.canvas = null; }
  }
  function release() {                                    // remove everything the intro added
    cancelAnimationFrame(S.raf); S.raf = 0; dropWorld(); listeners.splice(0).forEach((off) => off());
  }
  function end() {
    root.hidden = true; root.classList.remove("playing", "fading", "gate"); root.style.cssText = ""; S.mode = "idle";
  }
  function handOver(o) {                                  // the photograph's own particles take over
    if (S.began) return; S.began = true;
    LP.begin(o);
    root.classList.add("fading"); root.style.pointerEvents = "none";
    if (S.canvas) { S.canvas.style.transition = `opacity ${TL.glFade}s ease`; S.canvas.style.opacity = "0"; }
  }
  function finish(fast) {
    if (S.mode !== "play" && S.mode !== "starting") return;
    cancelAnimationFrame(S.raf); S.raf = 0; S.mode = "fading";
    if (!S.began) handOver({ kind: "orb", tint: false, orb: { cx: S.W / 2, cy: S.H / 2, r: Math.max(S.W, S.H) * 0.55, vr: 0 } });
    C.audio.stop(fast ? 0.7 : 3.2);
    listeners.splice(0).forEach((off) => off());
    S.fadeT = setTimeout(() => { dropWorld(); end(); }, (fast ? 0.7 : TL.glFade) * 1000 + 100);
  }

  function tick() {
    S.raf = requestAnimationFrame(tick);
    const t = (performance.now() - S.t0) / 1000 + S.off;
    if (S.world) {
      S.world.update(t); S.gl.render(S.world.scene, S.world.camera);
      if (!S.began && t >= TL.begin2D) handOver({ kind: "orb", orb: footprint(t) });
      if (t >= TL.end) finish(false);
    }
  }

  async function playIntro() {
    if (S.mode === "starting") return;
    if (S.mode === "play") { release(); C.audio.stop(0.3); }
    if (S.mode === "fading") { clearTimeout(S.fadeT); release(); end(); }
    const replay = startBtn.hidden;
    S.mode = "starting"; S.began = false;
    C.audio.init();                                       // inside the tap: satisfies autoplay rules
    if (!CP.introAudio) C.audio.setMuted(true);
    LP.suspend();
    root.hidden = false; root.classList.remove("fading"); root.classList.add("playing"); startBtn.hidden = true; root.style.pointerEvents = "";
    if (replay) { root.style.opacity = "0"; root.offsetWidth; root.style.transition = "opacity .5s ease"; root.style.opacity = "1"; }
    await S.font;
    if (S.mode !== "starting") return;

    S.W = innerWidth; S.H = innerHeight; S.off = 0;
    try {
      if (!window.THREE) throw new Error("three.js unavailable");
      S.canvas = mk("canvas", "fbo-orb"); root.insertBefore(S.canvas, root.firstChild);
      S.gl = new THREE.WebGLRenderer({ canvas: S.canvas, antialias: !C.mobile, powerPreference: "high-performance" });
      S.canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); if (S.mode === "play") { dropWorld(); handOver({ kind: "orb", tint: false, orb: { cx: S.W / 2, cy: S.H / 2, r: Math.max(S.W, S.H) * 0.55, vr: 0 } }); } });
      S.world = C.buildWorld(THREE, S.gl, { count: C.mobile ? CP.orbParticleCountMobile : CP.orbParticleCount });
    } catch (e) {                                         // no WebGL: skip the 3D film, run the 2D orb -> photo flow
      console.warn("[intro] 3D unavailable, using the 2D fallback:", e && e.message); dropWorld();
      S.off = TL.expand0 - 0.5;
    }
    size();
    await C.audio.prepare();
    if (S.mode !== "starting") return;
    on(window, "resize", size);
    on(window, "keydown", (e) => { if (e.key === "Escape") finishIntro(); });
    if (S.world) {                                        // the orb answers the pointer; a tap sends a shockwave
      const ndc = (e) => [(e.clientX / S.W) * 2 - 1, -((e.clientY / S.H) * 2 - 1)];
      on(root, "pointermove", (e) => { const [x, y] = ndc(e); S.world.pointer(x, y, true); });
      on(root, "pointerdown", (e) => { const [x, y] = ndc(e); S.world.pointer(x, y, true); S.world.ring(x, y, (performance.now() - S.t0) / 1000 + S.off); LP.haptic("tap"); });
      on(root, "pointerup", (e) => { if (e.pointerType !== "mouse") S.world.pointer(0, 0, false); });
      on(root, "pointerleave", () => S.world.pointer(0, 0, false));
    }
    C.audio.start(S.off); S.t0 = performance.now(); S.mode = "play";
    if (S.world) S.raf = requestAnimationFrame(tick);
    else { handOver({ kind: "orb", orb: { cx: S.W / 2, cy: S.H / 2, r: Math.min(S.W, S.H) * 0.3, vr: 0 } }); S.fadeT = setTimeout(() => { C.audio.stop(3.2); end(); }, 3000); S.mode = "fading"; }
  }
  const finishIntro = () => finish(true);
  window.playIntro = playIntro; window.replayIntro = playIntro; window.skipIntro = finishIntro; window.finishIntro = finishIntro;

  startBtn.onclick = () => playIntro();
  skipBtn.onclick = () => finishIntro();
  muteBtn.onclick = () => { C.audio.setMuted(!C.audio.muted); muteBtn.classList.toggle("muted", C.audio.muted); };

  // ---- boot: the gate (ring fills while textures load) ---------------------------------------
  S.font = Promise.race([document.fonts ? document.fonts.load("100px " + FONT).catch(() => {}) : 0, new Promise((r) => setTimeout(r, 2500))]);
  C.preload((f) => startBtn.style.setProperty("--p", f.toFixed(3))).then(() => { startBtn.disabled = false; startBtn.classList.add("ready"); startBtn.style.setProperty("--p", 1); });
})();
