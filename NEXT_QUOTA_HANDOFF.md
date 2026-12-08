# AYOAH Go `Balance-Portal` — Next-Quota Handoff

Zero-PII operational handoff covering the live **v1 Read-Only** environments deployed so far and the exact checklist deferred to the next quota.

---

## Live Environments (v1 Read-Only)

| Environment | Purpose | Frontend URL | API Proxy URL |
| :--- | :--- | :--- | :--- |
| **AYOAH Go Production** | Private internal operations (`info@ayoahgo.com` Google Workspace) | `https://ayoah-balance-portal-prod.pages.dev` | `https://ayoah-balance-portal-prod.pages.dev/api` (same-origin Pages Function) |
| **Portfolio Sandbox** | Public Zero-PII showcase (synthetic Google Sheets, 1-click Demo Login) | `https://3ssaamm.github.io/ayoah-balance-portal/` | `https://ayoah-balance-portal-sandbox-proxy.muhammad-essam811.workers.dev` |
| **Source Repository** | Monorepo (`gas-backend`, `worker-proxy`, `web`, `shared`) | `https://github.com/3ssaamm/ayoah-balance-portal` | — |

> **Security Note:** This repository never stores passwords, `PROXY_SECRET`, `HMAC_SECRET`, raw Apps Script `/exec` URLs, production Google Sheet/Folder IDs, or driver PII. Production credentials and live Drive/Sheet IDs live exclusively in Google Apps Script `ScriptProperties`, Cloudflare Worker encrypted secrets, and `_Portal_Admin` → `Users`.

---

## Postponed Checklist for Next Quota

1. **Connect Hostinger Custom Subdomain (`ayoahtransportation.com`)**
   - Point `portal.ayoahtransportation.com` (CNAME) to Cloudflare Pages project `ayoah-balance-portal-prod` (`ayoah-balance-portal-prod.pages.dev`).
   - Because Production already uses the same-origin Cloudflare Pages Function at `/api` (`https://portal.ayoahtransportation.com/api`), an external `api.ayoahtransportation.com` domain is optional and there is zero `*.workers.dev` dependency.
   - Verify `ALLOWED_ORIGINS` covers `https://portal.ayoahtransportation.com` (the Pages Function also permits its own request origin automatically).

2. **Rotate Owner Password & Provision Admin / Ops Staff**
   - Sign in at `https://ayoah-balance-portal-prod.pages.dev` using `info@ayoahgo.com` and rotate the initial temporary Owner password.
   - Provision additional `admin` and `ops` user accounts from the Production Apps Script Editor via `addPortalUser(...)` in `gas-backend/src/AdminSetup.js`.
   - Confirm non-Admin roles (`ops`) cannot trigger cache rebuilds or access `System Health` admin logs.

3. **Cent-for-Cent Financial Reconciliation Audit**
   - Open AYOAH Go's live Monthly Daily Balance (`Summary`, Cols `A:K`), Weekly Payroll (`Settings` & `Advances`), and `Master Database` (`Settings` promos & `Loans` ledger).
   - Cross-check displayed portal totals, promo slot statuses (`P1`–`P4`), loan remaining balances, and printable payslips against the raw Google Sheets for `$0.00` variance.

4. **Link Public Zero-PII Sandbox on Freelance Portfolio**
   - Add the live card/link for `https://3ssaamm.github.io/ayoah-balance-portal/` onto `https://3ssaamm.github.io/muhammad-essam-portfolio/` highlighting *"Google Sheets underneath. Custom software on top."*

5. **v2 Roadmap (Future Enhancements)**
   - **Controlled Write-Back Inputs:** `LockService`-guarded expense/loan/override entry forms appending audit records.
   - **Dispatcher Role:** Enable `dispatcher` RBAC scope for scoped operational views.
   - **Pillar D:** Expanded dispatch/fleet analytics module.
