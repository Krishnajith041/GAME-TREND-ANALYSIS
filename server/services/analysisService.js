"use strict";

const { getDb } = require("../db/database");
const { getLatestEpicStatus } = require("./epicService");

function calculateMedian(numbers) {
  if (!numbers.length) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Computes Rising / Peaking / Falling from the last 7-14 days of steam_daily.
 * Returns "Not enough history yet" when fewer than 7 days exist.
 */
function computeSteamTrend(steamDailyRows) {
  if (!Array.isArray(steamDailyRows) || steamDailyRows.length < 7) {
    return "Not enough history yet";
  }

  const windowRows = steamDailyRows.slice(-14);
  const values = windowRows.map((r) => Number(r.players) || 0);
  const splitIdx = Math.max(1, values.length - 3);
  const earlier = values.slice(0, splitIdx);
  const recent = values.slice(splitIdx);

  const avgEarlier = earlier.reduce((s, v) => s + v, 0) / earlier.length;
  const avgRecent = recent.reduce((s, v) => s + v, 0) / recent.length;

  if (avgEarlier <= 0) return "Peaking";
  const pctChange = (avgRecent - avgEarlier) / avgEarlier;

  if (pctChange > 0.05) return "Rising";
  if (pctChange < -0.05) return "Falling";
  return "Peaking";
}

function getUserTrendingAnalysis(userId) {
  const db = getDb();
  const games = db
    .prepare("SELECT * FROM games WHERE user_id = ? ORDER BY name ASC")
    .all(userId);

  if (!games.length) {
    return { games: [], lastUpdated: new Date().toISOString() };
  }

  const enriched = games.map((game) => {
    const steamRows = db
      .prepare("SELECT date, players, fetched_at FROM steam_daily WHERE game_id = ? ORDER BY date ASC")
      .all(game.id);
    const latestSteam = steamRows.length ? steamRows[steamRows.length - 1] : null;
    const steamPlayers = latestSteam ? Number(latestSteam.players) : 0;
    const steamTrend = steamRows.slice(-14).map((r) => Number(r.players));
    const momentum = computeSteamTrend(steamRows);

    const epic = getLatestEpicStatus(game.id);
    const ytComp = db
      .prepare("SELECT collected_at, video_count_sampled, total_views_sampled, median_views FROM youtube_competition WHERE game_id = ? ORDER BY collected_at DESC LIMIT 1")
      .get(game.id);

    const competingVideos = ytComp ? Number(ytComp.video_count_sampled) : 0;
    const totalVideoViews = ytComp ? Number(ytComp.total_views_sampled) : 0;
    const medianVideoViews = ytComp ? Number(ytComp.median_views) : 0;

    return {
      id: game.id,
      name: game.name,
      platform: game.platform,
      genre: game.genre,
      steamAppId: game.steam_appid || "",
      epicName: game.epic_name || "",
      canPlayNow: game.can_play,
      isPlanned: Boolean(game.is_planned),
      steamPlayers,
      steamHistoryDays: steamRows.length,
      steamTrend,
      steamLastUpdated: latestSteam ? latestSteam.fetched_at : null,
      momentum,
      epicStatus: epic.status,
      epicSource: epic.source,
      epicDate: epic.date,
      competingVideos,
      totalVideoViews,
      medianVideoViews,
      ytLastUpdated: ytComp ? ytComp.collected_at : null
    };
  });

  // Opportunity score = normalised (steamPlayers + totalVideoViews) / competition
  const maxRawDemand = Math.max(
    ...enriched.map((g) => g.steamPlayers + g.totalVideoViews),
    1
  );

  const scored = enriched.map((g) => {
    const rawDemand = g.steamPlayers + g.totalVideoViews;
    const normalisedDemand = (rawDemand / maxRawDemand) * 1000;
    const competition = Math.max(1, g.competingVideos || 0);
    const hasData = g.steamPlayers > 0 || g.totalVideoViews > 0 || g.competingVideos > 0;
    const opportunityScore = hasData ? normalisedDemand / competition : 0;

    return {
      ...g,
      normalisedDemand: Number(normalisedDemand.toFixed(1)),
      opportunityScore: Number(opportunityScore.toFixed(2))
    };
  });

  scored.sort((a, b) => b.opportunityScore - a.opportunityScore);
  const ranked = scored.map((g, idx) => ({ ...g, rank: idx + 1 }));

  return {
    games: ranked,
    lastUpdated: new Date().toISOString()
  };
}

function getLatestVideoStatsRow(videoDbId) {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM video_stats WHERE video_id = ? ORDER BY collected_at DESC, id DESC")
    .all(videoDbId);
  if (!rows.length) return null;

  const order = ["14", "7", "3", "1", "manual"];
  for (const mark of order) {
    const match = rows.find((r) => r.day_mark === mark);
    if (match) return match;
  }
  return rows[0];
}

function getFirst7DaysViewsPerDay(videoDbId, publishedAt) {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM video_stats WHERE video_id = ? ORDER BY collected_at DESC, id DESC")
    .all(videoDbId);
  if (!rows.length) return null;

  const byMark = new Map();
  for (const r of rows) {
    if (!byMark.has(r.day_mark)) byMark.set(r.day_mark, r);
  }

  if (byMark.has("7")) {
    return { viewsPerDay: byMark.get("7").views / 7, sourceLabel: "Day 7" };
  }
  if (byMark.has("3")) {
    return { viewsPerDay: byMark.get("3").views / 3, sourceLabel: "Day 3 est." };
  }
  if (byMark.has("1")) {
    return { viewsPerDay: byMark.get("1").views, sourceLabel: "Day 1 est." };
  }
  if (byMark.has("14")) {
    return { viewsPerDay: byMark.get("14").views / 14, sourceLabel: "Day 14 est." };
  }
  if (byMark.has("manual")) {
    const pubMs = new Date(publishedAt).getTime();
    const daysElapsed = Number.isNaN(pubMs)
      ? 7
      : Math.max(1, Math.round((Date.now() - pubMs) / (24 * 60 * 60 * 1000)));
    return {
      viewsPerDay: byMark.get("manual").views / Math.min(7, daysElapsed),
      sourceLabel: "Manual est."
    };
  }
  return null;
}

function getUserVerdictsAndBaseline(userId) {
  const db = getDb();
  const user = db
    .prepare("SELECT baseline_override FROM users WHERE id = ?")
    .get(userId);

  const videos = db
    .prepare(`
      SELECT v.*, g.name AS game_name
      FROM videos v
      JOIN games g ON g.id = v.game_id
      WHERE v.user_id = ?
      ORDER BY v.published_at DESC
    `)
    .all(userId);

  // Calculate median baseline from past videos
  const allVpd = [];
  for (const v of videos) {
    const vpd = getFirst7DaysViewsPerDay(v.id, v.published_at);
    if (vpd) allVpd.push(vpd.viewsPerDay);
  }

  const calculatedBaseline = allVpd.length ? Math.round(calculateMedian(allVpd)) : 0;
  const baselineOverride =
    user && user.baseline_override !== null && user.baseline_override > 0
      ? Number(user.baseline_override)
      : null;
  const effectiveBaseline = baselineOverride !== null ? baselineOverride : calculatedBaseline;

  const grouped = new Map();
  for (const v of videos) {
    if (!grouped.has(v.game_id)) {
      grouped.set(v.game_id, { gameId: v.game_id, gameName: v.game_name, videos: [] });
    }
    grouped.get(v.game_id).videos.push(v);
  }

  const verdicts = [];

  for (const group of grouped.values()) {
    const videoCount = group.videos.length;
    const vpdEntries = [];
    const sourceLabels = new Set();
    let totalViews = 0;
    let totalLikes = 0;
    let totalComments = 0;
    const vpsList = [];

    for (const v of group.videos) {
      const vpd = getFirst7DaysViewsPerDay(v.id, v.published_at);
      if (vpd) {
        vpdEntries.push(vpd.viewsPerDay);
        sourceLabels.add(vpd.sourceLabel);
      }
      const latest = getLatestVideoStatsRow(v.id);
      if (latest) {
        totalViews += Number(latest.views) || 0;
        totalLikes += Number(latest.likes) || 0;
        totalComments += Number(latest.comments) || 0;
        if (v.subscribers_at_upload > 0) {
          vpsList.push(Number(latest.views) / Number(v.subscribers_at_upload));
        }
      }
    }

    const avgViewsPerDayFirst7 = vpdEntries.length
      ? vpdEntries.reduce((s, val) => s + val, 0) / vpdEntries.length
      : null;

    const performanceRatio =
      effectiveBaseline > 0 && avgViewsPerDayFirst7 !== null
        ? avgViewsPerDayFirst7 / effectiveBaseline
        : null;

    const engagementRate = totalViews > 0 ? (totalLikes + totalComments) / totalViews : null;
    const viewsPerSubscriber = vpsList.length
      ? vpsList.reduce((s, val) => s + val, 0) / vpsList.length
      : null;

    let verdictClass = "verdict-pending";
    let verdictBadge = "PENDING";
    let verdictIcon = "⏳";
    let verdictText =
      effectiveBaseline <= 0
        ? "Set a baseline override or log video stats to compute verdict."
        : "Waiting for milestone views to calculate verdict.";

    if (performanceRatio !== null) {
      if (performanceRatio > 1.5) {
        verdictClass = "verdict-strong";
        verdictBadge = "STRONG";
        verdictIcon = "✓";
        verdictText = "Strong: make more videos on this game";
      } else if (performanceRatio >= 0.8) {
        verdictClass = "verdict-average";
        verdictBadge = "AVERAGE";
        verdictIcon = "●";
        verdictText = "Average: try a different title, format or upload time";
      } else {
        verdictClass = "verdict-weak";
        verdictBadge = "WEAK";
        verdictIcon = "✕";
        verdictText = "Weak: skip unless the trend is still rising";
      }
    }

    verdicts.push({
      gameId: group.gameId,
      gameName: group.gameName,
      videoCount,
      smallSample: videoCount < 2,
      avgViewsPerDayFirst7: avgViewsPerDayFirst7 !== null ? Math.round(avgViewsPerDayFirst7) : null,
      sourceNote: Array.from(sourceLabels).join(", "),
      performanceRatio: performanceRatio !== null ? Number(performanceRatio.toFixed(2)) : null,
      engagementRate: engagementRate !== null ? Number(engagementRate.toFixed(4)) : null,
      viewsPerSubscriber: viewsPerSubscriber !== null ? Number(viewsPerSubscriber.toFixed(2)) : null,
      verdictClass,
      verdictBadge,
      verdictIcon,
      verdictText
    });
  }

  verdicts.sort((a, b) => (b.performanceRatio ?? -1) - (a.performanceRatio ?? -1));

  return {
    baseline: {
      effectiveBaseline,
      calculatedBaseline,
      baselineOverride
    },
    verdicts,
    lastUpdated: new Date().toISOString()
  };
}

module.exports = {
  computeSteamTrend,
  getUserTrendingAnalysis,
  getUserVerdictsAndBaseline
};
