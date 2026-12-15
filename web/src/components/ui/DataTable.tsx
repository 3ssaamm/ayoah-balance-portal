import React, { useMemo, useState } from "react";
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
    <div className="portal-card overflow-hidden">
      {(title || searchFilter || csvFilename || headerActions) && (
        <div className="p-4 sm:p-5 border-b border-[var(--border-subtle)] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            {title && <h3 className="text-base font-semibold text-[var(--ink-primary)]">{title}</h3>}
            {subtitle && <p className="text-xs text-[var(--ink-muted)] mt-0.5">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {searchFilter && (
              <div className="relative flex-1 sm:flex-initial min-w-[165px]">
                <Search className="h-4 w-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] pl-9 pr-3 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[#D4AF37] min-h-[40px]"
                />
              </div>
            )}
            {headerActions}
            {csvFilename && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs font-semibold text-[var(--ink-primary)] hover:border-[#D4AF37]/60 min-h-[40px]"
              >
                <Download className="h-3.5 w-3.5 text-[#9A7B1C] dark:text-[#D4AF37]" />
                Export CSV
              </button>
            )}
          </div>
        </div>
      )}

      <div className="w-full overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-inset)] text-xs uppercase tracking-wider text-[var(--ink-muted)]">
              {columns.map((col) => {
                const alignCls =
                  col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left";
                const sortable = Boolean(col.sortValue);
                const stickyCls = stickyClasses(col as DataTableColumn<never>, true);
                return (
                  <th key={col.key} className={`px-3.5 py-3 font-semibold whitespace-nowrap ${alignCls} ${stickyCls} ${col.className || ""}`}>
                    {sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        className="inline-flex items-center gap-1 hover:text-[var(--ink-primary)] transition-colors"
                      >
                        <span>{col.header}</span>
                        {sortCol === col.key ? (
                          sortDir === "asc" ? <ArrowUp className="h-3.5 w-3.5 text-[#D4AF37]" /> : <ArrowDown className="h-3.5 w-3.5 text-[#D4AF37]" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-50" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-sm text-[var(--ink-muted)]">
                  No matching records found.
                </td>
              </tr>
            ) : (
              sorted.map((row, idx) => (
                <tr
                  key={rowKey(row, idx)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`${
                    onRowClick ? "cursor-pointer hover:bg-[#D4AF37]/[0.08]" : "hover:bg-[#D4AF37]/[0.04]"
                  } transition-colors`}
                >
                  {columns.map((col) => {
                    const alignCls =
                      col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left";
                    const stickyCls = stickyClasses(col as DataTableColumn<never>, false);
                    return (
                      <td key={col.key} className={`px-3.5 py-3 whitespace-nowrap ${alignCls} ${stickyCls} ${col.className || ""}`}>
                        {col.render(row)}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
          {footerRow && <tfoot className="border-t-2 border-[#D4AF37]/45 bg-[var(--surface-inset)] font-semibold">{footerRow}</tfoot>}
        </table>
      </div>
    </div>
  );
}
