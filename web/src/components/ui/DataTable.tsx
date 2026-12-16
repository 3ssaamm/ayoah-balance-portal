import React, { useMemo, useState } from "react";
import { Button, Group, Paper, Stack, Table, Text, TextInput } from "@mantine/core";
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Search } from "lucide-react";
import { downloadCsv } from "../../utils/format";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: "left" | "right" | "center";
  sortValue?: (row: T) => string | number;
  csvValue?: (row: T) => string | number | null | undefined;
  render: (row: T) => React.ReactNode;
  className?: string;
  sticky?: "left" | "right";
  stickyOffsetClass?: string;
}

function stickyClasses(col: DataTableColumn<never>, isHeader = false): string {
  if (!col.sticky) return "";
  const bg = isHeader ? "bg-[var(--surface-inset)]" : "bg-[var(--surface-card)]";
  if (col.sticky === "left") {
    return `sticky left-0 z-10 ${bg} border-r border-[var(--border-subtle)]`;
  }
  const offset = col.stickyOffsetClass || "right-0";
  return `sticky ${offset} z-10 ${bg} border-l border-[var(--border-subtle)]`;
}

interface DataTableProps<T> {
  title?: string;
  subtitle?: string;
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T, index: number) => string;
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  csvFilename?: string;
  onRowClick?: (row: T) => void;
  footerRow?: React.ReactNode;
  headerActions?: React.ReactNode;
}

export function DataTable<T>({
  title,
  subtitle,
  rows,
  columns,
  rowKey,
  searchPlaceholder = "Search...",
  searchFilter,
  csvFilename,
  onRowClick,
  footerRow,
  headerActions
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !searchFilter) return rows;
    return rows.filter((r) => searchFilter(r, q));
  }, [rows, query, searchFilter]);

  const sorted = useMemo(() => {
    if (!sortCol) return filtered;
    const col = columns.find((c) => c.key === sortCol);
    if (!col?.sortValue) return filtered;
    const getter = col.sortValue;
    return [...filtered].sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      let cmp = 0;
      if (typeof va === "number" && typeof vb === "number") cmp = va - vb;
      else cmp = String(va).localeCompare(String(vb));
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [filtered, sortCol, sortDir, columns]);

  const toggleSort = (col: DataTableColumn<T>) => {
    if (!col.sortValue) return;
    if (sortCol !== col.key) {
      setSortCol(col.key);
      setSortDir("asc");
    } else if (sortDir === "asc") {
      setSortDir("desc");
    } else {
      setSortCol(null);
    }
  };

  const handleExportCsv = () => {
    if (!csvFilename) return;
    const headers = columns.map((c) => c.header);
    const dataRows = sorted.map((r) =>
      columns.map((c) => (c.csvValue ? c.csvValue(r) : c.sortValue ? c.sortValue(r) : ""))
    );
    downloadCsv(csvFilename, headers, dataRows);
  };

  return (
    <Paper
      withBorder
      radius="md"
      style={{
        backgroundColor: "var(--surface-card)",
        borderColor: "var(--border-subtle)",
        overflow: "hidden"
      }}
    >
      {(title || searchFilter || csvFilename || headerActions) && (
        <div className="px-4 py-3 sm:px-5 border-b border-[var(--border-subtle)] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <Stack gap={2}>
            {title && (
              <Text size="sm" fw={600} c="var(--ink-primary)">
                {title}
              </Text>
            )}
            {subtitle && (
              <Text size="xs" c="dimmed">
                {subtitle}
              </Text>
            )}
          </Stack>
          <Group gap="xs" wrap="wrap">
            {searchFilter && (
              <TextInput
                size="xs"
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
                placeholder={searchPlaceholder}
                leftSection={<Search className="h-3.5 w-3.5" />}
                styles={{
                  input: {
                    minWidth: 180,
                    backgroundColor: "var(--surface-inset)",
                    borderColor: "var(--border-subtle)"
                  }
                }}
              />
            )}
            {headerActions}
            {csvFilename && (
              <Button
                type="button"
                size="xs"
                variant="default"
                onClick={handleExportCsv}
                leftSection={<Download className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />}
              >
                Export CSV
              </Button>
            )}
          </Group>
        </div>
      )}

      <div className="w-full overflow-x-auto">
        <Table
          highlightOnHover
          horizontalSpacing="sm"
          verticalSpacing="xs"
          styles={{
            table: { fontSize: "0.8125rem" },
            th: {
              fontSize: "0.6875rem",
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              color: "var(--ink-muted)",
              backgroundColor: "var(--surface-inset)",
              borderBottom: "1px solid var(--border-subtle)",
              whiteSpace: "nowrap"
            },
            td: {
              borderColor: "var(--border-subtle)",
              whiteSpace: "nowrap"
            }
          }}
        >
          <Table.Thead>
            <Table.Tr>
              {columns.map((col) => {
                const alignCls =
                  col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left";
                const sortable = Boolean(col.sortValue);
                const stickyCls = stickyClasses(col as DataTableColumn<never>, true);
                return (
                  <Table.Th key={col.key} className={`${alignCls} ${stickyCls} ${col.className || ""}`}>
                    {sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        className="inline-flex items-center gap-1 hover:text-[var(--ink-primary)] transition-colors"
                      >
                        <span>{col.header}</span>
                        {sortCol === col.key ? (
                          sortDir === "asc" ? (
                            <ArrowUp className="h-3.5 w-3.5 text-[#D4AF37]" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-[#D4AF37]" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-45" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </Table.Th>
                );
              })}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {sorted.length === 0 ? (
              <Table.Tr>
                <Table.Td colSpan={columns.length} className="py-8 text-center text-sm text-[var(--ink-muted)]">
                  No matching records found.
                </Table.Td>
              </Table.Tr>
            ) : (
              sorted.map((row, idx) => (
                <Table.Tr
                  key={rowKey(row, idx)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={onRowClick ? "cursor-pointer" : undefined}
                >
                  {columns.map((col) => {
                    const alignCls =
                      col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left";
                    const stickyCls = stickyClasses(col as DataTableColumn<never>, false);
                    return (
                      <Table.Td key={col.key} className={`${alignCls} ${stickyCls} ${col.className || ""}`}>
                        {col.render(row)}
                      </Table.Td>
                    );
                  })}
                </Table.Tr>
              ))
            )}
          </Table.Tbody>
          {footerRow && (
            <Table.Tfoot className="border-t-2 border-[#D4AF37]/40 bg-[var(--surface-inset)] font-semibold">
              {footerRow}
            </Table.Tfoot>
          )}
        </Table>
      </div>
    </Paper>
  );
}
