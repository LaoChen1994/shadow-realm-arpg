-- 《暗影纪元：遗忘圣域》Cloudflare D1 Production Schema (Minimal-Index Write-Optimized)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS saves (
  user_id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  hero_name TEXT NOT NULL,
  class_id TEXT NOT NULL,
  level INTEGER NOT NULL,
  power_score INTEGER NOT NULL,
  highest_rift_tier INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saves_leaderboard ON saves (power_score DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS market_listings (
  id TEXT PRIMARY KEY,
  seller_user_id TEXT NOT NULL,
  seller_username TEXT NOT NULL,
  seller_hero_name TEXT NOT NULL,
  item_json TEXT NOT NULL,
  price INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS market_mailbox (
  user_id TEXT PRIMARY KEY,
  pending_gold INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS guilds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_lower TEXT NOT NULL UNIQUE,
  tag TEXT NOT NULL,
  notice TEXT NOT NULL,
  level INTEGER NOT NULL,
  exp INTEGER NOT NULL,
  members_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS world_chat (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  class_id TEXT,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
