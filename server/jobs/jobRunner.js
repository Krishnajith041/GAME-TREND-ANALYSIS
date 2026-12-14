"use strict";

const { getDb } = require("../db/database");
const { runSteamDailyCollection } = require("../services/steamService");
const { syncEpicPromotionsAuto } = require("../services/epicService");
const {
  runYouTubeMilestoneTrackingJob,
  runYouTubeCompetitionRotationJob,
  runStaleYouTubeCleanupJob
} = require("../services/youtubeService");
const { redactSecrets } = require("../utils/httpClient");

function recordJobStatus(jobName, status, details) {
  const db = getDb();
  db.prepare(`
    INSERT INTO job_runs (job_name, last_run_at, status, details)
    VALUES (?, datetime('now'), ?, ?)
    ON CONFLICT(job_name) DO UPDATE SET
      last_run_at = datetime('now'),
      status = excluded.status,
      details = excluded.details
  `).run(jobName, status, redactSecrets(JSON.stringify(details)));
}

function getAllJobStatuses() {
  const db = getDb();
  return db.prepare("SELECT job_name, last_run_at, status, details FROM job_runs ORDER BY job_name ASC").all();
}

async function runJobSafely(jobName, fn) {
  try {
    const result = await fn();
    recordJobStatus(jobName, "ok", result);
    return { ok: true, result };
  } catch (err) {
    const safeMsg = redactSecrets(err.message || "Job failed");
    console.error(`[Job ${jobName}] Error:`, safeMsg);
    recordJobStatus(jobName, "error", { error: safeMsg });
    return { ok: false, error: safeMsg };
  }
}

async function runSteamAndEpicJob() {
  return runJobSafely("steam_epic_daily", async () => {
    const steam = await runSteamDailyCollection();
    const epic = await syncEpicPromotionsAuto();
    return { steam, epic };
  });
}

async function runYouTubeTrackingJob() {
  return runJobSafely("youtube_milestone_tracking", () => runYouTubeMilestoneTrackingJob());
}

async function runYouTubeCompetitionJob() {
  return runJobSafely("youtube_competition_rotation", () => runYouTubeCompetitionRotationJob(3));
}

async function runCleanupJob() {
  return runJobSafely("stale_api_cleanup", () => runStaleYouTubeCleanupJob());
}

module.exports = {
  getAllJobStatuses,
  runSteamAndEpicJob,
  runYouTubeTrackingJob,
  runYouTubeCompetitionJob,
  runCleanupJob
};
