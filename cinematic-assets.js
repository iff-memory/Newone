/* cinematic-assets.js: asset loading and the one 3D scene: Moon dust -> Moon -> Earth -> blue particle orb -> name.
   The orb is the reference's FBO/curl-noise orb (living_pixel_animation.html), extended with extra stages.
   Remote textures: planet maps from the three.js repository (jsDelivr). */
(() => {
  "use strict";
  const C = (window.Cine = window.Cine || {});
  const clamp = (v) => Math.max(0, Math.min(1, v)), ease = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };

  // ---- loading ------------------------------------------------------------------------------
  const PLANETS = "https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/textures/planets/";
  const SRC = { moon: "moon_1024.jpg", earth: "earth_atmos_2048.jpg", normal: "earth_normal_2048.jpg", spec: "earth_specular_2048.jpg", clouds: "earth_clouds_1024.png" };
  C.images = {};
  let pre = null;
  C.preload = (onProgress) => pre || (pre = new Promise((resolve) => {
    const keys = Object.keys(SRC); let n = 0;
    const done = () => { n++; if (onProgress) onProgress(n / keys.length); if (n === keys.length) resolve(); };
    keys.forEach((k) => {
      const im = new Image(); im.crossOrigin = "anonymous";     // WebGL needs CORS-clean images
      im.onload = () => { C.images[k] = im; done(); };
      im.onerror = () => { C.images[k] = null; done(); };
      im.src = PLANETS + SRC[k];
    });
    setTimeout(resolve, 12000);                                  // never trap the visitor on the loading ring
  }));

  // ---- shaders ------------------------------------------------------------------------------
  // Same flow field and palette as the reference orb (deep sapphire -> ice blue -> silver-white).
  const CURL = `
    vec3 curlFlow(vec3 p, float t) {
      float s1 = sin(p.y * 2.6 + t * 0.95) * cos(p.z * 2.3 - t * 0.68);
      float s2 = sin(p.z * 2.8 + t * 0.82) * cos(p.x * 2.5 + t * 0.74);
      float s3 = sin(p.x * 2.4 - t * 0.88) * cos(p.y * 2.7 + t * 0.62);
      vec3 q = p * 2.1 + vec3(s1, s2, s3) * 0.85;
      float c1 = sin(q.y * 1.9 + t * 1.15) - cos(q.z * 1.8 - t * 0.92);
      float c2 = sin(q.z * 2.0 + t * 1.02) - cos(q.x * 1.9 + t * 0.86);
      float c3 = sin(q.x * 1.8 - t * 1.10) - cos(q.y * 2.0 + t * 0.95);
      return vec3(c1, c2, c3) * 0.55;
    }`;
  const ORB_VERT = `
    attribute vec3 aSeed;
    attribute vec3 aName;
    attribute vec3 aEarth;
    uniform float uTime, uMorph, uScale, uPixelRatio, uName, uSizeMul, uAspect, uPointerK;
    uniform mat3 uRot;
    uniform vec2 uPointer;
    uniform vec3 uRing;
    varying float vCrest;
    varying float vDepth;
    varying float vSeed;
    varying vec3 vEarth;
    ${CURL}
    void main() {
      vec3 p = position;
      vec3 n = normalize(p);
      vec3 disp = curlFlow(p, uTime);
      float ridge = sin(p.x * 3.2 + p.y * 2.1 + uTime * 0.7) * 0.5 + 0.5;
      vec3 orb = p + disp * uMorph * (0.55 + 0.45 * ridge);
      orb += n * (sin(uTime * 1.1 + p.y * 3.8 + p.x * 2.5) * 0.14 * uMorph);
      orb *= uScale;
      orb = uRot * orb;

      // Orb -> name: every particle leaves on its own beat and swirls along the flow field on the way.
      float k = clamp(uName * 1.6 - aSeed.y * 0.6, 0.0, 1.0);
      k = k * k * (3.0 - 2.0 * k);
      vec3 pos = mix(orb, aName, k) + disp * 0.5 * sin(3.14159265 * k);
      pos += vec3(sin(uTime * 1.7 + aSeed.x * 40.0), cos(uTime * 1.3 + aSeed.y * 40.0), 0.0) * 0.0035 * k;

      vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
      gl_Position = projectionMatrix * mvPos;

      // Pointer: particles part and swirl around the finger / cursor; a tap sends a shockwave ring.
      vec2 ndc = gl_Position.xy / gl_Position.w;
      vec2 d = ndc - uPointer; d.x *= uAspect;
      float dist = length(d);
      float infl = uPointerK * smoothstep(0.38, 0.0, dist);
      vec2 dir = d / max(dist, 0.0001);
      vec2 push = (dir + vec2(-dir.y, dir.x) * 0.6) * infl * 0.10;
      vec2 r = ndc - uRing.xy; r.x *= uAspect;
      float rd = length(r);
      float band = max(0.0, 1.0 - abs(rd - uRing.z * 1.3) / 0.12) * step(0.0, uRing.z) * (1.0 - clamp(uRing.z / 1.1, 0.0, 1.0));
      push += (r / max(rd, 0.0001)) * band * 0.07;
      gl_Position.xy += vec2(push.x / uAspect, push.y) * gl_Position.w;

      float dispMag = length(disp);
      vCrest = clamp(dispMag * 0.72 + ridge * 0.35 + (1.0 - abs(n.z)) * 0.35 + infl * 0.5 + band * 0.4, 0.0, 1.0);
      vDepth = clamp((-mvPos.z - 2.0) / 3.8, 0.0, 1.0);
      vSeed = aSeed.x;
      vEarth = aEarth;

      float baseSize = (1.6 + aSeed.y * 2.5 + vCrest * 2.0) * uPixelRatio * uSizeMul;
      gl_PointSize = clamp(baseSize * (3.6 / max(1.0, -mvPos.z)), 1.0, 8.5);
    }`;
  const ORB_FRAG = `
    uniform float uAlpha, uEarthMix;
    varying float vCrest;
    varying float vDepth;
    varying float vSeed;
    varying vec3 vEarth;
    void main() {
      vec2 uv = gl_PointCoord - vec2(0.5);
      float d = length(uv);
      if (d > 0.5) discard;
      float core = smoothstep(0.5, 0.05, d);
      float spark = pow(core, 2.2);
      vec3 deepBlue  = vec3(0.09, 0.24, 0.62);
      vec3 iceBlue   = vec3(0.36, 0.67, 1.00);
      vec3 silverHot = vec3(0.92, 0.96, 1.00);
      vec3 col = mix(deepBlue, iceBlue, smoothstep(0.2, 0.78, vCrest));
      col = mix(col, silverHot, smoothstep(0.72, 1.05, vCrest) * 0.88);
      col = mix(col, vEarth, uEarthMix);      // while the Earth dissolves, particles still carry its colours
      float alpha = (0.28 + spark * 0.72) * mix(1.0, 0.38, vDepth) * (0.65 + 0.35 * vSeed) * uAlpha;
      gl_FragColor = vec4(col * (0.9 + spark * 0.65), alpha);
    }`;

  // ---- the 3D world -------------------------------------------------------------------------
  C.buildWorld = (T, gl, opt) => {
    const I = C.images, { M, CAM_Z, FOV } = C.world, TL = C.timeline, mobile = C.mobile, own = [];
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(FOV, 1, 0.05, 500);
    gl.outputEncoding = T.sRGBEncoding; gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; gl.setClearColor(0x000000, 1);
    const tex = (im, color) => {
      if (!im) return null;
      const t = new T.Texture(im); t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy()); if (color) t.encoding = T.sRGBEncoding; t.needsUpdate = true; own.push(t); return t;
    };
    const sprite = (() => {
      const c = document.createElement("canvas"); c.width = c.height = 32; const x = c.getContext("2d"), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.4, "rgba(255,255,255,.5)"); gr.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
      const t = new T.CanvasTexture(c); own.push(t); return t;
    })();

    const sun = new T.DirectionalLight(0xfff2e0, 2.0); sun.position.set(4, 2.5, 7);
    scene.add(sun, new T.AmbientLight(0x1a2438, 0.6));

    // Stars (a cool, slightly blue-white field)
    const starMat = new T.PointsMaterial({ size: mobile ? 1.7 : 2.1, sizeAttenuation: false, map: sprite, vertexColors: true, transparent: true, depthWrite: false });
    {
      const n = mobile ? 2500 : 4500, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const y = Math.random() * 2 - 1, a = Math.random() * 6.283, q = Math.sqrt(1 - y * y) * 220, b = 0.35 + Math.random() * 0.65, w = Math.random();
        pos.set([q * Math.cos(a), y * 220, q * Math.sin(a)], i * 3); col.set([b * (0.78 + 0.1 * w), b * 0.88, b], i * 3);
      }
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("color", new T.BufferAttribute(col, 3));
      scene.add(new T.Points(g, starMat));
    }

    // Moon (relief from the texture itself) and the dust that spirals in to form it
    const mt = tex(I.moon, true), seg = mobile ? 64 : 96;
    const moonMat = new T.MeshStandardMaterial({ map: mt, bumpMap: mt, bumpScale: 0.6, color: mt ? 0xffffff : 0x8a8a8a, roughness: 1, metalness: 0, transparent: true, opacity: 0 });
    const moon = new T.Mesh(new T.SphereGeometry(0.8, seg, seg), moonMat); moon.position.set(M[0], M[1], M[2]); scene.add(moon);

    const N0 = mobile ? 4500 : 9000, home = new Float32Array(N0 * 3), seed = new Float32Array(N0 * 4);
    for (let i = 0; i < N0; i++) {
      const y = Math.random() * 2 - 1, a = Math.random() * 6.283, q = Math.sqrt(1 - y * y) * 0.8;
      home.set([q * Math.cos(a), y * 0.8, q * Math.sin(a)], i * 3); seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    }
    const dg = new T.BufferGeometry(); dg.setAttribute("position", new T.BufferAttribute(home, 3)); dg.setAttribute("aSeed", new T.BufferAttribute(seed, 4));
    const dm = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { uForm: { value: 0 }, uTime: { value: 0 }, uOp: { value: 1 }, uPx: { value: 1 } },
      vertexShader: `attribute vec4 aSeed; uniform float uForm,uTime,uPx,uOp; varying float vA; varying vec3 vC;
        void main(){
          float f=clamp((uForm-aSeed.x*0.45)/0.55,0.,1.); f=f*f*(3.-2.*f);
          vec3 dir=normalize(position+(aSeed.yzw-.5)*1.2);
          vec3 p=mix(dir*(3.+aSeed.y*6.),position,f);
          float ang=(1.-f)*(2.5+aSeed.z*4.); float s=sin(ang),c=cos(ang);
          p.xz=vec2(c*p.x-s*p.z,s*p.x+c*p.z);
          p*=1.+0.004*sin(uTime*3.+aSeed.x*40.)*f;
          vec4 mv=modelViewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*mv;
          gl_PointSize=clamp(uPx*(10.+aSeed.w*8.)/max(-mv.z,.5),1.5*uPx,6.*uPx);
          vA=uOp*(.35+.65*f)*(.5+.5*aSeed.w);
          vC=mix(vec3(.09,.24,.62),vec3(.72,.86,1.),aSeed.x);
        }`,
      fragmentShader: `varying float vA; varying vec3 vC;
        void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(vC*1.3,smoothstep(.5,0.,d)*vA); }`,
    });
    const dust = new T.Points(dg, dm); dust.position.set(M[0], M[1], M[2]); dust.frustumCulled = false; scene.add(dust);

    // Earth: colour, relief, glinting oceans, a cloud shell and a soft atmosphere.
    const eseg = mobile ? 64 : 128, et = tex(I.earth, true), nt = tex(I.normal), st = tex(I.spec), ct = tex(I.clouds, true);
    const earthMat = new T.MeshPhongMaterial({ map: et, color: et ? 0xffffff : 0x2a5a9a, specularMap: st, specular: new T.Color(0x333a44), shininess: 16, normalMap: nt, normalScale: new T.Vector2(0.85, 0.85), transparent: true });
    const earth = new T.Mesh(new T.SphereGeometry(1, eseg, eseg), earthMat); scene.add(earth);
    const clouds = new T.Mesh(new T.SphereGeometry(1.012, eseg, eseg), new T.MeshPhongMaterial({ map: ct, transparent: true, opacity: 0.85, depthWrite: false }));
    clouds.renderOrder = 2; scene.add(clouds);

    // The atmosphere fades to ZERO exactly at the edge of its shell, so it can never show a hard blue outline.
    const atm = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.BackSide, blending: T.AdditiveBlending,
      uniforms: { uA: { value: 0.7 }, uSun: { value: new T.Vector3(4, 2.5, 7).normalize() } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vW;
        void main(){ vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vV=normalize(-mv.xyz); vW=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform float uA; uniform vec3 uSun; varying vec3 vN; varying vec3 vV; varying vec3 vW;
        void main(){
          float d=-dot(normalize(vN),normalize(vV));
          float rim=smoothstep(0.0,0.46,d);
          float lit=0.18+0.82*smoothstep(-0.3,0.6,dot(normalize(vW),uSun));
          float i=pow(rim,2.4)*lit;
          gl_FragColor=vec4(vec3(0.30,0.58,1.0)*i*uA,1.0);
        }`,
    });
    const air = new T.Mesh(new T.SphereGeometry(1.13, 64, 64), atm); air.renderOrder = 3; scene.add(air);
    earth.visible = clouds.visible = air.visible = false;

    // The orb: Fibonacci sphere, 88% on a shimmering shell and 12% inner mist (as in the reference).
    const count = Math.max(3000, Math.min(28000, (opt && opt.count) || 16000));
    const pos = new Float32Array(count * 3), seeds = new Float32Array(count * 3), earthCol = new Float32Array(count * 3), nameT = new Float32Array(count * 3);
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = 1 - (i / (count - 1)) * 2, r = Math.sqrt(Math.max(0, 1 - y * y)), th = golden * i;
      const sr = i % 8 === 0 ? 0.72 + Math.random() * 0.28 : 0.985 + Math.random() * 0.03;
      pos.set([Math.cos(th) * r * sr, y * sr, Math.sin(th) * r * sr], i * 3); seeds.set([Math.random(), Math.random(), Math.random()], i * 3);
    }
    {                                                          // bake each particle's colour from the Earth map
      let data = null; const W = 512, H = 256;
      if (I.earth) { try { const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d"); x.drawImage(I.earth, 0, 0, W, H); data = x.getImageData(0, 0, W, H).data; } catch (e) { data = null; } }
      for (let i = 0; i < count; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], l = Math.hypot(x, y, z) || 1;
        if (!data) { earthCol.set([0.18, 0.42, 0.85], i * 3); continue; }
        const lon = Math.atan2(-z / l, x / l), lat = Math.asin(Math.max(-1, Math.min(1, y / l)));
        const px = Math.min(W - 1, Math.floor(((lon + Math.PI) / (2 * Math.PI)) * W)), py = Math.min(H - 1, Math.max(0, Math.floor((0.5 - lat / Math.PI) * H))), k = (py * W + px) * 4;
        earthCol.set([data[k] / 255, data[k + 1] / 255, data[k + 2] / 255], i * 3);
      }
    }
    const og = new T.BufferGeometry();
    og.setAttribute("position", new T.BufferAttribute(pos, 3)); og.setAttribute("aSeed", new T.BufferAttribute(seeds, 3));
    og.setAttribute("aEarth", new T.BufferAttribute(earthCol, 3)); og.setAttribute("aName", new T.BufferAttribute(nameT, 3));
    const U = {
      uTime: { value: 0 }, uMorph: { value: 0 }, uScale: { value: 1 }, uAlpha: { value: 0 }, uPixelRatio: { value: 1 }, uName: { value: 0 }, uEarthMix: { value: 1 },
      uSizeMul: { value: 1 }, uAspect: { value: 1 }, uRot: { value: new T.Matrix3() }, uPointer: { value: new T.Vector2(9, 9) }, uPointerK: { value: 0 }, uRing: { value: new T.Vector3(0, 0, -1) },
    };
    const orbMat = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: U, vertexShader: ORB_VERT, fragmentShader: ORB_FRAG });
    const orb = new T.Points(og, orbMat); orb.frustumCulled = false; orb.renderOrder = 4; scene.add(orb);

    // Particle order for the name: sorted by x so each slice of the orb flows to the matching slice of the letters.
    const byX = Array.from({ length: count }, (_, i) => i).sort((a, b) => pos[a * 3] - pos[b * 3]);

    // ---- per-frame state (no allocation inside update) ----
    const rot = { x: 0, y: 0 }, ptr = { x: 0, y: 0, k: 0, tk: 0 }, eul = new T.Euler(), m4 = new T.Matrix4();
    let lastT = 0, ringT = -9, lastFov = 0;
    const earthRot = (t) => {                                   // Earth turns to face India (22 N, 79 E) by the hero shot
      const k = ease((t - 10) / 5), ry = (0.35 + 0.04 * t) * (1 - k) + 3.333 * k;
      return { x: 0.384 * k, y: t > TL.earthHero ? ry + (t - TL.earthHero) * 0.03 : ry };
    };
    const orbScale = (t) => {
      const orbT = Math.max(0, t - TL.dissolve0);
      const breathe = 1 + (0.96 + Math.sin(orbT * 0.85) * 0.08 - 1) * ease((t - TL.dissolve0 - 1) / 2);
      return breathe + 1.9 * ease((t - TL.expand0) / 2.6);
    };

    return {
      scene, camera: cam, orbScale,
      resize(aspect) { cam.aspect = aspect; U.uAspect.value = aspect; lastFov = 0; },
      pointer(x, y, on) { ptr.x = x; ptr.y = y; ptr.tk = on ? 1 : 0; U.uPointer.value.set(x, y); },
      ring(x, y, t) { U.uRing.value.x = x; U.uRing.value.y = y; ringT = t; },
      // pts: Float32Array [x0,y0,x1,y1...] in CSS pixels. Converted to world units on the z = 0 plane.
      setName(pts, W, H) {
        const fov = C.fovFor(FOV, W / H) * Math.PI / 180, wpp = (2 * CAM_Z * Math.tan(fov / 2)) / H, m = pts.length / 2;
        const order = Array.from({ length: m }, (_, i) => i).sort((a, b) => pts[a * 2] - pts[b * 2]);
        for (let r = 0; r < count; r++) {
          const pi = byX[r], q = order[Math.min(m - 1, Math.floor((r * m) / count))];
          nameT[pi * 3] = (pts[q * 2] - W / 2) * wpp + (Math.random() - 0.5) * wpp;
          nameT[pi * 3 + 1] = -(pts[q * 2 + 1] - H / 2) * wpp + (Math.random() - 0.5) * wpp;
          nameT[pi * 3 + 2] = (Math.random() - 0.5) * 0.04;
        }
        og.attributes.aName.needsUpdate = true;
      },
      update(t) {
        const dt = Math.min(0.1, Math.max(0, t - lastT)); lastT = t;

        // 1 Moon dust and Moon
        const mo = ease((t - 3.4) / 2.0);
        moonMat.opacity = mo; moonMat.transparent = mo < 1; moon.visible = mo > 0 && t < 12.5; moon.rotation.y = 0.5 + t * 0.03;
        dust.visible = t < 6.2; dm.uniforms.uForm.value = ease(t / 4.6); dm.uniforms.uTime.value = t; dm.uniforms.uOp.value = 1 - ease((t - 4.3) / 1.5); dm.uniforms.uPx.value = gl.getPixelRatio();

        // 2-3 Earth
        const er = earthRot(t);
        earth.visible = t > 5.4 && t < TL.dissolve1 + 0.3; clouds.visible = earth.visible && !!ct; air.visible = earth.visible;
        earth.rotation.set(er.x, er.y, 0); clouds.rotation.set(er.x, er.y + t * 0.006, 0);
        earthMat.opacity = 1 - ease((t - TL.dissolve0 - 0.4) / 2.0); earthMat.transparent = earthMat.opacity < 1;
        if (ct) clouds.material.opacity = 0.85 * (1 - ease((t - TL.dissolve0) / 1.6));
        atm.uniforms.uA.value = 0.7 * (1 - ease((t - TL.dissolve0 + 0.4) / 1.6));
        starMat.opacity = 1 - 0.8 * ease((t - TL.dissolve0 - 1) / 3);

        // 4-7 Orb: it is born on Earth's surface (same radius, Earth's colours), then follows the reference exactly.
        const orbT = Math.max(0, t - TL.dissolve0);
        U.uTime.value = t; U.uPixelRatio.value = gl.getPixelRatio();
        U.uAlpha.value = ease((t - TL.dissolve0 + 0.3) / 1.2);
        U.uEarthMix.value = 1 - ease((t - TL.dissolve0) / 2.2);
        const pulse = 0.22 + 0.56 * (0.5 - 0.5 * Math.cos(orbT * 0.92));
        U.uMorph.value = pulse * ease((t - TL.dissolve0 - 0.5) / 3) + 0.55 * ease((t - TL.expand0) / 2.6);
        U.uScale.value = orbScale(t);
        const form = ease((t - TL.name0) / (TL.name1 - TL.name0)), back = ease((t - TL.nameHold) / (TL.regather1 - TL.nameHold));
        U.uName.value = form * (1 - back); U.uSizeMul.value = 1 - 0.3 * U.uName.value;

        // Orb rotation: continues Earth's own turn, then the reference's gentle chase with pointer parallax.
        if (t < TL.dissolve0) { rot.x = er.x; rot.y = er.y; } else {
          const f = 1 - Math.pow(1 - 0.06, dt * 60), ty = er.y + orbT * 0.24 + ptr.x * 0.45, tx = Math.sin(orbT * 0.35) * 0.22 - ptr.y * 0.28;
          rot.y += (ty - rot.y) * f; rot.x += (tx - rot.x) * f;
        }
        eul.set(rot.x, rot.y, 0); m4.makeRotationFromEuler(eul); U.uRot.value.setFromMatrix4(m4);
        ptr.k += (ptr.tk - ptr.k) * 0.12; U.uPointerK.value = ptr.k;
        U.uRing.value.z = ringT > -1 ? t - ringT : -1; if (U.uRing.value.z > 1.2) { U.uRing.value.z = -1; ringT = -9; }

        // Camera (aspect-aware so phones never clip the globe or orb)
        const s = C.camera.at(t);
        cam.position.set(s.p[0], s.p[1], s.p[2]); cam.lookAt(s.l[0], s.l[1], s.l[2]);
        const f = C.fovFor(s.fov, cam.aspect);
        if (Math.abs(f - lastFov) > 0.01) { lastFov = f; cam.fov = f; cam.updateProjectionMatrix(); }
      },
      dispose() {
        scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
        own.forEach((t) => t.dispose());
      },
    };
  };
})();
