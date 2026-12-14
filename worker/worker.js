/* FORGE Leaderboards API — Cloudflare Worker + D1
 * Privacy-first opt-in backend: accepts ONLY derived summary metrics, never raw logs.
 */

const MAX_BODY_BYTES = 16384;
const VALID_MUSCLES = new Set([
  'chest', 'lats', 'midback', 'frontdelts', 'sidedelts', 'reardelts',
  'biceps', 'triceps', 'quads', 'hams', 'glutes', 'calves',
  'abs', 'erectors', 'forearms', 'adductors', 'hipflexors'
]);
const MUSCLE_NAMES = {
  chest: 'Chest', lats: 'Lats', midback: 'Upper back', frontdelts: 'Front delts',
  sidedelts: 'Side delts', reardelts: 'Rear delts', biceps: 'Biceps', triceps: 'Triceps',
  quads: 'Quads', hams: 'Hamstrings', glutes: 'Glutes', calves: 'Calves',
  abs: 'Abs', erectors: 'Spinal erectors', forearms: 'Forearms / grip',
  adductors: 'Adductors', hipflexors: 'Hip flexors'
};
const TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function isAllowedOrigin(origin) {
  if (!origin) return '*';
  if (origin === 'null') return 'null';
  if (origin === 'https://guardhonour.github.io') return origin;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function corsHeaders(request) {
  const origin = request.headers.get('Origin');
  const allow = isAllowedOrigin(origin);
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
  if (allow) h['Access-Control-Allow-Origin'] = allow;
  return h;
}

function jsonResp(request, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(request)
    }
  });
}

function errResp(request, status, error, code) {
  return jsonResp(request, { ok: false, error, ...(code ? { code } : {}) }, status);
}

async function readJsonBody(request) {
  const cl = Number(request.headers.get('Content-Length') || 0);
  if (cl > MAX_BODY_BYTES) return { tooLarge: true };
  const buf = await request.arrayBuffer();
  if (buf.byteLength > MAX_BODY_BYTES) return { tooLarge: true };
  if (!buf.byteLength) return { data: {} };
  try {
    const txt = new TextDecoder().decode(buf);
    const parsed = JSON.parse(txt);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { invalid: true };
    return { data: parsed };
  } catch (e) {
    return { invalid: true };
  }
}

function randomFromAlphabet(len) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += TOKEN_ALPHABET[bytes[i] % TOKEN_ALPHABET.length];
  }
  return out;
}

function generateRecoveryToken() {
  const raw = randomFromAlphabet(16);
  return 'FORGE-' + raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8, 12) + '-' + raw.slice(12, 16);
}

function generateGroupCode() {
  return randomFromAlphabet(6);
}

async function sha256Hex(str) {
  const bytes = new TextEncoder().encode(String(str || ''));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function normalizeHandle(raw) {
  const h = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!/^[a-zA-Z0-9 _.-]{2,20}$/.test(h)) return null;
  return h;
}

function normalizeGroupName(raw) {
  const n = String(raw || '').trim().replace(/\s+/g, ' ');
  if (n.length < 2 || n.length > 32) return null;
  return n;
}

function normalizeGroupCode(raw) {
  const c = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length < 4 || c.length > 10) return null;
  return c;
}

function num(v, min = 0, max = 1e9) {
  const x = Number(v);
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

function round1(v) { return Math.round(v * 10) / 10; }
function round2(v) { return Math.round(v * 100) / 100; }

function sanitizeStats(rawStats) {
  const s = rawStats && typeof rawStats === 'object' ? rawStats : {};
  const bwKgRaw = s.bwKg == null || s.bwKg === '' ? null : num(s.bwKg, 20, 350);
  const bwKg = bwKgRaw ? round1(bwKgRaw) : null;

  const vol7d = round1(num(s.vol7d, 0, 5e7));
  const vol30d = round1(num(s.vol30d, 0, 2e8));
  const volAll = round1(num(s.volAll, 0, 2e9));
  const volRel30d = bwKg && bwKg > 30 ? round1(vol30d / bwKg) : 0;

  const streakWeeks = Math.round(num(s.streakWeeks, 0, 500));
  const sessions30d = Math.round(num(s.sessions30d, 0, 180));
  const sessionsAll = Math.round(num(s.sessionsAll, 0, 50000));
  const adherencePct = Math.round(num(s.adherencePct, 0, 100));
  const setsAll = Math.round(num(s.setsAll, 0, 2000000));

  const e1Squat = round1(num(s.e1Squat, 0, 2000));
  const e1Bench = round1(num(s.e1Bench, 0, 2000));
  const e1Deadlift = round1(num(s.e1Deadlift, 0, 2000));
  const e1Ohp = round1(num(s.e1Ohp, 0, 2000));
  const e1Pullup = round1(num(s.e1Pullup, 0, 2000));

  const sbdTotal = round1(e1Squat + e1Bench + e1Deadlift);
  const sbdRel = bwKg && bwKg > 30 && sbdTotal > 0 ? round2(sbdTotal / bwKg) : 0;

  const musclesIn = s.muscles && typeof s.muscles === 'object' && !Array.isArray(s.muscles) ? s.muscles : {};
  const muscles = {};
  let topMuscleId = null;
  let topMuscleName = null;
  let topMuscleSets = 0;

  let count = 0;
  for (const [k, v] of Object.entries(musclesIn)) {
    if (count >= 17) break;
    if (!VALID_MUSCLES.has(k)) continue;
    const sv = round1(num(v, 0, 500));
    if (sv <= 0) continue;
    muscles[k] = sv;
    count++;
    if (sv > topMuscleSets) {
      topMuscleSets = sv;
      topMuscleId = k;
      topMuscleName = MUSCLE_NAMES[k] || k;
    }
  }

  const verified = (
    e1Squat <= 500 &&
    e1Bench <= 350 &&
    e1Deadlift <= 550 &&
    e1Ohp <= 230 &&
    sbdRel <= 12 &&
    vol30d <= 2500000 &&
    vol7d <= 750000
  ) ? 1 : 0;

  return {
    bwKg, vol7d, vol30d, volAll, volRel30d,
    streakWeeks, sessions30d, sessionsAll, adherencePct, setsAll,
    e1Squat, e1Bench, e1Deadlift, e1Ohp, e1Pullup, sbdTotal, sbdRel,
    topMuscleId, topMuscleName, topMuscleSets,
    musclesJson: JSON.stringify(muscles),
    verified
  };
}

function rowToProfile(row) {
  let muscles = {};
  try { muscles = JSON.parse(row.muscles_json || '{}'); } catch (e) {}
  return {
    id: row.id,
    handle: row.handle,
    bwKg: row.bw_kg,
    vol7d: row.vol_7d,
    vol30d: row.vol_30d,
    volAll: row.vol_all,
    volRel30d: row.vol_rel_30d,
    streakWeeks: row.streak_weeks,
    sessions30d: row.sessions_30d,
    sessionsAll: row.sessions_all,
    adherencePct: row.adherence_pct,
    setsAll: row.sets_all,
    e1Squat: row.e1_squat,
    e1Bench: row.e1_bench,
    e1Deadlift: row.e1_deadlift,
    e1Ohp: row.e1_ohp,
    e1Pullup: row.e1_pullup,
    sbdTotal: row.sbd_total,
    sbdRel: row.sbd_rel,
    topMuscleId: row.top_muscle_id,
    topMuscleName: row.top_muscle_name,
    topMuscleSets: row.top_muscle_sets,
    muscles,
    verified: !!row.verified,
    optedGlobal: !!row.opted_global,
    updatedAt: row.updated_at
  };
}

async function authLifter(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const tok = m[1].trim().toUpperCase();
  if (!tok || tok.length < 12) return null;
  const hash = await sha256Hex(tok);
  const row = await env.DB.prepare('SELECT * FROM lifters WHERE token_hash = ?').bind(hash).first();
  return row || null;
}

async function listGroupsForLifter(env, lifterId) {
  const res = await env.DB.prepare(
    `SELECT g.id, g.code, g.name, g.owner_id, g.created_at,
      (SELECT COUNT(*) FROM group_members gm2 WHERE gm2.group_id = g.id) AS member_count
     FROM groups g
     INNER JOIN group_members gm ON gm.group_id = g.id
     WHERE gm.lifter_id = ?
     ORDER BY g.created_at DESC`
  ).bind(lifterId).all();
  return (res.results || []).map(r => ({
    id: r.id,
    code: r.code,
    name: r.name,
    memberCount: Number(r.member_count || 0),
    isOwner: r.owner_id === lifterId
  }));
}

function metricScore(row, metric, muscleId) {
  switch (metric) {
    case 'vol30': return row.vol_30d || 0;
    case 'volAll': return row.vol_all || 0;
    case 'volRel': return (row.bw_kg && row.bw_kg > 30) ? (row.vol_rel_30d || 0) : 0;
    case 'streak': return row.streak_weeks || 0;
    case 'consistency': return row.sessions_30d || 0;
    case 'sbd': return row.sbd_total || 0;
    case 'sbdRel': return (row.bw_kg && row.bw_kg > 30) ? (row.sbd_rel || 0) : 0;
    case 'squat': return row.e1_squat || 0;
    case 'bench': return row.e1_bench || 0;
    case 'deadlift': return row.e1_deadlift || 0;
    case 'ohp': return row.e1_ohp || 0;
    case 'pullup': return row.e1_pullup || 0;
    case 'muscle': {
      if (muscleId && VALID_MUSCLES.has(muscleId)) {
        try {
          const m = JSON.parse(row.muscles_json || '{}');
          return Number(m[muscleId] || 0);
        } catch (e) { return 0; }
      }
      return row.top_muscle_sets || 0;
    }
    default: return row.vol_30d || 0;
  }
}

function orderSqlForMetric(metric) {
  switch (metric) {
    case 'volAll': return 'vol_all DESC, vol_30d DESC';
    case 'volRel': return 'vol_rel_30d DESC, vol_30d DESC';
    case 'streak': return 'streak_weeks DESC, sessions_30d DESC, adherence_pct DESC';
    case 'consistency': return 'sessions_30d DESC, adherence_pct DESC, streak_weeks DESC';
    case 'sbd': return 'sbd_total DESC, vol_30d DESC';
    case 'sbdRel': return 'sbd_rel DESC, sbd_total DESC';
    case 'squat': return 'e1_squat DESC, vol_30d DESC';
    case 'bench': return 'e1_bench DESC, vol_30d DESC';
    case 'deadlift': return 'e1_deadlift DESC, vol_30d DESC';
    case 'ohp': return 'e1_ohp DESC, vol_30d DESC';
    case 'pullup': return 'e1_pullup DESC, sessions_30d DESC';
    case 'muscle': return 'top_muscle_sets DESC, vol_30d DESC';
    case 'vol30':
    default: return 'vol_30d DESC, sessions_30d DESC';
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    try {
      if (request.method === 'GET' && path === '/health') {
        return jsonResp(request, { ok: true, service: 'forge-api', version: '1' });
      }

      if (request.method === 'POST' && path === '/api/register') {
        const parsed = await readJsonBody(request);
        if (parsed.tooLarge) return errResp(request, 413, 'Payload too large');
        if (parsed.invalid) return errResp(request, 400, 'Invalid JSON body');
        const body = parsed.data;
        const handle = normalizeHandle(body.handle);
        if (!handle) return errResp(request, 400, 'Handle must be 2 to 20 letters, numbers, spaces, _, ., or -');

        const handleLower = handle.toLowerCase();
        const existing = await env.DB.prepare('SELECT id FROM lifters WHERE handle_lower = ?').bind(handleLower).first();
        if (existing) return errResp(request, 409, 'That handle is already taken', 'HANDLE_TAKEN');

        const id = crypto.randomUUID();
        const token = generateRecoveryToken();
        const tokenHash = await sha256Hex(token);
        const optedGlobal = body.optedGlobal === false ? 0 : 1;
        const st = sanitizeStats(body.stats);
        const now = new Date().toISOString();

        await env.DB.prepare(
          `INSERT INTO lifters (
            id, token_hash, handle, handle_lower, bw_kg,
            vol_7d, vol_30d, vol_all, vol_rel_30d,
            streak_weeks, sessions_30d, sessions_all, adherence_pct, sets_all,
            e1_squat, e1_bench, e1_deadlift, e1_ohp, e1_pullup, sbd_total, sbd_rel,
            top_muscle_id, top_muscle_name, top_muscle_sets, muscles_json,
            verified, opted_global, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id, tokenHash, handle, handleLower, st.bwKg,
          st.vol7d, st.vol30d, st.volAll, st.volRel30d,
          st.streakWeeks, st.sessions30d, st.sessionsAll, st.adherencePct, st.setsAll,
          st.e1Squat, st.e1Bench, st.e1Deadlift, st.e1Ohp, st.e1Pullup, st.sbdTotal, st.sbdRel,
          st.topMuscleId, st.topMuscleName, st.topMuscleSets, st.musclesJson,
          st.verified, optedGlobal, now, now
        ).run();

        const created = await env.DB.prepare('SELECT * FROM lifters WHERE id = ?').bind(id).first();
        return jsonResp(request, {
          ok: true,
          id,
          handle,
          token,
          recoveryCode: token,
          optedGlobal: !!optedGlobal,
          profile: rowToProfile(created),
          groups: []
        }, 201);
      }

      if (request.method === 'POST' && path === '/api/recover') {
        const parsed = await readJsonBody(request);
        if (parsed.tooLarge) return errResp(request, 413, 'Payload too large');
        if (parsed.invalid) return errResp(request, 400, 'Invalid JSON body');
        const code = String(parsed.data.recoveryCode || '').trim().toUpperCase();
        if (!code || code.length < 12) return errResp(request, 400, 'Enter a valid FORGE recovery key');

        const hash = await sha256Hex(code);
        const row = await env.DB.prepare('SELECT * FROM lifters WHERE token_hash = ?').bind(hash).first();
        if (!row) return errResp(request, 404, 'Recovery key not found');

        const groups = await listGroupsForLifter(env, row.id);
        return jsonResp(request, {
          ok: true,
          id: row.id,
          handle: row.handle,
          token: code,
          optedGlobal: !!row.opted_global,
          profile: rowToProfile(row),
          groups
        });
      }

      if (request.method === 'POST' && path === '/api/sync') {
        const lifter = await authLifter(request, env);
        if (!lifter) return errResp(request, 401, 'Unauthorized');

        const parsed = await readJsonBody(request);
        if (parsed.tooLarge) return errResp(request, 413, 'Payload too large');
        if (parsed.invalid) return errResp(request, 400, 'Invalid JSON body');
        const body = parsed.data;

        let handle = lifter.handle;
        let handleLower = lifter.handle_lower;
        if (body.handle !== undefined) {
          const nextH = normalizeHandle(body.handle);
          if (!nextH) return errResp(request, 400, 'Handle must be 2 to 20 letters, numbers, spaces, _, ., or -');
          const nextLower = nextH.toLowerCase();
          if (nextLower !== lifter.handle_lower) {
            const conflict = await env.DB.prepare('SELECT id FROM lifters WHERE handle_lower = ? AND id != ?')
              .bind(nextLower, lifter.id).first();
            if (conflict) return errResp(request, 409, 'That handle is already taken', 'HANDLE_TAKEN');
          }
          handle = nextH;
          handleLower = nextLower;
        }

        const optedGlobal = body.optedGlobal === undefined ? lifter.opted_global : (body.optedGlobal ? 1 : 0);
        const st = body.stats ? sanitizeStats(body.stats) : null;
        const now = new Date().toISOString();

        if (st) {
          await env.DB.prepare(
            `UPDATE lifters SET
              handle = ?, handle_lower = ?, opted_global = ?, bw_kg = ?,
              vol_7d = ?, vol_30d = ?, vol_all = ?, vol_rel_30d = ?,
              streak_weeks = ?, sessions_30d = ?, sessions_all = ?, adherence_pct = ?, sets_all = ?,
              e1_squat = ?, e1_bench = ?, e1_deadlift = ?, e1_ohp = ?, e1_pullup = ?, sbd_total = ?, sbd_rel = ?,
              top_muscle_id = ?, top_muscle_name = ?, top_muscle_sets = ?, muscles_json = ?,
              verified = ?, updated_at = ?
             WHERE id = ?`
          ).bind(
            handle, handleLower, optedGlobal, st.bwKg,
            st.vol7d, st.vol30d, st.volAll, st.volRel30d,
            st.streakWeeks, st.sessions30d, st.sessionsAll, st.adherencePct, st.setsAll,
            st.e1Squat, st.e1Bench, st.e1Deadlift, st.e1Ohp, st.e1Pullup, st.sbdTotal, st.sbdRel,
            st.topMuscleId, st.topMuscleName, st.topMuscleSets, st.musclesJson,
            st.verified, now, lifter.id
          ).run();
        } else {
          await env.DB.prepare(
            'UPDATE lifters SET handle = ?, handle_lower = ?, opted_global = ?, updated_at = ? WHERE id = ?'
          ).bind(handle, handleLower, optedGlobal, now, lifter.id).run();
        }

        const updated = await env.DB.prepare('SELECT * FROM lifters WHERE id = ?').bind(lifter.id).first();
        const groups = await listGroupsForLifter(env, lifter.id);
        return jsonResp(request, { ok: true, profile: rowToProfile(updated), groups });
      }

      if (request.method === 'DELETE' && path === '/api/me') {
        const lifter = await authLifter(request, env);
        if (!lifter) return errResp(request, 401, 'Unauthorized');
        await env.DB.prepare('DELETE FROM group_members WHERE lifter_id = ?').bind(lifter.id).run();
        await env.DB.prepare('DELETE FROM lifters WHERE id = ?').bind(lifter.id).run();
        await env.DB.prepare(
          'DELETE FROM groups WHERE id NOT IN (SELECT DISTINCT group_id FROM group_members)'
        ).run();
        return jsonResp(request, { ok: true });
      }

      if (request.method === 'GET' && path === '/api/groups') {
        const lifter = await authLifter(request, env);
        if (!lifter) return errResp(request, 401, 'Unauthorized');
        const groups = await listGroupsForLifter(env, lifter.id);
        return jsonResp(request, { ok: true, groups });
      }

      if (request.method === 'POST' && path === '/api/groups') {
        const lifter = await authLifter(request, env);
        if (!lifter) return errResp(request, 401, 'Unauthorized');
        const parsed = await readJsonBody(request);
        if (parsed.tooLarge) return errResp(request, 413, 'Payload too large');
        if (parsed.invalid) return errResp(request, 400, 'Invalid JSON body');
        const name = normalizeGroupName(parsed.data.name);
        if (!name) return errResp(request, 400, 'Group name must be 2 to 32 characters');

        let code = '';
        for (let i = 0; i < 6; i++) {
          const candidate = generateGroupCode();
          const hit = await env.DB.prepare('SELECT id FROM groups WHERE code = ?').bind(candidate).first();
          if (!hit) { code = candidate; break; }
        }
        if (!code) return errResp(request, 500, 'Could not allocate group code');

        const groupId = crypto.randomUUID();
        const now = new Date().toISOString();
        await env.DB.prepare(
          'INSERT INTO groups (id, code, name, owner_id, created_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(groupId, code, name, lifter.id, now).run();
        await env.DB.prepare(
          'INSERT OR IGNORE INTO group_members (group_id, lifter_id, joined_at) VALUES (?, ?, ?)'
        ).bind(groupId, lifter.id, now).run();

        const groups = await listGroupsForLifter(env, lifter.id);
        const created = groups.find(g => g.code === code) || { id: groupId, code, name, memberCount: 1, isOwner: true };
        return jsonResp(request, { ok: true, group: created, groups }, 201);
      }

      if (request.method === 'POST' && path === '/api/groups/join') {
        const lifter = await authLifter(request, env);
        if (!lifter) return errResp(request, 401, 'Unauthorized');
        const parsed = await readJsonBody(request);
        if (parsed.tooLarge) return errResp(request, 413, 'Payload too large');
        if (parsed.invalid) return errResp(request, 400, 'Invalid JSON body');
        const code = normalizeGroupCode(parsed.data.code);
        if (!code) return errResp(request, 400, 'Enter a valid group code');

        const grp = await env.DB.prepare('SELECT * FROM groups WHERE code = ?').bind(code).first();
        if (!grp) return errResp(request, 404, 'Friends group not found for code ' + code);

        const now = new Date().toISOString();
        await env.DB.prepare(
          'INSERT OR IGNORE INTO group_members (group_id, lifter_id, joined_at) VALUES (?, ?, ?)'
        ).bind(grp.id, lifter.id, now).run();

        const groups = await listGroupsForLifter(env, lifter.id);
        const joined = groups.find(g => g.code === code) || { id: grp.id, code: grp.code, name: grp.name, memberCount: 1, isOwner: grp.owner_id === lifter.id };
        return jsonResp(request, { ok: true, group: joined, groups });
      }

      if (request.method === 'POST' && path === '/api/groups/leave') {
        const lifter = await authLifter(request, env);
        if (!lifter) return errResp(request, 401, 'Unauthorized');
        const parsed = await readJsonBody(request);
        if (parsed.tooLarge) return errResp(request, 413, 'Payload too large');
        if (parsed.invalid) return errResp(request, 400, 'Invalid JSON body');
        const code = normalizeGroupCode(parsed.data.code);
        if (!code) return errResp(request, 400, 'Invalid group code');

        const grp = await env.DB.prepare('SELECT id FROM groups WHERE code = ?').bind(code).first();
        if (grp) {
          await env.DB.prepare('DELETE FROM group_members WHERE group_id = ? AND lifter_id = ?')
            .bind(grp.id, lifter.id).run();
          await env.DB.prepare(
            'DELETE FROM groups WHERE id = ? AND id NOT IN (SELECT DISTINCT group_id FROM group_members)'
          ).bind(grp.id).run();
        }
        const groups = await listGroupsForLifter(env, lifter.id);
        return jsonResp(request, { ok: true, groups });
      }

      if (request.method === 'GET' && path === '/api/leaderboard') {
        const caller = await authLifter(request, env);
        const scope = url.searchParams.get('scope') === 'group' ? 'group' : 'global';
        const metric = String(url.searchParams.get('metric') || 'vol30');
        const muscleParam = String(url.searchParams.get('muscle') || '').trim().toLowerCase();
        const muscle = VALID_MUSCLES.has(muscleParam) ? muscleParam : '';
        const limit = Math.max(5, Math.min(100, Number(url.searchParams.get('limit') || 50) || 50));

        let groupInfo = null;
        let allRows = [];

        if (scope === 'group') {
          const code = normalizeGroupCode(url.searchParams.get('code'));
          if (!code) return errResp(request, 400, 'Group code is required');
          const grp = await env.DB.prepare('SELECT * FROM groups WHERE code = ?').bind(code).first();
          if (!grp) return errResp(request, 404, 'Friends group not found');
          groupInfo = { id: grp.id, code: grp.code, name: grp.name, isOwner: caller ? grp.owner_id === caller.id : false };

          const res = await env.DB.prepare(
            `SELECT l.* FROM lifters l
             INNER JOIN group_members gm ON gm.lifter_id = l.id
             WHERE gm.group_id = ?
             ORDER BY ${orderSqlForMetric(metric)}`
          ).bind(grp.id).all();
          allRows = res.results || [];
        } else {
          const cap = metric === 'muscle' && muscle ? 250 : 200;
          let extraFilter = '';
          if (metric === 'volRel' || metric === 'sbdRel') extraFilter = ' AND bw_kg > 30';
          const res = await env.DB.prepare(
            `SELECT * FROM lifters
             WHERE opted_global = 1 AND verified = 1 AND sessions_all >= 1${extraFilter}
             ORDER BY ${orderSqlForMetric(metric)}
             LIMIT ?`
          ).bind(cap).all();
          allRows = res.results || [];
        }

        if (metric === 'muscle' && muscle) {
          allRows = allRows.slice().sort((a, b) => {
            const da = metricScore(a, 'muscle', muscle);
            const db = metricScore(b, 'muscle', muscle);
            if (db !== da) return db - da;
            return (b.vol_30d || 0) - (a.vol_30d || 0);
          });
        }

        const total = allRows.length;
        const formatRow = (r, rank) => {
          const p = rowToProfile(r);
          p.rank = rank;
          p.isMe = !!(caller && caller.id === r.id);
          p.score = metricScore(r, metric, muscle);
          return p;
        };

        const ranked = allRows.slice(0, limit).map((r, i) => formatRow(r, i + 1));
        let me = null;
        if (caller) {
          const idx = allRows.findIndex(r => r.id === caller.id);
          if (idx >= 0) {
            me = { rank: idx + 1, row: formatRow(allRows[idx], idx + 1) };
          } else {
            me = { rank: null, row: formatRow(caller, null) };
          }
        }

        return jsonResp(request, {
          ok: true,
          scope,
          metric,
          muscle,
          group: groupInfo,
          total,
          rows: ranked,
          me
        });
      }

      return errResp(request, 404, 'Not found');
    } catch (err) {
      return errResp(request, 500, 'Server error');
    }
  }
};
