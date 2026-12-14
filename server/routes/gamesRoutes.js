"use strict";

const express = require("express");
const { getDb } = require("../db/database");
const { requireAuth } = require("../middleware/auth");
const { asyncHandler, HttpError } = require("../middleware/errorHandler");
const {
  validatePlatform,
  validateEpicStatus,
  isValidSteamAppId,
  normalizeSteamAppId,
  isValidIsoDate,
  todayDateStr
} = require("../utils/validators");
const { recordDailySnapshotForGame } = require("../services/steamService");
const { setManualEpicStatus, getLatestEpicStatus } = require("../services/epicService");
const { fetchCompetitionForGame } = require("../services/youtubeService");

const router = express.Router();
router.use(requireAuth);

function getOwnedGameOrThrow(userId, gameId) {
  const id = Number(gameId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, "Invalid game ID.");
  }
  const db = getDb();
  const game = db
    .prepare("SELECT * FROM games WHERE id = ? AND user_id = ?")
    .get(id, userId);
  if (!game) {
    throw new HttpError(404, "Game not found.");
  }
  return game;
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const db = getDb();
    const games = db
      .prepare("SELECT * FROM games WHERE user_id = ? ORDER BY created_at DESC, id DESC")
      .all(req.userId);

    const formatted = games.map((g) => {
      const epic = getLatestEpicStatus(g.id);
      const latestSteam = db
        .prepare("SELECT date, players, fetched_at FROM steam_daily WHERE game_id = ? ORDER BY date DESC LIMIT 1")
        .get(g.id);
      return {
        id: g.id,
        name: g.name,
        platform: g.platform,
        genre: g.genre,
        steamAppId: g.steam_appid || "",
        epicName: g.epic_name || "",
        canPlayNow: g.can_play,
        notes: g.notes || "",
        isPlanned: Boolean(g.is_planned),
        epicStatus: epic.status,
        epicDate: epic.date,
        latestSteamPlayers: latestSteam ? latestSteam.players : null,
        latestSteamDate: latestSteam ? latestSteam.date : null
      };
    });

    res.json({ games: formatted, lastUpdated: new Date().toISOString() });
  })
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const platform = validatePlatform(req.body?.platform || "PC");
    const genre = String(req.body?.genre || "Other").trim().slice(0, 60) || "Other";
    const steamAppId = normalizeSteamAppId(req.body?.steamAppId || "");
    const epicName = String(req.body?.epicName || "").trim().slice(0, 80);
    const canPlayNow = req.body?.canPlayNow === "No" ? "No" : "Yes";
    const notes = String(req.body?.notes || "").trim().slice(0, 1000);

    if (!name || name.length > 100) {
      throw new HttpError(400, "Game name is required (1-100 characters).");
    }
    if (!platform) {
      throw new HttpError(400, "Platform must be PC, Console, or Mobile.");
    }
    if (!isValidSteamAppId(steamAppId)) {
      throw new HttpError(400, "Steam App ID must contain only digits.");
    }

    const db = getDb();
    const dup = db
      .prepare("SELECT id FROM games WHERE user_id = ? AND name = ? COLLATE NOCASE")
      .get(req.userId, name);
    if (dup) {
      throw new HttpError(409, `"${name}" is already in your game list.`);
    }

    const info = db
      .prepare(`
        INSERT INTO games (user_id, name, platform, genre, steam_appid, epic_name, can_play, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(req.userId, name, platform, genre, steamAppId, epicName, canPlayNow, notes);

    const created = db.prepare("SELECT * FROM games WHERE id = ?").get(info.lastInsertRowid);
    res.status(201).json({
      game: {
        id: created.id,
        name: created.name,
        platform: created.platform,
        genre: created.genre,
        steamAppId: created.steam_appid || "",
        epicName: created.epic_name || "",
        canPlayNow: created.can_play,
        notes: created.notes || "",
        isPlanned: Boolean(created.is_planned)
      }
    });
  })
);

router.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const existing = getOwnedGameOrThrow(req.userId, req.params.id);
    const name = String(req.body?.name || "").trim();
    const platform = validatePlatform(req.body?.platform || existing.platform);
    const genre = String(req.body?.genre || "Other").trim().slice(0, 60) || "Other";
    const steamAppId = normalizeSteamAppId(req.body?.steamAppId ?? existing.steam_appid ?? "");
    const epicName = String(req.body?.epicName ?? existing.epic_name ?? "").trim().slice(0, 80);
    const canPlayNow = req.body?.canPlayNow === "No" ? "No" : "Yes";
    const notes = String(req.body?.notes ?? existing.notes ?? "").trim().slice(0, 1000);

    if (!name || name.length > 100) {
      throw new HttpError(400, "Game name is required (1-100 characters).");
    }
    if (!platform) {
      throw new HttpError(400, "Platform must be PC, Console, or Mobile.");
    }
    if (!isValidSteamAppId(steamAppId)) {
      throw new HttpError(400, "Steam App ID must contain only digits.");
    }

    const db = getDb();
    const dup = db
      .prepare("SELECT id FROM games WHERE user_id = ? AND name = ? COLLATE NOCASE AND id != ?")
      .get(req.userId, name, existing.id);
    if (dup) {
      throw new HttpError(409, `"${name}" is already in your game list.`);
    }

    db.prepare(`
      UPDATE games
      SET name = ?, platform = ?, genre = ?, steam_appid = ?, epic_name = ?, can_play = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ? AND user_id = ?
    `).run(name, platform, genre, steamAppId, epicName, canPlayNow, notes, existing.id, req.userId);

    const updated = db.prepare("SELECT * FROM games WHERE id = ?").get(existing.id);
    res.json({
      game: {
        id: updated.id,
        name: updated.name,
        platform: updated.platform,
        genre: updated.genre,
        steamAppId: updated.steam_appid || "",
        epicName: updated.epic_name || "",
        canPlayNow: updated.can_play,
        notes: updated.notes || "",
        isPlanned: Boolean(updated.is_planned)
      }
    });
  })
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const existing = getOwnedGameOrThrow(req.userId, req.params.id);
    const db = getDb();
    db.prepare("DELETE FROM games WHERE id = ? AND user_id = ?").run(existing.id, req.userId);
    res.json({ ok: true });
  })
);

router.post(
  "/:id/plan",
  asyncHandler(async (req, res) => {
    const game = getOwnedGameOrThrow(req.userId, req.params.id);
    const db = getDb();
    const nextPlanned = !Boolean(game.is_planned);

    db.prepare("UPDATE games SET is_planned = 0 WHERE user_id = ?").run(req.userId);
    if (nextPlanned) {
      db.prepare("UPDATE games SET is_planned = 1 WHERE id = ? AND user_id = ?").run(game.id, req.userId);
    }

    res.json({ plannedGameName: nextPlanned ? game.name : "" });
  })
);

router.post(
  "/:id/epic-status",
  asyncHandler(async (req, res) => {
    const game = getOwnedGameOrThrow(req.userId, req.params.id);
    const status = validateEpicStatus(req.body?.status);
    const date = req.body?.date ? String(req.body.date).trim() : todayDateStr();

    if (!status) {
      throw new HttpError(400, "Epic status must be featured, free, or none.");
    }
    if (!isValidIsoDate(date)) {
      throw new HttpError(400, "Date must be YYYY-MM-DD.");
    }

    const updated = setManualEpicStatus(game.id, date, status);
    res.json({ epicStatus: updated });
  })
);

router.post(
  "/:id/steam-snapshot",
  asyncHandler(async (req, res) => {
    const game = getOwnedGameOrThrow(req.userId, req.params.id);
    if (!game.steam_appid) {
      throw new HttpError(400, "Add a Steam App ID to this game first.");
    }
    const result = await recordDailySnapshotForGame(game);
    res.json({ snapshot: result });
  })
);

router.post(
  "/:id/youtube-competition",
  asyncHandler(async (req, res) => {
    const game = getOwnedGameOrThrow(req.userId, req.params.id);
    const forceRefresh = Boolean(req.body?.forceRefresh);
    const competition = await fetchCompetitionForGame(game, { forceRefresh });
    res.json({ competition });
  })
);

module.exports = router;
