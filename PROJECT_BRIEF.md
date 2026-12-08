# Balance-Portal — Project Brief & Discovery Specification

## 1. Project Context & Directory Layout
- **Target Project Path:** `C:\Users\midoe\Documents\Business\Freelancing\AYOAH Go\Balance\Ayoah-Scripts\Balance-Portal`
- **Sibling Scripts Under `C:\Users\midoe\Documents\Business\Freelancing\AYOAH Go\Balance\Ayoah-Scripts`:**
  - `Balance-Sheet`
  - `Balance-Sheet-Master-Script`
  - `Dispatch-Efficiency-Ratio`
  - `Dispatch-Pay-Sheet`
  - `Payslip-Sheet`
  - `Payslip-Sheet-V2`
  - `Performance-Reports`
  - `Total-Balance-Report`
- **Relevant Local Skills to Read Before Designing/Coding:**
  - `ayoah-payment-system` (`C:\Users\midoe\.gemini\config\skills\ayoah-payment-system\SKILL.md`)
  - `spreadsheet-formula-first` (`C:\Users\midoe\.gemini\config\skills\spreadsheet-formula-first\SKILL.md`)

---

## 2. Business & Portfolio Goal
This project builds Muhammad Essam's **first complete, production-grade Google Sheets + Apps Script-backed Web Portal** from scratch to match and prove his freelance portfolio offer:

> **"Google Sheets underneath. Custom software on top."**
> 1. **Layer 01 — Google Sheets Base:** Formula-first data architecture, clean tabs, full auditability, and reliable spreadsheet math.
> 2. **Layer 02 — Google Apps Script Automation & API Layer:** Automated workflows (payslips, reports, PDFs, alerts, scheduled triggers) plus an Apps Script backend (`doGet` / `doPost` or `HtmlService`) safely reading/writing the Google Sheet.
> 3. **Layer 03 — Custom Website / Role-Based Web Portal on Top:** A fast, modern, mobile-responsive web portal where operators, dispatchers, or drivers sign in and interact cleanly with their data without ever touching the raw spreadsheet, while operations still run seamlessly inside Google Sheets.

**Dual Outcome:**
1. Solve real operational needs for **AYOAH Go** (`Balance-Portal`).
2. Establish a battle-tested **2–3 week client delivery blueprint** and an authentic **live flagship showcase** (with a zero-PII sandbox demo mode) for Muhammad's portfolio (`https://3ssaamm.github.io/muhammad-essam-portfolio/`).

---

## 3. Strict Working Rules for the New Conversation
- **Do NOT write application code or finalize architecture yet.**
- **Interview Muhammad thoroughly in structured, focused rounds** until every product, data, security, and engineering question is resolved cleanly.
- Teach and surface **real Google Apps Script trade-offs and limitations honestly** (latency, locking, CORS, quotas, permissions, caching) so the architecture handles production reality cleanly.

---

## 4. Seven Technical & Product Discovery Areas
1. **Scope, Roles & Sibling Sheet/Script Integration**
   - Who logs into `Balance-Portal` (Admin / Owner, Dispatchers, Drivers, or Clients)?
   - Which actions are **read-only** vs. **write-back** into the sheets?
   - Which specific Google Sheets / sibling `Ayoah-Scripts` workflows (`Balance-Sheet`, `Payslip-Sheet-V2`, `Dispatch-Pay-Sheet`, `Total-Balance-Report`, etc.) does this portal sit on top of or trigger?
2. **Frontend + Apps Script Backend Architecture**
   - Pure Apps Script `HtmlService` (zero external hosting, Google iframe sandbox constraints) **vs.** decoupled static frontend (Cloudflare Pages / GitHub Pages) talking to an Apps Script Web App API (`doGet`/`doPost`) **vs.** adding a thin Cloudflare Worker proxy (clean custom domain, CORS headers, API key/secret shielding, edge caching).
3. **Authentication & Row-Level Security**
   - How non-Google users (drivers, staff, external clients) authenticate safely (email + OTP/magic link, password/PIN hash in Sheet/Properties, HMAC signed short-lived session tokens).
   - Strict role isolation and row-level ownership filtering (`driverId` / `email`) so no user can ever access another user's rows or discover underlying Sheet IDs/URLs.
4. **Formula-First Boundaries & Concurrency Safety**
   - Clear separation between Sheet formulas (`spreadsheet-formula-first`) vs. Apps Script API writes.
   - Preventing race conditions (`LockService.getScriptLock()`), structured header/column-name mapping (never brittle hardcoded column indices), idempotent actions, and append-only audit logs.
5. **Apps Script Real-World Limits & Performance**
   - Handling `1–3s` cold starts (`CacheService`, batched `getValues`/`setValues`, optimistic UI & loading skeletons).
   - Handling CORS / redirect behavior on `script.google.com` (`text/plain` POST workaround vs. proxy), execution time limits (`6 min`), daily MailApp/Gmail/trigger quotas, and `clasp` + Git source control workflow.
6. **Public Portfolio Demo Safety (Zero PII Leakage)**
   - Supporting an interactive public demo mode on top of a dedicated **sandbox copy Google Sheet** with sanitized sample driver data and scheduled/manual auto-reset so prospective clients can test the portal live without seeing real AYOAH driver data or corrupting production.
7. **Testing, Mobile UX & Reusable Client Template**
   - Mobile-first UX (`390px+`, iOS Safari & Android Chrome touch ergonomics, zero horizontal overflow), unit/integration checks (`clasp`, Apps Script / local mock harness, browser verification), and structuring the repo so future client portals ship cleanly in `2–3 weeks`.
