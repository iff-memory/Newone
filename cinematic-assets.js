/* cinematic-assets.js: asset loading and the 3D world (Moon particles, Moon, Earth, India, stars).
   Remote: planet textures (three.js examples) and NASA GIBS Blue Marble imagery for India.
   Local (you supply, see README): assets/garden.jpg and assets/rose.jpg. */
(() => {
  "use strict";
  const C = (window.Cine = window.Cine || {});
  const D = Math.PI / 180, clamp = (v) => Math.max(0, Math.min(1, v)), ease = (v) => { v = clamp(v); return v * v * (3 - 2 * v); }, mix = (a, b, k) => a + (b - a) * k;

  // ---- loading ------------------------------------------------------------------------------
  const PX = C.mobile ? 1024 : 2048;
  const PLANETS = "https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/textures/planets/";
  const gibs = (bbox) => "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=BlueMarble_ShadedRelief_Bathymetry&CRS=EPSG:4326&FORMAT=image/jpeg&WIDTH=" + PX + "&HEIGHT=" + PX + "&BBOX=" + bbox;
  const SRC = {
    moon: PLANETS + "moon_1024.jpg", earth: PLANETS + "earth_atmos_2048.jpg", normal: PLANETS + "earth_normal_2048.jpg",
    spec: PLANETS + "earth_specular_2048.jpg", clouds: PLANETS + "earth_clouds_1024.png",
    india: gibs("2,58,42,98"), north: gibs("19,71,33,85"),     // WMS 1.3.0 EPSG:4326 order: lat0,lon0,lat1,lon1
    garden: "assets/garden.jpg", rose: "assets/rose.jpg",
  };
  C.images = {};
  let pre = null;
  C.preload = (onProgress) => pre || (pre = new Promise((resolve) => {
    const keys = Object.keys(SRC); let n = 0;
    const done = () => { n++; if (onProgress) onProgress(n / keys.length); if (n === keys.length) resolve(); };
    keys.forEach((k) => {
      const im = new Image();
      if (/^https?:/.test(SRC[k])) im.crossOrigin = "anonymous";   // remote textures need CORS for WebGL
      im.onload = () => { C.images[k] = im; done(); };
      im.onerror = () => { C.images[k] = null; if (/^assets\//.test(SRC[k])) console.warn("[cinematic] optional asset missing: " + SRC[k]); done(); };
      im.src = SRC[k];
    });
    setTimeout(resolve, 15000);                                  // never trap the visitor on the loading ring
  }));

  // ---- the 3D world -------------------------------------------------------------------------
  C.buildWorld = (T, gl) => {
    const I = C.images, { M } = C.world, mobile = C.mobile, own = [];
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, 0.01, 500);
    gl.outputEncoding = T.sRGBEncoding; gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; gl.setClearColor(0x010208, 1);
    const tex = (im, color) => {
      if (!im) return null;
      const t = new T.Texture(im); t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy()); if (color) t.encoding = T.sRGBEncoding; t.needsUpdate = true; own.push(t); return t;
    };
    const sprite = (() => {                                      // soft round point sprite
      const c = document.createElement("canvas"); c.width = c.height = 32; const x = c.getContext("2d"), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.4, "rgba(255,255,255,.5)"); gr.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
      const t = new T.CanvasTexture(c); own.push(t); return t;
    })();

    // Light: one hard sun, a whisper of ambient so the night side is not pure black.
    const sun = new T.DirectionalLight(0xfff2e0, 2.0); sun.position.set(4, 2.5, 7);
    scene.add(sun, new T.AmbientLight(0x1a2438, 0.6));

    // Stars
    {
      const n = mobile ? 2500 : 4500, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const y = Math.random() * 2 - 1, a = Math.random() * 6.283, q = Math.sqrt(1 - y * y) * 220, b = 0.35 + Math.random() * 0.65, w = Math.random();
        pos.set([q * Math.cos(a), y * 220, q * Math.sin(a)], i * 3); col.set([b * (0.8 + 0.2 * w), b * 0.9, b * (1 - 0.25 * w)], i * 3);
      }
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("color", new T.BufferAttribute(col, 3));
      scene.add(new T.Points(g, new T.PointsMaterial({ size: mobile ? 1.7 : 2.1, sizeAttenuation: false, map: sprite, vertexColors: true, transparent: true, depthWrite: false })));
    }

    // Moon: relief comes from the texture itself (bump), so craters catch the sun's low angle.
    const mt = tex(I.moon, true), seg = mobile ? 64 : 96;
    const moonMat = new T.MeshStandardMaterial({ map: mt, bumpMap: mt, bumpScale: 0.6, color: mt ? 0xffffff : 0x8a8a8a, roughness: 1, metalness: 0, transparent: true, opacity: 0 });
    const moon = new T.Mesh(new T.SphereGeometry(0.8, seg, seg), moonMat); moon.position.set(M[0], M[1], M[2]); scene.add(moon);

    // Moon dust: thousands of particles spiral in and settle on the Moon's surface (all animated on the GPU).
    const N = mobile ? 4500 : 9000, home = new Float32Array(N * 3), seed = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      const y = Math.random() * 2 - 1, a = Math.random() * 6.283, q = Math.sqrt(1 - y * y) * 0.8;
      home.set([q * Math.cos(a), y * 0.8, q * Math.sin(a)], i * 3); seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    }
    const pg = new T.BufferGeometry(); pg.setAttribute("position", new T.BufferAttribute(home, 3)); pg.setAttribute("aSeed", new T.BufferAttribute(seed, 4));
    const pm = new T.ShaderMaterial({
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
          vC=mix(vec3(.55,.7,1.),vec3(1.,.93,.82),aSeed.x);
        }`,
      fragmentShader: `varying float vA; varying vec3 vC;
        void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(vC,smoothstep(.5,0.,d)*vA); }`,
    });
    const pts = new T.Points(pg, pm); pts.position.set(M[0], M[1], M[2]); pts.frustumCulled = false; scene.add(pts);

    // Earth: colour + relief + oceans that glint in the sun, a cloud shell and an atmosphere glow.
    const eseg = mobile ? 64 : 128, et = tex(I.earth, true), nt = tex(I.normal), st = tex(I.spec), ct = tex(I.clouds, true);
    const earth = new T.Mesh(new T.SphereGeometry(1, eseg, eseg), new T.MeshPhongMaterial({
      map: et, color: et ? 0xffffff : 0x2a5a9a, specularMap: st, specular: new T.Color(0x333a44), shininess: 16, normalMap: nt, normalScale: new T.Vector2(0.85, 0.85),
    }));
    scene.add(earth);
    const clouds = new T.Mesh(new T.SphereGeometry(1.012, eseg, eseg), new T.MeshPhongMaterial({ map: ct, transparent: true, opacity: 0.85, depthWrite: false, visible: !!ct }));
    clouds.renderOrder = 2; scene.add(clouds);
    const atm = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.BackSide, blending: T.AdditiveBlending, uniforms: { uA: { value: 1 } },
      vertexShader: "varying vec3 vN; void main(){ vN=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: "varying vec3 vN; uniform float uA; void main(){ float i=pow(max(.72-dot(vN,vec3(0.,0.,1.)),0.),3.); gl_FragColor=vec4(vec3(.28,.58,1.)*i*uA,1.); }",
    });
    const air = new T.Mesh(new T.SphereGeometry(1.13, 64, 64), atm); air.renderOrder = 3; scene.add(air);
    earth.visible = clouds.visible = air.visible = false;

    // High-resolution NASA imagery wrapped on the globe itself, feathered at the edges: the camera dives
    // onto a real curved surface, never onto a flat map.
    const feather = (() => {
      const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"), d = x.createImageData(128, 128);
      for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
        const a = clamp(Math.min(i, 127 - i, j, 127 - j) / 128 / 0.14), v = Math.round(255 * a * a * (3 - 2 * a)), k = (j * 128 + i) * 4;
        d.data[k] = d.data[k + 1] = d.data[k + 2] = v; d.data[k + 3] = 255;
      }
      x.putImageData(d, 0, 0); const t = new T.CanvasTexture(c); own.push(t); return t;
    })();
    const patch = (im, lat0, lat1, lon0, lon1, r, order) => {
      const map = tex(im, true); if (!map) return null;
      const geo = new T.SphereGeometry(r, 64, 64, (lon0 + 180) * D, (lon1 - lon0) * D, (90 - lat1) * D, (lat1 - lat0) * D);
      const m = new T.Mesh(geo, new T.MeshPhongMaterial({ map, emissive: 0x555555, emissiveMap: map, alphaMap: feather, transparent: true, opacity: 0, depthWrite: false, shininess: 6, specular: 0x111111 }));
      m.renderOrder = order; m.visible = false; earth.add(m); return m;
    };
    const india = patch(I.india, 2, 42, 58, 98, 1.0012, 1), north = patch(I.north, 19, 33, 71, 85, 1.0024, 1);

    let lastFov = 0;
    const setCamera = (t) => {
      const s = C.camera.at(t);
      cam.position.set(s.p[0], s.p[1], s.p[2]); cam.lookAt(s.l[0], s.l[1], s.l[2]);
      const f = Math.min(100, s.fov * (cam.aspect < 1 ? Math.min(1.9, Math.pow(1 / cam.aspect, 0.7)) : 1));   // keep globes inside tall phones
      if (Math.abs(f - lastFov) > 0.01) { lastFov = f; cam.fov = f; cam.updateProjectionMatrix(); }
    };

    return {
      scene, camera: cam,
      resize(aspect) { cam.aspect = aspect; lastFov = 0; },   // setCamera refreshes the projection next frame
      update(t) {
        const mo = ease((t - 3.4) / 2.0);                         // Moon appears as the dust settles
        moonMat.opacity = mo; moonMat.transparent = mo < 1; moon.visible = mo > 0; moon.rotation.y = 0.5 + t * 0.03;
        pts.visible = t < 6.2; pm.uniforms.uForm.value = ease(t / 4.8); pm.uniforms.uTime.value = t; pm.uniforms.uOp.value = 1 - ease((t - 4.3) / 1.5); pm.uniforms.uPx.value = gl.getPixelRatio();
        earth.visible = t > 5.4; clouds.visible = earth.visible && !!ct; air.visible = t > 5.4 && t < 19.2;   // Earth is hidden behind the Moon until the orbit reveals it
        const k = ease((t - 12) / 5.2);                           // turn India to the camera (22 N, 79 E)
        earth.rotation.set(0.384 * k, mix(0.35 + 0.04 * t, 3.333, k), 0);
        clouds.rotation.set(earth.rotation.x, earth.rotation.y + t * 0.006, 0);
        if (ct) clouds.material.opacity = 0.85 * (1 - ease((t - 18.4) / 2.2));
        atm.uniforms.uA.value = 1 - ease((t - 17) / 2);
        if (india) { india.material.opacity = ease((t - 15.8) / 2.2); india.visible = india.material.opacity > 0; }
        if (north) { north.material.opacity = ease((t - 18.2) / 2.0); north.visible = north.material.opacity > 0; }
        setCamera(t);
      },
      dispose() {
        scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
        own.forEach((t) => t.dispose());
      },
    };
  };
})();
