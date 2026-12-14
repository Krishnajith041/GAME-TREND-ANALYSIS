# Game Radar (Phase 2)

A full-stack creator analytics tool for gaming YouTubers to discover high-opportunity games (via Steam & YouTube competition data), track Day 1 / 3 / 7 / 14 upload performance, and decide which games deserve follow-up videos.

## Folder Structure

```text
├── .env.example
├── .gitignore
├── package.json
├── README.md
├── public/
│   ├── index.html          # Single-page UI (auth, dashboard, games, trends, uploads, verdict, settings)
│   ├── style.css           # Responsive light/dark theme styles
│   ├── static-api.js       # Browser localStorage fallback for static GitHub Pages hosting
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

## GitHub Pages Mode
- Pushing to `main` deploys `./public` via `.github/workflows/pages.yml` to `https://krishnajith041.github.io/GAME-TREND-ANALYSIS/`.
- When hosted statically on GitHub Pages, `public/static-api.js` stores your games, videos, stats, and settings in browser `localStorage` (pre-seeded with demo data on first load). Run `npm start` locally for the full Node.js + SQLite backend, live Steam polling, and scheduled cron jobs.
