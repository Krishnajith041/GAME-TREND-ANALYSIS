/* ==========================================================================
   Game Radar v2 - Static Browser Mode (localStorage adapter for GitHub Pages)
   Provides full client-side persistence and analytics when no Node/SQLite
   backend is running (e.g., on *.github.io).
   ========================================================================== */

(function () {
  "use strict";

  const STORE_KEY = "gameRadar_static_v2_store";
  const YT_KEY_STORAGE = "gameRadar_static_v2_ytKey";
  const YT_QUOTA_STORAGE = "gameRadar_static_v2_ytQuota";
  const YT_DAILY_LIMIT = 10000;
  const YT_CUTOFF_UNITS = Math.floor(YT_DAILY_LIMIT * 0.9);

  function todayDateStr() {
    return new Date().toISOString().slice(0, 10);
  }

  function daysAgoDate(daysAgo) {
    return new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
  }

  function httpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
  }

  function createSeedStore() {
    const now = new Date().toISOString();
    const seedGames = [
      {
        id: 1,
        name: "Hades II",
        platform: "PC",
        genre: "Roguelike",
        steamAppId: "1145350",
        epicName: "Hades II",
        canPlayNow: "Yes",
        notes: "Strong build synergy videos and challenge runs.",
        isPlanned: true,
        epicStatus: { status: "featured", source: "manual", date: daysAgoDate(0) },
        ytComp: { collectedAt: now, videoCountSampled: 18, totalViewsSampled: 4250000, medianViews: 145000 },
        steamSeries: [39000, 41200, 44500, 46900, 50100, 53400, 56200, 59800, 62400, 65100, 68300, 71900, 75400, 79200]
      },
      {
        id: 2,
        name: "Balatro",
        platform: "Mobile",
        genre: "Indie",
        steamAppId: "2379780",
        epicName: "",
        canPlayNow: "Yes",
        notes: "Joker combos perform well as Shorts + longform.",
        isPlanned: false,
        epicStatus: { status: "none", source: "manual", date: daysAgoDate(0) },
        ytComp: { collectedAt: now, videoCountSampled: 28, totalViewsSampled: 3100000, medianViews: 82000 },
        steamSeries: [28000, 29100, 30400, 31200, 31800, 32100, 32400, 32200, 32500, 32100, 32300, 32000, 32400, 32200]
      },
      {
        id: 3,
        name: "Frostpunk 2",
        platform: "PC",
        genre: "Strategy",
        steamAppId: "1601580",
        epicName: "Frostpunk 2",
        canPlayNow: "Yes",
        notes: "City survival challenges.",
        isPlanned: false,
        epicStatus: { status: "free", source: "manual", date: daysAgoDate(0) },
        ytComp: { collectedAt: now, videoCountSampled: 31, totalViewsSampled: 2950000, medianViews: 76000 },
        steamSeries: [22000, 23400, 25100, 26800, 27500, 28100, 28400, 28200, 28600, 28900, 28700, 28500, 28800, 28600]
      },
      {
        id: 4,
        name: "Palworld",
        platform: "Console",
        genre: "Survival",
        steamAppId: "1623730",
        epicName: "",
        canPlayNow: "No",
        notes: "Wait for major expansion before next guide.",
        isPlanned: false,
        epicStatus: { status: "none", source: "manual", date: daysAgoDate(0) },
        ytComp: { collectedAt: now, videoCountSampled: 112, totalViewsSampled: 4100000, medianViews: 24000 },
        steamSeries: [58000, 56200, 54100, 52000, 50400, 48900, 47200, 45600, 44100, 42800, 41200, 39800, 38500, 37100]
      },
      {
        id: 5,
        name: "Lethal Company",
        platform: "PC",
        genre: "Horror",
        steamAppId: "1966720",
        epicName: "",
        canPlayNow: "Yes",
        notes: "Only 4 days of history seeded to show 'Not enough history yet'.",
        isPlanned: false,
        epicStatus: { status: "none", source: "manual", date: daysAgoDate(0) },
        ytComp: { collectedAt: now, videoCountSampled: 22, totalViewsSampled: 2800000, medianViews: 95000 },
        steamSeries: [31000, 33500, 35200, 37800]
      }
    ].map((g) => ({
      id: g.id,
      name: g.name,
      platform: g.platform,
      genre: g.genre,
      steamAppId: g.steamAppId,
      epicName: g.epicName,
      canPlayNow: g.canPlayNow,
      notes: g.notes,
      isPlanned: g.isPlanned,
      epicStatus: g.epicStatus,
      ytComp: g.ytComp,
      steamDaily: g.steamSeries.map((players, idx) => ({
        date: daysAgoDate(g.steamSeries.length - 1 - idx),
        players,
        fetchedAt: now
      })),
      createdAt: now
    }));

    const buildSnapshots = (entries) => {
      const snaps = {};
      for (const st of entries) {
        const key = st.mark === "manual" ? "manual" : `day${st.mark}`;
        snaps[key] = {
          views: st.views,
          likes: st.likes,
          comments: st.comments,
          collectedAt: now,
          impressions: st.imp ?? "",
          ctr: st.ctr ?? "",
          avgViewDuration: st.avd || ""
        };
      }
      return snaps;
    };

    const videos = [
      {
        id: 1,
        ytVideoId: "demoVid0001",
        gameId: 1,
        title: "Hades II Broken Build Melts Every Surface Boss",
        url: "https://www.youtube.com/watch?v=demoVid0001",
        uploadDate: new Date(Date.now() - 18 * 86400000).toISOString(),
        subscribersAtUpload: 48200,
        snapshots: buildSnapshots([
          { mark: "1", views: 19400, likes: 1320, comments: 164, imp: 168000, ctr: 8.4, avd: "09:42" },
          { mark: "3", views: 41200, likes: 2890, comments: 312, imp: 390000, ctr: 7.9, avd: "09:18" },
          { mark: "7", views: 62300, likes: 4150, comments: 438, imp: 610000, ctr: 7.4, avd: "09:05" },
          { mark: "14", views: 79400, likes: 5110, comments: 504, imp: 820000, ctr: 7.0, avd: "08:54" }
        ])
      },
      {
        id: 2,
        ytVideoId: "demoVid0002",
        gameId: 1,
        title: "I Beat Hades II Without Taking Damage",
        url: "https://www.youtube.com/watch?v=demoVid0002",
        uploadDate: new Date(Date.now() - 10 * 86400000).toISOString(),
        subscribersAtUpload: 49600,
        snapshots: buildSnapshots([
          { mark: "1", views: 16800, likes: 1180, comments: 142, imp: 145000, ctr: 8.1, avd: "08:30" },
          { mark: "3", views: 35600, likes: 2410, comments: 268, imp: 320000, ctr: 7.6, avd: "08:15" },
          { mark: "7", views: 54600, likes: 3690, comments: 389, imp: 515000, ctr: 7.2, avd: "08:04" }
        ])
      },
      {
        id: 3,
        ytVideoId: "demoVid0003",
        gameId: 3,
        title: "Can We Survive Frostpunk 2 Without Heating?",
        url: "https://www.youtube.com/watch?v=demoVid0003",
        uploadDate: new Date(Date.now() - 12 * 86400000).toISOString(),
        subscribersAtUpload: 47500,
        snapshots: buildSnapshots([
          { mark: "1", views: 10200, likes: 620, comments: 88, imp: 132000, ctr: 5.5, avd: "07:12" },
          { mark: "3", views: 21500, likes: 1210, comments: 145, imp: 285000, ctr: 5.2, avd: "06:58" },
          { mark: "7", views: 34300, likes: 1840, comments: 210, imp: 440000, ctr: 4.9, avd: "06:45" }
        ])
      },
      {
        id: 4,
        ytVideoId: "demoVid0004",
        gameId: 4,
        title: "100 Days Solo in Palworld Hardcore Mode",
        url: "https://www.youtube.com/watch?v=demoVid0004",
        uploadDate: new Date(Date.now() - 22 * 86400000).toISOString(),
        subscribersAtUpload: 47100,
        snapshots: buildSnapshots([
          { mark: "1", views: 5900, likes: 340, comments: 41, imp: 94000, ctr: 4.2, avd: "06:10" },
          { mark: "3", views: 11800, likes: 650, comments: 72, imp: 192000, ctr: 3.9, avd: "05:55" },
          { mark: "7", views: 17500, likes: 920, comments: 96, imp: 290000, ctr: 3.7, avd: "05:40" }
        ])
      }
    ];

    return {
      user: {
        id: 1,
        email: "browser@gameradar.local",
        channelUrl: "https://www.youtube.com/@GameRadarDemo",
        baselineOverride: 4500
      },
      nextGameId: 6,
      nextVideoId: 5,
      games: seedGames,
      videos,
      jobs: [
        {
          job_name: "browser_storage_mode",
          last_run_at: now,
          status: "ok",
          details: "Running statically on GitHub Pages; data persists in browser localStorage."
        }
      ]
    };
  }

  function loadStore() {
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.games) && Array.isArray(parsed.videos)) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage read errors
    }
    const seeded = createSeedStore();
    saveStore(seeded);
    return seeded;
  }

  function saveStore(store) {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch {
      // Ignore quota errors
    }
  }

  function getYtApiKey() {
    try {
      return window.localStorage.getItem(YT_KEY_STORAGE) || "";
    } catch {
      return "";
    }
  }

  function setYtApiKey(val) {
    try {
      if (val) window.localStorage.setItem(YT_KEY_STORAGE, val);
      else window.localStorage.removeItem(YT_KEY_STORAGE);
    } catch {
      // Ignore storage errors
    }
  }

  function getQuotaStatus() {
    const today = todayDateStr();
    let rec = { date: today, unitsUsed: 0, callsCount: 0 };
    try {
      const raw = window.localStorage.getItem(YT_QUOTA_STORAGE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.date === today) rec = parsed;
      }
    } catch {
      // Ignore
    }
    const percentUsed = Math.min(100, Math.round((rec.unitsUsed / YT_DAILY_LIMIT) * 100));
    return {
      date: today,
      unitsUsed: rec.unitsUsed,
      callsCount: rec.callsCount,
      dailyLimit: YT_DAILY_LIMIT,
      cutoffUnits: YT_CUTOFF_UNITS,
      percentUsed,
      blocked: rec.unitsUsed >= YT_CUTOFF_UNITS,
      apiKeyConfigured: Boolean(getYtApiKey())
    };
  }

  function recordQuotaUnits(units) {
    const q = getQuotaStatus();
    const next = {
      date: q.date,
      unitsUsed: q.unitsUsed + units,
      callsCount: q.callsCount + 1
    };
    try {
      window.localStorage.setItem(YT_QUOTA_STORAGE, JSON.stringify(next));
    } catch {
      // Ignore
    }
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
    if (!store.games.length) return { games: [], lastUpdated: new Date().toISOString() };

    const enriched = store.games.map((g) => {
      const steamRows = [...(g.steamDaily || [])].sort((a, b) => a.date.localeCompare(b.date));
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
    const gameById = new Map(store.games.map((g) => [g.id, g]));
    const videos = [...store.videos].sort((a, b) => String(b.uploadDate).localeCompare(String(a.uploadDate)));

    const allVpd = [];
    for (const v of videos) {
      const vpd = getFirst7DaysVpd(v);
      if (vpd) allVpd.push(vpd.viewsPerDay);
    }
    const calculatedBaseline = allVpd.length ? Math.round(calculateMedian(allVpd)) : 0;
    const baselineOverride =
      store.user.baselineOverride !== null && store.user.baselineOverride > 0
        ? Number(store.user.baselineOverride)
        : null;
    const effectiveBaseline = baselineOverride !== null ? baselineOverride : calculatedBaseline;

    const grouped = new Map();
    for (const v of videos) {
      const g = gameById.get(v.gameId);
      if (!g) continue;
      if (!grouped.has(v.gameId)) grouped.set(v.gameId, { gameId: v.gameId, gameName: g.name, videos: [] });
      grouped.get(v.gameId).videos.push(v);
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
    const steamRows = [...(g.steamDaily || [])].sort((a, b) => a.date.localeCompare(b.date));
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
    const g = store.games.find((item) => item.id === v.gameId);
    return {
      id: v.id,
      ytVideoId: v.ytVideoId,
      gameId: v.gameId,
      gameName: g ? g.name : "Unknown",
      title: v.title,
      url: v.url,
      uploadDate: v.uploadDate,
      subscribersAtUpload: v.subscribersAtUpload,
      snapshots: v.snapshots || {}
    };
  }

  async function fetchYouTubeJson(endpoint, params, quotaCost) {
    const apiKey = getYtApiKey();
    if (!apiKey) {
      throw httpError(400, "Add your YouTube Data API v3 key in Settings to use live YouTube syncing.");
    }
    const q = getQuotaStatus();
    if (q.blocked) {
      throw httpError(429, "YouTube API daily quota safety limit (90%) reached for today.");
    }
    const qs = new URLSearchParams({ ...params, key: apiKey });
    const res = await fetch(`https://www.googleapis.com/youtube/v3/${endpoint}?${qs.toString()}`);
    const data = await res.json();
    recordQuotaUnits(quotaCost);
    if (!res.ok) {
      throw httpError(res.status, data?.error?.message || "YouTube API request failed.");
    }
    return data;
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

  const CSV_HEADERS = [
    "record_type", "id", "name", "platform", "genre", "steamAppId", "epicName", "canPlayNow", "notes",
    "title", "url", "uploadDate", "subscribersAtUpload",
    "day1_views", "day1_likes", "day1_comments", "day1_impressions", "day1_ctr", "day1_avd",
    "day3_views", "day3_likes", "day3_comments", "day3_impressions", "day3_ctr", "day3_avd",
    "day7_views", "day7_likes", "day7_comments", "day7_impressions", "day7_ctr", "day7_avd",
    "day14_views", "day14_likes", "day14_comments", "day14_impressions", "day14_ctr", "day14_avd",
    "meta_baseline", "meta_plannedGame"
  ];

  function exportCsv() {
    const store = loadStore();
    const planned = store.games.find((g) => g.isPlanned);
    const rows = [CSV_HEADERS.join(",")];

    const metaRow = new Array(CSV_HEADERS.length).fill("");
    metaRow[0] = "meta";
    metaRow[37] = String(store.user.baselineOverride || 0);
    metaRow[38] = planned ? planned.name : "";
    rows.push(metaRow.map(csvEscape).join(","));

    for (const g of store.games) {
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

    const gameById = new Map(store.games.map((g) => [g.id, g.name]));
    for (const v of store.videos) {
      const r = new Array(CSV_HEADERS.length).fill("");
      r[0] = "video";
      r[1] = v.ytVideoId;
      r[2] = gameById.get(v.gameId) || "";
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

    const blob = new Blob([rows.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `game-radar-backup-${todayDateStr()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleRequest(path, options = {}) {
    const method = String(options.method || "GET").toUpperCase();
    const cleanPath = path.split("?")[0];
    const body = options.body ? JSON.parse(options.body) : {};
    const store = loadStore();

    if (cleanPath === "/api/auth/me" && method === "GET") {
      return { user: store.user };
    }

    if (cleanPath === "/api/analysis/dashboard" && method === "GET") {
      const trending = buildTrending(store);
      const verdictData = buildVerdicts(store);
      const rated = verdictData.verdicts.filter((v) => v.performanceRatio !== null);
      const avgPerformanceRatio = rated.length
        ? Number((rated.reduce((s, v) => s + v.performanceRatio, 0) / rated.length).toFixed(2))
        : null;
      const planned = store.games.find((g) => g.isPlanned);
      return {
        gamesCount: store.games.length,
        videosCount: store.videos.length,
        plannedGameName: planned ? planned.name : "",
        bestOpportunityGame: trending.games.length ? trending.games[0] : null,
        topFiveChart: trending.games.slice(0, 5),
        avgPerformanceRatio,
        ratedGamesCount: rated.length,
        baseline: verdictData.baseline,
        quota: getQuotaStatus(),
        lastUpdated: new Date().toISOString()
      };
    }

    if (cleanPath === "/api/analysis/trending" && method === "GET") {
      return { ...buildTrending(store), quota: getQuotaStatus() };
    }

    if (cleanPath === "/api/analysis/verdicts" && method === "GET") {
      return buildVerdicts(store);
    }

    if (cleanPath === "/api/games" && method === "GET") {
      return {
        games: [...store.games].reverse().map(formatGameRow),
        lastUpdated: new Date().toISOString()
      };
    }

    if (cleanPath === "/api/games" && method === "POST") {
      const name = String(body.name || "").trim();
      const platform = validatePlatform(body.platform || "PC");
      const genre = String(body.genre || "Other").trim().slice(0, 60) || "Other";
      const steamAppId = normalizeSteamAppId(body.steamAppId || "");
      const epicName = String(body.epicName || "").trim().slice(0, 80);
      const canPlayNow = body.canPlayNow === "No" ? "No" : "Yes";
      const notes = String(body.notes || "").trim().slice(0, 1000);

      if (!name || name.length > 100) throw httpError(400, "Game name is required (1-100 characters).");
      if (!platform) throw httpError(400, "Platform must be PC, Console, or Mobile.");
      if (steamAppId && !/^\d{1,12}$/.test(steamAppId)) throw httpError(400, "Steam App ID must contain only digits.");
      if (store.games.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
        throw httpError(409, `"${name}" is already in your game list.`);
      }

      const game = {
        id: store.nextGameId++,
        name,
        platform,
        genre,
        steamAppId,
        epicName,
        canPlayNow,
        notes,
        isPlanned: false,
        epicStatus: { status: "none", source: "manual", date: null },
        ytComp: null,
        steamDaily: [],
        createdAt: new Date().toISOString()
      };
      store.games.push(game);
      saveStore(store);
      return { game: formatGameRow(game) };
    }

    const gameMatch = cleanPath.match(/^\/api\/games\/(\d+)(?:\/(plan|epic-status|steam-snapshot|youtube-competition))?$/);
    if (gameMatch) {
      const gameId = Number(gameMatch[1]);
      const action = gameMatch[2] || "";
      const game = store.games.find((g) => g.id === gameId);
      if (!game) throw httpError(404, "Game not found.");

      if (!action && method === "PUT") {
        const name = String(body.name || "").trim();
        const platform = validatePlatform(body.platform || game.platform);
        const steamAppId = normalizeSteamAppId(body.steamAppId ?? game.steamAppId ?? "");
        if (!name || name.length > 100) throw httpError(400, "Game name is required (1-100 characters).");
        if (!platform) throw httpError(400, "Platform must be PC, Console, or Mobile.");
        if (steamAppId && !/^\d{1,12}$/.test(steamAppId)) throw httpError(400, "Steam App ID must contain only digits.");
        if (store.games.some((g) => g.id !== gameId && g.name.toLowerCase() === name.toLowerCase())) {
          throw httpError(409, `"${name}" is already in your game list.`);
        }
        game.name = name;
        game.platform = platform;
        game.genre = String(body.genre || "Other").trim().slice(0, 60) || "Other";
        game.steamAppId = steamAppId;
        game.epicName = String(body.epicName ?? game.epicName ?? "").trim().slice(0, 80);
        game.canPlayNow = body.canPlayNow === "No" ? "No" : "Yes";
        game.notes = String(body.notes ?? game.notes ?? "").trim().slice(0, 1000);
        saveStore(store);
        return { game: formatGameRow(game) };
      }

      if (!action && method === "DELETE") {
        store.games = store.games.filter((g) => g.id !== gameId);
        store.videos = store.videos.filter((v) => v.gameId !== gameId);
        saveStore(store);
        return { ok: true };
      }

      if (action === "plan" && method === "POST") {
        const nextPlanned = !Boolean(game.isPlanned);
        store.games.forEach((g) => { g.isPlanned = false; });
        game.isPlanned = nextPlanned;
        saveStore(store);
        return { plannedGameName: nextPlanned ? game.name : "" };
      }

      if (action === "epic-status" && method === "POST") {
        const status = ["featured", "free", "none"].includes(body.status) ? body.status : null;
        const date = body.date ? String(body.date).trim() : todayDateStr();
        if (!status) throw httpError(400, "Epic status must be featured, free, or none.");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, "Date must be YYYY-MM-DD.");
        game.epicStatus = { status, source: "manual", date };
        saveStore(store);
        return { epicStatus: game.epicStatus };
      }

      if (action === "steam-snapshot" && method === "POST") {
        throw httpError(
          400,
          "Live Steam API requests are blocked by browser CORS on GitHub Pages. Run the local Node server (`npm start`) for live Steam polling."
        );
      }

      if (action === "youtube-competition" && method === "POST") {
        const search = await fetchYouTubeJson("search", {
          part: "snippet",
          q: `${game.name} gameplay`,
          type: "video",
          maxResults: "15",
          order: "viewCount",
          publishedAfter: new Date(Date.now() - 30 * 86400000).toISOString()
        }, 100);
        const ids = (search.items || []).map((i) => i.id && i.id.videoId).filter(Boolean);
        let views = [];
        if (ids.length) {
          const vids = await fetchYouTubeJson("videos", { part: "statistics", id: ids.join(",") }, 1);
          views = (vids.items || []).map((v) => Number(v.statistics?.viewCount || 0));
        }
        const total = views.reduce((s, n) => s + n, 0);
        game.ytComp = {
          collectedAt: new Date().toISOString(),
          videoCountSampled: views.length,
          totalViewsSampled: total,
          medianViews: Math.round(calculateMedian(views))
        };
        saveStore(store);
        return { competition: game.ytComp };
      }
    }

    if (cleanPath.startsWith("/api/steam/") && method === "GET") {
      throw httpError(
        400,
        "Steam store lookup requires the Node server due to Steam browser CORS restrictions. Enter the Game Name and Steam App ID manually."
      );
    }

    if (cleanPath === "/api/videos" && method === "GET") {
      const sorted = [...store.videos].sort((a, b) => String(b.uploadDate).localeCompare(String(a.uploadDate)));
      return {
        videos: sorted.map((v) => formatVideoRow(v, store)),
        lastUpdated: new Date().toISOString()
      };
    }

    if (cleanPath === "/api/videos" && method === "POST") {
      const gameId = Number(body.gameId);
      const game = store.games.find((g) => g.id === gameId);
      if (!game) throw httpError(404, "Selected game not found.");

      const urlInput = String(body.url || "").trim();
      const ytVideoId = extractYouTubeVideoId(urlInput);
      if (!ytVideoId) throw httpError(400, "Please paste a valid YouTube video URL (or 11-character video ID).");
      if (store.videos.some((v) => v.ytVideoId === ytVideoId)) {
        throw httpError(409, `YouTube video "${ytVideoId}" is already tracked.`);
      }

      let title = String(body.title || "").trim();
      let uploadDate = String(body.uploadDate || "").trim();
      let subs = body.subscribersAtUpload !== "" && body.subscribersAtUpload !== undefined
        ? Number(body.subscribersAtUpload)
        : null;
      let initialStats = null;
      let warning = null;
      const canonicalUrl = /^https?:\/\//i.test(urlInput) ? urlInput : `https://www.youtube.com/watch?v=${ytVideoId}`;

      if (body.autoFetch !== false) {
        if (getYtApiKey()) {
          try {
            const vidRes = await fetchYouTubeJson("videos", { part: "snippet,statistics", id: ytVideoId }, 1);
            const item = vidRes.items && vidRes.items[0];
            if (item) {
              if (!title) title = item.snippet?.title || "";
              if (!uploadDate) uploadDate = item.snippet?.publishedAt || "";
              initialStats = {
                views: Number(item.statistics?.viewCount || 0),
                likes: Number(item.statistics?.likeCount || 0),
                comments: Number(item.statistics?.commentCount || 0)
              };
              if ((!subs || subs <= 0) && item.snippet?.channelId) {
                const chRes = await fetchYouTubeJson("channels", { part: "statistics", id: item.snippet.channelId }, 1);
                const chSubs = Number(chRes.items?.[0]?.statistics?.subscriberCount || 0);
                if (chSubs > 0) subs = chSubs;
              }
            }
          } catch (err) {
            warning = err.message;
          }
        } else if (!title) {
          try {
            const oembed = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`);
            if (oembed.ok) {
              const meta = await oembed.json();
              if (meta.title) title = meta.title;
              warning = "Fetched title via YouTube oEmbed (add a YouTube API key in Settings for automatic view & subscriber sync).";
            }
          } catch {
            warning = "Could not auto-fetch video title; enter title manually.";
          }
        }
      }

      if (!title) throw httpError(400, warning || "Video title is required.");
      if (!uploadDate) uploadDate = new Date().toISOString();
      if (!Number.isFinite(subs) || subs <= 0) throw httpError(400, "Subscribers at upload must be a positive number.");

      const snapshots = {};
      if (initialStats) {
        const ageDays = (Date.now() - new Date(uploadDate).getTime()) / 86400000;
        const markKey = ageDays >= 14 ? "day14" : ageDays >= 7 ? "day7" : ageDays >= 3 ? "day3" : ageDays >= 1 ? "day1" : "manual";
        snapshots[markKey] = {
          views: initialStats.views,
          likes: initialStats.likes,
          comments: initialStats.comments,
          collectedAt: new Date().toISOString(),
          impressions: "",
          ctr: "",
          avgViewDuration: ""
        };
      }

      const video = {
        id: store.nextVideoId++,
        ytVideoId,
        gameId: game.id,
        title: title.slice(0, 180),
        url: canonicalUrl,
        uploadDate,
        subscribersAtUpload: Math.round(subs),
        snapshots
      };
      store.videos.push(video);
      saveStore(store);
      return { video: formatVideoRow(video, store), warning };
    }

    const vidMatch = cleanPath.match(/^\/api\/videos\/(\d+)(?:\/(stats|refresh-stats))?$/);
    if (vidMatch) {
      const vidId = Number(vidMatch[1]);
      const action = vidMatch[2] || "";
      const video = store.videos.find((v) => v.id === vidId);
      if (!video) throw httpError(404, "Video not found.");

      if (!action && method === "DELETE") {
        store.videos = store.videos.filter((v) => v.id !== vidId);
        saveStore(store);
        return { ok: true };
      }

      if (action === "stats" && method === "POST") {
        const mark = String(body.dayMark || "");
        if (!["1", "3", "7", "14", "manual"].includes(mark)) {
          throw httpError(400, "dayMark must be 1, 3, 7, 14, or manual.");
        }
        const views = Number(body.views);
        const likes = Number(body.likes);
        const comments = Number(body.comments);
        if ([views, likes, comments].some((n) => !Number.isInteger(n) || n < 0)) {
          throw httpError(400, "Views, likes, and comments must be non-negative integers.");
        }
        const key = mark === "manual" ? "manual" : `day${mark}`;
        video.snapshots = video.snapshots || {};
        video.snapshots[key] = {
          views,
          likes,
          comments,
          collectedAt: new Date().toISOString(),
          impressions: body.impressions !== "" && body.impressions !== null && body.impressions !== undefined ? Number(body.impressions) : "",
          ctr: body.ctr !== "" && body.ctr !== null && body.ctr !== undefined ? Number(body.ctr) : "",
          avgViewDuration: String(body.avgViewDuration || "").trim().slice(0, 20)
        };
        saveStore(store);
        return { video: formatVideoRow(video, store) };
      }

      if (action === "refresh-stats" && method === "POST") {
        const res = await fetchYouTubeJson("videos", { part: "statistics", id: video.ytVideoId }, 1);
        const item = res.items && res.items[0];
        if (!item) throw httpError(404, "YouTube video details could not be refreshed.");
        const ageDays = (Date.now() - new Date(video.uploadDate).getTime()) / 86400000;
        const key = ageDays >= 14 ? "day14" : ageDays >= 7 ? "day7" : ageDays >= 3 ? "day3" : ageDays >= 1 ? "day1" : "manual";
        video.snapshots = video.snapshots || {};
        const prev = video.snapshots[key] || {};
        video.snapshots[key] = {
          views: Number(item.statistics?.viewCount || 0),
          likes: Number(item.statistics?.likeCount || 0),
          comments: Number(item.statistics?.commentCount || 0),
          collectedAt: new Date().toISOString(),
          impressions: prev.impressions ?? "",
          ctr: prev.ctr ?? "",
          avgViewDuration: prev.avgViewDuration || ""
        };
        saveStore(store);
        return { video: formatVideoRow(video, store) };
      }
    }

    if (cleanPath === "/api/settings" && method === "GET") {
      const verdictData = buildVerdicts(store);
      return {
        email: store.user.email,
        channelUrl: store.user.channelUrl || "",
        baselineOverride: store.user.baselineOverride,
        calculatedBaseline: verdictData.baseline.calculatedBaseline,
        effectiveBaseline: verdictData.baseline.effectiveBaseline,
        quota: getQuotaStatus(),
        jobs: store.jobs || [],
        epicAutoEnabled: false,
        lastUpdated: new Date().toISOString()
      };
    }

    if (cleanPath === "/api/settings" && method === "PUT") {
      const channelUrl = String(body.channelUrl ?? "").trim();
      if (channelUrl && !/^https?:\/\//i.test(channelUrl)) {
        throw httpError(400, "Channel URL must start with http:// or https://.");
      }
      const overrideRaw = body.baselineOverride;
      let baselineOverride = null;
      if (overrideRaw !== "" && overrideRaw !== null && overrideRaw !== undefined) {
        const n = Number(overrideRaw);
        if (!Number.isInteger(n) || n <= 0) {
          throw httpError(400, "Baseline override must be a positive number or left blank.");
        }
        baselineOverride = n;
      }
      store.user.channelUrl = channelUrl;
      store.user.baselineOverride = baselineOverride;
      if (body.clearYoutubeApiKey === true) setYtApiKey("");
      else if (typeof body.youtubeApiKey === "string" && body.youtubeApiKey.trim()) {
        setYtApiKey(body.youtubeApiKey.trim());
      }
      saveStore(store);
      const verdictData = buildVerdicts(store);
      return {
        channelUrl,
        baselineOverride,
        effectiveBaseline: verdictData.baseline.effectiveBaseline,
        calculatedBaseline: verdictData.baseline.calculatedBaseline,
        quota: getQuotaStatus()
      };
    }

    if (cleanPath === "/api/settings/run-steam-job" && method === "POST") {
      throw httpError(
        400,
        "Automated Steam background jobs require the Node server (`npm start`). In GitHub Pages browser mode, Steam history is preserved locally."
      );
    }

    if (cleanPath === "/api/import/localstorage" && method === "POST") {
      const games = Array.isArray(body.games) ? body.games : [];
      const videos = Array.isArray(body.videos) ? body.videos : [];
      let gamesImported = 0;
      let videosImported = 0;

      if (Number(body.baselineViewsPerDay) > 0) {
        store.user.baselineOverride = Math.round(Number(body.baselineViewsPerDay));
      }
      for (const g of games) {
        const name = String(g?.name || "").trim();
        if (!name || store.games.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue;
        store.games.push({
          id: store.nextGameId++,
          name,
          platform: validatePlatform(g?.platform) || "PC",
          genre: String(g?.genre || "Other").trim() || "Other",
          steamAppId: normalizeSteamAppId(g?.steamAppId || ""),
          epicName: String(g?.epicName || "").trim(),
          canPlayNow: g?.canPlayNow === "No" ? "No" : "Yes",
          notes: String(g?.notes || "").trim(),
          isPlanned: Boolean(body.plannedGameName && name.toLowerCase() === String(body.plannedGameName).toLowerCase()),
          epicStatus: { status: "none", source: "manual", date: null },
          ytComp: null,
          steamDaily: [],
          createdAt: new Date().toISOString()
        });
        gamesImported++;
      }
      for (const v of videos) {
        const gameName = String(v?.gameName || "").trim();
        const title = String(v?.title || "").trim();
        if (!gameName || !title) continue;
        let game = store.games.find((x) => x.name.toLowerCase() === gameName.toLowerCase());
        if (!game) {
          game = {
            id: store.nextGameId++,
            name: gameName,
            platform: "PC",
            genre: "Other",
            steamAppId: "",
            epicName: "",
            canPlayNow: "Yes",
            notes: "",
            isPlanned: false,
            epicStatus: { status: "none", source: "manual", date: null },
            ytComp: null,
            steamDaily: [],
            createdAt: new Date().toISOString()
          };
          store.games.push(game);
        }
        const ytId = extractYouTubeVideoId(v?.url || "") || `imp_${store.nextVideoId}`;
        if (store.videos.some((x) => x.ytVideoId === ytId)) continue;
        store.videos.push({
          id: store.nextVideoId++,
          ytVideoId: ytId,
          gameId: game.id,
          title: title.slice(0, 180),
          url: v?.url || `https://www.youtube.com/watch?v=${ytId}`,
          uploadDate: v?.uploadDate || new Date().toISOString(),
          subscribersAtUpload: Number(v?.subscribersAtUpload) || 1,
          snapshots: v?.snapshots || {}
        });
        videosImported++;
      }
      saveStore(store);
      return { ok: true, gamesImported, videosImported };
    }

    if (cleanPath === "/api/import/csv" && method === "POST") {
      const parsed = parseCsvText(String(body.csvText || ""));
      if (parsed.length < 2) throw httpError(400, "CSV file is empty or missing data rows.");
      const header = parsed[0].map((h) => h.trim());
      const idxOf = (col) => header.indexOf(col);

      const isStudioCsv =
        idxOf("record_type") === -1 &&
        (idxOf("Content") !== -1 || idxOf("Video title") !== -1) &&
        idxOf("Impressions") !== -1;

      if (isStudioCsv) {
        let studioUpdated = 0;
        const contentIdx = idxOf("Content");
        const titleIdx = idxOf("Video title");
        const impIdx = idxOf("Impressions");
        const ctrIdx = header.findIndex((h) => h.toLowerCase().includes("click-through"));
        const avdIdx = header.findIndex((h) => h.toLowerCase().includes("average view duration"));

        for (let i = 1; i < parsed.length; i++) {
          const row = parsed[i];
          if (!row || !row.length) continue;
          const ytId = contentIdx !== -1 ? String(row[contentIdx] || "").trim() : "";
          const title = titleIdx !== -1 ? String(row[titleIdx] || "").trim() : "";
          const video =
            (ytId && store.videos.find((v) => v.ytVideoId === ytId)) ||
            (title && store.videos.find((v) => v.title.toLowerCase() === title.toLowerCase()));
          if (!video) continue;

          video.snapshots = video.snapshots || {};
          const prev = video.snapshots.manual || { views: "", likes: "", comments: "", collectedAt: new Date().toISOString() };
          const ctrVal = ctrIdx !== -1 && row[ctrIdx] !== "" ? Number(String(row[ctrIdx]).replace("%", "")) : "";
          video.snapshots.manual = {
            ...prev,
            impressions: row[impIdx] !== "" ? Number(row[impIdx]) : "",
            ctr: Number.isFinite(ctrVal) ? ctrVal : "",
            avgViewDuration: avdIdx !== -1 ? String(row[avdIdx] || "").trim().slice(0, 20) : ""
          };
          studioUpdated++;
        }
        saveStore(store);
        return { mode: "youtube_studio", studioUpdated };
      }

      if (idxOf("record_type") === -1) {
        throw httpError(400, "Unrecognized CSV format. Use a Game Radar backup CSV or YouTube Studio export CSV.");
      }

      let gamesImported = 0;
      let videosImported = 0;
      let plannedName = "";

      for (let i = 1; i < parsed.length; i++) {
        const row = parsed[i];
        if (!row || row.every((c) => c.trim() === "")) continue;
        const get = (col) => {
          const idx = idxOf(col);
          return idx !== -1 && idx < row.length ? row[idx].trim() : "";
        };
        const type = get("record_type");
        if (type === "meta") {
          const base = Number(get("meta_baseline"));
          if (Number.isInteger(base) && base > 0) store.user.baselineOverride = base;
          plannedName = get("meta_plannedGame");
        } else if (type === "game") {
          const name = get("name");
          if (!name || store.games.some((g) => g.name.toLowerCase() === name.toLowerCase())) continue;
          store.games.push({
            id: store.nextGameId++,
            name,
            platform: validatePlatform(get("platform")) || "PC",
            genre: get("genre") || "Other",
            steamAppId: normalizeSteamAppId(get("steamAppId")),
            epicName: get("epicName"),
            canPlayNow: get("canPlayNow") === "No" ? "No" : "Yes",
            notes: get("notes"),
            isPlanned: Boolean(plannedName && name.toLowerCase() === plannedName.toLowerCase()),
            epicStatus: { status: "none", source: "manual", date: null },
            ytComp: null,
            steamDaily: [],
            createdAt: new Date().toISOString()
          });
          gamesImported++;
        } else if (type === "video") {
          const title = get("title");
          const gameName = get("name");
          if (!title || !gameName) continue;
          let game = store.games.find((g) => g.name.toLowerCase() === gameName.toLowerCase());
          if (!game) {
            game = {
              id: store.nextGameId++,
              name: gameName,
              platform: "PC",
              genre: "Other",
              steamAppId: "",
              epicName: "",
              canPlayNow: "Yes",
              notes: "",
              isPlanned: false,
              epicStatus: { status: "none", source: "manual", date: null },
              ytComp: null,
              steamDaily: [],
              createdAt: new Date().toISOString()
            };
            store.games.push(game);
          }
          const ytId = extractYouTubeVideoId(get("url")) || extractYouTubeVideoId(get("id")) || `csv_${i}_${Date.now()}`.slice(0, 11);
          if (store.videos.some((v) => v.ytVideoId === ytId)) continue;
          const snapshots = {};
          for (const prefix of ["day1", "day3", "day7", "day14"]) {
            const vStr = get(`${prefix}_views`);
            const imp = get(`${prefix}_impressions`);
            const ctr = get(`${prefix}_ctr`);
            const avd = get(`${prefix}_avd`);
            if (vStr !== "" || imp !== "" || ctr !== "" || avd !== "") {
              snapshots[prefix] = {
                views: vStr !== "" ? Number(vStr) || 0 : "",
                likes: vStr !== "" ? Number(get(`${prefix}_likes`)) || 0 : "",
                comments: vStr !== "" ? Number(get(`${prefix}_comments`)) || 0 : "",
                collectedAt: new Date().toISOString(),
                impressions: imp !== "" ? Number(imp) : "",
                ctr: ctr !== "" ? Number(ctr) : "",
                avgViewDuration: avd
              };
            }
          }
          store.videos.push({
            id: store.nextVideoId++,
            ytVideoId: ytId,
            gameId: game.id,
            title: title.slice(0, 180),
            url: get("url") || `https://www.youtube.com/watch?v=${ytId}`,
            uploadDate: get("uploadDate") || new Date().toISOString(),
            subscribersAtUpload: Number(get("subscribersAtUpload")) || 1,
            snapshots
          });
          videosImported++;
        }
      }
      saveStore(store);
      return { mode: "game_radar", gamesImported, videosImported };
    }

    if (cleanPath === "/api/reset" && method === "POST") {
      store.games = [];
      store.videos = [];
      store.user.baselineOverride = null;
      saveStore(store);
      return { ok: true };
    }

    throw httpError(404, `Static mode does not support ${method} ${cleanPath}.`);
  }

  window.GameRadarStaticApi = {
    handleRequest,
    exportCsv
  };
})();
