"use strict";

require("dotenv").config();
const { getDb, closeDb } = require("./database");

/**
 * Idempotent SQLite schema migration for Game Radar Phase 2.
 */
function runMigrations(db = getDb()) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      channel_url TEXT DEFAULT '',
      baseline_override REAL DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      sess TEXT NOT NULL,
      expired_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_expired ON sessions(expired_at);

    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'PC',
      genre TEXT NOT NULL DEFAULT 'Other',
      steam_appid TEXT DEFAULT '',
      epic_name TEXT DEFAULT '',
      can_play TEXT NOT NULL DEFAULT 'Yes',
      notes TEXT DEFAULT '',
      is_planned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE (user_id, name COLLATE NOCASE)
    );
    CREATE INDEX IF NOT EXISTS idx_games_user ON games(user_id);

    CREATE TABLE IF NOT EXISTS steam_daily (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      players INTEGER NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
      UNIQUE (game_id, date)
    );
    CREATE INDEX IF NOT EXISTS idx_steam_daily_game_date ON steam_daily(game_id, date);

    CREATE TABLE IF NOT EXISTS epic_status (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('featured', 'free', 'none')),
      source TEXT NOT NULL CHECK (source IN ('manual', 'auto')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
      UNIQUE (game_id, date)
    );
    CREATE INDEX IF NOT EXISTS idx_epic_status_game_date ON epic_status(game_id, date);

    CREATE TABLE IF NOT EXISTS youtube_competition (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id INTEGER NOT NULL,
      collected_at TEXT NOT NULL DEFAULT (datetime('now')),
      video_count_sampled INTEGER NOT NULL,
      total_views_sampled INTEGER NOT NULL,
      median_views INTEGER NOT NULL,
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_yt_comp_game_collected ON youtube_competition(game_id, collected_at);

    CREATE TABLE IF NOT EXISTS videos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      video_id TEXT NOT NULL,
      game_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      published_at TEXT NOT NULL,
      subscribers_at_upload INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
      UNIQUE (user_id, video_id)
    );
    CREATE INDEX IF NOT EXISTS idx_videos_user_game ON videos(user_id, game_id);

    CREATE TABLE IF NOT EXISTS video_stats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      video_id INTEGER NOT NULL,
      collected_at TEXT NOT NULL DEFAULT (datetime('now')),
      day_mark TEXT NOT NULL CHECK (day_mark IN ('1', '3', '7', '14', 'manual')),
      views INTEGER NOT NULL DEFAULT 0,
      likes INTEGER NOT NULL DEFAULT 0,
      comments INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_video_stats_vid_mark ON video_stats(video_id, day_mark);

    CREATE TABLE IF NOT EXISTS studio_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      video_id INTEGER NOT NULL,
      day_mark TEXT NOT NULL CHECK (day_mark IN ('1', '3', '7', '14', 'manual')),
      impressions INTEGER DEFAULT NULL,
      ctr REAL DEFAULT NULL,
      avg_view_duration TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
      UNIQUE (video_id, day_mark)
    );

    CREATE TABLE IF NOT EXISTS cache (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      fetched_at INTEGER NOT NULL,
      ttl INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_quota (
      date TEXT PRIMARY KEY,
      units_used INTEGER NOT NULL DEFAULT 0,
      calls_count INTEGER NOT NULL DEFAULT 0,
      quota_exhausted INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS job_runs (
      job_name TEXT PRIMARY KEY,
      last_run_at TEXT NOT NULL,
      status TEXT NOT NULL,
      details TEXT DEFAULT ''
    );
  `);
}

if (require.main === module) {
  runMigrations();
  console.log("Database migrations completed successfully.");
  closeDb();
}

module.exports = { runMigrations };
