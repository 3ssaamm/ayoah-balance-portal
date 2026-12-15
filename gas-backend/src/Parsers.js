/**
 * Parsers.js
 * Pure, side-effect-free parsing and mathematical rules for AYOAH Go Sheets.
 * Enforces strict A:K column isolation, header-name mapping, Total-row defense,
 * 2-Monday promo expiration, 80/90% tiered rates, and ISO date normalization.
 */

var MONTH_NAMES_MAP = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
  july: 6, august: 7, september: 8, october: 9, november: 10, december: 11
};

var MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

function roundToTwo(num) {
  var n = Number(num);
  if (isNaN(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function parseMoney(val) {
  if (typeof val === "number") {
    return isNaN(val) ? 0 : val;
  }
  if (val === null || val === undefined) return 0;
  var str = String(val).trim();
  if (!str) return 0;
  var isParenNeg = /^\(.*\)$/.test(str);
  var cleaned = str.replace(/[$,\s()]/g, "");
  var num = parseFloat(cleaned);
  if (isNaN(num)) return 0;
  return isParenNeg ? -Math.abs(num) : num;
}

function parseNullableNumber(val) {
  if (val === null || val === undefined || String(val).trim() === "") return null;
  if (typeof val === "number") return isNaN(val) ? null : val;
  var str = String(val).trim().replace(/[$,%\s,]/g, "");
  var num = parseFloat(str);
  return isNaN(num) ? null : num;
}

function isSummaryOrTotalRow(name) {
  var s = String(name || "").trim().toLowerCase();
  if (!s) return true;
  if (s === "total" || s.indexOf("total") === 0 || s === "grand total" || s === "subtotal" || s === "sum" || s === "driver") {
    return true;
  }
  return false;
}

function formatIsoDate(year, monthOneBased, day) {
  var y = String(year);
  var m = (monthOneBased < 10 ? "0" : "") + monthOneBased;
  var d = (day < 10 ? "0" : "") + day;
  return y + "-" + m + "-" + d;
}

function _extractYmdFromDate(val, timeZone) {
  if (timeZone && typeof Utilities !== "undefined" && Utilities && typeof Utilities.formatDate === "function") {
    var ymd = Utilities.formatDate(val, timeZone, "yyyy-MM-dd");
    var p = ymd.split("-");
    if (p.length === 3) {
      return {
        year: Number(p[0]),
        monthOneBased: Number(p[1]),
        day: Number(p[2])
      };
    }
  }
  return {
    year: val.getFullYear(),
    monthOneBased: val.getMonth() + 1,
    day: val.getDate()
  };
}

function parseFlexibleDateObj(val, timeZone) {
  if (!val) return null;
  if (val instanceof Date && !isNaN(val.getTime())) {
    var ymd = _extractYmdFromDate(val, timeZone);
    return new Date(ymd.year, ymd.monthOneBased - 1, ymd.day, 12, 0, 0, 0);
  }
  var str = String(val).trim();
  if (!str) return null;

  var mIso = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (mIso) {
    return new Date(Number(mIso[1]), Number(mIso[2]) - 1, Number(mIso[3]), 12, 0, 0, 0);
  }

  var mUs = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (mUs) {
    var n1 = Number(mUs[1]);
    var n2 = Number(mUs[2]);
    var yr = Number(mUs[3]);
    if (yr < 100) yr += 2000;
    var month = n1 > 12 ? n2 : n1;
    var day = n1 > 12 ? n1 : n2;
    return new Date(yr, month - 1, day, 12, 0, 0, 0);
  }

  var d = new Date(str);
  if (isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
}

function dateObjToIso(d) {
  if (!d || isNaN(d.getTime())) return null;
  return formatIsoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

/**
 * Parses a date cell inside a monthly Daily Balance Summary sheet (e.g., "Thursday, 01" or Date).
 */
function parseDailyBalanceRowDate(rawDate, fileYear, fileMonthIndex, timeZone) {
  if (rawDate === null || rawDate === undefined || String(rawDate).trim() === "") return null;

  if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
    var ymd = _extractYmdFromDate(rawDate, timeZone);
    var yr = ymd.year;
    var mo = ymd.monthOneBased - 1;
    var dy = ymd.day;
    if (typeof fileYear === "number" && yr < 2000) yr = fileYear;
    return {
      isoDate: formatIsoDate(yr, mo + 1, dy),
      rawLabel: MONTH_LABELS[mo].slice(0, 3) + " " + (dy < 10 ? "0" : "") + dy
    };
  }

  var str = String(rawDate).trim();
  // Format: "YYYY-MM-DD" or "MM/DD/YYYY"
  if (/^\d{4}-\d{2}-\d{2}/.test(str) || /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}/.test(str)) {
    var parsed = parseFlexibleDateObj(str);
    if (parsed) {
      return {
        isoDate: dateObjToIso(parsed),
        rawLabel: str
      };
    }
  }

  // Format: "Thursday, 01" or "Mon, 5" or "01"
  var dayMatch = str.match(/(?:^|[,\s])(\d{1,2})$/);
  if (dayMatch && typeof fileYear === "number" && typeof fileMonthIndex === "number") {
    var dayNum = Number(dayMatch[1]);
    if (dayNum >= 1 && dayNum <= 31) {
      return {
        isoDate: formatIsoDate(fileYear, fileMonthIndex + 1, dayNum),
        rawLabel: str
      };
    }
  }

  return null;
}

/**
 * Extracts { year, monthIndex, monthKey, label } from "[Month] - Drivers Daily Balance" & folder name.
 */
function extractMonthAndYearFromFile(fileName, folderName) {
  var normFile = String(fileName || "").trim().replace(/[\u2010-\u2015\u2212]/g, "-");
  var monthIndex = -1;
  var keys = Object.keys(MONTH_NAMES_MAP);
  var lowerFile = normFile.toLowerCase();
  for (var i = 0; i < keys.length; i++) {
    if (new RegExp("\\b" + keys[i] + "\\b", "i").test(lowerFile)) {
      monthIndex = MONTH_NAMES_MAP[keys[i]];
      break;
    }
  }

  var year = -1;
  var fileYearMatch = normFile.match(/\b(20\d{2})\b/);
  if (fileYearMatch) {
    year = Number(fileYearMatch[1]);
  } else if (folderName) {
    var folderMatch = String(folderName).match(/\b(20\d{2})\b/);
    if (folderMatch) year = Number(folderMatch[1]);
  }

  if (monthIndex === -1 || year === -1) return null;

  var mm = (monthIndex + 1 < 10 ? "0" : "") + (monthIndex + 1);
  return {
    year: year,
    monthIndex: monthIndex,
    month: monthIndex + 1,
    monthKey: year + "-" + mm,
    label: MONTH_LABELS[monthIndex] + " " + year
  };
}

/**
 * Case-insensitive header lookup over a sliced header row.
 */
function findHeaderIndex(headerStrings, aliases) {
  for (var a = 0; a < aliases.length; a++) {
    var target = aliases[a].toLowerCase();
    for (var i = 0; i < headerStrings.length; i++) {
      if (headerStrings[i] === target) return i;
    }
  }
  for (var a2 = 0; a2 < aliases.length; a2++) {
    var partial = aliases[a2].toLowerCase();
    for (var j = 0; j < headerStrings.length; j++) {
      if (headerStrings[j].indexOf(partial) !== -1) return j;
    }
  }
  return -1;
}

/**
 * Parses a Monthly Drivers Daily Balance Summary sheet grid.
 * CRITICAL: Strictly slices every row to Columns A:K (indices 0..10) to avoid pivot contamination in M+.
 */
function parseDailySummaryGrid(grid, fileYear, fileMonthIndex, timeZone) {
  var emptyResult = {
    rows: [],
    dailyRollups: [],
    driverSummaries: [],
    totals: {
      grossFare: 0,
      hours: 0,
      trips: 0,
      cash: 0,
      tolls: 0,
      creditDebit: 0,
      balance: 0,
      fleetCommission: 0,
      anomalyCount: 0
    }
  };
  if (!grid || grid.length < 2) return emptyResult;

  var headerRowIdx = -1;
  var colMap = {};
  var scanLimit = Math.min(5, grid.length);

  for (var r = 0; r < scanLimit; r++) {
    // STRICT ISOLATION RULE: Columns A through K (0..10) only!
    var sliced = grid[r].slice(0, 11).map(function (c) {
      return String(c === null || c === undefined ? "" : c).toLowerCase().trim();
    });
    var dateIdx = findHeaderIndex(sliced, ["date"]);
    var creditIdx = findHeaderIndex(sliced, ["gross fare", "gross fares", "total gross fare", "gross", "credit", "total credit"]);
    var balanceIdx = findHeaderIndex(sliced, ["balance", "driver balance", "drivers balance", "driver's balance", "drivers total balance"]);

    if (dateIdx !== -1 && creditIdx !== -1 && balanceIdx !== -1) {
      headerRowIdx = r;
      colMap = {
        date: dateIdx,
        driver: findHeaderIndex(sliced, ["driver", "driver name"]),
        grossFare: creditIdx,
        hours: findHeaderIndex(sliced, ["hours", "hours worked", "hour", "working hours"]),
        avgPerHour: findHeaderIndex(sliced, ["driver avg/ hour", "driver avg/hour", "avg/hour", "avg per hour"]),
        cph: findHeaderIndex(sliced, ["cph"]),
        trips: findHeaderIndex(sliced, ["trips", "trip", "total trips"]),
        cash: findHeaderIndex(sliced, ["cash", "cash collected"]),
        tolls: findHeaderIndex(sliced, ["tolls", "toll"]),
        creditDebit: findHeaderIndex(sliced, ["credit/debit", "credits/debits", "credit / debit"]),
        balance: balanceIdx
      };
      break;
    }
  }

  if (headerRowIdx === -1) return emptyResult;

  var activeDate = null;
  var rows = [];
  var dailyMap = {};
  var driverMap = {};
  var anomalyCount = 0;

  for (var i = headerRowIdx + 1; i < grid.length; i++) {
    // Strictly isolate A:K on data rows too
    var row = grid[i].slice(0, 11);
    var parsedDate = parseDailyBalanceRowDate(row[colMap.date], fileYear, fileMonthIndex, timeZone);
    if (parsedDate) {
      activeDate = parsedDate;
    }
    if (!activeDate) continue;

    var driverName = colMap.driver !== -1 ? String(row[colMap.driver] || "").trim() : "";
    if (colMap.driver !== -1 && isSummaryOrTotalRow(driverName)) continue;

    var rawCredit = row[colMap.grossFare];
    if (rawCredit === "" || rawCredit === null || rawCredit === undefined) continue;

    var grossFare = roundToTwo(parseMoney(rawCredit));
    var hours = colMap.hours !== -1 ? roundToTwo(parseMoney(row[colMap.hours])) : 0;
    var avgPerHour = colMap.avgPerHour !== -1 ? roundToTwo(parseMoney(row[colMap.avgPerHour])) : (hours > 0 ? roundToTwo(grossFare / hours) : 0);
    var cph = colMap.cph !== -1 ? roundToTwo(parseMoney(row[colMap.cph])) : (hours > 0 ? roundToTwo((colMap.trips !== -1 ? parseMoney(row[colMap.trips]) : 0) / hours) : 0);
    var trips = colMap.trips !== -1 ? Math.round(parseMoney(row[colMap.trips])) : 0;
    var cash = colMap.cash !== -1 ? roundToTwo(parseMoney(row[colMap.cash])) : 0;
    var tolls = colMap.tolls !== -1 ? roundToTwo(parseMoney(row[colMap.tolls])) : 0;
    var creditDebit = colMap.creditDebit !== -1 ? roundToTwo(parseMoney(row[colMap.creditDebit])) : 0;
    var balance = roundToTwo(parseMoney(row[colMap.balance]));

    var anomalies = [];
    if (balance < 0) anomalies.push("NEGATIVE_BALANCE");
    if (grossFare > 0 && cash > grossFare * 0.7) anomalies.push("HIGH_CASH_RATIO");
    if (hours > 0 && trips === 0) anomalies.push("ZERO_TRIP_HOURS");
    if (anomalies.length > 0) anomalyCount++;

    rows.push({
      isoDate: activeDate.isoDate,
      rawDateLabel: activeDate.rawLabel,
      driver: driverName || "Unknown",
      grossFare: grossFare,
      hours: hours,
      driverAvgPerHour: avgPerHour,
      cph: cph,
      trips: trips,
      cash: cash,
      tolls: tolls,
      creditDebit: creditDebit,
      balance: balance,
      anomalies: anomalies
    });

    if (!dailyMap[activeDate.isoDate]) {
      dailyMap[activeDate.isoDate] = {
        isoDate: activeDate.isoDate,
        totalCredit: 0,
        cashCollected: 0,
        driversTotalBalance: 0,
        trips: 0,
        hoursWorked: 0,
        hasCash: colMap.cash !== -1
      };
    }
    dailyMap[activeDate.isoDate].totalCredit += grossFare;
    dailyMap[activeDate.isoDate].cashCollected += cash;
    dailyMap[activeDate.isoDate].driversTotalBalance += balance;
    dailyMap[activeDate.isoDate].trips += trips;
    dailyMap[activeDate.isoDate].hoursWorked += hours;

    var drvKey = driverName || "Unknown";
    if (!driverMap[drvKey]) {
      driverMap[drvKey] = {
        driver: drvKey,
        daysWorked: 0,
        grossFare: 0,
        hours: 0,
        trips: 0,
        cash: 0,
        tolls: 0,
        creditDebit: 0,
        balance: 0
      };
    }
    driverMap[drvKey].daysWorked += 1;
    driverMap[drvKey].grossFare += grossFare;
    driverMap[drvKey].hours += hours;
    driverMap[drvKey].trips += trips;
    driverMap[drvKey].cash += cash;
    driverMap[drvKey].tolls += tolls;
    driverMap[drvKey].creditDebit += creditDebit;
    driverMap[drvKey].balance += balance;
  }

  var sortedDates = Object.keys(dailyMap).sort();
  var dailyRollups = sortedDates.map(function (dKey) {
    var d = dailyMap[dKey];
    var credit = roundToTwo(d.totalCredit);
    var cashC = roundToTwo(d.cashCollected);
    var bal = roundToTwo(d.driversTotalBalance);
    return {
      isoDate: d.isoDate,
      totalCredit: credit,
      cashCollected: cashC,
      driversTotalBalance: bal,
      trips: Math.round(d.trips),
      hoursWorked: roundToTwo(d.hoursWorked),
      fleetCommission: d.hasCash ? roundToTwo(credit - cashC - bal) : null
    };
  });

  var driverSummaries = Object.keys(driverMap).sort().map(function (name) {
    var s = driverMap[name];
    return {
      driver: s.driver,
      daysWorked: s.daysWorked,
      grossFare: roundToTwo(s.grossFare),
      hours: roundToTwo(s.hours),
      trips: Math.round(s.trips),
      cash: roundToTwo(s.cash),
      tolls: roundToTwo(s.tolls),
      creditDebit: roundToTwo(s.creditDebit),
      balance: roundToTwo(s.balance),
      avgPerHour: s.hours > 0 ? roundToTwo(s.grossFare / s.hours) : 0
    };
  });

  var totCredit = 0, totHours = 0, totTrips = 0, totCash = 0, totTolls = 0, totCD = 0, totBal = 0;
  for (var j = 0; j < rows.length; j++) {
    totCredit += rows[j].grossFare;
    totHours += rows[j].hours;
    totTrips += rows[j].trips;
    totCash += rows[j].cash;
    totTolls += rows[j].tolls;
    totCD += rows[j].creditDebit;
    totBal += rows[j].balance;
  }

  return {
    rows: rows,
    dailyRollups: dailyRollups,
    driverSummaries: driverSummaries,
    totals: {
      grossFare: roundToTwo(totCredit),
      hours: roundToTwo(totHours),
      trips: Math.round(totTrips),
      cash: roundToTwo(totCash),
      tolls: roundToTwo(totTolls),
      creditDebit: roundToTwo(totCD),
      balance: roundToTwo(totBal),
      fleetCommission: roundToTwo(totCredit - totCash - totBal),
      anomalyCount: anomalyCount
    }
  };
}

/**
 * Aggregates daily rollups (sorted or unsorted) into daily, monthly, and yearly RollupPoint arrays + KPIs.
 */
function aggregateRollupsByPeriod(dailyRollups) {
  var byDay = {};
  for (var i = 0; i < dailyRollups.length; i++) {
    var item = dailyRollups[i];
    if (!item || !item.isoDate) continue;
    if (!byDay[item.isoDate]) {
      byDay[item.isoDate] = {
        isoDate: item.isoDate,
        totalCredit: 0,
        cashCollected: 0,
        driversTotalBalance: 0,
        trips: 0,
        hoursWorked: 0,
        fleetCommission: 0
      };
    }
    byDay[item.isoDate].totalCredit += Number(item.totalCredit || 0);
    byDay[item.isoDate].cashCollected += Number(item.cashCollected || 0);
    byDay[item.isoDate].driversTotalBalance += Number(item.driversTotalBalance || 0);
    byDay[item.isoDate].trips += Number(item.trips || 0);
    byDay[item.isoDate].hoursWorked += Number(item.hoursWorked || 0);
    byDay[item.isoDate].fleetCommission += item.fleetCommission !== null && item.fleetCommission !== undefined
      ? Number(item.fleetCommission)
      : (Number(item.totalCredit || 0) - Number(item.cashCollected || 0) - Number(item.driversTotalBalance || 0));
  }

  var sortedDays = Object.keys(byDay).sort();
  var dailySeries = [];
  var monthlyMap = {};
  var yearlyMap = {};

  for (var d = 0; d < sortedDays.length; d++) {
    var key = sortedDays[d];
    var day = byDay[key];
    var credit = roundToTwo(day.totalCredit);
    var cash = roundToTwo(day.cashCollected);
    var bal = roundToTwo(day.driversTotalBalance);
    var comm = roundToTwo(day.fleetCommission);
    var trips = Math.round(day.trips);
    var hrs = roundToTwo(day.hoursWorked);

    dailySeries.push({
      period: key,
      label: key.slice(5),
      totalCredit: credit,
      cashCollected: cash,
      driversTotalBalance: bal,
      trips: trips,
      hoursWorked: hrs,
      fleetCommission: comm
    });

    var monthKey = key.slice(0, 7);
    var yearKey = key.slice(0, 4);

    if (!monthlyMap[monthKey]) {
      var mIdx = parseInt(monthKey.slice(5, 7), 10) - 1;
      monthlyMap[monthKey] = {
        period: monthKey,
        label: (MONTH_LABELS[mIdx] ? MONTH_LABELS[mIdx].slice(0, 3) : monthKey.slice(5)) + " " + yearKey,
        totalCredit: 0, cashCollected: 0, driversTotalBalance: 0, trips: 0, hoursWorked: 0, fleetCommission: 0
      };
    }
    monthlyMap[monthKey].totalCredit += credit;
    monthlyMap[monthKey].cashCollected += cash;
    monthlyMap[monthKey].driversTotalBalance += bal;
    monthlyMap[monthKey].trips += trips;
    monthlyMap[monthKey].hoursWorked += hrs;
    monthlyMap[monthKey].fleetCommission += comm;

    if (!yearlyMap[yearKey]) {
      yearlyMap[yearKey] = {
        period: yearKey,
        label: yearKey,
        totalCredit: 0, cashCollected: 0, driversTotalBalance: 0, trips: 0, hoursWorked: 0, fleetCommission: 0
      };
    }
    yearlyMap[yearKey].totalCredit += credit;
    yearlyMap[yearKey].cashCollected += cash;
    yearlyMap[yearKey].driversTotalBalance += bal;
    yearlyMap[yearKey].trips += trips;
    yearlyMap[yearKey].hoursWorked += hrs;
    yearlyMap[yearKey].fleetCommission += comm;
  }

  var monthlySeries = Object.keys(monthlyMap).sort().map(function (mk) {
    var m = monthlyMap[mk];
    return {
      period: m.period,
      label: m.label,
      totalCredit: roundToTwo(m.totalCredit),
      cashCollected: roundToTwo(m.cashCollected),
      driversTotalBalance: roundToTwo(m.driversTotalBalance),
      trips: Math.round(m.trips),
      hoursWorked: roundToTwo(m.hoursWorked),
      fleetCommission: roundToTwo(m.fleetCommission)
    };
  });

  var yearlySeries = Object.keys(yearlyMap).sort().map(function (yk) {
    var y = yearlyMap[yk];
    return {
      period: y.period,
      label: y.label,
      totalCredit: roundToTwo(y.totalCredit),
      cashCollected: roundToTwo(y.cashCollected),
      driversTotalBalance: roundToTwo(y.driversTotalBalance),
      trips: Math.round(y.trips),
      hoursWorked: roundToTwo(y.hoursWorked),
      fleetCommission: roundToTwo(y.fleetCommission)
    };
  });

  var totCredit = 0, totCash = 0, totBal = 0, totComm = 0, totTrips = 0, totHrs = 0;
  for (var k = 0; k < yearlySeries.length; k++) {
    totCredit += yearlySeries[k].totalCredit;
    totCash += yearlySeries[k].cashCollected;
    totBal += yearlySeries[k].driversTotalBalance;
    totComm += yearlySeries[k].fleetCommission || 0;
    totTrips += yearlySeries[k].trips;
    totHrs += yearlySeries[k].hoursWorked;
  }

  var creditDeltaPct = null, commissionDeltaPct = null, tripsDeltaPct = null;
  if (monthlySeries.length >= 2) {
    var prev = monthlySeries[monthlySeries.length - 2];
    var curr = monthlySeries[monthlySeries.length - 1];
    if (prev.totalCredit > 0) creditDeltaPct = roundToTwo(((curr.totalCredit - prev.totalCredit) / prev.totalCredit) * 100);
    if ((prev.fleetCommission || 0) > 0) commissionDeltaPct = roundToTwo((((curr.fleetCommission || 0) - (prev.fleetCommission || 0)) / (prev.fleetCommission || 1)) * 100);
    if (prev.trips > 0) tripsDeltaPct = roundToTwo(((curr.trips - prev.trips) / prev.trips) * 100);
  }

  return {
    dailySeries: dailySeries,
    monthlySeries: monthlySeries,
    yearlySeries: yearlySeries,
    totals: {
      totalCredit: roundToTwo(totCredit),
      cashCollected: roundToTwo(totCash),
      driversTotalBalance: roundToTwo(totBal),
      fleetCommission: roundToTwo(totComm),
      totalTrips: Math.round(totTrips),
      totalHours: roundToTwo(totHrs),
      creditDeltaPct: creditDeltaPct,
      commissionDeltaPct: commissionDeltaPct,
      tripsDeltaPct: tripsDeltaPct
    }
  };
}

/**
 * Parses Weekly local Settings tab (Formula-First evaluated values, Cols A:O).
 * Strictly filters out the bottom "Total" formula row to prevent double-counting.
 */
function parseLocalSettingsGrid(grid) {
  var empty = {
    rows: [],
    totals: {
      grossFare: 0, tolls: 0, priceNoToll: 0, weightedRate: 0, driverPay: 0, driverTotal: 0,
      cashCollected: 0, creditsDebits: 0, refundsAdditions: 0, loanDeduction: 0, driverBalance: 0, companyFee: 0, overrideCount: 0
    }
  };
  if (!grid || grid.length < 2) return empty;

  var headers = grid[0].map(function (h) { return String(h || "").toLowerCase().trim(); });
  var idx = {
    driver: findHeaderIndex(headers, ["driver name", "driver"]),
    gross: findHeaderIndex(headers, ["gross fare", "gross"]),
    tolls: findHeaderIndex(headers, ["tolls", "toll"]),
    priceNoToll: findHeaderIndex(headers, ["price no toll"]),
    sysRate: findHeaderIndex(headers, ["system rate"]),
    driverPay: findHeaderIndex(headers, ["driver pay"]),
    driverTotal: findHeaderIndex(headers, ["driver total"]),
    cash: findHeaderIndex(headers, ["cash collected", "cash"]),
    creditsDebits: findHeaderIndex(headers, ["credits & debits", "credits/debits"]),
    refunds: findHeaderIndex(headers, ["refunds / additions", "refunds"]),
    loan: findHeaderIndex(headers, ["loan deduction", "loan"]),
    balance: findHeaderIndex(headers, ["driver balance", "balance"]),
    companyFee: findHeaderIndex(headers, ["company fee"]),
    promo: findHeaderIndex(headers, ["promo payments taken", "promo"]),
    override: findHeaderIndex(headers, ["manual override %", "override"])
  };

  if (idx.driver === -1) return empty;

  var rows = [];
  var sumGross = 0, sumTolls = 0, sumPriceNoToll = 0, sumPay = 0, sumDrvTot = 0;
  var sumCash = 0, sumCD = 0, sumRef = 0, sumLoan = 0, sumBal = 0, sumFee = 0, overrideCount = 0;

  for (var i = 1; i < grid.length; i++) {
    var r = grid[i];
    var name = String(r[idx.driver] || "").trim();
    if (isSummaryOrTotalRow(name)) continue;

    var gross = roundToTwo(parseMoney(r[idx.gross]));
    var tolls = roundToTwo(parseMoney(r[idx.tolls]));
    var priceNoToll = idx.priceNoToll !== -1 ? roundToTwo(parseMoney(r[idx.priceNoToll])) : roundToTwo(gross - tolls);
    var sysRate = idx.sysRate !== -1 ? Number(parseNullableNumber(r[idx.sysRate]) || 0.9) : 0.9;
    var overrideVal = idx.override !== -1 ? parseNullableNumber(r[idx.override]) : null;
    if (overrideVal !== null && overrideVal > 1) overrideVal = overrideVal / 100;
    if (sysRate > 1) sysRate = sysRate / 100;

    var effectiveRate = overrideVal !== null ? overrideVal : sysRate;
    var driverPay = idx.driverPay !== -1 ? roundToTwo(parseMoney(r[idx.driverPay])) : roundToTwo(priceNoToll * effectiveRate);
    var driverTotal = idx.driverTotal !== -1 ? roundToTwo(parseMoney(r[idx.driverTotal])) : roundToTwo(driverPay + tolls);
    var cash = idx.cash !== -1 ? roundToTwo(parseMoney(r[idx.cash])) : 0;
    var cd = idx.creditsDebits !== -1 ? roundToTwo(parseMoney(r[idx.creditsDebits])) : 0;
    var ref = idx.refunds !== -1 ? roundToTwo(parseMoney(r[idx.refunds])) : 0;
    var loan = idx.loan !== -1 ? roundToTwo(parseMoney(r[idx.loan])) : 0;
    var bal = idx.balance !== -1 ? roundToTwo(parseMoney(r[idx.balance])) : roundToTwo(driverTotal - cash + cd + ref - loan);
    var fee = idx.companyFee !== -1 ? roundToTwo(parseMoney(r[idx.companyFee])) : roundToTwo(gross - driverTotal);
    var promoStr = idx.promo !== -1 ? String(r[idx.promo] || "").trim() : "";

    if (overrideVal !== null) overrideCount++;

    rows.push({
      driverName: name,
      grossFare: gross,
      tolls: tolls,
      priceNoToll: priceNoToll,
      systemRate: sysRate,
      driverPay: driverPay,
      driverTotal: driverTotal,
      cashCollected: cash,
      creditsDebits: cd,
      refundsAdditions: ref,
      loanDeduction: loan,
      driverBalance: bal,
      companyFee: fee,
      promoPaymentsTaken: promoStr,
      manualOverridePct: overrideVal,
      effectiveRate: effectiveRate
    });

    sumGross += gross; sumTolls += tolls; sumPriceNoToll += priceNoToll; sumPay += driverPay;
    sumDrvTot += driverTotal; sumCash += cash; sumCD += cd; sumRef += ref; sumLoan += loan;
    sumBal += bal; sumFee += fee;
  }

  return {
    rows: rows,
    totals: {
      grossFare: roundToTwo(sumGross),
      tolls: roundToTwo(sumTolls),
      priceNoToll: roundToTwo(sumPriceNoToll),
      weightedRate: sumPriceNoToll > 0 ? Math.round((sumPay / sumPriceNoToll) * 10000) / 10000 : 0,
      driverPay: roundToTwo(sumPay),
      driverTotal: roundToTwo(sumDrvTot),
      cashCollected: roundToTwo(sumCash),
      creditsDebits: roundToTwo(sumCD),
      refundsAdditions: roundToTwo(sumRef),
      loanDeduction: roundToTwo(sumLoan),
      driverBalance: roundToTwo(sumBal),
      companyFee: roundToTwo(sumFee),
      overrideCount: overrideCount
    }
  };
}

/**
 * Parses Weekly Advances tab ("Driver Name", "Amount", "Fees").
 */
function parseAdvancesGrid(grid) {
  if (!grid || grid.length < 2) {
    return { rows: [], totals: { amount: 0, fee: 0, totalDeduction: 0 } };
  }
  var headers = grid[0].map(function (h) { return String(h || "").toLowerCase().trim(); });
  var drvIdx = findHeaderIndex(headers, ["driver name", "driver"]);
  var amtIdx = findHeaderIndex(headers, ["amount"]);
  var feeIdx = findHeaderIndex(headers, ["fees", "fee"]);
  if (drvIdx === -1 || amtIdx === -1) {
    return { rows: [], totals: { amount: 0, fee: 0, totalDeduction: 0 } };
  }

  var rows = [];
  var totAmt = 0, totFee = 0;
  for (var i = 1; i < grid.length; i++) {
    var name = String(grid[i][drvIdx] || "").trim();
    if (isSummaryOrTotalRow(name)) continue;
    var amt = roundToTwo(parseMoney(grid[i][amtIdx]));
    if (amt <= 0) continue;
    var fee = feeIdx !== -1 && String(grid[i][feeIdx] || "").trim() !== ""
      ? roundToTwo(parseMoney(grid[i][feeIdx]))
      : roundToTwo(amt * 0.03);
    rows.push({
      driverName: name,
      amount: amt,
      fee: fee,
      totalDeduction: roundToTwo(amt + fee)
    });
    totAmt += amt;
    totFee += fee;
  }
  return {
    rows: rows,
    totals: {
      amount: roundToTwo(totAmt),
      fee: roundToTwo(totFee),
      totalDeduction: roundToTwo(totAmt + totFee)
    }
  };
}

function getSaturdayOfDateObj(d) {
  var dt = parseFlexibleDateObj(d);
  if (!dt) return null;
  var day = dt.getDay();
  var diff = day === 0 ? -1 : 6 - day;
  dt.setDate(dt.getDate() + diff);
  dt.setHours(0, 0, 0, 0);
  return dt;
}

function getTwoMondaysBeforeObj(saturdayDate) {
  var d = new Date(saturdayDate.getFullYear(), saturdayDate.getMonth(), saturdayDate.getDate(), 12, 0, 0, 0);
  var mondays = 0;
  while (mondays < 2) {
    d.setDate(d.getDate() - 1);
    if (d.getDay() === 1) mondays++;
  }
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Parses Master Database -> Loans (Cols A:H).
 * Enforces Buffer Rule: loan eligible only when refSaturday > loanSaturday.
 */
function parseMasterLoansGrid(grid, refSaturdayIso, timeZone) {
  var refSat = parseFlexibleDateObj(refSaturdayIso, timeZone) || getSaturdayOfDateObj(new Date());
  if (refSat) refSat.setHours(0, 0, 0, 0);

  if (!grid || grid.length < 2) {
    return {
      loans: [],
      summary: { totalIssued: 0, totalPaid: 0, totalOutstanding: 0, activeCount: 0, paidOffCount: 0 }
    };
  }

  var loans = [];
  var totalIssued = 0, totalPaid = 0, totalOutstanding = 0, activeCount = 0, paidOffCount = 0;

  for (var i = 1; i < grid.length; i++) {
    var r = grid[i];
    var driverName = String(r[0] || "").trim();
    if (isSummaryOrTotalRow(driverName)) continue;

    var loanDateObj = parseFlexibleDateObj(r[1], timeZone);
    var totalLoan = roundToTwo(parseMoney(r[2]));
    var weeklyInstallment = roundToTwo(parseMoney(r[3]));
    var paidSoFar = roundToTwo(parseMoney(r[4]));
    var lastPayObj = parseFlexibleDateObj(r[5], timeZone);
    var lastPayAmount = roundToTwo(parseMoney(r[6]));
    var remaining = Math.max(0, roundToTwo(totalLoan - paidSoFar));
    var status = remaining <= 0.01 ? "paid_off" : "active";
    var repaymentPct = totalLoan > 0 ? Math.min(100, roundToTwo((paidSoFar / totalLoan) * 100)) : 100;

    var loanSat = loanDateObj ? getSaturdayOfDateObj(loanDateObj) : null;
    var eligibleNextSaturday = Boolean(
      status === "active" && refSat && loanSat && refSat.getTime() > loanSat.getTime()
    );

    loans.push({
      loanId: "loan_" + i,
      driverName: driverName,
      loanDate: dateObjToIso(loanDateObj) || "",
      totalLoan: totalLoan,
      weeklyInstallment: weeklyInstallment,
      paidSoFar: paidSoFar,
      lastPaymentDate: dateObjToIso(lastPayObj),
      lastPaymentAmount: lastPayAmount,
      remainingBalance: remaining,
      repaymentPct: repaymentPct,
      status: status,
      eligibleNextSaturday: eligibleNextSaturday
    });

    totalIssued += totalLoan;
    totalPaid += paidSoFar;
    totalOutstanding += remaining;
    if (status === "active") activeCount++; else paidOffCount++;
  }

  return {
    loans: loans,
    summary: {
      totalIssued: roundToTwo(totalIssued),
      totalPaid: roundToTwo(totalPaid),
      totalOutstanding: roundToTwo(totalOutstanding),
      activeCount: activeCount,
      paidOffCount: paidOffCount
    }
  };
}

/**
 * Parses Master Database -> Settings (Cols A:F) and computes promo eligibility.
 * Enforces 2-Monday Expiration Gate, 35-day window, 4-payment cap, and tiered 80/90% drivers.
 */
function parseMasterPromosGrid(grid, refSaturdayIso, tieredDriversList, timeZone) {
  var refSat = parseFlexibleDateObj(refSaturdayIso, timeZone) || getSaturdayOfDateObj(new Date());
  if (refSat) refSat.setHours(0, 0, 0, 0);
  var twoMondaysBefore = refSat ? getTwoMondaysBeforeObj(refSat) : null;
  var tieredSet = (tieredDriversList || ["Angel Yoy"]).map(function (d) { return d.toLowerCase().trim(); });

  if (!grid || grid.length < 2) {
    return {
      promos: [],
      summary: { totalDrivers: 0, activePromoCount: 0, standardCount: 0, tieredCount: 0, missingStartDateCount: 0 }
    };
  }

  var promos = [];
  var activePromoCount = 0, standardCount = 0, tieredCount = 0, missingStartDateCount = 0;

  for (var i = 1; i < grid.length; i++) {
    var r = grid[i];
    var driverName = String(r[0] || "").trim();
    if (isSummaryOrTotalRow(driverName)) continue;

    var startObj = parseFlexibleDateObj(r[1], timeZone);
    if (startObj) startObj.setHours(0, 0, 0, 0);
    var missingStartDate = !startObj;

    var payments = [null, null, null, null];
    var paymentsUsed = 0;
    for (var p = 0; p < 4; p++) {
      var pObj = parseFlexibleDateObj(r[2 + p], timeZone);
      if (pObj) {
        payments[p] = dateObjToIso(pObj);
        paymentsUsed++;
      }
    }

    var isTiered = tieredSet.indexOf(driverName.toLowerCase()) !== -1;
    var promoStatus = "STANDARD_90";
    var activeRate = 0.90;

    if (isTiered) {
      promoStatus = "TIERED_80_90";
      activeRate = 0.85; // Displayed as tiered 80/90% badge in UI
      tieredCount++;
    } else if (missingStartDate) {
      promoStatus = "MISSING_START_DATE";
      activeRate = 0.90;
      missingStartDateCount++;
    } else {
      var daysSinceStart = refSat ? Math.round((refSat.getTime() - startObj.getTime()) / (1000 * 60 * 60 * 24)) : 999;
      var withinWindow = daysSinceStart >= 0 && daysSinceStart <= 35;

      if (paymentsUsed === 0) {
        if (twoMondaysBefore && startObj.getTime() >= twoMondaysBefore.getTime() && startObj.getTime() <= refSat.getTime()) {
          promoStatus = "ACTIVE_PROMO_95";
          activeRate = 0.95;
          activePromoCount++;
        } else {
          promoStatus = "EXPIRED_90";
          activeRate = 0.90;
          standardCount++;
        }
      } else if (paymentsUsed < 4 && withinWindow) {
        promoStatus = "ACTIVE_PROMO_95";
        activeRate = 0.95;
        activePromoCount++;
      } else {
        promoStatus = "EXPIRED_90";
        activeRate = 0.90;
        standardCount++;
      }
    }

    promos.push({
      driverName: driverName,
      startDate: dateObjToIso(startObj),
      payments: payments,
      paymentsUsed: paymentsUsed,
      promoStatus: promoStatus,
      activeRate: activeRate,
      isTiered: isTiered,
      missingStartDate: missingStartDate
    });
  }

  return {
    promos: promos,
    summary: {
      totalDrivers: promos.length,
      activePromoCount: activePromoCount,
      standardCount: standardCount,
      tieredCount: tieredCount,
      missingStartDateCount: missingStartDateCount
    }
  };
}

/**
 * Parses a monthly Daily Balance "Bonus" sheet (Cols A:C: Driver, Total Credit, Week Period,
 * followed by "Grand Total" and "0.5% Bonus" summary rows).
 */
function parseDailyBonusSheetGrid(grid) {
  var empty = {
    bonusUsdPool: 0,
    grandTotalCredit: 0,
    qualifiedEntriesCount: 0,
    hasBonusSheet: false
  };
  if (!grid || grid.length === 0) return empty;

  var grandTotalCredit = 0;
  var bonusUsdPool = 0;
  var qualifiedEntriesCount = 0;
  var foundTotalRow = false;
  var foundBonusRow = false;
  var headerSkipped = false;

  for (var i = 0; i < grid.length; i++) {
    var colA = String(grid[i][0] === null || grid[i][0] === undefined ? "" : grid[i][0]).trim();
    var colALower = colA.toLowerCase();
    var colBVal = roundToTwo(parseMoney(grid[i][1]));

    if (!colA) continue;
    if (colALower.indexOf("no drivers have reached") !== -1 || colALower.indexOf("no bonuses") !== -1) {
      return {
        bonusUsdPool: 0,
        grandTotalCredit: 0,
        qualifiedEntriesCount: 0,
        hasBonusSheet: true
      };
    }
    if (!headerSkipped && (colALower === "driver" || colALower === "driver name")) {
      headerSkipped = true;
      continue;
    }
    if (colALower === "grand total") {
      grandTotalCredit = colBVal;
      foundTotalRow = true;
      continue;
    }
    if (colALower.indexOf("bonus") !== -1) {
      bonusUsdPool = colBVal;
      foundBonusRow = true;
      continue;
    }
    if (!foundTotalRow && !foundBonusRow && colBVal > 0) {
      qualifiedEntriesCount++;
      if (!foundTotalRow) {
        grandTotalCredit = roundToTwo(grandTotalCredit + colBVal);
      }
    }
  }

  if (!foundBonusRow && grandTotalCredit > 0) {
    bonusUsdPool = roundToTwo(grandTotalCredit * 0.005);
  }

  return {
    bonusUsdPool: roundToTwo(bonusUsdPool),
    grandTotalCredit: roundToTwo(grandTotalCredit),
    qualifiedEntriesCount: qualifiedEntriesCount,
    hasBonusSheet: true
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    roundToTwo: roundToTwo,
    parseMoney: parseMoney,
    parseNullableNumber: parseNullableNumber,
    isSummaryOrTotalRow: isSummaryOrTotalRow,
    formatIsoDate: formatIsoDate,
    parseFlexibleDateObj: parseFlexibleDateObj,
    dateObjToIso: dateObjToIso,
    parseDailyBalanceRowDate: parseDailyBalanceRowDate,
    extractMonthAndYearFromFile: extractMonthAndYearFromFile,
    findHeaderIndex: findHeaderIndex,
    parseDailySummaryGrid: parseDailySummaryGrid,
    parseDailyBonusSheetGrid: parseDailyBonusSheetGrid,
    aggregateRollupsByPeriod: aggregateRollupsByPeriod,
    parseLocalSettingsGrid: parseLocalSettingsGrid,
    parseAdvancesGrid: parseAdvancesGrid,
    getSaturdayOfDateObj: getSaturdayOfDateObj,
    getTwoMondaysBeforeObj: getTwoMondaysBeforeObj,
    parseMasterLoansGrid: parseMasterLoansGrid,
    parseMasterPromosGrid: parseMasterPromosGrid
  };
}
