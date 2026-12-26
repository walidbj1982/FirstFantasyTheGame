// Image pipeline: the scene is drawn in HDR with MSAA, then gets ambient occlusion, bloom, sun shafts,
// depth of field, filmic tone mapping, a colour grade per place, vignette, grain and impact blur.
// CONFIG.graphics 'low' skips all of this (plain three.js output). Resolution adapts to the frame rate.
'use strict';

const POST = {
  on: false, scale: 1, impact: 0, flash: 0, flashCol: null,
  look: { exposure: 0.62, sat: 1.06, contrast: 1.05, tint: [1, 1, 1], shadow: [0, 0, 0], bloom: 0.55, ao: 1.0, vig: 0.28, rays: 0 },
  init(r) {
    this.r = r; if (!r.capabilities.isWebGL2 || !r.extensions.get('EXT_color_buffer_float')) return;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.sc = new THREE.Scene(); this.sc.add(this.quad);
    const V = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }', D = 'uniform sampler2D tD; uniform vec2 uNF; float vz(vec2 u){ float d=texture2D(tD,u).x; return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }\n';
    const P = (f, u, o = {}) => new THREE.ShaderMaterial({ vertexShader: V, fragmentShader: 'varying vec2 vUv; uniform vec2 uPx;\n' + f, uniforms: Object.assign({ uPx: { value: new THREE.Vector2() } }, u), depthTest: false, depthWrite: false, toneMapped: false, ...o }), T = () => ({ value: null }), F = v => ({ value: v }), V2 = () => ({ value: new THREE.Vector2() });
    this.m = {
      ao: P(D + `uniform vec2 uT; uniform float uR,uTime;
        vec3 vp(vec2 u){ float z=vz(u); return vec3((u*2.0-1.0)*uT*z,-z); }
        void main(){ float z=vz(vUv); if(z>90.0){ gl_FragColor=vec4(1.0,0.0,0.0,1.0); return; } vec3 p=vp(vUv);
          vec3 r=vp(vUv+vec2(uPx.x,0.0))-p, l=p-vp(vUv-vec2(uPx.x,0.0)), t=vp(vUv+vec2(0.0,uPx.y))-p, b=p-vp(vUv-vec2(0.0,uPx.y));
          vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(t.z)<abs(b.z)?t:b));
          float a=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))*6.2831; float occ=0.0; float rs=uR/(z*uT.y);
          for(int i=0;i<12;i++){ float k=(float(i)+0.5)/12.0; float an=a+float(i)*2.39996; vec2 o=vec2(cos(an),sin(an))*rs*k*vec2(uT.y/uT.x,1.0)*0.5; vec3 q=vp(vUv+o)-p; float d2=dot(q,q); float nd=dot(q,n)-0.012*z*0.12; occ+=max(0.0,nd)/(d2+0.002*uR)*smoothstep(uR*uR,0.0,d2)*uR; }
          gl_FragColor=vec4(clamp(1.0-occ*0.21,0.0,1.0),z,0.0,1.0); }`, { tD: T(), uNF: V2(), uT: V2(), uR: F(0.55), uTime: F(0) }),
      blur: P(`uniform sampler2D tA; uniform vec2 uDir; void main(){ vec2 c=texture2D(tA,vUv).rg; float s=c.r,w=1.0; for(int i=-3;i<=3;i++){ if(i==0) continue; vec2 q=texture2D(tA,vUv+uDir*float(i)).rg; float k=exp(-float(i*i)*0.12)*max(0.0,1.0-abs(q.g-c.g)*3.0/(0.3+c.g*0.12)); s+=q.r*k; w+=k; } gl_FragColor=vec4(s/w,c.g,0.0,1.0); }`, { tA: T(), uDir: V2() }),
      down: P(`uniform sampler2D tA; uniform float uTh; vec3 s(vec2 o){ return min(texture2D(tA,vUv+o*uPx).rgb,vec3(24.0)); }
        void main(){ vec3 c=s(vec2(0.0))*0.25+(s(vec2(-1.0,-1.0))+s(vec2(1.0,-1.0))+s(vec2(-1.0,1.0))+s(vec2(1.0,1.0)))*0.125+(s(vec2(-2.0,0.0))+s(vec2(2.0,0.0))+s(vec2(0.0,-2.0))+s(vec2(0.0,2.0)))*0.0625; if(uTh>0.0){ float l=max(c.r,max(c.g,c.b)); float k=max(0.0,l-uTh); c*=k/(k+0.8+uTh*0.4)*1.0; } gl_FragColor=vec4(c,1.0); }`, { tA: T(), uTh: F(0) }),
      up: P(`uniform sampler2D tA; uniform float uK; void main(){ vec3 c=texture2D(tA,vUv).rgb*0.25; for(int i=0;i<4;i++){ vec2 o=i==0?vec2(1.0,0.0):i==1?vec2(-1.0,0.0):i==2?vec2(0.0,1.0):vec2(0.0,-1.0); c+=texture2D(tA,vUv+o*uPx*1.3).rgb*0.125; } for(int i=0;i<4;i++){ vec2 o=vec2(i<2?1.0:-1.0,(i==0||i==2)?1.0:-1.0); c+=texture2D(tA,vUv+o*uPx*1.3).rgb*0.0625; } gl_FragColor=vec4(c*uK,1.0); }`, { tA: T(), uK: F(1) }, { blending: THREE.AdditiveBlending, transparent: true }),
      rays: P(D + `uniform sampler2D tA; uniform vec2 uSun; void main(){ vec2 d=(uSun-vUv)/28.0; vec2 u=vUv+d*fract(52.98*fract(dot(gl_FragCoord.xy,vec2(0.0671,0.00583)))); vec3 c=vec3(0.0); float w=1.0; for(int i=0;i<28;i++){ if(texture2D(tD,u).x>0.99995) c+=min(texture2D(tA,u).rgb,vec3(6.0))*w; w*=0.955; u+=d; } gl_FragColor=vec4(c/28.0*smoothstep(1.3,0.1,length((uSun-vUv)*vec2(1.6,1.0))),1.0); }`, { tA: T(), tD: T(), uNF: V2(), uSun: V2() }),
      dof: P(D + `uniform sampler2D tA; uniform vec3 uF; float coc(float z){ return clamp((abs(z-uF.x)-uF.y)/uF.x*uF.z*(z<uF.x?1.3:1.0),0.0,1.0); }
        void main(){ float z=vz(vUv), c0=coc(z); vec4 s=vec4(min(texture2D(tA,vUv).rgb,vec3(3.5)),1.0); float mx=c0; float a0=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(0.0671,0.00583))))*6.28; for(int i=1;i<26;i++){ float r=sqrt(float(i)/26.0), a=float(i)*2.39996+a0; vec2 o=vec2(cos(a),sin(a))*r*11.0*uPx; float zz=vz(vUv+o), c=coc(zz); float k=smoothstep(r-0.25,r+0.1,zz>z+0.3?min(c,c0):c); vec3 q=min(texture2D(tA,vUv+o).rgb,vec3(3.5)); k*=1.0+dot(q,vec3(0.08)); s+=vec4(q*k,k); if(zz<z) mx=max(mx,c*0.8*step(r,c)); } gl_FragColor=vec4(s.rgb/s.a,mx); }`, { tA: T(), tD: T(), uNF: V2(), uF: { value: new THREE.Vector3(8, 1.5, 1) } }),
      final: P(`varying float vEV; uniform sampler2D tA,tAO,tB,tR,tDof; uniform float uTime,uBloom,uExp,uSat,uCon,uVig,uAO,uRays,uDof,uImp,uFlash,uSharp; uniform vec3 uTint,uShadow,uFlashC; uniform vec2 uImpC;
        vec3 aces(vec3 v){ v*=1.0/0.6; v=mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777)*v; vec3 a=v*(v+0.0245786)-0.000090537, b=v*(0.983729*v+0.4329510)+0.238081; v=a/b; return clamp(mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602)*v,0.0,1.0); }
        vec3 px(vec2 u){ return texture2D(tA,u).rgb; }
        void main(){ vec2 d=vUv-0.5; vec3 c; vec2 ic=vUv-uImpC;
          if(uImp>0.01){ c=vec3(0.0); float ln=length(ic); for(int i=0;i<12;i++){ float k=float(i)/12.0*uImp*0.14; c+=vec3(px(vUv-ic*k*1.15).r,px(vUv-ic*k).g,px(vUv-ic*k*0.85).b); } c/=12.0; }
          else { c=px(vUv); vec3 b=(px(vUv+vec2(uPx.x,0.0))+px(vUv-vec2(uPx.x,0.0))+px(vUv+vec2(0.0,uPx.y))+px(vUv-vec2(0.0,uPx.y)))*0.25; vec3 q=c/(1.0+c), qb=b/(1.0+b); vec3 e=clamp((q-qb)*uSharp,-0.06,0.06); q=clamp(q+e,0.0,0.995); c=q/(1.0-q); }
          float ao=mix(1.0,texture2D(tAO,vUv).r,uAO); 
          if(uDof>0.0){ vec4 f=vec4(0.0); for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) f+=texture2D(tDof,vUv+vec2(float(i),float(j))*uPx*2.6); f/=9.0; float k=smoothstep(0.02,0.35,f.a); c=mix(c,f.rgb,k); ao=mix(ao,1.0,k*0.6); }
          c*=mix(vec3(ao*ao),vec3(ao),0.45+0.55*clamp(c*0.6,0.0,1.0)); c+=texture2D(tB,vUv).rgb*uBloom; c+=texture2D(tR,vUv).rgb*uRays;
          c*=uExp*uTint*vEV; c=mix(c,uFlashC,uFlash); c=aces(c); c=pow(c,vec3(1.0/2.2)); c=mix(vec3(0.42),c,uCon); float l=dot(c,vec3(0.299,0.587,0.114)); c+=uShadow*(1.0-l)*(1.0-l); c=mix(vec3(l),c,uSat);
          float v=dot(d,d); c*=1.0-uVig*smoothstep(0.10,0.62,v)*1.3; float g=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*131.0,vec2(12.9898,78.233)))*43758.5453)-0.5; c+=g*0.018; gl_FragColor=vec4(c,1.0); }`,
        { tA: T(), tAO: T(), tB: T(), tR: T(), tDof: T(), uTime: F(0), uBloom: F(0.5), uExp: F(1), uSat: F(1), uCon: F(1), uVig: F(0.3), uAO: F(1), uRays: F(0), uDof: F(0), uImp: F(0), uImpC: { value: new THREE.Vector2(0.5, 0.5) }, uFlash: F(0), uFlashC: { value: new THREE.Vector3(1, 1, 1) }, uSharp: F(0.55), uTint: { value: new THREE.Vector3(1, 1, 1) }, uShadow: { value: new THREE.Vector3() }, uKey: F(0.17), uAuto: F(0.6) }, { vertexShader: `varying vec2 vUv; varying float vEV; uniform sampler2D tA; uniform float uExp,uKey,uAuto;
        void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); float s=0.0,w=0.0; for(int i=0;i<18;i++) for(int j=0;j<14;j++){ vec2 u=vec2((float(i)+0.5)/18.0,(float(j)+0.5)/14.0); float l=dot(min(texture2D(tA,u).rgb,vec3(6.0)),vec3(0.3,0.59,0.11)), k=1.0-dot(u-0.5,u-0.5)*1.4; s+=log(l*uExp+0.02)*k; w+=k; } vEV=clamp(pow(uKey/exp(s/w),uAuto),0.45,1.7); }` }) // auto exposure
    };
    r.toneMapping = THREE.NoToneMapping; r.outputEncoding = THREE.LinearEncoding; this.on = true;
  },
  size(w, h) {
    if (!this.on || (this.w === w && this.h === h)) return; this.w = w; this.h = h; this.free();
    const o = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: THREE.HalfFloatType, stencilBuffer: false }, rt = (k, q = {}) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k)), { ...o, depthBuffer: false, ...q });
    const s = this.main = new THREE.WebGLMultisampleRenderTarget(w, h, o); s.samples = 4; s.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); s.depthTexture.minFilter = s.depthTexture.magFilter = THREE.NearestFilter;
    this.ao1 = rt(2); this.ao2 = rt(2); this.b = [2, 4, 8, 16, 32].map(k => rt(k)); this.ray = rt(4); this.dof = rt(2); this.targets = [s, this.ao1, this.ao2, ...this.b, this.ray, this.dof];
  },
  free() { for (const t of this.targets || []) { if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); } this.targets = null; },
  pass(m, out, u, clear = true) { const r = this.r; for (const k in u) { const v = m.uniforms[k]; if (v.value && v.value.isVector2 && Array.isArray(u[k])) v.value.fromArray(u[k]); else if (v.value && v.value.isVector3 && Array.isArray(u[k])) v.value.fromArray(u[k]); else v.value = u[k]; } this.quad.material = m; r.setRenderTarget(out); r.autoClear = clear; r.render(this.sc, this.cam); r.autoClear = true; },
  // scene.userData: { grade: overrides of POST.look, focus: { d, range, k }, sunDir }
  render(scene, camera, w, h, out = null) {
    const r = this.r, M = this.m, ud = scene.userData, L = Object.assign({}, this.look, ud.grade); this.size(w, h);
    r.setRenderTarget(this.main); r.clear(); r.render(scene, camera);
    const col = this.main.texture, dep = this.main.depthTexture, nf = [camera.near, camera.far], ty = Math.tan(camera.fov * Math.PI / 360) / camera.zoom, T = [ty * camera.aspect, ty], A = this.ao1, px = [1 / w, 1 / h], hp = [2 / w, 2 / h];
    if (L.ao > 0) { this.pass(M.ao, this.ao1, { tD: dep, uNF: nf, uT: T, uPx: hp, uR: L.aoR || 0.55 }); this.pass(M.blur, this.ao2, { tA: this.ao1.texture, uDir: [hp[0], 0] }); this.pass(M.blur, this.ao1, { tA: this.ao2.texture, uDir: [0, hp[1]] }); }
    let src = col, sw = w, sh = h; this.b.forEach((t, i) => { this.pass(M.down, t, { tA: src, uPx: [1 / sw, 1 / sh], uTh: i ? 0 : (L.bloomTh || 1.5) }); src = t.texture; sw = t.width; sh = t.height; });
    for (let i = this.b.length - 1; i > 0; i--) this.pass(M.up, this.b[i - 1], { tA: this.b[i].texture, uPx: [1 / this.b[i].width, 1 / this.b[i].height], uK: 0.85 }, false);
    let rays = 0; if (ud.sunDir && L.rays > 0) { const v = ud.sunDir.clone().multiplyScalar(100).add(camera.position), f = new THREE.Vector3(); camera.getWorldDirection(f); const c = f.dot(ud.sunDir); if (c > 0.15) { v.project(camera); const u = [v.x / 2 + 0.5, v.y / 2 + 0.5]; rays = L.rays * smooth(0.15, 0.5, c) * smooth(1.9, 0.9, Math.max(Math.abs(v.x), Math.abs(v.y))); if (rays > 0.01) this.pass(M.rays, this.ray, { tA: col, tD: dep, uNF: nf, uSun: u, uPx: px }); } }
    const f = Scenes.stack.some(s => s.glass) ? { d: 0.6, range: 0, k: 1.5 } : ud.focus, dof = f && (this.scale > 0.6 || f.range === 0); if (dof) this.pass(M.dof, this.dof, { tA: col, tD: dep, uNF: nf, uPx: hp, uF: [f.d, f.range, f.k] });
    this.pass(M.final, out, { tA: col, tAO: this.ao1.texture, tB: this.b[0].texture, tR: this.ray.texture, tDof: this.dof.texture, uPx: px, uTime: GFX.time.value, uBloom: L.bloom, uExp: L.exposure, uSat: L.sat, uCon: L.contrast, uVig: L.vig, uAO: L.ao, uRays: rays, uDof: dof ? 1 : 0, uImp: this.impact, uFlash: this.flash, uKey: L.key || 0.17, uTint: L.tint, uShadow: L.shadow, ...(this.flashCol ? { uFlashC: this.flashCol } : {}) });
    r.setRenderTarget(null); this.impact *= 0.86; if (this.impact < 0.01) this.impact = 0; this.flash *= 0.8; if (this.flash < 0.01) this.flash = 0;
  },
  hit(k = 0.5, at) { this.impact = Math.max(this.impact, k); const c = this.m && this.m.final.uniforms.uImpC.value; if (c) { if (at) c.set(at[0], at[1]); else c.set(0.5, 0.5); } },
  // keep the frame rate up on slower machines by lowering the 3D resolution in steps
  pace(now) {
    const dt = now - (this.last || now); this.last = now; if (dt <= 0 || dt > 400) return; this.acc = (this.acc || 0) + dt; this.n = (this.n || 0) + 1; if (this.n < 60) return;
    const avg = this.acc / this.n; this.acc = this.n = 0; if (avg > 25 && this.scale > 0.5) { this.scale = Math.max(0.5, this.scale - (avg > 40 ? 0.25 : 0.12)); R3.resize(); }
  }
};
