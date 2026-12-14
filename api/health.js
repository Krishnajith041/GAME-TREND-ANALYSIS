"use strict";

const { handleSteamProxyCors, sendJson } = require("../server/services/steamClient");

module.exports = function healthHandler(req, res) {
  if (handleSteamProxyCors(req, res)) return;
  sendJson(res, 200, {
    ok: true,
    mode: "vercel-steam-proxy",
    timestamp: new Date().toISOString()
  });
};
