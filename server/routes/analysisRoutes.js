"use strict";

const express = require("express");
const { getDb } = require("../db/database");
const { requireAuth } = require("../middleware/auth");
const { asyncHandler } = require("../middleware/errorHandler");
const { getUserTrendingAnalysis, getUserVerdictsAndBaseline } = require("../services/analysisService");
const { getQuotaStatus } = require("../services/youtubeService");

const router = express.Router();
router.use(requireAuth);

router.get(
  "/dashboard",
  asyncHandler(async (req, res) => {
    const db = getDb();
    const gamesCount = db.prepare("SELECT COUNT(*) AS cnt FROM games WHERE user_id = ?").get(req.userId).cnt;
    const videosCount = db.prepare("SELECT COUNT(*) AS cnt FROM videos WHERE user_id = ?").get(req.userId).cnt;
    const plannedGame = db.prepare("SELECT name FROM games WHERE user_id = ? AND is_planned = 1 LIMIT 1").get(req.userId);

    const trending = getUserTrendingAnalysis(req.userId);
    const verdictData = getUserVerdictsAndBaseline(req.userId);
    const rated = verdictData.verdicts.filter((v) => v.performanceRatio !== null);
    const avgPerformanceRatio = rated.length
      ? Number((rated.reduce((sum, v) => sum + v.performanceRatio, 0) / rated.length).toFixed(2))
      : null;

    res.json({
      gamesCount,
      videosCount,
      plannedGameName: plannedGame ? plannedGame.name : "",
      bestOpportunityGame: trending.games.length ? trending.games[0] : null,
      topFiveChart: trending.games.slice(0, 5),
      avgPerformanceRatio,
      ratedGamesCount: rated.length,
      baseline: verdictData.baseline,
      quota: getQuotaStatus(),
      lastUpdated: new Date().toISOString()
    });
  })
);

router.get(
  "/trending",
  asyncHandler(async (req, res) => {
    const data = getUserTrendingAnalysis(req.userId);
    res.json({
      ...data,
      quota: getQuotaStatus()
    });
  })
);

router.get(
  "/verdicts",
  asyncHandler(async (req, res) => {
    const data = getUserVerdictsAndBaseline(req.userId);
    res.json(data);
  })
);

module.exports = router;
