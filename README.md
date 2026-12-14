# Game Radar (Phase 2)

A full-stack creator analytics tool for gaming YouTubers to discover high-opportunity games (via Steam & YouTube competition data), track Day 1 / 3 / 7 / 14 upload performance, and decide which games deserve follow-up videos.

## Folder Structure

```text
├── .env.example
├── .gitignore
├── package.json
├── railway.toml
├── README.md
├── public/
│   ├── index.html          # Single-page UI (auth, dashboard, games, trends, uploads, verdict, settings)
│   ├── style.css           # Responsive light/dark theme styles
│   └── script.js           # Vanilla JS fetch() client
└── server/
    ├── index.js            # Express app, session cookies, rate limiting, /health, static hosting
    ├── db/
    │   ├── database.js     # better-sqlite3 singleton connection (WAL + foreign keys)
    │   ├── migrate.js      # Idempotent SQLite table migrations
    │   └── seed.js         # Sample demo account & 14-day test dataset
    ├── middleware/
    │   ├── auth.js         # requireAuth session guard
    │   ├── errorHandler.js # Central error handling & secret-safe logging
    │   └── sqliteSessionStore.js
    ├── routes/
    │   ├── authRoutes.js
    │   ├── gamesRoutes.js
    │   ├── steamRoutes.js
    │   ├── videosRoutes.js
    │   ├── analysisRoutes.js
    │   ├── settingsRoutes.js
    │   └── importExportRoutes.js
    ├── services/
    │   ├── cacheService.js
    │   ├── steamService.js
    │   ├── epicService.js
    │   ├── youtubeService.js
    │   └── analysisService.js
    ├── jobs/
    │   ├── jobRunner.js    # Safe execution + job_runs tracking
    │   ├── scheduler.js    # Daily node-cron jobs
    │   └── runOnce.js      # Manual one-off job runner (`npm run jobs`)
    └── utils/
        ├── httpClient.js   # Fetch with timeout, retry/backoff & secret redaction
        └── validators.js   # Input validation & YouTube ID extraction
```

## Setup & Run Instructions

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Create `.env` from `.env.example`**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set:
   - `SESSION_SECRET`: a long random secret string
   - `YOUTUBE_API_KEY`: your YouTube Data API v3 key (kept strictly server-side)

3. **Run database migrations**
   ```bash
   npm run migrate
   ```

4. **(Optional) Seed sample data for testing**
   ```bash
   npm run seed
   ```
   Demo login created by seed:
   - **Email:** `demo@gameradar.local`
   - **Password:** `DemoPass123!`

5. **Start the server (also starts daily `node-cron` jobs)**
   ```bash
   npm start
   ```
   Open `http://localhost:3000` in your browser.

6. **Run daily jobs manually (optional)**
   If you disable in-process cron (`ENABLE_CRON_JOBS=false`) or want to test jobs immediately:
   ```bash
   npm run jobs
   ```

## Notes on External Data Sources
- **Steam:** Live player counts use `ISteamUserStats/GetNumberOfCurrentPlayers` (no key needed). Store details use `appdetails` cached for 24h. Steam store search is unofficial and optional; manual App ID entry is always available. Backfill is not possible because Steam only exposes current player counts.
- **Epic Games:** Manual entry (`featured` / `free` / `none`) is the primary workflow. Set `EPIC_AUTO=true` in `.env` to enable the optional, unofficial free-games promotions adapter.
- **YouTube Data API v3:** All calls run server-side only, respect a 90% daily quota safety cutoff (`YOUTUBE_DAILY_QUOTA`), batch up to 50 video IDs per `videos.list` call, cache competition searches for 24h, and clean stale API records after `YOUTUBE_STALE_DAYS` (default 30 days).

## Deploying to Railway

Game Radar is a full-stack Node.js + Express + SQLite service (not a static GitHub Pages site). Follow these steps to deploy it on [Railway](https://railway.com):

1. **Create a Railway service from GitHub**
   - Connect your GitHub repository (`Krishnajith041/GAME-TREND-ANALYSIS`, branch `main`).
   - Railway reads `railway.toml` (`npm start`, health check on `/health`) and uses Node.js `>=20` from `package.json`.

2. **Attach a persistent Volume for SQLite**
   - In your Railway service, go to **Volumes** → **Add Volume** and mount it at **`/data`**.
   - Keep the service at **1 replica** (SQLite supports a single writer process).

3. **Configure environment variables (Railway → Variables)**
   Set these variables in the Railway dashboard (never commit secrets to Git):
   - `NODE_ENV=production`
   - `SESSION_SECRET=<long-random-secret-string>` *(required in production; the server refuses to start without it)*
   - `DATABASE_PATH=/data/game-radar.sqlite` *(also auto-detected if `RAILWAY_VOLUME_MOUNT_PATH` or `/data` exists)*
   - `RAILWAY_DEPLOYMENT_OVERLAP_SECONDS=0` *(ensures the old container exits before the new container opens the `/data` SQLite file)*
   - `YOUTUBE_API_KEY=<your-youtube-data-api-v3-key>` *(recommended; kept server-side only)*
   - Optional defaults: `YOUTUBE_DAILY_QUOTA=10000`, `YOUTUBE_STALE_DAYS=30`, `EPIC_AUTO=false`, `ENABLE_CRON_JOBS=true`, `CORS_ORIGIN=`

4. **Database initialization**
   - Idempotent schema migrations (`CREATE TABLE IF NOT EXISTS ...`) run automatically on startup.
   - If you want sample demo data in the new volume, run `npm run seed` once via Railway CLI (`railway run npm run seed`) or SSH—note that `seed` refreshes demo user records if `demo@gameradar.local` already exists.

5. **Verify the deployment**
   - Open your generated Railway domain (`https://<your-service>.up.railway.app`).
   - Check `https://<your-service>.up.railway.app/health` — it should return `{"ok":true,"db":"connected",...}`.
