-- FORGE Leaderboards D1 Schema (opt-in summary stats only; no raw workout logs)

CREATE TABLE IF NOT EXISTS lifters (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  handle TEXT NOT NULL,
  handle_lower TEXT NOT NULL UNIQUE,
  bw_kg REAL,
  vol_7d REAL NOT NULL DEFAULT 0,
  vol_30d REAL NOT NULL DEFAULT 0,
  vol_all REAL NOT NULL DEFAULT 0,
  vol_rel_30d REAL NOT NULL DEFAULT 0,
  streak_weeks INTEGER NOT NULL DEFAULT 0,
  sessions_30d INTEGER NOT NULL DEFAULT 0,
  sessions_all INTEGER NOT NULL DEFAULT 0,
  adherence_pct INTEGER NOT NULL DEFAULT 0,
  sets_all INTEGER NOT NULL DEFAULT 0,
  e1_squat REAL NOT NULL DEFAULT 0,
  e1_bench REAL NOT NULL DEFAULT 0,
  e1_deadlift REAL NOT NULL DEFAULT 0,
  e1_ohp REAL NOT NULL DEFAULT 0,
  e1_pullup REAL NOT NULL DEFAULT 0,
  sbd_total REAL NOT NULL DEFAULT 0,
  sbd_rel REAL NOT NULL DEFAULT 0,
  top_muscle_id TEXT,
  top_muscle_name TEXT,
  top_muscle_sets REAL NOT NULL DEFAULT 0,
  muscles_json TEXT NOT NULL DEFAULT '{}',
  verified INTEGER NOT NULL DEFAULT 1,
  opted_global INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL,
  lifter_id TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (group_id, lifter_id)
);

CREATE INDEX IF NOT EXISTS idx_lifters_global_vol30 ON lifters(opted_global, verified, vol_30d DESC);
CREATE INDEX IF NOT EXISTS idx_lifters_global_streak ON lifters(opted_global, verified, streak_weeks DESC, sessions_30d DESC);
CREATE INDEX IF NOT EXISTS idx_lifters_global_sbd ON lifters(opted_global, verified, sbd_total DESC);
CREATE INDEX IF NOT EXISTS idx_lifters_global_sbdrel ON lifters(opted_global, verified, sbd_rel DESC);
CREATE INDEX IF NOT EXISTS idx_gm_lifter ON group_members(lifter_id);

CREATE TABLE IF NOT EXISTS vaults (
  id TEXT PRIMARY KEY,
  auth_hash TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  ciphertext TEXT NOT NULL,
  byte_len INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
