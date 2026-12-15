/**
 * SupabaseSync.js
 * Pure read-only incremental sync bundle builder for Google Sheets -> Supabase.
 * Builds V1 (Daily, Weekly Payroll, Ledgers, Overview) + V2 (Dispatch Efficiency,
 * Performance KPIs, Dispatcher Payroll, Scoped Driver Payslips) payloads without
 * making external HTTP requests from Apps Script.
 */

function _buildDailyMonthRecord(config, monthKey) {
  var d = getDailyBalanceMonthData(config, monthKey, { forceRefresh: true, skipIndexSync: true }).data;
  return {
    month_key: d.month.monthKey,
    label: d.month.label,
    year: d.month.year,
    month: d.month.month,
    modified_time: d.month.modifiedTime || null,
    payload: d
  };
}

function _buildWeeklyPayrollRecord(config, weekKey) {
  var w = getWeeklyPayrollData(config, weekKey, { forceRefresh: true, skipIndexSync: true }).data;
  return {
    week_key: w.week.weekKey,
    label: w.week.label,
    pay_period_start: w.week.payPeriodStart || null,
    pay_period_end: w.week.payPeriodEnd || null,
    modified_time: w.week.modifiedTime || null,
    payload: w
  };
}

function _buildDriverPayslipsForWeekRecord(config, weekRecordPayload) {
  var out = [];
  var w = weekRecordPayload;
  if (!w || !w.settingsRows || !w.week) return out;

  for (var i = 0; i < w.settingsRows.length; i++) {
    var drv = w.settingsRows[i];
    if (!drv || !drv.driverName) continue;
    try {
      var fullSlip = getDriverPayslipData(config, w.week.weekKey, drv.driverName, { forceRefresh: false, skipIndexSync: true }).data;
      var cleanSummary = Object.assign({}, fullSlip.summary || {});
      delete cleanSummary.companyFee;
      out.push({
        week_key: w.week.weekKey,
        driver_name: drv.driverName,
        pay_period_start: w.week.payPeriodStart || null,
        pay_period_end: w.week.payPeriodEnd || null,
        payload: {
          week: fullSlip.week,
          driverName: fullSlip.driverName,
          activeRate: fullSlip.activeRate,
          isOverride: fullSlip.isOverride,
          promoPaymentsTaken: fullSlip.promoPaymentsTaken,
          dailyItems: fullSlip.dailyItems || [],
          deductions: fullSlip.deductions || [],
          summary: cleanSummary
        }
      });
    } catch (e) {
      // Skip driver row if payslip build fails cleanly
    }
  }
  return out;
}

/**
 * Builds the incremental sync payload (or batched historical backfill payload) without external HTTP calls.
 */
function syncPortalToSupabase(config, options) {
  var opts = options || {};
  var warnings = [];
  var syncRes = opts.syncResult;
  if (!syncRes && !opts.skipIndexRefresh && !opts.backfillKind) {
    syncRes = refreshPortalIndexAndCache(config, Boolean(opts.forceFullRebuild));
  }

  var ssAdmin = getAdminSpreadsheet(config);
  var indexEntries = readDriveIndex(ssAdmin);
  var allMonthKeys = syncRes && syncRes.allMonthKeys
    ? syncRes.allMonthKeys
    : indexEntries.filter(function (e) { return e.kind === "daily_month"; }).map(function (e) { return e.key; });
  var allWeekKeys = syncRes && syncRes.allWeekKeys
    ? syncRes.allWeekKeys
    : indexEntries.filter(function (e) { return e.kind === "weekly_payroll"; }).map(function (e) { return e.key; });

  if (opts.backfillKind === "dispatch") {
    var dispOffset = Math.max(0, Number(opts.offset || 0));
    var dispLimit = Math.max(1, Math.min(12, Number(opts.limit || 6)));
    var effSlice = allMonthKeys.slice(dispOffset, dispOffset + dispLimit);
    var wtData = config.workingTimeSpreadsheetId ? readWorkingTimeSpreadsheetOnce_(config, warnings) : null;
    var dispatchPayrolls = dispOffset === 0 ? buildDispatchPayrollRecords(config, warnings, wtData) : [];
    var rollupRowsAll = readFleetRollupCacheRows(ssAdmin);
    var perfSnap = computeRollingPerformanceKpis(rollupRowsAll, 6);
    var effAll = buildDispatchEfficiencyRecords(config, effSlice, null, warnings, wtData);
    return {
      ingestPayload: {
        action: "ingest",
        snapshots: [
          { snapshot_key: "performance_kpis", min_role: "dispatcher", payload: perfSnap }
        ],
        dispatchEfficiency: effAll,
        dispatchPayrolls: dispatchPayrolls
      },
      summary: {
        mode: "backfill_dispatch",
        offset: dispOffset,
        processed: effSlice.length,
        total: allMonthKeys.length,
        hasMore: dispOffset + effSlice.length < allMonthKeys.length,
        dispatchEfficiencyCount: effAll.length,
        dispatchPayrollCount: dispatchPayrolls.length,
        warnings: warnings
      }
    };
  }

  if (opts.backfillKind === "daily" || opts.backfillKind === "weekly") {
    var offset = Number(opts.offset || 0);
    var limit = Math.max(1, Math.min(12, Number(opts.limit || 5)));
    var targetKeys = opts.backfillKind === "daily" ? allMonthKeys : allWeekKeys;
    var slice = targetKeys.slice(offset, offset + limit);
    var dailyBatch = [];
    var dailyPayloadMap = {};
    var effBatch = [];
    var weeklyBatch = [];
    var driverPayslipBatch = [];

    for (var i = 0; i < slice.length; i++) {
      if (opts.backfillKind === "daily") {
        var dmRec = _buildDailyMonthRecord(config, slice[i]);
        dailyBatch.push(dmRec);
        dailyPayloadMap[dmRec.month_key] = dmRec.payload;
      } else {
        var wkRec = _buildWeeklyPayrollRecord(config, slice[i]);
        weeklyBatch.push(wkRec);
        driverPayslipBatch = driverPayslipBatch.concat(_buildDriverPayslipsForWeekRecord(config, wkRec.payload));
      }
    }

    if (opts.backfillKind === "daily" && slice.length > 0) {
      effBatch = buildDispatchEfficiencyRecords(config, slice, dailyPayloadMap, warnings);
    }

    return {
      ingestPayload: {
        action: "ingest",
        dailyMonths: dailyBatch,
        dispatchEfficiency: effBatch,
        weeklyPayrolls: weeklyBatch,
        driverPayslips: driverPayslipBatch
      },
      summary: {
        mode: "backfill_" + opts.backfillKind,
        offset: offset,
        processed: slice.length,
        total: targetKeys.length,
        hasMore: offset + slice.length < targetKeys.length,
        driverPayslips: driverPayslipBatch.length,
        warnings: warnings
      }
    };
  }

  // Incremental snapshots + changed months/weeks (plus latest week/month safety net)
  var overviewRes = getFleetOverviewData(config, { forceRefresh: true, skipIndexSync: true }).data;
  var monthsMeta = listDailyBalanceMonths(config, { forceRefresh: true, skipIndexSync: true }).data;
  var weeksMeta = listPayrollWeeksData(config, { forceRefresh: true, skipIndexSync: true }).data;
  var ledgersRes = getLedgersData(config, { forceRefresh: true }).data;
  var healthRes = getSystemHealthData(config);
  var perfKpis = computeRollingPerformanceKpis(readFleetRollupCacheRows(ssAdmin), 6);

  var changedMonths = (syncRes && syncRes.changedMonthKeys) ? syncRes.changedMonthKeys.slice() : [];
  if (allMonthKeys.length > 0 && changedMonths.indexOf(allMonthKeys[0]) === -1) {
    changedMonths.unshift(allMonthKeys[0]);
  }
  if (changedMonths.length > 5) {
    changedMonths = changedMonths.slice(0, 5);
  }

  var changedWeeks = (syncRes && syncRes.changedWeekKeys) ? syncRes.changedWeekKeys.slice() : [];
  if (allWeekKeys.length > 0 && changedWeeks.indexOf(allWeekKeys[0]) === -1) {
    changedWeeks.unshift(allWeekKeys[0]);
  }
  if (changedWeeks.length > 6) {
    changedWeeks = changedWeeks.slice(0, 6);
  }

  var dailyRecords = [];
  var monthPayloadMap = {};
  for (var dmIdx = 0; dmIdx < changedMonths.length; dmIdx++) {
    var dRec = _buildDailyMonthRecord(config, changedMonths[dmIdx]);
    dailyRecords.push(dRec);
    monthPayloadMap[dRec.month_key] = dRec.payload;
  }

  var wtBundle = config.workingTimeSpreadsheetId ? readWorkingTimeSpreadsheetOnce_(config, warnings) : null;
  var dispatchEffRecords = buildDispatchEfficiencyRecords(config, changedMonths, monthPayloadMap, warnings, wtBundle);
  var dispatchPayRecords = config.workingTimeSpreadsheetId ? buildDispatchPayrollRecords(config, warnings, wtBundle) : [];

  var weeklyRecords = [];
  var driverPayslips = [];
  for (var wkIdx = 0; wkIdx < changedWeeks.length; wkIdx++) {
    var wRec = _buildWeeklyPayrollRecord(config, changedWeeks[wkIdx]);
    weeklyRecords.push(wRec);
    driverPayslips = driverPayslips.concat(_buildDriverPayslipsForWeekRecord(config, wRec.payload));
  }

  var snapshots = [
    { snapshot_key: "overview", min_role: "dispatcher", payload: overviewRes },
    { snapshot_key: "daily_months_meta", min_role: "dispatcher", payload: monthsMeta },
    { snapshot_key: "payroll_weeks_meta", min_role: "ops", payload: weeksMeta },
    { snapshot_key: "ledgers", min_role: "ops", payload: ledgersRes },
    { snapshot_key: "system_health", min_role: "admin", payload: healthRes },
    { snapshot_key: "performance_kpis", min_role: "dispatcher", payload: perfKpis }
  ];

  var nowIso = new Date().toISOString();
  return {
    ingestPayload: {
      action: "ingest",
      snapshots: snapshots,
      dailyMonths: dailyRecords,
      dispatchEfficiency: dispatchEffRecords,
      dispatchPayrolls: dispatchPayRecords,
      weeklyPayrolls: weeklyRecords,
      driverPayslips: driverPayslips,
      keepMonthKeys: allMonthKeys,
      keepWeekKeys: allWeekKeys,
      syncStatus: {
        last_synced_at: nowIso,
        months_indexed: allMonthKeys.length,
        weeks_indexed: allWeekKeys.length,
        days_aggregated: overviewRes.dailySeries ? overviewRes.dailySeries.length : 0,
        latest_daily_date: overviewRes.freshness ? overviewRes.freshness.latestDailyDate : null,
        status: "ok",
        last_error: warnings.length > 0 ? warnings.join(" | ") : null
      }
    },
    summary: {
      indexedMonths: allMonthKeys.length,
      indexedWeeks: allWeekKeys.length,
      syncedMonths: dailyRecords.length,
      syncedWeeks: weeklyRecords.length,
      syncedDriverPayslips: driverPayslips.length,
      dispatchEfficiencyMonths: dispatchEffRecords.length,
      dispatchPayrollPeriods: dispatchPayRecords.length,
      latestDailyDate: overviewRes.freshness ? overviewRes.freshness.latestDailyDate : null,
      syncedAt: nowIso,
      refreshedAt: nowIso,
      warnings: warnings
    }
  };
}
