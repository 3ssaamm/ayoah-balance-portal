/**
 * LedgersService.js
 * Pillar B Master Database Read-Only Adapter: Loans amortization ledger & 4-week Promo Settings.
 */

function getLedgersData(config, options) {
  assertConfigKeys(config, ["masterDbId"]);
  var force = Boolean(options && options.forceRefresh);
  var cache = getScriptCacheSafe();
  var ver = getCacheVersion();
  var cacheKey = "ledgers_" + ver;

  if (!force && cache) {
    var cached = cacheGetChunked(cache, cacheKey);
    if (cached) return { data: cached, cached: true, cacheKey: cacheKey };
  }

  var masterDB = SpreadsheetApp.openById(config.masterDbId);
  var masterTz = typeof masterDB.getSpreadsheetTimeZone === "function" ? masterDB.getSpreadsheetTimeZone() : null;
  var refSat = getSaturdayOfDateObj(new Date());
  var refSatIso = dateObjToIso(refSat);

  var loansSheet = masterDB.getSheetByName("Loans");
  var loansGrid = loansSheet && loansSheet.getLastRow() >= 2
    ? loansSheet.getRange(1, 1, loansSheet.getLastRow(), Math.min(8, loansSheet.getLastColumn())).getValues()
    : [];
  var parsedLoans = parseMasterLoansGrid(loansGrid, refSatIso, masterTz);

  var setSheet = masterDB.getSheetByName("Settings");
  var setGrid = setSheet && setSheet.getLastRow() >= 2
    ? setSheet.getRange(1, 1, setSheet.getLastRow(), Math.min(6, setSheet.getLastColumn())).getValues()
    : [];
  var parsedPromos = parseMasterPromosGrid(setGrid, refSatIso, config.tieredDrivers, masterTz);

  var result = {
    refSaturday: refSatIso,
    loans: parsedLoans.loans,
    loanSummary: parsedLoans.summary,
    promos: parsedPromos.promos,
    promoSummary: parsedPromos.summary
  };

  if (cache) cachePutChunked(cache, cacheKey, result, 1800);
  return { data: result, cached: false, cacheKey: cacheKey };
}
