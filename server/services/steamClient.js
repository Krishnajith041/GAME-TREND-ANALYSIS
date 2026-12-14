"use strict";

const { fetchJsonWithRetry } = require("../utils/httpClient");
const { normalizeSteamAppId, isValidSteamAppId } = require("../utils/validators");

/**
 * Fetches live current player count from Steam Web API (stateless, no API key required).
 */
async function fetchSteamPlayersLive(steamAppId) {
  const appId = normalizeSteamAppId(steamAppId);
  if (!appId || !isValidSteamAppId(appId)) {
    const err = new Error("Valid numeric Steam App ID is required.");
    err.status = 400;
    throw err;
  }

  const url = `https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${encodeURIComponent(appId)}`;
  const json = await fetchJsonWithRetry(url, { retries: 2, baseDelayMs: 600 });
  const count = json?.response?.player_count;
  if (json?.response?.result !== 1 || typeof count !== "number") {
    const err = new Error(`Steam player count unavailable for App ID ${appId}.`);
    err.status = 404;
    throw err;
  }

  return {
    appId,
    players: count,
    fetchedAt: new Date().toISOString(),
    fromCache: false
  };
}

/**
 * Fetches Steam Store appdetails for a given numeric App ID.
 */
async function fetchSteamDetailsLive(steamAppId) {
  const appId = normalizeSteamAppId(steamAppId);
  if (!appId || !isValidSteamAppId(appId)) {
    const err = new Error("Valid numeric Steam App ID is required.");
    err.status = 400;
    throw err;
  }

  const url = `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&l=english`;
  const json = await fetchJsonWithRetry(url, { retries: 2, baseDelayMs: 800 });
  const entry = json?.[appId];
  if (!entry || !entry.success || !entry.data) {
    const err = new Error(`Steam store details not found for App ID ${appId}.`);
    err.status = 404;
    throw err;
  }

  const d = entry.data;
  return {
    appId,
    name: d.name || "",
    releaseDate: d.release_date?.date || "Unknown",
    comingSoon: Boolean(d.release_date?.coming_soon),
    genres: Array.isArray(d.genres) ? d.genres.map((g) => g.description) : [],
    price: d.is_free
      ? "Free"
      : d.price_overview?.final_formatted || "Not listed",
    fetchedAt: new Date().toISOString(),
    fromCache: false
  };
}

/**
 * Searches Steam Store using the unofficial storesearch endpoint.
 */
async function fetchSteamSearchLive(query) {
  const term = String(query || "").trim();
  if (!term || term.length < 2) return [];

  const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=english&cc=US`;
  const json = await fetchJsonWithRetry(url, { retries: 1, baseDelayMs: 500 });
  const items = Array.isArray(json?.items) ? json.items : [];
  return items.slice(0, 8).map((item) => ({
    appId: String(item.id),
    name: item.name,
    price: item.price
      ? `${(item.price.final / 100).toFixed(2)} ${item.price.currency || ""}`.trim()
      : "Free / Unknown"
  }));
}

/**
 * Applies CORS headers for GitHub Pages and local dev origins on serverless proxy endpoints.
 * Returns true if the request was an OPTIONS preflight that has already been answered.
 */
function handleSteamProxyCors(req, res) {
  const origin = req.headers?.origin;
  const configured = String(process.env.CORS_ORIGIN || "https://krishnajith041.github.io")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  const isLocal =
    origin &&
    (origin === "null" || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin));
  const isAllowed = origin && configured.includes(origin.replace(/\/+$/, ""));

  if (isLocal || isAllowed) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
  }

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function createSteamHandler(handlerFn) {
  return async function steamServerlessHandler(req, res) {
    if (handleSteamProxyCors(req, res)) return;
    if (req.method !== "GET") {
      return sendJson(res, 405, { error: "Method not allowed." });
    }
    try {
      const result = await handlerFn(req);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, err.status || 500, {
        error: err.message || "Steam API request failed."
      });
    }
  };
}

module.exports = {
  fetchSteamPlayersLive,
  fetchSteamDetailsLive,
  fetchSteamSearchLive,
  handleSteamProxyCors,
  sendJson,
  createSteamHandler
};
