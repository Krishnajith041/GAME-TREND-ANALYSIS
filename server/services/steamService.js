"use strict";

const { getDb } = require("../db/database");
const { getCached, getStaleCached, setCached } = require("./cacheService");
const { fetchJsonWithRetry, sleep } = require("../utils/httpClient");
const { todayDateStr } = require("../utils/validators");

const ONE_DAY_SEC = 24 * 60 * 60;
const SHORT_PLAYER_TTL_SEC = 300; // 5 minutes for interactive live player checks

/**
 * Official Steam Web API endpoint (no API key required).
 */
async function getCurrentPlayers(steamAppId) {
  const appId = String(steamAppId || "").trim();
  if (!/^\d+$/.test(appId)) {
    throw new Error("Invalid Steam App ID.");
  }

  const cacheKey = `steam_players_${appId}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return { ...cached.data, fetchedAt: cached.fetchedAt, fromCache: true };
  }

  const url = `https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${encodeURIComponent(appId)}`;
  try {
    const json = await fetchJsonWithRetry(url, { retries: 2, baseDelayMs: 600 });
    const count = json?.response?.player_count;
    if (json?.response?.result !== 1 || typeof count !== "number") {
      throw new Error(`Steam player count unavailable for App ID ${appId}.`);
    }
    const payload = { appId, players: count };
    setCached(cacheKey, payload, SHORT_PLAYER_TTL_SEC);
    return { ...payload, fetchedAt: new Date().toISOString(), fromCache: false };
  } catch (err) {
    const stale = getStaleCached(cacheKey);
    if (stale) {
      return { ...stale.data, fetchedAt: stale.fetchedAt, fromCache: true, stale: true };
    }
    throw err;
  }
}

/**
 * Steam Store appdetails endpoint, cached for 24 hours.
 */
async function getGameDetails(steamAppId) {
  const appId = String(steamAppId || "").trim();
  if (!/^\d+$/.test(appId)) {
    throw new Error("Invalid Steam App ID.");
  }

  const cacheKey = `steam_appdetails_${appId}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return { ...cached.data, fetchedAt: cached.fetchedAt, fromCache: true };
  }

  const url = `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&l=english`;
  try {
    const json = await fetchJsonWithRetry(url, { retries: 2, baseDelayMs: 800 });
    const entry = json?.[appId];
    if (!entry || !entry.success || !entry.data) {
      throw new Error(`Steam store details not found for App ID ${appId}.`);
    }

    const d = entry.data;
    const details = {
      appId,
      name: d.name || "",
      releaseDate: d.release_date?.date || "Unknown",
      comingSoon: Boolean(d.release_date?.coming_soon),
      genres: Array.isArray(d.genres) ? d.genres.map((g) => g.description) : [],
      price: d.is_free
        ? "Free"
        : d.price_overview?.final_formatted || "Not listed"
    };

    setCached(cacheKey, details, ONE_DAY_SEC);
    return { ...details, fetchedAt: new Date().toISOString(), fromCache: false };
  } catch (err) {
    const stale = getStaleCached(cacheKey);
    if (stale) {
      return { ...stale.data, fetchedAt: stale.fetchedAt, fromCache: true, stale: true };
    }
    throw err;
  }
}

/**
 * UNOFFICIAL Steam Store search endpoint.
 * Note: This endpoint is undocumented/unofficial and may change or break at any time.
 * The UI always allows entering the Steam App ID manually as a reliable fallback.
 */
async function searchSteamGames(query) {
  const term = String(query || "").trim();
  if (!term || term.length < 2) return [];

  const cacheKey = `steam_search_${term.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached.data;

  const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=english&cc=US`;
  const json = await fetchJsonWithRetry(url, { retries: 1, baseDelayMs: 500 });
  const items = Array.isArray(json?.items) ? json.items : [];
  const mapped = items.slice(0, 8).map((item) => ({
    appId: String(item.id),
    name: item.name,
    price: item.price ? `${(item.price.final / 100).toFixed(2)} ${item.price.currency || ""}`.trim() : "Free / Unknown"
  }));

  setCached(cacheKey, mapped, 3600);
  return mapped;
}

/**
 * Inserts today's Steam player snapshot for a single game.
 * Uses INSERT OR IGNORE so historical steam_daily rows are NEVER overwritten.
 */
async function recordDailySnapshotForGame(game) {
  if (!game || !game.steam_appid || !/^\d+$/.test(String(game.steam_appid))) {
    return { skipped: true, reason: "No valid Steam App ID" };
  }

  const today = todayDateStr();
  const live = await getCurrentPlayers(game.steam_appid);
  const db = getDb();

  const info = db.prepare(`
    INSERT OR IGNORE INTO steam_daily (game_id, date, players, fetched_at)
    VALUES (?, ?, ?, datetime('now'))
  `).run(game.id, today, live.players);

  return {
    gameId: game.id,
    date: today,
    players: live.players,
    inserted: info.changes > 0
  };
}

/**
 * Runs daily snapshot collection across all games with Steam App IDs,
 * spacing requests out to respect Steam rate limits.
 */
async function runSteamDailyCollection() {
  const db = getDb();
  const games = db
    .prepare("SELECT id, name, steam_appid FROM games WHERE steam_appid IS NOT NULL AND TRIM(steam_appid) != ''")
    .all();

  let inserted = 0;
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < games.length; i++) {
    const game = games[i];
    try {
      const res = await recordDailySnapshotForGame(game);
      if (res.inserted) inserted++;
      else skipped++;
    } catch (err) {
      failed++;
      console.error(`[Steam Daily Job] Failed for game ${game.id} (${game.name}):`, err.message);
    }

    // Space out requests to avoid hammering Steam endpoints
    if (i < games.length - 1) {
      await sleep(400);
    }
  }

  return { total: games.length, inserted, skipped, failed };
}

module.exports = {
  getCurrentPlayers,
  getGameDetails,
  searchSteamGames,
  recordDailySnapshotForGame,
  runSteamDailyCollection
};
