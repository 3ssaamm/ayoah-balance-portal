import React from "react";
import { Paper, Stack, Text } from "@mantine/core";
import { Inbox } from "lucide-react";

export function EmptyState({
  title,
  description,
  action
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Paper
      withBorder
      radius="md"
      p="xl"
      style={{
        backgroundColor: "var(--surface-card)",
        borderColor: "var(--border-subtle)"
      }}
    >
      <Stack align="center" justify="center" gap="xs" ta="center">
        <div className="h-10 w-10 rounded-md portal-inset flex items-center justify-center text-[var(--ink-muted)]">
          <Inbox className="h-5 w-5" />
        </div>
        <Text size="sm" fw={600} c="var(--ink-primary)">
          {title}
        </Text>
        <Text size="xs" c="dimmed" maw={420}>
          {description}
        </Text>
        {action && <div className="mt-2">{action}</div>}
      </Stack>
    </Paper>
  );
}
