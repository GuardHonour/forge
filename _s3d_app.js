/* _s3d_app.js — FORGE's in-app 3D technique view (Phase 3: sculpted mannequin + 36 movements).
   Inlined into index.html by _build_app3d.cjs. Consumes:
     window.S3D           — _s3d_core.js, the rigged-character engine
     window.S3D_SCULPT    — _s3d_sculpt.js, sculpted athletic mesh + 13-zone VLM muscles
     window.S3D_RENDER_V2 — _s3d_render_v2.js, studio WebGL2 renderer (falls back to S3D_RENDER)
     window.S3D_MEASURED  — _s3d_clips_measured.js, 4 video-measured clips
     window.S3D_GUIDE     — _s3d_clip_guide.js, 32 biomechanically authored 3D guide clips
     window.S3D_PROPS_V2  — _s3d_props_v2.js, equipment props (falls back to S3D_PROPS)

   Honest provenance contract:
   - Only the 4 clips whose joint angles were measured from licensed reference video
     (`squat`, `ohp`, `legext`, `machine-press`, gated on M.TARGETS[clip]) carry `'3D MEASURED'`
     and `Measured from <source> · <licence>`.
   - The 32 authored biomechanical lifts (gated on S3D_GUIDE.GUIDE[clip] + S3D.CLIPS[clip])
     carry `'3D GUIDE'` and `'Biomechanical 3D guide · 3.14s tempo · drag to orbit, pinch to zoom'`.
   - Runs cleanly in both browser (window.S3D_APP) and Node (module.exports) with zero DOM
     calls at module load time.
*/
(function (root, factory) {
  var api = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && api) root.S3D_APP = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var isNode = typeof require === 'function' && typeof module !== 'undefined' && module.exports;
  var S3D = (root && root.S3D) || null;
  var SC = (root && root.S3D_SCULPT) || null;
  var R = (root && (root.S3D_RENDER_V2 || root.S3D_RENDER)) || null;
  var M = (root && root.S3D_MEASURED) || null;
  var GD = (root && root.S3D_GUIDE) || (S3D && S3D.GUIDE ? { GUIDE: S3D.GUIDE } : null);
  var PR = (root && (root.S3D_PROPS_V2 || root.S3D_PROPS)) || null;

  if (isNode) {
    if (!S3D) { try { S3D = require('./_s3d_core.js'); } catch (e) {} }
    if (!SC) { try { SC = require('./_s3d_sculpt.js'); } catch (e) {} }
    if (!R) { try { R = require('./_s3d_render_v2.js'); } catch (e) {} }
    if (!M) { try { M = require('./_s3d_clips_measured.js'); } catch (e) {} }
    if (!GD && S3D && S3D.GUIDE) GD = { GUIDE: S3D.GUIDE };
    if (!GD) { try { GD = require('./_s3d_clip_guide.js'); } catch (e) {} }
    if (!PR) {
      try { require('./_s3d_props.js'); } catch (e) {}
      try { PR = require('./_s3d_props_v2.js'); } catch (e) {}
    }
  }

  if (!S3D || !R) return null;

  var MEASURED_FOR_EX = {
    'squat': 'squat',
    'ohp': 'press',
    'legext': 'legext',
    'machine-press': 'machinepress'
  };

  var GUIDE_FOR_EX = {
    'bench': 'bench',
    'db-bench': 'db-bench',
    'incline-bench': 'incline-bench',
    'incline-db': 'incline-db',
    'cable-fly': 'cable-fly',
    'deadlift': 'deadlift',
    'rdl': 'rdl',
    'pullup': 'pullup',
    'chinup': 'chinup',
    'row': 'row',
    'db-row': 'db-row',
    'pulldown': 'pulldown',
    'cablerow': 'cablerow',
    'facepull': 'facepull',
    'db-ohp': 'db-ohp',
    'arnold-press': 'arnold-press',
    'lateral': 'lateral',
    'curl': 'curl',
    'hammer': 'hammer',
    'pushdown': 'pushdown',
    'skull': 'skull',
    'db-ext': 'db-ext',
    'front-squat': 'front-squat',
    'sumo-deadlift': 'sumo-deadlift',
    'legpress': 'legpress',
    'legcurl': 'legcurl',
    'calf': 'calf',
    'hlr': 'hlr',
    'dip': 'dip',
    'pushup': 'pushup',
    'hipthrust': 'hipthrust',
    'bulgarian': 'bulgarian'
  };

  var MEASURED_CUES = {
    'squat': [
      'Sit back between your hips, knees tracking toes, lower under control',
      'Pause cleanly at depth with ribs braced and midfoot planted',
      'Drive the floor away evenly through midfoot and stand tall',
      'Lock hips and knees softly at top, reset breath before next rep'
    ],
    'ohp': [
      'Lower the bar under control to collarbone level, forearms vertical',
      'Brief pause at the rack with glutes and abs braced tight',
      'Press straight overhead, tucking chin then pushing head through',
      'Finish stacked over midfoot with shoulders active at lockout'
    ],
    'legext': [
      'Lower the shin pad smoothly without letting the stack slam',
      'Hold deep knee bend briefly with hips anchored to the pad',
      'Extend knees smoothly through the full arc to squeeze quads',
      'Pause for a beat at top extension before lowering again'
    ],
    'machine-press': [
      'Control handles back toward mid-chest, elbows ~45 deg below shoulders',
      'Brief stretch pause at bottom while keeping shoulder blades pinned',
      'Press handles forward smoothly without shrugging shoulders',
      'Pause just short of harsh elbow snap at top extension'
    ]
  };

  var MEASURED_MUSCLES = {
    'squat': { p: ['quads', 'glutes'], s: ['abs'] },
    'ohp': { p: ['frontdelts', 'sidedelts'], s: ['triceps', 'abs'] },
    'legext': { p: ['quads'], s: [] },
    'machine-press': { p: ['chest'], s: ['triceps'] }
  };

  var VLM_KEYS = [
    'chest', 'frontdelts', 'sidedelts', 'reardelts',
    'biceps', 'triceps', 'lats', 'midback',
    'quads', 'hams', 'glutes', 'calves', 'abs'
  ];
  var VLM_SET = {};
  for (var vi = 0; vi < VLM_KEYS.length; vi++) VLM_SET[VLM_KEYS[vi]] = 1;

  var PRESET_NAMES = ['3/4', 'side', 'front', 'rear'];
  var DEFAULT_34_CAM = { yaw: 34, pitch: 10, dist: 390 };
  var OVERHEAD_EX = {
    'ohp': 1, 'db-ohp': 1, 'arnold-press': 1, 'db-ext': 1,
    'pullup': 1, 'chinup': 1, 'pulldown': 1, 'hlr': 1
  };
  var TEMPO_CYCLE_MS = 3140;
  var PHASE_DUR_S = 3.14;

  var _ch = null, _geo = null, _props = null, _gl3 = null;
  var _pool = null, _activeEl = null, _trails = {};

  function distScaleFor(id) {
    return OVERHEAD_EX[id] ? 0.96 : 0.90;
  }

  function scaledDistFor(id, rawDist) {
    var minD = OVERHEAD_EX[id] ? 360 : 320;
    return Math.max(minD, Math.round(rawDist * distScaleFor(id)));
  }

  function computeStageSize(el) {
    var rect = null;
    try { if (el && typeof el.getBoundingClientRect === 'function') rect = el.getBoundingClientRect(); } catch (e) {}
    var rawW = (rect && rect.width > 0 ? rect.width : (el && el.clientWidth)) || 300;
    var cssW = Math.max(200, Math.min(400, rawW - 12));
    var cssH = Math.round(Math.min(260, cssW * 3 / 4));
    cssW = Math.round(Math.min(cssW, cssH * 4 / 3));
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    return { cssW: cssW, cssH: cssH, pw: Math.round(cssW * dpr), ph: Math.round(cssH * dpr) };
  }

  function isDocHidden() {
    return typeof document !== 'undefined' && document && document.visibilityState === 'hidden';
  }

  function character() {
    if (!_ch) {
      if (SC && typeof SC.buildCharacter === 'function' && typeof SC.packGeometry === 'function') {
        _ch = SC.buildCharacter({ s3d: S3D });
        _geo = SC.packGeometry(_ch);
      } else {
        _ch = S3D.buildCharacter();
        _geo = S3D.packGeometry(_ch);
      }
      _props = PR ? PR.build(_ch) : null;
    }
    return _ch;
  }

  function propsFor(ev, clipName) {
    if (!PR || !_props) return [];
    try { return PR.frame(_props, _ch, S3D, ev, clipName, S3D.sample) || []; }
    catch (e) { return []; }
  }

  function guideMap() {
    return (GD && GD.GUIDE) || (S3D && S3D.GUIDE) || null;
  }

  function measuredClipFor(id) {
    var n = MEASURED_FOR_EX[id];
    if (!n || !S3D.CLIPS || !S3D.CLIPS[n]) return null;
    /* Only a clip that records its measured targets counts as 3D MEASURED. */
    if (!M || !M.TARGETS || !M.TARGETS[n]) return null;
    return n;
  }

  function guideClipFor(id) {
    var n = GUIDE_FOR_EX[id];
    if (!n || !S3D.CLIPS || !S3D.CLIPS[n]) return null;
    var gm = guideMap();
    if (!gm || !gm[n]) return null;
    return n;
  }

  function clipFor(id) {
    return measuredClipFor(id) || guideClipFor(id);
  }
  function isMeasured(id) { return !!measuredClipFor(id); }
  function isGuide(id) { return !measuredClipFor(id) && !!guideClipFor(id); }
  function has3D(id) { return !!clipFor(id); }

  function badge(id) {
    if (measuredClipFor(id)) return '3D MEASURED';
    if (guideClipFor(id)) return '3D GUIDE';
    return '';
  }

  function capable() {
    if (_gl3 === null) {
      try {
        if (typeof document === 'undefined' || !document || !document.createElement) {
          _gl3 = false;
        } else {
          var c = document.createElement('canvas');
          c.width = 1; c.height = 1;
          var gl = c && c.getContext && c.getContext('webgl2');
          _gl3 = !!(gl && typeof gl.createProgram === 'function' && (!gl.isContextLost || !gl.isContextLost()));
          if (gl && gl.getExtension) {
            try {
              var lose = gl.getExtension('webgl_lose_context');
              if (lose) lose.loseContext();
            } catch (e2) {}
          }
        }
      } catch (e) { _gl3 = false; }
    }
    return _gl3;
  }

  function provenance(id) {
    var mName = measuredClipFor(id);
    if (mName) {
      var t = (M && M.TARGETS && M.TARGETS[mName]) || null;
      if (!t) return 'Measured reference \u2014 source not recorded';
      var src = t.source || t.title || 'source not recorded';
      var lic = t.licence || '';
      return 'Measured from ' + src + (lic ? ' \u00b7 ' + lic : ' \u00b7 licence not recorded');
    }
    if (guideClipFor(id)) {
      return 'Biomechanical 3D guide \u00b7 3.14s tempo \u00b7 drag to orbit, pinch to zoom';
    }
    return '';
  }

  function phaseAligned(id) {
    var name = clipFor(id);
    var clip = name && S3D.CLIPS[name];
    return !!clip && Math.abs(clip.duration - PHASE_DUR_S) < 1e-6;
  }

  function cuesFor(id) {
    if (measuredClipFor(id) && MEASURED_CUES[id]) return MEASURED_CUES[id].slice();
    var gName = guideClipFor(id), gm = guideMap();
    if (gName && gm && gm[gName] && Array.isArray(gm[gName].cues)) {
      return gm[gName].cues.slice();
    }
    return [];
  }

  function presets() {
    return PRESET_NAMES.slice();
  }

  function defaultCamFor(id, clipName) {
    var gm = guideMap();
    var meta = gm && gm[clipName];
    if (isGuide(id) && meta && meta.camera &&
        isFinite(meta.camera.yaw) && isFinite(meta.camera.pitch) && isFinite(meta.camera.dist)) {
      return { yaw: meta.camera.yaw, pitch: meta.camera.pitch, dist: scaledDistFor(id, meta.camera.dist) };
    }
    return { yaw: DEFAULT_34_CAM.yaw, pitch: DEFAULT_34_CAM.pitch, dist: scaledDistFor(id, DEFAULT_34_CAM.dist) };
  }

  function parseAccentRgb(raw) {
    var fallback = [0.796, 0.953, 0.227];
    if (!raw) return fallback;
    if (Array.isArray(raw) && raw.length >= 3) {
      var ar = +raw[0], ag = +raw[1], ab = +raw[2];
      if (isFinite(ar) && isFinite(ag) && isFinite(ab)) return [ar, ag, ab];
    }
    var s = String(raw).trim();
    if (s.charAt(0) === '#') {
      var h = s.slice(1);
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      if (/^[0-9a-fA-F]{6}$/.test(h)) {
        return [
          parseInt(h.slice(0, 2), 16) / 255,
          parseInt(h.slice(2, 4), 16) / 255,
          parseInt(h.slice(4, 6), 16) / 255
        ];
      }
    }
    var m = s.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i);
    if (m) {
      return [
        Math.max(0, Math.min(1, +m[1] / 255)),
        Math.max(0, Math.min(1, +m[2] / 255)),
        Math.max(0, Math.min(1, +m[3] / 255))
      ];
    }
    return fallback;
  }

  function readAccentRgb(env) {
    var raw = '';
    try {
      if (env && env.accent) raw = typeof env.accent === 'function' ? env.accent() : env.accent;
    } catch (e) {}
    if (!raw && typeof document !== 'undefined' && document && document.documentElement && typeof getComputedStyle === 'function') {
      try { raw = getComputedStyle(document.documentElement).getPropertyValue('--volt'); } catch (e) {}
    }
    return parseAccentRgb(raw);
  }

  function filterVlm(arr) {
    var out = [];
    if (!Array.isArray(arr)) return out;
    for (var i = 0; i < arr.length; i++) {
      var k = String(arr[i] || '').toLowerCase();
      if (VLM_SET[k] && out.indexOf(k) < 0) out.push(k);
    }
    return out;
  }

  function resolveMasks(id, clipName, env) {
    var pList = [], sList = [];
    if (env && env.muscles && (Array.isArray(env.muscles.p) || Array.isArray(env.muscles.s))) {
      pList = filterVlm(env.muscles.p);
      sList = filterVlm(env.muscles.s);
    }
    if (!pList.length && !sList.length) {
      var gm = guideMap();
      var meta = gm && gm[clipName];
      if (meta && (Array.isArray(meta.primaryMuscles) || Array.isArray(meta.muscles))) {
        pList = filterVlm(meta.primaryMuscles || meta.muscles);
        sList = filterVlm(meta.secondaryMuscles || []);
      } else if (MEASURED_MUSCLES[id]) {
        pList = MEASURED_MUSCLES[id].p.slice();
        sList = MEASURED_MUSCLES[id].s.slice();
      }
    }
    if (typeof R.resolveMask === 'function') {
      return {
        primary: R.resolveMask(pList),
        secondary: R.resolveMask(sList)
      };
    }
    return { primary: null, secondary: null };
  }

  function smooth01(f) {
    var x = f < 0 ? 0 : (f > 1 ? 1 : f);
    return x * x * (3 - 2 * x);
  }

  /* Smooth muscle tension across the 3.14s tempo:
     - 0.00..0.48 (lowering): soft 0.38..0.55
     - 0.48..0.58 (hold): 0.55..0.62
     - 0.58..0.90 (concentric drive): pulses smoothly up to 1.00, easing to 0.52
     - 0.90..1.00 (top hold): 0.52..0.38 */
  function activationAt(t) {
    var u = ((Number(t) || 0) % 1 + 1) % 1;
    if (u <= 0.48) return 0.38 + 0.17 * smooth01(u / 0.48);
    if (u <= 0.58) return 0.55 + 0.07 * smooth01((u - 0.48) / 0.10);
    if (u <= 0.90) {
      var f = (u - 0.58) / 0.32;
      var s = Math.sin(Math.PI * f);
      return (0.62 - 0.10 * f) + 0.43 * s * s;
    }
    return 0.52 - 0.14 * smooth01((u - 0.90) / 0.10);
  }

  var QID = [0, 0, 0, 1];
  function sampleFkOnly(sk, clip, time) {
    var dur = clip.duration;
    var t = clip.loop ? ((time % dur) + dur) % dur : S3D.clamp(time, 0, dur);
    var keys = clip.keys, k0 = keys[0], k1 = keys[keys.length - 1];
    for (var i = 0; i < keys.length - 1; i++) {
      if (t >= keys[i].t && t <= keys[i + 1].t) { k0 = keys[i]; k1 = keys[i + 1]; break; }
    }
    var span = Math.max(1e-6, k1.t - k0.t);
    var f = S3D.clamp((t - k0.t) / span, 0, 1);
    f = f * f * (3 - 2 * f);
    var q = {}, n;
    var p0 = k0.p || {}, p1 = k1.p || {};
    for (n in p0) {
      var qa = p0[n] || QID, qb = p1[n] || QID;
      q[n] = (qa === qb) ? qa : S3D.qSlerp(qa, qb, f);
    }
    for (n in p1) {
      if (q[n] === undefined) q[n] = S3D.qSlerp(QID, p1[n] || QID, f);
    }
    var r0 = k0.root || [0, 0, 0], r1 = k1.root || [0, 0, 0];
    var rootPos = (r0[0] === r1[0] && r0[1] === r1[1] && r0[2] === r1[2]) ? r0 : S3D.lerpV(r0, r1, f);
    var W = S3D.fk(sk, q, rootPos);
    if (k0.ik && k1.ik) {
      var ikName;
      for (ikName in k0.ik) {
        var a = k0.ik[ikName], b = k1.ik[ikName];
        if (!a || !b) continue;
        S3D.ikTwoBone(sk, ikName, S3D.lerpV(a.t, b.t, f), S3D.lerpV(a.pole || [0, 0, 1], b.pole || [0, 0, 1], f), q, W);
      }
      W = S3D.fk(sk, q, rootPos);
    }
    return W.p;
  }

  function sampleJointTrail(ch, clipName, frames, pickFn) {
    var clip = S3D.CLIPS[clipName];
    if (!clip) return [];
    var n = frames || 48;
    var pts = [];
    for (var i = 0; i < n; i++) {
      var tm = clip.duration * i / (n - 1);
      var p = sampleFkOnly(ch.sk, clip, tm);
      pts.push(pickFn(p));
    }
    return pts;
  }

  function trailFor(id, frames) {
    var clipName = clipFor(id);
    if (!clipName) return [];
    var n = frames || 48;
    var key = id + ':' + clipName + ':' + n;
    if (_trails[key]) return _trails[key];
    var ch = character();
    var pts;
    if (isGuide(id) && GD && typeof GD.trailPoints === 'function') {
      pts = GD.trailPoints(ch, clipName, n, S3D);
    } else if (clipName === 'legext') {
      pts = sampleJointTrail(ch, clipName, n, function (p) {
        return [(p.ankleL[0] + p.ankleR[0]) * 0.5, (p.ankleL[1] + p.ankleR[1]) * 0.5, (p.ankleL[2] + p.ankleR[2]) * 0.5];
      });
    } else {
      pts = sampleJointTrail(ch, clipName, n, function (p) {
        return [(p.wrL[0] + p.wrR[0]) * 0.5, (p.wrL[1] + p.wrR[1]) * 0.5, (p.wrL[2] + p.wrR[2]) * 0.5];
      });
    }
    _trails[key] = pts;
    return pts;
  }

  function trailPayloadFor(id, clipName, frames) {
    var pts = trailFor(id, frames || 48);
    var gm = guideMap(), meta = gm && gm[clipName];
    if (isGuide(id) && meta && meta.anchor && meta.anchor.type === 'wrL+wrR') {
      var n = frames || 48;
      var rKey = id + ':' + clipName + ':R:' + n;
      if (!_trails[rKey]) {
        var ch = character();
        _trails[rKey] = sampleJointTrail(ch, clipName, n, function (p) { return p.wrR.slice(); });
      }
      return [pts, _trails[rKey]];
    }
    return pts;
  }

  /* ------------------------------------------------------------------ view lifecycle */
  function cancelLoop(el) {
    if (el && el.__raf) { cancelAnimationFrame(el.__raf); el.__raf = 0; }
    if (el && el.__s3d) el.__s3d.lastTs = null;
  }

  function needsLoop(st) {
    if (!st || isDocHidden()) return false;
    var playing = false;
    try { playing = !!st.isPlaying(); } catch (e) {}
    return (playing && !st.stillMode) || !!st.drag || st.pinchDist > 0 || !!st.camLerping;
  }

  function ensureLoop(el) {
    if (!el || !el.__s3d || _activeEl !== el) return false;
    var st = el.__s3d;
    if (!needsLoop(st)) { cancelLoop(el); return false; }
    if (!el.__raf && st.frame) {
      st.lastTs = null;
      el.__raf = requestAnimationFrame(st.frame);
    }
    return true;
  }

  function syncLoop(el) {
    var target = el || _activeEl;
    if (!target || !target.__s3d) return false;
    return ensureLoop(target);
  }

  function setPlaying(el, on) {
    var target = el || _activeEl;
    if (!target || !target.__s3d) return false;
    var st = target.__s3d;
    if (typeof on === 'boolean') st.playingOverride = on;
    else st.playingOverride = null;
    if (needsLoop(st)) ensureLoop(target);
    else cancelLoop(target);
    return true;
  }

  function destroy(el) {
    if (!el) return;
    cancelLoop(el);
    if (el.__s3d && el.__s3d.cleanup) {
      try { el.__s3d.cleanup(); } catch (e) {}
      el.__s3d.cleanup = null;
    }
    if (_pool && _pool.unbind) {
      try { _pool.unbind(); } catch (e) {}
      _pool.unbind = null;
    }
    var cv = (el.__s3d && el.__s3d.canvas) || (_pool && _pool.canvas);
    if (cv && cv.parentNode === el) {
      try { el.removeChild(cv); } catch (e) {}
    }
    if (_activeEl === el) _activeEl = null;
    if (el.__s3d) el.__s3d = null;
    el.innerHTML = '';
  }

  function dispose() {
    if (_activeEl) destroy(_activeEl);
    var p = _pool;
    _pool = null;
    var c = p && p.canvas;
    if (p && p.unbind) { try { p.unbind(); } catch (e) {} }
    try {
      var gl = (p && p.ctx && p.ctx.gl) || (c && c.getContext && c.getContext('webgl2'));
      var lose = gl && gl.getExtension && gl.getExtension('webgl_lose_context');
      if (lose) lose.loseContext();
    } catch (e) {}
    _gl3 = null;
  }

  function setCamera(el, preset) {
    if (!el || !el.__s3d) return false;
    var st = el.__s3d;
    var target = null;
    if (preset === '3/4' || preset === 'default') target = st.defaultCam;
    else if (preset === 'side') target = { yaw: 88, pitch: 6, dist: scaledDistFor(st.id, 380) };
    else if (preset === 'front') target = { yaw: 0, pitch: 8, dist: scaledDistFor(st.id, 385) };
    else if (preset === 'rear') target = { yaw: 180, pitch: 10, dist: scaledDistFor(st.id, 390) };
    if (!target) return false;
    st.targetYaw = target.yaw;
    st.targetPitch = target.pitch;
    st.targetDist = target.dist;
    st.preset = preset === 'default' ? '3/4' : preset;
    st.camLerping = true;
    /* Step partway immediately so even single-frame / paused captures reflect the move. */
    var dy = ((st.targetYaw - st.yaw + 540) % 360) - 180;
    st.yaw += dy * 0.35;
    st.pitch += (st.targetPitch - st.pitch) * 0.35;
    st.dist += (st.targetDist - st.dist) * 0.35;
    if (st.drawNow) st.drawNow();
    ensureLoop(el);
    return true;
  }

  function setTrail(el, on) {
    if (!el || !el.__s3d) return false;
    el.__s3d.trail = !!on;
    if (el.__s3d.drawNow) el.__s3d.drawNow();
    return true;
  }

  function seek(el, t) {
    if (!el || !el.__s3d) return false;
    var u = Number(t);
    if (!isFinite(u)) u = 0;
    u = ((u % 1) + 1) % 1;
    el.__t = u;
    if (el.__s3d.drawNow) el.__s3d.drawNow();
    if (el.__s3d.onFrame) {
      try { el.__s3d.onFrame(el.__t); } catch (e) {}
    }
    if (!needsLoop(el.__s3d)) cancelLoop(el);
    return true;
  }

  function bindCanvasControls(canvas, el, st) {
    var ptrs = {};
    var lastTapTs = 0, lastTapX = 0, lastTapY = 0;
    function activeIds() { return Object.keys(ptrs); }

    var onDown = function (e) {
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      }
      var ids = activeIds();
      if (ids.length === 1) {
        var now = Date.now();
        if (now - lastTapTs < 300 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 28) {
          setCamera(el, '3/4');
          lastTapTs = 0;
        } else {
          lastTapTs = now; lastTapX = e.clientX; lastTapY = e.clientY;
        }
        st.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        st.pinchDist = 0;
        st.camLerping = false;
        ensureLoop(el);
      } else if (ids.length >= 2) {
        var a = ptrs[ids[0]], b = ptrs[ids[1]];
        st.pinchDist = Math.hypot(b.x - a.x, b.y - a.y);
        st.drag = null;
        st.pinching = 1;
        st.camLerping = false;
        ensureLoop(el);
      }
    };

    var onMove = function (e) {
      if (!ptrs[e.pointerId]) return;
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = activeIds();
      if (ids.length >= 2) {
        var a = ptrs[ids[0]], b = ptrs[ids[1]];
        var d = Math.hypot(b.x - a.x, b.y - a.y);
        if (st.pinchDist > 1 && d > 1) {
          st.dist = Math.max(180, Math.min(680, st.dist * (st.pinchDist / d)));
          st.interacted = true;
          ensureLoop(el);
        }
        st.pinchDist = d;
        st.pinched = 1;
      } else if (st.drag && st.drag.id === e.pointerId) {
        st.yaw += (e.clientX - st.drag.x) * 0.55;
        st.pitch = Math.max(-70, Math.min(80, st.pitch + (e.clientY - st.drag.y) * 0.35));
        st.drag.x = e.clientX;
        st.drag.y = e.clientY;
        st.interacted = true;
        ensureLoop(el);
      }
    };

    var onRelease = function (e) {
      delete ptrs[e.pointerId];
      var ids = activeIds();
      if (ids.length === 1) {
        var rem = ptrs[ids[0]];
        st.drag = { id: +ids[0], x: rem.x, y: rem.y };
        st.pinchDist = 0;
        st.pinching = 0;
      } else if (!ids.length) {
        st.drag = null;
        st.pinchDist = 0;
        st.pinching = 0;
        if (st.stillMode) {
          st.interacted = false;
          if (!st.camLerping) {
            if (st.drawNow) st.drawNow();
            cancelLoop(el);
          }
        } else if (!needsLoop(st)) {
          if (st.drawNow) st.drawNow();
          cancelLoop(el);
        }
      }
    };

    var onDbl = function (e) {
      e.preventDefault();
      setCamera(el, '3/4');
    };

    var onWheel = function (e) {
      e.preventDefault();
      st.camLerping = false;
      st.dist = Math.max(180, Math.min(680, st.dist + e.deltaY * 0.45));
      if (st.drawNow) st.drawNow();
      if (!needsLoop(st)) cancelLoop(el);
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onRelease);
    canvas.addEventListener('pointercancel', onRelease);
    canvas.addEventListener('dblclick', onDbl);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    return function unbind() {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onRelease);
      canvas.removeEventListener('pointercancel', onRelease);
      canvas.removeEventListener('dblclick', onDbl);
      canvas.removeEventListener('wheel', onWheel);
    };
  }

  function renderStillPair(ctx, canvas, ch, clip, clipName, st) {
    var a = S3D.sample(ch, clipName, 0), b = S3D.sample(ch, clipName, clip.duration * 0.5);
    var acc0 = st.accentRgb;
    var cell = Math.min(Math.floor(canvas.width / 2), canvas.height);
    var vx0 = Math.floor((canvas.width - cell * 2) / 2);
    var vy = Math.floor((canvas.height - cell) / 2);
    ctx.gl.clearColor(0.051, 0.059, 0.075, 1);
    ctx.gl.clear(ctx.gl.COLOR_BUFFER_BIT | ctx.gl.DEPTH_BUFFER_BIT);
    R.drawCell(ctx, vx0, vy, cell, a, R.camera('persp', 1, st.yaw, st.pitch, st.dist), {
      props: propsFor(a, clipName),
      primaryMask: st.primaryMask,
      secondaryMask: st.secondaryMask,
      activation: activationAt(0),
      accentRgb: acc0,
      accent: acc0,
      trail: st.trail ? st.trailPts : null,
      trailProgress: 0
    });
    R.drawCell(ctx, vx0 + cell, vy, cell, b, R.camera('persp', 1, st.yaw, st.pitch, st.dist), {
      props: propsFor(b, clipName),
      primaryMask: st.primaryMask,
      secondaryMask: st.secondaryMask,
      activation: activationAt(0.5),
      accentRgb: acc0,
      accent: acc0,
      trail: st.trail ? st.trailPts : null,
      trailProgress: 0.5
    });
  }

  function start(el, id, env) {
    if (!el || !has3D(id) || !capable()) return false;
    if (_activeEl && _activeEl !== el) destroy(_activeEl);
    destroy(el);
    env = env || {};
    var envPlaying = env.playing || function () { return true; };
    var prefersStill = env.reduced || function () {
      try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
      catch (e) { return false; }
    };
    var onFrame = env.onFrame || function () {};

    var clipName = clipFor(id), clip = S3D.CLIPS[clipName], ch = character();
    var sz = computeStageSize(el);

    var canvas, ctx;
    var lost = !!(_pool && _pool.ctx && _pool.ctx.gl && _pool.ctx.gl.isContextLost && _pool.ctx.gl.isContextLost());
    if (lost) _pool = null;

    var canReuse = !!(_pool && _pool.renderer === R && _pool.ctx && _pool.ctx.gl);
    if (canReuse) {
      canvas = _pool.canvas;
      ctx = _pool.ctx;
      if (_pool.unbind) {
        try { _pool.unbind(); } catch (e) {}
        _pool.unbind = null;
      }
      if (canvas.width !== sz.pw || canvas.height !== sz.ph) {
        canvas.width = sz.pw;
        canvas.height = sz.ph;
      }
    } else {
      canvas = document.createElement('canvas');
      canvas.width = sz.pw;
      canvas.height = sz.ph;
      canvas.style.width = '100%';
      canvas.style.maxWidth = '347px';
      canvas.style.height = 'auto';
      canvas.style.maxHeight = '260px';
      canvas.style.aspectRatio = '4 / 3';
      canvas.style.margin = '0 auto';
      canvas.style.display = 'block';
      canvas.style.borderRadius = '12px';
      canvas.style.touchAction = 'none';
      canvas.setAttribute('role', 'img');
      try { ctx = R.makeCtx(canvas, ch, _geo); }
      catch (e) { _pool = null; destroy(el); el.innerHTML = ''; return false; }
      _pool = { canvas: canvas, ctx: ctx, renderer: R, unbind: null };
    }
    canvas.setAttribute('aria-label', isMeasured(id)
      ? 'Three-dimensional technique demonstration, measured from reference video'
      : 'Three-dimensional biomechanical technique guide');
    el.appendChild(canvas);

    var defCam = defaultCamFor(id, clipName);
    var masks = resolveMasks(id, clipName, env);
    var trailPayload = trailPayloadFor(id, clipName, 48);
    var trailDefault = env.trail !== undefined ? !!(typeof env.trail === 'function' ? env.trail() : env.trail) : true;
    var still = !!prefersStill();

    var st = el.__s3d = {
      ctx: ctx, canvas: canvas, clip: clipName, id: id,
      defaultCam: defCam,
      yaw: defCam.yaw, pitch: defCam.pitch, dist: defCam.dist,
      targetYaw: defCam.yaw, targetPitch: defCam.pitch, targetDist: defCam.dist,
      preset: '3/4', camLerping: false,
      drag: null, pinchDist: 0, pinching: 0, pinched: 0,
      trail: trailDefault,
      trailPts: trailPayload,
      primaryMask: masks.primary,
      secondaryMask: masks.secondary,
      accentRgb: readAccentRgb(env),
      stillMode: still,
      interacted: false,
      playingOverride: null,
      lastTs: null,
      onFrame: onFrame,
      drawNow: null,
      frame: null,
      isPlaying: null,
      cleanup: null
    };

    st.isPlaying = function () {
      if (st.playingOverride !== null) return st.playingOverride;
      return !!envPlaying();
    };

    var refreshAccent = function () {
      st.accentRgb = readAccentRgb(env);
      if (st.drawNow && !needsLoop(st)) {
        if (st.stillMode) renderStillPair(ctx, canvas, ch, clip, clipName, st);
        else st.drawNow();
      }
    };

    var drawNow = function () {
      var u = el.__t || 0;
      var ev = S3D.sample(ch, clipName, u * clip.duration);
      var cam = R.camera('persp', canvas.width / canvas.height, st.yaw, st.pitch, st.dist);
      var accentRgb = st.accentRgb;
      R.draw(ctx, ev, cam, {
        skeleton: !!st.skeleton,
        props: propsFor(ev, clipName),
        primaryMask: st.primaryMask,
        secondaryMask: st.secondaryMask,
        activation: activationAt(u),
        accentRgb: accentRgb,
        accent: accentRgb,
        trail: st.trail ? st.trailPts : null,
        trailProgress: u
      });
    };
    st.drawNow = drawNow;

    var frame = function (ts) {
      el.__raf = 0;
      if (_activeEl !== el || el.__s3d !== st || isDocHidden()) {
        st.lastTs = null;
        return;
      }
      if (st.lastTs === null) st.lastTs = ts;
      var dt = Math.max(0, Math.min(100, ts - st.lastTs));
      st.lastTs = ts;
      var speed = 1;
      try {
        var sp = typeof env.speed === 'function' ? env.speed() : env.speed;
        if (typeof sp === 'number' && isFinite(sp) && sp > 0) speed = sp;
      } catch (e) {}

      var playing = false;
      try { playing = !!st.isPlaying(); } catch (e) {}
      var advanced = false;
      if (playing && !st.stillMode) {
        el.__t = ((el.__t + dt * speed / TEMPO_CYCLE_MS) % 1 + 1) % 1;
        advanced = true;
      }

      var lerping = false;
      if (!st.drag && !st.pinchDist && st.camLerping) {
        lerping = true;
        var alpha = Math.min(1, Math.max(0.14, dt * 0.012));
        var dy = ((st.targetYaw - st.yaw + 540) % 360) - 180;
        var dp = st.targetPitch - st.pitch;
        var dd = st.targetDist - st.dist;
        st.yaw += dy * alpha;
        st.pitch += dp * alpha;
        st.dist += dd * alpha;
        if (Math.abs(dy) < 0.05 && Math.abs(dp) < 0.05 && Math.abs(dd) < 0.2) {
          st.yaw = st.targetYaw;
          st.pitch = st.targetPitch;
          st.dist = st.targetDist;
          st.camLerping = false;
        }
      }

      if (advanced || st.drag || st.pinchDist > 0 || lerping) {
        drawNow();
      }
      if (advanced) {
        try { onFrame(el.__t); } catch (e) {}
      }
      if (needsLoop(st)) {
        el.__raf = requestAnimationFrame(frame);
      } else {
        st.lastTs = null;
      }
    };
    st.frame = frame;

    _activeEl = el;
    _pool.unbind = bindCanvasControls(canvas, el, st);

    var cleanups = [];
    if (typeof document !== 'undefined' && document) {
      if (document.addEventListener) {
        var onVis = function () {
          if (isDocHidden()) cancelLoop(el);
          else ensureLoop(el);
        };
        document.addEventListener('visibilitychange', onVis);
        cleanups.push(function () { document.removeEventListener('visibilitychange', onVis); });
      }
      var playBtn = document.getElementById ? document.getElementById('demo-play') : null;
      if (playBtn && playBtn.addEventListener) {
        var onPlayClick = function () {
          st.playingOverride = null;
          setTimeout(function () {
            if (_activeEl === el && el.__s3d === st) syncLoop(el);
          }, 0);
        };
        playBtn.addEventListener('click', onPlayClick);
        cleanups.push(function () { playBtn.removeEventListener('click', onPlayClick); });
      }
      if (typeof MutationObserver === 'function' && document.documentElement) {
        var mo = new MutationObserver(refreshAccent);
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'] });
        cleanups.push(function () { mo.disconnect(); });
      }
    }
    var onResize = function () {
      if (_activeEl !== el || el.__s3d !== st || !el.isConnected) return;
      var nextSz = computeStageSize(el);
      if (canvas.width !== nextSz.pw || canvas.height !== nextSz.ph) {
        canvas.width = nextSz.pw;
        canvas.height = nextSz.ph;
        if (st.stillMode) renderStillPair(ctx, canvas, ch, clip, clipName, st);
        else drawNow();
      }
    };
    if (typeof ResizeObserver === 'function') {
      try {
        var ro = new ResizeObserver(onResize);
        ro.observe(el);
        cleanups.push(function () { ro.disconnect(); });
      } catch (e) {}
    } else if (root && root.addEventListener) {
      root.addEventListener('resize', onResize);
      cleanups.push(function () { root.removeEventListener('resize', onResize); });
    }
    st.cleanup = function () {
      for (var ci = 0; ci < cleanups.length; ci++) {
        try { cleanups[ci](); } catch (e) {}
      }
    };

    el.__id = id;
    el.__t = 0;

    try {
      if (still) {
        renderStillPair(ctx, canvas, ch, clip, clipName, st);
      } else {
        drawNow();
      }
    } catch (e) { destroy(el); return false; }

    ensureLoop(el);
    return true;
  }

  return {
    has3D: has3D,
    capable: capable,
    clipFor: clipFor,
    isMeasured: isMeasured,
    isGuide: isGuide,
    badge: badge,
    provenance: provenance,
    phaseAligned: phaseAligned,
    cuesFor: cuesFor,
    presets: presets,
    setCamera: setCamera,
    setTrail: setTrail,
    setPlaying: setPlaying,
    syncLoop: syncLoop,
    seek: seek,
    trailFor: trailFor,
    start: start,
    destroy: destroy,
    dispose: dispose,
    mapping: function () {
      var out = {};
      Object.keys(MEASURED_FOR_EX).forEach(function (k) { out[k] = MEASURED_FOR_EX[k]; });
      Object.keys(GUIDE_FOR_EX).forEach(function (k) { out[k] = GUIDE_FOR_EX[k]; });
      return out;
    }
  };
});
