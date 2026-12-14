"use strict";

const express = require("express");
const { getDb } = require("../db/database");
const { requireAuth } = require("../middleware/auth");
const { asyncHandler, HttpError } = require("../middleware/errorHandler");
const {
  extractYouTubeVideoId,
  isValidHttpUrl,
  validateDayMark,
  parseNonNegativeInt,
  parsePositiveInt
} = require("../utils/validators");
const { fetchSingleVideoWithChannel, fetchVideosMetadataBatch } = require("../services/youtubeService");

const router = express.Router();
router.use(requireAuth);

function formatVideoRow(videoRow, db) {
  const statsRows = db
    .prepare("SELECT * FROM video_stats WHERE video_id = ? ORDER BY collected_at DESC, id DESC")
    .all(videoRow.id);
  const studioRows = db
    .prepare("SELECT * FROM studio_metrics WHERE video_id = ?")
    .all(videoRow.id);

  const snapshots = {};
  for (const st of statsRows) {
    const key = st.day_mark === "manual" ? "manual" : `day${st.day_mark}`;
    if (!snapshots[key]) {
      snapshots[key] = {
        views: st.views,
        likes: st.likes,
        comments: st.comments,
        collectedAt: st.collected_at,
        impressions: "",
        ctr: "",
        avgViewDuration: ""
      };
    }
  }
  for (const sm of studioRows) {
    const key = sm.day_mark === "manual" ? "manual" : `day${sm.day_mark}`;
    if (!snapshots[key]) {
      snapshots[key] = { views: "", likes: "", comments: "", collectedAt: sm.updated_at };
    }
    snapshots[key].impressions = sm.impressions ?? "";
    snapshots[key].ctr = sm.ctr ?? "";
    snapshots[key].avgViewDuration = sm.avg_view_duration || "";
  }

  return {
    id: videoRow.id,
    ytVideoId: videoRow.video_id,
    gameId: videoRow.game_id,
    gameName: videoRow.game_name,
    title: videoRow.title,
    url: videoRow.url,
    uploadDate: videoRow.published_at,
    subscribersAtUpload: videoRow.subscribers_at_upload,
    snapshots
  };
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = db
      .prepare(`
        SELECT v.*, g.name AS game_name
        FROM videos v
        JOIN games g ON g.id = v.game_id
        WHERE v.user_id = ?
        ORDER BY v.published_at DESC, v.id DESC
      `)
      .all(req.userId);

    const videos = rows.map((r) => formatVideoRow(r, db));
    res.json({ videos, lastUpdated: new Date().toISOString() });
  })
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const gameId = parsePositiveInt(req.body?.gameId);
    const urlInput = String(req.body?.url || "").trim();
    const manualTitle = String(req.body?.title || "").trim();
    const manualDate = String(req.body?.uploadDate || "").trim();
    const manualSubs = parseNonNegativeInt(req.body?.subscribersAtUpload);
    const autoFetch = req.body?.autoFetch !== false;

    if (!gameId) {
      throw new HttpError(400, "Please choose a game.");
    }

    const db = getDb();
    const game = db
      .prepare("SELECT id, name FROM games WHERE id = ? AND user_id = ?")
      .get(gameId, req.userId);
    if (!game) {
      throw new HttpError(404, "Selected game not found.");
    }

    const ytVideoId = extractYouTubeVideoId(urlInput);
    if (!ytVideoId) {
      throw new HttpError(400, "Please paste a valid YouTube video URL (or 11-character video ID).");
    }

    const dup = db
      .prepare("SELECT id FROM videos WHERE user_id = ? AND video_id = ?")
      .get(req.userId, ytVideoId);
    if (dup) {
      throw new HttpError(409, `YouTube video "${ytVideoId}" is already tracked.`);
    }

    let title = manualTitle;
    let publishedAt = manualDate;
    let subscribers = manualSubs;
    let canonicalUrl = isValidHttpUrl(urlInput)
      ? urlInput
      : `https://www.youtube.com/watch?v=${ytVideoId}`;
    let initialStats = null;
    let apiWarning = null;

    if (autoFetch) {
      try {
        const ytMeta = await fetchSingleVideoWithChannel(ytVideoId);
        if (!title) title = ytMeta.title;
        if (!publishedAt && ytMeta.publishedAt) publishedAt = ytMeta.publishedAt;
        if ((subscribers === null || subscribers === 0) && ytMeta.subscribers) {
          subscribers = ytMeta.subscribers;
        }
        if (ytMeta.views !== null && ytMeta.views !== undefined) {
          initialStats = {
            views: ytMeta.views,
            likes: ytMeta.likes,
            comments: ytMeta.comments
          };
        } else if (ytMeta.partialOembed) {
          apiWarning = "Fetched video title via YouTube oEmbed (add a YouTube API key in Settings for automatic views & subscriber sync).";
        }
      } catch (err) {
        apiWarning = err.message;
      }
    }

    if (!title) {
      throw new HttpError(
        400,
        apiWarning
          ? `Could not fetch video title automatically (${apiWarning}). Enter title manually.`
          : "Video title is required."
      );
    }
    if (!publishedAt) {
      publishedAt = new Date().toISOString();
    }
    if (subscribers === null || subscribers <= 0) {
      throw new HttpError(400, "Subscribers at upload must be a positive number.");
    }

    const info = db
      .prepare(`
        INSERT INTO videos (user_id, video_id, game_id, title, url, published_at, subscribers_at_upload)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(req.userId, ytVideoId, game.id, title.slice(0, 180), canonicalUrl, publishedAt, subscribers);

    const newVideoDbId = info.lastInsertRowid;

    if (initialStats) {
      const ageDays = (Date.now() - new Date(publishedAt).getTime()) / (24 * 60 * 60 * 1000);
      const mark = ageDays >= 14 ? "14" : ageDays >= 7 ? "7" : ageDays >= 3 ? "3" : ageDays >= 1 ? "1" : "manual";
      db.prepare(`
        INSERT INTO video_stats (video_id, collected_at, day_mark, views, likes, comments)
        VALUES (?, datetime('now'), ?, ?, ?, ?)
      `).run(newVideoDbId, mark, initialStats.views, initialStats.likes, initialStats.comments);
    }

    const row = db
      .prepare("SELECT v.*, g.name AS game_name FROM videos v JOIN games g ON g.id = v.game_id WHERE v.id = ?")
      .get(newVideoDbId);

    res.status(201).json({
      video: formatVideoRow(row, db),
      warning: apiWarning
    });
  })
);

router.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) throw new HttpError(400, "Invalid video ID.");

    const db = getDb();
    const existing = db
      .prepare("SELECT * FROM videos WHERE id = ? AND user_id = ?")
      .get(id, req.userId);
    if (!existing) throw new HttpError(404, "Video not found.");

    const gameId = parsePositiveInt(req.body?.gameId) || existing.game_id;
    const game = db
      .prepare("SELECT id FROM games WHERE id = ? AND user_id = ?")
      .get(gameId, req.userId);
    if (!game) throw new HttpError(404, "Selected game not found.");

    const title = String(req.body?.title || existing.title).trim().slice(0, 180);
    const url = String(req.body?.url || existing.url).trim();
    const publishedAt = String(req.body?.uploadDate || existing.published_at).trim();
    const subs = parsePositiveInt(req.body?.subscribersAtUpload) || existing.subscribers_at_upload;

    if (!title) throw new HttpError(400, "Video title is required.");
    if (url && !isValidHttpUrl(url)) throw new HttpError(400, "Video URL must be valid http/https.");

    db.prepare(`
      UPDATE videos
      SET game_id = ?, title = ?, url = ?, published_at = ?, subscribers_at_upload = ?
      WHERE id = ? AND user_id = ?
    `).run(game.id, title, url, publishedAt, subs, id, req.userId);

    const updated = db
      .prepare("SELECT v.*, g.name AS game_name FROM videos v JOIN games g ON g.id = v.game_id WHERE v.id = ?")
      .get(id);
    res.json({ video: formatVideoRow(updated, db) });
  })
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) throw new HttpError(400, "Invalid video ID.");
    const db = getDb();
    const info = db
      .prepare("DELETE FROM videos WHERE id = ? AND user_id = ?")
      .run(id, req.userId);
    if (info.changes === 0) throw new HttpError(404, "Video not found.");
    res.json({ ok: true });
  })
);

/**
 * Save milestone stats (video_stats) and/or YouTube Studio metrics (studio_metrics).
 */
router.post(
  "/:id/stats",
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) throw new HttpError(400, "Invalid video ID.");

    const db = getDb();
    const existing = db
      .prepare("SELECT * FROM videos WHERE id = ? AND user_id = ?")
      .get(id, req.userId);
    if (!existing) throw new HttpError(404, "Video not found.");

    const dayMark = validateDayMark(req.body?.dayMark);
    if (!dayMark) throw new HttpError(400, "dayMark must be 1, 3, 7, 14, or manual.");

    const views = parseNonNegativeInt(req.body?.views);
    const likes = parseNonNegativeInt(req.body?.likes);
    const comments = parseNonNegativeInt(req.body?.comments);

    if (views === null || likes === null || comments === null) {
      throw new HttpError(400, "Views, likes, and comments must be non-negative integers.");
    }

    const existingStat = db
      .prepare("SELECT id FROM video_stats WHERE video_id = ? AND day_mark = ?")
      .get(id, dayMark);

    if (existingStat) {
      db.prepare(`
        UPDATE video_stats
        SET views = ?, likes = ?, comments = ?, collected_at = datetime('now')
        WHERE id = ?
      `).run(views, likes, comments, existingStat.id);
    } else {
      db.prepare(`
        INSERT INTO video_stats (video_id, collected_at, day_mark, views, likes, comments)
        VALUES (?, datetime('now'), ?, ?, ?, ?)
      `).run(id, dayMark, views, likes, comments);
    }

    const impRaw = req.body?.impressions;
    const ctrRaw = req.body?.ctr;
    const avd = String(req.body?.avgViewDuration || "").trim().slice(0, 20);
    const impressions = impRaw !== "" && impRaw !== null && impRaw !== undefined ? parseNonNegativeInt(impRaw) : null;
    const ctr = ctrRaw !== "" && ctrRaw !== null && ctrRaw !== undefined ? Number(ctrRaw) : null;

    if (ctr !== null && (!Number.isFinite(ctr) || ctr < 0 || ctr > 100)) {
      throw new HttpError(400, "CTR must be between 0 and 100.");
    }

    if (impressions !== null || ctr !== null || avd !== "") {
      db.prepare(`
        INSERT INTO studio_metrics (video_id, day_mark, impressions, ctr, avg_view_duration, updated_at)
        VALUES (?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(video_id, day_mark) DO UPDATE SET
          impressions = excluded.impressions,
          ctr = excluded.ctr,
          avg_view_duration = excluded.avg_view_duration,
          updated_at = datetime('now')
      `).run(id, dayMark, impressions, ctr, avd);
    }

    const row = db
      .prepare("SELECT v.*, g.name AS game_name FROM videos v JOIN games g ON g.id = v.game_id WHERE v.id = ?")
      .get(id);
    res.json({ video: formatVideoRow(row, db) });
  })
);

router.post(
  "/:id/refresh-stats",
  asyncHandler(async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) throw new HttpError(400, "Invalid video ID.");

    const db = getDb();
    const existing = db
      .prepare("SELECT * FROM videos WHERE id = ? AND user_id = ?")
      .get(id, req.userId);
    if (!existing) throw new HttpError(404, "Video not found.");

    const ytList = await fetchVideosMetadataBatch([existing.video_id]);
    if (!ytList.length) {
      throw new HttpError(404, "YouTube video details could not be refreshed.");
    }
    const stats = ytList[0];

    const pubMs = new Date(existing.published_at).getTime();
    const ageDays = Number.isNaN(pubMs) ? 0 : (Date.now() - pubMs) / (24 * 60 * 60 * 1000);
    const mark = ageDays >= 14 ? "14" : ageDays >= 7 ? "7" : ageDays >= 3 ? "3" : ageDays >= 1 ? "1" : "manual";

    const existingStat = db
      .prepare("SELECT id FROM video_stats WHERE video_id = ? AND day_mark = ?")
      .get(id, mark);
    if (existingStat) {
      db.prepare("UPDATE video_stats SET views = ?, likes = ?, comments = ?, collected_at = datetime('now') WHERE id = ?")
        .run(stats.views, stats.likes, stats.comments, existingStat.id);
    } else {
      db.prepare("INSERT INTO video_stats (video_id, collected_at, day_mark, views, likes, comments) VALUES (?, datetime('now'), ?, ?, ?, ?)")
        .run(id, mark, stats.views, stats.likes, stats.comments);
    }

    const row = db
      .prepare("SELECT v.*, g.name AS game_name FROM videos v JOIN games g ON g.id = v.game_id WHERE v.id = ?")
      .get(id);
    res.json({ video: formatVideoRow(row, db) });
  })
);

module.exports = router;
