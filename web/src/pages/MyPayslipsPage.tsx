import { useCallback, useEffect, useMemo, useState } from "react";
import { ActionIcon, Button, Group, Paper, Progress, Select, Stack, Text } from "@mantine/core";
import { Award, ChevronLeft, ChevronRight, CreditCard, Printer } from "lucide-react";
import type { DriverMyPayslipsResponse } from "@shared/types/api";
import { callPortalApi, getCachedPortalData } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { PageHeader } from "../components/layout/PageHeader";
import { DriverPayslipBody } from "../components/payroll/DriverPayslipBody";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { extractWeekSortDate, formatCurrency, formatIsoShort, formatPercent, formatWeekDisplayLabel } from "../utils/format";
import { toUserFriendlyError } from "../utils/errorMessages";
import { dedupeSelectOptions } from "../utils/selectOptions";

/**
 * Scoped Read-Only Driver Portal (`/my-payslips`).
 * Postgres RLS limits `driver` accounts strictly to rows matching their own `app_metadata.driver_name`.
 */
export function MyPayslipsPage({ refreshKey }: { refreshKey: number }) {
  const { token, user } = useAuth();
  const [selectedWeek, setSelectedWeek] = useState<string>("");
  const [data, setData] = useState<DriverMyPayslipsResponse | null>(() =>
    getCachedPortalData<DriverMyPayslipsResponse>("myPayslips", {}, token)
  );
  const [loading, setLoading] = useState(() => !data);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (wk?: string) => {
      const payload = wk ? { weekKey: wk } : {};
      const cached = getCachedPortalData<DriverMyPayslipsResponse>("myPayslips", payload, token);
      if (cached) {
        setData(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await callPortalApi<DriverMyPayslipsResponse>("myPayslips", payload, { token });
        if (res.data) {
          setData(res.data);
        }
      } catch (err) {
        setError(toUserFriendlyError(err, "load"));
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    void load(selectedWeek || undefined);
  }, [load, selectedWeek, refreshKey]);

  const sortedWeeks = useMemo(() => {
    if (!data?.weeks?.length) return [];
    return [...data.weeks].sort((a, b) => extractWeekSortDate(b).localeCompare(extractWeekSortDate(a)));
  }, [data?.weeks]);

  const activeWeekKey = selectedWeek || data?.selectedPayslip?.week.weekKey || "";
  const activeIdx = sortedWeeks.findIndex((w) => w.weekKey === activeWeekKey);
  const canGoNewer = activeIdx > 0;
  const canGoOlder = activeIdx >= 0 && activeIdx < sortedWeeks.length - 1;

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(selectedWeek)} />;

  const activeLoans = data?.activeLoans || [];
  const promo = data?.promo || null;

  return (
    <div className="flex flex-col">
      <div className="no-print">
        <PageHeader
          title="My Weekly Payslips"
          subtitle={`Personal earnings, loan progress & rate status for ${data?.driverName || user?.driverName || user?.displayName}`}
          actions={
            <Group gap="xs" wrap="wrap">
              <ActionIcon
                type="button"
                size="sm"
                variant="subtle"
                color="gray"
                aria-label="Previous Pay Period"
                disabled={!canGoOlder}
                onClick={() => {
                  if (canGoOlder) setSelectedWeek(sortedWeeks[activeIdx + 1].weekKey);
                }}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </ActionIcon>
              <Select
                aria-label="Select pay period"
                size="xs"
                allowDeselect={false}
                searchable
                w={205}
                value={activeWeekKey}
                onChange={(val) => {
                  if (val) setSelectedWeek(val);
                }}
                data={dedupeSelectOptions(
                  sortedWeeks.map((w) => ({ value: w.weekKey, label: formatWeekDisplayLabel(w) }))
                )}
              />
              <ActionIcon
                type="button"
                size="sm"
                variant="subtle"
                color="gray"
                aria-label="Next Pay Period"
                disabled={!canGoNewer}
                onClick={() => {
                  if (canGoNewer) setSelectedWeek(sortedWeeks[activeIdx - 1].weekKey);
                }}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </ActionIcon>
              {data?.selectedPayslip && (
                <Button
                  type="button"
                  size="xs"
                  color="ayoahGold"
                  c="#0F1011"
                  onClick={() => window.print()}
                  leftSection={<Printer className="h-3.5 w-3.5" />}
                >
                  Print / Save PDF
                </Button>
              )}
            </Group>
          }
        />
      </div>

      {error && (
        <div className="px-6 py-3 border-b border-[var(--border-subtle)] no-print">
          <ErrorBanner message={error} onRetry={() => load(selectedWeek)} onDismiss={() => setError(null)} />
        </div>
      )}

      {/* Scoped Loan & Promo Split Strip */}
      <div className="no-print grid grid-cols-1 md:grid-cols-2 border-b border-[var(--border-subtle)] divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
        <div className="px-5 sm:px-6 py-4 space-y-2.5">
          <Group justify="space-between" gap="xs">
            <Group gap={6}>
              <CreditCard className="h-3.5 w-3.5 text-[#D4AF37]" />
              <Text size="12px" fw={600} c="var(--ink-primary)">
                My Active Loan
              </Text>
            </Group>
            <StatusBadge tone={activeLoans.length > 0 ? "amber" : "emerald"}>
              {activeLoans.length > 0 ? `${activeLoans.length} Active` : "Paid / Clear"}
            </StatusBadge>
          </Group>

          {activeLoans.length === 0 ? (
            <Text size="xs" c="dimmed">
              You currently have no active loan balance or weekly installment deductions.
            </Text>
          ) : (
            <Stack gap="xs">
              {activeLoans.map((loan) => (
                <Paper
                  key={loan.loanId}
                  withBorder
                  radius="sm"
                  p="xs"
                  style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
                >
                  <Stack gap={6}>
                    <Group justify="space-between" gap="xs">
                      <Text size="xs" fw={500} c="var(--ink-primary)">
                        Loan {formatCurrency(loan.totalLoan)} ({formatIsoShort(loan.loanDate)})
                      </Text>
                      <span className="num text-xs font-medium text-amber-600 dark:text-amber-300">
                        {formatCurrency(loan.remainingBalance)} remaining
                      </span>
                    </Group>
                    <Progress value={Math.min(100, loan.repaymentPct)} color="ayoahGold" size="xs" radius="sm" />
                    <Group justify="space-between" fz={11} c="dimmed" className="num">
                      <span>Paid: {formatCurrency(loan.paidSoFar)} ({loan.repaymentPct.toFixed(0)}%)</span>
                      <span>Weekly Installment: {formatCurrency(loan.weeklyInstallment)}</span>
                    </Group>
                  </Stack>
                </Paper>
              ))}
            </Stack>
          )}
        </div>

        <div className="px-5 sm:px-6 py-4 space-y-2.5">
          <Group justify="space-between" gap="xs">
            <Group gap={6}>
              <Award className="h-3.5 w-3.5 text-[#D4AF37]" />
              <Text size="12px" fw={600} c="var(--ink-primary)">
                My Payout Rate &amp; 95% Promo Status
              </Text>
            </Group>
            {promo && (
              <StatusBadge
                tone={
                  promo.promoStatus === "ACTIVE_PROMO_95"
                    ? "emerald"
                    : promo.promoStatus === "TIERED_80_90"
                    ? "blue"
                    : "slate"
                }
              >
                {promo.isTiered
                  ? "Tiered 80/90%"
                  : promo.promoStatus === "ACTIVE_PROMO_95"
                  ? `95% Promo (${promo.paymentsUsed}/4)`
                  : `Standard ${formatPercent(promo.activeRate, 0)}`}
              </StatusBadge>
            )}
          </Group>

          {promo ? (
            <div className="space-y-2 text-xs">
              <Group justify="space-between">
                <Text size="xs" c="dimmed">Start Date</Text>
                <Text size="xs" fw={500} c="var(--ink-primary)">
                  {promo.startDate ? formatIsoShort(promo.startDate) : "Pending"}
                </Text>
              </Group>
              <Group justify="space-between">
                <Text size="xs" c="dimmed">4-Week 95% Promo Slots</Text>
                <Group gap={5}>
                  {promo.payments.map((dt, idx) => (
                    <span
                      key={idx}
                      title={dt ? `Week ${idx + 1}: ${dt}` : `Week ${idx + 1}: Available`}
                      className={`num inline-flex h-5 px-1.5 items-center justify-center rounded text-[11px] font-medium border ${
                        dt
                          ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                          : "bg-[var(--surface-card)] border-[var(--border-subtle)] text-[var(--ink-muted)]"
                      }`}
                    >
                      P{idx + 1}
                    </span>
                  ))}
                </Group>
              </Group>
            </div>
          ) : (
            <Text size="xs" c="dimmed">
              Current payout rate:{" "}
              <strong className="text-[var(--ink-primary)]">
                {data?.selectedPayslip ? formatPercent(data.selectedPayslip.activeRate, 1) : "Standard"}
              </strong>
            </Text>
          )}
        </div>
      </div>

      <div>
        {data?.selectedPayslip ? (
          <DriverPayslipBody payslip={data.selectedPayslip} />
        ) : (
          <Text size="sm" c="dimmed" ta="center" p="xl">
            No synced weekly statements found yet for your driver profile.
          </Text>
        )}
      </div>
    </div>
  );
}
