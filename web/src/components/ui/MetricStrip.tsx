import { useState } from "react";
import { ActionIcon, Group, Paper, Popover, Text } from "@mantine/core";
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
      className="px-4 py-3.5 flex flex-col justify-between gap-1.5"
      style={{ backgroundColor: "var(--surface-card)" }}
    >
      <Group justify="space-between" align="center" gap={6} wrap="nowrap">
        <Text size="11px" fw={500} c="dimmed" truncate>
          {item.label}
        </Text>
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
                <Info className="h-3.5 w-3.5" />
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

      <Group justify="space-between" align="baseline" gap="xs" wrap="wrap">
        <span
          className={`font-mono text-lg sm:text-xl font-semibold tracking-tight tabular-nums ${
            item.accent ? "text-[#856814] dark:text-[#F0DC82]" : "text-[var(--ink-primary)]"
          }`}
        >
          {item.value}
        </span>
        {hasDelta && (
          <span
            className={`inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums ${
              isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {isPositive ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {Math.abs(item.deltaPct!).toFixed(1)}%
          </span>
        )}
      </Group>

      {item.sublabel && (
        <Text size="11px" c="dimmed" lh={1.3} truncate>
          {item.sublabel}
        </Text>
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
    <Paper
      withBorder
      radius="md"
      p={0}
      style={{
        backgroundColor: "var(--border-subtle)",
        borderColor: "var(--border-subtle)",
        overflow: "hidden"
      }}
    >
      <div className={`grid ${GRID_COLS_CLASS[columns]} gap-[1px]`}>
        {items.map((item) => (
          <MetricCell key={item.label} item={item} />
        ))}
      </div>
    </Paper>
  );
}
