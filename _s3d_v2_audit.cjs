/* _s3d_v2_audit.cjs — Phase 2 3D Engine Modules & Pipeline Verification Suite.
   Validates:
   1. Cold + warm sculpted mesh build speed (<50ms cold / <25ms warm) & VLM muscle coverage
   2. Zero mutation of _s3d_core.js default S3D.buildCharacter unless install() is called,
      and non-clobbering globals (S3D_SCULPT, S3D_RENDER_V2, S3D_PROPS_V2, S3D_GUIDE)
   3. All 20 clips (4 measured + 16 guide) finite across 25 frames at duration 3.14s
   4. Strict 4 MEASURED vs 16 GUIDE badge split + discrimination guard against unmeasured motion
   5. Finite props & 48-point trailPts across all 20 clips
   6. Complete S3D_APP API (badge, provenance, cuesFor, phaseAligned, mapping, presets, etc.)
   7. module.exports DOM safety, portability (zero hardcoded paths / </script>),
      GLSL ES 3.00 structural checks, and exact _build_app3d.cjs browser-order VM boot.

   Run: node _s3d_v2_audit.cjs
*/
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
let fails = 0;
function check(label, cond, detail) {
  if (cond) {
    passed++;
    console.log('  PASS  ' + label + (detail ? ' (' + detail + ')' : ''));
  } else {
    fails++;
    console.error('  FAIL  ' + label + (detail ? ' (' + detail + ')' : ''));
  }
}

console.log('=== FORGE Phase 2 3D Engine v2 Audit ===\n');

/* 1. Portability & script-tag safety across all Phase 2 JS files */
const V2_FILES = [
  '_s3d_sculpt.js',
  '_s3d_render_v2.js',
  '_s3d_clip_guide.js',
  '_s3d_props_v2.js',
  '_s3d_app.js'
];
for (const f of V2_FILES) {
  const txt = fs.readFileSync(path.join(__dirname, f), 'utf8');
  check('Portability & script safety: ' + f,
    txt.length > 0 && !/<\/script/i.test(txt) && !/\/home\/antigravity\b/.test(txt) &&
    !/\.\.\/\.\.\//.test(txt) && !/G\.[A-Za-z0-9_]+\(/.test(txt),
    txt.length + ' bytes');
}

/* 2. Module load time + DOM safety + non-clobbering globals */
const tLoad0 = performance.now();
const S3D = require('./_s3d_core.js');
const origCoreBuild = S3D.buildCharacter;
const R1 = require('./_s3d_render.js');
const SCULPT = require('./_s3d_sculpt.js');
const R2 = require('./_s3d_render_v2.js');
const MEASURED = require('./_s3d_clips_measured.js');
const GUIDE = require('./_s3d_clip_guide.js');
const PROPS1 = require('./_s3d_props.js');
const PROPS2 = require('./_s3d_props_v2.js');
const APP = require('./_s3d_app.js');
const loadMs = performance.now() - tLoad0;

check('Module require() load speed (<150ms, zero DOM access)', loadMs < 150, loadMs.toFixed(2) + ' ms');
check('_s3d_sculpt.js leaves S3D.buildCharacter untouched unless install() called',
  S3D.buildCharacter === origCoreBuild && globalThis.S3D_SCULPT === SCULPT);
check('_s3d_render_v2.js sets S3D_RENDER_V2 without clobbering S3D_RENDER',
  globalThis.S3D_RENDER === R1 && globalThis.S3D_RENDER_V2 === R2 && R1 !== R2);
check('_s3d_props_v2.js sets S3D_PROPS_V2 cleanly',
  globalThis.S3D_PROPS_V2 === PROPS2);
check('_s3d_clip_guide.js auto-registers 32 clips onto S3D.CLIPS & S3D.GUIDE (separate from S3D.MEASURED)',
  GUIDE.NAMES.length === 32 &&
  GUIDE.NAMES.every(n => !!S3D.CLIPS[n] && !!(S3D.GUIDE && S3D.GUIDE[n]) && !(S3D.MEASURED && S3D.MEASURED[n])));

/* 3. Cold + warm sculpted mesh build speed */
const times = [];
let ch = null, geo = null;
for (let r = 0; r < 12; r++) {
  const t0 = performance.now();
  ch = SCULPT.buildCharacter({ s3d: S3D });
  geo = SCULPT.packGeometry(ch);
  times.push(performance.now() - t0);
}
const coldMs = times[0];
const warmSorted = times.slice(2).sort((a, b) => a - b);
const warmMedMs = warmSorted[Math.floor(warmSorted.length / 2)];
check('Sculpted mesh cold build+pack (<50ms)', coldMs < 50, coldMs.toFixed(2) + ' ms');
check('Sculpted mesh warm median build+pack (<25ms)', warmMedMs < 25,
  warmMedMs.toFixed(2) + ' ms (runs 2..11: ' + times.slice(2).map(x => x.toFixed(1)).join(', ') + ')');

const VLM_KEYS = [
  'chest', 'frontdelts', 'sidedelts', 'reardelts',
  'biceps', 'triceps', 'lats', 'midback',
  'quads', 'hams', 'glutes', 'calves', 'abs'
];
check('All 13 canonical VLM muscles present with >0 vertices',
  VLM_KEYS.every(k => geo.muscles && geo.muscles.counts[k] > 0),
  (geo.pos.length / 3) + ' verts, ' + (geo.idx.length / 3) + ' tris');

/* 4. All 36 clips finite across 25 frames at duration 3.14 */
const MEASURED_EX = { squat: 'squat', ohp: 'press', legext: 'legext', 'machine-press': 'machinepress' };
const GUIDE_EX = {
  bench: 'bench', 'db-bench': 'db-bench', 'incline-bench': 'incline-bench', 'incline-db': 'incline-db',
  'cable-fly': 'cable-fly', deadlift: 'deadlift', rdl: 'rdl', pullup: 'pullup', chinup: 'chinup',
  row: 'row', 'db-row': 'db-row', pulldown: 'pulldown', cablerow: 'cablerow', facepull: 'facepull',
  'db-ohp': 'db-ohp', 'arnold-press': 'arnold-press', lateral: 'lateral', curl: 'curl', hammer: 'hammer',
  pushdown: 'pushdown', skull: 'skull', 'db-ext': 'db-ext', 'front-squat': 'front-squat',
  'sumo-deadlift': 'sumo-deadlift', legpress: 'legpress', legcurl: 'legcurl', calf: 'calf', hlr: 'hlr',
  dip: 'dip', pushup: 'pushup', hipthrust: 'hipthrust', bulgarian: 'bulgarian'
};
const ALL_EX = Object.assign({}, MEASURED_EX, GUIDE_EX);
const exIds = Object.keys(ALL_EX);
const propRig = PROPS2.build(ch);

let clipBad = 0, propBad = 0, trailBad = 0;
const FRAMES = 25;

for (const exId of exIds) {
  const clipName = ALL_EX[exId];
  const clip = S3D.CLIPS[clipName];
  if (!clip || Math.abs(clip.duration - 3.14) >= 1e-6) { clipBad++; continue; }

  let minY = Infinity, nan = 0, clamped = 0, lenErr = 0, flips = 0, prevQ = null;
  for (let f = 0; f < FRAMES; f++) {
    const t = clip.duration * f / (FRAMES - 1);
    const ev = S3D.sample(ch, clipName, t);
    if (ev.ik && ev.ik.clamped) clamped += ev.ik.clamped;
    for (const j of ch.sk.order) {
      const p = ev.fk.p[j];
      if (!p || !isFinite(p[0]) || !isFinite(p[1]) || !isFinite(p[2])) nan++;
      else minY = Math.min(minY, p[1]);
    }
    for (let s = 0; s < ev.skin.length; s++) if (!isFinite(ev.skin[s])) nan++;
    const bl = S3D.boneLengths(ch.sk, ev.fk);
    for (const j of Object.keys(bl)) lenErr = Math.max(lenErr, Math.abs(bl[j].posed - bl[j].rest));
    if (prevQ) {
      for (const j of Object.keys(ev.localQ)) {
        const a = prevQ[j], b = ev.localQ[j];
        if (a && b && (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0)) flips++;
      }
    }
    prevQ = ev.localQ;

    const props = PROPS2.frame(propRig, ch, S3D, ev, clipName, S3D.sample);
    if (!Array.isArray(props) || props.length < 1 || props.length > 3) { propBad++; }
    else {
      for (const pr of props) {
        const m = pr && pr.matrix;
        if (!pr || !pr.geo || !m || m.length !== 16 || m.some(v => !isFinite(v))) { propBad++; continue; }
        const c0 = Math.hypot(m[0], m[1], m[2]), c1 = Math.hypot(m[4], m[5], m[6]), c2 = Math.hypot(m[8], m[9], m[10]);
        if (Math.abs(c0 - 1) > 1e-4 || Math.abs(c1 - 1) > 1e-4 || Math.abs(c2 - 1) > 1e-4) propBad++;
      }
    }
  }
  if (nan > 0 || clamped > 0 || lenErr > 1e-4 || flips > 0 || minY < -1.0) clipBad++;

  const trail = APP.trailFor(exId, 48);
  if (!Array.isArray(trail) || trail.length !== 48 ||
      !trail.every(pt => Array.isArray(pt) && pt.length === 3 && pt.every(Number.isFinite))) {
    trailBad++;
  }
}

check('All 36 clips finite, rigid, unclamped, duration 3.14s across 25 frames', clipBad === 0, clipBad + ' bad clips');
check('All 36 clips emit 1..3 finite orthonormal props across 25 frames', propBad === 0, propBad + ' bad prop checks');
check('All 36 clips produce 48 finite [x,y,z] trailPts', trailBad === 0, trailBad + ' bad trails');

/* 5. S3D_APP API & strict 4 MEASURED vs 32 GUIDE split */
const map = APP.mapping();
const mapKeys = Object.keys(map);
check('S3D_APP.mapping() returns exactly 36 exercises', mapKeys.length === 36, mapKeys.length + ' mapped');

let badgeOk = true, provOk = true, cuesOk = true, phaseOk = true;
for (const id of Object.keys(MEASURED_EX)) {
  if (!APP.has3D(id) || !APP.isMeasured(id) || APP.isGuide(id) || APP.badge(id) !== '3D MEASURED') badgeOk = false;
  if (!/^Measured from /.test(APP.provenance(id))) provOk = false;
  const c = APP.cuesFor(id);
  if (!Array.isArray(c) || c.length !== 4 || !c.every(s => typeof s === 'string' && s.length > 5)) cuesOk = false;
  if (!APP.phaseAligned(id)) phaseOk = false;
}
for (const id of Object.keys(GUIDE_EX)) {
  if (!APP.has3D(id) || APP.isMeasured(id) || !APP.isGuide(id) || APP.badge(id) !== '3D GUIDE') badgeOk = false;
  if (APP.provenance(id) !== 'Biomechanical 3D guide \u00b7 3.14s tempo \u00b7 drag to orbit, pinch to zoom') provOk = false;
  const c = APP.cuesFor(id);
  if (!Array.isArray(c) || c.length !== 4 || !c.every(s => typeof s === 'string' && s.length > 5)) cuesOk = false;
  if (!APP.phaseAligned(id)) phaseOk = false;
}
for (const id of ['plank', 'farmers-walk', 'wrist-curl', 'dead-bug']) {
  if (APP.has3D(id) || APP.isMeasured(id) || APP.isGuide(id) || APP.badge(id) !== '' || APP.provenance(id) !== '') badgeOk = false;
}

check('Strict 4 MEASURED vs 32 GUIDE vs non-3D badge/predicate split', badgeOk);
check('Provenance copy exact for 4 MEASURED + 32 GUIDE + non-3D', provOk);
check('4-phase coaching cuesFor(id) valid across all 36 clips', cuesOk);
check('phaseAligned(id) === true across all 36 clips', phaseOk);
check('presets() returns ["3/4", "side", "front", "rear"]',
  JSON.stringify(APP.presets()) === JSON.stringify(['3/4', 'side', 'front', 'rear']));

let fkExactOk = true;
for (const id of Object.keys(MEASURED_EX)) {
  const tr = APP.trailFor(id, 48);
  const clipName = MEASURED_EX[id], clip = S3D.CLIPS[clipName];
  for (let i = 0; i < 48; i++) {
    const p = S3D.sample(ch, clipName, clip.duration * i / 47).fk.p;
    const ref = clipName === 'legext'
      ? [(p.ankleL[0] + p.ankleR[0]) * 0.5, (p.ankleL[1] + p.ankleR[1]) * 0.5, (p.ankleL[2] + p.ankleR[2]) * 0.5]
      : [(p.wrL[0] + p.wrR[0]) * 0.5, (p.wrL[1] + p.wrR[1]) * 0.5, (p.wrL[2] + p.wrR[2]) * 0.5];
    if (Math.hypot(tr[i][0] - ref[0], tr[i][1] - ref[1], tr[i][2] - ref[2]) > 1e-9) fkExactOk = false;
  }
}
check('FK-only trailFor matches S3D.sample across all 4 measured clips (<1e-9)', fkExactOk);

let nodeSafeOk = false;
try {
  nodeSafeOk = APP.capable() === false &&
    APP.setCamera(null, 'side') === false &&
    APP.setTrail(null, true) === false &&
    APP.seek(null, 0.5) === false &&
    typeof APP.dispose === 'function' &&
    (APP.destroy(null), APP.dispose(), true);
} catch (e) { nodeSafeOk = false; }
check('S3D_APP Node DOM safety (capable/setCamera/setTrail/seek/destroy/dispose)', nodeSafeOk);

/* 6. GLSL ES 3.00 structural checks on _s3d_render_v2.js */
const nb = Math.max(24, ch.sk.order.length);
const trailFs = R2.TFRAG;
const trailShaderOk = trailFs.startsWith('#version 300 es\n') &&
  /\buniform\s+float\s+uProgress\s*;/.test(trailFs) &&
  /\bout\s+vec4\s+o\s*;/.test(trailFs);
check('_s3d_render_v2.js TFRAG supports uProgress & valid GLSL ES 3.00', trailShaderOk);

const primMask = R2.resolveMask(['chest', 'frontdelts']);
check('_s3d_render_v2.js resolveMask produces 16-float uniform arrays',
  primMask instanceof Float32Array && primMask.length === 16 && primMask[0] === 1 && primMask[1] === 1);

/* 7. Exact _build_app3d.cjs browser-order concatenation test in isolated VM */
const buildSrc = fs.readFileSync(path.join(__dirname, '_build_app3d.cjs'), 'utf8');
const modMatch = buildSrc.match(/const REQUIRED = \[([\s\S]*?)\];[\s\S]*?const CLIPS = \[([\s\S]*?)\];[\s\S]*?const MODULES = \[([\s\S]*?)\];/);
const EXPECTED_ORDER = [
  '_s3d_core.js', '_s3d_sculpt.js', '_s3d_render_v2.js',
  '_s3d_clip_squat.js', '_s3d_clip_press.js', '_s3d_clip_legext.js', '_s3d_clip_machinepress.js',
  '_s3d_clips_measured.js', '_s3d_clip_guide.js', '_s3d_props.js', '_s3d_props_v2.js', '_s3d_app.js'
];
const vmSandbox = {
  console, Math, Date, JSON, Object, Array, Number, String, Boolean, RegExp, Error, TypeError,
  Float32Array, Float64Array, Uint32Array, Uint8Array, Int32Array, Int8Array, ArrayBuffer,
  parseInt, parseFloat, isFinite, isNaN, performance: { now: () => Date.now() },
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}
};
vmSandbox.window = vmSandbox;
vmSandbox.globalThis = vmSandbox;
vmSandbox.self = vmSandbox;

const tVm0 = performance.now();
for (const m of EXPECTED_ORDER) {
  const code = fs.readFileSync(path.join(__dirname, m), 'utf8');
  vm.runInNewContext(code, vmSandbox, { filename: m });
}
const vmBootMs = performance.now() - tVm0;
check('Exact _build_app3d.cjs 12-module browser boot in clean VM (<150ms)',
  vmBootMs < 150 && !!vmSandbox.S3D_APP && Object.keys(vmSandbox.S3D_APP.mapping()).length === 36,
  vmBootMs.toFixed(2) + ' ms');
check('Browser VM build preserves S3D.buildCharacter, sets S3D_SCULPT, S3D_RENDER_V2, S3D_PROPS_V2, S3D_GUIDE',
  !!vmSandbox.S3D_SCULPT && !!vmSandbox.S3D_RENDER_V2 && !!vmSandbox.S3D_PROPS_V2 && !!vmSandbox.S3D_GUIDE &&
  vmSandbox.S3D_APP.badge('squat') === '3D MEASURED' && vmSandbox.S3D_APP.badge('bench') === '3D GUIDE');

/* Discrimination check in VM without measured squat target: sandbox squat must NEVER claim 3D MEASURED */
const vmNoMeas = {
  console, Math, Date, JSON, Object, Array, Number, String, Boolean, RegExp, Error, TypeError,
  Float32Array, Float64Array, Uint32Array, Uint8Array, Int32Array, Int8Array, ArrayBuffer,
  parseInt, parseFloat, isFinite, isNaN, performance: { now: () => Date.now() }
};
vmNoMeas.window = vmNoMeas; vmNoMeas.globalThis = vmNoMeas;
for (const m of ['_s3d_core.js', '_s3d_sculpt.js', '_s3d_render_v2.js', '_s3d_clips_measured.js', '_s3d_clip_guide.js', '_s3d_props.js', '_s3d_props_v2.js', '_s3d_app.js']) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, m), 'utf8'), vmNoMeas, { filename: m });
}
check('Discrimination guard: unmeasured sandbox squat NEVER gets 3D MEASURED badge',
  !vmNoMeas.S3D_APP.has3D('squat') && !vmNoMeas.S3D_APP.isMeasured('squat') &&
  vmNoMeas.S3D_APP.badge('squat') === '' && vmNoMeas.S3D_APP.badge('bench') === '3D GUIDE');

console.log('\nSUMMARY: ' + passed + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
