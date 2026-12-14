"use strict";

require("dotenv").config();
const path = require("path");
const express = require("express");
const session = require("express-session");
const rateLimit = require("express-rate-limit");

const { getDb, closeDb, getDbPath } = require("./db/database");
const { runMigrations } = require("./db/migrate");
const { SqliteSessionStore } = require("./middleware/sqliteSessionStore");
const { errorHandler } = require("./middleware/errorHandler");
const { startScheduler, stopScheduler } = require("./jobs/scheduler");

const authRoutes = require("./routes/authRoutes");
const gamesRoutes = require("./routes/gamesRoutes");
const steamRoutes = require("./routes/steamRoutes");
const videosRoutes = require("./routes/videosRoutes");
const analysisRoutes = require("./routes/analysisRoutes");
const settingsRoutes = require("./routes/settingsRoutes");
const importExportRoutes = require("./routes/importExportRoutes");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const SESSION_SECRET = process.env.SESSION_SECRET || "dev-only-change-me-in-env";

if (!process.env.SESSION_SECRET && process.env.NODE_ENV === "production") {
  console.error("FATAL: SESSION_SECRET environment variable must be set in production.");
  process.exit(1);
}

runMigrations();

app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));

// Allow local dev origins and any explicitly configured CORS_ORIGIN entries
const allowedCorsOrigins = String(process.env.CORS_ORIGIN || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

app.use("/api/", (req, res, next) => {
  const origin = req.headers.origin;
  const isLocalOrigin =
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin || "") ||
    (process.env.NODE_ENV !== "production" && origin === "null");

  if (origin && (isLocalOrigin || allowedCorsOrigins.includes(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
  }
  next();
});

// General API rate limit
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many API requests, please slow down." }
});
app.use("/api/", apiLimiter);

// Session cookies: httpOnly + sameSite=lax
app.use(
  session({
    name: "game_radar_sid",
    store: new SqliteSessionStore({ ttlMs: 7 * 24 * 60 * 60 * 1000 }),
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 7 * 24 * 60 * 60 * 1000
    }
  })
);

// Health check route
app.get("/health", (req, res) => {
  try {
    const db = getDb();
    db.prepare("SELECT 1").get();
    res.json({
      ok: true,
      db: "connected",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ ok: false, db: "error", error: err.message });
  }
});

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/games", gamesRoutes);
app.use("/api/steam", steamRoutes);
app.use("/api/videos", videosRoutes);
app.use("/api/analysis", analysisRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api", importExportRoutes);

// Serve Phase 2 client files from /public
const publicDir = path.resolve(__dirname, "..", "public");
app.use(express.static(publicDir));

// Fallback to index.html for root/unknown non-API paths
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(publicDir, "index.html"));
});

// Central error handling middleware
app.use(errorHandler);

if (require.main === module) {
  const dbPath = getDbPath();
  if (
    process.env.RAILWAY_ENVIRONMENT &&
    !dbPath.startsWith("/data") &&
    !(process.env.RAILWAY_VOLUME_MOUNT_PATH && dbPath.startsWith(process.env.RAILWAY_VOLUME_MOUNT_PATH))
  ) {
    console.warn(
      `[Startup Warning] SQLite path (${dbPath}) is outside a persistent volume (/data). Attach a Railway Volume at /data and set DATABASE_PATH=/data/game-radar.sqlite to avoid losing data on redeploy.`
    );
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`Game Radar server listening on http://${HOST}:${PORT}`);
    console.log(`SQLite database path: ${dbPath}`);
    startScheduler();
  });

  const shutdown = () => {
    stopScheduler();
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

module.exports = { app };
