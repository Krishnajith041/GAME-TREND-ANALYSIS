"use strict";

const express = require("express");
const { getDb } = require("../db/database");
const { requireAuth } = require("../middleware/auth");
const { asyncHandler, HttpError } = require("../middleware/errorHandler");
const {
  validatePlatform,
  isValidSteamAppId,
  extractYouTubeVideoId,
  parseNonNegativeInt,
  parsePositiveInt
} = require("../utils/validators");

const router = express.Router();
router.use(requireAuth);

function csvEscape(value) {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCsvText(text) {
  const rows = [];
  let currentRow = [];
  let currentVal = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentVal += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentVal += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentVal);
      currentVal = "";
    } else if (ch === "\r" && next === "\n") {
      currentRow.push(currentVal);
      rows.push(currentRow);
      currentRow = [];
      currentVal = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      currentRow.push(currentVal);
      rows.push(currentRow);
      currentRow = [];
      currentVal = "";
    } else {
      currentVal += ch;
    }
  }

  if (currentVal.length > 0 || currentRow.length > 0) {
    currentRow.push(currentVal);
    rows.push(currentRow);
  }
  return rows;
}

/**
 * One-time import from Phase 1 browser localStorage payload.
 */
router.post(
  "/import/localstorage",
  asyncHandler(async (req, res) => {
    const games = Array.isArray(req.body?.games) ? req.body.games : [];
    const videos = Array.isArray(req.body?.videos) ? req.body.videos : [];
    const baseline = Number(req.body?.baselineViewsPerDay) || 0;
    const plannedGameName = String(req.body?.plannedGameName || "").trim();

    const db = getDb();
    let gamesImported = 0;
    let videosImported = 0;

    const tx = db.transaction(() => {
      if (baseline > 0) {
        db.prepare("UPDATE users SET baseline_override = ? WHERE id = ?")
          .run(Math.round(baseline), req.userId);
      }

      for (const g of games) {
        const name = String(g?.name || "").trim();
        if (!name) continue;
        const platform = validatePlatform(g?.platform) || "PC";
        const genre = String(g?.genre || "Other").trim().slice(0, 60) || "Other";
        const steamAppId = isValidSteamAppId(g?.steamAppId) ? String(g?.steamAppId || "").trim() : "";
        const epicName = String(g?.epicName || "").trim().slice(0, 80);
        const canPlay = g?.canPlayNow === "No" ? "No" : "Yes";
        const notes = String(g?.notes || "").trim().slice(0, 1000);
        const isPlanned = plannedGameName && name.toLowerCase() === plannedGameName.toLowerCase() ? 1 : 0;

        const existing = db
          .prepare("SELECT id FROM games WHERE user_id = ? AND name = ? COLLATE NOCASE")
          .get(req.userId, name);
        if (!existing) {
          db.prepare(`
            INSERT INTO games (user_id, name, platform, genre, steam_appid, epic_name, can_play, notes, is_planned)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(req.userId, name, platform, genre, steamAppId, epicName, canPlay, notes, isPlanned);
          gamesImported++;
        }
      }

      for (const v of videos) {
        const gameName = String(v?.gameName || "").trim();
        const title = String(v?.title || "").trim();
        if (!gameName || !title) continue;

        let game = db
          .prepare("SELECT id FROM games WHERE user_id = ? AND name = ? COLLATE NOCASE")
          .get(req.userId, gameName);
        if (!game) {
          const info = db
            .prepare("INSERT INTO games (user_id, name, platform, genre) VALUES (?, ?, 'PC', 'Other')")
            .run(req.userId, gameName);
          game = { id: info.lastInsertRowid };
        }

        const ytId =
          extractYouTubeVideoId(v?.url || "") ||
          `imp_${String(v?.id || Date.now()).replace(/[^A-Za-z0-9_-]/g, "").slice(-7)}`.padEnd(11, "0").slice(0, 11);

        const existingVid = db
          .prepare("SELECT id FROM videos WHERE user_id = ? AND video_id = ?")
          .get(req.userId, ytId);
        if (existingVid) continue;

        const info = db.prepare(`
          INSERT INTO videos (user_id, video_id, game_id, title, url, published_at, subscribers_at_upload)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          req.userId,
          ytId,
          game.id,
          title.slice(0, 180),
          v?.url || `https://www.youtube.com/watch?v=${ytId}`,
          v?.uploadDate || new Date().toISOString(),
          parsePositiveInt(v?.subscribersAtUpload) || 1
        );

        const videoDbId = info.lastInsertRowid;
        const snaps = v?.snapshots || {};
        for (const [key, mark] of [["day1", "1"], ["day3", "3"], ["day7", "7"], ["day14", "14"]]) {
          const s = snaps[key];
          if (!s || s.views === "" || s.views === undefined) continue;
          db.prepare(`
            INSERT INTO video_stats (video_id, collected_at, day_mark, views, likes, comments)
            VALUES (?, datetime('now'), ?, ?, ?, ?)
          `).run(videoDbId, mark, parseNonNegativeInt(s.views) || 0, parseNonNegativeInt(s.likes) || 0, parseNonNegativeInt(s.comments) || 0);

          if (s.impressions !== "" || s.ctr !== "" || s.avgViewDuration) {
            db.prepare(`
              INSERT OR REPLACE INTO studio_metrics (video_id, day_mark, impressions, ctr, avg_view_duration, updated_at)
              VALUES (?, ?, ?, ?, ?, datetime('now'))
            `).run(
              videoDbId,
              mark,
              s.impressions !== "" && s.impressions !== undefined ? parseNonNegativeInt(s.impressions) : null,
              s.ctr !== "" && s.ctr !== undefined ? Number(s.ctr) : null,
              String(s.avgViewDuration || "").slice(0, 20)
            );
          }
        }
        videosImported++;
      }
    });

    tx();
    res.json({ ok: true, gamesImported, videosImported });
  })
);

const CSV_HEADERS = [
  "record_type", "id", "name", "platform", "genre", "steamAppId", "epicName", "canPlayNow", "notes",
  "title", "url", "uploadDate", "subscribersAtUpload",
  "day1_views", "day1_likes", "day1_comments", "day1_impressions", "day1_ctr", "day1_avd",
  "day3_views", "day3_likes", "day3_comments", "day3_impressions", "day3_ctr", "day3_avd",
  "day7_views", "day7_likes", "day7_comments", "day7_impressions", "day7_ctr", "day7_avd",
  "day14_views", "day14_likes", "day14_comments", "day14_impressions", "day14_ctr", "day14_avd",
  "meta_baseline", "meta_plannedGame"
];

router.get(
  "/export/csv",
  asyncHandler(async (req, res) => {
    const db = getDb();
    const user = db.prepare("SELECT baseline_override FROM users WHERE id = ?").get(req.userId);
    const games = db.prepare("SELECT * FROM games WHERE user_id = ? ORDER BY id ASC").all(req.userId);
    const videos = db.prepare(`
      SELECT v.*, g.name AS game_name
      FROM videos v JOIN games g ON g.id = v.game_id
      WHERE v.user_id = ? ORDER BY v.id ASC
    `).all(req.userId);

    const planned = games.find((g) => g.is_planned);
    const rows = [CSV_HEADERS.join(",")];

    const metaRow = new Array(CSV_HEADERS.length).fill("");
    metaRow[0] = "meta";
    metaRow[37] = String(user?.baseline_override || 0);
    metaRow[38] = planned ? planned.name : "";
    rows.push(metaRow.map(csvEscape).join(","));

    for (const g of games) {
      const r = new Array(CSV_HEADERS.length).fill("");
      r[0] = "game";
      r[1] = g.id;
      r[2] = g.name;
      r[3] = g.platform;
      r[4] = g.genre;
      r[5] = g.steam_appid || "";
      r[6] = g.epic_name || "";
      r[7] = g.can_play;
      r[8] = g.notes || "";
      rows.push(r.map(csvEscape).join(","));
    }

    for (const v of videos) {
      const r = new Array(CSV_HEADERS.length).fill("");
      r[0] = "video";
      r[1] = v.video_id;
      r[2] = v.game_name;
      r[9] = v.title;
      r[10] = v.url;
      r[11] = v.published_at;
      r[12] = String(v.subscribers_at_upload);

      const marks = [["1", 13], ["3", 19], ["7", 25], ["14", 31]];
      for (const [mark, startIdx] of marks) {
        const st = db.prepare("SELECT * FROM video_stats WHERE video_id = ? AND day_mark = ? ORDER BY id DESC LIMIT 1").get(v.id, mark);
        const sm = db.prepare("SELECT * FROM studio_metrics WHERE video_id = ? AND day_mark = ?").get(v.id, mark);
        if (st) {
          r[startIdx] = st.views;
          r[startIdx + 1] = st.likes;
          r[startIdx + 2] = st.comments;
        }
        if (sm) {
          r[startIdx + 3] = sm.impressions ?? "";
          r[startIdx + 4] = sm.ctr ?? "";
          r[startIdx + 5] = sm.avg_view_duration || "";
        }
      }
      rows.push(r.map(csvEscape).join(","));
    }

    const today = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="game-radar-backup-${today}.csv"`);
    res.send(rows.join("\r\n"));
  })
);

/**
 * Supports both Game Radar CSV backups and YouTube Studio CSV exports (studio_metrics).
 */
router.post(
  "/import/csv",
  asyncHandler(async (req, res) => {
    const csvText = String(req.body?.csvText || "");
    const parsed = parseCsvText(csvText);
    if (parsed.length < 2) {
      throw new HttpError(400, "CSV file is empty or missing data rows.");
    }

    const header = parsed[0].map((h) => h.trim());
    const idxOf = (col) => header.indexOf(col);
    const db = getDb();

    // Detect YouTube Studio CSV export format (Content / Video title + Impressions + Impressions click-through rate (%))
    const isStudioCsv =
      idxOf("record_type") === -1 &&
      (idxOf("Content") !== -1 || idxOf("Video title") !== -1) &&
      idxOf("Impressions") !== -1;

    if (isStudioCsv) {
      let studioUpdated = 0;
      const contentIdx = idxOf("Content");
      const titleIdx = idxOf("Video title");
      const impIdx = idxOf("Impressions");
      const ctrIdx = header.findIndex((h) => h.toLowerCase().includes("click-through"));
      const avdIdx = header.findIndex((h) => h.toLowerCase().includes("average view duration"));

      const tx = db.transaction(() => {
        for (let i = 1; i < parsed.length; i++) {
          const row = parsed[i];
          if (!row || !row.length) continue;
          const ytId = contentIdx !== -1 ? String(row[contentIdx] || "").trim() : "";
          const title = titleIdx !== -1 ? String(row[titleIdx] || "").trim() : "";
          const video =
            (ytId && db.prepare("SELECT id FROM videos WHERE user_id = ? AND video_id = ?").get(req.userId, ytId)) ||
            (title && db.prepare("SELECT id FROM videos WHERE user_id = ? AND title = ? COLLATE NOCASE").get(req.userId, title));
          if (!video) continue;

          const imp = parseNonNegativeInt(row[impIdx]);
          const ctr = ctrIdx !== -1 && row[ctrIdx] !== "" ? Number(String(row[ctrIdx]).replace("%", "")) : null;
          const avd = avdIdx !== -1 ? String(row[avdIdx] || "").trim().slice(0, 20) : "";

          db.prepare(`
            INSERT INTO studio_metrics (video_id, day_mark, impressions, ctr, avg_view_duration, updated_at)
            VALUES (?, 'manual', ?, ?, ?, datetime('now'))
            ON CONFLICT(video_id, day_mark) DO UPDATE SET
              impressions = excluded.impressions,
              ctr = excluded.ctr,
              avg_view_duration = excluded.avg_view_duration,
              updated_at = datetime('now')
          `).run(video.id, imp, Number.isFinite(ctr) ? ctr : null, avd);
          studioUpdated++;
        }
      });
      tx();
      return res.json({ mode: "youtube_studio", studioUpdated });
    }

    if (idxOf("record_type") === -1) {
      throw new HttpError(400, "Unrecognized CSV format. Use a Game Radar backup CSV or YouTube Studio export CSV.");
    }

    let gamesImported = 0;
    let videosImported = 0;

    const tx = db.transaction(() => {
      let plannedName = "";
      for (let i = 1; i < parsed.length; i++) {
        const row = parsed[i];
        if (!row || row.every((c) => c.trim() === "")) continue;
        const get = (col) => {
          const idx = idxOf(col);
          return idx !== -1 && idx < row.length ? row[idx].trim() : "";
        };

        const type = get("record_type");
        if (type === "meta") {
          const base = parsePositiveInt(get("meta_baseline"));
          if (base !== null) {
            db.prepare("UPDATE users SET baseline_override = ? WHERE id = ?").run(base, req.userId);
          }
          plannedName = get("meta_plannedGame");
        } else if (type === "game") {
          const name = get("name");
          if (!name) continue;
          const existing = db.prepare("SELECT id FROM games WHERE user_id = ? AND name = ? COLLATE NOCASE").get(req.userId, name);
          if (!existing) {
            db.prepare(`
              INSERT INTO games (user_id, name, platform, genre, steam_appid, epic_name, can_play, notes, is_planned)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              req.userId,
              name,
              validatePlatform(get("platform")) || "PC",
              get("genre") || "Other",
              isValidSteamAppId(get("steamAppId")) ? get("steamAppId") : "",
              get("epicName"),
              get("canPlayNow") === "No" ? "No" : "Yes",
              get("notes"),
              plannedName && name.toLowerCase() === plannedName.toLowerCase() ? 1 : 0
            );
            gamesImported++;
          }
        } else if (type === "video") {
          const title = get("title");
          const gameName = get("name");
          if (!title || !gameName) continue;

          let game = db.prepare("SELECT id FROM games WHERE user_id = ? AND name = ? COLLATE NOCASE").get(req.userId, gameName);
          if (!game) {
            const gInfo = db.prepare("INSERT INTO games (user_id, name, platform, genre) VALUES (?, ?, 'PC', 'Other')").run(req.userId, gameName);
            game = { id: gInfo.lastInsertRowid };
          }

          const ytId = extractYouTubeVideoId(get("url")) || extractYouTubeVideoId(get("id")) || `csv_${i}_${Date.now()}`.slice(0, 11);
          const existingVid = db.prepare("SELECT id FROM videos WHERE user_id = ? AND video_id = ?").get(req.userId, ytId);
          if (existingVid) continue;

          const vInfo = db.prepare(`
            INSERT INTO videos (user_id, video_id, game_id, title, url, published_at, subscribers_at_upload)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).run(
            req.userId,
            ytId,
            game.id,
            title.slice(0, 180),
            get("url") || `https://www.youtube.com/watch?v=${ytId}`,
            get("uploadDate") || new Date().toISOString(),
            parsePositiveInt(get("subscribersAtUpload")) || 1
          );
          const videoDbId = vInfo.lastInsertRowid;

          for (const [prefix, mark] of [["day1", "1"], ["day3", "3"], ["day7", "7"], ["day14", "14"]]) {
            const vStr = get(`${prefix}_views`);
            if (vStr !== "") {
              db.prepare("INSERT INTO video_stats (video_id, collected_at, day_mark, views, likes, comments) VALUES (?, datetime('now'), ?, ?, ?, ?)")
                .run(videoDbId, mark, parseNonNegativeInt(vStr) || 0, parseNonNegativeInt(get(`${prefix}_likes`)) || 0, parseNonNegativeInt(get(`${prefix}_comments`)) || 0);
            }
            const imp = get(`${prefix}_impressions`);
            const ctr = get(`${prefix}_ctr`);
            const avd = get(`${prefix}_avd`);
            if (imp !== "" || ctr !== "" || avd !== "") {
              db.prepare(`
                INSERT OR REPLACE INTO studio_metrics (video_id, day_mark, impressions, ctr, avg_view_duration, updated_at)
                VALUES (?, ?, ?, ?, ?, datetime('now'))
              `).run(videoDbId, mark, imp !== "" ? parseNonNegativeInt(imp) : null, ctr !== "" ? Number(ctr) : null, avd);
            }
          }
          videosImported++;
        }
      }
    });

    tx();
    res.json({ mode: "game_radar", gamesImported, videosImported });
  })
);

router.post(
  "/reset",
  asyncHandler(async (req, res) => {
    const db = getDb();
    db.transaction(() => {
      db.prepare("DELETE FROM videos WHERE user_id = ?").run(req.userId);
      db.prepare("DELETE FROM games WHERE user_id = ?").run(req.userId);
      db.prepare("UPDATE users SET baseline_override = NULL WHERE id = ?").run(req.userId);
    })();
    res.json({ ok: true });
  })
);

module.exports = router;
