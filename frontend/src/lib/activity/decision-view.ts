/**
 * How a recorded decision is shown. Display only: the stored decision and the API are unchanged. Pure; tested in
 * decision-view.test.ts.
 *
 * The gateway records an output check (POST /gateway/inspect) with the same ALLOW / REVIEW / DENY as a request. But a
 * REVIEW there means the output was returned redacted, and nobody has to approve anything, so it reads "Redacted";
 * a DENY reads "Withheld". A held request keeps "Review required".
 */
import { DECISION_LABELS } from "@/lib/labels";
import type { AuditLogResponse, DecisionType } from "@/types/api";

export type DecisionView = DecisionType | "REDACTED" | "WITHHELD";

export const DECISION_VIEW_LABELS: Record<DecisionView, string> = {
  ...DECISION_LABELS,
  REDACTED: "Redacted",
  WITHHELD: "Withheld",
};

/** Output-inspection rows are recorded as READ on "output:<tool>". */
export const OUTPUT_RESOURCE_PREFIX = "output:";
/** Start of the authorizationReason that only the backend's output inspection writes (AuditService). */
const OUTPUT_CHECK_REASON = "Output inspection by";

export type OutputCheckFields = Pick<AuditLogResponse, "resource" | "tool" | "authorizationReason">;

/**
 * True for an output check. The resource alone is not enough: an agent chooses the resource of its requests, so a
 * held request on "output:x" could otherwise pass itself off as "Redacted". Agents cannot set authorizationReason.
 */
export function isOutputCheck(row: OutputCheckFields): boolean {
  return row.resource === `${OUTPUT_RESOURCE_PREFIX}${row.tool}` && row.authorizationReason.startsWith(OUTPUT_CHECK_REASON);
}

export function decisionView(row: OutputCheckFields & Pick<AuditLogResponse, "decision">): DecisionView {
  if (row.decision === "ALLOW" || !isOutputCheck(row)) return row.decision;
  return row.decision === "REVIEW" ? "REDACTED" : "WITHHELD";
}
