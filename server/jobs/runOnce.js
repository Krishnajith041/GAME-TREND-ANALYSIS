"use strict";

require("dotenv").config();
const { runMigrations } = require("../db/migrate");
const { closeDb } = require("../db/database");
const {
  runSteamAndEpicJob,
  runYouTubeTrackingJob,
  runYouTubeCompetitionJob,
  runCleanupJob
} = require("./jobRunner");

async function main() {
  runMigrations();
  console.log("Running all Game Radar scheduled jobs once...");
  console.log("Steam + Epic:", await runSteamAndEpicJob());
  console.log("YouTube Milestones:", await runYouTubeTrackingJob());
  console.log("YouTube Competition:", await runYouTubeCompetitionJob());
  console.log("Stale Cleanup:", await runCleanupJob());
  closeDb();
}

main().catch((err) => {
  console.error("Job execution failed:", err);
  closeDb();
  process.exit(1);
});
