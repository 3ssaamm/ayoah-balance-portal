export function formatCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || isNaN(amount)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount);
}

export function formatNumber(val: number | null | undefined, decimals = 0): string {
  if (val === null || val === undefined || isNaN(val)) return "—";
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(val);
}

export function formatPercent(rate: number | null | undefined, decimals = 1): string {
  if (rate === null || rate === undefined || isNaN(rate)) return "—";
  return `${(rate * 100).toFixed(decimals)}%`;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function parseYmd(iso: string | null | undefined): { year: number; month: number; day: number } | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function formatIsoShort(iso: string | null | undefined): string {
  const ymd = parseYmd(iso);
  if (!ymd) return iso || "—";
  return `${SHORT_MONTHS[ymd.month - 1]} ${ymd.day}, ${ymd.year}`;
}

export function formatIsoWithWeekday(iso: string | null | undefined): string {
  const ymd = parseYmd(iso);
  if (!ymd) return iso || "—";
  const utcDay = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day)).getUTCDay();
  return `${WEEKDAYS[utcDay]}, ${SHORT_MONTHS[ymd.month - 1]} ${ymd.day}, ${ymd.year}`;
}

export interface WeekLabelInput {
  weekKey: string;
  label: string;
  payPeriodStart?: string | null;
  payPeriodEnd?: string | null;
  modifiedTime?: string;
  isLiveEstimate?: boolean;
}

function parseLegacyStampFromLabel(label: string): { year: number; month: number; day: number } | null {
  const match = /(\d{2})[_-](\d{2})[_-](\d{4})/.exec(String(label || ""));
  if (!match) return null;
  const month = parseInt(match[1], 10);
  const day = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function extractWeekSortDate(week: WeekLabelInput): string {
  if (parseYmd(week.payPeriodEnd)) return week.payPeriodEnd!.slice(0, 10);
  if (parseYmd(week.payPeriodStart)) return week.payPeriodStart!.slice(0, 10);
  const legacy = parseLegacyStampFromLabel(week.label);
  if (legacy) {
    const mm = legacy.month < 10 ? `0${legacy.month}` : `${legacy.month}`;
    const dd = legacy.day < 10 ? `0${legacy.day}` : `${legacy.day}`;
    return `${legacy.year}-${mm}-${dd}`;
  }
  if (parseYmd(week.weekKey.slice(0, 10))) return week.weekKey.slice(0, 10);
  return (week.modifiedTime || "").slice(0, 10);
}

export function formatWeekDisplayLabel(week: WeekLabelInput | null | undefined): string {
  if (!week) return "—";
  const suffix = week.isLiveEstimate ? " · Live Estimate" : "";
  const start = parseYmd(week.payPeriodStart);
  const end = parseYmd(week.payPeriodEnd);
  if (start && end) {
    const sm = SHORT_MONTHS[start.month - 1];
    const em = SHORT_MONTHS[end.month - 1];
    if (start.year === end.year && start.month === end.month) {
      return `${sm} ${start.day} – ${end.day}, ${end.year}${suffix}`;
    }
    if (start.year === end.year) {
      return `${sm} ${start.day} – ${em} ${end.day}, ${end.year}${suffix}`;
    }
    return `${sm} ${start.day}, ${start.year} – ${em} ${end.day}, ${end.year}${suffix}`;
  }
  const legacy = parseLegacyStampFromLabel(week.label);
  if (legacy) {
    return `${SHORT_MONTHS[legacy.month - 1]} ${legacy.day}, ${legacy.year} (Legacy)${suffix}`;
  }
  return `${week.label}${suffix}`;
}

export function getWeekMonthBucket(week: WeekLabelInput): { monthKey: string; monthLabel: string } {
  const sortIso = extractWeekSortDate(week);
  const ymd = parseYmd(sortIso);
  if (!ymd) return { monthKey: "unknown", monthLabel: "Other Periods" };
  const mm = ymd.month < 10 ? `0${ymd.month}` : `${ymd.month}`;
  return {
    monthKey: `${ymd.year}-${mm}`,
    monthLabel: `${LONG_MONTHS[ymd.month - 1]} ${ymd.year}`
  };
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]): void {
  const escape = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
