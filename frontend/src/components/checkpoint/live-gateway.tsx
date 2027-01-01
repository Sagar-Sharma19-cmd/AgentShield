"use client";

import { useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { alertDetailHref } from "@/components/alerts/security-alert-toast";
import { SectionEmpty, SectionError } from "@/components/dashboard/section-states";
import { Skeleton } from "@/components/ui/skeleton";
import { funnel, GATE_INDEX, gateFor, type Gate } from "@/lib/checkpoint/gates";
import { toPercent } from "@/lib/dashboard/metrics";
import { DECISION_VIEW_LABELS, decisionView } from "@/lib/activity/decision-view";
import { useRecentEvaluations } from "@/lib/queries/dashboard";
import { cn } from "@/lib/utils";
import type { AuditLogResponse, DecisionType } from "@/types/api";
import { CheckpointPanel } from "./checkpoint-panel";

/** The seven gates as drawn on the track. ALLOW rows pass Decision and rest in the exit lane after it. */
const TRACK = ["Identity", "Permission", "Inspection", "Policy", "Risk engine", "Trajectory", "Decision"] as const;
const COLUMNS = TRACK.length + 1;
const LANES = 5;
const DOT = 10;

const DOT_TONE: Record<DecisionType, string> = {
  ALLOW: "bg-success",
  REVIEW: "bg-warning",
  DENY: "bg-danger",
};

/** Where a row's dot comes to rest: its deciding gate's column, or the exit lane for ALLOW. */
function restingColumn(gate: Gate): number {
  return gate === "PASSED" ? TRACK.length : GATE_INDEX[gate];
}

function columnCenter(column: number): number {
  return ((column + 0.5) / COLUMNS) * 100;
}

const FOOTNOTE =
  "Requests rejected with HTTP 401 (a bad or missing agent key) never reach the gateway, so they are not counted here.";

/**
 * The Overview's hero: each request in the recent sample (the query the page already runs) is a dot that travels
 * the seven gates and stops at the one that decided it. ALLOW passes Decision and exits; REVIEW pulses at its gate;
 * DENY stops with a small burst. New rows from the existing refresh animate in. Hover or focus a dot for its agent,
 * tool, action, decision, gate and reason; click opens it in Activity. Counts under the gates and the funnel line
 * are the same numbers the funnel showed. Reduced motion places every dot at once.
 */
export function LiveGateway() {
  const query = useRecentEvaluations();
  const rows = query.data?.content;

  return (
    <CheckpointPanel
      eyebrow="Live gateway"
      title="Live gateway"
      description={rows && rows.length > 0 ? `The last ${rows.length} ${rows.length === 1 ? "request" : "requests"}, each stopped where it was decided.` : "Each request stops at the gate that decided it."}
    >
      {query.isPending ? (
        <div aria-busy="true" aria-label="Loading the live gateway" className="flex flex-col gap-3">
          <Skeleton className="h-40 w-full rounded-[10px]" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ) : query.isError && !rows ? (
        <SectionError error={query.error} onRetry={() => void query.refetch()} subject="the live gateway" />
      ) : !rows || rows.length === 0 ? (
        <SectionEmpty title="Waiting for the first request" body="Each request appears here as soon as an agent sends one." />
      ) : (
        <Track rows={rows} updatedAt={query.dataUpdatedAt} />
      )}
      <p className="text-xs text-muted-foreground">{FOOTNOTE}</p>
    </CheckpointPanel>
  );
}

interface PlacedDot {
  row: AuditLogResponse;
  gate: Gate;
  column: number;
  lane: number;
  /** Horizontal nudge in px when a column has more dots than lanes. */
  nudge: number;
  order: number;
}

function place(rows: readonly AuditLogResponse[]): PlacedDot[] {
  const perColumn = new Map<number, number>();
  return rows.map((row, order) => {
    const gate = gateFor(row);
    const column = restingColumn(gate);
    const slot = perColumn.get(column) ?? 0;
    perColumn.set(column, slot + 1);
    const stack = Math.floor(slot / LANES);
    return { row, gate, column, lane: slot % LANES, nudge: (stack % 2 === 0 ? 1 : -1) * Math.ceil(stack / 2) * (DOT + 3), order };
  });
}

function Track({ rows, updatedAt }: { rows: readonly AuditLogResponse[]; updatedAt: number }) {
  const reduced = useReducedMotion() ?? false;
  const dots = place(rows);
  const stages = funnel(rows);
  const stoppedAt = (column: number) => dots.filter((dot) => dot.column === column).length;
  const allowed = stoppedAt(TRACK.length);
  const [active, setActive] = useState<PlacedDot | null>(null);

  // A light pulse runs along the line whenever the existing refresh brings new data (not on the first load).
  const [firstUpdate] = useState(updatedAt);
  const pulse = updatedAt !== firstUpdate;

  return (
    <div className="flex flex-col gap-5">
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div className="relative min-w-[36rem]">
          {/* Lane area with the line, gate ticks and dots */}
          <div className="relative h-[8.5rem]" onPointerLeave={() => setActive(null)}>
            <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" />
            <span
              aria-hidden="true"
              className="absolute top-1/2 h-px -translate-y-1/2 bg-primary/40"
              style={{ left: 0, width: `${columnCenter(TRACK.length - 1)}%` }}
            />
            {!reduced && pulse ? (
              <motion.span
                key={updatedAt}
                aria-hidden="true"
                className="absolute top-1/2 h-[3px] w-24 -translate-y-1/2 rounded-full bg-gradient-to-r from-transparent via-primary to-transparent"
                initial={{ left: "-6rem", opacity: 0 }}
                animate={{ left: "100%", opacity: [0, 1, 1, 0] }}
                transition={{ duration: 1.6, ease: "easeInOut" }}
              />
            ) : null}
            {TRACK.map((gate, index) => (
              <span
                key={gate}
                aria-hidden="true"
                className="absolute top-2 bottom-2 w-px bg-border"
                style={{ left: `${columnCenter(index)}%` }}
              />
            ))}
            <span
              aria-hidden="true"
              className="absolute top-2 bottom-2 w-px border-l border-dashed border-success/40"
              style={{ left: `${columnCenter(TRACK.length) - 50 / COLUMNS}%` }}
            />
            <ul aria-label="Requests on the gateway track">
              {dots.map((dot) => (
                <Dot key={dot.row.id} dot={dot} reduced={reduced} onActive={setActive} />
              ))}
            </ul>
            {active ? <DotTooltip dot={active} /> : null}
          </div>

          {/* Gate labels and per-gate counts (requests stopped there) */}
          <ol className="grid" style={{ gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }}>
            {TRACK.map((gate, index) => {
              const count = index === TRACK.length - 1 ? null : stoppedAt(index);
              return (
                <li key={gate} className="flex flex-col items-center gap-0.5 px-1 text-center">
                  <span className="text-xs font-medium text-foreground">{gate}</span>
                  <span className="text-[0.6875rem] text-muted-foreground tabular-nums">
                    {count === null ? "decides" : count === 0 ? "—" : `${count} stopped`}
                  </span>
                </li>
              );
            })}
            <li className="flex flex-col items-center gap-0.5 px-1 text-center">
              <span className="text-xs font-medium text-success-text">Allowed</span>
              <span className="text-[0.6875rem] text-muted-foreground tabular-nums">{allowed} passed</span>
            </li>
          </ol>
        </div>
      </div>

      {/* The funnel numbers, unchanged, as one quiet line. */}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-border pt-4 sm:grid-cols-5">
        {stages.map((stage, index) => {
          const dropped = index > 0 ? stages[index - 1].count - stage.count : 0;
          return (
            <div key={stage.id} className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">{stage.label}</dt>
              <dd className="flex items-baseline gap-2">
                <span className={cn("text-xl font-semibold tracking-tight tabular-nums", stage.id === "ALLOWED" && "text-success-text")}>{stage.count}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{toPercent(stage.share)}%</span>
              </dd>
              {dropped > 0 ? <dd className="text-[0.6875rem] text-danger-text tabular-nums">−{dropped} stopped before this stage</dd> : null}
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function Dot({ dot, reduced, onActive }: { dot: PlacedDot; reduced: boolean; onActive: (dot: PlacedDot | null) => void }) {
  const { row, column, lane, nudge, order } = dot;
  const left = `calc(${columnCenter(column)}% + ${nudge}px - ${DOT / 2}px)`;
  const top = `calc(50% + ${(lane - (LANES - 1) / 2) * (DOT + 6)}px - ${DOT / 2}px)`;
  const label = `${DECISION_VIEW_LABELS[decisionView(row)]}: ${row.action} ${row.tool} by ${row.agentId}, decided at ${gateName(dot)}. Open in Activity.`;

  return (
    <motion.li
      className="absolute"
      style={{ top }}
      initial={reduced ? false : { left: `calc(0% - ${DOT}px)`, opacity: 0 }}
      animate={{ left, opacity: 1 }}
      transition={{ duration: 1.1 + column * 0.12, delay: Math.min(order * 0.04, 1.6), ease: [0.22, 1, 0.36, 1] }}
    >
      <Link
        href={alertDetailHref(row.requestId)}
        aria-label={label}
        onPointerEnter={() => onActive(dot)}
        onFocus={() => onActive(dot)}
        onBlur={() => onActive(null)}
        className="relative block rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
        style={{ width: DOT, height: DOT }}
      >
        {decisionView(row) === "REVIEW" && !reduced ? (
          <span aria-hidden="true" className="absolute inset-0 animate-ping rounded-full bg-warning opacity-60 motion-reduce:hidden" />
        ) : null}
        {row.decision === "DENY" && !reduced ? (
          <motion.span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-danger"
            initial={{ scale: 1, opacity: 0 }}
            animate={{ scale: [1, 2.6], opacity: [0.9, 0] }}
            transition={{ duration: 0.6, delay: Math.min(order * 0.04, 1.6) + 1.1 + column * 0.12 }}
          />
        ) : null}
        <span aria-hidden="true" className={cn("absolute inset-0 rounded-full ring-2 ring-card", DOT_TONE[row.decision])} />
      </Link>
    </motion.li>
  );
}

function gateName(dot: PlacedDot): string {
  return dot.gate === "PASSED" ? "Decision (allowed)" : TRACK[dot.column];
}

function DotTooltip({ dot }: { dot: PlacedDot }) {
  const { row, column } = dot;
  const center = columnCenter(column);
  const align = column >= COLUMNS - 2 ? "right" : column <= 1 ? "left" : "center";
  return (
    <div
      role="tooltip"
      className={cn(
        "pointer-events-none absolute bottom-[calc(50%+3.25rem)] z-10 w-64 rounded-[10px] bg-popover p-3 text-xs text-popover-foreground shadow-[0_8px_30px_-8px_rgba(0,0,0,0.25)] ring-1 ring-black/5 dark:ring-white/10",
        align === "center" && "-translate-x-1/2",
        align === "right" && "-translate-x-[calc(100%-1rem)]",
        align === "left" && "-translate-x-4",
      )}
      style={{ left: `${center}%` }}
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <span aria-hidden="true" className={cn("size-2 rounded-full", DOT_TONE[row.decision])} />
        {DECISION_VIEW_LABELS[decisionView(row)]} · {gateName(dot)}
      </p>
      <dl className="mt-2 grid grid-cols-[4rem_minmax(0,1fr)] gap-x-2 gap-y-1">
        <dt className="text-muted-foreground">Agent</dt>
        <dd className="truncate font-mono">{row.agentId}</dd>
        <dt className="text-muted-foreground">Tool</dt>
        <dd className="truncate font-mono">
          {row.tool} · {row.action}
        </dd>
        <dt className="text-muted-foreground">Reason</dt>
        <dd className="line-clamp-3">{row.reason}</dd>
      </dl>
    </div>
  );
}
