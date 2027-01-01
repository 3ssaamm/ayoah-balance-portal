import { describe, it, expect, beforeEach } from "vitest";
import {
  handleWorkerRequest,
  resetRateLimiterForTest,
  type WorkerEnv
} from "../src/index";
import {
  buildDriverAliasResolver,
  buildLiveEstimateWeeks,
  computeOverviewForPeriod,
  sanitizeGatewayError,
  signInviteToken,
  signPayslipShareToken,
  verifyInviteToken,
  verifyPayslipShareToken
} from "../src/supabaseGateway";
import type { DailyBalanceMonthResponse, FleetOverviewResponse } from "../../shared/types/api";

const ENV: WorkerEnv = {
  GAS_EXEC_URL: "https://script.google.com/macros/s/FAKE_ID/exec",
  PROXY_SECRET: "secret_proxy_token_abc",
  ALLOWED_ORIGINS: "https://3ssaamm.github.io,http://localhost:5173",
  EDGE_CACHE_TTL_SEC: "180"
};

function createMockCache(): Cache {
  const store = new Map<string, Response>();
  return {
    match: async (req: RequestInfo | URL) => {
      const k = typeof req === "string" ? req : req instanceof URL ? req.toString() : req.url;
      const found = store.get(k);
      return found ? found.clone() : undefined;
    },
    put: async (req: RequestInfo | URL, res: Response) => {
      const k = typeof req === "string" ? req : req instanceof URL ? req.toString() : req.url;
      store.set(k, res.clone());
    },
    delete: async () => false
  };
}

describe("Cloudflare Worker Proxy", () => {
  beforeEach(() => {
    resetRateLimiterForTest();
  });

  it("enforces CORS allowlist and handles OPTIONS preflight", async () => {
    const denied = await handleWorkerRequest(
      new Request("https://proxy.example.com/", { method: "POST", headers: { Origin: "https://evil.com" } }),
      ENV
    );
    expect(denied.status).toBe(403);

    const preflight = await handleWorkerRequest(
      new Request("https://proxy.example.com/", { method: "OPTIONS", headers: { Origin: "https://3ssaamm.github.io" } }),
      ENV
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("https://3ssaamm.github.io");
  });

  it("injects PROXY_SECRET, extracts Bearer token, and serves cached reads on repeat", async () => {
    const cache = createMockCache();
    let fetchCalls = 0;
    const mockFetch: typeof fetch = async (_input, init) => {
      fetchCalls++;
      const forwarded = JSON.parse(String(init?.body || "{}"));
      expect(forwarded.proxySecret).toBe(ENV.PROXY_SECRET);
      expect(forwarded.token).toBe("tok_user_123");
      return new Response(JSON.stringify({ ok: true, data: { total: 42 }, meta: { cached: false } }), { status: 200 });
    };

    const req1 = new Request("https://proxy.example.com/", {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        Authorization: "Bearer tok_user_123",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ action: "overview", payload: {} })
    });
    const res1 = await handleWorkerRequest(req1, ENV, { cache, fetchFn: mockFetch });
    expect(res1.status).toBe(200);
    expect(res1.headers.get("X-Portal-Edge-Cache")).toBe("MISS");
    expect(fetchCalls).toBe(1);

    // Repeat identical request -> Edge Cache HIT
    const req2 = new Request("https://proxy.example.com/", {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        Authorization: "Bearer tok_user_123",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ action: "overview", payload: {} })
    });
    const res2 = await handleWorkerRequest(req2, ENV, { cache, fetchFn: mockFetch });
    expect(res2.headers.get("X-Portal-Edge-Cache")).toBe("HIT");
    expect(fetchCalls).toBe(1);

    // forceRefresh bypasses edge cache read AND overwrites cached value for subsequent reads
    const mockFetchUpdated: typeof fetch = async (_input, init) => {
      fetchCalls++;
      const forwarded = JSON.parse(String(init?.body || "{}"));
      expect(forwarded.forceRefresh).toBe(true);
      return new Response(JSON.stringify({ ok: true, data: { total: 99 }, meta: { cached: false } }), { status: 200 });
    };
    const req3 = new Request("https://proxy.example.com/", {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        Authorization: "Bearer tok_user_123",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ action: "overview", payload: {}, forceRefresh: true })
    });
    const res3 = await handleWorkerRequest(req3, ENV, { cache, fetchFn: mockFetchUpdated });
    expect(res3.headers.get("X-Portal-Edge-Cache")).toBe("MISS");
    expect(fetchCalls).toBe(2);

    const req4 = new Request("https://proxy.example.com/", {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        Authorization: "Bearer tok_user_123",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ action: "overview", payload: {} })
    });
    const res4 = await handleWorkerRequest(req4, ENV, { cache, fetchFn: mockFetchUpdated });
    expect(res4.headers.get("X-Portal-Edge-Cache")).toBe("HIT");
    const json4 = (await res4.json()) as { data: { total: number } };
    expect(json4.data.total).toBe(99);
    expect(fetchCalls).toBe(2);
  });

  it("rate-limits excessive login attempts per IP", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ ok: false, error: { code: "INVALID_CREDENTIALS", message: "Bad" } }), { status: 200 });

    for (let i = 0; i < 10; i++) {
      const res = await handleWorkerRequest(
        new Request("https://proxy.example.com/", {
          method: "POST",
          headers: { Origin: "http://localhost:5173", "CF-Connecting-IP": "1.2.3.4" },
          body: JSON.stringify({ action: "login", payload: { email: "a@b.com", password: "x" } })
        }),
        ENV,
        { fetchFn: mockFetch, nowMs: 1000000 + i * 1000 }
      );
      expect(res.status).toBe(200);
    }

    const blocked = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", "CF-Connecting-IP": "1.2.3.4" },
        body: JSON.stringify({ action: "login", payload: { email: "a@b.com", password: "x" } })
      }),
      ENV,
      { fetchFn: mockFetch, nowMs: 1015000 }
    );
    expect(blocked.status).toBe(429);
  });

  it("routes requests through Supabase gateway when SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are set", async () => {
    const sbEnv: WorkerEnv = {
      ...ENV,
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
    };
    const opsJwt = "header." + btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })) + ".sig";

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/auth/v1/token")) {
        return new Response(
          JSON.stringify({
            access_token: opsJwt,
            expires_in: 3600,
            user: {
              id: "u_ops",
              email: "ops@ayoahgo.com",
              app_metadata: { role: "ops", display_name: "Ops User" }
            }
          }),
          { status: 200 }
        );
      }
      if (url.includes("/auth/v1/user")) {
        return new Response(
          JSON.stringify({
            id: "u_ops",
            email: "ops@ayoahgo.com",
            app_metadata: { role: "ops", display_name: "Ops User" }
          }),
          { status: 200 }
        );
      }
      if (url.includes("portal_sync_status")) {
        return new Response(JSON.stringify([{ last_synced_at: "2026-12-14T23:00:00Z" }]), { status: 200 });
      }
      if (url.includes("portal_snapshots?snapshot_key=eq.overview")) {
        return new Response(JSON.stringify([{ payload: { kpis: { totalCredit: 95000 } } }]), { status: 200 });
      }
      expect(init).toBeDefined();
      return new Response("[]", { status: 200 });
    };

    const loginRes = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login", payload: { email: "ops@ayoahgo.com", password: "Secret123!" } })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const loginJson = (await loginRes.json()) as { ok: boolean; data: { token: string; user: { role: string } } };
    expect(loginJson.ok).toBe(true);
    expect(loginJson.data.user.role).toBe("ops");

    // Ops user denied admin-only systemHealth cleanly
    const deniedRes = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", Authorization: `Bearer ${opsJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "systemHealth", payload: {} })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const deniedJson = (await deniedRes.json()) as { ok: boolean; error: { code: string } };
    expect(deniedJson.ok).toBe(false);
    expect(deniedJson.error.code).toBe("FORBIDDEN");

    // Overview reads cleanly with syncedAt metadata
    const ovRes = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", Authorization: `Bearer ${opsJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "overview", payload: {} })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const ovJson = (await ovRes.json()) as { ok: boolean; data: { kpis: { totalCredit: number } }; meta: { syncedAt: string } };
    expect(ovJson.ok).toBe(true);
    expect(ovJson.data.kpis.totalCredit).toBe(95000);
    expect(ovJson.meta.syncedAt).toBe("2026-12-14T23:00:00Z");
  });

  it("reads Supabase directly on forceRefresh reads and orders dispatchPayroll by period_key.desc", async () => {
    let gasCalled = false;
    let dispatchQueryUrl = "";
    const sbEnv: WorkerEnv = {
      ...ENV,
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
    };
    const ownerJwt = "header." + btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })) + ".sig";

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("script.google.com")) {
        gasCalled = true;
        throw new Error("GAS should not be called during read actions");
      }
      if (url.includes("/auth/v1/user")) {
        return new Response(
          JSON.stringify({
            id: "u_owner",
            email: "owner@ayoahgo.com",
            app_metadata: { role: "owner", display_name: "Owner" }
          }),
          { status: 200 }
        );
      }
      if (url.includes("portal_sync_status")) {
        return new Response(JSON.stringify([{ last_synced_at: "2026-12-15T19:00:00Z" }]), { status: 200 });
      }
      if (url.includes("portal_snapshots?snapshot_key=eq.overview")) {
        return new Response(JSON.stringify([{ payload: { kpis: { totalCredit: 123456 } } }]), { status: 200 });
      }
      if (url.includes("portal_dispatch_payrolls")) {
        dispatchQueryUrl = url;
        return new Response(
          JSON.stringify([
            { payload: { periodKey: "2026-12", label: "December 2026", totals: { baseComp: 13442.84 } } },
            { payload: { periodKey: "2026-11", label: "November 2026", totals: { baseComp: 32163.23 } } }
          ]),
          { status: 200 }
        );
      }
      return new Response("[]", { status: 200 });
    };

    const ovRes = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", Authorization: `Bearer ${ownerJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "overview", payload: {}, forceRefresh: true })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const ovJson = (await ovRes.json()) as { ok: boolean; data: { kpis: { totalCredit: number } } };
    expect(ovJson.ok).toBe(true);
    expect(ovJson.data.kpis.totalCredit).toBe(123456);
    expect(gasCalled).toBe(false);

    const dpRes = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", Authorization: `Bearer ${ownerJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "dispatchPayroll", payload: {} })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const dpJson = (await dpRes.json()) as { ok: boolean; data: { periods: Array<{ periodKey: string }> } };
    expect(dpJson.ok).toBe(true);
    expect(dispatchQueryUrl).toContain("order=period_key.desc");
    expect(dpJson.data.periods[0].periodKey).toBe("2026-12");
  });

  it("signs & verifies V2 payslip share links and enforces strict driver role isolation", async () => {
    const sbEnv: WorkerEnv = {
      ...ENV,
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      SUPABASE_SYNC_URL: "https://proj.supabase.co/functions/v1/portal-sync",
      SUPABASE_SYNC_SECRET: "sync_secret_test_value_123"
    };

    const nowSec = Math.floor(Date.now() / 1000);
    const validTok = await signPayslipShareToken({ weekKey: "2026-12-06_wk", driverName: "Marcus Vance", exp: nowSec + 3600 }, sbEnv);
    const verified = await verifyPayslipShareToken(validTok, sbEnv, nowSec + 10);
    expect(verified?.driverName).toBe("Marcus Vance");

    // Tampered or expired tokens are rejected
    expect(await verifyPayslipShareToken(validTok + "tamper", sbEnv, nowSec + 10)).toBeNull();
    expect(await verifyPayslipShareToken(validTok, sbEnv, nowSec + 7200)).toBeNull();

    const driverJwt = "header." + btoa(JSON.stringify({ exp: nowSec + 3600 })) + ".sig";
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/auth/v1/user")) {
        return new Response(
          JSON.stringify({
            id: "u_drv",
            email: "marcus@driver.local",
            app_metadata: { role: "driver", display_name: "Marcus Vance", driver_name: "Marcus Vance" }
          }),
          { status: 200 }
        );
      }
      if (url.includes("/functions/v1/portal-sync")) {
        const body = JSON.parse(String(init?.body || "{}"));
        if (body.action === "get_driver_payslip") {
          return new Response(
            JSON.stringify({ ok: true, data: { driverName: "Marcus Vance", week: { weekKey: "2026-12-06_wk" }, summary: { driverBalance: 1200 } } }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
      }
      if (url.includes("portal_driver_payslips")) {
        return new Response(
          JSON.stringify([{ week_key: "2026-12-06_wk", payload: { driverName: "Marcus Vance", week: { weekKey: "2026-12-06_wk" }, summary: { driverBalance: 1200 } } }]),
          { status: 200 }
        );
      }
      return new Response("[]", { status: 200 });
    };

    // Public share link works without Bearer token
    const shareRes = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getSharedPayslip", payload: { token: validTok } })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const shareJson = (await shareRes.json()) as { ok: boolean; data: { driverName: string } };
    expect(shareJson.ok).toBe(true);
    expect(shareJson.data.driverName).toBe("Marcus Vance");

    // Driver account blocked from overview and listUsers
    const blockedOv = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", Authorization: `Bearer ${driverJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "overview", payload: {} })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const blockedOvJson = (await blockedOv.json()) as { ok: boolean; error: { code: string } };
    expect(blockedOvJson.ok).toBe(false);
    expect(blockedOvJson.error.code).toBe("FORBIDDEN");

    // Driver account allowed myPayslips
    const myRes = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", Authorization: `Bearer ${driverJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "myPayslips", payload: {} })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const myJson = (await myRes.json()) as { ok: boolean; data: { driverName: string } };
    expect(myJson.ok).toBe(true);
    expect(myJson.data.driverName).toBe("Marcus Vance");
  });

  it("signs & verifies portal invite tokens cleanly (rejects tampered or expired)", async () => {
    const sbEnv: WorkerEnv = {
      ...ENV,
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      SUPABASE_SYNC_URL: "https://proj.supabase.co/functions/v1/portal-sync",
      SUPABASE_SYNC_SECRET: "sync_secret_test_value_123"
    };

    const nowSec = Math.floor(Date.now() / 1000);
    const validInviteTok = await signInviteToken(
      { inviteId: "inv_abc_123", email: "new.ops@ayoahgo.com", exp: nowSec + 3600 },
      sbEnv
    );
    const verified = await verifyInviteToken(validInviteTok, sbEnv, nowSec + 10);
    expect(verified?.inviteId).toBe("inv_abc_123");
    expect(verified?.email).toBe("new.ops@ayoahgo.com");

    expect(await verifyInviteToken(validInviteTok + "tamper", sbEnv, nowSec + 10)).toBeNull();
    expect(await verifyInviteToken(validInviteTok, sbEnv, nowSec + 7200)).toBeNull();
  });

  it("renews sessions via refreshSession and computes live estimate weeks with available-funds loan cap", async () => {
    const sbEnv: WorkerEnv = {
      ...ENV,
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
    };
    const nextJwt = "header." + btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })) + ".sig2";

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/auth/v1/token?grant_type=refresh_token")) {
        return new Response(
          JSON.stringify({
            access_token: nextJwt,
            refresh_token: "rt_new_456",
            expires_in: 3600,
            user: {
              id: "u_ops",
              email: "ops@ayoahgo.com",
              app_metadata: { role: "ops", display_name: "Ops User" }
            }
          }),
          { status: 200 }
        );
      }
      if (url.includes("portal_sync_status")) {
        return new Response(JSON.stringify([{ last_synced_at: "2026-12-15T20:00:00Z" }]), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    };

    const refRes = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refreshSession", payload: { refreshToken: "rt_old_123" } })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const refJson = (await refRes.json()) as { ok: boolean; data: { token: string; refreshToken: string } };
    expect(refJson.ok).toBe(true);
    expect(refJson.data.token).toBe(nextJwt);
    expect(refJson.data.refreshToken).toBe("rt_new_456");

    // Verify Live In-Progress Estimate week grouping & loan available-funds cap
    const liveWeeks = buildLiveEstimateWeeks(
      "2026-12-06",
      [
        {
          month: { monthKey: "2026-12", label: "December 2026", year: 2026, month: 12, fileName: "Dec", modifiedTime: "" },
          availableMonths: [],
          drivers: ["Driver Alpha", "Driver Beta"],
          rows: [
            {
              isoDate: "2026-12-08",
              rawDateLabel: "Tue 08",
              driver: "Driver Alpha",
              grossFare: 520,
              hours: 10,
              driverAvgPerHour: 52,
              cph: 1.5,
              trips: 15,
              cash: 100,
              tolls: 20,
              creditDebit: 0,
              balance: 395,
              anomalies: []
            },
            {
              isoDate: "2026-12-08",
              rawDateLabel: "Tue 08",
              driver: "Driver Beta",
              grossFare: 110,
              hours: 4,
              driverAvgPerHour: 27.5,
              cph: 1,
              trips: 4,
              cash: 50,
              tolls: 10,
              creditDebit: 0,
              balance: 50,
              anomalies: []
            }
          ],
          driverSummaries: [],
          totals: { grossFare: 630, hours: 14, trips: 19, cash: 150, tolls: 30, creditDebit: 0, balance: 445, fleetCommission: 35, anomalyCount: 0 }
        }
      ],
      {
        refSaturday: "2026-12-13",
        loans: [
          {
            loanId: "L1",
            driverName: "Driver Alpha",
            loanDate: "2026-11-01",
            totalLoan: 1000,
            weeklyInstallment: 150,
            paidSoFar: 300,
            lastPaymentDate: "2026-12-06",
            lastPaymentAmount: 150,
            remainingBalance: 700,
            repaymentPct: 30,
            status: "active",
            eligibleNextSaturday: true
          },
          {
            loanId: "L2",
            driverName: "Driver Beta",
            loanDate: "2026-11-01",
            totalLoan: 500,
            weeklyInstallment: 200,
            paidSoFar: 100,
            lastPaymentDate: "2026-12-06",
            lastPaymentAmount: 100,
            remainingBalance: 400,
            repaymentPct: 20,
            status: "active",
            eligibleNextSaturday: true
          }
        ],
        loanSummary: { totalIssued: 1500, totalPaid: 400, totalOutstanding: 1100, activeCount: 2, paidOffCount: 0 },
        promos: [
          { driverName: "Driver Alpha", startDate: "2026-12-01", payments: ["2026-12-06", null, null, null], paymentsUsed: 1, promoStatus: "ACTIVE_PROMO_95", activeRate: 0.95, isTiered: false, missingStartDate: false }
        ],
        promoSummary: { totalDrivers: 2, activePromoCount: 1, standardCount: 1, tieredCount: 0, missingStartDateCount: 0 }
      }
    );

    expect(liveWeeks.length).toBe(1);
    expect(liveWeeks[0].week.isLiveEstimate).toBe(true);
    expect(liveWeeks[0].week.weekKey).toBe("live_2026-12-13");
    const alpha = liveWeeks[0].settingsRows.find((r) => r.driverName === "Driver Alpha")!;
    const beta = liveWeeks[0].settingsRows.find((r) => r.driverName === "Driver Beta")!;
    // Alpha: (500*0.95 + 20) - 100 = 395 avail -> full 150 installment -> 245 balance
    expect(alpha.effectiveRate).toBe(0.95);
    expect(alpha.loanDeduction).toBe(150);
    expect(alpha.driverBalance).toBe(245);
    // Beta: (100*0.90 + 10) - 50 = 50 avail < 200 installment -> capped at 50 -> 0 balance
    expect(beta.effectiveRate).toBe(0.9);
    expect(beta.loanDeduction).toBe(50);
    expect(beta.driverBalance).toBe(0);
  });

  it("reconciles Overview KPI cards and trend series from deduplicated monthly docs so graph and KPIs always match", () => {
    // Stale / double-counted snapshot (simulating corrupted FleetRollupCache Dec 2026 = $38,939.85)
    const staleSnapshot: FleetOverviewResponse = {
      kpis: {
        totalCredit: 99999,
        cashCollected: 9999,
        driversTotalBalance: 80000,
        fleetCommission: 10000,
        totalTrips: 9999,
        totalHours: 9999,
        activeLoansOutstanding: 1200,
        activeLoansCount: 2,
        creditDeltaPct: 99,
        commissionDeltaPct: 99,
        tripsDeltaPct: 99
      },
      dailySeries: [
        { period: "2026-12-01", label: "12-01", totalCredit: 38939.85, cashCollected: 3855, driversTotalBalance: 31265.03, trips: 1508, hoursWorked: 1056.5, fleetCommission: 3819.82 }
      ],
      monthlySeries: [
        { period: "2026-12", label: "Dec 2026", totalCredit: 38939.85, cashCollected: 3855, driversTotalBalance: 31265.03, trips: 1508, hoursWorked: 1056.5, fleetCommission: 3819.82 }
      ],
      yearlySeries: [
        { period: "2026", label: "2026", totalCredit: 99999, cashCollected: 9999, driversTotalBalance: 80000, trips: 9999, hoursWorked: 9999, fleetCommission: 10000 }
      ],
      activeWeekSnapshot: null,
      freshness: {
        lastIndexedAt: "2027-01-01T18:20:14Z",
        monthsIndexed: 19,
        weeksIndexed: 49,
        latestDailyDate: "2026-12-31",
        activeMonthUpdatedAt: "2027-01-01T18:16:35Z",
        source: "incremental_daily_balance"
      }
    };

    const monthlyDocs: DailyBalanceMonthResponse[] = [
      {
        month: { monthKey: "2026-11", label: "November 2026", year: 2026, month: 11, fileName: "Nov", modifiedTime: "2026-12-01T00:00:00Z" },
        availableMonths: [],
        drivers: ["Driver A"],
        rows: [
          { isoDate: "2026-11-15", rawDateLabel: "Nov 15", driver: "Driver A", grossFare: 1000, hours: 20, driverAvgPerHour: 50, cph: 2, trips: 40, cash: 100, tolls: 0, creditDebit: 0, balance: 800, anomalies: [] }
        ],
        driverSummaries: [],
        totals: { grossFare: 1000, hours: 20, trips: 40, cash: 100, tolls: 0, creditDebit: 0, balance: 800, fleetCommission: 100, anomalyCount: 0 }
      },
      // Duplicate older 2026-12 doc that should be ignored in favor of newer modifiedTime
      {
        month: { monthKey: "2026-12", label: "December 2026", year: 2026, month: 12, fileName: "Dec Old", modifiedTime: "2026-12-26T11:34:32Z" },
        availableMonths: [],
        drivers: ["Driver A"],
        rows: [
          { isoDate: "2026-12-10", rawDateLabel: "Dec 10", driver: "Driver A", grossFare: 9999, hours: 99, driverAvgPerHour: 101, cph: 1, trips: 99, cash: 0, tolls: 0, creditDebit: 0, balance: 9000, anomalies: [] }
        ],
        driverSummaries: [],
        totals: { grossFare: 9999, hours: 99, trips: 99, cash: 0, tolls: 0, creditDebit: 0, balance: 9000, fleetCommission: 999, anomalyCount: 0 }
      },
      {
        month: { monthKey: "2026-12", label: "December 2026", year: 2026, month: 12, fileName: "Dec New", modifiedTime: "2027-01-01T18:16:35Z" },
        availableMonths: [],
        drivers: ["Driver A", "Driver B"],
        rows: [
          { isoDate: "2026-12-10", rawDateLabel: "Dec 10", driver: "Driver A", grossFare: 800, hours: 16, driverAvgPerHour: 50, cph: 2, trips: 32, cash: 80, tolls: 0, creditDebit: 0, balance: 640, anomalies: [] },
          { isoDate: "2026-12-31", rawDateLabel: "Dec 31", driver: "Driver B", grossFare: 700, hours: 14, driverAvgPerHour: 50, cph: 2, trips: 28, cash: 70, tolls: 0, creditDebit: 0, balance: 560, anomalies: [] }
        ],
        driverSummaries: [],
        totals: { grossFare: 1500, hours: 30, trips: 60, cash: 150, tolls: 0, creditDebit: 0, balance: 1200, fleetCommission: 150, anomalyCount: 0 }
      },
      // Empty Jan 2027 sheet (Jan 1)
      {
        month: { monthKey: "2027-01", label: "January 2027", year: 2027, month: 1, fileName: "Jan", modifiedTime: "2026-12-31T19:25:21Z" },
        availableMonths: [],
        drivers: [],
        rows: [],
        driverSummaries: [],
        totals: { grossFare: 0, hours: 0, trips: 0, cash: 0, tolls: 0, creditDebit: 0, balance: 0, fleetCommission: 0, anomalyCount: 0 }
      }
    ];

    const lastMonth = computeOverviewForPeriod(staleSnapshot, monthlyDocs, "last_month");
    const decPoint = lastMonth.monthlySeries.find((p) => p.period === "2026-12")!;
    expect(lastMonth.periodLabel).toBe("December 2026");
    expect(lastMonth.kpis.totalCredit).toBe(1500);
    expect(decPoint.totalCredit).toBe(lastMonth.kpis.totalCredit);
    expect(decPoint.driversTotalBalance).toBe(lastMonth.kpis.driversTotalBalance);
    expect(decPoint.fleetCommission).toBe(lastMonth.kpis.fleetCommission);
    expect(decPoint.trips).toBe(lastMonth.kpis.totalTrips);
    expect(lastMonth.kpis.creditDeltaPct).toBe(50); // 1500 vs 1000
    expect(lastMonth.freshness.monthsIndexed).toBe(3); // deduplicated (Nov, Dec, Jan)
    expect(lastMonth.freshness.latestDailyDate).toBe("2026-12-31");

    const allTime = computeOverviewForPeriod(staleSnapshot, monthlyDocs, "all_time");
    const sumMonthlyCredit = allTime.monthlySeries.reduce((s, p) => s + p.totalCredit, 0);
    const sumYearlyCredit = allTime.yearlySeries.reduce((s, p) => s + p.totalCredit, 0);
    expect(allTime.kpis.totalCredit).toBe(2500);
    expect(sumMonthlyCredit).toBe(allTime.kpis.totalCredit);
    expect(sumYearlyCredit).toBe(allTime.kpis.totalCredit);
    expect(allTime.kpis.activeLoansOutstanding).toBe(1200); // preserved from snapshot

    const last30 = computeOverviewForPeriod(staleSnapshot, monthlyDocs, "last_30_days");
    const sumDaily30 = last30.dailySeries.slice(-30).reduce((s, p) => s + p.totalCredit, 0);
    expect(last30.kpis.totalCredit).toBe(sumDaily30);
  });

  it("sanitizes raw PostgREST/SQLSTATE 21000 sync errors instead of leaking technical JSON to users", async () => {
    const cleaned = sanitizeGatewayError(
      {
        code: "SYNC_ERROR",
        message:
          'Upsert portal_daily_months failed (500): {"code":"21000","details":null,"hint":"Ensure that no rows...","message":"ON CONFLICT DO UPDATE command cannot affect row a second time"}'
      },
      "SYNC_ERROR",
      "Sync couldn't finish right now. Please try refreshing again shortly. Your existing data is safe."
    );
    expect(cleaned.message).not.toContain("21000");
    expect(cleaned.message).not.toContain("ON CONFLICT");
    expect(cleaned.message).not.toContain("portal_daily_months");
    expect(cleaned.message).toContain("Your existing data is safe");

    // Clean short human errors pass through untouched
    const passthrough = sanitizeGatewayError(
      { code: "BAD_REQUEST", message: "Password must be at least 10 characters long." },
      "BAD_REQUEST",
      "Fallback"
    );
    expect(passthrough.message).toBe("Password must be at least 10 characters long.");

    // End-to-end syncSupabase action sanitizes raw upstream errors
    const sbEnv: WorkerEnv = {
      ...ENV,
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      SUPABASE_SYNC_URL: "https://proj.supabase.co/functions/v1/portal-sync",
      SUPABASE_SYNC_SECRET: "sync_secret_test_value_123"
    };
    const ownerJwt = "header." + btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })) + ".sig";
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/auth/v1/user")) {
        return new Response(
          JSON.stringify({ id: "u1", email: "owner@ayoahgo.com", app_metadata: { role: "owner", display_name: "Owner" } }),
          { status: 200 }
        );
      }
      if (url.includes("script.google.com")) {
        return new Response(JSON.stringify({ ok: true, data: { ingestPayload: { action: "ingest" }, summary: {} } }), { status: 200 });
      }
      if (url.includes("/functions/v1/portal-sync")) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: "SYNC_ERROR",
              message: 'Upsert portal_daily_months failed (500): {"code":"21000","message":"ON CONFLICT DO UPDATE"}'
            }
          }),
          { status: 500 }
        );
      }
      return new Response("[]", { status: 200 });
    };

    const syncRes = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", Authorization: `Bearer ${ownerJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "syncSupabase", payload: {} })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const syncJson = (await syncRes.json()) as { ok: boolean; error: { code: string; message: string } };
    expect(syncJson.ok).toBe(false);
    expect(syncJson.error.message).not.toContain("21000");
    expect(syncJson.error.message).not.toContain("portal_daily_months");
    expect(syncJson.error.message).toContain("Your existing data is safe");
  });

  it("dailyBalance returns fresh deduplicated availableMonths and drivers even when stored payload has duplicates", async () => {
    const sbEnv: WorkerEnv = {
      ...ENV,
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
    };
    const ownerJwt = "header." + btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })) + ".sig";

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/auth/v1/user")) {
        return new Response(
          JSON.stringify({ id: "u1", email: "owner@ayoahgo.com", app_metadata: { role: "owner", display_name: "Owner" } }),
          { status: 200 }
        );
      }
      if (url.includes("portal_sync_status")) {
        return new Response(JSON.stringify([{ last_synced_at: "2027-01-01T18:50:52Z" }]), { status: 200 });
      }
      if (url.includes("select=month_key,label,year,month,modified_time")) {
        return new Response(
          JSON.stringify([
            { month_key: "2027-01", label: "January 2027", year: 2027, month: 1, modified_time: "2026-12-31T19:25:21Z" },
            { month_key: "2026-12", label: "December 2026", year: 2026, month: 12, modified_time: "2027-01-01T18:16:35Z" },
            { month_key: "2026-12", label: "December 2026", year: 2026, month: 12, modified_time: "2026-12-26T11:34:32Z" }
          ]),
          { status: 200 }
        );
      }
      if (url.includes("portal_daily_months")) {
        return new Response(
          JSON.stringify([
            {
              synced_at: "2026-12-31T19:31:00Z",
              payload: {
                month: { monthKey: "2027-01", label: "January 2027", year: 2027, month: 1, fileName: "Jan", modifiedTime: "2026-12-31T19:25:21Z" },
                availableMonths: [
                  { monthKey: "2027-01", label: "January 2027", year: 2027, month: 1, fileName: "Jan", modifiedTime: "2026-12-31T19:25:21Z" },
                  { monthKey: "2026-12", label: "December 2026", year: 2026, month: 12, fileName: "Dec1", modifiedTime: "2027-01-01T18:16:35Z" },
                  { monthKey: "2026-12", label: "December 2026", year: 2026, month: 12, fileName: "Dec2", modifiedTime: "2026-12-26T11:34:32Z" }
                ],
                drivers: ["Driver A", "Driver A", "Driver B"],
                rows: [],
                driverSummaries: [],
                totals: { grossFare: 0, hours: 0, trips: 0, cash: 0, tolls: 0, creditDebit: 0, balance: 0, fleetCommission: 0, anomalyCount: 0 }
              }
            }
          ]),
          { status: 200 }
        );
      }
      return new Response("[]", { status: 200 });
    };

    const res = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", Authorization: `Bearer ${ownerJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "dailyBalance", payload: {} })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const json = (await res.json()) as { ok: boolean; data: DailyBalanceMonthResponse };
    expect(json.ok).toBe(true);
    expect(json.data.availableMonths.map((m) => m.monthKey)).toEqual(["2027-01", "2026-12"]);
    expect(json.data.drivers).toEqual(["Driver A", "Driver B"]);
  });

  it("syncSupabase calls private dispatch sync in parallel and ingests main payload before ingest_dispatch", async () => {
    const sbEnv: WorkerEnv = {
      ...ENV,
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      SUPABASE_SYNC_URL: "https://proj.supabase.co/functions/v1/portal-sync",
      SUPABASE_SYNC_SECRET: "sync_secret_test_value_123",
      DISPATCH_SYNC_EXEC_URL: "https://script.google.com/macros/s/PRIVATE_DISPATCH/exec",
      DISPATCH_SYNC_SECRET: "private_dispatch_secret_456"
    };
    const ownerJwt = "header." + btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })) + ".sig";
    const callOrder: string[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/auth/v1/user")) {
        return new Response(
          JSON.stringify({ id: "u1", email: "owner@ayoahgo.com", app_metadata: { role: "owner", display_name: "Owner" } }),
          { status: 200 }
        );
      }
      if (url.includes("PRIVATE_DISPATCH")) {
        callOrder.push("private_dispatch");
        const sent = JSON.parse(String(init?.body || "{}"));
        expect(sent.syncSecret).toBe("private_dispatch_secret_456");
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              fileUpdated: "2027-01-01T18:10:18.588Z",
              tabs: [
                {
                  monthKey: "2026-12",
                  label: "December 2026",
                  sheetName: "December 26",
                  employees: [{ name: "Muhammad", totalWT: 205, totalOT: 7.5, rate: 83.14, baseComp: 17667.44, isDR: false }]
                }
              ]
            }
          }),
          { status: 200 }
        );
      }
      if (url.includes("script.google.com")) {
        callOrder.push("main_gas");
        return new Response(
          JSON.stringify({ ok: true, data: { ingestPayload: { action: "ingest", snapshots: [] }, summary: { indexedMonths: 18 } } }),
          { status: 200 }
        );
      }
      if (url.includes("/functions/v1/portal-sync")) {
        const sent = JSON.parse(String(init?.body || "{}")) as { action: string };
        callOrder.push(`edge:${sent.action}`);
        return new Response(JSON.stringify({ ok: true, data: { syncedAt: "2027-01-01T19:20:00Z" } }), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    };

    const res = await handleWorkerRequest(
      new Request("https://proxy.example.com/", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", Authorization: `Bearer ${ownerJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "syncSupabase", payload: {} })
      }),
      sbEnv,
      { fetchFn: mockFetch }
    );
    const json = (await res.json()) as { ok: boolean; data: { dispatchSynced?: boolean } };
    expect(json.ok).toBe(true);
    expect(json.data.dispatchSynced).toBe(true);
    expect(callOrder.includes("main_gas")).toBe(true);
    expect(callOrder.includes("private_dispatch")).toBe(true);
    expect(callOrder.indexOf("edge:ingest")).toBeLessThan(callOrder.indexOf("edge:ingest_dispatch"));
  });

  it("computeOverviewForPeriod supports custom date ranges and single-day selection with prior-window deltas", () => {
    const baseSnapshot: FleetOverviewResponse = {
      kpis: {
        totalCredit: 0,
        cashCollected: 0,
        driversTotalBalance: 0,
        fleetCommission: 0,
        totalTrips: 0,
        totalHours: 0,
        activeLoansOutstanding: 0,
        activeLoansCount: 0,
        creditDeltaPct: null,
        commissionDeltaPct: null,
        tripsDeltaPct: null
      },
      dailySeries: [],
      monthlySeries: [],
      yearlySeries: [],
      activeWeekSnapshot: null,
      freshness: {
        lastIndexedAt: "2027-01-01T00:00:00Z",
        activeMonthUpdatedAt: "2027-01-01T00:00:00Z",
        monthsIndexed: 1,
        weeksIndexed: 1,
        latestDailyDate: "2026-12-04",
        source: "incremental_daily_balance"
      }
    };

    const decMonth: DailyBalanceMonthResponse = {
      month: {
        monthKey: "2026-12",
        label: "December 2026",
        year: 2026,
        month: 12,
        fileName: "December - Drivers Daily Balance",
        modifiedTime: "2026-12-05T00:00:00Z"
      },
      availableMonths: [],
      drivers: ["Driver A", "Driver B"],
      rows: [
        { isoDate: "2026-12-01", rawDateLabel: "Tue, 01", driver: "Driver A", grossFare: 100, hours: 5, driverAvgPerHour: 20, cph: 20, trips: 4, cash: 10, tolls: 0, creditDebit: 0, balance: 80, anomalies: [] },
        { isoDate: "2026-12-02", rawDateLabel: "Wed, 02", driver: "Driver B", grossFare: 200, hours: 8, driverAvgPerHour: 25, cph: 25, trips: 6, cash: 20, tolls: 0, creditDebit: 0, balance: 160, anomalies: [] },
        { isoDate: "2026-12-03", rawDateLabel: "Thu, 03", driver: "Driver A", grossFare: 300, hours: 10, driverAvgPerHour: 30, cph: 30, trips: 10, cash: 30, tolls: 0, creditDebit: 0, balance: 240, anomalies: [] },
        { isoDate: "2026-12-04", rawDateLabel: "Fri, 04", driver: "Driver B", grossFare: 150, hours: 5, driverAvgPerHour: 30, cph: 30, trips: 5, cash: 15, tolls: 0, creditDebit: 0, balance: 120, anomalies: [] }
      ],
      driverSummaries: [],
      totals: { grossFare: 750, hours: 28, trips: 25, cash: 75, tolls: 0, creditDebit: 0, balance: 600, fleetCommission: 75, anomalyCount: 0 }
    };

    // Multi-day range Dec 3–4 (gross 450) vs prior 2-day window Dec 1–2 (gross 300) => +50%
    const rangeRes = computeOverviewForPeriod(baseSnapshot, [decMonth], "custom", {
      startDate: "2026-12-03",
      endDate: "2026-12-04"
    });
    expect(rangeRes.period).toBe("custom");
    expect(rangeRes.periodLabel).toBe("Dec 3 – Dec 4, 2026");
    expect(rangeRes.customRange).toEqual({ startDate: "2026-12-03", endDate: "2026-12-04" });
    expect(rangeRes.kpis.totalCredit).toBe(450);
    expect(rangeRes.kpis.cashCollected).toBe(45);
    expect(rangeRes.kpis.driversTotalBalance).toBe(360);
    expect(rangeRes.kpis.fleetCommission).toBe(45);
    expect(rangeRes.kpis.totalTrips).toBe(15);
    expect(rangeRes.kpis.creditDeltaPct).toBe(50);
    expect(rangeRes.topDrivers?.[0].driverName).toBe("Driver A");

    // Single day Dec 2 (gross 200) vs prior 1-day window Dec 1 (gross 100) => +100%
    const singleRes = computeOverviewForPeriod(baseSnapshot, [decMonth], "custom", {
      startDate: "2026-12-02",
      endDate: "2026-12-02"
    });
    expect(singleRes.periodLabel).toBe("Dec 2, 2026");
    expect(singleRes.kpis.totalCredit).toBe(200);
    expect(singleRes.kpis.creditDeltaPct).toBe(100);
    expect(singleRes.topDrivers).toHaveLength(1);
  });

  it("buildDriverAliasResolver and computeOverviewForPeriod merge unique first names and middle-initial variants safely", () => {
    const mayDoc: DailyBalanceMonthResponse = {
      month: {
        monthKey: "2026-05",
        label: "May 2026",
        year: 2026,
        month: 5,
        fileName: "May",
        modifiedTime: "2026-06-01T00:00:00Z"
      },
      availableMonths: [],
      drivers: ["Alex", "Chris", "Aron"],
      rows: [
        { isoDate: "2026-05-01", rawDateLabel: "Fri, 01", driver: "Alex", grossFare: 200, hours: 8, driverAvgPerHour: 25, cph: 25, trips: 10, cash: 20, tolls: 0, creditDebit: 0, balance: 160, anomalies: [] },
        { isoDate: "2026-05-02", rawDateLabel: "Sat, 02", driver: "Chris", grossFare: 150, hours: 5, driverAvgPerHour: 30, cph: 30, trips: 5, cash: 10, tolls: 0, creditDebit: 0, balance: 120, anomalies: [] },
        { isoDate: "2026-05-03", rawDateLabel: "Sun, 03", driver: "Aron", grossFare: 100, hours: 4, driverAvgPerHour: 25, cph: 25, trips: 4, cash: 0, tolls: 0, creditDebit: 0, balance: 85, anomalies: [] }
      ],
      driverSummaries: [],
      totals: { grossFare: 450, hours: 17, trips: 19, cash: 30, tolls: 0, creditDebit: 0, balance: 365, fleetCommission: 55, anomalyCount: 0 }
    };

    const augDoc: DailyBalanceMonthResponse = {
      month: {
        monthKey: "2026-08",
        label: "August 2026",
        year: 2026,
        month: 8,
        fileName: "Aug",
        modifiedTime: "2026-09-01T00:00:00Z"
      },
      availableMonths: [],
      drivers: ["Alex Mercer", "Sam Rivera", "Sam K Rivera", "Chris Patel", "Chris Gomez", "Aaron Lee"],
      rows: [
        { isoDate: "2026-08-01", rawDateLabel: "Sat, 01", driver: "Alex Mercer", grossFare: 300, hours: 10, driverAvgPerHour: 30, cph: 30, trips: 15, cash: 30, tolls: 0, creditDebit: 0, balance: 240, anomalies: [] },
        { isoDate: "2026-08-02", rawDateLabel: "Sun, 02", driver: "Sam Rivera", grossFare: 120, hours: 4, driverAvgPerHour: 30, cph: 30, trips: 6, cash: 0, tolls: 0, creditDebit: 0, balance: 100, anomalies: [] },
        { isoDate: "2026-08-03", rawDateLabel: "Mon, 03", driver: "Sam Rivera", grossFare: 120, hours: 4, driverAvgPerHour: 30, cph: 30, trips: 6, cash: 0, tolls: 0, creditDebit: 0, balance: 100, anomalies: [] },
        { isoDate: "2026-08-04", rawDateLabel: "Tue, 04", driver: "Sam K Rivera", grossFare: 100, hours: 5, driverAvgPerHour: 20, cph: 20, trips: 4, cash: 10, tolls: 0, creditDebit: 0, balance: 80, anomalies: [] },
        { isoDate: "2026-08-05", rawDateLabel: "Wed, 05", driver: "Chris Patel", grossFare: 100, hours: 4, driverAvgPerHour: 25, cph: 25, trips: 4, cash: 0, tolls: 0, creditDebit: 0, balance: 85, anomalies: [] },
        { isoDate: "2026-08-06", rawDateLabel: "Thu, 06", driver: "Chris Gomez", grossFare: 100, hours: 4, driverAvgPerHour: 25, cph: 25, trips: 4, cash: 0, tolls: 0, creditDebit: 0, balance: 85, anomalies: [] },
        { isoDate: "2026-08-07", rawDateLabel: "Fri, 07", driver: "Aaron Lee", grossFare: 100, hours: 4, driverAvgPerHour: 25, cph: 25, trips: 4, cash: 0, tolls: 0, creditDebit: 0, balance: 85, anomalies: [] }
      ],
      driverSummaries: [],
      totals: { grossFare: 940, hours: 35, trips: 43, cash: 40, tolls: 0, creditDebit: 0, balance: 775, fleetCommission: 125, anomalyCount: 0 }
    };

    const resolver = buildDriverAliasResolver([mayDoc, augDoc]);
    expect(resolver.canonicalize("Alex")).toBe("Alex Mercer");
    expect(resolver.canonicalize("Alex Mercer")).toBe("Alex Mercer");
    expect(resolver.canonicalize("Sam K Rivera")).toBe("Sam Rivera");
    expect(resolver.canonicalize("Chris")).toBe("Chris");
    expect(resolver.canonicalize("Aron")).toBe("Aron");
    expect(resolver.getAliasesLower("Alex Mercer")).toEqual(new Set(["alex mercer", "alex"]));
    expect(resolver.getAliasesLower("Sam Rivera")).toEqual(new Set(["sam rivera", "sam k rivera"]));

    const baseSnapshot: FleetOverviewResponse = {
      kpis: {
        totalCredit: 0,
        cashCollected: 0,
        driversTotalBalance: 0,
        fleetCommission: 0,
        totalTrips: 0,
        totalHours: 0,
        activeLoansOutstanding: 0,
        activeLoansCount: 0,
        creditDeltaPct: null,
        commissionDeltaPct: null,
        tripsDeltaPct: null
      },
      dailySeries: [],
      monthlySeries: [],
      yearlySeries: [],
      activeWeekSnapshot: null,
      freshness: {
        lastIndexedAt: "2027-01-01T00:00:00Z",
        activeMonthUpdatedAt: "2027-01-01T00:00:00Z",
        monthsIndexed: 2,
        weeksIndexed: 1,
        latestDailyDate: "2026-08-07",
        source: "incremental_daily_balance"
      }
    };

    const ov = computeOverviewForPeriod(baseSnapshot, [mayDoc, augDoc], "all_time");
    const alex = ov.topDrivers?.find((d) => d.driverName === "Alex Mercer");
    const sam = ov.topDrivers?.find((d) => d.driverName === "Sam Rivera");
    expect(ov.topDrivers?.find((d) => d.driverName === "Alex")).toBeUndefined();
    expect(ov.topDrivers?.find((d) => d.driverName === "Sam K Rivera")).toBeUndefined();
    expect(alex).toMatchObject({ grossFare: 500, trips: 25, hours: 18, daysWorked: 2 });
    expect(alex?.avgPerHour).toBeCloseTo(27.78, 2);
    expect(alex?.balancePerHour).toBeCloseTo(22.22, 2);
    expect(sam).toMatchObject({ grossFare: 340, trips: 16, hours: 13, daysWorked: 3 });
  });
});
