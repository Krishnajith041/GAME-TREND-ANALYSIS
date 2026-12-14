"use strict";

const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

let dbInstance = null;

function getDbPath() {
  const configured = String(process.env.DATABASE_PATH || "").trim();
  if (configured) {
    return path.resolve(process.cwd(), configured);
  }

  const railwayVolume = String(process.env.RAILWAY_VOLUME_MOUNT_PATH || "").trim();
  if (railwayVolume) {
    return path.join(railwayVolume, "game-radar.sqlite");
  }

  if (process.env.NODE_ENV === "production" && fs.existsSync("/data")) {
    return "/data/game-radar.sqlite";
  }

  return path.resolve(process.cwd(), "./server/db/game-radar.sqlite");
}

function getDb() {
  if (dbInstance) return dbInstance;

  const dbPath = getDbPath();
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  dbInstance = new Database(dbPath);
  dbInstance.pragma("journal_mode = WAL");
  dbInstance.pragma("foreign_keys = ON");
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

module.exports = { getDb, closeDb, getDbPath };
