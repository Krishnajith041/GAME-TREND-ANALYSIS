"use strict";

const VALID_PLATFORMS = new Set(["PC", "Console", "Mobile"]);
const VALID_EPIC_STATUSES = new Set(["featured", "free", "none"]);
const VALID_DAY_MARKS = new Set(["1", "3", "7", "14", "manual"]);

function isValidEmail(email) {
  if (typeof email !== "string") return false;
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) && trimmed.length <= 254;
}

function validatePassword(password) {
  return typeof password === "string" && password.length >= 8 && password.length <= 128;
}

function isValidHttpUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function validatePlatform(platform) {
  return VALID_PLATFORMS.has(platform) ? platform : null;
}

function validateEpicStatus(status) {
  return VALID_EPIC_STATUSES.has(status) ? status : null;
}

function validateDayMark(dayMark) {
  const s = String(dayMark ?? "").trim();
  return VALID_DAY_MARKS.has(s) ? s : null;
}

function normalizeSteamAppId(appId) {
  if (appId === "" || appId === null || appId === undefined) return "";
  const trimmed = String(appId).trim();
  if (!trimmed) return "";
  const urlMatch = trimmed.match(/store\.steampowered\.com\/app\/(\d{1,12})/i);
  if (urlMatch) return urlMatch[1];
  return trimmed;
}

function isValidSteamAppId(appId) {
  const normalized = normalizeSteamAppId(appId);
  if (normalized === "") return true;
  return /^\d{1,12}$/.test(normalized);
}

/**
 * Extracts a strict 11-character YouTube video ID from standard watch,
 * short youtu.be, shorts, live, or embed URLs (or a raw 11-char ID).
 */
function extractYouTubeVideoId(input) {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") {
      const id = url.pathname.slice(1).split("/")[0];
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
      const vParam = url.searchParams.get("v");
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;
      const match = url.pathname.match(/^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})/);
      if (match) return match[1];
    }
    return null;
  } catch {
    return null;
  }
}

function parseNonNegativeInt(val) {
  if (val === "" || val === null || val === undefined) return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num);
}

function parsePositiveInt(val) {
  const n = parseNonNegativeInt(val);
  return n !== null && n > 0 ? n : null;
}

function isValidIsoDate(dateStr) {
  if (typeof dateStr !== "string") return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim());
}

function todayDateStr() {
  return new Date().toISOString().slice(0, 10);
}

module.exports = {
  isValidEmail,
  validatePassword,
  isValidHttpUrl,
  validatePlatform,
  validateEpicStatus,
  validateDayMark,
  isValidSteamAppId,
  normalizeSteamAppId,
  extractYouTubeVideoId,
  parseNonNegativeInt,
  parsePositiveInt,
  isValidIsoDate,
  todayDateStr
};
