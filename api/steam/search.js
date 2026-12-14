"use strict";

const { fetchSteamSearchLive, createSteamHandler } = require("../../server/services/steamClient");

module.exports = createSteamHandler(async (req) => {
  const url = new URL(req.url, "http://localhost");
  const q = String(req.query?.q ?? url.searchParams.get("q") ?? "").trim();
  if (q.length < 2) {
    return { results: [] };
  }
  const results = await fetchSteamSearchLive(q);
  return {
    results,
    note: "Powered by Steam's unofficial store search; enter App ID manually if unavailable."
  };
});
