/**
 * DailyBalanceService.js
 * Pillar A Read-Only Adapter: Monthly "[Month] - Drivers Daily Balance" -> Summary (Cols A:K only).
 */

function _formatMonthMeta(entry) {
  var parts = String(entry.key || "").split("-");
  var yr = Number(parts[0] || 2026);
  var mo = Number(parts[1] || 1);
  return {
    monthKey: entry.key,
    label: entry.label,
    year: yr,
    month: mo,
    fileName: entry.label + " - Drivers Daily Balance",
    modifiedTime: entry.modifiedTime
  };
}

function _getIndexedMonths(config, ssAdmin) {
  var entries = readDriveIndex(ssAdmin).filter(function (e) { return e.kind === "daily_month"; });
  if (entries.length === 0 && config.dailyBalanceBaseFolderId) {
    refreshPortalIndexAndCache(config, false);
    entries = readDriveIndex(ssAdmin).filter(function (e) { return e.kind === "daily_month"; });
  }
  if (typeof deduplicateIndexEntries === "function") {
    entries = deduplicateIndexEntries(entries);
  }
  entries.sort(function (a, b) { return b.key.localeCompare(a.key); });
  return entries;
}

function listDailyBalanceMonths(config, options) {
  var force = Boolean(options && options.forceRefresh);
  var skipSync = Boolean(options && options.skipIndexSync);
  var cache = getScriptCacheSafe();
  var ver = getCacheVersion();
  var cacheKey = "dailyMonths_" + ver;

  if (!force && cache) {
    var cached = cacheGetChunked(cache, cacheKey);
    if (cached) return { data: cached, cached: true, cacheKey: cacheKey };
  }

  var ssAdmin = getAdminSpreadsheet(config);
  if (force && !skipSync) {
    refreshPortalIndexAndCache(config, false);
    ver = getCacheVersion();
    cacheKey = "dailyMonths_" + ver;
  }
  var months = _getIndexedMonths(config, ssAdmin).map(_formatMonthMeta);
  if (cache) cachePutChunked(cache, cacheKey, months, 900);
  return { data: months, cached: false, cacheKey: cacheKey };
}

function _readDailyBonusSummaryFromSs_(ssMonth) {
  var fallback = {
    bonusUsdPool: 0,
    grandTotalCredit: 0,
    qualifiedEntriesCount: 0,
    hasBonusSheet: false
  };
  if (!ssMonth) return fallback;
  try {
    var sheets = ssMonth.getSheets();
    var bonusSheet = null;
    for (var i = 0; i < sheets.length; i++) {
      if (sheets[i].getName().trim().toLowerCase() === "bonus") {
        bonusSheet = sheets[i];
        break;
      }
    }
    if (!bonusSheet || bonusSheet.getLastRow() < 1) return fallback;
    var cols = Math.min(3, Math.max(2, bonusSheet.getLastColumn()));
    var grid = bonusSheet.getRange(1, 1, bonusSheet.getLastRow(), cols).getValues();
    return parseDailyBonusSheetGrid(grid);
  } catch (e) {
    return fallback;
  }
}

function getDailyBalanceMonthData(config, monthKey, options) {
  var force = Boolean(options && options.forceRefresh);
  var skipSync = Boolean(options && options.skipIndexSync);
  var ssAdmin = getAdminSpreadsheet(config);
  if (force && !skipSync) {
    refreshPortalIndexAndCache(config, false);
  }
  var entries = _getIndexedMonths(config, ssAdmin);
  if (entries.length === 0) {
    var err = new Error("No monthly Daily Balance sheets found in DriveIndex.");
    err.code = "NOT_FOUND";
    throw err;
  }

  var target = entries[0];
  if (monthKey) {
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].key === monthKey) {
        target = entries[i];
        break;
      }
    }
  }

  var cache = getScriptCacheSafe();
  var ver = getCacheVersion();
  var cacheKey = "dailyMonth_" + target.key + "_" + ver;
  if (!force && cache) {
    var cached = cacheGetChunked(cache, cacheKey);
    if (cached) return { data: cached, cached: true, cacheKey: cacheKey };
  }

  var meta = _formatMonthMeta(target);
  var ssMonth = SpreadsheetApp.openById(target.fileId);
  var bonusSummary = _readDailyBonusSummaryFromSs_(ssMonth);
  var summarySheet = _findSummarySheetInMonthlyFile(ssMonth);
  if (!summarySheet || summarySheet.getLastRow() < 2) {
    var emptyPayload = {
      month: meta,
      availableMonths: entries.map(_formatMonthMeta),
      drivers: [],
      rows: [],
      driverSummaries: [],
      totals: {
        grossFare: 0, hours: 0, trips: 0, cash: 0, tolls: 0, creditDebit: 0, balance: 0, fleetCommission: 0, anomalyCount: 0
      },
      bonusSummary: bonusSummary
    };
    return { data: emptyPayload, cached: false, cacheKey: cacheKey };
  }

  // STRICT A:K ISOLATION (columns 1..11 only)
  var colCount = Math.min(11, summarySheet.getLastColumn());
  var grid = summarySheet.getRange(1, 1, summarySheet.getLastRow(), colCount).getValues();
  var sheetTz = typeof ssMonth.getSpreadsheetTimeZone === "function" ? ssMonth.getSpreadsheetTimeZone() : null;
  var parsed = parseDailySummaryGrid(grid, meta.year, meta.month - 1, sheetTz);

  var drivers = parsed.driverSummaries.map(function (d) { return d.driver; });
  var result = {
    month: meta,
    availableMonths: entries.map(_formatMonthMeta),
    drivers: drivers,
    rows: parsed.rows,
    driverSummaries: parsed.driverSummaries,
    totals: parsed.totals,
    bonusSummary: bonusSummary
  };

  if (cache) cachePutChunked(cache, cacheKey, result, 1800);
  return { data: result, cached: false, cacheKey: cacheKey };
}
