"use strict";

const { getDb } = require("../db/database");

/**
 * Returns the active user for the request, falling back to the default local
 * user (or creating one on a fresh database) so no login screen is required.
 */
function resolveDefaultUser(req) {
  const db = getDb();

  if (req && req.session && req.session.userId) {
    const sessionUser = db
      .prepare("SELECT id, email, channel_url, baseline_override FROM users WHERE id = ?")
      .get(req.session.userId);
    if (sessionUser) {
      return sessionUser;
    }
  }

  let user = db
    .prepare("SELECT id, email, channel_url, baseline_override FROM users ORDER BY id ASC LIMIT 1")
    .get();

  if (!user) {
    const info = db
      .prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)")
      .run("local@gameradar.local", "no-auth-local-user");
    user = db
      .prepare("SELECT id, email, channel_url, baseline_override FROM users WHERE id = ?")
      .get(info.lastInsertRowid);
  }

  if (req && req.session) {
    req.session.userId = user.id;
    req.session.email = user.email;
  }

  return user;
}

function requireAuth(req, res, next) {
  const user = resolveDefaultUser(req);
  req.userId = user.id;
  next();
}

module.exports = { requireAuth, resolveDefaultUser };
