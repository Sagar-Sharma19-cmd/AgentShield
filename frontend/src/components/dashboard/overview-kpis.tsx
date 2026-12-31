"use client";

import { DecisionIcon } from "@/components/checkpoint/decision-mark";
import { AnimatedNumber } from "@/components/motion/animated-number";
import { Skeleton } from "@/components/ui/skeleton";
import { sparkPoints, sparkSeries, tallyDecisions } from "@/lib/dashboard/mission";
import { toPercent } from "@/lib/dashboard/metrics";
import { useRecentEvaluations } from "@/lib/queries/dashboard";
import { cn } from "@/lib/utils";
import type { DecisionType } from "@/types/api";

const SPARK: Record<"neutral" | DecisionType, string> = {
  neutral: "stroke-primary",
  ALLOW: "stroke-success",
  REVIEW: "stroke-warning",
  DENY: "stroke-danger",
};

/**
 * The Overview KPI row: Requests, Allowed, Held for review, Denied. Presentational only: it reads the
 * recent-evaluations query the page already runs (React Query shares it, so no extra request). Each number counts
 * to its value; the sparkline appears only when the sample has a series to draw.
 */
export function OverviewKpis() {
  const query = useRecentEvaluations();
  const rows = query.data?.content;

  if (query.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading the latest figures" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="console-card flex flex-col gap-3 bg-card p-6">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-10 w-16" />
          </div>
        ))}
      </div>
    );
  }
  if (!rows || rows.length === 0) return null;

  const tally = tallyDecisions(rows);
  const share = (value: number) => `${toPercent(value / rows.length)}% of the sample`;
  const tiles: { label: string; value: number; detail: string; decision?: DecisionType }[] = [
    { label: "Requests", value: rows.length, detail: `The last ${rows.length} audit rows` },
    { label: "Allowed", value: tally.ALLOW, detail: share(tally.ALLOW), decision: "ALLOW" },
    { label: "Held for review", value: tally.REVIEW, detail: share(tally.REVIEW), decision: "REVIEW" },
    { label: "Denied", value: tally.DENY, detail: share(tally.DENY), decision: "DENY" },
  ];

  return (
    <ul aria-label="Latest figures" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {tiles.map((tile) => {
        const series = sparkSeries(rows, 14, tile.decision);
        return (
          <li key={tile.label} className="console-card flex min-w-0 flex-col gap-1 bg-card p-5 md:p-6">
            <p className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-muted-foreground">
              {tile.decision ? <DecisionIcon decision={tile.decision} className="size-3.5" /> : null}
              <span className="truncate">{tile.label}</span>
            </p>
            <AnimatedNumber value={tile.value} className="text-[2.5rem] leading-[1.1] font-semibold tracking-[-0.03em] tabular-nums md:text-5xl" />
            <div className="mt-1 flex items-end justify-between gap-3">
              <p className="truncate text-xs text-muted-foreground">{tile.detail}</p>
              {series ? (
                <svg aria-hidden="true" viewBox="0 0 100 24" preserveAspectRatio="none" className="h-6 w-16 shrink-0">
                  <polyline
                    points={sparkPoints(series, 100, 22)}
                    fill="none"
                    strokeWidth="1.5"
                    vectorEffect="non-scaling-stroke"
                    className={cn(SPARK[tile.decision ?? "neutral"])}
                  />
                </svg>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
