"use strict";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function redactSecrets(text) {
  let str = String(text ?? "");
  const ytKey = process.env.YOUTUBE_API_KEY;
  if (ytKey) {
    str = str.split(ytKey).join("[REDACTED]");
  }
  str = str.replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]");
  return str;
}

/**
 * Fetches JSON with timeout, retry + exponential backoff, and secret-safe logging.
 */
async function fetchJsonWithRetry(url, options = {}) {
  const {
    retries = 2,
    baseDelayMs = 600,
    timeoutMs = 10000,
    headers = {}
  } = options;

  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": "GameRadar/2.0 (Creator Trend Tracker)",
          ...headers
        },
        signal: AbortSignal.timeout(timeoutMs)
      });

      if (response.ok) {
        return await response.json();
      }

      const bodyText = await response.text().catch(() => "");
      const safeMsg = redactSecrets(`HTTP ${response.status} from ${url}: ${bodyText.slice(0, 220)}`);
      const err = new Error(safeMsg);
      err.status = response.status;
      err.body = bodyText;

      // Retry only on rate-limit (429) or transient 5xx responses
      if ((response.status === 429 || response.status >= 500) && attempt < retries) {
        const waitMs = baseDelayMs * Math.pow(2, attempt);
        await sleep(waitMs);
        lastError = err;
        continue;
      }

      console.error("[API Failure]", safeMsg);
      throw err;
    } catch (err) {
      lastError = err;
      const safeMsg = redactSecrets(err.message || "Network request failed");
      if (attempt < retries && (!err.status || err.status === 429 || err.status >= 500)) {
        const waitMs = baseDelayMs * Math.pow(2, attempt);
        await sleep(waitMs);
        continue;
      }
      console.error("[API Failure]", safeMsg);
      const wrapped = new Error(safeMsg);
      wrapped.status = err.status || 502;
      wrapped.body = err.body;
      throw wrapped;
    }
  }

  throw lastError;
}

module.exports = { sleep, redactSecrets, fetchJsonWithRetry };
