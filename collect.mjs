// Daily collector: Steam owners (SteamSpy) + YouTube competition (YouTube Data API v3).
// Real data only. No sample/fake values are ever written.
// Node 18+ (built-in fetch). No dependencies.
import fs from "node:fs";
import path from "node:path";

const OUT_PATH = process.env.OUT_PATH || "public/data/history.json";
const YT_KEY = process.env.YOUTUBE_API_KEY || "";
const YT_GAMES = Number(process.env.YOUTUBE_GAMES || 30);   // 100 quota units per game
const WINDOW_DAYS = 7;   // keep at most 7 daily snapshots
const MIN_DAYS = 3;      // trends are only marked ready with >= 3 days

const today = new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": "game-trend-analysis/1.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url.replace(/key=[^&]+/, "key=***")}`);
  return res.json();
}

// "20,000 .. 50,000" -> { low: 20000, high: 50000 }
function parseOwners(s) {
  const nums = String(s || "").replace(/,/g, "").match(/\d+/g) || [];
  if (nums.length < 2) return { low: null, high: null };
  return { low: Number(nums[0]), high: Number(nums[1]) };
}

function loadHistory() {
  try {
    return JSON.parse(fs.readFileSync(OUT_PATH, "utf8"));
  } catch {
    return { steam: {}, youtube: {} };
  }
}

// Replace today's snapshot if it exists, then keep the newest WINDOW_DAYS.
function pushSnapshot(list, snap) {
  const kept = (list || []).filter((s) => s.date !== snap.date);
  kept.push(snap);
  kept.sort((a, b) => a.date.localeCompare(b.date));
  return kept.slice(-WINDOW_DAYS);
}

async function collectSteam(history) {
  // One request returns the top 100 apps by players in the last two weeks, owners included.
  const data = await getJson("https://steamspy.com/api.php?request=top100in2weeks");
  const apps = Object.values(data).filter((a) => a && a.appid && a.appid !== 999999);
  for (const a of apps) {
    const id = String(a.appid);
    const { low, high } = parseOwners(a.owners);
    const entry = history.steam[id] || { name: a.name, snapshots: [] };
    entry.name = a.name;
    entry.snapshots = pushSnapshot(entry.snapshots, {
      date: today, owners: a.owners, owners_low: low, owners_high: high,
    });
    history.steam[id] = entry;
  }
  console.log(`Steam: saved owners for ${apps.length} games`);
  return apps;
}

async function collectYouTube(history, apps) {
  if (!YT_KEY) {
    console.warn("YOUTUBE_API_KEY not set: skipping YouTube (no placeholder data written)");
    return;
  }
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  for (const a of apps.slice(0, YT_GAMES)) {
    const id = String(a.appid);
    try {
      const search = await getJson(
        "https://www.googleapis.com/youtube/v3/search?" + new URLSearchParams({
          part: "snippet", type: "video", maxResults: "50", order: "date",
          videoCategoryId: "20", publishedAfter: since,
          q: `"${a.name}" game`, key: YT_KEY,
        })
      );
      const items = search.items || [];
      const ids = items.map((i) => i.id.videoId).filter(Boolean);
      let views = 0, likes = 0, comments = 0;
      const byDay = {};
      if (ids.length) {
        const vids = await getJson(
          "https://www.googleapis.com/youtube/v3/videos?" + new URLSearchParams({
            part: "statistics,snippet", id: ids.join(","), key: YT_KEY,
          })
        );
        for (const v of vids.items || []) {
          const st = v.statistics || {};
          views += Number(st.viewCount || 0);
          likes += Number(st.likeCount || 0);
          comments += Number(st.commentCount || 0);
          const d = v.snippet.publishedAt.slice(0, 10);
          byDay[d] = (byDay[d] || 0) + 1;
        }
      }
      const entry = history.youtube[id] || { name: a.name, snapshots: [] };
      entry.name = a.name;
      entry.snapshots = pushSnapshot(entry.snapshots, {
        date: today,
        videos_7d: ids.length,
        capped: ids.length >= 50,          // 50 is the single-page cap, true count may be higher
        views_7d: views, likes_7d: likes, comments_7d: comments,
        videos_by_publish_day: byDay,      // real per-day backfill from publish dates
      });
      history.youtube[id] = entry;
      await sleep(250);
    } catch (e) {
      console.warn(`YouTube failed for ${a.name}: ${e.message}`);
      if (/403/.test(e.message)) { console.warn("Quota likely exhausted, stopping YouTube"); break; }
    }
  }
  console.log("YouTube: done");
}

const history = loadHistory();
const apps = await collectSteam(history);
await collectYouTube(history, apps);

const daysCollected = Math.max(0, ...Object.values(history.steam).map((e) => e.snapshots.length));
history.meta = {
  updated: new Date().toISOString(),
  days_collected: daysCollected,
  min_days_for_trends: MIN_DAYS,
  trend_ready: daysCollected >= MIN_DAYS,
  note: "Owners are SteamSpy estimated ranges, not download counts. YouTube views are current totals at snapshot time.",
};

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, JSON.stringify(history, null, 2));
console.log(`Wrote ${OUT_PATH} (${daysCollected} day(s) collected)`);
