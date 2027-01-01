"use client";

import Link from "next/link";
import { DecisionBadge } from "@/components/security/decision-badge";
import { ShieldAlert } from "lucide-react";
import { RiskScore } from "@/components/security/risk-score";
import { RiskTierBadge } from "@/components/security/risk-tier-badge";
import { APPROVAL_CLAIMED_LABEL, effectiveScore, isApprovalClaim, OUTPUT_CHECK_LABEL } from "@/lib/activity/source";
import { DECISION_VIEW_LABELS, decisionView, isOutputCheck, type DecisionView } from "@/lib/activity/decision-view";
import { RISK_ENGINE_FAILED_SAFE } from "@/lib/activity/decision-path";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveAgent } from "@/lib/agents/resolve";
import { buildAgentsHref } from "@/lib/agents/model";
import { useAgentRegistry } from "@/lib/queries/agents";
import { useAuditEvent } from "@/lib/queries/audit";
import {
  ACTION_LABELS,
  AUTHORIZATION_LABELS,
  OUTCOME_LABELS,
  SENSITIVITY_LABELS,
} from "@/lib/labels";
import { formatTimestamp } from "@/lib/format";
import {
  ESCALATION_COPY,
  escalationAttribution,
  formatTrajectoryScore,
  TRAJECTORY_TIER_LABELS,
  trajectoryEvidence,
} from "@/lib/trajectory/model";
import type { AuditLogResponse } from "@/types/api";
import { GateMark } from "@/components/checkpoint/gate-mark";
import { ContentFindings } from "@/components/inspection/content-findings";
import { inspectedSubject } from "@/lib/inspection/findings";
import { gateFor } from "@/lib/checkpoint/gates";
import { ActivityError } from "./activity-states";
import { CopyButton } from "./copy-button";
import { DecisionPath } from "./decision-path";
import { SessionContext } from "./session-context";

interface ActivityDetailSheetProps {
  /** Selected gateway requestId. The sheet is open whenever this is set. */
  requestId: string | undefined;
  onClose: () => void;
}

/**
 * Loads one audit event by requestId, so the sheet also works for deep links to events that are
 * not on the current page. Recorded values are shown as the backend's own text. The decision path
 * is the one derived view, and it says where the record is silent (lib/activity/decision-path.ts).
 */
export function ActivityDetailSheet({ requestId, onClose }: ActivityDetailSheetProps) {
  const query = useAuditEvent(requestId);

  return (
    <Sheet open={requestId !== undefined} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader className="pr-10">
          <SheetTitle>Decision detail</SheetTitle>
          <SheetDescription className="font-mono text-xs break-all">{requestId}</SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-6 px-4 pb-6">
          {query.isPending && <DetailLoading />}
          {query.isError && <ActivityError error={query.error} onRetry={() => query.refetch()} />}
          {query.isSuccess && <DetailBody event={query.data} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DetailLoading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading decision detail">
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

/** What an output check means for the operator: nothing here waits for an approval. */
const OUTPUT_CHECK_COPY: Partial<Record<DecisionView, string>> = {
  ALLOW: "A check of what a tool returned, after the call ran. The output was passed on unchanged.",
  REDACTED: "A check of what a tool returned, after the call ran. The findings were removed from it. Nothing needs approval.",
  WITHHELD: "A check of what a tool returned, after the call ran. The output was blocked. Nothing needs approval.",
};

function DetailBody({ event }: { event: AuditLogResponse }) {
  const gate = gateFor(event);
  const view = decisionView(event);
  const outputCheck = isOutputCheck(event);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <DecisionBadge decision={view} className="h-7 px-2.5 text-sm" />
        <span className="text-sm text-muted-foreground">
          decided at <GateMark gate={gate} className="text-foreground" />
        </span>
      </div>

      {isApprovalClaim(event) ? (
        <DetailSection title={APPROVAL_CLAIMED_LABEL}>
          <p className="text-sm leading-relaxed">{event.reason}</p>
          <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-3 text-sm">
            <Field label="Held request">
              <span className="flex items-start gap-2">
                <span className="min-w-0 font-mono text-xs break-all">{event.claimedRequestId}</span>
                <CopyButton value={event.claimedRequestId ?? ""} label="Copy held request ID" />
              </span>
            </Field>
          </dl>
          <p className="text-xs text-muted-foreground">
            The agent claimed the approved review once. This row records that the approval was used; the held
            request&apos;s own row shows its decision path.
          </p>
        </DetailSection>
      ) : outputCheck ? (
        <DetailSection title={OUTPUT_CHECK_LABEL}>
          <p className="text-sm leading-relaxed">{event.reason}</p>
          <p className="text-xs text-muted-foreground">{OUTPUT_CHECK_COPY[view]}</p>
        </DetailSection>
      ) : (
        <DetailSection title="Decision path">
          <DecisionPath event={event} />
          <p className="text-xs text-muted-foreground">
            Built from the recorded authorization result, decision and escalation source. Where the record cannot say what
            a gate did, the step says so.
          </p>
        </DetailSection>
      )}

      <DetailSection title="Content findings">
        <ContentFindings findings={event.inspectionFindings} subject={inspectedSubject(event.resource)} />
      </DetailSection>

      <DetailSection title="Request">
        <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-3 text-sm">
          <Field label="Request ID">
            <span className="flex items-start gap-2">
              <span className="min-w-0 font-mono text-xs break-all">{event.requestId}</span>
              <CopyButton value={event.requestId} label="Copy request ID" />
            </span>
          </Field>
          <Field label="Session">
            <span className="font-mono text-xs break-all">{event.sessionId}</span>
          </Field>
          <Field label="Agent">
            <AgentValue agentIdOrName={event.agentId} />
          </Field>
          <Field label="Tool">
            <span className="font-mono text-xs break-all">{event.tool}</span>
          </Field>
          <Field label="Action">{ACTION_LABELS[event.action]}</Field>
          <Field label="Resource">
            <span className="font-mono text-xs break-all">{event.resource}</span>
          </Field>
          <Field label="Sensitivity">{SENSITIVITY_LABELS[event.resourceSensitivity]}</Field>
          <Field label="Recorded">
            <time dateTime={event.timestamp} className="tabular-nums">
              {formatTimestamp(event.timestamp)}
            </time>
          </Field>
          <Field label="Authorization">
            <span className="flex flex-col gap-0.5">
              <span>{AUTHORIZATION_LABELS[event.authorizationResult]}</span>
              <span className="text-xs leading-relaxed text-muted-foreground">{event.authorizationReason}</span>
            </span>
          </Field>
          <Field label="Effective score">
            <RiskScore score={effectiveScore(event)} />
          </Field>
          {event.riskEngineAvailable != null ? (
            <>
              <Field label="Policy score">
                <span className="font-mono text-sm tabular-nums">{event.riskScore}/100</span>
              </Field>
              <Field label="Risk Engine">
                <RiskEngineValue event={event} />
              </Field>
            </>
          ) : null}
          <Field label="Outcome">
            <span className="flex flex-col gap-0.5">
              <span>{outputCheck && view !== "ALLOW" ? DECISION_VIEW_LABELS[view] : OUTCOME_LABELS[event.actionOutcome]}</span>
              <span className="text-xs text-muted-foreground">
                {outputCheck
                  ? "Derived from the verdict. AgentShield does not record what the agent received."
                  : "Derived from the decision. AgentShield does not record whether the tool call ran afterwards."}
              </span>
            </span>
          </Field>
          <Field label="Registered agent">
            <IdentifierValue value={event.registeredAgentId} />
          </Field>
          <Field label="Registered tool">
            <IdentifierValue value={event.registeredToolId} />
          </Field>
        </dl>
        <p className="text-xs text-muted-foreground">
          The effective score is the highest of the policy, Risk Engine and trajectory scores: the one that drove the
          decision, and the one a review shows. Rows logged before the Risk Engine result was recorded show the policy
          score only.
        </p>
      </DetailSection>

      <DetailSection title="Trajectory">
        <TrajectoryDetail event={event} />
      </DetailSection>

      <DetailSection title="Session context">
        <SessionContext event={event} />
      </DetailSection>
    </>
  );
}

/**
 * Session-history signal, kept apart from the policy score above. Trajectory never changes the policy
 * risk score. The escalation line says which stage set the decision, and null means not recorded.
 */
function TrajectoryDetail({ event }: { event: AuditLogResponse }) {
  const evidence = trajectoryEvidence(event);
  const attribution = escalationAttribution(event.escalatedBy);
  const outputCheck = isOutputCheck(event);

  return (
    <div className="flex flex-col gap-3">
      {evidence.kind === "evaluated" ? (
        <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-3 text-sm">
          <Field label="Trajectory score">
            <span className="font-mono tabular-nums">{formatTrajectoryScore(evidence.score)}</span>
          </Field>
          <Field label="Tier">{evidence.tier ? TRAJECTORY_TIER_LABELS[evidence.tier] : "Not reported"}</Field>
          <Field label="Reason">
            <span className="leading-relaxed">{evidence.reason ?? "Not reported"}</span>
          </Field>
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          Not evaluated or unavailable. No trajectory signal was recorded for this request.
        </p>
      )}
      <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-3 text-sm">
        <Field label="Escalation">
          <span className="leading-relaxed">{outputCheck && attribution === "inspection" ? "Decided by content inspection of the output." : ESCALATION_COPY[attribution]}</span>
        </Field>
      </dl>
      <p className="text-xs text-muted-foreground">
        A session-history signal, separate from the policy risk score. It can only escalate an ALLOW to review.
      </p>
    </div>
  );
}

/** The Risk Engine's own result, or the fail-safe wording when it did not answer. Icon and words, never colour alone. */
function RiskEngineValue({ event }: { event: AuditLogResponse }) {
  if (event.riskEngineAvailable === false) {
    return (
      <span className="flex flex-col gap-1">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-risk-high-text">
          <ShieldAlert aria-hidden="true" className="size-3.5 shrink-0" />
          {RISK_ENGINE_FAILED_SAFE}
        </span>
        <span className="text-xs text-muted-foreground">The gateway used the fail-safe score of {event.riskEngineScore}.</span>
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="font-mono text-sm tabular-nums">{event.riskEngineScore}/100</span>
      {event.riskEngineTier ? <RiskTierBadge tier={event.riskEngineTier} /> : null}
    </span>
  );
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

function IdentifierValue({ value }: { value: string | null }) {
  if (value === null) {
    return <span className="text-muted-foreground">Not registered</span>;
  }
  return <span className="font-mono text-xs break-all">{value}</span>;
}

/**
 * The recorded agent value (a UUID, or the name some agents send) and, when the shared resolveAgent helper finds
 * it in the registry, a link to that agent by its UUID. Unresolved values are shown as recorded, without a link.
 */
function AgentValue({ agentIdOrName }: { agentIdOrName: string }) {
  const registry = useAgentRegistry();
  const agent = registry.data ? resolveAgent(agentIdOrName, registry.data) : null;
  return (
    <span className="flex flex-col gap-0.5">
      <span className="font-mono text-xs break-all">{agentIdOrName}</span>
      {agent ? (
        <Link
          href={buildAgentsHref({ status: "ALL", agent: agent.id })}
          className="w-fit rounded-sm text-xs text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          Open {agent.name} in Agents
        </Link>
      ) : registry.data ? (
        <span className="text-xs text-muted-foreground">Not in the agent registry</span>
      ) : null}
    </span>
  );
}
