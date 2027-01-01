/**
 * Cache.js
 * Chunked CacheService wrapper (defeats Apps Script's 100KB key ceiling) +
 * Incremental DriveIndex & FleetRollupCache manager (eliminates Total-Balance-Report dependency).
 */

function _cCfg() {
  return typeof ADMIN_TABS !== "undefined" ? { ADMIN_TABS: ADMIN_TABS, PORTAL_TIMEZONE: PORTAL_TIMEZONE } : require("./Config");
}
function _cLock() {
  return typeof withScriptLock === "function" ? { withScriptLock: withScriptLock, getAdminSpreadsheet: getAdminSpreadsheet } : require("./LockAndAudit");
}
function _cParse() {
  return typeof extractMonthAndYearFromFile === "function"
    ? {
        extractMonthAndYearFromFile: extractMonthAndYearFromFile,
        parseDailySummaryGrid: parseDailySummaryGrid,
        parseFlexibleDateObj: parseFlexibleDateObj,
        dateObjToIso: dateObjToIso,
        getSaturdayOfDateObj: getSaturdayOfDateObj,
        roundToTwo: roundToTwo
      }
    : require("./Parsers");
}

var DEFAULT_CHUNK_SIZE = 90000; // Safely below Apps Script 100KB CacheService per-key cap

function getCacheVersion(propsOverride) {
  if (propsOverride) return String(propsOverride.PORTAL_CACHE_VERSION || "v1");
  if (typeof PropertiesService === "undefined") return "v1";
  return PropertiesService.getScriptProperties().getProperty("PORTAL_CACHE_VERSION") || "v1";
}

function bumpCacheVersion(propsOverride) {
  var next = "v" + Date.now();
  if (propsOverride) {
    propsOverride.PORTAL_CACHE_VERSION = next;
    return next;
  }
  if (typeof PropertiesService !== "undefined") {
    PropertiesService.getScriptProperties().setProperty("PORTAL_CACHE_VERSION", next);
  }
  return next;
}

/**
 * Splits large JSON payloads across indexed CacheService keys when > chunkSize.
 */
function cachePutChunked(cache, key, valueObj, ttlSec, chunkSize) {
  if (!cache) return false;
  var ttl = typeof ttlSec === "number" ? ttlSec : 1800;
  var limit = typeof chunkSize === "number" ? chunkSize : DEFAULT_CHUNK_SIZE;
  var json = JSON.stringify(valueObj);

  if (json.length <= limit) {
    cache.put(key, JSON.stringify({ chunked: false, data: valueObj }), ttl);
    return true;
  }

  var chunks = [];
  for (var i = 0; i < json.length; i += limit) {
    chunks.push(json.slice(i, i + limit));
  }
  var batch = {};
  batch[key] = JSON.stringify({ chunked: true, count: chunks.length });
  for (var c = 0; c < chunks.length; c++) {
    batch[key + "__" + c] = chunks[c];
  }
  if (typeof cache.putAll === "function") {
    cache.putAll(batch, ttl);
  } else {
    var keys = Object.keys(batch);
    for (var k = 0; k < keys.length; k++) {
      cache.put(keys[k], batch[keys[k]], ttl);
    }
  }
  return true;
}

/**
 * Reads and reassembles chunked payloads from CacheService.
 */
function cacheGetChunked(cache, key) {
  if (!cache) return null;
  var raw = cache.get(key);
  if (!raw) return null;
  try {
    var manifest = JSON.parse(raw);
    if (!manifest.chunked) {
      return manifest.data;
    }
    var partKeys = [];
    for (var i = 0; i < manifest.count; i++) {
      partKeys.push(key + "__" + i);
    }
    var partsMap = typeof cache.getAll === "function" ? cache.getAll(partKeys) : null;
    var joined = "";
    for (var j = 0; j < partKeys.length; j++) {
      var chunk = partsMap ? partsMap[partKeys[j]] : cache.get(partKeys[j]);
      if (typeof chunk !== "string") return null; // Partial eviction -> cache miss
      joined += chunk;
    }
    return JSON.parse(joined);
  } catch (e) {
    return null;
  }
}

function getScriptCacheSafe() {
  if (typeof CacheService !== "undefined" && CacheService.getScriptCache) {
    return CacheService.getScriptCache();
  }
  return null;
}

function _cellToIsoDate(val, timeZone) {
  if (!val) return "";
  if (val instanceof Date && !isNaN(val.getTime())) {
    if (typeof Utilities !== "undefined" && Utilities.formatDate) {
      return Utilities.formatDate(val, timeZone || "America/New_York", "yyyy-MM-dd");
    }
    return val.toISOString().slice(0, 10);
  }
  return String(val).trim();
}

function _cellToMonthKey(val, timeZone) {
  if (!val) return "";
  if (val instanceof Date && !isNaN(val.getTime())) {
    if (typeof Utilities !== "undefined" && Utilities.formatDate) {
      return Utilities.formatDate(val, timeZone || "America/New_York", "yyyy-MM");
    }
    return val.toISOString().slice(0, 7);
  }
  return String(val).trim();
}

/**
 * Reads DriveIndex rows from _Portal_Admin -> DriveIndex.
 */
function readDriveIndex(ssAdmin) {
  var sheet = ssAdmin.getSheetByName(_cCfg().ADMIN_TABS.DRIVE_INDEX);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var adminTz = typeof ssAdmin.getSpreadsheetTimeZone === "function" ? ssAdmin.getSpreadsheetTimeZone() : "America/New_York";
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  return values.map(function (r) {
    var kind = String(r[0] || "").trim();
    var key = kind === "daily_month" ? _cellToMonthKey(r[1], adminTz) : String(r[1] || "").trim();
    return {
      kind: kind,
      key: key,
      label: String(r[2] || "").trim(),
      fileId: String(r[3] || "").trim(),
      periodStart: _cellToIsoDate(r[4], adminTz) || null,
      periodEnd: _cellToIsoDate(r[5], adminTz) || null,
      modifiedTime: r[6] instanceof Date ? r[6].toISOString() : String(r[6] || "").trim(),
      indexedAt: r[7] instanceof Date ? r[7].toISOString() : String(r[7] || "").trim()
    };
  }).filter(function (item) { return Boolean(item.fileId); });
}

/**
 * Reads cached daily fleet rollup rows from _Portal_Admin -> FleetRollupCache.
 */
function readFleetRollupCacheRows(ssAdmin) {
  var sheet = ssAdmin.getSheetByName(_cCfg().ADMIN_TABS.FLEET_ROLLUP_CACHE);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var adminTz = typeof ssAdmin.getSpreadsheetTimeZone === "function" ? ssAdmin.getSpreadsheetTimeZone() : "America/New_York";
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 10).getValues();
  return values.map(function (r) {
    return {
      monthKey: _cellToMonthKey(r[0], adminTz),
      fileId: String(r[1] || "").trim(),
      modifiedTime: r[2] instanceof Date ? r[2].toISOString() : String(r[2] || "").trim(),
      isoDate: _cellToIsoDate(r[3], adminTz),
      totalCredit: Number(r[4] || 0),
      cashCollected: Number(r[5] || 0),
      driversTotalBalance: Number(r[6] || 0),
      trips: Number(r[7] || 0),
      hoursWorked: Number(r[8] || 0),
      fleetCommission: r[9] === "" || r[9] === null ? null : Number(r[9])
    };
  }).filter(function (row) { return Boolean(row.isoDate); });
}

function _findSummarySheetInMonthlyFile(ss) {
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var n = sheets[i].getName().trim().toLowerCase();
    if (n === "summary" || n === "drivers daily balance") return sheets[i];
  }
  for (var j = 0; j < sheets.length; j++) {
    var n2 = sheets[j].getName().trim().toLowerCase();
    if (n2.indexOf("summary") !== -1 && n2.indexOf("weekly") === -1 && n2.indexOf("angel") === -1) {
      return sheets[j];
    }
  }
  return null;
}

function _scanDailyBalanceMonthsFromDrive(baseFolderId) {
  var discovered = [];
  var baseFolder = DriveApp.getFolderById(baseFolderId);

  function walkFolder(folder, parentName) {
    var folderName = folder.getName();
    var files = folder.getFilesByType(MimeType.GOOGLE_SHEETS);
    while (files.hasNext()) {
      var file = files.next();
      var meta = _cParse().extractMonthAndYearFromFile(file.getName(), folderName || parentName);
      if (meta) {
        discovered.push({
          kind: "daily_month",
          key: meta.monthKey,
          label: meta.label,
          fileId: file.getId(),
          fileName: file.getName(),
          periodStart: meta.monthKey + "-01",
          periodEnd: null,
          modifiedTime: file.getLastUpdated().toISOString()
        });
      }
    }
    var subFolders = folder.getFolders();
    while (subFolders.hasNext()) {
      walkFolder(subFolders.next(), folderName);
    }
  }

  walkFolder(baseFolder, "");
  discovered.sort(function (a, b) { return b.key.localeCompare(a.key); });
  return discovered;
}

function _extractWeeklyPeriodMeta(ss, file) {
  var payables = ss.getSheetByName("AYOAH GO Drivers — payables");
  if (!payables) {
    var sheets = ss.getSheets();
    for (var i = 0; i < sheets.length; i++) {
      var n = sheets[i].getName().toLowerCase();
      if (n.indexOf("payable") !== -1 || n.indexOf("ayoah") !== -1) {
        payables = sheets[i];
        break;
      }
    }
  }

  var startIso = null;
  var endIso = null;
  if (payables && payables.getLastRow() >= 1) {
    var topGrid = payables.getRange(1, 1, Math.min(8, payables.getLastRow()), Math.min(8, payables.getLastColumn())).getValues();
    for (var r = 0; r < topGrid.length; r++) {
      for (var c = 0; c < topGrid[r].length; c++) {
        var cellText = String(topGrid[r][c] || "");
        var match = cellText.match(/(\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4})\s*[\s\-\u2013\u2014to]+\s*(\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4})/i);
        if (match) {
          var s = _cParse().parseFlexibleDateObj(match[1]);
          var e = _cParse().parseFlexibleDateObj(match[2]);
          if (s && e) {
            startIso = _cParse().dateObjToIso(s);
            endIso = _cParse().dateObjToIso(e);
            break;
          }
        }
      }
      if (startIso) break;
    }
  }

  var modIso = file.getLastUpdated().toISOString();
  var satIso = null;
  if (endIso) {
    var endObj = _cParse().parseFlexibleDateObj(endIso);
    var dayOfWeek = endObj.getDay();
    var daysToSunday = (7 - dayOfWeek) % 7;
    var sat = new Date(endObj.getFullYear(), endObj.getMonth(), endObj.getDate() + daysToSunday + 6, 12, 0, 0, 0);
    satIso = _cParse().dateObjToIso(sat);
  }

  return {
    periodStart: startIso,
    periodEnd: endIso,
    saturdayStamp: satIso,
    label: startIso && endIso ? (startIso + " to " + endIso) : file.getName(),
    modifiedTime: modIso
  };
}

function _scanWeeklyReportsFromDrive(weeklyFolderId, existingWeeklyById, excludedFileIds) {
  var discovered = [];
  var folder = DriveApp.getFolderById(weeklyFolderId);
  var excluded = excludedFileIds || {};

  function walkWeekly(f) {
    var files = f.getFilesByType(MimeType.GOOGLE_SHEETS);
    while (files.hasNext()) {
      var file = files.next();
      var fileId = file.getId();
      if (excluded[fileId]) {
        continue;
      }
      var modIso = file.getLastUpdated().toISOString();
      var cached = existingWeeklyById[fileId];

      if (cached && cached.modifiedTime === modIso) {
        discovered.push(Object.assign({}, cached, { _changed: false }));
        continue;
      }

      var ss = SpreadsheetApp.openById(fileId);
      // Require weekly payroll structure; exclude Master Database (Settings + Loans)
      var hasPaySlip = Boolean(ss.getSheetByName("PaySlip"));
      var hasAdvances = Boolean(ss.getSheetByName("Advances"));
      var hasSettingsOnly = Boolean(ss.getSheetByName("Settings")) && !Boolean(ss.getSheetByName("Loans"));
      if (!hasPaySlip && !hasAdvances && !hasSettingsOnly) {
        continue;
      }
      var meta = _extractWeeklyPeriodMeta(ss, file);
      var key = (meta.periodEnd || modIso.slice(0, 10)) + "_" + fileId.slice(0, 6);
      discovered.push({
        kind: "weekly_payroll",
        key: key,
        label: meta.label,
        fileId: fileId,
        periodStart: meta.periodStart,
        periodEnd: meta.periodEnd,
        modifiedTime: modIso,
        _changed: true
      });
    }
    var sub = f.getFolders();
    while (sub.hasNext()) walkWeekly(sub.next());
  }

  walkWeekly(folder);
  discovered.sort(function (a, b) {
    var da = a.periodEnd || a.modifiedTime;
    var db = b.periodEnd || b.modifiedTime;
    return db.localeCompare(da);
  });
  return discovered;
}

function _parseIsoTimestampMs(iso) {
  if (!iso) return 0;
  var ms = Date.parse(String(iso));
  return isNaN(ms) ? 0 : ms;
}

function _looksLikeDuplicateCopyName(name) {
  return /^\s*copy\s+of\b|\bbackup\b|\(\d+\)\s*$/i.test(String(name || "").trim());
}

/**
 * Deduplicates DriveIndex entries by (kind, key), keeping the newest modifiedTime
 * (tie-breaking against "Copy of ..." / backup names) and recording masked warnings.
 */
function deduplicateIndexEntries(entries, warnings) {
  var list = Array.isArray(entries) ? entries : [];
  var byComposite = {};
  var order = [];

  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (!item || !item.key) continue;
    var kind = item.kind || "daily_month";
    var composite = kind + "::" + item.key;
    if (!byComposite[composite]) {
      byComposite[composite] = item;
      order.push(composite);
      continue;
    }

    var existing = byComposite[composite];
    var incMs = _parseIsoTimestampMs(item.modifiedTime);
    var exMs = _parseIsoTimestampMs(existing.modifiedTime);
    var incomingWins = false;
    if (incMs > exMs) {
      incomingWins = true;
    } else if (incMs === exMs) {
      var exLooksCopy = _looksLikeDuplicateCopyName(existing.fileName || existing.label);
      var incLooksCopy = _looksLikeDuplicateCopyName(item.fileName || item.label);
      if (exLooksCopy && !incLooksCopy) {
        incomingWins = true;
      }
    }

    var winner = incomingWins ? item : existing;
    var loser = incomingWins ? existing : item;
    byComposite[composite] = winner;

    if (Array.isArray(warnings) && winner.fileId !== loser.fileId) {
      var winMask = "..." + String(winner.fileId || "").slice(-6);
      var loseMask = "..." + String(loser.fileId || "").slice(-6);
      warnings.push(
        "Duplicate " + kind + " skipped for " + winner.key + " (kept " + winMask + ", skipped " + loseMask + ")"
      );
    }
  }

  var out = [];
  for (var k = 0; k < order.length; k++) {
    out.push(byComposite[order[k]]);
  }
  return out;
}

/**
 * Deduplicates FleetRollupCache rows so duplicate files or repeated isoDates can never double-count.
 * When activeMonthFileIds is provided ({ [monthKey]: winningFileId }), rows belonging to superseded
 * or removed files are purged automatically.
 */
function deduplicateRollupRows(rows, activeMonthFileIds) {
  var list = Array.isArray(rows) ? rows : [];
  var byDate = {};

  for (var i = 0; i < list.length; i++) {
    var row = list[i];
    if (!row || !row.isoDate) continue;
    if (activeMonthFileIds) {
      var expectedFileId = activeMonthFileIds[row.monthKey];
      if (!expectedFileId) continue;
      if (row.fileId && row.fileId !== expectedFileId) continue;
    }

    var existing = byDate[row.isoDate];
    if (!existing) {
      byDate[row.isoDate] = row;
      continue;
    }

    var dateMonth = String(row.isoDate).slice(0, 7);
    var incMatchesMonth = row.monthKey === dateMonth;
    var exMatchesMonth = existing.monthKey === dateMonth;
    if (incMatchesMonth && !exMatchesMonth) {
      byDate[row.isoDate] = row;
    } else if (incMatchesMonth === exMatchesMonth) {
      if (_parseIsoTimestampMs(row.modifiedTime) >= _parseIsoTimestampMs(existing.modifiedTime)) {
        byDate[row.isoDate] = row;
      }
    }
  }

  var dates = Object.keys(byDate).sort();
  var out = [];
  for (var d = 0; d < dates.length; d++) {
    out.push(byDate[dates[d]]);
  }
  return out;
}

/**
 * Pure helper computing which monthly files need re-parsing vs keeping cached rollup rows.
 */
function planIncrementalRollupSync(discoveredMonths, existingRollupRows, forceFullRebuild, existingIndexByKey) {
  var dedupedMonths = deduplicateIndexEntries(discoveredMonths);
  var byMonth = {};
  for (var i = 0; i < existingRollupRows.length; i++) {
    var r = existingRollupRows[i];
    if (!byMonth[r.monthKey]) byMonth[r.monthKey] = [];
    byMonth[r.monthKey].push(r);
  }

  var unchangedRows = [];
  var monthsToParse = [];

  for (var m = 0; m < dedupedMonths.length; m++) {
    var dm = dedupedMonths[m];
    var cachedRows = byMonth[dm.key] || [];
    var allCachedConsistent = cachedRows.length > 0;
    if (allCachedConsistent) {
      var seenDates = {};
      for (var c = 0; c < cachedRows.length; c++) {
        var cr = cachedRows[c];
        if (cr.fileId !== dm.fileId || cr.modifiedTime !== dm.modifiedTime || seenDates[cr.isoDate]) {
          allCachedConsistent = false;
          break;
        }
        seenDates[cr.isoDate] = true;
      }
    }
    var isFresh = !forceFullRebuild && allCachedConsistent;

    if (!isFresh && !forceFullRebuild && cachedRows.length === 0 && existingIndexByKey && existingIndexByKey[dm.key]) {
      var prevIdx = existingIndexByKey[dm.key];
      if (!prevIdx._hadDuplicate && prevIdx.fileId === dm.fileId && prevIdx.modifiedTime === dm.modifiedTime) {
        isFresh = true;
      }
    }

    if (isFresh) {
      unchangedRows = unchangedRows.concat(cachedRows);
    } else {
      monthsToParse.push(dm);
    }
  }

  return { unchangedRows: unchangedRows, monthsToParse: monthsToParse };
}

/**
 * Incrementally refreshes DriveIndex and FleetRollupCache in _Portal_Admin and bumps cache version.
 */
function refreshPortalIndexAndCache(config, forceFullRebuild, options) {
  var opts = options || {};
  var fastMode = Boolean(opts.fastMode) && !forceFullRebuild;
  var ssAdmin = _cLock().getAdminSpreadsheet(config);
  var existingIndex = readDriveIndex(ssAdmin);
  var existingWeeklyById = {};
  var existingMonthByKey = {};
  var seenMonthKeyCounts = {};
  for (var i = 0; i < existingIndex.length; i++) {
    if (existingIndex[i].kind === "weekly_payroll") {
      existingWeeklyById[existingIndex[i].fileId] = existingIndex[i];
    } else if (existingIndex[i].kind === "daily_month") {
      var mk = existingIndex[i].key;
      seenMonthKeyCounts[mk] = (seenMonthKeyCounts[mk] || 0) + 1;
      if (!existingMonthByKey[mk] || _parseIsoTimestampMs(existingIndex[i].modifiedTime) > _parseIsoTimestampMs(existingMonthByKey[mk].modifiedTime)) {
        existingMonthByKey[mk] = Object.assign({}, existingIndex[i]);
      }
      if (seenMonthKeyCounts[mk] > 1) {
        existingMonthByKey[mk]._hadDuplicate = true;
      }
    }
  }

  var warnings = [];
  var discoveredMonths = [];
  var discoveredWeeks = [];

  if (fastMode && existingIndex.length > 0) {
    discoveredMonths = existingIndex
      .filter(function (e) { return e.kind === "daily_month"; })
      .map(function (e) {
        return {
          kind: "daily_month",
          key: e.key,
          label: e.label,
          fileId: e.fileId,
          fileName: e.label + " - Drivers Daily Balance",
          periodStart: e.periodStart,
          periodEnd: e.periodEnd,
          modifiedTime: e.modifiedTime
        };
      });
    discoveredMonths.sort(function (a, b) { return b.key.localeCompare(a.key); });

    // Refresh Drive modifiedTime for all candidates in the top 2 distinct month keys before deduplicating
    var recentDistinctKeys = {};
    var recentDistinctCount = 0;
    for (var fm = 0; fm < discoveredMonths.length; fm++) {
      var fmKey = discoveredMonths[fm].key;
      if (!recentDistinctKeys[fmKey]) {
        if (recentDistinctCount >= 2) break;
        recentDistinctKeys[fmKey] = true;
        recentDistinctCount++;
      }
      try {
        discoveredMonths[fm].modifiedTime = DriveApp.getFileById(discoveredMonths[fm].fileId).getLastUpdated().toISOString();
      } catch (e) {
        // Keep indexed timestamp if Drive check fails cleanly
      }
    }
    discoveredMonths = deduplicateIndexEntries(discoveredMonths, warnings);
    discoveredMonths.sort(function (a, b) { return b.key.localeCompare(a.key); });

    discoveredWeeks = existingIndex
      .filter(function (e) { return e.kind === "weekly_payroll"; })
      .map(function (e) {
        return {
          kind: "weekly_payroll",
          key: e.key,
          label: e.label,
          fileId: e.fileId,
          periodStart: e.periodStart,
          periodEnd: e.periodEnd,
          modifiedTime: e.modifiedTime,
          _changed: false
        };
      });
    discoveredWeeks = deduplicateIndexEntries(discoveredWeeks, warnings);
    discoveredWeeks.sort(function (a, b) {
      var da = a.periodEnd || a.modifiedTime;
      var db = b.periodEnd || b.modifiedTime;
      return db.localeCompare(da);
    });

    if (discoveredWeeks.length > 0) {
      try {
        var latestMod = DriveApp.getFileById(discoveredWeeks[0].fileId).getLastUpdated().toISOString();
        if (latestMod !== discoveredWeeks[0].modifiedTime) {
          discoveredWeeks[0].modifiedTime = latestMod;
          discoveredWeeks[0]._changed = true;
        }
      } catch (e) {
        // Keep indexed timestamp
      }
    }
  } else {
    if (config.dailyBalanceBaseFolderId) {
      try {
        discoveredMonths = deduplicateIndexEntries(
          _scanDailyBalanceMonthsFromDrive(config.dailyBalanceBaseFolderId),
          warnings
        );
        discoveredMonths.sort(function (a, b) { return b.key.localeCompare(a.key); });
      } catch (e) {
        warnings.push("DailyBalanceFolder inaccessible: " + e.message);
      }
    }
    var excludedWeeklyIds = {};
    if (config.masterDbId) excludedWeeklyIds[config.masterDbId] = true;
    if (config.portalAdminSheetId) excludedWeeklyIds[config.portalAdminSheetId] = true;

    if (config.weeklyReportsFolderId) {
      try {
        discoveredWeeks = deduplicateIndexEntries(
          _scanWeeklyReportsFromDrive(config.weeklyReportsFolderId, existingWeeklyById, excludedWeeklyIds),
          warnings
        );
        discoveredWeeks.sort(function (a, b) {
          var da = a.periodEnd || a.modifiedTime;
          var db = b.periodEnd || b.modifiedTime;
          return db.localeCompare(da);
        });
      } catch (e) {
        warnings.push("WeeklyReportsFolder inaccessible: " + e.message);
      }
    }
  }

  var existingRollups = readFleetRollupCacheRows(ssAdmin);
  var syncPlan = planIncrementalRollupSync(discoveredMonths, existingRollups, Boolean(forceFullRebuild), existingMonthByKey);

  var newlyParsedRows = [];
  var parsedMonthlyByKey = {};
  for (var m = 0; m < syncPlan.monthsToParse.length; m++) {
    var dm = syncPlan.monthsToParse[m];
    var meta = _cParse().extractMonthAndYearFromFile(dm.fileName || dm.label, dm.label);
    if (!meta) continue;
    var ssMonth = SpreadsheetApp.openById(dm.fileId);
    var summarySheet = _findSummarySheetInMonthlyFile(ssMonth);
    if (!summarySheet || summarySheet.getLastRow() < 2) continue;

    // STRICT ISOLATION: Read Columns A:K only (max 11 columns)
    var numCols = Math.min(11, summarySheet.getLastColumn());
    var grid = summarySheet.getRange(1, 1, summarySheet.getLastRow(), numCols).getValues();
    var monthTz = typeof ssMonth.getSpreadsheetTimeZone === "function" ? ssMonth.getSpreadsheetTimeZone() : null;
    var parsed = _cParse().parseDailySummaryGrid(grid, meta.year, meta.monthIndex, monthTz);

    var bonusSummary = typeof _readDailyBonusSummaryFromSs_ === "function"
      ? _readDailyBonusSummaryFromSs_(ssMonth)
      : { bonusUsdPool: 0, grandTotalCredit: 0, qualifiedEntriesCount: 0, hasBonusSheet: false };

    parsedMonthlyByKey[dm.key] = {
      drivers: parsed.driverSummaries.map(function (ds) { return ds.driver; }),
      rows: parsed.rows,
      driverSummaries: parsed.driverSummaries,
      totals: parsed.totals,
      bonusSummary: bonusSummary
    };

    for (var d = 0; d < parsed.dailyRollups.length; d++) {
      var dr = parsed.dailyRollups[d];
      newlyParsedRows.push({
        monthKey: dm.key,
        fileId: dm.fileId,
        modifiedTime: dm.modifiedTime,
        isoDate: dr.isoDate,
        totalCredit: dr.totalCredit,
        cashCollected: dr.cashCollected,
        driversTotalBalance: dr.driversTotalBalance,
        trips: dr.trips,
        hoursWorked: dr.hoursWorked,
        fleetCommission: dr.fleetCommission
      });
    }
  }

  var activeMonthFileIds = {};
  for (var am = 0; am < discoveredMonths.length; am++) {
    activeMonthFileIds[discoveredMonths[am].key] = discoveredMonths[am].fileId;
  }
  var allRollupRows = deduplicateRollupRows(syncPlan.unchangedRows.concat(newlyParsedRows), activeMonthFileIds);

  var nowIso = new Date().toISOString();
  var changedMonthKeys = syncPlan.monthsToParse.map(function (dm) { return dm.key; }).filter(function (k, idx, arr) { return arr.indexOf(k) === idx; });
  var allMonthKeys = discoveredMonths.map(function (dm) { return dm.key; }).filter(function (k, idx, arr) { return arr.indexOf(k) === idx; });
  var changedWeekKeys = discoveredWeeks.filter(function (w) { return Boolean(w._changed); }).map(function (w) { return w.key; }).filter(function (k, idx, arr) { return arr.indexOf(k) === idx; });
  var allWeekKeys = discoveredWeeks.map(function (w) { return w.key; }).filter(function (k, idx, arr) { return arr.indexOf(k) === idx; });

  var allDiscovered = discoveredMonths.concat(discoveredWeeks);
  var writeIndexNeeded = Boolean(forceFullRebuild) ||
    syncPlan.monthsToParse.length > 0 ||
    changedWeekKeys.length > 0 ||
    allDiscovered.length !== existingIndex.length;
  var writeRollupNeeded = Boolean(forceFullRebuild) ||
    syncPlan.monthsToParse.length > 0 ||
    allRollupRows.length !== existingRollups.length;

  var existingIndexedAt = existingIndex.length > 0 && existingIndex[0].indexedAt ? existingIndex[0].indexedAt : nowIso;
  var effectiveIndexedAt = writeIndexNeeded ? nowIso : existingIndexedAt;
  var indexEntries = allDiscovered.map(function (item) {
    return {
      kind: item.kind,
      key: item.key,
      label: item.label,
      fileId: item.fileId,
      periodStart: item.periodStart || null,
      periodEnd: item.periodEnd || null,
      modifiedTime: item.modifiedTime,
      indexedAt: effectiveIndexedAt
    };
  });

  if (writeIndexNeeded || writeRollupNeeded) {
    var nextIndexRows = indexEntries.map(function (item) {
      return [
        item.kind,
        item.key,
        item.label,
        item.fileId,
        item.periodStart || "",
        item.periodEnd || "",
        item.modifiedTime,
        item.indexedAt
      ];
    });

    var nextRollupSheetRows = allRollupRows.map(function (r) {
      return [
        r.monthKey,
        r.fileId,
        r.modifiedTime,
        r.isoDate,
        r.totalCredit,
        r.cashCollected,
        r.driversTotalBalance,
        r.trips,
        r.hoursWorked,
        r.fleetCommission === null ? "" : r.fleetCommission
      ];
    });

    _cLock().withScriptLock(function () {
      if (writeIndexNeeded) {
        var idxSheet = ssAdmin.getSheetByName(_cCfg().ADMIN_TABS.DRIVE_INDEX);
        if (idxSheet.getLastRow() > 1) {
          idxSheet.getRange(2, 1, idxSheet.getLastRow() - 1, 8).clearContent();
        }
        if (nextIndexRows.length > 0) {
          var idxRange = idxSheet.getRange(2, 1, nextIndexRows.length, 8);
          idxRange.setNumberFormat("@");
          idxRange.setValues(nextIndexRows);
        }
      }

      if (writeRollupNeeded) {
        var rollSheet = ssAdmin.getSheetByName(_cCfg().ADMIN_TABS.FLEET_ROLLUP_CACHE);
        if (rollSheet.getLastRow() > 1) {
          rollSheet.getRange(2, 1, rollSheet.getLastRow() - 1, 10).clearContent();
        }
        if (nextRollupSheetRows.length > 0) {
          rollSheet.getRange(2, 1, nextRollupSheetRows.length, 4).setNumberFormat("@");
          rollSheet.getRange(2, 1, nextRollupSheetRows.length, 10).setValues(nextRollupSheetRows);
        }
      }
    }, 15000);
  }

  var newCacheVersion = (writeIndexNeeded || writeRollupNeeded) ? bumpCacheVersion() : getCacheVersion();
  if (warnings.length > 0 && typeof Logger !== "undefined" && Logger.log) {
    Logger.log("Portal sync warnings: " + warnings.join(" | "));
  }
  return {
    indexedMonths: discoveredMonths.length,
    indexedWeeks: discoveredWeeks.length,
    reParsedMonths: syncPlan.monthsToParse.length,
    cachedRollupDays: allRollupRows.length,
    changedMonthKeys: changedMonthKeys,
    allMonthKeys: allMonthKeys,
    changedWeekKeys: changedWeekKeys,
    allWeekKeys: allWeekKeys,
    indexEntries: indexEntries,
    allRollupRows: allRollupRows,
    parsedMonthlyByKey: parsedMonthlyByKey,
    cacheVersion: newCacheVersion,
    refreshedAt: nowIso,
    warnings: warnings
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    DEFAULT_CHUNK_SIZE: DEFAULT_CHUNK_SIZE,
    getCacheVersion: getCacheVersion,
    bumpCacheVersion: bumpCacheVersion,
    cachePutChunked: cachePutChunked,
    cacheGetChunked: cacheGetChunked,
    readDriveIndex: readDriveIndex,
    readFleetRollupCacheRows: readFleetRollupCacheRows,
    deduplicateIndexEntries: deduplicateIndexEntries,
    deduplicateRollupRows: deduplicateRollupRows,
    planIncrementalRollupSync: planIncrementalRollupSync,
    refreshPortalIndexAndCache: refreshPortalIndexAndCache
  };
}
