/* ==========================================================================
   Game Radar - Shared Pure Analytics & CSV Helpers (public/analytics-core.js)
   Preserves the exact Opportunity Score, Steam Trend, and Verdict formulas
   across both Static Browser Mode and Cloud Firestore Mode.
   Works in both Browser (<script>) and Node.js (require()).
   ========================================================================== */

(function (root) {
  "use strict";

  const CSV_HEADERS = [
    "record_type", "id", "name", "platform", "genre", "steamAppId", "epicName", "canPlayNow", "notes",
    "title", "url", "uploadDate", "subscribersAtUpload",
    "day1_views", "day1_likes", "day1_comments", "day1_impressions", "day1_ctr", "day1_avd",
    "day3_views", "day3_likes", "day3_comments", "day3_impressions", "day3_ctr", "day3_avd",
    "day7_views", "day7_likes", "day7_comments", "day7_impressions", "day7_ctr", "day7_avd",
    "day14_views", "day14_likes", "day14_comments", "day14_impressions", "day14_ctr", "day14_avd",
    "meta_baseline", "meta_plannedGame"
  ];

  function todayDateStr() {
    return new Date().toISOString().slice(0, 10);
  }

  function calculateMedian(numbers) {
    if (!numbers.length) return 0;
    const sorted = [...numbers].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function computeSteamTrend(steamDailyRows) {
    if (!Array.isArray(steamDailyRows) || steamDailyRows.length < 7) {
      return "Not enough history yet";
    }
    const windowRows = steamDailyRows.slice(-14);
    const values = windowRows.map((r) => Number(r.players) || 0);
    const splitIdx = Math.max(1, values.length - 3);
    const earlier = values.slice(0, splitIdx);
    const recent = values.slice(splitIdx);
    const avgEarlier = earlier.reduce((s, v) => s + v, 0) / earlier.length;
    const avgRecent = recent.reduce((s, v) => s + v, 0) / recent.length;
    if (avgEarlier <= 0) return "Peaking";
    const pctChange = (avgRecent - avgEarlier) / avgEarlier;
    if (pctChange > 0.05) return "Rising";
    if (pctChange < -0.05) return "Falling";
    return "Peaking";
  }

  function validatePlatform(val) {
    return ["PC", "Console", "Mobile"].includes(val) ? val : null;
  }

  function normalizeSteamAppId(val) {
    const trimmed = String(val || "").trim();
    const match = trimmed.match(/store\.steampowered\.com\/app\/(\d{1,12})/i);
    return match ? match[1] : trimmed;
  }

  function extractYouTubeVideoId(input) {
    const s = String(input || "").trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    try {
      const url = new URL(s);
      if (url.hostname.includes("youtu.be")) {
        const id = url.pathname.replace(/^\/+/, "").split("/")[0];
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
      }
      if (url.hostname.includes("youtube.com")) {
        const v = url.searchParams.get("v");
        if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
        const parts = url.pathname.split("/").filter(Boolean);
        if (["shorts", "embed", "live"].includes(parts[0]) && /^[A-Za-z0-9_-]{11}$/.test(parts[1] || "")) {
          return parts[1];
        }
      }
    } catch {
      // Not a URL
    }
    return null;
  }

  function buildTrending(store) {
    const games = Array.isArray(store?.games) ? store.games : [];
    if (!games.length) return { games: [], lastUpdated: new Date().toISOString() };

    const enriched = games.map((g) => {
      const steamRows = [...(g.steamDaily || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const latestSteam = steamRows.length ? steamRows[steamRows.length - 1] : null;
      const steamPlayers = latestSteam ? Number(latestSteam.players) : 0;
      const epic = g.epicStatus || { status: "none", source: "manual", date: null };
      const yt = g.ytComp || null;

      return {
        id: g.id,
        name: g.name,
        platform: g.platform,
        genre: g.genre,
        steamAppId: g.steamAppId || "",
        epicName: g.epicName || "",
        canPlayNow: g.canPlayNow || "Yes",
        isPlanned: Boolean(g.isPlanned),
        steamPlayers,
        steamHistoryDays: steamRows.length,
        steamTrend: steamRows.slice(-14).map((r) => Number(r.players)),
        steamLastUpdated: latestSteam ? latestSteam.fetchedAt : null,
        momentum: computeSteamTrend(steamRows),
        epicStatus: epic.status || "none",
        epicSource: epic.source || "manual",
        epicDate: epic.date || null,
        competingVideos: yt ? Number(yt.videoCountSampled) : 0,
        totalVideoViews: yt ? Number(yt.totalViewsSampled) : 0,
        medianVideoViews: yt ? Number(yt.medianViews) : 0,
        ytLastUpdated: yt ? yt.collectedAt : null
      };
    });

    const maxRawDemand = Math.max(...enriched.map((g) => g.steamPlayers + g.totalVideoViews), 1);
    const scored = enriched.map((g) => {
      const rawDemand = g.steamPlayers + g.totalVideoViews;
      const normalisedDemand = (rawDemand / maxRawDemand) * 1000;
      const competition = Math.max(1, g.competingVideos || 0);
      const hasData = g.steamPlayers > 0 || g.totalVideoViews > 0 || g.competingVideos > 0;
      const opportunityScore = hasData ? normalisedDemand / competition : 0;
      return {
        ...g,
        normalisedDemand: Number(normalisedDemand.toFixed(1)),
        opportunityScore: Number(opportunityScore.toFixed(2))
      };
    });

    scored.sort((a, b) => b.opportunityScore - a.opportunityScore);
    return {
      games: scored.map((g, idx) => ({ ...g, rank: idx + 1 })),
      lastUpdated: new Date().toISOString()
    };
  }

  function getLatestSnapshot(video) {
    const snaps = video.snapshots || {};
    for (const key of ["day14", "day7", "day3", "day1", "manual"]) {
      if (snaps[key] && snaps[key].views !== "" && snaps[key].views !== undefined) {
        return snaps[key];
      }
    }
    return null;
  }

  function getFirst7DaysVpd(video) {
    const snaps = video.snapshots || {};
    if (snaps.day7 && snaps.day7.views !== "") return { viewsPerDay: Number(snaps.day7.views) / 7, sourceLabel: "Day 7" };
    if (snaps.day3 && snaps.day3.views !== "") return { viewsPerDay: Number(snaps.day3.views) / 3, sourceLabel: "Day 3 est." };
    if (snaps.day1 && snaps.day1.views !== "") return { viewsPerDay: Number(snaps.day1.views), sourceLabel: "Day 1 est." };
    if (snaps.day14 && snaps.day14.views !== "") return { viewsPerDay: Number(snaps.day14.views) / 14, sourceLabel: "Day 14 est." };
    if (snaps.manual && snaps.manual.views !== "") {
      const pubMs = new Date(video.uploadDate).getTime();
      const daysElapsed = Number.isNaN(pubMs)
        ? 7
        : Math.max(1, Math.round((Date.now() - pubMs) / 86400000));
      return { viewsPerDay: Number(snaps.manual.views) / Math.min(7, daysElapsed), sourceLabel: "Manual est." };
    }
    return null;
  }

  function buildVerdicts(store) {
    const games = Array.isArray(store?.games) ? store.games : [];
    const rawVideos = Array.isArray(store?.videos) ? store.videos : [];
    const gameById = new Map(games.map((g) => [String(g.id), g]));
    const videos = [...rawVideos].sort((a, b) => String(b.uploadDate).localeCompare(String(a.uploadDate)));

    const allVpd = [];
    for (const v of videos) {
      const vpd = getFirst7DaysVpd(v);
      if (vpd) allVpd.push(vpd.viewsPerDay);
    }
    const calculatedBaseline = allVpd.length ? Math.round(calculateMedian(allVpd)) : 0;
    const rawOverride = store?.user?.baselineOverride;
    const baselineOverride =
      rawOverride !== null && rawOverride !== undefined && Number(rawOverride) > 0
        ? Number(rawOverride)
        : null;
    const effectiveBaseline = baselineOverride !== null ? baselineOverride : calculatedBaseline;

    const grouped = new Map();
    for (const v of videos) {
      const key = String(v.gameId);
      const g = gameById.get(key);
      if (!g) continue;
      if (!grouped.has(key)) grouped.set(key, { gameId: g.id, gameName: g.name, videos: [] });
      grouped.get(key).videos.push(v);
    }

    const verdicts = [];
    for (const group of grouped.values()) {
      const videoCount = group.videos.length;
      const vpdEntries = [];
      const sourceLabels = new Set();
      let totalViews = 0;
      let totalLikes = 0;
      let totalComments = 0;
      const vpsList = [];

      for (const v of group.videos) {
        const vpd = getFirst7DaysVpd(v);
        if (vpd) {
          vpdEntries.push(vpd.viewsPerDay);
          sourceLabels.add(vpd.sourceLabel);
        }
        const latest = getLatestSnapshot(v);
        if (latest) {
          totalViews += Number(latest.views) || 0;
          totalLikes += Number(latest.likes) || 0;
          totalComments += Number(latest.comments) || 0;
          if (v.subscribersAtUpload > 0) {
            vpsList.push(Number(latest.views) / Number(v.subscribersAtUpload));
          }
        }
      }

      const avgViewsPerDayFirst7 = vpdEntries.length
        ? vpdEntries.reduce((s, val) => s + val, 0) / vpdEntries.length
        : null;
      const performanceRatio =
        effectiveBaseline > 0 && avgViewsPerDayFirst7 !== null
          ? avgViewsPerDayFirst7 / effectiveBaseline
          : null;
      const engagementRate = totalViews > 0 ? (totalLikes + totalComments) / totalViews : null;
      const viewsPerSubscriber = vpsList.length
        ? vpsList.reduce((s, val) => s + val, 0) / vpsList.length
        : null;

      let verdictClass = "verdict-pending";
      let verdictBadge = "PENDING";
      let verdictIcon = "⏳";
      let verdictText =
        effectiveBaseline <= 0
          ? "Set a baseline override or log video stats to compute verdict."
          : "Waiting for milestone views to calculate verdict.";

      if (performanceRatio !== null) {
        if (performanceRatio > 1.5) {
          verdictClass = "verdict-strong";
          verdictBadge = "STRONG";
          verdictIcon = "✓";
          verdictText = "Strong: make more videos on this game";
        } else if (performanceRatio >= 0.8) {
          verdictClass = "verdict-average";
          verdictBadge = "AVERAGE";
          verdictIcon = "●";
          verdictText = "Average: try a different title, format or upload time";
        } else {
          verdictClass = "verdict-weak";
          verdictBadge = "WEAK";
          verdictIcon = "✕";
          verdictText = "Weak: skip unless the trend is still rising";
        }
      }

      verdicts.push({
        gameId: group.gameId,
        gameName: group.gameName,
        videoCount,
        smallSample: videoCount < 2,
        avgViewsPerDayFirst7: avgViewsPerDayFirst7 !== null ? Math.round(avgViewsPerDayFirst7) : null,
        sourceNote: Array.from(sourceLabels).join(", "),
        performanceRatio: performanceRatio !== null ? Number(performanceRatio.toFixed(2)) : null,
        engagementRate: engagementRate !== null ? Number(engagementRate.toFixed(4)) : null,
        viewsPerSubscriber: viewsPerSubscriber !== null ? Number(viewsPerSubscriber.toFixed(2)) : null,
        verdictClass,
        verdictBadge,
        verdictIcon,
        verdictText
      });
    }

    verdicts.sort((a, b) => (b.performanceRatio ?? -1) - (a.performanceRatio ?? -1));
    return {
      baseline: { effectiveBaseline, calculatedBaseline, baselineOverride },
      verdicts,
      lastUpdated: new Date().toISOString()
    };
  }

  function formatGameRow(g) {
    const steamRows = [...(g.steamDaily || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const latestSteam = steamRows.length ? steamRows[steamRows.length - 1] : null;
    const epic = g.epicStatus || { status: "none", date: null };
    return {
      id: g.id,
      name: g.name,
      platform: g.platform,
      genre: g.genre,
      steamAppId: g.steamAppId || "",
      epicName: g.epicName || "",
      canPlayNow: g.canPlayNow || "Yes",
      notes: g.notes || "",
      isPlanned: Boolean(g.isPlanned),
      epicStatus: epic.status || "none",
      epicDate: epic.date || null,
      latestSteamPlayers: latestSteam ? latestSteam.players : null,
      latestSteamDate: latestSteam ? latestSteam.date : null
    };
  }

  function formatVideoRow(v, store) {
    const games = Array.isArray(store?.games) ? store.games : [];
    const g = games.find((item) => String(item.id) === String(v.gameId));
    return {
      id: v.id,
      ytVideoId: v.ytVideoId,
      gameId: v.gameId,
      gameName: g ? g.name : v.gameName || "Unknown",
      title: v.title,
      url: v.url,
      uploadDate: v.uploadDate,
      subscribersAtUpload: v.subscribersAtUpload,
      snapshots: v.snapshots || {}
    };
  }

  function csvEscape(value) {
    const str = String(value ?? "");
    return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  }

  function parseCsvText(text) {
    const rows = [];
    let currentRow = [];
    let currentVal = "";
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') { currentVal += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else currentVal += ch;
      } else if (ch === '"') inQuotes = true;
      else if (ch === ",") { currentRow.push(currentVal); currentVal = ""; }
      else if (ch === "\r" && next === "\n") { currentRow.push(currentVal); rows.push(currentRow); currentRow = []; currentVal = ""; i++; }
      else if (ch === "\n" || ch === "\r") { currentRow.push(currentVal); rows.push(currentRow); currentRow = []; currentVal = ""; }
      else currentVal += ch;
    }
    if (currentVal.length > 0 || currentRow.length > 0) {
      currentRow.push(currentVal);
      rows.push(currentRow);
    }
    return rows;
  }

  function buildCsvString(store) {
    const planned = (store.games || []).find((g) => g.isPlanned);
    const rows = [CSV_HEADERS.join(",")];

    const metaRow = new Array(CSV_HEADERS.length).fill("");
    metaRow[0] = "meta";
    metaRow[37] = String(store.user?.baselineOverride || 0);
    metaRow[38] = planned ? planned.name : "";
    rows.push(metaRow.map(csvEscape).join(","));

    for (const g of store.games || []) {
      const r = new Array(CSV_HEADERS.length).fill("");
      r[0] = "game";
      r[1] = g.id;
      r[2] = g.name;
      r[3] = g.platform;
      r[4] = g.genre;
      r[5] = g.steamAppId || "";
      r[6] = g.epicName || "";
      r[7] = g.canPlayNow || "Yes";
      r[8] = g.notes || "";
      rows.push(r.map(csvEscape).join(","));
    }

    const gameById = new Map((store.games || []).map((g) => [String(g.id), g.name]));
    for (const v of store.videos || []) {
      const r = new Array(CSV_HEADERS.length).fill("");
      r[0] = "video";
      r[1] = v.ytVideoId;
      r[2] = gameById.get(String(v.gameId)) || v.gameName || "";
      r[9] = v.title;
      r[10] = v.url;
      r[11] = v.uploadDate;
      r[12] = String(v.subscribersAtUpload);
      for (const [key, startIdx] of [["day1", 13], ["day3", 19], ["day7", 25], ["day14", 31]]) {
        const s = (v.snapshots || {})[key];
        if (!s) continue;
        r[startIdx] = s.views ?? "";
        r[startIdx + 1] = s.likes ?? "";
        r[startIdx + 2] = s.comments ?? "";
        r[startIdx + 3] = s.impressions ?? "";
        r[startIdx + 4] = s.ctr ?? "";
        r[startIdx + 5] = s.avgViewDuration || "";
      }
      rows.push(r.map(csvEscape).join(","));
    }

    return rows.join("\r\n");
  }

  function downloadCsvString(csvText) {
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `game-radar-backup-${todayDateStr()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const exported = {
    CSV_HEADERS,
    todayDateStr,
    calculateMedian,
    computeSteamTrend,
    validatePlatform,
    normalizeSteamAppId,
    extractYouTubeVideoId,
    buildTrending,
    getLatestSnapshot,
    getFirst7DaysVpd,
    buildVerdicts,
    formatGameRow,
    formatVideoRow,
    csvEscape,
    parseCsvText,
    buildCsvString,
    downloadCsvString
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.GameRadarAnalytics = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
