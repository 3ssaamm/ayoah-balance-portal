/**
 * Config.js
 * Central configuration loader reading strictly from PropertiesService.getScriptProperties().
 * Zero hardcoded Sheet IDs, Folder IDs, or secrets exist in source control.
 */

var PORTAL_CONFIG_KEYS = {
  MASTER_DB_ID: "MASTER_DB_ID",
  DAILY_BALANCE_BASE_FOLDER_ID: "DAILY_BALANCE_BASE_FOLDER_ID",
  WEEKLY_REPORTS_FOLDER_ID: "WEEKLY_REPORTS_FOLDER_ID",
  PORTAL_ADMIN_SHEET_ID: "PORTAL_ADMIN_SHEET_ID",
  HMAC_SECRET: "HMAC_SECRET",
  PROXY_SECRET: "PROXY_SECRET",
  REQUIRE_PROXY_SECRET: "REQUIRE_PROXY_SECRET",
  ENVIRONMENT_MODE: "ENVIRONMENT_MODE",
  TIERED_DRIVERS: "TIERED_DRIVERS",
  SUPABASE_SYNC_URL: "SUPABASE_SYNC_URL",
  SUPABASE_SYNC_SECRET: "SUPABASE_SYNC_SECRET",
  WORKING_TIME_SPREADSHEET_ID: "WORKING_TIME_SPREADSHEET_ID"
};

var ADMIN_TABS = {
  USERS: "Users",
  DRIVE_INDEX: "DriveIndex",
  FLEET_ROLLUP_CACHE: "FleetRollupCache",
  AUDIT_LOG: "AuditLog"
};

var PORTAL_TIMEZONE = "America/New_York";

/**
 * Loads and validates portal configuration from ScriptProperties (or injected map in tests).
 * @param {Object=} overrideProps Optional map used by unit tests.
 * @returns {Object} Validated config object.
 */
function getPortalConfig(overrideProps) {
  var raw = overrideProps;
  if (!raw) {
    if (typeof PropertiesService === "undefined") {
      throw new Error("PropertiesService is unavailable outside Apps Script without overrideProps.");
    }
    raw = PropertiesService.getScriptProperties().getProperties();
  }

  var envMode = String(raw.ENVIRONMENT_MODE || "production").trim().toLowerCase();
  if (envMode !== "production" && envMode !== "sandbox") {
    envMode = "production";
  }

  var tieredDrivers = ["Angel Yoy"];
  if (raw.TIERED_DRIVERS) {
    try {
      var parsed = JSON.parse(raw.TIERED_DRIVERS);
      if (Array.isArray(parsed)) {
        tieredDrivers = parsed.map(function (d) { return String(d || "").trim(); }).filter(Boolean);
      }
    } catch (e) {
      // Fallback to default tiered driver list
    }
  }

  var requireProxy = String(raw.REQUIRE_PROXY_SECRET || "true").trim().toLowerCase() !== "false";

  return {
    masterDbId: String(raw.MASTER_DB_ID || "").trim(),
    dailyBalanceBaseFolderId: String(raw.DAILY_BALANCE_BASE_FOLDER_ID || "").trim(),
    weeklyReportsFolderId: String(raw.WEEKLY_REPORTS_FOLDER_ID || "").trim(),
    portalAdminSheetId: String(raw.PORTAL_ADMIN_SHEET_ID || "").trim(),
    hmacSecret: String(raw.HMAC_SECRET || "").trim(),
    proxySecret: String(raw.PROXY_SECRET || "").trim(),
    requireProxySecret: requireProxy,
    environmentMode: envMode,
    tieredDrivers: tieredDrivers,
    supabaseSyncUrl: String(raw.SUPABASE_SYNC_URL || "").trim(),
    supabaseSyncSecret: String(raw.SUPABASE_SYNC_SECRET || "").trim(),
    workingTimeSpreadsheetId: String(raw.WORKING_TIME_SPREADSHEET_ID || "").trim(),
    timezone: PORTAL_TIMEZONE
  };
}

/**
 * Ensures required ScriptProperties exist before handling authenticated requests.
 * @param {Object} config Config returned by getPortalConfig().
 * @param {string[]} requiredKeys Logical property names on config.
 */
function assertConfigKeys(config, requiredKeys) {
  var missing = [];
  for (var i = 0; i < requiredKeys.length; i++) {
    var k = requiredKeys[i];
    if (!config[k]) {
      missing.push(k);
    }
  }
  if (missing.length > 0) {
    var err = new Error("Portal configuration incomplete. Missing: " + missing.join(", "));
    err.code = "CONFIG_INCOMPLETE";
    throw err;
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    PORTAL_CONFIG_KEYS: PORTAL_CONFIG_KEYS,
    ADMIN_TABS: ADMIN_TABS,
    PORTAL_TIMEZONE: PORTAL_TIMEZONE,
    getPortalConfig: getPortalConfig,
    assertConfigKeys: assertConfigKeys
  };
}
