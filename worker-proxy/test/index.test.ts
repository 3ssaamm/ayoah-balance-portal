import { describe, it, expect, beforeEach } from "vitest";
import { handleWorkerRequest, resetRateLimiterForTest, type WorkerEnv } from "../src/index";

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
});
