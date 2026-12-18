/* cinematic-camera.js: the shared timeline and the 3D camera shot list.
   Camera tracks use time-based Hermite curves, so speed never jumps between shots. */
(() => {
  "use strict";
  const C = (window.Cine = window.Cine || {});
  C.mobile = Math.min(innerWidth, innerHeight) < 700 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  // One clock for picture and sound (seconds).
  C.timeline = { nameStart: 35.9, step: 1.0, letter: 0.85, revealEnd: 40.75, disperse: 41.0, handoff: 43.2, total: 45 };

  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const mix3 = (a, b, k) => add(mul(a, 1 - k), mul(b, k));
  const norm = (a) => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

  // Earth sits at the origin (radius 1). The Moon is off to one side, so the camera
  // starts directly behind it and Earth is hidden until the orbit swings round.
  const E = [0, 0, 0], M = [-8, 1, 10];
  const U = norm(add(E, mul(M, -1)));                 // Moon -> Earth
  const BACK = mul(U, -1), SIDE = norm([-U[2], 0, U[0]]);
  C.world = { E, M };
  const orbit = (a, R, y) => add(add(M, mul(add(mul(BACK, Math.cos(a)), mul(SIDE, Math.sin(a))), R)), [0, y, 0]);

  const key = (t, p, l, f = 40) => ({ t, v: [p[0], p[1], p[2], l[0], l[1], l[2], f] });
  const keys = [
    key(0, orbit(0.05, 7.2, 0.5), M, 40),             // 1 Moon forms
    key(3, orbit(0.1, 4.6, 0.3), M, 40),
    key(6, orbit(0.35, 3.0, 0.2), M, 38),             // 2 orbit: Earth peeks out
    key(8.4, orbit(1.2, 3.1, 0.3), mix3(M, E, 0.12), 38),
    key(10.2, orbit(2.1, 3.4, 0.4), mix3(M, E, 0.6), 40),
    key(12, orbit(2.9, 3.6, 0.4), E, 40),             // Moon is now behind the camera
    key(15, [-2.2, 0.8, 4.4], [0, 0.05, 0], 40),      // 3 approach and turn to India
    key(17.2, [0, 0.45, 2.7], [0, 0.1, 0.4], 42),
    key(19.4, [0, -0.05, 1.6], [0, 0.1, 1.0], 44),
    key(21.6, [0, -0.12, 1.1], [0, 0.1, 0.99], 48),   // low over the subcontinent
  ];

  // Tangents from neighbouring keys; zero at both ends for a soft start and stop.
  const slope = keys.map((k, i) => (i === 0 || i === keys.length - 1)
    ? k.v.map(() => 0)
    : k.v.map((_, d) => (keys[i + 1].v[d] - keys[i - 1].v[d]) / (keys[i + 1].t - keys[i - 1].t)));

  function sample(t) {
    const n = keys.length;
    if (t <= keys[0].t) return keys[0].v.slice();
    if (t >= keys[n - 1].t) return keys[n - 1].v.slice();
    let i = 0; while (t > keys[i + 1].t) i++;
    const a = keys[i], b = keys[i + 1], h = b.t - a.t, s = (t - a.t) / h, s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    return a.v.map((_, d) => h00 * a.v[d] + h10 * h * slope[i][d] + h01 * b.v[d] + h11 * h * slope[i + 1][d]);
  }
  C.camera = { at: (t) => { const v = sample(t); return { p: v.slice(0, 3), l: v.slice(3, 6), fov: v[6] }; } };
})();
