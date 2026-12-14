"use strict";

const cron = require("node-cron");
const {
  runSteamAndEpicJob,
  runYouTubeTrackingJob,
  runYouTubeCompetitionJob,
  runCleanupJob
} = require("./jobRunner");

let scheduledTasks = [];

function startScheduler() {
  if (String(process.env.ENABLE_CRON_JOBS || "true").toLowerCase() !== "true") {
    console.log("[Scheduler] Disabled via ENABLE_CRON_JOBS=false.");
    return;
  }

  // Run once a day: Steam daily player counts (+ optional Epic auto)
  scheduledTasks.push(cron.schedule("0 2 * * *", () => {
    void runSteamAndEpicJob();
  }));

  // Run once a day: YouTube Day 1/3/7/14 milestone stats tracking
  scheduledTasks.push(cron.schedule("15 2 * * *", () => {
    void runYouTubeTrackingJob();
  }));

  // Run once a day: YouTube competition rotation (small batch per day)
  scheduledTasks.push(cron.schedule("30 2 * * *", () => {
    void runYouTubeCompetitionJob();
  }));

  // Run once a day: Stale YouTube API data & expired cache cleanup
  scheduledTasks.push(cron.schedule("45 2 * * *", () => {
    void runCleanupJob();
  }));

  console.log("[Scheduler] 4 daily cron jobs registered (02:00–02:45 UTC/local).");
}

function stopScheduler() {
  scheduledTasks.forEach((task) => task.stop());
  scheduledTasks = [];
}

module.exports = { startScheduler, stopScheduler };
