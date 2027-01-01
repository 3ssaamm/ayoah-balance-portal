export type PortalRole = "owner" | "admin" | "ops" | "dispatcher" | "driver";

export type EnvironmentMode = "production" | "sandbox" | "mock";

export type DataMode = "proxy" | "direct" | "mock";

export type PortalAction =
  | "health"
  | "login"
  | "demoLogin"
  | "refreshSession"
  | "requestPasswordReset"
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
  | "refreshIndex"
  | "listUsers"
  | "upsertPortalUser"
  | "invitePortalUser"
  | "listInvites"
  | "revokeInvite"
  | "verifyInviteToken"
  | "completeInvite"
  | "dispatchEfficiency"
  | "dispatchPayroll"
  | "commitDispatchPayroll"
  | "exchangeRate"
  | "createPayslipShareLink"
  | "getSharedPayslip"
  | "myPayslips"
  | "driverProfile"
  | "searchIndex";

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
  driverName?: string | null;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  refreshToken?: string | null;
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

export type OverviewPeriod = "this_month" | "last_month" | "last_30_days" | "this_year" | "all_time" | "custom";

export interface TopDriverRow {
  driverName: string;
  grossFare: number;
  cash: number;
  balance: number;
  trips: number;
  hours: number;
  avgPerHour: number;
  balancePerHour?: number;
  daysWorked: number;
}

export interface FleetOverviewResponse {
  period?: OverviewPeriod;
  periodLabel?: string;
  customRange?: { startDate: string; endDate: string } | null;
  kpis: FleetKpis;
  dailySeries: RollupPoint[];
  monthlySeries: RollupPoint[];
  yearlySeries: RollupPoint[];
  activeWeekSnapshot: ActiveWeekSnapshot | null;
  topDrivers?: TopDriverRow[];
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

export interface DailyBonusSummary {
  bonusUsdPool: number;
  grandTotalCredit: number;
  qualifiedEntriesCount: number;
  hasBonusSheet: boolean;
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
  bonusSummary?: DailyBonusSummary;
}

export interface WeeklyPayrollMeta {
  weekKey: string;
  label: string;
  fileName: string;
  payPeriodStart: string | null;
  payPeriodEnd: string | null;
  saturdayStamp: string | null;
  modifiedTime: string;
  isLiveEstimate?: boolean;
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

export interface PortalUserRecord {
  userId: string;
  email: string;
  displayName: string;
  role: PortalRole;
  driverName?: string | null;
  createdAt: string;
  lastSignInAt: string | null;
}

export interface PortalInvitationRecord {
  id: string;
  email: string;
  displayName: string;
  role: PortalRole;
  driverName?: string | null;
  invitedBy: string;
  status: "pending" | "accepted" | "revoked";
  deliveryMethod: "email" | "link_only";
  invitedAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}

export interface InviteUserResponse {
  invitation: PortalInvitationRecord;
  invitePath: string;
  emailSent: boolean;
  emailWarning?: string | null;
}

export interface VerifyInviteResponse {
  invitationId?: string;
  email: string;
  displayName: string;
  role: PortalRole;
  driverName?: string | null;
  expiresAt?: string;
}

export interface DispatchDriverEfficiencyRow {
  driverName: string;
  driverHours: number;
  shareOfFleetPct: number;
  allocatedDispatchHours: number;
  completedTrips: number;
  tripsPerDriverHour: number;
  tripsPerDispatchHour: number;
}

export interface DispatcherHourRow {
  name: string;
  regularHours: number;
  overtimeHours: number;
  totalHours: number;
  source: string;
}

export interface DispatchEfficiencyMonth {
  monthKey: string;
  label: string;
  year: number;
  month: number;
  daysInMonth: number;
  laborSource: "timesheet" | "calendar_fallback";
  laborSourceLabel: string;
  totalDriverHours: number;
  standardDispatchHours: number;
  overtimeHours: number;
  totalDispatchHours: number;
  fleetDispatchRatio: number;
  supportMinsPerRoadHour: number;
  driverLeverageRatio: number;
  estConcurrentCars: number;
  liveCarsPerDispatcher: number;
  operatingWindowHours: number;
  avgConcurrentDispatchers: number;
  totalTrips: number;
  dispatcherBreakdown?: DispatcherHourRow[];
  drivers: DispatchDriverEfficiencyRow[];
}

export interface PerformanceKpiPoint {
  monthKey: string;
  label: string;
  grossCredit: number;
  momGrowthPct: number | null;
  activeWeeks: number;
  activeDays: number;
  avgWeeklyGross: number;
  avgDailyGross: number;
  totalHours: number;
  totalTrips: number;
  driverAvgHourlyGross: number;
  tripsPerDriverHour: number;
}

export interface DispatchEfficiencyResponse {
  availableMonths: Array<{ monthKey: string; label: string; year: number; month: number }>;
  selectedMonth: DispatchEfficiencyMonth | null;
  performanceKpis: {
    monthsAnalyzed: number;
    latestMomGrowthPct: number | null;
    avgWeeklyGross: number;
    avgDailyGross: number;
    driverAvgHourlyGross: number;
    tripsPerDriverHour: number;
    series: PerformanceKpiPoint[];
  };
  warnings?: string[];
}

export interface DispatchEmployeeRow {
  name: string;
  isDR: boolean;
  isSelfCalculated?: boolean;
  note?: string;
  totalWT: number;
  displayWT: number;
  totalOT: number;
  rate: number;
  baseComp: number;
  bonus: number;
  totalComp: number;
  isLeader: boolean;
  isExcludedFromBonus: boolean;
}

export interface DispatchPayrollPeriod {
  periodKey: string;
  label: string;
  sheetName: string;
  modifiedTime: string | null;
  bonusUsdPool: number;
  bonusSource?: "daily_balance_bonus_sheet" | "manual";
  bonusSheetGrandTotal?: number;
  bonusQualifiedCount?: number;
  usdToEgpRate: number;
  totalEgpPool: number;
  employees: DispatchEmployeeRow[];
  totals: {
    totalWT: number;
    totalOT: number;
    baseComp: number;
    bonus: number;
    totalComp: number;
  };
  committedAt?: string | null;
}

export interface DispatchPayrollResponse {
  periods: DispatchPayrollPeriod[];
  warnings?: string[];
}

export interface CommitDispatchPayrollPayload {
  sheetName: string;
  bonusUsdPool: number;
  usdToEgpRate: number;
  leaders: string[];
  excluded: string[];
}

export interface PayslipShareLinkResponse {
  token: string;
  expiresAt: string;
  sharePath: string;
}

export interface SharedDriverPayslipView {
  week: WeeklyPayrollMeta;
  driverName: string;
  activeRate: number;
  isOverride: boolean;
  promoPaymentsTaken: string;
  dailyItems: PayslipDailyItem[];
  deductions: PayslipDeductionItem[];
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
  };
  expiresAt?: string;
}

export interface DriverMyPayslipsResponse {
  driverName: string;
  weeks: WeeklyPayrollMeta[];
  selectedPayslip: SharedDriverPayslipView | null;
  activeLoans?: LoanRecord[];
  promo?: DriverPromoRecord | null;
}

export interface DriverProfileResponse {
  driverName: string;
  promo: DriverPromoRecord | null;
  loans: LoanRecord[];
  monthlyHistory: Array<{
    monthKey: string;
    label: string;
    daysWorked: number;
    grossFare: number;
    hours: number;
    trips: number;
    cash: number;
    balance: number;
    avgPerHour: number;
    cph: number;
  }>;
  totals: {
    grossFare: number;
    hours: number;
    trips: number;
    balance: number;
    avgPerHour: number;
    cph: number;
  };
  recentPayslips: Array<{
    week: WeeklyPayrollMeta;
    driverBalance: number;
    grossFare: number;
    trips: number;
  }>;
}

export interface SearchIndexResponse {
  drivers: string[];
  months: Array<{ monthKey: string; label: string }>;
  weeks: WeeklyPayrollMeta[];
}
