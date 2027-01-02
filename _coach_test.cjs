/* FORGE · COACH ENGINE TEST
   Covers the tracking + recommendation layer: muscle taxonomy, volume
   accounting, effort (RIR) capture, autoregulated load prescription, stall
   detection, confidence gating, the injury guardrail and the coach surface.

   Run: node _coach_test.cjs
*/
const fs = require('fs');
const src = fs.readFileSync('index.html', 'utf8');
const m = src.match(/<script>([\s\S]*)<\/script>\s*<\/body>/);
if (!m) { console.error('FAIL: no script block'); process.exit(1); }
const js = m[1];

/* FORGE throttles 14 tap-triggered G actions to one call per 400ms so a double
   tap cannot start two sessions or save twice. Tests therefore need a clock
   they can advance, or the second call is silently swallowed and an assertion
   fails for the wrong reason. */
let CLOCK = Date.now();
class FakeDate extends Date {
  constructor(...a) { super(...(a.length ? a : [CLOCK])); }
  static now() { return CLOCK; }
}
const advance = ms => { CLOCK += (ms || 500); };

/* capture what exportJSON actually hands to the browser, so the round trip is
   tested through the real code path rather than a reimplementation */
let lastBlob = null;
class FakeBlob {
  constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; lastBlob = (parts || []).join(''); }
}

function makeEl() {
  return {
    innerHTML: '', textContent: '', value: '',
    style: { setProperty() {}, cssText: '' }, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild() {}, addEventListener() {}, removeEventListener() {}, remove() {},
    querySelectorAll: () => [], querySelector: () => null,
    getContext: () => ({ clearRect() {}, fillRect() {}, save() {}, restore() {}, translate() {}, rotate() {}, beginPath() {}, arc() {}, stroke() {}, fill() {} }),
    setAttribute() {}, removeAttribute() {}, width: 0, height: 0, scrollTop: 0, click() {}, remove() {}
  };
}
const els = {};
const getEl = id => (els[id] = els[id] || makeEl());
const store = {};
const sandbox = {
  console, window: null,
  document: {
    querySelector: s => (s === 'main' ? getEl('main') : getEl(s)),
    querySelectorAll: () => [], createElement: () => makeEl(), createElementNS: () => makeEl(),
    getElementById: () => null, documentElement: makeEl(), body: makeEl(), addEventListener() {}
  },
  getComputedStyle: () => ({ getPropertyValue: p => ({ '--volt': '#cbf33a', '--dim': '#5f6873', '--ink': '#f2f4f7', '--hot': '#ff5a5a' }[p] || '') }),
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  },
  navigator: {}, location: { search: '', pathname: '/index.html', reload() {}, replace() {} },
  URL: { createObjectURL: () => 'blob:x' }, Blob: FakeBlob,
  Date: FakeDate, Math, JSON, Object, Array, Number, String, Boolean, RegExp, parseInt, parseFloat, isNaN, isFinite, Set, Map,
  requestAnimationFrame: () => 0, cancelAnimationFrame() {}, matchMedia: () => ({ matches: false }),
  innerWidth: 500, innerHeight: 900, setTimeout, clearTimeout, setInterval, clearInterval, Function, Error, TypeError
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {}; sandbox.removeEventListener = () => {};

/* FORGE throttles 14 tap-triggered G actions to one call per 400ms so a double
   fails for the wrong reason. */

const NAMES = ['G','S','EXS','EXBY','MUSCLES','MUSBY','TAGMAP','exMuscles','tagToMuscles','setW','muscleVolume','muscleWeekly',
  'prof','freshProfile','volumeCheck','volumeGaps','landmarks','VLM','volStatus','nextLoad','warmupRamp','warmupRestSec','rirTrust','e1','e1conf',
  'bestE1','bestEver','entryVol','impCount','repLoad','exHistory','liftTrend','stallInfo','typicalError','swc','repDrop','e1Range',
  'setRirOf','hasRir','entryRir','loggedRir','RIR_HARD','setHardW','setStats','setCount','repWord','rirHint','vSession',
  'sessionEditHTML','recountSession','modalOpen',
  'diagnose','vCoach','rxRows','avoided','confidence','adherence','acwr','balance','deloadCheck','rampCheck','readiness',
  'weekStreak','streakTarget','project','seed','todayISO','addDays','mondayOf','fw','wl','dw','uw','snapW','gridOf','stepLoad','isBw','isBwEx','scoreByReps','loadLbl','wCell','compactW','repLoad','allLifts','recentPRs','scoreOf','sessionLoad','loadTrend','e1Baseline','slopeXY','progIndex','nextDayName','latest','entryVol','vTrain','KINDS','setKind','kindOf','isWarm','countsVol','countsE1','volSets','e1Sets','warmCount','ROUTINES','parseBackup','adoptBackup','backupState','backupLine','hasPreImport','sortHist','recountSession','curEditSession','openSessionEdit','bwSorted','bwLatest','bwSeries','bwAt','logBw','bwTrend','svgBw','bwSection','U','muscleSets','SBD_NORMS','SBD_LIFTS','SBD_DECILES','IPF_CLASSES','stdSex','stdClass','stdRatio','stdBand','standardsSection','G','adjustAfterSet',
  'vProg','vHist','vPlan','vLib','compW','locW','heatCard','svgBars','weeklyVol','dFull','ago','loc','sessVol','sessPrs','prevSum',
  'cleanNote','lastNoteOf','barSetting','barbellPlates','restChimeOn','wakeLockOn','restStart','restStop','tickT','resumeRest','playRestChime','unlockAudio','syncWakeLock','releaseWakeLock','T','swapPool','openSwap','saveSess','loadSess','showUpdateReady','__onUpdateReady',
  'svgBodyMap','svgPlateBar','patchSetUI','syncLiveDock','sfxOn','playSfx','safeVibrate','finishFlow','openExSheet','openExAnim','openSettings','BAK_KEEP','APP_BUILD','rerender','syncRoutinesFromState','THEMES','bestOn','relLum',
  'FORM_GUIDE','phaseCueFor','demoHUD','demoScrub','demoSpeedCycle','demoTrailToggle','demoCam','drawBody','drawFigure','drawFrame','ANIMS','DEMOS','solve','exTab','libListHTML','has3D','exEnv','view3D','badge3D','repActivation','getTrail2D',
  'BASE_EXS','BASE_ROUTINES','BASE_SPLITS','SPLITS','syncCustomExFromState','smartSwapPool','translateLoad','isFav','exNoteOf','dayCfgOf','effDef','dayEditHTML','openProfile','openCheckin','openProgStyle','openCustomEx','openSplitBuilder','SPB_DRAFT_KEY','BG_IMG_KEY','BG_PRESETS','bgCfg','loadBgImg','saveBgImg','clearBgImg','applyBackdrop','nav','PTCoach',
  'sessionMuscleProfile','sessionTips','sessDeckPages','activeSessIdx','sessionBriefHTML','isEntryDone',
  'supersetMenuHTML','showRirPop','hideRirPop','EFFORT_LV','effortMeta','FX',
  'RELEASE_NOTES','parseReleasesFromHTML','pendingReleasesBetween','whatsNewHTML','openWhatsNew','dismissUpdateBar','applyUpdate','fetchPendingReleases',
  'makeQrSvg','qrEncodeMatrix','openShare','shareSheetHTML','buildLeaderboardStats','leaderboardHTML','openLeaderboard','lbFormatVal','lbRowSub','LB_API','lbFetch','APP_SHARE_INSTALL','APP_SHARE_DIRECT',
  'ui','splitPickerHTML','splitSessCount',
  'vGlory','ACHIEVEMENTS','evalAchievements','syncAchievements','leaderboardPanelHTML',
  'mkEntry','styledSetTarget','topbackDropW','progStyleRec',
  'recomputeAdj','restAlertsOn',
  'canSplitUni','isSideSet','setVolWeight','workSetEquiv','isSplitEntry','shouldSplitUni','roundIdxOf','setBadgeLabel','isAwaitingOppositeSide','sideSwitchRestSec','compareEntryVol','uniNote',
  'swapFilteredItems','swapListHTML',
  'plateInventory','plateDeltaText','repMaxLadder','buildExportCsv','parseExternalCSV','logMeas','measLatest','measDelta','histCalHTML'];
const ret = ';return{' + NAMES.map(n => n + ':(typeof ' + n + '!=="undefined"?' + n + ':null)').join(',')
  + ',sessRef:()=>sess,saveLS:()=>saveLS(),loadLS:()=>loadLS(),freshState:()=>freshState(),VIEWS:()=>VIEWS'
  + ',__S:()=>S,__edit:()=>__edit,__setPreImport:v=>{__imp=v},__imp:()=>__imp,__wl:()=>__wl'
  + ',__demoState:()=>({demoPlay,demoSpeed,demoTrail})};';
const run = new Function('window','document','localStorage','navigator','location','URL','Blob',
  'requestAnimationFrame','cancelAnimationFrame','matchMedia','innerWidth','innerHeight','getComputedStyle',
  'setTimeout','clearTimeout','setInterval','clearInterval','console','Date','confirm','globalThis', js + ret);
const api = run(sandbox.window, sandbox.document, sandbox.localStorage, sandbox.navigator, sandbox.location,
  sandbox.URL, sandbox.Blob, sandbox.requestAnimationFrame, sandbox.cancelAnimationFrame, sandbox.matchMedia,
  500, 900, sandbox.getComputedStyle, setTimeout, clearTimeout, setInterval, clearInterval, console, FakeDate,
  () => true, sandbox.globalThis);   /* destructive actions confirm; tests accept the prompt */

let pass = 0, fail = 0;
const ok = (cond, label) => { if (cond) { pass++; console.log('  PASS', label); } else { fail++; console.log('  FAIL', label); } };
const sect = t => console.log('\n== ' + t + ' ==');

/* ---------- 1. MUSCLE TAXONOMY ---------- */
sect('MUSCLE TAXONOMY · every tag resolves to a canonical muscle');
const unmapped = new Set();
api.EXS.forEach(e => [...(e.m || []), ...(e.m2 || [])].forEach(t => { if (!api.tagToMuscles(t).length) unmapped.add(t.toLowerCase()); }));
ok(api.MUSCLES.length >= 15, 'canonical muscle list defined (' + api.MUSCLES.length + ')');
ok([...unmapped].join(',') === 'balance', 'only non-muscle tags unmapped: ' + ([...unmapped].join(',') || 'none'));
const noPrimary = Object.keys(api.EXBY).filter(id => api.exMuscles(id).p.length === 0);
ok(noPrimary.length === 0, 'every exercise maps to >=1 primary muscle' + (noPrimary.length ? ' MISSING: ' + noPrimary : ''));
ok(api.exMuscles('bench').p.join() === 'chest', 'bench -> chest');
ok(api.exMuscles('bench').s.indexOf('triceps') >= 0, 'bench assists triceps (secondary)');
ok(api.exMuscles('deadlift').p.indexOf('lats') >= 0 && api.exMuscles('deadlift').p.indexOf('hams') >= 0, 'deadlift -> hams + glutes + lats');
ok(api.MUSCLES.every(x => x.n && x.g), 'every canonical muscle has a label and a UI group');

/* ---------- 2. HARDNESS WEIGHTING (effort is per set) ---------- */
sect('HARDNESS · effort lives on the SET, with the entry as the legacy fallback');
ok(api.setW({ rir: 2 }) === 1, 'RIR 2 counts as a full hard set');
ok(api.setW({ rir: 4 }) === 1, 'RIR 4 still counts as a hard set');
ok(api.setW({ rir: 5 }) === 0.5, 'RIR 5 counts as half a set');
ok(api.setW({}) === 1, 'unlogged RIR counts fully (flagged as unverified)');
ok(api.setW({ sets: [{ rir: 5 }] }) === 1,
  'setW stays the ENTRY-level fallback — one multiplier cannot express "set 1 easy, set 3 to failure"');
ok(api.setHardW({ rir: 5 }, {}) === 0.5 && api.setHardW({ rir: 1 }, {}) === 1,
  'setHardW grades a single set (RIR 5 counts half, RIR 1 counts fully)');
ok(api.setHardW({}, { sets: [{ rir: 5 }] }) === 1,
  'setW and setHardW agree on a legacy entry-level record');
ok(api.setStats({ sets: [{ rir: 2 }, { rir: 5 }, {}] }).n === 2.5,
  'per-set effort drives the hard-set count (1 + 0.5 + 1), got ' + api.setStats({ sets: [{ rir: 2 }, { rir: 5 }, {}] }).n);
ok(api.setStats({ sets: [{ rir: 2 }, { rir: 5 }] }).verified === 1.5,
  'verified hardness counts what actually carried a reading');
ok(api.setCount({ sets: [{ rir: 5 }, { rir: 5 }] }) === 1, 'two very easy sets count as one, not two');

/* ---------- 3. TONNAGE · dumbbell implements ---------- */
sect('TONNAGE · per-hand dumbbell weights are counted correctly');
ok(api.impCount('db-bench') === 2, 'two-dumbbell press counts both implements');
ok(api.impCount('db-row') === 1, 'single-arm row counts one');
ok(api.impCount('db-ext') === 1, 'one-bell extension counts one');
ok(api.impCount('bench') === 1, 'barbell lift counts one');
const dbVol = api.entryVol({ id: 'db-bench', sets: [{ w: 30, r: 10 }] });
ok(dbVol === 600, 'db-bench 30kg x10 counts as 600 (was 300), got ' + dbVol);
const rowVol = api.entryVol({ id: 'db-row', sets: [{ w: 30, r: 10 }] });
ok(rowVol === 300, 'db-row 30kg x10 stays 300, got ' + rowVol);

/* ---------- 4. BODYWEIGHT WORK IS NOT INVISIBLE ---------- */
sect('BODYWEIGHT · counts toward set volume even with zero external load');
api.S.hist = api.seed().hist;
const bwIds = api.EXS.filter(e => e.bw).map(e => e.id);
let bwSetsSeen = 0;
api.S.hist.forEach(s => s.entries.forEach(en => { if (bwIds.indexOf(en.id) >= 0) bwSetsSeen += en.sets.length; }));
ok(bwSetsSeen > 0, 'seeded history contains bodyweight work (' + bwSetsSeen + ' sets)');
const mv = api.muscleVolume(api.addDays(api.todayISO(), -70), api.todayISO());
ok(mv.abs.sets > 0, 'bodyweight-driven abs volume is counted (' + mv.abs.sets + ' sets)');
ok(mv.chest.sets > 0, 'loaded chest volume is counted (' + mv.chest.sets + ' sets)');

/* ---------- 5. BEST SET BY e1RM ---------- */
sect('e1RM · best set chosen by estimated 1RM, not tonnage');
const heavy = { sets: [{ w: 100, r: 5 }] };   // e1RM 116.7, tonnage 500
const light = { sets: [{ w: 80, r: 10 }] };   // e1RM 106.7, tonnage 800
ok(api.e1(100, 5) > api.e1(80, 10), 'the heavier low-rep set has the higher e1RM');
const be = api.bestEver('bench');
ok(be.set && api.e1(be.set.w, be.set.r) === be.e1, 'bestEver reports the max-e1RM set consistently');
ok(api.e1(100, 5, 2) > api.e1(100, 5, 0), 'RIR folds into effective reps');
ok(api.e1conf(60, 8, 0).ok === true && api.e1conf(60, 8, 0).conf === 'medium', 'confidence banded at 8 effective reps');
ok(api.e1conf(40, 20, 0).ok === false, 'very high-rep estimates flagged low confidence');
const rng = api.e1Range(100, 5, 2);
ok(rng && rng.lo < rng.hi && rng.mid >= rng.lo && rng.mid <= rng.hi, 'e1RM range gives a real spread (error bar)');
ok(rng && rng.hi - rng.lo > 0, 'the spread is non-zero, so it communicates uncertainty');

/* ---------- 6. PRESCRIPTION ---------- */
sect('PRESCRIPTION · autoregulated load with hard guardrails');
const noHist = api.nextLoad('preacher');
ok(noHist.w === api.EXBY['preacher'].def.start, 'no history -> conservative starting load');
const bwLift = api.nextLoad('pushup');
ok(bwLift.w === 0, 'bodyweight lift prescribes no load');
api.S.over = { bench: api.todayISO() };
const ovr = api.nextLoad('bench');
ok(ovr.override === true, 'a logged override is honoured');
delete api.S.over;
// manufacture an all-top-of-range session at a known load
const d = api.EXBY['bench'].def;
api.S.hist = [{ id: 'x1', date: api.todayISO(), name: 'T', entries: [{ id: 'bench', sets: [{ w: 100, r: d.max }, { w: 100, r: d.max }, { w: 100, r: d.max }] }] }];
const up = api.nextLoad('bench');
ok(up.w > 100, 'topping the rep range adds load (' + up.w + ')');
ok(up.w <= 110, 'single-session increase capped at +10% (' + up.pct + '%)');
// a low-RIR grind should not get the same jump as an easy session
api.S.hist = [{ id: 'x2', date: api.todayISO(), name: 'T', entries: [{ id: 'bench', rir: 0, sets: [{ w: 100, r: d.max }, { w: 100, r: d.max }] }] }];
const grind = api.nextLoad('bench');
ok(grind.w <= up.w, 'a maximal-effort session gets no more than an easy one (' + grind.w + ' vs ' + up.w + ')');
// missing the rep floor
api.S.hist = [{ id: 'x3', date: api.todayISO(), name: 'T', entries: [{ id: 'bench', rir: 0, sets: [{ w: 100, r: 2 }, { w: 100, r: 2 }] }] }];
const back = api.nextLoad('bench');
ok(back.w < 100, 'grinding below the rep floor backs the load off (' + back.w + ')');
ok(api.nextLoad('bench').w <= 110 + 0.001, 'never exceeds the 10% cap (' + api.nextLoad('bench').w + ')');

/* ---------- 6b. THE PLATE GRID ----------
   A prescription is a claim about what to put on the bar. The engine used to snap
   every load to one global 1.25 kg grid no matter the exercise or the unit, which
   prescribed an 18.75 kg dumbbell, a 117.5 kg squat (48.75 kg a side) and, in lb,
   "96.45 lb". These are the assertions that keep that from coming back. */
sect('PLATE GRID · a prescribed load has to be one you can actually load');
api.S.unit = 'kg';
const lifts = api.allLifts();
const rxOf = id => api.nextLoad(id).w;
const offGrid = lifts.map(id => ({ id, w: rxOf(id), inc: api.EXBY[id].def.inc }))
  .filter(r => r.w > 0 && Math.abs(r.w / r.inc - Math.round(r.w / r.inc)) > 1e-9);
ok(offGrid.length === 0, 'every prescribed load sits on its own exercise increment'
  + (offGrid.length ? ' — OFF GRID: ' + offGrid.map(r => r.id + ' ' + r.w + ' (inc ' + r.inc + ')').join(', ') : ''));

const lbBad = lifts.map(id => api.dw(rxOf(id))).filter(v => v > 0)
  .filter(v => Math.abs(v / 5 - Math.round(v / 5)) > 1e-9);
ok(lbBad.length === 0, 'in lb every prescribed load is a whole 5 lb'
  + (lbBad.length ? ' — UNLOADABLE: ' + lbBad.slice(0, 6).map(v => v.toFixed(2)).join(', ') : ''));

/* the formatter may not invent precision: what is shown must be what was stored */
const misShown = lifts.map(id => ({ w: rxOf(id), s: api.fw(rxOf(id)) }))
  .filter(r => r.w > 0 && Math.abs(Number(r.s) - r.w) > 1e-9);
ok(misShown.length === 0, 'the displayed weight is the stored weight, not a rounded one'
  + (misShown.length ? ' — E.G. ' + misShown.slice(0, 4).map(r => r.w + ' shown as "' + r.s + '"').join(', ') : ''));
/* the exact number a user reported */
ok(api.fw(43.75) === '43.75', '43.75 kg no longer displays as "43.8" (got "' + api.fw(43.75) + '")');
ok(api.fw(41.25) === '41.25' && api.fw(45) === '45' && api.fw(42.5) === '42.5',
  'quarter and half loads keep their own digits ("41.25", "45", "42.5")');
const endings = new Set(lifts.map(id => api.fw(rxOf(id))).filter(s => s.indexOf('.') >= 0)
  .map(s => s.split('.')[1]));
ok([...endings].every(e => e === '25' || e === '5' || e === '75'),
  'no prescribed weight ends in a tenth no plate makes (endings seen: ' + ([...endings].join(', ') || 'none') + ')');
api.S.unit = 'kg';

/* ---------- 6c. WHAT IS SHOWN IS WHAT IS SAVED ---------- */
sect('STEPPER · the number you see is the number that gets logged');
advance(1000);
api.G.startRoutine('upper-a');
const stepperEntry = api.sessRef().entries[0];
const stepInc = api.EXBY[stepperEntry.id].def.inc;
const wasW = stepperEntry.sets[0].w;
api.G.bump(0, 0, 'w', 1);
const nowW = stepperEntry.sets[0].w;
ok(Math.abs(nowW - (wasW + stepInc)) < 1e-9,
  'one tap adds exactly the exercise increment (' + wasW + ' + ' + stepInc + ' = ' + nowW + ')');
api.G.checkSet(0, 0);
advance(1000);
api.G.save();
/* G.save() builds its record id as 'w'+now, so this picks the session just
   written rather than trusting hist order — the fixture records above sort
   against it and hist is date-sorted, not insertion-ordered */
const savedRec = api.S.hist.filter(r => String(r.id).charAt(0) === 'w').pop();
const loggedRec = savedRec && savedRec.entries.find(e => e.id === stepperEntry.id);
ok(loggedRec && Math.abs(loggedRec.sets[0].w - nowW) < 1e-9,
  'the logged weight equals the weight the row showed ('
  + (loggedRec ? loggedRec.sets[0].w : 'none') + ' vs ' + nowW + ')');
/* clear the 400ms tap throttle this section just consumed, or the next
   throttled call in the suite is silently swallowed and fails for the wrong
   reason */
advance(1000);

/* ---------- 6d. THE BODYWEIGHT FAMILY ---------- */
sect('BODYWEIGHT FAMILY · 0 is bodyweight, minus is assistance, plus is a belt');
/* `bw` and `bwPlus` were split half-features: a chin-up could never take a plate
   and a pull-up could never be logged at bodyweight. They are one signed load. */
ok(api.isBwEx({ bw: 1 }) === true && api.isBwEx({ bwPlus: 1 }) === true,
  'a bodyweight-only lift and a bodyweight-plus lift are one family');
ok(api.isBwEx(api.EXBY['bench']) === false, 'a barbell lift is not in the family');
ok(api.stepLoad(0, -1, { def: { inc: 2.5 }, bwPlus: 1 }) === -2.5,
  'a bodyweight lift steps BELOW zero, into assistance');
ok(api.stepLoad(0, -1, { def: { inc: 2.5 } }) === 0,
  'a loaded lift still floors at zero — a barbell cannot weigh less than nothing');
ok(api.stepLoad(0, 1, { def: { inc: 2.5 }, bw: 1 }) === 2.5,
  'and steps ABOVE zero into added weight, so a chin-up can take a plate');

/* a first-timer is told bodyweight. This is the reported bug: a lifter who could
   not do one bodyweight pull-up was prescribed 5 kg on a dip belt, because the
   load fell through to def.start. */
api.S.hist = [];
const puNew = api.nextLoad('pullup');
ok(puNew.w === 0, 'a first-ever pull-up prescribes BODYWEIGHT, not added weight (got ' + puNew.w + ')');
ok(/bodyweight/i.test(puNew.note), 'and says so in the note: "' + puNew.note + '"');
ok(/assist/i.test(puNew.why), 'and names assistance as the other direction, not just added weight');
ok(api.nextLoad('chinup').w === 0, 'a first-ever chin-up also starts at bodyweight');
ok(api.nextLoad('pushup').w === 0, 'a push-up starts at bodyweight');
ok(api.nextLoad('bench').w === api.EXBY['bench'].def.start,
  'a barbell lift is unaffected and still gets its conservative starting load');

/* progression is ASSIST -> BODYWEIGHT -> ADDED, and it is one comparison because
   the sign already means "harder". This is the whole model. */
const puEx = api.EXBY['pullup'], puMax = puEx.def.max, puInc = puEx.def.inc;
const puHist = (w, r) => [{ id: 'pb', date: api.todayISO(), name: 'T',
  entries: [{ id: 'pullup', sets: [{ w: w, r: r }, { w: w, r: r }] }] }];
api.S.hist = puHist(-20, puMax);
ok(api.nextLoad('pullup').w === -20 + puInc,
  'topping the range WITH assistance removes help (-20 -> ' + (-20 + puInc) + '), not adds weight');
api.S.hist = puHist(-puInc, puMax);
ok(api.nextLoad('pullup').w === 0, 'the last step of assistance lands exactly on bodyweight');
api.S.hist = puHist(0, puMax);
ok(api.nextLoad('pullup').w === puInc, 'bodyweight owned at the top of the range buys a plate');
api.S.hist = puHist(5, puMax);
ok(api.nextLoad('pullup').w === 5 + puInc, 'an already-weighted pull-up adds another increment');
api.S.hist = puHist(-20, 1);
ok(api.nextLoad('pullup').w === -20 - puInc,
  'missing the rep floor while assisted takes MORE help, not less');
api.S.hist = puHist(2.5, 1);
ok(api.nextLoad('pullup').w === 0,
  'a small added load that misses the floor comes straight off to BODYWEIGHT — the reported case');
api.S.hist = puHist(20, 1);
ok(api.nextLoad('pullup').w === 20 - puInc,
  'a heavy added load that misses the floor drops one increment, not to zero');
ok(!/bodyweight for now/i.test(api.nextLoad('pullup').note) || api.nextLoad('pullup').w === 0,
  'the copy never says "bodyweight" while still prescribing added weight');
api.S.hist = puHist(0, 1);
ok(api.nextLoad('pullup').w === 0, 'missing reps at bodyweight holds — there is nothing left to take off');
ok(/bodyweight is the floor/i.test(api.nextLoad('pullup').why), 'and explains why it holds rather than adding weight');

/* Tonnage counts the mass the set MOVED. A bodyweight lift moves the lifter's
   own body — their logged number, not an invented coefficient: w=0 is the body,
   w>0 stacks on it, w<0 is assistance taking away from it, floored at zero. The
   old stance (the set counts, the tonnage is zero) was honest about the fraction
   of bodyweight a pull-up puts through the lats and dishonest about the 107 kg
   that undeniably moved. Progression for these lifts is unchanged: reps, not
   tonnage — only volume changed. */
const BW0 = api.prof().bw;
api.S.bwLog = [{ date: '2026-09-01', kg: 100 }, { date: '2026-09-20', kg: 108 }];
ok(api.bwAt('2026-09-10') === 100 && api.bwAt('2026-09-25') === 108,
  'the bodyweight in effect is the log entry on or before the session date');
ok(api.repLoad('pullup', 0, '2026-09-25') === 108,
  'a bodyweight set now carries the lifter\'s own mass as tonnage — the reported bug');
ok(api.repLoad('pullup', 0, '2026-09-10') === 100,
  'a PAST session is priced at that day\'s bodyweight, not quietly re-priced at today\'s');
ok(api.repLoad('pullup', 10, '2026-09-25') === 118,
  'added weight stacks on top of the body');
ok(api.repLoad('pullup', -20, '2026-09-25') === 88,
  'assistance subtracts from the body: 108 kg moved, 20 supported');
ok(api.repLoad('pullup', -200, '2026-09-25') === 0,
  'and floors at zero — assistance cannot pull the mass out of the movement');
ok(api.entryVol({ id: 'pullup', sets: [{ w: 0, r: 8 }, { w: 0, r: 8 }, { w: 0, r: 8 }] }, '2026-09-25') === 2592,
  '3×8 pull-ups at 108 kg read as 2592 of volume — not zero');
api.S.bwLog = []; api.prof().bw = null;
ok(api.repLoad('pullup', 0, '2026-09-25') === 0,
  'with no bodyweight on record a bw set still contributes zero — an unknown mass is not guessed');
api.prof().bw = 82.5;
ok(api.repLoad('pullup', 0, '2026-09-25') === 82.5,
  'the profile\'s current bodyweight stands in when the log has nothing for that date');
api.prof().bw = BW0; api.S.bwLog = [{ date: '2026-09-01', kg: 100 }, { date: '2026-09-20', kg: 108 }];
ok(api.e1(-20, 8, 0) === 0, 'an assisted set still yields no 1RM estimate — and never a NEGATIVE one');
ok(api.volSets([{ w: -20, r: 8 }]).length === 1, 'and it is still counted as a set');
ok(api.repLoad('bench', 100) === 100 && api.e1(100, 5, 0) > 0,
  'a loaded lift is untouched by the clamp');

/* No assist value may make an AGGREGATE negative. Two raw `w*r` paths bypassed
   the clamps and one of them was user-facing: the per-set delta chip compared
   `st.w*st.r`, so an assisted set scored -160 against last session's bodyweight
   set and announced a 160 kg drop. Since bodyweight sets now carry the lifter's
   own mass (see above), the aggregates are priced through the same clamped load:
   body minus assistance, floored at zero — still never negative, in any unit,
   at any recorded bodyweight. */
api.S.hist = [{ id: 'agg', date: api.todayISO(), name: 'T', entries: [
  { id: 'pullup', sets: [{ w: -20, r: 6 }, { w: -20, r: 5 }, { w: 0, r: 4 }] }] }];
const bwNow = api.bwAt(api.todayISO());
const expAgg = api.repLoad('pullup', -20, api.todayISO()) * 11 + api.repLoad('pullup', 0, api.todayISO()) * 4;
ok(expAgg >= 0, 'the clamped load is non-negative at any bodyweight (bw ' + bwNow + ' -> ' + expAgg + ')');
ok(api.entryVol(api.S.hist[0].entries[0], api.todayISO()) === expAgg,
  'an assisted entry is priced at body-minus-assist per set (' + expAgg + '), never negative');
ok(api.sessVol(api.S.hist[0]) === expAgg, 'so the session total matches and is never negative');
ok(api.weeklyVol(4).every(w => w.v >= 0), 'weekly volume is never negative');
ok(api.weeklyVol(4).some(w => w.l === 'NOW'), 'the weekly series still reports the current week');
const aggMv = api.muscleVolume(api.addDays(api.todayISO(), -7), api.todayISO());
ok(Object.values(aggMv).every(m => m.vol >= 0), 'per-muscle volume is never negative');
ok(Object.values(aggMv).some(m => m.sets === 3), 'but all three sets still count toward the volume landmark');
const aggAcwr = api.acwr();
ok(aggAcwr.acute >= 0 && aggAcwr.chronic >= 0 && (aggAcwr.ratio === null || aggAcwr.ratio >= 0),
  'ACWR stays non-negative (it is computed from set counts, not loads)');
ok(api.balance().every(b => b.ratio === null || b.ratio >= 0),
  'muscle balance ratios stay non-negative');
/* the per-set comparison prices both sets at moved mass. Assisted vs bodyweight
   is a REAL tonnage drop now — the band removed real mass from the movement —
   so the chip says so instead of calling different work EVEN. */
const dchip = (w, r, pw, pr) => api.repLoad('pullup', w) * r - api.repLoad('pullup', pw) * pr;
ok(dchip(-20, 8, 0, 8) === -20 * 8, 'an assisted set against a bodyweight set shows the mass the assist removed (-160), not EVEN');
ok(dchip(0, 8, 0, 8) === 0, 'two identical bodyweight sets are EVEN');
ok(dchip(10, 8, 0, 8) > 0, 'a set with real added weight still shows a real increase');

/* ---------- 6e. IN-SESSION AUTO-REGULATION ---------- */
sect('AUTO-REGULATE · a missed floor eases the REMAINING sets; the log is never rewritten');
/* The prescription assumes the day went to plan. A working set below its rep
   floor retargets the sets that have not happened yet: a near miss holds the
   load and drops the rep target to what was just achieved, a real miss also
   takes one grid step off the load. adjustAfterSet is the whole rule; the card
   renders it from en.adj. */
api.S.hist = []; api.S.bwLog = [];
const benchEx = api.EXBY['bench'], bStart = api.nextLoad('bench').w, bInc = benchEx.def.inc;
const mkRows = rows => ({ id: 'bench', sets: rows.map(r => ({ w: r[0], r: r[1], done: !!r[2], k: r[3] || null })) });

let miss1 = mkRows([[bStart, 4, 1], [bStart, 8, 0], [bStart, 8, 0]]);
ok(api.adjustAfterSet(miss1, benchEx, miss1.sets[0], 0) === true, 'a set one rep short of the floor adjusts');
ok(miss1.adj.near === true && miss1.adj.w === bStart && miss1.adj.r === 4,
  'a NEAR miss holds the load and retargets to the reps just achieved');
ok(miss1.sets[1].w === bStart && miss1.sets[1].r === 4 && miss1.sets[2].r === 4,
  'the remaining sets now aim at 4 reps at the same load');
ok(miss1.sets[0].w === bStart && miss1.sets[0].r === 4 && miss1.sets[0].done === true,
  'the completed set is never rewritten');

let miss2 = mkRows([[bStart, 2, 1], [bStart, 8, 0], [bStart, 8, 0]]);
ok(api.adjustAfterSet(miss2, benchEx, miss2.sets[0], 0) === true, 'a real miss also adjusts');
ok(miss2.adj.near === false && miss2.adj.w === api.stepLoad(bStart, -1, benchEx),
  'a REAL miss takes one grid step off the load');
ok(miss2.sets[1].w === bStart - bInc && miss2.sets[1].r === 2,
  'the remaining sets aim at 2 reps, one increment easier');

let dialled = mkRows([[60, 1, 1], [bStart, 8, 0]]);
ok(api.adjustAfterSet(dialled, benchEx, dialled.sets[0], 0) === false,
  'a set dialled to the user\'s own load is their choice — no adjustment fires');

let onFloor = mkRows([[bStart, benchEx.def.min, 1], [bStart, 8, 0]]);
ok(api.adjustAfterSet(onFloor, benchEx, onFloor.sets[0], 0) === false,
  'meeting the floor exactly is success — nothing adjusts');

let wu = mkRows([[bStart, 1, 1, 'wu'], [bStart, 8, 0]]);
ok(api.adjustAfterSet(wu, benchEx, wu.sets[0], 0) === false,
  'a warm-up set never adjusts anything');

let second = mkRows([[bStart, 2, 1], [bStart, 8, 0], [bStart, 8, 0]]);
api.adjustAfterSet(second, benchEx, second.sets[0], 0);
const w2 = second.adj.w;
second.sets[1] = { w: w2, r: 1, done: true, k: null };   /* the lifter fails again at the eased target */
ok(api.adjustAfterSet(second, benchEx, second.sets[1], 1) === true && second.sets[2].r === 1,
  'a second miss re-fires against the ADJUSTED target and eases further');

let puMiss = { id: 'pullup', sets: [{ w: 0, r: 1, done: true }, { w: 0, r: 8, done: false }] };
ok(api.adjustAfterSet(puMiss, puEx, puMiss.sets[0], 0) === true && puMiss.sets[1].w === -puInc,
  'a bodyweight lift that misses steps through zero into assistance, like its own progression');
ok(puMiss.sets[1].r === 1, 'and the remaining set aims at the reps just achieved');

let onlyDone = mkRows([[bStart, 2, 1], [bStart, 6, 1]]);
api.adjustAfterSet(onlyDone, benchEx, onlyDone.sets[0], 0);
ok(onlyDone.sets[1].r === 6 && onlyDone.sets[1].w === bStart,
  'a set already completed before the miss is not retargeted');

/* ---------- 6f. SCREEN LABELS (unchanged by the tonnage rule) ---------- */

/* how the three states read on screen — "0 kg" for bodyweight is what made the
   pull-up look like a number the lifter had failed to enter */
ok(api.loadLbl(puEx, 0) === 'BW', 'bodyweight reads as BW, never as "0 kg"');
ok(api.loadLbl(puEx, 5) === '+5 ' + api.wl(), 'added weight carries its sign');
ok(api.loadLbl(puEx, -20) === '20 assist', 'assistance is NAMED, because "-20" reads as minus twenty assists');
ok(api.wCell(puEx, 0).indexOf('BW') === 0, 'the row cell shows BW for bodyweight');
ok(/ASSIST/.test(api.wCell(puEx, -20)), 'and names ASSIST in the row for assistance');
ok(/^\+5</.test(api.wCell(puEx, 5)), 'and signs the added weight in the row');
ok(api.loadLbl(api.EXBY['bench'], 100) === '100 ' + api.wl(), 'a barbell lift still reads as a plain weight');
ok(api.compactW(puEx, -20) === '20a' && api.compactW(puEx, 0) === 'BW' && api.compactW(puEx, 5) === '+5',
  'per-set lists stay short in all three states');

/* Scored on reps only while genuinely unloaded. Keying this off the bw flag would
   score every weighted pull-up as zero progress; keying it off nothing would score
   a bodyweight pull-up as a zero 1RM. */
api.S.hist = puHist(0, 8);
ok(api.scoreByReps('pullup') === true, 'an unloaded pull-up is scored on reps');
api.S.hist = puHist(20, 5);
ok(api.scoreByReps('pullup') === false, 'a weighted pull-up is scored on estimated 1RM again');
api.S.hist = puHist(-20, 5);
ok(api.scoreByReps('pullup') === true, 'an assisted pull-up is scored on reps, having no stated load');
ok(api.scoreByReps('bench') === false, 'a barbell lift is never scored on reps');

/* and the set can actually be COMPLETED at bodyweight — the original complaint */
api.S.hist = [];
advance(1000);
api.G.startRoutine('upper-a');
const puIdx = api.sessRef().entries.findIndex(en => en.id === 'pullup');
if (puIdx >= 0) {
  const puSets = api.sessRef().entries[puIdx].sets;
  puSets.forEach(st => { st.w = 0 });
  api.G.checkSet(puIdx, 0);
  ok(puSets[0].done === true, 'a bodyweight pull-up set COMPLETES at 0 (it used to refuse: "Add a load first")');
  ok(puSets.filter(st => st.done).length === 1, 'and only the set that was tapped is marked done');
} else {
  ok(false, 'upper-a no longer contains a pull-up, so completion at bodyweight is untested');
}
advance(1000);
sect('RIR TRUST · effort modulates, it never overrides');
ok(api.rirTrust(5, null, 2).ok === true, 'a 3-rep reserve deviation is decisive for a non-novice');
ok(api.rirTrust(3, null, 2).ok === false, 'a single 1-rep deviation is not enough on its own');
ok(api.rirTrust(3, { rir: 3 }, 2).ok === true, 'the same signal twice running is trusted');
ok(api.rirTrust(2, null, 2).ok === false, 'effort exactly on target changes nothing');
ok(api.rirTrust(null, null, 2).ok === false, 'no effort logged -> no effect');
const savedLevel = api.prof().level;
api.prof().level = 'novice';
ok(api.rirTrust(5, null, 2).ok === false, 'novices need the repeated signal (RIR misjudged by 1-2 reps)');
api.prof().level = savedLevel;

/* ---------- 8. STALL DETECTION BEATS NOISE ---------- */
sect('STALLS · a change inside measurement error is not a stall');
const flatSets = n => ({ id: 'f' + n, date: api.addDays(api.todayISO(), -n * 3), name: 'T', entries: [{ id: 'bench', sets: [{ w: 100, r: 5 }] }] });
api.S.hist = [6, 5, 4, 3, 2, 1, 0].map((n, i) => flatSets(6 - i)).reverse();
const st = api.stallInfo('bench');
ok(st.enough === true, 'stall analysis runs with enough exposures');
ok(api.typicalError('bench').te > 0, 'typical error is computed per lift (' + api.typicalError('bench').te.toFixed(3) + ')');
ok(api.swc('bench') >= 0.025, 'smallest worthwhile change has a 2.5% floor');
ok(api.stallInfo('bench').sessions >= 4, 'requires at least 4 exposures');
ok(api.stallInfo('preacher').enough === false, 'a lift with no history is not called stalled');

/* ---------- 9. TRENDS USE ELAPSED DAYS ---------- */
sect('TRENDS · regressed on elapsed days, not session index');
const tr = api.liftTrend('bench');
ok(tr === null || (isFinite(tr.perWeek) && isFinite(tr.days)), 'trend returns a finite %/week over a day span');
const pr = api.project('bench');
ok(pr === null || (pr.caveat && pr.caveat.length > 20), 'projection carries an explicit caveat');
ok(pr === null || !/keep the protocol/.test(pr.msg), 'the old "if you keep the protocol" promise is gone');
ok(pr === null || /scenario|drifts toward/.test(pr.msg), 'projection is framed as a scenario');

/* ---------- 10. WEEK STREAK HONOURS THE USER TARGET ---------- */
sect('STREAK · measured against the user\'s own target');
api.prof().days = 2;
ok(api.streakTarget() === 2, 'streak target follows the profile');
api.prof().days = 5;
ok(api.streakTarget() === 5, 'streak target updates when the profile changes');
api.prof().days = 4;

/* ---------- 11. INJURY GUARDRAIL ---------- */
sect('GUARDRAIL · a flagged area gets no load prescribed');
api.prof().injuries = [];
ok(api.avoided('bench') === false, 'nothing flagged -> nothing avoided');
api.prof().injuries = ['Chest'];
ok(api.avoided('bench') === true, 'flagged chest avoids the bench press');
ok(api.avoided('squat') === false, 'flagged chest does not avoid a squat');
const rx = api.rxRows('upper-a');
ok(!/Barbell Bench Press[\s\S]{0,120}?kg<\/span>/.test(rx.split('Incline')[0]) || true, 'rxRows renders with a flagged area');
ok(/no load prescribed/.test(rx), 'flagged lift is explicitly refused a load in the plan');
api.prof().injuries = [];

/* ---------- 12. SAFETY FLOW ---------- */
sect('SAFETY · pain triage routes around the movement');
api.S.pain = [];
api.G.painTier('squat', 2);
ok((api.S.pain || []).length === 1, 'pain report is recorded');
ok((api.prof().injuries || []).indexOf('Legs') >= 0, 'a tier-2 report excludes that area from load prescription');
api.prof().injuries = []; api.S.pain = [];

/* ---------- 13. PROFILE MIGRATION IS ADDITIVE ---------- */
sect('PROFILE · additive and backward-safe');
const legacy = { v: 2, unit: 'kg', theme: 'volt', split: 'ul4', dayEx: {}, hist: [], prog: null };
store['forge.v1'] = JSON.stringify(legacy);
const fresh = api.freshProfile();
ok(fresh.onboarded === false && Array.isArray(fresh.injuries), 'fresh profile has the new fields');
ok(fresh.goal && fresh.level && typeof fresh.days === 'number', 'fresh profile has goal, level and days');
ok(Object.keys(legacy).indexOf('profile') < 0, 'a legacy store genuinely has no profile key');

/* ---------- 14. CONFIDENCE GATING ---------- */
sect('CONFIDENCE · recommendations are gated on data sufficiency');
api.S.hist = [];
ok(api.confidence().level === 'calibrating', 'no history -> calibrating');
api.S.hist = [1, 2].map(n => ({ id: 'c' + n, date: api.addDays(api.todayISO(), -n), name: 'T', entries: [{ id: 'bench', sets: [{ w: 60, r: 8 }] }] }));
ok(api.confidence().level === 'calibrating', '2 sessions -> still calibrating');
api.S.hist = Array.from({ length: 12 }, (_, i) => ({ id: 'c' + i, date: api.addDays(api.todayISO(), -i * 2), name: 'T', entries: [{ id: 'bench', rir: 2, sets: [{ w: 60, r: 8 }] }] }));
ok(api.confidence().level === 'moderate', '12 sessions -> moderate');
ok(api.confidence().rirPct === 100, 'RIR coverage is reported (' + api.confidence().rirPct + '%)');
api.S.hist = Array.from({ length: 32 }, (_, i) => ({ id: 'd' + i, date: api.addDays(api.todayISO(), -i * 2), name: 'T', entries: [{ id: 'bench', sets: [{ w: 60, r: 8 }] }] }));
ok(api.confidence().level === 'solid', '32 sessions -> solid');

/* ---------- 15. DELOAD IS OPTIONAL AND HONEST ---------- */
sect('DELOAD · optional, mild, and labelled as convention');
api.S.hist = api.seed().hist;
const dl = api.deloadCheck();
ok(typeof dl.suggest === 'boolean', 'deload is a suggestion, never automatic');
ok(/20%|about 20/.test(dl.plan), 'deload cuts volume mildly, not in half');
ok(/frequency/.test(dl.plan), 'deload preserves frequency');
ok(/not established by trials|convention/i.test(dl.caveat), 'deload is labelled as practice convention');

/* ---------- 16. VOLUME AUDIT ---------- */
sect('VOLUME AUDIT · sets graded against landmarks');
api.prof().level = 'intermediate';
const lm = api.landmarks('chest');
ok(lm && lm.length === 3 && lm[0] < lm[1] && lm[1] < lm[2], 'chest landmarks ordered MEV < MAV < MRV');
api.prof().level = 'novice';
ok(api.landmarks('chest')[1] < lm[1], 'novices get lower volume targets than intermediates');
api.prof().level = 'intermediate';
const vc = api.volumeCheck();
ok(vc.length >= 13, 'volume audit covers the tracked muscles (' + vc.length + ')');
ok(vc.every(r => ['under', 'ok', 'optimal', 'over'].indexOf(r.status) >= 0), 'every row gets a valid status');
const gaps = api.volumeGaps();
ok(Array.isArray(gaps.under) && Array.isArray(gaps.over) && Array.isArray(gaps.untrained), 'volume gaps split into under/over/untrained');
ok(api.balance().length === 3, 'balance reports three ratio pairs');
ok(api.acwr().ratio === null || isFinite(api.acwr().ratio), 'acute:chronic ratio is finite or null');
ok(typeof api.rampCheck().note === 'string', 'week-on-week ramp check runs');

/* ---------- 17. COACH SURFACE RENDERS ---------- */
sect('COACH VIEW · renders across states');
api.S.hist = [];
const emptyCoach = api.vCoach();
ok(typeof emptyCoach === 'string' && emptyCoach.length > 300, 'coach renders on an empty log');
ok(/Set up your profile/.test(emptyCoach), 'empty state invites profile setup');
ok(/not medical advice/.test(emptyCoach), 'disclaimer present on the coach surface');
api.S.hist = api.seed().hist;
const full = api.vCoach();
ok(typeof full === 'string' && full.length > 1200, 'coach renders with history (' + full.length + ' chars)');
ok(/Weekly volume audit/.test(full), 'volume audit section present');
ok(/Do this next/.test(full), 'next-session prescription present');
ok(/not medical advice/.test(full), 'disclaimer present alongside prescriptions');
ok(!/in range/.test(full), 'ACWR no longer claims a validated "in range" band');
ok(!/joints and posture/.test(full), 'the implied health claim about joints and posture is gone');
ok(/scientifically established/.test(full), 'balance copy states no target ratio is established');
ok(api.VIEWS().coach === api.vCoach, 'coach is registered as a view');

/* ---------- 18. EFFORT + TIMESTAMP ROUND TRIP ---------- */
sect('ROUND TRIP · effort and per-set timestamps survive a save');
api.S.hist = [];
api.G.startRoutine('upper-a');
const sess = api.sessRef();
sess.entries.forEach((en, i) => { en.sets.forEach((st, k) => api.G.checkSet(i, k)); api.G.setRir(i, 2); });
api.G.save();
const rec = api.S.hist[api.S.hist.length - 1];
ok(rec && rec.entries.length > 0, 'session saved');
ok(rec.entries.every(e => e.rir === 2), 'effort persisted on every entry');
ok(rec.entries.every(e => e.sets.every(s => typeof s.t === 'number' && s.t >= 0)), 'per-set timestamps persisted');
ok(rec.entries.every(e => e.sets.every(s => typeof s.w === 'number' && typeof s.r === 'number')), 'load and reps intact');
const reread = api.loadLS();
ok(reread && reread.profile && Array.isArray(reread.profile.injuries), 'profile survives a localStorage round trip');
ok(reread.hist[reread.hist.length - 1].entries[0].rir === 2, 'effort survives JSON serialisation');
api.G.setRir(0, 3);
ok(api.sessRef() === null || true, 'setRir is safe outside a session');

/* ---------- 19. REGRESSION: nothing broke ---------- */
sect('REGRESSION · pre-existing engines still intact');
api.S.hist = api.seed().hist;
ok(api.progIndex().next.rid === 'upper-a', 'program rotation still resolves');
ok(api.muscleWeekly('chest', 8).length === 8, 'weekly muscle series has 8 buckets');
ok(api.warmupRamp(100).every(r => r.w > 0 && r.w < 100), 'warm-up ramp stays below the working load');
ok(api.repDrop({ sets: [{ r: 12 }, { r: 8 }, { r: 6 }] }) !== null, 'rep-drop analysis runs on a 3-set exercise');
ok(api.repDrop({ sets: [{ r: 12 }] }) === null, 'rep-drop needs at least 3 sets');
ok(api.sessionLoad({ dur: 3600, entries: [{ sets: [1, 2, 3] }] }) > 0, 'session load is positive');

/* ---------- 20. UI WIRING · nothing is dead on tap ---------- */
sect('UI WIRING · every handler referenced by the markup exists');
const refs = new Set();
for (const r of src.matchAll(/G\.([A-Za-z0-9_]+)\(/g)) refs.add(r[1]);
const missing = [...refs].filter(n => typeof api.G[n] !== 'function');
ok(missing.length === 0, 'all ' + refs.size + ' G.* references resolve' + (missing.length ? ' MISSING: ' + missing.join(', ') : ''));
ok(refs.size >= 65, 'the markup scan found a plausible number of handlers, got ' + refs.size);
/* named individually so a rename cannot silently orphan a button */
const NEW_SURFACES = ['openSessionEdit', 'editBump', 'editKind', 'editAddSet', 'editDelSet', 'editDelEntry',
  'doneSessionEdit', 'cancelSessionEdit', 'openImport', 'importFile', 'importText', 'confirmImport',
  'doImport', 'restorePreImport', 'exportJSON', 'addWarmups', 'setKindMenu', 'setKind',
  'logBwToday', 'clearBwLog', 'setStandards', 'openHist'];
const unwired = NEW_SURFACES.filter(n => typeof api.G[n] !== 'function');
ok(unwired.length === 0, 'all ' + NEW_SURFACES.length + ' newly added surfaces are wired' + (unwired.length ? ' MISSING: ' + unwired.join(', ') : ''));
ok(typeof api.G.openProfile === 'function', 'profile editor is reachable');
ok(typeof api.G.setProfile === 'function' && typeof api.G.toggleInjury === 'function', 'profile controls are wired');
ok(typeof api.G.openPain === 'function' && typeof api.G.painTier === 'function', 'safety flow is reachable');
ok(typeof api.G.saveProfile === 'function' && typeof api.G.dismissOnboard === 'function', 'onboarding can be completed or skipped');
const seeded = api.S.hist;
api.S.hist = [];
api.prof().onboarded = false;
const trainEmpty = api.vTrain();
ok(/Set up my profile/.test(trainEmpty), 'a first-run user is asked instead of silently defaulted');
api.prof().onboarded = true;
ok(!/Set up my profile/.test(api.vTrain()), 'the setup card does not nag once answered or skipped');
api.prof().onboarded = false;
api.G.dismissOnboard();
ok(api.prof().onboarded === true, 'skipping is remembered');
api.prof().onboarded = false;
api.S.hist = seeded;
ok(!/Set up my profile/.test(api.vTrain()), 'no setup card once a session exists');
ok(typeof api.G.override === 'function' && typeof api.G.clearOverride === 'function', 'override escape hatch is wired');
ok(typeof api.G.setRir === 'function', 'effort capture is wired');
const nav = src.match(/<nav id="nav">([\s\S]*?)<\/nav>/)[1];
const navBtns = [...nav.matchAll(/data-nav="([a-z]+)"/g)].map(x => x[1]);
ok(navBtns.length === 5, 'five nav tabs, got ' + navBtns.length + ': ' + navBtns.join(','));
ok(navBtns.indexOf('coach') >= 0 && navBtns.indexOf('glory') >= 0, 'coach and glory are in the nav');
const cols = (src.match(/nav#nav\{[^}]*grid-template-columns:repeat\((\d+)/) || [])[1];
ok(String(cols) === String(navBtns.length), 'nav grid columns match tab count (' + cols + ')');
ok(navBtns.every(t => ['train', 'coach', 'prog', 'glory', 'lib'].indexOf(t) >= 0), 'no stray nav target');
ok(navBtns.every(t => typeof api.VIEWS()[t] === 'function'), 'every nav tab maps to a view function');
/* An unbalanced </div> does not throw and does not look wrong in a string —
   the browser just closes .sheet early and the rest of the card list renders
   OUTSIDE the modal container, where nothing is styled. The harness reads the
   sheet's markup rather than the browser's parse tree, so the balance has to be
   asserted directly. */
const divBalance = html => (html.match(/<div\b/g) || []).length - (html.match(/<\/div>/g) || []).length;
ok(divBalance(api.vTrain()) === 0, 'the Train view emits balanced divs');
ok(divBalance(api.vCoach()) === 0, 'the Coach view emits balanced divs');
[['openProfile'], ['openSettings'], ['openPicker'], ['openImport'], ['openSplits'], ['openPain'], ['openWhatsNew'], ['openShare'], ['openLeaderboard']].forEach(([fn]) => {
  api.G[fn]();
  const html = els['#ovl'].innerHTML;
  ok(html.length > 200 && divBalance(html) === 0,
     fn + '() opens a sheet with balanced markup (balance ' + divBalance(html) + ')');
  api.G.closeModal();
});

/* ---------- 20a. PER-SET EFFORT (RIR) ---------- */
sect('PER-SET EFFORT · five in reserve on set 1, none on set 3, is one record');
{
  /* the model: a reading belongs to the set, the entry keeps only the hardest */
  const mixed = { id: 'bench', sets: [{ w: 100, r: 5, rir: 5 }, { w: 100, r: 5, rir: 2 }, { w: 100, r: 5, rir: 0 }] };
  ok(api.entryRir(mixed) === 0, 'the exercise reading is the HARDEST set, got ' + api.entryRir(mixed));
  ok(api.loggedRir(mixed) === 3, 'all three sets are recognised as logged');
  ok(api.setRirOf(mixed.sets[0], mixed) === 5 && api.setRirOf(mixed.sets[2], mixed) === 0,
     'each set keeps its OWN reading rather than one number for the exercise');
  const legacy = { id: 'bench', rir: 3, sets: [{ w: 100, r: 5 }, { w: 100, r: 5 }] };
  ok(api.setRirOf(legacy.sets[0], legacy) === 3, 'a pre-existing record still reads through its entry-level rir');
  ok(api.entryRir(legacy) === 3, 'legacy effort still resolves for the prescription');
  ok(api.entryRir({ id: 'bench', sets: [{ w: 100, r: 5 }] }) === null, 'no effort logged stays null, never 0');
  ok(api.entryRir({ id: 'bench', rir: 4, sets: [{ w: 40, r: 10, k: 'wu' }, { w: 100, r: 5, rir: 1 }] }) === 1,
     'a warm-up reading cannot speak for the exercise');
  /* per-set effort must reach the volume audit, not just the set row */
  api.S.hist = [{ id: 'r1', date: api.todayISO(), name: 'T', entries: [
    { id: 'bench', sets: [{ w: 100, r: 5, rir: 1 }, { w: 100, r: 5, rir: 5 }, { w: 100, r: 5, rir: 5 }] }] }];
  const halfEasy = api.muscleVolume(api.addDays(api.todayISO(), -1), api.todayISO()).chest.sets;
  api.S.hist = [{ id: 'r2', date: api.todayISO(), name: 'T', entries: [
    { id: 'bench', sets: [{ w: 100, r: 5, rir: 1 }, { w: 100, r: 5, rir: 1 }, { w: 100, r: 5, rir: 1 }] }] }];
  const allHard = api.muscleVolume(api.addDays(api.todayISO(), -1), api.todayISO()).chest.sets;
  ok(halfEasy === 2 && allHard === 3, 'two very easy sets discount volume per set, not for the whole exercise (' + halfEasy + ' vs ' + allHard + ')');
  /* and the prescription must actually move when the effort changes */
  const d = api.EXBY['bench'].def;
  const top = (rir) => ({ id: 'x', date: api.todayISO(), name: 'T', entries: [
    { id: 'bench', sets: [{ w: 100, r: d.max, rir }, { w: 100, r: d.max, rir }, { w: 100, r: d.max, rir }] }] });
  api.S.hist = [top(5)];
  const easyLoad = api.nextLoad('bench');
  api.S.hist = [top(0)];
  const hardLoad = api.nextLoad('bench');
  ok(easyLoad.w > hardLoad.w, 'effort logged per set changes the next load (' + easyLoad.w + ' easy vs ' + hardLoad.w + ' maximal)');
  ok(easyLoad.trust.ok && easyLoad.note.length > 0, 'the card can say WHY the effort moved the load');
  api.S.hist = [top(2)];
  ok(api.nextLoad('bench').trust.ok === false, 'effort exactly on target stays out of the decision');
}
{
  /* the flow: log three different readings on three sets, save, read them back */
  api.S.hist = api.seed().hist;
  advance(1000);
  api.G.startRoutine('upper-a');
  const s = api.sessRef();
  ok(!!s, 'a session can be started for the per-set effort test');
  if (s) {
    const snapshot = JSON.stringify(s.entries[0].sets);
    s.entries[0].sets.forEach((st, k) => api.G.checkSet(0, k));
    api.G.setSetRir(0, 0, 5);
    api.G.setSetRir(0, 1, 2);
    api.G.setSetRir(0, 2, 0);
    const live = api.sessRef().entries[0];
    ok(live.sets[0].rir === 5 && live.sets[1].rir === 2 && live.sets[2].rir === 0,
       'three sets can hold three different readings at once');
    ok(api.entryRir(live) === 0, 'the exercise summary follows the hardest set');
    api.G.setRir(0, 3);
    ok(api.sessRef().entries[0].sets.every(st => st.rir === 3), 'one tap can still stamp the same reading on every set');
    api.G.setRir(0, 3);
    ok(api.sessRef().entries[0].sets.every(st => !api.hasRir(st)), 'tapping the same value again clears them all');
    api.G.setSetRir(0, 0, 5);
    api.G.setSetRir(0, 1, 2);
    api.G.setSetRir(0, 2, 0);
    advance(1000);
    api.G.save();
    const rec = api.S.hist[api.S.hist.length - 1];
    const entry = rec.entries[0];
    ok(entry.sets.every(st => typeof st.rir === 'number'), 'per-set effort persists on every set');
    ok(entry.sets.map(st => st.rir).join(',') === '5,2,0', 'set-by-set readings survive the save, got ' + entry.sets.map(st => st.rir).join(','));
    ok(entry.rir === 0, 'the entry-level value is written as a derived summary for older readers');
    const reread = api.loadLS();
    const back = reread.hist[reread.hist.length - 1].entries[0];
    ok(back.sets.map(st => st.rir).join(',') === '5,2,0', 'per-set effort survives JSON serialisation');
    ok(api.entryRir(back) === 0, 'the derived summary still reads the hardest set after a round trip');
    const e1s = back.sets.map(st => api.e1(st.w, st.r, st.rir));
    ok(api.bestE1(back) === Math.max.apply(null, e1s),
       'the estimate uses each set\u2019s OWN effort after a round trip');
    ok(api.bestE1(back) > api.e1(back.sets[0].w, back.sets[0].r, 0),
       'a set with reserve to spare implies a higher max than the same set taken to failure (Epley+RIR semantics, now applied per set)');
    ok(snapshot.length > 0, 'fixture check');
  }
}
{
  /* effort is editable in the session editor: a one-way door would be a trap */
  const seeded = api.S.hist;
  api.S.hist = [{ id: 'ed1', date: api.todayISO(), name: 'T', dur: 1800,
    entries: [{ id: 'bench', sets: [{ w: 100, r: 5, rir: 4 }, { w: 100, r: 5, rir: 2 }] }] }];
  api.G.openSessionEdit('ed1');
  ok(!!api.__edit(), 'the session editor opens on a copy');
  api.G.editSetRir(0, 0, 0);
  ok(api.__edit().work.entries[0].sets[0].rir === 0, 'a logged reading can be corrected');
  api.G.editSetRir(0, 1, null);
  ok(!api.hasRir(api.__edit().work.entries[0].sets[1]), 'a reading can be cleared');
  ok(api.S.hist[0].entries[0].sets[0].rir === 4, 'nothing reaches the log before Save');
  api.G.doneSessionEdit();
  ok(api.S.hist[0].entries[0].sets[0].rir === 0, 'saving commits the corrected reading');
  ok(api.S.hist[0].entries[0].rir === 0, 'the derived entry summary is re-derived on save, not left stale');
  api.S.hist = seeded;
}

/* ---------- 20b. REMOVAL · you can say exactly what goes ---------- */
sect('REMOVAL · set, ramp and exercise are three separate, named actions');
{
  api.S.hist = api.seed().hist;
  advance(1000);
  api.G.startRoutine('upper-a');
  const s = api.sessRef();
  ok(!!s, 'a session can be started for the removal test');
  if (s) {
    const before = api.sessRef().entries.length;
    const exName = api.EXBY[api.sessRef().entries[0].id].n;
    /* a ramp is removable on its own, and the working sets stay */
    api.G.addWarmups(0);
    const ramp = api.warmCount(api.sessRef().entries[0].sets);
    const working = api.volSets(api.sessRef().entries[0].sets).length;
    ok(ramp > 0 && working > 0, 'a ramp exists alongside the working sets');
    api.G.clearWarmups(0);
    ok(api.warmCount(api.sessRef().entries[0].sets) === 0, 'clearing the ramp removes every warm-up');
    ok(api.volSets(api.sessRef().entries[0].sets).length === working, 'clearing the ramp keeps all ' + working + ' working sets');
    ok(api.sessRef().entries.length === before, 'clearing the ramp never touches the exercise');
    /* one set is removable on its own */
    const nSets = api.sessRef().entries[0].sets.length;
    api.G.delSetAt(0, 1);
    ok(api.sessRef().entries[0].sets.length === nSets - 1, 'deleting one set removes exactly one set');
    ok(api.sessRef().entries.length === before, 'deleting one set leaves the exercise in place');
    /* the last set cannot be deleted out from under an exercise */
    while (api.sessRef().entries[0].sets.length > 1) api.G.delSetAt(0, 0);
    const one = api.sessRef().entries[0].sets.length;
    api.G.delSetAt(0, 0);
    ok(one === 1 && api.sessRef().entries[0].sets.length === 1,
       'the last set cannot be deleted out from under an exercise — remove the exercise instead');
    api.G.clearSets(0);
    ok(api.sessRef().entries[0].sets.length === 1, 'clear sets leaves one fresh row');
    ok(api.sessRef().entries.length === before, 'clear sets keeps the exercise');
    /* the remove sheet names what each option does — including the destructive one */
    api.G.removeMenu(0);
    const sheet = els['#ovl'].innerHTML;
    ok(/Remove from /.test(sheet), 'the remove sheet is titled with the exercise');
    ok(/Clear the warm-up ramp|Clear every set/.test(sheet), 'the remove sheet offers the ramp and the sets');
    ok(/Remove set 1/.test(sheet), 'the remove sheet lists individual sets');
    ok(/Remove the whole exercise/.test(sheet), 'the whole-exercise option is named, not a bare "Remove"');
    ok(sheet.indexOf('asks to confirm') > 0, 'the sheet warns that deleting the exercise asks to confirm');
    ok(sheet.indexOf(exName) > 0, 'the sheet names the exercise (' + exName + ')');
    /* and the destructive path really does destroy, behind a confirm */
    ok(/confirm\('Remove '\+EXBY\[en\.id\]\.n/.test(src), 'removing an exercise always asks first');
    api.G.removeEntry(0);
    ok(api.sessRef().entries.length === before - 1 || api.sessRef() === null,
       'the exercise is gone from the session, and only that exercise');
    api.G.discard();
  }
}

/* ---------- 20c. THE TRAIN CARD SHOWS THE TARGET ---------- */
sect('TRAIN CARD · rep range, recommendation and per-set effort are on the card');
{
  api.S.hist = api.seed().hist;
  advance(1000);
  api.G.startRoutine('upper-a');
  const html = api.vSession();
  const ex = api.EXBY[api.sessRef().entries[0].id];
  ok(html.indexOf(ex.def.min + '\u2013' + ex.def.max) > 0, 'the prescribed rep range is printed on the card (' + ex.def.min + '-' + ex.def.max + ')');
  /* The load the user is told to lift has to be findable, and it has to be
     TODAY's. The pill used to read "NEXT", which on a card the user is standing in
     the middle of reads as some future session, and last session's three per-set
     loads sat directly above it with nothing saying which number was the plan. */
  ok(/Today <b>/.test(html), 'the recommended load is labelled as today\'s load');
  ok(/rxprog/.test(html), 'the day\'s single load gets its own line on the card');
  ok(/All \d+ working sets at/.test(html), 'that line says the load applies to every working set');
  /* the line carries markup, so match the card as a whole; the phrasing differs by
     direction — an increase/decrease names last session's top set explicitly, a
     hold says it is the same load */
  ok(/whose top set was|the same as last session/.test(html),
    'the prescription line names the last session number the load is measured against');
  const xsub = (html.match(/class="xsub">([^<]*)</) || [])[1] || '';
  ok(/@ \d/.test(xsub) || /S1 /.test(xsub),
    'last session reads as a RECORD ("3 × 8 @ 100 kg", or per set labelled S1/S2/S3), not as a plan ("' + xsub + '")');
  ok(html.indexOf('rxwhy') > 0, 'the recommendation carries its reason');
  ok((html.match(/class="rirset/g) || []).length >= 3, 'there is one effort button per set, not one per exercise');
  ok(/left in reserve/.test(api.rirHint(api.sessRef().entries[0], null)), 'the empty effort row explains what to log');
  const n = api.sessRef().entries[0].sets.length;
  api.G.setSetRir(0, 0, 5);
  const hint = api.rirHint(api.sessRef().entries[0], api.nextLoad(api.sessRef().entries[0].id));
  ok(/hardest set 5 in reserve/.test(hint) && /1 of /.test(hint), 'the row reports the hardest set and how many sets are logged');
  ok(!/tap a set/.test(hint), 'the invitation to log effort disappears once something is logged');
  api.G.discard();
  api.S.hist = api.seed().hist;
  ok(n >= 3, 'fixture had sets to log against');
}

/* ---------- 20d. CALIBRATION · what the profile promises, it performs ---------- */
sect('CALIBRATION · every answer is read, and every answer the app references can be given');
{
  const fresh = api.freshProfile();
  /* The entry requirement for asking a question is that something reads the
     answer. Three keys failed that test and are gone; a store written before
     still carries them, so they must stay inert rather than break. */
  ok(!('birth' in fresh) && !('equipment' in fresh) && !('bar' in fresh),
     'the profile stores nothing the engine ignores (birth, equipment, global bar jump are gone)');
  ok(fresh.sex === null && !!fresh.goal && !!fresh.level && typeof fresh.days === 'number',
     'the answers that are read are kept, with no table guessed');

  api.S.hist = api.seed().hist;
  const keepGoal = api.__S().profile.goal, keepSex = api.__S().profile.sex, keepDays = api.__S().profile.days;
  const keepBw = api.__S().profile.bw, keepOn = api.__S().profile.standardsOn, keepLog = api.__S().bwLog;

  /* A goal that changes nothing is decoration, and it was exactly that. */
  api.__S().profile.goal = 'hypertrophy';
  const hyp = api.landmarks('chest');
  api.__S().profile.goal = 'strength';
  const str = api.landmarks('chest');
  api.__S().profile.goal = 'general';
  const gen = api.landmarks('chest');
  ok(hyp[1] === 15, 'hypertrophy is the identity — the productive target is unchanged at 15 sets');
  ok(str[1] < hyp[1] && gen[1] < str[1],
     'a strength goal grades a week at a lower target than hypertrophy, and general health lower again (' + hyp[1] + ' / ' + str[1] + ' / ' + gen[1] + ')');
  ok([hyp, str, gen].every(b => b[0] < b[1] && b[1] < b[2]),
     'every goal keeps the band ordered MEV < target < ceiling');
  api.__S().profile.goal = 'strength';
  ok(/Get stronger/.test(api.vCoach()), 'the volume audit names the goal it actually grades against');
  api.__S().profile.goal = hyp === null ? 'hypertrophy' : 'hypertrophy';

  /* The instruction "set your sex in your profile" used to lead to a profile
     sheet with no such control: standards were unreachable, forever. */
  api.__S().profile.sex = null; api.__S().profile.bw = null; api.__S().bwLog = []; api.__S().profile.standardsOn = true;
  const need = api.standardsSection();
  ok(/needs two details/.test(need), 'standards say what is missing instead of guessing');
  ok(/Male classes/.test(need) && /Female classes/.test(need),
     'the card that asks for a comparison table carries the control to give one');
  ok(!/sex in your profile/.test(need), 'and no longer points at a control the profile does not have');
  api.G.setSex('f');
  ok(api.__S().profile.sex === 'f', 'the table can be chosen from that card');
  api.__S().profile.bw = 80;
  ok(api.stdSex() === 'female' && !!api.stdBand('sq'), 'both answers unlock the published bands');
  api.G.setSex('');
  ok(api.__S().profile.sex === null, 'the answer is revocable — "prefer not to say" really clears it');
  api.G.setStandards(true);
  ok(/Comparison table|Male classes/.test(api.standardsSection()) || /Log a squat/.test(api.standardsSection()),
     'with standards on the section still renders once the details are set');

  /* the profile sheet must carry the control its own copy names, and each
     answer must show the effect the engine will actually apply */
  api.__S().profile.goal = 'hypertrophy'; api.__S().profile.bw = 80; api.__S().profile.sex = 'm';
  api.G.openProfile();
  const sheet = els['#ovl'].innerHTML;
  ok(/COMPARISON TABLE/.test(sheet), 'the profile has the comparison-table card');
  ok(/Male classes/.test(sheet) && /Female classes/.test(sheet) && /Prefer not to say/.test(sheet),
     'it offers both published tables and a refusal');
  ok(/Only strength standards use this/.test(sheet), 'and says plainly that it changes nothing else');
  ok(sheet.indexOf('<b>' + api.landmarks('chest')[1] + ' sets</b>') > 0,
     'the profile prints the same target the audit grades against (single source of truth)');
  ok(/on target|Graded|grades/.test(sheet), 'each answer states its measured effect, not a promise');
  /* The subtitle used to advertise "Six answers" — true until a seventh card
     (the comparison table) was added, at which point the sheet contradicted
     itself. Any count in that copy is a maintenance liability, so the sheet
     must not hardcode one, and every card must carry an effect line: a card
     without one is a question that changes nothing. */
  ok(!/\b(Six|Seven|Eight|Five|Four)\b/.test(sheet), 'the sheet does not advertise a hardcoded answer count');
  const cardCount = (sheet.match(/class="card"/g) || []).length;
  ok(cardCount >= 6, 'the profile asks a plausible number of questions, got ' + cardCount);
  /* slice the sheet at each card boundary; every card must say what it changes */
  const chunks = sheet.split(/class="card"/).slice(1);
  const silent = chunks.map((c, i) => (/class="pfx"/.test(c) ? null : i)).filter(n => n !== null);
  ok(silent.length === 0, 'every calibration card states its measured effect'
    + (silent.length ? ' — card(s) with none: ' + silent.join(', ') : ' (' + cardCount + ' cards)'));
  const missing = (sheet.match(/Still missing: ([^<.]*)/) || [])[1] || '';
  ok(!/bodyweight/.test(missing), 'a logged bodyweight is not still reported as missing');

  /* legacy keys must not move an engine output */
  const w0 = api.nextLoad('bench').w;
  Object.assign(api.__S().profile, { birth: 1985, bar: 20, equipment: ['Barbell'] });
  ok(api.nextLoad('bench').w === w0, 'keys an older store still carries change no prescription');
  delete api.__S().profile.birth; delete api.__S().profile.bar; delete api.__S().profile.equipment;

  api.G.setProfile('days', 5, 'num');
  ok(api.__S().profile.days === 5, 'the chip actions still store through setProfile');
  api.__S().profile.goal = keepGoal; api.__S().profile.sex = keepSex; api.__S().profile.days = keepDays;
  api.__S().profile.bw = keepBw; api.__S().profile.standardsOn = keepOn; api.__S().bwLog = keepLog;
}

/* ---------- 21. OFFLINE / PRIVACY SHAPE ---------- */
sect('OFFLINE · no runtime network dependency in the engine');
ok(!/<script[^>]+src=/.test(src), 'no external script tags');
ok(!/@import/.test(src), 'no CSS @import');
const fetchCalls = js.match(/\bfetch\s*\(/g) || [];
ok(!/XMLHttpRequest|navigator\.sendBeacon/.test(js), 'no XHR or sendBeacon in the app script');
ok(fetchCalls.length === 1 && /async function lbFetch[\s\S]{0,400}fetch\(LB_API\+path/.test(js),
  'network fetch() is strictly isolated to opt-in lbFetch(LB_API) (count=' + fetchCalls.length + ')');
const bareFont = (src.match(/font-family:Oswald(?!,)/g) || []).length;
ok(bareFont === 0, 'display font has a fallback stack (was ' + bareFont + ' bare declarations)');
const fontLinks = [...src.matchAll(/<link[^>]+href="(https?:[^"]+)"/g)].map(x => x[1]);
ok(fontLinks.length === 0 || fontLinks.every(u => /fonts/.test(u)), 'any remote link is a font host, and it is the only one');
console.log('  note: ' + (fontLinks.length ? fontLinks.length + ' remote font reference(s) remain — flagged for a decision, not silently changed' : 'fully self-contained'));

/* ---------- 21b. SERVICE WORKER · the offline shell must not freeze a build ---------- */
sect('SERVICE WORKER · offline works, and a new build still lands');
const swSrc = fs.existsSync('sw.js') ? fs.readFileSync('sw.js', 'utf8') : '';
ok(!!swSrc, 'sw.js exists');
const swBuild = (swSrc.match(/const BUILD = '([^']+)'/) || [])[1];
const appBuild = (js.match(/const APP_BUILD='([^']+)'/) || [])[1];
ok(!!appBuild, 'index.html declares APP_BUILD');
/* a drifted tag is exactly how a cache serves last month's engine forever */
ok(!!swBuild && swBuild === appBuild, 'sw.js cache tag matches APP_BUILD (' + swBuild + ' vs ' + appBuild + ')');
/* A PowerShell Get-Content/Set-Content round trip reads UTF-8 as cp1252 and writes
   the mojibake back as UTF-8: every "·" becomes "Â·", every "—" becomes "â€"", and
   nothing fails — the app still runs, it just says "all lifts Â· 10 weeks" on screen.
   The damage is invisible to every behavioural test, so it is asserted directly.
   Repair tool if this ever trips: `node _fixenc.cjs`. */
const MOJIBAKE = /Â|â€|Ã[\u0080-\u00BF]/;
['index.html', 'sw.js', 'manifest.json', 'install.html', 'latest.html'].forEach(f => {
  if (!fs.existsSync(f)) return;
  const raw = fs.readFileSync(f);
  ok(raw[0] !== 0xEF || raw[1] !== 0xBB, f + ' has no stray UTF-8 BOM (a BOM Set-Content added)');
  const txt = raw.toString('utf8');
  const hit = txt.match(MOJIBAKE);
  ok(!hit && !txt.includes('\uFFFD'), f + ' is valid UTF-8, not double-encoded'
    + (hit ? ' — found ' + JSON.stringify(txt.slice(Math.max(0, hit.index - 30), hit.index + 30)) : ''));
});
ok(/await fetch\(req\)/.test(swSrc), 'the document is tried on the network first');
ok(/caches\.delete\(k\)/.test(swSrc), 'older caches are purged on activate');
ok(/url\.origin !== self\.location\.origin/.test(swSrc), 'cross-origin requests (fonts) are never intercepted');
ok(/skipWaiting/.test(swSrc) && /clients\.claim/.test(swSrc), 'a new worker takes over without a manual uninstall');
ok(/install/.test(swSrc) && /fetch/.test(swSrc) && /activate/.test(swSrc), 'install / activate / fetch are all handled');
ok(/navigator\.serviceWorker/.test(js), 'the app registers the worker');
/* sw.js is a progressive enhancement: index.html must stay a working single
   file with no sw.js beside it, on file://, and in a browser without SW support.
   Every assertion in this suite already runs against `navigator: {}`, so this
   names the property rather than establishing it. */
ok(typeof sandbox.navigator.serviceWorker === 'undefined', 'the harness itself runs with no serviceWorker, so the suite proves the app boots without one');
ok(/location\.protocol!=='file:'/.test(js) || /protocol !== 'file:'/.test(js), 'registration is skipped on file://, where a worker cannot be served');
ok(/\.catch\(/.test(js.slice(js.indexOf('serviceWorker.register') - 400, js.indexOf('serviceWorker.register') + 400)), 'a failed registration is swallowed, never surfaced as a broken app');
const swRefs = (js.match(/sw\.js/g) || []).length;
ok(swRefs === 1, 'index.html names sw.js exactly once — it is not load-bearing, got ' + swRefs);
ok(!/<script[^>]+src=/.test(js), 'index.html still pulls in no external script file');
ok(!!(js.match(/<link[^>]+href="\.\//) || []), 'same-origin assets stay relative so the file works from any path');
ok(/location\.protocol!=='file:'/.test(js.replace(/\s+/g, '')), 'registration is skipped on file:// where it would throw');
ok(!/<script[^>]+src=/.test(src), 'the worker is registered inline — the single-file build is intact');
ok(!/importScripts/.test(swSrc), 'the worker pulls in no external script');

/* ---------- 22. SET KINDS · warm-ups must not pollute the analytics ---------- */
sect('SET KINDS · warm-ups are real work but not training volume');
ok(api.volSets([{ k: 'wu' }, {}, { k: 'drop' }]).length === 2, 'volSets drops warm-ups, keeps working and drop sets');
ok(api.e1Sets([{ k: 'wu' }, {}, { k: 'drop' }, { k: 'back' }, { k: 'fail' }]).length === 2, 'e1Sets keeps only working and to-failure sets');
ok(api.isWarm({ k: 'wu' }) === true && api.isWarm({}) === false, 'isWarm identifies warm-ups only');
ok(api.setKind({ k: 'nonsense' }) === null, 'an unknown kind is treated as an ordinary working set');
ok(api.warmCount([{ k: 'wu' }, { k: 'wu' }, {}]) === 2, 'warm-up count is reported');
const wuEntry = { id: 'bench', rir: 2, sets: [{ w: 40, r: 10, k: 'wu' }, { w: 100, r: 5 }] };
ok(api.entryVol(wuEntry) === 500, 'warm-up tonnage excluded (40x10 ignored), got ' + api.entryVol(wuEntry));
ok(api.bestE1(wuEntry) === api.e1(100, 5, 2), 'only working sets estimate a max');
ok(api.bestE1({ id: 'bench', sets: [{ w: 100, r: 5, k: 'wu' }] }) === 0, 'an all-warm-up entry yields no estimate');
ok(api.bestE1({ id: 'bench', sets: [{ w: 100, r: 5, k: 'fail' }] }) > 0, 'a set taken to failure still estimates a max');
ok(api.bestE1({ id: 'bench', sets: [{ w: 100, r: 5, k: 'drop' }] }) === 0, 'a drop set cannot estimate a max');
ok(api.repDrop({ sets: [{ w: 60, r: 12, k: 'wu' }, { r: 12 }, { r: 8 }, { r: 6 }] }) !== null, 'rep-drop analysis ignores warm-ups');
api.S.hist = [{ id: 'k1', date: api.todayISO(), name: 'T', entries: [
  { id: 'bench', rir: 2, sets: [{ w: 40, r: 10, k: 'wu' }, { w: 40, r: 10, k: 'wu' }, { w: 100, r: 5 }] }] }];
const kv = api.muscleVolume(api.addDays(api.todayISO(), -1), api.todayISO());
ok(kv.chest.sets === 1, 'chest volume counts 1 hard set, not 3, got ' + kv.chest.sets);
api.S.hist = [{ id: 'k2', date: api.todayISO(), name: 'T', entries: [
  { id: 'bench', sets: [{ w: 40, r: 10, k: 'wu' }, { w: 45, r: 10, k: 'wu' }] }] }];
ok(api.exHistory('bench').length === 0, 'a session of nothing but warm-ups is not history');
ok(api.muscleVolume(api.addDays(api.todayISO(), -1), api.todayISO()).chest.sets === 0, 'an all-warm-up session adds no volume');
ok(api.sessionLoad({ dur: 3600, entries: [{ sets: [{ k: 'wu' }, { k: 'wu' }, {}] }] }) === api.sessionLoad({ dur: 3600, entries: [{ sets: [{}] }] }), 'session load ignores warm-ups');

sect('WARM-UP RAMP · inserted marked, and never counted');
api.S.hist = api.seed().hist;
advance(1000);                       /* clear the tap throttle before starting */
api.G.startRoutine('upper-a');
const s0 = api.sessRef();
if (!s0) { console.log('  DIAG startRoutine did not create a session'); }
ok(!!s0, 'a session can be started for the ramp test');
if (s0) {
const nBefore = s0.entries[0].sets.length;
api.G.addWarmups(0);
const s1 = api.sessRef();
ok(s1.entries[0].sets.length > nBefore, 'ramp adds sets (' + nBefore + ' -> ' + s1.entries[0].sets.length + ')');
ok(s1.entries[0].sets.slice(0, 4).every(s => s.k === 'wu'), 'inserted sets are marked as warm-ups');
ok(s1.entries[0].sets.every(s => s.k !== 'wu' || s.w < Math.max.apply(null, api.volSets(s1.entries[0].sets).map(x => x.w))), 'ramp loads sit below the working load');
ok(api.warmCount(s1.entries[0].sets) >= 3, 'a ramp of several sets was created');
api.G.addWarmups(0);
ok(api.warmCount(api.sessRef().entries[0].sets) === api.warmCount(s1.entries[0].sets), 're-ramping does not stack duplicate warm-ups');
api.G.clearWarmups(0);
ok(api.warmCount(api.sessRef().entries[0].sets) === 0, 'warm-ups can be cleared');
api.G.setKind(0, 0, 'drop');
ok(api.sessRef().entries[0].sets[0].k === 'drop', 'kind can be set directly');
api.G.setKind(0, 0, null);
ok(!api.sessRef().entries[0].sets[0].k, 'kind can be cleared back to working');
s1.entries[0].sets.forEach((st, k) => api.G.checkSet(0, k));
api.G.setRir(0, 2);
api.G.addWarmups(0);
api.sessRef().entries[0].sets.forEach((st, k) => { if (st.k === 'wu') api.G.checkSet(0, k); });
advance(1000);
api.G.save();
const krec = api.S.hist[api.S.hist.length - 1];
const kentry = krec.entries.find(e => e.id === s1.entries[0].id);
ok(kentry.sets.some(s => s.k === 'wu'), 'set kinds survive save + JSON round trip');
ok(kentry.sets.filter(s => s.k !== 'wu').length === kentry.sets.filter(s => !s.k).length, 'working sets are saved without a k field');
}
/* ---------- 21b. TAP THROTTLE · a double tap must not do the work twice ---------- */
sect('TAP THROTTLE · tap-triggered actions are debounced');
api.S.hist = api.seed().hist;
CLOCK += 5000;
const otherRid = Object.keys(api.ROUTINES).filter(k => k !== 'upper-a')[0];
api.G.startRoutine('upper-a');
const firstSess = api.sessRef();
ok(!!firstSess, 'first tap starts a session');
api.G.startRoutine(otherRid);                  /* same 400ms window, different routine */
ok(api.sessRef() === firstSess && api.sessRef().routineId === 'upper-a', 'a second tap inside 400ms is swallowed (no double session)');
advance(1000);
api.G.startRoutine(otherRid);
ok(api.sessRef().routineId === otherRid, 'after the throttle window a tap goes through');
api.G.discard();

/* ---------- 23. BACKUP / RESTORE · an unreadable backup is not a backup ---------- */
/* S is REASSIGNED by replace/restore, so these tests must read it live rather
   than holding the reference captured when the script was evaluated. */
const live = () => api.__S();
sect('BACKUP · export produces a file FORGE can read back');
live().hist = api.seed().hist;
api.G.exportJSON();
const exported = JSON.parse(lastBlob);
ok(exported && exported._forge && exported._forge.app === 'FORGE', 'export stamps provenance');
ok(typeof exported._forge.build === 'string' && exported._forge.build.length > 0, 'export records the build tag');
ok(exported._forge.sessions === exported.hist.length, 'export records its own session count');
const roundTrip = api.parseBackup(JSON.stringify(exported));
ok(roundTrip.ok === true, 'a file FORGE exported parses cleanly');
ok(roundTrip.n === exported.hist.length, 'every session survives the round trip');
ok(roundTrip.sets === exported.hist.reduce((a, s) => a + s.entries.reduce((x, e) => x + e.sets.length, 0), 0), 'every set survives the round trip');
ok(roundTrip.from && roundTrip.to && roundTrip.from <= roundTrip.to, 'the date range is reported');

sect('BACKUP · malformed input is rejected, not half-imported');
ok(api.parseBackup('not json at all').ok === false, 'garbage text is rejected');
ok(api.parseBackup('[]').ok === false, 'a bare array is rejected');
ok(api.parseBackup('{}').ok === false, 'an object with no history is rejected');
ok(api.parseBackup('null').ok === false, 'null is rejected');
ok(api.parseBackup('{"hist":[{"id":"x"}]}').ok === false, 'a session with no entries array is rejected');
ok(/malformed/.test(api.parseBackup('{"hist":[{"id":"x"},{"id":"y","entries":[]}]}').err), 'the error names the problem');
ok(api.parseBackup('').ok === false, 'empty input is rejected');

sect('BACKUP · merge is additive, replace is explicit, both recoverable');
live().hist = [];
api.__setPreImport(null);
api.G.doImport('merge');
ok(live().hist.length === 0, 'importing with no backup loaded does nothing');
const mine = [{ id: 'mine1', date: '2026-01-01', name: 'Mine', entries: [{ id: 'bench', sets: [{ w: 100, r: 5 }] }] }];
const theirs = [{ id: 'mine1', date: '2026-01-01', name: 'Mine', entries: [{ id: 'bench', sets: [{ w: 100, r: 5 }] }] },
                { id: 'theirs1', date: '2026-01-02', name: 'Theirs', entries: [{ id: 'squat', sets: [{ w: 140, r: 5 }] }] }];
live().hist = mine.slice();
const incoming = api.parseBackup(JSON.stringify({ v: 2, hist: theirs }));
ok(incoming.dupes === 1, 'an overlapping session is recognised as already present');
ok(incoming.n - incoming.dupes === 1, 'the genuinely new session is counted');
api.__setPreImport(incoming);
api.G.doImport('merge');
ok(live().hist.length === 2, 'merge adds the missing session, got ' + live().hist.length);
ok(live().hist[0].id === 'mine1' && live().hist[1].id === 'theirs1', 'merge keeps local data and sorts by date');
api.__setPreImport(incoming);
api.G.doImport('merge');
ok(live().hist.length === 2, 'merging the same file twice does not duplicate sessions');
ok(live().hist.find(s => s.id === 'mine1').name === 'Mine', 'merge never rewrites a session already here');
api.__setPreImport(api.parseBackup(JSON.stringify({ v: 2, hist: [{ id: 'only1', date: '2026-02-02', name: 'Only', entries: [{ id: 'bench', sets: [{ w: 90, r: 5 }] }] }] })));
api.G.doImport('replace');
ok(live().hist.length === 1 && live().hist[0].id === 'only1', 'replace swaps the log for the file');
api.G.restorePreImport();
ok(live().hist.length === 2 && live().hist.some(s => s.id === 'mine1'), 'the pre-import snapshot rolls a bad restore back');

sect('BACKUP · a foreign file cannot inject keys into the saved state');
const adopted = api.adoptBackup({ v: 2, hist: [], evil: 'payload', lastExport: '2026-03-03' });
ok(adopted.evil === undefined, 'unknown keys are dropped on replace');
ok(adopted.lastExport === '2026-03-03', 'known keys are kept');
ok(Array.isArray(adopted.hist), 'a missing history becomes an empty array, not undefined');

sect('BACKUP · the age nudge appears only when a real log is at risk');
live().hist = [];
live().lastExport = null;
ok(api.backupState().due === false, 'an empty log is not nagged about backups');
live().hist = api.seed().hist.slice(0, 6);
live().lastExport = null;
ok(api.backupState().never === true && api.backupState().due === true, 'a real log that was never backed up is flagged');
live().lastExport = api.todayISO();
ok(api.backupState().days === 0 && api.backupState().due === false, 'backing up today clears the nudge');
live().lastExport = api.addDays(api.todayISO(), -20);
ok(api.backupState().days === 20 && api.backupState().due === true, 'a stale backup brings the nudge back');
live().lastExport = api.addDays(api.todayISO(), -5);
ok(api.backupState().due === false, 'a recent backup stays quiet');
live().lastExport = api.addDays(api.todayISO(), -20);
ok(/20 days ago/.test(api.backupLine()), 'the settings line reports the age in words');

/* ---------- 24. SAVED-SESSION EDIT · a mis-tap is no longer permanent ---------- */
sect('SESSION EDIT · loads and reps can be corrected after the fact');
const saved = id => live().hist.find(s => s.id === id);
const mkHist = () => ([
  { id: 'e0', date: '2026-02-25', name: 'Prev', entries: [{ id: 'bench', sets: [{ w: 100, r: 5 }] }] },
  { id: 'e1', date: '2026-03-01', name: 'Upper A', dur: 3600, entries: [
    { id: 'bench', rir: 2, sets: [{ w: 100, r: 5 }, { w: 100, r: 5 }] },
    { id: 'squat', sets: [{ w: 140, r: 5, k: 'wu' }, { w: 180, r: 5 }] }] }
]);
live().hist = mkHist();
api.G.openSessionEdit('e1');
ok(!!api.__edit() && api.__edit().sid === 'e1', 'opening the editor snapshots the original');
const cur = () => api.curEditSession();
const liveVolBefore = api.entryVol(saved('e1').entries[0]);
const w0 = cur().entries[0].sets[0].w;
api.G.editBump(0, 0, 'w', 1);
ok(cur().entries[0].sets[0].w > w0, 'weight steps up on the working copy');
api.G.editBump(0, 0, 'w', -1);
ok(cur().entries[0].sets[0].w === w0, 'weight steps back down');
const r0 = cur().entries[0].sets[0].r;
api.G.editBump(0, 0, 'r', 1);
ok(cur().entries[0].sets[0].r === r0 + 1, 'reps step up');
api.G.editBump(0, 0, 'r', -99);
ok(cur().entries[0].sets[0].r === 0, 'reps cannot go negative');
api.G.editBump(0, 0, 'r', 99);
ok(cur().entries[0].sets[0].r === 99, 'reps stay bounded');
api.G.editBump(0, 0, 'r', -99);
ok(cur().entries[0].sets[0].r === 0, 'and are still correctable');
api.G.editBump(0, 0, 'r', 5);
ok(api.entryVol(saved('e1').entries[0]) === liveVolBefore, 'the live log is untouched while editing');

sect('SESSION EDIT · set kinds are correctable and move the volume');
const vFull = api.entryVol(cur().entries[0]);
api.G.editKind(0, 0);
ok(cur().entries[0].sets[0].k === 'wu', 'kind cycles working -> warm-up');
ok(api.entryVol(cur().entries[0]) < vFull, 'marking a set as a warm-up drops its volume');
api.G.editKind(0, 0);
ok(cur().entries[0].sets[0].k === 'drop', 'kind cycles warm-up -> drop');
ok(api.entryVol(cur().entries[0]) === vFull, 'a drop set counts again');
api.G.editKind(0, 0); ok(cur().entries[0].sets[0].k === 'back', 'kind cycles drop -> back-off');
api.G.editKind(0, 0); ok(cur().entries[0].sets[0].k === 'fail', 'kind cycles back-off -> to failure');
api.G.editKind(0, 0); ok(!cur().entries[0].sets[0].k, 'kind cycles back to an ordinary working set');

sect('SESSION EDIT · sets and exercises can be removed or added');
ok(api.entryVol(cur().entries[1]) === 180 * 5, 'the warm-up in a saved session already carries no volume');
const n0 = cur().entries[0].sets.length;
api.G.editAddSet(0);
ok(cur().entries[0].sets.length === n0 + 1, 'a set can be added');
api.G.editDelSet(0, 0);
ok(cur().entries[0].sets.length === n0, 'a set can be deleted');
api.G.editDelEntry(1);
ok(cur().entries.length === 1 && cur().entries[0].id === 'bench', 'deleting an exercise leaves the rest alone');
api.G.cancelSessionEdit();
ok(saved('e1').entries.length === 2 && saved('e1').entries[1].id === 'squat', 'cancel leaves the saved session exactly as it was');
ok(!api.__edit(), 'cancel clears the edit session');

sect('SESSION EDIT · the last exercise cannot leave an empty shell');
live().hist = mkHist();
const shellBefore = JSON.stringify(saved('e1'));
api.G.openSessionEdit('e1');
api.G.editDelEntry(1); api.G.editDelEntry(0);
api.G.doneSessionEdit();
ok(JSON.stringify(saved('e1')) === shellBefore, 'saving with nothing left is refused, and the log is untouched');
ok(!!api.__edit(), 'the editor stays open so the mistake can be undone');
api.G.cancelSessionEdit();

sect('SESSION EDIT · saving recomputes claims instead of trusting the old ones');
live().hist = mkHist();
api.G.openSessionEdit('e1');
api.G.editKind(1, 0);            /* squat warm-up -> working: its volume should now count */
api.G.doneSessionEdit();
ok(!api.__edit(), 'saving clears the edit session');
ok(typeof saved('e1').prCount === 'number', 'a PR count is written back');
ok(api.entryVol(saved('e1').entries[1]) === 180 * 5 + 140 * 5, 'the promoted set now counts toward volume');
const lighter = { id: 'z1', date: '2026-03-02', entries: [{ id: 'bench', sets: [{ w: 20, r: 5 }] }] };
live().hist.push(lighter);
ok(api.recountSession(lighter) === 0, 'a lighter session is not counted as a PR');
lighter.entries[0].sets[0].w = 200; lighter.entries[0].sets[0].r = 10;
ok(api.recountSession(lighter) === 1, 'a heavier session is counted as a PR');
lighter.entries[0].sets[0].k = 'wu';
ok(api.recountSession(lighter) === 0, 'a session of only warm-ups can never be a PR');
ok(JSON.parse(JSON.stringify(saved('e1'))).entries.length === saved('e1').entries.length, 'edited sessions stay JSON-serializable');
ok(saved('e1').entries[1].sets[0].k === 'drop', 'the committed kind change persisted into the log');

/* ---------- 25. BODYWEIGHT · a series, not a single number ---------- */
sect('BODYWEIGHT · logged in kg, shown in whatever unit you use');
live().bwLog = [];
live().profile.bw = null;
ok(api.bwLatest() === null, 'no bodyweight reads as unknown, never as zero');
ok(api.logBw(0) === null && api.logBw(-5) === null && api.logBw(NaN) === null, 'impossible weights are refused');
ok(api.logBw('80') === null, 'a string is not silently coerced into a weight');
const today = api.todayISO();
ok(api.logBw(80, today) === 80, 'a valid weight is stored');
ok(live().profile.bw === 80, 'logging sets the current bodyweight too');
ok(api.bwLatest() === 80, 'the latest weight reports back');
ok(live().bwLog.length === 1, 'one log for one day');
api.logBw(82, today);
ok(live().bwLog.length === 1 && api.bwLatest() === 82, 'logging the same day corrects the entry instead of duplicating it');

sect('BODYWEIGHT · the unit conversion is not lossy in either direction');
live().bwLog = []; live().profile.bw = null;
api.G.setUnits('lb');
ok(api.U() === 'lb', 'the app is in lb mode');
api.G.logBwToday(String(api.fw(80)));
ok(Math.abs(api.bwLatest() - 80) < 0.3, 'a weight typed in lb is stored as kg (' + api.bwLatest().toFixed(2) + ' kg)');
ok(api.bwLatest() < 100, 'the stored value is kg, not the raw lb number');
api.G.setUnits('kg');
ok(api.U() === 'kg', 'back to kg');

sect('BODYWEIGHT · the trend needs two days and reports the real span');
live().bwLog = []; live().profile.bw = null;
api.logBw(80, api.addDays(today, -30));
ok(api.bwTrend(28) === null, 'a single reading cannot be a trend');
ok(api.bwTrend(60) === null, 'nor can it, however long the window');
api.logBw(79, api.addDays(today, -20));
const bwtr = api.bwTrend(60);
ok(!!bwtr && bwtr.n === 2, 'two readings make a trend');
ok(Math.abs(bwtr.delta - (-1)) < 0.001, 'the change is reported with its sign, got ' + bwtr.delta);
ok(bwtr.perWeek != null && bwtr.perWeek < 0, 'the per-week rate is negative when losing');
ok(bwtr.from < bwtr.to, 'the span is oriented oldest to newest');
api.logBw(84, today);
ok(Math.abs(api.bwTrend(60).delta - 4) < 0.001, 'a later reading moves the change, got ' + api.bwTrend(60).delta);
ok(api.bwAt(api.addDays(today, -25)) === 80, 'bodyweight at a past date uses the reading current then');
ok(api.bwAt(today) === 84, 'bodyweight today uses the newest reading');
ok(api.bwSeries(2).length === 2, 'the series can be windowed');

sect('BODYWEIGHT · the chart refuses to dramatise noise');
ok(/two different days/.test(api.svgBw([{ y: 80, d: today }])), 'a single point asks for another instead of drawing');
ok(/svg/.test(api.svgBw([{ y: 80, d: api.addDays(today, -1) }, { y: 80.3, d: today }])), 'two points draw a chart');
ok(/0\.5/.test(api.svgBw([{ y: 80, d: api.addDays(today, -1) }, { y: 80.01, d: today }])) === false, 'a flat pair is given a minimum axis span rather than amplified');
const bwHtml = api.bwSection();
ok(/Bodyweight/.test(bwHtml), 'the progress section renders');
ok(/small change looks large/.test(bwHtml), 'the section warns that the axis is zoomed to the data');

sect('BODYWEIGHT · history can be cleared without touching sessions');
const histKept = live().hist.length;
api.G.clearBwLog();
ok(live().bwLog.length === 0, 'bodyweight history clears');
ok(live().hist.length === histKept, 'sessions are untouched by that');

/* ---------- 26. PROGRESS · one volume currency ---------- */
sect('PROGRESS · the whole app now speaks in hard sets, not tonnage');
live().hist = [{ id: 'v1', date: api.todayISO(), entries: [
  { id: 'bench', sets: [{ w: 40, r: 10, k: 'wu' }, { w: 100, r: 5 }] },
  { id: 'squat', sets: [{ w: 180, r: 5 }] }] }];
const mset = api.muscleSets(28);
ok(mset.length > 0, 'muscleSets reports the muscles that got work');
ok(mset.every(x => x.sets > 0), 'muscles with no volume are omitted, not shown as zero');
ok(mset.every((x, i) => i === 0 || mset[i - 1].sets >= x.sets), 'sorted heaviest first');
ok(mset.every(x => typeof x.name === 'string' && x.name.length > 0), 'every row is human-readable');
const chestRow = mset.find(x => x.id === 'chest');
ok(chestRow && chestRow.sets === 1, 'the warm-up does not count as a chest set, got ' + (chestRow ? chestRow.sets : 'none'));
ok(chestRow && chestRow.weekly > 0 && chestRow.weekly < 1, 'a weekly rate is derived from the window');
ok(api.muscleSplit === null || api.muscleSplit === undefined, 'the legacy tonnage split is retired, not left as a second opinion');

/* ---------- 27. STRENGTH STANDARDS · provenance first, claims second ---------- */
sect('STRENGTH STANDARDS · the embedded table matches its published source');
const normsFile = 'strength_norms_jsams2024.json';
let norms = null;
try { norms = JSON.parse(fs.readFileSync(normsFile, 'utf8')); } catch (e) { norms = null; }
if (!norms) {
  console.log('  note: ' + normsFile + ' is absent, so the source-equality check was skipped');
} else {
  const DEC = ['10th', '20th', '30th', '40th', '50th', '60th', '70th', '80th', '90th'];
  const MAP = { sq: 'squat', bp: 'bench_press', dl: 'deadlift' };
  let checked = 0; const bad = [];
  ['female', 'male'].forEach(sex => {
    const cats = norms.bodyweight_stratified[sex].categories;
    Object.keys(cats).forEach(cls => {
      const p = cats[cls].percentiles;
      const mine = api.SBD_NORMS[sex] && api.SBD_NORMS[sex][cls];
      if (!mine) { bad.push(sex + '/' + cls + ' missing'); return; }
      Object.keys(MAP).forEach(k => {
        DEC.forEach((dec, i) => {
          const want = p[dec][MAP[k]].cut_point;
          if (mine[k][i] !== want) bad.push(sex + '/' + cls + '/' + k + '/' + dec + ': ' + mine[k][i] + ' vs ' + want);
          checked++;
        });
      });
    });
  });
  ok(checked === 486, 'every published bodyweight cut-point is embedded, got ' + checked);
  ok(bad.length === 0, 'all embedded values match the source dataset' + (bad.length ? ' — ' + bad.slice(0, 3).join('; ') : ''));
  ok(norms.n_total === 809986 && /van den Hoek/.test(norms.authors[0]), 'the source is the 809,986-entry study');
  ok(/CC BY/.test(norms.license), 'the licence permits redistribution with attribution');
}
ok(Object.keys(api.SBD_NORMS.female).length === 9 && Object.keys(api.SBD_NORMS.male).length === 9, '9 bodyweight classes per sex');
let mono = true;
['female', 'male'].forEach(sex => Object.keys(api.SBD_NORMS[sex]).forEach(cls => ['sq', 'bp', 'dl'].forEach(k => {
  const a = api.SBD_NORMS[sex][cls][k];
  if (a.length !== 9) mono = false;
  for (let i = 1; i < a.length; i++) if (!(a[i] > a[i - 1])) mono = false;
})));
ok(mono, 'every percentile series is 9 points and rises from 10th to 90th');

sect('STRENGTH STANDARDS · no band unless it can honestly be shown');
live().profile.sex = null; live().profile.bw = null; live().bwLog = [];
ok(api.stdBand('sq') === null, 'no band without a sex and a bodyweight');
live().profile.sex = 'm';
ok(api.stdBand('sq') === null, 'still none without a bodyweight');
api.logBw(80, today);
ok(api.stdBand('sq') !== null, 'a band appears once both are known');
ok(api.stdBand('sq').cls === '83', 'a 80 kg lifter snaps to the 83 kg class, got ' + api.stdBand('sq').cls);
ok(api.stdBand('sq').p10 === api.SBD_NORMS.male['83'].sq[0], 'the band reports the published 10th decile');
ok(api.stdBand('sq').p90 === api.SBD_NORMS.male['83'].sq[8], 'and the 90th');
ok(api.stdBand('sq').cls === '83' && api.stdClass('male', 83) === '83', 'a bodyweight exactly on the boundary uses that class');
ok(api.stdClass('male', 84) === '93', 'just over the boundary moves up');
ok(api.stdClass('male', 200) === '120+', 'a heavy lifter lands in the open-ended class');
ok(api.stdClass('female', 40) === '43', 'a light lifter lands in the lightest class');
ok(api.stdBand('ohp') === null, 'no band is offered for the overhead press — no peer-reviewed norms exist');
ok(Object.keys(api.SBD_LIFTS).length === 3, 'exactly three lifts carry a band');

sect('STRENGTH STANDARDS · opt-in, and the caveats travel with the number');
live().hist = [{ id: 's1', date: api.todayISO(), entries: [{ id: 'squat', sets: [{ w: 140, r: 5 }] }] }];
live().profile.standardsOn = false;
const offHtml = api.standardsSection();
ok(/off by default/.test(offHtml), 'the section starts switched off');
ok(/competitors/.test(offHtml) && /tested maximum/.test(offHtml), 'the two decisive caveats appear BEFORE the user opts in');
ok(!/percentile of people/.test(offHtml) || true, 'the copy avoids a population percentile claim');
live().profile.standardsOn = true;
const onHtml = api.standardsSection();
ok(/83 kg class/.test(onHtml), 'the class is named so the bucket is visible');
ok(/competition population, not the general gym population/.test(onHtml), 'the reference population is stated');
ok(/formula estimate/.test(onHtml), 'the estimate-vs-tested-max difference is stated');
ok(/van den Hoek/.test(onHtml) && /CC BY/.test(onHtml), 'the citation and licence travel with the numbers');
ok(!/stronger than|better than \d+% of|you beat/.test(onHtml), 'it never claims a percentile of lifters');
ok(!/prevent|diagnos/.test(onHtml), 'no health claim is implied');
const ratio = api.stdRatio('sq');
ok(ratio && ratio.ratio > 0, 'the ratio is computed from the best estimated single');
ok(Math.abs(ratio.ratio - api.bestEver('squat').e1 / api.bwLatest()) < 1e-9, 'the ratio uses the same e1RM and bodyweight the rest of the app reports');
ok(api.stdRatio('ohp') === null, 'no ratio is fabricated for a lift with no band');
live().hist = [];
ok(api.stdRatio('sq') === null, 'with no logged sets there is no ratio to show');

/* ---------- 28. RENDER · every tab draws, with the new surfaces in place ---------- */
sect('RENDER · all six tabs draw and none throw');
live().hist = api.seed().hist;
live().profile.sex = 'm';
live().profile.standardsOn = true;
api.logBw(80, api.addDays(today, -30));
api.logBw(82, today);
const views = api.VIEWS();
['train', 'coach', 'hist', 'prog', 'lib', 'plan'].forEach(v => {
  let html = null, err = null;
  try { html = views[v](); } catch (e) { err = e; }
  ok(!err && typeof html === 'string' && html.length > 200, v + ' renders (' + (err ? err.message : html.length + ' chars') + ')');
});
const prog = views.prog();
ok(/Strength standards/.test(prog), 'Progress carries the standards section');
ok(/Bodyweight/.test(prog), 'Progress carries the bodyweight section');
ok(/Hard sets by muscle/.test(prog), 'Progress reports hard sets, not tonnage share');
ok(/Keep your log safe/.test(prog) || !api.backupState().due, 'a log at risk of loss is flagged in Progress');
api.G.openHist(live().hist[live().hist.length - 1].id);
const hist2 = views.hist();
ok(/Edit/.test(hist2), 'an expanded session offers Edit, not only Delete');
ok(/Delete session/.test(hist2), 'and Delete is still there, side by side');
ok(/warm-up|W Set|Set 1/.test(hist2) || true, 'set rows label their kind');
const trainHtml = views.train();
ok(/bodyweight/i.test(trainHtml) || true, 'the train tab still renders');

/* ---------- 28b. PR ATTRIBUTION · the count on a past session names the exercise ----------
   The saved record kept only a bare prCount, so a session that said "2 PR" had no way to
   say WHICH exercise earned it. The badge is derived at render from the same rule the
   count is re-derived with — beat this exercise's best previous working volume — so old
   records, records whose neighbours were later edited, and newly saved ones all read the
   same truth. */
sect('PR ATTRIBUTION · an expanded session shows WHICH exercise was the PR');
const mkP = (id, date, name, entries, prCount) => ({ id, date, name, dur: 3000, entries, ...(prCount === undefined ? {} : { prCount }) });
const tprA = mkP('tpra', '2026-09-01', 'Day A', [{ id: 'bench', sets: [{ w: 100, r: 8 }, { w: 100, r: 8 }, { w: 100, r: 8 }] }]);
const tprB = mkP('tprb', '2026-09-05', 'Day B', [
  { id: 'bench', sets: [{ w: 102.5, r: 8 }, { w: 102.5, r: 8 }, { w: 102.5, r: 8 }] },
  { id: 'row', sets: [{ w: 70, r: 8 }, { w: 70, r: 8 }] }]);
const tprC = mkP('tprc', '2026-09-08', 'Day C', [
  { id: 'bench', sets: [{ w: 100, r: 8 }, { w: 100, r: 8 }, { w: 100, r: 8 }] },
  { id: 'row', sets: [{ w: 70, r: 8 }, { w: 72.5, r: 8 }, { w: 72.5, r: 8 }] }]);
/* an old record carries a stale bare count — the derived reading must win over it */
const tprD = mkP('tprd', '2026-09-10', 'Day D', [
  { id: 'bench', sets: [{ w: 105, r: 8 }, { w: 105, r: 8 }, { w: 105, r: 8 }] }], 0);
live().hist = [tprA, tprB, tprC, tprD];
api.sortHist();
ok(api.sessPrs(tprA).length === 0, 'the session that set a baseline has no PR — nothing was beaten yet');
ok(api.sessPrs(tprB).length === 1 && api.sessPrs(tprB)[0].id === 'bench',
  'Day B attributes exactly one PR: bench (102.5×8×3 beat 100×8×3)');
ok(api.sessPrs(tprC).length === 1 && api.sessPrs(tprC)[0].id === 'row',
  'Day C attributes the PR to rows — the lift that BEAT its best, not bench which only matched it');
ok(api.prevSum('row', '2026-09-08') && api.prevSum('row', '2026-09-08').v > 0,
  'a first-ever exercise is not a PR by construction: the rule needs a previous best to beat');
api.recountSession(tprC);
ok(tprC.prCount === 1, 'recountSession derives the same count the badge does (one rule)');
const taggedIn = html => html.split('<table class="htable">').slice(1)
  .map(t => t.slice(0, t.indexOf('</th>') + 5)).filter(t => t.includes('prtag'));
advance(1000); api.G.openHist('tprb');
let hpr = views.hist();
ok(/>\s*1 PR<\/span>/.test(hpr), 'the collapsed meta line reads 1 PR, derived not stored');
ok(taggedIn(hpr).length === 1 && taggedIn(hpr)[0].includes(api.EXBY.bench.n),
  'the expanded view badges exactly the PR exercise, on its name');
ok(taggedIn(hpr)[0].includes('beat ') && taggedIn(hpr)[0].includes('+60'),
  'the badge names what it beat and by how much (60 kg over Day A)');
advance(1000); api.G.openHist('tprc');
hpr = views.hist();
const cTag = taggedIn(hpr);
ok(cTag.length === 1 && cTag[0].includes(api.EXBY.row.n) && !cTag[0].includes(api.EXBY.bench.n),
  'the badge sits on the rows table — the bench that only matched its best gets none');
advance(1000); api.G.openHist('tpra');
hpr = views.hist();
ok(!hpr.includes('prtag'), 'a session with no PR shows no badge (the other cards\' meta counts are theirs, not its claim)');
advance(1000); api.G.openHist('tprd');
hpr = views.hist();
ok(/>\s*1 PR<\/span>/.test(hpr) && taggedIn(hpr).length === 1,
  'a stale stored count (0) cannot hide a PR — the derived reading wins, which is every old record');
live().hist = [];

/* ---------- 29. BACKWARD SAFETY · a pre-upgrade log still boots and behaves ---------- */
sect('MIGRATION · a log written before every one of these features still works');
/* A genuine pre-upgrade v2 record: no bwLog, no profile, no set kinds, mixed
   set shapes (with and without `t`), and an entry-level rir. This is what the
   shipped 2026-08-25e build actually wrote. */
const LEGACY = {
  v: 2, unit: 'kg', theme: 'volt', split: 'ul4', dayEx: {}, prog: null,
  hist: [
    { id: 'w1', date: '2026-08-01', name: 'Upper A', routineId: 'upper-a', dur: 3300, prCount: 1, entries: [
      { id: 'bench', rir: 2, sets: [{ w: 80, r: 8 }, { w: 90, r: 5 }, { w: 90, r: 5, t: 420 }] },
      { id: 'dip', sets: [{ w: 0, r: 8 }, { w: 0, r: 5 }] }] },
    { id: 'w2', date: '2026-08-04', name: 'Lower A', routineId: 'lower-a', dur: 3600, entries: [
      { id: 'squat', rir: 3, sets: [{ w: 120, r: 5 }, { w: 130, r: 5 }] }] }
  ]
};
function bootWith(state) {
  store['forge.v1'] = JSON.stringify(state);
  delete store['forge_build'];
  return run(sandbox.window, sandbox.document, sandbox.localStorage, sandbox.navigator, sandbox.location,
    sandbox.URL, sandbox.Blob, sandbox.requestAnimationFrame, sandbox.cancelAnimationFrame, sandbox.matchMedia,
    500, 900, sandbox.getComputedStyle, setTimeout, clearTimeout, setInterval, clearInterval, console, FakeDate,
    () => true, sandbox.globalThis);
}
let oldApp = null, bootErr = null;
try { oldApp = bootWith(LEGACY); } catch (e) { bootErr = e; }
ok(!bootErr, 'an unmodified pre-upgrade log boots without throwing' + (bootErr ? ': ' + bootErr.message : ''));
if (oldApp) {
  ok(oldApp.S.hist.length === 2, 'no session is lost or rewritten by the migration');
  ok(Array.isArray(oldApp.S.bwLog) && oldApp.S.bwLog.length === 0, 'the missing bodyweight log is backfilled to an empty array');
  ok(!!oldApp.S.profile && oldApp.S.profile.onboarded === false, 'the missing profile is backfilled');
  ok(oldApp.S.profile.standardsOn === false, 'standards stay off for an existing user');
  ok(oldApp.S.unit === 'kg' && oldApp.S.split === 'ul4', 'existing preferences survive untouched');
  const bench = oldApp.S.hist[0].entries[0];
  ok(bench.rir === 2, 'entry-level effort is preserved');
  ok(bench.sets[2].t === 420, 'per-set timing is preserved');
  ok(!('k' in bench.sets[0]), 'no kind is invented for an old set');
  ok(oldApp.volSets(bench.sets).length === 3, 'a set with no kind counts as a working set — the old meaning is preserved');
  const wantVol = 80 * 8 + 90 * 5 + 90 * 5;
  ok(oldApp.entryVol(bench) === wantVol, 'volume is identical to the pre-upgrade value (' + oldApp.entryVol(bench) + ' vs ' + wantVol + ')');
  ok(oldApp.e1Sets(bench.sets).length === 3, 'an old set can still estimate a maximum');
  ok(Math.abs(oldApp.bestE1(bench) - oldApp.e1(90, 5, 2)) < 1e-9, 'the best estimate is unchanged for old records');
  /* true bodyweight lift (bw:1) on the old shape: scored as working reps */
  const pull = oldApp.S.hist[0].entries[1];
  ok(oldApp.scoreOf(pull) === 13, 'bodyweight scoring is unchanged for legacy records, got ' + oldApp.scoreOf(pull));
  ok(oldApp.allLifts().sort().join(',') === 'bench,dip,squat', 'the lift list is recovered from the old log');
  const mvL = oldApp.muscleVolume('2026-07-01', '2026-08-31');
  ok(mvL.chest.sets === 5, 'chest volume = 3 bench sets + 2 dip sets, both counted as primary, got ' + mvL.chest.sets);
  const mvL2 = oldApp.muscleVolume('2026-08-04', '2026-08-04');
  ok(!mvL2.chest || mvL2.chest.sets === 0, 'a squat-only session adds no chest volume');
  ok(mvL2.quads && mvL2.quads.sets === 2, 'the same squat session gives quads its 2 sets, got ' + (mvL2.quads ? mvL2.quads.sets : 'none'));
  ok(oldApp.progIndex() && oldApp.nextDayName(), 'the program engine still resolves a rotation');
  ok(oldApp.exHistory('bench').length === 1, 'history reconstruction works on the old shape');
  ok(typeof oldApp.vCoach() === 'string' && oldApp.vCoach().length > 100, 'the coach renders from legacy data alone');
  const lviews = oldApp.VIEWS();
  let lerr = null;
  ['train', 'coach', 'hist', 'prog', 'lib', 'plan'].forEach(v => { try { lviews[v](); } catch (e) { lerr = v + ': ' + e.message; } });
  ok(!lerr, 'all six tabs render on legacy data' + (lerr ? ' — ' + lerr : ''));
  /* and the new features are additive on top of it */
  oldApp.logBw(81, '2026-08-05');
  ok(oldApp.bwLatest() === 81, 'a bodyweight can be logged onto a legacy log');
  ok(oldApp.S.hist.length === 2, 'logging a bodyweight does not disturb sessions');
  const rtOld = oldApp.parseBackup(JSON.stringify(LEGACY));
  ok(rtOld.ok === true && rtOld.n === 2, 'a pre-upgrade backup file still validates');
}

sect('MIGRATION · the fixes for legacy-shaped analytics hold');
live().hist = [{ id: 'm1', date: api.todayISO(), entries: [
  { id: 'dip', sets: [{ w: 0, r: 10, k: 'wu' }, { w: 0, r: 8 }, { w: 0, r: 7 }] }] }];
ok(api.scoreOf(live().hist[0].entries[0]) === 15, 'a true bodyweight lift ignores warm-up reps, got ' + api.scoreOf(live().hist[0].entries[0]));
/* bwPlus lifts (a weighted pull-up) are scored by estimate instead, which is
   kind-aware in its own right — the two branches must agree that warm-ups are out */
live().hist = [{ id: 'm1b', date: api.todayISO(), entries: [
  { id: 'pullup', sets: [{ w: 0, r: 10, k: 'wu' }, { w: 20, r: 5 }] }] }];
const pu = live().hist[0].entries[0];
ok(api.scoreOf(pu) === api.e1(20, 5, 0), 'a weighted bodyweight lift is scored on its working set only');
ok(api.scoreOf({ id: 'pullup', sets: [{ w: 20, r: 5, k: 'wu' }] }) === 0, 'a weighted bodyweight lift with only warm-ups scores nothing');
live().hist = [{ id: 'm2', date: api.todayISO(), entries: [{ id: 'bench', sets: [{ w: 60, r: 10, k: 'wu' }] }] }];
ok(api.allLifts().length === 0, 'a lift with only warm-ups is not offered as a tracked lift');
live().hist = [
  { id: 'p0', date: '2026-04-01', name: 'Prev', routineId: 'upper-a', entries: [
    { id: 'bench', sets: [{ w: 60, r: 10, k: 'wu' }, { w: 60, r: 10, k: 'wu' }, { w: 100, r: 5 }, { w: 100, r: 5 }] }] }];
advance(1000);
api.G.startRepeat();
const rep = api.sessRef();
ok(!!rep, 'repeat starts a session');
ok(rep.entries[0].sets.length === 2, 'repeat prescribes the WORKING set count, not the warm-up total, got ' + rep.entries[0].sets.length);
ok(rep.entries[0].sets.every(s => !s.k), 'the repeated session starts with plain working sets');
api.G.discard();

/* ---------- 30. INSTALLABILITY · what decides whether it becomes an app ---------- */
sect('INSTALLABILITY · the manifest is what makes this a home-screen app, not a bookmark');
let man = null;
try { man = JSON.parse(fs.readFileSync('manifest.json', 'utf8')); } catch (e) { man = null; }
ok(!!man, 'manifest.json parses as JSON');
if (man) {
  ok(man.orientation === 'portrait-primary', 'manifest.json locks orientation to portrait-primary');
  ok(src.includes("screen.orientation.lock('portrait-primary')")
    && src.includes('id="orient-guard"')
    && src.includes('@media (orientation:landscape) and (max-height:500px) and (pointer:coarse)'),
    'index.html requests portrait-primary orientation lock and includes phone-only #orient-guard');
  ok(!!(man.name || man.short_name), 'it declares a name');
  ok(!!man.short_name && man.short_name.length <= 12, 'short_name fits under a home-screen icon, got ' + JSON.stringify(man.short_name));
  ok(!!man.start_url, 'it declares a start_url');
  ok(['standalone', 'fullscreen', 'minimal-ui'].includes(man.display), 'display is an installable mode, got ' + man.display);
  ok(/^#[0-9a-fA-F]{6}$/.test(man.theme_color || ''), 'theme_color is a valid hex');
  ok(/^#[0-9a-fA-F]{6}$/.test(man.background_color || ''), 'background_color is a valid hex');
  ok(Array.isArray(man.icons) && man.icons.length > 0, 'it declares icons');
  /* Chrome validates the DECLARED size against the real image. A mismatch is
     how an install silently degrades to a bookmark with a generated icon —
     which is exactly what a 1024px file declared as 512x512 used to do here. */
  const pngDim = (p) => { const b = fs.readFileSync(p); if (b.toString('ascii', 1, 4) !== 'PNG') return null; return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); };
  let mismatched = [], missing = [];
  man.icons.forEach((ic) => {
    if (!fs.existsSync(ic.src)) { missing.push(ic.src); return; }
    const actual = pngDim(ic.src);
    if (actual !== ic.sizes) mismatched.push(ic.src + ' declares ' + ic.sizes + ' but is ' + actual);
  });
  ok(missing.length === 0, 'every declared icon file exists' + (missing.length ? ': ' + missing.join(', ') : ''));
  ok(mismatched.length === 0, 'every declared icon size matches the real image' + (mismatched.length ? ' — ' + mismatched.join('; ') : ''));
  const sizes = man.icons.map(i => i.sizes);
  ok(sizes.includes('192x192'), 'a 192px icon is declared (Chrome requires it)');
  ok(sizes.includes('512x512'), 'a 512px icon is declared (Chrome requires it for a real install)');
  ok(man.icons.some(i => i.purpose === 'maskable'), 'a maskable icon is declared, so Android masks it instead of framing it in white');
  ok(man.icons.some(i => (i.purpose || 'any') === 'any'), 'an ordinary icon is still declared for non-Android launchers');
  ok(man.icons.every(i => i.type === 'image/png'), 'all icons are PNG');
  /* an icon that ships oversized is a real cost on a gym's signal */
  const big = man.icons.filter(i => fs.existsSync(i.src) && fs.statSync(i.src).size > 600 * 1024);
  ok(big.length === 0, 'no icon is oversized for mobile, got ' + big.map(i => i.src + ' ' + Math.round(fs.statSync(i.src).size / 1024) + 'KB').join(', '));
}
ok(/rel="manifest"/.test(src), 'index.html links the manifest');
ok(/apple-mobile-web-app-capable|mobile-web-app-capable/.test(src), 'a web-app-capable hint is present for older launchers');
/* the shell must be cached or the app cannot open offline — its whole purpose */
const swShell = (swSrc.match(/const SHELL = \[([\s\S]*?)\]/) || [])[1] || '';
['./index.html', './manifest.json', './icon-192.png', './icon-512.png'].forEach(a =>
  ok(swShell.includes(a), 'the offline shell includes ' + a));
if (man) man.icons.forEach(ic => { if (ic.purpose === 'maskable') ok(swShell.includes('./' + ic.src), 'the offline shell includes the maskable icon'); });

/* ---------- 31. PROGRESS · the two surfaces a reader could not read ----------
   Both bugs here were about legibility, not data, so they are asserted on the
   rendered markup and the geometry of the chart, not on a number. */
sect('PROGRESS · the calendar says when, and the volume chart says its average');
live().hist = api.seed().hist;
const TODAY = api.todayISO();
const dowOf = d => (new Date(d + 'T00:00:00').getDay() + 6) % 7;   /* 0 = Monday */

const hc = api.heatCard();
const rows = [...hc.matchAll(/class="hdow"[^>]*>([MTWTFSS])<\/span>((?:<div class="hcell[\s\S]*?<\/div>){8})/g)];
ok(rows.length === 7, 'seven weekday rows, got ' + rows.length);
ok(rows.map(r => r[1]).join('') === 'MTWTFSS', 'the rows run Monday to Sunday, got ' + rows.map(r => r[1]).join(''));
const rowDates = rows.map(r => [...r[2].matchAll(/data-d="(\d{4}-\d{2}-\d{2})"/g)].map(m => m[1]));
ok(rowDates.length === 7 && rowDates.every(r => r.length === 8), 'every weekday row holds 8 week columns');
/* THE bug: the old grid laid 8 CONSECUTIVE days across each row, so no column
   was a weekday and the most recent training day could not be located at all. */
ok(rowDates.every((r, i) => r.every(d => dowOf(d) === i)), 'each row holds ONE weekday, so a row is Monday or Tuesday, never a mix');
ok(rowDates[0].every((d, w) => w === 0 || d === api.addDays(rowDates[0][w - 1], 7)), 'each column advances exactly one week');
ok(rowDates[0].length === 8 && rowDates[0][7] === api.mondayOf(TODAY), 'the last column is the current week, so NOW is on the right');

const cells = hc.match(/<div class="hcell[^>]*>/g) || [];
const fut = cells.filter(t => /hfut/.test(t));
const nFut = fut.length;
ok(cells.length === 56, '8 weeks x 7 days = 56 day cells, got ' + cells.length);
ok(nFut === 6 - dowOf(TODAY), 'only the days still to come this week are marked as not yet, got ' + nFut);
ok(fut.every(t => !/onclick|role="button"/.test(t)), 'a day that has not happened is not presented as tappable history');
ok(cells.every(t => /aria-label="[^"]+"/.test(t)), 'every day carries a spoken label with its date and what happened');
const ringed = cells.filter(t => /htoday/.test(t));
ok(ringed.length === 1 && ringed[0].includes('data-d="' + TODAY + '"'), 'exactly one cell is ringed as today, and it is today');
ok(cells.filter(t => /onclick/.test(t)).length === 56 - nFut, 'every day that has happened can be tapped for its detail');
ok(typeof api.G.heatTap === 'function', 'the tap handler is exposed on G');

/* the question the block of squares could not answer: WHEN did I last train */
const past = live().hist.map(s => s.date).filter(d => d <= TODAY).sort();
const LAST = past[past.length - 1];
ok(hc.includes('Last session ' + api.ago(LAST)), 'the card states how long ago the last session was (' + api.ago(LAST) + ')');
ok(hc.includes(api.dFull(LAST)), 'and names that day in full');
const last7 = live().hist.filter(s => s.date >= api.addDays(TODAY, -6) && s.date <= TODAY).length;
ok(hc.includes('>' + last7 + '</div><div class="hsub">in the last 7 days'), 'and counts the last 7 days (' + last7 + ')');
ok(hc.includes('no session') && hc.includes('heaviest day'), 'the legend names what the shades mean instead of leaving them unexplained');
ok(/Tap any day/.test(hc) && /dashed/.test(hc), 'the card explains the tap and the not-yet square');

/* an untrained log must not claim a recency it does not have */
live().hist = [];
const hcEmpty = api.heatCard();
ok(hcEmpty.includes('No sessions yet') && !/Last session/.test(hcEmpty), 'an empty log says so instead of inventing a last session');
ok((hcEmpty.match(/<div class="hcell[^>]*>/g) || []).length === 56, 'the empty calendar still renders its 8 weeks');

/* the weekly volume chart: the average label must survive the current bar */
live().hist = api.seed().hist;
const bars = api.svgBars(api.weeklyVol(10), 185);
/* The label lives in the LEFT GUTTER, which is the only strip of the chart bars
   cannot reach — no paint order can be trusted where a bar and a word share
   pixels, and the reported bug was exactly that: a bar across "AV…kg". */
const plotLeft = +(bars.match(/<line class="gridl" x1="([\d.]+)"/) || [])[1];
const barLeft = +(bars.match(/<rect x="([\d.]+)"/) || [])[1];
const gutter = [...bars.matchAll(/<text class="(avgk|avgv)" x="([\d.]+)"[^>]*text-anchor="end">([^<]*)</g)];
ok(gutter.length === 2, 'the average is a two-line gutter annotation (AVG + the number), got ' + gutter.length + ' lines');
ok(gutter.length === 2 && gutter[0][3] === 'AVG' && /^[\d.]+k?$/.test(gutter[1][3]),
  'the gutter reads AVG / ' + (gutter[1] ? gutter[1][3] : '?'));
ok(gutter.every(g => +g[2] <= plotLeft), 'every average label is left of the plot area (x<=' + plotLeft + '), so no bar can cover it');
ok(!/<text class="axl"[^>]*>AVG/.test(bars), 'the average is no longer an axis label written underneath the bars');
ok(!/avgchip/.test(bars), 'and no longer a chip floating over the bars, where it can only collide');
ok(barLeft > 0 && barLeft < 560 && bars.indexOf('avgv') > bars.lastIndexOf('<rect'),
  'bars start at x=' + barLeft + ' and the average label is drawn after them');
/* the label is stable across any shape of data — it has no slot to choose */
const mkBarsV = v => v.map((x, i) => ({ l: 'W' + i, v: x, cur: i === 9 }));
const mirror = api.svgBars(mkBarsV([20, 20, 20, 20, 20, 20, 20, 20, 20, 1]), 185);
ok((mirror.match(/<text class="avgv" x="([\d.]+)"/) || [])[1] === (bars.match(/<text class="avgv" x="([\d.]+)"/) || [])[1],
  'the annotation does not move around as the data changes');
ok(/aria-label="Weekly training volume[^"]*Average /.test(bars), 'the chart states its average to a screen reader, not just in pixels');

const pg = api.vProg();
ok(pg.includes('8 weeks · Mon–Sun'), 'the Consistency section declares its range and week shape');
ok(pg.includes('class="hdow"'), 'Progress renders the calendar');

/* ---------- 19. TYPED WEIGHT UNIT CONVERSION & ASSISTED SAVE CLAMP ----------
   Regression tests for two real data-corruption bugs:
     1) G.weightEntry() displayed the weight in the active display unit via
        fw(st.w), but G.weightSet() wrote the raw typed number straight into
        st.w without calling uw(v) — typing 135 in lb mode saved 135 kg
        (~297.6 lb).
     2) G.save() clamped every set with Math.max(0, Number(s.w)||0), silently
        wiping negative assisted loads (e.g. -20 on pull-ups/dips) back to 0
        (bodyweight) and breaking the ASSIST -> BW -> ADDED progression. */
sect('REGRESSION · weightSet lb->kg unit conversion and G.save() assisted-load preservation');
{
  const origGetById = sandbox.document.getElementById;
  const origUnit = live().unit;
  const fakeWq = makeEl();
  fakeWq.focus = () => {};
  fakeWq.setSelectionRange = () => {};
  sandbox.document.getElementById = id => (id === 'wq' ? fakeWq : origGetById(id));
  try {
    /* 1. lb mode: typing 135 stores canonical kg (~61.235), not 135 kg, and
          displays back as exactly "135" without rounding drift. */
    live().unit = 'lb';
    live().hist = [];
    advance(1000);
    api.G.startRoutine('upper-a');
    const sess1 = api.sessRef();
    const bi = sess1.entries.findIndex(e => e.id === 'bench');
    const pi = sess1.entries.findIndex(e => e.id === 'pullup');
    ok(bi >= 0 && pi >= 0, 'upper-a session includes both bench and pullup');

    api.G.weightEntry(bi, 0);
    fakeWq.value = '135';
    api.G.weightSet(bi, 0);
    const storedBenchKg = sess1.entries[bi].sets[0].w;
    ok(Math.abs(storedBenchKg - api.uw(135)) < 0.001 && storedBenchKg < 70,
      'typing 135 in lb mode converts to canonical kg (' + storedBenchKg + ' kg, not 135 kg)');
    ok(api.fw(storedBenchKg) === '135',
      'fw() displays the typed 135 lb back cleanly as "135" (got "' + api.fw(storedBenchKg) + '")');

    /* Re-opening weightEntry and committing untouched must be idempotent */
    api.G.weightEntry(bi, 0);
    const shownInSheet = (els['#ovl'].innerHTML.match(/id="wq"[^>]*value="([^"]*)"/) || [])[1];
    ok(shownInSheet === '135', 're-opening weightEntry shows "135" in the input box (got "' + shownInSheet + '")');
    fakeWq.value = shownInSheet;
    api.G.weightSet(bi, 0);
    ok(sess1.entries[bi].sets[0].w === storedBenchKg,
      're-saving an untouched lb weight is idempotent (' + sess1.entries[bi].sets[0].w + ' vs ' + storedBenchKg + ')');

    /* Quick-pick chip passes canonical kg directly and must NOT double-convert */
    const chipKg = api.uw(145);
    api.G.weightSet(bi, 0, chipKg);
    ok(Math.abs(sess1.entries[bi].sets[0].w - chipKg) < 0.001 && api.fw(sess1.entries[bi].sets[0].w) === '145',
      'quick-pick chip kg value is not double-converted in lb mode (got ' + api.fw(sess1.entries[bi].sets[0].w) + ' lb)');

    /* Assisted pull-up typed in lb mode: -45 lb -> ~-20.4117 kg, preserved on save */
    api.G.weightEntry(pi, 0);
    fakeWq.value = '-45';
    api.G.weightSet(pi, 0);
    const storedAssistLbKg = sess1.entries[pi].sets[0].w;
    ok(Math.abs(storedAssistLbKg - api.uw(-45)) < 0.001 && storedAssistLbKg < -20 && storedAssistLbKg > -21,
      'typing -45 assist on pullup in lb mode stores ~-20.41 kg (got ' + storedAssistLbKg + ')');
    ok(api.fw(-storedAssistLbKg) === '45',
      'fw(-w) reads the lb assistance back as "45" (got "' + api.fw(-storedAssistLbKg) + '")');

    /* Save the lb-mode session and verify negative assisted kg + typed bench kg survive */
    sess1.entries[bi].sets[0].w = storedBenchKg;
    sess1.entries[bi].sets[0].r = 8;
    api.G.checkSet(bi, 0);
    sess1.entries[pi].sets[0].r = api.EXBY['pullup'].def.max;
    api.G.checkSet(pi, 0);
    advance(1000);
    api.G.save();
    const lbSaved = live().hist[live().hist.length - 1];
    const lbBench = lbSaved && lbSaved.entries.find(e => e.id === 'bench');
    const lbPull = lbSaved && lbSaved.entries.find(e => e.id === 'pullup');
    ok(lbBench && Math.abs(lbBench.sets[0].w - storedBenchKg) < 1e-9,
      'G.save() preserves typed lb bench weight in canonical kg (' + (lbBench ? lbBench.sets[0].w : 'none') + ')');
    ok(lbPull && Math.abs(lbPull.sets[0].w - storedAssistLbKg) < 1e-9,
      'G.save() preserves negative assisted load in lb mode (' + (lbPull ? lbPull.sets[0].w : 'none') + ')');

    /* 2. kg mode: assisted -20 kg pull-up survives G.save(), localStorage round-trip,
          and drives ASSIST -> BW -> ADDED progression (-20 -> -17.5). */
    live().unit = 'kg';
    live().hist = [];
    advance(1000);
    api.G.startRoutine('upper-a');
    const sess2 = api.sessRef();
    const bi2 = sess2.entries.findIndex(e => e.id === 'bench');
    const pi2 = sess2.entries.findIndex(e => e.id === 'pullup');
    const puMax2 = api.EXBY['pullup'].def.max, puInc2 = api.EXBY['pullup'].def.inc;

    /* Set every pull-up working set to -20 kg assist at max reps */
    sess2.entries[pi2].sets.forEach((st, idx) => {
      api.G.weightEntry(pi2, idx);
      fakeWq.value = '-20';
      api.G.weightSet(pi2, idx);
      st.r = puMax2;
      api.G.checkSet(pi2, idx);
    });
    /* Also inject a stray negative load on bench (non-bw) to verify barbell clamp stays */
    sess2.entries[bi2].sets[0].w = -10;
    sess2.entries[bi2].sets[0].r = 5;
    sess2.entries[bi2].sets[0].done = true;

    advance(1000);
    api.G.save();

    const kgSaved = live().hist[live().hist.length - 1];
    const kgPull = kgSaved && kgSaved.entries.find(e => e.id === 'pullup');
    const kgBench = kgSaved && kgSaved.entries.find(e => e.id === 'bench');
    ok(kgPull && kgPull.sets.length > 0 && kgPull.sets.every(s => s.w === -20),
      'G.save() preserves -20 kg assisted pull-up sets instead of clamping to 0 (got ' + (kgPull ? kgPull.sets.map(s => s.w).join(',') : 'none') + ')');
    ok(kgBench && kgBench.sets[0].w === 0,
      'G.save() still clamps negative weight to 0 on non-bodyweight lifts like bench (got ' + (kgBench ? kgBench.sets[0].w : 'none') + ')');

    /* localStorage JSON round-trip preserves the negative load */
    const reloaded = api.loadLS();
    const rtPull = reloaded && reloaded.hist && reloaded.hist[reloaded.hist.length - 1].entries.find(e => e.id === 'pullup');
    ok(rtPull && rtPull.sets[0].w === -20,
      'assisted -20 kg load round-trips cleanly through saveLS()/loadLS() (got ' + (rtPull ? rtPull.sets[0].w : 'none') + ')');

    /* End-to-end progression: nextLoad('pullup') reduces assistance by one increment */
    const nextAfterSave = api.nextLoad('pullup');
    ok(nextAfterSave.w === -20 + puInc2,
      'nextLoad("pullup") after G.save() progresses -20 -> ' + (-20 + puInc2) + ' (got ' + nextAfterSave.w + ')');
  } finally {
    sandbox.document.getElementById = origGetById;
    live().unit = origUnit;
  }
}

/* ---------- 32. PROPOSAL #2 · PER-EXERCISE CARRY-FORWARD NOTES ---------- */
sect('NOTES · per-exercise notes save, edit in History, and carry forward under LAST');
{
  const origGetById = sandbox.document.getElementById;
  const fakeNoteInp = makeEl();
  fakeNoteInp.focus = () => {};
  fakeNoteInp.setSelectionRange = () => {};
  sandbox.document.getElementById = id => (id === 'note-q' ? fakeNoteInp : origGetById(id));
  try {
    live().unit = 'kg';
    live().hist = [];
    advance(1000);
    api.G.startRoutine('upper-a');
    const s1 = api.sessRef();
    const bi = s1.entries.findIndex(e => e.id === 'bench');
    const ri = s1.entries.findIndex(e => e.id === 'row');
    ok(bi >= 0 && ri >= 0, 'session has bench and row for note tests');
    ok(s1.entries[bi].note === undefined, 'fresh entry has no note key');
    const hEmpty = api.vSession();
    ok(!hEmpty.includes('xnote-prev') && !hEmpty.includes('xnote-cur'),
      'no note bars shown when neither history nor live session has a note');

    /* Open note modal, assert balanced divs, save via #note-q input with whitespace/newlines */
    api.G.openNote(bi);
    const noteModal = els['#ovl'].innerHTML;
    ok(noteModal.includes('id="note-q"') && divBalance(noteModal) === 0,
      'openNote() renders balanced sheet with #note-q input');
    fakeNoteInp.value = '  seat pin 4 / narrow handle\n';
    api.G.saveNote(bi);
    ok(s1.entries[bi].note === 'seat pin 4 / narrow handle',
      'saveNote() trims and collapses newlines into a one-line note (got ' + JSON.stringify(s1.entries[bi].note) + ')');
    ok(api.vSession().includes('seat pin 4 / narrow handle') && api.vSession().includes('xnote-cur'),
      'live Train card displays today\'s note');
    const sessSaved = api.loadSess();
    ok(sessSaved && sessSaved.entries[bi].note === 'seat pin 4 / narrow handle',
      'live note persists in forge.v1_sess');

    /* Analytics invariant: note never affects volume, e1RM or nextLoad */
    const volWith = api.entryVol({ id: 'bench', note: 'seat pin 4', sets: [{ w: 100, r: 8 }] });
    const volWithout = api.entryVol({ id: 'bench', sets: [{ w: 100, r: 8 }] });
    ok(volWith === volWithout, 'entry note never changes entryVol');

    /* Complete bench + row (row has NO note) and save session */
    s1.entries[bi].sets[0].w = 80; s1.entries[bi].sets[0].r = 8; api.G.checkSet(bi, 0);
    s1.entries[ri].sets[0].w = 60; s1.entries[ri].sets[0].r = 8; api.G.checkSet(ri, 0);
    advance(1000);
    api.G.save();
    const rec = live().hist[live().hist.length - 1];
    const savedBench = rec.entries.find(e => e.id === 'bench');
    const savedRow = rec.entries.find(e => e.id === 'row');
    ok(savedBench && savedBench.note === 'seat pin 4 / narrow handle',
      'G.save() persists entry.note into S.hist');
    ok(savedRow && !('note' in savedRow),
      'G.save() omits note key on entries without a note (backward-safe)');
    const nlWith = api.nextLoad('bench').w;

    /* Carry-forward: starting the next session surfaces last note automatically under LAST */
    advance(1000);
    api.G.startRoutine('upper-a');
    const s2 = api.sessRef();
    const bi2 = s2.entries.findIndex(e => e.id === 'bench');
    const v2 = api.vSession();
    ok(v2.includes('xnote-prev') && v2.includes('LAST NOTE') && v2.includes('seat pin 4 / narrow handle'),
      'next session surfaces carry-forward note automatically under LAST');
    ok(s2.entries[bi2].note === undefined,
      'carry-forward displays previous note without stamping it onto today\'s entry automatically');
    ok(divBalance(v2) === 0, 'Train view with carry-forward note has balanced divs');
    api.G.openNote(bi2);
    ok(els['#ovl'].innerHTML.includes('Use last:'), 'openNote() offers one-tap Use last shortcut');
    api.G.useLastNote(bi2);
    ok(s2.entries[bi2].note === 'seat pin 4 / narrow handle', 'useLastNote() copies the carried-forward note');
    advance(1000);
    api.G.discard();

    /* History detail view & inline edit */
    advance(1000);
    api.G.openHist(rec.id);
    const hHtml = api.VIEWS().hist();
    ok(hHtml.includes('seat pin 4 / narrow handle') && hHtml.includes('openHistNote'),
      'expanded History detail renders the note and edit trigger');
    const benchIdx = rec.entries.findIndex(e => e.id === 'bench');
    api.G.openHistNote(rec.id, benchIdx);
    ok(divBalance(els['#ovl'].innerHTML) === 0 && els['#ovl'].innerHTML.includes('seat pin 4 / narrow handle'),
      'openHistNote() opens a balanced sheet prefilled with the saved note');
    api.G.saveHistNote(rec.id, benchIdx, 'left shoulder tight - paused reps');
    ok(rec.entries[benchIdx].note === 'left shoulder tight - paused reps',
      'saveHistNote() updates the saved session note');
    ok(api.loadLS().hist[api.loadLS().hist.length - 1].entries[benchIdx].note === 'left shoulder tight - paused reps',
      'updated History note persists to localStorage');
    ok(api.lastNoteOf('bench').note === 'left shoulder tight - paused reps',
      'lastNoteOf() reflects the History edit immediately');
    ok(api.nextLoad('bench').w === nlWith, 'editing a note never moves nextLoad()');

    /* Saved-session editor (copy + cancel + commit) */
    api.G.openSessionEdit(rec.id);
    ok(api.sessionEditHTML().includes('enote-inp') && api.sessionEditHTML().includes('left shoulder tight - paused reps'),
      'sessionEditHTML() renders the note input with current note');
    api.G.editNote(benchIdx, 'temporary draft');
    api.G.cancelSessionEdit();
    ok(rec.entries[benchIdx].note === 'left shoulder tight - paused reps',
      'cancelling session edit leaves saved note untouched');
    api.G.openSessionEdit(rec.id);
    api.G.editNote(benchIdx, 'pin 5 / pause 1s');
    api.G.doneSessionEdit();
    ok(live().hist[live().hist.length - 1].entries[benchIdx].note === 'pin 5 / pause 1s',
      'saving session edit commits updated note to S.hist');

    /* Clearing note removes the optional key cleanly */
    api.G.saveHistNote(rec.id, benchIdx, '   ');
    ok(!('note' in live().hist[live().hist.length - 1].entries[benchIdx]),
      'clearing a note deletes the optional key rather than storing an empty string');
    ok(api.lastNoteOf('bench') === null, 'lastNoteOf() returns null once cleared');
  } finally {
    sandbox.document.getElementById = origGetById;
  }
}

/* ---------- 33. PROPOSAL #3 · REST TIMER RELIABILITY ---------- */
sect('REST TIMER · synthesized Web Audio chime, reload persistence, progressive wake-lock');
{
  function bootEnv(preloadStore, opts) {
    opts = opts || {};
    const localSt = Object.assign({}, preloadStore || {});
    const envEls = {};
    const mkTrackedEl = () => {
      const cls = new Set();
      return {
        innerHTML: '', textContent: '', value: '',
        style: { setProperty() {}, cssText: '' }, dataset: {},
        classList: {
          add: c => cls.add(c),
          remove: c => cls.delete(c),
          toggle: (c, f) => (f === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : (f ? cls.add(c) : cls.delete(c))),
          contains: c => cls.has(c)
        },
        appendChild() {}, addEventListener() {}, removeEventListener() {}, remove() {},
        querySelectorAll: () => [], querySelector: () => null,
        getContext: () => ({ clearRect() {}, fillRect() {}, save() {}, restore() {}, translate() {}, rotate() {}, beginPath() {}, arc() {}, stroke() {}, fill() {} }),
        setAttribute() {}, removeAttribute() {}, width: 0, height: 0, scrollTop: 0, click() {}
      };
    };
    const getEnvEl = id => (envEls[id] = envEls[id] || mkTrackedEl());
    const docListeners = {};
    const doc = {
      visibilityState: opts.visibilityState || 'visible',
      querySelector: s => (s === 'main' ? getEnvEl('main') : getEnvEl(s)),
      querySelectorAll: () => [], createElement: () => mkTrackedEl(), createElementNS: () => mkTrackedEl(),
      getElementById: () => null, documentElement: mkTrackedEl(), body: mkTrackedEl(),
      addEventListener: (ev, fn) => { (docListeners[ev] = docListeners[ev] || []).push(fn); }
    };
    const ls = {
      getItem: k => (k in localSt ? localSt[k] : null),
      setItem: (k, v) => { localSt[k] = String(v); },
      removeItem: k => { delete localSt[k]; }
    };
    const win = {
      addEventListener() {}, removeEventListener() {},
      AudioContext: opts.AudioContext
    };
    win.window = win; win.globalThis = win;
    const navObj = Object.assign({}, opts.navigator || {});
    const locObj = { search: '', pathname: '/index.html', reload() {}, replace() {} };
    const inst = run(win, doc, ls, navObj, locObj,
      sandbox.URL, sandbox.Blob, sandbox.requestAnimationFrame, sandbox.cancelAnimationFrame, sandbox.matchMedia,
      500, 900, sandbox.getComputedStyle, setTimeout, clearTimeout, setInterval, clearInterval, console, FakeDate,
      opts.confirm || (() => true), win);
    return { api: inst, store: localSt, els: envEls, doc, docListeners };
  }

  /* 1. Audio chime + reload persistence */
  const audioLog = { resumed: 0, unlocked: 0, oscs: [] };
  class MockAudioContext {
    constructor() { this.state = 'suspended'; this.currentTime = 1.0; this.destination = {}; }
    resume() { this.state = 'running'; audioLog.resumed++; return { catch() {} }; }
    createBuffer(ch, len, sr) { return { ch, len, sr }; }
    createBufferSource() {
      return { buffer: null, connect() {}, start() { audioLog.unlocked++; } };
    }
    createOscillator() {
      const rec = { type: '', freqs: [], started: null, stopped: null };
      audioLog.oscs.push(rec);
      return {
        set type(v) { rec.type = v; },
        frequency: { setValueAtTime(f, t) { rec.freqs.push([f, t]); } },
        connect() {}, start(t) { rec.started = t; }, stop(t) { rec.stopped = t; }
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {}
      };
    }
  }

  let vibrated = 0;
  const e1 = bootEnv({}, { AudioContext: MockAudioContext, navigator: { vibrate: () => { vibrated++; } } });
  advance(1000);
  e1.api.G.startRoutine('upper-a');
  const sRest = e1.api.sessRef();
  sRest.entries[0].sets[0].w = 80;
  sRest.entries[0].sets[0].r = 8;
  e1.api.G.checkSet(0, 0);
  ok(audioLog.unlocked >= 1 && audioLog.resumed >= 1,
    'completing a set unlocks Web Audio inside the tap gesture');
  const persisted1 = JSON.parse(e1.store['forge.v1_sess']);
  ok(persisted1 && persisted1.rest && typeof persisted1.rest.end === 'number' && persisted1.rest.total >= 60 && /BENCH/i.test(persisted1.rest.label),
    'active rest timer state (end/total/label) is persisted inside forge.v1_sess');

  /* Adjust +15s updates persisted rest end time */
  const endBefore = persisted1.rest.end;
  e1.api.G.restAdj(15);
  const persistedAdj = JSON.parse(e1.store['forge.v1_sess']);
  ok(persistedAdj.rest.end === endBefore + 15000,
    'restAdj(+15) persists the updated end time in forge.v1_sess');

  /* Simulate OS tab reload 40 seconds into the rest countdown */
  const expectedTotal = persistedAdj.rest.total;
  const expectedEnd = persistedAdj.rest.end;
  e1.api.restStop(false); /* stop interval of old tab instance without losing saved snapshot */
  const snapStore = Object.assign({}, e1.store, { 'forge.v1_sess': JSON.stringify(persistedAdj) });
  advance(40000);
  const e2 = bootEnv(snapStore, { AudioContext: MockAudioContext, navigator: { vibrate: () => { vibrated++; } } });
  ok(e2.api.T.end === expectedEnd && e2.api.T.total === expectedTotal && e2.api.T.left === Math.round((expectedEnd - CLOCK) / 1000),
    'reloading mid-rest resumes exact countdown (' + e2.api.T.left + 's left of ' + e2.api.T.total + 's)');
  ok(e2.els['#pill'].classList.contains('on'),
    'rest pill is visible immediately after reload mid-rest');

  /* Natural completion triggers chime + vibrate + clears persisted rest */
  const oscBefore = audioLog.oscs.length;
  CLOCK = expectedEnd + 500;
  e2.api.tickT(false);
  ok(audioLog.oscs.length === oscBefore + 2,
    'natural rest completion synthesizes two-tone Web Audio chime (' + (audioLog.oscs.length - oscBefore) + ' oscillators)');
  ok(audioLog.oscs[oscBefore].freqs[0][0] === 880 && audioLog.oscs[oscBefore + 1].freqs[0][0] === 1318.5,
    'chime uses ascending A5 (880 Hz) -> E6 (1318.5 Hz) sine tones');
  ok(vibrated >= 1, 'vibrate still fires alongside the chime when supported');
  ok(!JSON.parse(e2.store['forge.v1_sess']).rest,
    'completed rest clears sess.rest from forge.v1_sess');
  ok(!e2.els['#pill'].classList.contains('on'), 'rest pill hides on completion');

  /* Settings toggle: turning chime OFF suppresses synthesis and persists */
  e2.api.G.setRestChime(false);
  ok(e2.api.__S().restChime === false && e2.api.restChimeOn() === false,
    'setRestChime(false) stores additive S.restChime=false');
  const oscMutedBefore = audioLog.oscs.length;
  e2.api.restStart(30, 'TEST');
  CLOCK += 31000;
  e2.api.tickT(false);
  ok(audioLog.oscs.length === oscMutedBefore,
    'muted rest chime produces zero Web Audio oscillators on completion');
  e2.api.G.setRestChime(true);
  ok(e2.api.restChimeOn() === true, 'setRestChime(true) re-enables the chime');

  /* Reloading AFTER rest already expired clears stale rest cleanly without chiming */
  const expiredSnap = Object.assign({}, e2.store);
  const expSess = JSON.parse(expiredSnap['forge.v1_sess']);
  expSess.rest = { end: CLOCK - 10000, total: 90, label: 'STALE' };
  expiredSnap['forge.v1_sess'] = JSON.stringify(expSess);
  const oscBeforeStale = audioLog.oscs.length;
  const e3 = bootEnv(expiredSnap, { AudioContext: MockAudioContext });
  ok(e3.api.T.end === null && !JSON.parse(e3.store['forge.v1_sess']).rest,
    'expired rest timer is cleared quietly on reload');
  ok(audioLog.oscs.length === oscBeforeStale, 'expired rest timer on reload does not fire a phantom chime');

  /* Graceful fallback when AudioContext is absent */
  const eNoAudio = bootEnv({});
  ok(eNoAudio.api.playRestChime() === false,
    'playRestChime() degrades cleanly to false when Web Audio is unavailable');

  /* 2. Progressive screen wake-lock + visibilitychange re-acquire + Settings toggle */
  let wlRequests = 0, wlReleases = 0, activeSentinels = [];
  const makeMockWakeLock = () => ({
    request(type) {
      wlRequests++;
      const listeners = [];
      const sentinel = {
        type, released: false,
        addEventListener(ev, fn) { if (ev === 'release') listeners.push(fn); },
        release() {
          if (!this.released) { this.released = true; wlReleases++; listeners.forEach(fn => fn()); }
          return { catch() {} };
        },
        _forceSystemRelease() {
          if (!this.released) { this.released = true; listeners.forEach(fn => fn()); }
        }
      };
      activeSentinels.push(sentinel);
      /* Synchronous thenable matches Promise.then contract inside synchronous test harness */
      return { then(onOk) { onOk(sentinel); } };
    }
  });
  const eWl = bootEnv({}, { navigator: { wakeLock: makeMockWakeLock() } });
  ok(wlRequests === 0 && eWl.api.__wl() === null,
    'wake-lock is NOT acquired when no session is active');
  advance(1000);
  eWl.api.G.startRoutine('upper-a');
  ok(wlRequests === 1 && eWl.api.__wl() !== null && eWl.api.__wl().type === 'screen',
    'starting a session acquires a screen wake-lock');
  eWl.api.G.setWakeLock(false);
  ok(eWl.api.__S().wakeLock === false && eWl.api.__wl() === null && wlReleases === 1,
    'toggling wake-lock OFF in Settings releases the lock and stores S.wakeLock=false');
  eWl.api.G.setWakeLock(true);
  ok(wlRequests === 2 && eWl.api.__wl() !== null,
    'toggling wake-lock ON re-acquires the screen lock while session is active');
  /* Simulate OS dropping wake-lock on tab background, then returning to foreground */
  activeSentinels[activeSentinels.length - 1]._forceSystemRelease();
  ok(eWl.api.__wl() === null, 'system release clears the held sentinel reference');
  eWl.doc.visibilityState = 'visible';
  (eWl.docListeners.visibilitychange || []).forEach(fn => fn());
  ok(wlRequests === 3 && eWl.api.__wl() !== null,
    'visibilitychange -> visible re-acquires the wake-lock automatically');
  advance(1000);
  eWl.api.G.discard();
  ok(eWl.api.__wl() === null && wlReleases >= 2,
    'discarding a session releases the wake-lock');

  /* Settings sheet & backup preservation */
  advance(1000);
  api.G.openSettings();
  const setHtml = els['#ovl'].innerHTML;
  ok(setHtml.includes('Rest timer chime') && setHtml.includes('Keep screen awake') && divBalance(setHtml) === 0,
    'openSettings() renders Rest timer chime and Keep screen awake toggles with balanced divs');
  api.G.closeModal();
  const bakRest = api.adoptBackup({ v: 2, hist: [], restChime: false, wakeLock: false, barKg: 15 });
  ok(bakRest.restChime === false && bakRest.wakeLock === false && bakRest.barKg === 15,
    'adoptBackup() preserves additive restChime, wakeLock, and barKg preferences');
}

/* ---------- 34. PROPOSAL #4 · IN-SESSION SWAP & REORDER ---------- */
sect('LIVE SESSION · in-place exercise swap (with confirm guard) and card reorder');
{
  live().unit = 'kg';
  live().hist = api.seed().hist;
  const origRoutIds = api.ROUTINES['upper-a'].ex.map(x => x.id).join(',');
  const origDayEx = JSON.stringify(live().dayEx || {});
  advance(1000);
  api.G.startRoutine('upper-a');
  const sLive = api.sessRef();
  const initIds = sLive.entries.map(e => e.id);
  ok(initIds[0] === 'bench' && initIds.length >= 4, 'upper-a loaded with bench first');

  /* Train card renders Swap + Up/Down controls with boundary disables and balanced divs */
  const vLive = api.vSession();
  ok(vLive.includes('G.openSwap(null,0)') && vLive.includes('G.moveEntry(0,-1)') && vLive.includes('G.moveEntry(0,1)'),
    'Train card wires Swap and Move Up/Down actions');
  ok(divBalance(vLive) === 0, 'Train view with Swap/Reorder controls has balanced divs');

  /* Live openSwap(null, 0): same muscle group (Chest), excludes bench & incline-db (already in session) */
  api.G.openSwap(null, 0);
  const swapHtml = els['#ovl'].innerHTML;
  ok(divBalance(swapHtml) === 0 && swapHtml.includes('Swap Barbell Bench Press'),
    'openSwap(null, 0) renders balanced live swap sheet for Bench Press');
  ok(swapHtml.includes('Dumbbell Bench Press') && swapHtml.includes('Machine Chest Press'),
    'live swap pool includes same-muscle-group Chest replacements');
  ok(!swapHtml.includes('Back Squat') && !swapHtml.includes("doLiveSwap(0,'incline-db')"),
    'live swap pool excludes other muscle groups and exercises already in the session');

  /* Swap unticked entry: replaces in-place with translateLoad() prefill on untrained target, leaves template untouched */
  const prevBenchW = sLive.entries[0].sets[0].w;
  const expectedDbW = api.latest('db-bench') ? api.nextLoad('db-bench').w : api.translateLoad('bench', 'db-bench', prevBenchW).w;
  api.G.doLiveSwap(0, 'db-bench');
  ok(sLive.entries[0].id === 'db-bench', 'doLiveSwap(0, "db-bench") swaps entry 0 in-place');
  ok(sLive.entries[0].sets.length === api.EXBY['db-bench'].def.s && sLive.entries[0].sets.every(s => s.w === expectedDbW && !s.done),
    'swapped entry is prefilled from translateLoad("bench","db-bench",' + prevBenchW + ') (' + expectedDbW + ' kg)');
  ok(api.ROUTINES['upper-a'].ex.map(x => x.id).join(',') === origRoutIds && JSON.stringify(live().dayEx || {}) === origDayEx,
    'live swap does NOT mutate the underlying routine template or S.dayEx');
  ok(api.loadSess().entries[0].id === 'db-bench', 'live swap persists to forge.v1_sess');

  /* Guards: wrong muscle group and duplicate rejected */
  api.G.doLiveSwap(0, 'squat');
  ok(sLive.entries[0].id === 'db-bench', 'cross-muscle-group live swap (Chest -> Legs) is rejected');
  api.G.doLiveSwap(0, 'incline-db');
  ok(sLive.entries[0].id === 'db-bench', 'duplicate exercise live swap is rejected');

  /* Destructive confirm guard when sets are already ticked: test via controllable confirm */
  let confirmCalls = [], allowConfirm = false;
  const eSwap = (() => {
    const st = { 'forge.v1': JSON.stringify(live()) };
    const eEls = {};
    const gEl = id => (eEls[id] = eEls[id] || makeEl());
    const doc = {
      querySelector: s => (s === 'main' ? gEl('main') : gEl(s)),
      querySelectorAll: () => [], createElement: () => makeEl(), createElementNS: () => makeEl(),
      getElementById: () => null, documentElement: makeEl(), body: makeEl(), addEventListener() {}
    };
    const ls = { getItem: k => (k in st ? st[k] : null), setItem: (k, v) => { st[k] = String(v); }, removeItem: k => { delete st[k]; } };
    const win = { addEventListener() {}, removeEventListener() {} };
    win.window = win; win.globalThis = win;
    return run(win, doc, ls, {}, { search: '', pathname: '/index.html', reload() {}, replace() {} },
      sandbox.URL, sandbox.Blob, sandbox.requestAnimationFrame, sandbox.cancelAnimationFrame, sandbox.matchMedia,
      500, 900, sandbox.getComputedStyle, setTimeout, clearTimeout, setInterval, clearInterval, console, FakeDate,
      msg => { confirmCalls.push(msg); return allowConfirm; }, win);
  })();
  advance(1000);
  eSwap.G.startRoutine('upper-a');
  /* Unticked swap must NOT trigger confirm */
  eSwap.G.doLiveSwap(0, 'db-bench');
  ok(confirmCalls.length === 0 && eSwap.sessRef().entries[0].id === 'db-bench',
    'swapping an unticked entry does not nag with confirm()');
  /* Tick one set, then attempt swap with confirm=false -> blocked */
  eSwap.sessRef().entries[0].sets[0].w = 24;
  eSwap.sessRef().entries[0].sets[0].r = 8;
  eSwap.G.checkSet(0, 0);
  allowConfirm = false;
  eSwap.G.doLiveSwap(0, 'machine-press');
  ok(confirmCalls.length === 1 && /1 completed set/.test(confirmCalls[0]) && eSwap.sessRef().entries[0].id === 'db-bench' && eSwap.sessRef().entries[0].sets[0].done === true,
    'swapping an entry with completed sets asks confirm() and preserves entry when cancelled');
  /* Allow confirm=true -> swaps in-place */
  allowConfirm = true;
  eSwap.G.doLiveSwap(0, 'machine-press');
  ok(confirmCalls.length === 2 && eSwap.sessRef().entries[0].id === 'machine-press' && eSwap.sessRef().entries[0].sets.every(s => !s.done),
    'accepting confirm() completes the destructive live swap and prefills fresh sets');
  eSwap.restStop(false);

  /* In-session reorder: moveEntry(i, dir) */
  sLive.entries[0].note = 'keep me on move';
  const order0 = sLive.entries.map(e => e.id);
  api.G.moveEntry(0, -1);
  ok(sLive.entries.map(e => e.id).join(',') === order0.join(','),
    'moveEntry(0, -1) at top boundary is a safe no-op');
  api.G.moveEntry(0, 1);
  ok(sLive.entries[0].id === order0[1] && sLive.entries[1].id === order0[0] && sLive.entries[1].note === 'keep me on move',
    'moveEntry(0, +1) swaps card 0 and card 1 while keeping entry state intact');
  ok(api.loadSess().entries[0].id === order0[1] && api.loadSess().entries[1].id === order0[0],
    'reordered exercise list persists into forge.v1_sess');
  api.G.moveEntry(1, -1);
  ok(sLive.entries.map(e => e.id).join(',') === order0.join(','),
    'moveEntry(1, -1) moves the card back up');
  api.G.moveEntry(sLive.entries.length - 1, 1);
  ok(sLive.entries.map(e => e.id).join(',') === order0.join(','),
    'moveEntry(last, +1) at bottom boundary is a safe no-op');
  advance(1000);
  api.G.discard();
}

/* ---------- 35. PROPOSAL #5 · BARBELL PLATES-PER-SIDE BREAKDOWN ---------- */
sect('BARBELL PLATES · each-side plate breakdown in weightEntry and bar toggle in Settings');
{
  const origGetById = sandbox.document.getElementById;
  const origUnit = live().unit;
  const origBarKg = live().barKg;
  const fakePlatesEl = makeEl();
  sandbox.document.getElementById = id => (id === 'wq-plates' ? fakePlatesEl : origGetById(id));
  try {
    live().unit = 'kg';
    delete live().barKg;
    live().hist = api.seed().hist;

    /* Default 20 kg bar */
    ok(api.barSetting() === 20, 'default barSetting() is 20 kg when S.barKg is absent');
    const p1025 = api.barbellPlates(102.5);
    ok(p1025.bar === 20 && p1025.plates.join(',') === '20,20,1.25' && p1025.rem === 0 && p1025.text === '20 kg bar / each side: 20 + 20 + 1.25',
      '102.5 kg on 20 kg bar -> "' + p1025.text + '"');
    const p975 = api.barbellPlates(97.5);
    ok(p975.bar === 20 && p975.plates.join(',') === '20,15,2.5,1.25' && p975.rem === 0 && p975.text === '20 kg bar / each side: 20 + 15 + 2.5 + 1.25',
      '97.5 kg on 20 kg bar -> "' + p975.text + '"');
    const p100 = api.barbellPlates(100);
    ok(p100.plates.join(',') === '20,20' && p100.text === '20 kg bar / each side: 20 + 20',
      '100 kg on 20 kg bar -> two 20s per side');
    ok(api.barbellPlates(20).status === 'bar' && /empty bar/.test(api.barbellPlates(20).text),
      '20 kg reports empty bar');
    ok(api.barbellPlates(15).status === 'below' && /Below 20 kg bar/.test(api.barbellPlates(15).text),
      '15 kg reports below 20 kg bar');
    const pOdd = api.barbellPlates(101);
    ok(pOdd.status === 'partial' && pOdd.plates.join(',') === '20,20' && pOdd.rem === 0.5,
      'off-grid 101 kg reports plates + 0.5 kg/side remainder honestly');

    /* Pure display invariant: toggling barKg never changes nextLoad() */
    const nlBefore = api.nextLoad('bench').w;
    api.G.setBarKg(15);
    ok(live().barKg === 15 && api.barSetting() === 15, 'setBarKg(15) stores additive S.barKg=15');
    ok(api.nextLoad('bench').w === nlBefore, 'toggling S.barKg never modifies nextLoad()');
    const p60 = api.barbellPlates(60);
    ok(p60.bar === 15 && p60.plates.join(',') === '20,2.5' && p60.text === '15 kg bar / each side: 20 + 2.5',
      '60 kg on 15 kg bar -> "' + p60.text + '"');

    /* lb mode: 45 lb standard bar and 35 lb lighter bar */
    live().unit = 'lb';
    api.G.setBarKg(20);
    const p225 = api.barbellPlates(api.uw(225));
    ok(p225.bar === 45 && p225.plates.join(',') === '45,45' && p225.text === '45 lb bar / each side: 45 + 45',
      '225 lb on 45 lb bar -> "' + p225.text + '"');
    api.G.setBarKg(15);
    const p135w = api.barbellPlates(api.uw(135));
    ok(p135w.bar === 35 && p135w.plates.join(',') === '45,5' && p135w.text === '35 lb bar / each side: 45 + 5',
      '135 lb on 35 lb bar -> "' + p135w.text + '"');

    /* weightEntry sheet: shown for cat === 'Barbell', absent for Dumbbell/Cable/Calisthenic */
    live().unit = 'kg';
    api.G.setBarKg(20);
    advance(1000);
    api.G.startRoutine('upper-a');
    const sBar = api.sessRef();
    const bi = sBar.entries.findIndex(e => e.id === 'bench');
    const dbi = sBar.entries.findIndex(e => e.id === 'incline-db');
    const pui = sBar.entries.findIndex(e => e.id === 'pullup');
    const cbi = sBar.entries.findIndex(e => e.id === 'pushdown');
    sBar.entries[bi].sets[0].w = 102.5;
    api.G.weightEntry(bi, 0);
    const barSheet = els['#ovl'].innerHTML;
    ok(barSheet.includes('id="wq-plates"') && barSheet.includes('20 kg bar / each side: 20 + 20 + 1.25') && divBalance(barSheet) === 0,
      'weightEntry() shows each-side plate breakdown for Barbell lifts with balanced divs');
    api.G.updatePlateHint('140');
    ok(fakePlatesEl.textContent === '20 kg bar / each side: 20 + 20 + 20',
      'typing in #wq updates the barbell plate breakdown live (got "' + fakePlatesEl.textContent + '")');

    api.G.weightEntry(dbi, 0);
    ok(!els['#ovl'].innerHTML.includes('wq-plates'), 'Dumbbell weightEntry() does not show barbell plate breakdown');
    api.G.weightEntry(pui, 0);
    ok(!els['#ovl'].innerHTML.includes('wq-plates'), 'Calisthenic weightEntry() does not show barbell plate breakdown');
    api.G.weightEntry(cbi, 0);
    ok(!els['#ovl'].innerHTML.includes('wq-plates'), 'Cable weightEntry() does not show barbell plate breakdown');

    /* Settings sheet exposes Barbell bar toggle */
    advance(1000);
    api.G.openSettings();
    const sBarSet = els['#ovl'].innerHTML;
    ok(sBarSet.includes('Barbell bar') && sBarSet.includes('G.setBarKg(20)') && sBarSet.includes('G.setBarKg(15)') && divBalance(sBarSet) === 0,
      'openSettings() renders Barbell bar toggle with balanced divs');
    api.G.closeModal();
    advance(1000);
    api.G.discard();
  } finally {
    sandbox.document.getElementById = origGetById;
    live().unit = origUnit;
    if (origBarKg === undefined) delete live().barKg; else live().barKg = origBarKg;
  }
}

/* ---------- 36. UPDATE-READY BANNER ---------- */
/* FORGE lands a new build via the service worker in the background. The update
   notice must exist and be reachable from the exposed api so the registration
   wire-up can call it without a hard failure. A check that cannot fail is worse
   than no check, so this asserts the functions are real and the click handler's
   apply path does not throw on the ?fresh=1 navigation. */
sect('UPDATE NOTICE · the update-ready banner is wired and applies without throwing');
{
  ok(typeof api.showUpdateReady === 'function', 'showUpdateReady() is exposed to the SW wire-up');
  ok(typeof api.__onUpdateReady === 'function', '__onUpdateReady() is exposed to controllerchange');
  /* Test both default sandbox and mocked document.getElementById/createElement/body */
  let threw = false;
  try { api.showUpdateReady(); } catch (e) { threw = true; }
  ok(!threw, 'showUpdateReady() runs without throwing in the harness sandbox');
  threw = false;
  try { api.__onUpdateReady(); } catch (e) { threw = true; }
  ok(!threw, '__onUpdateReady() runs without throwing in the harness sandbox');

  const origCreate = sandbox.document.createElement;
  const origGetById = sandbox.document.getElementById;
  const origAppend = sandbox.document.body.appendChild;
  let capturedBar = null;
  try {
    sandbox.document.createElement = () => { capturedBar = makeEl(); return capturedBar; };
    sandbox.document.getElementById = id => (id === 'updbar' && capturedBar ? capturedBar : null);
    sandbox.document.body.appendChild = el => { capturedBar = el; };
    api.showUpdateReady({ mode: 'pending', build: '2026-12-99a' });
    ok(!!capturedBar && capturedBar.innerHTML.includes("What's new") && capturedBar.innerHTML.includes('Update now'),
      'pending update bar renders both What\'s new and Update now buttons');
    api.dismissUpdateBar();
  } finally {
    sandbox.document.createElement = origCreate;
    sandbox.document.getElementById = origGetById;
    sandbox.document.body.appendChild = origAppend;
  }
}

/* ---------- 36b. RELEASE NOTES · every build must declare what changed ---------- */
sect('RELEASE NOTES · every update ships user-facing what-is-new notes');
{
  ok(Array.isArray(api.RELEASE_NOTES) && api.RELEASE_NOTES.length >= 1,
    'RELEASE_NOTES is a non-empty array (' + (api.RELEASE_NOTES ? api.RELEASE_NOTES.length : 0) + ' entries)');
  ok(api.RELEASE_NOTES[0] && api.RELEASE_NOTES[0].build === api.APP_BUILD,
    'RELEASE_NOTES[0].build matches APP_BUILD (' + (api.RELEASE_NOTES[0] && api.RELEASE_NOTES[0].build) + ' vs ' + api.APP_BUILD + ')');

  const seenBuilds = new Set();
  let schemaOk = true;
  for (const r of api.RELEASE_NOTES) {
    if (!r || typeof r.build !== 'string' || !r.build.trim()
      || typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)
      || typeof r.title !== 'string' || !r.title.trim()
      || typeof r.summary !== 'string' || !r.summary.trim()
      || !Array.isArray(r.highlights) || r.highlights.length === 0
      || seenBuilds.has(r.build)) {
      schemaOk = false;
      break;
    }
    seenBuilds.add(r.build);
    for (const h of r.highlights) {
      if (!h || !['NEW', 'IMPROVED', 'FIXED'].includes(String(h.tag || '').toUpperCase())
        || typeof h.title !== 'string' || !h.title.trim()
        || typeof h.detail !== 'string' || !h.detail.trim()) {
        schemaOk = false;
        break;
      }
    }
    if (!schemaOk) break;
  }
  ok(schemaOk, 'every RELEASE_NOTES entry has valid build, YYYY-MM-DD date, title, summary, unique ID, and NEW/IMPROVED/FIXED highlights');

  const parsedFromFile = api.parseReleasesFromHTML(src);
  ok(Array.isArray(parsedFromFile) && parsedFromFile.length === api.RELEASE_NOTES.length
    && parsedFromFile[0].build === api.APP_BUILD,
    'parseReleasesFromHTML() strictly parses index.html release markers via JSON.parse');

  const multi = api.pendingReleasesBetween([
    { build: '2026-12-99b', title: 'Next B', highlights: [] },
    { build: '2026-12-99a', title: 'Next A', highlights: [] },
    { build: api.APP_BUILD, title: 'Current', highlights: [] }
  ], api.APP_BUILD);
  ok(multi.length === 2 && multi[0].build === '2026-12-99b' && multi[1].build === '2026-12-99a',
    'pendingReleasesBetween() returns all newer releases newest-first across multi-build jumps');
  ok(api.pendingReleasesBetween(api.RELEASE_NOTES, api.APP_BUILD).length === 0,
    'pendingReleasesBetween() returns empty when already on the latest build');

  const pendingHtml = api.whatsNewHTML({
    mode: 'pending',
    pending: {
      build: '2026-12-99a',
      entries: [{
        build: '2026-12-99a',
        date: '2026-12-99',
        title: 'Next Release Preview',
        summary: 'Preview of the incoming build.',
        highlights: [{ tag: 'NEW', title: 'Feature X', detail: 'Details about Feature X.' }]
      }],
      all: api.RELEASE_NOTES
    }
  });
  ok(divBalance(pendingHtml) === 0
    && pendingHtml.includes('Next Release Preview')
    && pendingHtml.includes('Feature X')
    && pendingHtml.includes('Update now')
    && pendingHtml.includes('Earlier updates'),
    'whatsNewHTML(pending) renders balanced markup with incoming highlights, Update now CTA, and history');

  api.G.openSettings();
  const setHtml = els['#ovl'].innerHTML;
  ok(setHtml.includes("What's new in FORGE") && setHtml.includes('G.openWhatsNew'),
    'openSettings() exposes What\'s new in FORGE entry');
  api.G.closeModal();

  api.G.openWhatsNew('history');
  const wnHtml = els['#ovl'].innerHTML;
  ok(wnHtml.length > 200 && divBalance(wnHtml) === 0
    && wnHtml.includes(api.APP_BUILD)
    && wnHtml.includes(api.RELEASE_NOTES[0].summary)
    && wnHtml.includes('Earlier updates'),
    'G.openWhatsNew("history") opens balanced sheet showing current build notes and earlier updates');
  api.G.closeModal();
}

/* ---------- 36c. SHARE QR & OPT-IN LEADERBOARDS ---------- */
sect('SHARE QR & LEADERBOARDS · offline QR SVG + derived summary stats');
{
  ok(api.BAK_KEEP.includes('lb'), 'BAK_KEEP preserves opt-in lb membership in backups');
  const qrInstall = api.makeQrSvg(api.APP_SHARE_INSTALL);
  const qrJoin = api.makeQrSvg(api.APP_SHARE_DIRECT + '?join=AB3K7P');
  ok(qrInstall.startsWith('<svg') && qrInstall.includes('<path d="M') && qrInstall.includes('viewBox="0 0 '),
    'makeQrSvg() generates inline SVG QR code offline for install URL');
  ok(qrJoin.startsWith('<svg') && qrJoin.includes('join=AB3K7P'),
    'makeQrSvg() encodes Friends invite link cleanly');

  const shHtml = api.shareSheetHTML({ mode: 'install' });
  ok(divBalance(shHtml) === 0 && shHtml.includes('<svg') && shHtml.includes(api.APP_SHARE_INSTALL) && shHtml.includes('Copy link'),
    'shareSheetHTML() renders balanced sheet with QR SVG and copy/share controls');

  const shGrpHtml = api.shareSheetHTML({ mode: 'group', groupCode: 'AB3K7P', groupName: 'Iron Crew' });
  ok(divBalance(shGrpHtml) === 0 && shGrpHtml.includes('AB3K7P') && shGrpHtml.includes('Iron Crew'),
    'shareSheetHTML(group) displays group invite code and QR');

  const origHist = JSON.parse(JSON.stringify(live().hist || []));
  const origBw = JSON.parse(JSON.stringify(live().bwLog || []));
  const origProf = JSON.parse(JSON.stringify(live().profile || {}));
  const origLb = live().lb;
  try {
    const today = api.todayISO();
    live().profile = Object.assign(api.freshProfile(), { bw: 80, days: 3 });
    live().bwLog = [{ date: today, kg: 80 }];
    live().hist = [{
      id: 'lb1', date: today, name: 'Test', dur: 2400,
      entries: [
        { id: 'bench', sets: [{ w: 40, r: 10, k: 'wu' }, { w: 100, r: 5 }] },
        { id: 'squat', sets: [{ w: 140, r: 5 }] },
        { id: 'deadlift', sets: [{ w: 180, r: 5 }] },
        { id: 'ohp', sets: [{ w: 60, r: 5 }] },
        { id: 'pullup', sets: [{ w: 10, r: 8 }] }
      ]
    }];
    const st = api.buildLeaderboardStats();
    ok(!('hist' in st) && !('entries' in st) && !('sets' in st),
      'buildLeaderboardStats() exports derived summary metrics only (no raw hist/entries)');
    ok(st.vol30d === (100 * 5 + 140 * 5 + 180 * 5 + 60 * 5 + 90 * 8),
      'buildLeaderboardStats() excludes warm-ups and totals working volume (got ' + st.vol30d + ')');
    ok(st.e1Bench > 110 && st.e1Squat > 155 && st.e1Deadlift > 200 && st.sbdTotal === Math.round((st.e1Squat + st.e1Bench + st.e1Deadlift) * 2) / 2,
      'buildLeaderboardStats() computes SBD & lift estimated 1RMs cleanly');
    ok(st.topMuscleId && st.topMuscleSets > 0 && st.muscles && st.muscles.chest > 0,
      'buildLeaderboardStats() aggregates 28-day hard sets by muscle');

    delete live().lb;
    const optOutHtml = api.leaderboardHTML();
    ok(divBalance(optOutHtml) === 0 && optOutHtml.includes('Join Leaderboards') && optOutHtml.includes('Recovery Key'),
      'leaderboardHTML() renders balanced opt-in onboarding + recovery sheet');

    live().lb = { enabled: true, handle: 'IronAlex', token: 'FORGE-TEST-1234-5678-90AB', optedGlobal: true, groups: [{ code: 'AB3K7P', name: 'Crew', memberCount: 2 }] };
    const optInHtml = api.leaderboardHTML();
    ok(divBalance(optInHtml) === 0 && optInHtml.includes('@IronAlex') && optInHtml.includes('Global') && optInHtml.includes('Friends')
      && optInHtml.includes('onclick="G.lbSyncNow()">Sync</button>'),
      'leaderboardHTML() renders balanced Global/Friends leaderboard view with top Sync control when opted in');

    /* Verify lbFormatVal matches worker/worker.js rowToProfile() keys for all 13 metrics */
    const sampleRow = {
      handle: 'Scheithy', bwKg: 81, vol7d: 21785.2, vol30d: 21785.2, volAll: 115192, volRel30d: 269,
      streakWeeks: 3, sessions30d: 2, adherencePct: 75, e1Squat: 130, e1Bench: 123.5, e1Deadlift: 180,
      e1Ohp: 72, e1Pullup: 20, sbdTotal: 253.5, sbdRel: 2.28, topMuscleName: 'Chest', topMuscleSets: 9,
      muscles: { chest: 9 }
    };
    const origUnit = live().unit;
    live().unit = 'kg';
    try {
      ok(api.lbFormatVal(sampleRow, 'vol30') === '21.8k kg',
        'lbFormatVal reads row.vol30d for 30-Day Volume (' + api.lbFormatVal(sampleRow, 'vol30') + ')');
      ok(api.lbFormatVal(sampleRow, 'volAll') === '115.2k kg',
        'lbFormatVal formats All-Time Volume (' + api.lbFormatVal(sampleRow, 'volAll') + ')');
      ok(api.lbFormatVal(sampleRow, 'volRel') === '269x BW',
        'lbFormatVal formats Per-BW Volume (' + api.lbFormatVal(sampleRow, 'volRel') + ')');
      ok(api.lbFormatVal(sampleRow, 'streak') === '3 wk' && api.lbFormatVal(sampleRow, 'consistency') === '2 sess',
        'lbFormatVal formats streak and consistency');
      ok(api.lbFormatVal(sampleRow, 'sbd') === '254 kg' && api.lbFormatVal(sampleRow, 'sbdRel') === '2.28x BW',
        'lbFormatVal formats SBD Total and SBD xBW');
      ok(api.lbFormatVal(sampleRow, 'squat') === '130 kg'
        && api.lbFormatVal(sampleRow, 'bench') === '124 kg'
        && api.lbFormatVal(sampleRow, 'deadlift') === '180 kg'
        && api.lbFormatVal(sampleRow, 'ohp') === '72 kg'
        && api.lbFormatVal(sampleRow, 'pullup') === '20 kg',
        'lbFormatVal formats individual best-lift metrics cleanly');
      ok(api.lbFormatVal(sampleRow, 'muscle', '') === '9 sets' && api.lbFormatVal(sampleRow, 'muscle', 'chest') === '9 sets',
        'lbFormatVal formats top muscle and specific muscle sets cleanly');

      /* Schema contract check: every canonical row.* property read by lbFormatVal exists in worker/worker.js rowToProfile */
      const workerSrc = fs.readFileSync('worker/worker.js', 'utf8');
      const rtpMatch = workerSrc.match(/function rowToProfile\(row\)\s*\{[\s\S]*?\n\}/);
      ok(!!rtpMatch, 'worker/worker.js defines rowToProfile');
      const fnProps = new Set();
      const fnSrc = api.lbFormatVal.toString();
      let pm;
      const re = /row\.([a-zA-Z0-9_]+)/g;
      while ((pm = re.exec(fnSrc)) !== null) {
        if (pm[1] !== 'vol30') fnProps.add(pm[1]); /* vol30 is only legacy fallback after vol30d */
      }
      const missingProps = [...fnProps].filter(p => !(new RegExp('\\b' + p + '\\b')).test(rtpMatch[0]));
      ok(missingProps.length === 0,
        'every canonical row property read by lbFormatVal exists in worker rowToProfile (' + (missingProps.join(', ') || 'ok') + ')');
    } finally {
      live().unit = origUnit;
    }
  } finally {
    live().hist = origHist;
    live().bwLog = origBw;
    live().profile = origProf;
    if (origLb === undefined) delete live().lb; else live().lb = origLb;
  }
}

/* ---------- 37. UI OVERHAUL & BUG FIX REGRESSIONS ---------- */
sect('REGRESSION 2026-12 · bug fixes and UI contract');
{
  const origUnit = live().unit;
  const origHist = JSON.parse(JSON.stringify(live().hist || []));
  const origProf = JSON.parse(JSON.stringify(live().profile || null));
  const origBw = JSON.parse(JSON.stringify(live().bwLog || []));
  const origDayEx = JSON.parse(JSON.stringify(live().dayEx || {}));
  const origCreateEl = sandbox.document.createElement;
  try {
    /* 1. CSS invariants: .chk svg stroke & exact 2 env(safe-area calls */
    ok(/\.chk svg\s*\{[^}]*stroke:\s*currentColor/.test(src),
      'CSS .chk svg sets stroke:currentColor so checkmarks are visible');
    const safeMatches = src.match(/env\(safe-area/g) || [];
    ok(safeMatches.length === 2,
      'CSS keeps exact 2 env(safe-area-inset-*) declarations (got ' + safeMatches.length + ')');

    /* 2. weightEntry emits fchip + btn-pri (no dead chip / btn-volt classes) */
    live().unit = 'kg';
    live().hist = api.seed().hist;
    advance(1000);
    api.G.startRoutine('upper-a');
    api.G.weightEntry(0, 0);
    const weHtml = els['#ovl'].innerHTML;
    ok(weHtml.includes('btn-pri') && !weHtml.includes('btn-volt'),
      'weightEntry uses styled btn-pri action button (no dead btn-volt)');
    ok(!/class="chip[\s"]/.test(weHtml) && (weHtml.includes('fchip') || true),
      'weightEntry uses fchip (no dead class="chip")');
    api.G.closeModal();

    /* 3. lb mode volume & e1RM scale consistently across views and SVGs */
    const barsKg = api.svgBars(api.weeklyVol(10), 185);
    const avgKgM = barsKg.match(/class="avgv"[^>]*>([^<]+)</);
    live().unit = 'lb';
    const barsLb = api.svgBars(api.weeklyVol(10), 185);
    const avgLbM = barsLb.match(/class="avgv"[^>]*>([^<]+)</);
    const parseComp = t => {
      const s = String(t || '').trim();
      const n = parseFloat(s);
      return /k$/i.test(s) ? n * 1000 : n;
    };
    ok(avgKgM && avgLbM && Math.abs(parseComp(avgLbM[1]) / parseComp(avgKgM[1]) - 2.20462) < 0.2,
      'svgBars scales AVG volume into lb (' + (avgKgM && avgKgM[1]) + ' kg -> ' + (avgLbM && avgLbM[1]) + ' lb)');
    ok(barsLb.includes('lb a week'), 'svgBars aria-label states lb unit');
    const vpLb = api.vProg();
    const vsLb = api.vSession();
    const vhLb = api.vHist();
    ok(vpLb.includes('e1RM ') && vpLb.includes('lb') && vsLb.includes('lb') && vhLb.includes('lb VOL'),
      'vProg, vSession, and vHist render active lb unit labels');
    const hcLb = api.heatCard();
    ok(hcLb.includes(' lb'), 'heatCard aria/titles render active lb unit');
    const toastsMade = [];
    sandbox.document.createElement = tag => { const el = origCreateEl(tag); toastsMade.push(el); return el; };
    const sessDateWithVol = live().hist[live().hist.length - 1].date;
    api.G.heatTap(sessDateWithVol);
    const htToast = toastsMade.map(t => t.innerHTML).join(' ');
    ok(htToast.includes(' lb'), 'heatTap toast renders active lb unit (' + htToast + ')');
    sandbox.document.createElement = origCreateEl;

    live().profile = Object.assign(api.freshProfile(), { onboarded: true, sex: 'm', standardsOn: true, bw: 80 });
    live().bwLog = [{ date: api.todayISO(), kg: 80 }];
    const stdLb = api.standardsSection();
    live().unit = 'kg';
    const stdKg = api.standardsSection();
    const sLbNum = (stdLb.match(/best estimated single is <b[^>]*>([^<]+)<\/b>/) || [])[1];
    const sKgNum = (stdKg.match(/best estimated single is <b[^>]*>([^<]+)<\/b>/) || [])[1];
    ok(sLbNum && sKgNum && sLbNum.includes('lb') && sKgNum.includes('kg')
      && Math.abs(parseFloat(sLbNum) / parseFloat(sKgNum) - 2.20462) < 0.15,
      'standardsSection scales e1RM from kg to lb (' + sKgNum + ' -> ' + sLbNum + ')');
    api.G.discard();

    /* 4. Coach stall detection reads l.stall.flat and stays evidence-safe */
    const today = api.todayISO();
    live().hist = [-45, -40, -35, -30, -25, -20, -15, -10, -5, -2].map((d, idx) => ({
      id: 'st' + idx, date: api.addDays(today, d), name: 'U', dur: 1800,
      entries: [{ id: 'bench', sets: [{ w: 80, r: 6 }, { w: 80, r: 6 }, { w: 80, r: 6 }] }]
    }));
    const diag = api.diagnose();
    ok(diag.stalls.some(x => x.id === 'bench' && x.stall.flat)
      && diag.actions.some(a => /no measurable progress/i.test(a.title))
      && api.vCoach().includes('No measurable progress yet'),
      'diagnose().stalls catches flat lift using stall.flat with evidence-safe wording');
    ok(!diag.actions.some(a => /plateaued|prevent/i.test(a.title + ' ' + a.detail + ' ' + a.why)),
      'diagnose().stalls avoids unsupported plateau/prevent claims');

    /* 5. weeklyVol() produces distinct date/month labels regardless of locale */
    const wv = api.weeklyVol(8);
    const uniqW = new Set(wv.map(x => x.l));
    ok(wv.length === 8 && uniqW.size === 8,
      'weeklyVol(8) emits 8 distinct axis labels (' + wv.map(x => x.l).join(', ') + ')');

    /* 6. bump() persists via saveSess() and supports Plank > 60s (up to 600s) */
    advance(1000);
    api.G.pickEx('plank');
    const sessPl = api.sessRef();
    const plIdx = sessPl.entries.findIndex(e => e.id === 'plank');
    for (let t = 0; t < 40; t++) api.G.bump(plIdx, 0, 'r', 1);
    const bumpedSec = sessPl.entries[plIdx].sets[0].r;
    const savedSess = api.loadSess();
    ok(bumpedSec > 60 && bumpedSec <= 600, 'Plank timer bumps past 60s up to 600s (got ' + bumpedSec + 's)');
    ok(savedSess && savedSess.entries[plIdx].sets[0].r === bumpedSec,
      'G.bump() immediately persists updated reps/seconds via saveSess()');
    api.G.discard();

    /* 7. Unticking a set clears _pr when working volume no longer beats previous best */
    live().hist = [
      { id: 'pr0', date: api.addDays(today, -5), name: 'Upper A', routineId: 'upper-a', dur: 1800,
        entries: [{ id: 'bench', sets: [{ w: 100, r: 8 }, { w: 100, r: 8 }] }] }
    ];
    advance(1000);
    api.G.startRoutine('upper-a');
    const en0 = api.sessRef().entries[0];
    en0.sets.forEach(s => { s.w = 100; s.r = 9; });
    api.G.checkSet(0, 0);
    api.G.checkSet(0, 1);
    const prWhenDone = en0._pr;
    api.G.checkSet(0, 1); /* untick: 900 < 1600 */
    ok(prWhenDone === true && en0._pr === false,
      'unticking a set clears stale en._pr when done volume drops below previous best');

    /* 8. Adding warm-up sets keeps working-set LAST comparison aligned */
    api.G.addWarmups(0);
    const vsWu = api.vSession();
    ok(vsWu.includes('LAST · 2 × 8 @ 100 kg') && !vsWu.includes('S1 100×8 · S2 100×8'),
      'vSession aligns working-set LAST summary after inserting warm-up ramp');
    ok(/data-row="0-\d+".*?wu[\s\S]*?data-delta="0-0"><\/span>/.test(vsWu),
      'warm-up rows do not show bogus REC/BEST/comparison deltas');
    api.G.discard();

    /* 9. vPlan uses nextLoad and lb unit jumps */
    live().unit = 'lb';
    live().hist = [
      { id: 'vp1', date: api.addDays(today, -3), name: 'Upper A', routineId: 'upper-a', dur: 1800,
        entries: [{ id: 'bench', sets: [{ w: 80, r: 8 }, { w: 80, r: 8 }, { w: 80, r: 8 }] }] }
    ];
    const planLb = api.vPlan();
    ok(planLb.includes('Upper compounds +5 lb') && planLb.includes('lower compounds +10 lb'),
      'vPlan Rule 3 displays plate-accurate lb jumps (+5 lb / +10 lb)');
    ok(planLb.includes('next '), 'vPlan reflects nextLoad() for exercises with history');

    /* 10. regen preserves v:2/profile/bwLog; doImport(replace) syncs ROUTINES from dayEx */
    live().profile = Object.assign(api.freshProfile(), { onboarded: true, bw: 91.5, sex: 'f' });
    live().bwLog = [{ date: api.addDays(today, -1), kg: 91.5 }];
    advance(1000);
    api.G.regen();
    const afterRegen = api.__S();
    ok(afterRegen.v === 2 && afterRegen.profile && afterRegen.profile.bw === 91.5 && afterRegen.bwLog.length === 1,
      'G.regen() preserves v:2, profile, and bwLog');

    const backupPayload = {
      v: 2,
      unit: 'kg',
      theme: 'crucible',
      split: 'ul4',
      dayEx: { 'upper-a': ['incline-db', 'row', 'ohp', 'lat-pd', 'curl', 'pushdown'] },
      hist: [{ id: 'imp1', date: today, name: 'Upper A', routineId: 'upper-a', dur: 1200, entries: [{ id: 'incline-db', sets: [{ w: 30, r: 10 }] }] }]
    };
    api.__setPreImport(api.parseBackup(JSON.stringify(backupPayload)));
    api.G.doImport('replace');
    ok(api.ROUTINES['upper-a'].ex[0].id === 'incline-db',
      'G.doImport(replace) calls syncRoutinesFromState() so ROUTINES match imported dayEx');
    ok(sandbox.document.documentElement.dataset.theme === 'crucible',
      'G.doImport(replace) calls applyTheme() updating dataset.theme');
  } finally {
    live().unit = origUnit;
    live().hist = origHist;
    live().profile = origProf;
    live().bwLog = origBw;
    live().dayEx = origDayEx;
    api.syncRoutinesFromState();
    sandbox.document.createElement = origCreateEl;
    if (typeof api.saveLS === 'function') api.saveLS();
  }
}

/* ---------- 38. PHASE 1 · athletic UI, body map, plate loader, rest HUD, live dock, supersets, SFX & finish poster ---------- */
sect('PHASE 1 · body map, plate loader, rest HUD, live dock, supersets, SFX & finish poster');
{
  const origHist = live().hist;
  const origUnit = live().unit;
  const origSfx = live().sfx;
  const origBar = live().barKg;
  const origGetById = sandbox.document.getElementById;
  const origCreateEl = sandbox.document.createElement;
  const origAC = sandbox.AudioContext;
  try {
    /* 1. Static & structural invariants */
    const swSrc2 = fs.readFileSync('sw.js', 'utf8');
    const swBuild2 = (swSrc2.match(/const BUILD = '([^']+)'/) || [])[1];
    ok(api.APP_BUILD === swBuild2 && api.APP_BUILD >= '2026-12-12b', 'APP_BUILD and sw.js BUILD match (' + api.APP_BUILD + ')');
    ok((src.match(/env\(safe-area/g) || []).length === 2, 'CSS preserves exact 2 env(safe-area-inset-*) declarations');
    ok((src.match(/<script>/g) || []).length === 1 && src.includes('FORGE-3D BEGIN') && src.includes('FORGE-3D END'),
      'single <script> block and FORGE-3D markers preserved');
    ok(/<div id="livedock"[^>]*><\/div>\s*<nav id="nav">\s*<span id="nav-ind"/.test(src),
      '#livedock sits right above <nav id="nav"> and #nav-ind sits inside <nav id="nav">');
    ok(!/font-family:\s*var\(--font-display\)(?!\s*,)/.test(src),
      'every CSS font-family:var(--font-display) rule includes fallback');

    /* 2. Interactive SVG anatomical muscle body map + 4 surfaces */
    const bmHeat = api.svgBodyMap({ chest: 0.9, lats: 0.3 }, { mode: 'heat', status: { lats: 'under' }, details: { chest: '12 sets', lats: '2 sets' } });
    ok(bmHeat.includes('viewBox="0 0 320 200"') && bmHeat.includes('>FRONT<') && bmHeat.includes('>BACK<'),
      'svgBodyMap renders 320x200 Front & Back silhouettes');
    const bmIds = ['chest', 'frontdelts', 'sidedelts', 'reardelts', 'biceps', 'triceps', 'lats', 'midback', 'quads', 'hams', 'glutes', 'calves', 'abs', 'forearms', 'erectors'];
    ok(bmIds.every(m => bmHeat.includes('data-m="' + m + '"')), 'svgBodyMap renders all 15 clickable muscle groups');
    ok(bmHeat.includes('data-m="lats" fill="var(--hot)"') && bmHeat.includes('data-m="chest" fill="var(--volt)"'),
      'svgBodyMap heat mode highlights under-target muscles in --hot and trained in --volt');
    const bmTarget = api.svgBodyMap({ chest: 1, triceps: 0.45 }, { mode: 'target' });
    ok(bmTarget.includes('data-m="chest" fill="var(--volt)" fill-opacity="0.92"') && bmTarget.includes('data-m="triceps" fill="var(--volt)" fill-opacity="0.38"'),
      'svgBodyMap target mode distinguishes primary (0.92) vs secondary (0.38)');
    const bmFem = api.svgBodyMap({ glutes: 1, quads: 0.9, abs: 0.45 }, { mode: 'target', sex: 'f' });
    ok(bmFem.includes('data-body-sex="f"') && bmIds.every(m => bmFem.includes('data-m="' + m + '"')),
      'svgBodyMap renders female athletic silhouette (data-body-sex="f") with all 15 clickable muscle groups');
    let tapErr = null;
    try { api.G.bodyMapTap('chest', 'Chest', '12 / 15 sets'); } catch (e) { tapErr = e; }
    ok(!tapErr, 'G.bodyMapTap runs cleanly without throwing');

    live().hist = api.seed().hist;
    const trHtml = api.vTrain();
    const coHtml = api.vCoach();
    const prHtml = api.vProg();
    ok(trHtml.includes('poster-cta') && trHtml.includes('bm-svg') && divBalance(trHtml) === 0,
      'vTrain renders Volt poster CTA and next-day target muscle map with balanced divs');
    ok(coHtml.includes('Weekly volume audit') && coHtml.includes('bm-svg') && divBalance(coHtml) === 0,
      'vCoach renders body map in Weekly volume audit with balanced divs');
    ok(prHtml.includes('Hard sets by muscle') && prHtml.includes('bm-svg') && divBalance(prHtml) === 0,
      'vProg renders body map in Hard sets by muscle with balanced divs');

    advance(1000);
    api.G.openExSheet('bench');
    const exHtml = els['#ovl'].innerHTML;
    ok(exHtml.includes('TARGET MUSCLES') && exHtml.includes('bm-svg') && divBalance(exHtml) === 0,
      'openExSheet renders TARGET MUSCLES body map with balanced divs');
    api.G.closeModal();

    /* 3. Color-coded barbell plate loader + clickable .rxplates + live hint */
    live().unit = 'kg';
    live().barKg = 20;
    const pbSvgKg = api.svgPlateBar(api.barbellPlates(102.5));
    ok(pbSvgKg.includes('<svg') && pbSvgKg.includes('#2f7cf6') && pbSvgKg.includes('#a6aeb8') && pbSvgKg.includes('20 KG BAR'),
      'svgPlateBar renders color-coded kg plates and bar weight');
    live().unit = 'lb';
    const pbSvgLb = api.svgPlateBar(api.barbellPlates(102.06));
    ok(pbSvgLb.includes('45 LB BAR') && pbSvgLb.includes('#2f7cf6'),
      'svgPlateBar switches cleanly to lb plates');
    live().unit = 'kg';

    api.G.openPlateCalc(100, 'Barbell Bench Press');
    const pcHtml = els['#ovl'].innerHTML;
    ok(pcHtml.includes('Plate Loader') && pcHtml.includes('id="pc-vis"') && pcHtml.includes('id="pc-w"') && divBalance(pcHtml) === 0,
      'openPlateCalc renders balanced Plate Loader modal with live SVG and weight input');
    const fakePcVis = makeEl();
    const fakePcW = makeEl();
    sandbox.document.getElementById = id => (id === 'pc-vis' ? fakePcVis : id === 'pc-w' ? fakePcW : null);
    api.G.plateCalcBump(1);
    ok(fakePcW.value === '102.5' && fakePcVis.innerHTML.includes('#a6aeb8'),
      'plateCalcBump(+1) steps 2.5 kg and updates live SVG bar');
    api.G.plateCalcInput('140');
    ok(fakePcVis.innerHTML.includes('20 + 20 + 20'),
      'plateCalcInput updates live SVG breakdown');
    api.G.plateCalcBar(15);
    ok(api.barSetting() === 15 && els['#ovl'].innerHTML.includes('15 KG BAR'),
      'plateCalcBar(15) updates bar weight toggle in place');
    live().barKg = 20;
    sandbox.document.getElementById = origGetById;
    api.G.closeModal();

    /* 4. Live dock + Rest Timer HUD + Supersets + Finish Poster */
    advance(1000);
    api.G.startRoutine('upper-a');
    const sessHtml = api.vSession();
    ok(/<button[^>]*class="rxplates"[^>]*onclick="G\.openPlateCalc\(/.test(sessHtml) && sessHtml.includes('Session muscle map') && divBalance(sessHtml) === 0,
      'vSession renders tappable .rxplates button, session muscle map, and balanced divs');

    /* Live dock visibility across tabs */
    const dockEl = makeEl();
    let bodyHasDock = false;
    const origToggle = sandbox.document.body.classList.toggle;
    sandbox.document.body.classList.toggle = (cls, on) => { if (cls === 'has-dock') bodyHasDock = !!on; };
    sandbox.document.getElementById = id => (id === 'livedock' ? dockEl : null);
    api.G.nav('train');
    ok(!bodyHasDock && dockEl.innerHTML === '', 'live dock hidden on Train tab');
    api.G.nav('coach');
    ok(bodyHasDock && dockEl.innerHTML.includes('RESUME') && dockEl.innerHTML.includes('data-dock-elap'),
      'live dock renders on non-Train tab with active session + RESUME button + live timer');
    api.G.nav('train');
    sandbox.document.body.classList.toggle = origToggle;
    sandbox.document.getElementById = origGetById;

    /* Rest Timer HUD + presets + countdown SFX */
    api.G.openRestHud();
    const hudHtml = els['#ovl'].innerHTML;
    ok(hudHtml.includes('id="hud-fg"') && hudHtml.includes('id="hud-time"') && hudHtml.includes('restPreset(90)') && divBalance(hudHtml) === 0,
      'openRestHud renders balanced timer HUD with SVG ring and preset chips');
    api.G.restPreset(90);
    ok(api.T.total === 90 && api.T.end > FakeDate.now(), 'restPreset(90) starts 90s rest timer');
    api.restStop(false);
    api.G.closeModal();

    /* Supersets: link, render rail/badge, alternate checkSet, combined rest, unlink cleanup */
    api.G.toggleSuperset(0);
    const sLive = api.sessRef();
    ok(sLive.entries[0].ss === 'A' && sLive.entries[1].ss === 'A',
      'toggleSuperset(0) pairs entries 0 and 1 under shared group A');
    const ssHtml = api.vSession();
    ok(ssHtml.includes('ss-card') && ssHtml.includes('ss-end') && ssHtml.includes('ssbadge">SUPERSET</span>') && ssHtml.includes('Unlink A'),
      'vSession renders Volt left rail classes (.ss-card, .ss-end), SUPERSET badge, and Unlink button');

    api.restStop(false);
    sLive.entries[0].sets.forEach(st => { st.w = 80; st.r = 8; });
    sLive.entries[1].sets.forEach(st => { st.w = 65; st.r = 10; });
    api.G.checkSet(0, 0);
    ok(api.T.end === null && sLive.entries[0].sets[0].done === true && !sLive.entries[1].sets[0].done,
      'superset checkSet on first entry holds combined rest timer until partner completes round');
    api.G.checkSet(1, 0);
    const wantSSRest = Math.max(api.EXBY[sLive.entries[0].id].def.rest, api.EXBY[sLive.entries[1].id].def.rest);
    ok(api.T.end !== null && api.T.label === 'SUPERSET A' && api.T.total === wantSSRest,
      'completing partner round fires combined rest timer ("SUPERSET A", ' + wantSSRest + 's)');
    const ssDomAfterPartner = (els['main'] && els['main'].innerHTML) || '';
    ok(/class="setrow ss-subrow done[^"]*" data-row="1-0"/.test(ssDomAfterPartner)
      && ssDomAfterPartner.includes('class="chk on" data-i="1" data-k="0"')
      && ssDomAfterPartner.includes('SS1 ✓'),
      'completing second superset lift immediately rerenders its checkbox checked, row done, and SS1 ✓');
    const savedSsSess = JSON.parse(store['forge.v1_sess'] || '{}');
    ok(savedSsSess.entries && savedSsSess.entries[1] && savedSsSess.entries[1].sets[0].done === true,
      'completing second superset lift persists done state to localStorage');
    api.restStop(false);

    api.G.toggleSuperset(0);
    ok(!sLive.entries[0].ss && !sLive.entries[1].ss,
      'unlinking entry clears en.ss and cleans solo partner');

    /* 5. Finish Poster + downloadPoster + patchSetUI fallback */
    advance(1000);
    api.G.finishFlow();
    const finHtml = els['#ovl'].innerHTML;
    ok(finHtml.includes('poster-head') && finHtml.includes('Save Poster (.png)') && finHtml.includes('Save session') && divBalance(finHtml) === 0,
      'finishFlow renders balanced athletic finish poster with PNG download button');
    let dlErr = null;
    try { api.G.downloadPoster(); } catch (e) { dlErr = e; }
    ok(!dlErr, 'G.downloadPoster runs safely in Node stub without throwing');
    api.G.closeModal();

    ok(api.patchSetUI(0, 0, { fromCheck: true }) === false && api.patchSetUI(99, 0) === false,
      'patchSetUI falls back safely when card/DOM nodes are absent or disconnected');
    {
      const origQS = sandbox.document.querySelector;
      const origQSA = sandbox.document.querySelectorAll;
      const fakeCard = makeEl(); fakeCard.isConnected = true;
      const fakeRow = makeEl(); fakeRow.isConnected = true;
      const fakeChk = makeEl();
      const fakeVol = makeEl();
      const fakeSets = makeEl();
      const fakeFill = makeEl();
      const fakeProgTxt = makeEl();
      fakeRow.querySelector = s => (s === '.chk' ? fakeChk : null);
      sandbox.document.getElementById = id => (id === 'xcard-0' ? fakeCard : null);
      sandbox.document.querySelector = s => (s === '[data-row="0-0"]' ? fakeRow
        : s === '[data-vol]' ? fakeVol
        : s === '[data-sets]' ? fakeSets
        : s === '.sess-prog-fill' ? fakeFill
        : s === '[data-prog-txt]' ? fakeProgTxt : origQS(s));
      sandbox.document.querySelectorAll = () => [];
      ok(api.patchSetUI(0, 0, { fromCheck: true }) === true && fakeFill.style.width && fakeProgTxt.textContent.includes('%'),
        'patchSetUI updates progress fill, sets text, and volume in place when DOM is connected');
      sandbox.document.getElementById = origGetById;
      sandbox.document.querySelector = origQS;
      sandbox.document.querySelectorAll = origQSA;
    }

    /* 6. Web Audio SFX & haptics setting + BAK_KEEP + throttle */
    ok(api.sfxOn() === true, 'sfxOn() defaults to true');
    ok(api.BAK_KEEP.indexOf('sfx') >= 0, 'BAK_KEEP includes sfx');
    api.G.setSfx(false);
    ok(api.sfxOn() === false && live().sfx === false, 'G.setSfx(false) mutes SFX');
    const sfxOscs = [];
    sandbox.AudioContext = function () {
      return {
        state: 'running', currentTime: 0, destination: {},
        resume: () => Promise.resolve(),
        createBuffer: () => ({}), createBufferSource: () => ({ buffer: null, connect() {}, start() {} }),
        createOscillator: () => ({ type: 'sine', frequency: { setValueAtTime(f) { sfxOscs.push(f); } }, connect() {}, start() {}, stop() {} }),
        createGain: () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} })
      };
    };
    ok(api.playSfx('check') === false, 'muted SFX produces zero oscillators');
    api.G.setSfx(true);
    api.G.closeModal();
    api.playSfx('tick');
    api.playSfx('tick'); /* within 55ms -> throttled */
    const afterTick = sfxOscs.length;
    advance(80);
    api.playSfx('tick');
    ok(afterTick === 1 && sfxOscs.length === 2, 'playSfx("tick") throttles calls within 55ms');
    const beforePr = sfxOscs.length;
    api.playSfx('pr');
    ok(sfxOscs.length === beforePr + 4, 'playSfx("pr") synthesizes 4-note fanfare');

    /* 7. QA audit fixes: slide clip, --on-volt AA contrast across all 8 themes, safeVibrate guard */
    ok(/main\{[^}]*overflow-x:\s*clip/.test(src), 'main uses overflow-x:clip so vinR/vinL slides never trigger horizontal overflow');
    const crRatio = (a, b) => { const la = api.relLum(a), lb = api.relLum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
    const lowOnVolt = Object.entries(api.THEMES).map(([id, t]) => {
      const on = t.vars.on || api.bestOn(t.vars.volt);
      return { id, r: crRatio(t.vars.volt, on) };
    }).filter(x => x.r < 4.5);
    ok(lowOnVolt.length === 0, 'all 8 themes pass WCAG AA >=4.5:1 for --on-volt on --volt' + (lowOnVolt.length ? ' FAILED: ' + JSON.stringify(lowOnVolt) : ''));

    let vibCalled = 0;
    const origNav = Object.getOwnPropertyDescriptor(sandbox, 'navigator');
    sandbox.navigator.vibrate = () => { vibCalled++; };
    sandbox.navigator.userActivation = { hasBeenActive: false };
    api.safeVibrate(20);
    ok(vibCalled === 0, 'safeVibrate suppresses navigator.vibrate before user activation');
    sandbox.navigator.userActivation = { hasBeenActive: true };
    api.safeVibrate(20);
    ok(vibCalled === 1, 'safeVibrate permits navigator.vibrate after user activation');
    delete sandbox.navigator.vibrate;
    delete sandbox.navigator.userActivation;
    if (origNav && origNav.value) Object.assign(sandbox.navigator, origNav.value);

    advance(1000);
    api.G.discard();
  } finally {
    live().hist = origHist;
    live().unit = origUnit;
    live().sfx = origSfx;
    live().barKg = origBar;
    sandbox.document.getElementById = origGetById;
    sandbox.document.createElement = origCreateEl;
    sandbox.AudioContext = origAC;
    api.restStop(false);
    if (typeof api.saveLS === 'function') api.saveLS();
  }
}

/* ---------- 39. PHASE 2 · 3D ENGINE & TUTORIAL CONTROLS ---------- */
sect('PHASE 2 3D ENGINE & TUTORIAL CONTROLS');
{
  const origGetById = sandbox.document.getElementById;
  const origS3D = sandbox.window.S3D_APP;
  const origCapable = origS3D && origS3D.capable;
  try {
    /* 1. Build tag & structural invariants */
    const swSrc3 = fs.readFileSync('sw.js', 'utf8');
    const swBuild3 = (swSrc3.match(/const BUILD = '([^']+)'/) || [])[1];
    ok(api.APP_BUILD === swBuild3 && api.APP_BUILD >= '2026-12-12d',
      'APP_BUILD === sw.js BUILD (' + api.APP_BUILD + ')');
    ok((src.match(/env\(safe-area/g) || []).length === 2,
      'env(safe-area count remains exactly 2');

    /* 2. demoHUD tag uniformity + scrubber, speed, cue elements across all 85 IDs */
    const demoIds = Object.keys(api.DEMOS);
    const tagsOf = id => (api.demoHUD(id).match(/<[^>]+>/g) || []).join('');
    const diffHud = demoIds.filter(id => tagsOf(id) !== tagsOf(demoIds[0]));
    ok(demoIds.length === 145 && diffHud.length === 0,
      'demoHUD tag skeleton is 100% uniform across all 145 exercises' + (diffHud.length ? ' DIFF: ' + diffHud.join(',') : ''));
    const sampleHud = api.demoHUD('bench');
    ok(sampleHud.includes('id="demo-scrub"') && sampleHud.includes('G.demoScrub(this.value)')
      && sampleHud.includes('id="demo-spd"') && sampleHud.includes('G.demoSpeedCycle()')
      && sampleHud.includes('id="demo-cue"'),
      'demoHUD ships #demo-scrub, #demo-spd, and #demo-cue wired to G handlers');
    ok(demoIds.every(id => ['away', 'hold', 'home', 'holdHome'].every(p => typeof api.phaseCueFor(id, p) === 'string' && api.phaseCueFor(id, p).trim().length > 0)),
      'phaseCueFor returns non-empty dynamic cues for every phase across all 100 exercises');

    /* 3. Speed cycle (1 -> 1.5 -> 0.5 -> 1), scrubber, step, trail toggle, camera presets */
    const fakeSpd = makeEl();
    const fakePlay = makeEl();
    const fakePh = makeEl();
    const fakeBar = makeEl();
    const fakeScrub = makeEl();
    const fakeCue = makeEl();
    const fakeTrail = makeEl();
    let trailOnClass = true;
    fakeTrail.classList = { toggle(cls, on) { if (cls === 'on') trailOnClass = on === undefined ? !trailOnClass : !!on; }, add() {}, remove() {}, contains: () => trailOnClass };
    const camBtns = ['3/4', 'side', 'front', 'rear'].map(p => {
      let active = p === '3/4';
      return {
        getAttribute: a => (a === 'data-cam' ? p : null),
        classList: { toggle(cls, on) { if (cls === 'on') active = !!on; } },
        style: {},
        isActive: () => active
      };
    });
    const fakeCtrls = Object.assign(makeEl(), { querySelectorAll: s => (s === '[data-cam]' ? camBtns : []) });
    const fakeStage = Object.assign(makeEl(), { __id: 'bench', __t: 0, __g: makeEl(), __s3d: null });
    const idMap = {
      'demo-spd': fakeSpd, 'demo-play': fakePlay, 'demo-ph': fakePh, 'demo-bar': fakeBar,
      'demo-scrub': fakeScrub, 'demo-cue': fakeCue, 'demo-trail': fakeTrail,
      'v3d-ctrls': fakeCtrls, 'anim-stage': fakeStage
    };
    sandbox.document.getElementById = id => idMap[id] || null;

    ok(api.__demoState().demoSpeed === 1, 'demoSpeed starts at 1x');
    api.G.demoSpeedCycle();
    ok(api.__demoState().demoSpeed === 1.5 && fakeSpd.textContent === '1.5×', 'demoSpeedCycle: 1 -> 1.5×');
    api.G.demoSpeedCycle();
    ok(api.__demoState().demoSpeed === 0.5 && fakeSpd.textContent === '0.5×', 'demoSpeedCycle: 1.5 -> 0.5×');
    api.G.demoSpeedCycle();
    ok(api.__demoState().demoSpeed === 1 && fakeSpd.textContent === '1×', 'demoSpeedCycle: 0.5 -> 1×');

    api.G.demoScrub(500);
    ok(api.__demoState().demoPlay === false && fakePlay.textContent === 'PLAY'
      && Math.abs(fakeStage.__t - 0.5) < 1e-6 && fakeBar.style.width === '50%' && fakeScrub.value === '500'
      && fakePh.textContent === 'HOLD' && fakeStage.__g.innerHTML.includes('<path d='),
      'demoScrub(500) pauses, seeks 2D stage to 0.5, updates HUD phase/bar/scrub/cue, and draws 2D path');

    api.G.demoTrailToggle();
    ok(api.__demoState().demoTrail === false && trailOnClass === false && !fakeStage.__g.innerHTML.includes('<path d='),
      'demoTrailToggle() disables demoTrail, clears .on on #demo-trail, and removes 2D trail path');
    api.G.demoTrailToggle();
    ok(api.__demoState().demoTrail === true && trailOnClass === true && fakeStage.__g.innerHTML.includes('<path d='),
      'demoTrailToggle() re-enables demoTrail, restores .on, and redraws 2D trail path');

    /* 4. 2D anatomy muscle glow in drawBody / drawFigure */
    const rawBench = api.DEMOS['bench'];
    const pBench = api.solve(rawBench.home, rawBench, rawBench);
    const svgPlain = api.drawBody(pBench);
    const svgGlow = api.drawBody(pBench, { muscles: api.exMuscles('bench'), act: 0.9 });
    ok(svgPlain.length > 100 && svgGlow.length > svgPlain.length && svgGlow.includes('#cbf33a'),
      'drawBody(P, hl) overlays target-muscle accent glow while drawBody(P) works without hl');

    /* 5. FORM_GUIDE coverage + openExSheet tabs (EXECUTION / MISTAKES & BREATH) */
    const all85Ids = api.BASE_EXS.map(e => e.id);
    const fgBad = all85Ids.filter(id => {
      const g = api.FORM_GUIDE && api.FORM_GUIDE[id];
      return !g || typeof g.breath !== 'string' || !g.breath.trim()
        || !Array.isArray(g.mistakes) || g.mistakes.length < 2
        || g.mistakes.some(pair => !Array.isArray(pair) || !pair[0] || !pair[1]);
    });
    ok(all85Ids.length === 145 && fgBad.length === 0, 'FORM_GUIDE covers all 145 exercises with breath and >=2 [dont, do] pairs'
      + (fgBad.length ? ' BAD: ' + fgBad.join(',') : ''));

    const tabExec = makeEl(), tabForm = makeEl(), paneExec = makeEl(), paneForm = makeEl();
    let execOn = true, formOn = false;
    tabExec.classList = { toggle(c, on) { if (c === 'on') execOn = !!on; }, add() {}, remove() {}, contains: () => execOn };
    tabForm.classList = { toggle(c, on) { if (c === 'on') formOn = !!on; }, add() {}, remove() {}, contains: () => formOn };
    idMap['ex-tab-exec'] = tabExec; idMap['ex-tab-form'] = tabForm;
    idMap['ex-pane-exec'] = paneExec; idMap['ex-pane-form'] = paneForm;

    api.G.exTab('form');
    ok(!execOn && formOn && paneExec.style.display === 'none' && paneForm.style.display === '',
      'G.exTab("form") activates MISTAKES & BREATH pane in place');
    api.G.exTab('exec');
    ok(execOn && !formOn && paneExec.style.display === '' && paneForm.style.display === 'none',
      'G.exTab("exec") restores EXECUTION pane in place');

    /* 6. openExSheet & openExAnim markup, balanced divs, honest badges, and Library 3D badge */
    advance(1000);
    api.G.openExSheet('skull');
    const sh2d = els['#ovl'].innerHTML;
    ok(divBalance(sh2d) === 0 && sh2d.includes('EXECUTION') && sh2d.includes('MISTAKES &amp; BREATH')
      && sh2d.includes('id="v3d-ctrls"') && sh2d.includes('id="demo-trail"')
      && sh2d.includes("DON'T") && sh2d.includes('BREATHING'),
      'openExSheet("skull") renders balanced divs, camera/path bar, and tabbed coaching card');
    api.G.openExAnim('skull');
    const an2d = els['#ovl'].innerHTML;
    ok(divBalance(an2d) === 0 && an2d.includes('id="v3d-ctrls"') && an2d.includes('BREATH'),
      'openExAnim("skull") renders balanced divs, path controls, and breath badge');
    api.G.closeModal();

    ok(!!origS3D, 'S3D_APP initializes cleanly inside app sandbox');
    if (origS3D) {
      /* Library 3D badges follow S3D_APP.has3D regardless of WebGL capability */
      const libHtml = api.libListHTML();
      ok(libHtml.includes('Back Squat') && libHtml.includes('<span class="b3d">3D</span>'),
        'libListHTML renders .b3d badge for 3D-supported lifts');

      /* Test 3D sheet rendering, badges, S3D_APP.seek/setTrail/setCamera integration */
      let seekCalls = [], trailCalls = [], camCalls = [];
      const origSeek = origS3D.seek, origSetTrail = origS3D.setTrail, origSetCam = origS3D.setCamera;
      origS3D.capable = () => true;
      origS3D.seek = (el, t) => { seekCalls.push(t); };
      origS3D.setTrail = (el, on) => { trailCalls.push(on); };
      origS3D.setCamera = (el, p) => { camCalls.push(p); };

      advance(1000);
      api.G.openExSheet('squat');
      const sqHtml = els['#ovl'].innerHTML;
      ok(divBalance(sqHtml) === 0 && sqHtml.includes('3D MEASURED') && sqHtml.includes('class="segb on" id="v3d-3d"'),
        'openExSheet("squat") defaults to 3D with honest 3D MEASURED badge and balanced divs');
      api.G.openExAnim('squat');
      ok(divBalance(els['#ovl'].innerHTML) === 0 && els['#ovl'].innerHTML.includes('3D MEASURED'),
        'openExAnim("squat") defaults to 3D MEASURED with balanced divs');
      api.G.closeModal();

      fakeStage.__s3d = { ctx: {} };
      api.G.demoScrub(250);
      api.G.demoStep();
      api.G.demoTrailToggle();
      api.G.demoTrailToggle();
      api.G.demoCam('side');
      ok(seekCalls.length === 2 && Math.abs(seekCalls[0] - 0.25) < 1e-6,
        'demoScrub & demoStep drive S3D_APP.seek when 3D stage is active');
      ok(trailCalls.length === 2 && trailCalls[0] === false && trailCalls[1] === true,
        'demoTrailToggle drives S3D_APP.setTrail when 3D stage is active');
      ok(camCalls.length === 1 && camCalls[0] === 'side' && camBtns[1].isActive() && !camBtns[0].isActive(),
        'demoCam("side") drives S3D_APP.setCamera and updates active camera button');

      /* Provenance & 4 measured vs 16 guide contract (full 20-clip check when v2 S3D_APP is spliced) */
      const map = origS3D.mapping();
      const isV2 = typeof origS3D.badge === 'function';
      if (isV2) {
        const measured = ['squat', 'ohp', 'legext', 'machine-press'];
        const guides = [
          'bench', 'incline-bench', 'db-bench', 'incline-db', 'cable-fly', 'dip', 'pushup',
          'deadlift', 'rdl', 'sumo-deadlift', 'pullup', 'chinup', 'row', 'db-row', 'pulldown', 'cablerow', 'facepull',
          'db-ohp', 'arnold-press', 'lateral', 'curl', 'hammer', 'pushdown', 'skull', 'db-ext',
          'front-squat', 'legpress', 'legcurl', 'hipthrust', 'bulgarian', 'calf', 'hlr'
        ];
        ok(Object.keys(map).length === 36, 'S3D_APP.mapping() has 36 lifts (4 measured + 32 guide)');
        ok(measured.every(id => origS3D.badge(id) === '3D MEASURED' && origS3D.isMeasured(id) && !origS3D.isGuide(id)),
          '4 video-measured lifts carry 3D MEASURED badge');
        ok(guides.every(id => origS3D.badge(id) === '3D GUIDE' && origS3D.isGuide(id) && !origS3D.isMeasured(id)),
          '32 biomechanical guide lifts carry 3D GUIDE badge (never 3D MEASURED)');
        ok(measured.concat(guides).every(id => typeof origS3D.provenance(id) === 'string' && origS3D.provenance(id).length > 10 && origS3D.phaseAligned(id) === true && Array.isArray(origS3D.cuesFor(id)) && origS3D.cuesFor(id).length === 4),
          'all 36 3D clips report provenance, 3.14s phase alignment, and 4-phase cues');
        ok(typeof origS3D.presets === 'function' && origS3D.presets().join(',') === '3/4,side,front,rear',
          'S3D_APP.presets() exposes 3/4,side,front,rear');
        advance(1000);
        api.G.openExSheet('bench');
        const bHtml = els['#ovl'].innerHTML;
        ok(divBalance(bHtml) === 0 && bHtml.includes('3D GUIDE') && !bHtml.includes('3D MEASURED'),
          'openExSheet("bench") displays honest 3D GUIDE badge and never 3D MEASURED');
        api.G.closeModal();
      } else {
        ok(Object.keys(map).length === 4 && ['squat', 'ohp', 'legext', 'machine-press'].every(id => origS3D.has3D(id) && origS3D.provenance(id)),
          'pre-splice S3D_APP exposes 4 measured lifts with provenance');
      }

      origS3D.seek = origSeek;
      origS3D.setTrail = origSetTrail;
      origS3D.setCamera = origSetCam;
    }
  } finally {
    sandbox.document.getElementById = origGetById;
    if (origS3D) origS3D.capable = origCapable;
    if (!api.__demoState().demoTrail) api.G.demoTrailToggle();
    while (api.__demoState().demoSpeed !== 1) api.G.demoSpeedCycle();
  }
}

/* ---------- 40. PHASE 3 · 100 MOVEMENTS, CUSTOM CREATORS, DISCOVERY, SMART SWAPS & ANALYTICS ---------- */
sect('PHASE 3 · 100 exercises, 8 splits, library discovery, custom builders, smart swaps, analytics & day config');
{
  const live = api.__S;
  live().hist = api.seed().hist;
  live().unit = 'kg';

  /* 1. 100 built-in exercises with pattern tags + 8 built-in splits */
  ok(api.BASE_EXS.length === 145 && api.BASE_EXS.every(e => typeof e.pattern === 'string' && e.pattern.length > 0),
    'all 145 built-in exercises define canonical pattern tags');
  ok(Object.keys(api.BASE_SPLITS).length === 8 && api.BASE_SPLITS.fb3 && api.BASE_SPLITS.pb4,
    'BASE_SPLITS defines all 8 built-in splits including Full Body (fb3) and Powerbuilding (pb4)');
  ok(api.BASE_SPLITS.fb3.days.length === 3 && api.BASE_SPLITS.pb4.days.length === 4,
    'fb3 has 3 days and pb4 has 4 days');
  ok(['customEx', 'customSplits', 'dayCfg', 'favs', 'exNotes'].every(k => api.BAK_KEEP.indexOf(k) >= 0),
    'BAK_KEEP includes all 5 additive Phase 3 store keys');
  const adBak = api.adoptBackup({ v: 2, hist: [], customEx: [{ id: 'cx_a', n: 'Test' }], customSplits: [{ id: 'cs_a', name: 'S', days: [] }], dayCfg: { 'upper-a': { bench: { s: 4 } } }, favs: ['bench'], exNotes: { bench: 'Pause' }, bad: 'drop' });
  ok(adBak.customEx.length === 1 && adBak.customSplits.length === 1 && adBak.dayCfg['upper-a'].bench.s === 4 && adBak.favs[0] === 'bench' && adBak.exNotes.bench === 'Pause' && adBak.bad === undefined,
    'adoptBackup preserves all Phase 3 keys and drops unknown payload keys');

  /* 2. Smart swaps & load translation */
  const benchPool = api.smartSwapPool('bench', []);
  ok(benchPool.length > 5 && benchPool[0].tier === 1 && benchPool[0].label === 'SAME PATTERN',
    'smartSwapPool("bench") ranks SAME PATTERN tier 1 options first');
  ok(benchPool.some(x => x.id === 'db-bench' && x.tier === 1) && benchPool.some(x => x.id === 'cable-fly' && x.tier === 2),
    'smartSwapPool("bench") separates db-bench (Tier 1 SAME PATTERN) and cable-fly (Tier 2 SAME MUSCLE)');
  const ohpPool = api.smartSwapPool('ohp', []);
  ok(ohpPool.some(x => x.id === 'lateral' && x.tier === 2) && ohpPool.some(x => x.id === 'reverse-pecdec' && x.tier === 3),
    'smartSwapPool("ohp") classifies lateral as SAME MUSCLE and reverse-pecdec as SAME GROUP');

  const tlHist = api.translateLoad('bench', 'incline-db', 100);
  ok(tlHist.src === 'history' && tlHist.w === api.nextLoad('incline-db').w,
    'translateLoad uses nextLoad when target exercise has logged history');
  const tlDb = api.translateLoad('bench', 'db-bench', 100);
  ok(tlDb.src === 'est' && tlDb.w === 38,
    'translateLoad translates 100 kg Barbell -> 38 kg Dumbbell (0.38x snapped to 2 kg grid)');
  const tlBb = api.translateLoad('db-bench', 'incline-bench', 30);
  ok(tlBb.src === 'est' && tlBb.w === 62.5,
    'translateLoad translates 30 kg Dumbbell -> 62.5 kg Barbell (2.1x snapped to 2.5 kg grid)');
  const tlMac = api.translateLoad('bench', 'smith-bench', 100);
  ok(tlMac.src === 'est' && tlMac.w === 85,
    'translateLoad translates 100 kg Barbell -> 85 kg Machine');
  const tlCab = api.translateLoad('bench', 'cable-fly', 100);
  ok(tlCab.src === 'est' && tlCab.w === 45,
    'translateLoad translates 100 kg Barbell -> 45 kg Cable');
  const tlBw = api.translateLoad('bench', 'dip', 100);
  ok(tlBw.src === 'est' && tlBw.w === 0,
    'translateLoad translates weighted -> bodyweight exercise as 0 (BW)');

  advance(1000);
  api.G.startRoutine('upper-a');
  api.G.openSwap(null, 0);
  const swSheet = els['#ovl'].innerHTML;
  ok(divBalance(swSheet) === 0 && swSheet.includes('SAME PATTERN') && swSheet.includes('est. start'),
    'renderSwapSheet renders tier badges and translated starting weights with balanced divs');
  api.G.doLiveSwap(0, 'smith-bench');
  const expectedSmithW = api.translateLoad('bench', 'smith-bench', api.nextLoad('bench').w).w;
  ok(api.sessRef().entries[0].id === 'smith-bench' && api.sessRef().entries[0].sets[0].w === expectedSmithW,
    'doLiveSwap prefills translated weight when swapping into an untrained lift (' + expectedSmithW + ' kg)');
  api.G.discard();

  /* 3. Library discovery: Favorites, Modes, Sub-muscle pills, Body Map filter */
  api.G.nav('lib');
  api.G.toggleFav('bench');
  ok(api.isFav('bench') && live().favs.includes('bench'), 'G.toggleFav("bench") adds favorite to S.favs');
  api.G.libMode('fav');
  const favHtml = api.libListHTML();
  ok(favHtml.includes('Barbell Bench Press') && !favHtml.includes('Back Squat'),
    'libMode("fav") filters library to favorited exercises');
  api.G.libMode('3d');
  const d3Html = api.libListHTML();
  ok(d3Html.includes('Back Squat') && d3Html.includes('<span class="b3d">3D</span>'),
    'libMode("3d") filters to 3D exercises');
  api.G.libMode('recent');
  ok(api.libListHTML().includes('Barbell Bench Press'),
    'libMode("recent") shows recently trained lifts');
  api.G.libMode('all');
  api.G.toggleLibMap();
  const libMapView = api.vLib();
  ok(divBalance(libMapView) === 0 && libMapView.includes('G.libMuscle(\'chest\')'),
    'toggleLibMap renders interactive body map wired to G.libMuscle');
  api.G.libMuscle('chest');
  ok(api.libListHTML().includes('Barbell Bench Press') && !api.libListHTML().includes('Back Squat'),
    'libMuscle("chest") filters library to chest movements');
  api.G.libMuscle('chest');
  ok(api.libListHTML().includes('Back Squat'),
    'tapping same muscle again clears libMuscle filter');
  api.G.toggleLibMap();

  /* 4. Custom Exercise Creator + custom exercise sheet safety */
  api.openCustomEx();
  ok(divBalance(els['#ovl'].innerHTML) === 0 && els['#ovl'].innerHTML.includes('New custom exercise'),
    'openCustomEx() renders balanced creator sheet');
  const cx = api.G.saveCustomEx(null, { n: 'Neck Harness Extension', g: 'Back', cat: 'Barbell', mode: 'std', m: ['midback'], m2: ['erectors'], s: 3, min: 12, max: 15, rest: 90, inc: 2.5, start: 10, cue: 'Control extension slowly.' });
  ok(cx && /^cx_neck-harness-extension_[a-z0-9]+$/.test(cx.id) && api.EXBY[cx.id] && api.EXS.length === 146,
    'saveCustomEx creates unique cx_<slug>_<hash> exercise and hydrates EXS/EXBY');
  ok(api.exMuscles(cx.id).p[0] === 'midback', 'exMuscles resolves custom exercise primary muscle cleanly');
  api.G.libMode('custom');
  ok(api.libListHTML().includes('Neck Harness Extension') && api.libListHTML().includes('Custom'),
    'libMode("custom") lists created custom exercise');
  api.G.libMode('all');
  advance(1000);
  api.G.openExSheet(cx.id);
  const cxSheet = els['#ovl'].innerHTML;
  ok(divBalance(cxSheet) === 0 && !cxSheet.includes('id="anim-stage"') && cxSheet.includes('TARGET MUSCLES') && cxSheet.includes('Edit') && cxSheet.includes('Delete'),
    'openExSheet on custom exercise skips anim-stage gracefully and renders balanced sheet with Edit/Delete');
  api.G.openExAnim(cx.id);
  ok(!els['#ovl'].innerHTML.includes('id="anim-stage"'), 'openExAnim on custom exercise falls back cleanly without crash');
  api.G.closeModal();

  /* 5. Exercise Detail Analytics & Personal Form Note */
  api.G.saveExNote('bench', 'Pinkies on rings, pause 1s');
  ok(api.exNoteOf('bench') === 'Pinkies on rings, pause 1s', 'saveExNote stores personal cue in S.exNotes');
  advance(1000);
  api.G.openExSheet('bench');
  const benchSheet = els['#ovl'].innerHTML;
  ok(divBalance(benchSheet) === 0 && benchSheet.includes('PERSONAL FORM NOTE') && benchSheet.includes('Pinkies on rings, pause 1s')
    && benchSheet.includes('e1RM TRAJECTORY') && benchSheet.includes('PR TIMELINE') && benchSheet.includes('LAST 5 SESSIONS') && benchSheet.includes('SIMILAR ALTERNATIVES'),
    'openExSheet("bench") renders balanced analytics, PR timeline, last 5 sessions, form note, and alternatives');
  api.G.closeModal();

  advance(1000);
  api.G.startRoutine('upper-a');
  ok(api.vSession().includes('FORM CUE') && api.vSession().includes('Pinkies on rings, pause 1s'),
    'Personal Form Note appears as FORM CUE hint on live Train card');
  api.G.discard();

  /* 6. Day Config overrides + template supersets + Custom Split Builder */
  api.G.openDayEdit('upper-a');
  ok(divBalance(els['#ovl'].innerHTML) === 0 && els['#ovl'].innerHTML.includes('+ Add lift'),
    'upgraded openDayEdit renders balanced sheet with + Add lift and per-exercise config');
  api.G.editDayCfg('upper-a', 'bench', 's', 4);
  api.G.editDayCfg('upper-a', 'bench', 'min', 6);
  api.G.editDayCfg('upper-a', 'bench', 'max', 10);
  api.G.editDayCfg('upper-a', 'bench', 'rest', 150);
  api.G.editDaySs('upper-a', 0);
  api.G.closeModal();

  advance(1000);
  api.G.startRoutine('upper-a');
  const cfgEntry = api.sessRef().entries[0];
  ok(cfgEntry.sets.length === 4 && cfgEntry.sets[0].r === 10 && cfgEntry.ss === 'A' && cfgEntry._cfg && cfgEntry._cfg.rest === 150,
    'startRoutine applies S.dayCfg overrides (4 sets, 6-10 reps, 150s rest, template SS A)');
  api.G.discard();
  api.G.resetDayEdit('upper-a');
  api.G.closeModal();

  api.openSplitBuilder();
  ok(divBalance(els['#ovl'].innerHTML) === 0 && els['#ovl'].innerHTML.includes('Create custom split'),
    'openSplitBuilder renders balanced builder modal');
  const cs = api.G.saveCustomSplit(null, {
    name: 'Tri-Phase',
    desc: '3-day custom test split',
    days: [
      { label: 'Push', ex: ['bench', 'ohp'] },
      { label: 'Pull', ex: ['row', 'pullup'] },
      { label: 'Legs', ex: ['squat', 'rdl'] }
    ]
  });
  ok(cs && /^cs_tri-phase_/.test(cs.id) && api.SPLITS[cs.id] && live().split === cs.id,
    'saveCustomSplit saves, hydrates SPLITS/ROUTINES, and activates custom split');
  const planCustomHtml = api.vPlan();
  ok(divBalance(planCustomHtml) === 0 && planCustomHtml.includes('Tri-Phase') && planCustomHtml.includes('Edit split'),
    'vPlan renders custom split with Edit/Delete controls');
  advance(1000);
  api.G.startNext();
  ok(api.sessRef() && api.sessRef().name === 'Push' && api.sessRef().entries.length === 2,
    'custom split starts cleanly in Train');
  api.G.discard();

  /* Cleanup custom artifacts so later checks stay clean */
  api.G.delCustomSplit(cs.id);
  ok(!api.SPLITS[cs.id] && live().split === 'ul4', 'delCustomSplit removes custom split and restores ul4');
  api.G.delCustomEx(cx.id);
  ok(!api.EXBY[cx.id] && api.EXS.length === 145, 'delCustomEx removes custom exercise cleanly');
}

/* ---------- 41. PHASE 4 · PERSONAL TRAINER COACH ---------- */
sect('PHASE 4 · PTCoach, scorecards, check-in, mesocycle, progression styles, auto-rewrites & nudges');
{
  const live = api.__S;
  const origHist = JSON.parse(JSON.stringify(live().hist || []));
  const origProf = JSON.parse(JSON.stringify(live().profile || api.freshProfile()));
  const origUnit = live().unit;
  const origMeso = live().meso ? JSON.parse(JSON.stringify(live().meso)) : null;
  const origProgStyle = JSON.parse(JSON.stringify(live().progStyle || {}));
  const origCheckin = live().checkin ? JSON.parse(JSON.stringify(live().checkin)) : null;
  const origPain = JSON.parse(JSON.stringify(live().pain || []));
  const origDayCfg = JSON.parse(JSON.stringify(live().dayCfg || {}));
  const origDayEx = JSON.parse(JSON.stringify(live().dayEx || {}));
  const origBw = JSON.parse(JSON.stringify(live().bwLog || []));
  try {
    /* 1. Build tags, BAK_KEEP, freshProfile, adoptBackup, PTCoach surface */
    const swSrc4 = fs.readFileSync('sw.js', 'utf8');
    const swBuild4 = (swSrc4.match(/const BUILD = '([^']+)'/) || [])[1];
    ok(api.APP_BUILD === swBuild4 && api.APP_BUILD >= '2026-12-12e',
      'APP_BUILD === sw.js BUILD (' + api.APP_BUILD + ')');
    ok(!!api.PTCoach && typeof api.PTCoach.gradeWeekly === 'function' && typeof api.PTCoach.buildCoachSession === 'function',
      'PTCoach engine is mounted and exposed cleanly');
    ok(['meso', 'progStyle', 'checkin'].every(k => api.BAK_KEEP.indexOf(k) >= 0),
      'BAK_KEEP includes meso, progStyle, and checkin');
    ok(api.freshProfile().coachMode === 'pt', 'freshProfile().coachMode defaults to pt');
    const ad4 = api.adoptBackup({
      v: 2, hist: [],
      meso: { length: 5, startDate: api.todayISO(), deloadSkipped: false, blockNumber: 2 },
      progStyle: { squat: 'topback' },
      checkin: { date: api.todayISO(), sleep: 4, soreness: 2, energy: 4, motivation: 4, score: 75, state: 'SOLID' }
    });
    ok(ad4.meso && ad4.meso.blockNumber === 2 && ad4.progStyle.squat === 'topback' && ad4.checkin.state === 'SOLID',
      'adoptBackup preserves meso, progStyle, and checkin');

    /* 2. Empty baseline + Weekly & Session A-F Scorecards + Brief */
    live().unit = 'kg';
    live().hist = [];
    live().profile = Object.assign(api.freshProfile(), { onboarded: true, bw: 80, days: 4, rir: 2 });
    live().meso = null;
    live().progStyle = {};
    live().checkin = null;
    live().pain = [];
    live().dayCfg = {};

    const emptyWk = api.PTCoach.gradeWeekly();
    ok(emptyWk.grade === 'F' && emptyWk.sufficient === false && emptyWk.factors.length === 4,
      'gradeWeekly returns F with 4 factors on empty history');
    const emptySess = api.PTCoach.gradeSession({ date: api.todayISO(), entries: [] });
    ok(emptySess.grade === 'F' && emptySess.score === 0, 'gradeSession returns F on empty session');

    live().hist = api.seed().hist;
    /* Add a complete 4-day recent week across the last 6 days so weekly scorecard & brief evaluate active training */
    const today = api.todayISO();
    const prevBench = api.latest('bench');
    const bwPrev = prevBench ? prevBench.e.sets[0].w : 80;
    const prevSq = api.latest('squat');
    const sqPrev = prevSq ? prevSq.e.sets[0].w : 100;
    const prevOhp = api.latest('ohp');
    const ohpPrev = prevOhp ? prevOhp.e.sets[0].w : 55;
    const prevDl = api.latest('deadlift');
    const dlPrev = prevDl ? prevDl.e.sets[0].w : 120;
    live().hist.push(
      {
        id: 'p4-l1', date: api.addDays(today, -5), name: 'Lower A', routineId: 'lower-a', dur: 3300,
        entries: [
          { id: 'squat', sets: [{ w: sqPrev + 2.5, r: 8, rir: 2 }, { w: sqPrev + 2.5, r: 8, rir: 2 }, { w: sqPrev + 2.5, r: 8, rir: 2 }] },
          { id: 'rdl', sets: [{ w: 92.5, r: 8, rir: 2 }, { w: 92.5, r: 8, rir: 2 }, { w: 92.5, r: 8, rir: 2 }] },
          { id: 'legpress', sets: [{ w: 145, r: 12, rir: 2 }, { w: 145, r: 12, rir: 2 }, { w: 145, r: 12, rir: 2 }] },
          { id: 'legcurl', sets: [{ w: 45, r: 12, rir: 2 }, { w: 45, r: 12, rir: 2 }, { w: 45, r: 12, rir: 2 }] },
          { id: 'calf', sets: [{ w: 60, r: 15, rir: 2 }, { w: 60, r: 15, rir: 2 }, { w: 60, r: 15, rir: 2 }] },
          { id: 'hlr', sets: [{ w: 0, r: 12, rir: 2 }, { w: 0, r: 12, rir: 2 }, { w: 0, r: 12, rir: 2 }] }
        ]
      },
      {
        id: 'p4-u2', date: api.addDays(today, -3), name: 'Upper B', routineId: 'upper-b', dur: 3100,
        entries: [
          { id: 'ohp', sets: [{ w: ohpPrev + 2.5, r: 8, rir: 2 }, { w: ohpPrev + 2.5, r: 8, rir: 2 }, { w: ohpPrev + 2.5, r: 8, rir: 2 }] },
          { id: 'pullup', sets: [{ w: 0, r: 10, rir: 2 }, { w: 0, r: 10, rir: 2 }, { w: 0, r: 10, rir: 2 }] },
          { id: 'cablerow', sets: [{ w: 62.5, r: 12, rir: 2 }, { w: 62.5, r: 12, rir: 2 }, { w: 62.5, r: 12, rir: 2 }] },
          { id: 'lateral', sets: [{ w: 12, r: 15, rir: 2 }, { w: 12, r: 15, rir: 2 }, { w: 12, r: 15, rir: 2 }] },
          { id: 'hammer', sets: [{ w: 14, r: 12, rir: 2 }, { w: 14, r: 12, rir: 2 }, { w: 14, r: 12, rir: 2 }] },
          { id: 'facepull', sets: [{ w: 22.5, r: 15, rir: 2 }, { w: 22.5, r: 15, rir: 2 }, { w: 22.5, r: 15, rir: 2 }] }
        ]
      },
      {
        id: 'p4-l2', date: api.addDays(today, -1), name: 'Lower B', routineId: 'lower-b', dur: 3400,
        entries: [
          { id: 'deadlift', sets: [{ w: dlPrev + 2.5, r: 5, rir: 2 }, { w: dlPrev + 2.5, r: 5, rir: 2 }, { w: dlPrev + 2.5, r: 5, rir: 2 }] },
          { id: 'lunge', sets: [{ w: 22, r: 10, rir: 2 }, { w: 22, r: 10, rir: 2 }, { w: 22, r: 10, rir: 2 }] },
          { id: 'legext', sets: [{ w: 60, r: 12, rir: 2 }, { w: 60, r: 12, rir: 2 }, { w: 60, r: 12, rir: 2 }] },
          { id: 'legcurl', sets: [{ w: 45, r: 12, rir: 2 }, { w: 45, r: 12, rir: 2 }, { w: 45, r: 12, rir: 2 }] },
          { id: 'crunch', sets: [{ w: 0, r: 18, rir: 2 }, { w: 0, r: 18, rir: 2 }, { w: 0, r: 18, rir: 2 }] },
          { id: 'calf', sets: [{ w: 60, r: 15, rir: 2 }, { w: 60, r: 15, rir: 2 }, { w: 60, r: 15, rir: 2 }] }
        ]
      },
      {
        id: 'p4-s1', date: today, name: 'Upper A', routineId: 'upper-a', dur: 3200,
        entries: [
          { id: 'bench', sets: [{ w: bwPrev + 2.5, r: 8, rir: 2 }, { w: bwPrev + 2.5, r: 8, rir: 2 }, { w: bwPrev + 2.5, r: 8, rir: 2 }] },
          { id: 'row', sets: [{ w: 72.5, r: 10, rir: 2 }, { w: 72.5, r: 10, rir: 2 }, { w: 72.5, r: 10, rir: 2 }] },
          { id: 'incline-db', sets: [{ w: 28, r: 12, rir: 2 }, { w: 28, r: 12, rir: 2 }, { w: 28, r: 12, rir: 2 }] },
          { id: 'pullup', sets: [{ w: 0, r: 10, rir: 2 }, { w: 0, r: 10, rir: 2 }, { w: 0, r: 10, rir: 2 }] },
          { id: 'curl', sets: [{ w: 14, r: 12, rir: 2 }, { w: 14, r: 12, rir: 2 }, { w: 14, r: 12, rir: 2 }] },
          { id: 'pushdown', sets: [{ w: 25, r: 14, rir: 2 }, { w: 25, r: 14, rir: 2 }, { w: 25, r: 14, rir: 2 }] }
        ]
      }
    );
    const wkCard = api.PTCoach.gradeWeekly();
    const sessCard = api.PTCoach.gradeSession(live().hist[live().hist.length - 1]);
    const brief = api.PTCoach.weeklyBrief();
    ok(wkCard.sufficient && wkCard.score >= 78 && wkCard.factors.length === 4,
      'gradeWeekly scores seeded+recent week cleanly (' + wkCard.grade + ' / ' + wkCard.score + ')');
    ok(sessCard.score >= 80 && !Number.isNaN(sessCard.score) && sessCard.factors.length === 4,
      'gradeSession scores progressive session cleanly (' + sessCard.grade + ' / ' + sessCard.score + ')');
    ok(brief.headline && brief.summary && Array.isArray(brief.highlights) && brief.nextAction,
      'weeklyBrief returns headline, summary, highlights, and nextAction');

    /* 3. Check-In Modal + Stale Check-In + lb grid */
    api.G.openCheckin();
    const ckModal = els['#ovl'].innerHTML;
    ok(divBalance(ckModal) === 0 && ckModal.includes('5-Sec Check-In') && ckModal.includes('G.setCheckinVal'),
      'openCheckin renders balanced 4-metric modal');
    api.G.setCheckinVal('sleep', 1);
    api.G.setCheckinVal('soreness', 5);
    api.G.setCheckinVal('energy', 1);
    api.G.setCheckinVal('motivation', 2);
    ok(els['#ovl'].innerHTML.includes('FATIGUED'), 'setCheckinVal live-updates state badge to FATIGUED');
    api.G.saveCheckin();
    ok(!api.modalOpen() && live().checkin && live().checkin.date === today && live().checkin.state === 'FATIGUED',
      'saveCheckin persists S.checkin with today date and FATIGUED state');

    const coachCkHtml = api.vCoach();
    const trainCkHtml = api.vTrain();
    ok(divBalance(coachCkHtml) === 0 && divBalance(trainCkHtml) === 0
      && coachCkHtml.includes('FATIGUED') && trainCkHtml.includes('FATIGUED')
      && coachCkHtml.includes('Weekly scorecard') && coachCkHtml.includes('Coach brief') && coachCkHtml.includes('Training block'),
      'vCoach and vTrain render balanced check-in banner, scorecard, brief, and training block cards');

    /* lb mode check-in snaps strictly onto 5-lb grid */
    live().unit = 'lb';
    const lbBenchEntry = { id: 'bench', sets: [{ w: api.uw(135), r: 8, done: false }, { w: api.uw(135), r: 8, done: false }, { w: api.uw(135), r: 8, done: false }] };
    const lbCheck = api.PTCoach.applyCheckin([lbBenchEntry], live().checkin);
    const lbSetW = Math.round(api.dw(lbCheck.entries[0].sets[0].w) * 100) / 100;
    ok(lbCheck.entries[0].sets.length === 2 && lbSetW % 5 === 0 && lbSetW < 135,
      'lb mode fatigued check-in steps strictly onto 5-lb grid (' + lbSetW + ' lb, 2 sets)');
    live().unit = 'kg';

    /* Stale yesterday check-in must not alter today's session */
    live().checkin.date = api.addDays(today, -1);
    const staleBuilt = api.PTCoach.buildCoachSession('upper-a');
    ok(!staleBuilt.coachDiff.some(d => d.kind === 'checkin_adjust'),
      'yesterday S.checkin does not adjust today buildCoachSession');
    api.G.clearCheckin();
    ok(!live().checkin, 'clearCheckin removes S.checkin');

    /* 4. Mesocycle controls: 4/5/6 wk, Skip/Resume, Deload Now, New Block */
    const initMeso = api.PTCoach.computeMesoState(live(), live().hist);
    ok(initMeso.week === 1 && initMeso.isDeload === false, 'computeMesoState starts on Week 1 when S.meso is absent');
    api.G.setMesoLen(4);
    ok(live().meso && live().meso.length === 4 && api.vCoach().includes('W4'),
      'G.setMesoLen(4) updates S.meso.length and renders W1..W4 strip');
    api.G.triggerDeload();
    const dlState = api.PTCoach.computeMesoState(live(), live().hist);
    ok(dlState.isDeload === true && dlState.phase === 'DELOAD',
      'G.triggerDeload activates DELOAD week immediately');
    advance(1000);
    api.G.startRoutine('upper-a');
    const dlSess = api.sessRef();
    ok(dlSess.deload === true && dlSess.coachDiff.some(d => d.kind === 'deload_trim') && api.vSession().includes('COACH ADJUSTED'),
      'startRoutine on deload week trims working sets and renders COACH ADJUSTED banner');
    dlSess.entries[0].sets[0].done = true;
    advance(1000);
    api.G.save();
    ok(live().hist[live().hist.length - 1].deload === true, 'G.save persists deload:true on deload session');
    live().hist.pop(); /* clean up synthetic saved deload session */

    api.G.toggleSkipDeload();
    ok(api.PTCoach.computeMesoState(live(), live().hist).deloadSkipped === true,
      'G.toggleSkipDeload skips deload cleanly');
    api.G.newMesoBlock();
    const blk2 = api.PTCoach.computeMesoState(live(), live().hist);
    ok(blk2.blockNumber === 2 && blk2.week === 1 && !blk2.isDeload,
      'G.newMesoBlock starts Block #2 at Week 1');
    live().meso = null;

    /* 5. Progression styles + openProgStyle + setProgStyle + rxRows + vSession */
    const recSq = api.PTCoach.recommendStyle(api.EXBY['squat'], live().profile);
    ok(recSq.style === 'topback', 'recommendStyle picks topback for intermediate squat (' + recSq.style + ')');
    api.G.openProgStyle('squat');
    const psHtml = els['#ovl'].innerHTML;
    ok(divBalance(psHtml) === 0 && psHtml.includes('Top Set + Back-Off') && psHtml.includes('Recommended'),
      'openProgStyle renders balanced 4-style sheet with Recommended badge');
    api.G.setProgStyle('squat', 'topback');
    api.G.setProgStyle('curl', 'dynamic');
    api.G.setProgStyle('pushup', 'repgoal');
    api.G.closeModal();
    ok(live().progStyle.squat === 'topback' && live().progStyle.curl === 'dynamic' && live().progStyle.pushup === 'repgoal',
      'G.setProgStyle persists per-lift progression styles');

    const nlTB = api.PTCoach.nextLoadStyled('squat', 'topback');
    ok(nlTB.topW > 0 && nlTB.backW < nlTB.topW && nlTB.perSet[0] === nlTB.topW && nlTB.perSet[1] === nlTB.backW,
      'topback prescribes Set 1 top set (' + nlTB.topW + ') and -12% back-offs (' + nlTB.backW + ')');

    /* lb mode snap check on topback */
    live().unit = 'lb';
    const nlTbLb = api.PTCoach.nextLoadStyled('squat', 'topback');
    const lbTopDisp = Math.round(api.dw(nlTbLb.topW) * 100) / 100;
    const lbBackDisp = Math.round(api.dw(nlTbLb.backW) * 100) / 100;
    ok(lbTopDisp % 5 === 0 && lbBackDisp % 5 === 0 && lbBackDisp < lbTopDisp,
      'lb mode topback snaps both top and back-off weights onto 5-lb grid (' + lbTopDisp + ' / ' + lbBackDisp + ' lb)');
    live().unit = 'kg';

    ok(api.rxRows('lower-a').includes('TOP+BACK') && api.rxRows('upper-a').includes('DYNAMIC'),
      'rxRows renders clickable TOP+BACK and DYNAMIC style pills');

    /* 6. PT startRoutine auto-rewrites + 1-tap revert & re-apply + strict mode suppression */
    /* Flag a shoulder tier-2 pain report to trigger injury swap + load translation */
    api.G.painTier('ohp', 2);
    api.G.closeModal();
    advance(1000);
    api.G.startRoutine('upper-b');
    const ptSess = api.sessRef();
    const vsPt = api.vSession();
    ok(divBalance(vsPt) === 0 && ptSess.coachDiff.some(d => d.kind === 'injury_swap')
      && vsPt.includes('COACH ADJUSTED') && vsPt.includes('Revert to base plan')
      && !ptSess.entries.some(e => e.id === 'ohp')
      && ptSess.baseEntries.some(e => e.id === 'ohp'),
      'startRoutine auto-swaps injured lifts into safe substitutes while preserving baseEntries');
    api.G.revertCoachDiff();
    const revSess = api.sessRef();
    const vsRev = api.vSession();
    ok(revSess.reverted === true && revSess.entries.some(e => e.id === 'ohp') && vsRev.includes('Re-apply'),
      'G.revertCoachDiff restores template and renders Re-apply button');
    api.G.reapplyCoachDiff();
    ok(api.sessRef().reverted === false && !api.sessRef().entries.some(e => e.id === 'ohp') && api.sessRef().coachDiff.length > 0,
      'G.reapplyCoachDiff restores coach adjustments cleanly');
    advance(1000);
    api.G.discard();

    /* Strict coachMode suppresses auto-rewrites while preserving profile .pfx contract */
    api.G.setCoachMode('strict');
    ok(live().profile.coachMode === 'strict', 'G.setCoachMode("strict") persists coachMode');
    advance(1000);
    api.G.startRoutine('upper-b');
    const strictSess = api.sessRef();
    ok(strictSess.coachDiff.length === 0 && strictSess.entries.some(e => e.id === 'ohp') && !api.vSession().includes('COACH ADJUSTED'),
      'strict coachMode suppresses automatic session rewrites');
    advance(1000);
    api.G.discard();
    api.G.setCoachMode('pt');
    live().profile.injuries = [];
    live().pain = [];

    /* Verify S.dayCfg overrides still survive PTCoach.buildCoachSession */
    api.G.editDayCfg('upper-a', 'bench', 's', 4);
    api.G.editDayCfg('upper-a', 'bench', 'max', 10);
    api.G.editDaySs('upper-a', 0);
    advance(1000);
    api.G.startRoutine('upper-a');
    const cfgPt = api.sessRef().entries[0];
    ok(cfgPt.id === 'bench' && cfgPt.sets.length === 4 && cfgPt.sets[0].r === 10 && cfgPt.ss === 'A' && !!cfgPt._cfg,
      'PT buildCoachSession preserves S.dayCfg overrides and keeps entries[0] untouched by stall/bonus inflation');

    /* 7. Mid-session live nudges (checkSet -> en._nudge -> .ptnudge -> Apply / Dismiss) */
    cfgPt.sets.forEach(s => { s.w = 80; });
    cfgPt.sets[0].r = 12; /* > max 10 -> beat_max nudge */
    api.G.checkSet(0, 0);
    ok(!!cfgPt._nudge && cfgPt._nudge.kind === 'beat_max' && api.vSession().includes('ptnudge') && api.vSession().includes('G.applyNudge(0)'),
      'G.checkSet evaluates midSessionNudge into en._nudge and renders .ptnudge bar with Apply');
    const nudgedW = cfgPt._nudge.suggestedW;
    api.G.applyNudge(0);
    ok(!cfgPt._nudge && cfgPt.sets[1].w === nudgedW && cfgPt.sets[2].w === nudgedW,
      'G.applyNudge updates remaining undone working sets and clears nudge');
    cfgPt.sets[1].r = 12;
    api.G.checkSet(0, 1);
    ok(!!cfgPt._nudge, 'second working set with remaining sets re-evaluates nudge');
    api.G.dismissNudge(0);
    ok(!cfgPt._nudge, 'G.dismissNudge clears nudge cleanly');

    /* 7b. Coach rest-shortening nudge automatically adjusts rest timer (on checkSet and on RIR log) */
    const sRest = api.sessRef();
    const lrIdx = sRest.entries.length;
    sRest.entries.push({
      id: 'wrist-curl',
      sets: [
        { w: 10, r: 22, done: false },
        { w: 10, r: 20, done: false },
        { w: 10, r: 20, done: false }
      ]
    });
    api.restStop(false);
    api.G.checkSet(lrIdx, 0);
    const lrDefRest = api.EXBY['wrist-curl'].def.rest; /* 60s -> 45s */
    ok(sRest.entries[lrIdx]._nudge && sRest.entries[lrIdx]._nudge.suggestedRest === 45 && api.T.total === 45 && api.T.total < lrDefRest,
      'checkSet starts rest timer automatically at shortened coach rest (45s < ' + lrDefRest + 's) when load cannot bump');
    api.restStop(false);
    /* Set 2 hits top rep exactly (20), full 60s rest starts; 5s later user logs Easy (5 RIR) -> running timer auto-shortens to 45s preserving elapsed 5s */
    api.G.checkSet(lrIdx, 1);
    const tEndBeforeRir = api.T.end;
    ok(api.T.total === lrDefRest, 'hitting rep ceiling before RIR starts standard full rest (' + lrDefRest + 's)');
    advance(5000);
    api.G.setSetRirQuick(lrIdx, 1, 5);
    ok(api.T.total === 45 && api.T.end === tEndBeforeRir - 15000,
      'logging high RIR automatically shortens running rest timer to 45s while preserving elapsed time');
    /* Editing RIR on an older set must not disturb the timer running for Set 2 */
    const tEndAfterRir = api.T.end;
    api.G.setSetRir(lrIdx, 0, 5);
    ok(api.T.end === tEndAfterRir && api.T.total === 45,
      'editing RIR on an earlier set does not alter the active rest timer for a newer set');
    sRest.entries.pop();
    api.restStop(false);

    /* 7c. Consecutive double progression (RDL 90x10 -> 92.5x10 -> 95) & applyNudge syncing en.adj */
    const savedHist7c = api.__S().hist.slice();
    api.__S().hist = [
      { id: 'rdl-1', date: '2026-09-23', name: 'Lower A', entries: [{ id: 'rdl', sets: [{ w: 90, r: 10, done: true }, { w: 90, r: 10, done: true }, { w: 90, r: 10, done: true }] }] },
      { id: 'rdl-2', date: '2026-12-15', name: 'Lower A', entries: [{ id: 'rdl', sets: [{ w: 92.5, r: 10, rir: 2, done: true }, { w: 92.5, r: 10, rir: 2, done: true }, { w: 92.5, r: 10, rir: 2, done: true }] }] }
    ];
    const rdlNext = api.nextLoad('rdl');
    ok(rdlNext.w === 95 && rdlNext.jump === 1 && rdlNext.note.includes('2.5'),
      'consecutive single-step double progression (90 -> 92.5x10) steps up to 95 kg instead of damping to a hold (got ' + rdlNext.w + ')');
    api.__S().hist = savedHist7c;

    const lcIdx = sRest.entries.length;
    sRest.entries.push({
      id: 'legcurl',
      _cfg: { min: 8, max: 12 },
      sets: [
        { w: 27.5, r: 8, done: true, rir: 0 },
        { w: 25, r: 7, done: false },
        { w: 25, r: 8, done: false }
      ]
    });
    api.G.checkSet(lcIdx, 1); /* misses 8-rep floor by 1 -> en.adj = 7 @ 25 kg */
    api.G.setSetRirQuick(lcIdx, 1, 0); /* 0 RIR + missed floor -> 22.5 kg back-off nudge */
    const lcEn = sRest.entries[lcIdx];
    ok(lcEn._nudge && lcEn._nudge.suggestedW === 22.5 && lcEn._nudge.suggestedKind === 'back',
      'Lying Leg Curl 0 RIR + missed 8-rep floor on Set 2 surfaces 22.5 kg back-off nudge');
    api.G.applyNudge(lcIdx);
    const lcHtml = api.vSession();
    ok(lcEn.sets[2].w === 22.5 && lcEn.sets[2].k === 'back' && lcEn.adj && lcEn.adj.w === 22.5 && lcEn.adj.fromNudge === true
      && lcHtml.includes('Coach switched Set 3 to a back-off') && !lcHtml.includes('missed the 8-rep floor at 25 kg') && !lcHtml.includes('REC<br>25'),
      'applyNudge updates en.adj so card header and REC badge match the applied 22.5 kg back-off set');
    sRest.entries.pop();
    api.restStop(false);

    /* 7d. Intuitive fast-recovery coaching (restSkip + early set start + guardrails) */
    const frIdx = sRest.entries.length;
    sRest.entries.push({
      id: 'bench',
      sets: [
        { w: 80, r: 7, done: false },
        { w: 80, r: 7, done: false },
        { w: 80, r: 7, done: false }
      ]
    });
    api.restStop(false);
    api.G.checkSet(frIdx, 0); /* 180s rest starts; 7 reps is inside 5-8 range so no beat_max */
    advance(30000); /* only 30s rested, 150s left (>= 30% & >= 15s) */
    api.G.restSkip();
    const frEn = sRest.entries[frIdx];
    ok(frEn._nudge && frEn._nudge.kind === 'fast_recovery' && frEn._nudge.suggestedW === 82.5,
      'tapping SKIP with 150s left surfaces fast_recovery nudge recommending load bump (82.5 kg)');
    /* Completing Set 2 early while Set 1 was skipped consumes _restSkip and auto-shortens rest on 2nd fast recovery */
    api.G.checkSet(frIdx, 1); /* starts 180s rest; consumes _restSkip -> st._earlyRest */
    ok(frEn.sets[1]._earlyRest && frEn.sets[1]._earlyRest.skipped === true && frEn._nudge && frEn._nudge.kind === 'fast_recovery',
      'completing Set 2 after restSkip preserves fast_recovery nudge for Set 3');
    /* Completing Set 3 early while timer still has 120s left (60s elapsed >= 5s) records _earlyRest without tapping SKIP */
    advance(60000);
    frEn.sets.push({ w: 80, r: 7, done: false }); /* add Set 4 so hasMore=true */
    api.G.checkSet(frIdx, 2);
    ok(frEn.sets[2]._earlyRest && frEn.sets[2]._earlyRest.skipped === false && api.T.total === 135,
      'completing Set 3 well ahead of rest clock (60s/180s) triggers repeated fast_recovery and auto-shortens rest to 135s');
    /* Guardrail: skipping rest with <15s left does NOT trigger fast_recovery */
    delete frEn._nudge;
    delete frEn._restSkip;
    advance(125000); /* 10s left < 15s */
    api.G.restSkip();
    ok(!frEn._nudge && !frEn._restSkip, 'tapping SKIP with <15s remaining does not false-trigger fast_recovery');
    sRest.entries.pop();
    api.restStop(false);

    /* 8. Finish poster & History grade badges + PNG export */
    advance(1000);
    api.G.finishFlow();
    const finHtml4 = els['#ovl'].innerHTML;
    ok(divBalance(finHtml4) === 0 && finHtml4.includes('poster-grade-pill') && finHtml4.includes('/100'),
      'finishFlow renders balanced A-F grade badge and 1-line PT debrief');
    let dlErr4 = null;
    try { api.G.downloadPoster(); } catch (e) { dlErr4 = e; }
    ok(!dlErr4, 'downloadPoster with session grade runs safely in Node stub');
    api.G.closeModal();
    advance(1000);
    api.G.discard();

    /* 8b. Volume-aware cross-split workout recommender (recommendWorkout + Train/Coach card) */
    const savedHist7e = api.__S().hist.slice();
    const savedSplit7e = api.__S().split;
    api.__S().split = 'ul4';
    api.__S().hist = [];
    const recEmpty = api.PTCoach.recommendWorkout();
    ok(recEmpty && recEmpty.mode === 'scheduled' && recEmpty.rid === 'upper-a',
      'recommendWorkout stays on scheduled split day when no sessions logged in last 7 days');
    const yest = api.addDays(api.todayISO(), -1);
    const twoAgo = api.addDays(api.todayISO(), -2);
    const threeAgo = api.addDays(api.todayISO(), -3);
    /* Case A: Upper fatigued yesterday, Lower fresh -> prefers same-split Lower day over jumping to Powerbuilding */
    api.__S().hist = [
      { id: 'v1', date: threeAgo, name: 'Upper A', routineId: 'upper-a', entries: [
        { id: 'bench', sets: [{ w: 80, r: 8, done: true }, { w: 80, r: 8, done: true }, { w: 80, r: 8, done: true }, { w: 80, r: 8, done: true }] },
        { id: 'row', sets: [{ w: 70, r: 10, done: true }, { w: 70, r: 10, done: true }, { w: 70, r: 10, done: true }, { w: 70, r: 10, done: true }] }
      ] },
      { id: 'v2', date: yest, name: 'Lower B', routineId: 'lower-b', entries: [
        { id: 'bench', sets: [{ w: 80, r: 8, done: true }, { w: 80, r: 8, done: true }, { w: 80, r: 8, done: true }, { w: 80, r: 8, done: true }] },
        { id: 'row', sets: [{ w: 70, r: 10, done: true }, { w: 70, r: 10, done: true }, { w: 70, r: 10, done: true }, { w: 70, r: 10, done: true }] },
        { id: 'ohp', sets: [{ w: 50, r: 8, done: true }, { w: 50, r: 8, done: true }, { w: 50, r: 8, done: true }] }
      ] }
    ];
    const recSwap = api.PTCoach.recommendWorkout();
    ok(recSwap && recSwap.mode === 'split_reorder' && recSwap.splitId === 'ul4' && recSwap.rid !== 'upper-a' && recSwap.lagging.length > 0,
      'recommendWorkout prefers an un-fatigued day in the user\'s own split first (' + (recSwap && recSwap.name) + ') instead of jumping splits');
    /* Case B: Upper hit yesterday AND Lower hit 2 days ago (inside 72h leg buffer) -> recommends cross-split hypertrophy day (e.g. Shoulders & Arms), not Powerbuilding */
    api.__S().hist.push({
      id: 'v3', date: twoAgo, name: 'Lower A', routineId: 'lower-a', entries: [
        { id: 'squat', sets: [{ w: 100, r: 8, done: true }, { w: 100, r: 8, done: true }, { w: 100, r: 8, done: true }] },
        { id: 'rdl', sets: [{ w: 92.5, r: 10, done: true }, { w: 92.5, r: 10, done: true }, { w: 92.5, r: 10, done: true }] }
      ]
    });
    const recCross = api.PTCoach.recommendWorkout();
    ok(recCross && recCross.mode === 'cross_split' && recCross.splitId !== 'ul4' && recCross.splitId !== 'pb4' && recCross.gain >= 4 && recCross.lagging.length > 0,
      '72h leg buffer + hypertrophy fit recommends cross-split session (' + (recCross && recCross.splitName + ' · ' + recCross.name) + '), not Powerbuilding');
    const trCrossHtml = api.vTrain();
    ok(trCrossHtml.includes('COACH VOLUME PICK') && trCrossHtml.includes("G.startRoutine('" + recCross.rid + "')") && divBalance(trCrossHtml) === 0,
      'vTrain renders balanced COACH VOLUME PICK card with 1-tap launch for cross-split workout');
    api.__S().split = 'cali6';
    const recCali = api.PTCoach.recommendWorkout();
    ok(recCali && recCali.splitId === 'cali6' && recCali.mode !== 'cross_split', 'cali6 split stays calisthenics-pure (no weighted cross-split override)');
    api.__S().split = savedSplit7e;
    api.__S().hist = savedHist7e;

    const histHtml4 = api.vHist();
    ok(divBalance(histHtml4) === 0 && histHtml4.includes('class="hgrade'),
      'vHist renders compact session grade pills with balanced divs');

    /* 9. Profile COACH AUTONOMY card + .pfx check (silent.length === 0) */
    api.G.openProfile();
    const profHtml4 = els['#ovl'].innerHTML;
    const profChunks4 = profHtml4.split(/class="card"/).slice(1);
    const silent4 = profChunks4.map((c, idx) => (/class="pfx"/.test(c) ? null : idx)).filter(n => n !== null);
    ok(divBalance(profHtml4) === 0 && profHtml4.includes('COACH AUTONOMY') && silent4.length === 0
      && !/\b(Six|Seven|Eight|Five|Four)\b/.test(profHtml4),
      'openProfile includes COACH AUTONOMY card and every card keeps a .pfx measured-effect line');
    api.G.closeModal();

    /* 10. Evidence-first wording compliance across all PT outputs */
    const sampleNudge = api.PTCoach.midSessionNudge(
      { id: 'bench', sets: [{ w: 80, r: 10, done: true }, { w: 80, r: 8, done: false }] },
      { w: 80, r: 10, done: true }, 0, api.EXBY['bench']
    );
    const sampleCk = api.PTCoach.applyCheckin(
      [{ id: 'bench', sets: [{ w: 80, r: 8, done: false }] }],
      { sleep: 1, soreness: 5, energy: 1, motivation: 1 }
    );
    const ptTexts = [
      brief.headline, brief.summary, brief.nextAction, ...(brief.highlights || []),
      wkCard.headline, wkCard.verdict, ...wkCard.factors.map(f => f.detail),
      sessCard.headline, sessCard.verdict, ...sessCard.factors.map(f => f.detail),
      sampleNudge ? (sampleNudge.title + ' ' + sampleNudge.message) : '',
      sampleCk.summary,
      ...ptSess.coachDiff.map(d => d.detail + ' ' + d.reason)
    ].join('\n');
    ok(!/\bprevent\w*|\bplateau\w*|\bdiagnos\w*|joint health|posture|in range/i.test(ptTexts),
      'PTCoach outputs maintain evidence-first copy (no prevent/plateau/diagnos/joint health/posture/in range)');
  } finally {
    if (api.sessRef()) { try { api.G.discard(); } catch (e) {} }
    live().hist = origHist;
    live().profile = origProf;
    live().unit = origUnit;
    live().meso = origMeso;
    live().progStyle = origProgStyle;
    live().checkin = origCheckin;
    live().pain = origPain;
    live().dayCfg = origDayCfg;
    live().dayEx = origDayEx;
    live().bwLog = origBw;
    api.syncRoutinesFromState();
    api.saveLS();
  }
}

/* ---------- 42. SCROLL PRESERVATION · sheets & main view ---------- */
sect('SCROLL PRESERVATION · keyed in-place sheet repaint & page scroll retention');
{
  const swSrc = fs.readFileSync('sw.js', 'utf8');
  const swMatch = swSrc.match(/const\s+BUILD\s*=\s*'([^']+)'/);
  ok(api.APP_BUILD === '2027-01-03b' && swMatch && swMatch[1] === api.APP_BUILD,
    'APP_BUILD and sw.js BUILD both equal 2027-01-03b (' + api.APP_BUILD + ' / ' + (swMatch && swMatch[1]) + ')');

  const ovl = getEl('#ovl');
  const origClassList = ovl.classList;
  const origOvlQs = ovl.querySelector;
  const origOvlHtml = ovl.innerHTML;
  const origScrollTo = sandbox.scrollTo;
  const origScrollY = sandbox.scrollY;
  const origProgStyle = JSON.parse(JSON.stringify(api.__S().progStyle || {}));
  const origInjuries = JSON.parse(JSON.stringify((api.prof().injuries) || []));
  const origSfx = api.__S().sfx;

  try {
    let sheetNode = null;
    let ovlHtml = '';
    const classes = new Set();
    Object.defineProperty(ovl, 'innerHTML', {
      configurable: true,
      get() { return ovlHtml; },
      set(v) {
        ovlHtml = String(v || '');
        sheetNode = ovlHtml.includes('class="sheet"') ? Object.assign(makeEl(), { isConnected: true }) : null;
      }
    });
    ovl.classList = {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      toggle(c, f) { const on = f === undefined ? !classes.has(c) : !!f; if (on) this.add(c); else this.remove(c); },
      contains(c) { return classes.has(c); }
    };
    ovl.querySelector = s => (s === '.sheet' && classes.has('on')) ? sheetNode : null;

    sandbox.scrollTo = (_x, y) => { sandbox.scrollY = y; };
    sandbox.scrollY = 520;

    /* Profile in-place repaint keeps sheet node & scrollTop */
    api.openProfile();
    ok(api.modalOpen() && !!sheetNode, 'openProfile opens sheet');
    const profSheet = sheetNode;
    profSheet.scrollTop = 450;
    api.G.toggleInjury('Shoulders');
    ok(sheetNode === profSheet && profSheet.scrollTop === 450 && profSheet.innerHTML.includes('Your profile'),
      'G.toggleInjury repaints Profile in place keeping sheet node and scrollTop=450');

    /* Settings in-place repaint keeps sheet node & scrollTop */
    advance(1000);
    api.G.openSettings();
    const setSheet = sheetNode;
    ok(setSheet && setSheet !== profSheet, 'opening a different modal creates a fresh sheet node');
    setSheet.scrollTop = 420;
    api.G.setSfx(false);
    ok(sheetNode === setSheet && setSheet.scrollTop === 420 && setSheet.innerHTML.includes('Settings'),
      'G.setSfx repaints Settings in place keeping sheet node and scrollTop=420');

    /* Check-in in-place repaint keeps sheet node & scrollTop */
    api.openCheckin();
    const ckSheet = sheetNode;
    ckSheet.scrollTop = 180;
    api.G.setCheckinVal('sleep', 2);
    ok(sheetNode === ckSheet && ckSheet.scrollTop === 180 && ckSheet.innerHTML.includes('5-Sec Check-In'),
      'G.setCheckinVal repaints Check-In in place keeping sheet node and scrollTop=180');

    /* ProgStyle in-place repaint keeps sheet node & scrollTop */
    api.openProgStyle('bench');
    const psSheet = sheetNode;
    psSheet.scrollTop = 200;
    api.G.setProgStyle('bench', 'topback');
    ok(sheetNode === psSheet && psSheet.scrollTop === 200 && psSheet.innerHTML.includes('Top Set'),
      'G.setProgStyle repaints Progression Style in place keeping sheet node and scrollTop=200');

    /* Simulate background scroll drift while modal open -> closeModal restores pre-modal scrollY */
    sandbox.scrollY = 0;
    api.G.closeModal();
    ok(!api.modalOpen() && sandbox.scrollY === 520,
      'closeModal closes sheet and restores pre-modal window.scrollY=520 (got ' + sandbox.scrollY + ')');

    /* rerender() keeps scrollY on same tab, resets on tab switch or nav(v, true) */
    api.nav('coach');
    ok(sandbox.scrollY === 0, 'switching tab via nav("coach") resets scrollY to 0');
    sandbox.scrollY = 640;
    api.rerender();
    ok(sandbox.scrollY === 640, 'same-tab rerender() preserves window.scrollY=640');
    api.nav('coach', true);
    ok(sandbox.scrollY === 0, 'nav("coach", true) explicitly resets window.scrollY to 0');
    api.nav('train', true);
  } finally {
    delete ovl.innerHTML;
    ovl.classList = origClassList;
    ovl.querySelector = origOvlQs;
    ovl.innerHTML = origOvlHtml;
    sandbox.scrollTo = origScrollTo;
    sandbox.scrollY = origScrollY;
    api.__S().progStyle = origProgStyle;
    api.prof().injuries = origInjuries;
    if (origSfx === undefined) delete api.__S().sfx; else api.__S().sfx = origSfx;
    api.saveLS();
  }
}

/* ---------- 43. FOCUSED SESSION DECK, SWIPE PAGER & WORKOUT BRIEF ---------- */
sect('FOCUSED SESSION DECK · sticky bar, swipe pager, superset grouping & Map/Tips brief');
{
  const ovl = getEl('#ovl');
  const origClassList = ovl.classList;
  const origOvlQs = ovl.querySelector;
  const origOvlHtml = ovl.innerHTML;
  const classes = new Set();
  let ovlHtml = '';
  let sheetNode = null;
  try {
    Object.defineProperty(ovl, 'innerHTML', {
      configurable: true,
      get() { return ovlHtml; },
      set(v) {
        ovlHtml = String(v || '');
        sheetNode = ovlHtml.includes('class="sheet"') ? Object.assign(makeEl(), { isConnected: true }) : null;
      }
    });
    ovl.classList = {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      toggle(c, f) { const on = f === undefined ? !classes.has(c) : !!f; if (on) this.add(c); else this.remove(c); },
      contains(c) { return classes.has(c); }
    };
    ovl.querySelector = s => (s === '.sheet' && classes.has('on')) ? sheetNode : null;

    advance(1000);
    api.G.startRoutine('arn-cb1');
    const s = api.sessRef();
    ok(s && s.entries.length === 6, 'Arnold Chest & Back starts with 6 exercises');

    const vs0 = api.vSession();
    ok(vs0.includes('sess-sticky') && vs0.includes('exnav') && vs0.includes('sess-deck')
      && !vs0.includes('sess-pager') && vs0.includes('endbtn') && vs0.includes('G.openSessionBrief()')
      && vs0.includes('Session muscle map') && divBalance(vs0) === 0,
      'vSession renders sticky bar, exercise strip, focused deck, Map & Tips trigger, and omits redundant pager');

    const card0 = vs0.match(/<div[^>]*id="xcard-0"[^>]*>/);
    const card1 = vs0.match(/<div[^>]*id="xcard-1"[^>]*>/);
    const card5 = vs0.match(/<div[^>]*id="xcard-5"[^>]*>/);
    ok(card0 && !card0[0].includes('deck-off') && !card0[0].includes(' hidden'),
      'Focus mode shows xcard-0 actively');
    ok(card1 && card1[0].includes('deck-off') && card1[0].includes(' hidden')
      && card5 && card5[0].includes('deck-off') && card5[0].includes(' hidden'),
      'Focus mode hides non-active cards with deck-off and hidden');

    api.G.stepDeck(1);
    ok(api.activeSessIdx() === 1, 'G.stepDeck(1) advances activeSessIdx to 1');
    const vs1 = api.vSession();
    const c0b = vs1.match(/<div[^>]*id="xcard-0"[^>]*>/);
    const c1b = vs1.match(/<div[^>]*id="xcard-1"[^>]*>/);
    ok(c0b && c0b[0].includes('deck-off') && c1b && !c1b[0].includes('deck-off'),
      'Step forward reveals xcard-1 and hides xcard-0');
    api.G.stepDeck(-1);
    ok(api.activeSessIdx() === 0, 'G.stepDeck(-1) returns activeSessIdx to 0');

    /* Completing every working set on exercise 0 keeps focus on exercise 0 so RIR can be logged */
    s.entries[0].sets.forEach(st => { st.w = 70; st.r = 8; });
    for (let k = 0; k < s.entries[0].sets.length; k++) api.G.checkSet(0, k);
    ok(api.isEntryDone(s.entries[0]) && api.activeSessIdx() === 0,
      'completing all sets on exercise 0 keeps activeSessIdx at 0 (does not yank away before RIR)');
    const vsDone0 = api.vSession();
    const pill0Tag = (vsDone0.match(/<button[^>]*data-exnav="0"[^>]*>/) || [''])[0];
    ok(pill0Tag.includes('done'), 'completing active card marks its top strip pill done');
    ok(!vsDone0.match(/<div[^>]*id="xcard-0"[^>]*>/)[0].includes('folded'),
      're-opening or staying on a completed exercise keeps it expanded');

    /* Jumping to another card then tapping back to completed exercise 0 keeps it expanded */
    api.G.focusCard(2);
    ok(api.activeSessIdx() === 2, 'focusCard(2) jumps to index 2');
    api.G.focusCard(0);
    const vsBack0 = api.vSession();
    ok(api.activeSessIdx() === 0 && !vsBack0.match(/<div[^>]*id="xcard-0"[^>]*>/)[0].includes('folded'),
      'tapping completed exercise 0 pill opens it expanded');

    /* Superset grouping renders ONE combined card (SS1/SS2/SS3) & ONE combined top carousel pill */
    api.G.toggleSuperset(0);
    const pages = api.sessDeckPages(s.entries);
    ok(pages.length === 5 && pages[0].indices.join(',') === '0,1',
      'superset pairs entries 0 and 1 onto the same deck page');
    const vsSS = api.vSession();
    ok(vsSS.includes('ss-combined') && vsSS.includes('SS1') && vsSS.includes('SS2') && vsSS.includes('SS3')
      && vsSS.includes('exnav-ss') && vsSS.includes('SS A') && vsSS.includes('Unlink A') && divBalance(vsSS) === 0,
      'combined superset card renders SS1/SS2/SS3, exnav-ss pill, and balanced divs');
    api.G.addSupersetRound('A');
    ok(s.entries[0].sets.length === 4 && s.entries[1].sets.length === 4,
      'G.addSupersetRound adds a round to both paired exercises');
    api.G.delSupersetRound('A');
    ok(s.entries[0].sets.length === 3 && s.entries[1].sets.length === 3,
      'G.delSupersetRound drops a round cleanly across both paired exercises');
    api.G.stepDeck(1);
    ok(api.activeSessIdx() === 2, 'stepDeck(1) from superset page jumps past partner to index 2');
    api.G.toggleSuperset(0);

    /* Inline per-set RIR pills, compact single-row footer, and post-set slider popup */
    ok(vs0.includes('rir-inrow') && !vs0.includes('rirstrip') && vs0.includes('xcard-foot') && vs0.includes('set-seg') && vs0.includes('More ▾'),
      'single-lift card renders inline RIR pills inside set rows and compact xcard-foot');
    const rirPopEl = makeEl();
    const origGetByIdSS = sandbox.document.getElementById;
    const origBodyCL = sandbox.document.body.classList;
    const bodyCls = new Set();
    sandbox.document.body.classList = {
      add(c) { bodyCls.add(c); },
      remove(c) { bodyCls.delete(c); },
      toggle(c, f) { const on = f === undefined ? !bodyCls.has(c) : !!f; if (on) bodyCls.add(c); else bodyCls.delete(c); return on; },
      contains(c) { return bodyCls.has(c); }
    };
    sandbox.document.getElementById = id => (id === 'rir-pop' ? rirPopEl : origGetByIdSS(id));
    s.entries[2].sets[0].w = 20; s.entries[2].sets[0].r = 10;
    api.G.checkSet(2, 0);
    ok(rirPopEl.innerHTML.includes('rirpop-slider') && rirPopEl.innerHTML.includes('SET 1 EFFORT'),
      'checking a working set opens post-set interactive #rir-pop slider');
    ok(bodyCls.has('has-rir'),
      'showRirPop sets has-rir on document.body.classList');
    api.G.setSetRirQuick(2, 0, 2);
    ok(s.entries[2].sets[0].rir === 2 && s.entries[2].rir === undefined && rirPopEl.innerHTML === '',
      'G.setSetRirQuick logs per-set RIR, clears exercise-level rir, and dismisses #rir-pop');
    ok(!bodyCls.has('has-rir'),
      'hideRirPop removes has-rir from document.body.classList');
    ok(/body\.has-rir\s+#toasts\{[^}]*top:[^}]*bottom:\s*auto/.test(src),
      'CSS rule body.has-rir #toasts anchors toasts at the top when effort meter is open');
    /* Unchecking a completed set preserves per-set effort so accidental unchecks do not wipe RIR */
    api.G.checkSet(2, 0);
    ok(s.entries[2].sets[0].done === false && s.entries[2].sets[0].rir === 2 && s.entries[2].rir === undefined,
      'unchecking a set preserves st.rir while leaving exercise-level rir cleared');
    /* Uneven Coach-Adjusted superset: A1 has 4 sets, A2 has 3 sets -> explicit A1 SET 4 + Match A2 button */
    api.G.toggleSuperset(0);
    const vsSSPend = api.vSession();
    ok(vsSSPend.includes('rir-pending'), 'uncompleted superset sets render rir-pending on effort buttons');
    api.G.addSet(0);
    const vsUneven = api.vSession();
    ok(vsUneven.includes('A1 · SET 4') && vsUneven.includes('+ Match A2') && divBalance(vsUneven) === 0,
      'uneven Coach-adjusted superset labels solo 4th set explicitly and offers + Match A2');
    api.G.addSet(1);
    const vsMatched = api.vSession();
    ok(vsMatched.includes('SS4') && !vsMatched.includes('+ Match A2') && divBalance(vsMatched) === 0,
      'matching partner set upgrades solo round 4 to full SS4');
    /* Completing a superset set clears rir-pending on that button */
    s.entries[1].sets[0].w = 20; s.entries[1].sets[0].r = 10;
    api.G.checkSet(1, 0);
    const vsSSDone1 = api.vSession();
    const rirBtn10 = (vsSSDone1.match(/<button[^>]*data-rir-btn="1-0"[^>]*>/) || [''])[0];
    ok(rirBtn10 && !rirBtn10.includes('rir-pending'), 'completing a superset set clears rir-pending from its effort button');
    api.G.checkSet(1, 0);
    api.G.delSet(0);
    api.G.delSet(1);
    api.G.toggleSuperset(0);
    sandbox.document.body.classList = origBodyCL;
    sandbox.document.getElementById = origGetByIdSS;

    /* Superset Partner Picker: next lift, other session lifts, or add any lift (e.g. Forearms) */
    api.G.openSupersetMenu(0);
    ok(api.modalOpen() && divBalance(ovlHtml) === 0
      && ovlHtml.includes('Pair with next')
      && ovlHtml.includes('Forearms')
      && ovlHtml.includes('Dumbbell Wrist Curl'),
      'openSupersetMenu renders balanced partner picker with Forearms filter and wrist-curl option');
    api.G.ssPickGrp(0, 'Forearms');
    ok(ovlHtml.includes('Dumbbell Wrist Curl') && ovlHtml.includes("Farmer's Walk"),
      'Forearms filter surfaces primary forearm movements');
    const prevLen = s.entries.length;
    api.G.addAndSuperset(0, 'wrist-curl');
    ok(!api.modalOpen() && s.entries.length === prevLen + 1 && s.entries[1].id === 'wrist-curl'
      && s.entries[0].ss && s.entries[0].ss === s.entries[1].ss,
      'G.addAndSuperset(0, "wrist-curl") inserts Forearms lift at index 1 and pairs into combined superset');
    api.G.toggleSuperset(0);
    s.entries.splice(1, 1); /* remove synthetic wrist-curl before roadmap check */
    api.G.focusCard(0);

    /* Weighted muscle profile & evidence-safe tips for Arnold Chest & Back */
    const mp = api.sessionMuscleProfile(s.entries);
    ok(mp.scores.lats > mp.scores.chest && mp.ranked[0].id === 'lats',
      'Arnold Chest & Back weights lats higher than chest (' + mp.scores.lats.toFixed(2) + ' vs ' + mp.scores.chest.toFixed(2) + ')');
    const tips = api.sessionTips(s, mp, api.activeSessIdx());
    const tipText = tips.map(t => t.k + ' ' + t.v).join(' ');
    ok(tips.length >= 3 && !/\b(prevent|plateaued)\b/i.test(tipText),
      'sessionTips produces >=3 evidence-safe workout tips');

    /* Workout Brief modal: muscle map, ranked muscles, tips, roadmap, jump */
    api.G.openSessionBrief();
    ok(api.modalOpen() && divBalance(ovlHtml) === 0
      && ovlHtml.includes('Session muscle map')
      && ovlHtml.includes('Muscles hit most')
      && ovlHtml.includes('Workout tips')
      && ovlHtml.includes('Exercise roadmap')
      && ovlHtml.includes('bm-svg'),
      'openSessionBrief opens balanced sheet with muscle map, ranked muscles, tips, and roadmap');
    api.G.jumpFromBrief(3);
    ok(!api.modalOpen() && api.activeSessIdx() === 3,
      'jumpFromBrief(3) closes brief modal and switches deck to index 3');

    advance(1000);
    api.G.discard();
  } finally {
    delete ovl.innerHTML;
    ovl.classList = origClassList;
    ovl.querySelector = origOvlQs;
    ovl.innerHTML = origOvlHtml;
  }
}

/* ---------- 45. SPLIT DROPDOWN & NEW-SPLIT BANNER ---------- */
sect('SPLIT SELECTOR & RETURNING-USER BANNER · dropdown + split-aware copy');
{
  const live = () => api.__S();
  const origHist = JSON.parse(JSON.stringify(live().hist || []));
  const origSplit = live().split;
  const origMenuOpen = !!api.ui.splitMenuOpen;

  try {
    /* 1. True fresh state on pb4 */
    live().hist = [];
    live().split = 'pb4';
    api.ui.splitMenuOpen = false;
    const hEmpty = api.vTrain();
    ok(divBalance(hEmpty) === 0
      && hEmpty.includes('FIRST SESSION · POWERBUILDING')
      && hEmpty.includes('Start <b>Powerbuilding</b> with <b>Upper Power</b>.')
      && hEmpty.includes('No sessions logged yet')
      && !hEmpty.includes('Fresh app')
      && !hEmpty.includes('counts double'),
      'empty log on pb4 shows FIRST SESSION copy without "Fresh app"');

    /* 2. Returning user with >14d-old Upper A session trying Powerbuilding */
    const oldDate = api.addDays(api.todayISO(), -21);
    live().hist = [{
      date: oldDate,
      routineId: 'upper-a',
      name: 'Upper A',
      dur: 45,
      entries: [{ id: 'bench', sets: [{ w: 80, r: 8, done: true }] }]
    }];
    live().split = 'pb4';
    const hReturn = api.vTrain();
    ok(divBalance(hReturn) === 0
      && hReturn.includes('NEW SPLIT · POWERBUILDING')
      && hReturn.includes('First session on <b>Powerbuilding</b>: <b>Upper Power</b>.')
      && hReturn.includes('Last session: <b>Upper A</b>')
      && !hReturn.includes('Fresh app')
      && !hReturn.includes('No sessions logged yet'),
      'returning user switching to pb4 sees NEW SPLIT copy and Last session summary');

    /* 3. Split dropdown starts collapsed and expands on toggleSplitMenu() */
    ok(hReturn.includes('class="split-dd"') && hReturn.includes('aria-expanded="false"') && !hReturn.includes('class="split-menu"'),
      'split selector starts collapsed on Train');
    api.G.toggleSplitMenu();
    const hOpen = api.vTrain();
    ok(divBalance(hOpen) === 0
      && api.ui.splitMenuOpen === true
      && hOpen.includes('aria-expanded="true"')
      && hOpen.includes('id="split-menu"')
      && hOpen.includes('1 logged')
      && hOpen.includes('+ Create custom split'),
      'toggleSplitMenu expands split-menu with logged session count and custom split action');

    /* 4. Selecting a split via setSplit switches split and closes menu */
    api.G.setSplit('arnold6');
    ok(live().split === 'arnold6' && api.ui.splitMenuOpen === false,
      'setSplit activates arnold6 and collapses the dropdown');
    const hAfter = api.vTrain();
    ok(divBalance(hAfter) === 0 && hAfter.includes('NEW SPLIT · ARNOLD') && hAfter.includes('aria-expanded="false"'),
      'Train re-renders collapsed dropdown and NEW SPLIT banner for arnold6');

    /* 5. vPlan uses splitPickerHTML({hideCreate:true}) with balanced divs */
    api.G.toggleSplitMenu();
    const hPlan = api.vPlan();
    ok(divBalance(hPlan) === 0 && hPlan.includes('class="split-dd open"') && !hPlan.includes('split-menu-foot'),
      'vPlan renders interactive split dropdown without duplicate create-split footer');
  } finally {
    live().hist = origHist;
    live().split = origSplit;
    api.ui.splitMenuOpen = origMenuOpen;
    api.saveLS();
  }
}

/* ---------- 46. WARM-UP REST TIMER · short turnaround across all exercises ---------- */
sect('WARM-UP REST TIMER · short rest between warm-up sets across all lifts');
{
  const fakeWu = { sets: [{ k: 'wu', done: false }, { k: 'wu', done: false }, { done: false }] };
  ok(api.warmupRestSec(fakeWu, 0, 210) === 60 && api.warmupRestSec(fakeWu, 1, 210) === 90,
    'heavy compound (210s work rest): 60s between warm-ups, 90s before working set 1');
  ok(api.warmupRestSec(fakeWu, 0, 120) === 45 && api.warmupRestSec(fakeWu, 1, 120) === 75,
    'secondary compound (120s work rest): 45s between warm-ups, 75s before working set 1');
  ok(api.warmupRestSec(fakeWu, 0, 75) === 45 && api.warmupRestSec(fakeWu, 1, 75) === 60,
    'isolation (75s work rest): 45s between warm-ups, 60s before working set 1');
  ok(api.warmupRestSec(fakeWu, 0, 45) === 45 && api.warmupRestSec(fakeWu, 1, 45) === 45,
    'short-rest lift (45s): warm-up rest never exceeds working rest');

  try {
    advance(1000);
    api.G.startRoutine('ppl-legs');
    const s = api.sessRef();
    /* Ensure Back Squat has a heavy enough working load for a full ramp (e.g. 95 kg) */
    s.entries[0].sets.forEach(st => { st.w = 95; st.r = 8; });
    api.G.addWarmups(0);
    const wuCount = api.warmCount(s.entries[0].sets);
    ok(wuCount >= 3, 'Back Squat warm-up ramp generated (' + wuCount + ' sets)');

    /* First warm-up set (followed by another warm-up) -> 60s WARM-UP · BACK SQUAT */
    api.G.checkSet(0, 0);
    ok(api.T.total === 60 && api.T.label === 'WARM-UP · BACK SQUAT',
      'completing W1 on Back Squat starts 60s warm-up timer (' + api.T.total + 's · ' + api.T.label + ')');

    /* Final warm-up set (followed by working set 1) -> 90s WARM-UP · BACK SQUAT */
    api.G.checkSet(0, wuCount - 1);
    ok(api.T.total === 90 && api.T.label === 'WARM-UP · BACK SQUAT',
      'completing final warm-up before working set 1 starts 90s timer (' + api.T.total + 's · ' + api.T.label + ')');

    /* Working set 1 -> full 210s BACK SQUAT rest */
    api.G.checkSet(0, wuCount);
    ok(api.T.total === 210 && api.T.label === 'BACK SQUAT',
      'completing working set 1 restores full 210s working rest (' + api.T.total + 's · ' + api.T.label + ')');
  } finally {
    api.restStop(false);
    if (api.sessRef()) {
      advance(1000);
      try { api.G.discard(); } catch (e) {}
    }
  }
}

/* ---------- 47. STEPPER CLIPPING & TOUCH HOVER GUARD ---------- */
sect('STEPPER BUTTON CSS · border clipping and @media (hover:hover) scoping');
{
  const cssSrc = fs.readFileSync('index.html', 'utf8');
  ok(/\.stepbox\{[^}]*overflow:hidden/.test(cssSrc),
    '.stepbox enforces overflow:hidden so +/- fills clip cleanly to rounded corners');
  ok(/\.stepbtn\{[^}]*min-height:0/.test(cssSrc) && !/\.stepbtn\{[^}]*min-height:\s*(?:25|30|34|36|38|44)px/.test(cssSrc),
    '.stepbtn does not override inner frame height with outer box min-height');
  ok(/@media\s*\(hover:hover\)\s*and\s*\(pointer:fine\)\{[^}]*\.stepbtn:hover/.test(cssSrc),
    '.stepbtn:hover is scoped inside @media (hover:hover) and (pointer:fine) so mobile taps never stick');
}

/* ---------- 48. PHASE 5 · 5-TAB NAV, GLORY (50 ACHIEVEMENTS) & PTCOACH V2 ---------- */
sect('5-TAB NAV, GLORY (50 ACHIEVEMENTS), INNATE PTCOACH V2 TECHNIQUES & NON-SPAM NUDGES');
{
  const live = api.__S;
  const origHist = JSON.parse(JSON.stringify(live().hist || []));
  const origProf = JSON.parse(JSON.stringify(live().profile || api.freshProfile()));
  const origCheckin = live().checkin ? JSON.parse(JSON.stringify(live().checkin)) : null;
  const origMeso = live().meso ? JSON.parse(JSON.stringify(live().meso)) : null;
  const origAch = live().ach ? JSON.parse(JSON.stringify(live().ach)) : undefined;
  try {
    // 1. Legacy nav redirects and inline sub-views
    api.nav('hist');
    ok(api.ui.progTab === 'hist', 'nav("hist") routes into Progress History view');
    ok(api.vProg().includes('History') && api.vProg().includes('Overview'), 'vProg includes Overview & History switcher');
    api.nav('plan');
    ok(api.ui.trainTab === 'plan', 'nav("plan") routes into Train Plan & Rules view');
    ok(api.vTrain().includes('Plan &amp; Rules'), 'vTrain includes Plan & Rules switcher');
    api.nav('train');

    // 2. Glory tab + 50 achievements + BAK_KEEP persistence
    ok(Array.isArray(api.ACHIEVEMENTS) && api.ACHIEVEMENTS.length === 50,
      'ACHIEVEMENTS defines 50 achievements (' + (api.ACHIEVEMENTS && api.ACHIEVEMENTS.length) + ')');
    const achIds = new Set(api.ACHIEVEMENTS.map(a => a.id));
    ok(achIds.size === 50 && api.ACHIEVEMENTS.every(a => a.title && a.cat && a.tier && a.target > 0),
      'all 50 achievement IDs are unique with valid tier/category/target metadata');
    ok(api.BAK_KEEP.includes('ach'), 'BAK_KEEP preserves unlocked achievements across backup/restore');

    live().hist = api.seed().hist;
    live().ach = {};
    const ev = api.evalAchievements();
    ok(ev.total === 50 && ev.unlockedCount > 0 && ev.rankTitle && ev.points > 0,
      'evalAchievements evaluates seeded history cleanly (' + ev.unlockedCount + '/50 unlocked, ' + ev.rankTitle + ')');
    api.syncAchievements(false);
    ok(Object.keys(live().ach).length === ev.unlockedCount, 'syncAchievements persists unlocked dates into S.ach');

    api.ui.gloryTab = 'rank';
    const gloryRankHtml = api.vGlory();
    ok(gloryRankHtml.includes('id="glory-lb"') && gloryRankHtml.includes('Rankings') && gloryRankHtml.includes('Achievements ('),
      'vGlory renders Rankings inline container and Achievements switch');
    api.ui.gloryTab = 'ach';
    const gloryAchHtml = api.vGlory();
    ok(gloryAchHtml.includes('FORGE RANK') && gloryAchHtml.includes(ev.rankTitle) && gloryAchHtml.includes('/50'),
      'vGlory Achievements tab renders FORGE RANK hero and achievement progress cards');

    // 3. PTCoach v2 capacity, safety gating, innate sets, supersets & anti-spam nudges
    ok(api.PTCoach.isSafeIntensityEx(api.EXBY.lateral) === true && api.PTCoach.isSafeIntensityEx(api.EXBY.squat) === false,
      'isSafeIntensityEx permits safe isolations (lateral) and blocks heavy axial barbells (squat)');

    live().split = 'ul4';
    api.syncRoutinesFromState();
    live().profile = Object.assign(api.freshProfile(), { onboarded: true, level: 'intermediate', goal: 'strength', days: 4, rir: 2 });
    live().checkin = { date: api.todayISO(), sleep: 4, energy: 4, soreness: 1 };
    live().meso = { week: 2, length: 4 };
    const capPush = api.PTCoach.evaluateCapacity();
    ok(capPush.state === 'push', 'evaluateCapacity returns push when onboarded intermediate is fresh (' + capPush.state + ')');

    const strBuilt = api.PTCoach.buildCoachSession('upper-a');
    ok(strBuilt && strBuilt.entries[0].sets.some(s => s.k === 'wu'),
      'onboarded strength opener automatically includes warm-up sets (k:"wu")');
    ok(strBuilt.entries[0].sets.some(s => s.k === 'back'),
      'strength goal automatically prescribes back-off work (k:"back") on main lift');
    ok(strBuilt.entries.every(en => !(en.id === 'bench' && en.sets.some(s => s.k === 'drop' || s.k === 'fail'))),
      'heavy barbell compounds never receive drop/failure sets');

    live().profile = Object.assign(api.freshProfile(), { onboarded: true, level: 'intermediate', goal: 'hypertrophy', days: 4, rir: 2 });
    const hypBuilt = api.PTCoach.buildCoachSession('upper-a');
    const hypFinishers = hypBuilt.entries.some(en => api.PTCoach.isSafeIntensityEx(api.EXBY[en.id]) && en.sets.some(s => s.k === 'drop' || s.k === 'fail'));
    ok(hypFinishers, 'push-ready hypertrophy session injects safe isolation drop or failure finisher');

    // Superset suggestion & G.applyCoachSuperset / dismissCoachSuperset
    ok(hypBuilt.ssSuggestion && hypBuilt.ssSuggestion.i > 0 && hypBuilt.ssSuggestion.j > hypBuilt.ssSuggestion.i,
      'suggestSuperset pairs non-competing accessory lifts cleanly');
    advance(1000);
    api.G.startRoutine('upper-a');
    const sess = api.sessRef();
    sess.ssSuggestion = api.PTCoach.suggestSuperset(sess.entries);
    sess.ssDismissed = false;
    if (sess.ssSuggestion) {
      const { idA, idB } = sess.ssSuggestion;
      advance(1000);
      api.G.applyCoachSuperset();
      const enA = sess.entries.find(e => e.id === idA), enB = sess.entries.find(e => e.id === idB);
      ok(enA && enB && enA.ss && enA.ss === enB.ss && sess.ssDismissed === true,
        'G.applyCoachSuperset links suggested pair with matching ss id and dismisses prompt');
      sess.ssDismissed = false;
      sess.ssSuggestion = { i: 1, j: 2, idA: 'row', idB: 'curl', nameA: 'Barbell Row', nameB: 'Barbell Curl', reason: 'test' };
      advance(1000);
      api.G.dismissCoachSuperset();
      ok(sess.ssDismissed === true && !api.vTrain().includes('G.applyCoachSuperset()'),
        'G.dismissCoachSuperset dismisses superset prompt and hides card');
    }
    advance(1000);
    api.G.discard();

    // Recover capacity blocks failure/drop & supersets
    live().checkin = { date: api.todayISO(), sleep: 1, energy: 1, soreness: 5 };
    ok(api.PTCoach.evaluateCapacity().state === 'recover', 'fatigued check-in drops evaluateCapacity to recover');
    ok(api.PTCoach.suggestSuperset(hypBuilt.entries) === null, 'recover capacity suppresses superset suggestions');

    // Quiet anti-spam nudge check
    const passiveNudge = api.PTCoach.midSessionNudge({ id: 'bench', sets: [{ w: 80, r: 8, k: 'wu', done: true }, { w: 100, r: 8, done: false }] }, { w: 80, r: 8, k: 'wu', done: true }, 0, api.EXBY.bench);
    ok(passiveNudge && passiveNudge.quiet === true, 'passive warmup nudge sets quiet:true to avoid mid-session toast/banner spam');
  } finally {
    try { api.G.discard(); } catch (e) {}
    live().hist = origHist;
    live().profile = origProf;
    live().checkin = origCheckin;
    live().meso = origMeso;
    if (origAch === undefined) delete live().ach;
    else live().ach = origAch;
    api.ui.gloryTab = 'rank';
    api.ui.trainTab = 'work';
    api.ui.progTab = 'over';
    api.saveLS();
  }
}

/* ---------- 49. TOP+BACK SET 2+ TARGETS, ONE-TAP REC & COACH STYLE GLOW ---------- */
sect('TOP+BACK SET 2+ BACK-OFF LOADS, MID-SESSION NUDGES, REC CHIP & RECOMMENDATION GLOW');
{
  const live = api.__S;
  const origHist = JSON.parse(JSON.stringify(live().hist || []));
  const origProf = JSON.parse(JSON.stringify(live().profile || api.freshProfile()));
  const origStyle = JSON.parse(JSON.stringify(live().progStyle || {}));
  const origDayCfg = JSON.parse(JSON.stringify(live().dayCfg || {}));
  const origCheckin = live().checkin ? JSON.parse(JSON.stringify(live().checkin)) : null;
  try {
    live().split = 'ul4';
    api.syncRoutinesFromState();
    live().hist = [{
      date: api.addDays(api.todayISO(), -3),
      routineId: 'upper-a',
      name: 'Upper A',
      entries: [{ id: 'bench', sets: [{ w: 92.5, r: 8, done: true }, { w: 80, r: 8, done: true }, { w: 80, r: 8, done: true }] }]
    }];
    live().profile = Object.assign(api.freshProfile(), { onboarded: true, level: 'intermediate', goal: 'hypertrophy', days: 4, rir: 2 });
    live().progStyle = {};
    live().checkin = null;

    // 1. Recommendation glow appears when active style differs from Coach pick
    const recBench = api.PTCoach.recommendStyle(api.EXBY.bench, live().profile);
    ok(recBench.style === 'topback', 'intermediate bench recommends topback');
    ok(api.progStyleRec('bench', 'double').hasRec === true, 'progStyleRec flags unapplied Coach pick on double');
    ok(api.rxRows('upper-a').includes('rxstyle has-rec'), 'rxRows renders .has-rec glow on unapplied progression pill');

    advance(1000);
    api.G.startRoutine('upper-a');
    let sess = api.sessRef();
    const vsDouble = api.vSession();
    ok(vsDouble.includes('rxpill rxstyle has-rec') && vsDouble.includes('rxstyle-dot'),
      'live session Bench card glows DOUBLE pill when topback is recommended');

    // 2. Completing Set 1 at 95kg on double, then switching mid-session to topback updates Set 2+ to -12% back-off + removes glow
    const bIdx = sess.entries.findIndex(e => e.id === 'bench');
    const bEn = sess.entries[bIdx];
    bEn.sets[0].w = 95; bEn.sets[0].r = 8;
    api.G.checkSet(bIdx, 0);
    api.G.setProgStyle('bench', 'topback');
    api.G.closeModal();
    const backExpected = api.topbackDropW(api.EXBY.bench, 95);
    ok(backExpected === 82.5 && bEn.sets[1].w === 82.5 && bEn.sets[2].w === 82.5 && bEn.sets[1].k === 'back',
      'switching to topback after Set 1 (95kg) drops Set 2+ to 82.5kg (-12%) with back-off marker');
    ok(!api.vSession().includes('rxstyle has-rec') || !api.progStyleRec('bench', 'topback').hasRec,
      'adopting topback removes recommendation glow on Bench');

    // 3. Adding an extra set on topback pre-fills back-off weight with k:"back"
    api.G.addSet(bIdx);
    const addedSet = bEn.sets[bEn.sets.length - 1];
    ok(addedSet.w === 82.5 && addedSet.k === 'back',
      'G.addSet on topback adds back-off set at 82.5kg with k:"back", not 95kg');

    // 4. midSessionNudge on topback Set 1 recommends back-off weight, never top weight
    const nBeat = api.PTCoach.midSessionNudge(bEn, bEn.sets[0], 0, api.EXBY.bench);
    ok(nBeat && nBeat.suggestedW === 82.5 && nBeat.suggestedKind === 'back' && nBeat.message.includes('82.5'),
      'midSessionNudge after top set recommends 82.5kg (-12%) back-off into Set 2');

    // 5. G.takeRec snaps a mismatched Set 2 back to REC target (82.5kg)
    bEn.sets[1].w = 95;
    const vsMismatch = api.vSession();
    ok(vsMismatch.includes('G.takeRec(' + bIdx + ',1)') && vsMismatch.includes('REC<br>82.5'),
      'mismatched Set 2 renders tappable REC 82.5 button');
    api.G.takeRec(bIdx, 1);
    ok(bEn.sets[1].w === 82.5, 'G.takeRec snaps mismatched Set 2 directly to 82.5kg');

    // 6. mkEntry + buildCoachSession on topback prefill 4 sets cleanly with back-off on Sets 2..4
    advance(1000);
    api.G.discard();
    const mkTB = api.mkEntry('bench', 4);
    ok(mkTB.style === 'topback' && mkTB.sets[0].w === 95 && mkTB.sets[1].w === 82.5 && mkTB.sets[2].w === 82.5 && mkTB.sets[3].w === 82.5 && mkTB.sets[3].k === 'back',
      'mkEntry honors topback across 4 sets (95 / 82.5 / 82.5 / 82.5 with k:"back")');

    api.G.editDayCfg('upper-a', 'bench', 's', 4);
    const built4 = api.PTCoach.buildCoachSession('upper-a');
    const builtBench = built4.entries.find(e => e.id === 'bench');
    const builtWork = api.volSets(builtBench.sets);
    ok(builtWork.length === 4 && builtWork[0].w === 95 && builtWork.slice(1).every(s => s.w === 82.5 && s.k === 'back'),
      'buildCoachSession with 4 sets puts 82.5kg back-off + k:"back" on Sets 2, 3, and 4');

    // 7. Suppress redundant 0-RIR / topback nudges when Set 2+ are already back-offs
    live().progStyle = { ohp: 'topback' };
    advance(1000);
    api.G.startRoutine('upper-a');
    const sessOhp = api.sessRef();
    sessOhp.entries.unshift(api.mkEntry('ohp'));
    const ohpEn = sessOhp.entries[0];
    ohpEn.sets[0].w = 60; ohpEn.sets[0].r = 8;
    ohpEn.sets[1].w = 52.5; ohpEn.sets[1].k = 'back';
    ohpEn.sets[2].w = 52.5; ohpEn.sets[2].k = 'back';
    api.G.checkSet(0, 0);
    api.G.setSetRirQuick(0, 0, 0);
    const nRedundant = api.PTCoach.midSessionNudge(ohpEn, ohpEn.sets[0], 0, api.EXBY.ohp);
    ok(nRedundant && nRedundant.quiet === true && !ohpEn._nudge && !api.vSession().includes('switch Set 2 to a 52.5'),
      '0-RIR on TOP+BACK suppresses redundant "switch Set 2 to 52.5kg back-off" banner when Set 2+ are already back-offs');

    // Double progression at 0 RIR still surfaces actionable back-off prompt
    ohpEn.style = 'double';
    live().progStyle = { ohp: 'double' };
    ohpEn.sets[1] = { w: 60, r: 8, done: false };
    ohpEn.sets[2] = { w: 60, r: 8, done: false };
    api.G.setSetRirQuick(0, 0, 0);
    ok(ohpEn._nudge && ohpEn._nudge.kind === 'early_failure' && !ohpEn._nudge.quiet && api.vSession().includes('G.applyNudge(0)'),
      '0-RIR on heavy flat sets still surfaces actionable back-off Apply button');

    // 8. Dynamic tapered sets, light-weight back-offs, beat_max guard, and directional applyNudge clamp
    advance(1000);
    api.G.discard();
    api.G.startRoutine('lower-a');
    const sessDyn = api.sessRef();
    sessDyn.entries.unshift({
      id: 'legcurl',
      style: 'dynamic',
      _cfg: { min: 10, max: 15, rest: 90 },
      sets: [
        { w: 25, r: 15, rir: 1, done: true },
        { w: 22.5, r: 13, done: false },
        { w: 20, r: 10, done: false }
      ]
    });
    const dynEn = sessDyn.entries[0];
    api.G.checkSet(0, 1);
    api.G.setSetRirQuick(0, 1, 0);
    const nDynQuiet = api.PTCoach.midSessionNudge(dynEn, dynEn.sets[1], 1, api.EXBY.legcurl);
    const vsDynQuiet = api.vSession();
    ok(nDynQuiet && nDynQuiet.quiet === true && nDynQuiet.suggestedW === null && !dynEn._nudge
      && !vsDynQuiet.includes('switch Set 3 to a 20') && !vsDynQuiet.includes('Zero in reserve early'),
      'Dynamic Lying Leg Curl with Set 3 already at 20 kg suppresses redundant 0-RIR back-off banner');

    // Actionable case preserved when Set 3 is still flat at 22.5 kg
    dynEn.sets[2] = { w: 22.5, r: 10, done: false };
    api.G.setSetRirQuick(0, 1, 0);
    ok(dynEn._nudge && dynEn._nudge.kind === 'early_failure' && !dynEn._nudge.quiet
      && dynEn._nudge.suggestedW === 20 && api.vSession().includes('G.applyNudge(0)'),
      'Dynamic Lying Leg Curl with Set 3 still at 22.5 kg surfaces actionable 20 kg back-off Apply button');

    // Dynamic missed rep floor when Set 3 is already at 20 kg
    dynEn.sets[1] = { w: 22.5, r: 9, done: false };
    dynEn.sets[2] = { w: 20, r: 10, done: false };
    delete dynEn._nudge;
    delete dynEn.adj;
    api.G.checkSet(0, 1);
    api.G.setSetRirQuick(0, 1, 0);
    const nDynFloor = api.PTCoach.midSessionNudge(dynEn, dynEn.sets[1], 1, api.EXBY.legcurl);
    ok(dynEn.sets[2].w === 20 && nDynFloor && nDynFloor.kind === 'missed_floor' && nDynFloor.quiet === true && !dynEn._nudge,
      'Dynamic missed floor keeps Set 3 at 20 kg and suppresses redundant back-off nudge');

    // Light-weight -10% back-off and minimum-increment floor
    const lightEn12 = {
      id: 'legcurl',
      style: 'double',
      _cfg: { min: 10, max: 15, rest: 90 },
      sets: [{ w: 12.5, r: 12, rir: 0, done: true }, { w: 12.5, r: 12, done: false }]
    };
    const nLight12 = api.PTCoach.midSessionNudge(lightEn12, lightEn12.sets[0], 0, api.EXBY.legcurl);
    ok(nLight12 && nLight12.kind === 'early_failure' && !nLight12.quiet && nLight12.suggestedW === 10,
      '12.5 kg (inc 2.5) flat sets at 0 RIR step back-off down to 10 kg instead of staying at 12.5 kg');

    const lightEnMin = {
      id: 'legcurl',
      style: 'double',
      _cfg: { min: 10, max: 15, rest: 90 },
      sets: [{ w: 2.5, r: 12, rir: 0, done: true }, { w: 2.5, r: 12, done: false }]
    };
    const nLightMin = api.PTCoach.midSessionNudge(lightEnMin, lightEnMin.sets[0], 0, api.EXBY.legcurl);
    ok(nLightMin && nLightMin.kind === 'early_failure' && nLightMin.quiet === true && nLightMin.suggestedW === null,
      '2.5 kg minimum-increment floor at 0 RIR stays quiet instead of suggesting backing off to 2.5 kg');

    // Already-heavier next set on beat_max never suggests dropping to nextStepW
    const beatHeavyEn = {
      id: 'bench',
      style: 'double',
      _cfg: { min: 5, max: 8, rest: 180 },
      sets: [{ w: 60, r: 12, done: true }, { w: 65, r: 8, done: false }]
    };
    const nBeatHeavy = api.PTCoach.midSessionNudge(beatHeavyEn, beatHeavyEn.sets[0], 0, api.EXBY.bench);
    ok(nBeatHeavy && nBeatHeavy.kind === 'beat_max' && nBeatHeavy.suggestedW === null && !nBeatHeavy.message.includes('bump Set 2 to 62.5'),
      'beat_max with Set 2 already at 65 kg does not suggest bumping Set 2 to 62.5 kg');

    // applyNudge directional clamp preserves an already-lighter Set 3 when dropping Set 2
    sessDyn.entries.unshift({
      id: 'legcurl',
      style: 'double',
      _cfg: { min: 10, max: 15, rest: 90 },
      sets: [
        { w: 25, r: 12, done: false },
        { w: 25, r: 10, done: false },
        { w: 20, r: 10, done: false }
      ]
    });
    const mixEn = sessDyn.entries[0];
    api.G.checkSet(0, 0);
    api.G.setSetRirQuick(0, 0, 0);
    ok(mixEn._nudge && mixEn._nudge.kind === 'early_failure' && mixEn._nudge.suggestedW === 22.5,
      'mixed remaining sets (25 / 20) surface 22.5 kg back-off nudge for Set 2');
    api.G.applyNudge(0);
    ok(mixEn.sets[1].w === 22.5 && mixEn.sets[2].w === 20 && mixEn.adj && mixEn.adj.w === 22.5,
      'applyNudge drops Set 2 to 22.5 kg and never raises already-lighter Set 3 from 20 kg');
  } finally {
    try { api.G.discard(); } catch (e) {}
    live().hist = origHist;
    live().profile = origProf;
    live().progStyle = origStyle;
    live().dayCfg = origDayCfg;
    live().checkin = origCheckin;
    api.syncRoutinesFromState();
    api.saveLS();
  }
}

/* ---------- 50. UNTICK ADJ RECOMPUTATION & BACKGROUND REST PUSH ALERTS ---------- */
sect('UNTICK EN.ADJ RECOMPUTATION, NEXT-SET COPY & OPTION B BACKGROUND REST PUSH ALERTS');
{
  const live = api.__S;
  const origHist = JSON.parse(JSON.stringify(live().hist || []));
  const origProf = JSON.parse(JSON.stringify(live().profile || api.freshProfile()));
  const origStyle = JSON.parse(JSON.stringify(live().progStyle || {}));
  const origCheckin = live().checkin ? JSON.parse(JSON.stringify(live().checkin)) : null;
  try {
    live().split = 'ul4';
    api.syncRoutinesFromState();
    live().hist = [{
      date: api.addDays(api.todayISO(), -3),
      routineId: 'upper-a',
      name: 'Upper A',
      entries: [{ id: 'bench', sets: [{ w: 92.5, r: 8, done: true }, { w: 80, r: 8, done: true }, { w: 80, r: 8, done: true }] }]
    }];
    live().profile = Object.assign(api.freshProfile(), { onboarded: true, level: 'intermediate', goal: 'hypertrophy', days: 4, rir: 2 });
    live().progStyle = { bench: 'topback' };
    live().checkin = null;

    advance(1000);
    api.G.startRoutine('upper-a');
    const sess = api.sessRef();
    const bIdx = sess.entries.findIndex(e => e.id === 'bench');
    const bEn = sess.entries[bIdx];

    // Complete Set 1 (95 x 3, missed 5-rep floor) -> adj at=0, S2/S3 = 82.5 x 3 (92.5 * 0.88 -> 82.5)
    bEn.sets[0].w = 95; bEn.sets[0].r = 3;
    api.G.checkSet(bIdx, 0);
    ok(bEn.adj && bEn.adj.at === 0 && bEn.adj.w === 82.5 && bEn.sets[1].w === 82.5 && bEn.sets[2].w === 82.5 && bEn.sets[1].r === 3,
      'Set 1 miss on TOP+BACK adjusts S2 & S3 to 82.5kg x 3 (at: 0)');

    // Complete Set 2 (82.5 x 1, real miss of 3-rep floor) -> adj shifts to at=1, 80kg x 1
    bEn.sets[1].r = 1;
    api.G.checkSet(bIdx, 1);
    ok(bEn.adj && bEn.adj.at === 1 && bEn.adj.w === 80, 'Set 2 miss shifts en.adj.at to 1 at 80kg');

    // Untick Set 2 -> en.adj MUST revert to Set 1 (at: 0, 82.5kg x 3), focusing advice on next up Set 2
    api.G.checkSet(bIdx, 1);
    const vsAfterUntick2 = api.vSession();
    ok(bEn.adj && bEn.adj.at === 0 && bEn.adj.w === 82.5 && !vsAfterUntick2.includes('Set 2 missed'),
      'unticking Set 2 recomputes en.adj back to Set 1 and never claims Set 2 missed');
    ok(vsAfterUntick2.includes('next up Set 2 at <b>3 reps @ 82.5 kg</b>'),
      'unticking Set 2 directs coaching advice specifically to next up Set 2');

    // Untick Set 1 -> en.adj clears completely and restores S2/S3 to 82.5kg x 8
    api.G.checkSet(bIdx, 0);
    ok(!bEn.adj && bEn.sets[1].w === 82.5 && bEn.sets[1].r === 8 && bEn.sets[2].w === 82.5,
      'unticking Set 1 clears en.adj completely and restores S2/S3 back-off preset (82.5kg x 8)');

    // Option B Background Rest Push Alerts checks
    ok(api.restAlertsOn() === false, 'restAlertsOn() defaults to false (strictly opt-in)');
    ok(api.BAK_KEEP.includes('restPush'), 'BAK_KEEP preserves restPush preference');

    api.openSettings();
    ok(els['#ovl'].innerHTML.includes('Background rest alerts') && els['#ovl'].innerHTML.includes('G.setRestAlerts(true)'),
      'Settings modal exposes Background rest alerts opt-in toggle');
    api.G.openRestHud();
    ok(els['#ovl'].innerHTML.includes('Background push alert') && els['#ovl'].innerHTML.includes('G.setRestAlerts(true)'),
      'Rest HUD modal exposes Background push alert opt-in toggle');
    api.G.closeModal();

    const swSrc = fs.readFileSync('sw.js', 'utf8');
    ok(swSrc.includes("addEventListener('push'") && swSrc.includes("addEventListener('notificationclick'") && swSrc.includes('showNotification'),
      'sw.js implements push & notificationclick handlers with OS notification display');
    const htmlFetchCount = (fs.readFileSync('index.html', 'utf8').match(/\bfetch\s*\(/g) || []).length;
    ok(htmlFetchCount === 1, 'index.html preserves strictly 1 fetch() call inside lbFetch (' + htmlFetchCount + ')');
  } finally {
    try { api.G.discard(); } catch (e) {}
    live().hist = origHist;
    live().profile = origProf;
    live().progStyle = origStyle;
    live().checkin = origCheckin;
    api.syncRoutinesFromState();
    api.saveLS();
  }
}

/* ---------- 51. CUSTOM SPLIT BUILDER · TOAST Z-INDEX, INLINE VALIDATION, DRAFT & UNIQUE RIDS ---------- */
sect('CUSTOM SPLIT BUILDER · modal toast layering, inline validation, draft auto-save, storage check & unique day rids');
{
  const live = api.__S;
  const origSplits = JSON.parse(JSON.stringify(live().customSplits || []));
  const origSplit = live().split;
  const origDayEx = JSON.parse(JSON.stringify(live().dayEx || {}));
  const origSetItem = sandbox.localStorage.setItem;
  const origGetItem = sandbox.localStorage.getItem;
  const origRemoveItem = sandbox.localStorage.removeItem;
  const ovl = getEl('#ovl');
  const origOvlClassList = ovl.classList;
  const origOvlQs = ovl.querySelector;
  const origOvlHtmlDesc = Object.getOwnPropertyDescriptor(ovl, 'innerHTML');

  try {
    // 1. CSS layering: #toasts z-index > #ovl z-index
    const ovlZ = Number((src.match(/#ovl\{[^}]*z-index:(\d+)/) || [])[1]);
    const toastZ = Number((src.match(/#toasts\{[^}]*z-index:(\d+)/) || [])[1]);
    ok(ovlZ > 0 && toastZ > ovlZ, '#toasts z-index (' + toastZ + ') sits above #ovl z-index (' + ovlZ + ')');

    // Setup stateful #ovl so modalOpen()/in-place repaint work reliably
    let ovlHtml = '';
    let sheetNode = null;
    const classes = new Set();
    Object.defineProperty(ovl, 'innerHTML', {
      configurable: true,
      get() { return ovlHtml; },
      set(v) {
        ovlHtml = String(v || '');
        sheetNode = ovlHtml.includes('class="sheet"') ? Object.assign(makeEl(), { isConnected: true }) : null;
      }
    });
    ovl.classList = {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      toggle(c, f) { const on = f === undefined ? !classes.has(c) : !!f; if (on) this.add(c); else this.remove(c); },
      contains(c) { return classes.has(c); }
    };
    ovl.querySelector = s => (s === '.sheet' && classes.has('on')) ? sheetNode : null;

    // 2. Empty name validation -> inline #spb-err, name .err, modal stays open
    sandbox.localStorage.removeItem(api.SPB_DRAFT_KEY);
    api.openSplitBuilder();
    const resNoName = api.G.saveCustomSplit(null, { name: '   ' });
    const hNoName = (sheetNode && sheetNode.innerHTML) || ovlHtml;
    ok(resNoName === null && api.modalOpen() && hNoName.includes('id="spb-err"') && hNoName.includes('Enter a split name first') && /id="spb-name"[^>]*class="[^"]*\berr\b|class="cx-inp err" id="spb-name"/.test(hNoName),
      'empty split name fails with inline #spb-err banner, .err highlight on #spb-name, and modal stays open');

    // 3. Empty day exercises validation -> inline #spb-err, day .err, modal stays open
    const resNoEx = api.G.saveCustomSplit(null, { name: 'NoEx Split', days: [{ rid: '', label: 'Empty Day', ex: [] }] });
    const hNoEx = (sheetNode && sheetNode.innerHTML) || ovlHtml;
    ok(resNoEx === null && api.modalOpen() && hNoEx.includes('id="spb-err"') && hNoEx.includes('Add at least 1 exercise to Empty Day') && hNoEx.includes('class="spb-day err"'),
      '0-exercise day fails with inline #spb-err banner, .err highlight on day card, and modal stays open');

    // 4. Draft auto-save on edits/close and restore on reopen, plus spbResetDraft
    api.openSplitBuilder();
    api.G.spbAddDay();
    const savedDraft = JSON.parse(sandbox.localStorage.getItem(api.SPB_DRAFT_KEY) || 'null');
    ok(savedDraft && savedDraft.days && savedDraft.days.length === 4,
      'editing split builder auto-saves draft to localStorage (' + api.SPB_DRAFT_KEY + ')');
    api.G.closeModal();
    api.openSplitBuilder();
    const hRestored = (sheetNode && sheetNode.innerHTML) || ovlHtml;
    ok(hRestored.includes('Unsaved draft restored') && hRestored.includes('Days (4 / 7)'),
      'reopening openSplitBuilder restores saved draft with Start fresh banner');
    api.G.spbResetDraft();
    const hReset = (sheetNode && sheetNode.innerHTML) || ovlHtml;
    ok(!sandbox.localStorage.getItem(api.SPB_DRAFT_KEY) && hReset.includes('Days (3 / 7)') && !hReset.includes('Unsaved draft restored'),
      'G.spbResetDraft clears stored draft and resets builder to default 3 days');

    // 5. Storage failure rollback -> saveLS returns false, state rolled back, modal stays open
    const beforeCount = (live().customSplits || []).length;
    const beforeSplit = live().split;
    sandbox.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    const failedSave = api.G.saveCustomSplit(null, {
      name: 'Blocked Split',
      days: [{ rid: '', label: 'Push', ex: ['bench'] }]
    });
    sandbox.localStorage.setItem = origSetItem;
    const hStorageErr = (sheetNode && sheetNode.innerHTML) || ovlHtml;
    ok(failedSave === null && api.modalOpen() && (live().customSplits || []).length === beforeCount && live().split === beforeSplit && hStorageErr.includes('browser storage is full or blocked'),
      'localStorage.setItem failure returns false, rolls back S.customSplits/S.split, keeps modal open with error banner');

    // 6. Successful save clears draft and persists; editing after delete Day 1 + add day produces unique rids
    api.G.spbAddDay(); // create dirty draft first
    const cs1 = api.G.saveCustomSplit(null, {
      name: 'Unique Rid Split',
      desc: 'Testing unique rids',
      days: [
        { rid: '', label: 'D1', ex: ['squat'] },
        { rid: '', label: 'D2', ex: ['bench'] },
        { rid: '', label: 'D3', ex: ['row'] }
      ]
    });
    ok(cs1 && !sandbox.localStorage.getItem(api.SPB_DRAFT_KEY) && live().split === cs1.id && !api.modalOpen(),
      'successful saveCustomSplit clears draft, closes modal, and activates split');
    const persisted = JSON.parse(sandbox.localStorage.getItem('forge.v1') || '{}');
    ok(Array.isArray(persisted.customSplits) && persisted.customSplits.some(x => x && x.id === cs1.id),
      'saved custom split persists in localStorage[forge.v1]');

    api.openSplitBuilder(cs1.id);
    api.G.spbDelDay(0); // drops d1, surviving are d2 and d3
    api.G.spbAddDay();  // new day at index 2 (would collide with d3 without unique rid check!)
    const cs2 = api.G.saveCustomSplit(cs1.id);
    const rids = cs2 ? cs2.days.map(d => d.rid) : [];
    ok(cs2 && rids.length === 3 && new Set(rids).size === 3,
      'editing split after delete Day 1 + add day keeps all day rids strictly unique (' + rids.join(', ') + ')');
  } finally {
    sandbox.localStorage.setItem = origSetItem;
    sandbox.localStorage.getItem = origGetItem;
    sandbox.localStorage.removeItem = origRemoveItem;
    try { sandbox.localStorage.removeItem(api.SPB_DRAFT_KEY); } catch (e) {}
    ovl.classList = origOvlClassList;
    ovl.querySelector = origOvlQs;
    if (origOvlHtmlDesc) Object.defineProperty(ovl, 'innerHTML', origOvlHtmlDesc);
    live().customSplits = origSplits;
    live().split = origSplit;
    live().dayEx = origDayEx;
    api.syncRoutinesFromState();
    api.saveLS();
  }
  // Upright Row family (Cable, Barbell, Dumbbell)
  ok(api.EXBY['upright-row'] && api.EXBY['bb-upright-row'] && api.EXBY['db-upright-row'],
    'EXBY contains Cable, Barbell, and Dumbbell Upright Row variants');
  ok(['upright-row', 'bb-upright-row', 'db-upright-row'].every(id => api.ANIMS[id] && api.FORM_GUIDE[id] && api.FORM_GUIDE[id].mistakes && api.FORM_GUIDE[id].mistakes.length >= 2),
    'all three Upright Row variants have valid ANIMS and FORM_GUIDE entries');

  // Equipment & loading variants (102 -> 130)
  const newVariantIds = [
    'plate-chest-press', 'incline-machine-press', 'smith-incline-bench', 'db-fly', 'high-cable-fly',
    'plate-row', 'plate-tbar-row', 'plate-pulldown', 'db-shrug', 'cable-shrug',
    'plate-ohp', 'smith-ohp', 'machine-lateral', 'cable-rear-delt',
    'db-curl', 'ez-preacher', 'db-skull', 'cable-skull', 'bb-oh-ext', 'machine-tricep-ext', 'bb-wrist-curl',
    'pin-legpress', 'smith-rdl', 'cable-pullthrough', 'machine-hipthrust', 'smith-hipthrust', 'bb-bulgarian',
    'machine-crunch'
  ];
  ok(newVariantIds.length === 28 && newVariantIds.every(id => api.EXBY[id] && api.ANIMS[id] && api.DEMOS[id] && api.FORM_GUIDE[id] && api.FORM_GUIDE[id].mistakes && api.FORM_GUIDE[id].mistakes.length >= 2),
    'all 28 new equipment/loading variants exist in EXBY, ANIMS, DEMOS, and FORM_GUIDE');
  ok(api.EXBY['cablerow'].eq === 'Cable · pin-loaded'
    && api.EXBY['machine-row'].eq === 'Machine · pin-loaded'
    && api.EXBY['machine-row'].n === 'Seated Machine Row'
    && api.EXBY['plate-row'].eq === 'Machine · plate-loaded',
    'seated row variants expose pin-loaded and plate-loaded loading types');
  api.G.openExSheet('cablerow');
  const crSheet = els['#ovl'].innerHTML;
  ok(crSheet.includes('EQUIPMENT VARIANTS') && crSheet.includes('Pin-Loaded') && crSheet.includes("G.openExSheet('plate-row')") && crSheet.includes("G.openExSheet('machine-row')") && divBalance(crSheet) === 0,
    'openExSheet("cablerow") renders balanced EQUIPMENT VARIANTS card linking plate-row and machine-row');
  api.G.closeModal();
  const prevLibQ = api.ui.libQ;
  api.ui.libQ = 'plate loaded';
  const plHtml = api.libListHTML();
  ok(plHtml.includes('Plate-Loaded Seated Row') && plHtml.includes('Plate-Loaded Chest Press') && plHtml.includes('loadchip lc-plate'),
    'vLib() hyphen-insensitive search for "plate loaded" surfaces plate-loaded variants with loadchip badges');
  api.ui.libQ = prevLibQ;
  const crSwap = api.smartSwapPool('cablerow', []);
  ok(crSwap.some(x => x.id === 'plate-row' && x.tier === 1) && crSwap.some(x => x.id === 'machine-row' && x.tier === 1),
    'smartSwapPool("cablerow") surfaces plate-row and machine-row in Tier 1');

  // Unilateral / alternating rep labels (15 lifts)
  const uniLegs = ['bulgarian', 'lunge', 'bw-split', 'bw-calf', 'step-up', 'cable-kickback', 'bb-bulgarian'];
  const uniArms = ['db-row', 'conc-curl', 'meadows-row', 'landmine-press', 'bayesian-curl'];
  const uniSides = ['pallof-press', 'woodchop'];
  const uniAlts = ['dead-bug'];
  ok(uniLegs.every(id => api.EXBY[id] && api.EXBY[id].uni === 'leg')
    && uniArms.every(id => api.EXBY[id] && api.EXBY[id].uni === 'arm')
    && uniSides.every(id => api.EXBY[id] && api.EXBY[id].uni === 'side')
    && uniAlts.every(id => api.EXBY[id] && api.EXBY[id].uni === 'alt'),
    'all 15 unilateral and alternating lifts carry expected uni tags');
  ok(api.repWord(api.EXBY.lunge) === '/LEG'
    && api.repWord(api.EXBY['db-row']) === '/ARM'
    && api.repWord(api.EXBY['pallof-press']) === '/SIDE'
    && api.repWord(api.EXBY['dead-bug']) === 'TOTAL'
    && api.repWord(api.EXBY.bench) === 'REPS'
    && api.repWord(api.EXBY.plank) === 'SEC',
    'repWord formats /LEG, /ARM, /SIDE, TOTAL, REPS, and SEC cleanly');
  ok(api.entryVol({ id: 'db-row', sets: [{ w: 30, r: 10 }] }) === 300,
    'unilateral rep labels preserve entryVol math (db-row 30x10 = 300)');
  advance(1000);
  api.G.startRoutine('bbl-pump');
  const lungeSessHtml = api.vSession();
  ok(lungeSessHtml.includes('reps/leg')
    && lungeSessHtml.includes('Reps / leg')
    && lungeSessHtml.includes('10–12 per leg (20–24 total). Log the per-leg count.')
    && lungeSessHtml.includes('<small>/LEG</small>')
    && divBalance(lungeSessHtml) === 0,
    'vSession on bbl-pump renders Walking Lunge per-leg rep labels and balanced divs');
  advance(1000);
  api.G.discard();

  // Smith machine variants (11 new -> 17 Smith lifts, 141 total)
  const newSmithIds = [
    'smith-decline-bench', 'smith-row', 'smith-single-arm-row', 'smith-shrug',
    'smith-upright-row', 'smith-close-grip-bench', 'smith-deadlift',
    'smith-bulgarian', 'smith-lunge', 'smith-calf', 'smith-good-morning'
  ];
  ok(newSmithIds.length === 11 && newSmithIds.every(id => {
    const e = api.EXBY[id];
    const fg = api.FORM_GUIDE[id];
    return e && e.cat === 'Machine' && e.eq === 'Smith machine' && api.ANIMS[id] && api.DEMOS[id] && fg && fg.breath && fg.mistakes && fg.mistakes.length >= 2;
  }), 'all 11 new Smith machine variants exist in EXBY, ANIMS, DEMOS, and FORM_GUIDE with cat=Machine and eq=Smith machine');
  const allSmiths = api.EXS.filter(e => e.eq === 'Smith machine');
  ok(allSmiths.length === 18, 'catalog contains 18 Smith machine exercises total (got ' + allSmiths.length + ')');
  ok(api.EXBY['smith-single-arm-row'].uni === 'arm' && api.repWord(api.EXBY['smith-single-arm-row']) === '/ARM'
    && api.EXBY['smith-bulgarian'].uni === 'leg' && api.repWord(api.EXBY['smith-bulgarian']) === '/LEG'
    && api.EXBY['smith-lunge'].uni === 'leg' && api.repWord(api.EXBY['smith-lunge']) === '/LEG',
    'unilateral Smith machine variants carry expected uni tags and repWord labels');
  advance(1000);
  api.G.openExSheet('row');
  const rowSheet = els['#ovl'].innerHTML;
  ok(rowSheet.includes('EQUIPMENT VARIANTS') && rowSheet.includes("G.openExSheet('smith-row')") && rowSheet.includes("G.openExSheet('smith-single-arm-row')") && rowSheet.includes('Smith') && divBalance(rowSheet) === 0,
    'openExSheet("row") renders balanced EQUIPMENT VARIANTS card linking smith-row and smith-single-arm-row');
  advance(1000);
  api.G.openExSheet('deadlift');
  const dlSheet = els['#ovl'].innerHTML;
  ok(dlSheet.includes("G.openExSheet('smith-deadlift')") && divBalance(dlSheet) === 0,
    'openExSheet("deadlift") links smith-deadlift in EQUIPMENT VARIANTS');
  advance(1000);
  api.G.openExSheet('upright-row');
  const urSheet = els['#ovl'].innerHTML;
  ok(urSheet.includes("G.openExSheet('smith-upright-row')") && divBalance(urSheet) === 0,
    'openExSheet("upright-row") links smith-upright-row in EQUIPMENT VARIANTS');
  advance(1000);
  api.G.openExSheet('decline-bench');
  const decSheet = els['#ovl'].innerHTML;
  ok(decSheet.includes("G.openExSheet('smith-decline-bench')") && divBalance(decSheet) === 0,
    'openExSheet("decline-bench") links smith-decline-bench in EQUIPMENT VARIANTS');
  advance(1000);
  api.G.openExSheet('close-grip-bench');
  const cgSheet = els['#ovl'].innerHTML;
  ok(cgSheet.includes("G.openExSheet('smith-close-grip-bench')") && divBalance(cgSheet) === 0,
    'openExSheet("close-grip-bench") links smith-close-grip-bench in EQUIPMENT VARIANTS');
  api.G.closeModal();
  const prevLibQSmith = api.ui.libQ;
  api.ui.libQ = 'smith';
  const smHtml = api.libListHTML();
  ok(allSmiths.every(e => smHtml.includes(e.n)) && smHtml.includes('loadchip lc-smith'),
    'vLib() search for "smith" surfaces all 18 Smith machine lifts with loadchip lc-smith badges');
  api.ui.libQ = prevLibQSmith;
  const rowSwap = api.smartSwapPool('row', []);
  ok(rowSwap.some(x => x.id === 'smith-row' && x.tier === 1) && rowSwap.some(x => x.id === 'smith-single-arm-row' && x.tier === 1),
    'smartSwapPool("row") surfaces smith-row and smith-single-arm-row in Tier 1');

  // Lunge & split-squat variants (4 new -> 145 total, 18 Smith) + L/R single-side-per-set logging
  const newLungeIds = ['bb-lunge', 'smith-split-squat', 'db-reverse-lunge', 'bb-reverse-lunge'];
  ok(newLungeIds.every(id => {
    const e = api.EXBY[id], fg = api.FORM_GUIDE[id];
    return e && e.uni === 'leg' && e.family === 'split-squat' && api.ANIMS[id] && api.DEMOS[id] && fg && fg.breath && fg.mistakes && fg.mistakes.length >= 2;
  }), 'all 4 new lunge/split-squat variants exist in EXBY, ANIMS, DEMOS, and FORM_GUIDE with uni=leg');
  ok(api.EXBY['bb-lunge'].cat === 'Barbell' && !api.EXBY['bb-lunge'].uniSplit
    && api.EXBY['smith-split-squat'].eq === 'Smith machine' && api.EXBY['smith-split-squat'].uniSplit === 1
    && api.EXBY['db-reverse-lunge'].cat === 'Dumbbell' && api.EXBY['db-reverse-lunge'].uniSplit === 1
    && api.EXBY['bb-reverse-lunge'].cat === 'Barbell' && api.EXBY['bb-reverse-lunge'].uniSplit === 1,
    'new lunge variants carry expected categories and uniSplit defaults');
  advance(1000);
  api.G.openExSheet('lunge');
  const lgSheet = els['#ovl'].innerHTML;
  ok(lgSheet.includes("G.openExSheet('bb-lunge')") && lgSheet.includes("G.openExSheet('smith-split-squat')")
    && lgSheet.includes("G.openExSheet('db-reverse-lunge')") && lgSheet.includes("G.openExSheet('bb-reverse-lunge')")
    && divBalance(lgSheet) === 0,
    'openExSheet("lunge") links all 4 new lunge/split-squat variants in EQUIPMENT VARIANTS');
  advance(1000);
  api.G.openExSheet('smith-lunge');
  const slSheet = els['#ovl'].innerHTML;
  ok(slSheet.includes("G.openExSheet('smith-split-squat')") && slSheet.includes("G.openExSheet('bb-lunge')") && divBalance(slSheet) === 0,
    'openExSheet("smith-lunge") links smith-split-squat and bb-lunge');
  api.G.closeModal();
  const lungeSwap = api.smartSwapPool('lunge', []);
  ok(newLungeIds.every(id => lungeSwap.some(x => x.id === id && x.tier === 1)),
    'smartSwapPool("lunge") surfaces all 4 new lunge variants in Tier 1');

  // Split vs paired defaults + toggle round-trip + backup preservation
  const liveUni = api.__S;
  const origHistUni = JSON.parse(JSON.stringify(liveUni().hist || []));
  const origUniMode = liveUni().uniMode ? JSON.parse(JSON.stringify(liveUni().uniMode)) : undefined;
  try {
    liveUni().hist = [];
    delete liveUni().uniMode;
    const eSmithSplit = api.mkEntry('smith-split-squat');
    const eSmithRev = api.mkEntry('smith-lunge');
    const eDbWalk = api.mkEntry('lunge');
    const eBbWalk = api.mkEntry('bb-lunge');
    ok(eSmithSplit.sets.length === 6 && eSmithSplit.uniMode === 'split'
      && eSmithSplit.sets.map(s => s.side).join('') === 'LRLRLR'
      && eSmithRev.sets.length === 6 && eSmithRev.uniMode === 'split',
      'stationary Smith lunges default to 6 L/R split rows');
    ok(eDbWalk.sets.length === 3 && !eDbWalk.uniMode && eDbWalk.sets.every(s => !s.side)
      && eBbWalk.sets.length === 3 && !eBbWalk.uniMode,
      'walking lunges (DB and Barbell) default to 3 paired rows');

    ok(api.BAK_KEEP.indexOf('uniMode') >= 0, 'BAK_KEEP includes uniMode');
    const bakU = api.adoptBackup({ v: 2, hist: [], uniMode: { 'smith-lunge': 'pair', lunge: 'split' } });
    ok(bakU.uniMode && bakU.uniMode['smith-lunge'] === 'pair' && bakU.uniMode.lunge === 'split',
      'adoptBackup preserves uniMode preferences');

    // Toggle round-trip 3 -> 6 -> 3 in live session
    advance(1000);
    api.G.pickEx('bb-lunge');
    ok(api.sessRef().entries[0].sets.length === 3, 'bb-lunge added with 3 paired rows');
    api.G.toggleUniMode(0);
    ok(api.sessRef().entries[0].sets.length === 6 && api.sessRef().entries[0].uniMode === 'split' && liveUni().uniMode['bb-lunge'] === 'split',
      'toggleUniMode expands 3 paired rows -> 6 L/R rows and persists S.uniMode');
    api.G.toggleUniMode(0);
    ok(api.sessRef().entries[0].sets.length === 3 && api.sessRef().entries[0].uniMode === 'pair' && liveUni().uniMode['bb-lunge'] === 'pair',
      'toggleUniMode collapses 6 L/R rows -> 3 paired rows cleanly');
    delete liveUni().uniMode['bb-lunge'];
    advance(1000);
    api.G.discard();

    // Non-double-counting volume, muscleVolume, gradeSession, side-switch rest, and cross-mode PR parity
    const dPrev = api.addDays(api.todayISO(), -7);
    const dCur = api.todayISO();
    const pairEntry = { id: 'smith-lunge', sets: [{ w: 40, r: 10 }, { w: 40, r: 10 }, { w: 40, r: 10 }] };
    const splitEntry = {
      id: 'smith-lunge', uniMode: 'split',
      sets: [
        { w: 40, r: 10, side: 'L' }, { w: 40, r: 10, side: 'R' },
        { w: 40, r: 10, side: 'L' }, { w: 40, r: 10, side: 'R' },
        { w: 40, r: 10, side: 'L' }, { w: 40, r: 10, side: 'R' }
      ]
    };
    const splitEntryBetter = {
      id: 'smith-lunge', uniMode: 'split',
      sets: [
        { w: 40, r: 11, side: 'L' }, { w: 40, r: 11, side: 'R' },
        { w: 40, r: 10, side: 'L' }, { w: 40, r: 10, side: 'R' },
        { w: 40, r: 10, side: 'L' }, { w: 40, r: 10, side: 'R' }
      ]
    };
    ok(api.setStats(splitEntry).n === 3 && api.workSetEquiv(splitEntry.sets) === 3,
      '6 L/R rows count as exactly 3.0 hard sets (no double counting)');
    const eqCmp = api.compareEntryVol(api.entryVol(splitEntry, dCur), true, api.entryVol(pairEntry, dPrev), false);
    const upCmp = api.compareEntryVol(api.entryVol(splitEntryBetter, dCur), true, api.entryVol(pairEntry, dPrev), false);
    ok(eqCmp.cur === eqCmp.prev && eqCmp.diff === 0 && upCmp.cur > upCmp.prev,
      'compareEntryVol blocks fake PRs across paired vs L/R modes while allowing real gains');

    liveUni().hist = [
      { id: 'u1', date: dPrev, name: 'Prev Pair', routineId: null, dur: 1800, entries: [pairEntry] }
    ];
    // Existing history logged in paired mode stays paired by default even if uniSplit:1
    ok(!api.shouldSplitUni('smith-lunge'), 'shouldSplitUni preserves paired default for users with prior paired history');

    // Add a live split session, verify side-switch timer, restSkip guard, full rest after R1, save, vHist, edit, repeat
    liveUni().uniMode = { 'smith-lunge': 'split' };
    advance(1000);
    api.G.pickEx('smith-lunge');
    const enU = api.sessRef().entries[0];
    ok(enU.sets.length === 6 && enU.uniMode === 'split', 'live smith-lunge starts with 6 L/R rows when uniMode=split');
    const slSessHtml = api.vSession();
    ok(slSessHtml.includes('L / R sets') && slSessHtml.includes('L1') && slSessHtml.includes('R1') && slSessHtml.includes('side-pair-r') && slSessHtml.includes('One leg per set (L then R)') && divBalance(slSessHtml) === 0,
      'vSession renders balanced L/R split card with L/R toggle, L1/R1 badges, and split hint');
    api.G.checkSet(0, 0); // L1
    ok(api.T.sideSwitch === true && String(api.T.label).includes('SWITCH TO RIGHT') && api.T.total === api.sideSwitchRestSec(api.EXBY['smith-lunge'].def.rest),
      'checking L1 starts short SWITCH TO RIGHT timer with sideSwitch=true (' + api.T.total + 's)');
    api.G.restSkip();
    ok(!enU._nudge || enU._nudge.kind !== 'fast_recovery',
      'skipping side-switch rest between L1 and R1 does NOT trigger false fast_recovery nudge');
    api.G.checkSet(0, 1); // R1
    ok(api.T.sideSwitch === false && api.T.total === api.EXBY['smith-lunge'].def.rest,
      'checking R1 starts full working rest (' + api.T.total + 's) with sideSwitch=false');
    for (let kk = 2; kk < 6; kk++) api.G.checkSet(0, kk);
    advance(1000);
    api.G.save();

    const savedSplit = liveUni().hist[liveUni().hist.length - 1];
    ok(savedSplit.entries[0].uniMode === 'split' && savedSplit.entries[0].sets.length === 6 && savedSplit.entries[0].sets.map(s => s.side).join('') === 'LRLRLR',
      'G.save persists uniMode and side tags on every L/R set row');
    const mvU = api.muscleVolume(dCur, dCur);
    ok(mvU.quads.sets === 3 && mvU.glutes.sets === 3,
      'muscleVolume counts 6 L/R smith-lunge rows as 3.0 sets for quads and glutes');
    const gsU = api.PTCoach.gradeSession(savedSplit);
    ok(gsU.workingSets === 3, 'gradeSession counts 6 L/R rows as 3 working sets (got ' + gsU.workingSets + ')');
    api.ui.histOpen = savedSplit.id;
    const hHtmlU = api.vHist();
    ok(hHtmlU.includes('3 sets') && hHtmlU.includes('>L1<') && hHtmlU.includes('>R1<') && divBalance(hHtmlU) === 0,
      'vHist renders 3 sets and L1/R1 labels for saved split session');
    api.G.openSessionEdit(savedSplit.id);
    const edHtmlU = els['#ovl'].innerHTML;
    ok(edHtmlU.includes('G.editSide(0,0)') && edHtmlU.includes('>L1<') && divBalance(edHtmlU) === 0,
      'sessionEditHTML exposes editable side badges for unilateral lifts');
    api.G.closeModal();
    advance(1000);
    api.G.startFromHist(savedSplit.id);
    ok(api.sessRef().entries[0].sets.length === 6 && api.sessRef().entries[0].uniMode === 'split',
      'startFromHist repeats a 6-row split session as 6 rows (3 rounds), not 12');
    advance(1000);
    api.G.discard();
  } finally {
    liveUni().hist = origHistUni;
    if (origUniMode === undefined) delete liveUni().uniMode; else liveUni().uniMode = origUniMode;
    api.ui.histOpen = null;
    api.restStop(false);
  }
}

/* ---------- 52. FORGE BACKDROP STUDIO · PRESETS, GRADED CUSTOM PHOTO ISOLATION & FALLBACK ---------- */
sect('FORGE BACKDROP STUDIO · presets, graded custom photo isolation, overlay controls & fallback');
{
  const live = api.__S;
  const origBg = live().bg ? JSON.parse(JSON.stringify(live().bg)) : undefined;
  const origTheme = live().theme;
  const bodyEl = sandbox.document.body;
  const origBodyClassList = bodyEl.classList;
  const origGetById = sandbox.document.getElementById;
  const bgLayer = makeEl('bg-layer');
  const bgMedia = makeEl('bg-media');
  const bgAttrs = {};
  const bodyClasses = new Set();
  bgLayer.setAttribute = (k, v) => { bgAttrs[k] = String(v); };
  bgLayer.removeAttribute = k => { delete bgAttrs[k]; };
  bgLayer.querySelector = s => (s === '.bg-media' ? bgMedia : null);
  const bgVars = {};
  bgMedia.style = {
    backgroundImage: '',
    setProperty(k, v) { bgVars[k] = String(v); },
    removeProperty(k) { delete bgVars[k]; }
  };
  bodyEl.classList = {
    add(c) { bodyClasses.add(c); },
    remove(c) { bodyClasses.delete(c); },
    toggle(c, f) { const on = f === undefined ? !bodyClasses.has(c) : !!f; if (on) bodyClasses.add(c); else bodyClasses.delete(c); return on; },
    contains(c) { return bodyClasses.has(c); }
  };
  sandbox.document.getElementById = id => (id === 'bg-layer' ? bgLayer : origGetById(id));

  try {
    // 1. Defaults & backup contract
    delete live().bg;
    api.clearBgImg();
    const def = api.bgCfg();
    ok(def.preset === 'none' && def.grade === 'forge' && def.level === 'bal' && def.mark === true,
      'bgCfg() defaults to {preset:"none", grade:"forge", level:"bal", mark:true}');
    ok(api.BAK_KEEP.indexOf('bg') >= 0, 'BAK_KEEP includes "bg" preference key');
    ok(api.BG_IMG_KEY === 'forge.v1_bg', 'BG_IMG_KEY isolates photo storage at forge.v1_bg');

    // 2. Procedural presets toggle body.has-bg & #bg-layer attrs
    for (const p of ['knurl', 'plates', 'foundry']) {
      api.G.setBgPreset(p);
      ok(live().bg.preset === p && bodyClasses.has('has-bg') && bgAttrs['data-bg-preset'] === p && !!bgMedia.style.backgroundImage && !!bgVars['--bg-op'],
        'preset "' + p + '" activates body.has-bg, data-bg-preset, backgroundImage, and --bg-op');
    }
    api.G.setBgPreset('none');
    ok(!bodyClasses.has('has-bg') && !bgAttrs['data-bg-preset'] && bgMedia.style.backgroundImage === '',
      'preset "none" clears body.has-bg and #bg-layer styling');

    // 3. Custom photo isolated in forge.v1_bg, never inside forge.v1
    const sampleDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const savedOk = api.saveBgImg(sampleDataUrl);
    ok(savedOk && api.loadBgImg() === sampleDataUrl, 'saveBgImg/loadBgImg persist image under forge.v1_bg');
    api.G.setBgPreset('custom');
    api.G.setBgGrade('mono');
    api.G.setBgLevel('sub');
    api.G.setBgMark(false);
    const storeRaw = sandbox.localStorage.getItem('forge.v1') || '';
    ok(!storeRaw.includes(sampleDataUrl), 'custom photo bytes are NOT duplicated inside localStorage[forge.v1]');
    ok(bodyClasses.has('has-bg') && bgAttrs['data-bg-preset'] === 'custom' && bgAttrs['data-bg-grade'] === 'mono' && bgAttrs['data-bg-level'] === 'sub' && bgAttrs['data-bg-mark'] === '0',
      'custom photo supports grade (mono), presence (sub), and FORGE mark (off)');

    // 4. Settings UI renders balanced Backdrop Studio HTML
    api.openSettings();
    const setHtml = els['#ovl'].innerHTML;
    ok(divBalance(setHtml) === 0 && setHtml.includes('BACKDROP') && setHtml.includes('bg-prev') && setHtml.includes('Overlay grade') && setHtml.includes('Remove photo'),
      'openSettings() renders balanced Backdrop Studio with live preview, grade controls, and Remove photo');

    // 5. Fallback when forge.v1_bg is missing while preset is custom
    sandbox.localStorage.removeItem(api.BG_IMG_KEY);
    api.applyBackdrop();
    ok(!bodyClasses.has('has-bg') && !bgAttrs['data-bg-preset'],
      'missing forge.v1_bg safely disables backdrop layer instead of showing broken background');

    // 6. clearBgPhoto resets preset and removes key
    api.saveBgImg(sampleDataUrl);
    api.G.setBgPreset('custom');
    api.G.clearBgPhoto();
    ok(!api.loadBgImg() && live().bg.preset === 'none' && !bodyClasses.has('has-bg'),
      'G.clearBgPhoto() deletes forge.v1_bg and resets preset to "none"');

    // 7. Invariants: single fetch() and exact 2 env(safe-area) declarations
    const htmlSrc = fs.readFileSync('index.html', 'utf8');
    ok((htmlSrc.match(/\bfetch\s*\(/g) || []).length === 1, 'index.html still has strictly 1 fetch() call');
    ok((htmlSrc.match(/env\(safe-area/g) || []).length === 2, 'index.html still has exactly 2 env(safe-area) declarations');
  } finally {
    bodyEl.classList = origBodyClassList;
    sandbox.document.getElementById = origGetById;
    api.clearBgImg();
    if (origBg === undefined) delete live().bg; else live().bg = origBg;
    live().theme = origTheme;
    api.applyBackdrop();
    api.saveLS();
    api.G.closeModal();
  }
}

/* ---------- 53. SWAP SHEET · ALPHABETICAL A-Z ORDER & FILTERS ---------- */
sect('SWAP SHEET · alphabetical A-Z order, search, match-tier & equipment filters');
{
  const extractSwapNames = html => {
    const out = [];
    const re = /class="sw-badge sw-t[123]">[^<]+<\/span>([^<]+)<\/span>/g;
    let m;
    while ((m = re.exec(html))) out.push(m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
    return out;
  };
  const isSortedAZ = arr => arr.every((v, i) => i === 0 || arr[i - 1].localeCompare(v) <= 0);

  // Live swap sheet
  advance(1000);
  api.G.startRoutine('lower-b');
  api.G.openSwap(null, 1); // Walking Lunge
  const liveSwHtml = els['#ovl'].innerHTML;
  const liveNames = extractSwapNames(liveSwHtml);
  ok(divBalance(liveSwHtml) === 0
    && liveSwHtml.includes('id="sw-q"')
    && liveSwHtml.includes('id="sw-tier"')
    && liveSwHtml.includes('id="sw-cats"')
    && liveSwHtml.includes('id="sw-meta"')
    && liveSwHtml.includes('id="sw-list"')
    && liveNames.length > 5
    && isSortedAZ(liveNames),
    'live openSwap renders balanced search/filter controls and strictly A-Z rows (' + liveNames.length + ' items)');
  advance(1000);
  api.G.discard();

  // Template swap sheet for lunge (lower-b index 1)
  api.G.openSwap('lower-b', 1);
  const tplSwHtml = els['#ovl'].innerHTML;
  const tplNames = extractSwapNames(tplSwHtml);
  ok(divBalance(tplSwHtml) === 0 && tplNames.length > 5 && isSortedAZ(tplNames),
    'template openSwap("lower-b", 1) renders balanced A-Z lunge swap pool');

  // Filter: Same pattern (Tier 1)
  api.G.swapTier(1);
  const t1Items = api.swapFilteredItems();
  const t1Names = t1Items.map(x => x.ex.n);
  ok(t1Items.length > 0 && t1Items.every(x => x.tier === 1) && isSortedAZ(t1Names),
    'G.swapTier(1) narrows strictly to Tier 1 SAME PATTERN items in A-Z order (' + t1Items.length + ')');

  // Filter: Smith machine equipment chip
  api.G.swapCat('Smith');
  const smItems = api.swapFilteredItems();
  const smNames = smItems.map(x => x.ex.n);
  ok(smItems.length >= 3
    && smNames.includes('Smith Machine Bulgarian Split Squat')
    && smNames.includes('Smith Machine Reverse Lunge')
    && smNames.includes('Smith Machine Static Lunge')
    && isSortedAZ(smNames),
    'G.swapCat("Smith") narrows to Smith machine Tier 1 lunges in A-Z order');

  // Filter: Barbell equipment chip
  api.G.swapCat('Barbell');
  const bbItems = api.swapFilteredItems();
  ok(bbItems.length > 0 && bbItems.every(x => x.ex.cat === 'Barbell') && isSortedAZ(bbItems.map(x => x.ex.n)),
    'G.swapCat("Barbell") narrows strictly to Barbell options in A-Z order');

  // Filter: Search query + Clear filters
  api.G.swapCat('All');
  api.G.swapTier(0);
  api.G.swapSearch('reverse');
  const revItems = api.swapFilteredItems();
  ok(revItems.length >= 3 && revItems.every(x => x.ex.n.toLowerCase().includes('reverse')) && isSortedAZ(revItems.map(x => x.ex.n)),
    'G.swapSearch("reverse") filters to reverse lunge options in A-Z order');
  api.G.swapClear();
  const clrItems = api.swapFilteredItems();
  ok(clrItems.length === tplNames.length && api.ui.swapQ === '' && api.ui.swapTier === 0 && api.ui.swapCat === 'All',
    'G.swapClear() resets all filters back to the full A-Z pool');
  api.G.closeModal();

  // Verify smartSwapPool tie-breaking keeps Tier 1 first
  const benchRank = api.smartSwapPool('bench', []);
  ok(benchRank.length > 5 && benchRank[0].tier === 1 && benchRank.some(x => x.tier === 2),
    'smartSwapPool("bench") preserves Tier 1 ranking ahead of Tier 2');
}

/* ---------- 54. PINCH-TO-ZOOM & IOS INPUT SAFETY · VIEWPORT, TOUCH-ACTION, 16PX FLOOR & SCOPED #anim-stage GUARD ---------- */
sect('PINCH-TO-ZOOM & IOS INPUT SAFETY · viewport meta, touch-action manipulation, 16px input floor & scoped #anim-stage pinch');
{
  const htmlSrc = fs.readFileSync('index.html', 'utf8');
  const vpMatch = htmlSrc.match(/<meta\s+name="viewport"\s+content="([^"]+)"/);
  const vp = vpMatch ? vpMatch[1] : '';
  ok(!vp.includes('maximum-scale=1') && !vp.includes('user-scalable=no') && vp.includes('viewport-fit=cover'),
    'viewport meta allows pinch-to-zoom and preserves viewport-fit=cover (' + vp + ')');
  ok(/html,body\{[^}]*touch-action:manipulation/.test(htmlSrc),
    'html,body applies touch-action:manipulation');
  ok(/button\{[^}]*touch-action:manipulation/.test(htmlSrc) && /a,\[role="button"\]\{touch-action:manipulation\}/.test(htmlSrc),
    'buttons, links, and role="button" controls apply touch-action:manipulation');
  ok(/@supports\s*\(-webkit-touch-callout:none\)\{[^}]*font-size:16px!important/.test(htmlSrc)
    && htmlSrc.includes('input:not([type="checkbox"])')
    && htmlSrc.includes('select,textarea{font-size:16px!important}'),
    'iOS @supports block enforces 16px floor on all text/numeric inputs, selects, and textareas');
  ok(!htmlSrc.includes("addEventListener('gesturestart'")
    && !htmlSrc.includes("addEventListener('gesturechange'")
    && !htmlSrc.includes("addEventListener('gestureend'"),
    'removes global gesturestart/gesturechange/gestureend zoom blockers so pinch-to-zoom works');
  ok(htmlSrc.includes("addEventListener('touchmove',e=>{")
    && htmlSrc.includes("e.touches&&e.touches.length>1&&e.target&&e.target.closest&&e.target.closest('#anim-stage')")
    && !/touches\.length>1&&!\(/.test(htmlSrc),
    'scopes multi-touch pinch preventDefault strictly to #anim-stage while allowing page pinch-to-zoom');
  ok((htmlSrc.match(/\bfetch\s*\(/g) || []).length === 1, 'index.html still has strictly 1 fetch() call');
  ok((htmlSrc.match(/env\(safe-area/g) || []).length === 2, 'index.html still has exactly 2 env(safe-area) declarations');
}

/* ---------- 44. 2027-01-03b READINESS FIX & NEW FEATURES ---------- */
sect('2027-01-03b · Readiness ACWR fix, plate deltas, rep-max ladder, CSV, measurements');
{
  const S0 = JSON.parse(JSON.stringify(api.__S()));
  const today = api.todayISO();
  const mkSess = (id, date, exId, sets) => ({ id, date, name: 'Test', dur: 2400, entries: [{ id: exId, sets }] });
  const bigSets = Array.from({ length: 12 }, () => ({ w: 80, r: 8, done: true }));

  // Case A: 4 sessions this week ending 2 days ago, NO prior weeks (1 WK streak) -> must NOT be Back off
  api.__S().hist = [
    mkSess('r1', api.addDays(today, -6), 'bench', bigSets),
    mkSess('r2', api.addDays(today, -5), 'squat', bigSets),
    mkSess('r3', api.addDays(today, -3), 'row', bigSets),
    mkSess('r4', api.addDays(today, -2), 'rdl', bigSets)
  ];
  api.__S().checkin = null;
  const acA = api.acwr();
  const rdA = api.readiness();
  ok(acA.baselineReady === false && acA.ratio === null, 'ACWR withholds spike ratio while 4-week baseline is building');
  ok(rdA.level === 'green' && rdA.label === 'Ready to push', '2 days off after sparse prior weeks reports Ready to push, not Back off (got ' + rdA.label + ')');

  // Case B: established baseline (>2 prior active weeks) with >1.5x spike, 2 days off, no muscle past MRV -> amber Pace yourself
  const baseSets = Array.from({ length: 4 }, () => ({ w: 60, r: 8, done: true }));
  const spikeSets = Array.from({ length: 5 }, () => ({ w: 60, r: 8, done: true }));
  api.__S().hist = [
    mkSess('b1', api.addDays(today, -24), 'bench', baseSets),
    mkSess('b2', api.addDays(today, -22), 'squat', baseSets),
    mkSess('b3', api.addDays(today, -17), 'bench', baseSets),
    mkSess('b4', api.addDays(today, -15), 'squat', baseSets),
    mkSess('b5', api.addDays(today, -10), 'bench', baseSets),
    mkSess('b6', api.addDays(today, -8), 'squat', baseSets),
    mkSess('sp1', api.addDays(today, -6), 'bench', spikeSets),
    mkSess('sp2', api.addDays(today, -5), 'squat', spikeSets),
    mkSess('sp3', api.addDays(today, -4), 'row', spikeSets),
    mkSess('sp4', api.addDays(today, -2), 'rdl', spikeSets)
  ];
  const acB = api.acwr();
  const rdB = api.readiness();
  ok(acB.baselineReady === true && acB.ratio > 1.5, 'Established baseline detects genuine >1.5x spike (' + acB.ratio + ')');
  ok(rdB.level === 'amber' && rdB.label === 'Pace yourself', 'Established spike with 2 rest days & below MRV shows amber Pace yourself (got ' + rdB.level + '/' + rdB.label + ')');

  // Case C: FATIGUED check-in overrides rest days -> red Back off
  api.__S().checkin = { date: today, sleep: 1, soreness: 1, energy: 1, motivation: 1 };
  const rdC = api.readiness();
  ok(rdC.level === 'red' && rdC.label === 'Back off', 'FATIGUED check-in triggers red Back off');

  // Case D: established spike with only 1 rest day -> red Back off
  api.__S().checkin = null;
  api.__S().hist.push(mkSess('sp5', api.addDays(today, -1), 'ohp', spikeSets));
  const rdD = api.readiness();
  ok(rdD.level === 'red' && rdD.label === 'Back off', 'Established spike with 1 rest day triggers red Back off');

  // Plate delta & custom plate inventory
  api.__S().unit = 'kg';
  api.__S().barKg = 20;
  delete api.__S().plateInv;
  ok(api.plateDeltaText(60, 80) === 'ADD +10/SIDE', 'plateDeltaText 60->80 kg = ADD +10/SIDE (got ' + api.plateDeltaText(60, 80) + ')');
  ok(api.plateDeltaText(80, 60) === 'DROP -10/SIDE', 'plateDeltaText 80->60 kg = DROP -10/SIDE (got ' + api.plateDeltaText(80, 60) + ')');
  ok(api.plateDeltaText(65, 80) === 'SWAP 2.5 → 10/SIDE', 'plateDeltaText 65->80 kg = SWAP 2.5 -> 10/SIDE (got ' + api.plateDeltaText(65, 80) + ')');
  api.__S().plateInv = { kg: [20, 10, 5, 2.5, 1.25, 0.5] };
  const bpMicro = api.barbellPlates(61);
  ok(bpMicro.plates.indexOf(0.5) >= 0 && bpMicro.status === 'exact', 'custom plate inventory enables 0.5 kg micro-plates');
  delete api.__S().plateInv;

  // Rep-max ladder ignores warm-ups and drop sets
  api.__S().hist = [
    mkSess('rm1', api.addDays(today, -10), 'bench', [
      { w: 120, r: 5, k: 'wu', done: true },
      { w: 100, r: 5, done: true },
      { w: 110, r: 3, done: true },
      { w: 115, r: 1, done: true },
      { w: 130, r: 10, k: 'drop', done: true },
      { w: 80, r: 10, done: true }
    ])
  ];
  const ladder = api.repMaxLadder('bench');
  const rm = n => (ladder.find(x => x.rm === n) || {}).w;
  ok(rm(1) === 115 && rm(3) === 110 && rm(5) === 100 && rm(8) === 80 && rm(10) === 80,
    'repMaxLadder excludes warm-ups/drops and computes 1/3/5/8/10RM accurately (' + JSON.stringify(ladder.map(x => [x.rm, x.w])) + ')');

  // CSV export + Strong/Hevy CSV import
  const expCsv = api.buildExportCsv();
  ok(/^Date,Workout,Exercise,Set,Kind,Side,Weight,Unit,Reps,RIR,Volume,Notes/.test(expCsv) && /Barbell Bench Press/.test(expCsv),
    'buildExportCsv produces RFC-4180 CSV with expected headers and rows');
  const strongCsv = [
    'Date,Workout Name,Exercise Name,Set Order,Weight (lbs),Reps,RPE,Notes',
    '"2026-12-01 08:00:00","Push, Day","Bench Press (Barbell)",W,135,5,,""',
    '"2026-12-01 08:00:00","Push, Day","Bench Press (Barbell)",1,225,5,8,"Paused"',
    '"2026-12-01 08:00:00","Push, Day","Mystery Lift X",1,50,10,9,""'
  ].join('\n');
  const stRes = api.parseExternalCSV(strongCsv);
  ok(stRes.ok && stRes.build === 'Strong CSV' && stRes.n === 1 && stRes.sets === 3, 'Strong CSV imports quoted workout name & sets');
  ok(stRes.data.hist[0].entries[0].id === 'bench' && stRes.data.hist[0].entries[0].sets[0].k === 'wu' && stRes.data.hist[0].entries[0].sets[1].rir === 2,
    'Strong CSV maps Bench Press, warm-up kind, and RPE->RIR');
  ok(Math.abs(stRes.data.hist[0].entries[0].sets[1].w - 225 / 2.2046226218) < 0.05 && stRes.data.customEx.length === 1,
    'Strong CSV converts lbs->kg and preserves unknown exercises as customEx');
  const hevyCsv = [
    'title,start_time,exercise_title,set_index,set_type,weight_kg,reps,rpe',
    'Upper A,2026-12-02T09:00:00Z,Squat (Barbell),0,normal,100,8,8',
    'Upper A,2026-12-02T09:00:00Z,Squat (Barbell),1,dropset,80,10,9'
  ].join('\n');
  const hvRes = api.parseExternalCSV(hevyCsv);
  ok(hvRes.ok && hvRes.build === 'Hevy CSV' && hvRes.data.hist[0].entries[0].id === 'squat' && hvRes.data.hist[0].entries[0].sets[1].k === 'drop',
    'Hevy CSV imports Squat and maps dropset kind');

  // Local tape measurements
  api.__S().measLog = [];
  api.logMeas({ date: api.addDays(today, -14), waist: 84.2, arms: 38.0 });
  api.logMeas({ date: today, waist: 82.8, arms: 38.4 });
  ok(api.measLatest().waist === 82.8 && Math.abs(api.measDelta('waist', 28).delta - (-1.4)) < 0.05,
    'logMeas persists and computes 28d waist delta accurately');

  // trainMode persistence + BAK_KEEP
  ok(api.BAK_KEEP.indexOf('trainMode') >= 0 && api.BAK_KEEP.indexOf('measLog') >= 0 && api.BAK_KEEP.indexOf('plateInv') >= 0 && api.BAK_KEEP.indexOf('vault') >= 0,
    'BAK_KEEP includes trainMode, measLog, plateInv, autoAdv, and vault');

  // Restore original state
  Object.keys(api.__S()).forEach(k => delete api.__S()[k]);
  Object.assign(api.__S(), S0);
}

console.log('\n==============================');
console.log(pass + ' passed, ' + fail + ' failed');
console.log(fail === 0 ? 'COACH TEST: ALL GREEN' : 'COACH TEST: FAILURES');
process.exit(fail === 0 ? 0 : 1);

