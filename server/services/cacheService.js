"use strict";

const { getDb } = require("../db/database");

function getCached(key) {
  const db = getDb();
  const row = db.prepare("SELECT value, fetched_at, ttl FROM cache WHERE key = ?").get(key);
  if (!row) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec - row.fetched_at >= row.ttl) {
    return null;
  }

  try {
    return {
      data: JSON.parse(row.value),
      fetchedAt: new Date(row.fetched_at * 1000).toISOString()
    };
  } catch {
    return null;
  }
}

function getStaleCached(key) {
  const db = getDb();
  const row = db.prepare("SELECT value, fetched_at FROM cache WHERE key = ?").get(key);
  if (!row) return null;
  try {
    return {
      data: JSON.parse(row.value),
      fetchedAt: new Date(row.fetched_at * 1000).toISOString(),
      stale: true
    };
  } catch {
    return null;
  }
}

function setCached(key, value, ttlSeconds) {
  const db = getDb();
  const nowSec = Math.floor(Date.now() / 1000);
  db.prepare(`
    INSERT INTO cache (key, value, fetched_at, ttl)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      fetched_at = excluded.fetched_at,
      ttl = excluded.ttl
  `).run(key, JSON.stringify(value), nowSec, Math.max(1, Number(ttlSeconds) || 3600));
}

function deleteExpiredCache() {
  const db = getDb();
  const nowSec = Math.floor(Date.now() / 1000);
  const info = db.prepare("DELETE FROM cache WHERE (? - fetched_at) >= ttl").run(nowSec);
  return info.changes;
}

module.exports = { getCached, getStaleCached, setCached, deleteExpiredCache };
