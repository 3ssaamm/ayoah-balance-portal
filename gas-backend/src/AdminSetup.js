// Production v1 clean sync verified
/**
 * AdminSetup.js
 * One-time workspace bootstrap & user provisioning utilities run from the Apps Script Editor.
 * Never hardcodes passwords or secrets into source control.
 */

function bootstrapPortalAdmin(ownerEmail, ownerName, initialPassword, optionalIds) {
  if (!ownerEmail || !initialPassword) {
    throw new Error("Usage: bootstrapPortalAdmin('owner@ayoahgo.com', 'Owner Name', 'StrongPassword!')");
  }

  var props = PropertiesService.getScriptProperties();
  var adminSheetId = props.getProperty(PORTAL_CONFIG_KEYS.PORTAL_ADMIN_SHEET_ID);
  var ssAdmin;

  if (adminSheetId) {
    ssAdmin = SpreadsheetApp.openById(adminSheetId);
  } else {
    ssAdmin = SpreadsheetApp.create("AYOAH Balance Portal — _Portal_Admin");
    adminSheetId = ssAdmin.getId();
    props.setProperty(PORTAL_CONFIG_KEYS.PORTAL_ADMIN_SHEET_ID, adminSheetId);
  }

  _ensureAdminTabs(ssAdmin);

  if (!props.getProperty(PORTAL_CONFIG_KEYS.HMAC_SECRET)) {
    props.setProperty(PORTAL_CONFIG_KEYS.HMAC_SECRET, generateRandomHex(32));
  }
  if (!props.getProperty(PORTAL_CONFIG_KEYS.PROXY_SECRET)) {
    props.setProperty(PORTAL_CONFIG_KEYS.PROXY_SECRET, generateRandomHex(32));
  }
  if (!props.getProperty(PORTAL_CONFIG_KEYS.REQUIRE_PROXY_SECRET)) {
    props.setProperty(PORTAL_CONFIG_KEYS.REQUIRE_PROXY_SECRET, "true");
  }
  if (!props.getProperty(PORTAL_CONFIG_KEYS.ENVIRONMENT_MODE)) {
    props.setProperty(PORTAL_CONFIG_KEYS.ENVIRONMENT_MODE, "production");
  }
  if (!props.getProperty(PORTAL_CONFIG_KEYS.TIERED_DRIVERS)) {
    props.setProperty(PORTAL_CONFIG_KEYS.TIERED_DRIVERS, JSON.stringify(["Angel Yoy"]));
  }

  if (optionalIds) {
    if (optionalIds.masterDbId) props.setProperty(PORTAL_CONFIG_KEYS.MASTER_DB_ID, optionalIds.masterDbId);
    if (optionalIds.dailyBalanceBaseFolderId) props.setProperty(PORTAL_CONFIG_KEYS.DAILY_BALANCE_BASE_FOLDER_ID, optionalIds.dailyBalanceBaseFolderId);
    if (optionalIds.weeklyReportsFolderId) props.setProperty(PORTAL_CONFIG_KEYS.WEEKLY_REPORTS_FOLDER_ID, optionalIds.weeklyReportsFolderId);
  }

  addPortalUser(ownerEmail, ownerName || "AYOAH Owner", "owner", initialPassword);
  installPortalTriggers();

  Logger.log("=== AYOAH Balance-Portal Bootstrap Complete ===");
  Logger.log("_Portal_Admin Sheet ID: " + adminSheetId);
  Logger.log("HMAC_SECRET & PROXY_SECRET generated in ScriptProperties.");
  Logger.log("Next: Set MASTER_DB_ID, DAILY_BALANCE_BASE_FOLDER_ID, WEEKLY_REPORTS_FOLDER_ID in ScriptProperties (if not passed), then run scheduledPortalSync().");
  return { adminSheetId: adminSheetId };
}

function _ensureAdminTabs(ssAdmin) {
  var tabDefs = [
    {
      name: ADMIN_TABS.USERS,
      headers: ["user_id", "email", "display_name", "role", "password_salt", "password_hash", "is_active", "created_at", "last_login_at"]
    },
    {
      name: ADMIN_TABS.DRIVE_INDEX,
      headers: ["kind", "key", "label", "file_id", "period_start", "period_end", "modified_time", "indexed_at"]
    },
    {
      name: ADMIN_TABS.FLEET_ROLLUP_CACHE,
      headers: ["month_key", "file_id", "modified_time", "iso_date", "total_credit", "cash_collected", "drivers_balance", "trips", "hours_worked", "fleet_commission"]
    },
    {
      name: ADMIN_TABS.AUDIT_LOG,
      headers: ["Timestamp", "Email", "Role", "Action", "Status", "Meta"]
    }
  ];

  for (var i = 0; i < tabDefs.length; i++) {
    var def = tabDefs[i];
    var sheet = ssAdmin.getSheetByName(def.name);
    if (!sheet) {
      sheet = ssAdmin.insertSheet(def.name);
    }
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, def.headers.length).setValues([def.headers]).setFontWeight("bold").setBackground("#2C333B").setFontColor("#D4AF37");
      sheet.setFrozenRows(1);
    }
  }

  var defaultSheet = ssAdmin.getSheetByName("Sheet1");
  if (defaultSheet && ssAdmin.getSheets().length > 1) {
    ssAdmin.deleteSheet(defaultSheet);
  }
}

function addPortalUser(email, displayName, role, password) {
  var normEmail = String(email || "").trim().toLowerCase();
  var normRole = String(role || "ops").trim().toLowerCase();
  if (ALLOWED_PORTAL_ROLES.indexOf(normRole) === -1) {
    throw new Error("Invalid role '" + normRole + "'. Allowed: " + ALLOWED_PORTAL_ROLES.join(", "));
  }
  var cfg = getPortalConfig();
  assertConfigKeys(cfg, ["portalAdminSheetId"]);

  return withScriptLock(function () {
    var ssAdmin = getAdminSpreadsheet(cfg);
    var sheet = ssAdmin.getSheetByName(ADMIN_TABS.USERS);
    var salt = generateRandomHex(16);
    var hash = hashPassword(password, salt);
    var nowIso = new Date().toISOString();

    var existingRow = -1;
    var existingUserId = "usr_" + generateRandomHex(6);
    if (sheet.getLastRow() >= 2) {
      var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 9).getValues();
      for (var i = 0; i < data.length; i++) {
        if (String(data[i][1] || "").trim().toLowerCase() === normEmail) {
          existingRow = i + 2;
          existingUserId = String(data[i][0] || existingUserId);
          break;
        }
      }
    }

    var rowValues = [existingUserId, normEmail, String(displayName || normEmail).trim(), normRole, salt, hash, true, nowIso, ""];
    if (existingRow > -1) {
      sheet.getRange(existingRow, 1, 1, 9).setValues([rowValues]);
    } else {
      sheet.appendRow(rowValues);
    }
    return { userId: existingUserId, email: normEmail, role: normRole };
  }, 10000);
}

function installPortalTriggers() {
  var fnName = "scheduledPortalSync";
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === fnName) {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger(fnName).timeBased().everyMinutes(15).create();
}

function scheduledPortalSync() {
  var cfg = getPortalConfig();
  return refreshPortalIndexAndCache(cfg, false);
}
