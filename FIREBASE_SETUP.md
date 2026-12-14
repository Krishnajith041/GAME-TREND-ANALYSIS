# Firebase & GitHub Pages Setup Guide (`FIREBASE_SETUP.md`)

This guide explains how **Firebase Authentication** and **Cloud Firestore** are integrated into **Game Radar**, how to enable them in your Firebase project (`game-trend-analysis`), how to deploy with **GitHub Pages**, and how to preserve the optional **Node.js backend** for Steam API proxying.

---

## 1. Firebase Project Creation & Web App Registration

1. Go to the [Firebase Console](https://console.firebase.google.com/).
2. Select your existing project (`game-trend-analysis`) or click **Add project**.
3. Open **Project settings** (gear icon) → **General** → **Your apps**.
4. Click the Web (`</>`) icon to register a Web App (if not already registered) and copy the `firebaseConfig` values:
   - `apiKey`
   - `authDomain`
   - `projectId`
   - `storageBucket`
   - `messagingSenderId`
   - `appId`
   - `measurementId` (optional)

> **Security Note:** Never commit `.env` or `public/firebase/env-config.js` to Git, and never place Firebase Admin SDK service account credentials or `YOUTUBE_API_KEY` in frontend JavaScript.

---

## 2. Authentication Setup

1. In Firebase Console, go to **Build → Authentication** and click **Get started**.
2. Open the **Sign-in method** tab and enable **Email/Password** (leave Passwordless/Email link disabled unless desired).
3. Open **Settings → Authorized domains** and make sure all of your frontend origins are listed:
   - `localhost` (enabled by default)
   - `127.0.0.1` (if used locally)
   - `krishnajith041.github.io` (your GitHub Pages domain)
4. *(Optional)* Customize the **Templates** tab for Email Verification and Password Reset emails.

---

## 3. Cloud Firestore Setup & Security Rules

1. In Firebase Console, go to **Build → Firestore Database** and click **Create database**.
2. Choose **Start in production mode** and select your preferred region.
3. Deploy the security rules defined in `firestore.rules` using the Firebase CLI:
   ```bash
   firebase login
   firebase use game-trend-analysis
   firebase deploy --only firestore:rules
   ```
   *(Or paste the contents of `firestore.rules` into **Firestore Database → Rules** in the Firebase Console and click **Publish**.)*

### Database Structure

- `users/{uid}`
  - `uid`, `email`, `displayName`, `channelUrl`, `baselineOverride`, `createdAt`, `lastLoginAt`
- `users/{uid}/savedGames/{gameId}`
  - `appId` (Steam App ID), `gameName`, `platform` (`PC` | `Console` | `Mobile`), `genre`, `epicName`, `canPlayNow` (`Yes` | `No`), `notes`, `isPlanned`, `epicStatus`, `ytComp`, `steamDaily` (array), `savedAt`, `updatedAt`
- `users/{uid}/videos/{videoId}`
  - `ytVideoId`, `gameId`, `gameName`, `title`, `url`, `uploadDate`, `subscribersAtUpload`, `snapshots` (`day1`, `day3`, `day7`, `day14`, `manual`), `createdAt`, `updatedAt`
- `users/{uid}/settings/preferences`
  - `theme` (`light` | `dark`), `dashboardPreferences` (`defaultSection`, `defaultPlatformFilter`, `defaultSort`), `updatedAt`
- `users/{uid}/snapshots/{snapshotId}`
  - `title`, `gameData`, `analysisData`, `createdAt`
- `games/{appId}` *(shared read-only metadata cache)*
  - `appId`, `name`, `genres`, `releaseDate`, `developer`, `publisher`, `price`, `metadataUpdatedAt`

### Security Rules Summary (`firestore.rules`)

- Private user documents (`users/{uid}` and all subcollections `savedGames`, `videos`, `settings`, `snapshots`) require `request.auth != null && request.auth.uid == uid` and validate required fields, string lengths, enums, and numeric types.
- Shared `games/{appId}` metadata is readable (`allow read: if true;`) and strictly non-writable from clients (`allow write: if false;`).
- All other paths are denied by default.

---

## 4. Required Environment Variables

Create `.env` from `.env.example` for local development:

```dotenv
# Node.js Server
PORT=3000
NODE_ENV=development
DATABASE_PATH=./server/db/game-radar.sqlite
CORS_ORIGIN=https://krishnajith041.github.io
SESSION_SECRET=replace-with-a-long-random-secret-key
YOUTUBE_API_KEY=your-youtube-data-api-v3-key
YOUTUBE_DAILY_QUOTA=10000
YOUTUBE_STALE_DAYS=30
EPIC_AUTO=false
ENABLE_CRON_JOBS=true

# Firebase Web Config (injected into gitignored public/firebase/env-config.js)
FIREBASE_API_KEY=your-firebase-api-key
FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
FIREBASE_MESSAGING_SENDER_ID=your-sender-id
FIREBASE_APP_ID=your-app-id
FIREBASE_MEASUREMENT_ID=G-XXXXXXXXXX

# Optional hosted Node backend URL when running frontend on GitHub Pages
BACKEND_API_URL=
```

---

## 5. Local Development Instructions

1. **Generate the Firebase client config file** (`public/firebase/env-config.js`, gitignored):
   ```bash
   npm run build:config
   ```
2. **Run frontend unit tests:**
   ```bash
   npm test
   ```
3. **Run the frontend statically** (Firebase Auth + Cloud Firestore work without Node):
   ```bash
   npx serve public
   ```
   *(Or open via any local HTTP server; avoid `file://` for ES modules.)*
4. **Run the full Node.js + SQLite backend** (required for live Steam Store Search, Steam Details, and Steam daily player snapshots without browser CORS errors):
   - **Node version note:** `better-sqlite3` provides prebuilt binaries for **Node 20 / 22 LTS**. On newer Node versions (e.g., Node 24) without Python + Visual Studio C++ Build Tools installed, `npm install` may fail compiling `better-sqlite3`. Use Node 20 or 22 LTS if you run the SQLite backend locally:
   ```bash
   npm install
   npm run migrate
   npm start
   ```
   Open `http://localhost:3000`.

---

## 6. GitHub Pages Deployment

The workflow [.github/workflows/pages.yml](.github/workflows/pages.yml) deploys `./public` automatically on pushes to `main` and generates `public/firebase/env-config.js` at deploy time using Node.js without committing credentials.

### Add GitHub Repository Secrets

In your GitHub repository: **Settings → Secrets and variables → Actions → New repository secret**, either add **one combined secret** named `FIREBASE_ENV` containing all `FIREBASE_*` lines, **or** add them individually:

- `FIREBASE_API_KEY`
- `FIREBASE_AUTH_DOMAIN`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`
- `FIREBASE_MESSAGING_SENDER_ID`
- `FIREBASE_APP_ID`
- `FIREBASE_MEASUREMENT_ID` *(optional)*
- `BACKEND_API_URL` *(optional — URL of your hosted Node backend, e.g. `https://your-service.onrender.com`, without trailing slash)*

---

## 7. Backend Hosting & Steam API Compatibility (Free-Tier Options)

GitHub Pages serves static files only and **cannot** run Node.js or SQLite. Because Steam's `store.steampowered.com` and `api.steampowered.com` endpoints do not allow browser CORS requests, live Steam Search / Details / Player Snapshots require the Node.js backend:

- **Option A — Run Node locally (`npm start`):** Zero cost, persistent local SQLite, `node-cron` jobs, and full Steam/YouTube support when visiting `http://localhost:3000`.
- **Option B — Free-tier Node host (Render Blueprint included in `render.yaml`):**
  - Connect this GitHub repo in [Render](https://render.com/) using `render.yaml` (`plan: free`, Node `22.14.0`, `CORS_ORIGIN=https://krishnajith041.github.io`).
  - Copy the deployed `https://<your-service>.onrender.com` URL into GitHub Actions Secret `BACKEND_API_URL` and re-run the GitHub Pages workflow.
  - **Limitations:** Free tiers typically sleep after ~15 minutes of inactivity (30–50s cold start) and use ephemeral disks (SQLite cache resets on restarts/deploys, though user data itself is persisted safely in Cloud Firestore).
- **Option C — Stateless Serverless Proxy (Vercel config included in `vercel.json` + `api/steam/`):**
  - Import this repo into [Vercel](https://vercel.com/) to deploy `api/steam/search.js`, `api/steam/details/[appId].js`, `api/steam/players/[appId].js`, and `api/health.js` as Node 22 serverless endpoints with `CORS_ORIGIN` headers.
  - Set `BACKEND_API_URL=https://<your-project>.vercel.app` in GitHub Actions Secrets so GitHub Pages uses Vercel for Steam lookup/snapshots without Render sleep delays.
  - **Limitations:** Stateless proxy only (does not run `node-cron` background jobs or persistent SQLite).
- *(Firebase Cloud Functions is intentionally **not** used because it requires the paid Blaze plan.)*

---

## 8. Troubleshooting

- **`auth/configuration-not-found` or `CONFIGURATION_NOT_FOUND`:** Firebase Authentication is not initialized yet. Open Firebase Console → Authentication → Get started, and enable **Email/Password**.
- **`Cloud Firestore API has not been used...` or `permission-denied`:** Create the Firestore database in Firebase Console → Firestore Database, then deploy `firestore.rules`.
- **`auth/unauthorized-domain` on GitHub Pages:** Add `krishnajith041.github.io` in Firebase Console → Authentication → Settings → Authorized domains.
- **Missing Firebase config banner on GitHub Pages:** Verify all `FIREBASE_*` secrets are set in GitHub Repository Settings → Secrets and variables → Actions, then re-run the GitHub Pages workflow.
- **Steam store lookup CORS message on GitHub Pages:** Start the local Node server (`npm start` on `http://localhost:3000`) or deploy the Node backend and set `BACKEND_API_URL` + `CORS_ORIGIN`.

---

## 9. Modified and Newly Created Files

### Newly Created Files
- `public/analytics-core.js` — Shared pure Opportunity Score, Steam Momentum, Verdict, and CSV utilities.
- `public/firebase/env-config.example.js` — Template for generated runtime Firebase configuration.
- `public/firebase/firebase-init.js` — Singleton Firebase App, Auth (`browserLocalPersistence`), and Firestore initializer.
- `public/firebase/firebase-auth.js` — Firebase Auth helpers (register, login, logout, password reset, email verification, profile updates, error mapping).
- `public/firebase/firebase-db.js` — Cloud Firestore CRUD, query/pagination helpers, preferences, snapshots, and shared metadata lookup.
- `public/firebase/firebase-adapter.js` — Bridges frontend API calls to Firestore + Auth + optional Node Steam proxy.
- `scripts/generate-firebase-config.js` — Build-time generator for gitignored `public/firebase/env-config.js`.
- `firestore.rules` — Production-conscious Firestore security rules with user isolation and field validation.
- `firebase.json` — Firestore rules deployment configuration (no Firebase Hosting).
- `tests/firebase-integration.test.js` — Automated Node tests for config build, analytics preservation, CSV round-trip, DOM ID integrity, GitHub Pages paths, and security rules.
- `server/services/steamClient.js` — Shared stateless Steam API fetch and CORS proxy helper.
- `api/steam/search.js`, `api/steam/details/[appId].js`, `api/steam/players/[appId].js`, `api/health.js` — Vercel serverless Steam CORS proxy endpoints.
- `vercel.json` — Vercel serverless runtime configuration.
- `render.yaml` — Render free-tier Express + SQLite deployment blueprint.
- `FIREBASE_SETUP.md` — Setup, deployment, security, and troubleshooting documentation.

### Modified Files
- `.gitignore` — Excludes `.env` and generated `public/firebase/env-config.js`.
- `.env.example` — Documents `FIREBASE_*`, `BACKEND_API_URL`, and `CORS_ORIGIN` variables.
- `package.json` — Adds `build:config`, `build`, and `test` scripts.
- `.github/workflows/pages.yml` — Generates `public/firebase/env-config.js` from GitHub Secrets/Variables before uploading `./public`.
- `server/index.js` — Adds configurable `CORS_ORIGIN` support for GitHub Pages frontend calls.
- `public/index.html` — Adds Auth Gate (Sign In / Create Account / Forgot Password), email verification banner, Profile & Preferences section, Saved Analysis Snapshots section, and auth-aware header/navigation.
- `public/style.css` — Adds responsive light/dark theme styles for Auth Gate, verification banner, profile, and snapshots.
- `public/static-api.js` — Delegates shared analytics and CSV logic to `public/analytics-core.js`.
- `public/script.js` — Integrates Firebase Auth state gating, profile/preferences/snapshot wiring, and Cloud Firestore adapter while preserving all existing charts, analytics, and workflows.
