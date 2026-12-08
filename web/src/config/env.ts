import type { DataMode, EnvironmentMode } from "@shared/types/api";

const rawDataMode = String(import.meta.env.VITE_DATA_MODE || "mock").trim().toLowerCase();
const rawEnvMode = String(import.meta.env.VITE_ENV_MODE || (rawDataMode === "mock" ? "mock" : "sandbox"))
  .trim()
  .toLowerCase();

export const PORTAL_ENV = {
  dataMode: (rawDataMode === "proxy" || rawDataMode === "direct" ? rawDataMode : "mock") as DataMode,
  environmentMode: (
    rawEnvMode === "production" || rawEnvMode === "sandbox" ? rawEnvMode : "mock"
  ) as EnvironmentMode,
  apiBaseUrl: String(import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, ""),
  isDemoAllowed: rawDataMode === "mock" || rawEnvMode === "sandbox"
};
