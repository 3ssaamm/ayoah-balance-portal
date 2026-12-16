import React from "react";
import { Badge } from "@mantine/core";

type BadgeTone = "gold" | "emerald" | "amber" | "rose" | "slate" | "blue";

const TONE_COLOR: Record<BadgeTone, string> = {
  gold: "ayoahGold",
  emerald: "teal",
  amber: "yellow",
  rose: "red",
  slate: "gray",
  blue: "blue"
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
    <Badge
      color={TONE_COLOR[tone]}
      variant="light"
      radius="sm"
      size="sm"
      className={className}
      styles={{ root: { textTransform: "none", fontWeight: 500, letterSpacing: "0.01em" } }}
    >
      {children}
    </Badge>
  );
}
