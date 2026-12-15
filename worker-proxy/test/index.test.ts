import { describe, it, expect, beforeEach } from "vitest";
import {
  handleWorkerRequest,
  resetRateLimiterForTest,
  type WorkerEnv
} from "../src/index";
import {
  signInviteToken,
  signPayslipShareToken,
  verifyInviteToken,
  verifyPayslipShareToken
} from "../src/supabaseGateway";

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
});
