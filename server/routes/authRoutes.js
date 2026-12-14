"use strict";

const express = require("express");
const bcrypt = require("bcrypt");
const rateLimit = require("express-rate-limit");
const { getDb } = require("../db/database");
const { asyncHandler, HttpError } = require("../middleware/errorHandler");
const { resolveDefaultUser } = require("../middleware/auth");
const { isValidEmail, validatePassword } = require("../utils/validators");

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many authentication attempts. Please try again in 15 minutes." }
});

router.post(
  "/signup",
  authLimiter,
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!isValidEmail(email)) {
      throw new HttpError(400, "Please enter a valid email address.");
    }
    if (!validatePassword(password)) {
      throw new HttpError(400, "Password must be between 8 and 128 characters.");
    }

    const db = getDb();
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) {
      throw new HttpError(409, "An account with that email already exists.");
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const info = db
      .prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)")
      .run(email, passwordHash);

    const userId = info.lastInsertRowid;
    req.session.userId = userId;
    req.session.email = email;

    res.status(201).json({
      user: { id: userId, email, channelUrl: "", baselineOverride: null }
    });
  })
);

router.post(
  "/login",
  authLimiter,
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!isValidEmail(email) || !password) {
      throw new HttpError(400, "Email and password are required.");
    }

    const db = getDb();
    const user = db
      .prepare("SELECT id, email, password_hash, channel_url, baseline_override FROM users WHERE email = ?")
      .get(email);

    if (!user) {
      throw new HttpError(401, "Invalid email or password.");
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      throw new HttpError(401, "Invalid email or password.");
    }

    req.session.userId = user.id;
    req.session.email = user.email;

    res.json({
      user: {
        id: user.id,
        email: user.email,
        channelUrl: user.channel_url || "",
        baselineOverride: user.baseline_override
      }
    });
  })
);

router.post("/logout", (req, res, next) => {
  if (!req.session) {
    return res.json({ ok: true });
  }
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie("game_radar_sid");
    res.json({ ok: true });
  });
});

router.get("/me", (req, res) => {
  const user = resolveDefaultUser(req);
  res.json({
    user: {
      id: user.id,
      email: user.email,
      channelUrl: user.channel_url || "",
      baselineOverride: user.baseline_override
    }
  });
});

module.exports = router;
