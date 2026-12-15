/**
 * DispatchAnalyticsService.js
 * Pillar D: Fleet Dispatch Efficiency (ratios, 20h window concurrency, driver labor allocation)
 * & Rolling 6-Month Performance KPI Benchmarks.
 * Matches AYOAH Go Dispatch-Efficiency-Ratio & Performance-Reports formulas identically.
 */

function _daParse() {
  return typeof roundToTwo === "function"
    ? { roundToTwo: roundToTwo }
    : require("./Parsers");
}

var DISPATCH_DAILY_OPERATING_WINDOW_HOURS = 20.0;
var DISPATCH_AVG_CONCURRENT = 1.95;

// Base weekday hours with Nour at 6h/day Mon-Fri:
// Sun: 0, Mon: 36, Tue: 36, Wed: 36, Thu: 26, Fri: 36, Sat: 10
var DISPATCH_HOURS_BY_DOW = [0, 36, 36, 36, 26, 36, 10];
var EXCLUDED_DISPATCH_TIMESHEET_NAMES = ["abdulrahman", "abdelrahman", "abdo", "fares"];
var FIXED_SCHEDULE_NOUR_DAILY_HOURS = 6;

function computeCalendarDispatchHours(year, monthOneBased) {
  var daysInMonth = new Date(year, monthOneBased, 0).getDate();
  var totalHours = 0;
  for (var day = 1; day <= daysInMonth; day++) {
    var dow = new Date(year, monthOneBased - 1, day).getDay();
    totalHours += DISPATCH_HOURS_BY_DOW[dow] || 0;
  }
  return _daParse().roundToTwo(totalHours);
}

function computeFixedNourMonthHours(year, monthOneBased, maxDayOfMonth) {
  var daysInMonth = new Date(year, monthOneBased, 0).getDate();
  var limitDay = (typeof maxDayOfMonth === "number" && maxDayOfMonth > 0 && maxDayOfMonth < daysInMonth)
    ? Math.floor(maxDayOfMonth)
    : daysInMonth;
  var total = 0;
  for (var day = 1; day <= limitDay; day++) {
    var dow = new Date(year, monthOneBased - 1, day).getDay();
    if (dow >= 1 && dow <= 5) {
      total += FIXED_SCHEDULE_NOUR_DAILY_HOURS;
    }
  }
  return _daParse().roundToTwo(total);
}

function _isExcludedDispatcherName(name) {
  var norm = String(name || "").trim().toLowerCase();
  for (var i = 0; i < EXCLUDED_DISPATCH_TIMESHEET_NAMES.length; i++) {
    if (norm.indexOf(EXCLUDED_DISPATCH_TIMESHEET_NAMES[i]) !== -1) return true;
  }
  return false;
}

/**
 * Pure parser for a monthly Working Time sheet tab (matching Dispatch-Pay-Sheet/Code.js).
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

  var r2 = _daParse().roundToTwo;
  function _sumColFallback(colIdx) {
    var s = 0;
    for (var r = headerRow + 1; r < grid.length; r++) {
      var lbl = String(grid[r][0] || "").trim().toLowerCase();
      if (lbl === "hour rate" || lbl === "compensation" || lbl === "total") break;
      var v = Number(grid[r][colIdx]);
      if (!isNaN(v)) s += v;
    }
    return r2(s);
  }

  if (totalRow === -1) {
    // Fallback for in-progress tabs missing a TOTAL row: sum daily numeric cells per WT/OT/DR column
    var fallbackValid = [];
    for (var f = 0; f < employees.length; f++) {
      var fEmp = employees[f];
      if (fEmp.wtCol !== -1) {
        fEmp.totalWT = _sumColFallback(fEmp.wtCol);
        fEmp.rate = rateRow !== -1 ? r2(Number(grid[rateRow][fEmp.wtCol] || 0)) : 0;
        fEmp.baseComp = compRow !== -1 ? r2(Number(grid[compRow][fEmp.wtCol] || 0)) : r2(fEmp.totalWT * fEmp.rate);
      } else if (fEmp.drCol !== -1) {
        fEmp.totalWT = _sumColFallback(fEmp.drCol);
        fEmp.rate = rateRow !== -1 ? r2(Number(grid[rateRow][fEmp.drCol] || 0)) : 0;
        fEmp.baseComp = compRow !== -1 ? r2(Number(grid[compRow][fEmp.drCol] || 0)) : r2((fEmp.totalWT * 0.5) * fEmp.rate);
        fEmp.isDR = true;
      }
      if (fEmp.otCol !== -1) {
        fEmp.totalOT = _sumColFallback(fEmp.otCol);
      }
      if (fEmp.totalWT === 0 && fEmp.totalOT === 0 && fEmp.baseComp === 0) continue;
      fallbackValid.push(fEmp);
    }
    return {
      sheetName: sheetName,
      mainLastCol: mainLastCol,
      employees: fallbackValid
    };
  }

  var validEmployees = [];
  for (var k = 0; k < employees.length; k++) {
    var emp = employees[k];
    if (emp.wtCol !== -1) {
      emp.totalWT = r2(Number(grid[totalRow][emp.wtCol] || 0));
      emp.rate = rateRow !== -1 ? r2(Number(grid[rateRow][emp.wtCol] || 0)) : 0;
      emp.baseComp = compRow !== -1 ? r2(Number(grid[compRow][emp.wtCol] || 0)) : 0;
    } else if (emp.drCol !== -1) {
      emp.totalWT = r2(Number(grid[totalRow][emp.drCol] || 0));
      emp.rate = rateRow !== -1 ? r2(Number(grid[rateRow][emp.drCol] || 0)) : 0;
      emp.baseComp = compRow !== -1 ? r2(Number(grid[compRow][emp.drCol] || 0)) : 0;
      emp.isDR = true;
    }
    if (emp.otCol !== -1) {
      emp.totalOT = r2(Number(grid[totalRow][emp.otCol] || 0));
    }
    if (emp.totalWT === 0 && emp.totalOT === 0 && emp.baseComp === 0) continue;
    validEmployees.push(emp);
  }

  return {
    sheetName: sheetName,
    mainLastCol: mainLastCol,
    employees: validEmployees
  };
}

function _normalizeSheetMonthKey(sheetName) {
  var clean = String(sheetName || "").trim();
  if (/\s\d{2}$/.test(clean)) {
    clean = clean.replace(/\s(\d{2})$/, " 20$1");
  }
  var parsed = typeof extractMonthAndYearFromFile === "function"
    ? extractMonthAndYearFromFile(clean, "")
    : require("./Parsers").extractMonthAndYearFromFile(clean, "");
  return parsed ? parsed.monthKey : null;
}

function _extractLaborFromTimesheetTab(parsedTab, year, monthOneBased, maxDayOfMonth) {
  var r2 = _daParse().roundToTwo;
  if (!parsedTab || !parsedTab.employees || parsedTab.employees.length === 0) return null;

  var wtSum = 0;
  var otSum = 0;
  var hasNour = false;
  var breakdown = [];
  for (var i = 0; i < parsedTab.employees.length; i++) {
    var emp = parsedTab.employees[i];
    if (emp.isDR || _isExcludedDispatcherName(emp.name)) continue;
    var regHrs = r2(emp.totalWT || 0);
    var otHrs = r2(emp.totalOT || 0);
    wtSum += regHrs;
    otSum += otHrs;
    breakdown.push({
      name: emp.name,
      regularHours: regHrs,
      overtimeHours: otHrs,
      totalHours: r2(regHrs + otHrs),
      source: "Timesheet"
    });
    if (emp.name.toLowerCase().trim() === "nour") hasNour = true;
  }

  if (!hasNour) {
    var nourHrs = computeFixedNourMonthHours(year, monthOneBased, maxDayOfMonth);
    wtSum += nourHrs;
    breakdown.push({
      name: "Nour",
      regularHours: nourHrs,
      overtimeHours: 0,
      totalHours: nourHrs,
      source: "Fixed Schedule (6h/day, 5d/wk · Self-calc)"
    });
  }

  return {
    standardHours: r2(wtSum),
    overtimeHours: r2(otSum),
    source: "timesheet",
    label: "Timesheet (" + parsedTab.sheetName + ") + Fixed Nour (6h/day, 5d/wk)",
    dispatcherBreakdown: breakdown
  };
}

/**
 * Pure computation of monthly Fleet Dispatch Efficiency & Allocation matching AnalysisBuilder.js.
 */
function computeDispatchEfficiencyMonth(monthRes, laborInput) {
  var r2 = _daParse().roundToTwo;
  var meta = monthRes.month;
  var daysInMonth = new Date(meta.year, meta.month, 0).getDate();
  var labor = laborInput || {
    standardHours: computeCalendarDispatchHours(meta.year, meta.month),
    overtimeHours: 0,
    source: "calendar_fallback",
    label: "Calendar Schedule (36h M/T/W/F, 26h Thu, 10h Sat)",
    dispatcherBreakdown: []
  };

  var totalDriverHours = r2(monthRes.totals ? monthRes.totals.hours : 0);
  var totalTrips = Number(monthRes.totals ? monthRes.totals.trips : 0);
  var standardDispatchHours = r2(labor.standardHours);
  var overtimeHours = r2(labor.overtimeHours || 0);
  var totalDispatchHours = r2(standardDispatchHours + overtimeHours);

  var fleetDispatchRatio = totalDriverHours > 0 ? Number((totalDispatchHours / totalDriverHours).toFixed(4)) : 0;
  var supportMinsPerRoadHour = r2(fleetDispatchRatio * 60);
  var driverLeverageRatio = totalDispatchHours > 0 ? Number((totalDriverHours / totalDispatchHours).toFixed(2)) : 0;
  var estConcurrentCars = totalDriverHours > 0
    ? Number(((totalDriverHours / daysInMonth) / DISPATCH_DAILY_OPERATING_WINDOW_HOURS).toFixed(2))
    : 0;
  var liveCarsPerDispatcher = estConcurrentCars > 0
    ? Number((estConcurrentCars / DISPATCH_AVG_CONCURRENT).toFixed(2))
    : 0;

  var summaries = monthRes.driverSummaries || [];
  var drivers = summaries.map(function (d) {
    var hrs = r2(d.hours);
    var trips = Number(d.trips || 0);
    var sharePct = totalDriverHours > 0 ? Number(((hrs / totalDriverHours) * 100).toFixed(1)) : 0;
    var allocDisp = r2(hrs * fleetDispatchRatio);
    return {
      driverName: d.driver,
      driverHours: hrs,
      shareOfFleetPct: sharePct,
      allocatedDispatchHours: allocDisp,
      completedTrips: trips,
      tripsPerDriverHour: hrs > 0 ? Number((trips / hrs).toFixed(2)) : 0,
      tripsPerDispatchHour: allocDisp > 0 ? Number((trips / allocDisp).toFixed(2)) : 0
    };
  });

  return {
    monthKey: meta.monthKey,
    label: meta.label,
    year: meta.year,
    month: meta.month,
    daysInMonth: daysInMonth,
    laborSource: labor.source,
    laborSourceLabel: labor.label,
    totalDriverHours: totalDriverHours,
    standardDispatchHours: standardDispatchHours,
    overtimeHours: overtimeHours,
    totalDispatchHours: totalDispatchHours,
    fleetDispatchRatio: fleetDispatchRatio,
    supportMinsPerRoadHour: supportMinsPerRoadHour,
    driverLeverageRatio: driverLeverageRatio,
    estConcurrentCars: estConcurrentCars,
    liveCarsPerDispatcher: liveCarsPerDispatcher,
    operatingWindowHours: DISPATCH_DAILY_OPERATING_WINDOW_HOURS,
    avgConcurrentDispatchers: DISPATCH_AVG_CONCURRENT,
    totalTrips: totalTrips,
    dispatcherBreakdown: Array.isArray(labor.dispatcherBreakdown) ? labor.dispatcherBreakdown : [],
    drivers: drivers
  };
}

/**
 * Pure computation of Performance-Reports rolling 6-month KPI benchmarks from rollup rows.
 */
function computeRollingPerformanceKpis(rollupRows, maxMonths) {
  var r2 = _daParse().roundToTwo;
  var limit = typeof maxMonths === "number" ? maxMonths : 6;
  var byMonth = {};

  for (var i = 0; i < (rollupRows || []).length; i++) {
    var row = rollupRows[i];
    if (!row || !row.monthKey) continue;
    if (!byMonth[row.monthKey]) {
      byMonth[row.monthKey] = {
        monthKey: row.monthKey,
        grossCredit: 0,
        hours: 0,
        trips: 0,
        daysSet: {},
        weeksSet: {}
      };
    }
    var m = byMonth[row.monthKey];
    m.grossCredit += Number(row.totalCredit || 0);
    m.hours += Number(row.hoursWorked || 0);
    m.trips += Number(row.trips || 0);
    if (row.isoDate) {
      m.daysSet[row.isoDate] = true;
      var parts = row.isoDate.split("-");
      if (parts.length === 3) {
        var dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
        var dow = dt.getDay();
        var sun = new Date(dt.getTime() - dow * 86400000);
        m.weeksSet[sun.toISOString().slice(0, 10)] = true;
      }
    }
  }

  var sortedKeys = Object.keys(byMonth).sort();
  if (sortedKeys.length > limit) {
    sortedKeys = sortedKeys.slice(sortedKeys.length - limit);
  }

  var monthNamesShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var series = [];
  for (var k = 0; k < sortedKeys.length; k++) {
    var cur = byMonth[sortedKeys[k]];
    var prev = k > 0 ? byMonth[sortedKeys[k - 1]] : null;
    var activeDays = Object.keys(cur.daysSet).length;
    var activeWeeks = Object.keys(cur.weeksSet).length;
    var kp = cur.monthKey.split("-");
    var label = kp.length === 2 ? (monthNamesShort[Number(kp[1]) - 1] + " " + kp[0]) : cur.monthKey;

    var momGrowth = prev && prev.grossCredit > 0
      ? Number((((cur.grossCredit - prev.grossCredit) / prev.grossCredit) * 100).toFixed(2))
      : null;

    series.push({
      monthKey: cur.monthKey,
      label: label,
      grossCredit: r2(cur.grossCredit),
      momGrowthPct: momGrowth,
      activeWeeks: activeWeeks,
      activeDays: activeDays,
      avgWeeklyGross: activeWeeks > 0 ? r2(cur.grossCredit / activeWeeks) : 0,
      avgDailyGross: activeDays > 0 ? r2(cur.grossCredit / activeDays) : 0,
      totalHours: r2(cur.hours),
      totalTrips: cur.trips,
      driverAvgHourlyGross: cur.hours > 0 ? r2(cur.grossCredit / cur.hours) : 0,
      tripsPerDriverHour: cur.hours > 0 ? Number((cur.trips / cur.hours).toFixed(2)) : 0
    });
  }

  var latest = series.length > 0 ? series[series.length - 1] : null;
  return {
    monthsAnalyzed: series.length,
    latestMomGrowthPct: latest ? latest.momGrowthPct : null,
    avgWeeklyGross: latest ? latest.avgWeeklyGross : 0,
    avgDailyGross: latest ? latest.avgDailyGross : 0,
    driverAvgHourlyGross: latest ? latest.driverAvgHourlyGross : 0,
    tripsPerDriverHour: latest ? latest.tripsPerDriverHour : 0,
    series: series
  };
}

function _canAccessSpreadsheetId_(fileId) {
  if (!fileId) return false;
  try {
    DriveApp.getFileById(fileId).getName();
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Opens the Working Time spreadsheet at most once, reading every tab once and indexing
 * both an ordered array of parsed tabs and a lookup map keyed by YYYY-MM monthKey.
 */
function readWorkingTimeSpreadsheetOnce_(config, warnings, options) {
  var opts = options || {};
  var maxRecentTabs = typeof opts.maxRecentTabs === "number" && opts.maxRecentTabs > 0 ? opts.maxRecentTabs : 0;
  var result = { fileUpdated: null, tabs: [], tabsByMonth: {} };
  if (!config || !config.workingTimeSpreadsheetId) {
    if (warnings) warnings.push("WORKING_TIME_SPREADSHEET_ID not configured; using calendar dispatch schedule.");
    return result;
  }
  if (!_canAccessSpreadsheetId_(config.workingTimeSpreadsheetId)) {
    if (warnings) warnings.push("Working Time spreadsheet is not shared with info@ayoahgo.com yet — using calendar schedule fallback.");
    return result;
  }
  try {
    var ssWt = SpreadsheetApp.openById(config.workingTimeSpreadsheetId);
    try {
      result.fileUpdated = DriveApp.getFileById(config.workingTimeSpreadsheetId).getLastUpdated().toISOString();
    } catch (e) {
      // Optional Drive metadata
    }
    var sheets = ssWt.getSheets();
    var sheetMetaList = [];
    for (var s = 0; s < sheets.length; s++) {
      var shObj = sheets[s];
      var shName = shObj.getName();
      sheetMetaList.push({ sh: shObj, sheetName: shName, monthKey: _normalizeSheetMonthKey(shName) });
    }
    var targets = sheetMetaList;
    if (maxRecentTabs > 0) {
      var withMonth = sheetMetaList.filter(function (item) { return Boolean(item.monthKey); });
      withMonth.sort(function (a, b) { return b.monthKey.localeCompare(a.monthKey); });
      targets = withMonth.slice(0, maxRecentTabs);
    }
    for (var i = 0; i < targets.length; i++) {
      var sh = targets[i].sh;
      var sName = targets[i].sheetName;
      if (sh.getLastRow() < 3 || sh.getLastColumn() < 2) continue;
      var grid = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
      var parsed = parseWorkingTimeSheetTab(grid, sName);
      if (parsed && parsed.employees.length > 0) {
        result.tabs.push({ sheetName: sName, parsed: parsed });
        var mk = targets[i].monthKey;
        if (mk) {
          result.tabsByMonth[mk] = parsed;
        }
      }
    }
  } catch (e) {
    if (warnings) warnings.push("Working Time spreadsheet inaccessible; using calendar schedule fallback.");
  }
  return result;
}

function buildWorkingTimeTabsByMonthKey_(config, warnings) {
  return readWorkingTimeSpreadsheetOnce_(config, warnings).tabsByMonth;
}

function buildDispatchEfficiencyRecords(config, monthKeys, cachedMonthPayloads, warnings, preloadedWt) {
  var tabsByMonth = preloadedWt ? preloadedWt.tabsByMonth : buildWorkingTimeTabsByMonthKey_(config, warnings);
  var out = [];
  var now = new Date();
  var curYear = now.getFullYear();
  var curMonth = now.getMonth() + 1;

  for (var i = 0; i < monthKeys.length; i++) {
    var mk = monthKeys[i];
    var mRes = (cachedMonthPayloads && cachedMonthPayloads[mk])
      ? cachedMonthPayloads[mk]
      : getDailyBalanceMonthData(config, mk, { forceRefresh: false, skipIndexSync: true }).data;

    var maxDayOfMonth = null;
    if (mRes && mRes.month && mRes.month.year === curYear && mRes.month.month === curMonth && Array.isArray(mRes.rows) && mRes.rows.length > 0) {
      var maxIso = "";
      for (var r = 0; r < mRes.rows.length; r++) {
        var iso = String(mRes.rows[r].isoDate || "");
        if (iso.indexOf(mk + "-") === 0 && iso > maxIso) {
          maxIso = iso;
        }
      }
      if (maxIso.length === 10) {
        var parsedDay = parseInt(maxIso.slice(8, 10), 10);
        if (!isNaN(parsedDay) && parsedDay > 0) maxDayOfMonth = parsedDay;
      }
    }

    var labor = null;
    if (tabsByMonth[mk]) {
      labor = _extractLaborFromTimesheetTab(tabsByMonth[mk], mRes.month.year, mRes.month.month, maxDayOfMonth);
    }
    var eff = computeDispatchEfficiencyMonth(mRes, labor);
    out.push({
      month_key: eff.monthKey,
      label: eff.label,
      year: eff.year,
      month: eff.month,
      payload: eff
    });
  }
  return out;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    computeCalendarDispatchHours: computeCalendarDispatchHours,
    computeFixedNourMonthHours: computeFixedNourMonthHours,
    parseWorkingTimeSheetTab: parseWorkingTimeSheetTab,
    computeDispatchEfficiencyMonth: computeDispatchEfficiencyMonth,
    computeRollingPerformanceKpis: computeRollingPerformanceKpis
  };
}
