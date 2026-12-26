// 3D layer: characters and monsters, battle/cutscene stages and 3D maps, drawn under the 2D UI canvas.
// HD look: full-resolution antialiased rendering, sRGB/ACES colour, soft shadows, sky-lit materials,
// procedural textures (js/gfx.js) and smooth, detailed models.
'use strict';

const R3 = {
  W: 960, H: 720, used: false, ok: false, shadows: true,
  init() {
    this.canvas = document.getElementById('gl');
    if (window.CONFIG && CONFIG.graphics === 'off') return;
    try {
      const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
      r.outputEncoding = THREE.sRGBEncoding;
      r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.88;
      this.shadows = (window.CONFIG && CONFIG.graphics) !== 'low';
      r.shadowMap.enabled = this.shadows; r.shadowMap.type = THREE.PCFSoftShadowMap;
      if (this.shadows) POST.init(r); // 'low' keeps the plain pipeline
      this.ok = true; this.resize();
      addEventListener('resize', () => { fit(); this.resize(); });
    } catch (e) { console.warn('WebGL unavailable', e); }
  },
  // render at the real display resolution (capped), so the 3D is crisp at any window size
  resize() {
    if (!this.ok) return;
    const el = document.getElementById('screen'), cssW = (el && el.clientWidth) || 960;
    const coarse = matchMedia('(pointer: coarse)').matches, low = (window.CONFIG && CONFIG.graphics) === 'low';
    const dpr = Math.min(window.devicePixelRatio || 1, coarse || low ? 1.5 : 2);
    const w = Math.round(clamp(cssW * dpr, 640, low ? 1280 : coarse ? 1440 : 2560) * POST.scale), h = Math.round(w * SH / VW);
    if (w !== this.W || h !== this.H || !this.sized) { this.W = w; this.H = h; this.sized = true; this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false); }
  },
  beginFrame() { this.used = false; },
  endFrame() { if (this.canvas) this.canvas.style.visibility = this.used ? 'visible' : 'hidden'; },
  render(scene, camera) {
    if (!this.ok) return;
    if (G.shake > 0) { camera.position.x += rand(-0.08, 0.08); camera.position.y += rand(-0.05, 0.05); }
    (this.seen || (this.seen = new Map())).set(scene, G.frame);
    GFX.time.value = performance.now() / 1000;
    if (Math.abs(camera.aspect - VW / SH) > 0.001) { camera.aspect = VW / SH; if (camera.view) camera.setViewOffset(VW, SH, 0, camera.view.offsetY, VW, SH); camera.updateProjectionMatrix(); }
    const ud = scene.userData; if (ud.tick) ud.tick(G.frame);
    if (ud.sky) ud.sky.position.copy(camera.position);
    if (POST.on) { POST.pace(performance.now()); POST.render(scene, camera, this.W, this.H); } else this.renderer.render(scene, camera);
    this.used = true;
  },
  // free GPU memory of scenes that have not been drawn for a while (they re-upload if shown again)
  sweep() {
    if (!this.seen) return;
    const keepG = new Set([...Object.values(GFX.geos), ...Object.values(GEO)]), keepM = new Set(Object.values(GFX.mats));
    for (const [sc, f] of this.seen) {
      if (G.frame - f < 240) continue;
      sc.traverse(o => {
        if (o.geometry && !keepG.has(o.geometry)) o.geometry.dispose();
        if (o.material && !keepM.has(o.material)) { if (o.material.map && o.material.map.isTexture && !Object.values(GFX.tex).includes(o.material.map)) o.material.map.dispose(); o.material.dispose(); }
      });
      this.seen.delete(sc);
    }
  },
  // world position -> screen coordinates of the 2D layer (the 320x240 grid; x runs past it on wide screens)
  project(v, camera) { const p = v.clone().project(camera); return [(p.x + 1) / 2 * VW - VX, (1 - p.y) / 2 * SH, p.z]; }
};

// ------------------------------------------------------------------ materials & shared geometry
let MAT_TEX = null; // default texture for mat() while building monsters
const hexOf = c => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : c;
function mat(color, o = {}) {
  const tex = o.tex !== undefined ? o.tex : MAT_TEX;
  return GFX.mat(hexOf(color), { tex: tex || undefined, rough: o.rough, metal: o.metal, emissive: o.emissive != null ? hexOf(o.emissive) : undefined, opacity: o.opacity, side: o.side });
}
function vmat() { return GFX.mat('#ffffff', { vc: true }); }
function flat(geo) { const g = geo.index ? geo.toNonIndexed() : geo; g.computeVertexNormals(); return g; }
const GEO = {};
// soft-edged boxes, round spheres and many-sided cones/cylinders: smooth shading everywhere
const box = (w, h, d) => GFX.rbox(w, h, d, Math.min(w, h, d) * 0.22, 2);
const sbox = (w, h, d) => GEO['s' + w + h + d] || (GEO['s' + w + h + d] = new THREE.BoxGeometry(w, h, d));
const ico = (r, det = 1) => GFX.sphere(r, det ? 22 : 14, det ? 16 : 10);
const cone = (r, h, n = 6) => GEO['c' + r + h + n] || (GEO['c' + r + h + n] = new THREE.ConeGeometry(r, h, Math.max(14, n)));
const cyl = (r1, r2, h, n = 6) => GEO['y' + r1 + r2 + h + n] || (GEO['y' + r1 + r2 + h + n] = new THREE.CylinderGeometry(r1, r2, h, Math.max(16, n)));
function add(parent, geo, color, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(geo, typeof color === 'string' || typeof color === 'number' ? mat(color, o) : color);
  m.position.set(x, y, z);
  if (o.rx) m.rotation.x = o.rx; if (o.ry) m.rotation.y = o.ry; if (o.rz) m.rotation.z = o.rz;
  if (o.s) m.scale.set(...(Array.isArray(o.s) ? o.s : [o.s, o.s, o.s]));
  m.castShadow = !o.opacity; m.receiveShadow = true;
  parent.add(m); return m;
}
const pivot = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
function castShadows(obj) { obj.traverse(o => { if (o.isMesh && !(o.material && o.material.transparent && !o.material.alphaTest)) o.castShadow = true; }); return obj; }

// ------------------------------------------------------------------ weapons and emblems (people live in js/human.js)
// the cap's light front panel with a generic flame emblem (no real logos)
function capPanelTex(bg, ink) {
  const key = 'cap' + bg + ink; if (GFX.tex[key]) return GFX.tex[key];
  const c = mkCanvas(128, 96), g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 128, 96);
  g.fillStyle = ink; g.strokeStyle = '#e8b030'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(30, 70); g.quadraticCurveTo(40, 30, 64, 18); g.quadraticCurveTo(56, 40, 70, 46); g.quadraticCurveTo(80, 30, 98, 26); g.quadraticCurveTo(84, 54, 92, 72); g.closePath(); g.fill(); g.stroke();
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return (GFX.tex[key] = t);
}

function addWeapon(hand, kind) {
  const w = pivot(hand, 0, -0.03, 0); w.rotation.x = Math.PI / 2;
  const steel = GFX.mat('#e4e8f0', { metal: 0.95, rough: 0.18 }), gold = GFX.mat('#c8a040', { metal: 0.9, rough: 0.3 }), wrap = GFX.mat('#18181c', { tex: 'fabric' });
  if (kind === 'katana') { mesh(GFX.rbox(0.022, 2.0, 0.055, 0.008), steel, 0, 1.12, 0, 1, w); mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 18), gold, 0, 0.1, 0, 1, w); mesh(GFX.capsule(0.022, 0.28), wrap, 0, 0.08, 0, 1, w); }
  else if (kind === 'sword') { mesh(GFX.rbox(0.03, 1.2, 0.12, 0.01), steel, 0, 0.72, 0, 1, w); mesh(GFX.rbox(0.34, 0.06, 0.08, 0.02), gold, 0, 0.12, 0, 1, w); mesh(GFX.capsule(0.025, 0.2), wrap, 0, 0.1, 0, 1, w); }
}
// ------------------------------------------------------------------ stages (battle, cutscene, title)
// sky: [zenith, horizon]  haze: horizon/fog colour  ground: tint colours  tex: ground texture
// layers: painted skyline  sun: [u, elevation, colour, size]  li/hemi/env: light levels
const STAGES = {
  grass: { sky: ['#2a62c4', '#cfe2f2'], haze: '#cbdbe6', ground: ['#5a8a36', '#6e9a40', '#84a850'], tex: 'grass', tuft: '#7aa048', props: 'pines', clouds: 0.6,
    layers: [['mountains', '#5a6a8a', 0.2], ['hills', '#55783e', 0.06, '#2a5aa8']], sun: [0.15, 0.95, '#fff6d8', 12] },
  night: { sky: ['#03040f', '#1a2344'], haze: '#141a30', ground: ['#2a3a2c', '#34463a', '#2a3428'], tex: 'grass', tuft: '#34503a', props: 'pines', stars: true, moon: true, clouds: 0.25, cloudCol: [70, 80, 110],
    layers: [['mountains', '#1a2238', 0.18], ['hills', '#121a24', 0.06]], sun: [0.18, 0.75, '#e8ecff', 9], light: '#a8b8ff', li: 0.9, hemi: 0.35, env: 0.5, dark: true },
  woods: { sky: ['#01030a', '#0e1824'], haze: '#0c1520', ground: ['#1e2a18', '#2a3420', '#18200f'], tex: 'dirt', tex2: 'grass', tuft: '#2a3a20', props: 'forest', stars: true, fog: [6, 34],
    layers: [['treeline', '#030605']], sun: [0.2, 0.9, '#c0c8e0', 4], light: '#9aaee0', li: 1.1, hemi: 0.5, env: 0.5, dark: true, night: true, lamp: '#ffe0b0', lampI: 2.2 },
  beach: { sky: ['#1f6ad0', '#d4ecfb'], haze: '#d6e8f4', ground: ['#e6d2a0', '#dcc490', '#efe0b6'], tex: 'sand', props: 'palms', sea: true, clouds: 0.45,
    layers: [['sea', '#2d6fb8'], ['islands', '#5a7a5a'], ['hills', '#6a8a4a', 0.04, '#2a5aa8']], sun: [0.15, 1.0, '#fff8e0', 12] },
  scrub: { sky: ['#3c86dc', '#f2e6c4'], haze: '#eadfc2', ground: ['#c2a05a', '#b0904c', '#d2b46e'], tex: 'dirt', tex2: 'grass', tuft: '#b8a060', props: 'olives', clouds: 0.3,
    layers: [['mountains', '#8a7a6a', 0.16], ['hills', '#9a8858', 0.06, '#2a6ab0']], sun: [0.15, 1.05, '#fff4d0', 12], li: 2.5 },
  canyon: { sky: ['#c06a38', '#f8d8a0'], haze: '#f0c690', ground: ['#c07848', '#b06838', '#cf8a5a'], tex: 'dirt', props: 'mesas', clouds: 0.3, cloudCol: [255, 220, 190], rim: 9,
    layers: [['mesas', '#a85a34']], sun: [0.3, 0.45, '#ffe0a0', 14], light: '#ffd8a8', li: 2.3 },
  cave: { sky: ['#05080c', '#1a2836'], haze: '#0e161e', ground: ['#3a4652', '#2c3640', '#465260'], tex: 'rock', props: 'stalag', fog: [8, 40],
    layers: [['cave']], light: '#a8c8ff', li: 0.7, hemi: 0.3, env: 0.4, dark: true, lamp: '#a0e0ff' },
  island: { sky: ['#1668dc', '#d4f0ff'], haze: '#d4ecfa', ground: ['#d8c088', '#8ab04a', '#c8b078'], tex: 'sand', tex2: 'grass', tuft: '#8ab04a', props: 'palms', sea: true, clouds: 0.55,
    layers: [['sea', '#2378c8'], ['islands', '#4a7a4a']], sun: [0.15, 1.0, '#fff8e0', 12] },
  theater: { sky: ['#5a3a7a', '#f6b07a'], haze: '#f0bc90', ground: ['#d8c49a', '#c8b48a', '#e2d0a6'], tex: 'dirt', floor: 'stone', props: 'amphitheater', clouds: 0.5, cloudCol: [255, 200, 170],
    layers: [['hills', '#7a5a4a', 0.07], ['ruins', '#8a6a5a']], sun: [0.32, 0.3, '#ffd090', 16], light: '#ffc890', li: 2.2 },
  sea: { sky: ['#1f6ad0', '#d4ecfb'], haze: '#d6e8f4', ground: ['#2a6ac8'], props: 'boat', water: true, clouds: 0.5,
    layers: [['sea', '#2d6fb8'], ['islands', '#5a8a5a']], sun: [0.15, 1.0, '#fff8e0', 12] },
  graveyard: { sky: ['#02030a', '#1c2240'], haze: '#121628', ground: ['#28321f', '#323c28', '#202818'], tex: 'grass', tuft: '#2e3e26', props: 'graves', stars: true, moon: true, clouds: 0.3, cloudCol: [60, 66, 90], fog: [10, 50],
    layers: [['hills', '#0c1018', 0.06], ['graves', '#080a10']], sun: [0.2, 0.7, '#e8ecff', 10], light: '#a8b4f0', li: 1.4, hemi: 0.55, env: 0.5, dark: true, lamp: '#ffd8a0', lampI: 1.6 },
  villa: { sky: ['#2268d0', '#d4ecfb'], haze: '#d6e8f4', ground: ['#d8d0bc', '#ccc4b0', '#e4dcc8'], tex: 'cobble', props: 'villa', clouds: 0.4,
    layers: [['sea', '#2d6fb8'], ['hills', '#6a8a4a', 0.05, '#2a5aa8']], sun: [0.15, 1.0, '#fff8e0', 12] },
  shrine: { sky: ['#101018', '#4a4a64'], haze: '#2a2a38', ground: ['#8a8a94', '#74747e', '#9a9aa4'], tex: 'stone', props: 'pillars', fog: [10, 50],
    layers: [['mountains', '#202030', 0.25]], sun: [0.2, 0.8, '#d0d0ff', 6], light: '#c0c0ff', li: 0.9, hemi: 0.35, env: 0.5, dark: true, lamp: '#ffd080' },
  rift: { sky: ['#0a0418', '#4a2060'], haze: '#2a1838', ground: ['#3a2a4a', '#4a3a5a', '#2a1a3a'], tex: 'rock', props: 'pillars', stars: true, clouds: 0.4, cloudCol: [150, 90, 170],
    layers: [['mountains', '#1a0a28', 0.22]], sun: [0.2, 0.8, '#e0b0ff', 8], light: '#d0a8ff', li: 1.0, hemi: 0.35, env: 0.5, dark: true },
  day: { sky: ['#4a5ab0', '#ffc890'], haze: '#ffd0a0', ground: ['#e6d2a0', '#dcc490', '#efe0b6'], tex: 'sand', props: 'palms', sea: true, clouds: 0.5, cloudCol: [255, 210, 180],
    layers: [['sea', '#4a6ab0'], ['islands', '#6a5a7a']], sun: [0.3, 0.2, '#ffd890', 18], light: '#ffd0a0', li: 2.2 }
};
// colour grade per place (js/post.js)
const GRADE = {
  base: { exposure: 0.8, rays: 0.35 }, grass: { tint: [1.03, 1.0, 0.95], sat: 1.1 }, beach: { tint: [1.03, 1.0, 0.96], sat: 1.12 }, island: { tint: [1.02, 1.0, 0.97], sat: 1.14 },
  night: { exposure: 0.95, tint: [0.88, 0.96, 1.16], sat: 0.92, shadow: [0.0, 0.01, 0.04], bloom: 0.8 }, woods: { exposure: 1.0, tint: [0.9, 1.0, 1.1], sat: 0.9, shadow: [0, 0.01, 0.03], bloom: 0.9, vig: 0.42 },
  graveyard: { exposure: 1.0, tint: [0.88, 0.96, 1.14], sat: 0.85, shadow: [0.01, 0.0, 0.04], bloom: 0.9, vig: 0.42 }, cave: { exposure: 1.05, tint: [0.88, 1.0, 1.12], sat: 0.95, shadow: [0, 0.012, 0.03], bloom: 0.95, vig: 0.42 },
  scrub: { tint: [1.06, 1.0, 0.9] }, canyon: { tint: [1.08, 0.99, 0.88], contrast: 1.08, rays: 0.6 }, theater: { exposure: 0.74, tint: [1.08, 0.98, 0.9], shadow: [0.02, 0.0, 0.03], contrast: 1.08, rays: 0.8 },
  day: { exposure: 0.8, tint: [1.08, 0.98, 0.9], shadow: [0.02, 0.0, 0.03], rays: 0.9 }, shrine: { exposure: 0.9, tint: [0.95, 0.97, 1.1], sat: 0.95, bloom: 0.9, vig: 0.4 }, rift: { exposure: 0.95, tint: [1.02, 0.92, 1.14], shadow: [0.02, 0, 0.04], bloom: 1.1, vig: 0.42 }
};
function waterMaterial(color, rep, opacity = 0.9) {
  return waterMat2(color, rep, opacity); // js/world.js
}
// sun + sky light + image-based light for a scene
function lightScene(scene, st, key, span = 16) {
  const pano = GFX.panorama(key, st);
  scene.environment = GFX.envFor(key, pano);
  scene.add(new THREE.HemisphereLight(lin(st.dark ? '#8890c0' : '#dfe8ff'), lin(st.dark ? '#202028' : '#7a6448'), st.hemi != null ? st.hemi : 0.5));
  const s = st.sun || [0.15, 0.95], sun = new THREE.DirectionalLight(lin(st.light || '#fff2dc'), st.li != null ? st.li : 2.2);
  sun.position.copy(GFX.dirFrom(s[0], Math.max(0.35, s[1])).multiplyScalar(40));
  if (R3.shadows) {
    sun.castShadow = true; const sc = sun.shadow.camera; sc.left = sc.bottom = -span; sc.right = sc.top = span; sc.near = 1; sc.far = 100;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  }
  scene.add(sun); scene.add(sun.target); scene.userData.sunDir = GFX.dirFrom(s[0], s[1]); scene.userData.grade = { ...GRADE.base, ...(GRADE[key] || {}) };
  const rimL = new THREE.DirectionalLight(lin(st.dark ? '#8aa0ff' : '#cfe0ff'), st.dark ? 0.9 : 0.8); // back light that outlines the characters
  rimL.position.copy(GFX.dirFrom(s[0] + 0.5, 0.5).multiplyScalar(30)); scene.add(rimL);
  const fill = new THREE.DirectionalLight(lin(st.dark ? '#a8b4e0' : '#ffeedd'), st.dark ? 0.35 : 0.6); fill.position.set(-6, 9, 20); scene.add(fill); // soft light from the camera's side keeps faces readable
  for (const o of [scene]) o.userData.envI = st.env != null ? st.env : 1;
  return { pano, sun };
}
function buildStage(key, seed = 1) {
  R3.sweep();
  const st = STAGES[key] || STAGES.grass, scene = new THREE.Scene(), r = mulberry32(hashStr(key) + seed);
  key = STAGES[key] ? key : 'grass';
  const { pano } = lightScene(scene, st, key);
  const sky = GFX.skySphere(pano); scene.add(sky); scene.children.unshift(scene.children.pop()); scene.userData.sky = sky; // sky stays child 0
  const fog = st.fog || [24, 75]; scene.fog = new THREE.Fog(lin(st.haze), fog[0], fog[1]);
  const ticks = [];
  // ground: smooth terrain, flat arena, rolling further out, rising to a rim; dips under the sea
  const rim = st.rim != null ? st.rim : 5;
  const hgt = (x, z) => {
    const d = Math.hypot(x, z);
    let h = (fbm(x * 0.06 + 100, z * 0.06 + 100, 4096, 3, 7) - 0.5) * 1.8 * smooth(8, 20, d) + smooth(30, 68, d) * rim * (0.35 + fbm(x * 0.03 + 7, z * 0.03 + 7, 4096, 2, 9));
    if (st.sea) h -= smooth(-12, -26, z) * (3 + rim * 1.5);
    return h;
  };
  if (!st.water) {
    const size = 150, seg = 110, geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, uv = geo.attributes.uv, gc = st.ground.map(lin), cols = [], spl = [], tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = hgt(x, z), d = Math.hypot(x, z); pos.setY(i, h);
      // worn patches of a second ground texture, trodden earth in the arena, bare rock on the slopes
      const w2 = smooth(0.5, 0.72, fbm(x * 0.11 + 80, z * 0.11 + 80, 4096, 3, 4)) + (st.floor || st.sea ? 0 : smooth(9, 2, d) * 0.55), w3 = smooth(1.2, 3.5, h) + smooth(0.62, 0.8, fbm(x * 0.2 + 20, z * 0.2 + 20, 4096, 2, 6)) * 0.6;
      spl.push(1, w2, w3);
      const a = fbm(x * 0.07 + 30, z * 0.07 + 30, 4096, 3, 1), b = fbm(x * 0.15 + 60, z * 0.15 + 60, 4096, 2, 2);
      tmp.copy(gc[0]).lerp(gc[1 % gc.length], smooth(0.35, 0.65, a)).lerp(gc[2 % gc.length], smooth(0.55, 0.8, b) * 0.7);
      cols.push(tmp.r, tmp.g, tmp.b); uv.setXY(i, x / 4, z / 4);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); geo.setAttribute('splat', new THREE.Float32BufferAttribute(spl, 3)); geo.computeVertexNormals();
    const t0 = st.tex || 'grass', t1 = st.tex2 || { grass: 'dirt', sand: 'dirt', dirt: 'sand', rock: 'dirt', cobble: 'dirt', stone: 'rock' }[t0] || 'dirt';
    const gm = new THREE.Mesh(geo, GFX.splatMat([t0, t1, 'rock'], [1, 1.2, 0.8], !st.dark)); gm.receiveShadow = true; scene.add(gm);
  }
  if (st.floor) { // paved arena
    const f = new THREE.Mesh(new THREE.CircleGeometry(10.5, 64), GFX.mat('#d8c8a8', { tex: st.floor, repeat: [5, 5] })); f.rotation.x = -Math.PI / 2; f.position.y = 0.03; f.receiveShadow = true; scene.add(f);
    const edge = new THREE.Mesh(new THREE.RingGeometry(10.5, 11.2, 64), GFX.mat('#b8a888', { tex: 'stone' })); edge.rotation.x = -Math.PI / 2; edge.position.y = 0.05; edge.receiveShadow = true; scene.add(edge);
  }
  if (st.sea || st.water) {
    const wm = waterMaterial(st.water ? '#1d5aa0' : '#2468b0', st.water ? 60 : 50, st.water ? 1 : 0.92);
    const w = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), wm); w.rotation.x = -Math.PI / 2; w.position.y = st.water ? -0.5 : -0.35; w.receiveShadow = true; scene.add(w);
    ticks.push(t => { wm.map.offset.set(t * 0.0006, t * 0.0003); });
  }
  const place = (n, dMin, dMax, fn, all) => { // props away from the arena, out of the camera's side of the ring
    for (let i = 0; i < n; i++) {
      const a = all ? r() * Math.PI * 2 : Math.PI * 0.62 + r() * Math.PI * 1.55, d = dMin + r() * (dMax - dMin), x = Math.sin(a) * d, z = Math.cos(a) * d;
      if (st.sea && z < -13) continue;
      const o = fn(x, z, 0.75 + r() * 0.6); if (!o) continue; o.position.set(x, hgt(x, z), z); o.rotation.y = r() * 6.28; scene.add(o);
    }
  };
  const scale = (o, s) => { o.scale.setScalar(s); return o; };
  if (st.tuft) scene.add(GFX.grass(st.tuftN || 1600, st.tuft, () => { const a = r() * Math.PI * 2, d = Math.pow(r(), 0.62) * 36, x = Math.sin(a) * d, z = Math.cos(a) * d; if ((st.sea && z < -11) || (st.tex2 && r() < 0.62 && fbm(x * 0.13 + 40, z * 0.13 + 40, 4096, 2, 5) < 0.52)) return null; return [x, hgt(x, z), z, 0.42 + 0.58 * smooth(3, 11, d)]; }, 0.55));
  switch (st.props) {
    case 'pines':
      place(9, 15, 34, (x, z, s) => scale(PROPS.umbrellaPine(r), s * 1.1)); place(6, 14, 30, (x, z, s) => scale(PROPS.cypress(r), s));
      place(14, 10, 32, (x, z, s) => PROPS.rock(r, '#9a9488', s * 0.9), true); place(12, 11, 30, (x, z, s) => scale(PROPS.bush(r, '#4a6a34'), s * 1.3));
      if (!st.dark) scene.add(GFX.flowers(260, ['#f0e040', '#ffffff', '#e05080', '#a060e0'], () => { const a = r() * 6.28, d = 6 + r() * 26, x = Math.sin(a) * d, z = Math.cos(a) * d; return [x, hgt(x, z), z]; }));
      break;
    case 'forest':
      place(70, 14, 42, (x, z, s) => scale(PROPS.forestTree(r), s * 1.05)); place(8, 14, 26, (x, z, s) => scale(PROPS.deadTree(r), s));
      place(18, 9, 30, (x, z, s) => scale(PROPS.bush(r, '#1e3018'), s * 1.4)); place(10, 8, 30, (x, z, s) => PROPS.rock(r, '#4a4a44', s * 0.7), true);
      break;
    case 'palms':
      place(13, 14, 30, (x, z, s) => scale(PROPS.palm(r), s)); place(10, 9, 28, (x, z, s) => PROPS.rock(r, '#a09a8a', s * 0.9), true);
      place(8, 11, 26, (x, z, s) => scale(PROPS.bush(r, '#4a7a34'), s * 1.2));
      break;
    case 'olives':
      place(16, 14, 36, (x, z, s) => scale(PROPS.olive(r), s * 1.2)); place(5, 16, 34, (x, z, s) => scale(PROPS.cypress(r), s));
      place(16, 9, 34, (x, z, s) => PROPS.rock(r, '#a8987a', s * 1.0), true); place(14, 10, 30, (x, z, s) => scale(PROPS.bush(r, '#7a7a4a'), s * 1.2));
      break;
    case 'mesas':
      place(12, 18, 42, (x, z, s) => { const g = new THREE.Group(), h = 4 + r() * 7; mesh(GFX.blob(Math.floor(r() * 4) + 20, 0.25, 2), M.rock('#b0643a'), 0, h / 2 - 0.5, 0, [2.5 * s, h / 2, 2.2 * s], g); mesh(GFX.blob(3, 0.15, 1), M.rock('#c47a4a'), 0, h - 0.5, 0, [2.6 * s, 0.4, 2.3 * s], g); return g; });
      place(22, 9, 34, (x, z, s) => PROPS.rock(r, '#b87048', s * 1.2), true); place(8, 10, 30, (x, z, s) => scale(PROPS.bush(r, '#8a7a3a'), s));
      break;
    case 'stalag':
      place(40, 14, 36, (x, z, s) => { const g = new THREE.Group(); mesh(cone(0.6 * s, 3 * s, 14), M.rock('#56626e'), 0, 1.5 * s, 0, 1, g); mesh(cone(0.5 * s, 2.4 * s, 14), M.rock('#46525c'), 0.4, 8.5, 0.2, 1, g).rotation.x = Math.PI; return g; }, true);
      for (let i = 0; i < 6; i++) { const a = Math.PI + r() * Math.PI, d = 9 + r() * 6, x = Math.cos(a) * d, z = Math.sin(a) * d; const c = add(scene, new THREE.OctahedronGeometry(0.5, 0), '#60d0ff', x, 0.8, z, { emissive: 0x2a90c0, rough: 0.2 }); c.scale.set(0.8, 2, 0.8); const pl = new THREE.PointLight(lin('#60d0ff'), 1.2, 9); pl.position.set(x, 1.5, z); scene.add(pl); }
      place(14, 8, 30, (x, z, s) => PROPS.rock(r, '#5a6470', s), true);
      break;
    case 'amphitheater': {
      const sm = M.stone('#d8c49a'), sm2 = M.stone('#c8b48a');
      for (let tier = 0; tier < 7; tier++) for (let i = 0; i <= 22; i++) {
        const a = Math.PI + i / 22 * Math.PI, rr = 15 + tier * 1.5;
        const b = mesh(GFX.rbox(4.4, 0.75, 1.6, 0.06), tier % 2 ? sm2 : sm, Math.cos(a) * rr, 0.37 + tier * 0.75, Math.sin(a) * rr, 1, scene); b.rotation.y = -a + Math.PI / 2;
        if (r() < 0.05) b.visible = false; // crumbled seats
      }
      for (const [x, z, br] of [[-13, -6, 0], [-9.5, -8.5, 1], [9.5, -8.5, 0], [13, -6, 1], [-16, 2, 1], [16, 2, 0]]) { const c = PROPS.column(r, 5.5, !!br, '#ece0c4'); c.position.set(x, 0, z); scene.add(c); }
      place(8, 18, 34, (x, z, s) => scale(PROPS.cypress(r), s * 1.2)); place(12, 11, 26, (x, z, s) => PROPS.rock(r, '#c8b48a', s * 0.7), true);
      for (let i = 0; i < 8; i++) { const b = mesh(GFX.rbox(1.2, 0.5, 0.7, 0.05), sm2, (r() - 0.5) * 20, 0.25, 5 + r() * 6, 1, scene); b.rotation.y = r() * 3; } // fallen blocks
      break;
    }
    case 'boat': {
      const wood = M.wood('#a07040'), white = M.plaster('#f0eee8'), blue = GFX.mat('#1e4a8a', { rough: 0.5 });
      mesh(GFX.rbox(8.6, 0.25, 4.0, 0.08), wood, 0.6, -0.12, 3.3, 1, scene);
      mesh(GFX.rbox(8.9, 1.3, 4.3, 0.3), white, 0.6, -0.8, 3.3, 1, scene); mesh(GFX.rbox(8.95, 0.18, 4.35, 0.08), blue, 0.6, -0.42, 3.3, 1, scene);
      const bow = mesh(new THREE.CylinderGeometry(0.01, 2.15, 3.2, 4, 1), white, -5.4, -0.8, 3.3, [1, 1, 1], scene); bow.rotation.set(0, Math.PI / 4, Math.PI / 2); bow.scale.set(1, 1, 0.6);
      for (const z of [1.25, 5.35]) { mesh(GFX.rbox(8.6, 0.06, 0.08, 0.02), GFX.mat('#d8dce4', { metal: 0.8, rough: 0.3 }), 0.6, 0.75, z, 1, scene); for (let i = 0; i < 9; i++) mesh(cyl(0.025, 0.025, 0.75, 8), GFX.mat('#d8dce4', { metal: 0.8, rough: 0.3 }), -3.6 + i * 1.05, 0.38, z, 1, scene); }
      mesh(GFX.rbox(1.6, 1.3, 2.4, 0.12), white, -3.2, 0.65, 3.3, 1, scene); mesh(GFX.rbox(1.65, 0.4, 2.0, 0.05), GFX.mat('#1a2030', { rough: 0.1, metal: 0.5 }), -3.2, 0.95, 3.3, 1, scene);
      const foam = new THREE.Mesh(new THREE.RingGeometry(4.7, 5.4, 48), GFX.mat('#ffffff', { opacity: 0.18 })); foam.rotation.x = -Math.PI / 2; foam.scale.set(1.25, 0.6, 1); foam.position.set(0.6, -0.42, 3.3); scene.add(foam);
      const isl = new THREE.Group(); mesh(GFX.blob(24, 0.3, 2), M.rock('#8a8468'), 0, -0.5, 0, [15, 6, 9], isl); mesh(GFX.blob(25, 0.2, 2), M.rock('#d8c8a0'), 0, -1.6, 0, [18, 2.5, 11], isl); for (let i = 0; i < 26; i++) { const a = r() * 6.28, d = r() * 9; const t = PROPS.umbrellaPine(r); t.position.set(Math.cos(a) * d, 4.6 - d * 0.32, Math.sin(a) * d * 0.55); isl.add(t); } isl.position.set(-40, 0, -70); scene.add(isl);
      break;
    }
    case 'graves':
      place(34, 9, 30, (x, z, s) => scale(PROPS.tomb(r), s * 1.1), true); place(10, 14, 32, (x, z, s) => scale(PROPS.cypress(r), s * 1.1));
      place(6, 14, 28, (x, z, s) => scale(PROPS.deadTree(r), s)); place(10, 9, 28, (x, z, s) => PROPS.rock(r, '#5a5a58', s * 0.6), true);
      break;
    case 'villa': {
      const wall = M.plaster('#f6f4ee'), blue = M.wood('#2a6ab8');
      mesh(sbox(16, 4, 0.7), wall, 0, 2, -12, 1, scene); mesh(sbox(16.4, 0.3, 1.0), wall, 0, 4.1, -12, 1, scene);
      mesh(GFX.rbox(2.2, 2.8, 0.15, 0.04), blue, 0, 1.4, -11.6, 1, scene);
      for (const x of [-5, 5]) { mesh(GFX.rbox(1.4, 1.4, 0.1, 0.03), GFX.mat('#1a2028', { rough: 0.1, metal: 0.4 }), x, 2.3, -11.62, 1, scene); for (const s of [-1, 1]) mesh(GFX.rbox(0.7, 1.5, 0.08, 0.02), blue, x + s * 1.05, 2.3, -11.55, 1, scene); }
      for (let i = 0; i < 9; i++) clumpMesh(i % 2 ? '#c02a7a' : '#d8448a', -7 + i * 1.7 + r(), 3.6 + r() * 0.6, -11.4, [0.9, 0.6, 0.5], scene);
      mesh(GFX.rbox(9, 0.2, 5, 0.05), GFX.mat('#e8e4dc', { tex: 'stone' }), -4, 0.06, -6, 1, scene);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), waterMaterial('#3aa8e8', 3, 0.95)); pool.rotation.x = -Math.PI / 2; pool.position.set(-4, 0.17, -6); scene.add(pool);
      ticks.push(t => pool.material.map.offset.set(t * 0.001, t * 0.0005));
      place(8, 14, 26, (x, z, s) => scale(PROPS.palm(r), s));
      for (let i = 0; i < 6; i++) { const p = PROPS.pot(r); p.position.set(-7 + i * 2.8, 0, -10.8); scene.add(p); }
      break;
    }
    case 'pillars':
      place(14, 14, 30, (x, z, s) => PROPS.column(r, 3 + r() * 3, r() < 0.4, st.ground[0]), true); place(12, 9, 30, (x, z, s) => PROPS.rock(r, st.ground[1], s * 0.8), true);
      break;
  }
  // ---- extra detail: pebbles, set dressing and ambient particles per stage
  const ringPt = (d0, d1, all) => () => { const a = all ? r() * 6.28 : Math.PI * 0.62 + r() * Math.PI * 1.55, d = d0 + r() * (d1 - d0), x = Math.sin(a) * d, z = Math.cos(a) * d; return st.sea && z < -12 ? null : [x, hgt(x, z), z]; };
  if (!st.water) scene.add(GFX.pebbles(st.floor ? 90 : 170, st.pebble || mixHex(st.ground[0], '#a09a90', 0.3), ringPt(st.floor ? 11.5 : 3, 30, true), 0.08));
  const put = (o, x, z, ry = r() * 6.28) => { o.position.set(x, hgt(x, z), z); o.rotation.y = ry; scene.add(o); return o; };
  const parts = [];
  switch (st.props) {
    case 'pines': place(5, 12, 24, () => PROPS.stoneWall(r, 3 + Math.floor(r() * 3))); place(4, 10, 20, () => PROPS.log(r)); place(6, 10, 26, () => PROPS.agave(r)); break;
    case 'forest': place(14, 8, 24, () => PROPS.mushroom(r), true); place(8, 9, 22, () => PROPS.log(r)); parts.push(GFX.particles(90, '#e0ff60', [-14, 14, 0.4, 3.5, -14, 10], 0.35, 0.012, true)); break;
    case 'palms': place(6, 10, 22, () => PROPS.log(r)); place(5, 10, 20, () => PROPS.agave(r)); put(PROPS.parasol(r, '#e85a40'), -9, 4, 0); put(PROPS.lounger(r, '#3a7ad8'), -9.8, 5.2, 0.4); put(PROPS.lounger(r, '#f0f0f0'), -8, 5.6, 0.2); break;
    case 'olives': place(7, 12, 26, () => PROPS.stoneWall(r, 4 + Math.floor(r() * 3))); place(10, 9, 26, () => PROPS.agave(r)); parts.push(GFX.particles(60, '#fff0c0', [-16, 16, 0.3, 4, -16, 12], 0.08, 0.006)); break;
    case 'mesas': place(10, 9, 26, () => PROPS.agave(r)); parts.push(GFX.particles(80, '#ffd8a0', [-18, 18, 0.2, 4, -18, 12], 0.09, 0.008)); break;
    case 'stalag': parts.push(GFX.particles(50, '#80e0ff', [-14, 14, 0.5, 5, -14, 10], 0.12, 0.006, true)); break;
    case 'amphitheater':
      for (const [x, z] of [[-8, -4], [8, -4], [-11, 3], [11, 3]]) put(PROPS.brazier(r), x, z, 0);
      put(PROPS.statue(r), -15, -11, 0.5); put(PROPS.statue(r), 15, -11, -0.5);
      parts.push(GFX.particles(60, '#ffb060', [-12, 12, 0.5, 5, -8, 6], 0.1, 0.01));
      break;
    case 'graves': for (const [x, z] of [[-9, -5], [9, -6], [-12, 4]]) put(PROPS.lantern(r), x, z); place(8, 9, 22, () => PROPS.mushroom(r), true); parts.push(GFX.particles(40, '#c8ffa0', [-16, 16, 0.4, 3, -16, 12], 0.18, 0.012, true)); break;
    case 'villa': put(PROPS.lounger(r, '#2a6ab8'), -1.5, -8.5, 0); put(PROPS.lounger(r, '#f0f0f0'), 0.2, -8.5, 0); put(PROPS.parasol(r, '#f4f0e8'), -0.6, -9.6, 0); put(PROPS.lantern(r), 6.5, -10.5, 0); put(PROPS.lantern(r), -9, -10.5, 0); break;
    case 'boat': for (let i = 0; i < 3; i++) put(PROPS.barrel(r), -1.8 + i * 0.75, 2.1, 0).position.y = 0.02; put(PROPS.crate(r), 3.3, 2.2).position.y = 0.02; break;
    case 'pillars': for (const [x, z] of [[-7, -5], [7, -5]]) put(PROPS.brazier(r), x, z, 0); parts.push(GFX.particles(50, '#ffd080', [-14, 14, 0.5, 5, -12, 8], 0.1, 0.008)); break;
  }
  // a landmark on the horizon and birds overhead
  const far = (o, x, z, s, ry = 0) => { o.position.set(x, st.sea && z < -12 ? -0.3 : hgt(x, z), z); o.scale.setScalar(s); o.rotation.y = ry; castShadows(o); scene.add(o); return o; };
  const spinners = [];
  switch (key) {
    case 'grass': far(PROPS.chapel(r), -22, -44, 2.2, 0.4); spinners.push(far(PROPS.windmill(r), 26, -40, 2.0, -0.4)); break;
    case 'scrub': spinners.push(far(PROPS.windmill(r), -18, -42, 2.1, 0.3), far(PROPS.windmill(r), -8, -48, 2.1, 0.1), far(PROPS.windmill(r), 20, -44, 2.1, -0.3)); break;
    case 'beach': case 'island': case 'day': far(PROPS.lighthouse(r), 28, -46, 2.4, 0); for (const [x, z] of [[-18, -40], [6, -55]]) { const b = far(PROPS.sailboat(r), x, z, 2.0, r() * 6); ticks.push(t => { b.position.y = -0.3 + Math.sin(t * 0.04 + x) * 0.08; b.rotation.z = Math.sin(t * 0.03 + x) * 0.05; }); } break;
    case 'sea': far(PROPS.lighthouse(r), -34, -66, 3, 0); for (const [x, z] of [[24, -38], [40, -60]]) far(PROPS.sailboat(r), x, z, 2.2, r() * 6).position.y = -0.5; break;
    case 'canyon': far(PROPS.arch(r), -26, -48, 2.0, 0.3); break;
    case 'graveyard': far(PROPS.chapel(r, '#3a4a6a'), 20, -32, 1.8, -0.5); break;
  }
  if (spinners.length) ticks.push(t => spinners.forEach((m, i) => m.traverse(o => { if (o.userData.spin) o.rotation.z = t * 0.015 + i; })));
  if (!st.dark && st.props !== 'stalag') { const gl = GFX.gulls(st.sea || st.water ? 7 : 4, -4, 9, -18, 9, r); if (!st.sea && !st.water) gl.traverse(o => { if (o.material) o.material = GFX.mat('#3a3430', { side: THREE.DoubleSide }); }); scene.add(gl); ticks.push(gl.userData.tick); }
  for (const pt of parts) { scene.add(pt); ticks.push(pt.userData.tick); }
  const flames = []; scene.traverse(o => { if (o.userData.flame) flames.push(o); });
  if (flames.length) ticks.push(t => flames.forEach((f, i) => { const k = 1 + Math.sin(t * 0.3 + i * 1.7) * 0.12 + Math.sin(t * 0.73 + i) * 0.06; f.scale.set(k, 1.1 + (k - 1) * 2, k); }));
  if (st.lamp) { const l = new THREE.PointLight(lin(st.lamp), st.lampI || 1.1, 18, 1.4); l.position.set(0.6, 4, 4); scene.add(l); }
  if (st.env != null) scene.traverse(o => { if (o.material && o.material.isMeshStandardMaterial && !o.userData.sky) o.material.envMapIntensity = st.env; });
  scene.userData.tick = t => { for (const f of ticks) f(t); };
  return scene;
}
function stageCamera() { return new THREE.PerspectiveCamera(38, VW / SH, 0.1, 400); }

// ------------------------------------------------------------------ 3D maps
// Merged geometry per texture bucket (vertex-coloured, planar UVs); dynamic things are separate meshes.
const BUCKET = {
  plain: {}, grass: { tex: 'grass', s: 0.5 }, sand: { tex: 'sand', s: 0.5 }, dirt: { tex: 'dirt', s: 0.5 }, rock: { tex: 'rock', s: 0.45, rough: 0.95 },
  cobble: { tex: 'cobble', s: 1.15 }, plaster: { tex: 'plaster', s: 0.6, rough: 0.95 }, stone: { tex: 'stone', s: 0.7 }, wood: { tex: 'wood', s: 1.2, rough: 0.8 },
  leaves: { tex: 'leaves', s: 1, rough: 0.8 }, bark: { tex: 'bark', s: 1 }, roof: { tex: 'roof', s: 1 }, frond: { tex: 'frond', s: 1, alpha: true, side: THREE.DoubleSide },
  glass: { rough: 0.1, metal: 0.4 }
};
class GeoBuilder {
  constructor() { this.b = {}; this.use('plain'); }
  use(k) { this.cur = this.b[k] || (this.b[k] = { p: [], n: [], c: [], uv: [], s: (BUCKET[k] || {}).s || 1 }); return this; }
  tri(a, b, c, col) {
    const B = this.cur, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const v of [a, b, c]) {
      B.p.push(v[0], v[1], v[2]); B.n.push(nx, ny, nz); B.c.push(col.r, col.g, col.b);
      if (Math.abs(ny) > 0.6) B.uv.push(v[0] * B.s, v[2] * B.s); else if (Math.abs(nx) > Math.abs(nz)) B.uv.push(v[2] * B.s, v[1] * B.s); else B.uv.push(v[0] * B.s, v[1] * B.s);
    }
  }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  box(x0, y0, z0, x1, y1, z1, top, side, bottom = false) {
    const T = lin(top), S = lin(side), S2 = S.clone().multiplyScalar(0.92);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], T);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], S);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], S2);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], S2);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], S2);
  }
  floor(x, z, y, col) { this.quad([x, y, z + 1], [x + 1, y, z + 1], [x + 1, y, z], [x, y, z], lin(col)); }
  prism(x0, z0, x1, z1, y0, h, col) { // gable roof, ridge along x
    const C = lin(col), zm = (z0 + z1) / 2, D = C.clone().multiplyScalar(0.8);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y0 + h, zm], [x0, y0 + h, zm], C);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y0 + h, zm], [x1, y0 + h, zm], D);
    this.tri([x0, y0, z0], [x0, y0, z1], [x0, y0 + h, zm], D); this.tri([x1, y0, z1], [x1, y0, z0], [x1, y0 + h, zm], D);
  }
  // merge any geometry (with its own normals and UVs), placed at x,y,z with scale s and y-rotation ry
  geo(g, x, y, z, s, ry, col, k) {
    if (k === 'leaves' && this.forest && !LOWFX()) return this.forest.clump(x, y, z, s, ry || 0, col);
    const B = k ? this.use(k).cur : this.cur, C = lin(col), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, idx = g.index;
    const sx = Array.isArray(s) ? s[0] : s, sy = Array.isArray(s) ? s[1] : s, sz = Array.isArray(s) ? s[2] : s, cs = Math.cos(ry || 0), sn = Math.sin(ry || 0);
    const cnt = idx ? idx.count : p.count;
    for (let k2 = 0; k2 < cnt; k2++) {
      const i = idx ? idx.getX(k2) : k2;
      const px = p.getX(i) * sx, py = p.getY(i) * sy, pz = p.getZ(i) * sz;
      B.p.push(x + px * cs + pz * sn, y + py, z - px * sn + pz * cs);
      let nx = n.getX(i) / sx, ny = n.getY(i) / sy, nz = n.getZ(i) / sz; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      B.n.push(nx * cs + nz * sn, ny, -nx * sn + nz * cs);
      B.c.push(C.r, C.g, C.b); if (uv) B.uv.push(uv.getX(i), uv.getY(i)); else B.uv.push(0, 0);
    }
    if (k) this.use('plain');
  }
  meshes(scene) {
    for (const [k, B] of Object.entries(this.b)) {
      if (!B.p.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
      const o = BUCKET[k] || {}, m = new THREE.Mesh(g, GFX.mat('#ffffff', { vc: true, tex: o.tex, rough: o.rough, metal: o.metal, alpha: o.alpha, side: o.side }));
      if (k === 'leaves') GFX.windify(m.material, 0.012); if (k === 'frond') GFX.windify(m.material, 0.03);
      m.castShadow = true; m.receiveShadow = true; scene.add(m);
    }
  }
}
// a lumpy mountain cone
GFX.peak = function (v) {
  const key = 'peak' + v; if (this.geos[key]) return this.geos[key];
  const g = new THREE.ConeGeometry(1, 1, 14, 6), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + noise3(x * 3, y * 3, z * 3, v * 2.7) * 0.28; p.setXYZ(i, x * k, y + 0.5 + noise3(x * 5, 1, z * 5, v) * 0.05, z * k); }
  g.computeVertexNormals(); return (this.geos[key] = g);
};
const FLOOR_COL = {
  grass: '#5a9a3a', flowers: '#5a9a3a', forest: '#3a7a2e', tree: '#5a9a3a', mountain: '#5a9a3a', sand: '#e4cc8c', dune: '#dcc080', cactus: '#e4cc8c',
  dmountain: '#e4cc8c', snow: '#c8a65c', snowtree: '#c8a65c', smountain: '#c8a65c', waste: '#d8c088', wmountain: '#d8c088', road: '#c8a878',
  boulder: '#c8a878', riftwall: '#1a0a20', lightbridge: '#1a0a20', icewall: '#c8c8d8', tpath: '#c8b090', counter: '#c8b090', fountain: '#c8b090'
};
const FLOOR_TEX = { sand: 'sand', dune: 'sand', cactus: 'sand', dmountain: 'sand', waste: 'sand', wmountain: 'sand', road: 'dirt', boulder: 'dirt', riftwall: 'rock', lightbridge: 'rock', icewall: 'rock' };
const MOUNTAIN = { mountain: ['#8a7a5a', '#a89a78'], smountain: ['#9a7a52', '#b89a70'], dmountain: ['#b0703a', '#c88a50'], wmountain: ['#8a7a60', '#a89878'] };
const DUNGEON_TEX = { woods: ['grass', 'leaves', 'woods'], cave: ['rock', 'rock', 'cave'], scrub: ['dirt', 'rock', 'scrub'], canyon: ['dirt', 'rock', 'canyon'], theater: ['cobble', 'stone', 'theater'],
  shrine: ['stone', 'stone', 'shrine'], ruins: ['dirt', 'stone', 'canyon'], rift: ['rock', 'rock', 'rift'], ice: ['plain', 'plain', 'shrine'] };
const TOWN_TEX = { town_old: 'grass', town_harbor: 'cobble', town_olive: 'dirt', town_port: 'sand' };
function buildMap3D(map) {
  R3.sweep();
  const B = new GeoBuilder(), scene = new THREE.Scene(), th = map.theme, W = map.w, H = map.h;
  const r = mulberry32(hashStr(map.id + 'x'));
  const dyn = { water: [], crystals: [], portals: [], chests: [], lava: [] };
  const T = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 'void' : map.tiles[y * W + x];
  const jitter = (c, k = 0.06) => { const col = new THREE.Color(c); const f = 1 + (r() - 0.5) * k * 2; return col.multiplyScalar(f).getHex(); };
  const tufts = [];
  // trees merged into the map mesh
  const forest = new Forest(map.type === 'town' ? 0.4 : 0.22), F = (kind, k, tint = 1) => (x, z, s, t, y = 0) => forest.add(kind, x, y, z, s * k, r() * 6.28, tint * (0.85 + r() * 0.3), Math.floor(r() * 3));
  const tree = F('broad', 0.33), umbrella = F('pine', 0.17), cypress = F('cypress', 0.21), olive = F('olive', 0.33), palm = F('palm', 0.2), conifer = F('conifer', 0.21, 1.15), bushy = F('bush', 0.75); B.forest = forest;
  const rockAt = (x, z, s, col) => B.geo(GFX.blob(Math.floor(r() * 4) + 10, 0.35, 1), x, 0.05 * s, z, [s * (0.8 + r() * 0.5), s * (0.5 + r() * 0.3), s * (0.8 + r() * 0.5)], r() * 6, jitter(col, 0.1), 'rock');
  const waterTiles = [], ground = map.type === 'dungeon' ? carvedGround(map) : null, gY = (x, z) => ground ? ground.userData.hAt(x, z) - 0.04 : 0.75; if (ground) scene.add(ground);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = T(x, y), cx = x + 0.5, cz = y + 0.5;
    if (t === 'water' || t === 'dwater' || t === 'brokenbridge' || t === 'bridgeH' || t === 'bridgeV') {
      if (map.type !== 'world') { waterTiles.push([x, y]); B.use('sand').floor(x, y, -0.3, '#7a8a70'); B.use('plain'); }
      if (t === 'bridgeH') { B.use('wood').box(x, -0.05, y + 0.2, x + 1, 0.06, y + 0.8, '#9a6a3a', '#6a4a2a'); for (const z of [y + 0.22, y + 0.78]) B.box(x + 0.45, -0.3, z - 0.04, x + 0.55, 0.3, z + 0.04, '#6a4a2a', '#5a3a1a'); B.use('plain'); }
      if (t === 'bridgeV') { B.use('wood').box(x + 0.2, -0.05, y, x + 0.8, 0.06, y + 1, '#9a6a3a', '#6a4a2a'); B.use('plain'); }
      if (t === 'brokenbridge') { B.use('wood'); B.box(x + 0.15, -0.3, y + 0.1, x + 0.3, 0.2, y + 0.25, '#5a3a1a', '#5a3a1a'); B.box(x + 0.6, -0.3, y + 0.7, x + 0.75, 0.15, y + 0.85, '#5a3a1a', '#5a3a1a'); B.use('plain'); }
      continue;
    }
    if (t === 'lava') { B.floor(x, y, -0.1, '#e04010'); dyn.lava.push([x, y]); continue; }
    if (map.type === 'dungeon') {
      const carved = !!ground;
      const [ft, wt] = DUNGEON_TEX[th.id] || ['dirt', 'rock'];
      if (t === 'dwall' || t === 'dtop' || t === 'void') {
        if (!carved) { B.use(wt).box(x, 0, y, x + 1, 0.75, y + 1, jitter(th.top, 0.1), jitter(th.wall, 0.08)); B.use('plain'); }
        const v = r(), px = x + 0.25 + r() * 0.5, pz = y + 0.25 + r() * 0.5, py = gY(px, pz);
        switch (th.id) {
          case 'woods': if (v < 0.5) conifer(px, pz, 0.85 + r() * 0.5, 0, py); else if (v < 0.62) tree(px, pz, 1.1, 0, py); if (v > 0.3) bushy(x + r(), y + r(), 0.7 + r() * 0.5, 0, py); break;
          case 'cave': if (v < 0.3) B.geo(GFX.peak(Math.floor(r() * 4)), px, py - 0.1, pz, [0.24, 0.5 + r() * 0.8, 0.24], 0, '#56626e', 'rock'); break;
          case 'ice': if (v < 0.35) B.geo(GFX.peak(1), px, py - 0.1, pz, [0.15, 0.6 + r(), 0.15], 0, v < 0.15 ? '#c8f0ff' : '#80b8e8'); break;
          case 'scrub': if (v < 0.22) olive(px, pz, 1.1, 0, py); else if (v < 0.5) bushy(px, pz, 0.7, 0, py); else if (v < 0.62) B.geo(GFX.blob(Math.floor(r() * 4) + 10, 0.35, 1), px, py, pz, [0.3, 0.24, 0.3], r() * 6, '#a89070', 'rock'); break;
          case 'canyon': if (v < 0.3) B.geo(GFX.blob(Math.floor(r() * 4) + 10, 0.35), px, py + 0.2, pz, [0.42, 0.5 + r() * 0.9, 0.42], 0, v < 0.12 ? '#a85a30' : '#c07040', 'rock'); break;
          case 'theater': B.use('stone'); if (v < 0.5) { B.box(x, 0.75, y, x + 1, 1.05, y + 0.5, '#d0bc92', '#c0aa80'); B.box(x, 1.05, y, x + 1, 1.35, y + 0.25, '#dcc8a0', '#ccb890'); }
            if (v > 0.9) { B.geo(new THREE.CylinderGeometry(0.13, 0.15, 1.5, 14), px, 1.5, pz, 1, 0, '#ece0c4', 'stone'); B.box(px - 0.22, 2.25, pz - 0.22, px + 0.22, 2.4, pz + 0.22, '#e0d4b8', '#d0c4a8'); } B.use('plain'); break;
          case 'ruins': if (v < 0.15) { const hh = 0.5 + r() * 1.2; B.use('stone').box(px - 0.15, 0.75, pz - 0.15, px + 0.15, 0.75 + hh, pz + 0.15, '#c09060', '#9a6a40'); B.use('plain'); } break;
          case 'rift': if (v < 0.3) B.geo(new THREE.OctahedronGeometry(0.2, 0), px, py + 0.35, pz, [0.6, 1.5 + r() * 2, 0.6], r() * 3, v < 0.12 ? '#e060ff' : '#7020a0'); break;
          case 'shrine': if (v < 0.12) B.geo(new THREE.CylinderGeometry(0.13, 0.15, 1.3, 14), px, 1.4, pz, 1, 0, '#b0b0bc', 'stone'); break;
        }
        continue;
      }
      if (!carved) { B.use(ft).floor(x, y, 0, jitter(th.floor, 0.08)); B.use('plain'); }
      if (th.id === 'woods' || th.id === 'scrub') tufts.push([cx, cz, th.id === 'woods' ? '#3a5a2a' : '#b8a060']);
      if (t === 'stairsdown') for (let i = 0; i < 4; i++) B.box(x + 0.1, -0.05 - i * 0.12, y + 0.1 + i * 0.2, x + 0.9, 0.0 - i * 0.12, y + 0.3 + i * 0.2, shade(th.floor, -0.2 - i * 0.15), '#000');
      if (t === 'stairsup') { B.use('stone'); for (let i = 0; i < 5; i++) B.box(x + 0.08, 0, y + 0.05 + i * 0.18, x + 0.92, 0.62 - i * 0.12, y + 0.23 + i * 0.18, shade(mixHex(th.floor, '#9a948a', 0.6), 0.1), shade(mixHex(th.floor, '#9a948a', 0.6), -0.1)); B.use('plain'); }
      if (t === 'crystal') { B.box(cx - 0.3, 0, cz - 0.3, cx + 0.3, 0.15, cz + 0.3, '#707080', '#505060'); dyn.crystals.push([cx, cz]); }
      if (t === 'portal') dyn.portals.push([cx, cz]);
      continue;
    }
    if (map.type === 'town') {
      const tt = map.theme, gt = TOWN_TEX[tt.id] || 'cobble';
      if (t === 'ttree') { if (tt.med && (x + y) % 2) cypress(cx, cz, 1.5); else if (tt.med) olive(cx, cz, 1.5); else tree(cx, cz, 1.6, tt.leaf); continue; }
      if (t === 'roof' || t === 'wall' || t === 'window' || t === 'door') continue; // buildings added below (the ground is the terrain mesh)
      if (t !== 'tpath' && gt === 'grass' && t !== 'counter' && t !== 'fountain') tufts.push([cx, cz, shade(tt.ground, 0.1)]);
      if (t === 'tflower') { B.geo(GFX.blob(Math.floor(r() * 4), 0.3), cx, 0.12, cz, [0.32, 0.16, 0.32], 0, '#3a7a30', 'leaves'); for (let i = 0; i < 6; i++) B.geo(GFX.sphere(0.05, 6, 4), x + 0.2 + r() * 0.6, 0.25, y + 0.2 + r() * 0.6, 1, 0, pick2(r, tt.flowers)); }
      if (t === 'counter') { B.use('wood').box(x, 0, y + 0.15, x + 1, 0.55, y + 0.85, '#b07a4a', '#7a4a2a'); B.box(x - 0.02, 0.55, y + 0.1, x + 1.02, 0.6, y + 0.9, '#c08a5a', '#8a5a3a'); B.use('plain'); }
      if (t === 'fountain') { B.use('stone'); B.box(x + 0.05, 0, y + 0.05, x + 0.95, 0.3, y + 0.95, '#c0c0c8', '#a0a0aa'); B.geo(new THREE.CylinderGeometry(0.08, 0.12, 0.6, 12), cx, 0.6, cz, 1, 0, '#d0d0d8', 'stone'); B.geo(new THREE.CylinderGeometry(0.25, 0.15, 0.08, 16), cx, 0.85, cz, 1, 0, '#d0d0d8', 'stone'); B.use('plain'); waterTiles.push([x, y, 0.28, 0.12]); }
      if (t === 'tpath' && (x * 7 + y * 13) % 17 === 0 && T(x + 1, y) !== 'tpath') { const lx = x + 0.92, lz = y + 0.5; B.geo(new THREE.CylinderGeometry(0.025, 0.035, 1.5, 8), lx, 0.75, lz, 1, 0, '#2a2a2e'); B.geo(GFX.rbox(0.14, 0.18, 0.14, 0.02), lx, 1.55, lz, 1, 0, '#ffe0a0'); B.geo(new THREE.ConeGeometry(0.12, 0.1, 4), lx, 1.69, lz, 1, Math.PI / 4, '#2a2a2e'); }
      if (t === 'counter' && r() < 0.5) { B.geo(GFX.lathe('barrel', [[0, 0], [0.28, 0], [0.33, 0.4], [0.28, 0.8], [0, 0.8]], 14), x + 0.5, 0, y - 0.35, 0.5, 0, '#8a5a32', 'wood'); B.use('wood').box(x + 0.6, 0, y + 0.95, x + 0.95, 0.35, y + 1.3, '#a07a4a', '#8a6a3a'); B.use('plain'); }
      if (gt !== 'grass' && t !== 'tpath' && t !== 'counter' && t !== 'fountain' && t !== 'sign' && t !== 'well' && r() < 0.03) B.geo(GFX.blob(12, 0.35, 1), x + 0.5, 0.02, y + 0.5, [0.1, 0.06, 0.08], r() * 6, '#a09a90', 'rock');
      if (t === 'sign') { B.use('wood'); B.box(cx - 0.04, 0, cz - 0.04, cx + 0.04, 0.6, cz + 0.04, '#5a3a1a', '#5a3a1a'); B.box(cx - 0.3, 0.45, cz - 0.05, cx + 0.3, 0.75, cz + 0.05, '#b07a4a', '#8a5a2a'); B.use('plain'); }
      if (t === 'well') { B.use('stone'); B.geo(new THREE.CylinderGeometry(0.32, 0.34, 0.4, 16), cx, 0.2, cz, 1, 0, '#a0a0a8', 'stone'); B.use('wood'); B.box(x + 0.2, 0.4, y + 0.45, x + 0.25, 1.0, y + 0.55, '#5a3a1a', '#5a3a1a'); B.box(x + 0.75, 0.4, y + 0.45, x + 0.8, 1.0, y + 0.55, '#5a3a1a', '#5a3a1a'); B.use('roof'); B.prism(x + 0.1, y + 0.25, x + 0.9, y + 0.75, 1.0, 0.25, '#b05a3a'); B.use('plain'); }
      continue;
    }
    // world map
    const base = FLOOR_COL[t] || '#5a9a3a', ft = FLOOR_TEX[t] || 'grass';
    if (ft === 'grass' && !MOUNTAIN[t]) tufts.push([cx, cz, shade(base, 0.12)]);
    if (MOUNTAIN[t]) { if (LOWFX()) { const [mc] = MOUNTAIN[t]; B.geo(GFX.peak(Math.floor(r() * 4)), cx, 0, cz, [0.75, 1.1 + r() * 0.9, 0.75], r() * 6, mc, 'rock'); } } // sculpted into the terrain by worldScenery
    else if (t === 'forest') { umbrella(x + 0.3, y + 0.35, 1); tree(x + 0.72, y + 0.7, 0.9); if (r() < 0.6) bushy(x + r(), y + r(), 0.5); }
    else if (t === 'tree') tree(cx, cz, 1, '#3a6e2a');
    else if (t === 'snowtree') olive(cx, cz, 1);
    else if (t === 'waste' && r() < 0.08) palm(cx, cz, 1);
    else if (t === 'grass' && r() < 0.05) (r() < 0.5 ? umbrella : cypress)(cx, cz, 0.9);
    else if (t === 'cactus') { B.box(cx - 0.08, 0, cz - 0.08, cx + 0.08, 0.6, cz + 0.08, '#3a8a3a', '#2a6a2a'); B.box(cx + 0.08, 0.25, cz - 0.05, cx + 0.22, 0.32, cz + 0.05, '#3a8a3a', '#2a6a2a'); }
    else if (t === 'dune') B.geo(GFX.blob(3, 0.1), cx, -0.05, cz, [0.55, 0.2, 0.55], 0, '#d8b868', 'sand');
    else if (t === 'flowers') for (let i = 0; i < 5; i++) B.geo(GFX.sphere(0.045, 6, 4), x + 0.15 + r() * 0.7, 0.06, y + 0.15 + r() * 0.7, 1, 0, pick2(r, ['#f0e040', '#f06080', '#ffffff']));
    else if (t === 'boulder') rockAt(cx, cz, 0.45, '#7a7a7e');
    else if (t === 'riftwall') for (let i = 0; i < 3; i++) B.geo(new THREE.OctahedronGeometry(0.15, 0), x + 0.2 + r() * 0.6, 0.5, y + 0.2 + r() * 0.6, [1, 3 + r() * 3, 1], r() * 3, '#9030d0');
    else if (t === 'lightbridge') B.box(x, 0.02, y + 0.25, x + 1, 0.08, y + 0.75, '#e0d0ff', '#a080ff');
  }
  // town buildings: flood-fill roof/wall tiles into rectangles
  if (map.type === 'town') {
    const seen = new Set(), bld = t => t === 'roof' || t === 'wall' || t === 'window' || t === 'door';
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!bld(T(x, y)) || seen.has(y * W + x)) continue;
      let x1 = x; while (bld(T(x1 + 1, y))) x1++;
      let y1 = y; while (bld(T(x, y1 + 1))) y1++;
      for (let yy = y; yy <= y1; yy++) for (let xx = x; xx <= x1; xx++) seen.add(yy * W + xx);
      const th2 = map.theme, wall = th2.wall, roof = th2.roof, door = th2.door || '#6a3a1a';
      const fz = y1 + 0.95; // front face z
      if (th2.med) {
        // whitewashed house: flat roof, parapet, a dome on some, blue door and shutters, flowers
        const hh = 1.8 + ((x * 3 + y) % 3) * 0.35;
        B.use('plaster');
        B.box(x + 0.05, 0, y + 0.2, x1 + 0.95, hh, fz, wall, shade(wall, -0.03));
        B.box(x + 0.02, 0, y + 0.17, x1 + 0.98, 0.14, fz + 0.03, '#c8ccd4', '#b8bcc8'); // painted base
        B.box(x + 0.0, hh, y + 0.15, x1 + 1.0, hh + 0.18, y + 0.27, wall, wall); B.box(x + 0.0, hh, y1 + 0.88, x1 + 1.0, hh + 0.18, y1 + 1.0, wall, wall);
        B.box(x + 0.0, hh, y + 0.15, x + 0.12, hh + 0.18, y1 + 1.0, wall, wall); B.box(x1 + 0.88, hh, y + 0.15, x1 + 1.0, hh + 0.18, y1 + 1.0, wall, wall);
        const dx = (x + x1 + 1) / 2, dz = (y + y1 + 1) / 2;
        if ((x + y) % 3 !== 1) { B.box(dx - 0.6, hh, dz - 0.6, dx + 0.6, hh + 0.3, dz + 0.6, wall, wall); B.use('plain'); B.geo(GFX.sphere(0.62, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), dx, hh + 0.3, dz, [1, 0.9, 1], 0, (x + y) % 2 ? door : '#f8f8f4'); B.geo(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6), dx, hh + 0.95, dz, 1, 0, '#e0e0e0'); }
        else if (x1 > x) { // roof terrace with a little stair
          for (let i = 0; i < 5; i++) B.box(x1 + 0.95, i * hh / 5, y1 - 0.2 + i * 0.12, x1 + 1.3, (i + 1) * hh / 5, y1 + 0.1 + i * 0.12, wall, shade(wall, -0.05));
        }
        B.use('plain');
        for (let xx = x; xx <= x1; xx++) {
          const ft = T(xx, y1);
          if (ft === 'door') {
            B.use('wood').box(xx + 0.24, 0, fz, xx + 0.76, 1.05, fz + 0.05, door, door); B.use('plaster');
            B.box(xx + 0.18, 1.05, fz, xx + 0.82, 1.14, fz + 0.07, shade(wall, -0.05), wall); B.use('plain');
            for (const s of [-1, 1]) { B.geo(GFX.lathe('pot', [[0, 0], [0.09, 0], [0.12, 0.1], [0.13, 0.2], [0.1, 0.24]], 12), xx + 0.5 + s * 0.42, 0, fz + 0.15, 1, 0, '#b8603a', 'plaster'); B.geo(GFX.blob(Math.floor(r() * 4), 0.35), xx + 0.5 + s * 0.42, 0.32, fz + 0.15, 0.14, 0, '#3a7a30', 'leaves'); }
          }
          if (ft === 'window') {
            B.use('glass').box(xx + 0.32, 0.75, fz, xx + 0.68, 1.3, fz + 0.03, '#1a2230', '#1a2230');
            B.use('wood'); for (const s of [0, 1]) B.box(xx + 0.12 + s * 0.56, 0.72, fz, xx + 0.32 + s * 0.56, 1.33, fz + 0.06, door, door);
            B.use('plaster').box(xx + 0.26, 0.68, fz, xx + 0.74, 0.72, fz + 0.12, wall, wall); B.use('plain');
            if (r() < 0.5) B.geo(GFX.blob(Math.floor(r() * 4), 0.4), xx + 0.5, 0.78, fz + 0.12, [0.2, 0.08, 0.08], 0, r() < 0.5 ? '#d8448a' : '#e05a30', 'leaves');
          }
          if (ft === 'roof' && (xx * 7 + y1) % 4 === 0) { B.use('wood').box(xx + 0.32, 1.15, fz, xx + 0.68, 1.5, fz + 0.04, door, door); B.use('plain'); }
        }
        for (let xx = x; xx <= x1; xx++) { // street life along the front wall
          const ft = T(xx, y1), below = T(xx, y1 + 1); if (ft === 'door' || !['tground', 'tflower', 'tpath'].includes(below)) continue;
          const v = r(), px = xx + 0.5, pz = fz + 0.2;
          if (v < 0.25) { B.geo(GFX.lathe('pot', [[0, 0], [0.09, 0], [0.12, 0.1], [0.13, 0.2], [0.1, 0.24]], 12), px - 0.25, 0, pz, 1.3, 0, '#b8603a', 'plaster'); B.geo(GFX.blob(Math.floor(r() * 4), 0.35), px - 0.25, 0.4, pz, 0.18, 0, r() < 0.5 ? '#3a7a30' : '#c02a7a', 'leaves'); }
          else if (v < 0.4) { B.use('wood'); B.box(px - 0.4, 0.22, pz - 0.05, px + 0.4, 0.27, pz + 0.12, '#8a5a32', '#6a4a2a'); B.box(px - 0.4, 0.27, pz - 0.08, px + 0.4, 0.5, pz - 0.04, '#8a5a32', '#6a4a2a'); for (const d of [-0.35, 0.35]) B.box(px + d - 0.03, 0, pz - 0.02, px + d + 0.03, 0.22, pz + 0.1, '#3a3a3a', '#2a2a2a'); B.use('plain'); }
          else if (v < 0.5) { B.geo(GFX.lathe('barrel', [[0, 0], [0.28, 0], [0.33, 0.4], [0.28, 0.8], [0, 0.8]], 14), px + 0.2, 0, pz, 0.45, 0, '#8a5a32', 'wood'); B.geo(GFX.lathe('barrel', [[0, 0], [0.28, 0], [0.33, 0.4], [0.28, 0.8], [0, 0.8]], 14), px - 0.1, 0, pz + 0.05, 0.45, 0, '#7a4a2a', 'wood'); }
        }
        if ((x * 5 + y) % 3 === 0) { // bougainvillea spilling over a corner
          const cxb = (x * 7 + y) % 2 ? x + 0.1 : x1 + 0.9;
          for (let i = 0; i < 5; i++) B.geo(GFX.blob(i % 4, 0.4), cxb + (r() - 0.5) * 0.3, hh - 0.1 - i * 0.28, fz + 0.02, [0.28, 0.22, 0.12], r() * 6, i % 2 ? '#c02a7a' : '#d8448a', 'leaves');
        }
      } else {
        B.use('plaster').box(x + 0.05, 0, y + 0.3, x1 + 0.95, 1.5, y1 + 0.95, wall, wall);
        B.use('roof').prism(x - 0.1, y + 0.1, x1 + 1.1, y1 + 1.15, 1.5, 1.0, roof); B.use('plain');
        for (let xx = x; xx <= x1; xx++) {
          const ft = T(xx, y1);
          if (ft === 'door') { B.use('wood').box(xx + 0.25, 0, y1 + 0.94, xx + 0.75, 0.9, y1 + 1.0, '#6a3a1a', '#6a3a1a'); B.use('plain'); }
          if (ft === 'window') { B.box(xx + 0.25, 0.65, y1 + 0.94, xx + 0.75, 1.1, y1 + 1.0, '#f0d070', '#f0d070'); }
        }
      }
    }
  }
  // world locations: small models on top of their tiles
  if (map.type === 'world') for (const l of map.locs) {
    const cx = l.x + 0.5, cz = l.y + 0.5;
    if (l.id.startsWith('town')) {
      const dome = { town1: '#2a6ab8', town2: '#1e5aa8', town3: '#2a7ab0', town4: '#2a5ac8' }[l.id] || '#2a6ab8';
      for (const [dx, dz, s] of [[-0.2, -0.15, 0.32], [0.22, 0.05, 0.28], [-0.05, 0.28, 0.24], [0.25, -0.25, 0.2]]) {
        B.use('plaster').box(cx + dx - s / 2, 0, cz + dz - s / 2, cx + dx + s / 2, s * 0.9, cz + dz + s / 2, '#f4f2ec', '#e8e6e0'); B.use('plain');
        if (s > 0.25) B.geo(GFX.sphere(s * 0.35, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), cx + dx, s * 0.9, cz + dz, 1, 0, dome);
        B.box(cx + dx - 0.04, 0, cz + dz + s / 2, cx + dx + 0.04, s * 0.45, cz + dz + s / 2 + 0.01, dome, dome);
      }
    } else if (l.id === 'dungeon5') { // the Roman theater: a half ring of tiers
      B.use('stone'); for (let i = 0; i < 9; i++) { const a = Math.PI + i / 8 * Math.PI; for (let k = 0; k < 3; k++) { const rr = 0.25 + k * 0.12, x0 = cx + Math.cos(a) * rr, z0 = cz + Math.sin(a) * rr; B.box(x0 - 0.06, 0, z0 - 0.06, x0 + 0.06, 0.1 + k * 0.1, z0 + 0.06, '#e0d0a8', '#c8b890'); } } B.use('plain');
    }
    else if (l.id === 'secret') { for (const dx of [-0.3, 0.3]) B.geo(new THREE.CylinderGeometry(0.06, 0.07, 0.8, 10), cx + dx, 0.4, cz, 1, 0, '#a0a0b0', 'stone'); B.use('stone').prism(cx - 0.45, cz - 0.25, cx + 0.45, cz + 0.25, 0.8, 0.3, '#808090'); B.use('plain'); }
    else if (l.id === 'dungeon3') { for (const [dx, h] of [[-0.25, 1.2], [0.25, 1.4], [0, 1.8]]) B.geo(GFX.peak(dx > 0 ? 1 : 2), cx + dx, 0, cz - 0.1, [0.22, h, 0.22], 0, '#b0643a', 'rock'); }
    else if (l.id === 'dungeon4') { B.geo(GFX.blob(11, 0.3, 1), cx, 0.1, cz, [0.5, 0.45, 0.4], 0, '#9a8a70', 'rock'); B.box(cx - 0.12, 0, cz + 0.33, cx + 0.12, 0.3, cz + 0.36, '#100804', '#100804'); }
    else if (l.id === 'dungeon1') { for (let i = 0; i < 5; i++) conifer(cx + (r() - 0.5) * 0.7, cz + (r() - 0.5) * 0.5, 1.1); B.box(cx - 0.12, 0, cz + 0.32, cx + 0.12, 0.3, cz + 0.36, '#050505', '#050505'); }
    else { B.geo(GFX.peak(3), cx, 0, cz - 0.1, [0.6, 0.9, 0.6], 0, '#8a8478', 'rock'); B.box(cx - 0.15, 0, cz + 0.32, cx + 0.15, 0.35, cz + 0.36, '#050505', '#050505'); }
  }
  if (map.type === 'world') worldScenery(map, scene, B, r, dyn);
  if (map.type === 'town') townScenery(map, scene, B, r, dyn, forest);
  forest.build(scene);
  B.meshes(scene);
  // grass tufts on grassy tiles
  if (tufts.length) {
    const byCol = {}; for (const t of tufts) (byCol[t[2]] = byCol[t[2]] || []).push(t);
    for (const [col, list] of Object.entries(byCol)) {
      let i = 0; const n = Math.min(9000, list.length * 3);
      scene.add(GFX.grass(n, col, () => { const t = list[i++ % list.length]; return [t[0] + (r() - 0.5) * 0.9, 0, t[1] + (r() - 0.5) * 0.9]; }, map.type === 'world' ? 0.16 : 0.22));
    }
  }
  if (waterTiles.length) {
    const WB = new GeoBuilder();
    for (const [x, y, h = 0, inset = 0] of waterTiles) WB.floor(x + inset, y + inset, h ? h : -0.08, '#ffffff');
    const g = WB.b.plain, geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.p.filter((_, i) => i % 3 !== 1).map(v => v * 0.35), 2));
    dyn.waterMat = waterMaterial(map.type === 'dungeon' ? '#2a4a6a' : '#2a70b8', 1, 0.85);
    dyn.waterMesh = new THREE.Mesh(geo, dyn.waterMat); dyn.waterMesh.receiveShadow = true; scene.add(dyn.waterMesh);
  }
  for (const [cx, cz] of dyn.crystals) { const c = add(scene, new THREE.OctahedronGeometry(0.28, 0), '#60e0ff', cx, 0.7, cz, { emissive: 0x2080a0, rough: 0.15 }); dyn.crystalMeshes = (dyn.crystalMeshes || []).concat(c); const pl = new THREE.PointLight(lin('#60e0ff'), 0.8, 4); pl.position.set(cx, 1.2, cz); scene.add(pl); }
  for (const [cx, cz] of dyn.portals) { const p = add(scene, cyl(0.42, 0.42, 0.05, 20), '#a0f0ff', cx, 0.05, cz, { emissive: 0x4080c0 }); dyn.portalMeshes = (dyn.portalMeshes || []).concat(p); }
  if (map.objs) for (const o of map.objs) if (o.type === 'chest') {
    const g = pivot(scene, o.x + 0.5, 0, o.y + 0.5), wd = M.wood('#a0602a'), gold = GFX.mat('#e0c050', { metal: 0.8, rough: 0.35 });
    mesh(GFX.rbox(0.6, 0.35, 0.4, 0.03), wd, 0, 0.18, 0, 1, g); mesh(GFX.rbox(0.62, 0.05, 0.42, 0.01), gold, 0, 0.3, 0, 1, g);
    const lid = pivot(g, 0, 0.36, -0.2); mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.6, 14, 1, false, 0, Math.PI), wd, 0, 0.0, 0.2, [1, 1, 1], lid).rotation.z = Math.PI / 2;
    mesh(GFX.rbox(0.08, 0.1, 0.03, 0.01), gold, 0, -0.02, 0.41, 1, lid);
    dyn.chests.push({ o, lid });
  }
  // lighting: the sun follows the player so shadows stay sharp near the camera
  const dark = map.type === 'dungeon', stKey = dark ? (DUNGEON_TEX[th.id] || [])[2] || 'cave' : 'grass';
  const st = STAGES[stKey], L = lightScene(scene, dark ? { ...st, li: Math.max(1.2, st.li || 1), hemi: Math.max(0.6, st.hemi || 0.5) } : { ...st, li: 2.3, hemi: 0.55 }, stKey, 10);
  dyn.sun = L.sun; dyn.sunOff = L.sun.position.clone().normalize().multiplyScalar(20);
  if (dark) { dyn.torch = new THREE.PointLight(lin('#ffd8a0'), 1.15, 12, 1.2); scene.add(dyn.torch); }
  const skyc = map.type === 'world' ? '#a8c8e8' : dark ? th.top : '#a8c8e8';
  scene.background = new THREE.Color(skyc);
  scene.fog = map.type === 'world' ? new THREE.Fog(lin(skyc), 16, 32) : dark ? new THREE.Fog(lin(th.top), 9, 18) : null;
  if (st.env != null) scene.traverse(o => { if (o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = st.env; });
  return { scene, dyn };
}

// ------------------------------------------------------------------ world map scenery
// A sculpted landscape under the tiles: grass, dry grass, sand and rock blended smoothly,
// organic coastlines with beaches, a sea with shallows and foam, and landmarks around the coast.
const WCLASS = { grass: 'grass', flowers: 'grass', forest: 'forest', tree: 'grass', snow: 'dry', snowtree: 'dry', sand: 'sand', dune: 'sand', cactus: 'sand',
  waste: 'sand', road: 'dirt', boulder: 'dirt', mountain: 'rock', smountain: 'rock', dmountain: 'rock', wmountain: 'rock', riftwall: 'dirt', lightbridge: 'dirt' };
const WSPLAT = { grass: [[1, 0, 0], '#5c9838'], forest: [[0.85, 0, 0.15], '#3e7a2c'], dry: [[0.7, 0.05, 0.25], '#c2a458'], sand: [[0, 1, 0], '#e2cc94'],
  dirt: [[0.1, 0.25, 0.65], '#b89a70'], rock: [[0.15, 0, 0.85], '#9a8a6a'], water: [[0, 1, 0], '#cdbb8e'] };
function tileField(W, H, get) { // bilinear sampling of per-tile values at tile centres
  return (x, z, out) => {
    const fx = clamp(x - 0.5, -1, W), fz = clamp(z - 0.5, -1, H), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = get(i, j), b = get(i + 1, j), c = get(i, j + 1), d = get(i + 1, j + 1);
    if (typeof a === 'number') return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    for (let k = 0; k < out.length; k++) out[k] = (a[k] * (1 - u) + b[k] * u) * (1 - v) + (c[k] * (1 - u) + d[k] * u) * v;
    return out;
  };
}
const nz2 = (x, z, f = 1, s = 0) => fbm(x * f + 300, z * f + 300, 4096, 2, s);
function worldScenery(map, scene, B, r, dyn) {
  const W = map.w, H = map.h, T = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 'water' : map.tiles[y * W + x];
  const cls = (x, y) => { const t = T(x, y); if (/^(water|dwater|brokenbridge|bridge)/.test(t)) return 'water'; return WCLASS[t] || (/^town|^cave|shrine/.test(t) ? (regionGround(worldZone(x, y)) === 'snow' ? 'dry' : regionGround(worldZone(x, y)) === 'sand' || regionGround(worldZone(x, y)) === 'waste' ? 'sand' : 'grass') : 'grass'); };
  const C = []; for (let y = -1; y <= H; y++) for (let x = -1; x <= W; x++) C[(y + 1) * (W + 2) + x + 1] = cls(x, y);
  const cAt = (i, j) => C[(clamp(j, -1, H) + 1) * (W + 2) + clamp(i, -1, W) + 1];
  const vec = {}; for (const k in WSPLAT) { const c = lin(WSPLAT[k][1]); vec[k] = [...WSPLAT[k][0], c.r, c.g, c.b, k === 'water' ? 0 : 1, k === 'rock' ? 1 : 0]; }
  const field = tileField(W, H, (i, j) => vec[cAt(i, j)]), tmp = new Array(8).fill(0);
  const landAt = (x, z) => { field(x, z, tmp); return tmp[6] + (nz2(x, z, 0.7, 3) - 0.5) * 0.45 * (1 - Math.abs(tmp[6] - 0.5) * 2); };
  const sand = vec.sand, col = new THREE.Color();
  const sample = (x, z) => {
    field(x, z, tmp); const L = tmp[6] + (nz2(x, z, 0.7, 3) - 0.5) * 0.45 * (1 - Math.abs(tmp[6] - 0.5) * 2), rock = tmp[7];
    let h = L > 0.55 ? (nz2(x, z, 0.9, 5) - 0.5) * 0.06 + rock * 0.25 : -0.7 + 0.7 * smooth(0.2, 0.55, L), mt = LOWFX() ? 0 : smooth(0.42, 1.0, rock + (nz2(x, z, 1.1, 21) - 0.5) * 0.25);
    if (mt > 0) { const rg = 1 - Math.abs(fbm(x * 0.55 + 70, z * 0.55 + 70, 4096, 4, 23) - 0.5) * 2, pk = nz2(x, z, 0.33, 27); h += mt * (0.35 + Math.pow(rg, 4) * 1.25 + pk * 0.9 + (nz2(x, z, 3.1, 29) - 0.5) * 0.3); }
    const beach = smooth(0.85, 0.55, L) * (1 - rock); // sandy band along the coast
    const s = [tmp[0], tmp[1], tmp[2]].map((v, k) => v + (sand[k] - v) * beach);
    col.setRGB(tmp[3], tmp[4], tmp[5]).lerp(new THREE.Color(sand[3], sand[4], sand[5]), beach); if (mt > 0) col.multiplyScalar(0.8 + Math.min(1, h * 0.45) * 0.55);
    const mead = nz2(x, z, 0.09, 9), dryp = nz2(x, z, 0.21, 11); // meadows: darker lush hollows and sun-dried patches
    col.multiplyScalar(0.78 + mead * 0.4).lerp(lin('#b8a85a'), smooth(0.6, 0.85, dryp) * 0.35 * tmp[0]);
    return { h, s, c: col };
  };
  scene.add(GFX.terrain(-1, -1, W + 1, H + 1, LOWFX() ? 3 : 4, sample, GFX.splatMat(['grass', 'sand', 'rock'], [1, 1.2, 0.8], true)));
  const sea = GFX.sea(-40, -40, W + 40, H + 40, 1.5, (x, z) => (x < -0.5 || z < -0.5 || x > W + 0.5 || z > H + 0.5) ? 0 : landAt(x, z));
  scene.add(sea);
  // landmarks
  const land = (x, y) => cls(x, y) !== 'water' && cls(x, y) !== 'rock', far = (list, x, y, d) => list.every(([a, b]) => Math.hypot(a - x, b - y) >= d);
  const busy = (x, y) => map.locs.some(l => Math.abs(l.x - x) + Math.abs(l.y - y) < 4) || map.gates.some(g => Math.abs(g.x - x) + Math.abs(g.y - y) < 4);
  const put = (o, x, y, s, ry = r() * 6.28) => { o.position.set(x + 0.5, 0, y + 0.5); o.scale.setScalar(s); o.rotation.y = ry; castShadows(o); scene.add(o); return o; };
  const coastal = [], dryspots = [], sea0 = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (land(x, y) && !busy(x, y)) { let w = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (cls(x + dx, y + dy) === 'water') w++; if (w >= 4) coastal.push([x, y]); }
    if (cls(x, y) === 'dry' && !busy(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => cls(x + dx, y + dy) === 'rock')) dryspots.push([x, y]);
    let open = true; for (let dy = -3; dy <= 3 && open; dy++) for (let dx = -3; dx <= 3; dx++) if (cls(x + dx, y + dy) !== 'water') { open = false; break; }
    if (open) sea0.push([x, y]);
  }
  const pick = (list, n, d) => { const out = []; for (let k = 0; k < 400 && out.length < n && list.length; k++) { const p = list[Math.floor(r() * list.length)]; if (far(out, p[0], p[1], d)) out.push(p); } return out; };
  const ticks = dyn.ticks = dyn.ticks || [];
  for (const [x, y] of pick(coastal, 3, 18)) { put(PROPS.lighthouse(r), x, y, 0.32); const gl = GFX.gulls(5, x + 0.5, 2.6, y + 0.5, 1.6, r); gl.scale.setScalar(1); scene.add(gl); ticks.push(gl.userData.tick); }
  const mills = []; for (const [x, y] of pick(dryspots, 4, 6)) mills.push(put(PROPS.windmill(r), x, y, 0.3, Math.PI * 0.1));
  ticks.push(t => mills.forEach((m, i) => m.traverse(o => { if (o.userData.spin) o.rotation.z = t * 0.02 + i; })));
  const boats = pick(sea0, 7, 8).map(([x, y]) => { const b = put(PROPS.sailboat(r), x, y, 0.3); b.position.y = -0.12; return b; });
  ticks.push(t => boats.forEach((b, i) => { const k = b.userData.bob; b.position.y = -0.12 + Math.sin(t * 0.04 + k) * 0.03; b.rotation.z = Math.sin(t * 0.03 + k) * 0.06; b.rotation.x = Math.sin(t * 0.025 + k * 2) * 0.04; }));
  for (const l of map.locs) if (/^town/.test(l.id)) { // a chapel beside every village
    for (const [dx, dy] of [[2, -1], [-2, -1], [2, 1], [-2, 1]]) { const x = l.x + dx, y = l.y + dy; if (land(x, y) && T(x, y) !== 'road') { put(PROPS.chapel(r), x, y, 0.16, 0); break; } }
  }
}

// ------------------------------------------------------------------ village scenery
// The ground is one blended surface (paving, grass, dirt). The village continues beyond the
// playable square: more houses on the slopes, a church with a bell tower, windmills, and the
// sea with a lighthouse and boats for the harbour towns. Market stalls get striped awnings.
function townScenery(map, scene, B, r, dyn, forest) {
  const W = map.w, H = map.h, th = map.theme, gt = TOWN_TEX[th.id] || 'cobble', seaSide = th.id === 'town_harbor' || th.id === 'town_port';
  const T = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 'out' : map.tiles[y * W + x];
  const g0 = lin(th.ground), gPath = lin('#dcccb0'), gDirt = lin(mixHex(th.ground, '#8a7a5a', 0.5));
  const vecOf = t => t === 'tpath' ? [0, 1, 0, gPath] : t === 'ttree' || t === 'out' ? [0.45, 0, 0.55, gDirt] : (t === 'counter' || t === 'fountain' || t === 'well' || t === 'sign') ? [0.2, 0.8, 0, gPath] : [1, 0, 0, g0];
  const V = []; for (let y = -1; y <= H; y++) for (let x = -1; x <= W; x++) { const v = vecOf(T(x, y)); V.push([v[0], v[1], v[2], v[3].r, v[3].g, v[3].b]); }
  const field = tileField(W, H, (i, j) => V[(clamp(j, -1, H) + 1) * (W + 2) + clamp(i, -1, W) + 1]), tmp = new Array(6).fill(0), col = new THREE.Color();
  const outside = (x, z) => Math.max(0, -z, z - H, -x, x - W);
  const coastZ = -9 + (nz2(0, 0) - 0.5) * 2;
  const landAt = (x, z) => seaSide ? smooth(coastZ - 1.5, coastZ + 1.5, z + (nz2(x, z, 0.3, 4) - 0.5) * 3) : 1;
  const hAt = (x, z) => { const o = outside(x, z), L = landAt(x, z); if (L < 1) return -0.7 + 0.7 * smooth(0.2, 0.6, L) + (seaSide ? 0 : 0); return smooth(1, 12, o) * (seaSide ? 1.2 : 3.2) * (0.6 + nz2(x, z, 0.15, 6) * 0.8); };
  const sample = (x, z) => {
    field(x, z, tmp); const L = landAt(x, z), beach = seaSide ? smooth(0.95, 0.6, L) : 0;
    const s = [tmp[0] * (1 - beach), tmp[1] * (1 - beach), tmp[2] * (1 - beach) + beach];
    col.setRGB(tmp[3], tmp[4], tmp[5]).lerp(lin('#d8c08a'), beach).multiplyScalar(0.9 + nz2(x, z, 0.2, 9) * 0.2);
    return { h: hAt(x, z), s, c: col };
  };
  scene.add(GFX.terrain(-18, -26, W + 18, H + 6, 2, sample, GFX.splatMat([gt, 'cobble', 'dirt'], [gt === 'cobble' ? 2 : 1.4, 2, 1.2], false)));
  if (seaSide) scene.add(GFX.sea(-60, -80, W + 60, -2, 1.2, (x, z) => landAt(x, z)));
  const ticks = dyn.ticks = dyn.ticks || [], put = (o, x, z, s = 1, ry = 0) => { o.position.set(x, hAt(x, z), z); o.scale.setScalar(s); o.rotation.y = ry; castShadows(o); scene.add(o); return o; };
  // houses beyond the edges (merged into the map mesh)
  const wall = th.wall, door = th.door || '#2a6ab8';
  const house = (x, z, w, d, hh) => {
    const y = hAt(x, z) - 0.2;
    B.use('plaster'); B.box(x - w / 2, y, z - d / 2, x + w / 2, y + hh, z + d / 2, wall, shade(wall, -0.04));
    B.box(x - w / 2 - 0.02, y + hh, z - d / 2 - 0.02, x + w / 2 + 0.02, y + hh + 0.15, z + d / 2 + 0.02, wall, wall);
    if (r() < 0.5) { B.box(x - w / 4, y + hh, z - d / 4, x + w / 4 + 0.2, y + hh + 0.9, z + d / 4, wall, shade(wall, -0.04)); }
    B.use('wood'); B.box(x - 0.2, y, z + d / 2, x + 0.2, y + 0.95, z + d / 2 + 0.04, door, door);
    for (const s of [-1, 1]) if (w > 1.4) B.box(x + s * w / 3 - 0.18, y + 0.9, z + d / 2, x + s * w / 3 + 0.18, y + 1.35, z + d / 2 + 0.04, door, door);
    B.use('plain'); if (r() < 0.3) B.geo(GFX.sphere(0.45, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), x, y + hh + 0.15, z, 1, 0, door);
  };
  const spots = [];
  for (let k = 0; k < 60; k++) {
    const side = k % 3, x = side === 0 ? -3 - r() * 13 : side === 1 ? W + 3 + r() * 13 : -4 + r() * (W + 8), z = side === 2 ? (seaSide ? -4.5 - r() * 2 : -4 - r() * 18) : -14 + r() * (H + 12);
    if (seaSide && landAt(x, z) < 1) continue;
    if (spots.some(([a, b]) => Math.abs(a - x) < 2.4 && Math.abs(b - z) < 2.2)) continue;
    spots.push([x, z]); house(x, z, 1.4 + r() * 1.6, 1.4 + r(), 1.5 + r() * 1.5);
  }
  for (let k = 0; k < 40; k++) { const x = -16 + r() * (W + 32), z = -24 + r() * (H + 26); if (outside(x, z) < 1.5 || (seaSide && landAt(x, z) < 1) || spots.some(([a, b]) => Math.hypot(a - x, b - z) < 1.6)) continue; const y = hAt(x, z); forest.add(r() < 0.55 ? 'cypress' : r() < 0.6 ? 'olive' : 'pine', x, y - 0.05, z, 0.55 + r() * 0.25, r() * 6); }
  put(PROPS.chapel(r, door), W / 2 + 0.5, seaSide ? -4.5 : -5.5, 0.9, 0);
  if (!seaSide) { const mills = [put(PROPS.windmill(r), -6, -9, 0.9, 0.3), put(PROPS.windmill(r), W + 6, -10, 0.9, -0.3)]; ticks.push(t => mills.forEach((m, i) => m.traverse(o => { if (o.userData.spin) o.rotation.z = t * 0.02 + i; }))); }
  else {
    put(PROPS.lighthouse(r), W + 8, coastZ - 1, 0.9, 0).position.y = -0.2;
    const boats = [[-4, -16], [8, -20], [20, -15], [30, -24]].map(([x, z]) => { const b = put(PROPS.sailboat(r), x, z, 0.9, r() * 6); b.position.y = -0.12; return b; });
    ticks.push(t => boats.forEach(b => { const k = b.userData.bob; b.position.y = -0.12 + Math.sin(t * 0.04 + k) * 0.05; b.rotation.z = Math.sin(t * 0.03 + k) * 0.06; }));
    const gl = GFX.gulls(6, W / 2, 6, -10, 7, r); scene.add(gl); ticks.push(gl.userData.tick);
  }
  // market stalls over the counters
  const awn = ['#2a6ab8', '#c83a30', '#3a8a4a', '#d8a020'];
  let si = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (T(x, y) === 'counter' && T(x - 1, y) !== 'counter') {
    let x1 = x; while (T(x1 + 1, y) === 'counter') x1++;
    const st = PROPS.stall(r, awn[si++ % awn.length]); st.position.set((x + x1 + 1) / 2, 0, y + 0.5); st.scale.set((x1 - x + 1) / 2.6, 0.95, 0.75); castShadows(st); scene.add(st);
  }
  // strings of lights across the square
  const bulbs = [];
  for (const [ax, az, bx, bz] of [[6.6, 4.95, 17.4, 4.95], [6.6, 11.95, 17.4, 11.95]]) {
    const pts = []; for (let i = 0; i <= 24; i++) { const k = i / 24, x = ax + (bx - ax) * k, z = az + (bz - az) * k, y = 2.5 - Math.sin(k * Math.PI) * 0.45; pts.push(new THREE.Vector3(x, y, z)); if (i % 2) bulbs.push([x, y - 0.06, z]); }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: lin('#2a2a2a') })));
  }
  const bm = new THREE.InstancedMesh(GFX.sphere(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: lin('#ffd890') }), bulbs.length), o = new THREE.Object3D();
  bulbs.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.updateMatrix(); bm.setMatrixAt(i, o.matrix); bm.setColorAt(i, lin(['#ffd890', '#ff9a6a', '#a0d8ff', '#fff0a0'][i % 4])); });
  scene.add(bm);
}

// Field renderer: holds the 3D version of the current map and the people on it.
const Field3D = {
  map: null, scene: null, cam: null, people: new Map(),
  sync(field) {
    const m = field.map;
    if (this.map !== m || this.gateKey !== this.gates(m)) {
      this.map = m; this.gateKey = this.gates(m);
      const built = buildMap3D(m); this.scene = built.scene; this.dyn = built.dyn; this.people = new Map(); this.boss = null;
      this.cam = new THREE.PerspectiveCamera(m.type === 'world' ? 40 : 34, VW / SH, 0.1, 400);
      this.camPos = null;
    }
  },
  gates(m) { return m.type === 'world' ? m.gates.map(g => m.tiles[g.y * m.w + g.x]).join() : ''; },
  person(key, look, castId, job) {
    let p = this.people.get(key);
    if (!p) { p = buildCharacter(look, castId, job, key === 'player' ? 0 : 1); p.scale.setScalar(0.5); this.scene.add(p); this.people.set(key, p); }
    p.userData.seen = true; return p;
  },
  draw(field) {
    if (!R3.ok) return;
    this.sync(field);
    const m = field.map, t = G.frame;
    for (const p of this.people.values()) p.userData.seen = false;
    const facing = { down: 0, up: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
    // player
    const lead = S.party[0], pl = this.person('player', CAST[lead].look, lead, CAST[lead].job);
    const px = field.px + field.mx / 16 + 0.5, pz = field.py + field.my / 16 + 0.5;
    pl.position.set(px, 0, pz); pl.rotation.y = facing[field.dir];
    poseCharacter(pl, field.moving ? 'walk' : 'stand', field.moving ? field.walkF * 4 + (8 - field.moving) : t);
    if (m.type === 'world') pl.scale.setScalar(0.42); else pl.scale.setScalar(0.5);
    for (const n of field.npcs) {
      const look = n.cast ? CAST[n.cast].look : n.look; if (!look) continue;
      const np = this.person(n, look, n.cast, null);
      np.position.set(n.x + n.ox / 16 + 0.5, 0, n.y + n.oy / 16 + 0.5); np.rotation.y = facing[n.dir] || 0;
      poseCharacter(np, n.mv ? 'walk' : 'stand', n.mv ? t * 1.5 : t + n.x * 37);
    }
    if (m.objs) for (const o of m.objs) if (o.type === 'boss') {
      const bl = DUNGEONS[m.dungeon].bossLook;
      if (!this.boss) {
        this.boss = bl.cast ? buildCharacter(CAST[bl.cast].look, bl.cast, null) : buildMonster(bl.kind, bl.pal, bl.form);
        this.boss.scale.setScalar(bl.cast ? 0.6 : 0.8); this.scene.add(this.boss);
      }
      this.boss.position.set(o.x + 0.5, 0, o.y + 0.5); this.boss.userData.seen = true;
      if (bl.cast) poseCharacter(this.boss, 'idle', t); else animateMonster(this.boss, t);
    }
    if (this.boss && !this.boss.userData.seen) { this.scene.remove(this.boss); this.boss = null; }
    for (const [k, p] of this.people) if (!p.userData.seen && p !== this.boss) { this.scene.remove(p); this.people.delete(k); }
    // dynamic bits
    const d = this.dyn;
    if (d.crystalMeshes) for (const c of d.crystalMeshes) { c.rotation.y = t * 0.03; c.position.y = 0.75 + Math.sin(t * 0.05) * 0.1; }
    if (d.portalMeshes) for (const p of d.portalMeshes) p.scale.setScalar(1 + Math.sin(t * 0.1) * 0.08);
    if (d.waterMat) d.waterMat.map.offset.set(t * 0.0008, t * 0.0004);
    for (const c of d.chests) c.lid.rotation.x = S.flags[c.o.key] ? -1.9 : 0;
    if (d.torch) d.torch.position.set(px, 1.6, pz + 0.3);
    if (d.ticks) for (const f of d.ticks) f(t);
    cullBlocks(this.scene, px, pz - 4, m.type === 'world' ? 17 : 22);
    if (d.sun) { d.sun.position.set(px + d.sunOff.x, d.sunOff.y, pz + d.sunOff.z); d.sun.target.position.set(px, 0, pz); d.sun.target.updateMatrixWorld(); }
    // camera: FF-style fixed angle that follows the player
    const off = m.type === 'world' ? [0, 7.4, 8.6] : m.type === 'town' ? [0, 5.4, 9.4] : [0, 7.6, 5.6];
    const want = new THREE.Vector3(px + off[0], off[1], pz + off[2]);
    if (m.type !== 'world') { want.x = clamp(want.x, 5.5, Math.max(5.5, m.w - 5.5)); want.z = clamp(want.z, off[2] + 3, Math.max(off[2] + 3, m.h + off[2] - 4.2)); }
    if (!this.camPos) this.camPos = want.clone(); else this.camPos.lerp(want, 0.15);
    this.cam.position.copy(this.camPos);
    this.cam.lookAt(this.camPos.x - off[0], 0.4, this.camPos.z - off[2] * 0.98);
    this.scene.userData.focus = { d: this.cam.position.distanceTo(new THREE.Vector3(px, 0.4, pz)), range: 2.6, k: 0.85 };
    R3.render(this.scene, this.cam);
  },
  screenOf(x, y, h = 1.2) { return R3.project(new THREE.Vector3(x + 0.5, h, y + 0.5), this.cam); }
};

// A simple stage with characters for the title screen and cutscenes.
class StageView {
  constructor(key) { this.key = key; this.scene = buildStage(key); this.cam = stageCamera(); this.actors = []; this.t = 0; this.speaker = null; }
  addActor(id) {
    if (this.actors.some(a => a.id === id) || !CAST[id]) return;
    const villain = id.startsWith('villain');
    const m = buildCharacter(CAST[id].look, id, CAST[id].job);
    this.scene.add(m); this.actors.push({ id, m, villain });
    const heroes = this.actors.filter(a => !a.villain), vs = this.actors.filter(a => a.villain);
    heroes.forEach((a, i) => { a.m.position.set(0.9 + i * 1.1, 0, 0.2 - i * 0.35); a.m.rotation.y = -0.55; });
    vs.forEach((a, i) => { a.m.position.set(-1.6 - i * 1.3, 0, -0.2 - i * 0.3); a.m.rotation.y = 0.55; a.m.scale.setScalar(1.05); });
  }
  draw(orbit = true) {
    this.t++;
    for (const a of this.actors) poseCharacter(a.m, a.id === this.speaker ? 'talk' : 'idle', this.t + a.m.position.z * 20);
    const ang = orbit ? Math.sin(this.t * 0.003) * 0.5 : 0;
    const cx = this.actors.length ? this.actors.reduce((a, b) => a + b.m.position.x, 0) / this.actors.length : 0;
    const sp = this.actors.find(a => a.id === this.speaker), sx = sp ? cx + (sp.m.position.x - cx) * 0.6 : cx, R = sp ? 5.4 : 6.6; this.px = this.px == null ? sx : this.px + (sx - this.px) * 0.05; this.pr = this.pr == null ? R : this.pr + (R - this.pr) * 0.04;
    this.cam.position.set(this.px + Math.sin(ang) * this.pr, 1.55, Math.cos(ang) * this.pr);
    this.cam.lookAt(this.px, 1.12, 0); this.scene.userData.focus = { d: this.pr, range: 1.4, k: 0.9 };
    if (this.shot) { const { p, l } = this.shot, s = Math.sin(this.t * 0.004) * 0.35; this.cam.position.set(p[0] + s, p[1] + s * 0.15, p[2]); this.cam.lookAt(l[0] + s * 0.3, l[1], l[2]); this.scene.userData.focus = null; } // fixed framing for the title screen
    R3.render(this.scene, this.cam);
  }
}

// Headshot portraits rendered from the 3D model (used when no photo is supplied).
const Portraits = {
  cache: {},
  get(id) {
    if (this.cache[id]) return this.cache[id];
    if (!R3.ok || !CAST[id]) return null;
    if (!this.r) {
      this.cv = mkCanvas(160, 160);
      this.r = new THREE.WebGLRenderer({ canvas: this.cv, antialias: true, preserveDrawingBuffer: true });
      this.r.outputEncoding = THREE.sRGBEncoding; this.r.toneMapping = THREE.ACESFilmicToneMapping;
      this.r.setPixelRatio(1); this.r.setSize(160, 160, false);
      this.scene = new THREE.Scene();
      this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404060, 1.1));
      const l = new THREE.DirectionalLight(0xfff0e0, 2.2); l.position.set(2, 3, 4); this.scene.add(l);
      const rim = new THREE.DirectionalLight(0x8090ff, 1.2); rim.position.set(-3, 2, -3); this.scene.add(rim);
      this.cam = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
    }
    const c = CAST[id], m = buildCharacter(c.look, id, null);
    poseCharacter(m, 'stand', 0); m.rotation.y = -0.3;
    this.scene.add(m);
    const bg = mkCanvas(2, 128), g = bg.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
    const dark = id.startsWith('villain'); gr.addColorStop(0, dark ? '#401020' : '#3060c0'); gr.addColorStop(1, dark ? '#100008' : '#0a1440');
    g.fillStyle = gr; g.fillRect(0, 0, 2, 128);
    const bt = new THREE.CanvasTexture(bg); bt.encoding = THREE.sRGBEncoding; this.scene.background = bt;
    const ey = m.userData.B.eyeY; this.cam.position.set(-0.25, ey + 0.02, 1.02); this.cam.lookAt(0, ey - 0.05, 0);
    this.r.render(this.scene, this.cam);
    this.scene.remove(m);
    const out = mkCanvas(160, 160); out.getContext('2d').drawImage(this.cv, 0, 0);
    return (this.cache[id] = out);
  }
};
