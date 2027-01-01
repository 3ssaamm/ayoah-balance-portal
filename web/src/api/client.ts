import type { ApiEnvelope, PortalAction } from "@shared/types/api";
import { PORTAL_ENV } from "../config/env";
import { handleMockRequest } from "./mockProvider";

let onUnauthorizedHandler: (() => void) | null = null;
let onSyncedAtHandler: ((iso: string) => void) | null = null;
let tokenRefresher: (() => Promise<string | null>) | null = null;

const SWR_TTL_MS = 60_000;
const READ_CACHE_ACTIONS = new Set<PortalAction>([
  "overview",
  "dailyMonths",
  "dailyBalance",
  "payrollWeeks",
  "payrollWeek",
  "ledgers",
  "dispatchEfficiency",
  "dispatchPayroll",
  "myPayslips",
  "driverProfile",
  "searchIndex"
]);
const MUTATION_CLEAR_ACTIONS = new Set<PortalAction>([
  "syncSupabase",
  "refreshIndex",
  "invitePortalUser",
  "revokeInvite",
  "upsertPortalUser",
  "commitDispatchPayroll"
]);

interface CacheEntry {
  envelope: ApiEnvelope<unknown>;
  cachedAt: number;
}
const swrCache = new Map<string, CacheEntry>();

function cacheKeyFor(action: PortalAction, payload: Record<string, unknown>, token?: string | null): string {
  const tokTag = token ? token.slice(-12) : "anon";
  return `${action}::${tokTag}::${JSON.stringify(payload || {})}`;
}

export function invalidatePortalCache(): void {
  swrCache.clear();
}

export function getCachedPortalData<T>(
  action: PortalAction,
  payload: Record<string, unknown> = {},
  token?: string | null
): T | null {
  if (!READ_CACHE_ACTIONS.has(action)) return null;
  const hit = swrCache.get(cacheKeyFor(action, payload, token));
  return hit?.envelope?.ok ? (hit.envelope.data as T) : null;
}

export function registerUnauthorizedHandler(fn: () => void): void {
  onUnauthorizedHandler = fn;
}

export function registerSyncedAtHandler(fn: (iso: string) => void): void {
  onSyncedAtHandler = fn;
}

export function registerTokenRefresher(fn: (() => Promise<string | null>) | null): void {
  tokenRefresher = fn;
}

function notifySyncedAt(envelope: ApiEnvelope<unknown>): void {
  if (!onSyncedAtHandler || !envelope?.ok) return;
  const dataObj = (envelope.data || {}) as Record<string, unknown>;
  const freshness = (dataObj.freshness || {}) as Record<string, unknown>;
  const candidate =
    envelope.meta?.syncedAt ||
    (typeof freshness.lastIndexedAt === "string" ? freshness.lastIndexedAt : null) ||
    (typeof dataObj.syncedAt === "string" ? dataObj.syncedAt : null) ||
    (typeof dataObj.refreshedAt === "string" ? dataObj.refreshedAt : null);
  if (candidate) {
    onSyncedAtHandler(candidate);
  }
}

export class PortalApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function dispatchFetch<T>(
  action: PortalAction,
  payload: Record<string, unknown>,
  options?: { token?: string | null; forceRefresh?: boolean }
): Promise<ApiEnvelope<T>> {
  if (PORTAL_ENV.dataMode === "mock") {
    const res = await handleMockRequest<T>(action, payload);
    if (!res.ok) {
      throw new PortalApiError(res.error?.code || "API_ERROR", res.error?.message || "Request failed.");
    }
    notifySyncedAt(res);
    return res;
  }

  if (!PORTAL_ENV.apiBaseUrl) {
    throw new PortalApiError("CONFIG_ERROR", "VITE_API_BASE_URL is not configured.");
  }

  const isProxy = PORTAL_ENV.dataMode === "proxy";
  const headers: Record<string, string> = isProxy
    ? {
        "Content-Type": "application/json",
        ...(options?.token ? { Authorization: `Bearer ${options.token}` } : {})
      }
    : {
        "Content-Type": "text/plain;charset=utf-8"
      };

  const bodyPayload = {
    action,
    payload,
    forceRefresh: Boolean(options?.forceRefresh),
    ...(isProxy ? {} : { token: options?.token || undefined })
  };

  const response = await fetch(PORTAL_ENV.apiBaseUrl, {
    method: "POST",
    headers,
    body: JSON.stringify(bodyPayload)
  });

  let envelope: ApiEnvelope<T>;
  try {
    envelope = (await response.json()) as ApiEnvelope<T>;
  } catch {
    const status = response.status || 500;
    const code = status === 504 || status === 408 ? "TIMEOUT" : `HTTP_${status}`;
    throw new PortalApiError(code, `HTTP ${status}`);
  }

  if (!envelope || !envelope.ok) {
    const code =
      envelope?.error?.code ||
      (response.status === 401
        ? "UNAUTHORIZED"
        : response.status === 403
          ? "FORBIDDEN"
          : response.status === 504 || response.status === 408
            ? "TIMEOUT"
            : response.status >= 400
              ? `HTTP_${response.status}`
              : "API_ERROR");
    if (code === "UNAUTHORIZED") {
      if (tokenRefresher && action !== "refreshSession") {
        const freshToken = await tokenRefresher();
        if (freshToken) {
          return dispatchFetch<T>(action, payload, { ...options, token: freshToken });
        }
      }
      if (onUnauthorizedHandler) onUnauthorizedHandler();
    }
    throw new PortalApiError(code, envelope?.error?.message || `HTTP ${response.status || 500}`);
  }

  notifySyncedAt(envelope);
  return envelope;
}

export async function callPortalApi<T>(
  action: PortalAction,
  payload: Record<string, unknown> = {},
  options?: { token?: string | null; forceRefresh?: boolean; skipCache?: boolean }
): Promise<ApiEnvelope<T>> {
  if (MUTATION_CLEAR_ACTIONS.has(action)) {
    invalidatePortalCache();
  }

  const canCache =
    READ_CACHE_ACTIONS.has(action) &&
    !options?.forceRefresh &&
    !options?.skipCache;

  if (canCache) {
    const key = cacheKeyFor(action, payload, options?.token);
    const hit = swrCache.get(key);
    if (hit && Date.now() - hit.cachedAt < SWR_TTL_MS) {
      return hit.envelope as ApiEnvelope<T>;
    }
    const fresh = await dispatchFetch<T>(action, payload, options);
    swrCache.set(key, { envelope: fresh, cachedAt: Date.now() });
    return fresh;
  }

  const res = await dispatchFetch<T>(action, payload, options);
  if (READ_CACHE_ACTIONS.has(action) && res.ok) {
    swrCache.set(cacheKeyFor(action, payload, options?.token), {
      envelope: res,
      cachedAt: Date.now()
    });
  }
  return res;
}
