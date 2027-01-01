import { Fragment } from "react";
import { Archive, CircleCheck, CircleX, Info, PencilLine, TriangleAlert, type LucideIcon } from "lucide-react";
import { DECISION_MARKS, DecisionIcon } from "@/components/checkpoint/decision-mark";
import { VisibleText } from "@/components/visible-text";
import { ACTION_LABELS } from "@/lib/labels";
import { PATTERN_KIND_LABELS, PATTERN_KINDS } from "@/lib/policies/add-rule";
import { patternsOf } from "@/lib/policies/coverage";
import { POLICY_STATUS_LABELS } from "@/lib/policies/model";
import { cn } from "@/lib/utils";
import type { DecisionType, PolicyInvariantResult, PolicyRuleView, PolicyVersionSummary } from "@/types/api";

const NOTICE_STYLES: Record<"info" | "warning" | "error" | "success", { icon: LucideIcon; tone: string }> = {
  info: { icon: Info, tone: "border-border bg-muted/40 text-foreground" },
  warning: { icon: TriangleAlert, tone: "border-warning/50 bg-warning/10 text-warning-text" },
  error: { icon: CircleX, tone: "border-danger/30 bg-danger/5 text-danger-text" },
  success: { icon: CircleCheck, tone: "border-success/30 bg-success/10 text-success-text" },
};

/** One message with an icon. Errors are announced; the rest is read in place. */
export function Notice({
  tone,
  title,
  children,
  action,
}: {
  tone: keyof typeof NOTICE_STYLES;
  title?: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const { icon: Icon, tone: style } = NOTICE_STYLES[tone];
  return (
    <div role={tone === "error" ? "alert" : "note"} className={cn("flex items-start gap-2 rounded-md border px-3 py-2 text-sm", style)}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1 [overflow-wrap:anywhere]">
        {title ? <p className="font-medium">{title}</p> : null}
        {children}
        {action ? <div className="mt-1 flex flex-wrap gap-2 text-foreground">{action}</div> : null}
      </div>
    </div>
  );
}

/** Icon and text carry the state; colour is supporting only. */
export function PolicyStatusBadge({ version }: { version: Pick<PolicyVersionSummary, "status" | "inForce"> }) {
  const [Icon, label, tone]: [LucideIcon, string, string] = version.inForce
    ? [CircleCheck, "In force", "border-success/30 bg-success/10 text-success-text"]
    : version.status === "ACTIVE"
      ? [TriangleAlert, "Active, not in force", "border-warning/50 bg-warning/10 text-warning-text"]
      : version.status === "DRAFT"
        ? [PencilLine, POLICY_STATUS_LABELS.DRAFT, "border-primary/30 bg-primary/5 text-foreground"]
        : [Archive, POLICY_STATUS_LABELS.ARCHIVED, "border-border bg-muted/40 text-muted-foreground"];
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-xs font-medium whitespace-nowrap", tone)}>
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {label}
    </span>
  );
}

const DECISION_OUTCOMES: Record<DecisionType, string> = { ALLOW: "allowed", REVIEW: "held for review", DENY: "denied" };
const DECISION_VERBS: Record<DecisionType, string> = { ALLOW: "Allow", REVIEW: "Review", DENY: "Deny" };

/** What a rule does, as opposed to DecisionBadge, which says what happened to a request. */
export function RuleDecision({ decision }: { decision: DecisionType }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap", DECISION_MARKS[decision].tone)}>
      <DecisionIcon decision={decision} className="size-4" />
      {DECISION_VERBS[decision]}
    </span>
  );
}

/** Actions, tools and resource patterns in words. Everything listed in one row is an alternative; the rows are combined. */
export function RuleConditions({ rule }: { rule: Pick<PolicyRuleView, "actions" | "tools" | "resource"> }) {
  const patterns = patternsOf(rule);
  return (
    <dl className="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1 text-xs">
      <dt className="text-muted-foreground">Actions</dt>
      <dd>{rule.actions === null ? "Any" : rule.actions.map((action) => ACTION_LABELS[action]).join(", ")}</dd>
      <dt className="text-muted-foreground">Tools</dt>
      <dd className="min-w-0 font-mono [overflow-wrap:anywhere]">
        {rule.tools === null ? <span className="font-sans">Any</span> : <VisibleText text={rule.tools.join(", ")} />}
      </dd>
      <dt className="text-muted-foreground">Resource</dt>
      <dd className="min-w-0">
        {patterns === null ? (
          "Any"
        ) : (
          <ul className="flex flex-col gap-1">
            {PATTERN_KINDS.map((kind) => {
              const values = patterns.filter((pattern) => pattern.kind === kind);
              return values.length === 0 ? null : (
                <li key={kind} className="flex flex-wrap items-baseline gap-1 [overflow-wrap:anywhere]">
                  <span className="text-muted-foreground">{PATTERN_KIND_LABELS[kind]}</span>
                  {values.map((pattern, index) => (
                    <Fragment key={index}>
                      {index > 0 ? <span className="text-muted-foreground">or</span> : null}
                      <code className="min-w-0 rounded-sm bg-muted px-1 py-0.5 font-mono">
                        <VisibleText text={pattern.value} />
                      </code>
                    </Fragment>
                  ))}
                </li>
              );
            })}
          </ul>
        )}
      </dd>
    </dl>
  );
}

/** The guard rails every active policy must pass, with the requests that break one. */
export function InvariantList({ invariants }: { invariants: readonly PolicyInvariantResult[] }) {
  return (
    <ul className="flex flex-col divide-y divide-border rounded-md border border-border text-sm">
      {invariants.map((invariant) => (
        <li key={invariant.id} className="flex items-start gap-2 px-3 py-2">
          {invariant.passed ? (
            <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success-text" />
          ) : (
            <CircleX aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger-text" />
          )}
          <div className="flex min-w-0 flex-col gap-1">
            <p>
              <span className="font-medium">{invariant.passed ? "Passed" : "Failed"}: </span>
              {invariant.description}
            </p>
            {invariant.failures.length > 0 ? (
              <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                {invariant.failures.slice(0, 5).map((failure, index) => (
                  <li key={index} className="[overflow-wrap:anywhere]">
                    {ACTION_LABELS[failure.action]} <code className="font-mono">{failure.resource}</code> would be{" "}
                    {DECISION_OUTCOMES[failure.decision]} by rule <code className="font-mono">{failure.ruleId}</code>
                  </li>
                ))}
                {invariant.failures.length > 5 ? <li>and {invariant.failures.length - 5} more</li> : null}
              </ul>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
