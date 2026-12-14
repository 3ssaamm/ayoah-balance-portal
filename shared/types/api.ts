export type PortalRole = "owner" | "admin" | "ops" | "dispatcher";

export type EnvironmentMode = "production" | "sandbox" | "mock";

export type DataMode = "proxy" | "direct" | "mock";

export type PortalAction =
  | "health"
  | "login"
  | "demoLogin"
  | "changePassword"
  | "syncSupabase"
  | "me"
  | "overview"
  | "dailyMonths"
  | "dailyBalance"
  | "payrollWeeks"
  | "payrollWeek"
  | "driverPayslip"
  | "ledgers"
  | "systemHealth"
  | "refreshIndex";

export interface ApiError {
  code: string;
  message: string;
}

export interface ApiMeta {
  cached: boolean;
  generatedAt: string;
  env: EnvironmentMode;
  cacheKey?: string;
  syncedAt?: string | null;
}

export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: ApiError;
  meta: ApiMeta;
}

export interface AuthUser {
  userId: string;
  email: string;
  displayName: string;
  role: PortalRole;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  expiresAt: string;
  user: AuthUser;
}

export interface SessionResponse {
  user: AuthUser;
  expiresAt: string;
}

export interface RollupPoint {
  period: string;
  label: string;
  totalCredit: number;
  cashCollected: number;
  driversTotalBalance: number;
  trips: number;
  hoursWorked: number;
  fleetCommission: number | null;
}

export interface FleetKpis {
  totalCredit: number;
  cashCollected: number;
  driversTotalBalance: number;
  fleetCommission: number;
  totalTrips: number;
  totalHours: number;
  activeLoansOutstanding: number;
  activeLoansCount: number;
  creditDeltaPct: number | null;
  commissionDeltaPct: number | null;
  tripsDeltaPct: number | null;
}

export interface ActiveWeekSnapshot {
  weekKey: string;
  label: string;
  payPeriodStart: string | null;
  payPeriodEnd: string | null;
  driverCount: number;
  totalGrossFare: number;
  totalDriverBalance: number;
  totalCompanyFee: number;
  totalAdvances: number;
  totalLoanDeductions: number;
}

export interface FleetFreshness {
  lastIndexedAt: string | null;
  monthsIndexed: number;
  weeksIndexed: number;
  latestDailyDate: string | null;
  activeMonthUpdatedAt: string | null;
  source: "incremental_daily_balance";
}

export interface FleetOverviewResponse {
  kpis: FleetKpis;
  dailySeries: RollupPoint[];
  monthlySeries: RollupPoint[];
  yearlySeries: RollupPoint[];
  activeWeekSnapshot: ActiveWeekSnapshot | null;
  freshness: FleetFreshness;
}

export interface DailyBalanceMonthMeta {
  monthKey: string;
  label: string;
  year: number;
  month: number;
  fileName: string;
  modifiedTime: string;
}

export type DailyAnomalyType =
  | "NEGATIVE_BALANCE"
  | "HIGH_CASH_RATIO"
  | "ZERO_TRIP_HOURS";

export interface DailyBalanceRow {
  isoDate: string;
  rawDateLabel: string;
  driver: string;
  grossFare: number;
  hours: number;
  driverAvgPerHour: number;
  cph: number;
  trips: number;
  cash: number;
  tolls: number;
  creditDebit: number;
  balance: number;
  anomalies: DailyAnomalyType[];
}

export interface DailyBalanceDriverSummary {
  driver: string;
  daysWorked: number;
  grossFare: number;
  hours: number;
  trips: number;
  cash: number;
  tolls: number;
  creditDebit: number;
  balance: number;
  avgPerHour: number;
}

export interface DailyBalanceMonthResponse {
  month: DailyBalanceMonthMeta;
  availableMonths: DailyBalanceMonthMeta[];
  drivers: string[];
  rows: DailyBalanceRow[];
  driverSummaries: DailyBalanceDriverSummary[];
  totals: {
    grossFare: number;
    hours: number;
    trips: number;
    cash: number;
    tolls: number;
    creditDebit: number;
    balance: number;
    fleetCommission: number;
    anomalyCount: number;
  };
}

export interface WeeklyPayrollMeta {
  weekKey: string;
  label: string;
  fileName: string;
  payPeriodStart: string | null;
  payPeriodEnd: string | null;
  saturdayStamp: string | null;
  modifiedTime: string;
}

export interface WeeklySettingsRow {
  driverName: string;
  grossFare: number;
  tolls: number;
  priceNoToll: number;
  systemRate: number;
  driverPay: number;
  driverTotal: number;
  cashCollected: number;
  creditsDebits: number;
  refundsAdditions: number;
  loanDeduction: number;
  driverBalance: number;
  companyFee: number;
  promoPaymentsTaken: string;
  manualOverridePct: number | null;
  effectiveRate: number;
}

export interface AdvanceRow {
  driverName: string;
  amount: number;
  fee: number;
  totalDeduction: number;
}

export interface WeeklyPayrollResponse {
  week: WeeklyPayrollMeta;
  availableWeeks: WeeklyPayrollMeta[];
  settingsRows: WeeklySettingsRow[];
  settingsTotals: {
    grossFare: number;
    tolls: number;
    priceNoToll: number;
    weightedRate: number;
    driverPay: number;
    driverTotal: number;
    cashCollected: number;
    creditsDebits: number;
    refundsAdditions: number;
    loanDeduction: number;
    driverBalance: number;
    companyFee: number;
    overrideCount: number;
  };
  advances: AdvanceRow[];
  advancesTotals: {
    amount: number;
    fee: number;
    totalDeduction: number;
  };
}

export interface PayslipDailyItem {
  isoDate: string;
  dayLabel: string;
  trips: number;
  grossFare: number;
  tolls: number;
  priceNoToll: number;
  driverPay: number;
  driverTotal: number;
  cash: number;
  creditDebit: number;
  balance: number;
}

export interface PayslipDeductionItem {
  label: string;
  category: "cash" | "credit_debit" | "advance" | "advance_fee" | "loan" | "refund";
  amount: number;
}

export interface DriverPayslipDetail {
  week: WeeklyPayrollMeta;
  driverName: string;
  activeRate: number;
  isOverride: boolean;
  promoPaymentsTaken: string;
  dailyItems: PayslipDailyItem[];
  summary: {
    trips: number;
    grossFare: number;
    tolls: number;
    priceNoToll: number;
    driverPay: number;
    driverTotal: number;
    cashCollected: number;
    creditsDebits: number;
    refundsAdditions: number;
    advancesAmount: number;
    advancesFee: number;
    loanDeduction: number;
    driverBalance: number;
    companyFee: number;
  };
  deductions: PayslipDeductionItem[];
}

export interface LoanRecord {
  loanId: string;
  driverName: string;
  loanDate: string;
  totalLoan: number;
  weeklyInstallment: number;
  paidSoFar: number;
  lastPaymentDate: string | null;
  lastPaymentAmount: number;
  remainingBalance: number;
  repaymentPct: number;
  status: "active" | "paid_off";
  eligibleNextSaturday: boolean;
}

export type PromoEligibilityStatus =
  | "ACTIVE_PROMO_95"
  | "STANDARD_90"
  | "EXPIRED_90"
  | "TIERED_80_90"
  | "MISSING_START_DATE";

export interface DriverPromoRecord {
  driverName: string;
  startDate: string | null;
  payments: [string | null, string | null, string | null, string | null];
  paymentsUsed: number;
  promoStatus: PromoEligibilityStatus;
  activeRate: number;
  isTiered: boolean;
  missingStartDate: boolean;
}

export interface LoansAndPromosResponse {
  refSaturday: string;
  loans: LoanRecord[];
  loanSummary: {
    totalIssued: number;
    totalPaid: number;
    totalOutstanding: number;
    activeCount: number;
    paidOffCount: number;
  };
  promos: DriverPromoRecord[];
  promoSummary: {
    totalDrivers: number;
    activePromoCount: number;
    standardCount: number;
    tieredCount: number;
    missingStartDateCount: number;
  };
}

export interface DriveIndexEntry {
  kind: "daily_month" | "weekly_payroll";
  key: string;
  label: string;
  fileIdMasked: string;
  periodStart: string | null;
  periodEnd: string | null;
  modifiedTime: string;
  indexedAt: string;
}

export interface AuditLogEntry {
  timestamp: string;
  email: string;
  role: PortalRole | "unknown";
  action: string;
  status: "success" | "denied" | "error";
  meta: string;
}

export interface SystemHealthResponse {
  environment: EnvironmentMode;
  timezone: string;
  lastIndexedAt: string | null;
  cacheVersion: string;
  driveIndex: DriveIndexEntry[];
  rollupStats: {
    monthsCached: number;
    daysAggregated: number;
    yearsCovered: number[];
  };
  recentAuditLog: AuditLogEntry[];
}
