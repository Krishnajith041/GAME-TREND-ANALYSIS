"use strict";

const { getDb } = require("../db/database");
const { getCached, setCached } = require("./cacheService");
const { fetchJsonWithRetry } = require("../utils/httpClient");
const { todayDateStr } = require("../utils/validators");

/**
 * Manual Epic status entry (primary supported method).
 */
function setManualEpicStatus(gameId, date, status) {
  const db = getDb();
  const safeDate = date || todayDateStr();
  db.prepare(`
    INSERT INTO epic_status (game_id, date, status, source, updated_at)
    VALUES (?, ?, ?, 'manual', datetime('now'))
    ON CONFLICT(game_id, date) DO UPDATE SET
      status = excluded.status,
      source = 'manual',
      updated_at = datetime('now')
  `).run(gameId, safeDate, status);

  return getLatestEpicStatus(gameId);
}

function getLatestEpicStatus(gameId) {
  const db = getDb();
  return (
    db
      .prepare("SELECT status, source, date, updated_at FROM epic_status WHERE game_id = ? ORDER BY date DESC, updated_at DESC LIMIT 1")
      .get(gameId) || { status: "none", source: "manual", date: null, updated_at: null }
  );
}

/**
 * OPTIONAL & UNOFFICIAL Epic Games Store free-games promotion adapter.
 * Disabled by default unless EPIC_AUTO=true in .env.
 * Note: Epic provides no official public API; this endpoint can change or break at any time.
 */
async function syncEpicPromotionsAuto() {
  if (String(process.env.EPIC_AUTO || "false").toLowerCase() !== "true") {
    return { enabled: false, updated: 0 };
  }

  const cacheKey = "epic_free_games_promotions";
  let promoItems = getCached(cacheKey)?.data;

  if (!promoItems) {
    const url = "https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US";
    const json = await fetchJsonWithRetry(url, { retries: 1, baseDelayMs: 600 });
    const elements = json?.data?.Catalog?.searchStore?.elements;
    if (!Array.isArray(elements)) {
      throw new Error("Unexpected response shape from unofficial Epic promotions endpoint.");
    }

    promoItems = elements.map((el) => {
      const slug = el.productSlug || el.urlSlug || "";
      const hasActiveFreeOffer =
        Array.isArray(el.promotions?.promotionalOffers) &&
        el.promotions.promotionalOffers.some(
          (group) => Array.isArray(group.promotionalOffers) && group.promotionalOffers.length > 0
        );
      return {
        title: String(el.title || "").toLowerCase(),
        slug: String(slug).toLowerCase(),
        status: hasActiveFreeOffer ? "free" : "featured"
      };
    });

    setCached(cacheKey, promoItems, 6 * 3600);
  }

  const db = getDb();
  const games = db.prepare("SELECT id, name, epic_name FROM games").all();
  const today = todayDateStr();
  let updated = 0;

  for (const game of games) {
    const targetName = (game.epic_name || game.name || "").trim().toLowerCase();
    if (!targetName) continue;

    const hit = promoItems.find(
      (p) => p.slug === targetName || p.title === targetName
    );
    if (!hit) continue;

    // Only auto-insert if manual status was not already set for today
    const existingManual = db
      .prepare("SELECT id FROM epic_status WHERE game_id = ? AND date = ? AND source = 'manual'")
      .get(game.id, today);
    if (existingManual) continue;

    db.prepare(`
      INSERT INTO epic_status (game_id, date, status, source, updated_at)
      VALUES (?, ?, ?, 'auto', datetime('now'))
      ON CONFLICT(game_id, date) DO UPDATE SET
        status = excluded.status,
        source = 'auto',
        updated_at = datetime('now')
    `).run(game.id, today, hit.status);
    updated++;
  }

  return { enabled: true, updated };
}

module.exports = {
  setManualEpicStatus,
  getLatestEpicStatus,
  syncEpicPromotionsAuto
};
