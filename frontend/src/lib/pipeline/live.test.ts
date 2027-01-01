import { describe, expect, it } from "vitest";
import {
  formatCountdown,
  hiddenSimulatorCount,
  isAwaitingReview,
  isRunLive,
  lastRequestBySession,
  latestStepIndex,
  LIVE_WINDOW_MS,
  refreshIntervalFor,
  secondsLeft,
  stepDecisionMode,
  timelineStatus,
  visibleRuns,
} from "./live";
import { IDLE_REFRESH_MS, LIVE_REFRESH_MS, STEP_STATUSES, type RunReview, type StepStatus } from "./runs";

const NOW = Date.parse("2026-11-27T10:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

function review(overrides: Partial<RunReview> = {}): RunReview {
  return {
    id: "r1",
    requestId: "q1",
    status: "PENDING",
    expired: false,
    expiresAt: new Date(NOW + 10 * 60_000).toISOString(),
    consumedAt: null,
    reviewer: null,
    note: null,
    reviewedAt: null,
    ...overrides,
  } as RunReview;
}

describe("isRunLive", () => {
  it("is live with a request in the last 3 minutes", () => {
    expect(isRunLive({ lastActivityAt: ago(0) }, NOW)).toBe(true);
    expect(isRunLive({ lastActivityAt: ago(LIVE_WINDOW_MS - 1000) }, NOW)).toBe(true);
  });

  it("is not live at or after 3 minutes, or with no valid time", () => {
    expect(isRunLive({ lastActivityAt: ago(LIVE_WINDOW_MS) }, NOW)).toBe(false);
    expect(isRunLive({ lastActivityAt: ago(60 * 60_000) }, NOW)).toBe(false);
    expect(isRunLive({ lastActivityAt: "not a date" }, NOW)).toBe(false);
  });

  it("counts a later request outside the steps (an approval claim) as activity", () => {
    expect(isRunLive({ lastActivityAt: ago(10 * 60_000) }, NOW, ago(30_000))).toBe(true);
  });

  it("tolerates small clock skew but not a far-future timestamp", () => {
    expect(isRunLive({ lastActivityAt: new Date(NOW + 5_000).toISOString() }, NOW)).toBe(true);
    expect(isRunLive({ lastActivityAt: new Date(NOW + 10 * 60_000).toISOString() }, NOW)).toBe(false);
  });
});

describe("lastRequestBySession", () => {
  it("keeps the newest timestamp per session", () => {
    const map = lastRequestBySession([
      { sessionId: "a", timestamp: ago(5000) },
      { sessionId: "a", timestamp: ago(1000) },
      { sessionId: "b", timestamp: ago(9000) },
    ]);
    expect(map.get("a")).toBe(ago(1000));
    expect(map.get("b")).toBe(ago(9000));
  });
});

describe("refreshIntervalFor (the 2 s switch)", () => {
  it("refreshes every 2 s while live or paused on a review", () => {
    expect(LIVE_REFRESH_MS).toBe(2_000);
    expect(refreshIntervalFor({ live: true, awaitingReview: false })).toBe(2_000);
    expect(refreshIntervalFor({ live: false, awaitingReview: true })).toBe(2_000);
  });

  it("refreshes every 30 s otherwise, and with no selected run", () => {
    expect(IDLE_REFRESH_MS).toBe(30_000);
    expect(refreshIntervalFor({ live: false, awaitingReview: false })).toBe(30_000);
    expect(refreshIntervalFor(undefined)).toBe(30_000);
  });

  it("isAwaitingReview is true for a held or approved-but-unclaimed step only", () => {
    expect(isAwaitingReview([{ status: "EXECUTED" }, { status: "WAITING" }])).toBe(true);
    expect(isAwaitingReview([{ status: "APPROVED_UNCLAIMED" }])).toBe(true);
    expect(isAwaitingReview([{ status: "APPROVED_EXECUTED" }, { status: "BLOCKED" }, { status: "EXPIRED" }])).toBe(false);
  });
});

describe("visibleRuns / hiddenSimulatorCount (the simulator toggle)", () => {
  const entries = [
    { id: 1, run: { kind: "simulator" as const } },
    { id: 2, run: { kind: "real" as const } },
    { id: 3, run: { kind: "simulator" as const } },
    { id: 4, run: { kind: "real" as const } },
  ];

  it("hides simulator runs by default (toggle off)", () => {
    expect(visibleRuns(entries, false).map((e) => e.id)).toEqual([2, 4]);
    expect(hiddenSimulatorCount(entries, false)).toBe(2);
  });

  it("lists real runs first, then simulator runs, when the toggle is on", () => {
    expect(visibleRuns(entries, true).map((e) => e.id)).toEqual([2, 4, 1, 3]);
    expect(hiddenSimulatorCount(entries, true)).toBe(0);
  });
});

describe("timelineStatus (step status mapping)", () => {
  const cases: [StepStatus, RunReview | null, string, string][] = [
    ["EXECUTED", null, "allowed", "Allowed"],
    ["WAITING", review(), "held", "Held for review"],
    ["REVIEW_UNKNOWN", null, "held", "Held for review"],
    ["APPROVED_UNCLAIMED", review({ status: "APPROVED", reviewer: "Asha" }), "approved", "Approved by Asha"],
    ["APPROVED_EXECUTED", review({ status: "APPROVED", reviewer: "Asha", consumedAt: ago(0) }), "claimed", "Approved and claimed"],
    ["REJECTED", review({ status: "REJECTED", reviewer: "Asha" }), "rejected", "Rejected by Asha"],
    ["BLOCKED", null, "blocked", "Blocked"],
    ["EXPIRED", review({ expired: true }), "expired", "Expired"],
    ["REDACTED", null, "redacted", "Redacted"],
    ["WITHHELD", null, "withheld", "Withheld"],
    ["SKIPPED", null, "pending", "Not run"],
    ["NOT_STARTED", null, "pending", "Not started"],
  ];

  it.each(cases)("%s -> %s", (status, rev, state, label) => {
    expect(timelineStatus({ status, review: rev })).toEqual({ state, label });
  });

  it("covers every step status", () => {
    for (const status of STEP_STATUSES) expect(timelineStatus({ status, review: null }).label).toBeTruthy();
  });

  it("goes from 'Approved by' to 'Approved and claimed' once the approval is claimed", () => {
    const approved = review({ status: "APPROVED", reviewer: "Asha" });
    expect(timelineStatus({ status: "APPROVED_UNCLAIMED", review: approved }).label).toBe("Approved by Asha");
    expect(timelineStatus({ status: "APPROVED_EXECUTED", review: { ...approved, consumedAt: ago(0) } }).label).toBe(
      "Approved and claimed",
    );
  });
});

describe("latestStepIndex", () => {
  it("is the last step with a recorded request", () => {
    const row = {} as never;
    expect(latestStepIndex([{ index: 1, row }, { index: 2, row }, { index: 3, row: null }])).toBe(2);
    expect(latestStepIndex([{ index: 1, row: null }])).toBeNull();
  });
});

describe("stepDecisionMode (role gating of Approve / Reject)", () => {
  const held = { status: "WAITING" as const, review: review() };

  it("offers Approve and Reject to REVIEWER and ADMIN", () => {
    expect(stepDecisionMode(held, "REVIEWER", NOW)).toBe("decide");
    expect(stepDecisionMode(held, "ADMIN", NOW)).toBe("decide");
    expect(stepDecisionMode({ ...held, review: review({ status: "IN_REVIEW" }) }, "REVIEWER", NOW)).toBe("decide");
  });

  it("shows VIEWER (and an unknown role) 'Waiting for a reviewer'", () => {
    expect(stepDecisionMode(held, "VIEWER", NOW)).toBe("waiting");
    expect(stepDecisionMode(held, null, NOW)).toBe("waiting");
  });

  it("offers nothing once decided, expired, not held, or without a loaded review", () => {
    expect(stepDecisionMode({ status: "APPROVED_UNCLAIMED", review: review({ status: "APPROVED" }) }, "ADMIN", NOW)).toBeNull();
    expect(stepDecisionMode({ ...held, review: review({ expiresAt: ago(1000) }) }, "ADMIN", NOW)).toBeNull();
    expect(stepDecisionMode({ ...held, review: review({ expired: true }) }, "ADMIN", NOW)).toBeNull();
    expect(stepDecisionMode({ status: "EXECUTED", review: null }, "ADMIN", NOW)).toBeNull();
    expect(stepDecisionMode({ status: "WAITING", review: null }, "ADMIN", NOW)).toBeNull();
  });
});

describe("secondsLeft / formatCountdown", () => {
  it("counts down to the expiry, never below zero", () => {
    expect(secondsLeft(review({ expiresAt: new Date(NOW + 125_000).toISOString() }), NOW)).toBe(125);
    expect(secondsLeft(review({ expiresAt: ago(5000) }), NOW)).toBe(0);
    expect(secondsLeft(review({ expiresAt: "x" }), NOW)).toBeNull();
  });

  it("formats as m:ss, and h:mm:ss over an hour", () => {
    expect(formatCountdown(125)).toBe("2:05");
    expect(formatCountdown(0)).toBe("0:00");
    expect(formatCountdown(3725)).toBe("1:02:05");
  });
});
