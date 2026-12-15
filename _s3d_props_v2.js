/* _s3d_props_v2.js — 3D Gym Equipment Prop Generators for FORGE Phase 2.
   Extends _s3d_props.js with { geo, matrix } equipment rigs for all 16
   3D Guide movements while keeping full compatibility with the 4 measured clips
   (squat, press, legext, machinepress).

   Hard invariants preserved from _s3d_props.js & _s3d_render.js:
   - Every prop geometry is built ONCE in build(ch) using Float32Array/Uint32Array
     matching packGeometry() with slot-0 / weight-1 placeholder binding.
   - Every frame() matrix is a scale-free rigid transform (orthonormal 3x3
     columns of unit length 1.0, affine row [0,0,0,1]) so surface normals stay exact.
   - Every clip emits at most 3 props per frame so _s3d_render.js (NB=24 -> 3 spare
     slots above the 21-joint skeleton) renders all equipment without dropping slots.
*/
(function (root, factory) {
  var S3D = (root && root.S3D) || null;
  var BASE = (root && root.S3D_PROPS) || null;
  if (!S3D && typeof require === 'function') {
    try { S3D = require('./_s3d_core.js'); } catch (e) { /* try global */ }
  }
  if (!BASE && typeof require === 'function') {
    try { BASE = require('./_s3d_props.js'); } catch (e) { /* optional */ }
  }
  var api = factory(S3D, BASE);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.S3D_PROPS_V2 = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (S3D, BASE) {
  'use strict';
  if (!S3D) throw new Error('props_v2.js requires _s3d_core.js / global S3D');

  var BAR_M = (BASE && BASE.BAR_M) || {
    shaft_half_len: 1.10,
    shaft_radius: 0.014,
    plate_radius: 0.225,
    plate_thickness: 0.030,
    plate_centre: 0.62,
    collar_radius: 0.025
  };
  var SEAT_M = (BASE && BASE.SEAT_M) || {
    width: 0.30, depth: 0.34, thickness: 0.06,
    back_thickness: 0.06, back_height: 0.30,
    pelvis_drop: 0.115, back_lean: 0.185
  };

  var ID_M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  var COL_STEEL = [0.58, 0.63, 0.72];
  var COL_FRAME = [0.24, 0.27, 0.33];

  var RIG_FOR_CLIP = {
    /* 4 measured clips (delegated or compatible) */
    squat:          { bar: true },
    press:          { bar: true },
    legext:         { seat: true, back: true },
    machinepress:   { seat: true, back: true },
    /* 16 Phase-2 Guide clips */
    bench:          { flatBenchRack: true, bar: true },
    'incline-db':   { inclineBench: true, db: true },
    deadlift:       { barHeavy: true },
    rdl:            { barHeavy: true },
    pullup:         { pullupRig: true },
    chinup:         { pullupRig: true },
    row:            { barHeavy: true },
    pulldown:       { pulldownStation: true, latBar: true, cablePulldown: true },
    cablerow:       { cablerowStation: true, vHandle: true, cableRow: true },
    lateral:        { db: true },
    curl:           { curlBar: true },
    pushdown:       { cableColumn: true, rope: true, cablePushdown: true },
    dip:            { dipStation: true },
    pushup:         { floorMat: true },
    hipthrust:      { thrustBench: true, barHeavy: true },
    bulgarian:      { splitBench: true, db: true },
    /* 16 Phase-3 Guide clips (36 total 3D movements) */
    'db-bench':     { flatBenchOnly: true, db: true },
    'incline-bench':{ inclineBench: true, bar: true },
    'cable-fly':    { cableDualTower: true, cableFlyL: true, cableFlyR: true },
    'db-row':       { flatBenchOnly: true, dbRight: true },
    'facepull':     { cableColumn: true, rope: true, cableFacepull: true },
    'db-ohp':       { uprightBench: true, db: true },
    'arnold-press': { uprightBench: true, db: true },
    'hammer':       { db: true },
    'skull':        { flatBenchOnly: true, curlBar: true },
    'db-ext':       { dbMid: true },
    'front-squat':  { barHeavy: true },
    'sumo-deadlift':{ barHeavy: true },
    'legpress':     { legpressMachine: true, legpressSled: true },
    'legcurl':      { legcurlBench: true, legcurlRoller: true },
    'calf':         { calfBlock: true, barHeavy: true },
    'hlr':          { pullupRig: true }
  };

  function unitsPerMetre(ch) {
    if (BASE && BASE.unitsPerMetre) return BASE.unitsPerMetre(ch);
    var sk = ch.sk, top = 0;
    sk.boneNames.forEach(function (j) { if (sk.rest[j][1] > top) top = sk.rest[j][1]; });
    top += (S3D.BONE && S3D.BONE.head) || 0;
    if (!(top > 0)) throw new Error('cannot derive unit scale');
    return top / 1.80;
  }

  /* ------------------------------------------------------------------ geometry builders */
  function merge(parts) {
    var pos = [], nrm = [], idx = [], base = 0;
    parts.forEach(function (p) {
      for (var i = 0; i < p.pos.length; i++) pos.push(p.pos[i]);
      for (var j = 0; j < p.nrm.length; j++) nrm.push(p.nrm[j]);
      for (var k = 0; k < p.idx.length; k++) idx.push(p.idx[k] + base);
      base += p.pos.length / 3;
    });
    var n = pos.length / 3;
    var bi = new Float32Array(n * 4), bw = new Float32Array(n * 4);
    for (var v = 0; v < n; v++) { bi[v * 4] = 0; bw[v * 4] = 1; }
    return {
      pos: new Float32Array(pos), nrm: new Float32Array(nrm),
      bi: bi, bw: bw, idx: new Uint32Array(idx)
    };
  }

  function cylSeg(A, B, r, segs, parts) {
    var ab = S3D.sub(B, A), L = S3D.len(ab);
    if (L < 1e-6) return;
    var dir = S3D.mul(ab, 1 / L);
    var ref = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    var u = S3D.norm(S3D.cross(dir, ref));
    var v = S3D.norm(S3D.cross(dir, u));
    segs = segs || 12;
    var pos = [], nrm = [], idx = [], ring = [];
    for (var i = 0; i < segs; i++) {
      var a = (i / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      ring.push([u[0] * ca + v[0] * sa, u[1] * ca + v[1] * sa, u[2] * ca + v[2] * sa]);
    }
    var start = 0;
    ring.forEach(function (n) {
      pos.push(A[0] + n[0] * r, A[1] + n[1] * r, A[2] + n[2] * r); nrm.push(n[0], n[1], n[2]);
      pos.push(B[0] + n[0] * r, B[1] + n[1] * r, B[2] + n[2] * r); nrm.push(n[0], n[1], n[2]);
    });
    for (var s = 0; s < segs; s++) {
      var a0 = start + s * 2, b0 = start + ((s + 1) % segs) * 2;
      idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1);
    }
    [[-1, A], [1, B]].forEach(function (pair) {
      var sg = pair[0], pt = pair[1], c0 = pos.length / 3;
      var nd = [dir[0] * sg, dir[1] * sg, dir[2] * sg];
      pos.push(pt[0], pt[1], pt[2]); nrm.push(nd[0], nd[1], nd[2]);
      ring.forEach(function (n) {
        pos.push(pt[0] + n[0] * r, pt[1] + n[1] * r, pt[2] + n[2] * r);
        nrm.push(nd[0], nd[1], nd[2]);
      });
      for (var t = 0; t < segs; t++) {
        var p1 = c0 + 1 + t, p2 = c0 + 1 + ((t + 1) % segs);
        if (sg > 0) idx.push(c0, p1, p2); else idx.push(c0, p2, p1);
      }
    });
    parts.push({ pos: pos, nrm: nrm, idx: idx });
  }

  function cylX(cx, halfLen, r, segs, parts) {
    cylSeg([cx - halfLen, 0, 0], [cx + halfLen, 0, 0], r, segs, parts);
  }

  function rotBoxX(c, half, degX, parts) {
    var rad = (degX || 0) * Math.PI / 180;
    var cs = Math.cos(rad), sn = Math.sin(rad);
    function rx(p) { return [p[0], p[1] * cs - p[2] * sn, p[1] * sn + p[2] * cs]; }
    var F = [
      [[+1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]],
      [[-1, 0, 0], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]]],
      [[0, +1, 0], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]],
      [[0, -1, 0], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]]],
      [[0, 0, +1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
      [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]]
    ];
    var pos = [], nrm = [], idx = [];
    F.forEach(function (f) {
      var n = rx(f[0]), v = f[1], s = pos.length / 3;
      v.forEach(function (q) {
        var rp = rx([q[0] * half[0], q[1] * half[1], q[2] * half[2]]);
        pos.push(c[0] + rp[0], c[1] + rp[1], c[2] + rp[2]);
        nrm.push(n[0], n[1], n[2]);
      });
      idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
    });
    parts.push({ pos: pos, nrm: nrm, idx: idx });
  }

  function box(c, half, parts) { rotBoxX(c, half, 0, parts); }

  /* ------------------------------------------------------------------ equipment meshes */
  function buildBarHeavy(sc) {
    var parts = [];
    cylX(0, BAR_M.shaft_half_len * sc, BAR_M.shaft_radius * sc, 16, parts);
    [-1, 1].forEach(function (s) {
      /* Inner sleeve flange + 20kg bumper plate (outer rim + core) + outer 10kg plate + collar */
      cylX(s * (BAR_M.plate_centre - 0.032) * sc, 0.012 * sc, 0.036 * sc, 12, parts);
      cylX(s * BAR_M.plate_centre * sc, 0.023 * sc, BAR_M.plate_radius * sc, 24, parts);
      cylX(s * BAR_M.plate_centre * sc, 0.026 * sc, BAR_M.plate_radius * 0.72 * sc, 20, parts);
      cylX(s * (BAR_M.plate_centre + 0.056) * sc, 0.017 * sc, 0.175 * sc, 20, parts);
      cylX(s * (BAR_M.plate_centre + 0.096) * sc, 0.019 * sc, BAR_M.collar_radius * sc, 12, parts);
    });
    return merge(parts);
  }

  function buildCurlBar(sc) {
    var parts = [];
    cylX(0, 0.74 * sc, 0.0135 * sc, 14, parts);
    [-1, 1].forEach(function (s) {
      cylX(s * 0.41 * sc, 0.010 * sc, 0.030 * sc, 12, parts);
      cylX(s * 0.45 * sc, 0.020 * sc, 0.145 * sc, 20, parts);
      cylX(s * 0.495 * sc, 0.015 * sc, 0.024 * sc, 10, parts);
    });
    return merge(parts);
  }

  function buildDumbbell(sc) {
    var parts = [];
    cylX(0, 0.175 * sc, 0.015 * sc, 12, parts); /* contoured shaft */
    cylX(0, 0.068 * sc, 0.018 * sc, 12, parts); /* center knurl grip swell */
    [-1, 1].forEach(function (s) {
      /* Beveled hex-style dumbbell head (6 sides for crisp studio facets) */
      cylX(s * 0.120 * sc, 0.036 * sc, 0.092 * sc, 6, parts);
      cylX(s * 0.120 * sc, 0.041 * sc, 0.072 * sc, 6, parts);
    });
    return merge(parts);
  }

  function buildFlatBenchOnly(sc) {
    var parts = [];
    var padTop = 30.5, padH = 4.2, padW = 19.0;
    box([0, padTop - padH / 2, -16.0], [padW / 2, padH / 2, 32.0], parts);
    box([0, padTop - padH - 1.6, -16.0], [2.4, 1.6, 28.0], parts);
    box([0, (padTop - padH) / 2, -41.0], [2.4, (padTop - padH) / 2, 2.4], parts);
    box([0, (padTop - padH) / 2, 9.0], [2.4, (padTop - padH) / 2, 2.4], parts);
    box([0, 1.3, -41.0], [16.0, 1.3, 2.5], parts);
    box([0, 1.3, 9.0], [16.0, 1.3, 2.5], parts);
    return merge(parts);
  }

  function buildUprightBench(sc) {
    var parts = [];
    /* Seat pad under pelvis (y=36 top) + 80° backrest */
    box([0, 34.0, 2.0], [10.0, 2.0, 11.0], parts);
    rotBoxX([0, 56.0, -13.0], [9.5, 2.2, 20.0], 80.0, parts);
    box([0, 17.0, 4.0], [2.4, 17.0, 2.4], parts);
    box([0, 19.0, -16.0], [2.4, 19.0, 2.4], parts);
    box([0, 1.2, -6.0], [16.0, 1.2, 24.0], parts);
    return merge(parts);
  }

  function buildCableDualTower(sc) {
    var parts = [];
    /* Wide twin-post cable crossover frame at z = -4, towers at x = +-62 */
    [-62.0, 62.0].forEach(function (tx) {
      box([tx, 82.0, -4.0], [4.5, 82.0, 4.5], parts);
      box([tx, 1.6, -4.0], [8.5, 1.6, 16.0], parts);
      cylSeg([tx - 3.0, 112.0, -4.0], [tx + 3.0, 112.0, -4.0], 4.2, 12, parts);
    });
    box([0, 164.0, -4.0], [66.5, 2.6, 3.2], parts);
    return merge(parts);
  }

  function buildLegpressMachine(sc) {
    var parts = [];
    /* 45° angled seat + reclined backrest + Twin slide rails pointing up-forward (+Z, +Y) */
    rotBoxX([0, 22.0, -12.0], [11.0, 2.4, 12.0], -18.0, parts);
    rotBoxX([0, 36.0, -34.0], [10.5, 2.4, 19.0], 45.0, parts);
    box([0, 1.5, 6.0], [22.0, 1.5, 58.0], parts);
    box([0, 12.0, -24.0], [4.0, 12.0, 4.0], parts);
    box([0, 32.0, 48.0], [19.0, 32.0, 3.0], parts);
    [-14.0, 14.0].forEach(function (rx) {
      cylSeg([rx, 24.0, 4.0], [rx, 78.0, 58.0], 1.7, 10, parts);
    });
    return merge(parts);
  }

  function buildLegpressSled(sc) {
    var parts = [];
    /* Slanted footplate centered on local origin (tracks ankle midpoint) + bumper weights */
    rotBoxX([0, 4.0, 0.0], [18.0, 13.0, 2.2], 45.0, parts);
    cylX(0, 24.0, 1.5, 10, parts);
    [-21.0, 21.0].forEach(function (px) { cylX(px, 2.5, 11.5, 14, parts); });
    return merge(parts);
  }

  function buildLegcurlBench(sc) {
    var parts = [];
    /* Prone bench under hips (z=0) & chest (z=+30), padded slightly sloped */
    rotBoxX([0, 33.0, 12.0], [11.0, 2.4, 24.0], 6.0, parts);
    box([0, 16.0, -8.0], [2.4, 16.0, 2.4], parts);
    box([0, 17.5, 32.0], [2.4, 17.5, 2.4], parts);
    box([0, 1.3, 12.0], [16.0, 1.3, 26.0], parts);
    return merge(parts);
  }

  function buildLegcurlRoller(sc) {
    var parts = [];
    cylSeg([-16.0, 0.0, 0.0], [16.0, 0.0, 0.0], 3.8, 14, parts);
    box([0, 0, -4.0], [1.6, 1.6, 5.0], parts);
    return merge(parts);
  }

  function buildCalfBlock(sc) {
    var parts = [];
    /* Knurled steel calf raise platform at z = +6 */
    box([0, 3.0, 6.0], [18.0, 3.0, 8.5], parts);
    box([0, 0.8, 6.0], [21.0, 0.8, 12.0], parts);
    return merge(parts);
  }

  function buildFlatBenchRack(sc) {
    var parts = [];
    var padTop = 30.5, padH = 4.2, padW = 19.0;
    /* Padded bench z = [-50, +12], top at y=30.5 */
    box([0, padTop - padH / 2, -19.0], [padW / 2, padH / 2, 31.0], parts);
    /* Support spine + front/rear legs down to floor y=0 */
    box([0, padTop - padH - 1.6, -19.0], [2.2, 1.6, 28.0], parts);
    box([0, (padTop - padH) / 2, -44.0], [2.2, (padTop - padH) / 2, 2.2], parts);
    box([0, (padTop - padH) / 2, 6.0], [2.2, (padTop - padH) / 2, 2.2], parts);
    box([0, 1.2, -44.0], [16.0, 1.2, 2.4], parts);
    box([0, 1.2, 6.0], [16.0, 1.2, 2.4], parts);
    /* Bench press rack uprights behind head at z = -42, x = +-34 */
    [-34.0, 34.0].forEach(function (rx) {
      box([rx, 46.0, -42.0], [2.4, 46.0, 2.4], parts);
      box([rx, 1.5, -40.0], [3.0, 1.5, 16.0], parts);
      /* J-hook at y = 74 */
      box([rx, 74.0, -37.5], [2.4, 1.6, 3.2], parts);
    });
    box([0, 6.0, -42.0], [34.0, 1.8, 1.8], parts);
    return merge(parts);
  }

  function buildInclineBench(sc) {
    var parts = [];
    /* Seat pad under hips (y=27.5 top) + legs */
    box([0, 25.5, 8.0], [10.0, 2.0, 10.0], parts);
    /* 30° backrest matching q.hips = -60° (normal [0, -0.866, -0.5]) */
    rotBoxX([0, 35.8, -19.2], [9.5, 2.1, 21.0], 30.0, parts);
    /* Frame struts to floor y=0 */
    box([0, 12.0, 11.0], [2.2, 12.0, 2.2], parts);
    box([0, 18.0, -28.0], [2.2, 18.0, 2.2], parts);
    box([0, 1.2, -9.0], [2.4, 1.2, 24.0], parts);
    box([0, 1.2, 11.0], [16.0, 1.2, 2.4], parts);
    box([0, 1.2, -28.0], [16.0, 1.2, 2.4], parts);
    return merge(parts);
  }

  function buildThrustBench(sc) {
    var parts = [];
    /* Transverse bench pad behind shoulders at z = -44..-16, top y = 30.5 */
    box([0, 28.0, -30.0], [32.0, 2.5, 14.0], parts);
    [-26.0, 26.0].forEach(function (bx) {
      box([bx, 13.0, -30.0], [2.2, 13.0, 2.2], parts);
      box([bx, 1.2, -30.0], [2.4, 1.2, 14.0], parts);
    });
    return merge(parts);
  }

  function buildPullupRig(sc) {
    var parts = [];
    var barY = 166.0, barZ = 4.0, halfW = 42.0;
    /* Overhead bar + side uprights + floor H-base */
    cylSeg([-halfW, barY, barZ], [halfW, barY, barZ], 1.4, 14, parts);
    [-halfW, halfW].forEach(function (ux) {
      box([ux, barY / 2, barZ], [2.5, barY / 2, 2.5], parts);
      box([ux, 1.5, barZ], [3.2, 1.5, 24.0], parts);
    });
    box([0, 1.8, -18.0], [halfW, 1.8, 2.4], parts);
    return merge(parts);
  }

  function buildPulldownStation(sc) {
    var parts = [];
    var seatTop = 40.0 - SEAT_M.pelvis_drop * sc; /* ~32.16 */
    /* Seat + pedestal + thigh hold-down roller */
    box([0, seatTop - 2.4, 0.0], [11.5, 2.4, 13.0], parts);
    box([0, (seatTop - 4.8) / 2, 0.0], [2.4, (seatTop - 4.8) / 2, 2.4], parts);
    box([0, 24.0, 22.0], [2.2, 24.0, 2.2], parts);
    cylSeg([-16.0, 48.0, 20.0], [16.0, 48.0, 20.0], 3.8, 12, parts);
    /* Front weight stack tower + overhead boom to [0, 148, 4] */
    box([0, 1.5, 28.0], [14.0, 1.5, 36.0], parts);
    box([0, 76.0, 56.0], [9.0, 76.0, 8.0], parts);
    box([0, 150.0, 30.0], [3.5, 3.2, 28.0], parts);
    cylSeg([-2.2, 148.0, 4.0], [2.2, 148.0, 4.0], 4.8, 14, parts); /* high pulley wheel */
    return merge(parts);
  }

  function buildLatBar(sc) {
    var parts = [];
    cylSeg([-16.0, 0, 0], [16.0, 0, 0], 1.15, 12, parts);
    cylSeg([16.0, 0, 0], [27.0, -4.5, 0], 1.15, 12, parts);
    cylSeg([-16.0, 0, 0], [-27.0, -4.5, 0], 1.15, 12, parts);
    box([0, 2.0, 0], [1.6, 2.0, 1.6], parts);
    return merge(parts);
  }

  function buildCablerowStation(sc) {
    var parts = [];
    var seatTop = 34.0 - SEAT_M.pelvis_drop * sc; /* ~26.16 */
    /* Long row bench + supports + angled footplate + front cable tower */
    box([0, seatTop - 2.4, -2.0], [11.0, 2.4, 24.0], parts);
    box([0, (seatTop - 4.8) / 2, -20.0], [2.4, (seatTop - 4.8) / 2, 2.4], parts);
    box([0, (seatTop - 4.8) / 2, 16.0], [2.4, (seatTop - 4.8) / 2, 2.4], parts);
    box([0, 1.5, 28.0], [14.0, 1.5, 54.0], parts);
    rotBoxX([0, 22.0, 49.0], [16.0, 1.8, 11.0], -62.0, parts); /* angled footplate */
    box([0, 72.0, 78.0], [9.0, 72.0, 8.0], parts);
    cylSeg([-2.0, 47.0, 72.0], [2.0, 47.0, 72.0], 4.2, 14, parts); /* low pulley wheel */
    return merge(parts);
  }

  function buildVHandle(sc) {
    var parts = [];
    cylSeg([-5.5, -5.0, 0], [-5.5, 5.0, 0], 1.2, 10, parts);
    cylSeg([5.5, -5.0, 0], [5.5, 5.0, 0], 1.2, 10, parts);
    cylSeg([-5.5, 4.0, 0], [0, 0, 4.0], 1.0, 10, parts);
    cylSeg([5.5, 4.0, 0], [0, 0, 4.0], 1.0, 10, parts);
    cylSeg([-5.5, -4.0, 0], [0, 0, 4.0], 1.0, 10, parts);
    cylSeg([5.5, -4.0, 0], [0, 0, 4.0], 1.0, 10, parts);
    return merge(parts);
  }

  function buildCableColumn(sc) {
    var parts = [];
    /* Standing cable stack at z = +54, top boom to high pulley at [0, 148, 34] */
    box([0, 1.5, 50.0], [15.0, 1.5, 18.0], parts);
    box([0, 76.0, 56.0], [9.0, 76.0, 8.0], parts);
    box([0, 150.0, 45.0], [3.2, 3.0, 13.0], parts);
    cylSeg([-2.0, 148.0, 34.0], [2.0, 148.0, 34.0], 4.4, 14, parts);
    return merge(parts);
  }

  function buildRope(sc) {
    var parts = [];
    cylSeg([0, 6.0, 0], [-10.0, -4.0, 0], 1.35, 10, parts);
    cylSeg([0, 6.0, 0], [10.0, -4.0, 0], 1.35, 10, parts);
    cylSeg([-11.5, -5.5, 0], [-9.0, -3.0, 0], 2.4, 10, parts);
    cylSeg([11.5, -5.5, 0], [9.0, -3.0, 0], 2.4, 10, parts);
    return merge(parts);
  }

  function buildDipStation(sc) {
    var parts = [];
    var railY = 92.0, railX = 16.5;
    [-railX, railX].forEach(function (rx) {
      cylSeg([rx, railY, -24.0], [rx, railY, 20.0], 1.6, 12, parts);
      box([rx, railY / 2, -20.0], [2.2, railY / 2, 2.2], parts);
      box([rx, railY / 2, 16.0], [2.2, railY / 2, 2.2], parts);
      box([rx, 1.4, -2.0], [2.8, 1.4, 24.0], parts);
    });
    box([0, 1.6, -20.0], [railX + 2.0, 1.6, 2.4], parts);
    return merge(parts);
  }

  function buildFloorMat(sc) {
    var parts = [];
    box([0, 0.6, -12.0], [28.0, 0.6, 62.0], parts);
    return merge(parts);
  }

  function buildSplitBench(sc) {
    var parts = [];
    /* Bench pad behind lifter at z = -39, top y = 28.0 */
    box([0, 25.8, -39.0], [20.0, 2.2, 11.0], parts);
    [-16.0, 16.0].forEach(function (bx) {
      box([bx, 11.8, -39.0], [2.0, 11.8, 2.0], parts);
      box([bx, 1.2, -39.0], [2.2, 1.2, 12.0], parts);
    });
    return merge(parts);
  }

  function defineLazyProp(obj, key, fn) {
    Object.defineProperty(obj, key, {
      enumerable: true,
      configurable: true,
      get: function () {
        var val = fn();
        Object.defineProperty(obj, key, { value: val, enumerable: true, writable: true, configurable: true });
        return val;
      }
    });
  }

  /* Pre-built discrete cable cylinders (lengths 10..120 in steps of 2.5), constructed
     lazily on first access so lifts without cables pay zero build time. */
  function buildCableBank() {
    var bank = [];
    for (var L = 10; L <= 120; L += 2.5) {
      (function (len) {
        var entry = { len: len };
        defineLazyProp(entry, 'geo', function () {
          var parts = [];
          cylSeg([0, 0, 0], [len, 0, 0], 0.45, 8, parts);
          return merge(parts);
        });
        bank.push(entry);
      })(L);
    }
    return bank;
  }

  function pickCable(bank, dist) {
    var best = bank[0], bestDiff = Math.abs(bank[0].len - dist);
    for (var i = 1; i < bank.length; i++) {
      var d = Math.abs(bank[i].len - dist);
      if (d < bestDiff) { bestDiff = d; best = bank[i]; }
    }
    return best.geo;
  }

  /* ------------------------------------------------------------------ basis / placement */
  function orthoBasis(axis) {
    var a = S3D.norm(axis);
    var ref = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    var b = S3D.norm(S3D.cross(a, ref));
    var c = S3D.norm(S3D.cross(a, b));
    return [a, b, c];
  }

  function basisMatrix(x, y, z, t) {
    return [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, t[0], t[1], t[2], 1];
  }

  function barTransform(a, b) {
    var mid = S3D.mul(S3D.add(a, b), 0.5);
    var axis = S3D.sub(b, a);
    if (S3D.len(axis) < 1e-6) return null;
    var B = orthoBasis(axis);
    return basisMatrix(B[0], B[1], B[2], mid);
  }

  function cableProp(G, startPt, pulleyPt) {
    var dVec = S3D.sub(pulleyPt, startPt);
    var d = S3D.len(dVec);
    if (d < 1e-4) return null;
    var B = orthoBasis(dVec);
    return {
      geo: pickCable(G.cableBank, d),
      matrix: basisMatrix(B[0], B[1], B[2], startPt)
    };
  }

  function dbTransform(wr, hand, fallbackAxis) {
    /* Orient dumbbell handle perpendicular to forearm in the palm plane */
    var fAxis = (hand && S3D.vdist(wr, hand) > 1e-4) ? S3D.norm(S3D.sub(hand, wr)) : [0, -1, 0];
    var up = fallbackAxis || [1, 0, 0];
    var grip = S3D.cross(fAxis, up);
    if (S3D.len(grip) < 0.15) grip = S3D.cross(fAxis, [0, 0, 1]);
    var B = orthoBasis(grip);
    return basisMatrix(B[0], B[1], B[2], wr);
  }

  return {
    BAR_M: BAR_M,
    SEAT_M: SEAT_M,
    RIG_FOR_CLIP: RIG_FOR_CLIP,
    unitsPerMetre: unitsPerMetre,

    build: function (ch) {
      var sc = unitsPerMetre(ch);
      var baseObj = BASE ? BASE.build(ch) : { scale: sc, _seatY: {} };
      var rig = {
        scale: sc,
        _base: baseObj,
        _seatY: baseObj._seatY || {},
        seat: baseObj.seat,
        back: baseObj.back
      };
      defineLazyProp(rig, 'bar', function () { return baseObj.bar || buildBarHeavy(sc); });
      defineLazyProp(rig, 'barHeavy', function () { return buildBarHeavy(sc); });
      defineLazyProp(rig, 'curlBar', function () { return buildCurlBar(sc); });
      defineLazyProp(rig, 'db', function () { return buildDumbbell(sc); });
      defineLazyProp(rig, 'flatBenchRack', function () { return buildFlatBenchRack(sc); });
      defineLazyProp(rig, 'flatBenchOnly', function () { return buildFlatBenchOnly(sc); });
      defineLazyProp(rig, 'inclineBench', function () { return buildInclineBench(sc); });
      defineLazyProp(rig, 'uprightBench', function () { return buildUprightBench(sc); });
      defineLazyProp(rig, 'thrustBench', function () { return buildThrustBench(sc); });
      defineLazyProp(rig, 'pullupRig', function () { return buildPullupRig(sc); });
      defineLazyProp(rig, 'pulldownStation', function () { return buildPulldownStation(sc); });
      defineLazyProp(rig, 'latBar', function () { return buildLatBar(sc); });
      defineLazyProp(rig, 'cablerowStation', function () { return buildCablerowStation(sc); });
      defineLazyProp(rig, 'vHandle', function () { return buildVHandle(sc); });
      defineLazyProp(rig, 'cableColumn', function () { return buildCableColumn(sc); });
      defineLazyProp(rig, 'cableDualTower', function () { return buildCableDualTower(sc); });
      defineLazyProp(rig, 'rope', function () { return buildRope(sc); });
      defineLazyProp(rig, 'dipStation', function () { return buildDipStation(sc); });
      defineLazyProp(rig, 'floorMat', function () { return buildFloorMat(sc); });
      defineLazyProp(rig, 'splitBench', function () { return buildSplitBench(sc); });
      defineLazyProp(rig, 'legpressMachine', function () { return buildLegpressMachine(sc); });
      defineLazyProp(rig, 'legpressSled', function () { return buildLegpressSled(sc); });
      defineLazyProp(rig, 'legcurlBench', function () { return buildLegcurlBench(sc); });
      defineLazyProp(rig, 'legcurlRoller', function () { return buildLegcurlRoller(sc); });
      defineLazyProp(rig, 'calfBlock', function () { return buildCalfBlock(sc); });
      defineLazyProp(rig, 'cableBank', function () { return buildCableBank(); });
      return rig;
    },

    seatYFor: function (G, ch, clipName, sample) {
      if (BASE && BASE.seatYFor && BASE.RIG_FOR_CLIP && BASE.RIG_FOR_CLIP[clipName]) {
        return BASE.seatYFor(G._base || G, ch, clipName, sample);
      }
      if (G._seatY[clipName] !== undefined) return G._seatY[clipName];
      var lo = Infinity, dur = (S3D.CLIPS[clipName] || {}).duration || 0;
      for (var i = 0; i <= 24; i++) {
        var ev = sample(ch, clipName, dur * i / 24);
        var y = ev.fk.p.hips[1];
        if (y < lo) lo = y;
      }
      G._seatY[clipName] = lo - SEAT_M.pelvis_drop * G.scale;
      return G._seatY[clipName];
    },

    frame: function (G, ch, S3Dref, ev, clipName, sample) {
      if (BASE && BASE.RIG_FOR_CLIP && BASE.RIG_FOR_CLIP[clipName] && G._base) {
        return BASE.frame(G._base, ch, S3Dref, ev, clipName, sample);
      }
      var rig = RIG_FOR_CLIP[clipName];
      if (!rig) return [];
      var S = S3Dref || S3D;
      var p = ev.fk.p;
      var out = [];

      if (rig.flatBenchRack) out.push({ geo: G.flatBenchRack, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.flatBenchOnly) out.push({ geo: G.flatBenchOnly, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.inclineBench) out.push({ geo: G.inclineBench, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.uprightBench) out.push({ geo: G.uprightBench, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.thrustBench) out.push({ geo: G.thrustBench, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.pullupRig) out.push({ geo: G.pullupRig, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.pulldownStation) out.push({ geo: G.pulldownStation, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.cablerowStation) out.push({ geo: G.cablerowStation, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.cableColumn) out.push({ geo: G.cableColumn, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.cableDualTower) out.push({ geo: G.cableDualTower, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.dipStation) out.push({ geo: G.dipStation, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.floorMat) out.push({ geo: G.floorMat, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.splitBench) out.push({ geo: G.splitBench, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.legpressMachine) out.push({ geo: G.legpressMachine, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.legcurlBench) out.push({ geo: G.legcurlBench, matrix: ID_M4.slice(), color: COL_FRAME });
      if (rig.calfBlock) out.push({ geo: G.calfBlock, matrix: ID_M4.slice(), color: COL_FRAME });

      var wrMid = S.mul(S.add(p.wrL, p.wrR), 0.5);
      var ankMid = S.mul(S.add(p.ankleL, p.ankleR), 0.5);

      if (rig.bar || rig.barHeavy || rig.curlBar) {
        var bm = barTransform(p.wrL, p.wrR);
        if (bm) {
          var bg = rig.barHeavy ? G.barHeavy : (rig.curlBar ? G.curlBar : G.bar);
          out.push({ geo: bg, matrix: bm, color: COL_STEEL });
        }
      }
      if (rig.db) {
        if (clipName === 'incline-db' || clipName === 'db-bench' || clipName === 'db-ohp' || clipName === 'arnold-press') {
          var lAxis = S.norm(S.sub(p.wrL, p.elbL));
          var rAxis = S.norm(S.sub(p.wrR, p.elbR));
          var bL = orthoBasis(S.cross(lAxis, [0, 0.35, -0.94]));
          var bR = orthoBasis(S.cross(rAxis, [0, -0.35, 0.94]));
          out.push({ geo: G.db, matrix: basisMatrix(bL[0], bL[1], bL[2], p.wrL), color: COL_STEEL });
          out.push({ geo: G.db, matrix: basisMatrix(bR[0], bR[1], bR[2], p.wrR), color: COL_STEEL });
        } else {
          out.push({ geo: G.db, matrix: dbTransform(p.wrL, p.handL, [0, 1, 0]), color: COL_STEEL });
          out.push({ geo: G.db, matrix: dbTransform(p.wrR, p.handR, [0, 1, 0]), color: COL_STEEL });
        }
      }
      if (rig.dbRight) {
        out.push({ geo: G.db, matrix: dbTransform(p.wrR, p.handR, [0, 1, 0]), color: COL_STEEL });
      }
      if (rig.dbMid) {
        out.push({ geo: G.db, matrix: basisMatrix([1, 0, 0], [0, 1, 0], [0, 0, 1], wrMid), color: COL_STEEL });
      }
      if (rig.latBar) {
        var lm = barTransform(p.wrL, p.wrR);
        if (lm) out.push({ geo: G.latBar, matrix: lm, color: COL_STEEL });
      }
      if (rig.vHandle) {
        out.push({ geo: G.vHandle, matrix: basisMatrix([1, 0, 0], [0, 1, 0], [0, 0, 1], wrMid), color: COL_STEEL });
      }
      if (rig.rope) {
        out.push({ geo: G.rope, matrix: basisMatrix([1, 0, 0], [0, 1, 0], [0, 0, 1], wrMid), color: COL_STEEL });
      }
      if (rig.legpressSled) {
        out.push({ geo: G.legpressSled, matrix: basisMatrix([1, 0, 0], [0, 1, 0], [0, 0, 1], ankMid), color: COL_STEEL });
      }
      if (rig.legcurlRoller) {
        out.push({ geo: G.legcurlRoller, matrix: basisMatrix([1, 0, 0], [0, 1, 0], [0, 0, 1], [0, ankMid[1], ankMid[2]]), color: COL_STEEL });
      }
      if (rig.cablePulldown) {
        var cp1 = cableProp(G, [wrMid[0], wrMid[1] + 2.0, wrMid[2]], [0, 148.0, 4.0]);
        if (cp1) { cp1.color = COL_STEEL; out.push(cp1); }
      }
      if (rig.cableRow) {
        var cp2 = cableProp(G, [wrMid[0], wrMid[1], wrMid[2] + 4.0], [0, 47.0, 72.0]);
        if (cp2) { cp2.color = COL_STEEL; out.push(cp2); }
      }
      if (rig.cablePushdown) {
        var cp3 = cableProp(G, [wrMid[0], wrMid[1] + 6.0, wrMid[2]], [0, 148.0, 34.0]);
        if (cp3) { cp3.color = COL_STEEL; out.push(cp3); }
      }
      if (rig.cableFacepull) {
        var cp4 = cableProp(G, wrMid, [0, 134.0, 52.0]);
        if (cp4) { cp4.color = COL_STEEL; out.push(cp4); }
      }
      if (rig.cableFlyL) {
        var cfL = cableProp(G, p.wrL, [62.0, 112.0, -4.0]);
        if (cfL) { cfL.color = COL_STEEL; out.push(cfL); }
      }
      if (rig.cableFlyR) {
        var cfR = cableProp(G, p.wrR, [-62.0, 112.0, -4.0]);
        if (cfR) { cfR.color = COL_STEEL; out.push(cfR); }
      }

      return out;
    }
  };
});
