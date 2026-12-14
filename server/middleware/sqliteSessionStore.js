"use strict";

const session = require("express-session");
const { getDb } = require("../db/database");

/**
 * Lightweight express-session Store backed by better-sqlite3.
 */
class SqliteSessionStore extends session.Store {
  constructor(options = {}) {
    super();
    this.ttlMs = options.ttlMs || 7 * 24 * 60 * 60 * 1000;
  }

  get(sid, callback) {
    try {
      const db = getDb();
      const row = db
        .prepare("SELECT sess, expired_at FROM sessions WHERE sid = ?")
        .get(sid);
      if (!row) return callback(null, null);
      if (Date.now() > row.expired_at) {
        db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
        return callback(null, null);
      }
      return callback(null, JSON.parse(row.sess));
    } catch (err) {
      return callback(err);
    }
  }

  set(sid, sess, callback) {
    try {
      const db = getDb();
      const maxAge =
        sess && sess.cookie && typeof sess.cookie.maxAge === "number"
          ? sess.cookie.maxAge
          : this.ttlMs;
      const expiredAt = Date.now() + maxAge;
      db.prepare(`
        INSERT INTO sessions (sid, sess, expired_at)
        VALUES (?, ?, ?)
        ON CONFLICT(sid) DO UPDATE SET
          sess = excluded.sess,
          expired_at = excluded.expired_at
      `).run(sid, JSON.stringify(sess), expiredAt);
      callback && callback(null);
    } catch (err) {
      callback && callback(err);
    }
  }

  destroy(sid, callback) {
    try {
      const db = getDb();
      db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
      callback && callback(null);
    } catch (err) {
      callback && callback(err);
    }
  }

  touch(sid, sess, callback) {
    this.set(sid, sess, callback);
  }
}

module.exports = { SqliteSessionStore };
