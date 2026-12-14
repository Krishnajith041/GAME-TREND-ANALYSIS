"use strict";

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { asyncHandler, HttpError } = require("../middleware/errorHandler");
const {
  getCurrentPlayers,
  getGameDetails,
  searchSteamGames
} = require("../services/steamService");
const { isValidSteamAppId, normalizeSteamAppId } = require("../utils/validators");

const router = express.Router();
router.use(requireAuth);

router.get(
  "/players/:appId",
  asyncHandler(async (req, res) => {
    const appId = normalizeSteamAppId(req.params.appId || "");
    if (!appId || !isValidSteamAppId(appId)) {
      throw new HttpError(400, "Valid numeric Steam App ID is required.");
    }
    const data = await getCurrentPlayers(appId);
    res.json(data);
  })
);

router.get(
  "/details/:appId",
  asyncHandler(async (req, res) => {
    const appId = normalizeSteamAppId(req.params.appId || "");
    if (!appId || !isValidSteamAppId(appId)) {
      throw new HttpError(400, "Valid numeric Steam App ID is required.");
    }
    const details = await getGameDetails(appId);
    res.json(details);
  })
);

router.get(
  "/search",
  asyncHandler(async (req, res) => {
    const q = String(req.query?.q || "").trim();
    if (q.length < 2) {
      return res.json({ results: [] });
    }
    const results = await searchSteamGames(q);
    res.json({
      results,
      note: "Powered by Steam's unofficial store search; enter App ID manually if unavailable."
    });
  })
);

module.exports = router;
