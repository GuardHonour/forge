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
