import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AdminKeyProvider } from "@/lib/auth/admin-key";
import type { RunReview, RunRow, RunStep } from "@/lib/pipeline/runs";
import { StageTimeline } from "./stage-timeline";

// Server render (node, no DOM). The role is unknown on the server, which gates like VIEWER: no Approve/Reject.
const NOW = Date.parse("2026-11-27T10:00:00Z");

function row(overrides: Partial<RunRow>): RunRow {
  return {
    requestId: "q",
    sessionId: "jenkins-agentshield-guarded-deploy-7",
    tool: "docker",
    action: "WRITE",
    resource: "image:x",
    decision: "ALLOW",
    authorizationResult: "AUTHORIZED",
    escalatedBy: null,
    timestamp: new Date(NOW - 60_000).toISOString(),
    ...overrides,
  } as RunRow;
}

const review: RunReview = {
  id: "r1",
  requestId: "q2",
  status: "PENDING",
  expired: false,
  expiresAt: new Date(NOW + 600_000).toISOString(),
  consumedAt: null,
  reviewer: null,
  note: null,
  reviewedAt: null,
} as RunReview;

const steps: RunStep[] = [
  { index: 1, tool: "docker", action: "WRITE", resource: "image:x", summary: null, status: "EXECUTED", row: row({ requestId: "q1" }), review: null, gate: null },
  {
    index: 2,
    tool: "docker",
    action: "EXTERNAL_REQUEST",
    resource: "localhost:5001/x",
    summary: null,
    status: "WAITING",
    row: row({ requestId: "q2", decision: "REVIEW" }),
    review,
    gate: null,
  },
];

function render(s: RunStep[]): string {
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(
        TooltipProvider,
        null,
        createElement(
          AdminKeyProvider,
          null,
          createElement(StageTimeline, { steps: s, kind: "real", label: "Build stages", now: NOW, flashes: {}, reducedMotion: true }),
        ),
      ),
    ),
  );
}

describe("StageTimeline", () => {
  it("shows each stage with a text label, tool, action and resource, and marks the latest", () => {
    const html = render(steps);
    expect(html).toContain('aria-label="Build stages"');
    expect(html).toContain("Allowed");
    expect(html).toContain("Held for review");
    expect(html.replace(/<wbr\/?>/g, "")).toContain("localhost:5001/x");
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toContain("Latest");
  });

  it("shows 'Waiting for a reviewer' and no Approve/Reject without the Reviewer or Admin role", () => {
    const html = render(steps);
    expect(html).toContain("Waiting for a reviewer");
    expect(html).not.toMatch(/>Approve</);
    expect(html).not.toMatch(/>Reject</);
  });

  it("shows an output check as Redacted or Withheld, with an icon and no review wording", () => {
    for (const [status, label] of [["REDACTED", "Redacted"], ["WITHHELD", "Withheld"]] as const) {
      const html = render([{ ...steps[0], resource: "output:github", status }]);
      expect(html).toContain(label);
      expect(html).toContain("Nothing needs approval");
      expect(html).toContain("<svg");
      expect(html).not.toMatch(/held for review|waiting/i);
    }
  });

  it("shows the deciding gate and the reason on a blocked stage, with a link to Activity", () => {
    const blocked: RunStep = {
      index: 1,
      tool: "filesystem",
      action: "READ",
      resource: "/ws/.env",
      summary: null,
      status: "BLOCKED",
      row: row({ requestId: "q9", decision: "DENY", reason: "Secret resource denied by policy" }),
      review: null,
      gate: "POLICY",
    };
    const html = render([blocked]);
    expect(html).toContain("Blocked");
    expect(html).toContain("Policy");
    expect(html).toContain("Secret resource denied by policy");
    expect(html).toContain("Request in Activity");
  });
});
