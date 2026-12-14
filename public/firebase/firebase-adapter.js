/**
 * Firebase Workspace Adapter (public/firebase/firebase-adapter.js)
 * Connects the Game Radar UI to Firebase Auth + Cloud Firestore while preserving
 * all existing analytics formulas, CSV import/export, and Node.js Steam/YouTube proxies.
 */

import { initFirebase, getBackendApiUrl } from "./firebase-init.js";
import {
  registerWithEmail,
  loginWithEmail,
  logoutUser,
  requestPasswordReset,
  resendVerification,
  refreshAuthUser,
  updateAuthDisplayName,
  subscribeAuthState
} from "./firebase-auth.js";
import {
  ensureUserProfile,
  updateUserProfileDoc,
  getUserPreferences,
  saveUserPreferences,
  listSavedGames,
  createSavedGame,
  updateSavedGame,
  deleteSavedGame,
  setPlannedGame,
  saveGameEpicStatus,
  saveGameYouTubeCompetition,
  appendSteamDailySnapshot,
  listUserVideos,
  createUserVideo,
  updateUserVideoSnapshots,
  deleteUserVideo,
  listAnalysisSnapshots,
  createAnalysisSnapshot,
  deleteAnalysisSnapshot,
  getSharedGameMetadata,
  resetUserWorkspaceData
} from "./firebase-db.js";

const YT_KEY_STORAGE = "gameRadar_static_v2_ytKey";
const YT_QUOTA_STORAGE = "gameRadar_static_v2_ytQuota";
const YT_DAILY_LIMIT = 10000;
const YT_CUTOFF_UNITS = Math.floor(YT_DAILY_LIMIT * 0.9);

function getAnalytics() {
  if (typeof window !== "undefined" && window.GameRadarAnalytics) {
    return window.GameRadarAnalytics;
  }
  throw new Error("GameRadarAnalytics core is not loaded.");
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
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
  const { todayDateStr } = getAnalytics();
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
  try {
    window.localStorage.setItem(
      YT_QUOTA_STORAGE,
      JSON.stringify({
        date: q.date,
        unitsUsed: q.unitsUsed + units,
        callsCount: q.callsCount + 1
      })
    );
  } catch {
    // Ignore
  }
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

/**
 * Resolves the optional Node.js backend base URL for Steam proxying.
 * Returns null when running on GitHub Pages with no external backend configured.
 */
function resolveBackendBase(explicitBase = "") {
  const configured = getBackendApiUrl();
  if (configured) return configured;
  if (explicitBase) return explicitBase.replace(/\/+$/, "");
  if (typeof window !== "undefined") {
    const { hostname, port, protocol } = window.location;
    if (protocol === "file:") return "http://localhost:3000";
    if ((hostname === "localhost" || hostname === "127.0.0.1") && (!port || port === "3000")) {
      return "";
    }
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return "http://localhost:3000";
    }
  }
  return null;
}

async function fetchBackendJson(path, explicitBase = "") {
  const base = resolveBackendBase(explicitBase);
  if (base === null) {
    throw httpError(
      400,
      "Steam store lookup requires the Node server due to Steam browser CORS restrictions. Enter the Game Name and Steam App ID manually."
    );
  }
  const url = `${base}${path}`;
  let res;
  try {
    res = await fetch(url, { credentials: base ? "include" : "same-origin" });
  } catch {
    throw httpError(
      400,
      "Steam lookup could not reach the Node server. Start the local server (`npm start`) or enter details manually."
    );
  }
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("application/json") ? await res.json() : await res.text();
  if (!res.ok) {
    throw httpError(res.status, (data && data.error) || `Backend request failed (${res.status})`);
  }
  return data;
}

class FirebaseWorkspaceBridge {
  constructor() {
    this.services = null;
    this.currentUser = null;
    this.cache = {
      uid: null,
      profile: null,
      preferences: null,
      games: [],
      videos: [],
      snapshots: [],
      loaded: false
    };
  }

  async init() {
    this.services = await initFirebase();
    return this.services;
  }

  getStatus() {
    return {
      isConfigured: Boolean(this.services?.isConfigured),
      configError: this.services?.configError || null,
      user: this.currentUser
    };
  }

  clearCache() {
    this.cache = {
      uid: null,
      profile: null,
      preferences: null,
      games: [],
      videos: [],
      snapshots: [],
      loaded: false
    };
  }

  async ensureLoaded(forceRefresh = false) {
    if (!this.services?.isConfigured || !this.currentUser) {
      throw httpError(401, "Please sign in to access your workspace.");
    }
    const uid = this.currentUser.uid;
    if (this.cache.loaded && this.cache.uid === uid && !forceRefresh) {
      return this.cache;
    }

    const db = this.services.db;
    const [profile, preferences, gamesPage, videosPage, snapshotsPage] = await Promise.all([
      ensureUserProfile(db, this.currentUser),
      getUserPreferences(db, uid),
      listSavedGames(db, uid, { pageSize: 200 }),
      listUserVideos(db, uid, { pageSize: 300 }),
      listAnalysisSnapshots(db, uid, { pageSize: 25 })
    ]);

    this.cache = {
      uid,
      profile,
      preferences,
      games: gamesPage.items,
      videos: videosPage.items,
      snapshots: snapshotsPage.items,
      loaded: true
    };
    return this.cache;
  }

  getStoreShape() {
    return {
      user: this.cache.profile || {
        uid: this.currentUser?.uid || "",
        email: this.currentUser?.email || "",
        displayName: this.currentUser?.displayName || "",
        channelUrl: "",
        baselineOverride: null
      },
      games: this.cache.games,
      videos: this.cache.videos
    };
  }

  /* ------------------------------------------------------------------------
     Authentication Methods
     ------------------------------------------------------------------------ */
  onAuthChange(cb) {
    if (!this.services?.auth) {
      cb(null);
      return () => {};
    }
    return subscribeAuthState(this.services.auth, async (user) => {
      this.currentUser = user;
      if (!user) {
        this.clearCache();
        cb(null);
        return;
      }
      try {
        await this.ensureLoaded(true);
      } catch (err) {
        console.warn("Workspace preload warning:", err?.message || err);
      }
      cb(user);
    });
  }

  async register({ email, password, displayName }) {
    const res = await registerWithEmail(this.services.auth, { email, password, displayName });
    this.currentUser = res.user;
    await ensureUserProfile(this.services.db, res.user, { displayNameOverride: displayName });
    await this.ensureLoaded(true);
    return res;
  }

  async login({ email, password }) {
    const user = await loginWithEmail(this.services.auth, { email, password });
    this.currentUser = user;
    await this.ensureLoaded(true);
    return user;
  }

  async logout() {
    await logoutUser(this.services.auth);
    this.currentUser = null;
    this.clearCache();
  }

  async resetPassword(email) {
    return requestPasswordReset(this.services.auth, email);
  }

  async resendVerificationEmail() {
    return resendVerification(this.services.auth);
  }

  async refreshUser() {
    const user = await refreshAuthUser(this.services.auth);
    this.currentUser = user;
    return user;
  }

  async updateProfile({ displayName }) {
    const user = await updateAuthDisplayName(this.services.auth, displayName);
    await updateUserProfileDoc(this.services.db, user.uid, { displayName });
    if (this.cache.profile) {
      this.cache.profile.displayName = displayName.trim();
    }
    this.currentUser = user;
    return user;
  }

  /* ------------------------------------------------------------------------
     Preferences & Analysis Snapshots
     ------------------------------------------------------------------------ */
  async getPreferences() {
    await this.ensureLoaded();
    return this.cache.preferences;
  }

  async savePreferences(prefs) {
    await this.ensureLoaded();
    const saved = await saveUserPreferences(this.services.db, this.currentUser.uid, prefs);
    this.cache.preferences = saved;
    return saved;
  }

  async listSnapshots({ pageSize = 25, cursor = null } = {}) {
    await this.ensureLoaded();
    const res = await listAnalysisSnapshots(this.services.db, this.currentUser.uid, {
      pageSize,
      cursor
    });
    if (!cursor) this.cache.snapshots = res.items;
    return res;
  }

  async createSnapshot(title) {
    await this.ensureLoaded();
    const { buildTrending, buildVerdicts } = getAnalytics();
    const store = this.getStoreShape();
    const trending = buildTrending(store);
    const verdicts = buildVerdicts(store);

    const gameData = trending.games.map((g) => ({
      id: g.id,
      name: g.name,
      steamAppId: g.steamAppId,
      platform: g.platform,
      genre: g.genre,
      steamPlayers: g.steamPlayers,
      momentum: g.momentum,
      opportunityScore: g.opportunityScore,
      competingVideos: g.competingVideos,
      totalVideoViews: g.totalVideoViews
    }));

    const analysisData = {
      gamesCount: store.games.length,
      videosCount: store.videos.length,
      bestGameName: trending.games.length ? trending.games[0].name : "",
      topOpportunityScore: trending.games.length ? trending.games[0].opportunityScore : 0,
      effectiveBaseline: verdicts.baseline.effectiveBaseline,
      verdictsCount: verdicts.verdicts.length
    };

    const created = await createAnalysisSnapshot(this.services.db, this.currentUser.uid, {
      title,
      gameData,
      analysisData
    });
    this.cache.snapshots = [created, ...this.cache.snapshots];
    return created;
  }

  async deleteSnapshot(snapshotId) {
    await this.ensureLoaded();
    await deleteAnalysisSnapshot(this.services.db, this.currentUser.uid, snapshotId);
    this.cache.snapshots = this.cache.snapshots.filter((s) => s.id !== snapshotId);
    return true;
  }

  exportCsv() {
    const { buildCsvString, downloadCsvString } = getAnalytics();
    const csv = buildCsvString(this.getStoreShape());
    downloadCsvString(csv);
  }

  /* ------------------------------------------------------------------------
     API-Compatible Request Router (mirrors Express & static-api.js)
     ------------------------------------------------------------------------ */
  async handleRequest(path, options = {}, { backendBaseUrl = "" } = {}) {
    const analytics = getAnalytics();
    const method = String(options.method || "GET").toUpperCase();
    const cleanPath = path.split("?")[0];
    const body = options.body ? JSON.parse(options.body) : {};

    await this.ensureLoaded();
    const db = this.services.db;
    const uid = this.currentUser.uid;
    const store = this.getStoreShape();

    if (cleanPath === "/api/auth/me" && method === "GET") {
      return { user: store.user };
    }

    if (cleanPath === "/api/analysis/dashboard" && method === "GET") {
      const trending = analytics.buildTrending(store);
      const verdictData = analytics.buildVerdicts(store);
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
      return { ...analytics.buildTrending(store), quota: getQuotaStatus() };
    }

    if (cleanPath === "/api/analysis/verdicts" && method === "GET") {
      return analytics.buildVerdicts(store);
    }

    if (cleanPath === "/api/games" && method === "GET") {
      return {
        games: this.cache.games.map(analytics.formatGameRow),
        lastUpdated: new Date().toISOString()
      };
    }

    if (cleanPath === "/api/games" && method === "POST") {
      const name = String(body.name || "").trim();
      if (this.cache.games.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
        throw httpError(409, `"${name}" is already in your game list.`);
      }
      const created = await createSavedGame(db, uid, body);
      this.cache.games = [created, ...this.cache.games];
      return { game: analytics.formatGameRow(created) };
    }

    const gameMatch = cleanPath.match(
      /^\/api\/games\/([^/]+)(?:\/(plan|epic-status|steam-snapshot|youtube-competition))?$/
    );
    if (gameMatch) {
      const gameId = decodeURIComponent(gameMatch[1]);
      const action = gameMatch[2] || "";
      const game = this.cache.games.find((g) => String(g.id) === String(gameId));
      if (!game) throw httpError(404, "Game not found.");

      if (!action && method === "PUT") {
        const nextName = String(body.name || "").trim();
        if (
          this.cache.games.some(
            (g) => String(g.id) !== String(gameId) && g.name.toLowerCase() === nextName.toLowerCase()
          )
        ) {
          throw httpError(409, `"${nextName}" is already in your game list.`);
        }
        const updated = await updateSavedGame(db, uid, gameId, body, game);
        Object.assign(game, updated);
        return { game: analytics.formatGameRow(game) };
      }

      if (!action && method === "DELETE") {
        await deleteSavedGame(db, uid, gameId);
        this.cache.games = this.cache.games.filter((g) => String(g.id) !== String(gameId));
        this.cache.videos = this.cache.videos.filter((v) => String(v.gameId) !== String(gameId));
        return { ok: true };
      }

      if (action === "plan" && method === "POST") {
        const plannedGameName = await setPlannedGame(db, uid, gameId, this.cache.games);
        this.cache.games.forEach((g) => {
          g.isPlanned = String(g.id) === String(gameId) && Boolean(plannedGameName);
        });
        return { plannedGameName };
      }

      if (action === "epic-status" && method === "POST") {
        const date = body.date ? String(body.date).trim() : analytics.todayDateStr();
        const epicStatus = await saveGameEpicStatus(db, uid, gameId, {
          status: body.status,
          date
        });
        game.epicStatus = epicStatus;
        return { epicStatus };
      }

      if (action === "steam-snapshot" && method === "POST") {
        if (!game.steamAppId) {
          throw httpError(400, "Add a Steam App ID to this game first.");
        }
        // Call Node backend proxy for Steam player count, then persist snapshot to Firestore
        let live;
        try {
          live = await fetchBackendJson(
            `/api/steam/players/${encodeURIComponent(game.steamAppId)}`,
            backendBaseUrl
          );
        } catch (err) {
          throw httpError(
            400,
            "Live Steam API requests are blocked by browser CORS on GitHub Pages. Run the local Node server (`npm start`) or connect a backend URL for live Steam polling."
          );
        }
        const res = await appendSteamDailySnapshot(db, uid, gameId, game.steamDaily, {
          date: analytics.todayDateStr(),
          players: live.players,
          fetchedAt: live.fetchedAt || new Date().toISOString()
        });
        game.steamDaily = res.steamDaily;
        return {
          snapshot: {
            gameId,
            date: res.date,
            players: res.players,
            inserted: res.inserted
          }
        };
      }

      if (action === "youtube-competition" && method === "POST") {
        const search = await fetchYouTubeJson(
          "search",
          {
            part: "snippet",
            q: `${game.name} gameplay`,
            type: "video",
            maxResults: "15",
            order: "viewCount",
            publishedAfter: new Date(Date.now() - 30 * 86400000).toISOString()
          },
          100
        );
        const ids = (search.items || []).map((i) => i.id && i.id.videoId).filter(Boolean);
        let views = [];
        if (ids.length) {
          const vids = await fetchYouTubeJson(
            "videos",
            { part: "statistics", id: ids.join(",") },
            1
          );
          views = (vids.items || []).map((v) => Number(v.statistics?.viewCount || 0));
        }
        const total = views.reduce((s, n) => s + n, 0);
        const ytComp = {
          collectedAt: new Date().toISOString(),
          videoCountSampled: views.length,
          totalViewsSampled: total,
          medianViews: Math.round(analytics.calculateMedian(views))
        };
        await saveGameYouTubeCompetition(db, uid, gameId, ytComp);
        game.ytComp = ytComp;
        return { competition: ytComp };
      }
    }

    if (cleanPath.startsWith("/api/steam/") && method === "GET") {
      // If requesting details/:appId, check shared Firestore `games/{appId}` first if backend fails or is absent
      const detailsMatch = cleanPath.match(/^\/api\/steam\/details\/(\d{1,12})$/);
      try {
        return await fetchBackendJson(path, backendBaseUrl);
      } catch (backendErr) {
        if (detailsMatch) {
          const shared = await getSharedGameMetadata(db, detailsMatch[1]);
          if (shared) return shared;
        }
        throw backendErr;
      }
    }

    if (cleanPath === "/api/videos" && method === "GET") {
      const sorted = [...this.cache.videos].sort((a, b) =>
        String(b.uploadDate).localeCompare(String(a.uploadDate))
      );
      return {
        videos: sorted.map((v) => analytics.formatVideoRow(v, store)),
        lastUpdated: new Date().toISOString()
      };
    }

    if (cleanPath === "/api/videos" && method === "POST") {
      const gameId = String(body.gameId || "");
      const game = this.cache.games.find((g) => String(g.id) === gameId);
      if (!game) throw httpError(404, "Selected game not found.");

      const urlInput = String(body.url || "").trim();
      const ytVideoId = analytics.extractYouTubeVideoId(urlInput);
      if (!ytVideoId) {
        throw httpError(400, "Please paste a valid YouTube video URL (or 11-character video ID).");
      }
      if (this.cache.videos.some((v) => v.ytVideoId === ytVideoId)) {
        throw httpError(409, `YouTube video "${ytVideoId}" is already tracked.`);
      }

      let title = String(body.title || "").trim();
      let uploadDate = String(body.uploadDate || "").trim();
      let subs =
        body.subscribersAtUpload !== "" && body.subscribersAtUpload !== undefined
          ? Number(body.subscribersAtUpload)
          : null;
      let initialStats = null;
      let warning = null;
      const canonicalUrl = /^https?:\/\//i.test(urlInput)
        ? urlInput
        : `https://www.youtube.com/watch?v=${ytVideoId}`;

      if (body.autoFetch !== false) {
        if (getYtApiKey()) {
          try {
            const vidRes = await fetchYouTubeJson(
              "videos",
              { part: "snippet,statistics", id: ytVideoId },
              1
            );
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
                const chRes = await fetchYouTubeJson(
                  "channels",
                  { part: "statistics", id: item.snippet.channelId },
                  1
                );
                const chSubs = chRes.items?.[0]?.statistics?.subscriberCount;
                if (chSubs) subs = Number(chSubs);
              }
            }
          } catch (err) {
            warning = err.message;
          }
        } else {
          try {
            const oRes = await fetch(
              `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`
            );
            if (oRes.ok) {
              const oJson = await oRes.json();
              if (!title && oJson.title) title = oJson.title;
              warning = "Fetched video title via oEmbed (add YouTube API key in Settings for views & subscribers).";
            }
          } catch {
            // Ignore oEmbed failure
          }
        }
      }

      if (!title) throw httpError(400, "Video title is required (enter manually or add YouTube API key).");
      if (!uploadDate) uploadDate = new Date().toISOString();
      if (!subs || subs <= 0) throw httpError(400, "Subscribers at upload must be a positive number.");

      const snapshots = {};
      if (initialStats) {
        const ageDays = (Date.now() - new Date(uploadDate).getTime()) / 86400000;
        const key =
          ageDays >= 14 ? "day14" : ageDays >= 7 ? "day7" : ageDays >= 3 ? "day3" : ageDays >= 1 ? "day1" : "manual";
        snapshots[key] = {
          ...initialStats,
          collectedAt: new Date().toISOString(),
          impressions: "",
          ctr: "",
          avgViewDuration: ""
        };
      }

      const created = await createUserVideo(db, uid, {
        ytVideoId,
        gameId: game.id,
        gameName: game.name,
        title: title.slice(0, 180),
        url: canonicalUrl,
        uploadDate,
        subscribersAtUpload: Math.round(subs),
        snapshots
      });
      this.cache.videos = [created, ...this.cache.videos];
      return { video: analytics.formatVideoRow(created, store), warning };
    }

    const vidMatch = cleanPath.match(/^\/api\/videos\/([^/]+)(?:\/(stats|refresh-stats))?$/);
    if (vidMatch) {
      const vidId = decodeURIComponent(vidMatch[1]);
      const action = vidMatch[2] || "";
      const video = this.cache.videos.find((v) => String(v.id) === vidId);
      if (!video) throw httpError(404, "Video not found.");

      if (!action && method === "DELETE") {
        await deleteUserVideo(db, uid, vidId);
        this.cache.videos = this.cache.videos.filter((v) => String(v.id) !== vidId);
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
        if (
          !Number.isInteger(views) || views < 0 ||
          !Number.isInteger(likes) || likes < 0 ||
          !Number.isInteger(comments) || comments < 0
        ) {
          throw httpError(400, "Views, likes, and comments must be non-negative integers.");
        }
        const ctr =
          body.ctr !== "" && body.ctr !== null && body.ctr !== undefined ? Number(body.ctr) : "";
        if (ctr !== "" && (!Number.isFinite(ctr) || ctr < 0 || ctr > 100)) {
          throw httpError(400, "CTR must be between 0 and 100.");
        }
        const key = mark === "manual" ? "manual" : `day${mark}`;
        const nextSnapshots = {
          ...(video.snapshots || {}),
          [key]: {
            views,
            likes,
            comments,
            collectedAt: new Date().toISOString(),
            impressions: body.impressions !== "" && body.impressions !== undefined ? Number(body.impressions) : "",
            ctr,
            avgViewDuration: String(body.avgViewDuration || "").trim().slice(0, 20)
          }
        };
        await updateUserVideoSnapshots(db, uid, vidId, nextSnapshots);
        video.snapshots = nextSnapshots;
        return { video: analytics.formatVideoRow(video, store) };
      }

      if (action === "refresh-stats" && method === "POST") {
        const vidRes = await fetchYouTubeJson(
          "videos",
          { part: "snippet,statistics", id: video.ytVideoId },
          1
        );
        const item = vidRes.items && vidRes.items[0];
        if (!item) throw httpError(404, "Video not found on YouTube.");
        const ageDays = (Date.now() - new Date(video.uploadDate).getTime()) / 86400000;
        const key =
          ageDays >= 14 ? "day14" : ageDays >= 7 ? "day7" : ageDays >= 3 ? "day3" : ageDays >= 1 ? "day1" : "manual";
        const prev = (video.snapshots || {})[key] || {};
        const nextSnapshots = {
          ...(video.snapshots || {}),
          [key]: {
            views: Number(item.statistics?.viewCount || 0),
            likes: Number(item.statistics?.likeCount || 0),
            comments: Number(item.statistics?.commentCount || 0),
            collectedAt: new Date().toISOString(),
            impressions: prev.impressions ?? "",
            ctr: prev.ctr ?? "",
            avgViewDuration: prev.avgViewDuration || ""
          }
        };
        await updateUserVideoSnapshots(db, uid, vidId, nextSnapshots);
        video.snapshots = nextSnapshots;
        return { video: analytics.formatVideoRow(video, store) };
      }
    }

    if (cleanPath === "/api/settings" && method === "GET") {
      const verdictData = analytics.buildVerdicts(store);
      return {
        email: store.user.email,
        displayName: store.user.displayName || "",
        channelUrl: store.user.channelUrl || "",
        baselineOverride: store.user.baselineOverride,
        calculatedBaseline: verdictData.baseline.calculatedBaseline,
        effectiveBaseline: verdictData.baseline.effectiveBaseline,
        quota: getQuotaStatus(),
        jobs: [
          {
            job_name: "cloud_firestore_sync",
            last_run_at: new Date().toISOString(),
            status: "ok",
            details: `Authenticated as ${store.user.email} (Firestore project: ${this.services.app?.options?.projectId || "configured"}).`
          }
        ],
        epicAutoEnabled: false,
        lastUpdated: new Date().toISOString()
      };
    }

    if (cleanPath === "/api/settings" && method === "PUT") {
      const channelUrl = String(body.channelUrl ?? "").trim();
      const rawOverride = body.baselineOverride;
      let baselineOverride = null;
      if (rawOverride !== "" && rawOverride !== null && rawOverride !== undefined) {
        const n = Number(rawOverride);
        if (!Number.isInteger(n) || n <= 0) {
          throw httpError(400, "Baseline override must be a positive number or left blank.");
        }
        baselineOverride = n;
      }

      const updates = { channelUrl, baselineOverride };
      if (typeof body.displayName === "string" && body.displayName.trim()) {
        updates.displayName = body.displayName.trim();
        await updateAuthDisplayName(this.services.auth, updates.displayName);
      }

      await updateUserProfileDoc(db, uid, updates);
      if (this.cache.profile) {
        this.cache.profile.channelUrl = channelUrl;
        this.cache.profile.baselineOverride = baselineOverride;
        if (updates.displayName) this.cache.profile.displayName = updates.displayName;
      }

      if (body.clearYoutubeApiKey === true) setYtApiKey("");
      else if (typeof body.youtubeApiKey === "string" && body.youtubeApiKey.trim()) {
        setYtApiKey(body.youtubeApiKey.trim());
      }

      const verdictData = analytics.buildVerdicts(this.getStoreShape());
      return {
        channelUrl,
        baselineOverride,
        effectiveBaseline: verdictData.baseline.effectiveBaseline,
        calculatedBaseline: verdictData.baseline.calculatedBaseline,
        quota: getQuotaStatus()
      };
    }

    if (cleanPath === "/api/settings/run-steam-job" && method === "POST") {
      // If Node backend is available, poll each saved game that has a steamAppId and save to Firestore
      const steamGames = this.cache.games.filter((g) => g.steamAppId && /^\d+$/.test(g.steamAppId));
      if (!steamGames.length) {
        return { job: { result: { steam: { inserted: 0, skipped: 0 } } } };
      }
      let inserted = 0;
      let skipped = 0;
      for (const g of steamGames) {
        try {
          const live = await fetchBackendJson(
            `/api/steam/players/${encodeURIComponent(g.steamAppId)}`,
            backendBaseUrl
          );
          const snapRes = await appendSteamDailySnapshot(db, uid, g.id, g.steamDaily, {
            date: analytics.todayDateStr(),
            players: live.players,
            fetchedAt: live.fetchedAt || new Date().toISOString()
          });
          g.steamDaily = snapRes.steamDaily;
          if (snapRes.inserted) inserted++;
          else skipped++;
        } catch (err) {
          throw httpError(
            400,
            "Live Steam snapshot job requires the local Node server (`npm start`) or a configured backend URL due to Steam browser CORS restrictions."
          );
        }
      }
      return { job: { result: { steam: { inserted, skipped } } } };
    }

    if (cleanPath === "/api/import/localstorage" && method === "POST") {
      const games = Array.isArray(body.games) ? body.games : [];
      const videos = Array.isArray(body.videos) ? body.videos : [];
      const baseline = Number(body.baselineViewsPerDay) || 0;
      const plannedName = String(body.plannedGameName || "").trim();

      if (baseline > 0) {
        await updateUserProfileDoc(db, uid, { baselineOverride: Math.round(baseline) });
        if (this.cache.profile) this.cache.profile.baselineOverride = Math.round(baseline);
      }

      let gamesImported = 0;
      let videosImported = 0;
      for (const g of games) {
        const name = String(g?.name || "").trim();
        if (!name || this.cache.games.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue;
        const created = await createSavedGame(db, uid, {
          name,
          platform: analytics.validatePlatform(g?.platform) || "PC",
          genre: String(g?.genre || "Other").trim().slice(0, 60) || "Other",
          steamAppId: analytics.normalizeSteamAppId(g?.steamAppId || ""),
          epicName: String(g?.epicName || "").trim().slice(0, 80),
          canPlayNow: g?.canPlayNow === "No" ? "No" : "Yes",
          notes: String(g?.notes || "").trim().slice(0, 1000),
          isPlanned: Boolean(plannedName && name.toLowerCase() === plannedName.toLowerCase()),
          epicStatus: g?.epicStatus || { status: "none", source: "manual", date: null },
          ytComp: g?.ytComp || null,
          steamDaily: Array.isArray(g?.steamDaily) ? g.steamDaily : []
        });
        this.cache.games.unshift(created);
        gamesImported++;
      }

      for (const v of videos) {
        const gameName = String(v?.gameName || "").trim();
        const title = String(v?.title || "").trim();
        if (!gameName || !title) continue;
        let game = this.cache.games.find((g) => g.name.toLowerCase() === gameName.toLowerCase());
        if (!game) {
          game = await createSavedGame(db, uid, { name: gameName, platform: "PC", genre: "Other" });
          this.cache.games.unshift(game);
        }
        const ytId =
          analytics.extractYouTubeVideoId(v?.url || "") ||
          `imp_${String(v?.id || Date.now()).replace(/[^A-Za-z0-9_-]/g, "").slice(-7)}`.padEnd(11, "0").slice(0, 11);
        if (this.cache.videos.some((x) => x.ytVideoId === ytId)) continue;

        const createdVid = await createUserVideo(db, uid, {
          ytVideoId: ytId,
          gameId: game.id,
          gameName: game.name,
          title: title.slice(0, 180),
          url: v?.url || `https://www.youtube.com/watch?v=${ytId}`,
          uploadDate: v?.uploadDate || new Date().toISOString(),
          subscribersAtUpload: Number(v?.subscribersAtUpload) || 1,
          snapshots: v?.snapshots || {}
        });
        this.cache.videos.unshift(createdVid);
        videosImported++;
      }

      return { ok: true, gamesImported, videosImported };
    }

    if (cleanPath === "/api/import/csv" && method === "POST") {
      const parsed = analytics.parseCsvText(String(body.csvText || ""));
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
          const video = this.cache.videos.find(
            (v) => (ytId && v.ytVideoId === ytId) || (title && v.title.toLowerCase() === title.toLowerCase())
          );
          if (!video) continue;
          const prev = (video.snapshots || {}).manual || {
            views: "",
            likes: "",
            comments: "",
            collectedAt: new Date().toISOString()
          };
          const ctrVal =
            ctrIdx !== -1 && row[ctrIdx] !== "" ? Number(String(row[ctrIdx]).replace("%", "")) : "";
          const nextSnapshots = {
            ...(video.snapshots || {}),
            manual: {
              ...prev,
              impressions: row[impIdx] !== "" ? Number(row[impIdx]) : "",
              ctr: Number.isFinite(ctrVal) ? ctrVal : "",
              avgViewDuration: avdIdx !== -1 ? String(row[avdIdx] || "").trim().slice(0, 20) : ""
            }
          };
          await updateUserVideoSnapshots(db, uid, video.id, nextSnapshots);
          video.snapshots = nextSnapshots;
          studioUpdated++;
        }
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
          if (Number.isInteger(base) && base > 0) {
            await updateUserProfileDoc(db, uid, { baselineOverride: base });
            if (this.cache.profile) this.cache.profile.baselineOverride = base;
          }
          plannedName = get("meta_plannedGame");
        } else if (type === "game") {
          const name = get("name");
          if (!name || this.cache.games.some((g) => g.name.toLowerCase() === name.toLowerCase())) continue;
          const created = await createSavedGame(db, uid, {
            name,
            platform: analytics.validatePlatform(get("platform")) || "PC",
            genre: get("genre") || "Other",
            steamAppId: analytics.normalizeSteamAppId(get("steamAppId")),
            epicName: get("epicName"),
            canPlayNow: get("canPlayNow") === "No" ? "No" : "Yes",
            notes: get("notes"),
            isPlanned: Boolean(plannedName && name.toLowerCase() === plannedName.toLowerCase())
          });
          this.cache.games.unshift(created);
          gamesImported++;
        } else if (type === "video") {
          const title = get("title");
          const gameName = get("name");
          if (!title || !gameName) continue;
          let game = this.cache.games.find((g) => g.name.toLowerCase() === gameName.toLowerCase());
          if (!game) {
            game = await createSavedGame(db, uid, { name: gameName, platform: "PC", genre: "Other" });
            this.cache.games.unshift(game);
          }
          const ytId =
            analytics.extractYouTubeVideoId(get("url")) ||
            analytics.extractYouTubeVideoId(get("id")) ||
            `csv_${i}_${Date.now()}`.slice(0, 11);
          if (this.cache.videos.some((v) => v.ytVideoId === ytId)) continue;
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
          const createdVid = await createUserVideo(db, uid, {
            ytVideoId: ytId,
            gameId: game.id,
            gameName: game.name,
            title: title.slice(0, 180),
            url: get("url") || `https://www.youtube.com/watch?v=${ytId}`,
            uploadDate: get("uploadDate") || new Date().toISOString(),
            subscribersAtUpload: Number(get("subscribersAtUpload")) || 1,
            snapshots
          });
          this.cache.videos.unshift(createdVid);
          videosImported++;
        }
      }
      return { mode: "game_radar", gamesImported, videosImported };
    }

    if (cleanPath === "/api/reset" && method === "POST") {
      await resetUserWorkspaceData(db, uid);
      this.cache.games = [];
      this.cache.videos = [];
      this.cache.snapshots = [];
      if (this.cache.profile) this.cache.profile.baselineOverride = null;
      return { ok: true };
    }

    throw httpError(404, `Endpoint not supported in Firebase mode: ${method} ${cleanPath}`);
  }
}

const bridge = new FirebaseWorkspaceBridge();
if (typeof window !== "undefined") {
  window.GameRadarFirebase = bridge;
}

export default bridge;
