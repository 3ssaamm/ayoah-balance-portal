import { useCallback, useEffect, useState } from "react";
import { Printer } from "lucide-react";
import type { DriverMyPayslipsResponse } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { DriverPayslipBody } from "../components/payroll/DriverPayslipBody";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";

/**
 * Scoped Read-Only Driver Portal (`/my-payslips`).
 * Postgres RLS limits `driver` accounts strictly to rows matching their own `app_metadata.driver_name`.
 */
export function MyPayslipsPage({ refreshKey }: { refreshKey: number }) {
  const { token, user } = useAuth();
  const [selectedWeek, setSelectedWeek] = useState<string>("");
  const [data, setData] = useState<DriverMyPayslipsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (wk?: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await callPortalApi<DriverMyPayslipsResponse>(
          "myPayslips",
          { weekKey: wk || undefined },
          { token }
        );
        if (res.data) {
          setData(res.data);
          if (!wk && res.data.selectedPayslip?.week.weekKey) {
            setSelectedWeek(res.data.selectedPayslip.week.weekKey);
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load your payslips.");
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(selectedWeek || undefined);
  }, [load, selectedWeek, refreshKey]);

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(selectedWeek)} />;

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            My Weekly Payslips
          </h1>
          <p className="text-xs sm:text-sm text-[var(--ink-muted)] mt-0.5">
            Personal earnings & trip breakdown for {data?.driverName || user?.driverName || user?.displayName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select pay period"
            value={selectedWeek}
            onChange={(e) => setSelectedWeek(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] min-h-[40px]"
          >
            {(data?.weeks || []).map((w) => (
              <option key={w.weekKey} value={w.weekKey}>
                {w.label}
              </option>
            ))}
          </select>

          {data?.selectedPayslip && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#D4AF37] hover:bg-[#E5C558] px-4 py-2 text-xs font-semibold text-[#2C333B] min-h-[40px]"
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(selectedWeek)} />}

      <div className="portal-card overflow-hidden">
        {data?.selectedPayslip ? (
          <DriverPayslipBody payslip={data.selectedPayslip} />
        ) : (
          <div className="p-8 text-center text-sm text-[var(--ink-muted)]">
            No synced weekly statements found yet for your driver profile.
          </div>
        )}
      </div>
    </div>
  );
}
