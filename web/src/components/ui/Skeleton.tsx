import { Paper, SimpleGrid, Skeleton, Stack } from "@mantine/core";

export function PageSkeleton() {
  return (
    <Stack gap="lg">
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
        {Array.from({ length: 6 }).map((_, idx) => (
          <Paper
            key={idx}
            withBorder
            radius="md"
            p="md"
            style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
          >
            <Stack gap="xs">
              <Skeleton height={10} width="42%" radius="sm" />
              <Skeleton height={24} width="65%" radius="sm" />
              <Skeleton height={10} width="52%" radius="sm" />
            </Stack>
          </Paper>
        ))}
      </SimpleGrid>
      <Paper
        withBorder
        radius="md"
        p="md"
        style={{ backgroundColor: "var(--surface-card)", borderColor: "var(--border-subtle)" }}
      >
        <Skeleton height={260} radius="sm" />
      </Paper>
    </Stack>
  );
}
