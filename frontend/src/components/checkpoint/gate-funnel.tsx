"use client";

import { useEffect, useId, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { AnimatedNumber } from "@/components/motion/animated-number";
import { SectionEmpty, SectionError } from "@/components/dashboard/section-states";
import { Skeleton } from "@/components/ui/skeleton";
import { funnel, FUNNEL_STAGES } from "@/lib/checkpoint/gates";
import { sankeyLayout } from "@/lib/dashboard/mission";
import { toPercent } from "@/lib/dashboard/metrics";
import { durations, easings } from "@/lib/motion/tokens";
import { useRecentEvaluations } from "@/lib/queries/dashboard";
import { cn } from "@/lib/utils";
import { CheckpointPanel, MicroLabel } from "./checkpoint-panel";

const FOOTNOTE =
  "Requests rejected with HTTP 401 (a bad or missing agent key) never reach the gateway, so they are not counted here.";

/**
 * How many of the latest audited requests got past each gate. Counts come from the recent-evaluations
 * sample only (the newest audit rows), so the panel says "Last N requests", never an all-time figure.
 */
export function GateFunnel() {
  const query = useRecentEvaluations();
  const rows = query.data?.content;

  return (
    <CheckpointPanel
      eyebrow="Gate funnel"
      title={rows ? `Last ${rows.length} ${rows.length === 1 ? "request" : "requests"}` : "Latest requests"}
      description="How many requests made it past each checkpoint, in pipeline order."
    >
      {query.isPending ? (
        <FunnelSkeleton />
      ) : query.isError && !rows ? (
        <SectionError error={query.error} onRetry={() => void query.refetch()} subject="the gate funnel" />
      ) : !rows || rows.length === 0 ? (
        <SectionEmpty
          title="The gateway is waiting for its first request"
          body="Each stage fills in as agents send requests through the gateway."
        />
      ) : (
        <FunnelStages rows={rows} />
      )}
      <p className="text-xs text-muted-foreground">{FOOTNOTE}</p>
    </CheckpointPanel>
  );
}

/**
 * The funnel as a band of light (Sankey-style): level on top, narrowing from below at each stage in proportion
 * to the share still passing, with particles flowing along it. Requests dropped at a stage peel off downward in
 * red there. The numbers are the same as before and are always shown as text under each column; the drawing is
 * decorative. Particles are omitted with reduced motion and paused while the panel is off screen.
 */
function FunnelStages({ rows }: { rows: Parameters<typeof funnel>[0] }) {
  const stages = funnel(rows);
  const layout = sankeyLayout(stages);
  const reduced = useReducedMotion() ?? false;
  const svgRef = useRef<SVGSVGElement>(null);
  const gradientId = useId().replace(/:/g, "");

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || reduced || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? svg.unpauseAnimations() : svg.pauseAnimations()));
    observer.observe(svg);
    return () => observer.disconnect();
  }, [reduced]);

  return (
    <div className="flex flex-col gap-3">
      <svg ref={svgRef} viewBox="0 0 1000 220" className="h-auto w-full overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id={`band-${gradientId}`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#7B2CFF" stopOpacity="0.55" />
            <stop offset="70%" stopColor="#B04BFF" stopOpacity="0.4" />
            <stop offset="100%" stopColor="var(--success)" stopOpacity="0.45" />
          </linearGradient>
          <linearGradient id={`drop-${gradientId}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--danger)" stopOpacity="0.75" />
            <stop offset="100%" stopColor="var(--danger)" stopOpacity="0" />
          </linearGradient>
          <filter id={`glow-${gradientId}`} x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>
        {layout.drops.map((drop) => (
          <path
            key={drop.index}
            d={drop.path}
            fill="none"
            stroke={`url(#drop-${gradientId})`}
            strokeWidth={drop.width}
            strokeLinecap="butt"
          />
        ))}
        <path d={layout.band} fill={`url(#band-${gradientId})`} filter={`url(#glow-${gradientId})`} opacity="0.6" />
        <motion.path
          d={layout.band}
          fill={`url(#band-${gradientId})`}
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: durations.slow, ease: easings.enter }}
        />
        {layout.columns.map((column, index) => (
          <line key={index} x1={column.x} x2={column.x} y1={8} y2={16 + 128} className="stroke-foreground/15" strokeDasharray="2 4" />
        ))}
        {reduced
          ? null
          : Array.from({ length: 12 }, (_, index) => (
              <circle key={index} r={index % 3 === 0 ? 3 : 2} className="fill-white" opacity={0.85}>
                <animateMotion dur="5s" begin={`${(index * 5) / 12}s`} repeatCount="indefinite" path={layout.spine} />
              </circle>
            ))}
        {reduced
          ? null
          : layout.drops.map((drop) => (
              <circle key={`p-${drop.index}`} r="2.5" fill="var(--danger)">
                <animateMotion dur="2.4s" begin={`${drop.index * 0.4}s`} repeatCount="indefinite" path={drop.path} />
              </circle>
            ))}
      </svg>
      <ol className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
        {stages.map((stage, index) => {
          const dropped = index > 0 ? stages[index - 1].count - stage.count : 0;
          return (
            <li key={stage.id} className={cn("flex flex-col gap-1", index === 0 && "col-span-2 sm:col-span-1")}>
              <div className="flex items-baseline justify-between gap-2">
                <MicroLabel>{stage.label}</MicroLabel>
                <span className="font-mono text-[0.6875rem] tabular-nums text-muted-foreground">{index + 1}/5</span>
              </div>
              <AnimatedNumber
                value={stage.count}
                className={cn("font-mono text-2xl font-semibold tracking-tight", stage.id === "ALLOWED" && "text-success-text")}
              />
              <p className="text-xs text-muted-foreground">
                <span className="font-mono tabular-nums">{toPercent(stage.share)}%</span> of requests
              </p>
              {dropped > 0 ? (
                <p className="font-mono text-[0.6875rem] text-danger-text tabular-nums">−{dropped} stopped before this stage</p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function FunnelSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading the gate funnel"
      className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3 lg:grid-cols-5"
    >
      {FUNNEL_STAGES.map((id, index) => (
        <div key={id} className={cn("flex flex-col gap-2 bg-card p-3", index === 0 && "col-span-2 sm:col-span-1")}>
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-12" />
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-1 w-full" />
        </div>
      ))}
    </div>
  );
}
