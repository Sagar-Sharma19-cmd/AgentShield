/**
 * The live Pipelines view (L2): which runs are live, how often to refresh, which runs are listed, and how each
 * step reads on the stage timeline. Pure: no React, no fetching. Tested in live.test.ts.
 */
import { DECISION_VIEW_LABELS } from "@/lib/activity/decision-view";
import { can, type OperatorRole } from "@/lib/auth/roles";
import { isEffectivelyExpired } from "@/lib/reviews/expiry";
import { IDLE_REFRESH_MS, LIVE_REFRESH_MS, type PipelineRun, type RunReview, type RunRow, type RunStep, type StepStatus } from "./runs";

/** A run with a request this recent is "Live". */
export const LIVE_WINDOW_MS = 3 * 60_000;

function time(iso: string | undefined): number {
  const value = iso === undefined ? NaN : Date.parse(iso);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Latest request per session over ALL audit rows, including "approval claimed" rows, which groupRuns leaves out of
 * a run's steps. A claim is a request of the run, so it keeps the run live.
 */
export function lastRequestBySession(rows: readonly Pick<RunRow, "sessionId" | "timestamp">[]): Map<string, string> {
  const latest = new Map<string, string>();
  for (const row of rows) {
    const current = latest.get(row.sessionId);
    if (current === undefined || time(row.timestamp) > time(current)) latest.set(row.sessionId, row.timestamp);
  }
  return latest;
}

/** True when the run's latest request (lastRequestAt, else its last step) is within LIVE_WINDOW_MS of now. */
export function isRunLive(run: Pick<PipelineRun, "lastActivityAt">, now: number, lastRequestAt?: string): boolean {
  const latest = Math.max(time(run.lastActivityAt), time(lastRequestAt));
  return latest > 0 && now - latest >= -60_000 && now - latest < LIVE_WINDOW_MS;
}

/**
 * A step an operator can still act on, or whose approval the guard has not claimed yet: the run is paused on it,
 * so the view keeps refreshing fast even when the last request is older than the live window.
 */
export function isAwaitingReview(steps: readonly Pick<RunStep, "status">[]): boolean {
  return steps.some((step) => step.status === "WAITING" || step.status === "APPROVED_UNCLAIMED");
}

/** 2 s while the selected run is live or paused on a review, 30 s otherwise. */
export function refreshIntervalFor(selected: { live: boolean; awaitingReview: boolean } | undefined): number {
  return selected && (selected.live || selected.awaitingReview) ? LIVE_REFRESH_MS : IDLE_REFRESH_MS;
}

/** Real runs first (newest first), then simulator runs only when the toggle is on. Order within a kind is kept. */
export function visibleRuns<T extends { run: Pick<PipelineRun, "kind"> }>(entries: readonly T[], showSimulator: boolean): T[] {
  const real = entries.filter((entry) => entry.run.kind === "real");
  return showSimulator ? [...real, ...entries.filter((entry) => entry.run.kind === "simulator")] : real;
}

/** How many simulator runs the toggle hides. */
export function hiddenSimulatorCount(entries: readonly { run: Pick<PipelineRun, "kind"> }[], showSimulator: boolean): number {
  return showSimulator ? 0 : entries.filter((entry) => entry.run.kind === "simulator").length;
}

/* ---------------------------------------------------------------------------------------------- */
/* Stage timeline                                                                                   */

export type TimelineState = "allowed" | "held" | "approved" | "claimed" | "rejected" | "blocked" | "expired" | "redacted" | "withheld" | "pending";

export interface TimelineStatus {
  state: TimelineState;
  /** The node's text label. Never colour alone: every state also has its own icon. */
  label: string;
}

/**
 * The stage-view label for a step: Allowed / Held for review / Approved by <name> / Approved and claimed /
 * Rejected / Blocked / Expired / Not started, and Redacted / Withheld for an output check. "Approved" (not yet claimed) becomes "Approved and claimed" as soon
 * as the guard or proxy claims it (review.consumedAt), which is what the step status already records.
 */
export function timelineStatus(step: Pick<RunStep, "status" | "review">): TimelineStatus {
  const who = step.review?.reviewer?.trim();
  const map: Record<StepStatus, TimelineStatus> = {
    EXECUTED: { state: "allowed", label: "Allowed" },
    WAITING: { state: "held", label: "Held for review" },
    REVIEW_UNKNOWN: { state: "held", label: "Held for review" },
    APPROVED_UNCLAIMED: { state: "approved", label: who ? `Approved by ${who}` : "Approved" },
    APPROVED_EXECUTED: { state: "claimed", label: "Approved and claimed" },
    REJECTED: { state: "rejected", label: who ? `Rejected by ${who}` : "Rejected" },
    BLOCKED: { state: "blocked", label: "Blocked" },
    EXPIRED: { state: "expired", label: "Expired" },
    REDACTED: { state: "redacted", label: DECISION_VIEW_LABELS.REDACTED },
    WITHHELD: { state: "withheld", label: DECISION_VIEW_LABELS.WITHHELD },
    SKIPPED: { state: "pending", label: "Not run" },
    NOT_STARTED: { state: "pending", label: "Not started" },
  };
  return map[step.status];
}

/** The latest step: the last one with a recorded request (highlighted on the timeline). Null when none has one. */
export function latestStepIndex(steps: readonly Pick<RunStep, "index" | "row">[]): number | null {
  for (let i = steps.length - 1; i >= 0; i -= 1) if (steps[i].row) return steps[i].index;
  return null;
}

/**
 * What a held step offers the current operator:
 * - "decide": Approve and Reject (REVIEWER or ADMIN, an open review that has not expired);
 * - "waiting": "Waiting for a reviewer" (VIEWER, or no known role);
 * - null: nothing to decide (not held, already decided, expired, or the review is not loaded).
 */
export function stepDecisionMode(
  step: Pick<RunStep, "status"> & { review: Pick<RunReview, "status" | "expired" | "expiresAt"> | null },
  role: OperatorRole | null | undefined,
  now: number,
): "decide" | "waiting" | null {
  if (step.status !== "WAITING" || !step.review) return null;
  if (step.review.status !== "PENDING" && step.review.status !== "IN_REVIEW") return null;
  if (isEffectivelyExpired(step.review, now)) return null;
  return can(role, "review") ? "decide" : "waiting";
}

/** Seconds left on a review, never negative; null when expiresAt is not a date. For the step's countdown. */
export function secondsLeft(review: Pick<RunReview, "expiresAt">, now: number): number | null {
  const at = Date.parse(review.expiresAt);
  return Number.isFinite(at) ? Math.max(0, Math.floor((at - now) / 1000)) : null;
}

/** "12:05" (mm:ss) or "1:02:05" over an hour. */
export function formatCountdown(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * Starts a real guarded run outside Jenkins (guard/README.md): load the demo agent's environment, then one guarded
 * command. shell EXECUTE is held for review, so the run pauses on the timeline until someone approves it.
 * Holds no secret: the key comes from the env file and is never printed.
 */
export const GUARD_RUN_COMMANDS = [
  "source ~/.agentshield-demo/env",
  "agentshield-guard run --tool shell --action EXECUTE --resource ci/smoke --wait-for-review -- echo smoke-ok",
] as const;
