"use strict";

const { getDb } = require("../db/database");
const { getCached, getStaleCached, setCached, deleteExpiredCache } = require("./cacheService");
const { fetchJsonWithRetry } = require("../utils/httpClient");
const { todayDateStr } = require("../utils/validators");

const YT_BASE_URL = "https://www.googleapis.com/youtube/v3";
const ONE_DAY_SEC = 24 * 60 * 60;

// YouTube Data API v3 quota weights
const QUOTA_COSTS = {
  "videos.list": 1,
  "channels.list": 1,
  "search.list": 100
};

function getDailyQuotaLimit() {
  const configured = Number(process.env.YOUTUBE_DAILY_QUOTA || 10000);
  return Number.isFinite(configured) && configured > 0 ? configured : 10000;
}

function isYouTubeApiKeyConfigured() {
  const key = process.env.YOUTUBE_API_KEY;
  return Boolean(key && key.trim() && key !== "your-youtube-data-api-v3-key");
}

function getQuotaStatus() {
  const db = getDb();
  const today = todayDateStr();
  const limit = getDailyQuotaLimit();
  const cutoffUnits = Math.floor(limit * 0.9);
  const row = db.prepare("SELECT units_used, calls_count, quota_exhausted, updated_at FROM api_quota WHERE date = ?").get(today);

  const unitsUsed = row ? row.units_used : 0;
  const callsCount = row ? row.calls_count : 0;
  const exhaustedFlag = row ? Boolean(row.quota_exhausted) : false;
  const percentUsed = Math.min(100, Math.round((unitsUsed / limit) * 100));
  const blocked = exhaustedFlag || unitsUsed >= cutoffUnits;

  return {
    date: today,
    unitsUsed,
    callsCount,
    dailyLimit: limit,
    cutoffUnits,
    percentUsed,
    blocked,
    apiKeyConfigured: isYouTubeApiKeyConfigured(),
    updatedAt: row ? row.updated_at : null
  };
}

function recordQuotaSpend(units) {
  const db = getDb();
  const today = todayDateStr();
  db.prepare(`
    INSERT INTO api_quota (date, units_used, calls_count, quota_exhausted, updated_at)
    VALUES (?, ?, 1, 0, datetime('now'))
    ON CONFLICT(date) DO UPDATE SET
      units_used = api_quota.units_used + excluded.units_used,
      calls_count = api_quota.calls_count + 1,
      updated_at = datetime('now')
  `).run(today, units);
}

function markQuotaExhausted() {
  const db = getDb();
  const today = todayDateStr();
  db.prepare(`
    INSERT INTO api_quota (date, units_used, calls_count, quota_exhausted, updated_at)
    VALUES (?, 0, 0, 1, datetime('now'))
    ON CONFLICT(date) DO UPDATE SET
      quota_exhausted = 1,
      updated_at = datetime('now')
  `).run(today);
}

function assertQuotaAvailable(unitsNeeded) {
  if (!isYouTubeApiKeyConfigured()) {
    const err = new Error("YouTube API key is not configured. Add your YouTube Data API v3 key in Settings to enable live YouTube sync.");
    err.status = 503;
    err.code = "NO_API_KEY";
    throw err;
  }

  const status = getQuotaStatus();
  if (status.blocked || status.unitsUsed + unitsNeeded > status.cutoffUnits) {
    const err = new Error(
      `YouTube API daily quota safety limit reached (${status.unitsUsed}/${status.dailyLimit} units, 90% cutoff). Serving cached data.`
    );
    err.status = 429;
    err.code = "QUOTA_CUTOFF";
    throw err;
  }
}

async function callYouTubeApi(endpoint, params, quotaCost) {
  assertQuotaAvailable(quotaCost);
  const query = new URLSearchParams({
    ...params,
    key: process.env.YOUTUBE_API_KEY
  });
  const url = `${YT_BASE_URL}/${endpoint}?${query.toString()}`;

  try {
    const data = await fetchJsonWithRetry(url, { retries: 1, baseDelayMs: 700 });
    recordQuotaSpend(quotaCost);
    return data;
  } catch (err) {
    if (err.status === 403 && String(err.body || "").includes("quotaExceeded")) {
      markQuotaExhausted();
      const qErr = new Error("YouTube API quota exceeded for today. Using cached data until reset.");
      qErr.status = 429;
      qErr.code = "QUOTA_EXCEEDED";
      throw qErr;
    }
    throw err;
  }
}

/**
 * Batches up to 50 video IDs per videos.list API call (1 quota unit per batch).
 */
async function fetchVideosMetadataBatch(videoIds) {
  const uniqueIds = Array.from(new Set(videoIds.filter(Boolean)));
  if (!uniqueIds.length) return [];

  const results = [];
  for (let i = 0; i < uniqueIds.length; i += 50) {
    const chunk = uniqueIds.slice(i, i + 50);
    const json = await callYouTubeApi(
      "videos",
      {
        part: "snippet,statistics,contentDetails",
        id: chunk.join(",")
      },
      QUOTA_COSTS["videos.list"]
    );
    const items = Array.isArray(json.items) ? json.items : [];
    for (const item of items) {
      results.push({
        videoId: item.id,
        title: item.snippet?.title || "",
        channelId: item.snippet?.channelId || "",
        publishedAt: item.snippet?.publishedAt || "",
        views: Number(item.statistics?.viewCount || 0),
        likes: Number(item.statistics?.likeCount || 0),
        comments: Number(item.statistics?.commentCount || 0),
        duration: item.contentDetails?.duration || ""
      });
    }
  }
  return results;
}

/**
 * Batches up to 50 channel IDs per channels.list API call (1 quota unit per batch).
 */
async function fetchChannelsSubscribers(channelIds) {
  const uniqueIds = Array.from(new Set(channelIds.filter(Boolean)));
  const map = new Map();
  if (!uniqueIds.length) return map;

  for (let i = 0; i < uniqueIds.length; i += 50) {
    const chunk = uniqueIds.slice(i, i + 50);
    const json = await callYouTubeApi(
      "channels",
      {
        part: "statistics",
        id: chunk.join(",")
      },
      QUOTA_COSTS["channels.list"]
    );
    const items = Array.isArray(json.items) ? json.items : [];
    for (const item of items) {
      map.set(item.id, Number(item.statistics?.subscriberCount || 0));
    }
  }
  return map;
}

/**
 * Fetch metadata + subscriber count for a single new video URL/ID.
 * Falls back to YouTube's public oEmbed endpoint for the title when no API key is set.
 */
async function fetchSingleVideoWithChannel(videoId) {
  if (!isYouTubeApiKeyConfigured()) {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
    const oembed = await fetchJsonWithRetry(oembedUrl, { retries: 1, baseDelayMs: 400 });
    return {
      videoId,
      title: oembed?.title || "",
      channelId: "",
      publishedAt: "",
      views: null,
      likes: null,
      comments: null,
      duration: "",
      subscribers: null,
      partialOembed: true
    };
  }

  const videos = await fetchVideosMetadataBatch([videoId]);
  if (!videos.length) {
    const err = new Error(`YouTube video "${videoId}" was not found or is private.`);
    err.status = 404;
    throw err;
  }
  const video = videos[0];
  let subscribers = 0;
  if (video.channelId) {
    const chMap = await fetchChannelsSubscribers([video.channelId]);
    subscribers = chMap.get(video.channelId) || 0;
  }
  return { ...video, subscribers };
}

function calculateMedian(nums) {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Samples recent YouTube competition for a game using search.list + videos.list.
 * Never called on page load; results are cached for at least 24 hours.
 */
async function fetchCompetitionForGame(game, options = {}) {
  const { forceRefresh = false } = options;
  const cacheKey = `yt_comp_game_${game.id}`;

  if (!forceRefresh) {
    const cached = getCached(cacheKey);
    if (cached) {
      return { ...cached.data, fetchedAt: cached.fetchedAt, fromCache: true };
    }
  }

  const publishedAfter = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

  try {
    const searchJson = await callYouTubeApi(
      "search",
      {
        part: "snippet",
        q: `${game.name} game`,
        type: "video",
        maxResults: "15",
        order: "viewCount",
        publishedAfter
      },
      QUOTA_COSTS["search.list"]
    );

    const videoIds = (searchJson.items || [])
      .map((it) => it.id?.videoId)
      .filter(Boolean);

    const videoDetails = videoIds.length ? await fetchVideosMetadataBatch(videoIds) : [];
    const viewCounts = videoDetails.map((v) => v.views);
    const totalViews = viewCounts.reduce((acc, v) => acc + v, 0);
    const medianViews = calculateMedian(viewCounts);
    const sampledCount = videoDetails.length;

    const db = getDb();
    db.prepare(`
      INSERT INTO youtube_competition (game_id, collected_at, video_count_sampled, total_views_sampled, median_views)
      VALUES (?, datetime('now'), ?, ?, ?)
    `).run(game.id, sampledCount, totalViews, medianViews);

    const payload = {
      gameId: game.id,
      videoCountSampled: sampledCount,
      totalViewsSampled: totalViews,
      medianViews,
      collectedAt: new Date().toISOString()
    };

    setCached(cacheKey, payload, ONE_DAY_SEC);
    return { ...payload, fromCache: false };
  } catch (err) {
    // Fallback to latest stored competition row or stale cache on quota/network failure
    const db = getDb();
    const latestRow = db
      .prepare("SELECT video_count_sampled, total_views_sampled, median_views, collected_at FROM youtube_competition WHERE game_id = ? ORDER BY collected_at DESC LIMIT 1")
      .get(game.id);

    if (latestRow) {
      return {
        gameId: game.id,
        videoCountSampled: latestRow.video_count_sampled,
        totalViewsSampled: latestRow.total_views_sampled,
        medianViews: latestRow.median_views,
        collectedAt: latestRow.collected_at,
        fromCache: true,
        warning: err.message
      };
    }

    const stale = getStaleCached(cacheKey);
    if (stale) {
      return { ...stale.data, fromCache: true, warning: err.message };
    }
    throw err;
  }
}

/**
 * Daily job: checks all tracked videos and records video_stats at Day 1, 3, 7, 14.
 */
async function runYouTubeMilestoneTrackingJob() {
  const db = getDb();
  const videos = db
    .prepare("SELECT id, video_id, published_at FROM videos")
    .all();

  if (!videos.length) {
    return { checked: 0, recorded: 0, reason: "No tracked videos" };
  }

  const milestonesToFetch = [];
  const nowMs = Date.now();

  for (const vid of videos) {
    const pubMs = new Date(vid.published_at).getTime();
    if (Number.isNaN(pubMs)) continue;
    const ageDays = (nowMs - pubMs) / (24 * 60 * 60 * 1000);

    const existingMarks = new Set(
      db
        .prepare("SELECT day_mark FROM video_stats WHERE video_id = ?")
        .all(vid.id)
        .map((r) => r.day_mark)
    );

    const dueMarks = [];
    if (ageDays >= 1 && !existingMarks.has("1")) dueMarks.push("1");
    if (ageDays >= 3 && !existingMarks.has("3")) dueMarks.push("3");
    if (ageDays >= 7 && !existingMarks.has("7")) dueMarks.push("7");
    if (ageDays >= 14 && !existingMarks.has("14")) dueMarks.push("14");

    if (dueMarks.length > 0) {
      milestonesToFetch.push({ dbId: vid.id, ytId: vid.video_id, dueMarks });
    }
  }

  if (!milestonesToFetch.length) {
    return { checked: videos.length, recorded: 0, reason: "No milestones due" };
  }

  const ytData = await fetchVideosMetadataBatch(milestonesToFetch.map((m) => m.ytId));
  const statsByYtId = new Map(ytData.map((d) => [d.videoId, d]));

  let recorded = 0;
  const insertStmt = db.prepare(`
    INSERT INTO video_stats (video_id, collected_at, day_mark, views, likes, comments)
    VALUES (?, datetime('now'), ?, ?, ?, ?)
  `);

  for (const item of milestonesToFetch) {
    const stats = statsByYtId.get(item.ytId);
    if (!stats) continue;
    for (const mark of item.dueMarks) {
      insertStmt.run(item.dbId, mark, stats.views, stats.likes, stats.comments);
      recorded++;
    }
  }

  return { checked: videos.length, recorded };
}

/**
 * Daily rotation job: refreshes YouTube competition for up to N stale games per day.
 */
async function runYouTubeCompetitionRotationJob(maxGamesPerDay = 3) {
  const db = getDb();
  const candidates = db.prepare(`
    SELECT g.id, g.name,
      (SELECT MAX(yc.collected_at) FROM youtube_competition yc WHERE yc.game_id = g.id) AS last_collected
    FROM games g
    ORDER BY COALESCE(last_collected, '1970-01-01') ASC
    LIMIT ?
  `).all(maxGamesPerDay);

  let refreshed = 0;
  let skipped = 0;

  for (const game of candidates) {
    if (game.last_collected) {
      const ageHours = (Date.now() - new Date(game.last_collected + "Z").getTime()) / (3600 * 1000);
      if (ageHours < 24) {
        skipped++;
        continue;
      }
    }
    await fetchCompetitionForGame(game, { forceRefresh: true });
    refreshed++;
  }

  return { candidates: candidates.length, refreshed, skipped };
}

/**
 * Policy compliance job: deletes expired cache & stale YouTube API competition snapshots
 * older than YOUTUBE_STALE_DAYS (default 30 days) so stale API data is never retained indefinitely.
 */
function runStaleYouTubeCleanupJob() {
  const db = getDb();
  const staleDays = Math.max(1, Number(process.env.YOUTUBE_STALE_DAYS || 30));
  const expiredCacheRemoved = deleteExpiredCache();
  const compInfo = db
    .prepare(`DELETE FROM youtube_competition WHERE datetime(collected_at) < datetime('now', ?)`)
    .run(`-${staleDays} days`);

  return {
    expiredCacheRemoved,
    staleCompetitionRemoved: compInfo.changes,
    retentionDays: staleDays
  };
}

module.exports = {
  getQuotaStatus,
  fetchVideosMetadataBatch,
  fetchChannelsSubscribers,
  fetchSingleVideoWithChannel,
  fetchCompetitionForGame,
  runYouTubeMilestoneTrackingJob,
  runYouTubeCompetitionRotationJob,
  runStaleYouTubeCleanupJob
};
