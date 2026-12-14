/**
 * PayrollService.js
 * Pillar B Read-Only Adapter: Weekly Payroll (Settings 15-col, Advances 3% fee, & Printable Driver Payslip).
 */

function _formatWeekMeta(entry) {
  var satIso = null;
  if (entry.periodEnd) {
    var endObj = parseFlexibleDateObj(entry.periodEnd);
    if (endObj) {
      var dayOfWeek = endObj.getDay();
      var daysToSunday = (7 - dayOfWeek) % 7;
      var sat = new Date(endObj.getFullYear(), endObj.getMonth(), endObj.getDate() + daysToSunday + 6, 12, 0, 0, 0);
      satIso = dateObjToIso(sat);
    }
  }
  return {
    weekKey: entry.key,
    label: entry.label,
    fileName: entry.label,
    payPeriodStart: entry.periodStart || null,
    payPeriodEnd: entry.periodEnd || null,
    saturdayStamp: satIso,
    modifiedTime: entry.modifiedTime
  };
}

function _getIndexedWeeks(config, ssAdmin) {
  var entries = readDriveIndex(ssAdmin).filter(function (e) { return e.kind === "weekly_payroll"; });
  if (entries.length === 0 && config.weeklyReportsFolderId) {
    refreshPortalIndexAndCache(config, false);
    entries = readDriveIndex(ssAdmin).filter(function (e) { return e.kind === "weekly_payroll"; });
  }
  entries.sort(function (a, b) {
    var da = a.periodEnd || a.modifiedTime;
    var db = b.periodEnd || b.modifiedTime;
    return db.localeCompare(da);
  });
  return entries;
}

function listPayrollWeeksData(config, options) {
  var force = Boolean(options && options.forceRefresh);
  var skipSync = Boolean(options && options.skipIndexSync);
  var cache = getScriptCacheSafe();
  var ver = getCacheVersion();
  var cacheKey = "payrollWeeks_" + ver;
  if (!force && cache) {
    var cached = cacheGetChunked(cache, cacheKey);
    if (cached) return { data: cached, cached: true, cacheKey: cacheKey };
  }

  var ssAdmin = getAdminSpreadsheet(config);
  if (force && !skipSync) {
    refreshPortalIndexAndCache(config, false);
    ver = getCacheVersion();
    cacheKey = "payrollWeeks_" + ver;
  }
  var weeks = _getIndexedWeeks(config, ssAdmin).map(_formatWeekMeta);
  if (cache) cachePutChunked(cache, cacheKey, weeks, 900);
  return { data: weeks, cached: false, cacheKey: cacheKey };
}

function getWeeklyPayrollData(config, weekKey, options) {
  var force = Boolean(options && options.forceRefresh);
  var skipSync = Boolean(options && options.skipIndexSync);
  var ssAdmin = getAdminSpreadsheet(config);
  if (force && !skipSync) {
    refreshPortalIndexAndCache(config, false);
  }
  var entries = _getIndexedWeeks(config, ssAdmin);
  if (entries.length === 0) {
    var err = new Error("No weekly payroll spreadsheets found in DriveIndex.");
    err.code = "NOT_FOUND";
    throw err;
  }

  var target = entries[0];
  if (weekKey) {
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].key === weekKey) {
        target = entries[i];
        break;
      }
    }
  }

  var cache = getScriptCacheSafe();
  var ver = getCacheVersion();
  var cacheKey = "payrollWeek_" + target.key + "_" + ver;
  if (!force && cache) {
    var cached = cacheGetChunked(cache, cacheKey);
    if (cached) return { data: cached, cached: true, cacheKey: cacheKey };
  }

  var ssWeek = SpreadsheetApp.openById(target.fileId);
  var settingsSheet = ssWeek.getSheetByName("Settings");
  var settingsGrid = settingsSheet && settingsSheet.getLastRow() >= 2
    ? settingsSheet.getRange(1, 1, settingsSheet.getLastRow(), Math.min(15, settingsSheet.getLastColumn())).getValues()
    : [];
  var parsedSettings = parseLocalSettingsGrid(settingsGrid);

  var advSheet = ssWeek.getSheetByName("Advances");
  var advGrid = advSheet && advSheet.getLastRow() >= 2
    ? advSheet.getRange(1, 1, advSheet.getLastRow(), Math.min(5, advSheet.getLastColumn())).getValues()
    : [];
  var parsedAdv = parseAdvancesGrid(advGrid);

  var result = {
    week: _formatWeekMeta(target),
    availableWeeks: entries.map(_formatWeekMeta),
    settingsRows: parsedSettings.rows,
    settingsTotals: parsedSettings.totals,
    advances: parsedAdv.rows,
    advancesTotals: parsedAdv.totals
  };

  if (cache) cachePutChunked(cache, cacheKey, result, 1800);
  return { data: result, cached: false, cacheKey: cacheKey };
}

/**
 * Builds an itemized printable driver payslip combining weekly Settings, Advances,
 * and daily trip breakdown from the matching monthly Daily Balance sheet(s).
 */
function getDriverPayslipData(config, weekKey, driverName, options) {
  if (!driverName) {
    var dErr = new Error("Driver name is required.");
    dErr.code = "BAD_REQUEST";
    throw dErr;
  }
  var weekRes = getWeeklyPayrollData(config, weekKey, options);
  var weekData = weekRes.data;
  var targetNorm = String(driverName).trim().toLowerCase();

  var driverRow = null;
  for (var i = 0; i < weekData.settingsRows.length; i++) {
    if (weekData.settingsRows[i].driverName.toLowerCase() === targetNorm) {
      driverRow = weekData.settingsRows[i];
      break;
    }
  }
  if (!driverRow) {
    var nf = new Error("Driver not found in selected weekly payroll.");
    nf.code = "NOT_FOUND";
    throw nf;
  }

  var advancesAmt = 0;
  var advancesFee = 0;
  for (var a = 0; a < weekData.advances.length; a++) {
    if (weekData.advances[a].driverName.toLowerCase() === targetNorm) {
      advancesAmt += weekData.advances[a].amount;
      advancesFee += weekData.advances[a].fee;
    }
  }

  // Gather daily breakdown across any month overlapping [payPeriodStart, payPeriodEnd]
  var dailyItems = [];
  var startIso = weekData.week.payPeriodStart;
  var endIso = weekData.week.payPeriodEnd;
  if (startIso && endIso) {
    var startMk = startIso.slice(0, 7);
    var endMk = endIso.slice(0, 7);
    var monthKeys = startMk === endMk ? [startMk] : [startMk, endMk];
    for (var m = 0; m < monthKeys.length; m++) {
      try {
        var mRes = getDailyBalanceMonthData(config, monthKeys[m], {
          forceRefresh: Boolean(options && options.forceRefresh),
          skipIndexSync: true
        });
        var rows = mRes.data.rows;
        for (var r = 0; r < rows.length; r++) {
          var row = rows[r];
          if (row.driver.toLowerCase() === targetNorm && row.isoDate >= startIso && row.isoDate <= endIso) {
            var pNoToll = roundToTwo(row.grossFare - row.tolls);
            var dPay = roundToTwo(pNoToll * driverRow.effectiveRate);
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
      } catch (e) {
        // Daily sheet for month may not exist yet; continue gracefully
      }
    }
  }
  dailyItems.sort(function (x, y) { return x.isoDate.localeCompare(y.isoDate); });

  var deductions = [];
  if (driverRow.cashCollected !== 0) {
    deductions.push({ label: "Cash Collected", category: "cash", amount: -Math.abs(driverRow.cashCollected) });
  }
  if (driverRow.creditsDebits !== 0) {
    deductions.push({ label: "Credits & Debits", category: "credit_debit", amount: driverRow.creditsDebits });
  }
  if (advancesAmt > 0) {
    deductions.push({ label: "Cash Advances", category: "advance", amount: -Math.abs(roundToTwo(advancesAmt)) });
  }
  if (advancesFee > 0) {
    deductions.push({ label: "Advance Processing Fee (3%)", category: "advance_fee", amount: -Math.abs(roundToTwo(advancesFee)) });
  }
  if (driverRow.loanDeduction > 0) {
    deductions.push({ label: "Loan Installment Deduction", category: "loan", amount: -Math.abs(driverRow.loanDeduction) });
  }
  if (driverRow.refundsAdditions !== 0) {
    deductions.push({ label: "Refunds / Additions", category: "refund", amount: driverRow.refundsAdditions });
  }

  var totalTrips = 0;
  for (var t = 0; t < dailyItems.length; t++) totalTrips += dailyItems[t].trips;

  return {
    data: {
      week: weekData.week,
      driverName: driverRow.driverName,
      activeRate: driverRow.effectiveRate,
      isOverride: driverRow.manualOverridePct !== null,
      promoPaymentsTaken: driverRow.promoPaymentsTaken,
      dailyItems: dailyItems,
      summary: {
        trips: totalTrips,
        grossFare: driverRow.grossFare,
        tolls: driverRow.tolls,
        priceNoToll: driverRow.priceNoToll,
        driverPay: driverRow.driverPay,
        driverTotal: driverRow.driverTotal,
        cashCollected: driverRow.cashCollected,
        creditsDebits: driverRow.creditsDebits,
        refundsAdditions: driverRow.refundsAdditions,
        advancesAmount: roundToTwo(advancesAmt),
        advancesFee: roundToTwo(advancesFee),
        loanDeduction: driverRow.loanDeduction,
        driverBalance: driverRow.driverBalance,
        companyFee: driverRow.companyFee
      },
      deductions: deductions
    },
    cached: weekRes.cached
  };
}
