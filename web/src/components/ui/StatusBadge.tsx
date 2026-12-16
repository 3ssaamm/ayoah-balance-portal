import React from "react";

type BadgeTone = "gold" | "emerald" | "amber" | "rose" | "slate" | "blue";

const DOT_COLOR: Record<BadgeTone, string> = {
  gold: "bg-[#D4AF37]",
  emerald: "bg-emerald-500",
  amber: "bg-amber-400",
  rose: "bg-rose-500",
  slate: "bg-zinc-400",
  blue: "bg-sky-400"
};

const TEXT_COLOR: Record<BadgeTone, string> = {
  gold: "text-[#856814] dark:text-[#E5C558]",
  emerald: "text-emerald-700 dark:text-emerald-300",
  amber: "text-amber-700 dark:text-amber-300",
  rose: "text-rose-700 dark:text-rose-300",
  slate: "text-[var(--ink-secondary)]",
  blue: "text-sky-700 dark:text-sky-300"
};

export function StatusBadge({
  tone = "slate",
  children,
  className = ""
}: {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap border border-[var(--border-subtle)] bg-[var(--surface-card)] ${TEXT_COLOR[tone]} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${DOT_COLOR[tone]}`} />
      <span>{children}</span>
    </span>
  );
}
