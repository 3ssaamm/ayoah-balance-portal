/**
 * dispatch-sync/src/Code.js
 * Private read-only Apps Script owned exclusively by the Working Hours owner.
 * Reads Working Hours without sharing it with info@ayoahgo.com and returns parsed
 * monthly employee totals to the Cloudflare Worker for Supabase ingestion.
 * Zero hardcoded Sheet IDs or secrets exist in source control.
 */

var DS_MONTH_NAMES = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

function _dsRound2_(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function _dsConstantTimeEq_(a, b) {
  var sa = String(a || "");
  var sb = String(b || "");
  if (!sa || sa.length !== sb.length) return false;
  var diff = 0;
  for (var i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function _dsJsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function _dsFormatTabLabel_(sheetName) {
  var clean = String(sheetName || "").trim();
  if (/\s\d{2}$/.test(clean)) {
    return clean.replace(/\s(\d{2})$/, " 20$1");
  }
  return clean;
}

function normalizeSheetMonthKey(sheetName) {
  var clean = String(sheetName || "").trim();
  if (!clean) return null;
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;

  if (/\s\d{2}$/.test(clean)) {
    clean = clean.replace(/\s(\d{2})$/, " 20$1");
  }

  var match = clean.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b[^0-9]*(\d{4})/i);
  if (!match) {
    match = clean.match(/(\d{4})[^a-zA-Z]*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i);
    if (!match) return null;
    var yAlt = parseInt(match[1], 10);
    var mAlt = DS_MONTH_NAMES[String(match[2]).toLowerCase()];
    if (!yAlt || !mAlt) return null;
    return yAlt + "-" + (mAlt < 10 ? "0" + mAlt : String(mAlt));
  }

  var mNum = DS_MONTH_NAMES[String(match[1]).toLowerCase()];
  var yNum = parseInt(match[2], 10);
  if (!yNum || !mNum) return null;
  return yNum + "-" + (mNum < 10 ? "0" + mNum : String(mNum));
}

/**
 * Pure parser for a monthly Working Hours tab (matches gas-backend DispatchAnalyticsService.js).
 */
function parseWorkingTimeSheetTab(grid, sheetName) {
  if (!grid || grid.length < 3) return null;
  var headerRow = 0;
  var totalRow = -1;
  var rateRow = -1;
  var compRow = -1;

  for (var i = 0; i < grid.length; i++) {
    var firstCol = String(grid[i][0] || "").trim();
    var firstUpper = firstCol.toUpperCase();
    var firstLower = firstCol.toLowerCase();
    if (firstUpper === "TOTAL") totalRow = i;
    if (firstLower === "hour rate") rateRow = i;
    if (firstLower === "compensation") compRow = i;
  }

  var headers = grid[headerRow] || [];
  var mainLastCol = 0;
  for (var j = 0; j < headers.length; j++) {
    var hText = String(headers[j] || "").trim();
    if (hText.toUpperCase() === "MANAGEMENT SUMMARY" || /^PAYSLIP:/i.test(hText)) {
      break;
    }
    if (hText !== "") {
      mainLastCol = Math.max(mainLastCol, j + 1);
    }
  }

  var employees = [];
  var empMap = {};
  for (var c = 1; c < mainLastCol; c++) {
    var header = String(headers[c] || "").trim();
    if (!header) continue;
    var parts = header.split(/\s+/);
    var colType = String(parts.pop() || "").toUpperCase();
    var empName = parts.join(" ").trim();
    if (!empName || (colType !== "WT" && colType !== "OT" && colType !== "DR")) continue;

    if (!empMap[empName]) {
      empMap[empName] = {
        name: empName,
        wtCol: -1,
        otCol: -1,
        drCol: -1,
        totalWT: 0,
        totalOT: 0,
        rate: 0,
        baseComp: 0,
        isDR: false
      };
      employees.push(empMap[empName]);
    }
    if (colType === "WT") empMap[empName].wtCol = c;
    if (colType === "OT") empMap[empName].otCol = c;
    if (colType === "DR") empMap[empName].drCol = c;
  }

  if (employees.length === 0) return null;

  function _toNum_(val) {
    if (typeof val === "number") return isNaN(val) ? 0 : val;
    var cleaned = String(val || "").replace(/[^0-9.\-]/g, "");
    var n = Number(cleaned);
    return isNaN(n) ? 0 : n;
  }

  function _sumColFallback_(colIdx) {
    var s = 0;
    for (var r = headerRow + 1; r < grid.length; r++) {
      var lbl = String(grid[r][0] || "").trim().toLowerCase();
      if (lbl === "hour rate" || lbl === "compensation" || lbl === "total") break;
      s += _toNum_(grid[r][colIdx]);
    }
    return _dsRound2_(s);
  }

  var validEmployees = [];
  for (var k = 0; k < employees.length; k++) {
    var emp = employees[k];
    if (totalRow === -1) {
      if (emp.wtCol !== -1) {
        emp.totalWT = _sumColFallback_(emp.wtCol);
        emp.rate = rateRow !== -1 ? _dsRound2_(_toNum_(grid[rateRow][emp.wtCol])) : 0;
        emp.baseComp = compRow !== -1 ? _dsRound2_(_toNum_(grid[compRow][emp.wtCol])) : _dsRound2_(emp.totalWT * emp.rate);
      } else if (emp.drCol !== -1) {
        emp.totalWT = _sumColFallback_(emp.drCol);
        emp.rate = rateRow !== -1 ? _dsRound2_(_toNum_(grid[rateRow][emp.drCol])) : 0;
        emp.baseComp = compRow !== -1 ? _dsRound2_(_toNum_(grid[compRow][emp.drCol])) : _dsRound2_((emp.totalWT * 0.5) * emp.rate);
        emp.isDR = true;
      }
      if (emp.otCol !== -1) {
        emp.totalOT = _sumColFallback_(emp.otCol);
      }
    } else {
      if (emp.wtCol !== -1) {
        emp.totalWT = _dsRound2_(_toNum_(grid[totalRow][emp.wtCol]));
        emp.rate = rateRow !== -1 ? _dsRound2_(_toNum_(grid[rateRow][emp.wtCol])) : 0;
        emp.baseComp = compRow !== -1 ? _dsRound2_(_toNum_(grid[compRow][emp.wtCol])) : 0;
      } else if (emp.drCol !== -1) {
        emp.totalWT = _dsRound2_(_toNum_(grid[totalRow][emp.drCol]));
        emp.rate = rateRow !== -1 ? _dsRound2_(_toNum_(grid[rateRow][emp.drCol])) : 0;
        emp.baseComp = compRow !== -1 ? _dsRound2_(_toNum_(grid[compRow][emp.drCol])) : 0;
        emp.isDR = true;
      }
      if (emp.otCol !== -1) {
        emp.totalOT = _dsRound2_(_toNum_(grid[totalRow][emp.otCol]));
      }
    }

    if (emp.totalWT === 0 && emp.totalOT === 0 && emp.baseComp === 0) continue;
    validEmployees.push({
      name: emp.name,
      totalWT: emp.totalWT,
      totalOT: emp.totalOT,
      rate: emp.rate,
      baseComp: emp.baseComp,
      isDR: emp.isDR
    });
  }

  return {
    sheetName: sheetName,
    mainLastCol: mainLastCol,
    employees: validEmployees
  };
}

function doGet() {
  return _dsJsonResponse_({
    ok: true,
    data: {
      service: "ayoah-private-dispatch-sync",
      status: "ok"
    }
  });
}

function doPost(e) {
  try {
    var props = PropertiesService.getScriptProperties().getProperties();
    var workingTimeId = String(props.WORKING_TIME_SPREADSHEET_ID || "").trim();
    var expectedSecret = String(props.DISPATCH_SYNC_SECRET || "").trim();

    if (!workingTimeId || !expectedSecret) {
      return _dsJsonResponse_({
        ok: false,
        error: { code: "CONFIG_ERROR", message: "Private dispatch sync is not configured." }
      });
    }

    var body = {};
    try {
      body = JSON.parse((e && e.postData && e.postData.contents) ? e.postData.contents : "{}");
    } catch (parseErr) {
      return _dsJsonResponse_({
        ok: false,
        error: { code: "INVALID_JSON", message: "Malformed JSON request." }
      });
    }

    var incomingSecret = String(body.syncSecret || "").trim();
    if (!_dsConstantTimeEq_(incomingSecret, expectedSecret)) {
      return _dsJsonResponse_({
        ok: false,
        error: { code: "FORBIDDEN", message: "Unauthorized." }
      });
    }

    var fullBackfill = Boolean(body.fullBackfill);
    var maxRecentTabs = fullBackfill ? 0 : (Number(body.maxRecentTabs) > 0 ? Number(body.maxRecentTabs) : 3);

    var ssWt = SpreadsheetApp.openById(workingTimeId);
    var fileUpdated = null;
    try {
      fileUpdated = DriveApp.getFileById(workingTimeId).getLastUpdated().toISOString();
    } catch (driveErr) {
      fileUpdated = new Date().toISOString();
    }

    var sheets = ssWt.getSheets();
    var monthTabs = [];
    for (var s = 0; s < sheets.length; s++) {
      var sh = sheets[s];
      var sName = sh.getName();
      var mk = normalizeSheetMonthKey(sName);
      if (!mk) continue;
      monthTabs.push({ sh: sh, sheetName: sName, monthKey: mk });
    }

    monthTabs.sort(function (a, b) {
      return b.monthKey.localeCompare(a.monthKey);
    });

    var targets = maxRecentTabs > 0 ? monthTabs.slice(0, maxRecentTabs) : monthTabs;
    var tabsOut = [];
    for (var i = 0; i < targets.length; i++) {
      var target = targets[i];
      var lastRow = target.sh.getLastRow();
      var lastCol = target.sh.getLastColumn();
      if (lastRow < 3 || lastCol < 2) continue;
      var grid = target.sh.getRange(1, 1, lastRow, lastCol).getValues();
      var parsed = parseWorkingTimeSheetTab(grid, target.sheetName);
      if (!parsed || parsed.employees.length === 0) continue;
      tabsOut.push({
        monthKey: target.monthKey,
        label: _dsFormatTabLabel_(target.sheetName),
        sheetName: target.sheetName,
        employees: parsed.employees
      });
    }

    return _dsJsonResponse_({
      ok: true,
      data: {
        fileUpdated: fileUpdated,
        tabs: tabsOut
      }
    });
  } catch (err) {
    return _dsJsonResponse_({
      ok: false,
      error: { code: "DISPATCH_SYNC_ERROR", message: "Unable to read Working Hours spreadsheet." }
    });
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    normalizeSheetMonthKey: normalizeSheetMonthKey,
    parseWorkingTimeSheetTab: parseWorkingTimeSheetTab
  };
}
