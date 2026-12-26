// People: skinned anatomical bodies with sculpted faces, layered clothing cut from the body surface,
// strand-card hair, wet eyes, and a pose system that blends between states.
// The bodies come from js/data/human.js (made by tools/build_human.py); costumes come from the `look`
// fields in js/data/cast.js. Everyone faces +z with their feet at y = 0 and is about 2.1 units tall.
'use strict';

const HUMAN = {
  D: null, bodies: {}, looks: {}, bone: {},
  // which sculpted body each cast member uses; everyone else gets 'man', 'woman' or 'oldman'
  castBody: { hero1: 'terry', hero2: 'ryu', hero3: 'barret', villain1: 'sephiroth', villain2: 'rufus', villain3: 'kyo', villain4: 'stranger', villain5: 'viper', villain6: 'cartographer', aeris: 'aeris', father: 'oldman' },
  data() {
    if (this.D) return this.D;
    const H = window.HUMAN_DATA, dec = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };
    const D = this.D = { nv: H.nv, bones: H.bones, parents: H.parents, src: dec(H.src, Uint16Array), uv: dec(H.uv, Uint16Array), fuv: dec(H.fuv, Uint16Array), tri: H.tri.map(t => dec(t, Uint16Array)), skin: dec(H.skin, Uint8Array), weight: dec(H.weight, Uint8Array), mask: dec(H.mask, Uint8Array), morphs: {} };
    D.nr = D.src.length;
    H.bones.forEach((b, i) => { this.bone[b] = i; });
    for (const k in H.morphs) { const m = H.morphs[k], q = dec(m.d, Int16Array), f = new Float32Array(D.nv * 3); dec(m.i, Uint16Array).forEach((v, i) => { for (let a = 0; a < 3; a++) f[v * 3 + a] = q[i * 3 + a] / 32767 * m.lim; }); D.morphs[k] = f; }
    // body triangles by source vertex, and the vertex graph for smoothing
    const t = D.tri[0]; D.st = new Uint16Array(t.length); for (let i = 0; i < t.length; i++) D.st[i] = D.src[t[i]];
    const nb = Array.from({ length: D.nv }, () => new Set()); for (let i = 0; i < D.st.length; i += 3) for (let k = 0; k < 3; k++) { const a = D.st[i + k], b = D.st[i + (k + 1) % 3]; nb[a].add(b); nb[b].add(a); }
    D.nbO = new Uint32Array(D.nv + 1); const l = []; nb.forEach((s, i) => { D.nbO[i] = l.length; for (const x of s) l.push(x); }); D.nbO[D.nv] = l.length; D.nb = Uint16Array.from(l);
    D.map = new THREE.Texture(); D.map.flipY = true; D.map.anisotropy = 8; const im = new Image(); im.onload = () => { D.map.image = im; D.map.needsUpdate = true; }; im.src = H.map; D.mapImg = im;
    // per-vertex limb membership
    const G = n => H.bones.map((b, i) => (n.test(b) ? i : -1)).filter(i => i >= 0), W = set => { const f = new Float32Array(D.nv), s = new Set(set); for (let v = 0; v < D.nv; v++) for (let k = 0; k < 4; k++) if (s.has(D.skin[v * 4 + k])) f[v] += D.weight[v * 4 + k] / 255; return f; };
    D.armW = W(G(/^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/)); D.legW = W(G(/^(thigh|calf|foot|ball)/)); D.headW = W(G(/^head/)); D.neckW = W(G(/^neck/)); D.footW = W(G(/^(foot|ball)/)); D.handW = W(G(/^(hand|index|middle|ring|pinky|thumb)/)); D.fingW = W(G(/_(02|03)_/));
    return D;
  },
  // a sculpted body with everything the tailoring needs to measure
  body(key) {
    if (this.bodies[key]) return this.bodies[key];
    const D = this.data(), s = window.HUMAN_DATA.bodies[key], b = atob(s.p), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    const q = new Int16Array(u.buffer), P = new Float32Array(D.nv * 3); for (let i = 0; i < P.length; i++) P[i] = q[i] / 32767 * s.lim;
    const B = { key, P, J: s.j, h: s.h, eyes: s.eyes, female: s.female }; B.N = this.normals(P, D.st, D.nv);
    const j = n => { const i = this.bone[n] * 3; return [s.j[i], s.j[i + 1], s.j[i + 2]]; }; B.j = j;
    // position along the arm (0 shoulder, 1 elbow, 2 wrist, 3 fingertips) and height along the leg
    B.armT = new Float32Array(D.nv);
    for (let v = 0; v < D.nv; v++) {
      const S = P[v * 3] > 0 ? '_l' : '_r', p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], a = j('upperarm' + S), c = j('lowerarm' + S), d = j('hand' + S), e = j('middle_03' + S);
      const pr = (o, w) => { const dx = [w[0] - o[0], w[1] - o[1], w[2] - o[2]], L = dx[0] ** 2 + dx[1] ** 2 + dx[2] ** 2; return ((p[0] - o[0]) * dx[0] + (p[1] - o[1]) * dx[1] + (p[2] - o[2]) * dx[2]) / L; };
      const t1 = pr(a, c), t2 = pr(c, d), t3 = pr(d, e); B.armT[v] = t3 > 0 && t2 > 0.6 ? 2 + t3 : t2 > 0 && t1 > 0.75 ? 1 + t2 : t1;
    }
    let cr = 9; for (let v = 0; v < 13380 && v < D.nv; v++) if (Math.abs(P[v * 3]) < 0.006 && D.headW[v] < 0.1 && D.armW[v] < 0.1) cr = Math.min(cr, P[v * 3 + 1]);
    B.crotch = cr; B.waist = j('pelvis')[1] + 0.075; B.neckY = j('neck_01')[1]; B.ankle = j('foot_l')[1]; B.knee = j('calf_l')[1]; B.eyeY = s.eyes[1];
    // head as a radius map around its centre: hats, hair and glasses sit on it
    const hc = B.hc = [0, B.eyeY + 0.045, j('head')[2] + 0.012]; B.HU = 64; B.HV = 40; const R = B.hr = new Float32Array(65 * 41);
    for (let v = 0; v < D.nv; v++) { if (D.headW[v] < 0.5) continue; const x = P[v * 3], y = P[v * 3 + 1] - hc[1], z = P[v * 3 + 2] - hc[2], r = Math.hypot(x, y, z); if (Math.abs(Math.abs(x) - 0.09) < 0.03 && y > -0.12 && y < 0.03 && z < 0.03 && r > 0.108 && Math.abs(x) > 0.088) continue; // (skip the ears)
      const a = (Math.atan2(x, z) / Math.PI / 2 + 0.5) * 64, t = Math.acos(clamp(y / r, -1, 1)) / Math.PI * 40; for (let i = -2; i <= 2; i++) for (let k = -1; k <= 1; k++) { const jj = clamp(Math.round(t) + k, 0, 40), ii = ((Math.round(a) + i) % 64 + 64) % 64; R[jj * 65 + ii] = Math.max(R[jj * 65 + ii], r); } }
    for (let it = 0; it < 6; it++) { const o = R.slice(); for (let y = 0; y <= 40; y++) for (let x = 0; x < 64; x++) { let s2 = 0, n = 0; for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const yy = y + dy; if (yy < 0 || yy > 40) continue; const w = o[yy * 65 + (x + dx + 64) % 64]; if (w > 0) { s2 += w; n++; } } if (n) R[y * 65 + x] = s2 / n; } }
    for (let y = 0; y <= 40; y++) R[y * 65 + 64] = R[y * 65];
    B.headR = (az, th) => { const a = ((az / Math.PI / 2 + 0.5) % 1 + 1) % 1 * 64, t = clamp(th / Math.PI * 40, 0, 39.999), x0 = Math.floor(a), y0 = Math.floor(t), fx = a - x0, fy = t - y0, x1 = x0 + 1; const g = (x, y) => R[y * 65 + x] || 0.11; return (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x1, y0 + 1) * fx) * fy; };
    // torso cross-section (half widths by height, without the arms) for skirts, coats and long hair
    B.sec = []; for (let i = 0; i < 44; i++) B.sec.push([0, -9, 9]);
    for (let v = 0; v < D.nv; v++) { if (D.armW[v] > 0.35 || D.headW[v] > 0.4) continue; const i = Math.round(P[v * 3 + 1] / 0.05); for (let k = i - 1; k <= i + 1; k++) if (B.sec[k]) { const c = B.sec[k]; c[0] = Math.max(c[0], Math.abs(P[v * 3])); c[1] = Math.max(c[1], P[v * 3 + 2]); c[2] = Math.min(c[2], P[v * 3 + 2]); } }
    B.section = y => { const t = clamp(y / 0.05, 0, 42.99), i = Math.floor(t), f = t - i, a = B.sec[i], b2 = B.sec[i + 1]; return [0, 1, 2].map(k => a[k] + (b2[k] - a[k]) * f); };
    return (this.bodies[key] = B);
  },
  normals(P, idx, n) {
    const N = new Float32Array(n * 3);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const k of [a, b, c]) { N[k] += x; N[k + 1] += y; N[k + 2] += z; }
    }
    for (let i = 0; i < n * 3; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
    return N;
  }
};

// ------------------------------------------------------------------ materials
// Detail textures: height maps used for bump (skin pores, weave, twill, leather grain, cloth creases).
const HTEX = {
  pores(N = 512) { const r = mulberry32(5), h = new Float32Array(N * N).fill(0.7); for (let i = 0; i < 9000; i++) { const x = r() * N, y = r() * N, s = 0.8 + r() * 1.3; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const X = (Math.floor(x) + a + N) % N, Y = (Math.floor(y) + b + N) % N, d = Math.hypot(a, b) / s; if (d < 2.2) h[Y * N + X] -= 0.28 * Math.exp(-d * d); } }
    return paintPixels(N, (x, y) => { const f = fbm(x / N * 6, y / N * 6, 6, 4, 31), g = fbm(x / N * 40, y / N * 40, 40, 2, 33); return [0.5 + (f - 0.5) * 0.9, clamp(h[y * N + x] + (g - 0.5) * 0.2, 0, 1), clamp(0.35 + g * 0.7 + (hash2(x, y, 3) - 0.5) * 0.7, 0, 1)]; }); },
  weave(N = 256) { return paintPixels(N, (x, y) => { const p = 8, a = Math.abs(Math.sin(x / p * Math.PI)), b = Math.abs(Math.sin(y / p * Math.PI)), o = (Math.floor(x / p) + Math.floor(y / p)) & 1, h = o ? a * (0.6 + b * 0.4) : b * (0.6 + a * 0.4), n = fbm(x / N * 8, y / N * 8, 8, 3, 7); return [0.86 + h * 0.1 + (n - 0.5) * 0.14, h * 0.7 + n * 0.3, 0.5]; }); },
  twill(N = 256) { return paintPixels(N, (x, y) => { const t = ((x + y * 2) % 8) / 8, h = Math.sin(t * Math.PI), n = fbm(x / N * 4, y / N * 16, 4, 4, 17), s = fbm(x / N * 32, y / N * 4, 32, 2, 19); return [0.68 + h * 0.2 + (n - 0.5) * 0.35 + (s - 0.5) * 0.25, h * 0.8 + n * 0.2, 0.5]; }); },
  grain(N = 256) { const V = voronoi(N, 420, 23); return paintPixels(N, (x, y) => { const [d1, d2, id] = V(x, y), e = smooth(0, 4, d2 - d1), n = fbm(x / N * 5, y / N * 5, 5, 4, 27); return [0.8 + e * 0.1 + (n - 0.5) * 0.3 + id * 0.04, e * 0.75 + n * 0.25, 0.5]; }); },
  plain(N = 128) { return paintPixels(N, (x, y) => { const n = fbm(x / N * 6, y / N * 6, 6, 3, 29); return [0.92 + n * 0.12, 0.5 + (n - 0.5) * 0.2, 0.5]; }); },
  // creases: warped ridges, sharper along their crests like pressed cloth
  crease(N = 512) { return paintPixels(N, (x, y) => { const u = x / N, v = y / N, w = fbm(u * 3, v * 3, 3, 3, 41) - 0.5, a = 1 - Math.abs(fbm(u * 4 + w * 1.6, v * 3 + w, 1024, 3, 43) - 0.5) * 2, b = fbm(u * 6 + 2, v * 6, 6, 4, 47), e = Math.min(smooth(0, 0.12, u) * smooth(1, 0.88, u), smooth(0, 0.12, v) * smooth(1, 0.88, v)); const h = Math.pow(a, 3) * 0.6 * e + b * 0.4; return [h, h, h]; }); }
};
function htex(n) {
  const k = 'h_' + n; if (GFX.tex[k]) return GFX.tex[k];
  const t = new THREE.CanvasTexture(HTEX[n]()); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return (GFX.tex[k] = t);
}
// bump from a height sample, without tangents (Mikkelsen)
const GLSL_BUMP = `
vec3 bumpN(vec3 N, vec3 P, vec2 dh){ vec3 sx=dFdx(P), sy=dFdy(P); vec3 R1=cross(sy,N), R2=cross(N,sx); float det=dot(sx,R1)*(gl_FrontFacing?1.0:-1.0);
  vec3 g=sign(det)*(dh.x*R1+dh.y*R2); return normalize(abs(det)*N-g); }`;
// characters are lit with a soft terminator; skin lets a little red light through it
function softLight(shader, wrap, tint) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment
    .replace('reflectedLight.directDiffuse += irradiance * BRDF_Diffuse_Lambert( material.diffuseColor );',
      `float ndl0 = dot(geometry.normal, directLight.direction); vec3 wr = saturate((vec3(ndl0) + vec3(${tint.map(x => (x * wrap).toFixed(3)).join(',')})) / (1.0 + ${wrap.toFixed(3)}));
      vec3 irr2 = max(wr - vec3(dotNL), vec3(0.0)) * directLight.color * 0.85;
      #ifndef PHYSICALLY_CORRECT_LIGHTS
        irr2 *= PI;
      #endif
      reflectedLight.directDiffuse += (irradiance + irr2) * BRDF_Diffuse_Lambert( material.diffuseColor );`));
}
function skinMaterial(look, female) {
  const m = new THREE.MeshStandardMaterial({ color: lin(look.skin), roughness: 0.5, envMapIntensity: 1 }), D = HUMAN.data();
  const hairC = look.hairStyle === 'hood' || !look.hair ? '#2a2018' : look.hair, light = new THREE.Color(hairC).getHSL({}).l > 0.7;
  const U = { uFace: { value: D.map }, uPore: { value: htex('pores') }, uHair: { value: lin(hairC) }, uBrow: { value: lin(light ? mixHex(hairC, '#6a5a58', 0.55) : mixHex(hairC, '#100804', 0.4)) }, uLip: { value: lin(female ? mixHex(look.skin, '#b03038', 0.55) : mixHex(look.skin, '#8a3a30', 0.38)) },
    uK: { value: new THREE.Vector4(look.beard ? 0.9 : look.stubble ? 0.7 : female ? 0 : look.shaved ? 0.1 : 0.26, look.hairStyle === 'hood' ? 0.2 : 1, female ? 0.75 : 0.45, female ? 1 : 0) }, uPhoto: { value: null }, uPhotoK: { value: 0 } };
  m.userData.U = U; m.extensions = { derivatives: true };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aFuv; attribute vec4 aMask; varying vec2 vF; varying vec2 vU; varying vec4 vM; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=aFuv; vU=uv; vM=aMask; vRest=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vF; varying vec2 vU; varying vec4 vM; varying vec3 vRest; uniform sampler2D uFace,uPore; uniform vec3 uHair,uBrow,uLip; uniform vec4 uK; float gSpec; float gLip;' + GLSL_BUMP + `
float hSkin(vec2 u, vec2 f, float isF){ float a=mix(texture2D(uPore,u*7.0).g, texture2D(uPore,f*vec2(2.0,1.6)).g, isF); vec3 m=texture2D(uFace,f).rgb; float lp=m.r*isF; return a*(1.0-lp*0.5)*0.00055 + sin(f.x*430.0+sin(f.y*90.0))*0.00022*lp + mix(m.g,m.b,uK.w)*isF*0.0012; }`)
      .replace('#include <color_fragment>', `
        vec3 fm = texture2D(uFace, vF).rgb; vec4 d1 = texture2D(uPore, vU*vec2(7.0)); vec4 d2 = texture2D(uPore, vF*vec2(2.0,1.6)); float isF = smoothstep(0.02,0.06,vF.y)*step(vF.y,0.999)*step(0.01,vF.x)*step(vF.x,0.99);
        vec4 dt = mix(d1,d2,isF); float lum = dt.r - 0.5; gLip = fm.r*isF;
        diffuseColor.rgb *= 1.0 + lum*0.22; diffuseColor.rgb *= mix(vec3(1.0), vec3(0.93,1.01,1.03), lum+0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(1.12,0.74,0.70), vM.w*uK.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLip*(0.92+0.16*dt.g), gLip*(0.62+0.3*uK.w));
        float st = vM.y*uK.x*isF*(1.0-gLip); diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb*vec3(0.62,0.64,0.68), uHair*0.8, 0.35), st*(0.45+0.75*smoothstep(0.35,0.75,dt.b)));
        float sc = smoothstep(0.25,0.8,vM.z + (dt.b-0.5)*0.35)*uK.y; diffuseColor.rgb = mix(diffuseColor.rgb, uHair*0.55, sc*0.92);
        float br = mix(fm.g, fm.b, uK.w)*isF; diffuseColor.rgb = mix(diffuseColor.rgb, uBrow, br*0.92);
        float ao = mix(1.0, vM.x, 0.75); diffuseColor.rgb *= mix(vec3(0.52,0.30,0.25), vec3(1.0), clamp(ao*1.12,0.0,1.0)); gSpec = ao*(1.0-sc)*(1.0-br*0.7)*(1.0-st*0.3);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(mix(0.60, 0.42, vM.w*0.5+isF*0.35) - (dt.g-0.6)*0.18 - gLip*0.12 + (1.0-gSpec)*0.3, 0.2, 1.0);')
      .replace('#include <normal_fragment_maps>', 'float h0=hSkin(vU,vF,isF); normal = bumpN(normal, -vViewPosition, vec2(hSkin(vU+dFdx(vU),vF+dFdx(vF),isF)-h0, hSkin(vU+dFdy(vU),vF+dFdy(vF),isF)-h0));')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= 0.75*gSpec; reflectedLight.indirectSpecular *= 0.6*gSpec; float fr=pow(1.0-saturate(dot(normal,geometry.viewDir)),3.0); reflectedLight.indirectDiffuse += diffuseColor.rgb*vec3(1.0,0.55,0.4)*fr*0.10*irradiance;');
    if (U.uPhoto.value) s.fragmentShader = s.fragmentShader.replace('float ao = mix', 'vec2 pq=(vF-vec2(0.5,0.5))*vec2(1.55,0.92)+vec2(0.5,0.5); float pk=smoothstep(0.46,0.30,length((pq-0.5)*vec2(1.0,1.0)))*uPhotoK; diffuseColor.rgb=mix(diffuseColor.rgb, pow(texture2D(uPhoto,pq).rgb,vec3(2.2)), pk);\nfloat ao = mix').replace('uniform vec4 uK;', 'uniform vec4 uK; uniform sampler2D uPhoto; uniform float uPhotoK;');
    softLight(s, 0.42, [1, 0.42, 0.26]);
  };
  m.customProgramCacheKey = () => 'skin' + !!U.uPhoto.value;
  return m;
}
// cloth, denim, leather, quilted nylon: weave + large creases + soft edge sheen
const CLOTH = {
  cotton: { tex: 'weave', rep: 26, rough: 0.86, bump: 0.0005, crease: 0.017, sheen: 0.35 }, denim: { tex: 'twill', rep: 24, rough: 0.9, bump: 0.0011, crease: 0.024, sheen: 0.22 },
  leather: { tex: 'grain', rep: 26, rough: 0.42, bump: 0.0007, crease: 0.022, sheen: 0.12 }, nylon: { tex: 'plain', rep: 8, rough: 0.46, bump: 0.0008, crease: 0.024, sheen: 0.25 },
  heavy: { tex: 'weave', rep: 17, rough: 0.92, bump: 0.0009, crease: 0.018, sheen: 0.4 }, hide: { tex: 'grain', rep: 9, rough: 0.6, bump: 0.002, crease: 0.02, sheen: 0.1 }
};
function clothMaterial(color, kind = 'cotton', o = {}) {
  const key = 'cl' + color + kind + JSON.stringify(o); if (GFX.mats[key]) return GFX.mats[key];
  const K = CLOTH[kind], m = new THREE.MeshStandardMaterial({ color: lin(color), roughness: o.rough != null ? o.rough : K.rough, metalness: o.metal || 0, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide, vertexColors: true });
  const U = { uT: { value: htex(K.tex) }, uC: { value: htex('crease') }, uS: { value: new THREE.Vector4(o.rep || K.rep, K.bump, o.crease != null ? o.crease : K.crease, K.sheen) }, uTime: GFX.time, uWind: { value: o.wind || 0 } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLoose; varying vec2 vU; uniform float uTime,uWind;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvU=uv; if(aLoose>0.0){ float w=aLoose*aLoose*uWind; transformed += vec3(sin(uTime*2.1+position.y*5.0+position.x*3.0)*0.045, 0.0, -0.04+sin(uTime*2.7+position.x*6.0+position.y*4.0)*0.06)*w; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vU; uniform sampler2D uT,uC; uniform vec4 uS;' + GLSL_BUMP + '\nfloat foldH(vec2 u){ return texture2D(uC,u*2.3).r*0.72+texture2D(uC,u*vec2(5.3,4.1)+0.37).r*0.28; } float hCl(vec2 u){ return texture2D(uT,u*uS.x).g*uS.y + foldH(u)*uS.z; }')
      .replace('#include <color_fragment>', '#include <color_fragment>\n vec4 wv=texture2D(uT,vU*uS.x); float fold=foldH(vU); diffuseColor.rgb*=wv.r*mix(1.0,0.72+fold*0.62,clamp(uS.z*26.0,0.0,1.0)); if(!gl_FrontFacing) diffuseColor.rgb*=0.45;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n if(!gl_FrontFacing) roughnessFactor=1.0;')
      .replace('#include <normal_fragment_maps>', 'bool lining=!gl_FrontFacing; if(dot(normal,normalize(vViewPosition))<-0.12){ normal=-normal; lining=true; diffuseColor.rgb*=0.5; roughnessFactor=1.0; } float h0=hCl(vU); normal = bumpN(normal, -vViewPosition, vec2(hCl(vU+dFdx(vU))-h0, hCl(vU+dFdy(vU))-h0));')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n float fr=pow(1.0-saturate(dot(normal,geometry.viewDir)),4.0)*uS.w; reflectedLight.indirectDiffuse += (diffuseColor.rgb*0.7+0.04)*fr*irradiance; if(lining){ reflectedLight.indirectSpecular*=0.08; reflectedLight.directSpecular*=0.15; reflectedLight.indirectDiffuse*=0.6; }');
    softLight(s, 0.18, [1, 1, 1]);
  };
  m.customProgramCacheKey = () => 'cloth'; m.extensions = { derivatives: true };
  return (GFX.mats[key] = m);
}
// hair cards: strand texture with alpha, two moving highlights along the strands (Kajiya-Kay)
GFX.strandTex = function () {
  if (this.tex.strand) return this.tex.strand;
  const W = 256, H = 256, c = mkCanvas(W, H), g = c.getContext('2d'), r = mulberry32(71);
  for (let k = 0; k < 4; k++) { // four different locks side by side
    const x0 = k * 64; g.save(); g.beginPath(); g.rect(x0 + 1, 0, 62, H); g.clip();
    for (let i = 0; i < 190; i++) { const u = r() * 0.62 + (r() + r()) / 2 * 0.38, x = x0 + 5 + u * 54, l = H * (0.62 + r() * 0.38) * (1 - Math.abs(u - 0.5) * 0.3), v = Math.floor(120 + r() * 135), dx = (r() - 0.5) * 12, tip = x0 + 32 + (x - x0 - 32) * 0.55; g.strokeStyle = `rgba(${v},${Math.floor(r() * 255)},0,${0.75 + r() * 0.25})`; g.lineWidth = 1.6 + r() * 1.8; g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + dx, l * 0.55, tip + dx * 0.4, l); g.stroke(); }
    g.restore();
  }
  // v = 0 at the root; keep colour under transparent texels
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.flipY = false; return (this.tex.strand = t);
};
function hairMaterial(color, fur) {
  const key = 'hair' + color + (fur ? 'f' : ''); if (GFX.mats[key]) return GFX.mats[key];
  const c = new THREE.Color(color), L = c.getHSL({}).l, m = new THREE.MeshStandardMaterial({ color: lin(color), roughness: 0.62, side: THREE.DoubleSide, alphaTest: 0.35 });
  const U = { uA: { value: GFX.strandTex() }, uTime: GFX.time, uSpec: { value: lin(mixHex(color, '#fff0dc', 0.55)).multiplyScalar(fur ? 0.035 : 0.22 + L * 0.35) } };
  m.alphaToCoverage = true;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aTan; attribute vec3 aInfo; varying vec2 vU; varying vec3 vT; varying vec3 vI; uniform float uTime;')
      .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\n vec3 tg=aTan;\n#ifdef USE_SKINNING\n tg=vec4(skinMatrix*vec4(tg,0.0)).xyz;\n#endif\n vT=normalize(normalMatrix*tg); vU=uv; vI=aInfo;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += vec3(sin(uTime*1.7+aInfo.y*9.0+position.y*6.0), 0.3*sin(uTime*2.3+aInfo.y*7.0), -0.5+sin(uTime*2.1+aInfo.y*5.0+position.y*5.0))*0.02*aInfo.z*aInfo.z;');
    const kk = 'float th=dot(nT,normalize(directLight.direction+geometry.viewDir)); float ss=sqrt(max(0.0,1.0-th*th)); float th2=dot(normalize(nT+geometry.normal*0.13),normalize(directLight.direction+geometry.viewDir)); float s2=sqrt(max(0.0,1.0-th2*th2)); vec3 hl=(uSpec*pow(ss,140.0)*1.1+uSpec*vec3(1.0,0.8,0.62)*pow(s2,28.0)*0.42)*saturate(ndl0*0.8+0.35)*directLight.color*vI.x*gStr; reflectedLight.directSpecular += hl*2.2;';
    softLight(s, 0.3, [1, 0.9, 0.8]);
    s.fragmentShader = s.fragmentShader.replace('reflectedLight.directDiffuse += (irradiance + irr2)', kk + '\nreflectedLight.directDiffuse += (irradiance + irr2)')
      .replace('reflectedLight.directSpecular += irradiance * BRDF_Specular_GGX', 'reflectedLight.directSpecular += 0.12 * irradiance * BRDF_Specular_GGX')
      .replace('#include <common>', '#include <common>\nvarying vec2 vU; varying vec3 vT; varying vec3 vI; uniform sampler2D uA; uniform vec3 uSpec; vec3 nT; float gStr;')
      .replace('#include <color_fragment>', 'vec4 hs=texture2D(uA,vU); diffuseColor.a=hs.a*1.15; gStr=0.55+hs.r*0.7; diffuseColor.rgb*=(0.45+hs.r*0.85)*mix(0.35,1.0,vI.x)*mix(0.86,1.12,fract(vI.y*7.31)); \n#ifdef USE_COLOR\n diffuseColor.rgb*=vColor;\n#endif\n nT=normalize(vT+vec3((hs.g-0.5)*0.10));')
      .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 geometryNormal=normal;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectSpecular*=0.25; reflectedLight.indirectDiffuse*=mix(0.5,1.0,vI.x);');
  };
  m.customProgramCacheKey = () => 'hair';
  return (GFX.mats[key] = m);
}
function eyeTexture(color) {
  const key = 'eye' + color; if (GFX.tex[key]) return GFX.tex[key];
  const N = 256, c = mkCanvas(N, N), g = c.getContext('2d'), r = mulberry32(9), R = N * 0.29, w = color === '#ffffff'; // planar projection, looking at the pupil
  const gr = g.createRadialGradient(N / 2, N / 2, R, N / 2, N / 2, N * 0.5); gr.addColorStop(0, '#f1ebe6'); gr.addColorStop(0.6, '#e4d6d0'); gr.addColorStop(1, '#c08a80'); g.fillStyle = gr; g.fillRect(0, 0, N, N);
  g.strokeStyle = 'rgba(180,60,50,0.18)'; g.lineWidth = 0.8; for (let i = 0; i < 26; i++) { const a = r() * 7; g.beginPath(); g.moveTo(N / 2 + Math.cos(a) * N * 0.5, N / 2 + Math.sin(a) * N * 0.5); g.quadraticCurveTo(N / 2 + Math.cos(a + 0.1) * N * 0.42, N / 2 + Math.sin(a + 0.14) * N * 0.42, N / 2 + Math.cos(a + 0.05) * N * 0.36, N / 2 + Math.sin(a + 0.05) * N * 0.36); g.stroke(); }
  if (!w) {
    const lum = new THREE.Color(color).getHSL({}).l, C = lum < 0.2 ? mixHex(color, '#6a4426', 0.45) : color; // dark eyes still show their iris
    const ig = g.createRadialGradient(N / 2, N / 2, R * 0.2, N / 2, N / 2, R); ig.addColorStop(0, mixHex(C, '#ffd8a0', 0.3)); ig.addColorStop(0.55, C); ig.addColorStop(0.86, mixHex(C, '#000000', 0.45)); ig.addColorStop(1, mixHex(C, '#000000', 0.85));
    g.fillStyle = ig; g.beginPath(); g.arc(N / 2, N / 2, R, 0, 7); g.fill();
    for (let i = 0; i < 220; i++) { const a = r() * Math.PI * 2, a2 = a + (r() - 0.5) * 0.12, r0 = R * (0.38 + r() * 0.15), r1 = R * (0.6 + r() * 0.35); g.strokeStyle = r() < 0.6 ? `rgba(255,240,210,${0.1 + r() * 0.22})` : `rgba(0,0,0,${0.12 + r() * 0.2})`; g.lineWidth = 0.8 + r(); g.beginPath(); g.moveTo(N / 2 + Math.cos(a) * r0, N / 2 + Math.sin(a) * r0); g.lineTo(N / 2 + Math.cos(a2) * r1, N / 2 + Math.sin(a2) * r1); g.stroke(); }
    g.fillStyle = '#050304'; g.beginPath(); if (lum > 0.5 && /50ff90/.test(color)) g.ellipse(N / 2, N / 2, R * 0.16, R * 0.5, 0, 0, 7); else g.arc(N / 2, N / 2, R * 0.38, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return (GFX.tex[key] = t);
}

// ------------------------------------------------------------------ tailoring
// A garment is the part of the body surface where field f(v) > 0, cut exactly along f = 0, moved outwards
// by off(v), smoothed so it hangs like cloth instead of skin, folded, and given a hem with real thickness.
class Tailor {
  constructor(B) { this.B = B; this.D = HUMAN.data(); this.out = new Float32Array(this.D.nv); this.cover = new Float32Array(this.D.nv).fill(-1); this.parts = []; }
  // o: { f, off, smooth, fold, foldScale, gap, thick, sub, color(v)->k, loose(v), hide }
  cut(mat, o) {
    const { D, B } = this, P = B.P, N = B.N, nv = D.nv, f = new Float32Array(nv), Q = new Float32Array(nv * 3), gap = o.gap != null ? o.gap : 0.004, FS = [];
    for (let v = 0; v < nv; v++) { const r = o.f(v, P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); if (typeof r === 'number') { (FS[0] || (FS[0] = new Float32Array(nv)))[v] = r; f[v] = r; } else { let m = 9; r.forEach((x, k) => { (FS[k] || (FS[k] = new Float32Array(nv)))[v] = x; if (x < m) m = x; }); f[v] = m; } }
    const reg = new Uint8Array(nv); for (let v = 0; v < nv; v++) if (f[v] > -0.06) reg[v] = 1;
    for (let v = 0; v < nv; v++) { const d = this.out[v] + gap + (o.off ? o.off(v, P[v * 3], P[v * 3 + 1], P[v * 3 + 2]) : 0); for (let k = 0; k < 3; k++) Q[v * 3 + k] = P[v * 3 + k] + N[v * 3 + k] * d; }
    for (let it = 0; it < (o.smooth || 0); it++) {
      const S = Q.slice();
      for (let v = 0; v < nv; v++) { if (!reg[v]) continue; let x = 0, y = 0, z = 0, n = 0; for (let k = D.nbO[v]; k < D.nbO[v + 1]; k++) { const w = D.nb[k] * 3; x += S[w]; y += S[w + 1]; z += S[w + 2]; n++; } if (n) { Q[v * 3] += (x / n - S[v * 3]) * 0.6; Q[v * 3 + 1] += (y / n - S[v * 3 + 1]) * 0.6; Q[v * 3 + 2] += (z / n - S[v * 3 + 2]) * 0.6; } }
      if (it % 3 === 2 || it === o.smooth - 1) for (let v = 0; v < nv; v++) { if (!reg[v]) continue; const d = (Q[v * 3] - P[v * 3]) * N[v * 3] + (Q[v * 3 + 1] - P[v * 3 + 1]) * N[v * 3 + 1] + (Q[v * 3 + 2] - P[v * 3 + 2]) * N[v * 3 + 2], need = this.out[v] + gap; if (d < need) for (let k = 0; k < 3; k++) Q[v * 3 + k] += N[v * 3 + k] * (need - d); }
    }
    for (let v = 0; v < nv; v++) { if (f[v] <= -0.02) continue; const d = (Q[v * 3] - P[v * 3]) * N[v * 3] + (Q[v * 3 + 1] - P[v * 3 + 1]) * N[v * 3 + 1] + (Q[v * 3 + 2] - P[v * 3 + 2]) * N[v * 3 + 2]; this.out[v] = Math.max(this.out[v], d); if (!o.open) this.cover[v] = Math.max(this.cover[v], f[v]); }
    // clip the triangles against every field; vertices are shared by position (sid) for smooth normals, split at UV seams
    const pos = [], uv = [], sid = [], w4 = [], col = [], loose = [], edge = [], idx = [], vm = new Map(), em = new Map(), T = D.tri[0];
    const wOf = v => { const m = new Map(); for (let k = 0; k < 4; k++) if (D.weight[v * 4 + k]) m.set(D.skin[v * 4 + k], D.weight[v * 4 + k] / 255); return m; };
    const C = v => (o.color ? o.color(v, P[v * 3], P[v * 3 + 1], P[v * 3 + 2]) : 1) * (0.45 + 0.55 * D.mask[v * 4] / 255), LO = v => o.loose ? o.loose(v, P[v * 3], P[v * 3 + 1], P[v * 3 + 2]) : 0;
    const vert = r => { let i = vm.get(r); if (i == null) { const v = D.src[r]; i = pos.length / 3; vm.set(r, i); pos.push(Q[v * 3], Q[v * 3 + 1], Q[v * 3 + 2]); uv.push(D.uv[r * 2] / 65535, D.uv[r * 2 + 1] / 65535); sid.push(v); w4.push(wOf(v)); col.push(C(v)); loose.push(LO(v)); edge.push(f[v]); } return i; };
    const mixV = (R3v, w) => { // a new vertex inside triangle R3v at barycentric w
      const S = R3v.map(r => D.src[r]), p = [0, 1, 2].map(c => Q[S[0] * 3 + c] * w[0] + Q[S[1] * 3 + c] * w[1] + Q[S[2] * 3 + c] * w[2]), u = [0, 1].map(c => (D.uv[R3v[0] * 2 + c] * w[0] + D.uv[R3v[1] * 2 + c] * w[1] + D.uv[R3v[2] * 2 + c] * w[2]) / 65535), pk = p.map(x => Math.round(x * 2e4)).join(), k = pk + '|' + Math.round(u[0] * 2000) + ',' + Math.round(u[1] * 2000);
      let i = em.get(k); if (i == null) { i = pos.length / 3; em.set(k, i); pos.push(...p); uv.push(...u); sid.push('c' + pk); const m = new Map(); S.forEach((v, j) => { if (w[j] > 1e-4) wOf(v).forEach((x, n) => m.set(n, (m.get(n) || 0) + x * w[j])); }); w4.push(m); col.push(C(S[0]) * w[0] + C(S[1]) * w[1] + C(S[2]) * w[2]); loose.push(LO(S[0]) * w[0] + LO(S[1]) * w[1] + LO(S[2]) * w[2]); edge.push(0); } return i; };
    for (let i = 0; i < T.length; i += 3) {
      const r = [T[i], T[i + 1], T[i + 2]], S = r.map(x => D.src[x]); let poly = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], cutAny = false;
      for (const F of FS) {
        const v = poly.map(w => F[S[0]] * w[0] + F[S[1]] * w[1] + F[S[2]] * w[2]); if (v.every(x => x > 0)) continue; cutAny = true; const np = [];
        for (let k = 0; k < poly.length; k++) { const j = (k + 1) % poly.length; if (v[k] > 0) np.push(poly[k]); if ((v[k] > 0) !== (v[j] > 0)) { const t = v[k] / (v[k] - v[j]); np.push(poly[k].map((x, c) => x + (poly[j][c] - x) * t)); } }
        poly = np; if (poly.length < 3) break;
      }
      if (poly.length < 3) continue; if (!cutAny) { idx.push(vert(r[0]), vert(r[1]), vert(r[2])); continue; }
      const q = poly.map(w => (w[0] > 0.9999 ? vert(r[0]) : w[1] > 0.9999 ? vert(r[1]) : w[2] > 0.9999 ? vert(r[2]) : mixV(r, w))); for (let k = 1; k < q.length - 1; k++) if (q[0] !== q[k] && q[k] !== q[k + 1] && q[0] !== q[k + 1]) idx.push(q[0], q[k], q[k + 1]);
    }
    return this.finish(mat, { pos, uv, sid, w4, col, loose, idx, edge }, o);
  }
  // subdivide, fold, hem, normals -> BufferGeometry
  finish(mat, g, o) {
    const { pos, uv, w4, col, loose, edge } = g; let { idx } = g; if (!idx.length) return null;
    let nid = 0; const im0 = new Map(), sid = g.sid.map(x => { let i = im0.get(x); if (i == null) { i = nid++; im0.set(x, i); } return i; });
    for (let s = 0; s < Math.min(HUMAN.lod ? 0 : 9, o.sub != null ? o.sub : 1); s++) {
      const mid = new Map(), ni = [], es = new Map();
      const M = (a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b), k = lo * 1e6 + hi; let i = mid.get(k); if (i == null) { i = pos.length / 3; mid.set(k, i); for (let c = 0; c < 3; c++) pos.push((pos[a * 3 + c] + pos[b * 3 + c]) / 2); uv.push((uv[a * 2] + uv[b * 2]) / 2, (uv[a * 2 + 1] + uv[b * 2 + 1]) / 2); const x = sid[a], y = sid[b]; const ek = Math.min(x, y) * 4194304 + Math.max(x, y); let q = es.get(ek); if (q == null) { q = nid++; es.set(ek, q); } sid.push(q); const m = new Map(); w4[a].forEach((w, n) => m.set(n, w / 2)); w4[b].forEach((w, n) => m.set(n, (m.get(n) || 0) + w / 2)); w4.push(m); col.push((col[a] + col[b]) / 2); loose.push((loose[a] + loose[b]) / 2); if (edge) edge.push((edge[a] + edge[b]) / 2); } return i; };
      for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]], ab = M(a, b), bc = M(b, c), ca = M(c, a); ni.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca); }
      idx = ni;
    }
    const mapS = new Map(), sm = sid.map(s => { let i = mapS.get(s); if (i == null) { i = mapS.size; mapS.set(s, i); } return i; });
    const nrm = () => { const N = new Float32Array(mapS.size * 3); for (let i = 0; i < idx.length; i += 3) { const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (let k = 0; k < 3; k++) { const q = sm[idx[i + k]] * 3; N[q] += x; N[q + 1] += y; N[q + 2] += z; } } for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } return N; };
    let N = nrm();
    if (o.sub !== 0) { // round off the flat triangles left by the subdivision, then lay in the folds
      const amt = o.fold || 0;
      if (amt) { for (let i = 0; i < sm.length; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], q = sm[i] * 3, d = (o.foldFn ? o.foldFn(x, y, z) : clothFold(x, y, z, o.foldScale || 1)) * (edge ? 0.12 + 0.88 * smooth(0, 0.028, edge[i]) : 1); for (let k = 0; k < 3; k++) pos[i * 3 + k] += N[q + k] * d * amt; } N = nrm(); }
    }
    // hem: boundary edges get an inner wall
    const ec = new Map(); for (let i = 0; i < idx.length; i += 3) for (let k = 0; k < 3; k++) { const a = idx[i + k], b = idx[i + (k + 1) % 3], x = Math.min(sm[a], sm[b]), y = Math.max(sm[a], sm[b]), key = x * 1e6 + y; const e = ec.get(key); if (e) e.n++; else ec.set(key, { n: 1, a, b }); }
    const edges = []; ec.forEach(e => { if (e.n === 1) edges.push(e); });
    if (edge && !o.torn) { // straighten the cut line
      const nb = new Map(), P3 = new Map(), own = new Map(), addN = (a, b) => { const x = sm[a]; if (!nb.has(x)) { nb.set(x, []); P3.set(x, [pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]]); } nb.get(x).push(sm[b]); }; for (const e of edges) { addN(e.a, e.b); addN(e.b, e.a); }
      for (let it = 0; it < 14; it++) { const o3 = new Map(); P3.forEach((p, k) => { const l = nb.get(k); if (l.length !== 2) { o3.set(k, p); return; } const a = P3.get(l[0]), b2 = P3.get(l[1]); o3.set(k, [0, 1, 2].map(c => p[c] * 0.5 + (a[c] + b2[c]) * 0.25)); }); o3.forEach((p, k) => P3.set(k, p)); }
      for (let i = 0; i < sm.length; i++) { const q = P3.get(sm[i]); if (q) for (let k = 0; k < 3; k++) pos[i * 3 + k] = q[k]; } N = nrm();
    }
    const nn = pos.length / 3, NO = []; for (let i = 0; i < nn; i++) NO.push(N[sm[i] * 3], N[sm[i] * 3 + 1], N[sm[i] * 3 + 2]);
    const th = o.thick != null ? o.thick : 0.006;
    if (th) { // the hem's edge: its own vertices, facing out of the cut
      const wn = new Map(), hm = new Map(); for (const e of edges) { const a = e.a * 3, b2 = e.b * 3, q = sm[e.a] * 3, dx = pos[b2] - pos[a], dy = pos[b2 + 1] - pos[a + 1], dz = pos[b2 + 2] - pos[a + 2], w = [dy * N[q + 2] - dz * N[q + 1], dz * N[q] - dx * N[q + 2], dx * N[q + 1] - dy * N[q]]; for (const v of [sm[e.a], sm[e.b]]) { const c = wn.get(v) || [0, 0, 0]; wn.set(v, [c[0] + w[0], c[1] + w[1], c[2] + w[2]]); } }
      const dup = i => { let q = hm.get(i); if (q == null) { q = pos.length / 3; hm.set(i, q); const w = wn.get(sm[i]), l = Math.hypot(...w) || 1; for (const d of [0, th]) { for (let k = 0; k < 3; k++) { pos.push(pos[i * 3 + k] - N[sm[i] * 3 + k] * d); } NO.push(w[0] / l, w[1] / l, w[2] / l); uv.push(uv[i * 2], uv[i * 2 + 1]); w4.push(w4[i]); col.push(col[i] * (d ? 0.6 : 0.9)); loose.push(loose[i]); } } return q; };
      for (const e of edges) { const a = dup(e.a), b2 = dup(e.b); idx.push(b2, a, a + 1, b2, a + 1, b2 + 1); }
    }
    const G = new THREE.BufferGeometry(), n = pos.length / 3, si = new Uint8Array(n * 4), sw = new Float32Array(n * 4), c3 = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const l = [...w4[i]].sort((a, b) => b[1] - a[1]).slice(0, 4), t = l.reduce((a, b) => a + b[1], 0) || 1; l.forEach(([b, w], k) => { si[i * 4 + k] = b; sw[i * 4 + k] = w / t; }); c3[i * 3] = c3[i * 3 + 1] = c3[i * 3 + 2] = col[i]; }
    G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(NO, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); G.setAttribute('color', new THREE.BufferAttribute(c3, 3)); G.setAttribute('aLoose', new THREE.Float32BufferAttribute(loose, 1));
    G.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si, 4)); G.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); G.setIndex(idx);
    this.parts.push({ geo: G, mat }); return G;
  }
  // free-hanging cloth (coat tails, skirts, sashes): rows of points around the body, weighted to the legs
  // o: { y0 (top), y1 (bottom), rows, seg, ph0, ph1, r(t, ph) -> [x, z], hem(ph), follow, k }
  drape(mat, o) {
    const B = this.B, b = HUMAN.bone, pos = [], uv = [], sid = [], w4 = [], col = [], loose = [], idx = [], R = o.rows || 14, S = o.seg || 48, full = o.ph0 == null, a0 = full ? 0 : o.ph0, a1 = full ? Math.PI * 2 : o.ph1;
    for (let i = 0; i <= R; i++) for (let j = 0; j <= S; j++) {
      const t = i / R, ph = a0 + (a1 - a0) * j / S, y = o.y0 + (o.y1 - o.y0) * t + (o.hem ? o.hem(ph) * smooth(0.55, 1, t) : 0), [x, z] = o.r(t, ph, y); pos.push(x, y, z); uv.push(ph / 6.283 * 0.55, t * (o.y0 - o.y1) * 0.42); sid.push(full && j === S ? i * (S + 1) : i * (S + 1) + j);
      const m = new Map(), L = smooth(-0.09, 0.09, x), lg = (o.follow != null ? o.follow : 0.8) * smooth(0.0, 0.45, (B.waist - 0.06 - y) / 0.5), kn = lg * smooth(B.knee + 0.15, B.knee - 0.25, y) * 0.75; m.set(o.bone != null ? o.bone : b.pelvis, 1 - lg); m.set(b.thigh_l, (lg - kn) * L); m.set(b.thigh_r, (lg - kn) * (1 - L)); if (kn > 0) { m.set(b.calf_l, kn * L); m.set(b.calf_r, kn * (1 - L)); }
      const l = [...m].sort((p, q) => q[1] - p[1]).slice(0, 4); w4.push(new Map(l)); col.push((o.shade ? o.shade(t, ph) : 1) * (0.8 + 0.2 * t)); loose.push(smooth(0.1, 1, t) * (o.loose != null ? o.loose : 1));
      if (i < R && j < S) { const p = i * (S + 1) + j; idx.push(p, p + S + 1, p + 1, p + 1, p + S + 1, p + S + 2); }
    }
    return this.finish(mat, { pos, uv, sid, w4, col, loose, idx }, { sub: 0, thick: 0.008, ...o });
  }
  // a rigid or loose sheet attached to one bone, from a grid function (u, v) -> [x, y, z]
  sheet(mat, bone, nu, nv, fn, o = {}) {
    const pos = [], uv = [], sid = [], w4 = [], col = [], loose = [], idx = [];
    for (let i = 0; i <= nv; i++) for (let j = 0; j <= nu; j++) { const p = fn(j / nu, i / nv); pos.push(...p); uv.push(j / nu * (o.ru || 0.3), i / nv * (o.rv || 0.3)); sid.push(o.wrap && j === nu ? i * (nu + 1) : i * (nu + 1) + j); w4.push(o.w ? o.w(p, j / nu, i / nv) : new Map([[bone, 1]])); col.push(o.color ? o.color(j / nu, i / nv) : 1); loose.push(o.loose ? o.loose(j / nu, i / nv) : 0); if (i < nv && j < nu) { const q = i * (nu + 1) + j; o.flip ? idx.push(q, q + 1, q + nu + 1, q + 1, q + nu + 2, q + nu + 1) : idx.push(q, q + nu + 1, q + 1, q + 1, q + nu + 1, q + nu + 2); } }
    return this.finish(mat, { pos, uv, sid, w4, col, loose, idx }, { sub: 0, thick: 0.005, ...o });
  }
}
// cloth drape in body space: long soft ridges, tighter where joints bend
function clothFold(x, y, z, s) {
  const w = noise3(x * 5, y * 4, z * 5, 3) * 0.6, a = noise3(x * 11 + w * 2, y * 5.5 + w, z * 11, 11), b = noise3(x * 19 + w * 3, y * 12, z * 19, 23);
  const rd = v => 1 - Math.abs(v) * 1.6; return (rd(a * s) * 0.7 + rd(b) * 0.35 - 0.55);
}

// ------------------------------------------------------------------ hair
const HAIRDO = {
  // n: locks, len, w: lock width, seg, lift: how far strands stand off, stiff: resists gravity, clumps: spikes the locks gather into, conv: how tightly
  short: { n: 900, len: 0.10, w: 0.024, seg: 5, lift: 0.34, stiff: 0.72, clumps: 90, conv: 0.5 },
  spiky: { n: 1100, len: 0.135, w: 0.026, seg: 5, lift: 0.75, stiff: 0.95, clumps: 54, conv: 0.9 },
  buzz: { n: 0 }, hood: { n: 0 },
  flattop: { n: 1500, len: 0.14, w: 0.017, seg: 4, lift: 0.5, stiff: 1, clumps: 0, conv: 0, flat: true },
  long: { n: 620, len: 0.9, w: 0.036, seg: 16, lift: 0.10, stiff: 0.25, clumps: 60, conv: 0.35 }
};
function hairCards(B, look, T) {
  const D = HUMAN.data(), st = look.hairStyle || 'short', H = { ...HAIRDO[st] || HAIRDO.short }; if (!H.n) return null;
  const female = B.female, r = mulberry32(hashStr(B.key + st)), P = B.P, N = B.N, hc = B.hc, tri = D.st, cand = [], cum = [], V3 = THREE.Vector3; let tot = 0;
  const long = st === 'long', capY = look.cap ? hc[1] + 0.02 : 9, LEN = long ? (look.hairLen ? look.hairLen : female ? 0.6 : 0.34) : H.len * (female ? 1.5 : 1);
  for (let i = 0; i < tri.length; i += 3) { const a = tri[i], b = tri[i + 1], c = tri[i + 2], m = (D.mask[a * 4 + 2] + D.mask[b * 4 + 2] + D.mask[c * 4 + 2]) / 765; if (m < 0.5 || P[a * 3 + 1] > capY) continue; const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2]; tot += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); cand.push(i); cum.push(tot); }
  if (!cand.length) return null;
  const sample = () => { const q = r() * tot; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < q) lo = m + 1; else hi = m; } const t = cand[lo]; let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const w = [1 - u - v, u, v], p = new V3(), nn = new V3(); for (let j = 0; j < 3; j++) { const k = tri[t + j] * 3; p.x += P[k] * w[j]; p.y += P[k + 1] * w[j]; p.z += P[k + 2] * w[j]; nn.x += N[k] * w[j]; nn.y += N[k + 1] * w[j]; nn.z += N[k + 2] * w[j]; } return [p, nn.normalize()]; };
  const jz = B.j('neck_01')[2], chestOff = T.coat ? 0.045 : 0.016;
  const push = (p, off) => { // keep outside the skull, off the face, and draped over neck, shoulders and back
    const x = p.x - hc[0], y = p.y - hc[1], z = p.z - hc[2], l = Math.hypot(x, y, z) || 1, R = B.headR(Math.atan2(x, z), Math.acos(clamp(y / l, -1, 1))) + off; if (l < R && y > -0.17) p.set(hc[0] + x / l * R, hc[1] + y / l * R, hc[2] + z / l * R);
    if (long && p.z > hc[2] + 0.03 && p.y < hc[1] + 0.045) { const need = 0.066 + 0.02 * smooth(hc[1] + 0.045, hc[1] - 0.05, p.y) + off * 0.5; if (Math.abs(p.x) < need) p.x = (p.x < 0 ? -1 : 1) * need; }
    if (p.y < hc[1] - 0.13) { const [hw, zf, zb] = B.section(p.y), nx = clamp(p.x / (hw + 0.03), -1, 1), k = Math.sqrt(Math.max(0, 1 - nx * nx * 0.8)), cz = (zf + zb) / 2, hz = (zf - zb) / 2 * k + off + chestOff * smooth(B.neckY + 0.02, B.neckY - 0.08, p.y) + 0.008; if (Math.abs(p.x) < hw + 0.03 && Math.abs(p.z - cz) < hz) p.z = cz + (p.z > jz + 0.035 ? hz : -hz); }
  };
  // the way hair grows and falls at a point of the scalp
  const flow = (root, nn, layer) => {
    const up = (root.y - hc[1]) / 0.13, az = Math.atan2(root.x, root.z - hc[2]), front = Math.cos(az), side = Math.sign(root.x) || 1, d = new V3(); let len = LEN;
    if (st === 'short') { const top = smooth(0.0, 0.8, up); d.set(0.5 * top + side * 0.08 * (1 - top), 0.16 * top - 0.85 * (1 - top), top * (front > 0.2 ? 0.5 : -0.35) - 0.3 * (1 - top)); len *= 0.36 + top * 0.8; if (female) d.y -= 0.3; }
    else if (st === 'spiky') { const top = smooth(-0.5, 0.65, up); d.set(Math.sin(az) * 0.45 + 0.08, 0.75 * top - 0.55 * (1 - top), front * 0.28 - 0.35 * (1 - top) - 0.12); if (front > 0.5 && up > 0.3) d.set(Math.sin(az) * 0.8 + 0.22, 0.5, 0.62); len *= 0.42 + top * 0.72; }
    else if (st === 'flattop') { const top = smooth(0.25, 0.55, up); d.set(0, 1, 0); if (top < 0.5) { d.set(side * 0.05, 0.6, -0.1); len *= 0.16; } }
    else { const bang = front > 0.3 && up > 0.35; d.set(side * (bang ? 0.9 : 0.35), 0.1 * up, bang ? 0.12 : -0.75 * Math.max(0.15, up)); len *= bang ? (female ? 0.55 : LEN > 0.8 ? 0.62 : 0.7) : 0.86; if (!female && LEN > 0.8 && bang) d.set(side * 0.7, 0.62, 0.35); }
    d.addScaledVector(nn, -Math.min(0, d.dot(nn)) + H.lift * (0.4 + layer * 0.9)); return [d.normalize(), len, up, front, side];
  };
  const clumps = []; for (let i = 0; i < H.clumps; i++) { let best = null, bd = -1; for (let t = 0; t < 8; t++) { const c = sample(); let m = 9; for (const o of clumps) m = Math.min(m, o.p.distanceToSquared(c[0])); if (m > bd) { bd = m; best = c; } } const [d, len, up, front] = flow(best[0], best[1], 0.8); d.x += (r() - 0.5) * 0.5; d.y += (r() - 0.35) * 0.35; d.z += (r() - 0.5) * 0.5; clumps.push({ p: best[0], n: best[1], d: d.normalize(), len: len * (0.7 + r() * 0.65) }); }
  const n = Math.round(H.n * (look.cap ? 0.42 : 1) * (HUMAN.lod ? 0.45 : 1)), wk = HUMAN.lod ? 1.5 : 1, pos = [], nor = [], tan = [], uv = [], info = [], si = [], sw = [], idx = [], b = HUMAN.bone, topY = hc[1] + 0.138;
  for (let i = 0; i < n; i++) {
    const [root, nn] = sample(), layer = r(), F = flow(root, nn, layer), d = F[0], up = F[2], front = F[3], side = F[4]; let len = F[1] * (0.78 + r() * 0.34), cl = null, cd = 9;
    for (const c of clumps) { const q = c.p.distanceToSquared(root); if (q < cd) { cd = q; cl = c; } }
    if (cl && !long) { d.lerp(cl.d, st === 'spiky' ? 0.8 : 0.35).normalize(); len = len * 0.35 + cl.len * 0.65 * (1 - Math.min(0.5, Math.sqrt(cd) * 5)); }
    const jit = long ? 0.05 : st === 'flattop' ? 0.06 : 0.12; d.x += (r() - 0.5) * jit; d.y += (r() - 0.5) * jit; d.z += (r() - 0.5) * jit; d.normalize();
    const seg = Math.max(2, Math.round(H.seg * (HUMAN.lod ? 0.6 : 1))), ds = len / seg, p = root.clone().addScaledVector(nn, -0.003), tile = Math.floor(r() * 4), rnd = cl && !long ? fractHash(clumps.indexOf(cl)) * 0.7 + r() * 0.3 : r(), wd = H.w * wk * (0.7 + r() * 0.6), base = pos.length / 3, out0 = 0.003 + layer * (long ? 0.024 : 0.010), ph = r() * 6.3, tw = (r() - 0.5) * (long ? 0.5 : 1.1), prev = new V3(); let sidev = null;
    for (let k = 0; k <= seg; k++) {
      const s = k / seg, o = new V3(p.x - hc[0], (p.y - hc[1]) * (p.y < hc[1] ? 0.1 : 1), p.z - hc[2]).normalize();
      sidev = new V3().crossVectors(d, o); if (sidev.lengthSq() < 1e-4) sidev.set(1, 0, 0); sidev.normalize().applyAxisAngle(d, tw);
      const hw = wd * (1 - Math.pow(s, long ? 5 : 2.2) * (st === 'flattop' ? 0.1 : long ? 0.5 : 0.82)), sh = nn.clone().lerp(o, 0.7).normalize(), below = smooth(hc[1] - 0.12, hc[1] - 0.36, p.y);
      for (const e of [-1, 1]) { const y = p.y + sidev.y * hw * e * 0.5; pos.push(p.x + sidev.x * hw * e * 0.5, H.flat ? Math.min(y, topY + layer * 0.006) : y, p.z + sidev.z * hw * e * 0.5); const m = sh.clone().addScaledVector(sidev, e * 0.4).normalize(); nor.push(m.x, m.y, m.z); tan.push(d.x, d.y, d.z); uv.push((tile + 0.04 + (e + 1) * 0.46) / 4, s * (H.flat ? 0.55 : 0.97)); info.push(clamp((long ? 0.25 + s * 1.4 : 0.15 + s * 1.0) + layer * 0.3 - (H.flat ? 0.1 : 0), 0, 1), rnd, long ? smooth(0.2, 1, s) * (len / 0.6) : s * 0.1); si.push(b.head, b.spine_03, b.neck_01, 0); sw.push(1 - below * 0.95, below * 0.8, below * 0.15, 0); }
      if (k === seg) break; const q0 = base + k * 2; idx.push(q0, q0 + 1, q0 + 2, q0 + 1, q0 + 3, q0 + 2);
      prev.copy(p); p.addScaledVector(d, ds);
      if (cl && H.conv) { const s1 = (k + 1) / seg, L = long ? 0 : 1; if (L) { const cx = cl.p.clone().addScaledVector(cl.n, 0.004).addScaledVector(cl.d, cl.len * s1); p.lerp(cx, H.conv * Math.pow(s1, 1.4) * 0.6); } }
      push(p, out0); d.copy(p).sub(prev).normalize();
      const g = (1 - H.stiff) * (long ? 0.62 : 0.4); d.y -= g; if (long) { d.x *= 0.86; d.z *= 0.86; if (s > 0.3) { const a = female ? 0.16 : 0.05; d.x += Math.sin(s * 8 + rnd * 6) * a; d.z += Math.cos(s * 7 + rnd * 6) * a * 0.6; } } d.normalize();
    }
  }
  const G = new THREE.BufferGeometry(); for (const [k, a, s] of [['position', pos, 3], ['normal', nor, 3], ['aTan', tan, 3], ['uv', uv, 2], ['aInfo', info, 3], ['skinWeight', sw, 4]]) G.setAttribute(k, new THREE.Float32BufferAttribute(a, s));
  G.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si, 4)); G.setIndex(idx); return G;
}
const fractHash = i => hash2(i, 17, 3);
// short facial hair: tiny cards over the beard mask
function beardCards(B) {
  const D = HUMAN.data(), r = mulberry32(3), P = B.P, N = B.N, tri = D.st, pos = [], nor = [], tan = [], uv = [], info = [], si = [], sw = [], idx = [], b = HUMAN.bone;
  const cand = []; for (let i = 0; i < tri.length; i += 3) if (D.mask[tri[i] * 4 + 1] > 120 && D.mask[tri[i + 1] * 4 + 1] > 120 && D.headW[tri[i]] > 0.6) cand.push(i); if (!cand.length) return null;
  for (let i = 0; i < (HUMAN.lod ? 500 : 1500); i++) { const t = cand[Math.floor(r() * cand.length)], v = tri[t + Math.floor(r() * 3)], w = tri[t + Math.floor(r() * 3)], k = r(), p = [0, 1, 2].map(c => P[v * 3 + c] * (1 - k) + P[w * 3 + c] * k), n = [0, 1, 2].map(c => N[v * 3 + c]), d = new THREE.Vector3(n[0] * 0.5 + (r() - 0.5) * 0.4, -0.8 + n[1] * 0.3, n[2] * 0.5).normalize(), s = new THREE.Vector3(n[0], n[1], n[2]).cross(d).normalize(), L = 0.011 + r() * 0.009, W = 0.011, q = pos.length / 3, tl = Math.floor(r() * 4);
    for (const [e, f] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { pos.push(p[0] + s.x * e * W / 2 + d.x * L * f, p[1] + s.y * e * W / 2 + d.y * L * f, p[2] + s.z * e * W / 2 + d.z * L * f); nor.push(...n); tan.push(d.x, d.y, d.z); uv.push((tl + (e + 1) / 2) / 4, f * 0.9); info.push(0.5 + f * 0.4, r(), 0); si.push(b.head, 0, 0, 0); sw.push(1, 0, 0, 0); } idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  const G = new THREE.BufferGeometry(); for (const [k, a, s] of [['position', pos, 3], ['normal', nor, 3], ['aTan', tan, 3], ['uv', uv, 2], ['aInfo', info, 3], ['skinWeight', sw, 4]]) G.setAttribute(k, new THREE.Float32BufferAttribute(a, s)); G.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si, 4)); G.setIndex(idx); return G;
}

// ------------------------------------------------------------------ costumes
const GMETAL = (c, rough = 0.3) => GFX.mat(c, { metal: 0.92, rough, tex: 'metal' });
function headPt(B, az, h, off) { let th = Math.PI / 2, r = 0.12; for (let i = 0; i < 5; i++) { r = B.headR(az, th) + off; th = Math.acos(clamp(h / r, -0.98, 0.98)); } const s = r * Math.sin(th); return [B.hc[0] + Math.sin(az) * s, B.hc[1] + h, B.hc[2] + Math.cos(az) * s]; }
function domePt(B, az, th, off) { const r = B.headR(az, th) + off, s = Math.sin(th); return [B.hc[0] + Math.sin(az) * s * r, B.hc[1] + Math.cos(th) * r, B.hc[2] + Math.cos(az) * s * r]; }

function dressUp(look, B, job, castId) {
  const D = HUMAN.data(), T = new Tailor(B), b = HUMAN.bone, P = B.P, female = B.female, W = B.waist, nz = B.j('neck_01')[2], NY = B.neckY, SX = Math.abs(B.j('upperarm_l')[0]), SY = B.j('upperarm_l')[1], K = B.h / 2.1;
  const hood = look.hairStyle === 'hood', out = look.outfit || '#666666', out2 = look.outfit2 || shade(out, -0.3), acc = look.accent || '#e0c050', skin = look.skin;
  const over = look.gi ? 'gi' : look.vest ? 'vest' : look.tank ? 'tank' : (look.jacket || look.coat) ? 'jacket' : null, tee = !!look.sleeve && !look.sleeveless;
  const barefoot = look.boots === skin, pantsC = look.pants || '#333344', bootsC = look.boots || out2, pc = new THREE.Color(pantsC), denim = pc.b > pc.r + 0.05 && pc.b > 0.25;
  const arm = (v, cut) => 0.25 + ((cut - B.armT[v]) * 0.3 - 0.25) * smooth(0.12, 0.5, D.armW[v]);   // sleeves end at `cut` along the arm
  const hole = (v, k = 0.42) => (k - D.armW[v]) * 0.16;                                              // sleeveless armholes
  const trunk = v => (0.5 - D.armW[v]) * 0.2, jag = (x, z, n, s) => { const a = Math.atan2(x, z); return Math.pow(Math.abs(Math.sin(a * n + s)), 0.6) * 0.5 + Math.abs(Math.sin(a * n * 2.7 + s * 3)) * 0.5; };
  const crew = (y, z, d = 0.02) => NY + d - y - Math.max(0, z - nz) * 0.75;
  const openF = (x, y, z, g) => z > nz - 0.01 ? Math.abs(x) - g(y) : 0.2;
  const cl = (c, k, o) => { const m = clothMaterial(c, k, o); m.skinning = true; return m; };
  T.coat = !!look.coat;

  // ---- trousers
  if (!look.dress) {
    const tucked = !barefoot && (look.coat || look.cargo || look.tuck), hem = barefoot ? B.ankle + 0.075 : tucked ? B.ankle + 0.1 : B.ankle - 0.03, baggy = look.baggy;
    T.cut(cl(pantsC, look.coat ? 'leather' : denim ? 'denim' : look.gi ? 'heavy' : 'cotton', { crease: look.coat ? 0.016 : denim ? 0.025 : 0.020 }), {
      f: (v, x, y, z) => [W + 0.012 - y, y - hem - (look.tornHem ? jag(Math.abs(x) - 0.2, z, 3, x > 0 ? 1 : 2) * 0.055 : 0), trunk(v)],
      off: (v, x, y) => baggy ? 0.014 + 0.046 * smooth(B.crotch + 0.12, B.knee + 0.1, y) : 0.006 + (look.cargo ? 0.012 : 0.007) * smooth(W, B.crotch - 0.05, y) + (tucked ? 0 : 0.014 * smooth(B.knee, B.ankle, y)),
      torn: look.tornHem, smooth: baggy ? 14 : 9, fold: baggy ? 0.011 : 0.006, foldScale: 1, foldFn: (x, y, z) => { const n = smooth(B.knee - 0.02, B.ankle, y), kn = Math.exp(-(((y - B.knee) / 0.1) ** 2)), s = x > 0 ? 1 : 2.3; return clothFold(x, y, z, 1) + (n * 0.55 + kn * 0.35) * Math.sin(y * 74 + noise3(x * 14, y * 9, z * 14, s) * 2.6); } });
    if (look.cargo) for (const s of [-1, 1]) { const th = B.j(s > 0 ? 'thigh_l' : 'thigh_r'), y0 = B.crotch - 0.16; T.sheet(cl(pantsC, 'cotton'), b[s > 0 ? 'thigh_l' : 'thigh_r'], 5, 5, (u, v) => { const a = (u - 0.5) * 1.1, r = 0.118 * K + 0.012 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI); return [th[0] + s * (0.012 + Math.cos(a) * r), y0 - v * 0.15, th[2] - 0.005 + Math.sin(a) * r * (s > 0 ? -1 : 1)]; }, { thick: 0.02 }); }
  }
  // ---- top
  const top = (c, kind, o) => T.cut(cl(c, kind, o.mat), { smooth: 6, fold: 0.004, ...o });
  if (look.dress) {
    const line = NY - 0.2 * K, strap = x => 0.013 - Math.abs(Math.abs(x) - 0.085 * K);
    top(look.dress, 'cotton', look.sleeveless ? { f: (v, x, y, z) => [y - W + 0.03, hole(v, 0.3), Math.max(line - y - 0.1 * x * x + (z < nz - 0.02 ? -0.02 : 0), Math.min(strap(x), NY - 0.01 - y))], off: () => 0.003, smooth: 5, fold: 0.003 }
      : { f: (v, x, y, z) => [y - W + 0.03, arm(v, 0.55), crew(y, z, -0.01)], off: () => 0.004, smooth: 6 });
    T.cut(cl(shade(look.dress, -0.22), 'cotton'), { f: (v, x, y) => [y - W + 0.012, W + 0.045 - y, trunk(v)], gap: 0.004, smooth: 4, sub: 1 });
    const [hw, zf, zb] = B.section(W), y1 = look.sleeveless ? B.knee - 0.1 : B.ankle + 0.12, cz = (zf + zb) / 2;
    T.drape(cl(look.dress, 'cotton', { wind: 1 }), { y0: W + 0.01, y1, rows: 20, seg: 84, follow: 0.75, r: (t, ph, y) => { const [h2, f2, b2] = B.section(Math.max(y, B.crotch + 0.04)), g = 0.012 + 0.19 * Math.pow(t, 0.8), fl = 1 + (0.02 + 0.10 * t) * Math.sin(ph * 13 + Math.sin(ph * 4) * 1.4) * smooth(0.05, 0.5, t); return [Math.sin(ph) * (h2 + g) * fl, (f2 + b2) / 2 + Math.cos(ph) * ((f2 - b2) / 2 + g * 0.95) * fl]; }, shade: (t, ph) => 0.8 + 0.2 * Math.sin(ph * 13 + Math.sin(ph * 4) * 1.4) });
  } else if (over === 'gi') {
    const yV = W + 0.1, vee = (x, y, z) => z > nz - 0.03 ? Math.abs(x) - (y - yV) * 0.23 : 0.12 + (NY + 0.0 - y);
    const giF = (v, x, y, z) => [y - W + 0.03, hole(v, 0.66) + (jag(z, y - SY, 3, x > 0 ? 0 : 2) - 0.5) * 0.03, vee(x, y, z), NY + 0.045 - y - Math.abs(x) * 0.1];
    top(out, 'heavy', { f: giF, off: (v, x, y) => 0.016 + 0.016 * smooth(NY, W, y), smooth: 14, fold: 0.010, torn: true });
    T.cut(cl(shade(out, -0.05), 'heavy', { crease: 0.012 }), { f: (v, x, y, z) => { const d = z > nz - 0.03 ? vee(x, y, z) : NY + 0.04 - y; return [d, 0.052 - d, hole(v, 0.45), y - W + 0.02]; }, gap: 0.006, off: () => 0.004, smooth: 5, sub: 1, thick: 0.01 });
    for (const [p0, p1] of [[-1.25, 1.25], [Math.PI - 1.35, Math.PI + 1.35]]) T.drape(cl(out, 'heavy', { wind: 0.5 }), { y0: W + 0.02, y1: B.crotch - 0.1, rows: 9, seg: 30, ph0: p0, ph1: p1, follow: 0.95, hem: ph => (jag(Math.sin(ph), Math.cos(ph), 7, 1) - 0.5) * 0.03, r: (t, ph, y) => { const [h2, f2, b2] = B.section(Math.max(y, B.crotch + 0.05)), g = 0.03 + 0.035 * t + 0.008 * Math.sin(ph * 9) * t; return [Math.sin(ph) * (h2 + g), (f2 + b2) / 2 + Math.cos(ph) * ((f2 - b2) / 2 + g)]; } });
  } else if (over === 'tank') {
    top(out, 'cotton', { f: (v, x, y, z) => { const a = Math.abs(x), front = z > nz, yS = front ? NY - 0.13 * K : NY - 0.07; return [y - W + 0.03, hole(v, 0.24), 0.7 * SX - a + Math.max(0, SY - 0.13 - y) * 2, Math.max(yS - y + a * 0.25, a - 0.075 * K), NY - 0.012 - y + a * 0.1]; }, off: () => 0.002, smooth: 3, fold: 0.0025 });
  } else {
    const shirtC = over ? (look.shirt || '#f2f2ee') : tee ? look.sleeve : out, cut = tee || over === 'vest' ? 0.62 : over ? 1.0 : 1.93;
    if (!look.sleeveless || over === 'vest') top(shirtC, 'cotton', { f: (v, x, y, z) => [y - W + (over || tee ? 0.03 : 0.03), arm(v, cut), over === 'jacket' && look.coat ? Math.min(crew(y, z), z > nz ? Math.abs(x) - (y - (SY - 0.16)) * 0.5 : 1) : crew(y, z)], off: (v, x, y) => 0.005 + (tee || over === 'vest' ? 0.012 * smooth(0.1, 0.5, B.armT[v]) * D.armW[v] : 0.004), smooth: 7, fold: 0.0055 });
    else top(out, 'cotton', { f: (v, x, y, z) => [y - W + 0.03, hole(v, 0.4), crew(y, z, -0.01)], off: () => 0.004, smooth: 5 });
  }
  if (over === 'vest') { // quilted puffer vest, open at the front, with a stand-up collar and piping
    const g = y => 0.05 + Math.max(0, y - SY + 0.02) * 0.1 + Math.max(0, W + 0.18 - y) * 0.12, vf = (v, x, y, z) => [y - W + 0.035, hole(v, 0.36), NY + 0.05 - y - Math.max(0, z - nz) * 0.45, openF(x, y, z, g)];
    top(out, 'nylon', { f: vf, off: (v, x, y) => 0.024, smooth: 10, sub: 2, fold: 0.013, thick: 0.02, open: false, foldFn: (x, y, z) => Math.sqrt(Math.abs(Math.sin((y - W) * 41 / K))) * 1.1 - 0.75 + noise3(x * 26, y * 30, z * 26, 4) * 0.22, mat: { crease: 0.016 } });
    T.cut(cl('#f0f0ea', 'cotton', { crease: 0.004 }), { f: (v, x, y, z) => { const d = z > nz - 0.01 ? Math.abs(x) - g(y) : 0.2; return [d + 0.002, 0.015 - d, y - W + 0.035, NY - 0.03 - y]; }, gap: 0.013, smooth: 1, sub: 1, thick: 0.02 });
  }
  if (over === 'jacket') {
    const g = look.coat ? y => 0.045 + Math.max(0, y - SY + 0.16) * 0.42 + Math.max(0, W + 0.1 - y) * 0.2 : y => 0.055 + Math.max(0, y - SY + 0.12) * 0.3, kind = look.coat ? 'leather' : 'cotton';
    top(out, kind, { f: (v, x, y, z) => [y - W + (look.coat ? 0.02 : 0.05), arm(v, look.coat ? 1.96 : 1.9), NY + (look.coat ? 0.09 : 0.05) - y - Math.max(0, z - nz) * 0.4, openF(x, y, z, g)], off: (v, x, y) => 0.013, smooth: 9, fold: 0.0075, sub: 1, thick: 0.012, mat: { crease: 0.03 } });
    if (look.coat) {
      T.drape(cl(out, 'leather', { wind: 1.2, crease: 0.03 }), { y0: W + 0.02, y1: B.ankle + 0.06, rows: 26, seg: 72, ph0: 0.38, ph1: Math.PI * 2 - 0.38, follow: 0.55, r: (t, ph, y) => { const [h2, f2, b2] = B.section(Math.max(y, B.crotch + 0.05)), gg = 0.03 + 0.22 * Math.pow(t, 1.1), fl = 1 + 0.09 * t * Math.sin(ph * 7 + Math.sin(ph * 3)), op = 1 - 0.0 * t; return [Math.sin(ph) * (h2 + gg) * fl * op, (f2 + b2) / 2 + Math.cos(ph) * ((f2 - b2) / 2 + gg * 1.25) * fl]; }, shade: (t, ph) => 0.85 + 0.15 * Math.sin(ph * 7 + Math.sin(ph * 3)) });
      for (const s of [-1, 1]) T.cut(cl('#2c2c32', 'leather', { rough: 0.35 }), { f: (v, x, y, z) => { const d = (x * s * 0.75 + (y - (SY - 0.2)) * 0.66); return z > nz - 0.02 ? [0.017 - d, 0.017 + d, trunk(v), SY + 0.05 - y] : [-0.1, -0.1, -0.1, -0.1]; }, gap: 0.007, smooth: 2, sub: 1, thick: 0.008 }); // crossed chest straps
    }
  }
  // ---- plate armour, leather-strip skirts and capes for soldiers
  if (look.plate) {
    const pm = k => cl(look.plate, 'leather', { metal: 0.95, rough: 0.3, crease: k || 0.002, rep: 30 }), half = look.plateKind === 'half';
    if (!half) T.cut(pm(), { f: (v, x, y, z) => [y - W + 0.0, hole(v, 0.3), NY - 0.03 - y - Math.max(0, z - nz) * 0.5], off: () => 0.012, smooth: 12, thick: 0.014, gap: 0.01, fold: 0.012, foldFn: (x, y, z) => (y < SY - 0.24 ? (Math.sin((y - W) * 62) > 0 ? 0.5 : 0) : Math.exp(-((Math.abs(x) - 0.09) ** 2 + (y - SY + 0.13) ** 2) * 130) * 0.8) });
    for (const [a0, a1] of [[1.28, 1.94]]) T.cut(pm(), { f: v => [(B.armT[v] - a0) * 0.28, (a1 - B.armT[v]) * 0.28, (D.armW[v] - 0.6) * 0.3], gap: 0.008, smooth: 4, thick: 0.01 });
    T.cut(pm(), { f: (v, x, y) => [B.knee + 0.05 - y, y - B.ankle - 0.09, D.legW[v] - 0.5], gap: 0.016, smooth: 6, thick: 0.012, fold: 0.006, foldFn: (x, y, z) => Math.exp(-(((y - B.knee) / 0.04) ** 2)) });
  }
  if (look.skirt) for (const [k, len, c] of [[0, 0.3, look.skirt], [1, 0.2, shade(look.skirt, 0.12)]]) T.drape(cl(c, 'leather'), { y0: W + 0.01, y1: W - len - 0.06, rows: 8, seg: 132, follow: 0.9, shade: (t, ph) => (Math.abs(((ph / 6.2832 * 22 + k * 0.5) % 1) - 0.5) > 0.42 ? 0.35 : 1), hem: ph => -0.02 * Math.sin((((ph / 6.2832 * 22 + k * 0.5) % 1)) * Math.PI), r: (t, ph, y) => { const [h2, f2, b2] = B.section(Math.max(y, B.crotch + 0.04)), g = 0.02 + 0.05 * t + k * 0.01 + 0.007 * Math.sin((((ph / 6.2832 * 22 + k * 0.5) % 1)) * Math.PI); return [Math.sin(ph) * (h2 + g), (f2 + b2) / 2 + Math.cos(ph) * ((f2 - b2) / 2 + g)]; } });
  if (look.cape) T.drape(cl(look.cape, 'heavy', { wind: 1.4, crease: 0.026 }), { y0: SY + 0.05, y1: B.knee - 0.15, rows: 26, seg: 50, ph0: Math.PI - 1.35, ph1: Math.PI + 1.35, follow: 0.12, bone: b.spine_03, r: (t, ph) => { const fl = 1 + 0.09 * t * Math.sin(ph * 12), hw = SX * 0.92 + 0.12 * t; return [Math.sin(ph) * hw * fl, -0.07 + Math.cos(ph) * (0.075 + 0.2 * Math.pow(t, 0.8)) * fl]; }, shade: (t, ph) => 0.82 + 0.18 * Math.sin(ph * 12) });
  // ---- cloak (the Stranger) and sash/scarf
  if (look.cloak || hood) {
    const cm = cl(out2, 'heavy', { wind: 1.1, crease: 0.03 }), yT = NY + 0.03;
    T.drape(cm, { y0: yT, y1: B.knee - 0.18, rows: 30, seg: 80, ph0: 0.5, ph1: Math.PI * 2 - 0.5, follow: 0.25, bone: b.spine_03, r: (t, ph, y) => { const sh = Math.min(1, t * 5.2), aw = smooth(0, 1, sh), back = Math.max(0, -Math.cos(ph)), hw = 0.075 + aw * (SX + 0.045 - 0.0) + 0.16 * Math.pow(t, 1.2), hz = 0.09 + aw * 0.105 + 0.16 * t, fl = 1 + 0.07 * t * Math.sin(ph * 11 + Math.sin(ph * 4) * 1.2); return [Math.sin(ph) * hw * fl, nz - 0.005 + Math.cos(ph) * hz * fl - back * 0.02]; }, shade: (t, ph) => 0.82 + 0.18 * Math.sin(ph * 11 + Math.sin(ph * 4) * 1.2) });
  }
  if (look.scarf) { const sm = cl(look.scarf, 'heavy', { crease: 0.02 }); T.sheet(sm, b.neck_01, 60, 8, (u, v) => { const a = u * Math.PI * 2, r = 0.085 * K + 0.028 * Math.sin(v * Math.PI) + 0.006 * Math.sin(a * 5 + v * 6); return [Math.sin(a) * r * 1.12, NY + 0.055 - v * 0.085 - Math.cos(a) * 0.02, nz + 0.005 + Math.cos(a) * r]; }, { wrap: true, w: () => new Map([[b.neck_01, 0.5], [b.spine_03, 0.5]]) }); }
  // ---- belt
  if (look.gi) {
    T.cut(cl(acc, 'heavy', { crease: 0.012 }), { f: (v, x, y) => [y - W + 0.02, W + 0.036 - y, trunk(v)], gap: 0.012, off: () => 0.012, smooth: 6, thick: 0.012 });
    const [, zf] = B.section(W); for (const s of [-1, 1]) T.sheet(cl(acc, 'heavy', { wind: 0.5 }), b.pelvis, 3, 12, (u, v) => [s * (0.012 + v * 0.045) + (u - 0.5) * 0.05, W + 0.008 - v * 0.33, zf + 0.055 + Math.sin(v * 3) * 0.02 - v * 0.01], { loose: (u, v) => v * 0.8, w: (p, u, v) => new Map([[b.pelvis, 1 - v * 0.5], [s > 0 ? b.thigh_l : b.thigh_r, v * 0.5]]) });
    T.sheet(cl(acc, 'heavy'), b.pelvis, 14, 8, (u, v) => { const a = u * 6.283, h = (v - 0.5) * Math.PI; return [Math.sin(a) * Math.cos(h) * 0.034, W + 0.008 + Math.sin(h) * 0.026, zf + 0.048 + Math.cos(a) * Math.cos(h) * 0.022]; }, { wrap: true, thick: 0 });
  } else if (!look.dress) {
    const bc = look.accent && !look.sleeve ? acc : '#3a2a1c';
    T.cut(cl(over === 'tank' || look.coat ? '#2e241a' : bc, 'leather', { crease: 0.008 }), { f: (v, x, y) => [y - W + 0.014, W + 0.026 - y, trunk(v)], gap: 0.009, off: () => 0.004, smooth: 4, thick: 0.01 });
  }
  // ---- arms
  const gl = look.gloves || (job === 'brawler' ? '#1a1a1a' : null), rGun = look.gunArm;
  const side = (x, s) => (x * s > 0 ? 1 : -1);
  if (gl || look.coat) T.cut(cl(gl || '#101012', 'leather', { crease: 0.012 }), { f: (v, x) => [(B.armT[v] - (look.coat ? 1.6 : 1.9)) * 0.28, (D.armW[v] - 0.6) * 0.3, look.coat ? 1 : (0.55 - D.fingW[v]) * 0.05], gap: 0.0035, smooth: 1, sub: 0, thick: 0.004 });
  if (look.wraps) T.cut(cl(look.wraps, 'cotton', { crease: 0.01 }), { f: (v) => [(B.armT[v] - 1.42) * 0.28, (2.26 - B.armT[v]) * 0.28, (D.armW[v] - 0.6) * 0.3], gap: 0.004, off: () => 0.003, smooth: 1, sub: 1, fold: 0.0045, foldFn: (x, y, z) => Math.abs(Math.sin((y * 0.8 + x * 0.5 * Math.sign(x)) * 70 + z * 8)) - 0.4 });
  if (look.wristband) T.cut(cl('#2a1e14', 'leather'), { f: (v, x) => x > 0 ? Math.min((B.armT[v] - 1.5) * 0.28, (1.9 - B.armT[v]) * 0.28, (D.armW[v] - 0.6) * 0.3) : -0.1, gap: 0.006, smooth: 2, thick: 0.008 });
  if (look.armor) { // layered guards: chest harness, bracers, shin plates
    T.cut(cl(acc, 'leather', { rough: 0.35, metal: 0.55, crease: 0.01 }), { f: v => [(B.armT[v] - 1.3) * 0.28, (1.92 - B.armT[v]) * 0.28, (D.armW[v] - 0.6) * 0.3], gap: 0.008, smooth: 4, thick: 0.01, fold: 0.006, foldFn: (x, y, z) => (Math.sin((y * 0.7 + Math.abs(x) * 0.7) * 60) > 0.2 ? 0.6 : 0) });
    T.cut(cl(shade(out, -0.4), 'leather'), { f: (v, x, y, z) => [y - (SY - 0.26), SY - 0.03 - y, trunk(v), 0.2], gap: 0.008, smooth: 5, thick: 0.012 });
    T.cut(cl(acc, 'leather', { rough: 0.35, metal: 0.55, crease: 0.004 }), { f: (v, x, y, z) => { const d = (x * 0.7 + (y - (SY - 0.16)) * 0.71); return [0.02 - d, 0.02 + d, trunk(v), SY + 0.04 - y]; }, gap: 0.012, smooth: 2, thick: 0.01 });
  }
  if (look.satchel) T.cut(cl(look.satchel, 'leather'), { f: (v, x, y, z) => { const d = (x * 0.68 + (y - (SY - 0.22)) * 0.6); return [0.02 - d, 0.02 + d, trunk(v), SY + 0.06 - y]; }, gap: 0.014, smooth: 3, thick: 0.01 });
  if (look.chain) T.cut(cl('#dfe3ea', 'cotton', { metal: 1, rough: 0.22, crease: 0, rep: 60 }), { f: (v, x, y, z) => { const d = y - (NY - 0.012) + Math.max(0, z - nz) * (1.9 - Math.min(1, Math.abs(x) * 6)); return [0.0045 - d, d + 0.0045, trunk(v)]; }, gap: 0.004, smooth: 0, thick: 0.006, sub: 1, open: true });
  // ---- boots
  if (!barefoot) {
    const bm = cl(bootsC, look.dress ? 'hide' : 'leather', { crease: 0.014 }), topY = look.coat ? B.knee + 0.04 : look.cargo || look.tuck ? B.ankle + 0.24 : look.dress ? B.ankle + 0.02 : B.ankle + 0.07;
    T.cut(bm, { f: (v, x, y) => [topY - y, y - B.ankle + 0.05, D.legW[v] - 0.5], gap: look.coat || look.cargo || look.tuck ? 0.014 : 0.003, off: () => 0.005, smooth: 5, fold: 0.003, thick: 0.012 });
    for (const S of ['l', 'r']) shoe(T, B, S, bm, cl(shade(bootsC, -0.55), 'hide', { rough: 0.8 }), look.dress ? 0.012 : 0.02);
    for (let v = 0; v < D.nv; v++) if (D.footW[v] > 0.3 && P[v * 3 + 1] < B.ankle + 0.02) T.cover[v] = 1;
  }
  // ---- head wear
  if (look.cap) {
    const cm = cl(look.cap, 'cotton', { crease: 0.008 }), h0 = az => 0.036 + Math.cos(az) * 0.012, rim = az => { const p = headPt(B, az, h0(az), 0.012); return Math.acos(clamp(h0(az) / Math.hypot(p[0] - B.hc[0], p[1] - B.hc[1], p[2] - B.hc[2]), -1, 1)); };
    const crown = (az, k, off) => { const p = domePt(B, az, rim(az) * (1 - k), off + 0.010 * Math.sin(k * Math.PI) + 0.012 * k); p[1] += 0.016 * Math.sin(Math.min(1, k * 1.5) * Math.PI / 2) * (0.6 + 0.5 * Math.max(0, Math.cos(az))); return p; };
    T.sheet(cm, b.head, 60, 16, (u, v) => crown(u * Math.PI * 2, v, 0.012), { wrap: true, flip: true, color: (u, v) => (Math.abs(((u * 6 + 0.5) % 1) - 0.5) < 0.03 ? 0.75 : 1) });
    if (look.capPanel) { const pm = new THREE.MeshStandardMaterial({ map: capPanelTex(look.capPanel, look.capLogo || '#c02020'), roughness: 0.85, side: THREE.DoubleSide, skinning: true }); T.sheet(pm, b.head, 16, 10, (u, v) => crown((u - 0.5) * 1.35, v * 0.62, 0.0145), { ru: 1, rv: 1, flip: true, thick: 0.002 }); }
    const brimM = cl(look.capBrim || look.cap, 'cotton', { crease: 0.004 });
    T.sheet(brimM, b.head, 28, 8, (u, v) => { const az = (u - 0.5) * 2.3, p = headPt(B, az, h0(az) + 0.004, 0.012), k = Math.cos(az * 0.66), x = p[0] * (1 + v * 0.18), z = p[2] + v * 0.125 * Math.pow(Math.max(0, k), 0.6); return [x, p[1] + 0.012 - v * 0.022 - (x * x) * 2.4 * (0.3 + v * 0.7), z]; }, { thick: 0.006, flip: true });
  }
  if (look.headband) {
    const hm = cl(look.headband, 'cotton', { crease: 0.012 }), hh = az => 0.052 + 0.02 * Math.cos(az);
    T.sheet(hm, b.head, 64, 5, (u, v) => { const az = u * Math.PI * 2, p = headPt(B, az, hh(az) + (v - 0.5) * 0.05, 0.019 + 0.004 * Math.sin(v * Math.PI) + 0.002 * Math.sin(az * 9 + v * 5)); return p; }, { wrap: true, flip: true, thick: 0.004 });
    const k = headPt(B, Math.PI, hh(Math.PI), 0.026), L = look.bandTails || 0.3;
    T.sheet(hm, b.head, 12, 7, (u, v) => { const a = u * 6.283, h = (v - 0.5) * Math.PI; return [k[0] + Math.sin(a) * Math.cos(h) * 0.026, k[1] + Math.sin(h) * 0.02, k[2] + Math.cos(a) * Math.cos(h) * 0.018]; }, { wrap: true, thick: 0 });
    for (const s of [-1, 1]) T.sheet(cl(look.headband, 'cotton', { wind: 2.4 }), b.head, 3, 16, (u, v) => [k[0] + s * (0.008 + v * 0.05) + (u - 0.5) * 0.045, k[1] - v * L * (s > 0 ? 1 : 0.86) + 0.0, k[2] - 0.012 - Math.sin(v * 2.4) * 0.07], { loose: (u, v) => v });
  }
  if (hood) {
    const hm = cl(look.outfit2 || out, 'heavy', { crease: 0.026 });
    T.sheet(hm, b.head, 40, 30, (u, v) => { const az = Math.PI + (u - 0.5) * 2 * (Math.PI - 0.72 + 0.1 * Math.sin(v * 3)), th = 0.02 + v * 2.28, c = Math.max(0, Math.cos(az)); const p = domePt(B, az, Math.min(th, 1.75), 0.036 + 0.02 * smooth(0.6, 1.4, th)); if (th > 1.75) { const q = (th - 1.75) / 0.55, a = az; p[1] -= q * 0.17; const [hw, zf, zb] = B.section(NY + 0.02), rx = 0.12 + q * 0.09; p[0] = p[0] * (1 - q) + Math.sin(a) * rx * q; p[2] = p[2] * (1 - q) + (nz + Math.cos(a) * (0.115 + q * 0.03)) * q; } p[2] += c * 0.05 * smooth(0.2, 1.1, th) * smooth(2.2, 1.4, th); p[1] += 0.02 * Math.exp(-th * 3) - 0.0; return p; }, { w: (p, u, v) => { const k = smooth(0.76, 0.98, v); return new Map([[b.head, 1 - k], [b.spine_03, k]]); }, thick: 0.01, flip: true });
  }
  return T;
}
// a lofted shoe around the foot, with a separate sole
function shoe(T, B, S, upper, soleM, sole) {
  const D = HUMAN.data(), P = B.P, bf = HUMAN.bone['foot_' + S], bb = HUMAN.bone['ball_' + S], sg = S === 'l' ? 1 : -1, an = B.j('foot_' + S), ball = B.j('ball_' + S);
  const n = 22, sec = Array.from({ length: n + 1 }, () => [9, -9, 0]); let z0 = 9, z1 = -9; const dx = (ball[0] - an[0]) / (ball[2] - an[2]);
  for (let v = 0; v < D.nv; v++) if (D.footW[v] > 0.4 && P[v * 3] * sg > 0 && P[v * 3 + 1] < B.ankle + 0.05) { z0 = Math.min(z0, P[v * 3 + 2]); z1 = Math.max(z1, P[v * 3 + 2]); }
  for (let v = 0; v < D.nv; v++) if (D.footW[v] > 0.4 && P[v * 3] * sg > 0 && P[v * 3 + 1] < B.ankle + 0.05) { const k = Math.round((P[v * 3 + 2] - z0) / (z1 - z0) * n), x = P[v * 3] - an[0] - (P[v * 3 + 2] - an[2]) * dx; for (let i = Math.max(0, k - 1); i <= Math.min(n, k + 1); i++) { sec[i][0] = Math.min(sec[i][0], x); sec[i][1] = Math.max(sec[i][1], x); sec[i][2] = Math.max(sec[i][2], P[v * 3 + 1]); } }
  for (let it = 0; it < 4; it++) { const o = sec.map(s => s.slice()); for (let i = 1; i < n; i++) for (let k = 0; k < 3; k++) sec[i][k] = (o[i - 1][k] + o[i][k] * 2 + o[i + 1][k]) / 4; }
  const zz0 = z0 - 0.014, zz1 = z1 + 0.022, at = s => { const t = clamp(((zz0 + (zz1 - zz0) * s) - z0) / (z1 - z0), 0, 1) * n, i = Math.min(n - 1, Math.floor(t)), f = t - i; return [0, 1, 2].map(k => sec[i][k] + (sec[i + 1][k] - sec[i][k]) * f); };
  const ends = s => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s * 2 - 1), 6)), 0.42), w = p => { const k = smooth(ball[2] - 0.02, ball[2] + 0.04, p[2]); return new Map([[bf, 1 - k], [bb, k]]); };
  const ring = (s, a, g, y0, yk) => { const [a0, a1, h] = at(s), e = ends(s), z = zz0 + (zz1 - zz0) * s, cx = an[0] + (z - an[2]) * dx + (a0 + a1) / 2, hw = ((a1 - a0) / 2 + g) * (0.35 + 0.65 * e) * (e > 0 ? 1 : 0), H = (Math.min(h, B.ankle + 0.045) + 0.012 - y0) * (0.55 + 0.45 * e) * yk; const c = Math.cos(a), sn = Math.sin(a), q = 0.72; return [cx + Math.sign(c) * Math.pow(Math.abs(c), q) * hw, y0 + (sn < 0 ? 0 : Math.pow(sn, 0.85) * H), z]; };
  T.sheet(upper, bf, 26, 26, (u, v) => ring(v, u * Math.PI * 2, 0.011, sole * 0.6, 1), { wrap: true, w, thick: 0, flip: false, ru: 0.12, rv: 0.2 });
  T.sheet(soleM, bf, 26, 24, (u, v) => { const p = ring(v, u * Math.PI * 2, 0.017, 0, 1); p[1] = u < 0.5 ? sole * 1.25 : 0; return p; }, { wrap: true, w, thick: 0, flip: false, ru: 0.12, rv: 0.2 });
}

// ------------------------------------------------------------------ building a person
// alignment of a limb: rest direction and hinge -> pointing straight down, bending about -x
function alignQ(dir, hinge, dir2, hinge2) {
  const M = (d, h) => { const y = d.clone().normalize(), x = h.clone().addScaledVector(y, -h.dot(y)).normalize(), z = new THREE.Vector3().crossVectors(x, y); return new THREE.Matrix4().makeBasis(x, y, z); };
  return new THREE.Quaternion().setFromRotationMatrix(M(dir2, hinge2).multiply(M(dir, hinge).transpose()));
}
function rigOf(B) {
  if (B.rig) return B.rig;
  const V = n => new THREE.Vector3(...B.j(n)), A = {}, dn = new THREE.Vector3(0, -1, 0), I = new THREE.Quaternion(); HUMAN.data().bones.forEach(n => { A[n] = I; });
  for (const S of ['l', 'r']) {
    const s = S === 'l' ? 1 : -1, sh = V('upperarm_' + S), el = V('lowerarm_' + S), ha = V('hand_' + S), mi = V('middle_01_' + S), ix = V('index_01_' + S), pk = V('pinky_01_' + S);
    const ud = el.clone().sub(sh), fd = ha.clone().sub(el), hx = new THREE.Vector3().crossVectors(ud, fd).normalize(), mx = new THREE.Vector3(-1, 0, 0);
    A['upperarm_' + S] = alignQ(ud, hx, dn, mx); A['lowerarm_' + S] = alignQ(fd, hx, dn, mx);
    const hq = alignQ(mi.clone().sub(ha), ix.clone().sub(pk), dn, new THREE.Vector3(-s * 0.35, 0, 1)); A['hand_' + S] = hq; for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) for (const k of [1, 2, 3]) A[`${f}_0${k}_${S}`] = hq;
    const hp = V('thigh_' + S), kn = V('calf_' + S), an = V('foot_' + S), px = new THREE.Vector3(1, 0, 0); A['thigh_' + S] = alignQ(kn.clone().sub(hp), px, dn, px); A['calf_' + S] = alignQ(an.clone().sub(kn), px, dn, px);
  }
  const L = HUMAN.data().bones, inv = L.map(n => A[n].clone().invert());
  return (B.rig = { A, inv, list: L, Al: L.map(n => A[n]) });
}
const BSPHERE = () => new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.2);
function headGeos(B) { // body and head skin, lashes, teeth, with morph targets on the head
  if (B.geos) return B.geos;
  const D = HUMAN.data();
  const make = (tris, morphs, extra) => {
    const m = new Map(), idx = []; for (const t of tris) { let i = m.get(t); if (i == null) { i = m.size; m.set(t, i); } idx.push(i); }
    const n = m.size, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), fu = new Float32Array(n * 2), mk = new Uint8Array(n * 4), si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4), sv = new Uint16Array(n), N = extra ? HUMAN.normals(B.P, Array.from(tris, t => D.src[t]), D.nv) : B.N;
    m.forEach((i, r) => { const v = D.src[r]; sv[i] = v; for (let k = 0; k < 3; k++) { pos[i * 3 + k] = B.P[v * 3 + k]; nor[i * 3 + k] = N[v * 3 + k]; } for (let k = 0; k < 2; k++) { uv[i * 2 + k] = D.uv[r * 2 + k] / 65535; fu[i * 2 + k] = D.fuv[v * 2 + k] / 65535; } for (let k = 0; k < 4; k++) { mk[i * 4 + k] = D.mask[v * 4 + k]; si[i * 4 + k] = D.skin[v * 4 + k]; sw[i * 4 + k] = D.weight[v * 4 + k]; } });
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); G.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); G.setAttribute('aFuv', new THREE.BufferAttribute(fu, 2)); G.setAttribute('aMask', new THREE.BufferAttribute(mk, 4, true)); G.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); G.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true)); G.setIndex(idx);
    if (morphs) { const sc = B.h / 2.1; G.morphTargetsRelative = true; G.morphAttributes.position = morphs.map(k => { const d = new Float32Array(n * 3), s = D.morphs[k]; for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) d[i * 3 + c] = s[sv[i] * 3 + c] * sc; const a = new THREE.BufferAttribute(d, 3); a.name = k; return a; }); }
    G.boundingSphere = BSPHERE(); return G;
  };
  const T = D.tri[0], head = [], body = [], isH = r => D.headW[D.src[r]] + D.neckW[D.src[r]] > 0.5; for (let i = 0; i < T.length; i += 3) (isH(T[i]) && isH(T[i + 1]) && isH(T[i + 2]) ? head : body).push(T[i], T[i + 1], T[i + 2]);
  return (B.geos = { make, body, head: make(head, ['blink', 'open', 'smile', 'angry']), lash: make(D.tri[1], ['blink', 'open', 'smile', 'angry'], true), teeth: make(D.tri[2], ['blink', 'open', 'smile', 'angry'], true) });
}
// shared parts for one look (geometry and materials are reused by every copy of the same person)
function lookParts(look, castId, job, lod) {
  if (look.skeleton) return skeletonParts(look);
  HUMAN.lod = lod; const key = (lod ? 'L' : '') + (castId || '') + '|' + (job || '') + JSON.stringify(look); if (HUMAN.looks[key]) return HUMAN.looks[key];
  const D = HUMAN.data(), female = !!(look.dress || look.female), old = !castId && look.hair && (c => c.getHSL({}).s < 0.15 && c.getHSL({}).l > 0.5)(new THREE.Color(look.hair)), B = HUMAN.body(look.body || HUMAN.castBody[castId] || (female ? 'woman' : old ? 'oldman' : 'man'));
  const T = dressUp(look, B, job, castId), g = headGeos(B), skin = skinMaterial(look, female), skinB = skinMaterial(look, female), list = [];
  if (window.CONFIG && CONFIG.photoFaces && castId && CAST[castId] && Img.get(CAST[castId].portrait)) { const t = new THREE.Texture(Img.get(CAST[castId].portrait)); t.needsUpdate = true; skin.userData.U.uPhoto.value = t; skin.userData.U.uPhotoK.value = 0.85; }
  skin.skinning = skinB.skinning = true; skin.morphTargets = true;
  // skin hidden under clothes is dropped
  const vis = []; for (let i = 0; i < g.body.length; i += 3) { const c = Math.min(T.cover[D.src[g.body[i]]], T.cover[D.src[g.body[i + 1]]], T.cover[D.src[g.body[i + 2]]]); const noArm = look.gunArm && B.P[D.src[g.body[i]] * 3] < 0 && B.armT[D.src[g.body[i]]] > 1.12 && D.armW[D.src[g.body[i]]] > 0.5; if (c < 0.022 && !noArm) vis.push(g.body[i], g.body[i + 1], g.body[i + 2]); }
  list.push({ geo: g.make(vis), mat: skinB }); list.push({ geo: g.head, mat: skin, face: true });
  const lm = GFX.mats.lash || (GFX.mats.lash = new THREE.MeshStandardMaterial({ color: 0x080504, roughness: 0.9, side: THREE.DoubleSide, skinning: true, morphTargets: true, transparent: true, opacity: 0.8 })), lmM = GFX.mats.lashM || (GFX.mats.lashM = Object.assign(lm.clone(), { opacity: 0.45, skinning: true, morphTargets: true }));
  const tm = GFX.mats.teeth || (GFX.mats.teeth = new THREE.MeshStandardMaterial({ color: lin('#e8e0d2'), roughness: 0.3, skinning: true, morphTargets: true }));
  list.push({ geo: g.lash, mat: female ? lm : lmM, face: true, noShadow: true }, { geo: g.teeth, mat: tm, face: true, noShadow: true });
  for (const p of T.parts) { p.geo.boundingSphere = BSPHERE(); list.push(p); }
  const hc = look.hairStyle === 'hood' ? null : hairCards(B, look, T), hm = hairMaterial(look.hair || '#2a1c12'); hm.skinning = true; if (hc) { hc.boundingSphere = BSPHERE(); list.push({ geo: hc, mat: hm }); }
  if (look.beard) { const bg = beardCards(B), m = hairMaterial(look.beard); m.skinning = true; if (bg) { bg.boundingSphere = BSPHERE(); list.push({ geo: bg, mat: m }); } }
  list.forEach((p, i) => { GFX.geos['hu' + key + i] = p.geo; }); GFX.mats['sk' + key] = skin; GFX.mats['skb' + key] = skinB;
  return (HUMAN.looks[key] = { B, list, female });
}

function buildCharacter(look, castId, job, lod) {
  if (CONFIG.graphics === 'low') lod = 1;
  const root = new THREE.Group(), { B, list, female, bare } = lookParts(look, castId, job, lod), D = HUMAN.data(), rig = rigOf(B);
  const bones = D.bones.map(n => { const b = new THREE.Bone(); b.name = n; return b; }), J = B.J, inverses = [];
  bones.forEach((b, i) => { const p = D.parents[i]; b.position.set(J[i * 3] - (p < 0 ? 0 : J[p * 3]), J[i * 3 + 1] - (p < 0 ? 0 : J[p * 3 + 1]), J[i * 3 + 2] - (p < 0 ? 0 : J[p * 3 + 2])); if (p >= 0) bones[p].add(b); inverses.push(new THREE.Matrix4().makeTranslation(-J[i * 3], -J[i * 3 + 1], -J[i * 3 + 2])); });
  root.add(bones[0]); const sk = new THREE.Skeleton(bones, inverses), I = new THREE.Matrix4(), faces = [];
  for (const p of list) { const m = new THREE.SkinnedMesh(p.geo, p.mat); m.bind(sk, I); m.castShadow = !p.noShadow; m.receiveShadow = true; if (p.face) { m.morphTargetInfluences = [0, 0, 0, 0]; faces.push(m); } root.add(m); }
  const bone = n => bones[HUMAN.bone[n]];
  // attachment points in the limb's own frame: -y runs down the limb, +z is forward
  const at = n => { const g = new THREE.Group(); g.quaternion.copy(rig.inv[HUMAN.bone[n]]); bone(n).add(g); return g; };
  const P = { hips: bone('pelvis'), torso: at('spine_03'), head: new THREE.Group(), arms: ['r', 'l'].map(S => ({ sh: at('upperarm_' + S), el: at('lowerarm_' + S), hand: at('hand_' + S), len: [Math.hypot(...[0, 1, 2].map(k => B.j('lowerarm_' + S)[k] - B.j('upperarm_' + S)[k])), Math.hypot(...[0, 1, 2].map(k => B.j('hand_' + S)[k] - B.j('lowerarm_' + S)[k]))] })), hipY: B.j('pelvis')[1] };
  const hb = B.j('head'); P.head.position.set(0, B.eyeY - hb[1] - 0.2, B.hc[2] - hb[2]); bone('head').add(P.head); // origin where the old head pivot was: eyes at y = 0.2
  // eyes
  const eyes = [], em = new THREE.MeshStandardMaterial({ map: eyeTexture(look.eyes || '#3a2a20'), roughness: 0.06, envMapIntensity: 1.3 });
  if (look.eyes && /#(50ff90|ff3030|ffffff)/i.test(look.eyes)) { em.emissive = lin(look.eyes); em.emissiveMap = em.map; em.emissiveIntensity = look.eyes === '#ffffff' ? 0.9 : 0.55; }
  for (let i = 0; i < 2; i++) { const e = B.eyes.slice(i * 4, i * 4 + 4), m = new THREE.Mesh(eyeGeo(), em); m.position.set(e[0] - hb[0], e[1] - hb[1], e[2] - hb[2]); m.scale.setScalar(e[3] * 0.985); m.receiveShadow = true; bone('head').add(m); eyes.push(m); }
  if (bare) { for (const e of eyes) e.scale.multiplyScalar(0.62); } else accessories(look, B, P, bone, female);
  if (look.helm || look.shield) outfitArmor(look, B, P, bone);
  if (look.weapon) addWeapon(P.arms[0].hand, look.weapon);
  root.userData = { P, B, rig, bones, eyes, faces, kind: 'human', h: B.h, job, look, seed: hashStr((castId || '') + (look.outfit || '')) % 997, style: look.weapon ? 'sword' : look.gunArm ? 'gun' : look.gi ? 'karate' : look.cloak || look.hairStyle === 'hood' ? 'lurk' : female ? 'calm' : 'boxer' };
  poseCharacter(root, 'stand', 0);
  return root;
}
function eyeGeo() { // sphere with a planar projection on the front and a slight corneal bulge
  if (GFX.geos.eyeball) return GFX.geos.eyeball;
  const g = new THREE.SphereGeometry(1, 28, 20), p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, y), b = z > 0 ? 0.07 * Math.exp(-r * r * 6) : 0; u.setXY(i, 0.5 + x * 0.5, 0.5 + y * 0.5); p.setXYZ(i, x * (1 + b), y * (1 + b), z * (1 + b)); }
  return (GFX.geos.eyeball = g);
}
function accessories(look, B, P, bone, female) {
  const part = (parent, geo, m, x = 0, y = 0, z = 0, s = 1, rot) => { const o = mesh(geo, m, x, y, z, s, parent); if (rot) o.rotation.set(rot[0], rot[1] || 0, rot[2] || 0); return o; }, K = B.h / 2.1;
  const grp = (n, p) => { const g = new THREE.Group(), j = B.j(n); g.position.set(p[0] - j[0], p[1] - j[1], p[2] - j[2]); bone(n).add(g); return g; }, acc = look.accent || '#c8a848';
  const [hw, zf] = B.section(B.waist);
  if (!look.gi && !look.dress && look.hairStyle !== 'hood') { const g = grp('pelvis', [0, B.waist + 0.006, zf + 0.026]), bm = GMETAL(look.coat ? '#c8ccd4' : '#c8a860', 0.25); part(g, GFX.rbox(0.072, 0.05, 0.012, 0.005), bm); part(g, GFX.rbox(0.045, 0.026, 0.014, 0.004), GMETAL('#4a4238', 0.5)); }
  if (look.glasses) {
    const g = grp('head', [0, B.eyeY + 0.006, B.eyes[2] + 0.034]), gm = GFX.mat('#08080c', { rough: 0.05, metal: 0.4 }), fr = GMETAL('#26262c', 0.3), ex = B.eyes[0];
    for (const s of [-1, 1]) { const l = part(g, GFX.sphere(0.034, 24, 14), gm, s * ex, -0.004, -0.008, [1, 0.72, 0.22], [0, s * 0.2, 0]); part(g, new THREE.TorusGeometry(0.034, 0.0024, 6, 32), fr, s * ex, -0.004, -0.007, [1, 0.72, 1], [0, s * 0.2, 0]); part(g, GFX.rbox(0.005, 0.006, 0.13, 0.002), fr, s * (ex + 0.041), 0.004, -0.078, 1, [0, s * 0.06, 0]); l.castShadow = false; }
    part(g, GFX.rbox(0.022, 0.004, 0.005, 0.002), fr, 0, 0.004, 0.0);
  }
  if (look.chain) { const zc = B.section(B.neckY - 0.2)[1], g = grp('spine_03', [0, B.neckY - 0.185, zc + 0.012]); for (const s of [-1, 1]) part(g, GFX.rbox(0.024, 0.04, 0.004, 0.002), GMETAL('#d0d4dc', 0.25), s * 0.009, 0, s * 0.002, 1, [0, 0, s * 0.2]); }
  if (look.shoulderPad) { // moulded leather pad with steel studs
    const a = new THREE.Group(), r = 0.122 * K, pm = GFX.mat(look.shoulderPad, { tex: 'leather', rough: 0.45 }); a.position.set(-0.012, -0.03, 0); a.rotation.z = -0.62; P.arms[1].sh.add(a); a.scale.set(1, 0.94, 1.08);
    part(a, GFX.sphere(r, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.47), pm); part(a, new THREE.TorusGeometry(r, 0.008, 8, 44), GMETAL('#8a8e98'), 0, 0.008, 0, 1, [Math.PI / 2]);
    for (let k = 0; k < 7; k++) { const th = k ? 0.62 : 0, ph = k * Math.PI / 3, d = new THREE.Vector3(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)), c = part(a, cone(0.015, 0.055, 12), GMETAL('#d0d4dc', 0.2), d.x * (r + 0.022), d.y * (r + 0.022), d.z * (r + 0.022)); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); } }
  if (look.coat) for (const s of [-1, 1]) { // layered steel pauldrons
    const S = s > 0 ? 'l' : 'r', a = P.arms[s > 0 ? 1 : 0].sh; for (let k = 0; k < 3; k++) part(a, GFX.sphere((0.118 - k * 0.006) * K, 28, 12, 0, Math.PI * 2, 0, Math.PI * (0.5 - k * 0.02)), GMETAL(k ? '#8a909c' : '#aab0bc', 0.24), s * (0.02 + k * 0.022), 0.012 - k * 0.036, 0, [1.05, 0.72, 1.1], [0, 0, -s * (0.42 + k * 0.16)]); }
  if (look.plate) for (const s of [-1, 1]) { const a = P.arms[s > 0 ? 1 : 0].sh; for (let k = 0; k < 3; k++) part(a, GFX.sphere((0.122 - k * 0.006) * K, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), GMETAL(k % 2 ? shade(look.plate, -0.15) : look.plate, 0.28), s * (0.004 + k * 0.016), 0.0 - k * 0.04, 0, [1.05, 0.8, 1.12], [0, 0, -s * (0.35 + k * 0.14)]); }
  if (look.armor) for (const s of [-1, 1]) { const a = P.arms[s > 0 ? 1 : 0].sh; part(a, GFX.sphere(0.112 * K, 26, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), GFX.mat(shade(look.outfit, -0.2), { rough: 0.3, metal: 0.7, tex: 'metal' }), s * 0.02, 0.0, 0, [1.05, 0.8, 1.12], [0, 0, -s * 0.5]); part(a, new THREE.TorusGeometry(0.114 * K, 0.007, 8, 36), GMETAL(acc), s * 0.018, -0.004, 0, [1.05, 1.12, 1], [Math.PI / 2, s * 0.5, 0]); }
  if (look.satchel) { const g = grp('pelvis', [-hw - 0.05, B.waist - 0.09, 0]); const m = GFX.mat(look.satchel, { tex: 'leather', rough: 0.5 }); part(g, GFX.rbox(0.07, 0.17, 0.2, 0.02), m); part(g, GFX.rbox(0.078, 0.1, 0.206, 0.02), GFX.mat(shade(look.satchel, -0.2), { tex: 'leather', rough: 0.5 }), 0, 0.045, 0); part(g, GFX.capsule(0.022, 0.2), GFX.mat('#e8d8b0', { rough: 0.8 }), 0, 0.1, 0.02, 1, [1.3]); }
  if (look.gunArm) { // Gatling arm: receiver, ammo ring, a cluster of rifled barrels that spin
    const el = P.arms[0].el, L = P.arms[0].len[1], met = GMETAL('#8e949e', 0.3), dark = GMETAL('#33353b', 0.42), brass = GMETAL('#c09040', 0.28), y0 = -L * 0.18;
    const cy = (r1, r2, h, m, y, n = 28) => part(el, new THREE.CylinderGeometry(r1, r2, h, n), m, 0, y, 0);
    cy(0.085, 0.082, 0.05, dark, y0); cy(0.093, 0.1, 0.2, met, y0 - 0.12); cy(0.108, 0.108, 0.026, dark, y0 - 0.04); cy(0.112, 0.112, 0.03, brass, y0 - 0.215); cy(0.104, 0.09, 0.05, dark, y0 - 0.252);
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; part(el, GFX.sphere(0.008, 8, 6), met, Math.cos(a) * 0.112, y0 - 0.215, Math.sin(a) * 0.112); if (k % 2) part(el, GFX.rbox(0.012, 0.15, 0.02, 0.004), dark, Math.cos(a) * 0.098, y0 - 0.12, Math.sin(a) * 0.098, 1, [0, -a, 0]); }
    const spin = new THREE.Group(); spin.position.y = y0 - 0.28; el.add(spin); P.barrels = spin; for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; part(spin, new THREE.CylinderGeometry(0.0165, 0.0165, 0.32, 14), dark, Math.cos(a) * 0.05, -0.16, Math.sin(a) * 0.05); part(spin, new THREE.CylinderGeometry(0.0205, 0.0205, 0.025, 14), met, Math.cos(a) * 0.05, -0.31, Math.sin(a) * 0.05); }
    for (const y of [-0.1, -0.24]) part(spin, new THREE.CylinderGeometry(0.075, 0.075, 0.02, 28), met, 0, y, 0); part(spin, new THREE.CylinderGeometry(0.02, 0.02, 0.3, 12), met, 0, -0.15, 0);
    const mz = new THREE.Object3D(); mz.position.set(0, y0 - 0.62, 0); el.add(mz); P.muzzle = mz; part(el, GFX.rbox(0.04, 0.1, 0.03, 0.008), dark, 0, y0 - 0.13, 0.11);
  }
}

// ------------------------------------------------------------------ posing
// A pose is a list of joint values. r/l = the character's right/left. Angles in radians.
//  px py pz pr: pelvis pitch, yaw, roll and drop   sx sy sz: spine   hx hy hz: head
//  r1 r2 r3: arm forward, outward, twist   re: elbow   rw rt: wrist bend, twist   rf: fist (0 open .. 1 closed)
//  rh ro rk rp: thigh forward, outward, knee, foot pitch (toes down)   up: height off the ground   mv: forward shift
const PK = ['px', 'py', 'pz', 'up', 'mv', 'sx', 'sy', 'sz', 'hx', 'hy', 'hz', 'r1', 'r2', 'r3', 're', 'rw', 'rt', 'rf', 'l1', 'l2', 'l3', 'le', 'lw', 'lt', 'lf', 'rh', 'ro', 'rk', 'rp', 'lh', 'lo', 'lk', 'lp', 'fall'];
const PI_ = Object.fromEntries(PK.map((k, i) => [k, i]));
const P0 = { r2: 0.13, l2: 0.13, re: 0.22, le: 0.22, rf: 0.35, lf: 0.35, ro: 0.05, lo: 0.05, r1: 0.02, l1: 0.02 };
const STANCE = {
  boxer: b => ({ py: -0.5, sx: 0.16 + b * 0.02, sy: 0.12, hx: -0.06, hy: 0.4, r1: 0.62 + b * 0.05, r2: 0.22, r3: 0.35, re: 2.15, rf: 1, l1: 0.95 + b * 0.06, l2: 0.12, l3: 0.3, le: 1.72, lf: 1, rh: -0.22, ro: 0.2, rk: 0.42, lh: 0.42, lo: 0.12, lk: 0.5, rp: 0.12 }),
  karate: b => ({ py: -0.62, sx: 0.12 + b * 0.02, sy: 0.12, hx: -0.04, hy: 0.52, r1: 0.35 + b * 0.04, r2: 0.2, r3: 0.5, re: 1.85, rf: 1, l1: 1.12 + b * 0.05, l2: 0.1, l3: 0.35, le: 1.15, lf: 1, rh: -0.42, ro: 0.3, rk: 0.62, lh: 0.72, lo: 0.16, lk: 0.85 }),
  gun: b => ({ py: -0.55, sx: 0.08 + b * 0.015, sy: 0.05, hx: -0.02, hy: 0.42, r1: 0.55 + b * 0.03, r2: 0.18, re: 0.95, r3: 0.2, l1: 0.75 + b * 0.04, l2: 0.05, l3: 0.75, le: 1.35, lf: 0.8, rh: -0.25, ro: 0.26, rk: 0.32, lh: 0.38, lo: 0.18, lk: 0.38 }),
  sword: b => ({ py: -0.55, sx: 0.08 + b * 0.02, sy: -0.05, hx: 0.02, hy: 0.5, r1: 0.42 + b * 0.03, r2: 0.32, r3: 0.1, re: 0.85, rw: -0.25, rf: 1, l1: 0.1, l2: 0.3, le: 0.5, lf: 0.6, rh: -0.22, ro: 0.2, rk: 0.25, lh: 0.32, lo: 0.12, lk: 0.3 }),
  lurk: b => ({ sx: 0.2 + b * 0.03, hx: -0.08, hy: Math.sin(b) * 0.1, r1: 0.35, r2: 0.3, re: 0.9, rf: 0.55, l1: 0.35 + b * 0.05, l2: 0.3, le: 0.9, lf: 0.55, rh: -0.1, rk: 0.25, lh: 0.2, lk: 0.3 }),
  calm: b => ({ sx: 0.02 + b * 0.01, hz: 0.05, r1: 0.35, r2: 0.02, r3: 0.6, re: 0.95, rf: 0.3, l1: 0.35, l2: 0.02, l3: 0.6, le: 0.95, lf: 0.3, rh: -0.03, lh: 0.12, lk: 0.2 })
};
// keyframed actions: [frame, pose], 60 frames a second; a pose keeps what the previous key set unless overridden
const ACTS = {
  punch: [[0, { py: -0.8, sx: 0.2, sy: -0.35, hy: 0.9, r1: 0.1, r2: 0.35, r3: 0.2, re: 2.3, rf: 1, l1: 1.1, l2: 0.1, le: 1.5, lf: 1, rh: -0.35, rk: 0.6, lh: 0.45, lk: 0.6, ro: 0.2, lo: 0.1 }], [7, { sy: -0.6, py: -0.95 }], [12, { py: 0.35, sx: 0.28, sy: 0.55, hy: -0.7, r1: 1.52, r2: 0.05, r3: 0.0, re: 0.06, l1: 0.45, l2: 0.3, le: 2.1, rh: -0.75, rk: 0.25, rp: 0.55, lh: 0.95, lk: 0.95 }], [20, {}], [34, STANCE.boxer(0)]],
  jab: [[0, STANCE.boxer(0)], [4, { py: -0.7, l1: 1.5, l2: 0.05, le: 0.08, lh: 0.7, lk: 0.6, rh: -0.5 }], [12, STANCE.boxer(0)]],
  uppercut: [[0, { py: -0.9, sx: 0.55, sy: -0.4, hy: 0.6, hx: -0.4, r1: -0.2, r2: 0.3, re: 1.6, rf: 1, l1: 0.8, le: 1.9, lf: 1, rh: 0.4, rk: 1.25, lh: 0.95, lk: 1.4 }], [9, {}], [15, { py: 0.5, sx: -0.3, sy: 0.5, hx: -0.35, hy: -0.3, r1: 2.75, r2: 0.1, re: 0.35, l1: 0.1, le: 1.2, rh: 0.9, rk: 1.3, lh: 0.0, lk: 0.15, lp: 0.7, up: 0.55 }], [26, { up: 0.7 }], [40, { up: 0 }], [50, STANCE.boxer(0)]],
  kick: [[0, { py: -0.5, sx: 0.1, rh: 0.2, rk: 1.5, lh: 0.2, lk: 0.45, re: 2.0, le: 1.8, r1: 0.5, l1: 0.8, rf: 1, lf: 1, hy: 0.4 }], [7, { py: 0.5, rh: 1.25, ro: 0.4, rk: 1.9 }], [12, { py: 1.35, pz: 0.0, sx: -0.25, sz: -0.3, hy: -1.0, rh: 1.55, ro: 0.55, rk: 0.05, rp: 0.7, lk: 0.2, r1: -0.4, r2: 0.6, re: 0.6, l1: 0.7, le: 1.7 }], [20, {}], [30, { py: 0.2, rh: 0.8, rk: 1.5, sz: 0 }], [40, STANCE.karate(0)]],
  slash: [[0, { py: -0.9, sx: -0.05, sy: -0.45, hy: 1.0, r1: 2.7, r2: 0.55, r3: 0.2, re: 0.9, rw: -0.5, rf: 1, l1: 0.8, l2: 0.35, le: 0.9, rh: -0.3, rk: 0.5, lh: 0.4, lk: 0.5 }], [9, { sy: -0.7, r1: 2.9 }], [14, { py: 0.4, sx: 0.45, sy: 0.6, hy: -0.6, hx: -0.2, r1: 0.75, r2: -0.35, re: 0.15, rw: 0.5, l1: -0.4, l2: 0.6, le: 0.5, rh: -0.8, rk: 0.35, rp: 0.6, lh: 1.05, lk: 1.1 }], [24, { r1: 0.45, r2: -0.45 }], [42, STANCE.sword(0)]],
  thrust: [[0, { py: -1.1, sy: -0.3, hy: 1.2, r1: 0.9, r2: 0.4, re: 2.0, rf: 1, l1: 1.4, le: 0.3, rh: -0.3, rk: 0.7, lh: 0.5, lk: 0.7 }], [12, {}], [16, { py: 0.1, sx: 0.35, sy: 0.35, hy: -0.4, r1: 1.5, r2: 0.0, re: 0.05, l1: -0.5, l2: 0.5, le: 0.4, rh: -0.95, rk: 0.2, rp: 0.6, lh: 1.2, lk: 1.2 }], [34, {}], [50, STANCE.sword(0)]],
  shoot: [[0, { py: -0.45, sx: 0.12, sy: -0.05, hy: 0.45, r1: 1.05, r2: 0.08, re: 0.35, l1: 1.2, l2: -0.2, l3: 0.6, le: 1.1, lf: 0.8, rh: -0.45, ro: 0.3, rk: 0.4, lh: 0.6, lo: 0.2, lk: 0.7 }], [6, { r1: 1.32, re: 0.2 }], [999, {}]],
  wave: [[0, { py: -1.15, sx: 0.3, sy: -0.5, hy: 1.35, r1: -0.35, r2: 0.15, r3: 0.6, re: 1.6, rf: 0.25, l1: 0.1, l2: -0.35, l3: 0.9, le: 1.7, lf: 0.25, rh: -0.35, rk: 1.0, lh: 0.6, lk: 1.05, ro: 0.3, lo: 0.2 }], [38, { sy: -0.6 }], [45, { py: 0.0, sx: 0.4, sy: 0.1, hy: 0, hx: -0.3, r1: 1.62, r2: -0.12, r3: 0, re: 0.12, rw: -0.9, l1: 1.62, l2: -0.12, l3: 0, le: 0.12, lw: -0.9, rh: -0.85, rk: 0.2, rp: 0.5, lh: 1.15, lk: 1.25 }], [80, {}], [96, STANCE.karate(0)]],
  cast: [[0, { sx: 0.2, hx: 0.2, r1: 0.6, r2: 0.3, re: 1.6, rf: 0.2, l1: 0.6, l2: 0.3, le: 1.6, lf: 0.2, rh: -0.15, rk: 0.3, lh: 0.3, lk: 0.35 }], [16, { sx: -0.18, hx: -0.35, r1: 2.75, r2: 0.35, re: 0.25, rf: 0.05, l1: 2.75, l2: 0.35, le: 0.25, lf: 0.05, up: 0.02 }], [999, {}]],
  throw_: [[0, { py: -0.7, sy: -0.3, r1: 2.2, re: 1.4, l1: 1, le: 0.4, lh: 0.4, lk: 0.4, rh: -0.3, rk: 0.4 }], [9, { py: 0.3, sy: 0.4, sx: 0.2, r1: 1.3, re: 0.1, rf: 0, l1: -0.2, rh: -0.5 }], [30, {}]],
  hurt: [[0, { sx: -0.45, sy: 0.35, hx: -0.4, hy: 0.4, r1: -0.3, r2: 0.6, re: 0.7, l1: 0.3, l2: 0.6, le: 0.8, rf: 0.2, lf: 0.2, rh: -0.5, rk: 0.4, lh: 0.35, lk: 0.6, mv: -0.18 }], [14, { sx: 0.35, hx: 0.2, mv: -0.12 }], [30, { mv: 0 }]]
};
function actPose(name, t) {
  const K = ACTS[name]; let cur = { ...P0 }; for (let i = 0; i < K.length; i++) { if (t < K[i][0]) { const a = K[i - 1] ? K[i - 1][0] : 0, k = clamp((t - a) / Math.max(1, K[i][0] - a), 0, 1), e = k * k * (3 - 2 * k), n = { ...cur, ...K[i][1] }, o = {}; for (const q in n) o[q] = (cur[q] || 0) + ((n[q] || 0) - (cur[q] || 0)) * e; return o; } cur = { ...cur, ...K[i][1] }; } return cur;
}
// state -> target pose; t is in frames
function poseFor(state, t, style, ud) {
  const b = Math.sin(t * 0.05);
  if (ACTS[state]) return { p: actPose(state, t), rate: state === 'hurt' ? 0.5 : 0.6 };
  switch (state) {
    case 'walk': case 'run': {
      const run = state === 'run', ph = run ? t * 0.36 : t * 0.2, A = run ? 0.72 : 0.44, p = { ...P0, sx: run ? 0.24 : 0.05, hx: run ? -0.14 : -0.02, rf: run ? 0.8 : 0.4, lf: run ? 0.8 : 0.4 };
      for (const [s, o, a, c] of [['r', 0, 'l', 1], ['l', Math.PI, 'r', -1]]) {
        const q = ph + o, sw = Math.max(0, Math.cos(q + 0.35)); p[s + 'h'] = A * Math.sin(q) + (run ? 0.22 : 0.1); p[s + 'k'] = (run ? 0.3 : 0.12) + (run ? 1.45 : 0.95) * Math.pow(sw, 1.6); p[s + 'p'] = -0.26 * Math.max(0, Math.sin(q)) * (Math.cos(q) > -0.4 ? 1 : 0) + (run ? 0.7 : 0.55) * Math.pow(Math.max(0, -Math.sin(q - 0.2)), 2); p[s + 'o'] = 0.035;
        p[a + '1'] = (run ? 0.85 : 0.42) * Math.sin(q) + (run ? 0.1 : 0.02); p[a + 'e'] = (run ? 1.45 : 0.3) + (run ? 0.2 : 0.2) * Math.sin(q); p[a + '2'] = run ? 0.16 : 0.1;
      }
      p.py = -Math.sin(ph) * (run ? 0.16 : 0.1); p.sy = Math.sin(ph) * (run ? 0.3 : 0.17); p.hy = -Math.sin(ph) * 0.07; p.pz = Math.cos(ph) * 0.035; if (run) p.up = Math.max(0, Math.abs(Math.sin(ph)) - 0.55) * 0.12;
      return { p, rate: 0.5 };
    }
    case 'attack': return poseFor(style === 'sword' ? 'slash' : style === 'gun' ? 'shoot' : style === 'karate' ? 'kick' : 'punch', t, style, ud);
    case 'guard': return { p: { ...P0, ...STANCE.boxer(b), r1: 1.1, l1: 1.2, re: 2.3, le: 2.2, r3: 0.7, l3: 0.7, sx: 0.32, rh: 0.1, rk: 0.8, lh: 0.7, lk: 0.95 }, rate: 0.3 };
    case 'kneel': return { p: { ...P0, sx: 0.5 + b * 0.05, hx: 0.3, r1: 0.35, re: 0.5, r2: 0.1, l1: 0.9, le: 0.9, l2: -0.05, rf: 0.5, lf: 0.2, rh: 0.1, rk: 1.75, rp: 1.35, lh: 1.6, lk: 1.75, lo: 0.12 }, rate: 0.14 };
    case 'ko': return { p: { ...P0, fall: 1, r2: 0.9, l2: 0.7, r1: 0.1, re: 0.5, le: 0.7, rf: 0.2, lf: 0.2, rh: 0.15, rk: 0.35, lh: 0.35, lk: 0.7, ro: 0.2, lo: 0.25, hy: 0.5, rp: 0.5, lp: 0.5 }, rate: 0.1 };
    case 'victory': { const j = Math.abs(Math.sin(t * 0.09));
      if (style === 'gun') return { p: { ...P0, sx: -0.12, hx: -0.12, r1: 2.6, r2: 0.25, re: 0.25, l1: 0.55, l2: 0.35, le: 1.7, lf: 1, ro: 0.22, lo: 0.22, rh: -0.05, lh: 0.05, sy: j * 0.12 }, rate: 0.12 };
      if (style === 'karate') return { p: { ...P0, sx: -0.02 + b * 0.01, hx: 0.05, r1: 0.75, r2: 0.25, r3: 1.0, re: 1.95, l1: 0.75, l2: 0.25, l3: 1.0, le: 1.95, rf: 1, lf: 1, ro: 0.22, lo: 0.22 }, rate: 0.1 };
      if (style === 'sword') return { p: { ...P0, ...STANCE.sword(b), py: 0, hy: 0, hx: 0.08, r1: 0.1, re: 0.2 }, rate: 0.1 };
      return { p: { ...P0, sx: -0.1, hx: -0.1, r1: 2.75 - j * 0.15, r2: 0.12, re: 0.3 + j * 0.3, rf: 1, l1: 0.1, l2: 0.42, le: 1.55, lf: 0.7, l3: 0.5, up: j * 0.1, ro: 0.12, lo: 0.12, rk: 0.1, lk: 0.1 }, rate: 0.16 }; }
    case 'ride': return { p: { ...P0, sx: 0.32, hx: -0.25, r1: 1.15, l1: 1.15, r2: 0.12, l2: 0.12, re: 0.35, le: 0.35, rf: 1, lf: 1, rh: 1.1, lh: 1.1, ro: 0.42, lo: 0.42, rk: 1.35, lk: 1.35 }, rate: 0.3 };
    case 'stand': return { p: { ...P0, sx: 0.015 + b * 0.012, sy: Math.sin(t * 0.017) * 0.03, hy: Math.sin(t * 0.013 + 1) * 0.12, hx: 0.02 + Math.sin(t * 0.021) * 0.02, pz: 0.03, rh: -0.02, lh: 0.07, lk: 0.12, ro: 0.05, lo: 0.09, r1: b * 0.02, l1: -b * 0.02, re: 0.28, le: 0.24 }, rate: 0.16 };
    case 'talk': { const g = Math.sin(t * 0.055), g2 = Math.sin(t * 0.083 + 1); return { p: { ...P0, sx: 0.03 + g * 0.02, sy: g2 * 0.06, hx: Math.sin(t * 0.19) * 0.035, hy: g2 * 0.1, hz: g * 0.04, r1: 0.55 + g * 0.22, r2: 0.12, r3: -0.35, re: 1.35 + g2 * 0.25, rf: 0.12, rw: -0.15, l1: 0.1 + g2 * 0.06, le: 0.5, rh: -0.02, lh: 0.08, lk: 0.12 }, rate: 0.14 }; }
    default: return { p: { ...P0, ...(STANCE[style] || STANCE.boxer)(b) }, rate: 0.18 };
  }
}
const _q = { e: new THREE.Euler(), a: new THREE.Quaternion(), b: new THREE.Quaternion(), v: new THREE.Vector3() };
// m: character, state: name, t: frames (within the action, for actions). opt.snap: no blending
function poseCharacter(m, state, t, opt) {
  const ud = m.userData, rig = ud.rig; if (!rig) return;
  const now = typeof G !== 'undefined' ? G.frame : 0, { p, rate } = poseFor(state, t, ud.style, ud), cur = ud.pose || (ud.pose = new Float32Array(PK.length)), first = ud.last == null || (opt && opt.snap) || now - ud.last > 40, dt = first ? 1 : clamp(now - ud.last, 0, 4); ud.last = now;
  const k = first ? 1 : 1 - Math.pow(1 - rate, dt); for (let i = 0; i < cur.length; i++) { const v = p[PK[i]] || 0; cur[i] += (v - cur[i]) * k; }
  const g = n => cur[PI_[n]], bones = ud.bones, H = HUMAN.bone, E = {}, set = (n, x, y, z, ord) => { (E[n] = new THREE.Quaternion()).setFromEuler(_q.e.set(x, y, z, ord || 'XYZ')); };
  const fall = g('fall');
  set('pelvis', g('px') - fall * Math.PI / 2, g('py'), g('pz'), 'YXZ'); for (const [n, w] of [['spine_01', 0.3], ['spine_02', 0.35], ['spine_03', 0.35]]) set(n, g('sx') * w, g('sy') * w, g('sz') * w - (n === 'spine_01' ? g('pz') * 0.9 : 0)); set('neck_01', g('hx') * 0.4, g('hy') * 0.4, g('hz') * 0.4); set('head', g('hx') * 0.6, g('hy') * 0.6, g('hz') * 0.6);
  for (const [S, s, c] of [['r', -1, 'r'], ['l', 1, 'l']]) {
    const f = g(c + '1'), out = g(c + '2'), lift = smooth(0.9, 2.8, Math.max(f, out)); // the collarbone follows a raised arm
    set('clavicle_' + S, 0, -s * clamp(f, 0, 1.4) * 0.10, s * lift * 0.42);
    set('upperarm_' + S, -f, s * -g(c + '3'), s * out - s * lift * 0.2, 'XZY'); set('lowerarm_' + S, -g(c + 'e'), 0, 0); set('hand_' + S, g(c + 'w'), g(c + 't') * s, 0);
    const cu = g(c + 'f'); for (const [fi, a] of [['index', 0.9], ['middle', 1], ['ring', 1.05], ['pinky', 1.1]]) for (const j of [1, 2, 3]) set(`${fi}_0${j}_${S}`, 0, 0, -s * cu * a * [1.15, 1.5, 1.05][j - 1]); set('thumb_01_' + S, 0, s * cu * 0.45, -s * cu * 0.35); set('thumb_02_' + S, -cu * 0.25, 0, -s * cu * 0.55); set('thumb_03_' + S, 0, 0, -s * cu * 0.6);
    const h = g(c + 'h'), kn = g(c + 'k'); set('thigh_' + S, -h, 0, s * g(c + 'o')); set('calf_' + S, kn, 0, 0); set('foot_' + S, h - kn + g(c + 'p') * (1 - 0) - g('px') * (1 - fall), 0, -s * g(c + 'o') * 0.8); set('ball_' + S, -clamp(g(c + 'p'), 0, 0.6) * 0.9, 0, 0);
  }
  const par = HUMAN.D.parents; for (let i = 1; i < bones.length; i++) { const e = E[rig.list[i]], q = bones[i].quaternion; if (e) q.copy(rig.inv[par[i]]).multiply(e).multiply(rig.Al[i]); else q.copy(rig.inv[par[i]]).multiply(rig.Al[i]); }
  // stand on the ground: find the lowest point of the posed skeleton
  const W = ud.fk || (ud.fk = bones.map(() => ({ p: new THREE.Vector3(), q: new THREE.Quaternion() }))); let lo = 9; const B = ud.B, J = B.J; W[0].p.set(0, J[1], J[2]); W[0].q.identity();
  const chk = (n, x, y, z) => { _q.v.set(x, y, z).applyQuaternion(W[H[n]].q).add(W[H[n]].p); if (_q.v.y < lo) lo = _q.v.y; };
  for (let i = 1; i < bones.length; i++) { const nm = rig.list[i]; if (/index|middle|ring|pinky|thumb/.test(nm)) continue; const w = W[par[i]]; W[i].p.copy(bones[i].position).applyQuaternion(w.q).add(w.p); W[i].q.copy(w.q).multiply(bones[i].quaternion); }
  for (const S of ['l', 'r']) { const a = B.j('foot_' + S)[1], bl = B.j('ball_' + S); chk('foot_' + S, 0, -a, -0.07); chk('foot_' + S, 0, -a, 0.12); chk('ball_' + S, 0, -bl[1], 0.07); chk('calf_' + S, 0, -0.0, 0.05); }
  if (fall > 0.02) { chk('pelvis', 0, 0.02, -0.13); chk('spine_03', 0, 0.12, -0.15); chk('head', 0, 0.05, -0.12); chk('hand_l', 0, 0, 0); chk('hand_r', 0, 0, 0); }
  bones[0].position.set(0, J[1] - lo + g('up'), J[2] + g('mv')); ud.ground = -lo;
  // face: blinking, talking, straining
  if (ud.faces.length) {
    const tt = now + ud.seed * 7, bl = tt % 210 < 7 ? Math.sin((tt % 210) / 7 * Math.PI) : 0, ko = state === 'ko', act = !!ACTS[state] || state === 'attack', talk = state === 'talk' ? Math.max(0, Math.sin(tt * 0.42) * 0.5 + Math.sin(tt * 0.27) * 0.4) * 0.5 : 0, F = ud.face || (ud.face = [0, 0, 0, 0]);
    const want = [ko ? 1 : state === 'hurt' ? 0.75 : bl, ko ? 0.2 : act && state !== 'shoot' ? 0.55 : state === 'hurt' ? 0.6 : talk, state === 'victory' ? 0.8 : ud.style === 'calm' ? 0.3 : 0, act ? 0.9 : state === 'hurt' ? 0.8 : ud.style !== 'calm' && !['stand', 'walk', 'talk', 'victory', 'ko'].includes(state) ? 0.55 : ud.look.fierce ? 0.5 : 0.08];
    for (let i = 0; i < 4; i++) { F[i] += (want[i] - F[i]) * (i === 0 ? 0.8 : first ? 1 : 0.3); } for (const f of ud.faces) for (let i = 0; i < 4; i++) f.morphTargetInfluences[i] = F[i];
    const gx = Math.sin(Math.floor(tt / 70) * 12.9) * 0.10, gy = Math.sin(Math.floor(tt / 90) * 7.7) * 0.05; for (const e of ud.eyes) e.rotation.set(gy + 0.02, gx, 0);
  }
  if (ud.P.barrels) { ud.spin = (ud.spin || 0) * 0.94 + (state === 'shoot' && t > 4 ? 0.05 : 0); ud.P.barrels.rotation.y += ud.spin; }
}
