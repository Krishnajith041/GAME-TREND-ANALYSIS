"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");

const ROOT_DIR = path.resolve(__dirname, "..");
const analytics = require(path.join(ROOT_DIR, "public", "analytics-core.js"));
const { buildFirebaseConfig, writeFirebaseConfigFile } = require(path.join(
  ROOT_DIR,
  "scripts",
  "generate-firebase-config.js"
));

test("Config generator builds and writes valid env-config.js without committing secrets", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gr-cfg-"));
  const outFile = path.join(tmpDir, "env-config.js");

  const res = writeFirebaseConfigFile(
    outFile,
    {
      FIREBASE_API_KEY: "test-key",
      FIREBASE_AUTH_DOMAIN: "test.firebaseapp.com",
      FIREBASE_PROJECT_ID: "test-proj",
      FIREBASE_STORAGE_BUCKET: "test.firebasestorage.app",
      FIREBASE_MESSAGING_SENDER_ID: "12345",
      FIREBASE_APP_ID: "1:12345:web:abc",
      FIREBASE_MEASUREMENT_ID: "G-TEST",
      BACKEND_API_URL: "https://api.example.com/"
    },
    path.join(tmpDir, ".env.nonexistent")
  );

  assert.equal(res.hasRequiredKeys, true);
  assert.equal(res.projectId, "test-proj");
  const written = fs.readFileSync(outFile, "utf8");
  const ctx = { window: {} };
  vm.runInNewContext(written, ctx);
  assert.equal(ctx.window.__GAME_RADAR_ENV__.configured, true);
  assert.equal(ctx.window.__GAME_RADAR_ENV__.firebaseConfig.projectId, "test-proj");
  assert.equal(ctx.window.__GAME_RADAR_ENV__.backendApiUrl, "https://api.example.com");

  const missingRes = buildFirebaseConfig({}, path.join(tmpDir, ".env.nonexistent"));
  assert.equal(missingRes.firebaseConfig.apiKey, "");

  const bundledRes = buildFirebaseConfig(
    {
      FIREBASE_ENV: [
        "FIREBASE_API_KEY=bundle-key",
        "FIREBASE_AUTH_DOMAIN=bundle.firebaseapp.com",
        "FIREBASE_PROJECT_ID=bundle-proj",
        "FIREBASE_APP_ID=1:1:web:bundle"
      ].join("\n")
    },
    path.join(tmpDir, ".env.nonexistent")
  );
  assert.equal(bundledRes.firebaseConfig.apiKey, "bundle-key");
  assert.equal(bundledRes.firebaseConfig.projectId, "bundle-proj");

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("Gitignore excludes .env and generated public/firebase/env-config.js", () => {
  const gitignore = fs.readFileSync(path.join(ROOT_DIR, ".gitignore"), "utf8");
  assert.match(gitignore, /^\.env$/m);
  assert.match(gitignore, /^public\/firebase\/env-config\.js$/m);
});

test("GitHub Pages compatibility: index.html uses relative paths and includes Firebase scripts", () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, "public", "index.html"), "utf8");
  assert.match(html, /href="style\.css"/);
  assert.match(html, /src="analytics-core\.js"/);
  assert.match(html, /src="static-api\.js"/);
  assert.match(html, /src="firebase\/env-config\.js"/);
  assert.match(html, /type="module" src="firebase\/firebase-adapter\.js"/);
  assert.match(html, /src="script\.js"/);

  // Ensure no root-absolute asset paths like href="/style.css" or src="/script.js"
  assert.doesNotMatch(html, /(?:href|src)="\/(?!\/)/);
});

test("Analytics core preserves Opportunity Score, Steam Momentum, and Verdict formulas", () => {
  assert.equal(analytics.calculateMedian([10, 30, 20]), 20);
  assert.equal(analytics.calculateMedian([10, 20, 30, 40]), 25);

  assert.equal(
    analytics.computeSteamTrend([{ players: 100 }, { players: 120 }]),
    "Not enough history yet"
  );

  const risingSeries = [100, 100, 100, 100, 120, 130, 140].map((p, i) => ({
    date: `2026-12-0${i + 1}`,
    players: p
  }));
  assert.equal(analytics.computeSteamTrend(risingSeries), "Rising");

  const fallingSeries = [140, 140, 140, 140, 90, 80, 70].map((p, i) => ({
    date: `2026-12-0${i + 1}`,
    players: p
  }));
  assert.equal(analytics.computeSteamTrend(fallingSeries), "Falling");

  const store = {
    user: { baselineOverride: 1000 },
    games: [
      {
        id: "g1",
        name: "Hades II",
        platform: "PC",
        genre: "Roguelike",
        steamAppId: "1145350",
        steamDaily: risingSeries,
        ytComp: { videoCountSampled: 10, totalViewsSampled: 500000, medianViews: 50000 }
      },
      {
        id: "g2",
        name: "Balatro",
        platform: "PC",
        genre: "Indie",
        steamAppId: "2379780",
        steamDaily: fallingSeries,
        ytComp: { videoCountSampled: 50, totalViewsSampled: 250000, medianViews: 5000 }
      }
    ],
    videos: [
      {
        id: "v1",
        ytVideoId: "abc12345678",
        gameId: "g1",
        title: "Hades II Video",
        url: "https://www.youtube.com/watch?v=abc12345678",
        uploadDate: "2026-12-01T00:00:00Z",
        subscribersAtUpload: 10000,
        snapshots: {
          day7: { views: 14000, likes: 700, comments: 70 }
        }
      }
    ]
  };

  const trending = analytics.buildTrending(store);
  assert.equal(trending.games.length, 2);
  assert.equal(trending.games[0].name, "Hades II");
  assert.equal(trending.games[0].rank, 1);
  assert.equal(trending.games[0].opportunityScore, 100);

  const verdicts = analytics.buildVerdicts(store);
  assert.equal(verdicts.baseline.effectiveBaseline, 1000);
  assert.equal(verdicts.verdicts[0].verdictBadge, "STRONG");
  assert.equal(verdicts.verdicts[0].performanceRatio, 2);
  assert.equal(verdicts.verdicts[0].smallSample, true);
});

test("Analytics core CSV export and parse round-trips cleanly", () => {
  const store = {
    user: { baselineOverride: 4500 },
    games: [
      {
        id: "g1",
        name: "Hades II",
        platform: "PC",
        genre: "Roguelike",
        steamAppId: "1145350",
        epicName: "Hades II",
        canPlayNow: "Yes",
        notes: "Boss run, high CTR",
        isPlanned: true
      }
    ],
    videos: [
      {
        id: "v1",
        ytVideoId: "demoVid0001",
        gameId: "g1",
        title: "Test Video",
        url: "https://www.youtube.com/watch?v=demoVid0001",
        uploadDate: "2026-12-01T00:00:00Z",
        subscribersAtUpload: 5000,
        snapshots: {
          day7: { views: 12000, likes: 500, comments: 40, impressions: 100000, ctr: 7.2, avgViewDuration: "08:30" }
        }
      }
    ]
  };

  const csv = analytics.buildCsvString(store);
  const rows = analytics.parseCsvText(csv);
  assert.equal(rows.length, 4); // header + meta + 1 game + 1 video
  assert.equal(rows[1][0], "meta");
  assert.equal(rows[2][2], "Hades II");
  assert.equal(rows[2][8], "Boss run, high CTR");
  assert.equal(rows[3][0], "video");
});

test("Firestore security rules enforce user isolation, validation, and read-only shared metadata", () => {
  const rules = fs.readFileSync(path.join(ROOT_DIR, "firestore.rules"), "utf8");
  assert.match(rules, /rules_version = '2'/);
  assert.doesNotMatch(rules, /allow\s+read\s*,\s*write\s*:\s*if\s+true/);
  assert.match(rules, /match \/games\/\{appId\}[\s\S]*allow read: if true;[\s\S]*allow write: if false;/);
  assert.match(rules, /match \/users\/\{uid\}/);
  assert.match(rules, /request\.auth\.uid == uid/);
  assert.match(rules, /match \/savedGames\/\{gameId\}/);
  assert.match(rules, /match \/videos\/\{videoId\}/);
  assert.match(rules, /match \/settings\/\{settingId\}/);
  assert.match(rules, /match \/snapshots\/\{snapshotId\}/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test("All frontend JS files have valid syntax", () => {
  const classicFiles = [
    path.join(ROOT_DIR, "public", "analytics-core.js"),
    path.join(ROOT_DIR, "public", "static-api.js"),
    path.join(ROOT_DIR, "public", "script.js"),
    path.join(ROOT_DIR, "public", "firebase", "env-config.example.js"),
    path.join(ROOT_DIR, "scripts", "generate-firebase-config.js")
  ];
  for (const file of classicFiles) {
    const code = fs.readFileSync(file, "utf8");
    assert.doesNotThrow(() => new vm.Script(code, { filename: file }), `Syntax error in ${file}`);
  }
});

test("Every getElementById referenced in public/script.js exists in public/index.html", () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, "public", "index.html"), "utf8");
  const script = fs.readFileSync(path.join(ROOT_DIR, "public", "script.js"), "utf8");
  const idsInHtml = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g)).map((m) => m[1]));
  const idsReferenced = Array.from(script.matchAll(/getElementById\("([^"]+)"\)/g)).map((m) => m[1]);
  assert.ok(idsReferenced.length > 40, "Expected many DOM ID references in script.js");
  const missing = idsReferenced.filter((id) => !idsInHtml.has(id));
  assert.deepEqual(missing, [], `Missing DOM element IDs in index.html: ${missing.join(", ")}`);
});

test("Server CORS configuration supports configured CORS_ORIGIN alongside localhost", () => {
  const serverCode = fs.readFileSync(path.join(ROOT_DIR, "server", "index.js"), "utf8");
  assert.match(serverCode, /process\.env\.CORS_ORIGIN/);
  assert.match(serverCode, /Access-Control-Allow-Origin/);
  assert.match(serverCode, /Access-Control-Allow-Credentials/);
});

test("Vercel and Render deployment configs and serverless Steam proxy handlers are valid", async () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "vercel.json"), "utf8"));
  assert.ok(vercelCfg.functions && vercelCfg.functions["api/**/*.js"]);

  const renderCfg = fs.readFileSync(path.join(ROOT_DIR, "render.yaml"), "utf8");
  assert.match(renderCfg, /plan:\s*free/);
  assert.match(renderCfg, /healthCheckPath:\s*\/health/);

  const healthHandler = require(path.join(ROOT_DIR, "api", "health.js"));
  const searchHandler = require(path.join(ROOT_DIR, "api", "steam", "search.js"));
  const detailsHandler = require(path.join(ROOT_DIR, "api", "steam", "details", "[appId].js"));
  const playersHandler = require(path.join(ROOT_DIR, "api", "steam", "players", "[appId].js"));

  function makeMockRes() {
    const headers = {};
    let body = "";
    return {
      statusCode: 200,
      headers,
      setHeader(k, v) {
        headers[k] = v;
      },
      end(chunk = "") {
        body += chunk;
      },
      json() {
        return JSON.parse(body || "{}");
      }
    };
  }

  // Test OPTIONS preflight for GitHub Pages origin
  const preflightRes = makeMockRes();
  healthHandler(
    { method: "OPTIONS", headers: { origin: "https://krishnajith041.github.io" } },
    preflightRes
  );
  assert.equal(preflightRes.statusCode, 204);
  assert.equal(preflightRes.headers["Access-Control-Allow-Origin"], "https://krishnajith041.github.io");

  // Test short query returns empty results cleanly
  const searchRes = makeMockRes();
  await searchHandler({ method: "GET", url: "/api/steam/search?q=a", headers: {} }, searchRes);
  assert.equal(searchRes.statusCode, 200);
  assert.deepEqual(searchRes.json(), { results: [] });

  // Test invalid App ID validation returns 400
  const badDetailsRes = makeMockRes();
  await detailsHandler({ method: "GET", url: "/api/steam/details/notanid", headers: {} }, badDetailsRes);
  assert.equal(badDetailsRes.statusCode, 400);

  const badPlayersRes = makeMockRes();
  await playersHandler({ method: "GET", url: "/api/steam/players/abc", headers: {} }, badPlayersRes);
  assert.equal(badPlayersRes.statusCode, 400);
});
