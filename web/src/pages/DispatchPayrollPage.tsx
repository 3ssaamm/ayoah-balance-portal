import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Checkbox, Group, Select, SimpleGrid, Table, Text, TextInput } from "@mantine/core";
import { RefreshCw } from "lucide-react";
import type { DispatchEmployeeRow, DispatchPayrollPeriod, DispatchPayrollResponse } from "@shared/types/api";
import { callPortalApi } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { PageHeader } from "../components/layout/PageHeader";
import { MetricStrip } from "../components/ui/MetricStrip";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { StatusBadge } from "../components/ui/StatusBadge";
import { EmptyState } from "../components/ui/EmptyState";
import { toUserFriendlyError } from "../utils/errorMessages";
import { dedupeSelectOptions } from "../utils/selectOptions";

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const formatEgp = (n: number) =>
  `E£${(Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function DispatchPayrollPage({ refreshKey }: { refreshKey: number }) {
  const { token } = useAuth();
  const [data, setData] = useState<DispatchPayrollResponse | null>(null);
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [bonusUsd, setBonusUsd] = useState<number>(0);
  const [usdToEgp, setUsdToEgp] = useState<number>(0);
  const [liveFxRate, setLiveFxRate] = useState<number | null>(null);
  const [fxSource, setFxSource] = useState<string>("");
  const [leadersSet, setLeadersSet] = useState<Set<string>>(() => new Set(["nour", "muhammad"]));
  const [excludedSet, setExcludedSet] = useState<Set<string>>(() => new Set(["mohanad"]));
  const [fetchingFx, setFetchingFx] = useState(false);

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
      setError(toUserFriendlyError(err, "load"));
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
      setError(toUserFriendlyError(err, "load"));
    } finally {
      setFetchingFx(false);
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
    <div className="flex flex-col">
      <PageHeader
        title="Dispatcher Payroll & EGP Bonus Calculator"
        subtitle="Read-only timesheet hours & live USD → EGP bonus pool calculator"
        actions={
          (data?.periods?.length || 0) > 0 ? (
            <Select
              aria-label="Select payroll month"
              size="xs"
              searchable
              allowDeselect={false}
              w={180}
              value={activePeriod?.periodKey || ""}
              onChange={(val) => {
                if (val) setSelectedKey(val);
              }}
              data={dedupeSelectOptions(
                (data?.periods || []).map((p) => ({ value: p.periodKey, label: p.label }))
              )}
            />
          ) : undefined
        }
      />

      {error && (
        <div className="px-6 py-3 border-b border-[var(--border-subtle)]">
          <ErrorBanner message={error} onRetry={load} onDismiss={() => setError(null)} />
        </div>
      )}

      {activePeriod && preview ? (
        <>
          <MetricStrip
            columns={4}
            items={[
              {
                label: "Base Compensation",
                value: formatEgp(preview.totals.baseComp),
                sublabel: "Sum of WT/DR payroll"
              },
              {
                label: "Bonus Pool (EGP)",
                value: formatEgp(preview.totals.bonus),
                sublabel: preview.totalShares > 0 ? `${preview.totalShares} shares · ${formatEgp(preview.perShare)}/share` : "No bonus pool applied",
                accent: true
              },
              {
                label: "Total Payroll Payout",
                value: formatEgp(preview.totals.totalComp),
                sublabel: `${preview.rows.length} staff rows`
              },
              {
                label: "Exchange Rate",
                value: usdToEgp > 0 ? `E£${usdToEgp.toFixed(2)}` : "Loading...",
                sublabel: activePeriod.committedAt
                  ? `Committed ${activePeriod.committedAt.slice(0, 10)}`
                  : liveFxRate
                  ? `Live FX (${fxSource || "USD/EGP"})`
                  : "Fetching live USD/EGP"
              }
            ]}
          />

          <div className="px-5 sm:px-6 py-4 border-b border-[var(--border-subtle)] space-y-3 bg-[var(--surface-card)]/30">
            <div>
              <Text size="13px" fw={600} c="var(--ink-primary)">
                USD → EGP Bonus Distribution Controls
              </Text>
              <Text size="11px" c="dimmed">
                Leaders receive 2× shares, eligible regular dispatchers receive 1× share, DR &amp; excluded staff receive 0.
              </Text>
            </div>

            <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
              <div>
                <Group justify="space-between" mb={4}>
                  <label htmlFor="dp-bonus-usd" className="text-xs font-medium text-[var(--ink-muted)]">
                    Bonus Pool (USD)
                  </label>
                  {activePeriod.bonusSource === "daily_balance_bonus_sheet" && (
                    <StatusBadge tone="emerald">From Bonus Sheet</StatusBadge>
                  )}
                </Group>
                <TextInput
                  id="dp-bonus-usd"
                  type="number"
                  size="xs"
                  min={0}
                  step={10}
                  value={String(bonusUsd)}
                  onChange={(e) => setBonusUsd(Number(e.currentTarget.value || 0))}
                  classNames={{ input: "num" }}
                  styles={{ input: { backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" } }}
                />
              </div>

              <div>
                <label htmlFor="dp-fx-rate" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                  USD → EGP Exchange Rate
                </label>
                <Group gap="xs" wrap="nowrap">
                  <TextInput
                    id="dp-fx-rate"
                    type="number"
                    size="xs"
                    min={1}
                    step={0.05}
                    value={String(usdToEgp)}
                    onChange={(e) => setUsdToEgp(Number(e.currentTarget.value || 0))}
                    className="flex-1"
                    classNames={{ input: "num" }}
                    styles={{ input: { backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" } }}
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    onClick={handleFetchFx}
                    loading={fetchingFx}
                    leftSection={<RefreshCw className="h-3.5 w-3.5" />}
                  >
                    Live
                  </Button>
                </Group>
              </div>

              <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3.5 py-2 flex flex-col justify-center">
                <span className="text-[11px] text-[var(--ink-muted)] font-medium">
                  Converted EGP Bonus Pool
                </span>
                <span className="num text-lg font-semibold text-[#856814] dark:text-[#E5C558]">
                  {formatEgp(preview.totalEgpPool)}
                </span>
              </div>
            </SimpleGrid>
          </div>

          <div className="mx-4 sm:mx-6 my-4 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] overflow-hidden">
            <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <Text size="13px" fw={600} c="var(--ink-primary)">
                Management Summary — {activePeriod.label}
              </Text>
              <span className="text-[11px] text-[var(--ink-muted)] num">{preview.rows.length} staff</span>
            </div>
            <div className="overflow-x-auto">
              <Table
                highlightOnHover
                horizontalSpacing="sm"
                verticalSpacing={8}
                styles={{
                  table: { fontSize: "0.8125rem" },
                  th: {
                    fontSize: "0.7rem",
                    fontWeight: 600,
                    color: "var(--ink-secondary)",
                    backgroundColor: "var(--surface-table-head)",
                    borderBottom: "1px solid var(--border-strong)",
                    paddingTop: 9,
                    paddingBottom: 9
                  },
                  td: { borderColor: "var(--border-subtle)", fontVariantNumeric: "tabular-nums" }
                }}
              >
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th className="pl-4 sm:pl-5">Employee</Table.Th>
                    <Table.Th ta="center">Leader (2×)</Table.Th>
                    <Table.Th ta="center">Exclude</Table.Th>
                    <Table.Th ta="right">WT</Table.Th>
                    <Table.Th ta="right">OT</Table.Th>
                    <Table.Th ta="right">Rate (E£)</Table.Th>
                    <Table.Th ta="right">Base Comp</Table.Th>
                    <Table.Th ta="right">Bonus</Table.Th>
                    <Table.Th ta="right" className="pr-4 sm:pr-5">Total Comp</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody className="num">
                  {preview.rows.map((emp, idx) => (
                    <Table.Tr key={emp.name} className={idx % 2 === 1 ? "bg-[var(--surface-stripe)]" : ""}>
                      <Table.Td className="font-medium text-[var(--ink-primary)] pl-4 sm:pl-5">
                        <div className="inline-flex flex-wrap items-center gap-1.5">
                          <span>{emp.name}</span>
                          {emp.isDR && <StatusBadge tone="blue">DR</StatusBadge>}
                          {emp.isSelfCalculated && <StatusBadge tone="gold">Self-Calc · 6h/d</StatusBadge>}
                        </div>
                      </Table.Td>
                      <Table.Td ta="center">
                        <div className="inline-flex justify-center">
                          <Checkbox
                            size="xs"
                            color="ayoahGold"
                            aria-label={`Leader share for ${emp.name}`}
                            checked={emp.isLeader}
                            disabled={emp.isDR}
                            onChange={() => toggleSet(setLeadersSet, emp.name)}
                          />
                        </div>
                      </Table.Td>
                      <Table.Td ta="center">
                        <div className="inline-flex justify-center">
                          <Checkbox
                            size="xs"
                            color="red"
                            aria-label={`Exclude ${emp.name} from bonus`}
                            checked={emp.isExcludedFromBonus}
                            disabled={emp.isDR || emp.isLeader}
                            onChange={() => toggleSet(setExcludedSet, emp.name)}
                          />
                        </div>
                      </Table.Td>
                      <Table.Td ta="right" className="text-[var(--ink-secondary)]">
                        {emp.isSelfCalculated ? (
                          <span className="text-[11px] text-[var(--ink-muted)]">~6h/d (5d/wk)</span>
                        ) : (
                          emp.displayWT.toFixed(1)
                        )}
                      </Table.Td>
                      <Table.Td ta="right" className="text-[var(--ink-muted)]">
                        {emp.isSelfCalculated ? "—" : emp.totalOT.toFixed(1)}
                      </Table.Td>
                      <Table.Td ta="right" className="text-[var(--ink-muted)]">
                        {emp.isSelfCalculated ? "—" : formatEgp(emp.rate)}
                      </Table.Td>
                      <Table.Td ta="right">
                        {emp.isSelfCalculated ? "—" : formatEgp(emp.baseComp)}
                      </Table.Td>
                      <Table.Td ta="right" className="text-emerald-600 dark:text-emerald-400">
                        {formatEgp(emp.bonus)}
                      </Table.Td>
                      <Table.Td ta="right" className="font-semibold text-[#856814] dark:text-[#E5C558] pr-4 sm:pr-5">
                        {formatEgp(emp.totalComp)}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
                <Table.Tfoot>
                  <Table.Tr className="border-t border-[var(--border-strong)] bg-[var(--surface-table-head)] num text-xs font-semibold">
                    <Table.Td className="text-[var(--ink-primary)] pl-4 sm:pl-5" colSpan={3}>
                      Grand Total
                    </Table.Td>
                    <Table.Td ta="right">{preview.totals.totalWT.toFixed(1)}</Table.Td>
                    <Table.Td ta="right">{preview.totals.totalOT.toFixed(1)}</Table.Td>
                    <Table.Td ta="right">—</Table.Td>
                    <Table.Td ta="right">{formatEgp(preview.totals.baseComp)}</Table.Td>
                    <Table.Td ta="right" className="text-emerald-600 dark:text-emerald-400">
                      {formatEgp(preview.totals.bonus)}
                    </Table.Td>
                    <Table.Td ta="right" className="text-[#856814] dark:text-[#E5C558] pr-4 sm:pr-5">
                      {formatEgp(preview.totals.totalComp)}
                    </Table.Td>
                  </Table.Tr>
                </Table.Tfoot>
              </Table>
            </div>
          </div>
        </>
      ) : (
        <div className="p-6">
          <EmptyState
            title="No Working Time tabs synced"
            description="No Working Time dispatcher payroll tabs found yet. Share your Working Time sheet with Owner email and run Refresh."
          />
        </div>
      )}
    </div>
  );
}
