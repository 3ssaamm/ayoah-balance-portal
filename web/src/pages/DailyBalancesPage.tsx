import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, Group, Select, Table, Text, TextInput } from "@mantine/core";
import { ArrowDownUp, Calendar, Download, Search } from "lucide-react";
import type { DailyBalanceMonthResponse, DailyBalanceRow } from "@shared/types/api";
import { callPortalApi, getCachedPortalData } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useDriverDrawer } from "../context/DriverDrawerContext";
import { PageHeader } from "../components/layout/PageHeader";
import { MetricStrip } from "../components/ui/MetricStrip";
import { PageSkeleton } from "../components/ui/Skeleton";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import {
  downloadCsv,
  formatCurrency,
  formatIsoWithWeekday,
  formatNumber
} from "../utils/format";

interface DailyGroup {
  isoDate: string;
  displayDate: string;
  rows: DailyBalanceRow[];
  gross: number;
  cash: number;
  balance: number;
  trips: number;
  hours: number;
}

export function DailyBalancesPage({ refreshKey }: { refreshKey: number }) {
  const { token } = useAuth();
  const { openDriverProfile } = useDriverDrawer();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedMonth = searchParams.get("month") || "";
  const setSelectedMonth = (mk: string) => {
    setSearchParams(mk ? { month: mk } : {}, { replace: true });
  };
  const [selectedDriver, setSelectedDriver] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [data, setData] = useState<DailyBalanceMonthResponse | null>(() =>
    getCachedPortalData<DailyBalanceMonthResponse>("dailyBalance", selectedMonth ? { monthKey: selectedMonth } : {}, token)
  );
  const [loading, setLoading] = useState(() => !data);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (monthKey?: string) => {
      const payload = monthKey ? { monthKey } : {};
      const cached = getCachedPortalData<DailyBalanceMonthResponse>("dailyBalance", payload, token);
      if (cached) {
        setData(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await callPortalApi<DailyBalanceMonthResponse>("dailyBalance", payload, { token });
        if (res.data) {
          setData(res.data);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load daily balances.");
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(selectedMonth || undefined);
  }, [load, selectedMonth, refreshKey]);

  const filteredRows = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (selectedDriver !== "ALL" && r.driver !== selectedDriver) return false;
      if (q) {
        const dayDisplay = formatIsoWithWeekday(r.isoDate).toLowerCase();
        if (
          !r.driver.toLowerCase().includes(q) &&
          !r.isoDate.toLowerCase().includes(q) &&
          !dayDisplay.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [data, selectedDriver, searchQuery]);

  const filteredTotals = useMemo(() => {
    let gross = 0;
    let cash = 0;
    let bal = 0;
    let trips = 0;
    let hours = 0;
    for (const r of filteredRows) {
      gross += r.grossFare;
      cash += r.cash;
      bal += r.balance;
      trips += r.trips;
      hours += r.hours;
    }
    return { gross, cash, bal, trips, hours };
  }, [filteredRows]);

  const dayGroups: DailyGroup[] = useMemo(() => {
    const map = new Map<string, DailyGroup>();
    for (const row of filteredRows) {
      let group = map.get(row.isoDate);
      if (!group) {
        group = {
          isoDate: row.isoDate,
          displayDate: formatIsoWithWeekday(row.isoDate),
          rows: [],
          gross: 0,
          cash: 0,
          balance: 0,
          trips: 0,
          hours: 0
        };
        map.set(row.isoDate, group);
      }
      group.rows.push(row);
      group.gross += row.grossFare;
      group.cash += row.cash;
      group.balance += row.balance;
      group.trips += row.trips;
      group.hours += row.hours;
    }

    const groups = Array.from(map.values()).sort((a, b) =>
      sortOrder === "desc" ? b.isoDate.localeCompare(a.isoDate) : a.isoDate.localeCompare(b.isoDate)
    );
    for (const g of groups) {
      g.rows.sort((a, b) => a.driver.localeCompare(b.driver));
    }
    return groups;
  }, [filteredRows, sortOrder]);

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorBanner message={error} onRetry={() => load(selectedMonth || undefined)} />;
  if (!data) return null;

  const handleExportCsv = () => {
    const headers = [
      "Date",
      "Day",
      "Driver",
      "Gross Fare",
      "Hours",
      "Avg/Hr",
      "CPH",
      "Trips",
      "Cash",
      "Tolls",
      "Credit/Debit",
      "Balance"
    ];
    const csvRows = dayGroups.flatMap((g) =>
      g.rows.map((r) => [
        r.isoDate,
        g.displayDate,
        r.driver,
        r.grossFare,
        r.hours,
        r.driverAvgPerHour,
        r.cph,
        r.trips,
        r.cash,
        r.tolls,
        r.creditDebit,
        r.balance
      ])
    );
    downloadCsv(`ayoah-daily-balance-${data.month.monthKey}.csv`, headers, csvRows);
  };

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Monthly Daily Balances"
        subtitle="Daily driver earnings & trip shifts grouped by operating day"
        actions={
          <Group gap="xs" wrap="wrap">
            <Select
              aria-label="Select Month"
              size="xs"
              searchable
              allowDeselect={false}
              w={160}
              value={selectedMonth || data.month.monthKey}
              onChange={(val) => {
                if (val) setSelectedMonth(val);
              }}
              data={data.availableMonths.map((m) => ({ value: m.monthKey, label: m.label }))}
            />

            <Select
              aria-label="Filter by Driver"
              size="xs"
              searchable
              allowDeselect={false}
              w={175}
              value={selectedDriver}
              onChange={(val) => setSelectedDriver(val || "ALL")}
              data={[
                { value: "ALL", label: `All Drivers (${data.drivers.length})` },
                ...data.drivers.map((d) => ({ value: d, label: d }))
              ]}
            />
          </Group>
        }
      />

      {error && (
        <div className="px-6 py-3 border-b border-[var(--border-subtle)]">
          <ErrorBanner message={error} onRetry={() => load(selectedMonth || undefined)} />
        </div>
      )}

      <MetricStrip
        columns={4}
        items={[
          { label: "Filtered Gross Fare", value: formatCurrency(filteredTotals.gross), accent: true },
          { label: "Filtered Balances", value: formatCurrency(filteredTotals.bal) },
          { label: "Filtered Cash", value: formatCurrency(filteredTotals.cash) },
          {
            label: "Trips & Hours",
            value: formatNumber(filteredTotals.trips),
            sublabel: `${formatNumber(filteredTotals.hours, 1)} driving hours`
          }
        ]}
      />

      <div className="border-b border-[var(--border-subtle)]">
        <div className="px-5 sm:px-6 py-2.5 border-b border-[var(--border-subtle)] flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div>
            <Text size="13px" fw={600} c="var(--ink-primary)">
              {data.month.label} — Daily Ledger
            </Text>
            <Text size="11px" c="dimmed">
              {dayGroups.length} operating {dayGroups.length === 1 ? "day" : "days"} · {filteredRows.length} driver shifts
            </Text>
          </div>

          <Group gap="xs" wrap="wrap">
            <TextInput
              size="xs"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.currentTarget.value)}
              placeholder="Search driver or day..."
              leftSection={<Search className="h-3.5 w-3.5" />}
              styles={{
                input: {
                  minWidth: 185,
                  height: 28,
                  minHeight: 28,
                  backgroundColor: "var(--surface-card)",
                  borderColor: "var(--border-subtle)"
                }
              }}
            />

            <Button
              type="button"
              size="xs"
              variant="subtle"
              color="gray"
              onClick={() => setSortOrder((o) => (o === "desc" ? "asc" : "desc"))}
              leftSection={<ArrowDownUp className="h-3.5 w-3.5" />}
            >
              {sortOrder === "desc" ? "Newest First" : "Oldest First"}
            </Button>

            <Button
              type="button"
              size="xs"
              variant="subtle"
              color="gray"
              onClick={handleExportCsv}
              leftSection={<Download className="h-3.5 w-3.5" />}
            >
              Export CSV
            </Button>
          </Group>
        </div>

        <div className="w-full overflow-x-auto">
          <Table
            horizontalSpacing="md"
            verticalSpacing={6}
            styles={{
              table: { fontSize: "0.8125rem" },
              th: {
                fontSize: "0.6875rem",
                fontWeight: 500,
                color: "var(--ink-muted)",
                backgroundColor: "var(--surface-card)",
                borderBottom: "1px solid var(--border-subtle)",
                whiteSpace: "nowrap",
                paddingTop: 7,
                paddingBottom: 7
              },
              td: {
                borderColor: "var(--border-subtle)",
                whiteSpace: "nowrap",
                fontVariantNumeric: "tabular-nums"
              }
            }}
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th className="pl-5 sm:pl-6">Driver</Table.Th>
                <Table.Th ta="right">Gross Fare</Table.Th>
                <Table.Th ta="right">Hours</Table.Th>
                <Table.Th ta="right">Avg/Hr</Table.Th>
                <Table.Th ta="right">CPH</Table.Th>
                <Table.Th ta="right">Trips</Table.Th>
                <Table.Th ta="right">Cash</Table.Th>
                <Table.Th ta="right">Tolls</Table.Th>
                <Table.Th ta="right">Credit/Debit</Table.Th>
                <Table.Th ta="right" className="pr-5 sm:pr-6">Balance</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {dayGroups.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={10} className="py-8 text-center text-xs text-[var(--ink-muted)]">
                    No matching records found.
                  </Table.Td>
                </Table.Tr>
              ) : (
                dayGroups.map((group) => (
                  <Fragment key={group.isoDate}>
                    <Table.Tr style={{ backgroundColor: "var(--surface-card)" }}>
                      <Table.Td colSpan={10} className="px-5 sm:px-6" style={{ borderTop: "1px solid var(--border-subtle)", borderBottom: "1px solid var(--border-subtle)" }}>
                        <div className="flex flex-wrap items-center justify-between gap-2 py-0.5">
                          <Group gap={8}>
                            <Calendar className="h-3.5 w-3.5 text-[#8A8F98]" />
                            <span className="font-medium text-xs text-[var(--ink-primary)]">
                              {group.displayDate}
                            </span>
                            <span className="text-[11px] text-[var(--ink-muted)]">
                              {group.rows.length} {group.rows.length === 1 ? "driver" : "drivers"}
                            </span>
                          </Group>
                          <div className="num flex flex-wrap items-center gap-3 text-[11px] text-[var(--ink-muted)]">
                            <span>Gross <strong className="text-[var(--ink-primary)] font-medium">{formatCurrency(group.gross)}</strong></span>
                            <span>Cash <strong className="text-[var(--ink-secondary)] font-medium">{formatCurrency(group.cash)}</strong></span>
                            <span>
                              Balance{" "}
                              <strong className={`font-medium ${group.balance < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                                {formatCurrency(group.balance)}
                              </strong>
                            </span>
                            <span>{formatNumber(group.trips)} trips</span>
                          </div>
                        </div>
                      </Table.Td>
                    </Table.Tr>
                    {group.rows.map((r, idx) => (
                      <Table.Tr
                        key={`${group.isoDate}_${r.driver}_${idx}`}
                        className="hover:bg-[var(--surface-hover)]/50 transition-colors"
                      >
                        <Table.Td className="pl-7 sm:pl-8 font-medium text-[var(--ink-primary)]">
                          <button
                            type="button"
                            onClick={() => openDriverProfile(r.driver)}
                            className="hover:text-[#D4AF37] hover:underline text-left"
                          >
                            {r.driver}
                          </button>
                        </Table.Td>
                        <Table.Td ta="right" className="num">
                          {formatCurrency(r.grossFare)}
                        </Table.Td>
                        <Table.Td ta="right" className="num text-[var(--ink-secondary)]">
                          {formatNumber(r.hours, 1)}
                        </Table.Td>
                        <Table.Td ta="right" className="num text-[var(--ink-muted)]">
                          {formatCurrency(r.driverAvgPerHour)}
                        </Table.Td>
                        <Table.Td ta="right" className="num text-[var(--ink-muted)]">
                          {formatNumber(r.cph, 2)}
                        </Table.Td>
                        <Table.Td ta="right" className="num text-[var(--ink-secondary)]">
                          {r.trips}
                        </Table.Td>
                        <Table.Td ta="right" className="num">
                          {formatCurrency(r.cash)}
                        </Table.Td>
                        <Table.Td ta="right" className="num text-[var(--ink-muted)]">
                          {formatCurrency(r.tolls)}
                        </Table.Td>
                        <Table.Td ta="right" className="num text-[var(--ink-muted)]">
                          {formatCurrency(r.creditDebit)}
                        </Table.Td>
                        <Table.Td ta="right" className="num font-medium pr-5 sm:pr-6">
                          <span className={r.balance < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}>
                            {formatCurrency(r.balance)}
                          </span>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Fragment>
                ))
              )}
            </Table.Tbody>
          </Table>
        </div>
      </div>
    </div>
  );
}
