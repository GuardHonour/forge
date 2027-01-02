/* FORGE Leaderboards & Rest Push API — Cloudflare Worker + D1 + Durable Objects
 * Privacy-first opt-in backend: accepts ONLY derived summary metrics or timer push endpoints, never raw logs.
 */
import { DurableObject } from 'cloudflare:workers';

const MAX_BODY_BYTES = 16384;
const MAX_VAULT_BYTES = 524288;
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
  if (origin === 'https://guardhonour.github.io') return origin;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

const RATE_BUCKETS = new Map();
const RATE_MAX_KEYS = 2000;
function checkRateLimit(bucket, key, limit, windowMs, now = Date.now()) {
  let map = RATE_BUCKETS.get(bucket);
  if (!map) {
    map = new Map();
    RATE_BUCKETS.set(bucket, map);
  }
  const cutoff = now - windowMs;
  const fullKey = String(key || 'unknown');
  if (map.size >= RATE_MAX_KEYS && !map.has(fullKey)) {
    for (const [k, hits] of map) {
      const fresh = hits.filter(t => t >= cutoff);
      if (!fresh.length) map.delete(k);
      else map.set(k, fresh);
    }
    if (map.size >= RATE_MAX_KEYS) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
  }
  const prev = map.get(fullKey);
  const recent = prev ? prev.filter(t => t >= cutoff) : [];
  if (recent.length >= limit) {
    const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    map.set(fullKey, recent);
    return { ok: false, retryAfterSec };
  }
  recent.push(now);
  map.set(fullKey, recent);
  return { ok: true, retryAfterSec: 0 };
}

function rateLimitResp(request, retryAfterSec, message) {
  const resp = errResp(request, 429, message || 'Too many requests; please try again shortly', 'RATE_LIMITED');
  resp.headers.set('Retry-After', String(retryAfterSec || 60));
  return resp;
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

async function readJsonBody(request, maxBytes = MAX_BODY_BYTES) {
  const cl = Number(request.headers.get('Content-Length') || 0);
  if (cl > maxBytes) return { tooLarge: true };
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) return { tooLarge: true };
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

function normalizeVaultId(raw) {
  const id = String(raw || '').trim().toUpperCase();
  if (!/^FGV-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(id)) return null;
  return id;
}

function timingSafeEqualHex(a, b) {
  const sa = String(a || ''), sb = String(b || '');
  if (sa.length !== sb.length || !sa.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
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
    e1Pullup <= 200 &&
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

function b64uFromBytes(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesFromB64u(s) {
  const clean = String(s || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!clean) return new Uint8Array(0);
  const pad = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(...arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

async function encryptWebPush(payloadText, p256dhB64u, authB64u) {
  const subtle = crypto.subtle;
  const uaPubRaw = bytesFromB64u(p256dhB64u);
  const authSecret = bytesFromB64u(authB64u);
  if (uaPubRaw.length !== 65 || authSecret.length !== 16) throw new Error('Invalid push subscription keys');

  const uaPubKey = await subtle.importKey('raw', uaPubRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const asPair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPubRaw = new Uint8Array(await subtle.exportKey('raw', asPair.publicKey));
  const sharedBits = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: uaPubKey }, asPair.privateKey, 256));

  const te = new TextEncoder();
  const sharedKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveBits']);
  const keyInfo = concatBytes(te.encode('WebPush: info\0'), uaPubRaw, asPubRaw);
  const ikmBits = new Uint8Array(await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: authSecret, info: keyInfo },
    sharedKey,
    256
  ));

  const ikmKey = await subtle.importKey('raw', ikmBits, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cekKey = await subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('Content-Encoding: aes128gcm\0') },
    ikmKey,
    { name: 'AES-GCM', length: 128 },
    false,
    ['encrypt']
  );
  const nonce = new Uint8Array(await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('Content-Encoding: nonce\0') },
    ikmKey,
    96
  ));

  const plaintext = concatBytes(te.encode(payloadText), new Uint8Array([2]));
  const ciphertext = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, cekKey, plaintext));
  const hdr = new Uint8Array(21);
  hdr.set(salt, 0);
  new DataView(hdr.buffer).setUint32(16, 4096, false);
  hdr[20] = asPubRaw.length;
  return concatBytes(hdr, asPubRaw, ciphertext);
}

async function signVapidJwt(endpoint, subject, privJwkStr) {
  const subtle = crypto.subtle;
  const te = new TextEncoder();
  const header = b64uFromBytes(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64uFromBytes(te.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: subject
  })));
  const input = header + '.' + claims;
  const jwk = JSON.parse(privJwkStr);
  const key = await subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(input)));
  return input + '.' + b64uFromBytes(sig);
}

function isAllowedPushEndpoint(endpoint) {
  const raw = String(endpoint || '').trim();
  if (!raw || raw.length > 1024) return false;
  let url;
  try { url = new URL(raw); } catch (e) { return false; }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (host === 'fcm.googleapis.com') return true;
  if (host === 'updates.push.services.mozilla.com') return true;
  if (host.endsWith('.push.services.mozilla.com') && host.length > '.push.services.mozilla.com'.length) return true;
  if (host === 'web.push.apple.com') return true;
  if (host.endsWith('.push.apple.com') && host.length > '.push.apple.com'.length) return true;
  if (host.endsWith('.notify.windows.com') && host.length > '.notify.windows.com'.length) return true;
  return false;
}

function validatePushSubscription(sub) {
  if (!sub || typeof sub !== 'object') return null;
  const endpoint = String(sub.endpoint || '').trim();
  if (!isAllowedPushEndpoint(endpoint)) return null;
  const keys = sub.keys && typeof sub.keys === 'object' ? sub.keys : null;
  const p256dh = keys ? String(keys.p256dh || '').trim() : '';
  const auth = keys ? String(keys.auth || '').trim() : '';
  try {
    if (bytesFromB64u(p256dh).length !== 65 || bytesFromB64u(auth).length !== 16) return null;
  } catch (e) { return null; }
  return { endpoint, p256dh, auth };
}

const PUSH_RATE_MAX_PER_MIN = 15;
const PUSH_RATE_WINDOW_MS = 60000;

export class RestAlarm extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS pending_alarm (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          endpoint TEXT NOT NULL,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          label TEXT NOT NULL,
          end_at INTEGER NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS schedule_rate (
          ts INTEGER NOT NULL
        )
      `);
    });
  }

  async schedule(data) {
    const now = Date.now();
    const cutoff = now - PUSH_RATE_WINDOW_MS;
    this.ctx.storage.sql.exec('DELETE FROM schedule_rate WHERE ts < ?', cutoff);
    const cntRows = this.ctx.storage.sql.exec('SELECT COUNT(*) AS cnt FROM schedule_rate').toArray();
    const cnt = Number((cntRows[0] && cntRows[0].cnt) || 0);
    if (cnt >= PUSH_RATE_MAX_PER_MIN) {
      return { ok: false, rateLimited: true, retryAfterSec: 60 };
    }
    this.ctx.storage.sql.exec('INSERT INTO schedule_rate (ts) VALUES (?)', now);
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO pending_alarm (id, endpoint, p256dh, auth, label, end_at) VALUES (1, ?, ?, ?, ?, ?)',
      data.endpoint,
      data.p256dh,
      data.auth,
      data.label,
      data.endAt
    );
    await this.ctx.storage.setAlarm(data.endAt);
    return { ok: true, endAt: data.endAt };
  }

  async cancel() {
    this.ctx.storage.sql.exec('DELETE FROM pending_alarm WHERE id = 1');
    await this.ctx.storage.deleteAlarm();
    return { ok: true };
  }

  async alarm() {
    const rows = this.ctx.storage.sql.exec(
      'SELECT endpoint, p256dh, auth, label, end_at FROM pending_alarm WHERE id = 1'
    ).toArray();
    if (!rows.length) return;
    const row = rows[0];
    if (!this.env.VAPID_PUBLIC_KEY || !this.env.VAPID_PRIVATE_JWK || !isAllowedPushEndpoint(row.endpoint)) {
      this.ctx.storage.sql.exec('DELETE FROM pending_alarm WHERE id = 1');
      return;
    }

    try {
      const cleanLabel = String(row.label || '').trim();
      const bodyText = cleanLabel && cleanLabel !== 'REST' && cleanLabel !== 'REST TIMER'
        ? (cleanLabel + ' · Time for your next set')
        : 'Time to start your next set in FORGE';
      const payload = JSON.stringify({
        title: 'Rest over · next set',
        body: bodyText,
        label: cleanLabel || 'REST',
        endAt: row.end_at
      });
      const encrypted = await encryptWebPush(payload, row.p256dh, row.auth);
      const jwt = await signVapidJwt(
        row.endpoint,
        this.env.VAPID_SUBJECT || 'mailto:info@honourguard.com.au',
        this.env.VAPID_PRIVATE_JWK
      );
      const resp = await fetch(row.endpoint, {
        method: 'POST',
        headers: {
          'Authorization': 'vapid t=' + jwt + ', k=' + this.env.VAPID_PUBLIC_KEY,
          'Content-Type': 'application/octet-stream',
          'Content-Encoding': 'aes128gcm',
          'TTL': '120',
          'Urgency': 'high',
          'Topic': 'forge-rest'
        },
        body: encrypted
      });
      if (resp.ok || resp.status === 400 || resp.status === 404 || resp.status === 410) {
        this.ctx.storage.sql.exec('DELETE FROM pending_alarm WHERE id = 1');
        return;
      }
      if (resp.status >= 500 && Date.now() - Number(row.end_at || 0) < 60000) {
        throw new Error('Push service error ' + resp.status);
      }
      this.ctx.storage.sql.exec('DELETE FROM pending_alarm WHERE id = 1');
    } catch (err) {
      if (Date.now() - Number(row.end_at || 0) < 60000) throw err;
      this.ctx.storage.sql.exec('DELETE FROM pending_alarm WHERE id = 1');
    }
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
        return jsonResp(request, { ok: true, service: 'forge-api', version: '3', pushReady: !!(env.VAPID_PUBLIC_KEY && env.REST_ALARM), vaultReady: true });
      }

      if (request.method === 'POST' && path === '/api/vault') {
        const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
        const ipRl = checkRateLimit('vault_post_ip', clientIp, 30, 600000);
        if (!ipRl.ok) return rateLimitResp(request, ipRl.retryAfterSec, 'Too many vault saves from this network; try again shortly');
        const parsed = await readJsonBody(request, MAX_VAULT_BYTES);
        if (parsed.tooLarge) return errResp(request, 413, 'Encrypted vault exceeds 512 KB limit');
        if (parsed.invalid) return errResp(request, 400, 'Invalid JSON body');
        const body = parsed.data;
        const id = normalizeVaultId(body.id);
        if (!id) return errResp(request, 400, 'Invalid vault ID format');
        const idRl = checkRateLimit('vault_post_id', id, 30, 600000);
        if (!idRl.ok) return rateLimitResp(request, idRl.retryAfterSec, 'Too many updates for this vault; try again shortly');
        const authToken = String(body.authToken || '').trim();
        if (authToken.length < 16 || authToken.length > 128) return errResp(request, 400, 'Invalid vault auth token');
        const ciphertext = typeof body.ciphertext === 'string' ? body.ciphertext : '';
        if (ciphertext.length < 32 || ciphertext.length > 480000) return errResp(request, 400, 'Invalid encrypted payload size');
        const authHash = await sha256Hex(authToken);
        const now = new Date().toISOString();
        const existing = await env.DB.prepare('SELECT auth_hash, version FROM vaults WHERE id = ?').bind(id).first();
        if (!existing) {
          await env.DB.prepare(
            'INSERT INTO vaults (id, auth_hash, version, ciphertext, byte_len, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?)'
          ).bind(id, authHash, ciphertext, ciphertext.length, now, now).run();
          return jsonResp(request, { ok: true, id, version: 1, updatedAt: now, created: true });
        }
        if (!timingSafeEqualHex(existing.auth_hash, authHash)) {
          return errResp(request, 401, 'Invalid vault passphrase or ID', 'INVALID_AUTH');
        }
        if (!body.force && typeof body.baseVersion === 'number' && body.baseVersion !== existing.version) {
          return jsonResp(request, { ok: false, error: 'Newer cloud version exists', code: 'VERSION_CONFLICT', version: existing.version }, 409);
        }
        const nextVer = (Number(existing.version) || 1) + 1;
        await env.DB.prepare(
          'UPDATE vaults SET version = ?, ciphertext = ?, byte_len = ?, updated_at = ? WHERE id = ?'
        ).bind(nextVer, ciphertext, ciphertext.length, now, id).run();
        return jsonResp(request, { ok: true, id, version: nextVer, updatedAt: now });
      }

      if (path.startsWith('/api/vault/') && (request.method === 'GET' || request.method === 'DELETE')) {
        const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
        const id = normalizeVaultId(decodeURIComponent(path.slice('/api/vault/'.length)));
        if (!id) return errResp(request, 400, 'Invalid vault ID format');
        const hdr = request.headers.get('Authorization') || '';
        const token = hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : '';
        if (token.length < 16 || token.length > 128) return errResp(request, 401, 'Missing vault auth token', 'AUTH_REQUIRED');
        if (request.method === 'GET') {
          const ipRl = checkRateLimit('vault_get_ip', clientIp, 60, 600000);
          if (!ipRl.ok) return rateLimitResp(request, ipRl.retryAfterSec, 'Too many vault fetches; try again shortly');
          const row = await env.DB.prepare('SELECT auth_hash, version, ciphertext, updated_at FROM vaults WHERE id = ?').bind(id).first();
          if (!row) return errResp(request, 404, 'Vault not found', 'NOT_FOUND');
          const authHash = await sha256Hex(token);
          if (!timingSafeEqualHex(row.auth_hash, authHash)) return errResp(request, 401, 'Wrong vault passphrase', 'INVALID_AUTH');
          return jsonResp(request, { ok: true, id, version: row.version, updatedAt: row.updated_at, ciphertext: row.ciphertext });
        } else {
          const ipRl = checkRateLimit('vault_del_ip', clientIp, 20, 600000);
          if (!ipRl.ok) return rateLimitResp(request, ipRl.retryAfterSec, 'Too many vault deletes; try again shortly');
          const row = await env.DB.prepare('SELECT auth_hash FROM vaults WHERE id = ?').bind(id).first();
          if (!row) return errResp(request, 404, 'Vault not found', 'NOT_FOUND');
          const authHash = await sha256Hex(token);
          if (!timingSafeEqualHex(row.auth_hash, authHash)) return errResp(request, 401, 'Wrong vault passphrase', 'INVALID_AUTH');
          await env.DB.prepare('DELETE FROM vaults WHERE id = ?').bind(id).run();
          return jsonResp(request, { ok: true, deleted: true });
        }
      }

      if (request.method === 'GET' && path === '/api/push/key') {
        return jsonResp(request, { ok: true, publicKey: env.VAPID_PUBLIC_KEY || null });
      }

      if (request.method === 'POST' && path === '/api/push/schedule') {
        if (!env.REST_ALARM || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) {
          return errResp(request, 503, 'Push service not configured');
        }
        const parsed = await readJsonBody(request);
        if (parsed.tooLarge) return errResp(request, 413, 'Payload too large');
        if (parsed.invalid) return errResp(request, 400, 'Invalid JSON body');
        const sub = validatePushSubscription(parsed.data.subscription);
        if (!sub) return errResp(request, 400, 'Invalid push subscription');
        const delaySec = Math.round(num(parsed.data.delaySec, 5, 900));
        const label = String(parsed.data.label || 'REST').trim().slice(0, 48) || 'REST';
        const endAt = Date.now() + delaySec * 1000;
        const stub = env.REST_ALARM.getByName(await sha256Hex(sub.endpoint));
        const sched = await stub.schedule({
          endpoint: sub.endpoint,
          p256dh: sub.p256dh,
          auth: sub.auth,
          label,
          endAt
        });
        if (sched && sched.rateLimited) {
          return rateLimitResp(request, sched.retryAfterSec, 'Too many push timer schedules; try again shortly');
        }
        return jsonResp(request, { ok: true, scheduledAt: endAt });
      }

      if (request.method === 'POST' && path === '/api/push/cancel') {
        if (!env.REST_ALARM) return jsonResp(request, { ok: true });
        const parsed = await readJsonBody(request);
        if (parsed.tooLarge) return errResp(request, 413, 'Payload too large');
        if (parsed.invalid) return errResp(request, 400, 'Invalid JSON body');
        const endpoint = String((parsed.data && parsed.data.endpoint) || '').trim();
        if (!isAllowedPushEndpoint(endpoint)) return errResp(request, 400, 'Invalid push endpoint');
        const stub = env.REST_ALARM.getByName(await sha256Hex(endpoint));
        await stub.cancel();
        return jsonResp(request, { ok: true });
      }

      if (request.method === 'POST' && path === '/api/register') {
        const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
        const ipRl = checkRateLimit('reg_ip', clientIp, 10, 600000);
        if (!ipRl.ok) return rateLimitResp(request, ipRl.retryAfterSec, 'Too many registrations from this network; try again later');
        const glRl = checkRateLimit('reg_all', 'global', 100, 600000);
        if (!glRl.ok) return rateLimitResp(request, glRl.retryAfterSec, 'Registration limit reached temporarily; try again later');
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
        const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
        const ipRl = checkRateLimit('rec_ip', clientIp, 15, 600000);
        if (!ipRl.ok) return rateLimitResp(request, ipRl.retryAfterSec, 'Too many recovery attempts; try again later');
        const glRl = checkRateLimit('rec_all', 'global', 150, 600000);
        if (!glRl.ok) return rateLimitResp(request, glRl.retryAfterSec, 'Recovery limit reached temporarily; try again later');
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
          if (!caller) return errResp(request, 401, 'Sign in to view Friends leaderboards', 'AUTH_REQUIRED');
          const code = normalizeGroupCode(url.searchParams.get('code'));
          if (!code) return errResp(request, 400, 'Group code is required');
          const grp = await env.DB.prepare('SELECT * FROM groups WHERE code = ?').bind(code).first();
          if (!grp) return errResp(request, 404, 'Friends group not found');
          const member = await env.DB.prepare(
            'SELECT 1 AS ok FROM group_members WHERE group_id = ? AND lifter_id = ?'
          ).bind(grp.id, caller.id).first();
          if (!member) return errResp(request, 403, 'Join this group first to view its leaderboard', 'NOT_MEMBER');
          groupInfo = { id: grp.id, code: grp.code, name: grp.name, isOwner: grp.owner_id === caller.id };

          const res = await env.DB.prepare(
            `SELECT l.* FROM lifters l
             INNER JOIN group_members gm ON gm.lifter_id = l.id
             WHERE gm.group_id = ?
             ORDER BY ${orderSqlForMetric(metric)}`
          ).bind(grp.id).all();
          allRows = res.results || [];
        } else {
          const cap = 200;
          if (metric === 'muscle' && muscle) {
            const musclePath = '$.' + muscle;
            const res = await env.DB.prepare(
              `SELECT * FROM lifters
               WHERE opted_global = 1 AND verified = 1 AND sessions_all >= 1
               ORDER BY CAST(COALESCE(json_extract(muscles_json, ?), 0) AS REAL) DESC, vol_30d DESC
               LIMIT ?`
            ).bind(musclePath, cap).all();
            allRows = res.results || [];
          } else {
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
