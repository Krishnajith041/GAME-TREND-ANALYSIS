"use strict";

const { fetchSteamDetailsLive, createSteamHandler } = require("../../../server/services/steamClient");

module.exports = createSteamHandler(async (req) => {
  const pathPart = String(req.url || "").split("?")[0];
  const appId = req.query?.appId || pathPart.split("/").filter(Boolean).pop() || "";
  return fetchSteamDetailsLive(appId);
});
