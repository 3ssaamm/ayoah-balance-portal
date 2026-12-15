/**
 * Router.js
 * Unified Web App entrypoints (doGet / doPost), X-Proxy-Secret enforcement,
 * RBAC routing, and sanitized ApiEnvelope responses (never leaks stack traces or Sheet IDs).
 */

function _rCfg() {
  return typeof getPortalConfig === "function" ? { getPortalConfig: getPortalConfig, assertConfigKeys: assertConfigKeys, ADMIN_TABS: ADMIN_TABS } : require("./Config");
}
function _rAuth() {
  return typeof verifySessionToken === "function"
    ? {
        verifySessionToken: verifySessionToken,
        requireRole: requireRole,
        constantTimeEqual: constantTimeEqual,
        parseUsersGrid: parseUsersGrid,
        authenticateCredentials: authenticateCredentials,
        signSessionToken: signSessionToken,
        verifyPassword: verifyPassword,
        hashPassword: hashPassword,
        generateRandomHex: generateRandomHex,
        SESSION_TTL_SECONDS: SESSION_TTL_SECONDS
      }
    : require("./Auth");
}
function _rLock() {
  return typeof withScriptLock === "function"
    ? { withScriptLock: withScriptLock, getAdminSpreadsheet: getAdminSpreadsheet, appendAuditLog: appendAuditLog, getRecentAuditLogs: getRecentAuditLogs }
    : require("./LockAndAudit");
}

function _buildEnvelope(ok, data, error, meta) {
  return {
    ok: Boolean(ok),
    data: ok ? data : undefined,
    error: ok ? undefined : error,
    meta: {
      cached: Boolean(meta && meta.cached),
      generatedAt: (meta && meta.generatedAt) || new Date().toISOString(),
      env: (meta && meta.env) || "production",
      cacheKey: meta && meta.cacheKey ? meta.cacheKey : undefined
    }
  };
}

function _jsonResponse(envelope) {
  if (typeof ContentService !== "undefined") {
    return ContentService
      .createTextOutput(JSON.stringify(envelope))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return envelope;
}

/**
 * Pure request dispatcher testable in Node.js without Apps Script runtime globals.
 * @param {Object} requestBody { action, payload, token, proxySecret, forceRefresh }
 * @param {Object} deps Injectable { config, services, nowSec }
 */
function dispatchPortalRequest(requestBody, deps) {
  var cfg = (deps && deps.config) || _rCfg().getPortalConfig();
  var services = (deps && deps.services) || {};
  var nowSec = deps && typeof deps.nowSec === "number" ? deps.nowSec : undefined;
  var envMode = cfg.environmentMode || "production";

  var body = requestBody || {};
  var action = String(body.action || "").trim();
  var payload = body.payload || {};
  var forceRefresh = Boolean(body.forceRefresh);

  try {
    if (action === "health") {
      return _buildEnvelope(true, { status: "ok", env: envMode }, null, { env: envMode });
    }

    if (cfg.requireProxySecret) {
      if (!cfg.proxySecret || !_rAuth().constantTimeEqual(String(body.proxySecret || ""), cfg.proxySecret)) {
        var pErr = new Error("Unauthorized proxy origin.");
        pErr.code = "PROXY_FORBIDDEN";
        throw pErr;
      }
    }

    if (action === "login") {
      _rCfg().assertConfigKeys(cfg, ["portalAdminSheetId", "hmacSecret"]);
      var usersList = services.getUsersList ? services.getUsersList(cfg) : _loadUsersFromAdminSheet(cfg);
      var authResult = _rAuth().authenticateCredentials(payload.email, payload.password, usersList, cfg, nowSec);
      if (services.onLoginSuccess) {
        services.onLoginSuccess(cfg, authResult);
      } else {
        _recordLoginSuccess(cfg, authResult);
      }
      return _buildEnvelope(true, {
        token: authResult.token,
        expiresAt: authResult.expiresAt,
        user: authResult.user
      }, null, { env: envMode });
    }

    if (action === "demoLogin") {
      if (envMode !== "sandbox") {
        var dErr = new Error("Demo login is disabled in production mode.");
        dErr.code = "FORBIDDEN";
        throw dErr;
      }
      _rCfg().assertConfigKeys(cfg, ["hmacSecret"]);
      var demoUser = {
        userId: "sandbox_admin",
        email: "demo.ops@ayoah-sandbox.local",
        displayName: "AYOAH Demo Ops",
        role: "admin",
        env: "sandbox"
      };
      var demoToken = _rAuth().signSessionToken(demoUser, cfg.hmacSecret, _rAuth().SESSION_TTL_SECONDS, nowSec);
      return _buildEnvelope(true, {
        token: demoToken.token,
        expiresAt: demoToken.expiresAt,
        user: {
          userId: demoUser.userId,
          email: demoUser.email,
          displayName: demoUser.displayName,
          role: demoUser.role
        }
      }, null, { env: envMode });
    }

    // All remaining endpoints require a valid signed session token
    // (or double-secret verified Supabase gateway call for sync / V2 Dual-Write actions)
    _rCfg().assertConfigKeys(cfg, ["hmacSecret"]);
    var trustedGatewaySync = false;
    var trustedGatewayActions = ["syncSupabase", "refreshIndex", "commitDispatchPayroll"];
    if (!body.token && trustedGatewayActions.indexOf(action) !== -1 && cfg.supabaseSyncSecret && body.syncSecret) {
      if (_rAuth().constantTimeEqual(String(body.syncSecret || ""), cfg.supabaseSyncSecret) && body.trustedUser) {
        trustedGatewaySync = true;
      }
    }
    var session = trustedGatewaySync
      ? {
          sub: String(body.trustedUser.userId || "gateway_user"),
          email: String(body.trustedUser.email || "gateway@ayoahgo.com").toLowerCase(),
          name: String(body.trustedUser.displayName || "Portal User"),
          role: String(body.trustedUser.role || "ops").toLowerCase(),
          exp: Math.floor(Date.now() / 1000) + 300
        }
      : _rAuth().verifySessionToken(body.token, cfg.hmacSecret, nowSec);

    if (action === "me") {
      return _buildEnvelope(true, {
        user: {
          userId: session.sub,
          email: session.email,
          displayName: session.name,
          role: session.role
        },
        expiresAt: new Date(session.exp * 1000).toISOString()
      }, null, { env: envMode });
    }

    if (action === "changePassword") {
      if (envMode === "sandbox") {
        var sErr = new Error("Password updates are disabled in sandbox mode.");
        sErr.code = "FORBIDDEN";
        throw sErr;
      }
      _rCfg().assertConfigKeys(cfg, ["portalAdminSheetId", "hmacSecret"]);
      var currentPassword = String(payload.currentPassword || "");
      var newPassword = String(payload.newPassword || "");
      if (!currentPassword || newPassword.length < 10) {
        var lenErr = new Error("New password must be at least 10 characters long.");
        lenErr.code = "BAD_REQUEST";
        throw lenErr;
      }
      if (newPassword === currentPassword) {
        var sameErr = new Error("New password must differ from your current password.");
        sameErr.code = "BAD_REQUEST";
        throw sameErr;
      }

      var allUsers = services.getUsersList ? services.getUsersList(cfg) : _loadUsersFromAdminSheet(cfg);
      var targetUser = null;
      var targetEmail = String(session.email || "").trim().toLowerCase();
      for (var uIdx = 0; uIdx < allUsers.length; uIdx++) {
        if (allUsers[uIdx].email === targetEmail) {
          targetUser = allUsers[uIdx];
          break;
        }
      }
      if (!targetUser || !targetUser.isActive) {
        var uErr = new Error("Active portal user record not found.");
        uErr.code = "UNAUTHORIZED";
        throw uErr;
      }
      if (!_rAuth().verifyPassword(currentPassword, targetUser.passwordSalt, targetUser.passwordHash)) {
        var curErr = new Error("Current password is incorrect.");
        curErr.code = "INVALID_CREDENTIALS";
        throw curErr;
      }

      var newSalt = _rAuth().generateRandomHex(16);
      var newHash = _rAuth().hashPassword(newPassword, newSalt);
      if (services.updateUserPassword) {
        services.updateUserPassword(cfg, targetUser.rowIndex, newSalt, newHash);
      } else {
        _updateUserPasswordInAdminSheet(cfg, targetUser.rowIndex, newSalt, newHash);
      }

      _rLock().appendAuditLog(cfg, {
        email: targetUser.email,
        role: targetUser.role,
        action: "changePassword",
        status: "success",
        meta: "Password updated"
      });

      var reissued = _rAuth().signSessionToken({
        userId: targetUser.userId,
        email: targetUser.email,
        displayName: targetUser.displayName,
        role: targetUser.role,
        env: envMode
      }, cfg.hmacSecret, _rAuth().SESSION_TTL_SECONDS, nowSec);

      return _buildEnvelope(true, {
        token: reissued.token,
        expiresAt: reissued.expiresAt,
        user: {
          userId: targetUser.userId,
          email: targetUser.email,
          displayName: targetUser.displayName,
          role: targetUser.role
        }
      }, null, { env: envMode });
    }

    if (action === "overview") {
      _rAuth().requireRole(session, ["owner", "admin", "ops", "dispatcher"]);
      var overviewRes = services.getFleetOverview
        ? services.getFleetOverview(cfg, { forceRefresh: forceRefresh })
        : getFleetOverviewData(cfg, { forceRefresh: forceRefresh });
      return _buildEnvelope(true, overviewRes.data, null, { cached: overviewRes.cached, env: envMode, cacheKey: overviewRes.cacheKey });
    }

    if (action === "dailyMonths") {
      _rAuth().requireRole(session, ["owner", "admin", "ops", "dispatcher"]);
      var monthsRes = services.listDailyMonths
        ? services.listDailyMonths(cfg, { forceRefresh: forceRefresh })
        : listDailyBalanceMonths(cfg, { forceRefresh: forceRefresh });
      return _buildEnvelope(true, monthsRes.data, null, { cached: monthsRes.cached, env: envMode });
    }

    if (action === "dailyBalance") {
      _rAuth().requireRole(session, ["owner", "admin", "ops", "dispatcher"]);
      var dailyRes = services.getDailyBalanceMonth
        ? services.getDailyBalanceMonth(cfg, payload.monthKey, { forceRefresh: forceRefresh })
        : getDailyBalanceMonthData(cfg, payload.monthKey, { forceRefresh: forceRefresh });
      return _buildEnvelope(true, dailyRes.data, null, { cached: dailyRes.cached, env: envMode, cacheKey: dailyRes.cacheKey });
    }

    if (action === "payrollWeeks") {
      _rAuth().requireRole(session, ["owner", "admin", "ops"]);
      var weeksRes = services.listPayrollWeeks
        ? services.listPayrollWeeks(cfg, { forceRefresh: forceRefresh })
        : listPayrollWeeksData(cfg, { forceRefresh: forceRefresh });
      return _buildEnvelope(true, weeksRes.data, null, { cached: weeksRes.cached, env: envMode });
    }

    if (action === "payrollWeek") {
      _rAuth().requireRole(session, ["owner", "admin", "ops"]);
      var payRes = services.getWeeklyPayroll
        ? services.getWeeklyPayroll(cfg, payload.weekKey, { forceRefresh: forceRefresh })
        : getWeeklyPayrollData(cfg, payload.weekKey, { forceRefresh: forceRefresh });
      return _buildEnvelope(true, payRes.data, null, { cached: payRes.cached, env: envMode, cacheKey: payRes.cacheKey });
    }

    if (action === "driverPayslip") {
      _rAuth().requireRole(session, ["owner", "admin", "ops"]);
      var slipRes = services.getDriverPayslip
        ? services.getDriverPayslip(cfg, payload.weekKey, payload.driverName, { forceRefresh: forceRefresh })
        : getDriverPayslipData(cfg, payload.weekKey, payload.driverName, { forceRefresh: forceRefresh });
      return _buildEnvelope(true, slipRes.data, null, { cached: slipRes.cached, env: envMode });
    }

    if (action === "ledgers") {
      _rAuth().requireRole(session, ["owner", "admin", "ops"]);
      var ledgersRes = services.getLedgers
        ? services.getLedgers(cfg, { forceRefresh: forceRefresh })
        : getLedgersData(cfg, { forceRefresh: forceRefresh });
      return _buildEnvelope(true, ledgersRes.data, null, { cached: ledgersRes.cached, env: envMode, cacheKey: ledgersRes.cacheKey });
    }

    if (action === "systemHealth") {
      _rAuth().requireRole(session, ["owner", "admin"]);
      var healthRes = services.getSystemHealth
        ? services.getSystemHealth(cfg)
        : getSystemHealthData(cfg);
      return _buildEnvelope(true, healthRes, null, { cached: false, env: envMode });
    }

    if (action === "refreshIndex") {
      _rAuth().requireRole(session, ["owner", "admin"]);
      var rebuildRes = services.refreshIndex
        ? services.refreshIndex(cfg)
        : refreshPortalIndexAndCache(cfg);
      _rLock().appendAuditLog(cfg, {
        email: session.email,
        role: session.role,
        action: "refreshIndex",
        status: "success",
        meta: "Rebuilt DriveIndex & cleared cache"
      });
      return _buildEnvelope(true, rebuildRes, null, { cached: false, env: envMode });
    }

    if (action === "syncSupabase") {
      _rAuth().requireRole(session, ["owner", "admin", "ops"]);
      var syncSbRes = services.syncSupabase
        ? services.syncSupabase(cfg, payload)
        : syncPortalToSupabase(cfg, payload);
      return _buildEnvelope(true, syncSbRes, null, { cached: false, env: envMode });
    }

    if (action === "configureSupabaseSync") {
      _rAuth().requireRole(session, ["owner"]);
      var sbUrl = String(payload.supabaseSyncUrl || "").trim();
      var sbSecret = String(payload.supabaseSyncSecret || "").trim();
      if (!sbUrl || !sbSecret) {
        var cErr = new Error("supabaseSyncUrl and supabaseSyncSecret are required.");
        cErr.code = "BAD_REQUEST";
        throw cErr;
      }
      PropertiesService.getScriptProperties().setProperties({
        SUPABASE_SYNC_URL: sbUrl,
        SUPABASE_SYNC_SECRET: sbSecret
      });
      return _buildEnvelope(true, { configured: true }, null, { cached: false, env: envMode });
    }

    if (action === "configureWorkingTimeSheet") {
      _rAuth().requireRole(session, ["owner"]);
      var wtId = String(payload.workingTimeSpreadsheetId || "").trim();
      if (!wtId) {
        var wtErr = new Error("workingTimeSpreadsheetId is required.");
        wtErr.code = "BAD_REQUEST";
        throw wtErr;
      }
      PropertiesService.getScriptProperties().setProperty("WORKING_TIME_SPREADSHEET_ID", wtId);
      var accessOk = false;
      var sheetTitle = "";
      try {
        var ssWt = SpreadsheetApp.openById(wtId);
        sheetTitle = ssWt.getName();
        accessOk = true;
      } catch (e) {
        sheetTitle = e.message;
      }
      return _buildEnvelope(true, { configured: true, accessOk: accessOk, sheetTitle: sheetTitle }, null, { cached: false, env: envMode });
    }

    if (action === "commitDispatchPayroll") {
      _rAuth().requireRole(session, ["owner", "admin"]);
      var commitRes = services.commitDispatchPayroll
        ? services.commitDispatchPayroll(cfg, payload)
        : commitDispatchPayrollToSheet(cfg, payload);
      _rLock().appendAuditLog(cfg, {
        email: session.email,
        role: session.role,
        action: "commitDispatchPayroll",
        status: "success",
        meta: "Committed dispatch payroll: " + String(payload.sheetName || "")
      });
      return _buildEnvelope(true, commitRes, null, { cached: false, env: envMode });
    }

    var nfErr = new Error("Unsupported action: " + action);
    nfErr.code = "BAD_REQUEST";
    throw nfErr;
  } catch (err) {
    var code = err && err.code ? String(err.code) : "INTERNAL_ERROR";
    var safeMessage = err && err.message ? String(err.message) : "An unexpected error occurred.";
    if (code === "INTERNAL_ERROR") {
      if (typeof console !== "undefined" && console.error) {
        console.error("Portal API Error [" + action + "]:", err);
      }
      safeMessage = "Internal portal error. Check server logs.";
    }
    if (action === "login" && code === "INVALID_CREDENTIALS") {
      _rLock().appendAuditLog(cfg, {
        email: String(payload.email || "unknown"),
        role: "unknown",
        action: "login",
        status: "denied",
        meta: "Invalid credentials"
      });
    }
    return _buildEnvelope(false, null, { code: code, message: safeMessage }, { env: envMode });
  }
}

function _loadUsersFromAdminSheet(cfg) {
  var ss = _rLock().getAdminSpreadsheet(cfg);
  var sheet = ss.getSheetByName(_rCfg().ADMIN_TABS.USERS);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var grid = sheet.getRange(1, 1, sheet.getLastRow(), 9).getValues();
  return _rAuth().parseUsersGrid(grid);
}

function _updateUserPasswordInAdminSheet(cfg, rowIndex, newSalt, newHash) {
  if (!rowIndex || rowIndex < 2) {
    throw new Error("Invalid user row index for password update.");
  }
  _rLock().withScriptLock(function () {
    var ss = _rLock().getAdminSpreadsheet(cfg);
    var sheet = ss.getSheetByName(_rCfg().ADMIN_TABS.USERS);
    if (!sheet) {
      throw new Error("Portal Users sheet not found.");
    }
    sheet.getRange(rowIndex, 5, 1, 2).setValues([[newSalt, newHash]]);
  }, 10000);
}

function _recordLoginSuccess(cfg, authResult) {
  try {
    _rLock().withScriptLock(function () {
      var ss = _rLock().getAdminSpreadsheet(cfg);
      var sheet = ss.getSheetByName(_rCfg().ADMIN_TABS.USERS);
      if (sheet && authResult.rowIndex) {
        sheet.getRange(authResult.rowIndex, 9).setValue(new Date().toISOString());
      }
    }, 5000);
  } catch (e) {
    // Non-fatal
  }
  _rLock().appendAuditLog(cfg, {
    email: authResult.user.email,
    role: authResult.user.role,
    action: "login",
    status: "success",
    meta: "Signed in"
  });
}

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : "";
  if (action === "health") {
    return _jsonResponse(dispatchPortalRequest({ action: "health" }));
  }
  return _jsonResponse(_buildEnvelope(false, null, {
    code: "METHOD_NOT_ALLOWED",
    message: "Use POST JSON requests for portal API operations."
  }, {}));
}

function doPost(e) {
  var body = {};
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
    body = JSON.parse(raw);
  } catch (parseErr) {
    return _jsonResponse(_buildEnvelope(false, null, {
      code: "INVALID_JSON",
      message: "Request body must be valid JSON."
    }, {}));
  }
  return _jsonResponse(dispatchPortalRequest(body));
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    dispatchPortalRequest: dispatchPortalRequest,
    doGet: doGet,
    doPost: doPost
  };
}
