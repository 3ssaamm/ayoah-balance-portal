/**
 * FleetRollupService.js
 * Pillar C Read-Only Adapter: Computes Daily, Monthly, and Yearly Fleet Rollups
 * directly and incrementally from monthly Daily Balance files via _Portal_Admin -> FleetRollupCache.
 * Zero dependency on Total-Balance-Report.
 */

function getFleetOverviewData(config, options) {
  var opts = options || {};
  var force = Boolean(opts.forceRefresh);
  var skipSync = Boolean(opts.skipIndexSync);
  var hasPreloaded = Boolean(opts.indexEntries || opts.rollupRows || opts.ledgersData || opts.latestWeekData);
  var cache = getScriptCacheSafe();
  var ver = getCacheVersion();
  var cacheKey = "overview_" + ver;

  if (!force && !hasPreloaded && cache) {
    var cached = cacheGetChunked(cache, cacheKey);
    if (cached) return { data: cached, cached: true, cacheKey: cacheKey };
  }

  var ssAdmin = (opts.indexEntries && opts.rollupRows) ? null : getAdminSpreadsheet(config);
  if (force && !skipSync && !opts.indexEntries) {
    refreshPortalIndexAndCache(config, false);
    ver = getCacheVersion();
    cacheKey = "overview_" + ver;
  }

  var indexEntries = opts.indexEntries || readDriveIndex(ssAdmin);
  var rollupRows = opts.rollupRows || readFleetRollupCacheRows(ssAdmin);

  if (indexEntries.length === 0 || rollupRows.length === 0) {
    if (!ssAdmin) ssAdmin = getAdminSpreadsheet(config);
    refreshPortalIndexAndCache(config, false);
    ver = getCacheVersion();
    cacheKey = "overview_" + ver;
    indexEntries = readDriveIndex(ssAdmin);
    rollupRows = readFleetRollupCacheRows(ssAdmin);
  }

  if (typeof deduplicateIndexEntries === "function") {
    indexEntries = deduplicateIndexEntries(indexEntries);
  }
  var activeMonthFileIds = {};
  for (var di = 0; di < indexEntries.length; di++) {
    if (indexEntries[di].kind === "daily_month") {
      activeMonthFileIds[indexEntries[di].key] = indexEntries[di].fileId;
    }
  }
  if (typeof deduplicateRollupRows === "function") {
    rollupRows = deduplicateRollupRows(rollupRows, Object.keys(activeMonthFileIds).length > 0 ? activeMonthFileIds : null);
  }

  var aggregated = aggregateRollupsByPeriod(rollupRows);

  // Pull active loan exposure + active week snapshot safely
  var activeLoansOutstanding = 0;
  var activeLoansCount = 0;
  try {
    var ledgersData = opts.ledgersData || getLedgersData(config, { forceRefresh: force }).data;
    activeLoansOutstanding = ledgersData.loanSummary.totalOutstanding;
    activeLoansCount = ledgersData.loanSummary.activeCount;
  } catch (e) {
    // Graceful fallback if Master DB unavailable
  }

  var activeWeekSnapshot = null;
  try {
    var weeks = indexEntries.filter(function (e) { return e.kind === "weekly_payroll"; });
    if (weeks.length > 0) {
      var latestWeek = opts.latestWeekData || getWeeklyPayrollData(config, weeks[0].key, { forceRefresh: force, skipIndexSync: true }).data;
      activeWeekSnapshot = {
        weekKey: latestWeek.week.weekKey,
        label: latestWeek.week.label,
        payPeriodStart: latestWeek.week.payPeriodStart,
        payPeriodEnd: latestWeek.week.payPeriodEnd,
        driverCount: latestWeek.settingsRows.length,
        totalGrossFare: latestWeek.settingsTotals.grossFare,
        totalDriverBalance: latestWeek.settingsTotals.driverBalance,
        totalCompanyFee: latestWeek.settingsTotals.companyFee,
        totalAdvances: latestWeek.advancesTotals.totalDeduction,
        totalLoanDeductions: latestWeek.settingsTotals.loanDeduction
      };
    }
  } catch (e) {
    // Graceful fallback
  }

  var dailyMonths = indexEntries.filter(function (e) { return e.kind === "daily_month"; });
  var weeklyEntries = indexEntries.filter(function (e) { return e.kind === "weekly_payroll"; });
  var lastIndexedAt = indexEntries.length > 0 ? indexEntries[0].indexedAt : null;
  var activeMonthUpdatedAt = dailyMonths.length > 0 ? dailyMonths[0].modifiedTime : null;
  var latestDailyDate = aggregated.dailySeries.length > 0
    ? aggregated.dailySeries[aggregated.dailySeries.length - 1].period
    : null;

  var overview = {
    kpis: {
      totalCredit: aggregated.totals.totalCredit,
      cashCollected: aggregated.totals.cashCollected,
      driversTotalBalance: aggregated.totals.driversTotalBalance,
      fleetCommission: aggregated.totals.fleetCommission,
      totalTrips: aggregated.totals.totalTrips,
      totalHours: aggregated.totals.totalHours,
      activeLoansOutstanding: activeLoansOutstanding,
      activeLoansCount: activeLoansCount,
      creditDeltaPct: aggregated.totals.creditDeltaPct,
      commissionDeltaPct: aggregated.totals.commissionDeltaPct,
      tripsDeltaPct: aggregated.totals.tripsDeltaPct
    },
    dailySeries: aggregated.dailySeries,
    monthlySeries: aggregated.monthlySeries,
    yearlySeries: aggregated.yearlySeries,
    activeWeekSnapshot: activeWeekSnapshot,
    freshness: {
      lastIndexedAt: lastIndexedAt,
      monthsIndexed: dailyMonths.length,
      weeksIndexed: weeklyEntries.length,
      latestDailyDate: latestDailyDate,
      activeMonthUpdatedAt: activeMonthUpdatedAt,
      source: "incremental_daily_balance"
    }
  };

  if (cache) cachePutChunked(cache, cacheKey, overview, 900);
  return { data: overview, cached: false, cacheKey: cacheKey };
}

function getSystemHealthData(config, options) {
  var opts = options || {};
  var ssAdmin = getAdminSpreadsheet(config);
  var indexEntries = opts.indexEntries || readDriveIndex(ssAdmin);
  var rollupRows = opts.rollupRows || readFleetRollupCacheRows(ssAdmin);
  var auditLogs = getRecentAuditLogs(ssAdmin, 40);

  var monthsSet = {};
  var yearsSet = {};
  for (var i = 0; i < rollupRows.length; i++) {
    monthsSet[rollupRows[i].monthKey] = true;
    yearsSet[Number(rollupRows[i].isoDate.slice(0, 4))] = true;
  }

  var safeEntries = indexEntries.map(function (e) {
    return {
      kind: e.kind,
      key: e.key,
      label: e.label,
      fileIdMasked: "..." + String(e.fileId || "").slice(-6),
      periodStart: e.periodStart,
      periodEnd: e.periodEnd,
      modifiedTime: e.modifiedTime,
      indexedAt: e.indexedAt
    };
  });

  return {
    environment: config.environmentMode,
    timezone: config.timezone,
    lastIndexedAt: indexEntries.length > 0 ? indexEntries[0].indexedAt : null,
    cacheVersion: getCacheVersion(),
    driveIndex: safeEntries,
    rollupStats: {
      monthsCached: Object.keys(monthsSet).length,
      daysAggregated: rollupRows.length,
      yearsCovered: Object.keys(yearsSet).map(Number).sort()
    },
    recentAuditLog: auditLogs
  };
}
