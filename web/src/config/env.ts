import type { DataMode, EnvironmentMode } from "@shared/types/api";

const host = typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "";
const isProductionHost =
  host === "ayoah-balance-portal-prod.pages.dev" ||
  host.endsWith(".ayoah-balance-portal-prod.pages.dev") ||
  host === "ayoahtransportation.com" ||
  host.endsWith(".ayoahtransportation.com");

const rawDataMode = String(import.meta.env.VITE_DATA_MODE || "mock").trim().toLowerCase();
const rawEnvMode = String(import.meta.env.VITE_ENV_MODE || (rawDataMode === "mock" ? "mock" : "sandbox"))
  .trim()
  .toLowerCase();
const rawApiBaseUrl = String(import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");

const resolvedDataMode: DataMode = isProductionHost
  ? "proxy"
  : rawDataMode === "proxy" || rawDataMode === "direct"
    ? rawDataMode
    : "mock";

const resolvedEnvMode: EnvironmentMode = isProductionHost
  ? "production"
  : rawEnvMode === "production" || rawEnvMode === "sandbox"
    ? rawEnvMode
    : "mock";

export const PORTAL_ENV = {
  dataMode: resolvedDataMode,
  environmentMode: resolvedEnvMode,
  apiBaseUrl: isProductionHost ? rawApiBaseUrl || "/api" : rawApiBaseUrl,
  isDemoAllowed: !isProductionHost && (resolvedDataMode === "mock" || resolvedEnvMode === "sandbox")
};
