"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { Pause, Play } from "lucide-react";
import { alertDetailHref } from "@/components/alerts/security-alert-toast";
import { SectionEmpty, SectionError } from "@/components/dashboard/section-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { outcomePhrase, planStream, summarizeArrivals, type StreamDot, type StreamPlan, type StreamRow } from "@/lib/checkpoint/stream";
import { decisionView } from "@/lib/activity/decision-view";
import { relativeTime } from "@/lib/activity/table-model";
import { DecisionBadge } from "@/components/security/decision-badge";
import { formatTimestamp } from "@/lib/format";
import { ACTION_LABELS } from "@/lib/labels";
import { easings } from "@/lib/motion/tokens";
import { useRecentEvaluations } from "@/lib/queries/dashboard";
import { CheckpointPanel } from "./checkpoint-panel";
import { DECISION_MARKS } from "./decision-mark";

/**
 * "Live decisions": the newest requests as a quiet list (decision pill, agent, tool · action, resource, relative
 * time). Reads the existing recent-evaluations query; no extra requests. Pause freezes the list.
 */
export function CheckpointStream() {
  const query = useRecentEvaluations();
  const rows = query.data?.content;
  const [paused, setPaused] = useState(false);

  return (
    <CheckpointPanel
      eyebrow="Live decisions"
      title="Live decisions"
      description="The newest requests and what the gateway decided."
      action={
        rows && rows.length > 0 ? (
          <Button variant="ghost" size="sm" aria-pressed={paused} onClick={() => setPaused((value) => !value)}>
            {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
            {paused ? "Resume" : "Pause"}
          </Button>
        ) : null
      }
    >
      {query.isPending ? (
        <StreamSkeleton />
      ) : query.isError && !rows ? (
        <SectionError error={query.error} onRetry={() => void query.refetch()} subject="the checkpoint stream" />
      ) : !rows || rows.length === 0 ? (
        <SectionEmpty
          title="The checkpoints are clear"
          body="Send a request through the gateway and watch it travel to the gate that decides it."
        />
      ) : (
        <StreamBody rows={rows} version={query.dataUpdatedAt} paused={paused} />
      )}
    </CheckpointPanel>
  );
}

interface StreamState {
  version: number;
  plan: StreamPlan;
  /** Text for the live region. Empty for the first plan, so page load is not announced. */
  announcement: string;
  /** Time of the data the plan was built from, for the "paused" note. */
  asOf: number;
  /** True for the plan built on first load (nothing has "arrived" yet). */
  isFirst: boolean;
}

function StreamBody({ rows, version, paused }: { rows: readonly StreamRow[]; version: number; paused: boolean }) {
  const [state, setState] = useState<StreamState | null>(null);

  // Derive a new plan when the query data changes (React's "adjust state while rendering" pattern).
  // While paused the last plan stays on screen; on resume, everything that arrived meanwhile travels in.
  let current = state;
  if (!paused && (current === null || current.version !== version)) {
    const plan = planStream(rows, current?.plan.seen ?? null);
    current = {
      version,
      plan,
      announcement: current === null ? "" : summarizeArrivals(plan.arrivals),
      asOf: version,
      isFirst: current === null,
    };
    setState(current);
  }
  if (current === null) return null;

  return <StreamGrid state={current} paused={paused} />;
}

/** Rows shown in the list; the rest of the sample is one click away in Activity. */
const LIST_LIMIT = 10;

function StreamGrid({ state, paused }: { state: StreamState; paused: boolean }) {
  // Newest first. The plan keeps dots oldest first, so new arrivals are at its end.
  const ordered = [...state.plan.dots].reverse().slice(0, LIST_LIMIT);
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const moves: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: ordered.length - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = Math.min(ordered.length - 1, Math.max(0, moves[event.key]));
    linkRefs.current.get(ordered[next]?.row.requestId ?? "")?.focus();
  }

  const lastUpdate =
    state.announcement ||
    (state.isFirst ? `Showing the ${ordered.length} most recent requests.` : "No new requests since the last refresh.");

  return (
    <div className="flex flex-col gap-3">
      <ul aria-label={`Live decisions, ${ordered.length} newest first. Arrow keys move between rows.`} className="-mx-2 flex flex-col">
        {ordered.map((dot, index) => (
          <DecisionRow
            key={dot.row.requestId}
            dot={dot}
            now={state.asOf}
            onKeyDown={(event) => onKeyDown(event, index)}
            refCallback={(node) => {
              if (node) linkRefs.current.set(dot.row.requestId, node);
              else linkRefs.current.delete(dot.row.requestId);
            }}
          />
        ))}
      </ul>
      {/* Visible and announced: what changed in the last refresh. */}
      <p role="status" className="text-xs text-muted-foreground">
        {paused ? `Paused at ${formatTimestamp(new Date(state.asOf).toISOString())}. ` : null}
        {lastUpdate}
      </p>
    </div>
  );
}

interface RowProps {
  dot: StreamDot;
  now: number;
  onKeyDown: (event: React.KeyboardEvent) => void;
  refCallback: (node: HTMLAnchorElement | null) => void;
}

/**
 * One decision: pill, agent, tool · action, the resource (truncated, full text in the tooltip) and relative time.
 * Rows that arrive with a refresh slide in; rows already on screen never replay, because `initial` applies only
 * on mount and each row is keyed by requestId. MotionConfig's reducedMotion="user" drops the movement.
 */
function DecisionRow({ dot, now, onKeyDown, refCallback }: RowProps) {
  const { row } = dot;
  const view = decisionView(row);
  const label = `${DECISION_MARKS[view].label}: ${outcomePhrase(view, dot.gate)}. ${ACTION_LABELS[row.action]} ${row.resource} with ${row.tool}, agent ${row.agentId}, ${formatTimestamp(row.timestamp)}. Open audit record.`;
  return (
    <motion.li
      initial={dot.travels ? { opacity: 0, y: -6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: easings.enter, delay: Math.max(0, dot.order) * 0.03 }}
    >
      <Link
        ref={refCallback}
        href={alertDetailHref(row.requestId)}
        aria-label={label}
        onKeyDown={onKeyDown}
        className="grid grid-cols-[8.25rem_minmax(0,1fr)_auto] items-center gap-3 rounded-[10px] px-2 py-2.5 outline-none transition-colors hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
      >
        <DecisionBadge decision={view} className="justify-self-start" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm">
            <span className="font-medium">{row.agentId}</span>
            <span className="text-muted-foreground">
              {" "}
              · {row.tool} · {ACTION_LABELS[row.action]}
            </span>
          </span>
          <span title={row.resource} className="truncate font-mono text-xs text-muted-foreground">
            {row.resource}
          </span>
        </span>
        <time dateTime={row.timestamp} title={formatTimestamp(row.timestamp)} className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          {relativeTime(row.timestamp, now)}
        </time>
      </Link>
    </motion.li>
  );
}

function StreamSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading live decisions" className="flex flex-col gap-4">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="grid grid-cols-[8.25rem_minmax(0,1fr)_3rem] items-center gap-3">
          <Skeleton className="h-6 w-16 rounded-full" />
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-3 w-full" />
        </div>
      ))}
    </div>
  );
}
