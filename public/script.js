/* ==========================================================================
   Game Radar v2 - Front-End Application (public/script.js)
   Plain vanilla JS talking to the Express + SQLite backend via fetch().
   ========================================================================== */

(function () {
  "use strict";

  /* ------------------------------------------------------------------------
     1. API Client & Local UI Preferences
     ------------------------------------------------------------------------ */
  const THEME_STORAGE_KEY = "gameRadar_theme";
  const MIGRATED_FLAG_KEY = "gameRadar_migrated_v2";
  const IS_GITHUB_PAGES = window.location.hostname.endsWith(".github.io");
  const CONFIGURED_BACKEND_URL =
    typeof window.__GAME_RADAR_ENV__?.backendApiUrl === "string"
      ? window.__GAME_RADAR_ENV__.backendApiUrl.trim().replace(/\/+$/, "")
      : "";
  const API_BASE =
    CONFIGURED_BACKEND_URL ||
    (window.location.protocol === "file:" ||
    ((window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
      window.location.port &&
      window.location.port !== "3000")
      ? "http://localhost:3000"
      : "");
  let useStaticMode = IS_GITHUB_PAGES && Boolean(window.GameRadarStaticApi);
  let useFirebaseMode = false;

  const state = {
    user: null,
    firebaseUser: null,
    activeSection: "dashboard",
    theme: "light",
    dashboard: null,
    games: [],
    trending: [],
    videos: [],
    snapshots: [],
    preferences: null,
    verdictsData: null,
    settingsData: null,
    activeFetches: 0
  };

  function safeReadLocal(key, fallback = null) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function safeWriteLocal(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage failures
    }
  }

  function setLoading(isAdding) {
    state.activeFetches = Math.max(0, state.activeFetches + (isAdding ? 1 : -1));
    const el = document.getElementById("loadingIndicator");
    if (el) el.classList.toggle("hidden", state.activeFetches === 0);
  }

  async function apiFetch(path, options = {}) {
    setLoading(true);
    try {
      if (useFirebaseMode && window.GameRadarFirebase) {
        return await window.GameRadarFirebase.handleRequest(path, options, {
          backendBaseUrl: API_BASE
        });
      }

      if (useStaticMode && window.GameRadarStaticApi) {
        return await window.GameRadarStaticApi.handleRequest(path, options);
      }

      const headers = { ...(options.headers || {}) };
      if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
        headers["Content-Type"] = "application/json";
      }

      const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
      let response;
      try {
        response = await fetch(url, {
          credentials: API_BASE ? "include" : "same-origin",
          ...options,
          headers
        });
      } catch (networkErr) {
        const target = API_BASE || window.location.origin;
        throw new Error(`Cannot reach Game Radar server (${target}). Make sure the server is running.`);
      }

      const contentType = response.headers.get("content-type") || "";
      const data = contentType.includes("application/json")
        ? await response.json()
        : await response.text();

      if (!response.ok) {
        const message = (data && data.error) || `Request failed (${response.status})`;
        const err = new Error(message);
        err.status = response.status;
        throw err;
      }

      return data;
    } finally {
      setLoading(false);
    }
  }

  /* ------------------------------------------------------------------------
     2. Backend API Functions (Replaced Phase 1 Mock Functions)
     ------------------------------------------------------------------------ */
  async function fetchTrendingAnalysis() {
    return apiFetch("/api/analysis/trending");
  }

  async function fetchSteamPlayerSnapshot(gameId) {
    return apiFetch(`/api/games/${encodeURIComponent(gameId)}/steam-snapshot`, {
      method: "POST"
    });
  }

  async function fetchSteamDetailsByAppId(appId) {
    return apiFetch(`/api/steam/details/${encodeURIComponent(appId)}`);
  }

  async function searchSteamByName(query) {
    return apiFetch(`/api/steam/search?q=${encodeURIComponent(query)}`);
  }

  async function saveManualEpicStatus(gameId, status, date) {
    return apiFetch(`/api/games/${encodeURIComponent(gameId)}/epic-status`, {
      method: "POST",
      body: JSON.stringify({ status, date })
    });
  }

  async function fetchYouTubeCompetitionForGame(gameId) {
    return apiFetch(`/api/games/${encodeURIComponent(gameId)}/youtube-competition`, {
      method: "POST",
      body: JSON.stringify({ forceRefresh: true })
    });
  }

  async function refreshYouTubeVideoStats(videoDbId) {
    return apiFetch(`/api/videos/${encodeURIComponent(videoDbId)}/refresh-stats`, {
      method: "POST"
    });
  }

  /* ------------------------------------------------------------------------
     3. Formatting & UI Helpers
     ------------------------------------------------------------------------ */
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeHttpUrl(url) {
    if (!url) return "";
    try {
      const parsed = new URL(url);
      return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : "";
    } catch {
      return "";
    }
  }

  function formatNumber(num) {
    const n = Number(num);
    return Number.isFinite(n) ? n.toLocaleString() : "0";
  }

  function formatCompact(num) {
    const n = Number(num);
    if (!Number.isFinite(n)) return "0";
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(Math.round(n));
  }

  function formatTimestamp(isoOrSql) {
    if (!isoOrSql) return "Never";
    const normalized = isoOrSql.includes("T") ? isoOrSql : isoOrSql.replace(" ", "T") + "Z";
    const d = new Date(normalized);
    if (Number.isNaN(d.getTime())) return isoOrSql;
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function showStatus(message, isError = false) {
    const banner = document.getElementById("statusBanner");
    const textEl = document.getElementById("statusBannerText");
    textEl.textContent = message;
    banner.classList.toggle("is-error", isError);
    banner.classList.remove("hidden");
  }

  function hideStatus() {
    document.getElementById("statusBanner").classList.add("hidden");
  }

  /* ------------------------------------------------------------------------
     4. Theme
     ------------------------------------------------------------------------ */
  function initTheme() {
    const saved = safeReadLocal(THEME_STORAGE_KEY, "");
    const prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(saved || (prefersDark ? "dark" : "light"), false);
  }

  function applyTheme(theme, save = true) {
    const safeTheme = theme === "dark" ? "dark" : "light";
    state.theme = safeTheme;
    document.documentElement.setAttribute("data-theme", safeTheme);

    const toggleBtn = document.getElementById("themeToggle");
    const isDark = safeTheme === "dark";
    toggleBtn.setAttribute("aria-pressed", String(isDark));
    toggleBtn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
    document.getElementById("themeIcon").textContent = isDark ? "☀️" : "🌙";
    document.getElementById("themeLabel").textContent = isDark ? "Light" : "Dark";

    if (save) safeWriteLocal(THEME_STORAGE_KEY, safeTheme);
  }

  function hasPhase1LocalData() {
    const games = safeReadLocal("gameRadar_games", []);
    const videos = safeReadLocal("gameRadar_videos", []);
    const baseline = safeReadLocal("gameRadar_baseline", 0);
    const v2Store = safeReadLocal("gameRadar_static_v2_store", null);
    const hasV2 =
      v2Store &&
      ((Array.isArray(v2Store.games) && v2Store.games.length > 0) ||
        (Array.isArray(v2Store.videos) && v2Store.videos.length > 0));
    return (
      (Array.isArray(games) && games.length > 0) ||
      (Array.isArray(videos) && videos.length > 0) ||
      Number(baseline) > 0 ||
      Boolean(hasV2)
    );
  }

  function checkPhase1LocalStoragePrompt() {
    const alreadyMigrated = safeReadLocal(MIGRATED_FLAG_KEY, false);
    const btn = document.getElementById("importLocalStorageBtn");
    btn.classList.toggle("hidden", Boolean(alreadyMigrated) || !hasPhase1LocalData());
  }

  function switchSection(sectionId) {
    const valid = [
      "dashboard",
      "my-games",
      "trending",
      "uploads",
      "verdict",
      "settings",
      "profile",
      "how-it-works"
    ];
    const target = valid.includes(sectionId) ? sectionId : "dashboard";
    state.activeSection = target;

    document.querySelectorAll(".nav-tab").forEach((tab) => {
      const active = tab.dataset.section === target;
      tab.classList.toggle("is-active", active);
      if (active) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    });

    document.querySelectorAll(".page-section").forEach((sec) => {
      sec.classList.toggle("is-active", sec.id === `section-${target}`);
    });
  }

  function switchAuthTab(mode) {
    const validModes = ["login", "register", "reset"];
    const target = validModes.includes(mode) ? mode : "login";

    document.querySelectorAll(".auth-tab").forEach((tab) => {
      const active = tab.dataset.authMode === target;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });

    document.getElementById("loginForm").classList.toggle("hidden", target !== "login");
    document.getElementById("registerForm").classList.toggle("hidden", target !== "register");
    document.getElementById("resetPasswordForm").classList.toggle("hidden", target !== "reset");

    ["loginError", "registerError", "resetError", "resetSuccess"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.add("hidden");
    });
  }

  function updateAuthShellVisibility(isAuthenticated) {
    const authGate = document.getElementById("authGate");
    const appShell = document.getElementById("appShell");
    const mainNav = document.getElementById("mainNav");
    const headerControls = document.getElementById("authHeaderControls");
    const plannedPill = document.getElementById("plannedUploadPill");

    if (useFirebaseMode && !isAuthenticated) {
      authGate.classList.remove("hidden");
      appShell.classList.add("hidden");
      mainNav.classList.add("hidden");
      headerControls.classList.add("hidden");
      plannedPill.classList.add("hidden");
    } else {
      authGate.classList.add("hidden");
      appShell.classList.remove("hidden");
      mainNav.classList.remove("hidden");
      plannedPill.classList.toggle("hidden", false);
      headerControls.classList.toggle("hidden", !useFirebaseMode);
    }
  }

  function renderProfileAndAuthHeader() {
    const fbUser = state.firebaseUser;
    const profile = state.user;
    if (!useFirebaseMode || !fbUser) return;

    const displayName = fbUser.displayName || profile?.displayName || fbUser.email?.split("@")[0] || "Creator";
    document.getElementById("headerUserLabel").textContent = displayName;
    document.getElementById("headerUserBadge").textContent = displayName.charAt(0).toUpperCase();

    const verifyBanner = document.getElementById("verifyEmailBanner");
    verifyBanner.classList.toggle("hidden", Boolean(fbUser.emailVerified));

    document.getElementById("profileEmailValue").textContent = fbUser.email || "—";
    document.getElementById("profileUidValue").textContent = fbUser.uid || "—";
    document.getElementById("profileDisplayNameInput").value = fbUser.displayName || profile?.displayName || "";
    document.getElementById("profileVerifyBadgeWrap").innerHTML = fbUser.emailVerified
      ? `<span class="badge badge-rising">✓ Verified</span>`
      : `<span class="badge badge-peaking">⏳ Unverified</span>`;

    const prefs = state.preferences || {};
    document.getElementById("prefDefaultSection").value =
      prefs.dashboardPreferences?.defaultSection || "dashboard";
    document.getElementById("prefPlatformFilter").value =
      prefs.dashboardPreferences?.defaultPlatformFilter || "All";
    document.getElementById("prefDefaultSort").value =
      prefs.dashboardPreferences?.defaultSort || "score-desc";
  }

  function renderSnapshotsSection() {
    const card = document.getElementById("snapshotsCard");
    if (!card) return;
    card.classList.toggle("hidden", !useFirebaseMode);
    if (!useFirebaseMode) return;

    const listEl = document.getElementById("snapshotsList");
    const emptyEl = document.getElementById("snapshotsEmptyState");
    const items = state.snapshots || [];

    if (!items.length) {
      emptyEl.classList.remove("hidden");
      listEl.innerHTML = "";
      return;
    }

    emptyEl.classList.add("hidden");
    listEl.innerHTML = items
      .map((snap) => {
        const a = snap.analysisData || {};
        const gamesPreview = (snap.gameData || [])
          .slice(0, 5)
          .map(
            (g, i) =>
              `<li>#${i + 1} <strong>${escapeHtml(g.name)}</strong> — Score ${Number(g.opportunityScore || 0).toFixed(1)} (${escapeHtml(g.momentum || "—")})</li>`
          )
          .join("");

        return `
          <article class="snapshot-card">
            <div class="snapshot-card-head">
              <div>
                <strong>${escapeHtml(snap.title)}</strong>
                <div class="field-hint">${escapeHtml(formatTimestamp(snap.createdAt))}</div>
              </div>
              <button type="button" class="btn btn-danger-outline btn-sm" data-action="delete-snapshot" data-id="${escapeHtml(snap.id)}">Delete</button>
            </div>
            <div class="snapshot-metrics">
              <span>Games: <strong>${formatNumber(a.gamesCount || (snap.gameData || []).length)}</strong></span>
              <span>Top Game: <strong>${escapeHtml(a.bestGameName || "—")}</strong></span>
              <span>Top Score: <strong>${Number(a.topOpportunityScore || 0).toFixed(1)}</strong></span>
              <span>Baseline: <strong>${formatNumber(a.effectiveBaseline || 0)}/day</strong></span>
            </div>
            ${gamesPreview ? `<ul class="clean-list" style="font-size:0.84rem; margin-top:0.25rem;">${gamesPreview}</ul>` : ""}
          </article>
        `;
      })
      .join("");
  }

  /* ------------------------------------------------------------------------
     5. Load Data from Server
     ------------------------------------------------------------------------ */
  async function loadAllWorkspaceData() {
    if (!state.user) return;
    try {
      const [dashRes, gamesRes, trendingRes, videosRes, verdictRes, settingsRes] = await Promise.all([
        apiFetch("/api/analysis/dashboard"),
        apiFetch("/api/games"),
        fetchTrendingAnalysis(),
        apiFetch("/api/videos"),
        apiFetch("/api/analysis/verdicts"),
        apiFetch("/api/settings")
      ]);

      state.dashboard = dashRes;
      state.games = gamesRes.games || [];
      state.trending = trendingRes.games || [];
      state.videos = videosRes.videos || [];
      state.verdictsData = verdictRes;
      state.settingsData = settingsRes;

      if (useFirebaseMode && window.GameRadarFirebase && state.firebaseUser) {
        const [prefs, snapsPage] = await Promise.all([
          window.GameRadarFirebase.getPreferences(),
          window.GameRadarFirebase.listSnapshots({ pageSize: 25 })
        ]);
        state.preferences = prefs;
        state.snapshots = snapsPage.items || [];
        if (prefs?.theme && prefs.theme !== state.theme) {
          applyTheme(prefs.theme, true);
        }
      }

      document.getElementById("dashLastUpdated").textContent = `Last updated: ${formatTimestamp(dashRes.lastUpdated)}`;
      document.getElementById("gamesLastUpdated").textContent = `Last updated: ${formatTimestamp(gamesRes.lastUpdated)}`;
      document.getElementById("trendingLastUpdated").textContent = `Last updated: ${formatTimestamp(trendingRes.lastUpdated)}`;
      document.getElementById("uploadsLastUpdated").textContent = `Last updated: ${formatTimestamp(videosRes.lastUpdated)}`;
      document.getElementById("verdictLastUpdated").textContent = `Last updated: ${formatTimestamp(verdictRes.lastUpdated)}`;
      document.getElementById("settingsLastUpdated").textContent = `Last updated: ${formatTimestamp(settingsRes.lastUpdated)}`;

      renderAll();
    } catch (err) {
      showStatus(err.message, true);
    }
  }

  /* ------------------------------------------------------------------------
     6. Rendering Sections
     ------------------------------------------------------------------------ */
  function renderDashboard() {
    const d = state.dashboard;
    if (!d) return;

    document.getElementById("plannedUploadName").textContent = d.plannedGameName || "None picked";
    document.getElementById("dashGamesCount").textContent = String(d.gamesCount || 0);
    document.getElementById("dashVideosCount").textContent = String(d.videosCount || 0);

    if (d.bestOpportunityGame && d.bestOpportunityGame.opportunityScore > 0) {
      const best = d.bestOpportunityGame;
      document.getElementById("dashBestGame").textContent = best.name;
      document.getElementById("dashBestGameMeta").textContent =
        `Score ${best.opportunityScore.toFixed(1)} • ${best.momentum}`;
    } else {
      document.getElementById("dashBestGame").textContent = "—";
      document.getElementById("dashBestGameMeta").textContent = "Run Steam/YT sample to score";
    }

    if (d.avgPerformanceRatio !== null && d.avgPerformanceRatio !== undefined) {
      document.getElementById("dashAvgRatio").textContent = `${Number(d.avgPerformanceRatio).toFixed(2)}x`;
      document.getElementById("dashAvgRatioMeta").textContent =
        `Across ${d.ratedGamesCount} game${d.ratedGamesCount === 1 ? "" : "s"}`;
    } else {
      document.getElementById("dashAvgRatio").textContent = "—";
      document.getElementById("dashAvgRatioMeta").textContent = "Log videos & baseline";
    }

    const plannedCard = document.getElementById("dashPlannedCard");
    if (d.plannedGameName) {
      const match = state.trending.find((g) => g.name === d.plannedGameName);
      document.getElementById("dashPlannedTitle").textContent = d.plannedGameName;
      document.getElementById("dashPlannedDetails").textContent = match
        ? `Rank #${match.rank} • Score ${match.opportunityScore.toFixed(1)} • ${match.momentum} (${formatCompact(match.steamPlayers)} players)`
        : "Picked for your upcoming video.";
      plannedCard.classList.remove("hidden");
    } else {
      plannedCard.classList.add("hidden");
    }

    renderOpportunityChart(d.topFiveChart || []);
  }

  function renderOpportunityChart(topFive) {
    const container = document.getElementById("opportunityChart");
    const withScores = topFive.filter((g) => g.opportunityScore > 0);
    if (!withScores.length) {
      container.innerHTML = `<div class="empty-state"><p>No scored games yet. Add games with Steam App IDs and sample Steam or YouTube competition.</p></div>`;
      return;
    }

    const svgWidth = 680;
    const svgHeight = 260;
    const padLeft = 175;
    const padRight = 135;
    const padTop = 18;
    const padBottom = 30;
    const plotWidth = svgWidth - padLeft - padRight;
    const rowHeight = (svgHeight - padTop - padBottom) / withScores.length;
    const maxScore = Math.max(...withScores.map((g) => g.opportunityScore), 1);

    const barsMarkup = withScores
      .map((game, i) => {
        const barH = Math.min(26, rowHeight * 0.58);
        const y = padTop + i * rowHeight + (rowHeight - barH) / 2;
        const barW = Math.max(8, (game.opportunityScore / maxScore) * plotWidth);
        const labelY = y + barH / 2 + 4;
        const color =
          game.momentum === "Rising"
            ? "#10b981"
            : game.momentum === "Peaking"
            ? "#f59e0b"
            : game.momentum === "Falling"
            ? "#ef4444"
            : "#64748b";

        return `
          <g>
            <text x="${padLeft - 10}" y="${labelY}" text-anchor="end" font-size="12.5" font-weight="600" fill="currentColor">
              #${game.rank} ${escapeHtml(game.name)}
            </text>
            <rect x="${padLeft}" y="${y}" width="${barW.toFixed(1)}" height="${barH}" rx="6" fill="${color}" opacity="0.9"></rect>
            <text x="${(padLeft + barW + 8).toFixed(1)}" y="${labelY}" font-size="11.5" font-weight="700" font-family="ui-monospace, monospace" fill="currentColor">
              ${game.opportunityScore.toFixed(1)}
            </text>
          </g>
        `;
      })
      .join("");

    container.innerHTML = `
      <svg class="bar-chart-svg" viewBox="0 0 ${svgWidth} ${svgHeight}" role="img" aria-label="Top 5 games by opportunity score">
        <line x1="${padLeft}" y1="${padTop}" x2="${padLeft}" y2="${svgHeight - padBottom}" stroke="currentColor" stroke-opacity="0.2"></line>
        <line x1="${padLeft}" y1="${svgHeight - padBottom}" x2="${svgWidth - padRight}" y2="${svgHeight - padBottom}" stroke="currentColor" stroke-opacity="0.2"></line>
        ${barsMarkup}
      </svg>
    `;
  }

  function renderMyGames() {
    const tbody = document.getElementById("gamesTableBody");
    const emptyEl = document.getElementById("gamesEmptyState");
    const wrapperEl = document.getElementById("gamesTableWrapper");
    const badgeEl = document.getElementById("gamesCountBadge");

    badgeEl.textContent = `${state.games.length} game${state.games.length === 1 ? "" : "s"}`;

    // Populate Epic manual form game selector & upload tracker game selector
    const epicSelect = document.getElementById("epicGameSelect");
    const prevEpic = epicSelect.value;
    epicSelect.innerHTML = state.games.length
      ? state.games.map((g) => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join("")
      : `<option value="">Add a game first</option>`;
    if (state.games.some((g) => String(g.id) === prevEpic)) epicSelect.value = prevEpic;
    if (!document.getElementById("epicDateInput").value) {
      document.getElementById("epicDateInput").value = new Date().toISOString().slice(0, 10);
    }

    if (state.games.length === 0) {
      emptyEl.classList.remove("hidden");
      wrapperEl.classList.add("hidden");
      tbody.innerHTML = "";
      return;
    }

    emptyEl.classList.add("hidden");
    wrapperEl.classList.remove("hidden");

    tbody.innerHTML = state.games
      .map((game) => {
        const storeIds = [
          game.steamAppId ? `Steam: ${escapeHtml(game.steamAppId)}` : "",
          game.epicName ? `Epic: ${escapeHtml(game.epicName)}` : "",
          game.epicStatus && game.epicStatus !== "none" ? `Status: ${escapeHtml(game.epicStatus)}` : ""
        ]
          .filter(Boolean)
          .join("<br />") || "—";

        const playBadge =
          game.canPlayNow === "Yes"
            ? `<span class="badge badge-rising">✓ Yes</span>`
            : `<span class="badge badge-neutral">✕ No</span>`;

        return `
          <tr>
            <td>
              <strong>${escapeHtml(game.name)}</strong>
              ${game.isPlanned ? `<div><span class="badge badge-info">Planned Next</span></div>` : ""}
            </td>
            <td>${escapeHtml(game.platform)}</td>
            <td>${escapeHtml(game.genre)}</td>
            <td class="mono">${storeIds}</td>
            <td>${playBadge}</td>
            <td>${escapeHtml(game.notes || "—")}</td>
            <td>
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-action="edit-game" data-id="${game.id}">Edit</button>
                <button type="button" class="btn btn-danger-outline btn-sm" data-action="delete-game" data-id="${game.id}">Delete</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function populateGenreFilter() {
    const genreSelect = document.getElementById("filterGenre");
    const current = genreSelect.value;
    const genres = Array.from(new Set(state.trending.map((g) => g.genre))).sort();
    genreSelect.innerHTML =
      `<option value="All">All Genres</option>` +
      genres.map((genre) => `<option value="${escapeHtml(genre)}">${escapeHtml(genre)}</option>`).join("");
    if (genres.includes(current)) genreSelect.value = current;
  }

  function buildSparklineSvg(values, momentum) {
    if (!Array.isArray(values) || values.length < 2) {
      return `<span class="field-hint">Need 2+ days</span>`;
    }
    const w = 84;
    const h = 26;
    const pad = 3;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const points = values
      .map((val, i) => {
        const x = pad + (i / (values.length - 1)) * (w - pad * 2);
        const y = h - pad - ((val - min) / span) * (h - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

    const stroke =
      momentum === "Rising" ? "#10b981" : momentum === "Peaking" ? "#f59e0b" : momentum === "Falling" ? "#ef4444" : "#64748b";

    return `
      <svg class="sparkline-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Steam daily player history">
        <polyline fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${points}"></polyline>
      </svg>
    `;
  }

  function renderMomentumBadge(momentum) {
    if (momentum === "Rising") return `<span class="badge badge-rising">▲ Rising</span>`;
    if (momentum === "Peaking") return `<span class="badge badge-peaking">◆ Peaking</span>`;
    if (momentum === "Falling") return `<span class="badge badge-falling">▼ Falling</span>`;
    return `<span class="badge badge-neutral">⏳ ${escapeHtml(momentum)}</span>`;
  }

  function renderEpicBadge(status, source) {
    const srcLabel = source === "auto" ? " (auto)" : "";
    if (status === "featured") return `<span class="badge badge-info">★ Featured${srcLabel}</span>`;
    if (status === "free") return `<span class="badge badge-rising">🎁 Free${srcLabel}</span>`;
    return `<span class="badge badge-neutral">— None</span>`;
  }

  function renderTrendingAnalysis() {
    populateGenreFilter();
    const platformFilter = document.getElementById("filterPlatform").value;
    const genreFilter = document.getElementById("filterGenre").value;
    const sortBy = document.getElementById("sortTrending").value;

    let items = state.trending.filter((g) => {
      const mp = platformFilter === "All" || g.platform === platformFilter;
      const mg = genreFilter === "All" || g.genre === genreFilter;
      return mp && mg;
    });

    if (sortBy === "score-asc") items.sort((a, b) => a.opportunityScore - b.opportunityScore);
    else if (sortBy === "players-desc") items.sort((a, b) => b.steamPlayers - a.steamPlayers);
    else if (sortBy === "competition-asc") items.sort((a, b) => a.competingVideos - b.competingVideos);
    else items.sort((a, b) => b.opportunityScore - a.opportunityScore);

    const listEl = document.getElementById("trendingList");
    const emptyEl = document.getElementById("trendingEmptyState");

    if (!items.length) {
      listEl.innerHTML = "";
      emptyEl.classList.remove("hidden");
      return;
    }

    emptyEl.classList.add("hidden");
    listEl.innerHTML = items
      .map((game) => `
        <article class="trend-card ${game.isPlanned ? "is-planned" : ""}">
          <div class="trend-top">
            <div>
              <span class="trend-rank">#${game.rank}</span>
              ${renderMomentumBadge(game.momentum)}
              <h3 class="trend-title">${escapeHtml(game.name)}</h3>
              <p class="muted">${escapeHtml(game.platform)} &bull; ${escapeHtml(game.genre)} (${game.steamHistoryDays}d Steam history)</p>
            </div>
            <div class="trend-score-box">
              <span class="trend-score-label">Opportunity</span>
              <span class="trend-score-value">${game.opportunityScore.toFixed(1)}</span>
            </div>
          </div>

          <div class="trend-metrics">
            <div class="metric-item">
              <span class="metric-label">Steam Players</span>
              <div class="sparkline-wrap">
                <span class="metric-value mono">${game.steamPlayers > 0 ? formatCompact(game.steamPlayers) : "—"}</span>
                ${buildSparklineSvg(game.steamTrend, game.momentum)}
              </div>
            </div>

            <div class="metric-item">
              <span class="metric-label">Epic Status</span>
              <div>${renderEpicBadge(game.epicStatus, game.epicSource)}</div>
            </div>

            <div class="metric-item">
              <span class="metric-label">Sampled YT Videos</span>
              <span class="metric-value mono">${formatNumber(game.competingVideos)}</span>
            </div>

            <div class="metric-item">
              <span class="metric-label">Sampled YT Views (Data from YouTube)</span>
              <span class="metric-value mono">${game.totalVideoViews > 0 ? formatCompact(game.totalVideoViews) : "—"}</span>
            </div>
          </div>

          <div class="trend-timestamps">
            <span>Steam updated: ${escapeHtml(formatTimestamp(game.steamLastUpdated))}</span>
            <span>YT updated: ${escapeHtml(formatTimestamp(game.ytLastUpdated))}</span>
          </div>

          <div class="trend-actions">
            <button type="button" class="btn btn-sm ${game.isPlanned ? "btn-primary" : "btn-secondary"}" data-action="pick-next" data-id="${game.id}">
              ${game.isPlanned ? "✓ Planned Next" : "Pick for next upload"}
            </button>
            ${
              game.steamAppId
                ? `<button type="button" class="btn btn-ghost btn-sm" data-action="snap-steam" data-id="${game.id}">Snapshot Steam</button>`
                : ""
            }
            <button type="button" class="btn btn-ghost btn-sm" data-action="refresh-yt-comp" data-id="${game.id}">Refresh YT Competition</button>
          </div>
        </article>
      `)
      .join("");
  }

  function populateUploadSelectors() {
    const gameSelect = document.getElementById("videoGameSelect");
    const prevGame = gameSelect.value;
    gameSelect.innerHTML = state.games.length
      ? `<option value="">-- Choose a game --</option>` +
        state.games.map((g) => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join("")
      : `<option value="">Add a game in My Games first</option>`;
    if (state.games.some((g) => String(g.id) === prevGame)) gameSelect.value = prevGame;

    const msSelect = document.getElementById("milestoneVideoSelect");
    const prevVid = msSelect.value;
    msSelect.innerHTML = state.videos.length
      ? state.videos.map((v) => `<option value="${v.id}">${escapeHtml(v.gameName)} — ${escapeHtml(v.title)}</option>`).join("")
      : `<option value="">No videos logged yet</option>`;
    if (state.videos.some((v) => String(v.id) === prevVid)) msSelect.value = prevVid;
    prefillMilestoneInputs();
  }

  function prefillMilestoneInputs() {
    const videoId = document.getElementById("milestoneVideoSelect").value;
    const mark = document.getElementById("milestoneDay").value;
    const key = mark === "manual" ? "manual" : `day${mark}`;
    const video = state.videos.find((v) => String(v.id) === String(videoId));
    const snap = video && video.snapshots ? video.snapshots[key] : null;

    document.getElementById("msViews").value = snap && snap.views !== undefined ? snap.views : "";
    document.getElementById("msLikes").value = snap && snap.likes !== undefined ? snap.likes : "";
    document.getElementById("msComments").value = snap && snap.comments !== undefined ? snap.comments : "";
    document.getElementById("msImpressions").value = snap && snap.impressions !== undefined && snap.impressions !== "" ? snap.impressions : "";
    document.getElementById("msCtr").value = snap && snap.ctr !== undefined && snap.ctr !== "" ? snap.ctr : "";
    document.getElementById("msAvd").value = snap && snap.avgViewDuration ? snap.avgViewDuration : "";
  }

  function renderVideosTable() {
    populateUploadSelectors();
    const tbody = document.getElementById("videosTableBody");
    const emptyEl = document.getElementById("videosEmptyState");
    const wrapperEl = document.getElementById("videosTableWrapper");
    document.getElementById("videosCountBadge").textContent = `${state.videos.length} video${state.videos.length === 1 ? "" : "s"}`;

    if (!state.videos.length) {
      emptyEl.classList.remove("hidden");
      wrapperEl.classList.add("hidden");
      tbody.innerHTML = "";
      return;
    }

    emptyEl.classList.add("hidden");
    wrapperEl.classList.remove("hidden");

    const markOrder = [
      { key: "day14", label: "Day 14" },
      { key: "day7", label: "Day 7" },
      { key: "day3", label: "Day 3" },
      { key: "day1", label: "Day 1" },
      { key: "manual", label: "Manual" }
    ];

    tbody.innerHTML = state.videos
      .map((v) => {
        const snaps = v.snapshots || {};
        let latest = null;
        for (const m of markOrder) {
          if (snaps[m.key] && snaps[m.key].views !== "" && snaps[m.key].views !== undefined) {
            latest = { label: m.label, data: snaps[m.key] };
            break;
          }
        }
        const safeLink = safeHttpUrl(v.url);
        const titleHtml = safeLink
          ? `<a href="${escapeHtml(safeLink)}" target="_blank" rel="noopener noreferrer">${escapeHtml(v.title)}</a>`
          : escapeHtml(v.title);

        const studioStr = latest
          ? [
              latest.data.impressions !== "" && latest.data.impressions !== undefined ? `Imp: ${formatCompact(latest.data.impressions)}` : "",
              latest.data.ctr !== "" && latest.data.ctr !== undefined ? `CTR: ${latest.data.ctr}%` : "",
              latest.data.avgViewDuration ? `AVD: ${escapeHtml(latest.data.avgViewDuration)}` : ""
            ].filter(Boolean).join(" • ") || "—"
          : "—";

        return `
          <tr>
            <td>
              <span class="badge badge-neutral">${escapeHtml(v.gameName)}</span>
              <div><strong>${titleHtml}</strong></div>
            </td>
            <td>${escapeHtml(formatTimestamp(v.uploadDate))}</td>
            <td class="mono">${formatNumber(v.subscribersAtUpload)}</td>
            <td>${latest ? `<span class="badge badge-info">${escapeHtml(latest.label)}</span>` : `<span class="badge badge-neutral">Pending</span>`}</td>
            <td class="mono">${latest ? formatNumber(latest.data.views) : "—"}</td>
            <td class="mono">${latest ? formatNumber(latest.data.likes) : "—"}</td>
            <td class="mono">${latest ? formatNumber(latest.data.comments) : "—"}</td>
            <td>${studioStr}</td>
            <td>
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-action="refresh-vid" data-id="${v.id}">Refresh YT</button>
                <button type="button" class="btn btn-ghost btn-sm" data-action="log-stats" data-id="${v.id}">Log Stats</button>
                <button type="button" class="btn btn-danger-outline btn-sm" data-action="delete-video" data-id="${v.id}">Delete</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderVerdictSection() {
    const vd = state.verdictsData;
    if (!vd) return;

    const { baseline, verdicts } = vd;
    document.getElementById("verdictBaselineInput").value = baseline.baselineOverride || "";
    document.getElementById("baselineSummaryText").textContent =
      `Effective baseline: ${formatNumber(baseline.effectiveBaseline)} views/day • Auto median from past videos: ${formatNumber(baseline.calculatedBaseline)} views/day${baseline.baselineOverride ? ` (Manual override active)` : ""}`;

    const gridEl = document.getElementById("verdictGrid");
    const emptyEl = document.getElementById("verdictEmptyState");

    if (!verdicts.length) {
      gridEl.innerHTML = "";
      emptyEl.classList.remove("hidden");
      return;
    }

    emptyEl.classList.add("hidden");
    gridEl.innerHTML = verdicts
      .map((item) => `
        <article class="verdict-card ${item.verdictClass}">
          <div class="verdict-header">
            <div>
              <h3 class="verdict-title">${escapeHtml(item.gameName)}</h3>
              <span class="muted">
                ${item.videoCount} video${item.videoCount === 1 ? "" : "s"} tracked
                ${item.avgViewsPerDayFirst7 !== null ? `• ${formatNumber(item.avgViewsPerDayFirst7)} views/day (${escapeHtml(item.sourceNote)})` : ""}
              </span>
            </div>
            <span class="badge badge-neutral">${escapeHtml(item.verdictIcon)} ${escapeHtml(item.verdictBadge)}</span>
          </div>

          <div class="verdict-rule-banner">
            <span aria-hidden="true">${escapeHtml(item.verdictIcon)}</span>
            <span>${escapeHtml(item.verdictText)}</span>
          </div>

          <div class="verdict-stats">
            <div>
              <span class="metric-label">Performance Ratio</span>
              <div class="metric-value mono">${item.performanceRatio !== null ? `${item.performanceRatio.toFixed(2)}x` : "—"}</div>
            </div>
            <div>
              <span class="metric-label">Engagement Rate</span>
              <div class="metric-value mono">${item.engagementRate !== null ? `${(item.engagementRate * 100).toFixed(1)}%` : "—"}</div>
            </div>
            <div>
              <span class="metric-label">Views / Subscriber</span>
              <div class="metric-value mono">${item.viewsPerSubscriber !== null ? item.viewsPerSubscriber.toFixed(2) : "—"}</div>
            </div>
          </div>

          ${
            item.smallSample
              ? `<div class="verdict-sample-warning" role="note">⚠ Small sample, judge after 2 to 3 videos.</div>`
              : ""
          }
        </article>
      `)
      .join("");
  }

  function renderSettingsSection() {
    const s = state.settingsData;
    if (!s) return;

    document.getElementById("settingsChannelUrl").value = s.channelUrl || "";
    document.getElementById("settingsBaselineInput").value = s.baselineOverride || "";
    document.getElementById("settingsBaselineMeta").textContent =
      `Auto-calculated median: ${formatNumber(s.calculatedBaseline)} views/day • Active baseline: ${formatNumber(s.effectiveBaseline)} views/day`;

    const q = s.quota;
    document.getElementById("quotaText").textContent =
      `${formatNumber(q.unitsUsed)} / ${formatNumber(q.dailyLimit)} units (${q.percentUsed}%)`;

    const bar = document.getElementById("quotaBarFill");
    bar.style.width = `${q.percentUsed}%`;
    bar.classList.toggle("is-warning", q.blocked);
    document.getElementById("quotaProgressBar").setAttribute("aria-valuenow", String(q.percentUsed));

    const badge = document.getElementById("quotaStatusBadge");
    const keyMeta = document.getElementById("settingsYoutubeKeyMeta");
    if (!q.apiKeyConfigured) {
      badge.className = "badge badge-peaking";
      badge.textContent = "API Key Not Set";
      keyMeta.textContent = "Status: Not configured. Paste your YouTube Data API v3 key above to enable live competition sampling & milestone sync.";
    } else if (q.blocked) {
      badge.className = "badge badge-falling";
      badge.textContent = "90% Cutoff Active";
      keyMeta.textContent = "Status: Configured on server (daily quota safety cutoff active).";
    } else {
      badge.className = "badge badge-rising";
      badge.textContent = "Healthy";
      keyMeta.textContent = "Status: Configured on server. Leave input blank to keep your existing key.";
    }

    document.getElementById("quotaMetaText").textContent =
      `Calls today: ${q.callsCount} • Safety cutoff: ${formatNumber(q.cutoffUnits)} units • Epic auto flag: ${s.epicAutoEnabled ? "Enabled" : "Disabled"}`;

    const jobsEl = document.getElementById("jobsList");
    if (!s.jobs || !s.jobs.length) {
      jobsEl.innerHTML = `<p class="muted">No scheduled job runs recorded yet. Cron jobs run daily starting at 02:00.</p>`;
    } else {
      jobsEl.innerHTML = s.jobs
        .map((j) => `
          <div class="job-row">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>${escapeHtml(j.job_name)}</strong>
              <span class="badge ${j.status === "ok" ? "badge-rising" : "badge-falling"}">${escapeHtml(j.status)}</span>
            </div>
            <span class="field-hint">Last run: ${escapeHtml(formatTimestamp(j.last_run_at))}</span>
            <code style="font-size:0.75rem;word-break:break-all;">${escapeHtml(j.details)}</code>
          </div>
        `)
        .join("");
    }
  }

  function renderAll() {
    renderDashboard();
    renderMyGames();
    renderTrendingAnalysis();
    renderSnapshotsSection();
    renderVideosTable();
    renderVerdictSection();
    renderSettingsSection();
    renderProfileAndAuthHeader();
  }

  /* ------------------------------------------------------------------------
     7. Form & Action Event Wiring
     ------------------------------------------------------------------------ */
  function resetGameForm() {
    document.getElementById("gameForm").reset();
    document.getElementById("gameEditId").value = "";
    document.getElementById("gameFormTitle").textContent = "Add a Game";
    document.getElementById("gameSubmitBtn").textContent = "Add Game";
    document.getElementById("gameCancelEditBtn").classList.add("hidden");
    document.getElementById("gameFormError").classList.add("hidden");
    document.getElementById("steamSearchResults").classList.add("hidden");
    document.getElementById("steamDetailsBox").classList.add("hidden");
  }

  function bindEvents() {
    // Theme toggle
    document.getElementById("themeToggle").addEventListener("click", async () => {
      const nextTheme = state.theme === "dark" ? "light" : "dark";
      applyTheme(nextTheme, true);
      if (useFirebaseMode && window.GameRadarFirebase && state.firebaseUser) {
        try {
          const prefs = await window.GameRadarFirebase.savePreferences({
            ...(state.preferences || {}),
            theme: nextTheme
          });
          state.preferences = prefs;
        } catch (err) {
          console.warn("Could not sync theme preference:", err?.message || err);
        }
      }
    });

    // Firebase Auth Tabs & Forms
    document.querySelectorAll(".auth-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchAuthTab(tab.dataset.authMode));
    });
    document.querySelectorAll("[data-switch-auth]").forEach((btn) => {
      btn.addEventListener("click", () => switchAuthTab(btn.dataset.switchAuth));
    });

    document.getElementById("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("loginError");
      const btn = document.getElementById("loginSubmitBtn");
      errEl.classList.add("hidden");
      if (!window.GameRadarFirebase) return;

      btn.disabled = true;
      btn.textContent = "Signing in...";
      try {
        await window.GameRadarFirebase.login({
          email: document.getElementById("loginEmail").value,
          password: document.getElementById("loginPassword").value
        });
        document.getElementById("loginForm").reset();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      } finally {
        btn.disabled = false;
        btn.textContent = "Sign In";
      }
    });

    document.getElementById("registerForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("registerError");
      const btn = document.getElementById("registerSubmitBtn");
      errEl.classList.add("hidden");
      if (!window.GameRadarFirebase) return;

      const password = document.getElementById("registerPassword").value;
      const confirm = document.getElementById("registerPasswordConfirm").value;
      if (password !== confirm) {
        errEl.textContent = "Passwords do not match.";
        errEl.classList.remove("hidden");
        return;
      }

      btn.disabled = true;
      btn.textContent = "Creating account...";
      try {
        const res = await window.GameRadarFirebase.register({
          displayName: document.getElementById("registerDisplayName").value,
          email: document.getElementById("registerEmail").value,
          password
        });
        document.getElementById("registerForm").reset();
        if (res.verificationSent) {
          showStatus("Account created! Verification email sent — check your inbox.");
        }
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      } finally {
        btn.disabled = false;
        btn.textContent = "Create Account";
      }
    });

    document.getElementById("resetPasswordForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("resetError");
      const okEl = document.getElementById("resetSuccess");
      const btn = document.getElementById("resetSubmitBtn");
      errEl.classList.add("hidden");
      okEl.classList.add("hidden");
      if (!window.GameRadarFirebase) return;

      btn.disabled = true;
      btn.textContent = "Sending...";
      try {
        const res = await window.GameRadarFirebase.resetPassword(
          document.getElementById("resetEmail").value
        );
        okEl.textContent = `Password reset link sent to ${res.email}. Check your inbox.`;
        okEl.classList.remove("hidden");
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      } finally {
        btn.disabled = false;
        btn.textContent = "Send Reset Link";
      }
    });

    async function handleSignOut() {
      if (!window.GameRadarFirebase) return;
      try {
        await window.GameRadarFirebase.logout();
        switchAuthTab("login");
      } catch (err) {
        showStatus(err.message, true);
      }
    }

    document.getElementById("headerLogoutBtn").addEventListener("click", handleSignOut);
    document.getElementById("profileLogoutBtn").addEventListener("click", handleSignOut);
    document.getElementById("headerProfileBtn").addEventListener("click", () => switchSection("profile"));

    document.getElementById("resendVerifyBtn").addEventListener("click", async () => {
      if (!window.GameRadarFirebase) return;
      try {
        await window.GameRadarFirebase.resendVerificationEmail();
        showStatus("Verification email sent! Please check your inbox and spam folder.");
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    document.getElementById("refreshVerifyBtn").addEventListener("click", async () => {
      if (!window.GameRadarFirebase) return;
      try {
        const updatedUser = await window.GameRadarFirebase.refreshUser();
        state.firebaseUser = updatedUser;
        renderProfileAndAuthHeader();
        showStatus(
          updatedUser?.emailVerified
            ? "Email verified! Thank you."
            : "Email is still unverified. Click the link in your inbox first.",
          !updatedUser?.emailVerified
        );
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    document.getElementById("profileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("profileFormError");
      const btn = document.getElementById("profileSaveBtn");
      errEl.classList.add("hidden");
      if (!window.GameRadarFirebase) return;

      btn.disabled = true;
      btn.textContent = "Saving...";
      try {
        const updatedUser = await window.GameRadarFirebase.updateProfile({
          displayName: document.getElementById("profileDisplayNameInput").value
        });
        state.firebaseUser = updatedUser;
        if (state.user) state.user.displayName = updatedUser.displayName;
        renderProfileAndAuthHeader();
        showStatus("Updated profile display name.");
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      } finally {
        btn.disabled = false;
        btn.textContent = "Save Profile";
      }
    });

    document.getElementById("profileResetPasswordBtn").addEventListener("click", async () => {
      if (!window.GameRadarFirebase || !state.firebaseUser?.email) return;
      try {
        await window.GameRadarFirebase.resetPassword(state.firebaseUser.email);
        showStatus(`Password reset email sent to ${state.firebaseUser.email}.`);
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    document.getElementById("preferencesForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!window.GameRadarFirebase) return;
      const btn = document.getElementById("prefSaveBtn");
      btn.disabled = true;
      btn.textContent = "Saving...";
      try {
        const prefs = await window.GameRadarFirebase.savePreferences({
          theme: state.theme,
          dashboardPreferences: {
            defaultSection: document.getElementById("prefDefaultSection").value,
            defaultPlatformFilter: document.getElementById("prefPlatformFilter").value,
            defaultSort: document.getElementById("prefDefaultSort").value
          }
        });
        state.preferences = prefs;
        showStatus("Saved dashboard preferences to Cloud Firestore.");
      } catch (err) {
        showStatus(err.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = "Save Preferences";
      }
    });

    // Analysis Snapshots (Firestore users/{uid}/snapshots)
    document.getElementById("snapshotForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!useFirebaseMode || !window.GameRadarFirebase) return;
      const titleInput = document.getElementById("snapshotTitleInput");
      const title = titleInput.value.trim();
      if (!title) {
        showStatus("Enter a title for this analysis snapshot.", true);
        titleInput.focus();
        return;
      }
      const btn = document.getElementById("saveSnapshotBtn");
      btn.disabled = true;
      btn.textContent = "Saving...";
      try {
        const created = await window.GameRadarFirebase.createSnapshot(title);
        state.snapshots = [created, ...(state.snapshots || [])];
        titleInput.value = "";
        renderSnapshotsSection();
        showStatus(`Saved snapshot "${created.title}" to Cloud Firestore.`);
      } catch (err) {
        showStatus(err.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = "Save Current Snapshot";
      }
    });

    document.getElementById("snapshotsList").addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-action='delete-snapshot']");
      if (!btn || !window.GameRadarFirebase) return;
      const id = btn.dataset.id;
      try {
        await window.GameRadarFirebase.deleteSnapshot(id);
        state.snapshots = (state.snapshots || []).filter((s) => s.id !== id);
        renderSnapshotsSection();
        showStatus("Deleted analysis snapshot.");
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    // Navigation
    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchSection(tab.dataset.section));
    });
    document.querySelectorAll("[data-goto]").forEach((btn) => {
      btn.addEventListener("click", () => switchSection(btn.dataset.goto));
    });
    document.getElementById("plannedUploadPill").addEventListener("click", () => switchSection("trending"));
    document.getElementById("dismissStatusBtn").addEventListener("click", hideStatus);

    // One-time localStorage import (supports Phase 1 & Phase 2 static localStorage)
    document.getElementById("importLocalStorageBtn").addEventListener("click", async () => {
      try {
        const p1Games = safeReadLocal("gameRadar_games", []);
        const p1Videos = safeReadLocal("gameRadar_videos", []);
        const v2Store = safeReadLocal("gameRadar_static_v2_store", null);

        let payload;
        if (Array.isArray(p1Games) && p1Games.length > 0) {
          payload = {
            games: p1Games,
            videos: p1Videos,
            baselineViewsPerDay: safeReadLocal("gameRadar_baseline", 0),
            plannedGameName: safeReadLocal("gameRadar_plannedGame", "")
          };
        } else if (v2Store && Array.isArray(v2Store.games)) {
          const gameNameById = new Map(v2Store.games.map((g) => [String(g.id), g.name]));
          const planned = v2Store.games.find((g) => g.isPlanned);
          payload = {
            games: v2Store.games,
            videos: (v2Store.videos || []).map((v) => ({
              ...v,
              gameName: v.gameName || gameNameById.get(String(v.gameId)) || ""
            })),
            baselineViewsPerDay: v2Store.user?.baselineOverride || 0,
            plannedGameName: planned ? planned.name : ""
          };
        } else {
          payload = { games: [], videos: [], baselineViewsPerDay: 0, plannedGameName: "" };
        }

        const res = await apiFetch("/api/import/localstorage", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        safeWriteLocal(MIGRATED_FLAG_KEY, true);
        checkPhase1LocalStoragePrompt();
        await loadAllWorkspaceData();
        showStatus(`Imported ${res.gamesImported} games and ${res.videosImported} videos from localStorage!`);
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    // CSV Export & Import
    document.getElementById("exportCsvBtn").addEventListener("click", () => {
      if (useFirebaseMode && window.GameRadarFirebase) {
        window.GameRadarFirebase.exportCsv();
        return;
      }
      if (useStaticMode && window.GameRadarStaticApi) {
        window.GameRadarStaticApi.exportCsv();
        return;
      }
      window.location.href = `${API_BASE}/api/export/csv`;
    });

    const csvInput = document.getElementById("importCsvInput");
    csvInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const csvText = await file.text();
        const res = await apiFetch("/api/import/csv", {
          method: "POST",
          body: JSON.stringify({ csvText })
        });
        csvInput.value = "";
        await loadAllWorkspaceData();
        if (res.mode === "youtube_studio") {
          showStatus(`Imported YouTube Studio metrics for ${res.studioUpdated} video(s).`);
        } else {
          showStatus(`Imported ${res.gamesImported} games and ${res.videosImported} videos from CSV.`);
        }
      } catch (err) {
        csvInput.value = "";
        showStatus(err.message, true);
      }
    });

    // In-page Reset All Data
    const resetBanner = document.getElementById("resetConfirmBanner");
    document.getElementById("resetDataBtn").addEventListener("click", () => {
      resetBanner.classList.remove("hidden");
      document.getElementById("cancelResetBtn").focus();
    });
    document.getElementById("cancelResetBtn").addEventListener("click", () => resetBanner.classList.add("hidden"));
    document.getElementById("confirmResetBtn").addEventListener("click", async () => {
      try {
        await apiFetch("/api/reset", { method: "POST" });
        resetBanner.classList.add("hidden");
        resetGameForm();
        await loadAllWorkspaceData();
        showStatus("All saved account data has been reset.");
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    // Steam Unofficial Search & Details
    function extractSteamAppIdInput(raw) {
      const trimmed = String(raw || "").trim();
      if (!trimmed) return "";
      const match = trimmed.match(/store\.steampowered\.com\/app\/(\d{1,12})/i);
      return match ? match[1] : trimmed;
    }

    document.getElementById("steamSearchBtn").addEventListener("click", async () => {
      const q = document.getElementById("steamSearchInput").value.trim();
      const box = document.getElementById("steamSearchResults");
      if (q.length < 2) {
        box.innerHTML = `<span class="field-hint">Type at least 2 characters to search Steam.</span>`;
        box.classList.remove("hidden");
        return;
      }
      try {
        const res = await searchSteamByName(q);
        if (!res.results.length) {
          box.innerHTML = `<span class="field-hint">No Steam results found. Enter App ID manually below.</span>`;
        } else {
          box.innerHTML = res.results
            .map(
              (item) => `
              <button type="button" class="search-result-btn" data-appid="${escapeHtml(item.appId)}" data-name="${escapeHtml(item.name)}">
                <span><strong>${escapeHtml(item.name)}</strong></span>
                <span class="mono">ID: ${escapeHtml(item.appId)}</span>
              </button>
            `
            )
            .join("");
        }
        box.classList.remove("hidden");
      } catch (err) {
        box.innerHTML = `<span class="field-hint">Steam search unavailable: ${escapeHtml(err.message)}</span>`;
        box.classList.remove("hidden");
      }
    });

    document.getElementById("steamSearchResults").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-appid]");
      if (!btn) return;
      document.getElementById("gameName").value = btn.dataset.name;
      document.getElementById("gameSteamId").value = btn.dataset.appid;
      document.getElementById("steamSearchResults").classList.add("hidden");
      document.getElementById("gameFormError").classList.add("hidden");
    });

    document.getElementById("fetchSteamDetailsBtn").addEventListener("click", async () => {
      const rawAppId = document.getElementById("gameSteamId").value;
      const appId = extractSteamAppIdInput(rawAppId);
      const detailsBox = document.getElementById("steamDetailsBox");
      const errEl = document.getElementById("gameFormError");
      errEl.classList.add("hidden");

      if (!appId) {
        errEl.textContent = "Enter a Steam App ID first.";
        errEl.classList.remove("hidden");
        document.getElementById("gameSteamId").focus();
        return;
      }
      if (!/^\d{1,12}$/.test(appId)) {
        errEl.textContent = "Steam App ID must contain only digits (or a valid Steam store URL).";
        errEl.classList.remove("hidden");
        document.getElementById("gameSteamId").focus();
        return;
      }
      document.getElementById("gameSteamId").value = appId;

      try {
        const d = await fetchSteamDetailsByAppId(appId);
        if (!document.getElementById("gameName").value.trim() && d.name) {
          document.getElementById("gameName").value = d.name;
        }
        if (!document.getElementById("gameGenre").value.trim() && d.genres.length) {
          document.getElementById("gameGenre").value = d.genres[0];
        }
        detailsBox.innerHTML = `
          <strong>${escapeHtml(d.name || appId)}</strong> &bull;
          Release: ${escapeHtml(d.releaseDate)} &bull;
          Price: ${escapeHtml(d.price)} &bull;
          Genres: ${escapeHtml(d.genres.join(", ") || "N/A")}
          ${d.fromCache ? " (24h cache)" : ""}
        `;
        detailsBox.classList.remove("hidden");
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      }
    });

    // My Games form & table
    document.getElementById("gameForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("gameFormError");
      const submitBtn = document.getElementById("gameSubmitBtn");
      if (submitBtn.disabled) return;

      const editId = document.getElementById("gameEditId").value.trim();
      const steamAppId = extractSteamAppIdInput(document.getElementById("gameSteamId").value);
      const payload = {
        name: document.getElementById("gameName").value.trim(),
        platform: document.getElementById("gamePlatform").value,
        genre: document.getElementById("gameGenre").value.trim() || "Other",
        steamAppId,
        epicName: document.getElementById("gameEpicName").value.trim(),
        canPlayNow: document.getElementById("gameCanPlay").value,
        notes: document.getElementById("gameNotes").value.trim()
      };
      errEl.classList.add("hidden");

      if (!payload.name) {
        errEl.textContent = "Game name is required.";
        errEl.classList.remove("hidden");
        document.getElementById("gameName").focus();
        return;
      }
      if (payload.steamAppId && !/^\d{1,12}$/.test(payload.steamAppId)) {
        errEl.textContent = "Steam App ID must contain only digits (or a valid Steam store URL).";
        errEl.classList.remove("hidden");
        document.getElementById("gameSteamId").focus();
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = editId ? "Saving..." : "Adding...";
      try {
        if (editId) {
          await apiFetch(`/api/games/${editId}`, { method: "PUT", body: JSON.stringify(payload) });
          showStatus(`Updated "${payload.name}".`);
        } else {
          await apiFetch("/api/games", { method: "POST", body: JSON.stringify(payload) });
          showStatus(`Added "${payload.name}" to My Games.`);
        }
        resetGameForm();
        await loadAllWorkspaceData();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = document.getElementById("gameEditId").value.trim() ? "Save Changes" : "Add Game";
      }
    });

    document.getElementById("gameCancelEditBtn").addEventListener("click", resetGameForm);

    document.getElementById("gamesTableBody").addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const id = btn.dataset.id;

      if (btn.dataset.action === "edit-game") {
        const g = state.games.find((x) => String(x.id) === String(id));
        if (!g) return;
        document.getElementById("gameEditId").value = g.id;
        document.getElementById("gameName").value = g.name;
        document.getElementById("gamePlatform").value = g.platform;
        document.getElementById("gameGenre").value = g.genre;
        document.getElementById("gameSteamId").value = g.steamAppId || "";
        document.getElementById("gameEpicName").value = g.epicName || "";
        document.getElementById("gameCanPlay").value = g.canPlayNow || "Yes";
        document.getElementById("gameNotes").value = g.notes || "";
        document.getElementById("gameFormTitle").textContent = `Edit "${g.name}"`;
        document.getElementById("gameSubmitBtn").textContent = "Save Changes";
        document.getElementById("gameCancelEditBtn").classList.remove("hidden");
        document.getElementById("gameName").focus();
      } else if (btn.dataset.action === "delete-game") {
        try {
          await apiFetch(`/api/games/${id}`, { method: "DELETE" });
          resetGameForm();
          await loadAllWorkspaceData();
          showStatus("Removed game.");
        } catch (err) {
          showStatus(err.message, true);
        }
      }
    });

    // Manual Epic status form
    document.getElementById("epicStatusForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const gameId = document.getElementById("epicGameSelect").value;
      const status = document.getElementById("epicStatusSelect").value;
      const date = document.getElementById("epicDateInput").value;
      if (!gameId) return;
      try {
        await saveManualEpicStatus(gameId, status, date);
        await loadAllWorkspaceData();
        showStatus(`Saved Epic status "${status}" for ${date}.`);
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    // Trending filters & actions
    ["filterPlatform", "filterGenre", "sortTrending"].forEach((id) => {
      document.getElementById(id).addEventListener("change", renderTrendingAnalysis);
    });

    document.getElementById("resetFiltersBtn").addEventListener("click", () => {
      document.getElementById("filterPlatform").value = "All";
      document.getElementById("filterGenre").value = "All";
      document.getElementById("sortTrending").value = "score-desc";
      renderTrendingAnalysis();
    });

    document.getElementById("trendingList").addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const id = btn.dataset.id;

      try {
        if (btn.dataset.action === "pick-next") {
          const res = await apiFetch(`/api/games/${id}/plan`, { method: "POST" });
          await loadAllWorkspaceData();
          showStatus(res.plannedGameName ? `Picked "${res.plannedGameName}" as next upload!` : "Cleared planned next upload.");
        } else if (btn.dataset.action === "snap-steam") {
          const res = await fetchSteamPlayerSnapshot(id);
          await loadAllWorkspaceData();
          showStatus(`Saved Steam snapshot: ${formatNumber(res.snapshot.players)} current players.`);
        } else if (btn.dataset.action === "refresh-yt-comp") {
          const res = await fetchYouTubeCompetitionForGame(id);
          await loadAllWorkspaceData();
          if (res.competition.warning) {
            showStatus(`Using cached data: ${res.competition.warning}`, true);
          } else {
            showStatus(`Sampled ${res.competition.videoCountSampled} YouTube videos (${formatCompact(res.competition.totalViewsSampled)} views).`);
          }
        }
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    // Upload Tracker forms & actions
    document.getElementById("videoForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("videoFormError");
      errEl.classList.add("hidden");

      const payload = {
        gameId: document.getElementById("videoGameSelect").value,
        url: document.getElementById("videoUrl").value.trim(),
        autoFetch: document.getElementById("videoAutoFetch").checked,
        title: document.getElementById("videoTitle").value.trim(),
        uploadDate: document.getElementById("videoUploadDate").value,
        subscribersAtUpload: document.getElementById("videoSubs").value
      };

      try {
        const res = await apiFetch("/api/videos", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        document.getElementById("videoForm").reset();
        document.getElementById("videoAutoFetch").checked = true;
        await loadAllWorkspaceData();
        showStatus(
          res.warning
            ? `Added video "${res.video.title}" manually (${res.warning}).`
            : `Added video "${res.video.title}"!`
        );
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      }
    });

    document.getElementById("milestoneVideoSelect").addEventListener("change", prefillMilestoneInputs);
    document.getElementById("milestoneDay").addEventListener("change", prefillMilestoneInputs);

    document.getElementById("milestoneForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("milestoneFormError");
      const videoId = document.getElementById("milestoneVideoSelect").value;
      errEl.classList.add("hidden");
      if (!videoId) {
        errEl.textContent = "Log a video first.";
        errEl.classList.remove("hidden");
        return;
      }

      const payload = {
        dayMark: document.getElementById("milestoneDay").value,
        views: document.getElementById("msViews").value,
        likes: document.getElementById("msLikes").value,
        comments: document.getElementById("msComments").value,
        impressions: document.getElementById("msImpressions").value,
        ctr: document.getElementById("msCtr").value,
        avgViewDuration: document.getElementById("msAvd").value.trim()
      };

      try {
        await apiFetch(`/api/videos/${videoId}/stats`, {
          method: "POST",
          body: JSON.stringify(payload)
        });
        await loadAllWorkspaceData();
        showStatus("Saved milestone stats & Studio metrics.");
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      }
    });

    document.getElementById("videosTableBody").addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const id = btn.dataset.id;

      try {
        if (btn.dataset.action === "log-stats") {
          document.getElementById("milestoneVideoSelect").value = id;
          prefillMilestoneInputs();
          document.getElementById("msViews").focus();
        } else if (btn.dataset.action === "refresh-vid") {
          await refreshYouTubeVideoStats(id);
          await loadAllWorkspaceData();
          showStatus("Refreshed stats from YouTube.");
        } else if (btn.dataset.action === "delete-video") {
          await apiFetch(`/api/videos/${id}`, { method: "DELETE" });
          await loadAllWorkspaceData();
          showStatus("Deleted tracked video.");
        }
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    // Verdict baseline controls
    document.getElementById("verdictBaselineForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = document.getElementById("verdictBaselineInput").value.trim();
      try {
        await apiFetch("/api/settings", {
          method: "PUT",
          body: JSON.stringify({
            channelUrl: state.settingsData?.channelUrl || "",
            baselineOverride: val === "" ? null : Number(val)
          })
        });
        await loadAllWorkspaceData();
        showStatus("Updated baseline override.");
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    document.getElementById("clearBaselineOverrideBtn").addEventListener("click", async () => {
      try {
        await apiFetch("/api/settings", {
          method: "PUT",
          body: JSON.stringify({
            channelUrl: state.settingsData?.channelUrl || "",
            baselineOverride: null
          })
        });
        await loadAllWorkspaceData();
        showStatus("Switched to auto-calculated median baseline.");
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    // Settings form & manual job trigger
    document.getElementById("settingsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const channelUrl = document.getElementById("settingsChannelUrl").value.trim();
      const overrideVal = document.getElementById("settingsBaselineInput").value.trim();
      const youtubeApiKey = document.getElementById("settingsYoutubeApiKey").value.trim();
      try {
        const payload = {
          channelUrl,
          baselineOverride: overrideVal === "" ? null : Number(overrideVal)
        };
        if (youtubeApiKey) {
          payload.youtubeApiKey = youtubeApiKey;
        }
        await apiFetch("/api/settings", {
          method: "PUT",
          body: JSON.stringify(payload)
        });
        document.getElementById("settingsYoutubeApiKey").value = "";
        await loadAllWorkspaceData();
        showStatus(youtubeApiKey ? "Saved settings and updated YouTube API key." : "Saved settings.");
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    document.getElementById("runSteamJobBtn").addEventListener("click", async () => {
      try {
        const res = await apiFetch("/api/settings/run-steam-job", { method: "POST" });
        await loadAllWorkspaceData();
        const steamRes = res.job?.result?.steam;
        showStatus(
          steamRes
            ? `Steam snapshot job finished: ${steamRes.inserted} inserted, ${steamRes.skipped} already recorded today.`
            : "Steam snapshot job completed."
        );
      } catch (err) {
        showStatus(err.message, true);
      }
    });
  }

  /* ------------------------------------------------------------------------
     8. Initialize App
     ------------------------------------------------------------------------ */
  async function init() {
    initTheme();
    bindEvents();

    if (window.GameRadarFirebase) {
      const fbServices = await window.GameRadarFirebase.init();
      useFirebaseMode = true;

      if (!fbServices.isConfigured) {
        const cfgAlert = document.getElementById("authConfigAlert");
        cfgAlert.textContent = fbServices.configError || "Firebase configuration is missing.";
        cfgAlert.classList.remove("hidden");
        updateAuthShellVisibility(false);
        return;
      }

      let initialAuthHandled = false;
      window.GameRadarFirebase.onAuthChange(async (fbUser) => {
        state.firebaseUser = fbUser;
        if (!fbUser) {
          state.user = null;
          state.games = [];
          state.trending = [];
          state.videos = [];
          state.snapshots = [];
          updateAuthShellVisibility(false);
          return;
        }

        try {
          const me = await apiFetch("/api/auth/me");
          state.user = me.user;
          updateAuthShellVisibility(true);
          checkPhase1LocalStoragePrompt();
          await loadAllWorkspaceData();

          if (!initialAuthHandled) {
            initialAuthHandled = true;
            const defaultSec = state.preferences?.dashboardPreferences?.defaultSection;
            const defaultPlat = state.preferences?.dashboardPreferences?.defaultPlatformFilter;
            const defaultSort = state.preferences?.dashboardPreferences?.defaultSort;
            if (defaultPlat) document.getElementById("filterPlatform").value = defaultPlat;
            if (defaultSort) document.getElementById("sortTrending").value = defaultSort;
            if (defaultPlat || defaultSort) renderTrendingAnalysis();
            if (defaultSec) switchSection(defaultSec);
          }
        } catch (err) {
          showStatus(err.message, true);
        }
      });
      return;
    }

    updateAuthShellVisibility(true);
    try {
      const me = await apiFetch("/api/auth/me");
      state.user = me.user;
    } catch (err) {
      if (!useStaticMode && window.GameRadarStaticApi && (!err.status || err.status === 404 || err.status === 405)) {
        useStaticMode = true;
        const me = await apiFetch("/api/auth/me");
        state.user = me.user;
      } else {
        state.user = null;
      }
    }
    checkPhase1LocalStoragePrompt();
    await loadAllWorkspaceData();
    if (useStaticMode) {
      showStatus("Running in browser mode (localStorage). Changes stay saved in this browser.");
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
