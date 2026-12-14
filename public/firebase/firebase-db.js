/**
 * Cloud Firestore Data Service
 *
 * Schema:
 * - users/{uid}
 *     email, displayName, channelUrl, baselineOverride, createdAt, lastLoginAt
 * - users/{uid}/savedGames/{gameId}
 *     appId, gameName, platform, genre, epicName, canPlayNow, notes,
 *     isPlanned, epicStatus, ytComp, steamDaily, savedAt, updatedAt
 * - users/{uid}/videos/{videoId}
 *     ytVideoId, gameId, gameName, title, url, uploadDate, subscribersAtUpload,
 *     snapshots, createdAt, updatedAt
 * - users/{uid}/settings/preferences
 *     theme, dashboardPreferences, updatedAt
 * - users/{uid}/snapshots/{snapshotId}
 *     title, gameData, analysisData, createdAt
 * - games/{appId} (shared read-only game metadata)
 *     appId, name, genres, releaseDate, developer, publisher, price, metadataUpdatedAt
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  writeBatch,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

const VALID_PLATFORMS = ["PC", "Console", "Mobile"];

function assertUid(uid) {
  if (!uid || typeof uid !== "string") {
    throw new Error("Authenticated user ID is required.");
  }
}

function assertDb(db) {
  if (!db) {
    throw new Error("Cloud Firestore is not initialized.");
  }
}

function formatFirestoreError(err, fallback = "Database operation failed.") {
  if (!err) return fallback;
  const code = err.code || "";
  if (code === "permission-denied") {
    return "Permission denied by Firestore security rules. Make sure you are signed in to your own account.";
  }
  if (code === "unavailable") {
    return "Firestore is temporarily unavailable. Check your internet connection and retry.";
  }
  if (code === "not-found") {
    return "Requested record was not found in Firestore.";
  }
  return err.message || fallback;
}

function toIsoString(val, fallback = null) {
  if (!val) return fallback;
  if (typeof val === "string") return val;
  if (typeof val.toDate === "function") return val.toDate().toISOString();
  if (typeof val.seconds === "number") return new Date(val.seconds * 1000).toISOString();
  return fallback;
}

function normalizeGameDoc(docSnap) {
  const d = docSnap.data() || {};
  return {
    id: docSnap.id,
    name: d.gameName || "",
    gameName: d.gameName || "",
    appId: d.appId || "",
    steamAppId: d.appId || "",
    platform: VALID_PLATFORMS.includes(d.platform) ? d.platform : "PC",
    genre: d.genre || "Other",
    epicName: d.epicName || "",
    canPlayNow: d.canPlayNow === "No" ? "No" : "Yes",
    notes: d.notes || "",
    isPlanned: Boolean(d.isPlanned),
    epicStatus: d.epicStatus || { status: "none", source: "manual", date: null },
    ytComp: d.ytComp || null,
    steamDaily: Array.isArray(d.steamDaily) ? d.steamDaily : [],
    savedAt: toIsoString(d.savedAt),
    createdAt: toIsoString(d.savedAt),
    updatedAt: toIsoString(d.updatedAt)
  };
}

function normalizeVideoDoc(docSnap) {
  const d = docSnap.data() || {};
  return {
    id: docSnap.id,
    ytVideoId: d.ytVideoId || "",
    gameId: d.gameId || "",
    gameName: d.gameName || "Unknown",
    title: d.title || "",
    url: d.url || "",
    uploadDate: d.uploadDate || "",
    subscribersAtUpload: Number(d.subscribersAtUpload) || 0,
    snapshots: d.snapshots || {},
    createdAt: toIsoString(d.createdAt),
    updatedAt: toIsoString(d.updatedAt)
  };
}

function normalizeSnapshotDoc(docSnap) {
  const d = docSnap.data() || {};
  return {
    id: docSnap.id,
    title: d.title || "Untitled Snapshot",
    gameData: Array.isArray(d.gameData) ? d.gameData : [],
    analysisData: d.analysisData || {},
    createdAt: toIsoString(d.createdAt)
  };
}

function sanitizeGamePayload(input, existing = null) {
  const gameName = String(input?.name ?? input?.gameName ?? existing?.gameName ?? "").trim();
  const platform = String(input?.platform ?? existing?.platform ?? "PC").trim();
  const genre = String(input?.genre ?? existing?.genre ?? "Other").trim().slice(0, 60) || "Other";
  const rawAppId = String(input?.steamAppId ?? input?.appId ?? existing?.appId ?? "").trim();
  const match = rawAppId.match(/store\.steampowered\.com\/app\/(\d{1,12})/i);
  const appId = match ? match[1] : rawAppId;
  const epicName = String(input?.epicName ?? existing?.epicName ?? "").trim().slice(0, 80);
  const canPlayNow = (input?.canPlayNow ?? existing?.canPlayNow) === "No" ? "No" : "Yes";
  const notes = String(input?.notes ?? existing?.notes ?? "").trim().slice(0, 1000);

  if (!gameName || gameName.length > 100) {
    throw new Error("Game name is required (1-100 characters).");
  }
  if (!VALID_PLATFORMS.includes(platform)) {
    throw new Error("Platform must be PC, Console, or Mobile.");
  }
  if (appId && !/^\d{1,12}$/.test(appId)) {
    throw new Error("Steam App ID must contain only digits.");
  }

  return {
    appId,
    gameName,
    platform,
    genre,
    epicName,
    canPlayNow,
    notes
  };
}

/* --------------------------------------------------------------------------
   User Profile (users/{uid})
   -------------------------------------------------------------------------- */
export async function ensureUserProfile(db, user, { displayNameOverride = "" } = {}) {
  assertDb(db);
  assertUid(user?.uid);

  const userRef = doc(db, "users", user.uid);
  try {
    const snap = await getDoc(userRef);
    const displayName =
      String(displayNameOverride || user.displayName || "").trim().slice(0, 80) ||
      (user.email ? user.email.split("@")[0] : "Creator");

    if (!snap.exists()) {
      const profile = {
        uid: user.uid,
        email: String(user.email || "").toLowerCase(),
        displayName,
        channelUrl: "",
        baselineOverride: null,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp()
      };
      await setDoc(userRef, profile);
      return {
        ...profile,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString()
      };
    }

    const existing = snap.data();
    const updates = {
      lastLoginAt: serverTimestamp()
    };
    if (displayNameOverride && displayNameOverride.trim()) {
      updates.displayName = displayNameOverride.trim().slice(0, 80);
    }
    if (user.email && existing.email !== user.email.toLowerCase()) {
      updates.email = user.email.toLowerCase();
    }
    await updateDoc(userRef, updates);

    return {
      uid: user.uid,
      email: updates.email || existing.email || "",
      displayName: updates.displayName || existing.displayName || displayName,
      channelUrl: existing.channelUrl || "",
      baselineOverride:
        existing.baselineOverride !== undefined ? existing.baselineOverride : null,
      createdAt: toIsoString(existing.createdAt),
      lastLoginAt: new Date().toISOString()
    };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to load user profile."));
  }
}

export async function getUserProfile(db, uid) {
  assertDb(db);
  assertUid(uid);
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid,
      email: d.email || "",
      displayName: d.displayName || "",
      channelUrl: d.channelUrl || "",
      baselineOverride: d.baselineOverride !== undefined ? d.baselineOverride : null,
      createdAt: toIsoString(d.createdAt),
      lastLoginAt: toIsoString(d.lastLoginAt)
    };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to read user profile."));
  }
}

export async function updateUserProfileDoc(db, uid, updates) {
  assertDb(db);
  assertUid(uid);
  const payload = {};
  if (typeof updates.displayName === "string") {
    const clean = updates.displayName.trim().slice(0, 80);
    if (!clean) throw new Error("Display name cannot be empty.");
    payload.displayName = clean;
  }
  if (typeof updates.channelUrl === "string") {
    const url = updates.channelUrl.trim().slice(0, 300);
    if (url && !/^https?:\/\/.+/i.test(url)) {
      throw new Error("Channel URL must start with http:// or https://.");
    }
    payload.channelUrl = url;
  }
  if ("baselineOverride" in updates) {
    const raw = updates.baselineOverride;
    if (raw === null || raw === "" || raw === undefined) {
      payload.baselineOverride = null;
    } else {
      const n = Number(raw);
      if (!Number.isInteger(n) || n <= 0) {
        throw new Error("Baseline override must be a positive integer or blank.");
      }
      payload.baselineOverride = n;
    }
  }
  if (!Object.keys(payload).length) return;

  try {
    await updateDoc(doc(db, "users", uid), payload);
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to update user profile."));
  }
}

/* --------------------------------------------------------------------------
   User Settings / Preferences (users/{uid}/settings/preferences)
   -------------------------------------------------------------------------- */
export async function getUserPreferences(db, uid) {
  assertDb(db);
  assertUid(uid);
  try {
    const snap = await getDoc(doc(db, "users", uid, "settings", "preferences"));
    if (!snap.exists()) {
      return {
        theme: "light",
        dashboardPreferences: {
          defaultSection: "dashboard",
          defaultPlatformFilter: "All",
          defaultSort: "score-desc"
        }
      };
    }
    const d = snap.data();
    return {
      theme: d.theme === "dark" ? "dark" : "light",
      dashboardPreferences: {
        defaultSection: d.dashboardPreferences?.defaultSection || "dashboard",
        defaultPlatformFilter: d.dashboardPreferences?.defaultPlatformFilter || "All",
        defaultSort: d.dashboardPreferences?.defaultSort || "score-desc"
      },
      updatedAt: toIsoString(d.updatedAt)
    };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to load preferences."));
  }
}

export async function saveUserPreferences(db, uid, prefs) {
  assertDb(db);
  assertUid(uid);
  const theme = prefs?.theme === "dark" ? "dark" : "light";
  const dashboardPreferences = {
    defaultSection: String(prefs?.dashboardPreferences?.defaultSection || "dashboard").slice(0, 40),
    defaultPlatformFilter: String(prefs?.dashboardPreferences?.defaultPlatformFilter || "All").slice(0, 30),
    defaultSort: String(prefs?.dashboardPreferences?.defaultSort || "score-desc").slice(0, 30)
  };
  try {
    await setDoc(
      doc(db, "users", uid, "settings", "preferences"),
      {
        theme,
        dashboardPreferences,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    return { theme, dashboardPreferences };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to save preferences."));
  }
}

/* --------------------------------------------------------------------------
   Saved Games CRUD & Queries (users/{uid}/savedGames/{gameId})
   -------------------------------------------------------------------------- */
export async function listSavedGames(db, uid, { platform = "All", genre = "All", pageSize = 100, cursor = null } = {}) {
  assertDb(db);
  assertUid(uid);
  try {
    const colRef = collection(db, "users", uid, "savedGames");
    const constraints = [];
    if (platform && platform !== "All" && VALID_PLATFORMS.includes(platform)) {
      constraints.push(where("platform", "==", platform));
    }
    if (genre && genre !== "All") {
      constraints.push(where("genre", "==", String(genre)));
    }
    constraints.push(orderBy("savedAt", "desc"));
    if (cursor) {
      constraints.push(startAfter(cursor));
    }
    constraints.push(limit(Math.min(200, Math.max(1, Number(pageSize) || 100))));

    const snap = await getDocs(query(colRef, ...constraints));
    const items = snap.docs.map(normalizeGameDoc);
    const lastVisible = snap.docs.length ? snap.docs[snap.docs.length - 1] : null;
    return { items, nextCursor: snap.docs.length === pageSize ? lastVisible : null };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to load saved games."));
  }
}

export async function createSavedGame(db, uid, gameInput) {
  assertDb(db);
  assertUid(uid);
  const clean = sanitizeGamePayload(gameInput);

  try {
    const colRef = collection(db, "users", uid, "savedGames");
    const payload = {
      ...clean,
      isPlanned: Boolean(gameInput?.isPlanned),
      epicStatus: gameInput?.epicStatus || { status: "none", source: "manual", date: null },
      ytComp: gameInput?.ytComp || null,
      steamDaily: Array.isArray(gameInput?.steamDaily) ? gameInput.steamDaily : [],
      savedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    const docRef = await addDoc(colRef, payload);
    return {
      id: docRef.id,
      ...clean,
      steamAppId: clean.appId,
      name: clean.gameName,
      isPlanned: payload.isPlanned,
      epicStatus: payload.epicStatus,
      ytComp: payload.ytComp,
      steamDaily: payload.steamDaily,
      savedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to save game."));
  }
}

export async function updateSavedGame(db, uid, gameId, updates, existing = null) {
  assertDb(db);
  assertUid(uid);
  if (!gameId) throw new Error("Game ID is required.");
  const clean = sanitizeGamePayload(updates, existing);

  try {
    const ref = doc(db, "users", uid, "savedGames", String(gameId));
    await updateDoc(ref, {
      ...clean,
      updatedAt: serverTimestamp()
    });
    return {
      id: String(gameId),
      ...clean,
      name: clean.gameName,
      steamAppId: clean.appId,
      updatedAt: new Date().toISOString()
    };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to update game."));
  }
}

export async function deleteSavedGame(db, uid, gameId) {
  assertDb(db);
  assertUid(uid);
  if (!gameId) throw new Error("Game ID is required.");
  const gid = String(gameId);

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, "users", uid, "savedGames", gid));

    // Clean up videos linked to this game so no orphaned videos remain
    const linkedVideosSnap = await getDocs(
      query(collection(db, "users", uid, "videos"), where("gameId", "==", gid))
    );
    linkedVideosSnap.forEach((vDoc) => batch.delete(vDoc.ref));

    await batch.commit();
    return true;
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to delete game."));
  }
}

export async function setPlannedGame(db, uid, gameId, currentGames = []) {
  assertDb(db);
  assertUid(uid);
  const gid = String(gameId);
  const target = currentGames.find((g) => String(g.id) === gid);
  if (!target) throw new Error("Game not found.");

  const nextPlanned = !Boolean(target.isPlanned);
  try {
    const batch = writeBatch(db);
    for (const g of currentGames) {
      const shouldPlan = String(g.id) === gid ? nextPlanned : false;
      if (Boolean(g.isPlanned) !== shouldPlan) {
        batch.update(doc(db, "users", uid, "savedGames", String(g.id)), {
          isPlanned: shouldPlan,
          updatedAt: serverTimestamp()
        });
      }
    }
    await batch.commit();
    return nextPlanned ? target.name : "";
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to update planned game."));
  }
}

export async function saveGameEpicStatus(db, uid, gameId, { status, date }) {
  assertDb(db);
  assertUid(uid);
  if (!["featured", "free", "none"].includes(status)) {
    throw new Error("Epic status must be featured, free, or none.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) {
    throw new Error("Date must be YYYY-MM-DD.");
  }
  const epicStatus = { status, source: "manual", date };
  try {
    await updateDoc(doc(db, "users", uid, "savedGames", String(gameId)), {
      epicStatus,
      updatedAt: serverTimestamp()
    });
    return epicStatus;
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to save Epic status."));
  }
}

export async function saveGameYouTubeCompetition(db, uid, gameId, ytComp) {
  assertDb(db);
  assertUid(uid);
  try {
    await updateDoc(doc(db, "users", uid, "savedGames", String(gameId)), {
      ytComp,
      updatedAt: serverTimestamp()
    });
    return ytComp;
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to save YouTube competition data."));
  }
}

export async function appendSteamDailySnapshot(db, uid, gameId, existingSeries = [], snapshot) {
  assertDb(db);
  assertUid(uid);
  const dateStr = String(snapshot.date || new Date().toISOString().slice(0, 10));
  const cleanedSeries = Array.isArray(existingSeries) ? [...existingSeries] : [];
  const alreadyExists = cleanedSeries.some((row) => row.date === dateStr);
  if (!alreadyExists) {
    cleanedSeries.push({
      date: dateStr,
      players: Number(snapshot.players) || 0,
      fetchedAt: snapshot.fetchedAt || new Date().toISOString()
    });
  }
  // Keep up to last 90 days per document to stay compact
  const boundedSeries = cleanedSeries.slice(-90);
  try {
    await updateDoc(doc(db, "users", uid, "savedGames", String(gameId)), {
      steamDaily: boundedSeries,
      updatedAt: serverTimestamp()
    });
    return {
      inserted: !alreadyExists,
      date: dateStr,
      players: Number(snapshot.players) || 0,
      steamDaily: boundedSeries
    };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to save Steam snapshot."));
  }
}

/* --------------------------------------------------------------------------
   Tracked Videos CRUD (users/{uid}/videos/{videoId})
   -------------------------------------------------------------------------- */
export async function listUserVideos(db, uid, { pageSize = 150, cursor = null } = {}) {
  assertDb(db);
  assertUid(uid);
  try {
    const colRef = collection(db, "users", uid, "videos");
    const constraints = [orderBy("uploadDate", "desc")];
    if (cursor) constraints.push(startAfter(cursor));
    constraints.push(limit(Math.min(300, Math.max(1, Number(pageSize) || 150))));

    const snap = await getDocs(query(colRef, ...constraints));
    const items = snap.docs.map(normalizeVideoDoc);
    return {
      items,
      nextCursor: snap.docs.length === pageSize ? snap.docs[snap.docs.length - 1] : null
    };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to load tracked videos."));
  }
}

export async function createUserVideo(db, uid, videoInput) {
  assertDb(db);
  assertUid(uid);
  const title = String(videoInput?.title || "").trim().slice(0, 180);
  const ytVideoId = String(videoInput?.ytVideoId || "").trim();
  const gameId = String(videoInput?.gameId || "").trim();
  const gameName = String(videoInput?.gameName || "Unknown").trim().slice(0, 100);
  const url = String(videoInput?.url || "").trim();
  const uploadDate = String(videoInput?.uploadDate || new Date().toISOString()).trim();
  const subscribersAtUpload = Number(videoInput?.subscribersAtUpload);

  if (!ytVideoId) throw new Error("YouTube video ID is required.");
  if (!gameId) throw new Error("Selected game is required.");
  if (!title) throw new Error("Video title is required.");
  if (!Number.isFinite(subscribersAtUpload) || subscribersAtUpload <= 0) {
    throw new Error("Subscribers at upload must be a positive number.");
  }

  try {
    const payload = {
      ytVideoId,
      gameId,
      gameName,
      title,
      url,
      uploadDate,
      subscribersAtUpload: Math.round(subscribersAtUpload),
      snapshots: videoInput?.snapshots || {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    const docRef = await addDoc(collection(db, "users", uid, "videos"), payload);
    return {
      id: docRef.id,
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to save tracked video."));
  }
}

export async function updateUserVideoSnapshots(db, uid, videoId, snapshots) {
  assertDb(db);
  assertUid(uid);
  try {
    await updateDoc(doc(db, "users", uid, "videos", String(videoId)), {
      snapshots,
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to update video stats."));
  }
}

export async function deleteUserVideo(db, uid, videoId) {
  assertDb(db);
  assertUid(uid);
  try {
    await deleteDoc(doc(db, "users", uid, "videos", String(videoId)));
    return true;
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to delete video."));
  }
}

/* --------------------------------------------------------------------------
   Analysis Snapshots (users/{uid}/snapshots/{snapshotId})
   -------------------------------------------------------------------------- */
export async function listAnalysisSnapshots(db, uid, { pageSize = 20, cursor = null } = {}) {
  assertDb(db);
  assertUid(uid);
  try {
    const colRef = collection(db, "users", uid, "snapshots");
    const constraints = [orderBy("createdAt", "desc")];
    if (cursor) constraints.push(startAfter(cursor));
    constraints.push(limit(Math.min(50, Math.max(1, Number(pageSize) || 20))));

    const snap = await getDocs(query(colRef, ...constraints));
    return {
      items: snap.docs.map(normalizeSnapshotDoc),
      nextCursor: snap.docs.length === pageSize ? snap.docs[snap.docs.length - 1] : null
    };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to load saved snapshots."));
  }
}

export async function createAnalysisSnapshot(db, uid, { title, gameData, analysisData }) {
  assertDb(db);
  assertUid(uid);
  const cleanTitle = String(title || "").trim().slice(0, 120);
  if (!cleanTitle) {
    throw new Error("Snapshot title is required.");
  }
  if (!Array.isArray(gameData)) {
    throw new Error("Snapshot gameData must be an array.");
  }

  try {
    const docRef = await addDoc(collection(db, "users", uid, "snapshots"), {
      title: cleanTitle,
      gameData,
      analysisData: analysisData || {},
      createdAt: serverTimestamp()
    });
    return {
      id: docRef.id,
      title: cleanTitle,
      gameData,
      analysisData: analysisData || {},
      createdAt: new Date().toISOString()
    };
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to save analysis snapshot."));
  }
}

export async function deleteAnalysisSnapshot(db, uid, snapshotId) {
  assertDb(db);
  assertUid(uid);
  try {
    await deleteDoc(doc(db, "users", uid, "snapshots", String(snapshotId)));
    return true;
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to delete snapshot."));
  }
}

/* --------------------------------------------------------------------------
   Shared Public Game Metadata (games/{appId} - read-only from client)
   -------------------------------------------------------------------------- */
export async function getSharedGameMetadata(db, appId) {
  assertDb(db);
  const cleanId = String(appId || "").trim();
  if (!/^\d{1,12}$/.test(cleanId)) return null;
  try {
    const snap = await getDoc(doc(db, "games", cleanId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      appId: cleanId,
      name: d.name || "",
      genres: Array.isArray(d.genres) ? d.genres : [],
      releaseDate: d.releaseDate || "Unknown",
      developer: d.developer || "",
      publisher: d.publisher || "",
      price: d.price || "Not listed",
      metadataUpdatedAt: toIsoString(d.metadataUpdatedAt),
      fromCache: true
    };
  } catch (err) {
    // Shared metadata lookup is optional; log and return null on permission/network issues
    console.warn("Shared game metadata lookup skipped:", err?.message || err);
    return null;
  }
}

/* --------------------------------------------------------------------------
   Bulk Import & Workspace Reset (Batched)
   -------------------------------------------------------------------------- */
export async function resetUserWorkspaceData(db, uid) {
  assertDb(db);
  assertUid(uid);
  try {
    const [gamesSnap, videosSnap, snapsSnap] = await Promise.all([
      getDocs(collection(db, "users", uid, "savedGames")),
      getDocs(collection(db, "users", uid, "videos")),
      getDocs(collection(db, "users", uid, "snapshots"))
    ]);

    const allRefs = [...gamesSnap.docs, ...videosSnap.docs, ...snapsSnap.docs].map((d) => d.ref);
    // Firestore batch limit is 500 writes
    for (let i = 0; i < allRefs.length; i += 450) {
      const batch = writeBatch(db);
      allRefs.slice(i, i + 450).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    await updateDoc(doc(db, "users", uid), { baselineOverride: null });
    return true;
  } catch (err) {
    throw new Error(formatFirestoreError(err, "Failed to reset workspace data."));
  }
}
