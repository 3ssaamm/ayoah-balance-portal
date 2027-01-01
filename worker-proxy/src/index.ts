import { handleSupabaseAction, runScheduledSupabaseSync } from "./supabaseGateway";

export interface WorkerEnv {
  GAS_EXEC_URL: string;
  PROXY_SECRET: string;
  ALLOWED_ORIGINS: string;
  EDGE_CACHE_TTL_SEC?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SYNC_URL?: string;
  SUPABASE_SYNC_SECRET?: string;
  DISPATCH_SYNC_EXEC_URL?: string;
  DISPATCH_SYNC_SECRET?: string;
}

const CACHEABLE_ACTIONS = new Set([
  "overview",
  "dailyMonths",
  "dailyBalance",
  "payrollWeeks",
  "payrollWeek",
  "driverPayslip",
  "ledgers"
]);

const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const loginAttemptsByIp = new Map<string, number[]>();

export function resetRateLimiterForTest(): void {
  loginAttemptsByIp.clear();
}

function parseAllowedOrigins(raw: string): string[] {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function resolveCorsHeaders(origin: string | null, allowedOrigins: string[]): Record<string, string> {
  const normOrigin = origin ? origin.trim().replace(/\/+$/, "") : "";
  const isAllowed = Boolean(normOrigin && (allowedOrigins.includes("*") || allowedOrigins.includes(normOrigin)));

  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };

  if (isAllowed) {
    headers["Access-Control-Allow-Origin"] = normOrigin;
  }
  return headers;
}

function isLoginRateLimited(ip: string, nowMs: number): boolean {
  const history = (loginAttemptsByIp.get(ip) || []).filter((ts) => nowMs - ts < LOGIN_WINDOW_MS);
  if (history.length >= LOGIN_MAX_ATTEMPTS) {
    loginAttemptsByIp.set(ip, history);
    return true;
  }
  history.push(nowMs);
  loginAttemptsByIp.set(ip, history);
  return false;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function jsonError(status: number, code: string, message: string, corsHeaders: Record<string, string>): Response {
  return new Response(
    JSON.stringify({
      ok: false,
      error: { code, message },
      meta: { cached: false, generatedAt: new Date().toISOString(), env: "production" }
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ...corsHeaders
      }
    }
  );
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
  deps?: { cache?: Cache; fetchFn?: typeof fetch; nowMs?: number }
): Promise<Response> {
  const origin = request.headers.get("Origin");
  const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  const corsHeaders = resolveCorsHeaders(origin, allowedOrigins);

  if (origin && !corsHeaders["Access-Control-Allow-Origin"]) {
    return jsonError(403, "CORS_DENIED", "Origin not permitted.", { Vary: "Origin" });
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const fetchImpl = deps?.fetchFn || fetch;
  const edgeCache = deps?.cache ?? (typeof caches !== "undefined" ? (caches as unknown as { default: Cache }).default : undefined);
  const nowMs = deps?.nowMs ?? Date.now();
  const useSupabase = Boolean(String(env.SUPABASE_URL || "").trim() && String(env.SUPABASE_PUBLISHABLE_KEY || "").trim());

  if (request.method === "GET") {
    const url = new URL(request.url);
    if (url.searchParams.get("action") === "health") {
      if (useSupabase) {
        return handleSupabaseAction("health", {}, "", false, env, corsHeaders, fetchImpl);
      }
      const upstream = await fetchImpl(`${String(env.GAS_EXEC_URL || "").trim()}?action=health`, {
        method: "GET",
        redirect: "follow"
      });
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders }
      });
    }
    return jsonError(405, "METHOD_NOT_ALLOWED", "Use POST JSON requests.", corsHeaders);
  }

  if (request.method !== "POST") {
    return jsonError(405, "METHOD_NOT_ALLOWED", "Only GET ?action=health and POST are supported.", corsHeaders);
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.", corsHeaders);
  }

  const action = String(body.action || "").trim();
  if (!action) {
    return jsonError(400, "BAD_REQUEST", "Missing action field.", corsHeaders);
  }

  if (action === "login") {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (isLoginRateLimited(ip, nowMs)) {
      return jsonError(429, "RATE_LIMITED", "Too many login attempts. Please wait 5 minutes.", corsHeaders);
    }
  }

  const authHeader = request.headers.get("Authorization") || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : String(body.token || "");
  const forceRefresh = Boolean(body.forceRefresh);

  if (useSupabase) {
    return handleSupabaseAction(
      action,
      (body.payload as Record<string, unknown>) || {},
      bearerToken,
      forceRefresh,
      env,
      corsHeaders,
      fetchImpl
    );
  }

  const ttlSec = Math.max(30, parseInt(env.EDGE_CACHE_TTL_SEC || "180", 10) || 180);

  let cacheRequest: Request | null = null;
  if (edgeCache && CACHEABLE_ACTIONS.has(action) && bearerToken) {
    const keyMaterial = JSON.stringify({ action, payload: body.payload || {}, tokenHash: await sha256Hex(bearerToken) });
    const cacheHash = await sha256Hex(keyMaterial);
    cacheRequest = new Request(`https://portal-edge-cache.internal/${action}/${cacheHash}`, { method: "GET" });

    if (!forceRefresh) {
      const cachedResp = await edgeCache.match(cacheRequest);
      if (cachedResp) {
        const cloned = new Response(cachedResp.body, cachedResp);
        const outHeaders = new Headers(cloned.headers);
        Object.entries(corsHeaders).forEach(([k, v]) => outHeaders.set(k, v));
        outHeaders.set("X-Portal-Edge-Cache", "HIT");
        return new Response(cloned.body, { status: cloned.status, headers: outHeaders });
      }
    }
  }

  const upstreamBody = {
    action,
    payload: body.payload || {},
    token: bearerToken || undefined,
    forceRefresh,
    proxySecret: String(env.PROXY_SECRET || "").trim()
  };

  const upstreamResp = await fetchImpl(String(env.GAS_EXEC_URL || "").trim(), {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(upstreamBody),
    redirect: "follow"
  });

  const rawText = await upstreamResp.text();
  let parsedEnvelope: { ok?: boolean } | null = null;
  try {
    parsedEnvelope = JSON.parse(rawText);
  } catch {
    return jsonError(502, "UPSTREAM_INVALID", "Upstream Apps Script returned a non-JSON response.", corsHeaders);
  }

  const responseHeaders: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "X-Portal-Edge-Cache": "MISS",
    ...corsHeaders
  };

  if (cacheRequest && edgeCache && parsedEnvelope?.ok) {
    const toCache = new Response(rawText, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${ttlSec}`
      }
    });
    await edgeCache.put(cacheRequest, toCache);
  }

  return new Response(rawText, {
    status: upstreamResp.ok ? 200 : upstreamResp.status,
    headers: responseHeaders
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  },
  async scheduled(_event: unknown, env: WorkerEnv, ctx: { waitUntil: (promise: Promise<unknown>) => void }): Promise<void> {
    ctx.waitUntil(runScheduledSupabaseSync(env));
  }
};
