import type { ApiEnvelope, PortalAction } from "@shared/types/api";
import { PORTAL_ENV } from "../config/env";
import { handleMockRequest } from "./mockProvider";

let onUnauthorizedHandler: (() => void) | null = null;
let onSyncedAtHandler: ((iso: string) => void) | null = null;

export function registerUnauthorizedHandler(fn: () => void): void {
  onUnauthorizedHandler = fn;
}

export function registerSyncedAtHandler(fn: (iso: string) => void): void {
  onSyncedAtHandler = fn;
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

export async function callPortalApi<T>(
  action: PortalAction,
  payload: Record<string, unknown> = {},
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
        // Direct GAS fallback uses text/plain to avoid CORS preflight failures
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

  const envelope = (await response.json()) as ApiEnvelope<T>;
  if (!envelope.ok) {
    const code = envelope.error?.code || "API_ERROR";
    if (code === "UNAUTHORIZED" && onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
    throw new PortalApiError(code, envelope.error?.message || "Portal API request failed.");
  }

  notifySyncedAt(envelope);
  return envelope;
}
