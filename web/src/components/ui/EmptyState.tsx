import React from "react";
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
    <div className="portal-card p-10 text-center flex flex-col items-center justify-center gap-3">
      <div className="h-12 w-12 rounded-xl portal-inset flex items-center justify-center text-[var(--ink-muted)]">
        <Inbox className="h-6 w-6" />
      </div>
      <h3 className="text-base font-semibold text-[var(--ink-primary)]">{title}</h3>
      <p className="text-sm text-[var(--ink-muted)] max-w-md">{description}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
