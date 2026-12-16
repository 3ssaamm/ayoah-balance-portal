import { useState } from "react";
import { ActionIcon, Group, Popover, Text } from "@mantine/core";
import { ArrowDownRight, ArrowUpRight, Info } from "lucide-react";

export interface MetricStripItem {
  label: string;
  value: string;
  sublabel?: string;
  deltaPct?: number | null;
  accent?: boolean;
  info?: string;
}

const GRID_COLS_CLASS: Record<2 | 3 | 4 | 6, string> = {
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
  6: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-6"
};

function MetricCell({ item }: { item: MetricStripItem }) {
  const [infoOpen, setInfoOpen] = useState(false);
  const hasDelta = item.deltaPct !== null && item.deltaPct !== undefined && !isNaN(item.deltaPct);
  const isPositive = hasDelta && item.deltaPct! >= 0;

  return (
    <div
      className="px-5 sm:px-6 py-3.5 flex flex-col justify-start gap-1"
      style={{ backgroundColor: "var(--bg-canvas)" }}
    >
      <Group justify="space-between" align="center" gap={6} wrap="nowrap">
        <span className="text-[11px] font-medium text-[var(--ink-muted)] truncate">
          {item.label}
        </span>
        {item.info && (
          <Popover
            opened={infoOpen}
            onChange={setInfoOpen}
            width={260}
            position="bottom-end"
            withArrow
            shadow="md"
            withinPortal={false}
            transitionProps={{ duration: 0 }}
          >
            <Popover.Target>
              <ActionIcon
                type="button"
                size="xs"
                variant="subtle"
                color="gray"
                aria-label={`Explain ${item.label}`}
                aria-expanded={infoOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setInfoOpen((v) => !v);
                }}
              >
                <Info className="h-3 w-3" />
              </ActionIcon>
            </Popover.Target>
            <Popover.Dropdown
              style={{
                backgroundColor: "var(--surface-card)",
                borderColor: "var(--border-subtle)"
              }}
            >
              <Text size="xs" lh={1.5} c="var(--ink-primary)">
                {item.info}
              </Text>
            </Popover.Dropdown>
          </Popover>
        )}
      </Group>

      <div className="flex items-baseline gap-2 flex-wrap">
        <span
          className={`num text-[21px] font-medium tracking-tight leading-snug ${
            item.accent ? "text-[#856814] dark:text-[#E5C558]" : "text-[var(--ink-primary)]"
          }`}
        >
          {item.value}
        </span>
        {hasDelta && (
          <span
            className={`num inline-flex items-center gap-0.5 text-[11px] font-medium ${
              isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {isPositive ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {Math.abs(item.deltaPct!).toFixed(1)}%
          </span>
        )}
      </div>

      {item.sublabel && (
        <span className="text-[11px] text-[var(--ink-muted)] leading-tight truncate">
          {item.sublabel}
        </span>
      )}
    </div>
  );
}

export function MetricStrip({
  items,
  columns = 4
}: {
  items: MetricStripItem[];
  columns?: 2 | 3 | 4 | 6;
}) {
  return (
    <div
      className="border-b border-[var(--border-subtle)]"
      style={{ backgroundColor: "var(--border-subtle)" }}
    >
      <div className={`grid ${GRID_COLS_CLASS[columns]} gap-[1px]`}>
        {items.map((item) => (
          <MetricCell key={item.label} item={item} />
        ))}
      </div>
    </div>
  );
}
