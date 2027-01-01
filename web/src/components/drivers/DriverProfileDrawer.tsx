import { useCallback, useEffect, useState } from "react";
import { Button, Drawer, Group, Paper, Progress, SimpleGrid, Stack, Text } from "@mantine/core";
import { Award, Calendar, Car, CreditCard, FileText } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DriverPayslipDetail, DriverProfileResponse } from "@shared/types/api";
import { callPortalApi } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { useDriverDrawer } from "../../context/DriverDrawerContext";
import { useTheme } from "../../context/ThemeContext";
import { formatCurrency, formatIsoShort, formatNumber, formatPercent, formatWeekDisplayLabel } from "../../utils/format";
import { toUserFriendlyError } from "../../utils/errorMessages";
import { StatusBadge } from "../ui/StatusBadge";
import { ErrorBanner } from "../ui/ErrorBanner";
import { PrintablePayslipModal } from "../payroll/PrintablePayslipModal";

export function DriverProfileDrawer() {
  const { token, hasRole } = useAuth();
  const { activeDriverName, closeDriverProfile } = useDriverDrawer();
  const { resolved } = useTheme();
  const [data, setData] = useState<DriverProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payslip, setPayslip] = useState<DriverPayslipDetail | null>(null);
  const [payslipLoading, setPayslipLoading] = useState(false);

  const canSeeFinance = hasRole(["owner", "admin", "ops"]);
  const payslipModalOpen = Boolean(payslip || payslipLoading);

  const load = useCallback(
    async (name: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await callPortalApi<DriverProfileResponse>("driverProfile", { driverName: name }, { token });
        if (res.data) setData(res.data);
      } catch (err) {
        setError(toUserFriendlyError(err, "load"));
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    if (!activeDriverName) {
      setData(null);
      setError(null);
      return;
    }
    void load(activeDriverName);
  }, [activeDriverName, load]);

  const openSlip = async (weekKey: string) => {
    if (!activeDriverName) return;
    setPayslipLoading(true);
    setPayslip(null);
    try {
      const res = await callPortalApi<DriverPayslipDetail>(
        "driverPayslip",
        { weekKey, driverName: activeDriverName },
        { token }
      );
      if (res.data) setPayslip(res.data);
    } catch (err) {
      setError(toUserFriendlyError(err, "load"));
    } finally {
      setPayslipLoading(false);
    }
  };

  const tickColor = resolved === "dark" ? "#8B94A3" : "#5A6577";
  const tooltipBg = resolved === "dark" ? "#171C24" : "#FFFFFF";
  const activeLoans = (data?.loans || []).filter((l) => l.status === "active");

  return (
    <>
      <Drawer
        opened={Boolean(activeDriverName)}
        onClose={closeDriverProfile}
        position="right"
        size="lg"
        closeOnEscape={!payslipModalOpen}
        closeButtonProps={{ "aria-label": "Close driver profile" }}
        title={
          <div>
            <Text size="10px" fw={600} tt="uppercase" c="#D4AF37" style={{ letterSpacing: "0.08em" }}>
              Driver 360° Profile
            </Text>
            <Text size="lg" fw={700} c="var(--ink-primary)" truncate>
              {activeDriverName || ""}
            </Text>
          </div>
        }
        styles={{
          content: { backgroundColor: "var(--surface-card)" },
          header: {
            backgroundColor: "var(--surface-card)",
            borderBottom: "1px solid var(--border-subtle)"
          },
          body: { paddingTop: 16 }
        }}
      >
        <Stack gap="md">
          {error && activeDriverName && (
            <ErrorBanner
              message={error}
              onRetry={() => load(activeDriverName)}
              onDismiss={() => setError(null)}
            />
          )}

          {loading && !data ? (
            <Text size="sm" c="dimmed" ta="center" py="xl">
              Loading {activeDriverName} metrics &amp; history...
            </Text>
          ) : (
            data && (
              <>
                <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
                  <Paper withBorder radius="sm" p="sm" style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}>
                    <Text size="10px" tt="uppercase" fw={600} c="dimmed">
                      Gross Fare
                    </Text>
                    <div className="font-mono text-sm font-bold text-[#856814] dark:text-[#F0DC82] mt-0.5 tabular-nums">
                      {formatCurrency(data.totals.grossFare)}
                    </div>
                  </Paper>
                  <Paper withBorder radius="sm" p="sm" style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}>
                    <Text size="10px" tt="uppercase" fw={600} c="dimmed">
                      Net Balance
                    </Text>
                    <div className="font-mono text-sm font-bold text-[var(--ink-primary)] mt-0.5 tabular-nums">
                      {formatCurrency(data.totals.balance)}
                    </div>
                  </Paper>
                  <Paper withBorder radius="sm" p="sm" style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}>
                    <Text size="10px" tt="uppercase" fw={600} c="dimmed">
                      Avg $/Hr
                    </Text>
                    <div className="font-mono text-sm font-bold text-[var(--ink-primary)] mt-0.5 tabular-nums">
                      {formatCurrency(data.totals.avgPerHour)}/h
                    </div>
                  </Paper>
                  <Paper withBorder radius="sm" p="sm" style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}>
                    <Text size="10px" tt="uppercase" fw={600} c="dimmed">
                      Trips · Hours
                    </Text>
                    <div className="font-mono text-xs font-bold text-[var(--ink-primary)] mt-1 tabular-nums">
                      {formatNumber(data.totals.trips)} · {formatNumber(data.totals.hours, 0)}h
                    </div>
                  </Paper>
                </SimpleGrid>

                {data.promo && (
                  <Paper withBorder radius="md" p="sm" style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}>
                    <Stack gap="xs">
                      <Group justify="space-between" gap="xs">
                        <Group gap={6}>
                          <Award className="h-3.5 w-3.5 text-[#D4AF37]" />
                          <Text size="xs" fw={600} tt="uppercase" c="dimmed">
                            Payout Rate &amp; Promo Status
                          </Text>
                        </Group>
                        <StatusBadge
                          tone={
                            data.promo.promoStatus === "ACTIVE_PROMO_95"
                              ? "emerald"
                              : data.promo.promoStatus === "TIERED_80_90"
                              ? "blue"
                              : data.promo.promoStatus === "MISSING_START_DATE"
                              ? "rose"
                              : "slate"
                          }
                        >
                          {data.promo.isTiered ? "Tiered 80/90%" : `${formatPercent(data.promo.activeRate, 0)} Rate`}
                        </StatusBadge>
                      </Group>
                      <Group justify="space-between" gap="sm" wrap="wrap">
                        <Text size="xs" c="dimmed">
                          Start Date:{" "}
                          <strong className="text-[var(--ink-primary)]">
                            {data.promo.startDate ? formatIsoShort(data.promo.startDate) : "Missing"}
                          </strong>
                        </Text>
                        <Group gap={6}>
                          {data.promo.payments.map((dt, idx) => (
                            <span
                              key={idx}
                              title={dt ? `Promo Week ${idx + 1}: ${dt}` : `Promo Week ${idx + 1}: Unused`}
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
                )}

                {canSeeFinance && (
                  <Paper withBorder radius="md" p="sm" style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}>
                    <Stack gap="xs">
                      <Group justify="space-between" gap="xs">
                        <Group gap={6}>
                          <CreditCard className="h-3.5 w-3.5 text-[#D4AF37]" />
                          <Text size="xs" fw={600} tt="uppercase" c="dimmed">
                            Loan Ledger ({data.loans.length})
                          </Text>
                        </Group>
                        <StatusBadge tone={activeLoans.length > 0 ? "amber" : "emerald"}>
                          {activeLoans.length > 0 ? `${activeLoans.length} Active` : "No Active Debt"}
                        </StatusBadge>
                      </Group>
                      {data.loans.length === 0 ? (
                        <Text size="xs" c="dimmed">
                          No loans recorded in Master DB for this driver.
                        </Text>
                      ) : (
                        <Stack gap="xs">
                          {data.loans.map((loan) => (
                            <Paper
                              key={loan.loanId}
                              withBorder
                              radius="sm"
                              p="xs"
                              style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
                            >
                              <Stack gap={6}>
                                <Group justify="space-between" gap="xs">
                                  <Text size="xs" fw={600} c="var(--ink-primary)">
                                    Issued {formatIsoShort(loan.loanDate)} · {formatCurrency(loan.totalLoan)}
                                  </Text>
                                  <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-300">
                                    {formatCurrency(loan.remainingBalance)} left
                                  </span>
                                </Group>
                                <Progress
                                  value={Math.min(100, loan.repaymentPct)}
                                  color={loan.status === "paid_off" ? "teal" : "ayoahGold"}
                                  size="xs"
                                  radius="sm"
                                />
                                <Group justify="space-between" fz={11} c="dimmed">
                                  <span>Weekly inst.: {formatCurrency(loan.weeklyInstallment)}</span>
                                  <span>Last paid: {formatIsoShort(loan.lastPaymentDate)}</span>
                                </Group>
                              </Stack>
                            </Paper>
                          ))}
                        </Stack>
                      )}
                    </Stack>
                  </Paper>
                )}

                {data.monthlyHistory.length > 0 && (
                  <Paper withBorder radius="md" p="sm" style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}>
                    <Stack gap="xs">
                      <Group justify="space-between" gap="xs">
                        <Group gap={6}>
                          <Car className="h-3.5 w-3.5 text-[#D4AF37]" />
                          <Text size="xs" fw={600} tt="uppercase" c="dimmed">
                            Monthly Earnings Trend
                          </Text>
                        </Group>
                        <Group gap="xs" fz={11} c="dimmed">
                          <span className="inline-flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#D4AF37]" />
                            Gross
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Balance
                          </span>
                        </Group>
                      </Group>
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                          <BarChart data={data.monthlyHistory} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                            <XAxis dataKey="monthKey" tick={{ fill: tickColor, fontSize: 10 }} />
                            <YAxis tick={{ fill: tickColor, fontSize: 10 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: tooltipBg,
                                borderColor: "rgba(255,255,255,0.12)",
                                borderRadius: "6px",
                                fontSize: "11px"
                              }}
                              formatter={(val: number, name: string) => [formatCurrency(val), name]}
                            />
                            <Bar dataKey="grossFare" name="Gross Fare" fill="#D4AF37" radius={[3, 3, 0, 0]} />
                            <Bar dataKey="balance" name="Net Balance" fill="#10B981" radius={[3, 3, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </Stack>
                  </Paper>
                )}

                {canSeeFinance && data.recentPayslips.length > 0 && (
                  <Paper withBorder radius="md" p="sm" style={{ backgroundColor: "var(--surface-inset)", borderColor: "var(--border-subtle)" }}>
                    <Stack gap="xs">
                      <Group gap={6}>
                        <Calendar className="h-3.5 w-3.5 text-[#D4AF37]" />
                        <Text size="xs" fw={600} tt="uppercase" c="dimmed">
                          Recent Weekly Payslips
                        </Text>
                      </Group>
                      <div className="divide-y divide-[var(--border-subtle)] rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-card)]">
                        {data.recentPayslips.map((slip) => (
                          <div
                            key={slip.week.weekKey}
                            className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--ink-primary)] truncate">
                                {formatWeekDisplayLabel(slip.week)}
                              </div>
                              <div className="text-[11px] text-[var(--ink-muted)] font-mono tabular-nums">
                                Gross {formatCurrency(slip.grossFare)} · {slip.trips} trips
                              </div>
                            </div>
                            <Group gap="xs" wrap="nowrap">
                              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                {formatCurrency(slip.driverBalance)}
                              </span>
                              <Button
                                type="button"
                                size="xs"
                                variant="light"
                                color="ayoahGold"
                                onClick={() => openSlip(slip.week.weekKey)}
                                leftSection={<FileText className="h-3 w-3" />}
                              >
                                View
                              </Button>
                            </Group>
                          </div>
                        ))}
                      </div>
                    </Stack>
                  </Paper>
                )}
              </>
            )
          )}
        </Stack>
      </Drawer>

      <PrintablePayslipModal
        payslip={payslip}
        loading={payslipLoading}
        onClose={() => {
          setPayslip(null);
          setPayslipLoading(false);
        }}
      />
    </>
  );
}
