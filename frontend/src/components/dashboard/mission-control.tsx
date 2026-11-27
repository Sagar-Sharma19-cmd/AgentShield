"use client";

import { Aurora } from "@/components/brand/aurora";
import { DecisionIcon } from "@/components/checkpoint/decision-mark";
import { AnimatedNumber } from "@/components/motion/animated-number";
import { EYEBROW_CLASS } from "@/components/shell/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminKey } from "@/lib/auth/admin-key";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { sparkPoints, sparkSeries, tallyDecisions } from "@/lib/dashboard/mission";
import { toPercent } from "@/lib/dashboard/metrics";
import { formatTimestamp } from "@/lib/format";
import { useRecentEvaluations } from "@/lib/queries/dashboard";
import { cn } from "@/lib/utils";
import type { DecisionType } from "@/types/api";

/**
 * Overview "mission control" pieces. Presentational only: they read the recent-evaluations query the page
 * already runs (React Query shares it, so no extra request) and the session role already in context.
 */

/** Aurora header band: page title, description, the signed-in role chip, and the page's own actions. */
export function MissionHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions: React.ReactNode;
}) {
  const { role, mode } = useAdminKey();
  return (
    <header className="relative isolate overflow-hidden rounded-2xl border border-border bg-card/40 px-5 py-6 md:px-7 md:py-8 dark:bg-card/30">
      <Aurora intensity={0.55} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className={EYEBROW_CLASS}>{eyebrow}</p>
            {role ? (
              <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[0.625rem] tracking-[0.1em] text-primary uppercase">
                {mode === "key" ? "Admin key" : ROLE_LABELS[role]}
              </span>
            ) : null}
          </div>
          <h1 className="font-heading text-3xl font-semibold tracking-[-0.03em] md:text-4xl">{title}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>
    </header>
  );
}

type Tone = "violet" | DecisionType;

const EDGE: Record<Tone, string> = {
  violet: "before:bg-[#7B2CFF]",
  ALLOW: "before:bg-success",
  REVIEW: "before:bg-warning",
  DENY: "before:bg-danger",
};
const SPARK: Record<Tone, string> = {
  violet: "stroke-[#7B2CFF]",
  ALLOW: "stroke-success",
  REVIEW: "stroke-warning",
  DENY: "stroke-danger",
};

/** Four glass KPI tiles from the recent sample: requests, allowed, held for review, denied. */
export function MissionKpis() {
  const query = useRecentEvaluations();
  const rows = query.data?.content;

  if (query.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading the latest figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-14" />
            <Skeleton className="h-6 w-full" />
          </div>
        ))}
      </div>
    );
  }
  if (!rows || rows.length === 0) return null;

  const tally = tallyDecisions(rows);
  const share = (value: number) => `${toPercent(value / rows.length)}% of the sample`;
  const tiles: { label: string; value: number; detail: string; tone: Tone; decision?: DecisionType }[] = [
    { label: `Last ${rows.length} requests`, value: rows.length, detail: "Newest audit rows", tone: "violet" },
    { label: "Allowed", value: tally.ALLOW, detail: share(tally.ALLOW), tone: "ALLOW", decision: "ALLOW" },
    { label: "Held for review", value: tally.REVIEW, detail: share(tally.REVIEW), tone: "REVIEW", decision: "REVIEW" },
    { label: "Denied", value: tally.DENY, detail: share(tally.DENY), tone: "DENY", decision: "DENY" },
  ];

  return (
    <ul aria-label="Latest figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((tile) => {
        const series = sparkSeries(rows, 14, tile.decision);
        return (
          <li
            key={tile.label}
            className={cn(
              "console-card relative flex flex-col gap-1.5 overflow-hidden rounded-xl border border-border bg-card p-4",
              "before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:opacity-80",
              EDGE[tile.tone],
            )}
          >
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              {tile.decision ? <DecisionIcon decision={tile.decision} /> : null}
              {tile.label}
            </p>
            <AnimatedNumber value={tile.value} className="font-mono text-3xl font-semibold tracking-tight tabular-nums" />
            <p className="text-xs text-muted-foreground">{tile.detail}</p>
            {series ? (
              <svg aria-hidden="true" viewBox="0 0 100 24" preserveAspectRatio="none" className="mt-1 h-6 w-full">
                <polyline points={sparkPoints(series, 100, 22)} fill="none" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className={SPARK[tile.tone]} />
              </svg>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The latest decisions as chips sliding along a ticker (paused on hover, still with reduced motion). */
export function DecisionTicker() {
  const query = useRecentEvaluations();
  const rows = query.data?.content?.slice(0, 12);
  if (!rows || rows.length === 0) return null;

  const chips = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined} className="marquee-track flex shrink-0 items-center gap-2 pr-2">
      {rows.map((row) => (
        <li key={`${row.id}-${hidden}`} className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 font-mono text-xs whitespace-nowrap">
          <DecisionIcon decision={row.decision} />
          <span className="text-foreground">{row.decision}</span>
          <span className="text-muted-foreground">
            {row.action} {row.tool} · {row.agentId}
          </span>
          <span className="text-muted-foreground/80 tabular-nums">{formatTimestamp(row.timestamp).split(" ").at(-1)}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <section aria-label="Latest decisions" className="marquee relative flex overflow-hidden rounded-xl [contain:inline-size] [mask-image:linear-gradient(90deg,transparent,black_4%,black_96%,transparent)]">
      {chips(false)}
      {chips(true)}
    </section>
  );
}
