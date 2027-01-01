"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { Ban, CircleCheck, CircleDashed, CircleX, Clock, EyeOff, FileX, Hourglass, TimerOff, UserCheck, type LucideIcon } from "lucide-react";
import { GateMark } from "@/components/checkpoint/gate-mark";
import { BreakableText } from "@/components/breakable-text";
import { buildActivityHref, parseActivityParams } from "@/lib/activity/filters";
import { durations, easings } from "@/lib/motion/tokens";
import { latestStepIndex, timelineStatus, type TimelineState } from "@/lib/pipeline/live";
import { stepStatusText, type RunKind, type RunStep } from "@/lib/pipeline/runs";
import { buildWorkspaceHref, tabFor } from "@/lib/reviews/tabs";
import { cn } from "@/lib/utils";
import { StepDecision } from "./step-decision";

const STATE_ICON: Record<TimelineState, LucideIcon> = {
  allowed: CircleCheck,
  held: Clock,
  approved: Hourglass,
  claimed: UserCheck,
  rejected: CircleX,
  blocked: Ban,
  expired: TimerOff,
  redacted: EyeOff,
  withheld: FileX,
  pending: CircleDashed,
};

/** Node ring and label tone per state. Every state also has its own icon and text label. */
const STATE_TONE: Record<TimelineState, { node: string; text: string }> = {
  allowed: { node: "border-success bg-success/10 text-success-text", text: "text-success-text" },
  claimed: { node: "border-success bg-success/10 text-success-text", text: "text-success-text" },
  held: { node: "border-warning bg-warning/15 text-warning-text", text: "text-warning-text" },
  approved: { node: "border-warning bg-warning/15 text-warning-text", text: "text-warning-text" },
  rejected: { node: "border-danger bg-danger/10 text-danger-text", text: "text-danger-text" },
  blocked: { node: "border-danger bg-danger/10 text-danger-text", text: "text-danger-text" },
  expired: { node: "border-danger/70 bg-danger/5 text-danger-text", text: "text-danger-text" },
  redacted: { node: "border-warning bg-warning/15 text-warning-text", text: "text-warning-text" },
  withheld: { node: "border-danger bg-danger/10 text-danger-text", text: "text-danger-text" },
  pending: { node: "border-dashed border-border bg-card text-muted-foreground", text: "text-muted-foreground" },
};

const PASSED: ReadonlySet<TimelineState> = new Set(["allowed", "claimed", "redacted"]);

const linkClass =
  "rounded-sm text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * The selected run as a horizontal stage view (like Jenkins' stage view): one node per step, joined by a
 * connector that fills once the step passed. New steps slide in; the latest recorded step is highlighted.
 * Scrolls horizontally inside its own box on narrow screens, never the page.
 */
export function StageTimeline({
  steps,
  kind,
  label,
  now,
  flashes,
  reducedMotion,
}: {
  steps: RunStep[];
  kind: RunKind;
  label: string;
  now: number;
  flashes: Record<number, number>;
  reducedMotion: boolean;
}) {
  const latest = latestStepIndex(steps);
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-2">
      <ol aria-label={label} className="flex min-w-max items-stretch">
        {steps.map((step, i) => {
          const status = timelineStatus(step);
          const isLatest = step.index === latest;
          const last = i === steps.length - 1;
          return (
            <motion.li
              key={step.index}
              initial={reducedMotion ? false : { opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: durations.base, ease: easings.enter }}
              aria-current={isLatest ? "step" : undefined}
              className="relative flex w-60 shrink-0 flex-col"
            >
              {/* Node row: the circle, and the connector to the next node. */}
              <div className="flex items-center">
                <span
                  className={cn(
                    "relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-200 motion-reduce:transition-none",
                    STATE_TONE[status.state].node,
                    isLatest && "ring-4 ring-primary/25",
                  )}
                >
                  {(() => {
                    const Icon = STATE_ICON[status.state];
                    return <Icon aria-hidden="true" className="size-5" />;
                  })()}
                  {flashes[step.index] && !reducedMotion ? (
                    <motion.span
                      key={flashes[step.index]}
                      aria-hidden="true"
                      className="absolute -inset-1.5 rounded-full ring-2 ring-primary/70"
                      initial={{ opacity: 1, scale: 0.9 }}
                      animate={{ opacity: 0, scale: 1.25 }}
                      transition={{ duration: durations.slow, ease: easings.exit }}
                    />
                  ) : null}
                </span>
                {last ? null : (
                  <span aria-hidden="true" className="relative mx-2 h-0.5 flex-1 overflow-hidden rounded-full bg-border">
                    <span
                      className={cn(
                        "absolute inset-0 origin-left bg-primary transition-transform duration-300 ease-out motion-reduce:transition-none",
                        PASSED.has(status.state) ? "scale-x-100" : "scale-x-0",
                      )}
                    />
                  </span>
                )}
              </div>

              {/* Stage card under the node. */}
              <div
                className={cn(
                  "mt-4 mr-6 flex flex-1 flex-col gap-2 rounded-[16px] p-4 transition-colors duration-200 motion-reduce:transition-none",
                  // The held step is the one a human must act on: the strongest emphasis on the page.
                  status.state === "held"
                    ? "bg-warning/15 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.25)] ring-2 ring-warning"
                    : isLatest
                      ? "bg-card ring-1 ring-primary/40"
                      : "bg-card",
                  status.state === "pending" && "opacity-75",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                    Step {String(step.index).padStart(2, "0")}
                  </span>
                  {isLatest ? (
                    <span className="rounded-full bg-primary/10 px-2 py-px text-[0.6875rem] font-medium text-primary">
                      Latest
                    </span>
                  ) : null}
                </div>
                <p className={cn("text-sm font-medium", STATE_TONE[status.state].text)}>{status.label}</p>
                <div className="flex flex-col gap-0.5">
                  <p className="font-mono text-[0.8125rem] font-medium">
                    {step.tool}.<wbr />
                    {step.action.toLowerCase()}
                  </p>
                  {step.summary ? <p className="text-xs text-muted-foreground">{step.summary}</p> : null}
                  <p className="font-mono text-[0.6875rem] text-muted-foreground">
                    <BreakableText text={step.resource} />
                  </p>
                </div>
                <div className="mt-auto flex flex-col gap-2 pt-1 text-xs">
                  <StepFooter step={step} kind={kind} now={now} />
                </div>
              </div>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}

function StepFooter({ step, kind, now }: { step: RunStep; kind: RunKind; now: number }) {
  const activity = step.row ? (
    <Link href={buildActivityHref(parseActivityParams({ request: step.row.requestId }))} className={linkClass}>
      Request in Activity<span className="sr-only"> for step {step.index}</span>
    </Link>
  ) : null;

  switch (step.status) {
    case "BLOCKED":
      return (
        <>
          <p className="truncate" title={step.row?.reason ?? undefined}>
            {step.gate ? <GateMark gate={step.gate} className="font-medium" /> : null}
            {step.row?.reason ? <span className="text-muted-foreground"> · {step.row.reason}</span> : null}
          </p>
          {activity}
        </>
      );
    case "REDACTED":
    case "WITHHELD":
      return (
        <>
          <p className="text-muted-foreground">{stepStatusText(step.status, kind).detail}</p>
          {activity}
        </>
      );
    case "WAITING":
      return (
        <>
          <StepDecision step={step} now={now} />
          {step.review ? null : <p className="text-muted-foreground">The review is not loaded yet.</p>}
          {activity}
        </>
      );
    case "APPROVED_UNCLAIMED":
      return (
        <>
          <p className="text-muted-foreground">
            {kind === "real" ? "Waiting for the guard to claim it." : "Waiting for the agent to claim it."}
          </p>
          {activity}
        </>
      );
    case "APPROVED_EXECUTED":
    case "REJECTED":
      return (
        <>
          {step.review?.reviewer ? (
            <p className="text-muted-foreground">
              {step.status === "REJECTED" ? "Rejected" : "Approved"} by <span className="font-medium text-foreground">{step.review.reviewer}</span>
              {step.status === "APPROVED_EXECUTED" ? ", claimed." : "."}
            </p>
          ) : null}
          {step.review?.note ? <p className="line-clamp-2 text-muted-foreground">“{step.review.note}”</p> : null}
          <p className="flex flex-wrap gap-x-3">
            {activity}
            {step.review ? (
              <Link href={buildWorkspaceHref({ tab: tabFor(step.review), review: step.review.id })} className={linkClass}>
                Open review<span className="sr-only"> for step {step.index}</span>
              </Link>
            ) : null}
          </p>
        </>
      );
    case "NOT_STARTED":
    case "SKIPPED":
      return <p className="text-muted-foreground">No request recorded</p>;
    default:
      return activity;
  }
}
