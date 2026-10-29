import React from "react";
import { kpiChange } from "@/lib/reports/ui-logic";

/**
 * The change line under a KPI tile (UX spec §3): "▲ 12.4% vs 2 – 31 Aug 2026".
 * The arrow and the words carry the meaning; colour only repeats it. Screen
 * readers get one full sentence ("Up 12.4% compared with …") instead of the
 * glyph.
 */
export function KpiDelta(props: Parameters<typeof kpiChange>[0]) {
  const change = kpiChange(props);
  const tone =
    change.tone === "positive" ? "text-success" : change.tone === "negative" ? "text-danger" : "text-text-muted";
  return (
    <span className={tone}>
      <span aria-hidden="true">
        {change.arrow ? `${change.arrow} ` : ""}
        {change.text}
      </span>
      <span className="sr-only">{change.srText}</span>
    </span>
  );
}
