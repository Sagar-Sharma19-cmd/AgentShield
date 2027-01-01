import type { PolicyRuleView, PolicyTestResult, PolicyVersionDetail } from "@/types/api";

/** Test data for the policy tests. Not used by the app. */
export function rule(id: string, overrides: Partial<PolicyRuleView> = {}): PolicyRuleView {
  return {
    id,
    description: `About ${id}.`,
    actions: null,
    tools: null,
    resource: null,
    decision: "REVIEW",
    riskScore: 60,
    resourceSensitivity: "SENSITIVE",
    reason: `Because ${id}.`,
    ...overrides,
  };
}

export function resource(patterns: Partial<NonNullable<PolicyRuleView["resource"]>>): NonNullable<PolicyRuleView["resource"]> {
  return { contains: [], startsWith: [], endsWith: [], glob: [], ...patterns };
}

export const DEFAULT_RULE = rule("default", { decision: "DENY", riskScore: 85, description: null });

export function testResult(overrides: Partial<PolicyTestResult> = {}): PolicyTestResult {
  return {
    index: 0,
    action: "DELETE",
    tool: "filesystem",
    decision: "REVIEW",
    ruleId: "review-delete",
    riskScore: 60,
    resourceSensitivity: "SENSITIVE",
    reason: "r",
    activeDecision: "REVIEW",
    activeRuleId: "review-delete",
    activeRiskScore: 60,
    activeResourceSensitivity: "SENSITIVE",
    activeReason: "r",
    comparison: "SAME",
    inspectionVerdict: "CLEAN",
    ...overrides,
  };
}

export function policyVersion(overrides: Partial<PolicyVersionDetail> = {}): PolicyVersionDetail {
  return {
    version: 2,
    status: "DRAFT",
    sha256: "a".repeat(64),
    note: "Stricter deletes",
    createdBy: "Ada Admin",
    createdByOperatorId: "op-ada",
    createdAt: "2027-01-01T10:00:00Z",
    updatedAt: "2027-01-01T10:00:00Z",
    activatedAt: null,
    lastEditedBy: null,
    lastEditedByOperatorId: null,
    lastEditedAt: null,
    inForce: false,
    yaml: "rules: []\n",
    rules: [rule("review-delete", { actions: ["DELETE"] })],
    defaultRule: DEFAULT_RULE,
    activationBlockedReason: null,
    ...overrides,
  };
}
