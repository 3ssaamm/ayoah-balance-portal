/**
 * SandboxSeeder.js
 * Generates a 100% Zero-PII Synthetic Google Drive Sandbox for the public Portfolio Demo.
 * Creates isolated Master Database, 2026 Monthly Daily Balance sheets (with dummy Col M pivot),
 * Weekly Payroll sheets with Formula-First formulas, and Sandbox _Portal_Admin.
 */

function createFullPortfolioSandbox() {
  var rootFolder = DriveApp.createFolder("AYOAH Go — Balance Portal SANDBOX (Zero-PII)");
  var dailyFolder = rootFolder.createFolder("Daily Balances");
  var yearFolder = dailyFolder.createFolder("2026");
  var weeklyFolder = rootFolder.createFolder("Weekly Reports");

  var drivers = [
    { name: "Marcus Vance", start: "11/23/2026", rate: 0.95, promo: ["11/28/2026", "12/05/2026", "", ""], tiered: false },
    { name: "Elena Rostova", start: "11/30/2026", rate: 0.95, promo: ["12/05/2026", "", "", ""], tiered: false },
    { name: "Devon Brooks", start: "08/10/2026", rate: 0.90, promo: ["08/15/2026", "08/22/2026", "08/29/2026", "09/05/2026"], tiered: false },
    { name: "Nadia Al-Mansoor", start: "06/01/2026", rate: 0.90, promo: ["", "", "", ""], tiered: false },
    { name: "Carlos Mendez", start: "11/16/2026", rate: 0.95, promo: ["11/21/2026", "11/28/2026", "12/05/2026", ""], tiered: false },
    { name: "Priya Nair", start: "09/14/2026", rate: 0.90, promo: ["09/19/2026", "09/26/2026", "10/03/2026", "10/10/2026"], tiered: false },
    { name: "Jordan Blake", start: "07/06/2026", rate: 0.90, promo: ["", "", "", ""], tiered: false },
    { name: "Sofia Morales", start: "05/18/2026", rate: 0.90, promo: ["", "", "", ""], tiered: true },
    { name: "Tariq Hassan", start: "10/12/2026", rate: 0.90, promo: ["10/17/2026", "10/24/2026", "", ""], tiered: false },
    { name: "Hannah Sterling", start: "", rate: 0.90, promo: ["", "", "", ""], tiered: false }
  ];

  // 1. Master Database (Settings + Loans)
  var masterSS = SpreadsheetApp.create("SANDBOX Master Database");
  DriveApp.getFileById(masterSS.getId()).moveTo(rootFolder);

  var mSet = masterSS.getSheets()[0].setName("Settings");
  var setRows = [["Driver Name", "Starting Date", "Payment 1", "Payment 2", "Payment 3", "Payment 4"]];
  for (var d = 0; d < drivers.length; d++) {
    setRows.push([drivers[d].name, drivers[d].start, drivers[d].promo[0], drivers[d].promo[1], drivers[d].promo[2], drivers[d].promo[3]]);
  }
  mSet.getRange(1, 1, setRows.length, 6).setValues(setRows);

  var mLoans = masterSS.insertSheet("Loans");
  var loanRows = [
    ["Driver Name", "Loan Date", "Total Loan", "Weekly Installment", "Paid So Far", "Last Payment Date", "Last Payment Amount", "Remaining Balance"],
    ["Devon Brooks", "10/05/2026", 1200, 150, 750, "12/05/2026", 150, "=C2-E2"],
    ["Carlos Mendez", "11/02/2026", 800, 100, 300, "12/05/2026", 100, "=C3-E3"],
    ["Tariq Hassan", "11/18/2026", 600, 75, 150, "12/05/2026", 75, "=C4-E4"],
    ["Nadia Al-Mansoor", "08/01/2026", 900, 150, 900, "09/19/2026", 150, "=C5-E5"],
    ["Jordan Blake", "12/04/2026", 500, 100, 0, "", 0, "=C6-E6"]
  ];
  mLoans.getRange(1, 1, loanRows.length, 8).setValues(loanRows);

  // 2. Synthetic Monthly Daily Balance Sheets (Oct, Nov, Dec 2026)
  var monthsToSeed = [
    { name: "October - Drivers Daily Balance", days: 10, monthNum: 10 },
    { name: "November - Drivers Daily Balance", days: 10, monthNum: 11 },
    { name: "December - Drivers Daily Balance", days: 7, monthNum: 12 }
  ];

  for (var m = 0; m < monthsToSeed.length; m++) {
    var mInfo = monthsToSeed[m];
    var mSS = SpreadsheetApp.create(mInfo.name);
    DriveApp.getFileById(mSS.getId()).moveTo(yearFolder);
    var sumSheet = mSS.getSheets()[0].setName("Summary");
    var grid = [["Date", "Driver", "Gross Fare", "Hours", "Driver Avg/ Hour", "CPH", "Trips", "Cash", "Tolls", "Credit/Debit", "Balance"]];

    for (var day = 1; day <= mInfo.days; day++) {
      var dateStr = "2026-" + (mInfo.monthNum < 10 ? "0" : "") + mInfo.monthNum + "-" + (day < 10 ? "0" : "") + day;
      for (var dr = 0; dr < 6; dr++) {
        var drv = drivers[(day + dr) % drivers.length];
        var gross = 240 + ((day * 17 + dr * 31) % 180);
        var tolls = 12 + ((day + dr) % 15);
        var hrs = 7 + ((day + dr) % 4);
        var trips = 11 + ((day * 2 + dr) % 9);
        var cash = (day + dr) % 4 === 0 ? Math.round(gross * 0.45) : Math.round(gross * 0.12);
        var cd = (day + dr) % 5 === 0 ? 15 : 0;
        var net = gross - tolls;
        var bal = Math.round((net * drv.rate + tolls - cash + cd) * 100) / 100;
        var rIdx = grid.length + 1;
        grid.push([
          dr === 0 ? dateStr : "",
          drv.name,
          gross,
          hrs,
          "=C" + rIdx + "/D" + rIdx,
          "=G" + rIdx + "/D" + rIdx,
          trips,
          cash,
          tolls,
          cd,
          bal
        ]);
      }
    }
    sumSheet.getRange(1, 1, grid.length, 11).setValues(grid);
    // Deliberate dummy pivot table in Cols M:N to prove A:K isolation rule
    sumSheet.getRange("M1:N3").setValues([
      ["Driver", "Pivot Gross"],
      ["CORRUPTED_PIVOT_ROW", 999999],
      ["Total", 999999]
    ]);
  }

  // 3. Synthetic Weekly Payroll Sheets (Formula-First)
  var weeksToSeed = [
    { name: "AYOAH Weekly Payroll 11-23 to 11-29", start: "11/23/2026", end: "11/29/2026" },
    { name: "AYOAH Weekly Payroll 11-30 to 12-06", start: "11/30/2026", end: "12/06/2026" }
  ];

  for (var w = 0; w < weeksToSeed.length; w++) {
    var wk = weeksToSeed[w];
    var wSS = SpreadsheetApp.create(wk.name);
    DriveApp.getFileById(wSS.getId()).moveTo(weeklyFolder);

    var payTab = wSS.getSheets()[0].setName("AYOAH GO Drivers — payables");
    payTab.getRange("A1").setValue("Period: " + wk.start + " – " + wk.end);

    var setTab = wSS.insertSheet("Settings");
    var wRows = [["Driver Name", "Gross Fare", "Tolls", "Price no Toll", "System Rate", "Driver Pay", "Driver Total", "Cash Collected", "Credits & Debits", "Refunds / Additions", "Loan Deduction", "Driver Balance", "Company Fee", "Promo Payments Taken", "Manual Override %"]];
    for (var di = 0; di < drivers.length - 1; di++) {
      var drInfo = drivers[di];
      var rNum = di + 2;
      var grossW = 1150 + ((di * 135 + w * 80) % 650);
      var tollsW = 64 + (di * 7) % 35;
      var cashW = 140 + (di * 35) % 210;
      var cdW = di % 3 === 0 ? 25 : 0;
      var refW = di === 1 ? 40 : 0;
      var loanW = di === 2 ? 150 : (di === 4 ? 100 : 0);
      var ovr = di === 6 ? 0.92 : "";
      wRows.push([
        drInfo.name, grossW, tollsW, "=B" + rNum + "-C" + rNum, drInfo.rate,
        "=D" + rNum + "*IF(ISNUMBER(O" + rNum + "), O" + rNum + ", E" + rNum + ")",
        "=F" + rNum + "+C" + rNum, cashW, cdW, refW, loanW,
        "=G" + rNum + "-H" + rNum + "+I" + rNum + "+J" + rNum + "-K" + rNum,
        "=B" + rNum + "-G" + rNum, drInfo.rate === 0.95 ? "Active Promo (95%)" : "Standard (90%)", ovr
      ]);
    }
    var sumRow = wRows.length + 1;
    wRows.push([
      "Total", "=SUM(B2:B" + (sumRow - 1) + ")", "=SUM(C2:C" + (sumRow - 1) + ")", "=SUM(D2:D" + (sumRow - 1) + ")",
      "=IF(D" + sumRow + ">0,F" + sumRow + "/D" + sumRow + ",\"\")", "=SUM(F2:F" + (sumRow - 1) + ")",
      "=SUM(G2:G" + (sumRow - 1) + ")", "=SUM(H2:H" + (sumRow - 1) + ")", "=SUM(I2:I" + (sumRow - 1) + ")",
      "=SUM(J2:J" + (sumRow - 1) + ")", "=SUM(K2:K" + (sumRow - 1) + ")", "=SUM(L2:L" + (sumRow - 1) + ")",
      "=SUM(M2:M" + (sumRow - 1) + ")", "", ""
    ]);
    setTab.getRange(1, 1, wRows.length, 15).setValues(wRows);

    var advTab = wSS.insertSheet("Advances");
    advTab.getRange(1, 1, 3, 3).setValues([
      ["Driver Name", "Amount", "Fees"],
      ["Marcus Vance", 200, "=IF(B2<>\"\",B2*0.03,\"\")"],
      ["Tariq Hassan", 150, "=IF(B3<>\"\",B3*0.03,\"\")"]
    ]);
  }

  // 4. Bootstrap Sandbox _Portal_Admin + Properties
  var props = PropertiesService.getScriptProperties();
  props.setProperty(PORTAL_CONFIG_KEYS.ENVIRONMENT_MODE, "sandbox");
  props.setProperty(PORTAL_CONFIG_KEYS.TIERED_DRIVERS, JSON.stringify(["Sofia Morales"]));

  var bootstrapRes = bootstrapPortalAdmin("demo.ops@ayoah-sandbox.local", "AYOAH Demo Ops", "SandboxDemo2026!", {
    masterDbId: masterSS.getId(),
    dailyBalanceBaseFolderId: dailyFolder.getId(),
    weeklyReportsFolderId: weeklyFolder.getId()
  });

  if (bootstrapRes && bootstrapRes.adminSheetId) {
    DriveApp.getFileById(bootstrapRes.adminSheetId).moveTo(rootFolder);
  }

  SpreadsheetApp.flush();
  var cfg = getPortalConfig();
  refreshPortalIndexAndCache(cfg, true);

  Logger.log("=== Zero-PII Portfolio Sandbox Created ===");
  Logger.log("Sandbox Folder URL: " + rootFolder.getUrl());
  Logger.log("PROXY_SECRET (copy for Cloudflare Worker secret): " + cfg.proxySecret);
  return { sandboxFolderId: rootFolder.getId(), masterDbId: masterSS.getId(), adminSheetId: bootstrapRes.adminSheetId };
}
