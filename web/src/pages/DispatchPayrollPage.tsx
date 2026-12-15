import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Coins, RefreshCw, Save, Sparkles } from "lucide-react";
import type { DispatchEmployeeRow, DispatchPayrollPeriod, DispatchPayrollResponse } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { KpiCard } from "../components/ui/KpiCard";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const formatEgp = (n: number) =>
  `E£${(Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function DispatchPayrollPage({ refreshKey }: { refreshKey: number }) {
  const { token } = useAuth();
  const [data, setData] = useState<DispatchPayrollResponse | null>(null);
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Interactive USD -> EGP Bonus Pool Calculator controls
  const [bonusUsd, setBonusUsd] = useState<number>(0);
  const [usdToEgp, setUsdToEgp] = useState<number>(0);
  const [liveFxRate, setLiveFxRate] = useState<number | null>(null);
  const [fxSource, setFxSource] = useState<string>("");
  const [leadersSet, setLeadersSet] = useState<Set<string>>(() => new Set(["nour", "muhammad"]));
  const [excludedSet, setExcludedSet] = useState<Set<string>>(() => new Set(["mohanad"]));
  const [fetchingFx, setFetchingFx] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [committing, setCommitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [payRes, fxRes] = await Promise.allSettled([
        callPortalApi<DispatchPayrollResponse>("dispatchPayroll", {}, { token }),
        callPortalApi<{ rate: number; source?: string }>("exchangeRate", {}, { token })
      ]);
      if (fxRes.status === "fulfilled" && fxRes.value.data?.rate) {
        setLiveFxRate(fxRes.value.data.rate);
        setFxSource(fxRes.value.data.source || "live");
      }
      if (payRes.status === "fulfilled" && payRes.value.data) {
        setData(payRes.value.data);
      } else if (payRes.status === "rejected") {
        throw payRes.reason;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dispatcher payroll.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const activePeriod: DispatchPayrollPeriod | null = useMemo(() => {
    if (!data?.periods?.length) return null;
    return data.periods.find((p) => p.periodKey === selectedKey) || data.periods[0];
  }, [data, selectedKey]);

  // Sync default bonus controls whenever switching period or when live FX arrives for an uncommitted period
  useEffect(() => {
    if (!activePeriod) return;
    setBonusUsd(activePeriod.bonusUsdPool || 0);
    if (activePeriod.committedAt && activePeriod.usdToEgpRate > 0) {
      setUsdToEgp(activePeriod.usdToEgpRate);
    } else if (liveFxRate && liveFxRate > 0) {
      setUsdToEgp(liveFxRate);
    } else if (activePeriod.usdToEgpRate > 0) {
      setUsdToEgp(activePeriod.usdToEgpRate);
    }
    const l = new Set<string>(["nour", "muhammad"]);
    const ex = new Set<string>(["mohanad"]);
    const hasCommittedLeaders = activePeriod.employees.some((e) => e.isLeader);
    if (hasCommittedLeaders) {
      l.clear();
      ex.clear();
      activePeriod.employees.forEach((e) => {
        if (e.isLeader) l.add(e.name.toLowerCase());
        if (e.isExcludedFromBonus) ex.add(e.name.toLowerCase());
      });
    }
    setLeadersSet(l);
    setExcludedSet(ex);
  }, [activePeriod, liveFxRate]);

  // Pure client-side Bonus Pool preview matching DispatchPayrollService.js
  const preview = useMemo(() => {
    if (!activePeriod) return null;
    const totalEgpPool = round2(Math.max(0, bonusUsd) * Math.max(0, usdToEgp));
    const hasNour = activePeriod.employees.some((e) => e.name.trim().toLowerCase() === "nour");
    const sourceEmployees: DispatchEmployeeRow[] = hasNour
      ? activePeriod.employees
      : [
          {
            name: "Nour",
            isDR: false,
            isSelfCalculated: true,
            note: "Self-calc (~6h/day, 5d/wk)",
            totalWT: 0,
            displayWT: 0,
            totalOT: 0,
            rate: 0,
            baseComp: 0,
            bonus: 0,
            totalComp: 0,
            isLeader: true,
            isExcludedFromBonus: false
          },
          ...activePeriod.employees
        ];

    let activeLeadersCount = 0;
    let eligibleDispatchers = 0;

    const baseList = sourceEmployees.map((e) => {
      const lower = e.name.toLowerCase();
      const isLeader = leadersSet.has(lower);
      const isExcluded = excludedSet.has(lower);
      if (!e.isDR && !isExcluded) {
        if (isLeader) activeLeadersCount++;
        else eligibleDispatchers++;
      }
      return { ...e, isLeader, isExcludedFromBonus: isExcluded };
    });

    const totalShares = totalEgpPool > 0 ? activeLeadersCount * 2 + eligibleDispatchers : 0;
    const perShare = totalShares > 0 ? totalEgpPool / totalShares : 0;

    let grandBase = 0;
    let grandBonus = 0;
    let grandTotal = 0;

    const rows: DispatchEmployeeRow[] = baseList.map((e) => {
      const bonus =
        totalEgpPool > 0 && !e.isDR && !e.isExcludedFromBonus
          ? round2(e.isLeader ? perShare * 2 : perShare)
          : 0;
      const totalComp = round2(e.baseComp + bonus);
      grandBase = round2(grandBase + e.baseComp);
      grandBonus = round2(grandBonus + bonus);
      grandTotal = round2(grandTotal + totalComp);
      return { ...e, bonus, totalComp };
    });

    return {
      totalEgpPool,
      totalShares,
      perShare: round2(perShare),
      rows,
      totals: {
        ...activePeriod.totals,
        baseComp: grandBase,
        bonus: grandBonus,
        totalComp: grandTotal
      }
    };
  }, [activePeriod, bonusUsd, usdToEgp, leadersSet, excludedSet]);

  const handleFetchFx = async () => {
    setFetchingFx(true);
    setError(null);
    try {
      const res = await callPortalApi<{ rate: number; source?: string }>("exchangeRate", {}, { token });
      if (res.data?.rate) {
        setLiveFxRate(res.data.rate);
        setFxSource(res.data.source || "live");
        setUsdToEgp(res.data.rate);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not fetch live exchange rate.");
    } finally {
      setFetchingFx(false);
    }
  };

  const handleCommitDualWrite = async () => {
    if (!activePeriod) return;
    setCommitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await callPortalApi<{ period: DispatchPayrollPeriod; syncedAt: string }>(
        "commitDispatchPayroll",
        {
          sheetName: activePeriod.sheetName,
          bonusUsdPool: bonusUsd,
          usdToEgpRate: usdToEgp,
          leaders: Array.from(leadersSet),
          excluded: Array.from(excludedSet)
        },
        { token }
      );
      if (res.data?.period && data) {
        const updatedPeriods = data.periods.map((p) =>
          p.periodKey === res.data!.period.periodKey ? res.data!.period : p
        );
        setData({ ...data, periods: updatedPeriods });
        setSuccessMsg(
          `Dual-Write complete: "${activePeriod.sheetName}" updated in Google Sheets (LockService) & synced to Supabase.`
        );
      }
      setConfirmOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to commit dispatcher payroll.");
    } finally {
      setCommitting(false);
    }
  };

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, name: string) => {
    const key = name.toLowerCase();
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={load} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            Dispatcher Payroll & EGP Bonus Calculator
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-0.5">
            Timesheet hours, USD → EGP bonus pool splits & Dual-Write Google Sheet commit (Owner / Admin)
          </p>
        </div>

        <select
          aria-label="Select payroll month"
          value={activePeriod?.periodKey || ""}
          onChange={(e) => setSelectedKey(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] min-h-[40px]"
        >
          {(data?.periods || []).map((p) => (
            <option key={p.periodKey} value={p.periodKey}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}

      {successMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 flex items-center gap-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {successMsg}
        </div>
      )}

      {activePeriod && preview ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Base Compensation" value={formatEgp(preview.totals.baseComp)} sublabel="Sum of WT/DR payroll" />
            <KpiCard
              label="Bonus Pool (EGP)"
              value={formatEgp(preview.totals.bonus)}
              sublabel={preview.totalShares > 0 ? `${preview.totalShares} shares · ${formatEgp(preview.perShare)}/share` : "No bonus pool applied"}
              icon={<Sparkles className="h-4 w-4" />}
              accent
            />
            <KpiCard
              label="Total Payroll Payout"
              value={formatEgp(preview.totals.totalComp)}
              sublabel={`${preview.rows.length} staff rows`}
              icon={<Coins className="h-4 w-4" />}
              accent
            />
            <KpiCard
              label="Exchange Rate"
              value={usdToEgp > 0 ? `E£${usdToEgp.toFixed(2)}` : "Loading..."}
              sublabel={
                activePeriod.committedAt
                  ? `Committed ${activePeriod.committedAt.slice(0, 10)}`
                  : liveFxRate
                  ? `Live FX (${fxSource || "USD/EGP"})`
                  : "Fetching live USD/EGP"
              }
            />
          </div>

          {/* Bonus Pool Controls */}
          <div className="portal-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink-primary)]">USD → EGP Bonus Distribution Controls</h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Leaders receive 2× shares, eligible regular dispatchers receive 1× share, DR & excluded staff receive 0.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-[#D4AF37] hover:bg-[#E5C558] text-[#2C333B] font-semibold text-xs px-4 py-2.5 min-h-[40px]"
              >
                <Save className="h-4 w-4" />
                Commit Payroll & Sync Sheet
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="dp-bonus-usd" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Bonus Pool (USD)
                  </label>
                  {activePeriod.bonusSource === "daily_balance_bonus_sheet" && (
                    <StatusBadge tone="emerald">From Bonus Sheet</StatusBadge>
                  )}
                </div>
                <input
                  id="dp-bonus-usd"
                  type="number"
                  min={0}
                  step={10}
                  value={bonusUsd}
                  onChange={(e) => setBonusUsd(Number(e.target.value || 0))}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-2 text-sm font-mono text-[var(--ink-primary)]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="dp-fx-rate" className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  USD → EGP Exchange Rate
                </label>
                <div className="flex gap-2">
                  <input
                    id="dp-fx-rate"
                    type="number"
                    min={1}
                    step={0.05}
                    value={usdToEgp}
                    onChange={(e) => setUsdToEgp(Number(e.target.value || 0))}
                    className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-2 text-sm font-mono text-[var(--ink-primary)]"
                  />
                  <button
                    type="button"
                    onClick={handleFetchFx}
                    disabled={fetchingFx}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] hover:border-[#D4AF37]/60 px-3 py-2 text-xs font-semibold text-[var(--ink-primary)]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${fetchingFx ? "animate-spin" : ""}`} />
                    Live
                  </button>
                </div>
              </div>

              <div className="portal-inset rounded-xl p-3.5 flex flex-col justify-center">
                <span className="text-[11px] uppercase tracking-wider text-[var(--ink-muted)]">Converted EGP Bonus Pool</span>
                <span className="font-mono text-lg font-bold text-[#856814] dark:text-[#F0DC82] tabular-nums">
                  {formatEgp(preview.totalEgpPool)}
                </span>
              </div>
            </div>
          </div>

          {/* Interactive Staff Compensation Table */}
          <div className="portal-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                Management Summary — {activePeriod.label}
              </h3>
              <StatusBadge tone="slate">{preview.rows.length} staff</StatusBadge>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-[var(--surface-inset)] text-[var(--ink-muted)] border-b border-[var(--border-subtle)]">
                    <th className="px-4 py-2.5 text-left">Employee</th>
                    <th className="px-3 py-2.5 text-center">Leader (2×)</th>
                    <th className="px-3 py-2.5 text-center">Exclude</th>
                    <th className="px-3 py-2.5 text-right">WT</th>
                    <th className="px-3 py-2.5 text-right">OT</th>
                    <th className="px-3 py-2.5 text-right">Rate (E£)</th>
                    <th className="px-3 py-2.5 text-right">Base Comp</th>
                    <th className="px-3 py-2.5 text-right">Bonus</th>
                    <th className="px-4 py-2.5 text-right">Total Comp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums font-mono">
                  {preview.rows.map((emp) => (
                    <tr key={emp.name} className="hover:bg-[#D4AF37]/[0.04]">
                      <td className="px-4 py-2.5 font-sans font-semibold text-[var(--ink-primary)]">
                        <div className="inline-flex flex-wrap items-center gap-1.5">
                          <span>{emp.name}</span>
                          {emp.isDR && <StatusBadge tone="blue">DR</StatusBadge>}
                          {emp.isSelfCalculated && <StatusBadge tone="gold">Self-Calc · 6h/d</StatusBadge>}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center font-sans">
                        <input
                          type="checkbox"
                          aria-label={`Leader share for ${emp.name}`}
                          checked={emp.isLeader}
                          disabled={emp.isDR}
                          onChange={() => toggleSet(setLeadersSet, emp.name)}
                          className="h-4 w-4 accent-[#D4AF37]"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-center font-sans">
                        <input
                          type="checkbox"
                          aria-label={`Exclude ${emp.name} from bonus`}
                          checked={emp.isExcludedFromBonus}
                          disabled={emp.isDR || emp.isLeader}
                          onChange={() => toggleSet(setExcludedSet, emp.name)}
                          className="h-4 w-4 accent-rose-500"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right text-[var(--ink-primary)]">
                        {emp.isSelfCalculated ? (
                          <span className="font-sans text-[11px] text-[var(--ink-muted)]">~6h/d (5d/wk)</span>
                        ) : (
                          emp.displayWT.toFixed(1)
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">{emp.isSelfCalculated ? "—" : emp.totalOT.toFixed(1)}</td>
                      <td className="px-3 py-2.5 text-right">{emp.isSelfCalculated ? "—" : formatEgp(emp.rate)}</td>
                      <td className="px-3 py-2.5 text-right">{emp.isSelfCalculated ? "—" : formatEgp(emp.baseComp)}</td>
                      <td className="px-3 py-2.5 text-right text-emerald-600 dark:text-emerald-400">
                        {formatEgp(emp.bonus)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-[#856814] dark:text-[#F0DC82]">
                        {formatEgp(emp.totalComp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-[var(--border-subtle)] bg-[var(--surface-inset)] font-mono text-xs font-bold tabular-nums">
                    <td className="px-4 py-3 font-sans text-[var(--ink-primary)]" colSpan={3}>
                      GRAND TOTAL
                    </td>
                    <td className="px-3 py-3 text-right">{preview.totals.totalWT.toFixed(1)}</td>
                    <td className="px-3 py-3 text-right">{preview.totals.totalOT.toFixed(1)}</td>
                    <td className="px-3 py-3 text-right">—</td>
                    <td className="px-3 py-3 text-right">{formatEgp(preview.totals.baseComp)}</td>
                    <td className="px-3 py-3 text-right text-emerald-600 dark:text-emerald-400">
                      {formatEgp(preview.totals.bonus)}
                    </td>
                    <td className="px-4 py-3 text-right text-[#856814] dark:text-[#F0DC82]">
                      {formatEgp(preview.totals.totalComp)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="portal-card p-8 text-center text-sm text-[var(--ink-muted)]">
          No Working Time dispatcher payroll tabs found yet. Share your Working Time sheet with Owner email and run Refresh.
        </div>
      )}

      {/* Dual-Write Confirmation Modal */}
      {confirmOpen && activePeriod && preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="portal-card w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold text-[var(--ink-primary)]">Confirm Sheet Dual-Write</h3>
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              This will acquire <span className="font-mono">LockService</span> on Google Sheets, write the 7-column Management Summary & payslip tables onto tab{" "}
              <span className="font-semibold text-[var(--ink-primary)]">{activePeriod.sheetName}</span> ({formatEgp(preview.totals.totalComp)} total), and update Supabase immediately.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={committing}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-semibold text-[var(--ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCommitDualWrite}
                disabled={committing}
                className="rounded-xl bg-[#D4AF37] hover:bg-[#E5C558] px-4 py-2 text-xs font-semibold text-[#2C333B] disabled:opacity-60"
              >
                {committing ? "Writing & Syncing..." : "Confirm & Write"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
