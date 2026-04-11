"use client";

import type { Corpus } from "@/app/providers/DocStore";

const STYLES: Record<
  Corpus,
  { label: string; classes: string; longLabel: string }
> = {
  dev: {
    label: "DEV",
    longLabel: "Developer docs",
    classes:
      "bg-indigo-100 text-indigo-700 ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-900",
  },
  support: {
    label: "SUPPORT",
    longLabel: "Support center",
    classes:
      "bg-emerald-100 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-900",
  },
};

/**
 * Compact corpus indicator. Used on tabs, citation pills, and the doc
 * header to make the source (dev vs support) instantly legible — a key
 * affordance for a research tool that spans two knowledge bases.
 */
export function CorpusBadge({
  corpus,
  size = "sm",
  long = false,
}: {
  corpus: Corpus;
  size?: "xs" | "sm";
  long?: boolean;
}) {
  const style = STYLES[corpus];
  const sizeClass =
    size === "xs"
      ? "text-[9px] px-1 py-[1px] tracking-wider"
      : "text-[10px] px-1.5 py-[2px] tracking-wider";
  return (
    <span
      className={`inline-flex items-center rounded font-mono font-semibold uppercase ring-1 ring-inset ${sizeClass} ${style.classes}`}
      title={style.longLabel}
    >
      {long ? style.longLabel : style.label}
    </span>
  );
}
