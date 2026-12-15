/**
 * DispatchPayrollService.js
 * Pillar E: Dispatcher Payroll & EGP Bonus Pool Calculator + LockService Dual-Write into Google Sheets.
 * Replicates AYOAH Go Dispatch-Pay-Sheet/Code.js math cleanly and safely.
 */

function _dpParse() {
  return typeof roundToTwo === "function"
    ? { roundToTwo: roundToTwo }
    : require("./Parsers");
}

var DEFAULT_BONUS_LEADERS = ["nour", "muhammad"];
var DEFAULT_BONUS_EXCLUDED = ["mohanad"];

/**
 * Pure bonus pool distribution calculation matching Dispatch-Pay-Sheet/Code.js.
 * Leaders receive 2 shares, eligible regular dispatchers receive 1 share, DR and excluded staff receive 0.
 */
function computeDispatchPayrollWithBonus(rawEmployees, options) {
  var r2 = _dpParse().roundToTwo;
  var opts = options || {};
  var bonusUsd = Math.max(0, Number(opts.bonusUsdPool || 0));
  var usdToEgpRate = Math.max(0, Number(opts.usdToEgpRate || 0));
  var totalEgp = r2(bonusUsd * usdToEgpRate);

  var leadersList = Array.isArray(opts.leaders)
    ? opts.leaders.map(function (s) { return String(s || "").trim().toLowerCase(); }).filter(Boolean)
    : DEFAULT_BONUS_LEADERS;
  var excludedList = Array.isArray(opts.excluded)
    ? opts.excluded.map(function (s) { return String(s || "").trim().toLowerCase(); }).filter(Boolean)
    : DEFAULT_BONUS_EXCLUDED;

  var sourceEmployees = (rawEmployees || []).slice();
  var hasNour = sourceEmployees.some(function (emp) {
    return String((emp && emp.name) || "").trim().toLowerCase() === "nour";
  });
  if (!hasNour && opts.includeSelfCalcNour !== false) {
    sourceEmployees.unshift({
      name: "Nour",
      isDR: false,
      isSelfCalculated: true,
      note: "Self-calc (~6h/day, 5d/wk)",
      totalWT: 0,
      totalOT: 0,
      rate: 0,
      baseComp: 0
    });
  }

  var activeLeaderCount = 0;
  var eligibleDispatchers = 0;
  var mapped = sourceEmployees.map(function (emp) {
    var lower = String(emp.name || "").trim().toLowerCase();
    var isLeader = leadersList.indexOf(lower) !== -1;
    var isExcluded = excludedList.indexOf(lower) !== -1;
    if (!emp.isDR && !isExcluded) {
      if (isLeader) {
        activeLeaderCount++;
      } else {
        eligibleDispatchers++;
      }
    }
    return {
      name: emp.name,
      isDR: Boolean(emp.isDR),
      isSelfCalculated: Boolean(emp.isSelfCalculated),
      note: emp.note ? String(emp.note) : undefined,
      totalWT: r2(emp.totalWT),
      displayWT: emp.isDR ? r2(Number(emp.totalWT || 0) * 0.5) : r2(emp.totalWT),
      totalOT: r2(emp.totalOT),
      rate: r2(emp.rate),
      baseComp: r2(emp.baseComp),
      isLeader: isLeader,
      isExcludedFromBonus: isExcluded,
      bonus: 0,
      totalComp: r2(emp.baseComp)
    };
  });

  var totalShares = totalEgp > 0 ? (activeLeaderCount * 2) + eligibleDispatchers : 0;
  var valuePerShare = totalShares > 0 ? totalEgp / totalShares : 0;

  var grandWT = 0;
  var grandOT = 0;
  var grandBase = 0;
  var grandBonus = 0;
  var grandTotal = 0;

  for (var i = 0; i < mapped.length; i++) {
    var row = mapped[i];
    if (totalEgp > 0 && !row.isDR && !row.isExcludedFromBonus) {
      row.bonus = r2(row.isLeader ? valuePerShare * 2 : valuePerShare);
    } else {
      row.bonus = 0;
    }
    row.totalComp = r2(row.baseComp + row.bonus);

    grandWT = r2(grandWT + row.displayWT);
    grandOT = r2(grandOT + row.totalOT);
    grandBase = r2(grandBase + row.baseComp);
    grandBonus = r2(grandBonus + row.bonus);
    grandTotal = r2(grandTotal + row.totalComp);
  }

  return {
    totalEgpPool: totalEgp,
    employees: mapped,
    totals: {
      totalWT: grandWT,
      totalOT: grandOT,
      baseComp: grandBase,
      bonus: grandBonus,
      totalComp: grandTotal
    }
  };
}

function _buildDispatchPeriodRecordFromTab(parsedTab, sheetName, modifiedIso, bonusOpts) {
  var label = sheetName;
  if (/\s\d{2}$/.test(label)) {
    label = label.replace(/\s(\d{2})$/, " 20$1");
  }
  var mk = _normalizeSheetMonthKey(sheetName) || sheetName.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  var computed = computeDispatchPayrollWithBonus(parsedTab.employees, bonusOpts || { bonusUsdPool: 0, usdToEgpRate: 0 });
  return {
    period_key: mk,
    label: label,
    modified_time: modifiedIso || null,
    payload: {
      periodKey: mk,
      label: label,
      sheetName: sheetName,
      modifiedTime: modifiedIso || null,
      bonusUsdPool: Number((bonusOpts && bonusOpts.bonusUsdPool) || 0),
      bonusSource: (bonusOpts && bonusOpts.bonusSource) || "manual",
      bonusSheetGrandTotal: (bonusOpts && typeof bonusOpts.bonusSheetGrandTotal === "number") ? bonusOpts.bonusSheetGrandTotal : undefined,
      bonusQualifiedCount: (bonusOpts && typeof bonusOpts.bonusQualifiedCount === "number") ? bonusOpts.bonusQualifiedCount : undefined,
      usdToEgpRate: Number((bonusOpts && bonusOpts.usdToEgpRate) || 0),
      totalEgpPool: computed.totalEgpPool,
      employees: computed.employees,
      totals: computed.totals,
      committedAt: (bonusOpts && bonusOpts.committedAt) || null
    }
  };
}

function buildDispatchPayrollRecords(config, warnings, preloadedWt, bonusByMonthKey) {
  if (!config.workingTimeSpreadsheetId) {
    return [];
  }
  var wt = preloadedWt || readWorkingTimeSpreadsheetOnce_(config, warnings);
  var records = [];
  for (var i = 0; i < wt.tabs.length; i++) {
    var entry = wt.tabs[i];
    var mk = _normalizeSheetMonthKey(entry.sheetName);
    var bInfo = mk && bonusByMonthKey ? bonusByMonthKey[mk] : null;
    records.push(
      _buildDispatchPeriodRecordFromTab(entry.parsed, entry.sheetName, wt.fileUpdated, {
        bonusUsdPool: bInfo ? Number(bInfo.bonusUsdPool || 0) : 0,
        bonusSource: bInfo && bInfo.hasBonusSheet ? "daily_balance_bonus_sheet" : "manual",
        bonusSheetGrandTotal: bInfo ? Number(bInfo.grandTotalCredit || 0) : undefined,
        bonusQualifiedCount: bInfo ? Number(bInfo.qualifiedEntriesCount || 0) : undefined,
        usdToEgpRate: 0
      })
    );
  }
  return records;
}

/**
 * Dual-Write (LockService): Writes Management Summary + Individual Payslip blocks cleanly to the right
 * of the active timesheet columns (mainLastCol + 2) without touching formulas or input rows,
 * then returns the updated DispatchPayrollRecord for immediate Supabase upsert.
 */
function commitDispatchPayrollToSheet(config, payload) {
  assertConfigKeys(config, ["workingTimeSpreadsheetId"]);
  if (!_canAccessSpreadsheetId_(config.workingTimeSpreadsheetId)) {
    var permErr = new Error("Working Time spreadsheet is not shared with info@ayoahgo.com (Editor permission required).");
    permErr.code = "FORBIDDEN";
    throw permErr;
  }
  var sheetName = String((payload && payload.sheetName) || "").trim();
  if (!sheetName) {
    var bErr = new Error("sheetName is required.");
    bErr.code = "BAD_REQUEST";
    throw bErr;
  }

  var bonusUsdPool = Math.max(0, Number(payload.bonusUsdPool || 0));
  var usdToEgpRate = Math.max(0, Number(payload.usdToEgpRate || 0));
  var leaders = Array.isArray(payload.leaders) ? payload.leaders : DEFAULT_BONUS_LEADERS;
  var excluded = Array.isArray(payload.excluded) ? payload.excluded : DEFAULT_BONUS_EXCLUDED;
  var nowIso = new Date().toISOString();

  return withScriptLock(function () {
    var ssWt = SpreadsheetApp.openById(config.workingTimeSpreadsheetId);
    var sheet = ssWt.getSheetByName(sheetName);
    if (!sheet) {
      var nfErr = new Error("Timesheet tab '" + sheetName + "' not found.");
      nfErr.code = "NOT_FOUND";
      throw nfErr;
    }

    var grid = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
    var parsed = parseWorkingTimeSheetTab(grid, sheetName);
    if (!parsed || parsed.employees.length === 0) {
      var pErr = new Error("Could not find valid dispatcher timesheet columns (TOTAL / WT / OT) on tab '" + sheetName + "'.");
      pErr.code = "BAD_REQUEST";
      throw pErr;
    }

    var record = _buildDispatchPeriodRecordFromTab(parsed, sheetName, nowIso, {
      bonusUsdPool: bonusUsdPool,
      usdToEgpRate: usdToEgpRate,
      leaders: leaders,
      excluded: excluded,
      committedAt: nowIso
    });
    var period = record.payload;

    var startCol = parsed.mainLastCol + 2;
    var numCols = 7;
    var requiredCols = startCol + numCols - 1;
    if (sheet.getMaxColumns() < requiredCols) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), requiredCols - sheet.getMaxColumns());
    }
    if (sheet.getMaxColumns() >= startCol) {
      sheet.getRange(1, startCol, sheet.getMaxRows(), sheet.getMaxColumns() - startCol + 1).clear();
    }

    var mgtData = [
      ["MANAGEMENT SUMMARY", "", "", "", "", "", ""],
      ["Employee Name", "Total WT", "Total OT", "Hour Rate", "Base Comp", "Bonus", "Total Comp"]
    ];
    for (var i = 0; i < period.employees.length; i++) {
      var emp = period.employees[i];
      if (emp.isSelfCalculated) {
        mgtData.push([emp.name + " (Self-Calc)", "Self-calc", 0, 0, 0, emp.bonus, emp.totalComp]);
      } else {
        mgtData.push([emp.name, emp.displayWT, emp.totalOT, emp.rate, emp.baseComp, emp.bonus, emp.totalComp]);
      }
    }
    mgtData.push(["GRAND TOTAL", period.totals.totalWT, period.totals.totalOT, "", period.totals.baseComp, period.totals.bonus, period.totals.totalComp]);

    var currentRow = 2;
    sheet.getRange(currentRow, startCol, mgtData.length, numCols).setValues(mgtData).setVerticalAlignment("middle");
    sheet.getRange(currentRow, startCol, 1, numCols).merge().setFontWeight("bold").setBackground("#2C333B").setFontColor("#D4AF37").setHorizontalAlignment("center");
    sheet.getRange(currentRow + 1, startCol, 1, numCols).setFontWeight("bold").setBackground("#efefef");
    sheet.getRange(currentRow + mgtData.length - 1, startCol, 1, numCols).setFontWeight("bold").setBackground("#efefef");
    sheet.getRange(currentRow + 2, startCol + 3, mgtData.length - 2, 4).setNumberFormat("\"E£\"#,##0.00");
    sheet.getRange(currentRow, startCol, mgtData.length, numCols).setBorder(true, true, true, true, true, true);

    currentRow += mgtData.length + 3;
    for (var p = 0; p < period.employees.length; p++) {
      var eRow = period.employees[p];
      if (eRow.isSelfCalculated && eRow.bonus <= 0) continue;
      var slipRows = eRow.isSelfCalculated
        ? [
            ["PAYSLIP: " + eRow.name, "", "", "", "", "", ""],
            ["Pay Period:", "", "", "", "", period.label, ""],
            ["Schedule:", "", "", "", "", "~6h/day, 5d/wk (Self-calc)", ""],
            ["Base Compensation:", "", "", "", "", "Self-calculated", ""]
          ]
        : eRow.isDR
        ? [
            ["PAYSLIP: " + eRow.name, "", "", "", "", "", ""],
            ["Pay Period:", "", "", "", "", period.label, ""],
            ["Total Drivers Handled:", "", "", "", "", eRow.totalWT, ""],
            ["Rate Per Driver:", "", "", "", "", eRow.rate, ""],
            ["Base Compensation:", "", "", "", "", eRow.baseComp, ""]
          ]
        : [
            ["PAYSLIP: " + eRow.name, "", "", "", "", "", ""],
            ["Pay Period:", "", "", "", "", period.label, ""],
            ["Total Regular Hours (WT):", "", "", "", "", eRow.totalWT, ""],
            ["Total Overtime Hours (OT):", "", "", "", "", eRow.totalOT, ""],
            ["Hourly Rate:", "", "", "", "", eRow.rate, ""],
            ["Base Compensation:", "", "", "", "", eRow.baseComp, ""]
          ];
      if (eRow.bonus > 0) {
        slipRows.push(["Bonus:", "", "", "", "", eRow.bonus, ""]);
      }
      slipRows.push(["Total Compensation:", "", "", "", "", eRow.totalComp, ""]);

      sheet.getRange(currentRow, startCol, slipRows.length, numCols).setValues(slipRows).setVerticalAlignment("middle");
      sheet.getRange(currentRow, startCol, 1, numCols).merge().setFontWeight("bold").setBackground("#3B444F").setFontColor("#F0DC82").setHorizontalAlignment("center");
      for (var r = 1; r < slipRows.length; r++) {
        sheet.getRange(currentRow + r, startCol, 1, 5).merge();
        sheet.getRange(currentRow + r, startCol + 5, 1, 2).merge().setHorizontalAlignment("right");
      }
      sheet.getRange(currentRow + 1, startCol, slipRows.length - 1, 5).setFontWeight("bold");
      var currStart = eRow.isDR ? 3 : 4;
      sheet.getRange(currentRow + currStart, startCol + 5, slipRows.length - currStart, 2).setNumberFormat("\"E£\"#,##0.00");
      sheet.getRange(currentRow, startCol, slipRows.length, numCols).setBorder(true, true, true, true, false, true);
      currentRow += slipRows.length + 2;
    }

    return record;
  }, 15000);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    DEFAULT_BONUS_LEADERS: DEFAULT_BONUS_LEADERS,
    DEFAULT_BONUS_EXCLUDED: DEFAULT_BONUS_EXCLUDED,
    computeDispatchPayrollWithBonus: computeDispatchPayrollWithBonus
  };
}
