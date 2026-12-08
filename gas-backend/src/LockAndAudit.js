/**
 * LockAndAudit.js
 * ScriptLock concurrency guard and append-only _Portal_Admin AuditLog writer.
 * Read-only v1 never writes to AYOAH financial sheets; all portal state writes target _Portal_Admin only.
 */

function _lockCfg() {
  return typeof ADMIN_TABS !== "undefined" ? { ADMIN_TABS: ADMIN_TABS } : require("./Config");
}

/**
 * Executes a callback while holding LockService.getScriptLock().
 * Safely falls back to direct execution in Node test environments without LockService.
 * @param {Function} fn Callback to execute under lock.
 * @param {number=} timeoutMs Lock acquisition timeout (default 10000ms).
 * @returns {*} Return value of fn().
 */
function withScriptLock(fn, timeoutMs) {
  var waitMs = typeof timeoutMs === "number" ? timeoutMs : 10000;
  if (typeof LockService === "undefined") {
    return fn();
  }
  var lock = LockService.getScriptLock();
  var acquired = lock.tryLock(waitMs);
  if (!acquired) {
    var err = new Error("Portal is currently busy processing another admin operation. Please retry shortly.");
    err.code = "LOCK_TIMEOUT";
    throw err;
  }
  try {
    return fn();
  } finally {
    try {
      lock.releaseLock();
    } catch (e) {
      // Ignore release errors if lock already expired
    }
  }
}

/**
 * Opens the _Portal_Admin spreadsheet safely.
 * @param {Object} config Portal config.
 * @returns {GoogleAppsScript.Spreadsheet.Spreadsheet}
 */
function getAdminSpreadsheet(config) {
  if (!config || !config.portalAdminSheetId) {
    var err = new Error("PORTAL_ADMIN_SHEET_ID is not configured.");
    err.code = "CONFIG_INCOMPLETE";
    throw err;
  }
  return SpreadsheetApp.openById(config.portalAdminSheetId);
}

/**
 * Appends a single audit record into _Portal_Admin -> AuditLog under ScriptLock.
 * Never throws out to caller if logging fails during an error response.
 * @param {Object} config Portal config.
 * @param {Object} entry { email, role, action, status, meta }
 */
function appendAuditLog(config, entry) {
  try {
    if (typeof SpreadsheetApp === "undefined" || !config || !config.portalAdminSheetId) {
      return;
    }
    withScriptLock(function () {
      var ss = getAdminSpreadsheet(config);
      var sheet = ss.getSheetByName(_lockCfg().ADMIN_TABS.AUDIT_LOG);
      if (!sheet) {
        sheet = ss.insertSheet(_lockCfg().ADMIN_TABS.AUDIT_LOG);
        sheet.getRange(1, 1, 1, 6).setValues([["Timestamp", "Email", "Role", "Action", "Status", "Meta"]]);
        sheet.getRange(1, 1, 1, 6).setFontWeight("bold");
      }
      var row = [
        new Date().toISOString(),
        String(entry.email || "anonymous"),
        String(entry.role || "unknown"),
        String(entry.action || "unknown"),
        String(entry.status || "success"),
        String(entry.meta || "").slice(0, 500)
      ];
      sheet.appendRow(row);
    }, 8000);
  } catch (e) {
    if (typeof console !== "undefined" && console.warn) {
      console.warn("AuditLog append skipped: " + e.message);
    }
  }
}

/**
 * Reads recent audit entries from _Portal_Admin -> AuditLog (newest first).
 * @param {Object} ssAdmin Opened _Portal_Admin spreadsheet.
 * @param {number=} limit Maximum rows to return (default 50).
 * @returns {Array<Object>}
 */
function getRecentAuditLogs(ssAdmin, limit) {
  var maxRows = typeof limit === "number" ? limit : 50;
  if (!ssAdmin) return [];
  var sheet = ssAdmin.getSheetByName(_lockCfg().ADMIN_TABS.AUDIT_LOG);
  if (!sheet || sheet.getLastRow() < 2) return [];

  var totalRows = sheet.getLastRow() - 1;
  var startRow = Math.max(2, sheet.getLastRow() - maxRows + 1);
  var count = sheet.getLastRow() - startRow + 1;
  var values = sheet.getRange(startRow, 1, count, 6).getValues();
  var out = [];

  for (var i = values.length - 1; i >= 0; i--) {
    var r = values[i];
    out.push({
      timestamp: r[0] instanceof Date ? r[0].toISOString() : String(r[0] || ""),
      email: String(r[1] || "anonymous"),
      role: String(r[2] || "unknown"),
      action: String(r[3] || ""),
      status: String(r[4] || "success"),
      meta: String(r[5] || "")
    });
  }
  return out;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    withScriptLock: withScriptLock,
    getAdminSpreadsheet: getAdminSpreadsheet,
    appendAuditLog: appendAuditLog,
    getRecentAuditLogs: getRecentAuditLogs
  };
}
