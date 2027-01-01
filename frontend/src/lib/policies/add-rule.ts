/**
 * The "Add rule" form: turns its fields into YAML text and puts that text at a chosen position in the policy. The rest
 * of the document, including comments, is left exactly as it is. Pure; tested in add-rule.test.ts.
 *
 * Every text value is written as a double-quoted JSON string, which is also a valid YAML string, so typed text can
 * never become YAML structure. The server still validates the result before the editor accepts it.
 */
import { POLICY_ACTIONS, type Pattern, type PatternKind } from "@/lib/policies/coverage";
import type { ActionType, DecisionType, PolicyRuleView, ResourceSensitivity } from "@/types/api";

export interface RuleForm {
  id: string;
  description: string;
  actions: ActionType[];
  tools: string[];
  patterns: Pattern[];
  decision: DecisionType;
  riskScore: string;
  resourceSensitivity: ResourceSensitivity;
  reason: string;
}

export type RuleFormErrors = Partial<Record<keyof RuleForm, string>>;

/** Limits of the backend parser (PolicyParser). */
const MAX_TEXT = 500;
const MAX_ID = 64;
const MAX_PATTERN = 256;
const MAX_PATTERNS_PER_KIND = 50;
const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const DECISION_DEFAULTS: Record<DecisionType, { riskScore: string; resourceSensitivity: ResourceSensitivity }> = {
  ALLOW: { riskScore: "10", resourceSensitivity: "INTERNAL" },
  REVIEW: { riskScore: "60", resourceSensitivity: "SENSITIVE" },
  DENY: { riskScore: "90", resourceSensitivity: "CRITICAL" },
};

export const PATTERN_KINDS = ["contains", "startsWith", "endsWith", "glob"] as const satisfies readonly PatternKind[];
export const PATTERN_KIND_LABELS: Record<PatternKind, string> = {
  contains: "contains",
  startsWith: "starts with",
  endsWith: "ends with",
  glob: "matches glob",
};

export function validateRuleForm(form: RuleForm, existingIds: readonly string[]): RuleFormErrors {
  const errors: RuleFormErrors = {};
  const id = form.id.trim();
  if (id === "") errors.id = "Enter an id.";
  else if (id.length > MAX_ID) errors.id = `At most ${MAX_ID} characters.`;
  else if (!KEBAB_CASE.test(id)) errors.id = "Use lower-case letters, digits and single hyphens, for example deny-backups.";
  else if (id === "default") errors.id = "“default” is reserved.";
  else if (existingIds.includes(id)) errors.id = "Another rule already has this id.";

  for (const key of ["description", "reason"] as const) {
    const text = form[key].trim();
    if (text === "") errors[key] = key === "reason" ? "Enter the reason people and agents will see." : "Enter a short description.";
    else if (text.length > MAX_TEXT) errors[key] = `At most ${MAX_TEXT} characters.`;
  }

  const score = form.riskScore.trim();
  if (!/^\d{1,3}$/.test(score) || Number(score) > 100) errors.riskScore = "A whole number from 0 to 100.";

  if (form.patterns.some((pattern) => pattern.value.trim() === "")) errors.patterns = "Fill in every pattern, or remove the empty one.";
  else if (form.patterns.some((pattern) => pattern.value.trim().length > MAX_PATTERN))
    errors.patterns = `Each pattern can have at most ${MAX_PATTERN} characters.`;
  else if (PATTERN_KINDS.some((kind) => form.patterns.filter((pattern) => pattern.kind === kind).length > MAX_PATTERNS_PER_KIND))
    errors.patterns = `At most ${MAX_PATTERNS_PER_KIND} patterns of each kind.`;
  return errors;
}

/** The form as the parsed rule it will become, for the "never used" check before it is inserted. */
export function ruleFromForm(form: RuleForm): PolicyRuleView {
  const values = (kind: PatternKind) =>
    form.patterns.filter((p) => p.kind === kind && p.value.trim() !== "").map((p) => p.value.trim().toLowerCase());
  const resource = { contains: values("contains"), startsWith: values("startsWith"), endsWith: values("endsWith"), glob: values("glob") };
  return {
    id: form.id.trim(),
    description: form.description.trim(),
    actions: form.actions.length === 0 ? null : form.actions,
    tools: form.tools.length === 0 ? null : form.tools,
    resource: Object.values(resource).some((list) => list.length > 0) ? resource : null,
    decision: form.decision,
    riskScore: Number(form.riskScore),
    resourceSensitivity: form.resourceSensitivity,
    reason: form.reason.trim(),
  };
}

/** JSON string, with the characters YAML would refuse or treat as line breaks escaped as well. */
function quoted(text: string): string {
  return JSON.stringify(text).replace(
    /[\u007f-\u009f\u2028\u2029\ufeff\ufffe\uffff]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

const quotedList = (values: readonly string[]) => `[${values.map(quoted).join(", ")}]`;

/** The rule as YAML lines, its dash at column `indent`. */
export function ruleYaml(form: RuleForm, indent = 2): string[] {
  const match: string[] = [];
  if (form.actions.length > 0) {
    match.push(`  actions: [${POLICY_ACTIONS.filter((action) => form.actions.includes(action)).join(", ")}]`);
  }
  if (form.tools.length > 0) match.push(`  tools: ${quotedList(form.tools)}`);
  if (form.patterns.length > 0) {
    match.push("  resource:");
    for (const kind of PATTERN_KINDS) {
      const values = form.patterns.filter((pattern) => pattern.kind === kind).map((pattern) => pattern.value.trim());
      if (values.length > 0) match.push(`    ${kind}: ${quotedList(values)}`);
    }
  }
  const body = [
    `id: ${quoted(form.id.trim())}`,
    `description: ${quoted(form.description.trim())}`,
    ...(match.length > 0 ? ["match:", ...match] : ["match: {}"]),
    `decision: ${form.decision}`,
    `riskScore: ${Number(form.riskScore)}`,
    `resourceSensitivity: ${form.resourceSensitivity}`,
    `reason: ${quoted(form.reason.trim())}`,
  ];
  const pad = " ".repeat(indent);
  return body.map((line, index) => `${pad}${index === 0 ? "- " : "  "}${line}`);
}

export type InsertResult = { ok: true; yaml: string; /** 1-based line of the new rule. */ line: number } | { ok: false; message: string };

const isBlank = (line: string) => line.trim() === "";
const isComment = (line: string) => line.trimStart().startsWith("#");
const indentOf = (line: string) => line.length - line.trimStart().length;
const UNSUPPORTED =
  "The form can only add to a policy whose rules are written one per block (“- id: …”). Add this rule in the YAML editor instead.";

/**
 * Inserts the rule so that it becomes rule number `position` (0 = first). `ruleCount` is how many rules the server
 * parsed: if this scan does not find the same number, nothing is inserted rather than guessing.
 */
export function insertRule(yaml: string, form: RuleForm, position: number, ruleCount: number): InsertResult {
  const lines = yaml.replace(/\r\n?/g, "\n").split("\n");
  const header = lines.findIndex((line) => /^(rules|"rules"|'rules')\s*:/.test(line));
  if (header < 0) return { ok: false, message: "The policy has no “rules:” list." };
  const rest = lines[header].replace(/^[^:]*:/, "").trim();

  if (ruleCount === 0) {
    const empty = /^(\[\s*\]|null|~)?\s*(#.*)?$/.exec(rest);
    if (!empty) return { ok: false, message: UNSUPPORTED };
    const comment = empty[2] ? ` ${empty[2]}` : "";
    lines.splice(header, 1, `rules:${comment}`, ...ruleYaml(form));
    return { ok: true, yaml: lines.join("\n"), line: header + 2 };
  }

  if (rest !== "" && !rest.startsWith("#")) return { ok: false, message: UNSUPPORTED };
  const firstItem = lines.findIndex((line, index) => index > header && !isBlank(line) && !isComment(line));
  if (firstItem < 0 || !/^ *-( |$)/.test(lines[firstItem])) return { ok: false, message: UNSUPPORTED };
  const indent = indentOf(lines[firstItem]);

  const items: number[] = [];
  let lastContent = firstItem;
  for (let index = firstItem; index < lines.length; index++) {
    const line = lines[index];
    if (isBlank(line)) continue;
    const isItem = indentOf(line) === indent && /^ *-( |$)/.test(line);
    if (isItem) items.push(index);
    else if (isComment(line)) continue;
    else if (indentOf(line) <= indent) break;
    lastContent = index;
  }
  if (items.length !== ruleCount) return { ok: false, message: UNSUPPORTED };

  const rule = ruleYaml(form, indent);
  if (position >= items.length) {
    const spaced = items.length > 1 && isBlank(lines[items[items.length - 1] - 1] ?? "x");
    lines.splice(lastContent + 1, 0, ...(spaced ? [""] : []), ...rule);
    return { ok: true, yaml: lines.join("\n"), line: lastContent + 2 + (spaced ? 1 : 0) };
  }
  // A comment directly above a rule belongs to that rule.
  let at = items[Math.max(0, position)];
  while (at - 1 > header && isComment(lines[at - 1])) at--;
  lines.splice(at, 0, ...rule, "");
  return { ok: true, yaml: lines.join("\n"), line: at + 1 };
}

/** DENY goes first. Anything else goes below the leading DENY rules, so it does not loosen them. */
export function suggestedPosition(decision: DecisionType, rules: readonly Pick<PolicyRuleView, "decision">[]): number {
  if (decision === "DENY") return 0;
  const first = rules.findIndex((rule) => rule.decision !== "DENY");
  return first < 0 ? rules.length : first;
}
