/* _s3d_clip_guide.js — 16 biomechanically authored 3D Guide clips for FORGE Phase 2.
   Registers 16 core compound & isolation lifts onto S3D.CLIPS and stores
   separate "3D GUIDE" metadata onto S3D.GUIDE (never touching S3D.MEASURED,
   which remains strictly reserved for the 4 video-measured clips).

   Tempo contract (matches FORGE's 3140 ms cycle / 3.14 s duration):
     t = 0.00 : home  (shortened-muscle / top / lockout position)
     t = 1.50 : away  (lengthened-muscle / bottom / stretch position — end of phase 1)
     t = 1.82 : away  (pause/hold at lengthened extreme — end of phase 2)
     t = 2.82 : home  (concentric drive back to shortened extreme — end of phase 3)
     t = 3.14 : home  (top hold — end of phase 4)

   Performance: zero runtime grid solvers at module load; all poses are closed-form
   keyframe targets evaluated cleanly in < 10 ms at require time.
*/
(function (root, factory) {
  var S3D = (root && root.S3D) || null;
  if (!S3D && typeof require === 'function') {
    try { S3D = require('./_s3d_core.js'); } catch (e) { /* try global */ }
  }
  var api = factory(S3D);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.S3D_GUIDE = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (S3D) {
  'use strict';
  if (!S3D) throw new Error('clips_guide.js requires _s3d_core.js / global S3D');

  var qA = S3D.qA;
  var qMul = S3D.qMul;
  var qConj = S3D.qConj;
  var qRot = S3D.qRot;
  var both = S3D.both;
  var DURATION = 3.14;
  var TEMPO_KEYS = [0.00, 1.50, 1.82, 2.82, 3.14];

  /* Read skeleton rest offsets once (<0.2ms) so hip/root placement follows BONE. */
  var SK = S3D.buildSkeleton();
  var HIPS_Y = SK.rest.hips[1];    /* 71.8 */
  var ANKLE_Y = SK.rest.ankleL[1]; /* 9.0 */

  /* Helper: build symmetric leg IK with planted feet */
  function legsSym(ankleX, ankleY, ankleZ, poleX, poleY, poleZ, noLevel) {
    var l = { t: [ankleX, ankleY, ankleZ], pole: [poleX, poleY, poleZ] };
    var r = { t: [-ankleX, ankleY, ankleZ], pole: [-poleX, poleY, poleZ] };
    if (!noLevel) { l.level = 'toeL'; r.level = 'toeR'; }
    return { legL: l, legR: r };
  }

  /* Helper: build symmetric arm IK */
  function armsSym(wrist, pole) {
    return {
      armL: { t: [wrist[0], wrist[1], wrist[2]], pole: [pole[0], pole[1], pole[2]] },
      armR: { t: [-wrist[0], wrist[1], wrist[2]], pole: [-pole[0], pole[1], pole[2]] }
    };
  }

  function mergeIK(a, b) {
    var o = {};
    if (a) Object.keys(a).forEach(function (k) { o[k] = a[k]; });
    if (b) Object.keys(b).forEach(function (k) { o[k] = b[k]; });
    return o;
  }

  function make5Keys(homeKey, awayKey) {
    function cloneK(src, t) {
      var k = { t: t, p: src.p || {}, root: (src.root || [0, 0, 0]).slice() };
      if (src.ik) k.ik = src.ik;
      return k;
    }
    return [
      cloneK(homeKey, 0.00),
      cloneK(awayKey, 1.50),
      cloneK(awayKey, 1.82),
      cloneK(homeKey, 2.82),
      cloneK(homeKey, 3.14)
    ];
  }

  /* ============================================================================
     1. BENCH — Barbell Bench Press (supine on flat bench, ~45° elbow tuck)
     Bench top at y=30.5 -> hips at y=42.5 (torso back rests flush on pad).
     ============================================================================ */
  var BENCH_ROOT = [0, 42.5 - HIPS_Y, 0];
  var BENCH_TORSO = both({
    hips: qA([1, 0, 0], -90),
    spine: qA([1, 0, 0], -4),
    chest: qA([1, 0, 0], -4),
    neck: qA([1, 0, 0], 4),
    head: qA([1, 0, 0], 8)
  });
  var BENCH_LEGS = legsSym(14.0, ANKLE_Y, 34.0, 14.0, 38.0, 68.0);
  var BENCH_POLE = [34.0, 22.0, -14.0];
  var BENCH_HOME = { p: BENCH_TORSO, root: BENCH_ROOT, ik: mergeIK(BENCH_LEGS, armsSym([18.0, 79.5, -32.0], BENCH_POLE)) };
  var BENCH_AWAY = { p: BENCH_TORSO, root: BENCH_ROOT, ik: mergeIK(BENCH_LEGS, armsSym([18.0, 58.0, -24.0], BENCH_POLE)) };

  /* ============================================================================
     2. INCLINE-DB — 30° Incline Dumbbell Press
     ============================================================================ */
  var INC_ROOT = [0, 38.0 - HIPS_Y, 4.0];
  var INC_TORSO = both({
    hips: qA([1, 0, 0], -60),
    spine: qA([1, 0, 0], -3),
    chest: qA([1, 0, 0], -3),
    neck: qA([1, 0, 0], 6),
    head: qA([1, 0, 0], 10)
  });
  var INC_LEGS = legsSym(13.0, ANKLE_Y, 36.0, 13.0, 40.0, 68.0);
  var INC_POLE = [32.0, 34.0, -6.0];
  var INC_HOME = { p: INC_TORSO, root: INC_ROOT, ik: mergeIK(INC_LEGS, armsSym([11.5, 95.0, -17.5], INC_POLE)) };
  var INC_AWAY = { p: INC_TORSO, root: INC_ROOT, ik: mergeIK(INC_LEGS, armsSym([19.5, 67.0, -11.5], INC_POLE)) };

  /* ============================================================================
     3. DEADLIFT — Conventional Deadlift (FK straight arms -> 168° locked elbows,
        0.000 bar grip drift, bar over mid-foot, plates kiss y=0 at y=15.34)
     ============================================================================ */
  var DL_LEGS = legsSym(10.5, ANKLE_Y, 3.0, 10.5, 42.0, 65.0);
  var DL_SH_HOME = qMul(qA([1, 0, 0], 1), qA([0, 0, 1], -27));
  var DL_SH_AWAY = qMul(qA([1, 0, 0], -51), qA([0, 0, 1], -27));
  var DL_ELB = qA([1, 0, 0], -6);
  var DL_HOME = {
    p: both({
      hips: qA([1, 0, 0], 2),
      spine: qA([1, 0, 0], 2),
      chest: qA([1, 0, 0], -2),
      shL: DL_SH_HOME,
      elbL: DL_ELB
    }),
    root: [0, -0.8, 0],
    ik: DL_LEGS
  };
  var DL_AWAY = {
    p: both({
      hips: qA([1, 0, 0], 56),
      spine: qA([1, 0, 0], 2),
      chest: qA([1, 0, 0], -2),
      neck: qA([1, 0, 0], -18),
      head: qA([1, 0, 0], -18),
      shL: DL_SH_AWAY,
      elbL: DL_ELB
    }),
    root: [0, 39.7 - HIPS_Y, -19.5],
    ik: DL_LEGS
  };

  /* ============================================================================
     4. RDL — Romanian Deadlift (pure hip hinge, soft knees, FK straight arms
        with consistent world-X counter-rotation so grip width is 100% rigid)
     ============================================================================ */
  var RDL_LEGS = legsSym(10.0, ANKLE_Y, 2.0, 10.0, 42.0, 65.0);
  var RDL_ELB = qA([1, 0, 0], -6);
  var RDL_HOME = {
    p: both({
      hips: qA([1, 0, 0], 2),
      spine: qA([1, 0, 0], 2),
      chest: qA([1, 0, 0], -2),
      shL: qMul(qA([1, 0, 0], 1), qA([0, 0, 1], -27)),
      elbL: RDL_ELB
    }),
    root: [0, -0.8, 0],
    ik: RDL_LEGS
  };
  var RDL_AWAY = {
    p: both({
      hips: qA([1, 0, 0], 64),
      spine: qA([1, 0, 0], 2),
      chest: qA([1, 0, 0], -2),
      neck: qA([1, 0, 0], -22),
      head: qA([1, 0, 0], -20),
      shL: qMul(qA([1, 0, 0], -59), qA([0, 0, 1], -27)),
      elbL: RDL_ELB
    }),
    root: [0, 64.5 - HIPS_Y, -19.5],
    ik: RDL_LEGS
  };

  /* ============================================================================
     5. PULLUP — Overhand Wide-Grip Pull-Up (hands locked onto y=166, z=4 bar)
     ============================================================================ */
  var BAR_Y = 166.0, BAR_Z = 4.0;
  var PU_HAND = [16.5, BAR_Y, BAR_Z];
  var PU_HOME = {
    p: both({
      spine: qA([1, 0, 0], -7),
      chest: qA([1, 0, 0], -6),
      neck: qA([1, 0, 0], 4),
      head: qA([1, 0, 0], 8),
      hipL: qA([1, 0, 0], -10),
      kneeL: qA([1, 0, 0], 52),
      ankleL: qA([1, 0, 0], 20)
    }),
    root: [0, 121.0 - HIPS_Y, -2.5],
    ik: armsSym(PU_HAND, [34.0, 122.0, -10.0])
  };
  var PU_AWAY = {
    p: both({
      spine: qA([1, 0, 0], -2),
      chest: qA([1, 0, 0], -2),
      neck: qA([1, 0, 0], 2),
      head: qA([1, 0, 0], 4),
      hipL: qA([1, 0, 0], -6),
      kneeL: qA([1, 0, 0], 48),
      ankleL: qA([1, 0, 0], 20)
    }),
    root: [0, 92.6 - HIPS_Y, 0.0],
    ik: armsSym(PU_HAND, [34.0, 128.0, 4.0])
  };

  /* ============================================================================
     6. CHINUP — Underhand Shoulder-Width Chin-Up (elbows drive forward & down)
     ============================================================================ */
  var CU_HAND = [9.0, BAR_Y, BAR_Z];
  var CU_WRIST = qA([0, 1, 0], 170);
  var CU_HOME = {
    p: both({
      spine: qA([1, 0, 0], -6),
      chest: qA([1, 0, 0], -6),
      neck: qA([1, 0, 0], 4),
      head: qA([1, 0, 0], 8),
      wrL: CU_WRIST,
      hipL: qA([1, 0, 0], -10),
      kneeL: qA([1, 0, 0], 54),
      ankleL: qA([1, 0, 0], 20)
    }),
    root: [0, 122.0 - HIPS_Y, -2.5],
    ik: armsSym(CU_HAND, [12.0, 128.0, 26.0])
  };
  var CU_AWAY = {
    p: both({
      spine: qA([1, 0, 0], -2),
      chest: qA([1, 0, 0], -2),
      neck: qA([1, 0, 0], 2),
      head: qA([1, 0, 0], 4),
      wrL: CU_WRIST,
      hipL: qA([1, 0, 0], -6),
      kneeL: qA([1, 0, 0], 48),
      ankleL: qA([1, 0, 0], 20)
    }),
    root: [0, 91.5 - HIPS_Y, 0.0],
    ik: armsSym(CU_HAND, [12.0, 130.0, 20.0])
  };

  /* ============================================================================
     7. ROW — Bent-Over Barbell Row (~45-50° braced torso hinge)
     ============================================================================ */
  var ROW_LEGS = legsSym(11.0, ANKLE_Y, 2.0, 11.0, 42.0, 65.0);
  var ROW_TORSO = both({
    hips: qA([1, 0, 0], 50),
    spine: qA([1, 0, 0], 2),
    chest: qA([1, 0, 0], -2),
    neck: qA([1, 0, 0], -16),
    head: qA([1, 0, 0], -18)
  });
  var ROW_ROOT = [0, 62.5 - HIPS_Y, -15.5];
  var ROW_HOME = { p: ROW_TORSO, root: ROW_ROOT, ik: mergeIK(ROW_LEGS, armsSym([17.0, 66.0, 4.0], [28.0, 86.0, -24.0])) };
  var ROW_AWAY = { p: ROW_TORSO, root: ROW_ROOT, ik: mergeIK(ROW_LEGS, armsSym([17.0, 44.0, 11.0], [24.0, 58.0, -10.0])) };

  /* ============================================================================
     8. PULLDOWN — Lat Pulldown (seated at y=40, slight lean back, wide grip)
     ============================================================================ */
  var PD_LEGS = legsSym(10.5, ANKLE_Y, 32.0, 10.5, 42.0, 74.0);
  var PD_ROOT = [0, 40.0 - HIPS_Y, 0.0];
  var PD_HOME = {
    p: both({ spine: qA([1, 0, 0], -5), chest: qA([1, 0, 0], -5), neck: qA([1, 0, 0], 3), head: qA([1, 0, 0], 5) }),
    root: PD_ROOT,
    ik: mergeIK(PD_LEGS, armsSym([19.0, 79.0, 4.0], [34.0, 42.0, 0.0]))
  };
  var PD_AWAY = {
    p: both({ spine: qA([1, 0, 0], -2), chest: qA([1, 0, 0], -2), neck: qA([1, 0, 0], 2), head: qA([1, 0, 0], 3) }),
    root: PD_ROOT,
    ik: mergeIK(PD_LEGS, armsSym([19.0, 111.5, 4.0], [34.0, 78.0, 6.0]))
  };

  /* ============================================================================
     9. CABLEROW — Seated Cable Row (low seat y=34, feet braced on z=48 footplate)
     ============================================================================ */
  var CR_LEGS = legsSym(8.5, 22.0, 48.0, 8.5, 46.0, 58.0, true);
  var CR_ROOT = [0, 34.0 - HIPS_Y, -10.0];
  var CR_HOME = {
    p: both({
      spine: qA([1, 0, 0], -3),
      chest: qA([1, 0, 0], -3),
      neck: qA([1, 0, 0], 2),
      head: qA([1, 0, 0], 4),
      ankleL: qA([1, 0, 0], -25)
    }),
    root: CR_ROOT,
    ik: mergeIK(CR_LEGS, armsSym([5.5, 46.5, 2.0], [20.0, 48.0, -28.0]))
  };
  var CR_AWAY = {
    p: both({
      spine: qA([1, 0, 0], 6),
      chest: qA([1, 0, 0], 6),
      neck: qA([1, 0, 0], -4),
      head: qA([1, 0, 0], -6),
      ankleL: qA([1, 0, 0], -25)
    }),
    root: CR_ROOT,
    ik: mergeIK(CR_LEGS, armsSym([5.5, 48.0, 30.0], [22.0, 44.0, 14.0]))
  };

  /* ============================================================================
     10. LATERAL — Dumbbell Lateral Raise (standing, FK arc in +Z scapular plane)
     home = raised to shoulder height (shortened side delts), away = at sides.
     ============================================================================ */
  var LAT_LEGS = legsSym(9.5, ANKLE_Y, 0.0, 9.5, 42.0, 65.0);
  var LAT_ROOT = [0, -0.8, 0];
  var LAT_TORSO = { spine: qA([1, 0, 0], 4), chest: qA([1, 0, 0], 2), head: qA([1, 0, 0], -4) };
  var LAT_HOME = {
    p: both(Object.assign({}, LAT_TORSO, {
      shL: qMul(qA([0, 1, 0], -22), qA([0, 0, 1], 47)),
      elbL: qA([1, 0, 0], -22)
    })),
    root: LAT_ROOT,
    ik: LAT_LEGS
  };
  var LAT_AWAY = {
    p: both(Object.assign({}, LAT_TORSO, {
      shL: qMul(qA([0, 1, 0], -14), qA([0, 0, 1], -24)),
      elbL: qA([1, 0, 0], -22)
    })),
    root: LAT_ROOT,
    ik: LAT_LEGS
  };

  /* ============================================================================
     11. CURL — Barbell Curl (elbows pinned beside ribs, pure world-X flexion arc
         so grip width stays 0.000 rigid across the entire circular curl!)
     ============================================================================ */
  var CURL_LEGS = legsSym(9.5, ANKLE_Y, 0.0, 9.5, 42.0, 65.0);
  var CURL_ROOT = [0, -0.8, 0];
  var CURL_SH = qMul(qA([0, 0, 1], -24), qA([1, 0, 0], -6));
  var CURL_ELB_AXIS = qRot(qConj(CURL_SH), [1, 0, 0]); /* world X in shL's frame */
  var CURL_HOME = {
    p: both({
      spine: qA([1, 0, 0], -1),
      shL: CURL_SH,
      elbL: qA(CURL_ELB_AXIS, -130),
      wrL: qA([0, 1, 0], 170)
    }),
    root: CURL_ROOT,
    ik: CURL_LEGS
  };
  var CURL_AWAY = {
    p: both({
      spine: qA([1, 0, 0], 1),
      shL: CURL_SH,
      elbL: qA(CURL_ELB_AXIS, -10),
      wrL: qA([0, 1, 0], 170)
    }),
    root: CURL_ROOT,
    ik: CURL_LEGS
  };

  /* ============================================================================
     12. PUSHDOWN — Cable Triceps Pushdown (standing, elbows pinned, pure arc)
     home = bottom lockout (triceps shortest), away = top flexed (~62°).
     ============================================================================ */
  var PDN_LEGS = legsSym(9.5, ANKLE_Y, 0.0, 9.5, 42.0, 65.0);
  var PDN_ROOT = [0, -1.0, 0];
  var PDN_SH = qMul(qA([0, 0, 1], -25), qA([1, 0, 0], -8));
  var PDN_ELB_AXIS = qRot(qConj(qMul(qA([1, 0, 0], 10), PDN_SH)), [1, 0, 0]);
  var PDN_HOME = {
    p: both({
      spine: qA([1, 0, 0], 6),
      chest: qA([1, 0, 0], 4),
      neck: qA([1, 0, 0], -4),
      head: qA([1, 0, 0], -4),
      shL: PDN_SH,
      elbL: qA(PDN_ELB_AXIS, -10)
    }),
    root: PDN_ROOT,
    ik: PDN_LEGS
  };
  var PDN_AWAY = {
    p: both({
      spine: qA([1, 0, 0], 6),
      chest: qA([1, 0, 0], 4),
      neck: qA([1, 0, 0], -4),
      head: qA([1, 0, 0], -4),
      shL: PDN_SH,
      elbL: qA(PDN_ELB_AXIS, -112)
    }),
    root: PDN_ROOT,
    ik: PDN_LEGS
  };

  /* ============================================================================
     13. DIP — Parallel Bar Dip (hands locked at [+-16.5, 92.0, -4.0])
     ============================================================================ */
  var DIP_HAND = [16.5, 92.0, -4.0];
  var DIP_POLE = [26.0, 114.0, -28.0];
  var DIP_HOME = {
    p: both({
      hips: qA([1, 0, 0], 4),
      spine: qA([1, 0, 0], 2),
      head: qA([1, 0, 0], -4),
      hipL: qA([1, 0, 0], -8),
      kneeL: qA([1, 0, 0], 56),
      ankleL: qA([1, 0, 0], 20)
    }),
    root: [0, 99.5 - HIPS_Y, -4.0],
    ik: armsSym(DIP_HAND, DIP_POLE)
  };
  var DIP_AWAY = {
    p: both({
      hips: qA([1, 0, 0], 28),
      spine: qA([1, 0, 0], 2),
      neck: qA([1, 0, 0], -10),
      head: qA([1, 0, 0], -12),
      hipL: qA([1, 0, 0], -12),
      kneeL: qA([1, 0, 0], 64),
      ankleL: qA([1, 0, 0], 20)
    }),
    root: [0, 80.5 - HIPS_Y, -2.0],
    ik: armsSym(DIP_HAND, DIP_POLE)
  };

  /* ============================================================================
     14. PUSHUP — Push-Up (wrists at y=3.0, palms extended flat along +Z at y~1.8..3.0,
         toes planted at z=-60, y~3, rigid plank line)
     ============================================================================ */
  var PU2_HAND = [14.0, 3.0, 29.0];
  var PU2_POLE = [28.0, 20.0, 4.0];
  var PU2_LEGS = legsSym(8.5, 8.0, -60.0, 8.5, 42.0, -24.0, true);
  var PU2_HOME = {
    p: both({
      hips: qA([1, 0, 0], 73),
      spine: qA([1, 0, 0], 0),
      neck: qA([1, 0, 0], -22),
      head: qA([1, 0, 0], -26),
      wrL: qA([1, 0, 0], -82),
      ankleL: qA([1, 0, 0], -58)
    }),
    root: [0, 34.0 - HIPS_Y, -4.0],
    ik: mergeIK(PU2_LEGS, armsSym(PU2_HAND, PU2_POLE))
  };
  var PU2_AWAY = {
    p: both({
      hips: qA([1, 0, 0], 82),
      spine: qA([1, 0, 0], 0),
      neck: qA([1, 0, 0], -28),
      head: qA([1, 0, 0], -30),
      wrL: qA([1, 0, 0], -42),
      ankleL: qA([1, 0, 0], -62)
    }),
    root: [0, 19.5 - HIPS_Y, -2.5],
    ik: mergeIK(PU2_LEGS, armsSym(PU2_HAND, PU2_POLE))
  };

  /* ============================================================================
     15. HIPTHRUST — Barbell Hip Thrust (upper back on bench y=30.5, feet planted)
     ============================================================================ */
  var HT_LEGS = legsSym(11.0, ANKLE_Y, 36.5, 11.0, 44.0, 68.0);
  var HT_POLE = [22.0, 22.0, -14.0];
  var HT_HOME = {
    p: both({
      hips: qA([1, 0, 0], -90),
      spine: qA([1, 0, 0], 2),
      neck: qA([1, 0, 0], 24),
      head: qA([1, 0, 0], 30)
    }),
    root: [0, 42.5 - HIPS_Y, 4.0],
    ik: mergeIK(HT_LEGS, armsSym([17.0, 50.0, 4.0], HT_POLE))
  };
  var HT_AWAY = {
    p: both({
      hips: qA([1, 0, 0], -54),
      spine: qA([1, 0, 0], 2),
      neck: qA([1, 0, 0], 18),
      head: qA([1, 0, 0], 22)
    }),
    root: [0, 22.5 - HIPS_Y, 0.0],
    ik: mergeIK(HT_LEGS, armsSym([17.0, 30.5, 2.0], HT_POLE))
  };

  /* ============================================================================
     16. BULGARIAN — Bulgarian Split Squat (asymmetric: legL forward, legR on bench)
     ============================================================================ */
  var BG_LEGS = {
    legL: { t: [8.5, ANKLE_Y, 21.0], pole: [8.5, 42.0, 76.0], level: 'toeL' },
    legR: { t: [-8.5, 31.0, -34.0], pole: [-8.5, 22.0, -4.0] }
  };
  var BG_POLE = [22.0, 56.0, -6.0];
  var BG_HOME = {
    p: both({
      spine: qA([1, 0, 0], 6),
      chest: qA([1, 0, 0], 2),
      neck: qA([1, 0, 0], -3),
      head: qA([1, 0, 0], -4),
      ankleR: qA([1, 0, 0], 35)
    }),
    root: [0, 67.0 - HIPS_Y, 0.0],
    ik: mergeIK(BG_LEGS, armsSym([14.5, 58.0, 5.5], BG_POLE))
  };
  var BG_AWAY = {
    p: both({
      spine: qA([1, 0, 0], 12),
      chest: qA([1, 0, 0], 4),
      neck: qA([1, 0, 0], -6),
      head: qA([1, 0, 0], -8),
      ankleR: qA([1, 0, 0], 45)
    }),
    root: [0, 42.5 - HIPS_Y, -2.0],
    ik: mergeIK(BG_LEGS, armsSym([14.5, 34.0, 7.5], BG_POLE))
  };

  /* ============================================================================
     17. DB-BENCH — Flat Dumbbell Bench Press (hands converge at top, widen at stretch)
     ============================================================================ */
  var DBB_HOME = { p: BENCH_TORSO, root: BENCH_ROOT, ik: mergeIK(BENCH_LEGS, armsSym([11.5, 79.0, -30.0], BENCH_POLE)) };
  var DBB_AWAY = { p: BENCH_TORSO, root: BENCH_ROOT, ik: mergeIK(BENCH_LEGS, armsSym([21.0, 56.5, -24.0], BENCH_POLE)) };

  /* ============================================================================
     18. INCLINE-BENCH — 30° Incline Barbell Press
     ============================================================================ */
  var INCB_HOME = { p: INC_TORSO, root: INC_ROOT, ik: mergeIK(INC_LEGS, armsSym([16.0, 90.0, -18.5], INC_POLE)) };
  var INCB_AWAY = { p: INC_TORSO, root: INC_ROOT, ik: mergeIK(INC_LEGS, armsSym([16.0, 68.5, -12.5], INC_POLE)) };

  /* ============================================================================
     19. CABLE-FLY — Standing Dual-Pulley Cable Chest Fly
     ============================================================================ */
  var CFLY_LEGS = {
    legL: { t: [9.0, ANKLE_Y, 10.0], pole: [9.0, 42.0, 66.0], level: 'toeL' },
    legR: { t: [-9.0, ANKLE_Y, -10.0], pole: [-9.0, 42.0, 46.0], level: 'toeR' }
  };
  var CFLY_TORSO = both({ spine: qA([1, 0, 0], 8), chest: qA([1, 0, 0], 6), head: qA([1, 0, 0], -6) });
  var CFLY_ROOT = [0, -3.5, 1.0];
  var CFLY_POLE = [28.0, 96.0, 14.0];
  var CFLY_HOME = { p: CFLY_TORSO, root: CFLY_ROOT, ik: mergeIK(CFLY_LEGS, armsSym([6.0, 94.0, 38.0], CFLY_POLE)) };
  var CFLY_AWAY = { p: CFLY_TORSO, root: CFLY_ROOT, ik: mergeIK(CFLY_LEGS, armsSym([38.0, 100.0, 8.0], CFLY_POLE)) };

  /* ============================================================================
     20. DB-ROW — One-Arm Bench-Supported Dumbbell Row (left hand braced on bench)
     ============================================================================ */
  var DBR_LEGS = {
    legL: { t: [8.0, 31.0, -16.0], pole: [8.0, 22.0, 14.0] },
    legR: { t: [-11.5, ANKLE_Y, -10.0], pole: [-11.5, 42.0, 56.0], level: 'toeR' }
  };
  var DBR_TORSO = Object.assign(both({
    hips: qA([1, 0, 0], 66), spine: qA([1, 0, 0], 2), chest: qA([1, 0, 0], -2),
    neck: qA([1, 0, 0], -20), head: qA([1, 0, 0], -22)
  }), { wrL: qA([1, 0, 0], -45) });
  var DBR_ROOT = [0, 52.0 - HIPS_Y, -10.0];
  var DBR_HOME = {
    p: DBR_TORSO, root: DBR_ROOT,
    ik: mergeIK(DBR_LEGS, {
      armL: { t: [8.5, 31.5, 6.0], pole: [14.0, 58.0, -6.0] },
      armR: { t: [-11.0, 56.0, -6.0], pole: [-22.0, 74.0, -28.0] }
    })
  };
  var DBR_AWAY = {
    p: DBR_TORSO, root: DBR_ROOT,
    ik: mergeIK(DBR_LEGS, {
      armL: { t: [8.5, 31.5, 6.0], pole: [14.0, 58.0, -6.0] },
      armR: { t: [-11.0, 32.0, 6.0], pole: [-18.0, 52.0, 2.0] }
    })
  };

  /* ============================================================================
     21. FACEPULL — Rope Face Pull (elbows flare high & back beside ears)
     ============================================================================ */
  var FP_LEGS = {
    legL: { t: [9.0, ANKLE_Y, 8.0], pole: [9.0, 42.0, 62.0], level: 'toeL' },
    legR: { t: [-9.0, ANKLE_Y, -9.0], pole: [-9.0, 42.0, 44.0], level: 'toeR' }
  };
  var FP_TORSO = both({ spine: qA([1, 0, 0], -4), chest: qA([1, 0, 0], -4), neck: qA([1, 0, 0], 4), head: qA([1, 0, 0], 4) });
  var FP_POLE = [34.0, 106.0, 8.0];
  var FP_HOME = { p: FP_TORSO, root: [0, -3.5, -1.5], ik: mergeIK(FP_LEGS, armsSym([14.0, 115.0, 6.0], FP_POLE)) };
  var FP_AWAY = { p: FP_TORSO, root: [0, -3.5, -1.5], ik: mergeIK(FP_LEGS, armsSym([9.0, 112.0, 32.0], FP_POLE)) };

  /* ============================================================================
     22. DB-OHP — Seated Dumbbell Shoulder Press
     ============================================================================ */
  var DBSP_LEGS = legsSym(12.5, ANKLE_Y, 34.0, 12.5, 42.0, 68.0);
  var DBSP_TORSO = both({ spine: qA([1, 0, 0], -6), chest: qA([1, 0, 0], -4), neck: qA([1, 0, 0], 4), head: qA([1, 0, 0], 6) });
  var DBSP_ROOT = [0, 36.0 - HIPS_Y, 0.0];
  var DBSP_POLE = [28.0, 66.0, 10.0];
  var DBSP_HOME = { p: DBSP_TORSO, root: DBSP_ROOT, ik: mergeIK(DBSP_LEGS, armsSym([11.0, 107.0, -2.0], DBSP_POLE)) };
  var DBSP_AWAY = { p: DBSP_TORSO, root: DBSP_ROOT, ik: mergeIK(DBSP_LEGS, armsSym([18.5, 81.5, 1.0], DBSP_POLE)) };

  /* ============================================================================
     23. ARNOLD-PRESS — Seated Arnold Dumbbell Press (converges in front at bottom)
     ============================================================================ */
  var ARN_AWAY = { p: DBSP_TORSO, root: DBSP_ROOT, ik: mergeIK(DBSP_LEGS, armsSym([8.5, 80.5, 12.0], [18.0, 58.0, 16.0])) };

  /* ============================================================================
     24. HAMMER — Standing Dumbbell Hammer Curl (neutral grip along forearm)
     ============================================================================ */
  var HAM_LEGS = legsSym(10.0, ANKLE_Y, 0.0, 10.0, 42.0, 65.0);
  var HAM_SH = qMul(qA([0, 0, 1], -24), qA([1, 0, 0], -6));
  var HAM_AX = qRot(qConj(HAM_SH), [1, 0, 0]);
  var HAM_HOME = { p: both({ spine: qA([1, 0, 0], -1), shL: HAM_SH, elbL: qA(HAM_AX, -126) }), root: [0, -0.8, 0], ik: HAM_LEGS };
  var HAM_AWAY = { p: both({ spine: qA([1, 0, 0], 1),  shL: HAM_SH, elbL: qA(HAM_AX, -10)  }), root: [0, -0.8, 0], ik: HAM_LEGS };

  /* ============================================================================
     25. SKULL — Lying EZ-Bar Skullcrusher (upper arms angled slightly behind vertical)
     ============================================================================ */
  var SK_POLE = [18.0, 82.0, -36.0];
  var SK_HOME = { p: BENCH_TORSO, root: BENCH_ROOT, ik: mergeIK(BENCH_LEGS, armsSym([10.5, 79.0, -34.0], SK_POLE)) };
  var SK_AWAY = { p: BENCH_TORSO, root: BENCH_ROOT, ik: mergeIK(BENCH_LEGS, armsSym([10.5, 50.0, -49.0], SK_POLE)) };

  /* ============================================================================
     26. DB-EXT — Seated Overhead Dumbbell Triceps Extension
     ============================================================================ */
  var DBE_ROOT = [0, 36.0 - HIPS_Y, 0.0];
  var DBE_TORSO = both({ spine: qA([1, 0, 0], -2), chest: qA([1, 0, 0], -2), head: qA([1, 0, 0], 4) });
  var DBE_POLE = [15.0, 106.0, 8.0];
  var DBE_HOME = { p: DBE_TORSO, root: DBE_ROOT, ik: mergeIK(DBSP_LEGS, armsSym([3.5, 108.0, -2.0], DBE_POLE)) };
  var DBE_AWAY = { p: DBE_TORSO, root: DBE_ROOT, ik: mergeIK(DBSP_LEGS, armsSym([4.0, 82.0, -14.0], DBE_POLE)) };

  /* ============================================================================
     27. FRONT-SQUAT — Barbell Front Squat (upright torso, elbows high on front rack)
     ============================================================================ */
  var FS_LEGS = legsSym(11.5, ANKLE_Y, 0.0, 14.0, 44.0, 68.0);
  var FS_POLE = [15.0, 88.0, 26.0];
  var FS_HOME = {
    p: both({ spine: qA([1, 0, 0], 3), chest: qA([1, 0, 0], 2), head: qA([1, 0, 0], -3) }),
    root: [0, -1.0, 0],
    ik: mergeIK(FS_LEGS, armsSym([12.5, 103.5, 4.5], FS_POLE))
  };
  var FS_AWAY = {
    p: both({ hips: qA([1, 0, 0], 18), spine: qA([1, 0, 0], 4), chest: qA([1, 0, 0], -4), neck: qA([1, 0, 0], -8), head: qA([1, 0, 0], -10) }),
    root: [0, 39.5 - HIPS_Y, -10.5],
    ik: mergeIK(FS_LEGS, armsSym([12.5, 73.5, 3.5], [15.0, 60.0, 22.0]))
  };

  /* ============================================================================
     28. SUMO-DEADLIFT — Wide-Stance Sumo Deadlift (narrow grip inside knees)
     ============================================================================ */
  var SUM_LEGS = legsSym(23.5, ANKLE_Y, 4.0, 29.0, 42.0, 58.0);
  var SUM_SH_HOME = qMul(qA([1, 0, 0], 2), qA([0, 0, 1], -36));
  var SUM_SH_AWAY = qMul(qA([1, 0, 0], -36), qA([0, 0, 1], -36));
  var SUM_HOME = {
    p: both({ hips: qA([1, 0, 0], 2), spine: qA([1, 0, 0], 2), chest: qA([1, 0, 0], -2), shL: SUM_SH_HOME, elbL: DL_ELB }),
    root: [0, -2.5, 0],
    ik: SUM_LEGS
  };
  var SUM_AWAY = {
    p: both({ hips: qA([1, 0, 0], 40), spine: qA([1, 0, 0], 2), chest: qA([1, 0, 0], -2), neck: qA([1, 0, 0], -14), head: qA([1, 0, 0], -14), shL: SUM_SH_AWAY, elbL: DL_ELB }),
    root: [0, 40.5 - HIPS_Y, -12.0],
    ik: SUM_LEGS
  };

  /* ============================================================================
     29. LEGPRESS — 45° Seated Leg Press (feet track sled up-forward; home=locked out)
     ============================================================================ */
  var LP_ROOT = [0, 29.0 - HIPS_Y, -15.0];
  var LP_TORSO = both({
    hips: qA([1, 0, 0], -45), spine: qA([1, 0, 0], 4), chest: qA([1, 0, 0], 4),
    neck: qA([1, 0, 0], 14), head: qA([1, 0, 0], 16), ankleL: qA([1, 0, 0], -14)
  });
  var LP_HANDS = armsSym([15.0, 26.0, -15.0], [20.0, 42.0, -28.0]);
  var LP_HOME = {
    p: LP_TORSO, root: LP_ROOT,
    ik: mergeIK(legsSym(10.5, 65.0, 29.0, 10.5, 80.0, 0.0, true), LP_HANDS)
  };
  var LP_AWAY = {
    p: LP_TORSO, root: LP_ROOT,
    ik: mergeIK(legsSym(10.5, 42.0, 8.0, 10.5, 68.0, -14.0, true), LP_HANDS)
  };

  /* ============================================================================
     30. LEGCURL — Prone Lying Leg Curl (home = heels curled to glutes, away = straight)
     ============================================================================ */
  var LC_TORSO = both({
    hips: qA([1, 0, 0], 82), spine: qA([1, 0, 0], -4), chest: qA([1, 0, 0], -6),
    neck: qA([1, 0, 0], -20), head: qA([1, 0, 0], -24)
  });
  var LC_ROOT = [0, 37.5 - HIPS_Y, 0.0];
  var LC_HANDS = armsSym([15.0, 24.0, 42.0], [22.0, 42.0, 26.0]);
  var LC_HOME = {
    p: LC_TORSO, root: LC_ROOT,
    ik: mergeIK({
      legL: { t: [8.5, 62.0, -30.0], pole: [8.5, 32.0, -36.0] },
      legR: { t: [-8.5, 62.0, -30.0], pole: [-8.5, 32.0, -36.0] }
    }, LC_HANDS)
  };
  var LC_AWAY = {
    p: LC_TORSO, root: LC_ROOT,
    ik: mergeIK({
      legL: { t: [8.5, 38.0, -56.0], pole: [8.5, 30.0, -34.0] },
      legR: { t: [-8.5, 38.0, -56.0], pole: [-8.5, 30.0, -34.0] }
    }, LC_HANDS)
  };

  /* ============================================================================
     31. CALF — Standing Calf Raise (heels rise on block, barbell across shoulders)
     ============================================================================ */
  var CALF_LEGS_HOME = {
    legL: { t: [8.5, 16.5, 4.0], pole: [8.5, 48.0, 62.0] },
    legR: { t: [-8.5, 16.5, 4.0], pole: [-8.5, 48.0, 62.0] }
  };
  var CALF_LEGS_AWAY = {
    legL: { t: [8.5, 10.5, 4.0], pole: [8.5, 42.0, 62.0] },
    legR: { t: [-8.5, 10.5, 4.0], pole: [-8.5, 42.0, 62.0] }
  };
  var CALF_POLE = [30.0, 96.0, -20.0];
  var CALF_HOME = {
    p: both({ ankleL: qA([1, 0, 0], 26) }),
    root: [0, 5.5, 0],
    ik: mergeIK(CALF_LEGS_HOME, armsSym([19.0, 114.0, -3.5], CALF_POLE))
  };
  var CALF_AWAY = {
    p: both({ ankleL: qA([1, 0, 0], -14) }),
    root: [0, -0.5, 0],
    ik: mergeIK(CALF_LEGS_AWAY, armsSym([19.0, 108.0, -3.5], CALF_POLE))
  };

  /* ============================================================================
     32. HLR — Hanging Leg Raise (hands fixed on pullup bar, legs curl past 90°)
     ============================================================================ */
  var HLR_HAND = [13.5, BAR_Y, BAR_Z];
  var HLR_ROOT = [0, 93.0 - HIPS_Y, 0.0];
  var HLR_ARMS = armsSym(HLR_HAND, [24.0, 128.0, 12.0]);
  var HLR_HOME = {
    p: both({ hips: qA([1, 0, 0], -12), spine: qA([1, 0, 0], 10), chest: qA([1, 0, 0], 8), hipL: qA([1, 0, 0], -104), kneeL: qA([1, 0, 0], 14) }),
    root: HLR_ROOT,
    ik: HLR_ARMS
  };
  var HLR_AWAY = {
    p: both({ hips: qA([1, 0, 0], 0), spine: qA([1, 0, 0], 0), chest: qA([1, 0, 0], 0), hipL: qA([1, 0, 0], -6), kneeL: qA([1, 0, 0], 6) }),
    root: HLR_ROOT,
    ik: HLR_ARMS
  };

  /* ============================================================================
     CLIP TABLE & GUIDE METADATA
     ============================================================================ */
  var SPECS = [
    {
      name: 'bench', label: 'Barbell Bench Press', pattern: 'horiz-push',
      desc: 'Supine barbell bench press: 45° elbow tuck, slight thoracic arch, feet anchored',
      keys: make5Keys(BENCH_HOME, BENCH_AWAY),
      primaryMuscles: ['chest'], secondaryMuscles: ['frontdelts', 'triceps'],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Barbell J-path' },
      camera: { yaw: 52, pitch: 20, dist: 420 },
      cues: [
        'Lower bar under control to mid-chest, elbows tucked ~45°',
        'Light touch on chest, stay tight through upper back',
        'Drive feet into floor and press back over shoulders',
        'Lock out cleanly with shoulder blades pinned down'
      ]
    },
    {
      name: 'incline-db', label: 'Incline Dumbbell Press', pattern: 'incline-push',
      desc: '30° incline dumbbell press: deep upper-chest stretch, converging press path',
      keys: make5Keys(INC_HOME, INC_AWAY),
      primaryMuscles: ['chest'], secondaryMuscles: ['frontdelts', 'triceps'],
      anchor: { type: 'wrL+wrR', joints: ['wrL', 'wrR'], label: 'Dumbbell arcs' },
      camera: { yaw: 46, pitch: 18, dist: 420 },
      cues: [
        'Lower dumbbells wide to upper-chest stretch, elbows ~45°',
        'Brief pause with forearms stacked vertical under bells',
        'Press up and slightly together over upper chest',
        'Control top position without clanging dumbbells'
      ]
    },
    {
      name: 'deadlift', label: 'Conventional Deadlift', pattern: 'hinge',
      desc: 'Conventional barbell deadlift: neutral braced spine, straight arms, bar over mid-foot',
      keys: make5Keys(DL_HOME, DL_AWAY),
      primaryMuscles: ['hams', 'glutes', 'midback'], secondaryMuscles: ['lats'],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Vertical barbell path' },
      camera: { yaw: 56, pitch: 14, dist: 420 },
      cues: [
        'Push hips back and hinge bar smoothly down thighs to floor',
        'Plates kiss floor over mid-foot, lats tight, back flat',
        'Push floor away and sweep bar close up shins and thighs',
        'Stand tall and lock hips through without leaning back'
      ]
    },
    {
      name: 'rdl', label: 'Romanian Deadlift', pattern: 'hinge',
      desc: 'Romanian deadlift: soft fixed knees, pure hip hinge back, bar hugs legs',
      keys: make5Keys(RDL_HOME, RDL_AWAY),
      primaryMuscles: ['hams', 'glutes'], secondaryMuscles: ['midback'],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Barbell close-leg hinge path' },
      camera: { yaw: 64, pitch: 12, dist: 420 },
      cues: [
        'Unlock knees slightly and slide hips straight back',
        'Pause at mid-shin stretch with spine flat and lats engaged',
        'Drive hips forward powerfully to return upright',
        'Squeeze glutes at lockout with knees soft'
      ]
    },
    {
      name: 'pullup', label: 'Pull-Up', pattern: 'vert-pull',
      desc: 'Overhand wide-grip pull-up: active dead hang to chest-to-bar pull',
      keys: make5Keys(PU_HOME, PU_AWAY),
      primaryMuscles: ['lats'], secondaryMuscles: ['biceps', 'midback'],
      anchor: { type: 'chest', joints: ['chest'], label: 'Chest-to-bar ascent' },
      camera: { yaw: 38, pitch: 8, dist: 450 },
      cues: [
        'Lower smoothly under control toward an active hang',
        'Keep shoulders depressed and ribs braced at bottom',
        'Drive elbows down toward hips and pull chest to bar',
        'Hold briefly with chin clearly over the bar'
      ]
    },
    {
      name: 'chinup', label: 'Chin-Up', pattern: 'vert-pull',
      desc: 'Underhand shoulder-width chin-up: supinated grip, elbows track forward and down',
      keys: make5Keys(CU_HOME, CU_AWAY),
      primaryMuscles: ['lats', 'biceps'], secondaryMuscles: ['midback'],
      anchor: { type: 'chest', joints: ['chest'], label: 'Chin-over-bar ascent' },
      camera: { yaw: 48, pitch: 8, dist: 450 },
      cues: [
        'Lower smoothly with shoulder-width underhand grip',
        'Brief pause in active hang with elbows nearly straight',
        'Pull elbows down in front of ribs and squeeze biceps',
        'Hold chin clear above bar without jutting neck'
      ]
    },
    {
      name: 'row', label: 'Barbell Row', pattern: 'horiz-pull',
      desc: 'Bent-over barbell row: ~45° braced hip hinge, pull to lower ribs',
      keys: make5Keys(ROW_HOME, ROW_AWAY),
      primaryMuscles: ['lats', 'midback'], secondaryMuscles: ['biceps', 'reardelts'],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Barbell pull to lower ribs' },
      camera: { yaw: 60, pitch: 15, dist: 420 },
      cues: [
        'Lower bar smoothly while keeping torso angle locked',
        'Feel full lat stretch at bottom without rounding spine',
        'Drive elbows back toward hips, pulling bar to lower ribs',
        'Squeeze shoulder blades together for a beat'
      ]
    },
    {
      name: 'pulldown', label: 'Lat Pulldown', pattern: 'vert-pull',
      desc: 'Seated lat pulldown: slight ~10° back lean, wide grip pulled to collarbone',
      keys: make5Keys(PD_HOME, PD_AWAY),
      primaryMuscles: ['lats'], secondaryMuscles: ['biceps', 'midback'],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Lat bar pull to collarbone' },
      camera: { yaw: 48, pitch: 12, dist: 450 },
      cues: [
        'Let bar travel up smoothly into full overhead lat stretch',
        'Keep chest proud and ribs stacked at full reach',
        'Drive elbows straight down, pulling bar to upper chest',
        'Pause at collarbone with shoulder blades depressed'
      ]
    },
    {
      name: 'cablerow', label: 'Seated Cable Row', pattern: 'horiz-pull',
      desc: 'Seated V-handle cable row: tall neutral spine, pull to sternum, scapular squeeze',
      keys: make5Keys(CR_HOME, CR_AWAY),
      primaryMuscles: ['midback', 'lats'], secondaryMuscles: ['biceps', 'reardelts'],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'V-handle horizontal row path' },
      camera: { yaw: 58, pitch: 14, dist: 440 },
      cues: [
        'Extend arms forward under control for upper-back stretch',
        'Avoid rounding low back while protracting shoulder blades',
        'Row handle to lower sternum with elbows skimming ribs',
        'Hold proud chest and squeeze blades together'
      ]
    },
    {
      name: 'lateral', label: 'Lateral Raise', pattern: 'lat-raise',
      desc: 'Standing dumbbell lateral raise: soft fixed elbows, scapular-plane abduction',
      keys: make5Keys(LAT_HOME, LAT_AWAY),
      primaryMuscles: ['sidedelts'], secondaryMuscles: ['frontdelts'],
      anchor: { type: 'wrL+wrR', joints: ['wrL', 'wrR'], label: 'Dumbbell lateral arc' },
      camera: { yaw: 16, pitch: 10, dist: 430 },
      cues: [
        'Lower dumbbells slowly back toward thighs without dropping',
        'Maintain soft fixed elbow bend and quiet traps',
        'Lead with elbows out in the scapular plane to shoulder height',
        'Brief controlled pause parallel to the floor'
      ]
    },
    {
      name: 'curl', label: 'Barbell Curl', pattern: 'bicep-curl',
      desc: 'Standing barbell curl: elbows pinned beside ribs, clean supinated arc',
      keys: make5Keys(CURL_HOME, CURL_AWAY),
      primaryMuscles: ['biceps'], secondaryMuscles: [],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Curl flexion arc' },
      camera: { yaw: 52, pitch: 10, dist: 420 },
      cues: [
        'Lower weight slowly with elbows pinned at your sides',
        'Pause near full extension without swinging torso',
        'Curl cleanly up through elbow flexion, wrists neutral',
        'Squeeze biceps hard at top contraction'
      ]
    },
    {
      name: 'pushdown', label: 'Triceps Pushdown', pattern: 'tricep-ext',
      desc: 'Standing cable rope triceps pushdown: upper arms locked, full elbow extension',
      keys: make5Keys(PDN_HOME, PDN_AWAY),
      primaryMuscles: ['triceps'], secondaryMuscles: [],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Forearm extension arc' },
      camera: { yaw: 52, pitch: 12, dist: 430 },
      cues: [
        'Control rope upward until forearms pass parallel',
        'Keep elbows glued to ribs under steady cable tension',
        'Press forearms down to full triceps lockout',
        'Squeeze triceps at bottom with torso quiet'
      ]
    },
    {
      name: 'dip', label: 'Dip', pattern: 'horiz-push',
      desc: 'Parallel bar dip: forward chest pitch, stacked forearms, full lockout',
      keys: make5Keys(DIP_HOME, DIP_AWAY),
      primaryMuscles: ['chest', 'triceps'], secondaryMuscles: ['frontdelts'],
      anchor: { type: 'chest', joints: ['chest'], label: 'Torso dip descent & press' },
      camera: { yaw: 54, pitch: 12, dist: 440 },
      cues: [
        'Lower torso forward and down between parallel bars',
        'Pause around 80° elbow flexion with shoulders packed down',
        'Press straight through bars while returning torso upright',
        'Lock arms tall with shoulders away from ears'
      ]
    },
    {
      name: 'pushup', label: 'Push-Up', pattern: 'horiz-push',
      desc: 'Floor push-up: rigid ear-to-ankle plank, hands under shoulders, 45° elbow tuck',
      keys: make5Keys(PU2_HOME, PU2_AWAY),
      primaryMuscles: ['chest'], secondaryMuscles: ['triceps', 'frontdelts', 'abs'],
      anchor: { type: 'chest', joints: ['chest'], label: 'Plank press chest path' },
      camera: { yaw: 55, pitch: 18, dist: 410 },
      cues: [
        'Lower chest smoothly toward floor as one rigid plank',
        'Hold an inch above mat with glutes and abs braced',
        'Press floor away, keeping elbows tucked ~45°',
        'Finish in crisp plank lockout without sagging hips'
      ]
    },
    {
      name: 'hipthrust', label: 'Hip Thrust', pattern: 'hinge',
      desc: 'Barbell hip thrust: upper back pivoted on bench, vertical shins, chin tucked',
      keys: make5Keys(HT_HOME, HT_AWAY),
      primaryMuscles: ['glutes'], secondaryMuscles: ['hams'],
      anchor: { type: 'hips', joints: ['hips'], label: 'Pelvis drive arc' },
      camera: { yaw: 58, pitch: 14, dist: 420 },
      cues: [
        'Lower hips smoothly while pivoting around upper back',
        'Keep chin tucked and shins near vertical at bottom',
        'Drive through heels to flat-tabletop hip extension',
        'Pause at lockout with glutes braced hard'
      ]
    },
    {
      name: 'bulgarian', label: 'Bulgarian Split Squat', pattern: 'lunge',
      desc: 'Dumbbell Bulgarian split squat: rear foot elevated, front heel planted, deep drop',
      keys: make5Keys(BG_HOME, BG_AWAY),
      primaryMuscles: ['quads', 'glutes'], secondaryMuscles: [],
      anchor: { type: 'hips', joints: ['hips'], label: 'Split-squat descent path' },
      camera: { yaw: 62, pitch: 14, dist: 430 },
      cues: [
        'Descend smoothly straight down with slight forward torso lean',
        'Front heel stays planted, rear knee hovers above floor',
        'Drive up through whole front foot to standing',
        'Pause tall without locking front knee harshly'
      ]
    },
    {
      name: 'db-bench', label: 'Dumbbell Bench Press', pattern: 'horiz-push',
      desc: 'Flat dumbbell press: deeper bottom stretch, pressing bells slightly together over mid-chest',
      keys: make5Keys(DBB_HOME, DBB_AWAY),
      primaryMuscles: ['chest'], secondaryMuscles: ['frontdelts', 'triceps'],
      anchor: { type: 'wrL+wrR', joints: ['wrL', 'wrR'], label: 'Converging dumbbell arc' },
      camera: { yaw: 50, pitch: 20, dist: 420 },
      cues: [
        'Lower dumbbells beside mid-chest with ~45° elbow tuck',
        'Feel deep pec stretch while keeping shoulder blades pinned',
        'Press up smoothly in a slight arc over lower chest',
        'Hold steady at top without banging weights together'
      ]
    },
    {
      name: 'incline-bench', label: 'Incline Barbell Press', pattern: 'incline-push',
      desc: '30° incline barbell press: clavicular upper-chest focus with tight upper-back brace',
      keys: make5Keys(INCB_HOME, INCB_AWAY),
      primaryMuscles: ['chest'], secondaryMuscles: ['frontdelts', 'triceps'],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Upper-chest press line' },
      camera: { yaw: 50, pitch: 18, dist: 420 },
      cues: [
        'Lower barbell cleanly toward the upper chest line',
        'Touch lightly below collarbone with forearms vertical',
        'Drive feet down and press straight back over shoulders',
        'Lock out cleanly while keeping ribs tight'
      ]
    },
    {
      name: 'cable-fly', label: 'Cable Chest Fly', pattern: 'fly',
      desc: 'Dual-pulley standing cable fly: wide scapular stretch to midline pec squeeze',
      keys: make5Keys(CFLY_HOME, CFLY_AWAY),
      primaryMuscles: ['chest'], secondaryMuscles: ['frontdelts'],
      anchor: { type: 'wrL+wrR', joints: ['wrL', 'wrR'], label: 'Wide hugging fly arc' },
      camera: { yaw: 24, pitch: 16, dist: 440 },
      cues: [
        'Open arms wide into a deep chest stretch with soft elbows',
        'Keep ribcage proud and shoulders depressed at full stretch',
        'Sweep handles inward to meet cleanly in front of sternum',
        'Squeeze pecs for one beat before opening slowly'
      ]
    },
    {
      name: 'db-row', label: 'Dumbbell Row', pattern: 'horiz-pull',
      desc: 'One-arm bench-supported dumbbell row: square hips and pull elbow back toward the hip',
      keys: make5Keys(DBR_HOME, DBR_AWAY),
      primaryMuscles: ['lats'], secondaryMuscles: ['midback', 'biceps'],
      anchor: { type: 'mid-wrists', joints: ['wrR', 'wrR'], label: 'Hip-pocket J-pull path' },
      camera: { yaw: -62, pitch: 16, dist: 420 },
      cues: [
        'Lower bell to full arm reach without twisting torso',
        'Let lat lengthen at the bottom while keeping spine flat',
        'Pull elbow back in an arc toward your hip pocket',
        'Squeeze back tight at top with shoulders level'
      ]
    },
    {
      name: 'facepull', label: 'Face Pull', pattern: 'rear-delt',
      desc: 'High-pulley rope face pull: thumbs back, elbows high into a double-biceps finish',
      keys: make5Keys(FP_HOME, FP_AWAY),
      primaryMuscles: ['reardelts'], secondaryMuscles: ['midback'],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Forehead external rotation pull' },
      camera: { yaw: 52, pitch: 14, dist: 430 },
      cues: [
        'Extend arms straight ahead while staying balanced',
        'Keep torso upright with ribs braced down',
        'Pull rope toward forehead and rotate thumbs backward',
        'Pause with elbows wide and rear delts contracted'
      ]
    },
    {
      name: 'db-ohp', label: 'Dumbbell Shoulder Press', pattern: 'vert-push',
      desc: 'Seated upright dumbbell shoulder press: scapular-plane elbow path to clean overhead lockout',
      keys: make5Keys(DBSP_HOME, DBSP_AWAY),
      primaryMuscles: ['frontdelts', 'sidedelts'], secondaryMuscles: ['triceps'],
      anchor: { type: 'wrL+wrR', joints: ['wrL', 'wrR'], label: 'Vertical press arc' },
      camera: { yaw: 34, pitch: 12, dist: 430 },
      cues: [
        'Lower dumbbells cleanly to ear height with wrists stacked',
        'Brief stretch pause without bouncing off shoulders',
        'Press straight overhead keeping ribs anchored down',
        'Finish with arms inline beside ears'
      ]
    },
    {
      name: 'arnold-press', label: 'Dumbbell Arnold Press', pattern: 'vert-push',
      desc: 'Seated Arnold press: starts curled at chin height, rotates wide into full overhead press',
      keys: make5Keys(DBSP_HOME, ARN_AWAY),
      primaryMuscles: ['frontdelts', 'sidedelts'], secondaryMuscles: ['triceps'],
      anchor: { type: 'wrL+wrR', joints: ['wrL', 'wrR'], label: 'Rotational shoulder arc' },
      camera: { yaw: 36, pitch: 12, dist: 430 },
      cues: [
        'Rotate bells inward down in front of the upper chest',
        'Control bottom position with elbows tucked in front',
        'Sweep elbows wide as you press vertically overhead',
        'Lock out cleanly above shoulders without leaning back'
      ]
    },
    {
      name: 'hammer', label: 'Hammer Curl', pattern: 'bicep-curl',
      desc: 'Standing neutral-grip hammer curl: elbows pinned beside ribs targeting brachialis and biceps',
      keys: make5Keys(HAM_HOME, HAM_AWAY),
      primaryMuscles: ['biceps'], secondaryMuscles: [],
      anchor: { type: 'wrL+wrR', joints: ['wrL', 'wrR'], label: 'Neutral-grip curl arc' },
      camera: { yaw: 52, pitch: 10, dist: 420 },
      cues: [
        'Lower dumbbells slowly keeping upper arms still',
        'Pause just shy of full snap at the bottom hang',
        'Curl thumbs toward front delts without swinging torso',
        'Squeeze brachialis and forearm hard at top'
      ]
    },
    {
      name: 'skull', label: 'Skullcrusher', pattern: 'tricep-ext',
      desc: 'Flat-bench EZ-bar skullcrusher: fixed slightly angled upper arms for deep triceps long-head stretch',
      keys: make5Keys(SK_HOME, SK_AWAY),
      primaryMuscles: ['triceps'], secondaryMuscles: [],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Forehead extension arc' },
      camera: { yaw: 54, pitch: 18, dist: 420 },
      cues: [
        'Hinge elbows only to lower bar behind forehead',
        'Keep upper arms angled slightly back to maintain tension',
        'Extend forearms smoothly back overhead',
        'Lock triceps hard without flaring elbows wide'
      ]
    },
    {
      name: 'db-ext', label: 'Overhead Triceps Extension', pattern: 'tricep-ext',
      desc: 'Seated overhead dumbbell extension: elbows narrow beside head for full triceps stretch',
      keys: make5Keys(DBE_HOME, DBE_AWAY),
      primaryMuscles: ['triceps'], secondaryMuscles: [],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Overhead extension path' },
      camera: { yaw: 58, pitch: 14, dist: 430 },
      cues: [
        'Lower dumbbell cleanly behind the neck under control',
        'Hold deep triceps stretch with elbows pointed high',
        'Extend forearms smoothly overhead keeping ribs braced',
        'Finish overhead without arching the lower back'
      ]
    },
    {
      name: 'front-squat', label: 'Front Squat', pattern: 'squat',
      desc: 'Barbell front squat: high elbows on front rack, upright torso, deep quad-focused squat',
      keys: make5Keys(FS_HOME, FS_AWAY),
      primaryMuscles: ['quads'], secondaryMuscles: ['glutes', 'abs', 'midback'],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Vertical front-rack path' },
      camera: { yaw: 48, pitch: 12, dist: 420 },
      cues: [
        'Sit straight between hips while keeping elbows driven high',
        'Hold crisp depth with torso upright and heels planted',
        'Drive through midfoot while punching elbows up',
        'Stand tall to full hip and knee lockout'
      ]
    },
    {
      name: 'sumo-deadlift', label: 'Sumo Deadlift', pattern: 'hinge',
      desc: 'Wide-stance sumo deadlift: knees pushed out over toes, chest tall, narrow grip inside thighs',
      keys: make5Keys(SUM_HOME, SUM_AWAY),
      primaryMuscles: ['glutes', 'hams'], secondaryMuscles: ['quads', 'midback'],
      anchor: { type: 'mid-wrists', joints: ['wrL', 'wrR'], label: 'Close vertical pull path' },
      camera: { yaw: 24, pitch: 12, dist: 420 },
      cues: [
        'Hinge and wedge hips toward bar keeping knees spread wide',
        'Touch plates gently with chest tall and arms long',
        'Push floor apart through legs and drag bar close',
        'Squeeze glutes through upright lockout'
      ]
    },
    {
      name: 'legpress', label: 'Leg Press', pattern: 'squat',
      desc: '45° angled leg press: hips anchored into seat, full controlled knee bend to clean press',
      keys: make5Keys(LP_HOME, LP_AWAY),
      primaryMuscles: ['quads'], secondaryMuscles: ['glutes'],
      anchor: { type: 'hips', joints: ['ankleL', 'ankleR'], label: 'Sled press travel line' },
      camera: { yaw: 64, pitch: 14, dist: 430 },
      cues: [
        'Lower sled smoothly until knees tuck deep without tailbone lift',
        'Pause cleanly with lower back pinned against the seat pad',
        'Drive evenly through whole feet without locking knees harsh',
        'Control top stop while maintaining quad tension'
      ]
    },
    {
      name: 'legcurl', label: 'Lying Leg Curl', pattern: 'leg-curl',
      desc: 'Prone lying leg curl: hips anchored flat on pad while curling heels smoothly to glutes',
      keys: make5Keys(LC_HOME, LC_AWAY),
      primaryMuscles: ['hams'], secondaryMuscles: ['calves'],
      anchor: { type: 'hips', joints: ['ankleL', 'ankleR'], label: 'Hamstring curl arc' },
      camera: { yaw: 64, pitch: 18, dist: 420 },
      cues: [
        'Lower roller smoothly toward straight legs without slamming stack',
        'Keep hips pressed firmly into the bench pad',
        'Curl heels explosively toward glutes through full range',
        'Squeeze hamstrings hard at top contraction'
      ]
    },
    {
      name: 'calf', label: 'Standing Calf Raise', pattern: 'calf',
      desc: 'Standing barbell calf raise on block: full deep heel drop and slow pause up on big toes',
      keys: make5Keys(CALF_HOME, CALF_AWAY),
      primaryMuscles: ['calves'], secondaryMuscles: [],
      anchor: { type: 'hips', joints: ['hips'], label: 'Vertical ankle plantarflexion' },
      camera: { yaw: 62, pitch: 10, dist: 420 },
      cues: [
        'Sink heels deep below block level under strict control',
        'Pause cleanly in bottom stretch without bouncing Achilles',
        'Drive smoothly high onto balls of feet and big toes',
        'Hold peak contraction tall for one beat'
      ]
    },
    {
      name: 'hlr', label: 'Hanging Leg Raise', pattern: 'core-flex',
      desc: 'Hanging leg raise: quiet hang with zero swing, curling pelvis up to bring legs past horizontal',
      keys: make5Keys(HLR_HOME, HLR_AWAY),
      primaryMuscles: ['abs'], secondaryMuscles: [],
      anchor: { type: 'hips', joints: ['hips'], label: 'Pelvic curl ascent' },
      camera: { yaw: 52, pitch: 10, dist: 450 },
      cues: [
        'Lower legs slowly under control to a dead quiet hang',
        'Stop all body swing before initiating the next rep',
        'Tuck pelvis upward and raise legs smoothly above hip height',
        'Squeeze lower abs hard at top position'
      ]
    }
  ];

  var GUIDE = {};
  var NAMES = [];

  function register(targetS3D) {
    var s3d = targetS3D || S3D;
    s3d.CLIPS = s3d.CLIPS || {};
    s3d.GUIDE = s3d.GUIDE || {};
    SPECS.forEach(function (sp) {
      var clip = {
        name: sp.name,
        duration: DURATION,
        loop: true,
        guide: true,
        desc: sp.desc,
        keys: sp.keys
      };
      s3d.CLIPS[sp.name] = clip;
      var meta = {
        name: sp.name,
        badge: '3D GUIDE',
        label: sp.label,
        pattern: sp.pattern,
        primaryMuscles: sp.primaryMuscles.slice(),
        secondaryMuscles: sp.secondaryMuscles.slice(),
        muscles: sp.primaryMuscles.concat(sp.secondaryMuscles),
        anchor: sp.anchor,
        camera: { yaw: sp.camera.yaw, pitch: sp.camera.pitch, dist: sp.camera.dist },
        cues: sp.cues.slice(),
        tempo: TEMPO_KEYS.slice(),
        duration: DURATION
      };
      s3d.GUIDE[sp.name] = meta;
      GUIDE[sp.name] = meta;
    });
  }

  SPECS.forEach(function (sp) { NAMES.push(sp.name); });
  register(S3D);

  /* Fast trajectory sampler for 3D path trails (consumed by render_v2 opts.trail). */
  function trailPoints(ch, clipName, frames, targetS3D) {
    var s3d = targetS3D || S3D;
    var meta = (s3d.GUIDE && s3d.GUIDE[clipName]) || GUIDE[clipName];
    var clip = s3d.CLIPS && s3d.CLIPS[clipName];
    if (!meta || !clip) return [];
    var n = frames || 25;
    var pts = [];
    for (var i = 0; i < n; i++) {
      var t = clip.duration * i / (n - 1);
      var ev = s3d.sample(ch, clipName, t);
      var p = ev.fk.p;
      if (meta.anchor.type === 'mid-wrists') {
        pts.push([(p.wrL[0] + p.wrR[0]) * 0.5, (p.wrL[1] + p.wrR[1]) * 0.5, (p.wrL[2] + p.wrR[2]) * 0.5]);
      } else if (meta.anchor.type === 'wrL+wrR') {
        pts.push(p.wrL.slice());
      } else if (meta.anchor.type === 'hips') {
        pts.push(p.hips.slice());
      } else {
        pts.push(p.chest.slice());
      }
    }
    return pts;
  }

  return {
    NAMES: NAMES,
    GUIDE: GUIDE,
    DURATION: DURATION,
    TEMPO_KEYS: TEMPO_KEYS,
    register: register,
    trailPoints: trailPoints
  };
});
