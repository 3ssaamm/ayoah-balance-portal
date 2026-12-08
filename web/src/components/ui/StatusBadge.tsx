import React from "react";

type BadgeTone = "gold" | "emerald" | "amber" | "rose" | "slate" | "blue";

const TONE_CLASSES: Record<BadgeTone, string> = {
  gold: "bg-[#D4AF37]/15 text-[#856814] dark:text-[#F0DC82] border-[#D4AF37]/40",
  emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  rose: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
  slate: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
  blue: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30"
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
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
