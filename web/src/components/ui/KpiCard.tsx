import React, { useState } from "react";
import { ActionIcon, Group, Paper, Popover, Stack, Text } from "@mantine/core";
import { ArrowDownRight, ArrowUpRight, Info } from "lucide-react";

interface KpiCardProps {
  label: string;
  value: string;
  sublabel?: string;
  deltaPct?: number | null;
  icon?: React.ReactNode;
  accent?: boolean;
  info?: string;
}

export function KpiCard({ label, value, sublabel, deltaPct, icon, accent = false, info }: KpiCardProps) {
  const hasDelta = deltaPct !== null && deltaPct !== undefined && !isNaN(deltaPct);
  const isPositive = hasDelta && deltaPct >= 0;
  const [infoOpen, setInfoOpen] = useState(false);

  return (
    <Paper
      withBorder
      radius="md"
      p="md"
      className="portal-card portal-card-interactive flex flex-col justify-between gap-2.5"
      style={{
        backgroundColor: "var(--surface-card)",
        borderColor: accent ? "var(--border-accent)" : "var(--border-subtle)"
      }}
    >
      <Group justify="space-between" align="center" gap="xs" wrap="nowrap">
        <Group gap={6} align="center" wrap="nowrap" style={{ minWidth: 0 }}>
          <Text
            size="11px"
            fw={600}
            tt="uppercase"
            c="dimmed"
            style={{ letterSpacing: "0.06em" }}
            truncate
          >
            {label}
          </Text>
          {info && (
            <Popover
              opened={infoOpen}
              onChange={setInfoOpen}
              width={260}
              position="bottom-start"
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
                  aria-label={`Explain ${label}`}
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
                  {info}
                </Text>
              </Popover.Dropdown>
            </Popover>
          )}
        </Group>
        {icon && (
          <span className="text-[var(--ink-muted)] opacity-70 shrink-0" aria-hidden="true">
            {icon}
          </span>
        )}
      </Group>

      <Group justify="space-between" align="baseline" gap="xs" wrap="wrap">
        <span
          className={`font-mono text-xl sm:text-2xl font-semibold tracking-tight tabular-nums ${
            accent ? "text-[#856814] dark:text-[#F0DC82]" : "text-[var(--ink-primary)]"
          }`}
        >
          {value}
        </span>
        {hasDelta && (
          <span
            className={`inline-flex items-center gap-0.5 text-xs font-medium tabular-nums ${
              isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {isPositive ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
            {Math.abs(deltaPct).toFixed(1)}%
          </span>
        )}
      </Group>

      {sublabel && (
        <Stack gap={0}>
          <Text size="xs" c="dimmed" lh={1.35}>
            {sublabel}
          </Text>
        </Stack>
      )}
    </Paper>
  );
}
