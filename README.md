# AYOAH Go — `Balance-Portal` (v1)

> **"Google Sheets underneath. Custom software on top."**
> Internal Read-Only Operations Web Portal for **Owner, Admin, and Ops** staff, backed by AYOAH Go's Google Workspace Sheets & Drive ecosystem.

---

## Architecture Overview

1. **React + Vite + TypeScript + Tailwind CSS (`web/`)**
   - Deployed automatically to **GitHub Pages** via `.github/workflows/deploy-pages.yml`.
   - Follows OS `prefers-color-scheme` (`System / Light / Dark`) using **AYOAH Go Transportation's** brand identity (`#2C333B` / `#3B444F` Slate Charcoal + `#D4AF37` Metallic Gold + `Outfit` / `Inter` / `JetBrains Mono`).
2. **Cloudflare Worker Proxy (`worker-proxy/`)**
   - Hides the Google Apps Script `/exec` URL from browsers, handles Google's `302` redirect cleanly, enforces CORS allowlist, rate-limits `/login`, injects `X-Proxy-Secret`, and caches read-only dashboard requests at the edge (`<150ms` repeat loads).
3. **Google Apps Script Web App (`gas-backend/`)**
   - Runs under AYOAH Go's **Google Workspace** account (`America/New_York`).
   - Authenticates staff against a dedicated private `_Portal_Admin` sheet (`Users`, `DriveIndex`, `FleetRollupCache`, `AuditLog`).
   - Reads **Pillar A** (Monthly Daily Balances, strictly Cols `A:K`), **Pillar B** (Weekly Payroll `Settings`/`Advances`/Payslips + `Master Database` `Loans` & `Settings`), and computes **Pillar C** (Daily/Monthly/Yearly Fleet Rollups incrementally without touching `Total-Balance-Report`).

---

## Local Development & Verification

```powershell
# Install dependencies
npm install

# Start frontend in Zero-PII synthetic mock mode
npm run dev

# Run all unit test suites (Apps Script backend + Cloudflare Worker + React UI)
npm run typecheck
npm test

# Production build check
npm run build
```

---

## Phase 5 — Live Production Deployment (Google Workspace + Cloudflare + GitHub Pages)

### 1. Deploy Google Apps Script Backend (`gas-backend/`)
1. Copy `gas-backend/.clasp.json.example` to `gas-backend/.clasp.json` (gitignored).
2. Sign into `clasp` with AYOAH Go's **Google Workspace** account and create/link a standalone script project:
   ```powershell
   cd gas-backend
   clasp login
   clasp create --type standalone --title "AYOAH Balance Portal API" --rootDir src
   clasp push
   ```
3. Open the Apps Script Editor (`clasp open-script`) and run `bootstrapPortalAdmin()` once from `AdminSetup.js`:
   ```js
   function runSetupOnce() {
     bootstrapPortalAdmin("owner@ayoahgo.com", "AYOAH Owner", "ReplaceWithStrongPassword!", {
       masterDbId: "YOUR_MASTER_DB_SHEET_ID",
       dailyBalanceBaseFolderId: "YOUR_DAILY_BALANCE_FOLDER_ID",
       weeklyReportsFolderId: "YOUR_WEEKLY_REPORTS_FOLDER_ID"
     });
     scheduledPortalSync(); // Builds initial DriveIndex & FleetRollupCache
   }
   ```
4. Deploy as Web App: **Deploy -> New deployment -> Web app** (`Execute as: Me`, `Who has access: Anyone`). Copy the `/exec` URL.
5. Note `PROXY_SECRET` from **Project Settings -> Script Properties**.

### 2. Deploy Cloudflare Worker Proxy (`worker-proxy/`)
1. Copy `worker-proxy/wrangler.toml.example` to `worker-proxy/wrangler.toml` (gitignored) and set `ALLOWED_ORIGINS` to your GitHub Pages origin (`https://<username>.github.io`).
2. Deploy and set secrets:
   ```powershell
   cd worker-proxy
   npx wrangler login
   npx wrangler secret put GAS_EXEC_URL
   npx wrangler secret put PROXY_SECRET
   npx wrangler deploy
   ```

### 3. Deploy Frontend to a New GitHub Repository (`web/`)
1. Create a new GitHub repo (e.g. `ayoah-balance-portal`) and push:
   ```powershell
   git add .
   git commit -m "feat: initial AYOAH Go Balance-Portal v1"
   gh repo create ayoah-balance-portal --private --source=. --remote=origin --push
   ```
2. In GitHub **Settings -> Pages**, choose **Source: GitHub Actions**.
3. In GitHub **Settings -> Secrets and variables -> Actions -> Variables**, set:
   - `VITE_DATA_MODE` = `proxy`
   - `VITE_ENV_MODE` = `production`
   - `VITE_API_BASE_URL` = `https://<your-worker>.workers.dev`

### 4. Attach Your Existing Hostinger Domain (`portal.ayoahtransportation.com`)
You can host the portal cleanly on `https://portal.ayoahtransportation.com` (and optionally `https://api.ayoahtransportation.com` for the Cloudflare Worker) without touching your main Hostinger Website Builder site:
1. In **Hostinger -> Domains -> ayoahtransportation.com -> DNS / Nameservers**, add one **CNAME** record:
   - **Type:** `CNAME`
   - **Name / Host:** `portal`
   - **Points to / Target:** `<your-github-username>.github.io`
2. In your new GitHub repo **Settings -> Pages -> Custom domain**, enter `portal.ayoahtransportation.com`, save, and check **Enforce HTTPS**.
3. Add `https://portal.ayoahtransportation.com` to `ALLOWED_ORIGINS` in `worker-proxy/wrangler.toml`.

---

## Phase 6 — Zero-PII Live Portfolio Sandbox

To run an interactive public demo backed by **100% synthetic Google Sheets**:
1. Create a separate standalone Apps Script project under a demo/portfolio account, push `gas-backend/src/`.
2. Run `createFullPortfolioSandbox()` in `SandboxSeeder.js`. It creates a completely isolated Drive folder containing synthetic Master DB, 3 Monthly Daily Balance sheets, 2 Weekly Payroll sheets, and a Sandbox `_Portal_Admin` sheet (`ENVIRONMENT_MODE=sandbox`).
3. Point a second Cloudflare Worker route to the Sandbox `/exec` URL and deploy a public GitHub Pages site with `VITE_DATA_MODE=proxy` and `VITE_ENV_MODE=sandbox` to enable the 1-click **"Enter Live Demo (Admin)"** button.
