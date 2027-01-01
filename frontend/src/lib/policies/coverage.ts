/**
 * Finds rules that can never decide a request because earlier rules always match first. Pure; tested in
 * coverage.test.ts.
 *
 * Sound, not complete: a rule reported here really is unreachable, but an unreachable rule can go unreported (for
 * example when two globs cover it only together). Matching rules as in the backend (ResourceMatcher, GlobPattern):
 * a rule's patterns are alternatives, case is ignored, tool names are exact, no patterns means any resource.
 */
import type { ActionType, PolicyRuleView } from "@/types/api";

export const POLICY_ACTIONS = ["READ", "WRITE", "DELETE", "EXECUTE", "EXTERNAL_REQUEST"] as const satisfies readonly ActionType[];

export type PatternKind = "contains" | "startsWith" | "endsWith" | "glob";
export interface Pattern {
  kind: PatternKind;
  value: string;
}

export type RuleMatch = Pick<PolicyRuleView, "id" | "actions" | "tools" | "resource">;

/** The rule's resource patterns in display order; null means any resource. */
export function patternsOf(rule: Pick<PolicyRuleView, "resource">): Pattern[] | null {
  const resource = rule.resource;
  if (resource === null) return null;
  return (["startsWith", "contains", "endsWith", "glob"] as const).flatMap((kind) =>
    resource[kind].map((value) => ({ kind, value })),
  );
}

const WILDCARD = /[*?]/;

/** A glob that says the same as a simpler pattern, as that pattern. "ANY" for `**`. */
function simplify(pattern: Pattern): Pattern | "ANY" {
  const value = pattern.value.toLowerCase();
  if (pattern.kind !== "glob") return { kind: pattern.kind, value };
  if (/^\*{2,}$/.test(value)) return "ANY";
  const [, lead, body, tail] = /^(\*{2,})?(.*?)(\*{2,})?$/.exec(value) ?? [];
  if (body && !WILDCARD.test(body)) {
    if (lead && tail) return { kind: "contains", value: body };
    if (lead) return { kind: "endsWith", value: body };
    if (tail) return { kind: "startsWith", value: body };
  }
  return { kind: "glob", value };
}

/** Every resource that `inner` matches is also matched by `outer`. */
export function patternCovers(outer: Pattern, inner: Pattern): boolean {
  const o = simplify(outer);
  if (o === "ANY") return true;
  const i = simplify(inner);
  if (i === "ANY") return false;
  if (o.kind === "glob") return i.kind === "glob" && i.value === o.value;
  // The fixed text every match of `inner` is known to contain, start with and end with.
  const literals = i.kind === "glob" ? i.value.split(/[*?]+/) : [i.value];
  switch (o.kind) {
    case "contains":
      return literals.some((text) => text.includes(o.value));
    case "startsWith":
      return (i.kind === "startsWith" || i.kind === "glob") && literals[0].startsWith(o.value);
    case "endsWith":
      return (i.kind === "endsWith" || i.kind === "glob") && literals[literals.length - 1].endsWith(o.value);
  }
}

function covers(rule: RuleMatch, action: ActionType, tool: string | null, pattern: Pattern | null): boolean {
  if (rule.actions !== null && !rule.actions.includes(action)) return false;
  if (rule.tools !== null && (tool === null || !rule.tools.includes(tool))) return false;
  const patterns = patternsOf(rule);
  if (patterns === null) return true;
  return patterns.some((candidate) =>
    pattern === null ? patternCovers(candidate, { kind: "glob", value: "**" }) : patternCovers(candidate, pattern),
  );
}

/** The ids of the earlier rules that together always match before `rules[index]`, or null when it can be reached. */
export function shadowedBy(rules: readonly RuleMatch[], index: number): string[] | null {
  const rule = rules[index];
  const earlier = rules.slice(0, index);
  const used = new Set<string>();
  for (const action of rule.actions ?? POLICY_ACTIONS) {
    for (const tool of rule.tools ?? [null]) {
      for (const pattern of patternsOf(rule) ?? [null]) {
        const first = earlier.find((candidate) => covers(candidate, action, tool, pattern));
        if (!first) return null;
        used.add(first.id);
      }
    }
  }
  return earlier.filter((candidate) => used.has(candidate.id)).map((candidate) => candidate.id);
}

/** Every unreachable rule: id -> the earlier rules that cover it. */
export function unreachableRules(rules: readonly RuleMatch[]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  rules.forEach((rule, index) => {
    const by = shadowedBy(rules, index);
    if (by) result.set(rule.id, by);
  });
  return result;
}
