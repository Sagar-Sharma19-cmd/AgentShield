import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SecurityAlertToast } from "@/components/alerts/security-alert-toast";
import { DecisionBadge } from "@/components/security/decision-badge";
import { recentActivity } from "@/lib/agents/activity-sample";
import { toAlert } from "@/lib/alerts/model";
import { sessionTrace } from "@/lib/checkpoint/gates";
import { outcomePhrase, summarizeArrivals } from "@/lib/checkpoint/stream";
import type { AuditLogResponse, DecisionType } from "@/types/api";
import { decisionView, isOutputCheck } from "./decision-view";

/** As written by AuditService.recordOutputInspection. */
function outputCheck(decision: DecisionType): AuditLogResponse {
  return {
    requestId: `out-${decision}`,
    sessionId: "s",
    agentId: "a",
    timestamp: "2027-01-01T10:00:00Z",
    tool: "github",
    action: "READ",
    resource: "output:github",
    decision,
    reason: "Tool output contains an email address. It was redacted before being returned.",
    authorizationResult: "AUTHORIZED",
    authorizationReason: "Output inspection by the authenticated, active agent. No tool grant is needed to inspect output.",
    escalatedBy: decision === "ALLOW" ? "NONE" : "INSPECTION",
    trajectoryScore: null,
  } as AuditLogResponse;
}

describe("decisionView", () => {
  it("shows an output check as Redacted or Withheld, and a clean one as Allowed", () => {
    expect(decisionView(outputCheck("REVIEW"))).toBe("REDACTED");
    expect(decisionView(outputCheck("DENY"))).toBe("WITHHELD");
    expect(decisionView(outputCheck("ALLOW"))).toBe("ALLOW");
  });

  it("keeps real requests as they are, even one whose resource imitates an output check", () => {
    const held = { ...outputCheck("REVIEW"), authorizationReason: "Agent is permitted to perform READ with tool 'github'." };
    expect(isOutputCheck(held)).toBe(false);
    expect(decisionView(held)).toBe("REVIEW");
    expect(decisionView({ ...held, resource: "owner/repo/issues", decision: "DENY" })).toBe("DENY");
    expect(decisionView({ ...outputCheck("REVIEW"), tool: "other" })).toBe("REVIEW");
  });
});

describe("labels where output checks appear", () => {
  const badge = (row: AuditLogResponse) => renderToStaticMarkup(createElement(DecisionBadge, { decision: decisionView(row) }));

  it("badge: text plus icon, never 'Review required' for an output check", () => {
    for (const [decision, label] of [["REVIEW", "Redacted"], ["DENY", "Withheld"]] as const) {
      const html = badge(outputCheck(decision));
      expect(html).toContain(label);
      expect(html).toContain("<svg");
      expect(html).not.toContain("Review required");
    }
    expect(badge({ ...outputCheck("REVIEW"), authorizationReason: "ok" })).toContain("Review required");
  });

  it("alerts and pop-ups", () => {
    const toast = (row: AuditLogResponse) => {
      const alert = toAlert(row);
      if (!alert) throw new Error("no alert");
      return renderToStaticMarkup(createElement(SecurityAlertToast, { alert, onDismiss: () => {} }));
    };
    expect(toast(outputCheck("REVIEW"))).toContain("Tool output redacted");
    expect(toast(outputCheck("REVIEW"))).not.toMatch(/review required/i);
    expect(toast(outputCheck("DENY"))).toContain("Tool output withheld");
    expect(toast({ ...outputCheck("REVIEW"), authorizationReason: "ok" })).toContain("Human review required");
    // Which rows alert, and the stored decision, are unchanged.
    expect(toAlert(outputCheck("REVIEW"))?.decision).toBe("REVIEW");
    expect(toAlert(outputCheck("ALLOW"))).toBeNull();
  });

  it("live decisions, session trace and agent activity", () => {
    expect(outcomePhrase("REDACTED", "INSPECTION")).toBe("output redacted");
    expect(summarizeArrivals([outputCheck("REVIEW"), outputCheck("DENY"), outputCheck("ALLOW")])).toBe(
      "3 new: 1 allowed, 1 output redacted, 1 output withheld",
    );
    expect(sessionTrace([outputCheck("REVIEW")], "s")[0]).toMatchObject({ decision: "REVIEW", view: "REDACTED" });
    expect(recentActivity([outputCheck("DENY")])[0]).toMatchObject({ decision: "DENY", view: "WITHHELD" });
  });
});
