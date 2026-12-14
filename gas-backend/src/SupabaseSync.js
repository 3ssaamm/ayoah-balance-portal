/**
 * SupabaseSync.js
 * Pure read-only incremental sync bundle builder for Google Sheets -> Supabase.
 * Never makes external network calls from Apps Script (Cloudflare Worker / Pages Function
 * fetches the bundle over proxies and pushes to Supabase `portal-sync`).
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

/**
 * Builds the incremental sync payload (or batched historical backfill payload) without external HTTP calls.
 */
function syncPortalToSupabase(config, options) {
  var opts = options || {};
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

  if (opts.backfillKind === "daily" || opts.backfillKind === "weekly") {
    var offset = Number(opts.offset || 0);
    var limit = Math.max(1, Math.min(12, Number(opts.limit || 5)));
    var targetKeys = opts.backfillKind === "daily" ? allMonthKeys : allWeekKeys;
    var slice = targetKeys.slice(offset, offset + limit);
    var dailyBatch = [];
    var weeklyBatch = [];

    for (var i = 0; i < slice.length; i++) {
      if (opts.backfillKind === "daily") {
        dailyBatch.push(_buildDailyMonthRecord(config, slice[i]));
      } else {
        weeklyBatch.push(_buildWeeklyPayrollRecord(config, slice[i]));
      }
    }

    return {
      ingestPayload: {
        action: "ingest",
        dailyMonths: dailyBatch,
        weeklyPayrolls: weeklyBatch
      },
      summary: {
        mode: "backfill_" + opts.backfillKind,
        offset: offset,
        processed: slice.length,
        total: targetKeys.length,
        hasMore: offset + slice.length < targetKeys.length
      }
    };
  }

  // Incremental snapshots + changed months/weeks (plus latest week/month safety net)
  var overviewRes = getFleetOverviewData(config, { forceRefresh: true, skipIndexSync: true }).data;
  var monthsMeta = listDailyBalanceMonths(config, { forceRefresh: true, skipIndexSync: true }).data;
  var weeksMeta = listPayrollWeeksData(config, { forceRefresh: true, skipIndexSync: true }).data;
  var ledgersRes = getLedgersData(config, { forceRefresh: true }).data;
  var healthRes = getSystemHealthData(config);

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
  for (var dmIdx = 0; dmIdx < changedMonths.length; dmIdx++) {
    dailyRecords.push(_buildDailyMonthRecord(config, changedMonths[dmIdx]));
  }

  var weeklyRecords = [];
  for (var wkIdx = 0; wkIdx < changedWeeks.length; wkIdx++) {
    weeklyRecords.push(_buildWeeklyPayrollRecord(config, changedWeeks[wkIdx]));
  }

  var snapshots = [
    { snapshot_key: "overview", min_role: "dispatcher", payload: overviewRes },
    { snapshot_key: "daily_months_meta", min_role: "dispatcher", payload: monthsMeta },
    { snapshot_key: "payroll_weeks_meta", min_role: "ops", payload: weeksMeta },
    { snapshot_key: "ledgers", min_role: "ops", payload: ledgersRes },
    { snapshot_key: "system_health", min_role: "admin", payload: healthRes }
  ];

  var nowIso = new Date().toISOString();
  return {
    ingestPayload: {
      action: "ingest",
      snapshots: snapshots,
      dailyMonths: dailyRecords,
      weeklyPayrolls: weeklyRecords,
      keepMonthKeys: allMonthKeys,
      keepWeekKeys: allWeekKeys,
      syncStatus: {
        last_synced_at: nowIso,
        months_indexed: allMonthKeys.length,
        weeks_indexed: allWeekKeys.length,
        days_aggregated: overviewRes.dailySeries ? overviewRes.dailySeries.length : 0,
        latest_daily_date: overviewRes.freshness ? overviewRes.freshness.latestDailyDate : null,
        status: "ok",
        last_error: null
      }
    },
    summary: {
      indexedMonths: allMonthKeys.length,
      indexedWeeks: allWeekKeys.length,
      syncedMonths: dailyRecords.length,
      syncedWeeks: weeklyRecords.length,
      latestDailyDate: overviewRes.freshness ? overviewRes.freshness.latestDailyDate : null,
      syncedAt: nowIso,
      refreshedAt: nowIso
    }
  };
}
