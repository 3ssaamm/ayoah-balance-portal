/**
 * SupabaseSync.js
 * Pure read-only incremental sync bundle builder for Google Sheets -> Supabase.
 * Builds V1 (Daily, Weekly Payroll, Ledgers, Overview) + V2 (Dispatch Efficiency,
 * Performance KPIs, Dispatcher Payroll, Scoped Driver Payslips) payloads without
 * making external HTTP requests from Apps Script.
 */

function _syncTsMs_(iso) {
  if (!iso) return 0;
  var ms = Date.parse(String(iso));
  return isNaN(ms) ? 0 : ms;
}

/**
 * Deduplicates upsert payload arrays by key so PostgREST ON CONFLICT batches never
 * contain two rows targeting the same primary/conflict key (prevents SQLSTATE 21000).
 */
function dedupeRecordsByKey(records, keyFn, modifiedTimeFn) {
  var list = Array.isArray(records) ? records : [];
  var byKey = {};
  var order = [];

  for (var i = 0; i < list.length; i++) {
    var rec = list[i];
    if (!rec) continue;
    var key = String(keyFn(rec) || "");
    if (!key) continue;

    if (!byKey[key]) {
      byKey[key] = rec;
      order.push(key);
      continue;
    }

    if (typeof modifiedTimeFn === "function") {
      var exMs = _syncTsMs_(modifiedTimeFn(byKey[key]));
      var incMs = _syncTsMs_(modifiedTimeFn(rec));
      if (incMs >= exMs) {
        byKey[key] = rec;
      }
    } else {
      byKey[key] = rec;
    }
  }

  var out = [];
  for (var k = 0; k < order.length; k++) {
    out.push(byKey[order[k]]);
  }
  return out;
}

function dedupeStringKeys(keys) {
  var list = Array.isArray(keys) ? keys : [];
  var seen = {};
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var val = String(list[i] || "").trim();
    if (!val || seen[val]) continue;
    seen[val] = true;
    out.push(val);
  }
  return out;
}

function _buildDailyMonthRecord(config, monthKey, preloadedParsedByKey, indexEntries) {
  var parsed = preloadedParsedByKey && preloadedParsedByKey[monthKey];
  if (parsed && indexEntries) {
    var monthEntries = dedupeRecordsByKey(
      indexEntries.filter(function (e) { return e.kind === "daily_month"; }),
      function (e) { return e.key; },
      function (e) { return e.modifiedTime; }
    );
    monthEntries.sort(function (a, b) { return b.key.localeCompare(a.key); });
    var availableMonths = monthEntries.map(_formatMonthMeta);
    var targetMeta = null;
    for (var i = 0; i < availableMonths.length; i++) {
      if (availableMonths[i].monthKey === monthKey) {
        targetMeta = availableMonths[i];
        break;
      }
    }
    if (targetMeta) {
      var directPayload = {
        month: targetMeta,
        availableMonths: availableMonths,
        drivers: parsed.drivers,
        rows: parsed.rows,
        driverSummaries: parsed.driverSummaries,
        totals: parsed.totals,
        bonusSummary: parsed.bonusSummary || {
          bonusUsdPool: 0,
          grandTotalCredit: 0,
          qualifiedEntriesCount: 0,
          hasBonusSheet: false
        }
      };
      return {
        month_key: targetMeta.monthKey,
        label: targetMeta.label,
        year: targetMeta.year,
        month: targetMeta.month,
        modified_time: targetMeta.modifiedTime || null,
        payload: directPayload
      };
    }
  }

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

function _buildWeeklyPayrollRecord(config, weekKey, weekPayload) {
  var w = weekPayload || getWeeklyPayrollData(config, weekKey, { forceRefresh: true, skipIndexSync: true }).data;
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
 * Computes every driver's itemized payslip in-memory for a week using shared monthly payloads
 * (opens overlapping Daily Balance months at most once per week, never once per driver).
 */
function _buildDriverPayslipsInMemory_(weekData, monthPayloadMap, config) {
  var out = [];
  if (!weekData || !weekData.settingsRows || !weekData.week) return out;

  var advByDriver = {};
  var advList = weekData.advances || [];
  for (var a = 0; a < advList.length; a++) {
    var adv = advList[a];
    var ak = String(adv.driverName || "").trim().toLowerCase();
    if (!advByDriver[ak]) advByDriver[ak] = { amt: 0, fee: 0 };
    advByDriver[ak].amt += Number(adv.amount || 0);
    advByDriver[ak].fee += Number(adv.fee || 0);
  }

  var startIso = weekData.week.payPeriodStart;
  var endIso = weekData.week.payPeriodEnd;
  var monthlyDocs = [];
  if (startIso && endIso) {
    var startMk = startIso.slice(0, 7);
    var endMk = endIso.slice(0, 7);
    var mKeys = startMk === endMk ? [startMk] : [startMk, endMk];
    for (var m = 0; m < mKeys.length; m++) {
      var mk = mKeys[m];
      var mDoc = monthPayloadMap && monthPayloadMap[mk];
      if (!mDoc) {
        try {
          mDoc = getDailyBalanceMonthData(config, mk, { forceRefresh: false, skipIndexSync: true }).data;
          if (monthPayloadMap && mDoc) monthPayloadMap[mk] = mDoc;
        } catch (e) {
          mDoc = null;
        }
      }
      if (mDoc && mDoc.rows) monthlyDocs.push(mDoc);
    }
  }

  for (var i = 0; i < weekData.settingsRows.length; i++) {
    var drv = weekData.settingsRows[i];
    if (!drv || !drv.driverName) continue;
    var targetNorm = String(drv.driverName).trim().toLowerCase();
    var advInfo = advByDriver[targetNorm] || { amt: 0, fee: 0 };
    var advancesAmt = roundToTwo(advInfo.amt);
    var advancesFee = roundToTwo(advInfo.fee);

    var dailyItems = [];
    if (startIso && endIso) {
      for (var dIdx = 0; dIdx < monthlyDocs.length; dIdx++) {
        var rows = monthlyDocs[dIdx].rows || [];
        for (var rIdx = 0; rIdx < rows.length; rIdx++) {
          var row = rows[rIdx];
          if (String(row.driver || "").trim().toLowerCase() === targetNorm && row.isoDate >= startIso && row.isoDate <= endIso) {
            var pNoToll = roundToTwo(row.grossFare - row.tolls);
            var dPay = roundToTwo(pNoToll * drv.effectiveRate);
            var dTot = roundToTwo(dPay + row.tolls);
            dailyItems.push({
              isoDate: row.isoDate,
              dayLabel: row.rawDateLabel,
              trips: row.trips,
              grossFare: row.grossFare,
              tolls: row.tolls,
              priceNoToll: pNoToll,
              driverPay: dPay,
              driverTotal: dTot,
              cash: row.cash,
              creditDebit: row.creditDebit,
              balance: row.balance
            });
          }
        }
      }
      dailyItems.sort(function (x, y) { return x.isoDate.localeCompare(y.isoDate); });
    }

    var deductions = [];
    if (drv.cashCollected !== 0) {
      deductions.push({ label: "Cash Collected", category: "cash", amount: -Math.abs(drv.cashCollected) });
    }
    if (drv.creditsDebits !== 0) {
      deductions.push({ label: "Credits & Debits", category: "credit_debit", amount: drv.creditsDebits });
    }
    if (advancesAmt > 0) {
      deductions.push({ label: "Cash Advances", category: "advance", amount: -Math.abs(advancesAmt) });
    }
    if (advancesFee > 0) {
      deductions.push({ label: "Advance Processing Fee (3%)", category: "advance_fee", amount: -Math.abs(advancesFee) });
    }
    if (drv.loanDeduction > 0) {
      deductions.push({ label: "Loan Installment Deduction", category: "loan", amount: -Math.abs(drv.loanDeduction) });
    }
    if (drv.refundsAdditions !== 0) {
      deductions.push({ label: "Refunds / Additions", category: "refund", amount: drv.refundsAdditions });
    }

    var totalTrips = 0;
    for (var t = 0; t < dailyItems.length; t++) totalTrips += dailyItems[t].trips;

    out.push({
      week_key: weekData.week.weekKey,
      driver_name: drv.driverName,
      pay_period_start: startIso || null,
      pay_period_end: endIso || null,
      payload: {
        week: weekData.week,
        driverName: drv.driverName,
        activeRate: drv.effectiveRate,
        isOverride: drv.manualOverridePct !== null,
        promoPaymentsTaken: drv.promoPaymentsTaken,
        dailyItems: dailyItems,
        deductions: deductions,
        summary: {
          trips: totalTrips,
          grossFare: drv.grossFare,
          tolls: drv.tolls,
          priceNoToll: drv.priceNoToll,
          driverPay: drv.driverPay,
          driverTotal: drv.driverTotal,
          cashCollected: drv.cashCollected,
          creditsDebits: drv.creditsDebits,
          refundsAdditions: drv.refundsAdditions,
          advancesAmount: advancesAmt,
          advancesFee: advancesFee,
          loanDeduction: drv.loanDeduction,
          driverBalance: drv.driverBalance
        }
      }
    });
  }
  return out;
}

function _collectBonusByMonthKey_(config, monthKeys, monthPayloadMap) {
  var bonusByMonthKey = {};
  for (var i = 0; i < (monthKeys || []).length; i++) {
    var mk = monthKeys[i];
    if (!mk || bonusByMonthKey[mk]) continue;
    var cachedPayload = monthPayloadMap && monthPayloadMap[mk];
    if (cachedPayload && cachedPayload.bonusSummary) {
      bonusByMonthKey[mk] = cachedPayload.bonusSummary;
      continue;
    }
    try {
      var mDoc = getDailyBalanceMonthData(config, mk, { forceRefresh: false, skipIndexSync: true }).data;
      if (mDoc && mDoc.bonusSummary) {
        bonusByMonthKey[mk] = mDoc.bonusSummary;
      }
    } catch (e) {
      // Optional month sheet
    }
  }
  return bonusByMonthKey;
}

/**
 * Builds the incremental sync payload (or batched historical backfill payload) without external HTTP calls.
 */
function syncPortalToSupabase(config, options) {
  var opts = options || {};
  var warnings = [];
  var useFastMode = !opts.forceFullRebuild && !opts.fullDriveScan && !opts.backfillKind;
  var syncRes = opts.syncResult;
  if (!syncRes && !opts.skipIndexRefresh && !opts.backfillKind) {
    syncRes = refreshPortalIndexAndCache(config, Boolean(opts.forceFullRebuild), { fastMode: useFastMode });
  }

  var ssAdmin = (syncRes && syncRes.indexEntries && syncRes.allRollupRows) ? null : getAdminSpreadsheet(config);
  var rawIndexEntries = (syncRes && syncRes.indexEntries) ? syncRes.indexEntries : readDriveIndex(ssAdmin);
  var indexEntries = dedupeRecordsByKey(
    rawIndexEntries,
    function (e) { return e.kind + "::" + e.key; },
    function (e) { return e.modifiedTime; }
  );
  if (syncRes && Array.isArray(syncRes.warnings) && syncRes.warnings.length > 0) {
    warnings = warnings.concat(syncRes.warnings);
  }
  var allMonthKeys = dedupeStringKeys(
    syncRes && syncRes.allMonthKeys
      ? syncRes.allMonthKeys
      : indexEntries.filter(function (e) { return e.kind === "daily_month"; }).map(function (e) { return e.key; })
  );
  var allWeekKeys = dedupeStringKeys(
    syncRes && syncRes.allWeekKeys
      ? syncRes.allWeekKeys
      : indexEntries.filter(function (e) { return e.kind === "weekly_payroll"; }).map(function (e) { return e.key; })
  );
  var rollupRowsAll = (syncRes && syncRes.allRollupRows) ? syncRes.allRollupRows : readFleetRollupCacheRows(ssAdmin);
  if (typeof deduplicateRollupRows === "function") {
    var activeFileByMonth = {};
    for (var ai = 0; ai < indexEntries.length; ai++) {
      if (indexEntries[ai].kind === "daily_month") {
        activeFileByMonth[indexEntries[ai].key] = indexEntries[ai].fileId;
      }
    }
    rollupRowsAll = deduplicateRollupRows(rollupRowsAll, Object.keys(activeFileByMonth).length > 0 ? activeFileByMonth : null);
  }

  if (opts.backfillKind === "dispatch") {
    var dispOffset = Math.max(0, Number(opts.offset || 0));
    var dispLimit = Math.max(1, Math.min(12, Number(opts.limit || 6)));
    var effSlice = allMonthKeys.slice(dispOffset, dispOffset + dispLimit);
    var wtData = config.workingTimeSpreadsheetId ? readWorkingTimeSpreadsheetOnce_(config, warnings) : null;
    var wtBonusKeys = wtData ? Object.keys(wtData.tabsByMonth || {}) : [];
    var dispatchBonusMap = dispOffset === 0 ? _collectBonusByMonthKey_(config, wtBonusKeys, {}) : {};
    var dispatchPayrolls = dispOffset === 0 ? buildDispatchPayrollRecords(config, warnings, wtData, dispatchBonusMap) : [];
    var perfSnap = computeRollingPerformanceKpis(rollupRowsAll, 6);
    var effAll = buildDispatchEfficiencyRecords(config, effSlice, null, warnings, wtData);
    var dedupedEffAll = dedupeRecordsByKey(effAll, function (r) { return r.month_key; });
    var dedupedDispatchPayrolls = dedupeRecordsByKey(dispatchPayrolls, function (r) { return r.period_key; }, function (r) { return r.modified_time; });
    return {
      ingestPayload: {
        action: "ingest",
        snapshots: [
          { snapshot_key: "performance_kpis", min_role: "dispatcher", payload: perfSnap }
        ],
        dispatchEfficiency: dedupedEffAll,
        dispatchPayrolls: dedupedDispatchPayrolls
      },
      summary: {
        mode: "backfill_dispatch",
        offset: dispOffset,
        processed: effSlice.length,
        total: allMonthKeys.length,
        hasMore: dispOffset + effSlice.length < allMonthKeys.length,
        dispatchEfficiencyCount: dedupedEffAll.length,
        dispatchPayrollCount: dedupedDispatchPayrolls.length,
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
    var dispatchPayrollBatch = [];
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
        driverPayslipBatch = driverPayslipBatch.concat(_buildDriverPayslipsInMemory_(wkRec.payload, dailyPayloadMap, config));
      }
    }

    if (opts.backfillKind === "daily" && slice.length > 0) {
      var wtAllForDaily = config.workingTimeSpreadsheetId ? readWorkingTimeSpreadsheetOnce_(config, warnings) : null;
      effBatch = buildDispatchEfficiencyRecords(config, slice, dailyPayloadMap, warnings, wtAllForDaily);
      if (wtAllForDaily && wtAllForDaily.tabs && wtAllForDaily.tabs.length > 0) {
        var sliceSet = {};
        for (var sIdx = 0; sIdx < slice.length; sIdx++) sliceSet[slice[sIdx]] = true;
        var filteredTabs = wtAllForDaily.tabs.filter(function (t) {
          var tMk = _normalizeSheetMonthKey(t.sheetName);
          return Boolean(tMk && sliceSet[tMk]);
        });
        if (filteredTabs.length > 0) {
          var bonusForSlice = _collectBonusByMonthKey_(config, slice, dailyPayloadMap);
          dispatchPayrollBatch = buildDispatchPayrollRecords(
            config,
            warnings,
            { fileUpdated: wtAllForDaily.fileUpdated, tabs: filteredTabs, tabsByMonth: wtAllForDaily.tabsByMonth },
            bonusForSlice
          );
        }
      }
    }

    dailyBatch = dedupeRecordsByKey(dailyBatch, function (r) { return r.month_key; }, function (r) { return r.modified_time; });
    effBatch = dedupeRecordsByKey(effBatch, function (r) { return r.month_key; });
    dispatchPayrollBatch = dedupeRecordsByKey(dispatchPayrollBatch, function (r) { return r.period_key; }, function (r) { return r.modified_time; });
    weeklyBatch = dedupeRecordsByKey(weeklyBatch, function (r) { return r.week_key; }, function (r) { return r.modified_time; });
    driverPayslipBatch = dedupeRecordsByKey(driverPayslipBatch, function (r) { return r.week_key + "\u0000" + String(r.driver_name || "").trim(); });

    return {
      ingestPayload: {
        action: "ingest",
        dailyMonths: dailyBatch,
        dispatchEfficiency: effBatch,
        dispatchPayrolls: dispatchPayrollBatch,
        weeklyPayrolls: weeklyBatch,
        driverPayslips: driverPayslipBatch
      },
      summary: {
        mode: "backfill_" + opts.backfillKind,
        offset: offset,
        processed: slice.length,
        total: targetKeys.length,
        hasMore: offset + slice.length < targetKeys.length,
        dispatchPayrollCount: dispatchPayrollBatch.length,
        driverPayslips: driverPayslipBatch.length,
        warnings: warnings
      }
    };
  }

  var forceRebuild = Boolean(opts.forceFullRebuild);
  var preloadedParsedByKey = (syncRes && syncRes.parsedMonthlyByKey) || {};
  var changedMonths = dedupeStringKeys((syncRes && syncRes.changedMonthKeys) ? syncRes.changedMonthKeys : []);
  if (forceRebuild && allMonthKeys.length > 0 && changedMonths.indexOf(allMonthKeys[0]) === -1) {
    changedMonths.unshift(allMonthKeys[0]);
  }
  if (changedMonths.length > 5) {
    changedMonths = changedMonths.slice(0, 5);
  }

  var changedWeeks = dedupeStringKeys((syncRes && syncRes.changedWeekKeys) ? syncRes.changedWeekKeys : []);
  if (forceRebuild && allWeekKeys.length > 0 && changedWeeks.indexOf(allWeekKeys[0]) === -1) {
    changedWeeks.unshift(allWeekKeys[0]);
  }
  if (changedWeeks.length > 6) {
    changedWeeks = changedWeeks.slice(0, 6);
  }

  var dailyRecords = [];
  var monthPayloadMap = {};
  for (var dmIdx = 0; dmIdx < changedMonths.length; dmIdx++) {
    var dRec = _buildDailyMonthRecord(config, changedMonths[dmIdx], preloadedParsedByKey, indexEntries);
    dailyRecords.push(dRec);
    monthPayloadMap[dRec.month_key] = dRec.payload;
  }

  // Always refresh Dispatch Efficiency & Payroll for the active recent period(s) using single-read WT (top 2 tabs on incremental refresh)
  var effTargetMonths = changedMonths.length > 0 ? changedMonths.slice() : (allMonthKeys.length > 0 ? [allMonthKeys[0]] : []);
  var wtBundle = config.workingTimeSpreadsheetId
    ? readWorkingTimeSpreadsheetOnce_(config, warnings, forceRebuild ? {} : { maxRecentTabs: 2 })
    : null;
  var bonusLookupKeys = effTargetMonths.slice();
  if (wtBundle && wtBundle.tabsByMonth) {
    var wtTabKeys = Object.keys(wtBundle.tabsByMonth);
    for (var wkTabIdx = 0; wkTabIdx < wtTabKeys.length; wkTabIdx++) {
      if (bonusLookupKeys.indexOf(wtTabKeys[wkTabIdx]) === -1) {
        bonusLookupKeys.push(wtTabKeys[wkTabIdx]);
      }
    }
  }
  var bonusByMonth = _collectBonusByMonthKey_(config, bonusLookupKeys, monthPayloadMap);
  var dispatchEffRecords = buildDispatchEfficiencyRecords(config, effTargetMonths, monthPayloadMap, warnings, wtBundle);
  var dispatchPayRecords = config.workingTimeSpreadsheetId
    ? buildDispatchPayrollRecords(config, warnings, wtBundle, bonusByMonth)
    : [];

  var weeklyRecords = [];
  var driverPayslips = [];
  var weekDataMap = {};
  for (var wkIdx = 0; wkIdx < changedWeeks.length; wkIdx++) {
    var wRec = _buildWeeklyPayrollRecord(config, changedWeeks[wkIdx]);
    weeklyRecords.push(wRec);
    weekDataMap[wRec.week_key] = wRec.payload;
    driverPayslips = driverPayslips.concat(_buildDriverPayslipsInMemory_(wRec.payload, monthPayloadMap, config));
  }

  // Reuse cached/single-open data for snapshots (use Drive modifiedTime gate on Master DB during fast Refresh)
  var forceMasterRead = true;
  var masterModIso = "";
  if (useFastMode && config.masterDbId && typeof DriveApp !== "undefined" && typeof PropertiesService !== "undefined") {
    try {
      masterModIso = DriveApp.getFileById(config.masterDbId).getLastUpdated().toISOString();
      var prevMasterMod = PropertiesService.getScriptProperties().getProperty("LAST_MASTER_DB_MOD_ISO") || "";
      if (prevMasterMod && prevMasterMod === masterModIso) {
        forceMasterRead = false;
      }
    } catch (e) {
      forceMasterRead = true;
    }
  }
  var ledgersRes = getLedgersData(config, { forceRefresh: forceMasterRead }).data;
  if (masterModIso && typeof PropertiesService !== "undefined") {
    try {
      PropertiesService.getScriptProperties().setProperty("LAST_MASTER_DB_MOD_ISO", masterModIso);
    } catch (e) {
      // Optional property update
    }
  }
  var latestWeekKey = allWeekKeys.length > 0 ? allWeekKeys[0] : null;
  var latestWeekData = latestWeekKey
    ? (weekDataMap[latestWeekKey] || getWeeklyPayrollData(config, latestWeekKey, { forceRefresh: false, skipIndexSync: true }).data)
    : null;
  var overviewRes = getFleetOverviewData(config, {
    forceRefresh: true,
    skipIndexSync: true,
    indexEntries: indexEntries,
    rollupRows: rollupRowsAll,
    ledgersData: ledgersRes,
    latestWeekData: latestWeekData
  }).data;
  var monthsMeta = indexEntries
    .filter(function (e) { return e.kind === "daily_month"; })
    .sort(function (a, b) { return b.key.localeCompare(a.key); })
    .map(_formatMonthMeta);
  var weeksMeta = indexEntries
    .filter(function (e) { return e.kind === "weekly_payroll"; })
    .sort(function (a, b) { return (b.periodEnd || b.modifiedTime).localeCompare(a.periodEnd || a.modifiedTime); })
    .map(_formatWeekMeta);
  var healthRes = getSystemHealthData(config, { indexEntries: indexEntries, rollupRows: rollupRowsAll });
  var perfKpis = computeRollingPerformanceKpis(rollupRowsAll, 6);

  var snapshots = [
    { snapshot_key: "overview", min_role: "dispatcher", payload: overviewRes },
    { snapshot_key: "daily_months_meta", min_role: "dispatcher", payload: monthsMeta },
    { snapshot_key: "payroll_weeks_meta", min_role: "ops", payload: weeksMeta },
    { snapshot_key: "ledgers", min_role: "ops", payload: ledgersRes },
    { snapshot_key: "system_health", min_role: "admin", payload: healthRes },
    { snapshot_key: "performance_kpis", min_role: "dispatcher", payload: perfKpis }
  ];

  var dedupedSnapshots = dedupeRecordsByKey(snapshots, function (r) { return r.snapshot_key; });
  var dedupedDailyRecords = dedupeRecordsByKey(dailyRecords, function (r) { return r.month_key; }, function (r) { return r.modified_time; });
  var dedupedDispatchEff = dedupeRecordsByKey(dispatchEffRecords, function (r) { return r.month_key; });
  var dedupedDispatchPay = dedupeRecordsByKey(dispatchPayRecords, function (r) { return r.period_key; }, function (r) { return r.modified_time; });
  var dedupedWeeklyRecords = dedupeRecordsByKey(weeklyRecords, function (r) { return r.week_key; }, function (r) { return r.modified_time; });
  var dedupedDriverPayslips = dedupeRecordsByKey(driverPayslips, function (r) { return r.week_key + "\u0000" + String(r.driver_name || "").trim(); });

  var nowIso = new Date().toISOString();
  return {
    ingestPayload: {
      action: "ingest",
      snapshots: dedupedSnapshots,
      dailyMonths: dedupedDailyRecords,
      dispatchEfficiency: dedupedDispatchEff,
      dispatchPayrolls: dedupedDispatchPay,
      weeklyPayrolls: dedupedWeeklyRecords,
      driverPayslips: dedupedDriverPayslips,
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
      syncedMonths: dedupedDailyRecords.length,
      syncedWeeks: dedupedWeeklyRecords.length,
      syncedDriverPayslips: dedupedDriverPayslips.length,
      dispatchEfficiencyMonths: dedupedDispatchEff.length,
      dispatchPayrollPeriods: dedupedDispatchPay.length,
      latestDailyDate: overviewRes.freshness ? overviewRes.freshness.latestDailyDate : null,
      syncedAt: nowIso,
      refreshedAt: nowIso,
      warnings: warnings
    }
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    dedupeRecordsByKey: dedupeRecordsByKey,
    dedupeStringKeys: dedupeStringKeys,
    syncPortalToSupabase: syncPortalToSupabase
  };
}
