import { handleWorkerRequest, type WorkerEnv } from "../../worker-proxy/src/index";

interface PagesFunctionContext {
  request: Request;
  env: Partial<WorkerEnv>;
}

/**
 * Same-origin Cloudflare Pages Function at `/api` so browsers on Pages or custom
 * domains never make cross-origin requests to `*.workers.dev`.
 */
export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  const requestOrigin = new URL(context.request.url).origin;
  const configuredOrigins = String(
    context.env.ALLOWED_ORIGINS ||
      "https://ayoah-balance-portal-prod.pages.dev,https://portal.ayoahtransportation.com,https://ops.ayoahtransportation.com,http://localhost:5173"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (!configuredOrigins.includes(requestOrigin)) {
    configuredOrigins.unshift(requestOrigin);
  }

  const effectiveEnv: WorkerEnv = {
    GAS_EXEC_URL: String(context.env.GAS_EXEC_URL || ""),
    PROXY_SECRET: String(context.env.PROXY_SECRET || ""),
    ALLOWED_ORIGINS: configuredOrigins.join(","),
    EDGE_CACHE_TTL_SEC: String(context.env.EDGE_CACHE_TTL_SEC || "180"),
    SUPABASE_URL: context.env.SUPABASE_URL ? String(context.env.SUPABASE_URL) : undefined,
    SUPABASE_PUBLISHABLE_KEY: context.env.SUPABASE_PUBLISHABLE_KEY ? String(context.env.SUPABASE_PUBLISHABLE_KEY) : undefined,
    SUPABASE_SYNC_URL: context.env.SUPABASE_SYNC_URL ? String(context.env.SUPABASE_SYNC_URL) : undefined,
    SUPABASE_SYNC_SECRET: context.env.SUPABASE_SYNC_SECRET ? String(context.env.SUPABASE_SYNC_SECRET) : undefined,
    DISPATCH_SYNC_EXEC_URL: context.env.DISPATCH_SYNC_EXEC_URL ? String(context.env.DISPATCH_SYNC_EXEC_URL) : undefined,
    DISPATCH_SYNC_SECRET: context.env.DISPATCH_SYNC_SECRET ? String(context.env.DISPATCH_SYNC_SECRET) : undefined
  };

  return handleWorkerRequest(context.request, effectiveEnv);
}
