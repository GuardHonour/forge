/* _s3d_render_v2.js — Studio WebGL2 renderer for FORGE's sculpted 3D mannequin.
   Drop-in upgrade for _s3d_render.js following the exact makeCtx, camera, draw, drawCell contract.
   Safe to require() in Node with zero DOM calls at module load.

   Features:
   - Dark-graphite matte athletic skin (#23262e-inspired sculpted shading)
   - 3-point studio lighting (warm-neutral key, cool fill, grazing rim kicker)
   - Real-time glowing primary & secondary VLM muscle activation (uPrimaryMask, uSecondaryMask, uActivation)
   - Subtle soft floor contact shadows + radially-faded dark studio floor grid
   - Matte metallic equipment rendering (opts.props)
   - Glowing live 3D bar/hand trajectory path overlay (opts.trail)
*/
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.S3D_RENDER_V2 = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  var TARGET = [0, 78, 0];

  var MUSCLE_KEYS = [
    'chest', 'frontdelts', 'sidedelts', 'reardelts',
    'biceps', 'triceps', 'lats', 'midback',
    'quads', 'hams', 'glutes', 'calves', 'abs'
  ];
  var MUSCLE_INDEX = {};
  for (var mi = 0; mi < MUSCLE_KEYS.length; mi++) MUSCLE_INDEX[MUSCLE_KEYS[mi]] = mi;

  /* ------------------------------------------------------------------ lazy core */
  var _core = null;
  function core() {
    if (_core) return _core;
    var g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    if (g && g.S3D) return (_core = g.S3D);
    if (typeof require === 'function' && typeof module !== 'undefined' && module.exports) {
      try { return (_core = require('./_s3d_core.js')); } catch (e) { /* try next */ }
    }
    throw new Error('S3D_RENDER_V2: _s3d_core.js is not loaded');
  }

  /* ------------------------------------------------------------------ shaders */
  function VERT(nb) {
    return `#version 300 es
in vec3 aPos;
in vec3 aNrm;
in vec4 aBone;
in vec4 aWgt;
in vec4 aMZone;
in vec4 aMWgt;
uniform mat4 uBones[${nb}];
uniform mat4 uProj;
uniform mat4 uView;
uniform float uPrimaryMask[16];
uniform float uSecondaryMask[16];
out vec3 vNrm;
out vec3 vPos;
out float vPrim;
out float vSec;
void main(){
  mat4 sk = aWgt.x*uBones[int(aBone.x)] + aWgt.y*uBones[int(aBone.y)]
          + aWgt.z*uBones[int(aBone.z)] + aWgt.w*uBones[int(aBone.w)];
  vec4 wp = sk*vec4(aPos,1.0);
  vNrm = mat3(sk)*aNrm;
  vPos = wp.xyz;
  int z0 = clamp(int(aMZone.x + 0.5), 0, 15);
  int z1 = clamp(int(aMZone.y + 0.5), 0, 15);
  int z2 = clamp(int(aMZone.z + 0.5), 0, 15);
  int z3 = clamp(int(aMZone.w + 0.5), 0, 15);
  vPrim = clamp(aMWgt.x*uPrimaryMask[z0] + aMWgt.y*uPrimaryMask[z1]
              + aMWgt.z*uPrimaryMask[z2] + aMWgt.w*uPrimaryMask[z3], 0.0, 1.0);
  vSec  = clamp(aMWgt.x*uSecondaryMask[z0] + aMWgt.y*uSecondaryMask[z1]
              + aMWgt.z*uSecondaryMask[z2] + aMWgt.w*uSecondaryMask[z3], 0.0, 1.0);
  gl_Position = uProj*uView*wp;
}`;
  }

  var FRAG = `#version 300 es
precision highp float;
in vec3 vNrm;
in vec3 vPos;
in float vPrim;
in float vSec;
uniform vec3 uEye;
uniform vec3 uBase;
uniform vec3 uAccent;
uniform float uActivation;
uniform float uIsProp;
uniform vec3 uPropColor;
out vec4 o;
void main(){
  vec3 N = normalize(vNrm);
  if(!gl_FrontFacing) N = -N;
  vec3 V = normalize(uEye - vPos);

  /* 3-point studio lighting: warm-neutral key, cool fill, crisp rim kicker */
  vec3 L1 = normalize(vec3(-0.48, 0.78, 0.58));
  vec3 L2 = normalize(vec3( 0.74, 0.24, 0.42));
  vec3 L3 = normalize(vec3( 0.16, 0.54,-0.82));
  vec3 H1 = normalize(L1 + V);
  vec3 H3 = normalize(L3 + V);

  float d1 = max(dot(N, L1), 0.0);
  float d2 = max(dot(N, L2), 0.0);
  float d3 = max(dot(N, L3), 0.0);
  float hemi = 0.5 + 0.5 * N.y;
  float ndotv = max(dot(N, V), 0.0);
  float fres = pow(1.0 - ndotv, 2.8);

  if(uIsProp > 0.5){
    float lum = dot(uPropColor, vec3(0.3333));
    float metal = smoothstep(0.30, 0.56, lum);
    vec3 amb = mix(vec3(0.08,0.09,0.12), vec3(0.20,0.22,0.28), hemi);
    vec3 lit = uPropColor * (amb + mix(0.68, 0.88, metal) * d1 * vec3(1.00,0.99,0.96)
                           + mix(0.28, 0.42, metal) * d2 * vec3(0.75,0.83,0.96)
                           + 0.24 * d3 * vec3(0.84,0.90,1.00));
    float specExp = mix(18.0, 56.0, metal);
    float spec = pow(max(dot(N, H1), 0.0), specExp) * mix(0.14, 0.58, metal)
               + pow(max(dot(N, H3), 0.0), 32.0) * mix(0.08, 0.30, metal);
    vec3 rimCol = mix(vec3(0.55, 0.62, 0.72), vec3(0.80, 0.88, 0.98), metal) * fres * mix(0.14, 0.34, metal);
    vec3 pcol = lit + vec3(spec) + rimCol;
    o = vec4(clamp(pcol, 0.0, 1.0), 1.0);
    return;
  }

  /* Dark-graphite matte athletic skin (#23262e sculptural shading + subtle crevice definition) */
  float cavity = mix(0.78, 1.06, 0.5 * N.y + 0.5 * d1);
  vec3 amb = mix(vec3(0.11,0.12,0.15), vec3(0.30,0.34,0.42), hemi);
  vec3 keyLight = 0.98 * d1 * vec3(1.00, 0.99, 0.96);
  vec3 fillLight = 0.44 * d2 * vec3(0.72, 0.82, 0.96);
  vec3 backLight = 0.42 * d3 * vec3(0.82, 0.90, 1.00);
  float satin = pow(max(dot(N, H1), 0.0), 26.0) * 0.20 + pow(max(dot(N, H3), 0.0), 20.0) * 0.14;
  vec3 baseCol = uBase * cavity * (amb + keyLight + fillLight + backLight) + vec3(satin) + vec3(0.52, 0.60, 0.74) * fres * 0.34;

  /* Real-time glowing primary & secondary muscle activation preserving 3D form */
  float act = clamp(uActivation, 0.0, 1.25);
  float prim = smoothstep(0.06, 0.88, clamp(vPrim, 0.0, 1.0));
  float sec  = smoothstep(0.06, 0.88, clamp(vSec,  0.0, 1.0)) * (1.0 - prim * 0.78);

  float muscDiff = 0.24 + 0.64 * d1 + 0.24 * d2 + 0.16 * d3 + 0.10 * hemi;
  vec3 primLit = uAccent * (muscDiff * (0.72 + 0.26 * act))
               + vec3(satin * 1.35)
               + uAccent * (0.11 + 0.18 * act) * (0.35 + 0.65 * fres);

  vec3 secTint = mix(uAccent, vec3(0.52, 0.68, 0.78), 0.26);
  vec3 secLit = mix(baseCol, secTint * (muscDiff * 0.62), 0.58)
              + secTint * (0.04 + 0.07 * act) * (0.30 + 0.70 * fres);

  vec3 col = mix(baseCol, secLit, sec * (0.68 + 0.30 * act));
  col = mix(col, primLit, prim * (0.76 + 0.22 * act));

  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  var LVERT = `#version 300 es
in vec3 aPos;
uniform mat4 uProj;
uniform mat4 uView;
out vec3 vWPos;
void main(){
  vWPos = aPos;
  gl_Position = uProj*uView*vec4(aPos,1.0);
}`;

  var LFRAG = `#version 300 es
precision highp float;
in vec3 vWPos;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uFadeRad;
out vec4 o;
void main(){
  float a = uAlpha;
  vec3 c = uColor;
  if(uFadeRad > 0.0){
    float d = length(vWPos.xz);
    a *= (1.0 - smoothstep(uFadeRad * 0.45, uFadeRad, d));
    c *= (1.0 + 0.35 * (1.0 - smoothstep(0.0, uFadeRad * 0.55, d)));
  }
  o = vec4(c, a);
}`;

  var SVERT = `#version 300 es
in vec2 aUv;
uniform mat4 uProj;
uniform mat4 uView;
uniform vec3 uCenter;
uniform vec2 uRadius;
out vec2 vUv;
void main(){
  vUv = aUv;
  vec3 wp = vec3(uCenter.x + aUv.x * uRadius.x, uCenter.y, uCenter.z + aUv.y * uRadius.y);
  gl_Position = uProj * uView * vec4(wp, 1.0);
}`;

  var SFRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec3 uColor;
uniform float uAlpha;
out vec4 o;
void main(){
  float d2 = dot(vUv, vUv);
  float a = exp(-d2 * 3.8) * (1.0 - smoothstep(0.65, 1.0, sqrt(d2))) * uAlpha;
  o = vec4(uColor, a);
}`;

  var TVERT = `#version 300 es
in vec3 aPos;
in vec2 aUv;
uniform mat4 uProj;
uniform mat4 uView;
out vec2 vUv;
void main(){
  vUv = aUv;
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}`;

  var TFRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uProgress;
out vec4 o;
void main(){
  float d = abs(vUv.x);
  float halo = exp(-d * d * 4.2);
  float core = exp(-d * d * 24.0);
  float alongFade = mix(0.26, 1.0, clamp(vUv.y, 0.0, 1.0));
  if (uProgress >= 0.0) {
    float dProg = mod(uProgress - vUv.y + 1.0, 1.0);
    float wake = exp(-dProg * 7.0);
    float head = exp(-min(dProg, 1.0 - dProg) * 34.0);
    alongFade = max(0.32, wake * 0.90 + head * 0.45);
  }
  vec3 col = mix(uColor, vec3(1.0), core * 0.50);
  float a = clamp((halo * 0.52 + core * 0.78) * alongFade * uAlpha, 0.0, 1.0);
  o = vec4(col, a);
}`;

  /* ------------------------------------------------------------------ GL compile/link */
  function sh(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function prog(gl, vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  function uniformLoc(gl, p, name) {
    var l = gl.getUniformLocation(p, name);
    if (l === null && name.indexOf('[') < 0) l = gl.getUniformLocation(p, name + '[0]');
    return l;
  }

  /* ------------------------------------------------------------------ mask helpers */
  function resolveMask(spec, outArr) {
    var out = outArr || new Float32Array(16);
    out.fill(0);
    if (!spec) return out;
    if (ArrayBuffer.isView(spec) || (Array.isArray(spec) && typeof spec[0] === 'number')) {
      var n = Math.min(13, spec.length);
      for (var i = 0; i < n; i++) out[i] = +spec[i] || 0;
      return out;
    }
    if (Array.isArray(spec)) {
      for (var j = 0; j < spec.length; j++) {
        var idx = MUSCLE_INDEX[String(spec[j]).toLowerCase()];
        if (idx !== undefined) out[idx] = 1.0;
      }
      return out;
    }
    if (typeof spec === 'object') {
      var ks = Object.keys(spec);
      for (var k = 0; k < ks.length; k++) {
        var idx2 = MUSCLE_INDEX[String(ks[k]).toLowerCase()];
        if (idx2 !== undefined) out[idx2] = +spec[ks[k]] || 0;
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ context */
  function makeCtx(canvas, ch, GEO) {
    if (!canvas || typeof canvas.getContext !== 'function')
      throw new Error('S3D_RENDER_V2.makeCtx(canvas, ch, geo): needs a canvas (there is no DOM in node)');
    var gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('no webgl2');
    var NB = Math.max(24, ch.sk.order.length);
    var P = prog(gl, VERT(NB), FRAG);
    var L = prog(gl, LVERT, LFRAG);
    var S = prog(gl, SVERT, SFRAG);
    var T = prog(gl, TVERT, TFRAG);

    var A = {
      pos: gl.getAttribLocation(P, 'aPos'),
      nrm: gl.getAttribLocation(P, 'aNrm'),
      bone: gl.getAttribLocation(P, 'aBone'),
      wgt: gl.getAttribLocation(P, 'aWgt'),
      mZone: gl.getAttribLocation(P, 'aMZone'),
      mWgt: gl.getAttribLocation(P, 'aMWgt')
    };
    var U = {
      bones: uniformLoc(gl, P, 'uBones'),
      proj: gl.getUniformLocation(P, 'uProj'),
      view: gl.getUniformLocation(P, 'uView'),
      eye: gl.getUniformLocation(P, 'uEye'),
      base: gl.getUniformLocation(P, 'uBase'),
      accent: gl.getUniformLocation(P, 'uAccent'),
      primaryMask: uniformLoc(gl, P, 'uPrimaryMask'),
      secondaryMask: uniformLoc(gl, P, 'uSecondaryMask'),
      activation: gl.getUniformLocation(P, 'uActivation'),
      isProp: gl.getUniformLocation(P, 'uIsProp'),
      propColor: gl.getUniformLocation(P, 'uPropColor')
    };
    var LU = {
      proj: gl.getUniformLocation(L, 'uProj'),
      view: gl.getUniformLocation(L, 'uView'),
      color: gl.getUniformLocation(L, 'uColor'),
      alpha: gl.getUniformLocation(L, 'uAlpha'),
      fadeRad: gl.getUniformLocation(L, 'uFadeRad')
    };
    var LA = gl.getAttribLocation(L, 'aPos');

    var SU = {
      proj: gl.getUniformLocation(S, 'uProj'),
      view: gl.getUniformLocation(S, 'uView'),
      center: gl.getUniformLocation(S, 'uCenter'),
      radius: gl.getUniformLocation(S, 'uRadius'),
      color: gl.getUniformLocation(S, 'uColor'),
      alpha: gl.getUniformLocation(S, 'uAlpha')
    };
    var SA = gl.getAttribLocation(S, 'aUv');

    var TU = {
      proj: gl.getUniformLocation(T, 'uProj'),
      view: gl.getUniformLocation(T, 'uView'),
      color: gl.getUniformLocation(T, 'uColor'),
      alpha: gl.getUniformLocation(T, 'uAlpha'),
      progress: gl.getUniformLocation(T, 'uProgress')
    };
    var TA = {
      pos: gl.getAttribLocation(T, 'aPos'),
      uv: gl.getAttribLocation(T, 'aUv')
    };

    function buf(target, data) {
      var b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return b;
    }

    var vPos = buf(gl.ARRAY_BUFFER, GEO.pos);
    var vNrm = buf(gl.ARRAY_BUFFER, GEO.nrm);
    var vBi = buf(gl.ARRAY_BUFFER, GEO.bi);
    var vBw = buf(gl.ARRAY_BUFFER, GEO.bw);
    var nVerts = GEO.pos.length / 3;
    var mZoneData = GEO.mZone && GEO.mZone.length === nVerts * 4 ? GEO.mZone : new Float32Array(nVerts * 4).fill(15);
    var mWgtData = GEO.mWgt && GEO.mWgt.length === nVerts * 4 ? GEO.mWgt : new Float32Array(nVerts * 4);
    var vMZone = buf(gl.ARRAY_BUFFER, mZoneData);
    var vMWgt = buf(gl.ARRAY_BUFFER, mWgtData);
    var iBuf = buf(gl.ELEMENT_ARRAY_BUFFER, GEO.idx);

    var grid = [], sg = 22, ext = 110;
    for (var i = -ext; i <= ext; i += sg) {
      grid.push(i, 0, -ext, i, 0, ext, -ext, 0, i, ext, 0, i);
    }
    var lGrid = buf(gl.ARRAY_BUFFER, new Float32Array(grid));
    var lDyn = gl.createBuffer();
    var sQuad = buf(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]));
    var tDyn = gl.createBuffer();

    return {
      gl: gl, P: P, L: L, S: S, T: T,
      A: A, U: U, LU: LU, LA: LA, SU: SU, SA: SA, TU: TU, TA: TA,
      vPos: vPos, vNrm: vNrm, vBi: vBi, vBw: vBw, vMZone: vMZone, vMWgt: vMWgt, iBuf: iBuf,
      lGrid: lGrid, lDyn: lDyn, sQuad: sQuad, tDyn: tDyn,
      gridCount: grid.length / 3,
      boneMats: new Float32Array(NB * 16),
      primBuf: new Float32Array(16),
      secBuf: new Float32Array(16),
      nb: NB, ch: ch, geo: GEO, canvas: canvas
    };
  }

  /* ------------------------------------------------------------------ camera */
  function camera(view, aspect, yaw, pitch, dist) {
    var S3D = core();
    yaw = yaw || 0;
    pitch = (pitch === undefined ? 10 : pitch);
    dist = dist || 335;
    if (view === 'front') return { proj: S3D.m4Ortho(80 * aspect, 80, -800, 800), view: S3D.m4LookAt([0, 78, 500], [0, 78, 0], [0, 1, 0]), eye: [0, 78, 500] };
    if (view === 'side')  return { proj: S3D.m4Ortho(80 * aspect, 80, -800, 800), view: S3D.m4LookAt([500, 78, 0], [0, 78, 0], [0, 1, 0]), eye: [500, 78, 0] };
    if (view === 'top')   return { proj: S3D.m4Ortho(80 * aspect, 80, -800, 800), view: S3D.m4LookAt([0, 520, 0], [0, 78, 0], [0, 0, -1]), eye: [0, 520, 0] };
    var yr = yaw * Math.PI / 180, pr = pitch * Math.PI / 180;
    var eye = [
      TARGET[0] + dist * Math.cos(pr) * Math.sin(yr),
      TARGET[1] + dist * Math.sin(pr),
      TARGET[2] + dist * Math.cos(pr) * Math.cos(yr)
    ];
    return { proj: S3D.m4Persp(30, aspect, 1, 3000), view: S3D.m4LookAt(eye, TARGET, [0, 1, 0]), eye: eye };
  }

  /* ------------------------------------------------------------------ equipment (same slot contract as _s3d_render.js) */
  function jointCount(ctx) {
    var j = ctx.geo && ctx.geo.joints;
    return (typeof j === 'number' && j >= 0 && j === Math.floor(j)) ? j : ctx.ch.sk.order.length;
  }

  function propUsable(geo, matrix) {
    if (!geo || !matrix) return false;
    if (!(Array.isArray(matrix) || ArrayBuffer.isView(matrix)) || matrix.length !== 16) return false;
    for (var k = 0; k < 16; k++) if (!isFinite(matrix[k])) return false;
    if (!(ArrayBuffer.isView(geo.pos) && ArrayBuffer.isView(geo.nrm) &&
         ArrayBuffer.isView(geo.bi) && ArrayBuffer.isView(geo.bw) && ArrayBuffer.isView(geo.idx))) return false;
    var n = geo.pos.length / 3;
    if (!(n > 0) || n !== Math.floor(n)) return false;
    if (geo.nrm.length !== geo.pos.length || geo.bi.length !== n * 4 || geo.bw.length !== n * 4) return false;
    return geo.idx.length >= 3;
  }

  function propBuffers(ctx, geo, slot) {
    var c = geo.__buf;
    if (c && c.ctx === ctx && c.slot === slot) return c;
    var gl = ctx.gl, n = geo.pos.length / 3;
    function buf(target, data) {
      var b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b;
    }
    var bi = new Float32Array(n * 4);
    bi.set(geo.bi.subarray(0, Math.min(geo.bi.length, n * 4)));
    for (var v = 0; v < n; v++) bi[v * 4] = slot;
    c = {
      ctx: ctx, slot: slot,
      vPos: buf(gl.ARRAY_BUFFER, geo.pos),
      vNrm: buf(gl.ARRAY_BUFFER, geo.nrm),
      vBi: buf(gl.ARRAY_BUFFER, bi),
      vBw: buf(gl.ARRAY_BUFFER, geo.bw),
      iBuf: buf(gl.ELEMENT_ARRAY_BUFFER, geo.idx),
      count: geo.idx.length
    };
    geo.__buf = c;
    return c;
  }

  function reportProps(ctx, bad, over) {
    if (!bad && !over) return;
    ctx.propsDropped = (ctx.propsDropped || 0) + bad + over;
    if (ctx.__propsWarned) return;
    ctx.__propsWarned = true;
    var why = [];
    if (over) why.push(over + ' prop(s) had no spare bone slot (' + (ctx.nb - jointCount(ctx)) + ' spare above the body\'s ' + jointCount(ctx) + ' joints)');
    if (bad) why.push(bad + ' prop(s) had a missing or malformed geo/matrix');
    if (typeof console !== 'undefined' && console.warn) console.warn('S3D_RENDER_V2: not drawn — ' + why.join('; '));
  }

  function collectProps(ctx, opts) {
    var props = opts && opts.props;
    if (!props || !props.length) return null;
    var base = jointCount(ctx), spare = ctx.nb - base, out = [], bad = 0, over = 0;
    for (var i = 0; i < props.length; i++) {
      var p = props[i];
      if (!propUsable(p && p.geo, p && p.matrix)) { bad++; continue; }
      if (out.length >= spare) { over++; continue; }
      var slot = base + out.length;
      ctx.boneMats.set(p.matrix, slot * 16);
      var buf;
      try { buf = propBuffers(ctx, p.geo, slot); }
      catch (e) { bad++; continue; }
      out.push({ buf: buf, slot: slot, color: p.color || [0.42, 0.46, 0.54] });
    }
    reportProps(ctx, bad, over);
    return out.length ? out : null;
  }

  /* ------------------------------------------------------------------ trail builder */
  function normalizeTrails(trailOpt) {
    if (!trailOpt) return [];
    if (Array.isArray(trailOpt)) {
      if (!trailOpt.length) return [];
      if (typeof trailOpt[0][0] === 'number' || (trailOpt[0] && trailOpt[0].p)) {
        return [{ points: trailOpt }];
      }
      return trailOpt.map(function (t) { return Array.isArray(t) ? { points: t } : t; });
    }
    if (trailOpt.points && trailOpt.points.length) return [trailOpt];
    return [];
  }

  function buildTrailVerts(pts, eye, halfW) {
    var clean = [], cleanU = [];
    var denom = Math.max(1, pts.length - 1);
    for (var i = 0; i < pts.length; i++) {
      var raw = pts[i];
      var p = Array.isArray(raw) ? raw : (raw && raw.p);
      var uVal = (!Array.isArray(raw) && raw && typeof raw.u === 'number') ? raw.u : (i / denom);
      if (!p || !isFinite(p[0]) || !isFinite(p[1]) || !isFinite(p[2])) continue;
      if (!clean.length) { clean.push(p); cleanU.push(uVal); continue; }
      var prev = clean[clean.length - 1];
      if (Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) > 0.05) {
        clean.push(p); cleanU.push(uVal);
      }
    }
    var n = clean.length;
    if (n < 2) return null;

    var verts = new Float32Array((n - 1) * 6 * 5);
    var ptr = 0;
    var leftPts = new Array(n), rightPts = new Array(n);

    for (i = 0; i < n; i++) {
      var p0 = clean[i > 0 ? i - 1 : 0];
      var p1 = clean[i < n - 1 ? i + 1 : n - 1];
      var tx = p1[0] - p0[0], ty = p1[1] - p0[1], tz = p1[2] - p0[2];
      var tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;

      var cur = clean[i];
      var vx = eye[0] - cur[0], vy = eye[1] - cur[1], vz = eye[2] - cur[2];
      var vl = Math.hypot(vx, vy, vz) || 1;
      vx /= vl; vy /= vl; vz /= vl;

      var sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx;
      var sl = Math.hypot(sx, sy, sz);
      if (sl < 1e-4) {
        sx = 1; sy = 0; sz = 0; sl = 1;
      }
      sx /= sl; sy /= sl; sz /= sl;

      var w = halfW * (0.72 + 0.28 * (i / (n - 1)));
      leftPts[i] = [cur[0] - sx * w, cur[1] - sy * w, cur[2] - sz * w];
      rightPts[i] = [cur[0] + sx * w, cur[1] + sy * w, cur[2] + sz * w];
    }

    for (i = 0; i < n - 1; i++) {
      var u0 = cleanU[i], u1 = cleanU[i + 1];
      var a0 = leftPts[i], b0 = rightPts[i], a1 = leftPts[i + 1], b1 = rightPts[i + 1];
      verts[ptr++] = a0[0]; verts[ptr++] = a0[1]; verts[ptr++] = a0[2]; verts[ptr++] = -1; verts[ptr++] = u0;
      verts[ptr++] = b0[0]; verts[ptr++] = b0[1]; verts[ptr++] = b0[2]; verts[ptr++] =  1; verts[ptr++] = u0;
      verts[ptr++] = a1[0]; verts[ptr++] = a1[1]; verts[ptr++] = a1[2]; verts[ptr++] = -1; verts[ptr++] = u1;

      verts[ptr++] = b0[0]; verts[ptr++] = b0[1]; verts[ptr++] = b0[2]; verts[ptr++] =  1; verts[ptr++] = u0;
      verts[ptr++] = b1[0]; verts[ptr++] = b1[1]; verts[ptr++] = b1[2]; verts[ptr++] =  1; verts[ptr++] = u1;
      verts[ptr++] = a1[0]; verts[ptr++] = a1[1]; verts[ptr++] = a1[2]; verts[ptr++] = -1; verts[ptr++] = u1;
    }
    return { data: verts, count: (n - 1) * 6, head: clean[n - 1] };
  }

  /* ------------------------------------------------------------------ draw */
  function paintScene(ctx, ev, cam, opts) {
    opts = opts || {};
    var gl = ctx.gl;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);

    ctx.boneMats.set(ev.skin.subarray(0, Math.min(ev.skin.length, ctx.nb * 16)));
    var props = collectProps(ctx, opts);

    var projF = new Float32Array(cam.proj);
    var viewF = new Float32Array(cam.view);
    var accent = (Array.isArray(opts.accentRgb) && opts.accentRgb.length >= 3) ? opts.accentRgb : ((Array.isArray(opts.accent) && opts.accent.length >= 3) ? opts.accent : [0.796, 0.953, 0.227]); /* Volt #cbf33a */
    var baseSkin = opts.base || [0.195, 0.212, 0.258]; /* #23262e-range matte graphite */

    /* 1. Radially-faded dark floor grid */
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(ctx.L);
    gl.uniformMatrix4fv(ctx.LU.proj, false, projF);
    gl.uniformMatrix4fv(ctx.LU.view, false, viewF);
    gl.uniform3f(ctx.LU.color, 0.14, 0.16, 0.21);
    gl.uniform1f(ctx.LU.alpha, 0.90);
    gl.uniform1f(ctx.LU.fadeRad, 114.0);
    gl.bindBuffer(gl.ARRAY_BUFFER, ctx.lGrid);
    gl.enableVertexAttribArray(ctx.LA);
    gl.vertexAttribPointer(ctx.LA, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.LINES, 0, ctx.gridCount);

    /* 2. Subtle soft floor contact shadows */
    if (opts.shadow !== false && ev.fk && ev.fk.p) {
      gl.depthMask(false);
      gl.useProgram(ctx.S);
      gl.uniformMatrix4fv(ctx.SU.proj, false, projF);
      gl.uniformMatrix4fv(ctx.SU.view, false, viewF);
      gl.uniform3f(ctx.SU.color, 0.01, 0.012, 0.018);
      gl.bindBuffer(gl.ARRAY_BUFFER, ctx.sQuad);
      gl.enableVertexAttribArray(ctx.SA);
      gl.vertexAttribPointer(ctx.SA, 2, gl.FLOAT, false, 0, 0);

      var hips = ev.fk.p.hips || [0, 71.8, 0];
      var hipH = Math.max(0, hips[1]);
      var bodyAlpha = Math.max(0.18, Math.min(0.55, 0.62 - hipH * 0.0038));
      gl.uniform3f(ctx.SU.center, hips[0], 0.04, hips[2]);
      gl.uniform2f(ctx.SU.radius, 22 + hipH * 0.08, 18 + hipH * 0.08);
      gl.uniform1f(ctx.SU.alpha, bodyAlpha);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      var footKeys = [['ankleL', 'toeL'], ['ankleR', 'toeR']];
      for (var fi = 0; fi < 2; fi++) {
        var ank = ev.fk.p[footKeys[fi][0]], toe = ev.fk.p[footKeys[fi][1]];
        if (ank && toe) {
          var fx = (ank[0] + toe[0]) * 0.5, fz = (ank[2] + toe[2]) * 0.5;
          var fy = Math.min(ank[1], toe[1]);
          var fAlpha = Math.max(0, Math.min(0.62, 0.68 - fy * 0.04));
          if (fAlpha > 0.02) {
            gl.uniform3f(ctx.SU.center, fx, 0.05, fz + 1.0);
            gl.uniform2f(ctx.SU.radius, 7.5, 11.5);
            gl.uniform1f(ctx.SU.alpha, fAlpha);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
          }
        }
      }
      gl.depthMask(true);
    }
    gl.disable(gl.BLEND);

    /* 3. Sculpted dark-graphite figure + real-time muscle activation glow */
    var mSpec = opts.muscles || {};
    resolveMask(opts.primaryMask || opts.primary || mSpec.p, ctx.primBuf);
    resolveMask(opts.secondaryMask || opts.secondary || mSpec.s, ctx.secBuf);

    var act;
    if (typeof opts.activation === 'number') {
      act = opts.activation;
    } else if (typeof opts.t === 'number' || typeof opts.repPhase === 'number') {
      var ph = typeof opts.t === 'number' ? opts.t : opts.repPhase;
      act = 0.58 + 0.42 * (0.5 + 0.5 * Math.cos(2 * Math.PI * ph));
    } else {
      var anyMask = false;
      for (var mi2 = 0; mi2 < 13; mi2++) if (ctx.primBuf[mi2] > 0 || ctx.secBuf[mi2] > 0) { anyMask = true; break; }
      act = anyMask ? 0.88 : 0.0;
    }

    gl.useProgram(ctx.P);
    gl.uniformMatrix4fv(ctx.U.proj, false, projF);
    gl.uniformMatrix4fv(ctx.U.view, false, viewF);
    gl.uniform3fv(ctx.U.eye, new Float32Array(cam.eye));
    gl.uniform3f(ctx.U.base, baseSkin[0], baseSkin[1], baseSkin[2]);
    gl.uniform3f(ctx.U.accent, accent[0], accent[1], accent[2]);
    if (ctx.U.primaryMask !== null) gl.uniform1fv(ctx.U.primaryMask, ctx.primBuf);
    if (ctx.U.secondaryMask !== null) gl.uniform1fv(ctx.U.secondaryMask, ctx.secBuf);
    if (ctx.U.activation !== null) gl.uniform1f(ctx.U.activation, act);
    if (ctx.U.isProp !== null) gl.uniform1f(ctx.U.isProp, 0.0);
    if (ctx.U.propColor !== null) gl.uniform3f(ctx.U.propColor, 0.42, 0.46, 0.54);
    gl.uniformMatrix4fv(ctx.U.bones, false, ctx.boneMats);

    gl.bindBuffer(gl.ARRAY_BUFFER, ctx.vPos); gl.enableVertexAttribArray(ctx.A.pos); gl.vertexAttribPointer(ctx.A.pos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, ctx.vNrm); gl.enableVertexAttribArray(ctx.A.nrm); gl.vertexAttribPointer(ctx.A.nrm, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, ctx.vBi);  gl.enableVertexAttribArray(ctx.A.bone); gl.vertexAttribPointer(ctx.A.bone, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, ctx.vBw);  gl.enableVertexAttribArray(ctx.A.wgt);  gl.vertexAttribPointer(ctx.A.wgt, 4, gl.FLOAT, false, 0, 0);
    if (ctx.A.mZone >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, ctx.vMZone);
      gl.enableVertexAttribArray(ctx.A.mZone);
      gl.vertexAttribPointer(ctx.A.mZone, 4, gl.FLOAT, false, 0, 0);
    }
    if (ctx.A.mWgt >= 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, ctx.vMWgt);
      gl.enableVertexAttribArray(ctx.A.mWgt);
      gl.vertexAttribPointer(ctx.A.mWgt, 4, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ctx.iBuf);
    gl.drawElements(gl.TRIANGLES, ctx.geo.idx.length, gl.UNSIGNED_INT, 0);

    /* 4. Matte metallic equipment props */
    if (props) {
      if (ctx.U.isProp !== null) gl.uniform1f(ctx.U.isProp, 1.0);
      if (ctx.A.mZone >= 0) { gl.disableVertexAttribArray(ctx.A.mZone); gl.vertexAttrib4f(ctx.A.mZone, 15, 15, 15, 15); }
      if (ctx.A.mWgt >= 0)  { gl.disableVertexAttribArray(ctx.A.mWgt);  gl.vertexAttrib4f(ctx.A.mWgt, 0, 0, 0, 0); }
      for (var pi = 0; pi < props.length; pi++) {
        var pr = props[pi], pb = pr.buf;
        if (ctx.U.propColor !== null) gl.uniform3f(ctx.U.propColor, pr.color[0], pr.color[1], pr.color[2]);
        gl.bindBuffer(gl.ARRAY_BUFFER, pb.vPos); gl.enableVertexAttribArray(ctx.A.pos); gl.vertexAttribPointer(ctx.A.pos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, pb.vNrm); gl.enableVertexAttribArray(ctx.A.nrm); gl.vertexAttribPointer(ctx.A.nrm, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, pb.vBi);  gl.enableVertexAttribArray(ctx.A.bone); gl.vertexAttribPointer(ctx.A.bone, 4, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, pb.vBw);  gl.enableVertexAttribArray(ctx.A.wgt);  gl.vertexAttribPointer(ctx.A.wgt, 4, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pb.iBuf);
        gl.drawElements(gl.TRIANGLES, pb.count, gl.UNSIGNED_INT, 0);
      }
    }

    /* 5. Glowing live 3D bar/hand trajectory path overlay */
    var trails = normalizeTrails(opts.trail);
    if (trails.length) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      gl.useProgram(ctx.T);
      gl.uniformMatrix4fv(ctx.TU.proj, false, projF);
      gl.uniformMatrix4fv(ctx.TU.view, false, viewF);
      var progVal = (typeof opts.trailProgress === 'number' && isFinite(opts.trailProgress)) ? (((opts.trailProgress % 1) + 1) % 1) : -1.0;
      if (ctx.TU.progress !== null) gl.uniform1f(ctx.TU.progress, progVal);
      gl.bindBuffer(gl.ARRAY_BUFFER, ctx.tDyn);
      gl.enableVertexAttribArray(ctx.TA.pos);
      gl.enableVertexAttribArray(ctx.TA.uv);

      for (var ti = 0; ti < trails.length; ti++) {
        var tr = trails[ti];
        var halfW = tr.width || opts.trailWidth || 1.65;
        var built = buildTrailVerts(tr.points || [], cam.eye, halfW);
        if (!built) continue;
        var tc = tr.color || accent;
        gl.uniform3f(ctx.TU.color, tc[0], tc[1], tc[2]);
        gl.uniform1f(ctx.TU.alpha, tr.alpha !== undefined ? tr.alpha : 0.92);
        gl.bufferData(gl.ARRAY_BUFFER, built.data, gl.DYNAMIC_DRAW);
        gl.vertexAttribPointer(ctx.TA.pos, 3, gl.FLOAT, false, 20, 0);
        gl.vertexAttribPointer(ctx.TA.uv, 2, gl.FLOAT, false, 20, 12);
        gl.drawArrays(gl.TRIANGLES, 0, built.count);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    /* 6. Optional skeleton overlay */
    if (opts.skeleton) {
      var segs = [], sk = ctx.ch.sk;
      sk.boneNames.forEach(function (j) {
        var a = ev.fk.p[sk.parent[j]], b = ev.fk.p[j];
        segs.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      });
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(ctx.L);
      gl.uniformMatrix4fv(ctx.LU.proj, false, projF);
      gl.uniformMatrix4fv(ctx.LU.view, false, viewF);
      gl.uniform3f(ctx.LU.color, accent[0], accent[1], accent[2]);
      gl.uniform1f(ctx.LU.alpha, 0.95);
      gl.uniform1f(ctx.LU.fadeRad, 0.0);
      gl.bindBuffer(gl.ARRAY_BUFFER, ctx.lDyn);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(segs), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(ctx.LA);
      gl.vertexAttribPointer(ctx.LA, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, segs.length / 3);
      gl.disable(gl.BLEND);
    }
  }

  function drawCell(ctx, vx, vy, cell, ev, cam, opts) {
    var gl = ctx.gl;
    var pad = 3;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(vx + pad, vy + pad, cell - 2 * pad, cell - 2 * pad);
    gl.clearColor(0.051, 0.059, 0.075, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.viewport(vx + pad, vy + pad, cell - 2 * pad, cell - 2 * pad);
    paintScene(ctx, ev, cam, opts);
    gl.disable(gl.SCISSOR_TEST);
  }

  function draw(ctx, ev, cam, opts) {
    var gl = ctx.gl, cv = ctx.canvas;
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0.051, 0.059, 0.075, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.viewport(0, 0, cv.width, cv.height);
    paintScene(ctx, ev, cam, opts);
  }

  return {
    VERT: VERT, FRAG: FRAG,
    LVERT: LVERT, LFRAG: LFRAG,
    SVERT: SVERT, SFRAG: SFRAG,
    TVERT: TVERT, TFRAG: TFRAG,
    MUSCLE_KEYS: MUSCLE_KEYS, MUSCLE_INDEX: MUSCLE_INDEX,
    resolveMask: resolveMask,
    sh: sh, prog: prog, core: core,
    TARGET: TARGET,
    makeCtx: makeCtx, camera: camera,
    drawCell: drawCell, draw: draw
  };
});
