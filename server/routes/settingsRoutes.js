"use strict";

const express = require("express");
const fs = require("fs");
const path = require("path");
const { getDb } = require("../db/database");
const { requireAuth } = require("../middleware/auth");
const { asyncHandler, HttpError } = require("../middleware/errorHandler");
const { isValidHttpUrl, parsePositiveInt } = require("../utils/validators");
const { getQuotaStatus } = require("../services/youtubeService");
const { getUserVerdictsAndBaseline } = require("../services/analysisService");
const { getAllJobStatuses, runSteamAndEpicJob } = require("../jobs/jobRunner");

const router = express.Router();
router.use(requireAuth);

const ENV_PATH = path.resolve(__dirname, "..", "..", ".env");

function persistEnvVar(key, value) {
  const safeVal = String(value ?? "").replace(/[\r\n]/g, "").trim();
  process.env[key] = safeVal;

  if (process.env.NODE_ENV === "production" && !fs.existsSync(ENV_PATH)) {
    return;
  }

  try {
    let lines = [];
    if (fs.existsSync(ENV_PATH)) {
      lines = fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/);
    }
    const prefix = `${key}=`;
    let updated = false;
    const nextLines = lines.map((line) => {
      if (line.startsWith(prefix)) {
        updated = true;
        return `${prefix}${safeVal}`;
      }
      return line;
    });
    if (!updated) {
      nextLines.push(`${prefix}${safeVal}`);
    }
    fs.writeFileSync(ENV_PATH, nextLines.join("\n"), "utf8");
  } catch (err) {
    console.warn(`[Settings] Unable to persist ${key} to .env:`, err.message);
  }
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const db = getDb();
    const user = db
      .prepare("SELECT email, channel_url, baseline_override FROM users WHERE id = ?")
      .get(req.userId);
    const verdictData = getUserVerdictsAndBaseline(req.userId);

    res.json({
      email: user.email,
      channelUrl: user.channel_url || "",
      baselineOverride: user.baseline_override,
      calculatedBaseline: verdictData.baseline.calculatedBaseline,
      effectiveBaseline: verdictData.baseline.effectiveBaseline,
      quota: getQuotaStatus(),
      jobs: getAllJobStatuses(),
      epicAutoEnabled: String(process.env.EPIC_AUTO || "false").toLowerCase() === "true",
      lastUpdated: new Date().toISOString()
    });
  })
);

router.put(
  "/",
  asyncHandler(async (req, res) => {
    const channelUrl = String(req.body?.channelUrl ?? "").trim();
    const overrideRaw = req.body?.baselineOverride;

    if (channelUrl && !isValidHttpUrl(channelUrl)) {
      throw new HttpError(400, "Channel URL must start with http:// or https://.");
    }

    let baselineOverride = null;
    if (overrideRaw !== "" && overrideRaw !== null && overrideRaw !== undefined) {
      baselineOverride = parsePositiveInt(overrideRaw);
      if (baselineOverride === null) {
        throw new HttpError(400, "Baseline override must be a positive number or left blank.");
      }
    }

    const db = getDb();
    db.prepare("UPDATE users SET channel_url = ?, baseline_override = ? WHERE id = ?")
      .run(channelUrl, baselineOverride, req.userId);

    if (req.body?.clearYoutubeApiKey === true) {
      persistEnvVar("YOUTUBE_API_KEY", "");
    } else if (typeof req.body?.youtubeApiKey === "string" && req.body.youtubeApiKey.trim()) {
      persistEnvVar("YOUTUBE_API_KEY", req.body.youtubeApiKey.trim());
    }

    const verdictData = getUserVerdictsAndBaseline(req.userId);
    res.json({
      channelUrl,
      baselineOverride,
      effectiveBaseline: verdictData.baseline.effectiveBaseline,
      calculatedBaseline: verdictData.baseline.calculatedBaseline,
      quota: getQuotaStatus()
    });
  })
);

router.post(
  "/run-steam-job",
  asyncHandler(async (req, res) => {
    const result = await runSteamAndEpicJob();
    res.json({
      job: result,
      jobs: getAllJobStatuses()
    });
  })
);

module.exports = router;
