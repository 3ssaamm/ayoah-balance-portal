import { useCallback, useEffect, useMemo, useState } from "react";
import { ActionIcon, Button, Group, Paper, Progress, Select, SimpleGrid, Stack, Text } from "@mantine/core";
import { Award, ChevronLeft, ChevronRight, CreditCard, Printer } from "lucide-react";
import type { DriverMyPayslipsResponse } from "@shared/types/api";
import { callPortalApi, getCachedPortalData } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { DriverPayslipBody } from "../components/payroll/DriverPayslipBody";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { extractWeekSortDate, formatCurrency, formatIsoShort, formatPercent, formatWeekDisplayLabel } from "../utils/format";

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
        setError(err instanceof Error ? err.message : "Failed to load your payslips.");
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
    <Stack gap="lg">
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
            My Weekly Payslips
          </h1>
          <Text size="xs" c="dimmed" mt={2}>
            Personal earnings, loan progress &amp; rate status for {data?.driverName || user?.driverName || user?.displayName}
          </Text>
        </div>

        <Group gap="xs" wrap="wrap">
          <Paper
            withBorder
            radius="sm"
            p={4}
            style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
          >
            <Group gap={6} wrap="nowrap">
              <ActionIcon
                type="button"
                size="sm"
                variant="default"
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
                w={210}
                value={activeWeekKey}
                onChange={(val) => {
                  if (val) setSelectedWeek(val);
                }}
                data={sortedWeeks.map((w) => ({ value: w.weekKey, label: formatWeekDisplayLabel(w) }))}
              />
              <ActionIcon
                type="button"
                size="sm"
                variant="default"
                aria-label="Next Pay Period"
                disabled={!canGoNewer}
                onClick={() => {
                  if (canGoNewer) setSelectedWeek(sortedWeeks[activeIdx - 1].weekKey);
                }}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </ActionIcon>
            </Group>
          </Paper>

          {data?.selectedPayslip && (
            <Button
              type="button"
              size="xs"
              color="ayoahGold"
              c="#171C24"
              onClick={() => window.print()}
              leftSection={<Printer className="h-3.5 w-3.5" />}
            >
              Print / Save PDF
            </Button>
          )}
        </Group>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => load(selectedWeek)} />}

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md" className="no-print">
        <Paper
          withBorder
          radius="md"
          p="md"
          style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
        >
          <Stack gap="sm">
            <Group justify="space-between" gap="xs">
              <Group gap={6}>
                <CreditCard className="h-4 w-4 text-[#D4AF37]" />
                <Text size="xs" fw={600} tt="uppercase" c="dimmed">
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
                    style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}
                  >
                    <Stack gap={6}>
                      <Group justify="space-between" gap="xs">
                        <Text size="xs" fw={600} c="var(--ink-primary)">
                          Loan {formatCurrency(loan.totalLoan)} ({formatIsoShort(loan.loanDate)})
                        </Text>
                        <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-300 tabular-nums">
                          {formatCurrency(loan.remainingBalance)} remaining
                        </span>
                      </Group>
                      <Progress value={Math.min(100, loan.repaymentPct)} color="ayoahGold" size="xs" radius="sm" />
                      <Group justify="space-between" fz={11} c="dimmed">
                        <span>Paid: {formatCurrency(loan.paidSoFar)} ({loan.repaymentPct.toFixed(0)}%)</span>
                        <span>Weekly Installment: {formatCurrency(loan.weeklyInstallment)}</span>
                      </Group>
                    </Stack>
                  </Paper>
                ))}
              </Stack>
            )}
          </Stack>
        </Paper>

        <Paper
          withBorder
          radius="md"
          p="md"
          style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
        >
          <Stack gap="sm">
            <Group justify="space-between" gap="xs">
              <Group gap={6}>
                <Award className="h-4 w-4 text-[#D4AF37]" />
                <Text size="xs" fw={600} tt="uppercase" c="dimmed">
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
              <Paper
                withBorder
                radius="sm"
                p="xs"
                style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}
              >
                <Stack gap="xs">
                  <Group justify="space-between" gap="xs">
                    <Text size="xs" c="dimmed">Start Date</Text>
                    <Text size="xs" fw={600} c="var(--ink-primary)">
                      {promo.startDate ? formatIsoShort(promo.startDate) : "Pending"}
                    </Text>
                  </Group>
                  <Group justify="space-between" gap="xs">
                    <Text size="xs" c="dimmed">4-Week 95% Promo Slots</Text>
                    <Group gap={6}>
                      {promo.payments.map((dt, idx) => (
                        <span
                          key={idx}
                          title={dt ? `Week ${idx + 1}: ${dt}` : `Week ${idx + 1}: Available`}
                          className={`inline-flex h-6 px-2 items-center justify-center rounded-sm text-[11px] font-mono font-semibold border ${
                            dt
                              ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                              : "bg-[var(--surface-card)] border-[var(--border-subtle)] text-[var(--ink-muted)]"
                          }`}
                        >
                          P{idx + 1}
                        </span>
                      ))}
                    </Group>
                  </Group>
                </Stack>
              </Paper>
            ) : (
              <Text size="xs" c="dimmed">
                Current payout rate:{" "}
                <strong className="text-[var(--ink-primary)]">
                  {data?.selectedPayslip ? formatPercent(data.selectedPayslip.activeRate, 1) : "Standard"}
                </strong>
              </Text>
            )}
          </Stack>
        </Paper>
      </SimpleGrid>

      <Paper
        withBorder
        radius="md"
        style={{
          backgroundColor: "var(--surface-card)",
          borderColor: "var(--border-subtle)",
          overflow: "hidden"
        }}
      >
        {data?.selectedPayslip ? (
          <DriverPayslipBody payslip={data.selectedPayslip} />
        ) : (
          <Text size="sm" c="dimmed" ta="center" p="xl">
            No synced weekly statements found yet for your driver profile.
          </Text>
        )}
      </Paper>
    </Stack>
  );
}
