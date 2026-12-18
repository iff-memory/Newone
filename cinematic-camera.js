/* cinematic-camera.js: the one timeline shared by picture and sound, plus the 3D camera shot list.
   Camera tracks are time-based Hermite curves, so speed never jumps between shots. */
(() => {
  "use strict";
  const C = (window.Cine = window.Cine || {});
  C.mobile = Math.min(innerWidth, innerHeight) < 700 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  // Seconds. Edit here and both the visuals and the music follow.
  C.timeline = {
    moonSettled: 4.6,    // 1  dust has become the Moon
    earthRevealed: 7.5,  // 2  orbit swings round: Earth appears from behind the Moon
    earthHero: 15,       // 3  Earth fills the frame, turned to India
    dissolve0: 15, dissolve1: 18,   // 4  Earth turns into the particle orb
    orbHold: 23,         // 5  orb is the hero (reference behaviour)
    name0: 23, name1: 26.5,         // 6  orb -> name
    nameHold: 29.5,                 //    name holds
    regather1: 31.2,                // 7  name -> orb again
    expand0: 31.2,                  //    orb expands ...
    begin2D: 32.0,                  //    ... the photo's own particles take over ...
    glFade: 1.4,                    //    ... while the 3D canvas fades (seconds)
    end: 34.4,                      //    3D is disposed, intro is over
  };

  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const mix3 = (a, b, k) => add(mul(a, 1 - k), mul(b, k));
  const norm = (a) => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

  // Earth sits at the origin (radius 1). The Moon is off to one side and the camera starts directly behind
  // it, so Earth is hidden until the orbit swings round (an eclipse-style reveal).
  const E = [0, 0, 0], M = [-8, 1, 10];
  const U = norm(add(E, mul(M, -1)));
  const BACK = mul(U, -1), SIDE = norm([-U[2], 0, U[0]]);
  C.world = { E, M, CAM_Z: 4.1, FOV: 42 };   // 4.1 and 42 are the reference orb's own camera
  const orbit = (a, R, y) => add(add(M, mul(add(mul(BACK, Math.cos(a)), mul(SIDE, Math.sin(a))), R)), [0, y, 0]);

  const key = (t, p, l, f = 40) => ({ t, v: [p[0], p[1], p[2], l[0], l[1], l[2], f] });
  const keys = [
    key(0, orbit(0.05, 7.2, 0.5), M, 40),
    key(3, orbit(0.1, 4.6, 0.3), M, 40),
    key(5.2, orbit(0.35, 3.0, 0.2), M, 38),
    key(7.4, orbit(1.2, 3.1, 0.3), mix3(M, E, 0.12), 38),
    key(9.4, orbit(2.1, 3.4, 0.4), mix3(M, E, 0.6), 40),
    key(11, orbit(2.9, 3.6, 0.4), E, 40),
    key(13.2, [-0.9, 0.35, 5.2], [0, 0, 0], 41),
    key(15, [0, 0, 3.0], [0, 0, 0], 42),        // Earth hero shot
    key(18, [0, 0, 4.1], [0, 0, 0], 42),        // pulls back to the orb's framing as Earth becomes particles; then holds
  ];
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

  // Tall phone screens get a wider vertical field of view so the globe and orb are never clipped.
  C.fovFor = (fov, aspect) => Math.min(100, fov * (aspect < 1 ? Math.min(1.9, Math.pow(1 / aspect, 0.7)) : 1));
})();
