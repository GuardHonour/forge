/* _s3d_sculpt.js — Instant procedural sculpted athletic mannequin + 13-zone VLM muscle map.
   Drop-in replacement for S3D.buildCharacter() / S3D.packGeometry() in _s3d_core.js.
   Compatible with S3D's exact 21-joint buildSkeleton(), fk(), sample(), and skinMatrices().
   Runs unchanged in Node (module.exports) and browser (window.S3D_SCULPT).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.S3D_SCULPT = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  /* Exact 13 canonical VLM muscle keys from FORGE index.html */
  var MUSCLE_KEYS = [
    'chest', 'frontdelts', 'sidedelts', 'reardelts',
    'biceps', 'triceps', 'lats', 'midback',
    'quads', 'hams', 'glutes', 'calves', 'abs'
  ];
  var MUSCLE_INDEX = {};
  for (var mi = 0; mi < MUSCLE_KEYS.length; mi++) MUSCLE_INDEX[MUSCLE_KEYS[mi]] = mi;
  var NEUTRAL_ZONE = 15; /* slot >= 13 has zero mask weight in shader uniform arrays */

  var M_CHEST = 0, M_FRONTDELTS = 1, M_SIDEDELTS = 2, M_REARDELTS = 3;
  var M_BICEPS = 4, M_TRICEPS = 5, M_LATS = 6, M_MIDBACK = 7;
  var M_QUADS = 8, M_HAMS = 9, M_GLUTES = 10, M_CALVES = 11, M_ABS = 12;

  function resolveCore(opt) {
    if (opt && opt.s3d) return opt.s3d;
    var g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    if (g && g.S3D) return g.S3D;
    if (typeof require === 'function' && typeof module !== 'undefined' && module.exports) {
      try { return require('./_s3d_core.js'); } catch (e) { /* try next */ }
    }
    throw new Error('S3D_SCULPT: _s3d_core.js is not loaded');
  }

  /* ------------------------------------------------------------------ fast scalar math */
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function smoothstep(a, b, x) {
    var t = (x - a) / (b - a || 1e-9);
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return t * t * (3 - 2 * t);
  }
  /* Compact C2 quartic bell matching Gaussian exp(-(x-c)^2/w^2) closely without Math.exp */
  function gauss(x, c, w) {
    var d = (x - c) / (w * 1.65);
    var u = 1 - d * d;
    return u > 0 ? u * u * u : 0;
  }
  function gauss2(x, c, w) {
    var ax = x < 0 ? -x : x;
    var d = (ax - c) / (w * 1.65);
    var u = 1 - d * d;
    return u > 0 ? u * u * u : 0;
  }

  var TRIG_CACHE = {};
  function getTrig(segs) {
    var c = TRIG_CACHE[segs];
    if (c) return c;
    var sn = new Float64Array(segs), cs = new Float64Array(segs);
    var s2c2 = new Float64Array(segs);
    var footSn = new Float64Array(segs), footAbsC = new Float64Array(segs);
    for (var i = 0; i < segs; i++) {
      var th = 2 * Math.PI * i / segs;
      var s = Math.sin(th), co = Math.cos(th);
      sn[i] = s; cs[i] = co;
      s2c2[i] = s * s * co * co;
      footSn[i] = s < 0 ? -Math.pow(-s, 0.55) : Math.pow(s, 0.85);
      footAbsC[i] = 1 - (co < 0 ? -co : co);
    }
    return (TRIG_CACHE[segs] = { sn: sn, cs: cs, s2c2: s2c2, footSn: footSn, footAbsC: footAbsC });
  }

  function sampleTableInto(tbl, t, out) {
    var last = tbl[tbl.length - 1], k;
    if (t <= tbl[0][0]) {
      for (k = 1; k < tbl[0].length; k++) out[k] = tbl[0][k];
      return;
    }
    if (t >= last[0]) {
      for (k = 1; k < last.length; k++) out[k] = last[k];
      return;
    }
    for (var i = 0; i < tbl.length - 1; i++) {
      var a = tbl[i], b = tbl[i + 1];
      if (t >= a[0] && t <= b[0]) {
        var f = (t - a[0]) / (b[0] - a[0] || 1e-9);
        var s = f * f * (3 - 2 * f);
        for (k = 1; k < a.length; k++) out[k] = a[k] + (b[k] - a[k]) * s;
        return;
      }
    }
  }

  /* ------------------------------------------------------------------ Taubin smoothing & normals */
  var SMOOTH_SCR = {
    deg: new Int32Array(2500),
    head: new Int32Array(2501),
    nb: new Int32Array(36000),
    cur: new Int32Array(2500),
    nx: new Float64Array(2500),
    ny: new Float64Array(2500),
    nz: new Float64Array(2500)
  };

  function taubinSmoothFlat(vx, vy, vz, vStart, vEnd, idx, iStart, iEnd, passes, lambda, mu, pinMask) {
    var count = vEnd - vStart;
    if (!count || !passes) return;
    var deg = SMOOTH_SCR.deg, head = SMOOTH_SCR.head, nb = SMOOTH_SCR.nb, cur = SMOOTH_SCR.cur;
    var nx = SMOOTH_SCR.nx, ny = SMOOTH_SCR.ny, nz = SMOOTH_SCR.nz;
    deg.fill(0, 0, count);
    cur.fill(0, 0, count);

    var t, i;
    for (t = iStart; t < iEnd; t += 3) {
      var a = idx[t] - vStart, b = idx[t + 1] - vStart, c = idx[t + 2] - vStart;
      deg[a] += 2; deg[b] += 2; deg[c] += 2;
    }
    head[0] = 0;
    for (i = 0; i < count; i++) head[i + 1] = head[i] + deg[i];
    for (t = iStart; t < iEnd; t += 3) {
      a = idx[t] - vStart; b = idx[t + 1] - vStart; c = idx[t + 2] - vStart;
      nb[head[a] + cur[a]++] = b; nb[head[a] + cur[a]++] = c;
      nb[head[b] + cur[b]++] = a; nb[head[b] + cur[b]++] = c;
      nb[head[c] + cur[c]++] = a; nb[head[c] + cur[c]++] = b;
    }

    function step(factor) {
      for (var v = 0; v < count; v++) {
        var gv = vStart + v;
        if (pinMask && pinMask[v]) {
          nx[v] = vx[gv]; ny[v] = vy[gv]; nz[v] = vz[gv];
          continue;
        }
        var s0 = head[v], s1 = head[v + 1], cnt = s1 - s0;
        if (!cnt) { nx[v] = vx[gv]; ny[v] = vy[gv]; nz[v] = vz[gv]; continue; }
        var ax = 0, ay = 0, az = 0;
        for (var e = s0; e < s1; e++) {
          var gu = vStart + nb[e];
          ax += vx[gu]; ay += vy[gu]; az += vz[gu];
        }
        var inv = 1 / cnt;
        nx[v] = vx[gv] + factor * (ax * inv - vx[gv]);
        ny[v] = vy[gv] + factor * (ay * inv - vy[gv]);
        nz[v] = vz[gv] + factor * (az * inv - vz[gv]);
      }
      for (v = 0; v < count; v++) {
        var gv2 = vStart + v;
        vx[gv2] = nx[v]; vy[gv2] = ny[v]; vz[gv2] = nz[v];
      }
    }
    for (var p = 0; p < passes; p++) { step(lambda); step(mu); }
  }

  function taubinSmooth(pos, idx, passes, lambda, mu, pinMask) {
    var n = pos.length;
    var vx = new Float64Array(n), vy = new Float64Array(n), vz = new Float64Array(n);
    for (var i = 0; i < n; i++) { vx[i] = pos[i][0]; vy[i] = pos[i][1]; vz[i] = pos[i][2]; }
    taubinSmoothFlat(vx, vy, vz, 0, n, idx, 0, idx.length, passes, lambda, mu, pinMask);
    for (i = 0; i < n; i++) { pos[i][0] = vx[i]; pos[i][1] = vy[i]; pos[i][2] = vz[i]; }
  }

  function computeNormals(pos, idx) {
    var n = pos.length;
    var nx = new Float64Array(n), ny = new Float64Array(n), nz = new Float64Array(n);
    for (var t = 0; t < idx.length; t += 3) {
      var ia = idx[t], ib = idx[t + 1], ic = idx[t + 2];
      var a = pos[ia], b = pos[ib], c = pos[ic];
      var abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      var acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
      var fx = aby * acz - abz * acy;
      var fy = abz * acx - abx * acz;
      var fz = abx * acy - aby * acx;
      nx[ia] += fx; ny[ia] += fy; nz[ia] += fz;
      nx[ib] += fx; ny[ib] += fy; nz[ib] += fz;
      nx[ic] += fx; ny[ic] += fy; nz[ic] += fz;
    }
    var out = new Array(n);
    for (var i = 0; i < n; i++) {
      var l = Math.sqrt(nx[i] * nx[i] + ny[i] * ny[i] + nz[i] * nz[i]);
      out[i] = l > 1e-9 ? [nx[i] / l, ny[i] / l, nz[i] / l] : [0, 1, 0];
    }
    return out;
  }

  /* ------------------------------------------------------------------ flat arena builder */
  var MAX_V = 5200;
  var MAX_I = 30000;

  var ARENA = {
    vx: new Float64Array(MAX_V),
    vy: new Float64Array(MAX_V),
    vz: new Float64Array(MAX_V),
    idx: new Uint32Array(MAX_I),
    bi: new Float32Array(MAX_V * 4),
    bw: new Float32Array(MAX_V * 4),
    mZone: new Float32Array(MAX_V * 4),
    mWgt: new Float32Array(MAX_V * 4),
    part: new Array(MAX_V),
    allowed: new Array(MAX_V),
    pin: new Uint8Array(2500),
    row: new Float64Array(6),
    rPosX: new Float64Array(64), rPosY: new Float64Array(64), rPosZ: new Float64Array(64),
    rLatX: new Float64Array(64), rLatY: new Float64Array(64), rLatZ: new Float64Array(64),
    rAntX: new Float64Array(64), rAntY: new Float64Array(64), rAntZ: new Float64Array(64),
    rLatDir: new Int8Array(64),
    nx: new Float64Array(MAX_V),
    ny: new Float64Array(MAX_V),
    nz: new Float64Array(MAX_V),
    vPtr: 0,
    iPtr: 0
  };

  function stitchTopo(idx, iPtr, vStart, ringCount, segs, hasBot, hasTop) {
    var r0 = hasBot ? vStart + 1 : vStart;
    var i;
    if (hasBot) {
      var bIdx = vStart;
      for (i = 0; i < segs; i++) {
        var i2 = i + 1 < segs ? i + 1 : 0;
        idx[iPtr++] = bIdx; idx[iPtr++] = r0 + i2; idx[iPtr++] = r0 + i;
      }
    }
    for (var r = 0; r < ringCount - 1; r++) {
      var ra = r0 + r * segs, rb = ra + segs;
      for (i = 0; i < segs; i++) {
        var j2 = i + 1 < segs ? i + 1 : 0;
        idx[iPtr++] = ra + i;  idx[iPtr++] = ra + j2; idx[iPtr++] = rb + i;
        idx[iPtr++] = ra + j2; idx[iPtr++] = rb + j2; idx[iPtr++] = rb + i;
      }
    }
    if (hasTop) {
      var rLast = r0 + (ringCount - 1) * segs;
      var tIdx = rLast + segs;
      for (i = 0; i < segs; i++) {
        var i3 = i + 1 < segs ? i + 1 : 0;
        idx[iPtr++] = tIdx; idx[iPtr++] = rLast + i; idx[iPtr++] = rLast + i3;
      }
    }
    return iPtr;
  }

  function writeSkin3(bi, bw, v, i0, w0, i1, w1, i2, w2) {
    var inv = 1 / (w0 + w1 + w2 || 1);
    var o = v * 4;
    bi[o] = i0; bi[o + 1] = i1; bi[o + 2] = i2; bi[o + 3] = 0;
    bw[o] = w0 * inv; bw[o + 1] = w1 * inv; bw[o + 2] = w2 * inv; bw[o + 3] = 0;
  }
  function writeSkin2(bi, bw, v, i0, w0, i1, w1) {
    var inv = 1 / (w0 + w1 || 1);
    var o = v * 4;
    bi[o] = i0; bi[o + 1] = i1; bi[o + 2] = 0; bi[o + 3] = 0;
    bw[o] = w0 * inv; bw[o + 1] = w1 * inv; bw[o + 2] = 0; bw[o + 3] = 0;
  }

  function writeMuscles(mZone, mWgt, v, z0, w0, z1, w1, z2, w2, z3, w3) {
    var o = v * 4;
    if (w0 <= 0.015) { z0 = NEUTRAL_ZONE; w0 = 0; }
    if (w1 <= 0.015) { z1 = NEUTRAL_ZONE; w1 = 0; }
    if (w2 <= 0.015) { z2 = NEUTRAL_ZONE; w2 = 0; }
    if (w3 <= 0.015) { z3 = NEUTRAL_ZONE; w3 = 0; }
    var sum = w0 + w1 + w2 + w3;
    if (sum > 1.0) {
      var inv = 1.0 / sum;
      w0 *= inv; w1 *= inv; w2 *= inv; w3 *= inv;
    }
    mZone[o] = z0; mZone[o + 1] = z1; mZone[o + 2] = z2; mZone[o + 3] = z3;
    mWgt[o]  = w0; mWgt[o + 1]  = w1; mWgt[o + 2]  = w2; mWgt[o + 3]  = w3;
  }

  var ALLOW = {
    torsoLo:  ['hips', 'spine'],
    torsoMid: ['spine', 'chest', 'hips'],
    torsoUp:  ['chest', 'spine', 'neck'],
    neckC:    ['neck', 'head'],
    head:     ['head', 'neck'],
    armL:     ['shL', 'elbL', 'chest'],
    armR:     ['shR', 'elbR', 'chest'],
    foreL:    ['elbL', 'wrL'],
    foreLElb: ['shL', 'elbL', 'wrL'],
    foreR:    ['elbR', 'wrR'],
    foreRElb: ['shR', 'elbR', 'wrR'],
    handL:    ['wrL'],
    handLW:   ['elbL', 'wrL'],
    handR:    ['wrR'],
    handRW:   ['elbR', 'wrR'],
    thighL:   ['hipL', 'kneeL', 'hips'],
    thighR:   ['hipR', 'kneeR', 'hips'],
    shinL:    ['kneeL', 'ankleL'],
    shinLK:   ['hipL', 'kneeL', 'ankleL'],
    shinR:    ['kneeR', 'ankleR'],
    shinRK:   ['hipR', 'kneeR', 'ankleR'],
    footL:    ['ankleL'],
    footR:    ['ankleR']
  };

  /* ------------------------------------------------------------------ 1. TORSO + PELVIS + NECK */
  var TORSO_ST = [
    [65.5,  5.4,  4.9,  0.1, 2.02],
    [67.2,  8.8,  6.9, -0.5, 2.06],
    [69.4, 10.6,  7.7, -0.8, 2.10],
    [71.8, 11.4,  8.2, -0.7, 2.12],
    [74.2, 11.3,  8.1, -0.3, 2.15],
    [76.8, 10.8,  7.8, -0.1, 2.16],
    [79.6, 10.4,  7.7,  0.1, 2.18],
    [82.4, 10.7,  7.9,  0.2, 2.20],
    [85.2, 11.2,  8.2,  0.25, 2.24],
    [88.4, 12.0,  8.6,  0.28, 2.30],
    [91.8, 12.9,  9.0,  0.32, 2.36],
    [95.4, 13.8,  9.2,  0.32, 2.40],
    [98.8, 14.2,  8.9,  0.22, 2.38],
    [101.8, 13.7, 8.2,  0.08, 2.30],
    [104.2, 12.1, 7.2, -0.05, 2.20],
    [106.2,  8.2, 5.8, -0.05, 2.08],
    [108.2,  5.05, 4.90, 0.10, 2.02],
    [110.5,  4.45, 4.45, 0.25, 2.00],
    [113.0,  4.25, 4.30, 0.40, 2.00],
    [115.4,  4.10, 4.20, 0.50, 2.00],
    [117.5,  3.50, 3.60, 0.45, 2.00]
  ];
  var TORSO_YS = [
    65.5, 66.8, 68.4, 70.0, 71.8, 73.5, 75.3, 77.2, 79.4, 81.4,
    83.4, 85.4, 87.6, 89.8, 92.0, 94.0, 96.0, 98.0, 100.0, 102.0,
    103.8, 105.4, 107.0, 108.6, 110.4, 112.4, 114.4, 116.2, 117.5
  ];

  function appendTorso(A, sk) {
    var SEGS = 36, trig = getTrig(SEGS);
    var vStart = A.vPtr, iStart = A.iPtr, row = A.row;

    A.vx[A.vPtr] = 0; A.vy[A.vPtr] = 65.0; A.vz[A.vPtr] = -0.1; A.vPtr++;

    for (var r = 0; r < TORSO_YS.length; r++) {
      var y = TORSO_YS[r];
      sampleTableInto(TORSO_ST, y, row);
      var rx = row[1], rz = row[2], zOff = row[3], pScale = 0.68 * (row[4] - 2.0);
      var pecY = smoothstep(91.2, 94.0, y) * (1 - smoothstep(101.5, 104.5, y));
      var pecCreaseY = gauss(y, 92.2, 0.95);
      var absBand = smoothstep(72.8, 75.8, y) * (1 - smoothstep(90.6, 93.4, y));
      var tendSum = gauss(y, 79.8, 0.80) + gauss(y, 84.3, 0.80) + gauss(y, 88.6, 0.80);
      var gluteBand = smoothstep(66.2, 68.8, y) * (1 - smoothstep(74.8, 77.8, y));
      var spineBand = smoothstep(74.5, 78.0, y) * (1 - smoothstep(104.5, 107.5, y));
      var erectorY = smoothstep(75.5, 78.5, y) * (1 - smoothstep(91.0, 95.0, y));
      var latBand = smoothstep(82.5, 88.0, y) * (1 - smoothstep(100.5, 104.0, y));
      var midBackY = smoothstep(91.5, 94.5, y) * (1 - smoothstep(102.5, 105.5, y));
      var trapY = smoothstep(100.5, 104.0, y) * (1 - smoothstep(107.8, 110.5, y));
      var clavY = gauss(y, 104.2, 0.85);
      var notchY = gauss(y, 105.6, 1.0);

      for (var i = 0; i < SEGS; i++) {
        var s = trig.sn[i], c = trig.cs[i];
        var sf = 1 + pScale * trig.s2c2[i];
        var bx = rx * sf * s;
        var bz = zOff + rz * sf * c;
        var abx = bx < 0 ? -bx : bx;
        var sgnX = bx > 0 ? 1 : (bx < 0 ? -1 : 0);

        var dx = 0, dy = 0, dz = 0;
        var front = c > 0 ? c : 0;
        var back = c < 0 ? -c : 0;
        var latSide = s < 0 ? -s : s;

        if (front > 0) {
          if (pecY > 0.001 || pecCreaseY > 0.001) {
            var pecX = smoothstep(0.5, 2.2, abx) * (1 - smoothstep(9.8, 12.8, abx));
            var sternal = gauss(bx, 0, 1.15) * smoothstep(92.0, 94.0, y) * (1 - smoothstep(101.5, 104.0, y));
            var pCrease = pecCreaseY * smoothstep(1.0, 3.8, abx) * (1 - smoothstep(9.5, 12.5, abx));
            dz += front * (2.15 * pecY * pecX - 0.80 * sternal - 0.65 * pCrease);
          }
          if (absBand > 0.001) {
            dz += front * (absBand * gauss2(bx, 2.35, 1.55) * (0.92 - 0.56 * tendSum) - 0.45 * absBand * gauss(bx, 0, 0.95));
          }
          if (y >= 70 && y <= 92) {
            var obl = gauss(y - 72.5 - abx * 1.15, 0, 1.6) * smoothstep(2.5, 5.0, abx) * (1 - smoothstep(9.0, 11.2, abx));
            dz += front * 0.58 * obl;
            dx += sgnX * 0.48 * obl * latSide;
          }
          if (clavY > 0.001 || notchY > 0.001) {
            dz += front * (0.42 * clavY * smoothstep(1.8, 4.0, abx) * (1 - smoothstep(8.2, 10.8, abx))
              - 0.52 * notchY * gauss(bx, 0, 1.5));
          }
        }
        if (back > 0) {
          if (gluteBand > 0.001) dz -= back * (2.35 * gluteBand * gauss2(bx, 4.8, 3.1) - 1.05 * gluteBand * gauss(bx, 0, 1.05));
          if (spineBand > 0.001) dz += back * (0.92 * spineBand * gauss(bx, 0, 1.45) - 0.85 * erectorY * gauss2(bx, 2.9, 1.8));
          if (midBackY > 0.001) dz -= back * 1.10 * midBackY * gauss2(bx, 4.2, 2.8);
        }
        if (latBand > 0.001) {
          var latWing = latBand * smoothstep(5.5, 9.5, abx);
          dx += sgnX * 1.35 * latWing * (0.45 + 0.55 * back);
          dz -= (0.4 + 0.6 * back) * 0.95 * latWing;
        }
        if (trapY > 0.001) {
          var trapSlope = trapY * (1 - smoothstep(5.0, 9.5, abx));
          dy += 1.05 * trapSlope * (0.35 + 0.65 * back);
          dz -= back * 0.85 * trapSlope;
        }

        var v = A.vPtr++;
        A.vx[v] = bx + dx; A.vy[v] = y + dy; A.vz[v] = bz + dz;
      }
    }

    A.vx[A.vPtr] = 0; A.vy[A.vPtr] = 118.2; A.vz[A.vPtr] = 0.4; A.vPtr++;
    var vEnd = A.vPtr;
    A.iPtr = stitchTopo(A.idx, iStart, vStart, TORSO_YS.length, SEGS, true, true);

    var cnt = vEnd - vStart;
    A.pin.fill(0, 0, cnt);
    A.pin[0] = 1; A.pin[cnt - 1] = 1;
    taubinSmoothFlat(A.vx, A.vy, A.vz, vStart, vEnd, A.idx, iStart, A.iPtr, 2, 0.30, -0.28, A.pin);

    var jHips = sk.index.hips, jSpine = sk.index.spine, jChest = sk.index.chest;
    var jNeck = sk.index.neck, jHead = sk.index.head;

    for (var v = vStart; v < vEnd; v++) {
      var py = A.vy[v], px = A.vx[v], pz = A.vz[v];
      var abx = px < 0 ? -px : px;
      if (py < 80.5) {
        A.part[v] = 'torsoLo'; A.allowed[v] = ALLOW.torsoLo;
        var f1 = smoothstep(72.0, 82.5, py);
        writeSkin2(A.bi, A.bw, v, jHips, 1 - f1, jSpine, f1);
      } else if (py < 93.0) {
        A.part[v] = 'torsoMid'; A.allowed[v] = ALLOW.torsoMid;
        var fLo = 1 - smoothstep(79.5, 85.0, py);
        var fUp = smoothstep(84.5, 95.5, py);
        writeSkin3(A.bi, A.bw, v, jHips, fLo, jSpine, Math.max(0.05, 1 - fLo - fUp), jChest, fUp);
      } else if (py < 107.6) {
        A.part[v] = 'torsoUp'; A.allowed[v] = ALLOW.torsoUp;
        var fCh = 1 - smoothstep(103.0, 108.0, py);
        var fSp = (1 - smoothstep(92.0, 97.5, py)) * 0.35;
        writeSkin3(A.bi, A.bw, v, jChest, Math.max(0.05, fCh - fSp), jSpine, fSp, jNeck, 1 - fCh);
      } else {
        A.part[v] = 'neckC'; A.allowed[v] = ALLOW.neckC;
        var fHd = smoothstep(112.5, 117.8, py) * 0.35;
        writeSkin2(A.bi, A.bw, v, jNeck, 1 - fHd, jHead, fHd);
      }

      var zFront = smoothstep(-0.2, 3.2, pz);
      var zBack = smoothstep(0.6, -2.4, pz);

      /* Organic anatomical Pectoralis Major fan: curves up toward armpit & splits at sternum */
      var pecLo = 92.2 + 0.16 * abx + 0.8 * Math.exp(-abx * abx * 0.08);
      var pecHi = 102.0 + 0.18 * abx;
      var wChest = smoothstep(pecLo - 1.2, pecLo + 1.4, py) * (1 - smoothstep(pecHi - 1.2, pecHi + 1.6, py))
                 * zFront * smoothstep(0.45, 2.0, abx) * (1 - smoothstep(10.0, 13.0, abx));

      /* Tapered central Rectus Abdominis shield (narrower at lower pelvis, arched under ribs) */
      var absHalfW = 3.4 + 2.4 * smoothstep(73.0, 88.0, py);
      var absTop = 91.6 - 0.12 * abx;
      var wAbs = smoothstep(73.0, 75.5, py) * (1 - smoothstep(absTop - 1.2, absTop + 1.4, py))
               * smoothstep(1.2, 4.5, pz) * (1 - smoothstep(absHalfW - 1.2, absHalfW + 1.8, abx));

      /* Bilateral rounded gluteal mounds with clean central cleft */
      var gX = (abx - 4.8) / 4.8, gY = (py - 71.8) / 4.8;
      var gluteEll = 1 - (gX * gX + gY * gY);
      var wGlute = gluteEll > 0 ? smoothstep(0.0, 0.50, gluteEll) * zBack * smoothstep(0.4, 2.1, abx) : 0;

      /* V-shaped Latissimus Dorsi wings flaring from underarm down toward lower back */
      var latMinX = 2.8 + 3.2 * smoothstep(82.0, 99.0, py);
      var wLats = smoothstep(80.5, 85.0, py) * (1 - smoothstep(99.5, 102.8, py))
                * smoothstep(latMinX - 1.5, latMinX + 2.0, abx)
                * (0.35 * smoothstep(7.5, 11.5, abx) + 0.65 * zBack);

      /* Diamond Trapezius + Rhomboids upper back */
      var midHalfW = py > 101.0 ? 8.8 - 5.2 * smoothstep(101.0, 108.0, py) : 4.2 + 4.4 * smoothstep(89.5, 100.0, py);
      var wMid = smoothstep(89.5, 92.8, py) * (1 - smoothstep(106.5, 109.5, py))
               * zBack * (1 - smoothstep(midHalfW - 1.6, midHalfW + 1.8, abx));

      if (wGlute > 0.015) writeMuscles(A.mZone, A.mWgt, v, M_GLUTES, wGlute, M_ABS, wAbs, M_LATS, wLats, NEUTRAL_ZONE, 0);
      else writeMuscles(A.mZone, A.mWgt, v, M_CHEST, wChest, M_ABS, wAbs, M_LATS, wLats, M_MIDBACK, wMid);
    }
  }

  /* ------------------------------------------------------------------ 2. HEAD + JAW */
  var HEAD_ST = [
    [113.8, 3.6, 3.6,  0.4, 2.00],
    [115.2, 4.3, 5.2,  1.6, 2.08],
    [116.8, 5.1, 6.6,  1.8, 2.15],
    [118.8, 6.0, 7.3,  1.2, 2.18],
    [121.2, 6.7, 7.9,  0.6, 2.14],
    [123.6, 7.1, 8.3,  0.2, 2.10],
    [126.2, 7.2, 8.3, -0.3, 2.04],
    [128.8, 6.5, 7.6, -0.5, 2.00],
    [130.8, 4.7, 5.6, -0.5, 2.00],
    [132.0, 2.2, 2.7, -0.4, 2.00]
  ];
  var HEAD_YS = [113.8, 114.8, 116.0, 117.4, 119.0, 120.8, 122.6, 124.5, 126.5, 128.6, 130.5, 132.0];

  function appendHead(A, sk) {
    var SEGS = 26, trig = getTrig(SEGS);
    var vStart = A.vPtr, iStart = A.iPtr, row = A.row;

    A.vx[A.vPtr] = 0; A.vy[A.vPtr] = 113.5; A.vz[A.vPtr] = 0.4; A.vPtr++;
    for (var r = 0; r < HEAD_YS.length; r++) {
      var y = HEAD_YS[r];
      sampleTableInto(HEAD_ST, y, row);
      var rx = row[1], rz = row[2], zOff = row[3], pScale = 0.68 * (row[4] - 2.0);
      var chinY = gauss(y, 116.5, 1.5);
      var jawY = smoothstep(120.5, 115.5, y);
      var browY = gauss(y, 123.3, 1.0);
      var noseY = smoothstep(118.2, 120.0, y) * (1 - smoothstep(122.4, 123.8, y));
      var templeY = gauss(y, 124.0, 2.5);

      for (var i = 0; i < SEGS; i++) {
        var s = trig.sn[i], c = trig.cs[i];
        var sf = 1 + pScale * trig.s2c2[i];
        var x = rx * sf * s;
        var z = zOff + rz * sf * c;
        var abx = x < 0 ? -x : x;
        var sgnX = x > 0 ? 1 : (x < 0 ? -1 : 0);
        if (c > 0) {
          z += 0.95 * chinY * c * gauss(x, 0, 2.3);
          x -= sgnX * 1.15 * jawY * c * smoothstep(2.0, 5.8, abx);
          z += 0.42 * browY * c * (1 - smoothstep(3.5, 5.8, abx));
          z += 0.72 * noseY * c * gauss(x, 0, 1.05);
        }
        x -= sgnX * 0.35 * templeY * smoothstep(0.6, 0.95, s < 0 ? -s : s);
        var v = A.vPtr++;
        A.vx[v] = x; A.vy[v] = y; A.vz[v] = z;
      }
    }
    A.vx[A.vPtr] = 0; A.vy[A.vPtr] = 132.5; A.vz[A.vPtr] = -0.3; A.vPtr++;
    var vEnd = A.vPtr;
    A.iPtr = stitchTopo(A.idx, iStart, vStart, HEAD_YS.length, SEGS, true, true);

    var cnt = vEnd - vStart;
    A.pin.fill(0, 0, cnt);
    A.pin[0] = 1; A.pin[cnt - 1] = 1;
    taubinSmoothFlat(A.vx, A.vy, A.vz, vStart, vEnd, A.idx, iStart, A.iPtr, 2, 0.28, -0.26, A.pin);

    var jHead = sk.index.head, jNeck = sk.index.neck;
    for (var v = vStart; v < vEnd; v++) {
      A.part[v] = 'head'; A.allowed[v] = ALLOW.head;
      var nkW = (1 - smoothstep(113.6, 116.2, A.vy[v])) * 0.15;
      writeSkin2(A.bi, A.bw, v, jHead, 1 - nkW, jNeck, nkW);
      writeMuscles(A.mZone, A.mWgt, v, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0);
    }
  }

  /* ------------------------------------------------------------------ 3. ARMS (L / R) */
  function appendArm(A, sk, side) {
    var sgn = side === 'L' ? 1 : -1;
    var jSh = 'sh' + side, jElb = 'elb' + side, jWr = 'wr' + side;
    var iChest = sk.index.chest, iSh = sk.index[jSh], iElb = sk.index[jElb], iWr = sk.index[jWr];
    var P0 = sk.rest[jSh], P1 = sk.rest[jElb], P2 = sk.rest[jWr], P3 = sk.rest['hand' + side];

    var d1x = P1[0] - P0[0], d1y = P1[1] - P0[1], d1z = P1[2] - P0[2];
    var L1 = Math.sqrt(d1x * d1x + d1y * d1y + d1z * d1z);
    d1x /= L1; d1y /= L1; d1z /= L1;

    var d2x = P2[0] - P1[0], d2y = P2[1] - P1[1], d2z = P2[2] - P1[2];
    var L2 = Math.sqrt(d2x * d2x + d2y * d2y + d2z * d2z);
    d2x /= L2; d2y /= L2; d2z /= L2;

    var d3x = P3[0] - P2[0], d3y = P3[1] - P2[1], d3z = P3[2] - P2[2];
    var L3 = Math.sqrt(d3x * d3x + d3y * d3y + d3z * d3z) + 2.4;
    var totalL = L1 + L2 + L3;

    var l1x = -d1y, l1y = d1x;
    var l1n = Math.hypot(l1x, l1y) || 1; l1x /= l1n; l1y /= l1n;
    if (l1x * sgn < 0) { l1x = -l1x; l1y = -l1y; }

    var l2x = -d2y, l2y = d2x;
    var l2n = Math.hypot(l2x, l2y) || 1; l2x /= l2n; l2y /= l2n;
    if (l2x * sgn < 0) { l2x = -l2x; l2y = -l2y; }

    var ST = [
      [0.5,       2.6, 2.6, 0.0,  0.0],
      [3.5,       4.2, 4.0, 0.55, 0.0],
      [6.4,       5.2, 4.8, 1.25, 0.0],
      [8.8,       5.4, 5.0, 1.35, 0.0],
      [11.8,      4.4, 4.3, 0.45, 0.0],
      [15.0,      3.75, 4.45, 0.0, 0.15],
      [18.2,      3.65, 4.45, 0.0, 0.15],
      [21.6,      3.20, 3.40, 0.0, 0.0],
      [L1,        3.05, 3.15, 0.0, 0.0],
      [L1 + 3.4,  3.70, 3.40, 0.0, 0.15],
      [L1 + 6.8,  3.65, 3.25, 0.0, 0.10],
      [L1 + 12.2, 2.85, 2.35, 0.0, 0.0],
      [L1 + L2,   2.15, 1.75, 0.0, 0.0],
      [L1 + L2 + 2.5, 2.60, 1.72, 0.0, 0.15],
      [L1 + L2 + 5.2, 2.55, 1.62, 0.0, 0.05],
      [L1 + L2 + 7.6, 2.10, 1.30, 0.0, -0.10],
      [totalL - 0.5, 1.15, 0.85, 0.0, -0.15]
    ];
    var sArr = [
      0.5, 2.6, 5.0, 7.2, 9.2, 11.2, 13.0, 15.2, 17.6, 20.0, 22.2,
      L1, 26.0, 28.4, 31.0, 34.0, 37.4, 40.8, L1 + L2,
      L1 + L2 + 2.0, L1 + L2 + 4.0, L1 + L2 + 6.0, L1 + L2 + 7.8, totalL - 0.5
    ];
    var SEGS = 20, trig = getTrig(SEGS);
    var vStart = A.vPtr, iStart = A.iPtr, row = A.row;
    var rPosX = A.rPosX, rPosY = A.rPosY, rPosZ = A.rPosZ;
    var rLatX = A.rLatX, rLatY = A.rLatY, rLatZ = A.rLatZ;
    var rAntX = A.rAntX, rAntY = A.rAntY, rAntZ = A.rAntZ;

    A.vx[A.vPtr] = P0[0]; A.vy[A.vPtr] = P0[1]; A.vz[A.vPtr] = P0[2]; A.vPtr++;

    for (var r = 0; r < sArr.length; r++) {
      var s = sArr[r];
      var px, py, pz;
      if (s <= L1) { px = P0[0] + d1x * s; py = P0[1] + d1y * s; pz = P0[2] + d1z * s; }
      else { var ds = s - L1; px = P1[0] + d2x * ds; py = P1[1] + d2y * ds; pz = P1[2] + d2z * ds; }

      var fElb = smoothstep(L1 - 2.6, L1 + 2.6, s);
      var tx = d1x * (1 - fElb) + d2x * fElb, ty = d1y * (1 - fElb) + d2y * fElb, tz = d1z * (1 - fElb) + d2z * fElb;
      var tn = Math.hypot(tx, ty, tz) || 1; tx /= tn; ty /= tn; tz /= tn;

      var lx = l1x * (1 - fElb) + l2x * fElb, ly = l1y * (1 - fElb) + l2y * fElb, lz = 0;
      var ln = Math.hypot(lx, ly, lz) || 1; lx /= ln; ly /= ln;

      var ax = ty * (lz * sgn) - tz * (ly * sgn);
      var ay = tz * (lx * sgn) - tx * (lz * sgn);
      var az = tx * (ly * sgn) - ty * (lx * sgn);
      var an = Math.hypot(ax, ay, az) || 1; ax /= an; ay /= an; az /= an;
      if (az < 0) { ax = -ax; ay = -ay; az = -az; }

      var ux = ty * az - tz * ay, uy = tz * ax - tx * az, uz = tx * ay - ty * ax;
      var un = Math.hypot(ux, uy, uz) || 1; ux /= un; uy /= un; uz /= un;

      lx = ay * (tz * sgn) - az * (ty * sgn);
      ly = az * (tx * sgn) - ax * (tz * sgn);
      lz = ax * (ty * sgn) - ay * (tx * sgn);
      var lnn = Math.hypot(lx, ly, lz) || 1; lx /= lnn; ly /= lnn; lz /= lnn;
      if (lx * sgn < 0) { lx = -lx; ly = -ly; lz = -lz; }

      rPosX[r] = px; rPosY[r] = py; rPosZ[r] = pz;
      rLatX[r] = lx; rLatY[r] = ly; rLatZ[r] = lz;
      rAntX[r] = ax; rAntY[r] = ay; rAntZ[r] = az;

      sampleTableInto(ST, s, row);
      var rLat = row[1], rAnt = row[2], latOff = row[3], antOff = row[4];
      var cx = px + lx * latOff + ax * antOff;
      var cy = py + ly * latOff + ay * antOff;
      var cz = pz + lz * latOff + az * antOff;

      var deltMask = smoothstep(4.5, 7.2, s) * (1 - smoothstep(10.6, 13.0, s));
      var armMask = smoothstep(12.2, 14.5, s) * (1 - smoothstep(19.5, 22.5, s));
      var thumbS = gauss(s, L1 + L2 + 2.4, 1.4);

      for (var i = 0; i < SEGS; i++) {
        var sn = trig.sn[i], cs = trig.cs[i];
        var radLat = rLat, radAnt = rAnt;
        if (deltMask > 0.01) {
          if (sn > 0) radLat += deltMask * 0.55 * sn;
          radAnt += deltMask * 0.28 * (cs < 0 ? -cs : cs);
        }
        if (armMask > 0.01) radAnt += armMask * (cs >= 0 ? 0.52 * cs : -0.62 * cs);
        var thBump = 0.75 * thumbS * (cs > 0 ? cs : 0) * (sn < 0 ? -sn : 0);
        var uOff = sn * radLat, vOff = cs * radAnt + thBump;

        var v = A.vPtr++;
        A.vx[v] = cx + ux * uOff + ax * vOff;
        A.vy[v] = cy + uy * uOff + ay * vOff;
        A.vz[v] = cz + uz * uOff + az * vOff;
      }
    }

    var tipS = totalL - L1 + 0.35;
    A.vx[A.vPtr] = P1[0] + d2x * tipS; A.vy[A.vPtr] = P1[1] + d2y * tipS; A.vz[A.vPtr] = P1[2] + d2z * tipS; A.vPtr++;
    var vEnd = A.vPtr;

    A.iPtr = stitchTopo(A.idx, iStart, vStart, sArr.length, SEGS, true, true);
    var cnt = vEnd - vStart;
    A.pin.fill(0, 0, cnt);
    A.pin[0] = 1; A.pin[cnt - 1] = 1;
    taubinSmoothFlat(A.vx, A.vy, A.vz, vStart, vEnd, A.idx, iStart, A.iPtr, 2, 0.28, -0.26, A.pin);

    var allowArm = side === 'L' ? ALLOW.armL : ALLOW.armR;
    var allowFore = side === 'L' ? ALLOW.foreL : ALLOW.foreR;
    var allowForeElb = side === 'L' ? ALLOW.foreLElb : ALLOW.foreRElb;
    var allowHand = side === 'L' ? ALLOW.handL : ALLOW.handR;
    var allowHandW = side === 'L' ? ALLOW.handLW : ALLOW.handRW;
    var pArm = 'arm' + side, pFore = 'fore' + side, pHand = 'hand' + side;

    for (var v = vStart; v < vEnd; v++) {
      var rIdx = -1, sPos;
      if (v === vStart) sPos = 0.0;
      else if (v === vEnd - 1) sPos = totalL;
      else { rIdx = Math.floor((v - vStart - 1) / SEGS); sPos = sArr[rIdx]; }

      if (sPos < L1) {
        A.part[v] = pArm; A.allowed[v] = allowArm;
        var fCh = 1 - smoothstep(2.0, 9.2, sPos);
        var fEl = smoothstep(20.0, L1 + 2.2, sPos);
        writeSkin3(A.bi, A.bw, v, iChest, fCh, iSh, Math.max(0.05, 1 - fCh - fEl), iElb, fEl);
      } else if (sPos < L1 + L2) {
        A.part[v] = pFore;
        var fSh2 = (1 - smoothstep(L1 - 0.5, L1 + 2.6, sPos)) * 0.45;
        var fWr = smoothstep(L1 + L2 - 4.0, L1 + L2 + 1.0, sPos);
        A.allowed[v] = fSh2 > 1e-5 ? allowForeElb : allowFore;
        writeSkin3(A.bi, A.bw, v, iSh, fSh2, iElb, Math.max(0.05, 1 - fSh2 - fWr), iWr, fWr);
      } else {
        A.part[v] = pHand;
        var fEl3 = (1 - smoothstep(L1 + L2 - 0.2, L1 + L2 + 1.6, sPos)) * 0.28;
        A.allowed[v] = fEl3 > 1e-5 ? allowHandW : allowHand;
        writeSkin2(A.bi, A.bw, v, iElb, fEl3, iWr, 1 - fEl3);
      }

      if (rIdx >= 0 && sPos >= 3.8 && sPos <= 22.8) {
        var rxv = A.vx[v] - rPosX[rIdx], ryv = A.vy[v] - rPosY[rIdx], rzv = A.vz[v] - rPosZ[rIdx];
        var rAntV = rxv * rAntX[rIdx] + ryv * rAntY[rIdx] + rzv * rAntZ[rIdx];
        var rLatV = rxv * rLatX[rIdx] + ryv * rLatY[rIdx] + rzv * rLatZ[rIdx];
        var rLen = Math.hypot(rAntV, rLatV) || 1;
        var cAnt = rAntV / rLen, cLat = rLatV / rLen;

        var dBand = smoothstep(4.0, 6.8, sPos) * (1 - smoothstep(10.8, 13.0, sPos));
        var bBand = smoothstep(11.6, 14.0, sPos) * (1 - smoothstep(20.0, 22.6, sPos));
        var wFd = dBand * smoothstep(-0.05, 0.55, cAnt) * (1 - 0.45 * (cLat > 0 ? cLat : 0));
        var wRd = dBand * smoothstep(-0.05, 0.55, -cAnt) * (1 - 0.45 * (cLat > 0 ? cLat : 0));
        var wSd = dBand * smoothstep(-0.15, 0.55, cLat) * (1 - 0.50 * (cAnt < 0 ? -cAnt : cAnt));
        var wBi = bBand * smoothstep(-0.18, 0.35, cAnt);
        var wTr = bBand * smoothstep(-0.18, 0.35, -cAnt);

        if (dBand >= bBand) writeMuscles(A.mZone, A.mWgt, v, M_FRONTDELTS, wFd, M_SIDEDELTS, wSd, M_REARDELTS, wRd, M_BICEPS, wBi);
        else writeMuscles(A.mZone, A.mWgt, v, M_BICEPS, wBi, M_TRICEPS, wTr, M_FRONTDELTS, wFd, M_REARDELTS, wRd);
      } else {
        writeMuscles(A.mZone, A.mWgt, v, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0);
      }
    }
  }

  /* ------------------------------------------------------------------ 4. LEGS (L / R) */
  function appendLeg(A, sk, side) {
    var sgn = side === 'L' ? 1 : -1;
    var jHip = 'hip' + side, jKnee = 'knee' + side, jAnk = 'ankle' + side;
    var iHips = sk.index.hips, iHip = sk.index[jHip], iKnee = sk.index[jKnee], iAnk = sk.index[jAnk];
    var P0 = sk.rest[jHip], P1 = sk.rest[jKnee], P2 = sk.rest[jAnk];

    var d1x = P1[0] - P0[0], d1y = P1[1] - P0[1], d1z = P1[2] - P0[2];
    var L1 = Math.sqrt(d1x * d1x + d1y * d1y + d1z * d1z);
    d1x /= L1; d1y /= L1; d1z /= L1;

    var d2x = P2[0] - P1[0], d2y = P2[1] - P1[1], d2z = P2[2] - P1[2];
    var L2 = Math.sqrt(d2x * d2x + d2y * d2y + d2z * d2z);
    d2x /= L2; d2y /= L2; d2z /= L2;
    var totalL = L1 + L2;

    var ST = [
      [-3.5,     3.6, 3.2, 3.2, 3.2],
      [-1.2,     5.8, 5.2, 5.6, 5.6],
      [1.8,      7.1, 5.9, 6.8, 6.6],
      [7.0,      7.7, 6.0, 7.3, 6.9],
      [14.0,     7.4, 5.6, 7.1, 6.5],
      [21.5,     6.2, 5.0, 6.2, 5.4],
      [27.5,     5.0, 4.4, 5.2, 4.3],
      [L1,       4.15, 4.05, 4.40, 3.75],
      [L1 + 4.5, 4.10, 3.90, 3.80, 4.30],
      [L1 + 9.5, 4.95, 4.65, 3.85, 5.90],
      [L1 + 15.5, 4.25, 4.05, 3.65, 5.05],
      [L1 + 22.0, 3.15, 3.05, 3.25, 3.45],
      [totalL - 2.0, 2.65, 2.60, 2.95, 2.95],
      [totalL + 0.8, 2.50, 2.45, 2.80, 2.80]
    ];
    var sArr = [
      -3.5, -1.8, 0.5, 3.2, 6.2, 9.5, 13.0, 16.5, 20.0, 23.5, 27.0, 30.0,
      L1, 35.0, 37.8, 40.6, 43.4, 46.4, 49.8, 53.5, 57.4, 60.6, totalL + 0.8
    ];
    var SEGS = 22, trig = getTrig(SEGS);
    var vStart = A.vPtr, iStart = A.iPtr, row = A.row;
    var rPosX = A.rPosX, rPosY = A.rPosY, rPosZ = A.rPosZ;
    var rUX = A.rLatX, rUY = A.rLatY, rUZ = A.rLatZ;
    var rAntX = A.rAntX, rAntY = A.rAntY, rAntZ = A.rAntZ;
    var rLatDir = A.rLatDir;

    A.vx[A.vPtr] = P0[0] - d1x * 4.3; A.vy[A.vPtr] = P0[1] - d1y * 4.3; A.vz[A.vPtr] = P0[2] - d1z * 4.3; A.vPtr++;

    for (var r = 0; r < sArr.length; r++) {
      var s = sArr[r];
      var px, py, pz;
      if (s <= L1) { px = P0[0] + d1x * s; py = P0[1] + d1y * s; pz = P0[2] + d1z * s; }
      else { var ds = s - L1; px = P1[0] + d2x * ds; py = P1[1] + d2y * ds; pz = P1[2] + d2z * ds; }

      var fK = smoothstep(L1 - 2.5, L1 + 2.5, s);
      var tx = d1x * (1 - fK) + d2x * fK, ty = d1y * (1 - fK) + d2y * fK, tz = d1z * (1 - fK) + d2z * fK;
      var tn = Math.hypot(tx, ty, tz) || 1; tx /= tn; ty /= tn; tz /= tn;

      var ux = ty, uy = -tx, uz = 0;
      var un = Math.hypot(ux, uy) || 1; ux /= un; uy /= un;
      var ax = uy * tz - uz * ty, ay = uz * tx - ux * tz, az = ux * ty - uy * tx;
      var an = Math.hypot(ax, ay, az) || 1; ax /= an; ay /= an; az /= an;
      var latDir = ux * sgn >= 0 ? 1 : -1;

      rPosX[r] = px; rPosY[r] = py; rPosZ[r] = pz;
      rUX[r] = ux; rUY[r] = uy; rUZ[r] = uz;
      rAntX[r] = ax; rAntY[r] = ay; rAntZ[r] = az;
      rLatDir[r] = latDir;

      sampleTableInto(ST, s, row);
      var rLat = row[1], rMed = row[2], rAnt = row[3], rPost = row[4];
      var vmoS = gauss(s, 24.5, 3.5);
      var calfS = gauss(s, L1 + 9.5, 4.2);
      var shinS = smoothstep(L1 + 3.0, L1 + 6.0, s) * (1 - smoothstep(L1 + 22.0, L1 + 27.0, s));

      for (var i = 0; i < SEGS; i++) {
        var sn = trig.sn[i], cs = trig.cs[i];
        var isLat = sn * latDir >= 0;
        var rx = isLat ? rLat : rMed;
        var rz = cs >= 0 ? rAnt : rPost;

        var vmoBump = 0;
        if (!isLat && cs > 0 && vmoS > 0.01) vmoBump = vmoS * clamp(-sn * latDir, 0, 1) * cs * 0.52;
        var twinHead = (cs < 0 && calfS > 0.01)
          ? calfS * (-cs) * (0.50 * (1 - (sn * sn - 0.5) * (sn * sn - 0.5) * 2.0) - 0.38 * gauss(sn, 0, 0.25))
          : 0;
        var shinCrest = (cs > 0 && shinS > 0.01) ? shinS * cs * gauss(sn, 0, 0.35) * 0.38 : 0;

        var uOff = sn * (rx + vmoBump), vOff = cs * (rz + twinHead + shinCrest);
        var v = A.vPtr++;
        A.vx[v] = px + ux * uOff + ax * vOff;
        A.vy[v] = py + uy * uOff + ay * vOff;
        A.vz[v] = pz + uz * uOff + az * vOff;
      }
    }

    var ankS = totalL + 1.3 - L1;
    A.vx[A.vPtr] = P1[0] + d2x * ankS; A.vy[A.vPtr] = P1[1] + d2y * ankS; A.vz[A.vPtr] = P1[2] + d2z * ankS; A.vPtr++;
    var vEnd = A.vPtr;

    A.iPtr = stitchTopo(A.idx, iStart, vStart, sArr.length, SEGS, true, true);
    var cnt = vEnd - vStart;
    A.pin.fill(0, 0, cnt);
    A.pin[0] = 1; A.pin[cnt - 1] = 1;
    taubinSmoothFlat(A.vx, A.vy, A.vz, vStart, vEnd, A.idx, iStart, A.iPtr, 2, 0.28, -0.26, A.pin);

    var allowThigh = side === 'L' ? ALLOW.thighL : ALLOW.thighR;
    var allowShin = side === 'L' ? ALLOW.shinL : ALLOW.shinR;
    var allowShinK = side === 'L' ? ALLOW.shinLK : ALLOW.shinRK;
    var pThigh = 'thigh' + side, pShin = 'shin' + side;

    for (var v = vStart; v < vEnd; v++) {
      var rIdx = -1, sPos;
      if (v === vStart) sPos = -4.0;
      else if (v === vEnd - 1) sPos = totalL + 1.0;
      else { rIdx = Math.floor((v - vStart - 1) / SEGS); sPos = sArr[rIdx]; }

      if (sPos < L1) {
        A.part[v] = pThigh; A.allowed[v] = allowThigh;
        var fHp = (1 - smoothstep(-2.5, 4.5, sPos)) * 0.65;
        var fKn = smoothstep(L1 - 4.5, L1 + 2.2, sPos);
        writeSkin3(A.bi, A.bw, v, iHips, fHp, iHip, Math.max(0.05, 1 - fHp - fKn), iKnee, fKn);
      } else {
        A.part[v] = pShin;
        var fTh2 = (1 - smoothstep(L1 - 0.5, L1 + 3.2, sPos)) * 0.45;
        var fAnk = smoothstep(totalL - 4.5, totalL + 0.5, sPos) * 0.55;
        A.allowed[v] = fTh2 > 1e-5 ? allowShinK : allowShin;
        writeSkin3(A.bi, A.bw, v, iHip, fTh2, iKnee, Math.max(0.05, 1 - fTh2 - fAnk), iAnk, fAnk);
      }

      if (rIdx >= 0) {
        var rxv = A.vx[v] - rPosX[rIdx], ryv = A.vy[v] - rPosY[rIdx], rzv = A.vz[v] - rPosZ[rIdx];
        var rAntV = rxv * rAntX[rIdx] + ryv * rAntY[rIdx] + rzv * rAntZ[rIdx];
        var rLatV = (rxv * rUX[rIdx] + ryv * rUY[rIdx] + rzv * rUZ[rIdx]) * rLatDir[rIdx];
        var rLen = Math.hypot(rAntV, rLatV) || 1;
        var cAnt = rAntV / rLen, cLat = rLatV / rLen;

        /* Curved anatomical inguinal/teardrop boundaries for quads & hamstrings */
        var qStart = 2.6 + 2.0 * (1 - cLat);
        var qEnd = L1 - 2.6 - 1.8 * Math.abs(cLat);
        var qBand = smoothstep(qStart - 1.5, qStart + 2.2, sPos) * (1 - smoothstep(qEnd - 2.4, qEnd + 0.8, sPos));
        var wQuads = qBand * smoothstep(-0.20, 0.36, cAnt + 0.25 * (cLat > 0 ? cLat : 0));

        var hStart = 5.0 + 1.5 * Math.abs(cLat);
        var hBand = smoothstep(hStart - 1.5, hStart + 2.5, sPos) * (1 - smoothstep(L1 - 5.2, L1 - 1.6, sPos));
        var wHams  = hBand * smoothstep(-0.08, 0.42, -cAnt);

        var wGlute = sPos < 5.5 ? (1 - smoothstep(1.2, 5.2, sPos)) * smoothstep(-0.05, 0.45, -cAnt) : 0;

        var cBand  = smoothstep(L1 + 3.0, L1 + 6.5, sPos) * (1 - smoothstep(L1 + 17.5, L1 + 23.0, sPos));
        var wCalves = cBand * smoothstep(-0.30, 0.30, -cAnt);

        writeMuscles(A.mZone, A.mWgt, v, M_QUADS, wQuads, M_HAMS, wHams, M_GLUTES, wGlute, M_CALVES, wCalves);
      } else {
        writeMuscles(A.mZone, A.mWgt, v, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0);
      }
    }
  }

  /* ------------------------------------------------------------------ 5. FEET (L / R) */
  var FOOT_ST = [
    [-3.8, 1.8, 0.90, 4.2, 0.0],
    [-2.5, 2.7, 0.12, 6.2, 0.0],
    [-0.5, 2.9, 0.10, 9.2, 0.0],
    [1.8,  2.9, 0.10, 8.6, 0.05],
    [4.5,  3.1, 0.15, 6.2, 0.25],
    [7.4,  3.5, 0.10, 4.7, 0.05],
    [9.6,  3.6, 0.10, 4.0, 0.0],
    [11.6, 3.1, 0.16, 3.1, 0.0],
    [13.0, 2.0, 0.45, 2.1, 0.0]
  ];
  var FOOT_ZS = [-3.8, -2.6, -1.0, 0.8, 3.0, 5.4, 7.6, 9.6, 11.4, 13.0];

  function appendFoot(A, sk, side) {
    var jAnk = 'ankle' + side, iAnk = sk.index[jAnk];
    var cx = sk.rest[jAnk][0];
    var SEGS = 16, trig = getTrig(SEGS);
    var vStart = A.vPtr, iStart = A.iPtr, row = A.row;

    A.vx[A.vPtr] = cx; A.vy[A.vPtr] = 2.4; A.vz[A.vPtr] = -4.1; A.vPtr++;
    for (var r = 0; r < FOOT_ZS.length; r++) {
      var z = FOOT_ZS[r];
      sampleTableInto(FOOT_ST, z, row);
      var hw = row[1], yBot = row[2], yTop = row[3], arch = row[4];
      var yMid = (yBot + yTop) * 0.5, hy = (yTop - yBot) * 0.5;
      for (var i = 0; i < SEGS; i++) {
        var c = trig.cs[i], fSn = trig.footSn[i];
        var py = yMid + hy * fSn + (fSn < 0 ? arch * trig.footAbsC[i] : 0);
        if (py < 0.08) py = 0.08;
        var v = A.vPtr++;
        A.vx[v] = cx + c * hw; A.vy[v] = py; A.vz[v] = z;
      }
    }
    A.vx[A.vPtr] = cx; A.vy[A.vPtr] = 1.2; A.vz[A.vPtr] = 13.4; A.vPtr++;
    var vEnd = A.vPtr;

    A.iPtr = stitchTopo(A.idx, iStart, vStart, FOOT_ZS.length, SEGS, true, true);
    var cnt = vEnd - vStart;
    A.pin.fill(0, 0, cnt);
    for (var k = vStart; k < vEnd; k++) if (A.vy[k] <= 0.25) A.pin[k - vStart] = 1;
    A.pin[0] = 1; A.pin[cnt - 1] = 1;
    taubinSmoothFlat(A.vx, A.vy, A.vz, vStart, vEnd, A.idx, iStart, A.iPtr, 1, 0.25, -0.23, A.pin);

    var pFoot = 'foot' + side;
    var allowFoot = side === 'L' ? ALLOW.footL : ALLOW.footR;
    for (var v = vStart; v < vEnd; v++) {
      if (A.vy[v] < 0.08) A.vy[v] = 0.08;
      A.part[v] = pFoot; A.allowed[v] = allowFoot;
      var o = v * 4;
      A.bi[o] = iAnk; A.bi[o + 1] = 0; A.bi[o + 2] = 0; A.bi[o + 3] = 0;
      A.bw[o] = 1; A.bw[o + 1] = 0; A.bw[o + 2] = 0; A.bw[o + 3] = 0;
      writeMuscles(A.mZone, A.mWgt, v, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0, NEUTRAL_ZONE, 0);
    }
  }

  /* ------------------------------------------------------------------ assembly & pack */
  function computeFlatNormals(A, nV, nI) {
    var nx = A.nx, ny = A.ny, nz = A.nz;
    nx.fill(0, 0, nV); ny.fill(0, 0, nV); nz.fill(0, 0, nV);
    var vx = A.vx, vy = A.vy, vz = A.vz, idx = A.idx;
    for (var t = 0; t < nI; t += 3) {
      var ia = idx[t], ib = idx[t + 1], ic = idx[t + 2];
      var abx = vx[ib] - vx[ia], aby = vy[ib] - vy[ia], abz = vz[ib] - vz[ia];
      var acx = vx[ic] - vx[ia], acy = vy[ic] - vy[ia], acz = vz[ic] - vz[ia];
      var fx = aby * acz - abz * acy;
      var fy = abz * acx - abx * acz;
      var fz = abx * acy - aby * acx;
      nx[ia] += fx; ny[ia] += fy; nz[ia] += fz;
      nx[ib] += fx; ny[ib] += fy; nz[ib] += fz;
      nx[ic] += fx; ny[ic] += fy; nz[ic] += fz;
    }
    for (var i = 0; i < nV; i++) {
      var inv = 1 / (Math.sqrt(nx[i] * nx[i] + ny[i] * ny[i] + nz[i] * nz[i]) || 1);
      nx[i] *= inv; ny[i] *= inv; nz[i] *= inv;
    }
  }

  function boxVec3(f32, n) {
    var out = new Array(n);
    for (var i = 0; i < n; i++) {
      var o = i * 3;
      out[i] = [f32[o], f32[o + 1], f32[o + 2]];
    }
    return out;
  }
  function boxVec4(f32, n) {
    var out = new Array(n);
    for (var i = 0; i < n; i++) {
      var o = i * 4;
      out[i] = [f32[o], f32[o + 1], f32[o + 2], f32[o + 3]];
    }
    return out;
  }
  function defineLazy(obj, prop, fn) {
    Object.defineProperty(obj, prop, {
      enumerable: true,
      configurable: true,
      get: function () {
        var val = fn();
        Object.defineProperty(obj, prop, { value: val, enumerable: true, writable: true, configurable: true });
        return val;
      }
    });
  }

  function materializeCharacter(A, sk, nV, nI, eager) {
    var packedPos = new Float32Array(nV * 3), packedNrm = new Float32Array(nV * 3);
    var vx = A.vx, vy = A.vy, vz = A.vz, nx = A.nx, ny = A.ny, nz = A.nz;

    for (var i = 0; i < nV; i++) {
      var p3 = i * 3;
      packedPos[p3] = vx[i]; packedPos[p3 + 1] = vy[i]; packedPos[p3 + 2] = vz[i];
      packedNrm[p3] = nx[i]; packedNrm[p3 + 1] = ny[i]; packedNrm[p3 + 2] = nz[i];
    }

    var bi = A.bi.slice(0, nV * 4);
    var bw = A.bw.slice(0, nV * 4);
    var mZone = A.mZone.slice(0, nV * 4);
    var mWgt = A.mWgt.slice(0, nV * 4);
    var idx = A.idx.slice(0, nI);

    var mesh = {
      idx: idx,
      part: A.part.slice(0, nV),
      allowed: A.allowed.slice(0, nV),
      mZone: mZone,
      mWgt: mWgt,
      _packed: {
        pos: packedPos, nrm: packedNrm,
        bi: bi, bw: bw,
        mZone: mZone, mWgt: mWgt,
        idx: idx, nV: nV
      }
    };
    var skin = {};

    if (eager) {
      mesh.pos = boxVec3(packedPos, nV);
      mesh.nrm = boxVec3(packedNrm, nV);
      skin.idx = boxVec4(bi, nV);
      skin.wgt = boxVec4(bw, nV);
    } else {
      defineLazy(mesh, 'pos', function () { return boxVec3(packedPos, nV); });
      defineLazy(mesh, 'nrm', function () { return boxVec3(packedNrm, nV); });
      defineLazy(skin, 'idx', function () { return boxVec4(bi, nV); });
      defineLazy(skin, 'wgt', function () { return boxVec4(bw, nV); });
    }

    return { sk: sk, mesh: mesh, skin: skin };
  }

  function buildCharacter(opt) {
    var S3D = resolveCore(opt);
    var sk = (opt && opt.sk) || S3D.buildSkeleton();

    var A = ARENA;
    A.vPtr = 0;
    A.iPtr = 0;

    appendTorso(A, sk);
    appendHead(A, sk);
    appendArm(A, sk, 'L');
    appendArm(A, sk, 'R');
    appendLeg(A, sk, 'L');
    appendLeg(A, sk, 'R');
    appendFoot(A, sk, 'L');
    appendFoot(A, sk, 'R');

    var nV = A.vPtr, nI = A.iPtr;
    computeFlatNormals(A, nV, nI);
    return materializeCharacter(A, sk, nV, nI, !!(opt && opt.eager));
  }

  function packGeometry(ch) {
    var pk = ch.mesh._packed;
    var n = pk ? pk.nV : ch.mesh.pos.length;
    var pos, nrm, bi, bw, mZone, mWgt, idx;

    if (pk) {
      pos = pk.pos; nrm = pk.nrm; bi = pk.bi; bw = pk.bw;
      mZone = pk.mZone; mWgt = pk.mWgt; idx = pk.idx;
    } else {
      pos = new Float32Array(n * 3); nrm = new Float32Array(n * 3);
      bi = new Float32Array(n * 4); bw = new Float32Array(n * 4);
      mZone = new Float32Array(n * 4); mWgt = new Float32Array(n * 4);
      var flatM = ch.mesh.mZone instanceof Float32Array;
      for (var i = 0; i < n; i++) {
        pos[i * 3] = ch.mesh.pos[i][0]; pos[i * 3 + 1] = ch.mesh.pos[i][1]; pos[i * 3 + 2] = ch.mesh.pos[i][2];
        nrm[i * 3] = ch.mesh.nrm[i][0]; nrm[i * 3 + 1] = ch.mesh.nrm[i][1]; nrm[i * 3 + 2] = ch.mesh.nrm[i][2];
        for (var b = 0; b < 4; b++) {
          bi[i * 4 + b] = ch.skin.idx[i][b];
          bw[i * 4 + b] = ch.skin.wgt[i][b];
          if (!flatM) {
            mZone[i * 4 + b] = ch.mesh.mZone ? ch.mesh.mZone[i][b] : NEUTRAL_ZONE;
            mWgt[i * 4 + b] = ch.mesh.mWgt ? ch.mesh.mWgt[i][b] : 0;
          }
        }
      }
      if (flatM) {
        mZone.set(ch.mesh.mZone.subarray(0, n * 4));
        mWgt.set(ch.mesh.mWgt.subarray(0, n * 4));
      }
      idx = ch.mesh.idx instanceof Uint32Array ? ch.mesh.idx : new Uint32Array(ch.mesh.idx);
    }

    var primaryZone = new Uint8Array(n);
    var counts = {};
    for (var k = 0; k < MUSCLE_KEYS.length; k++) counts[MUSCLE_KEYS[k]] = 0;

    for (var v = 0; v < n; v++) {
      var o = v * 4, dom = 255, bestW = 0.05;
      for (var m = 0; m < 4; m++) {
        var zi = mZone[o + m], wi = mWgt[o + m];
        if (zi < MUSCLE_KEYS.length && wi > 0.05) {
          counts[MUSCLE_KEYS[zi]]++;
          if (wi > bestW) { bestW = wi; dom = zi; }
        }
      }
      primaryZone[v] = dom;
    }

    return {
      pos: pos, nrm: nrm, bi: bi, bw: bw,
      mZone: mZone, mWgt: mWgt,
      muscles: {
        keys: MUSCLE_KEYS.slice(),
        index: Object.assign({}, MUSCLE_INDEX),
        zone: primaryZone,
        weights: mWgt,
        counts: counts
      },
      idx: idx,
      joints: ch.sk.order.length,
      bones: ch.sk.boneNames.length
    };
  }

  function install(S3D) {
    if (!S3D) return null;
    S3D.buildCharacter = function (modeOrOpt) {
      var opt = typeof modeOrOpt === 'object' ? Object.assign({}, modeOrOpt, { s3d: S3D }) : { mode: modeOrOpt, s3d: S3D };
      return buildCharacter(opt);
    };
    S3D.packGeometry = packGeometry;
    S3D.MUSCLE_KEYS = MUSCLE_KEYS;
    S3D.MUSCLE_INDEX = MUSCLE_INDEX;
    return S3D;
  }

  return {
    MUSCLE_KEYS: MUSCLE_KEYS,
    MUSCLE_INDEX: MUSCLE_INDEX,
    NEUTRAL_ZONE: NEUTRAL_ZONE,
    taubinSmooth: taubinSmooth,
    computeNormals: computeNormals,
    buildCharacter: buildCharacter,
    packGeometry: packGeometry,
    install: install
  };
});
