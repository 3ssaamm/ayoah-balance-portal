import React from "react";

export function PageHeader({
  title,
  subtitle,
  actions,
  subBar,
  headingLevel = 1
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  subBar?: React.ReactNode;
  headingLevel?: 1 | 2;
}) {
  const HeadingTag = headingLevel === 2 ? "h2" : "h1";
  return (
    <div className="border-b border-[var(--border-subtle)]">
      <div className="min-h-[48px] px-5 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
          <HeadingTag className="text-[15px] font-semibold tracking-tight text-[var(--ink-primary)] whitespace-nowrap">
            {title}
          </HeadingTag>
          {subtitle && (
            <span className="text-xs text-[var(--ink-muted)]">
              {subtitle}
            </span>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-1.5 shrink-0">{actions}</div>}
      </div>
      {subBar && (
        <div className="border-t border-[var(--border-subtle)] px-5 sm:px-6 py-1.5 flex flex-wrap items-center gap-1 bg-[var(--surface-card)]/50">
          {subBar}
        </div>
      )}
    </div>
  );
}
