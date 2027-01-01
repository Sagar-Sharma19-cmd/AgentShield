/**
 * Testing a policy version against the one in force: samples, how a result compares, and which results still count.
 * Pure; tested in testing.test.ts. The backend evaluates; nothing here decides anything.
 */
import { isOutputCheck } from "@/lib/activity/decision-view";
import { patternsOf, POLICY_ACTIONS, type Pattern } from "@/lib/policies/coverage";
import type { RuleSet } from "@/lib/policies/diff";
import type { AuditLogResponse, DecisionType, PolicySample, PolicyTestResponse, PolicyTestResult, PolicyRuleView } from "@/types/api";

/** The backend accepts 1-50 samples per call (PolicyService.MAX_TEST_SAMPLES). */
export const MAX_SAMPLES = 50;

const STRICTNESS: Record<DecisionType, number> = { ALLOW: 0, REVIEW: 1, DENY: 2 };

export type Comparison = "less-strict" | "stricter" | "changed" | "same";

export const COMPARISON_LABELS: Record<Comparison, string> = {
  "less-strict": "Less strict",
  stricter: "Stricter",
  changed: "Same decision, other details",
  same: "Same",
};

export function compareResult(
  result: Pick<PolicyTestResult, "decision" | "activeDecision" | "comparison" | "ruleId" | "activeRuleId">,
): Comparison {
  const difference = STRICTNESS[result.decision] - STRICTNESS[result.activeDecision];
  if (difference < 0) return "less-strict";
  if (difference > 0) return "stricter";
  return result.comparison === "CHANGED" || result.ruleId !== result.activeRuleId ? "changed" : "same";
}

export function countComparisons(results: readonly PolicyTestResult[]): Record<Comparison, number> {
  const counts: Record<Comparison, number> = { "less-strict": 0, stricter: 0, changed: 0, same: 0 };
  for (const result of results) counts[compareResult(result)]++;
  return counts;
}

const sampleKey = (sample: PolicySample) => JSON.stringify([sample.action, sample.tool, sample.resource]);

export function dedupeSamples(samples: readonly PolicySample[]): PolicySample[] {
  const seen = new Set<string>();
  return samples.filter((sample) => {
    const key = sampleKey(sample);
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

/**
 * Distinct requests from Activity rows that the policy step decided. Output checks never reach the policy, and a
 * resource with a redacted value is not the one the agent sent, so both are left out.
 */
export function samplesFromActivity(rows: readonly AuditLogResponse[], limit = 20): PolicySample[] {
  const usable = rows.filter((row) => row.policyVersion != null && !isOutputCheck(row) && !row.resource.includes("[REDACTED"));
  return dedupeSamples(usable.map(({ action, tool, resource }) => ({ action, tool, resource }))).slice(0, limit);
}

/** A resource the pattern matches. */
function exampleFor(pattern: Pattern | null): string {
  if (pattern === null) return "sample/file.txt";
  switch (pattern.kind) {
    case "contains":
      return `sample/${pattern.value}/file.txt`.replace(/\/{2,}file/, "/file");
    case "startsWith":
      return `${pattern.value}/file.txt`.replace(/\/{2,}file/, "/file");
    case "endsWith":
      return `sample/file${pattern.value}`;
    case "glob":
      return pattern.value.replace(/\*{2,}/g, "sample").replace(/[*?]/g, "x");
  }
}

function probesFor(rule: PolicyRuleView): PolicySample[] {
  const samples: PolicySample[] = [];
  for (const pattern of patternsOf(rule) ?? [null]) {
    for (const action of rule.actions ?? POLICY_ACTIONS) {
      for (const tool of rule.tools ?? ["any-tool"]) samples.push({ action, tool, resource: exampleFor(pattern) });
    }
  }
  return samples;
}

/**
 * Requests generated from the rules of both versions, for the automatic check before activation. Rules that differ come
 * first, so the limit drops unchanged ones. Examples, not a proof: a change that none of them hits is not noticed.
 */
export function generatedSamples(before: RuleSet, after: RuleSet, limit = 4 * MAX_SAMPLES): { samples: PolicySample[]; complete: boolean } {
  const key = (rule: PolicyRuleView) => JSON.stringify(rule);
  const old = new Set(before.rules.map(key));
  const current = new Set(after.rules.map(key));
  const differs = (rule: PolicyRuleView) => !(old.has(key(rule)) && current.has(key(rule)));
  const all = [...after.rules, ...before.rules];
  const samples = dedupeSamples([
    ...all.filter(differs).flatMap(probesFor),
    ...probesFor(after.defaultRule),
    ...all.filter((rule) => !differs(rule)).flatMap(probesFor),
  ]);
  return { samples: samples.slice(0, limit), complete: samples.length <= limit };
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size));
  return chunks;
}

/** A finished test with the samples it ran. */
export interface TestRun {
  samples: PolicySample[];
  response: PolicyTestResponse;
}

/** A test counts only for the exact text it ran on and against the version still in force. */
export function isCurrentRun(run: TestRun | undefined, version: { version: number; sha256: string }, activeVersion: number): run is TestRun {
  return (
    run !== undefined &&
    run.response.version === version.version &&
    run.response.sha256 === version.sha256 &&
    run.response.activeVersion === activeVersion
  );
}
