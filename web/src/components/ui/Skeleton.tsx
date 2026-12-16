import { Skeleton } from "@mantine/core";

export function PageSkeleton() {
  return (
    <div className="flex flex-col">
      <div className="h-12 border-b border-[var(--border-subtle)] px-6 flex items-center justify-between">
        <Skeleton height={14} width={180} radius="sm" />
        <Skeleton height={24} width={220} radius="sm" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-[1px] bg-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="bg-[var(--bg-canvas)] px-6 py-4 space-y-2">
            <Skeleton height={10} width="45%" radius="sm" />
            <Skeleton height={22} width="65%" radius="sm" />
            <Skeleton height={10} width="55%" radius="sm" />
          </div>
        ))}
      </div>
      <div className="p-6 space-y-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <Skeleton key={idx} height={32} radius="sm" />
        ))}
      </div>
    </div>
  );
}
