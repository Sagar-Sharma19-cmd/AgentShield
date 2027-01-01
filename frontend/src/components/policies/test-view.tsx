"use client";

import { useId, useState } from "react";
import { ArrowDown, ArrowUp, Equal, History, LoaderCircle, Pencil, Play, Plus, Trash2, type LucideIcon } from "lucide-react";
import { InvariantList, Notice, RuleDecision } from "@/components/policies/parts";
import { VisibleText } from "@/components/visible-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCan } from "@/components/auth/role-gate";
import { ACTION_LABELS, SENSITIVITY_LABELS } from "@/lib/labels";
import { POLICY_ACTIONS } from "@/lib/policies/coverage";
import { describePolicyError, versionLabel } from "@/lib/policies/model";
import { rememberTestRun, useTestRun } from "@/lib/policies/test-runs";
import {
  compareResult,
  COMPARISON_LABELS,
  countComparisons,
  dedupeSamples,
  isCurrentRun,
  MAX_SAMPLES,
  samplesFromActivity,
  type Comparison,
  type TestRun,
} from "@/lib/policies/testing";
import { useAuditList } from "@/lib/queries/audit";
import { useTestPolicy } from "@/lib/queries/policies";
import { useToolsList } from "@/lib/queries/tools";
import { cn } from "@/lib/utils";
import type { ActionType, DecisionType, PolicySample, PolicyVersionDetail } from "@/types/api";

export const EMPTY_SAMPLE: PolicySample = { action: "READ", tool: "", resource: "" };
const isEmpty = (sample: PolicySample) => sample.tool.trim() === "" && sample.resource.trim() === "";

/**
 * Dry run of sample requests against this version and the version in force. The caller keeps `samples`, so switching
 * between views does not lose them.
 */
export function TestView({
  version,
  activeVersion,
  samples,
  onSamplesChange,
  unsaved,
}: {
  version: PolicyVersionDetail;
  activeVersion: number;
  samples: PolicySample[];
  onSamplesChange: (samples: PolicySample[]) => void;
  /** The editor holds changes this test does not include. */
  unsaved: boolean;
}) {
  const { allowed, reason } = useCan("manage");
  const activity = useAuditList({ page: 0, size: 100 });
  const tools = useToolsList();
  const test = useTestPolicy();
  const lastRun = useTestRun(version.version);
  const [message, setMessage] = useState<string | null>(null);
  const toolListId = useId();
  const run = lastRun && isCurrentRun(lastRun, version, activeVersion) ? lastRun : undefined;

  function change(index: number, next: Partial<PolicySample>) {
    onSamplesChange(samples.map((sample, i) => (i === index ? { ...sample, ...next } : sample)));
  }

  function loadRecent() {
    const recent = samplesFromActivity(activity.data?.content ?? []);
    const merged = dedupeSamples([...samples.filter((sample) => !isEmpty(sample)), ...recent]).slice(0, MAX_SAMPLES);
    setMessage(
      recent.length === 0
        ? "The last 100 activity entries have no request that the policy step decided."
        : `${recent.length} different ${recent.length === 1 ? "request" : "requests"} loaded from Activity.`,
    );
    if (recent.length > 0) onSamplesChange(merged);
  }

  function runTest(event: React.FormEvent) {
    event.preventDefault();
    const filled = samples
      .filter((sample) => !isEmpty(sample))
      .map((sample) => ({ ...sample, tool: sample.tool.trim(), resource: sample.resource.trim() }));
    if (filled.length === 0) {
      setMessage("Enter at least one request, or load recent ones from Activity.");
      return;
    }
    if (filled.some((sample) => sample.tool === "" || sample.resource === "")) {
      setMessage("Every request needs a tool and a resource.");
      return;
    }
    setMessage(null);
    test.mutate({ version: version.version, samples: filled }, { onSuccess: rememberTestRun });
  }

  return (
    <div className="flex flex-col gap-5">
      <Notice tone="info">
        <p>
          This tests the policy step only. Permissions, the Risk Engine and session history are not included, and they can make the real
          decision stricter. Nothing is recorded and no review is created.
        </p>
      </Notice>
      {unsaved ? (
        <Notice tone="warning">
          <p>Your unsaved changes are not part of this test. Save the draft first to test them.</p>
        </Notice>
      ) : null}

      {allowed ? (
        <form onSubmit={runTest} className="flex flex-col gap-3" aria-label="Sample requests">
          <datalist id={toolListId}>
            {tools.data?.map((tool) => (
              <option key={tool.id} value={tool.name} />
            ))}
          </datalist>
          <ul className="flex flex-col gap-3 sm:gap-2">
            {samples.map((sample, index) => (
              <li key={index} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[10rem_12rem_1fr_auto]">
                <Select value={sample.action} onValueChange={(value) => change(index, { action: value as ActionType })}>
                  <SelectTrigger aria-label={`Request ${index + 1}, action`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {POLICY_ACTIONS.map((action) => (
                      <SelectItem key={action} value={action}>
                        {ACTION_LABELS[action]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  aria-label={`Request ${index + 1}, tool`}
                  placeholder="Tool, e.g. filesystem"
                  list={toolListId}
                  value={sample.tool}
                  maxLength={255}
                  onChange={(event) => change(index, { tool: event.target.value })}
                  className="order-3 col-span-2 font-mono text-xs sm:order-none sm:col-span-1"
                />
                <Input
                  aria-label={`Request ${index + 1}, resource`}
                  placeholder="Resource, e.g. backups/db.sql"
                  value={sample.resource}
                  onChange={(event) => change(index, { resource: event.target.value })}
                  className="order-4 col-span-2 font-mono text-xs sm:order-none sm:col-span-1"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove request ${index + 1}`}
                  onClick={() => onSamplesChange(samples.length === 1 ? [EMPTY_SAMPLE] : samples.filter((_, i) => i !== index))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={samples.length >= MAX_SAMPLES}
              onClick={() => onSamplesChange([...samples, EMPTY_SAMPLE])}
            >
              <Plus aria-hidden="true" />
              Add request
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={!activity.data} onClick={loadRecent}>
              <History aria-hidden="true" />
              Load recent from Activity
            </Button>
            <Button type="submit" size="sm" disabled={test.isPending}>
              {test.isPending ? (
                <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              ) : (
                <Play aria-hidden="true" />
              )}
              Run test
            </Button>
          </div>
          <p role="status" className="text-sm text-muted-foreground empty:hidden">
            {message ?? (activity.isError ? "Recent requests could not be loaded from Activity. You can still enter your own." : null)}
          </p>
        </form>
      ) : (
        <Notice tone="info">
          <p>Running a test: {reason}</p>
        </Notice>
      )}

      {test.isError ? (
        <Notice tone="error" title="The test did not run">
          <p>{describePolicyError(test.error)}</p>
        </Notice>
      ) : null}
      {lastRun && !run ? (
        <Notice tone="warning">
          <p>The draft or the version in force changed after the last test. Run it again to see current results.</p>
        </Notice>
      ) : null}
      {run ? <TestResults run={run} /> : null}
    </div>
  );
}

const COMPARISON_STYLES: Record<Comparison, { icon: LucideIcon; tone: string }> = {
  "less-strict": { icon: ArrowDown, tone: "text-risk-high-text font-medium" },
  stricter: { icon: ArrowUp, tone: "text-foreground font-medium" },
  changed: { icon: Pencil, tone: "text-foreground font-medium" },
  same: { icon: Equal, tone: "text-muted-foreground" },
};

export function ComparisonMark({ comparison }: { comparison: Comparison }) {
  const { icon: Icon, tone } = COMPARISON_STYLES[comparison];
  return (
    <span className={cn("inline-flex items-center gap-1.5 self-start text-xs", tone)}>
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {COMPARISON_LABELS[comparison]}
    </span>
  );
}

export function comparisonSummary(run: TestRun): string {
  const counts = countComparisons(run.response.results);
  const total = run.response.results.length;
  const parts = [
    counts["less-strict"] > 0 ? `${counts["less-strict"]} less strict` : null,
    counts.stricter > 0 ? `${counts.stricter} stricter` : null,
    counts.changed > 0 ? `${counts.changed} with the same decision but other details` : null,
  ].filter((part) => part !== null);
  return `${total} ${total === 1 ? "request" : "requests"}: ${parts.length === 0 ? "no change" : parts.join(", ")}.`;
}

/** One side of the comparison: what a version decides for a request. */
function Outcome({
  label,
  decision,
  ruleId,
  score,
  sensitivity,
  reason,
}: {
  label: string;
  decision: DecisionType;
  ruleId: string;
  score: number;
  sensitivity: string;
  reason: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <RuleDecision decision={decision} />
      <span className="text-xs [overflow-wrap:anywhere]">
        <span className="font-mono">{ruleId === "default" ? "default decision" : ruleId}</span>
        <span className="text-muted-foreground">
          {" "}
          · {score}/100 · {sensitivity}
        </span>
      </span>
      <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
        <VisibleText text={reason} />
      </span>
    </div>
  );
}

function TestResults({ run }: { run: TestRun }) {
  const { response, samples } = run;
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="test-results" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="test-results" className="text-sm font-medium">
            Results
          </h2>
          <p role="status" className="text-sm text-muted-foreground">
            {comparisonSummary(run)}
          </p>
        </div>
        <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-[16px] bg-card">
          {response.results.map((result) => {
            const comparison = compareResult(result);
            const sample = samples[result.index];
            return (
              <li
                key={result.index}
                className={cn(
                  "grid gap-3 p-4 md:grid-cols-[1.1fr_1fr_1fr_9rem]",
                  comparison !== "same" && "bg-primary/5",
                )}
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm font-medium">{ACTION_LABELS[result.action]}</span>
                  <span className="font-mono text-xs [overflow-wrap:anywhere]">
                    <VisibleText text={sample?.resource ?? ""} />
                  </span>
                  <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    with <VisibleText text={result.tool} />
                  </span>
                  {result.inspectionVerdict === "DENY" ? (
                    <span className="text-xs text-warning-text">Content inspection would deny this before the policy step.</span>
                  ) : null}
                </div>
                <Outcome
                  label={`Now: ${response.activeVersion === 0 ? "fail-safe default" : `version ${response.activeVersion}`}`}
                  decision={result.activeDecision}
                  ruleId={result.activeRuleId}
                  score={result.activeRiskScore}
                  sensitivity={SENSITIVITY_LABELS[result.activeResourceSensitivity]}
                  reason={result.activeReason}
                />
                <Outcome
                  label={`New: version ${response.version}`}
                  decision={result.decision}
                  ruleId={result.ruleId}
                  score={result.riskScore}
                  sensitivity={SENSITIVITY_LABELS[result.resourceSensitivity]}
                  reason={result.reason}
                />
                <ComparisonMark comparison={comparison} />
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="test-invariants" className="flex flex-col gap-3">
        <h2 id="test-invariants" className="text-sm font-medium">
          Guard rails for {versionLabel(response.version).toLowerCase()}
        </h2>
        <p className="text-sm text-muted-foreground">
          Every version must pass these to be activated. They are checked on fixed sample requests, not proven for every request.
        </p>
        <InvariantList invariants={response.invariants} />
      </section>
    </div>
  );
}
