/** Text and rule differences between two policy versions. Pure; tested in diff.test.ts. */
import { patternsOf } from "@/lib/policies/coverage";
import type { PolicyRuleView } from "@/types/api";

export interface DiffLine {
  kind: "same" | "added" | "removed";
  text: string;
  /** 1-based line numbers; null on the side that does not have the line. */
  oldLine: number | null;
  newLine: number | null;
}

/** Above this many compared pairs the changed middle part is shown as one replaced block instead of matched. */
const MAX_CELLS = 4_000_000;

/** For a[i..] and b[j..]: the length of the longest common subsequence, as a flat (n+1) x (m+1) table. */
function lcsTable<T>(a: readonly T[], b: readonly T[]): Uint32Array {
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  return table;
}

const splitLines = (text: string) => text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");

export function diffLines(oldText: string, newText: string): DiffLine[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const lines: DiffLine[] = [];
  const same = (i: number, j: number) => lines.push({ kind: "same", text: a[i], oldLine: i + 1, newLine: j + 1 });
  const removed = (i: number) => lines.push({ kind: "removed", text: a[i], oldLine: i + 1, newLine: null });
  const added = (j: number) => lines.push({ kind: "added", text: b[j], oldLine: null, newLine: j + 1 });

  for (let i = 0; i < start; i++) same(i, i);
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  let i = 0;
  let j = 0;
  if (midA.length * midB.length <= MAX_CELLS) {
    const table = lcsTable(midA, midB);
    const width = midB.length + 1;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) same(start + i++, start + j++);
      else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) removed(start + i++);
      else added(start + j++);
    }
  }
  while (i < midA.length) removed(start + i++);
  while (j < midB.length) added(start + j++);
  for (let k = 0; endA + k < a.length; k++) same(endA + k, endB + k);
  return lines;
}

export type DiffBlock = { kind: "lines"; lines: DiffLine[] } | { kind: "skipped"; count: number };

/** Long unchanged stretches are folded to `context` lines around each change. Empty when nothing changed. */
export function foldDiff(lines: readonly DiffLine[], context = 3): DiffBlock[] {
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, index) => {
    if (line.kind === "same") return;
    for (let k = Math.max(0, index - context); k <= Math.min(lines.length - 1, index + context); k++) keep[k] = true;
  });
  if (!keep.includes(true)) return [];
  const blocks: DiffBlock[] = [];
  lines.forEach((line, index) => {
    const last = blocks[blocks.length - 1];
    if (keep[index]) {
      if (last?.kind === "lines") last.lines.push(line);
      else blocks.push({ kind: "lines", lines: [line] });
    } else if (last?.kind === "skipped") last.count++;
    else blocks.push({ kind: "skipped", count: 1 });
  });
  return blocks;
}

export interface RuleFieldChange {
  field: string;
  from: string;
  to: string;
}

export type RuleChange =
  | { kind: "added"; rule: PolicyRuleView; position: number }
  | { kind: "removed"; rule: PolicyRuleView; position: number }
  | { kind: "changed"; id: string; fields: RuleFieldChange[] }
  | { kind: "moved"; id: string; from: number; to: number };

function fieldValues(rule: PolicyRuleView): [string, string][] {
  const patterns = patternsOf(rule);
  return [
    ["Decision", rule.decision],
    ["Actions", rule.actions?.join(", ") ?? "any"],
    ["Tools", rule.tools?.join(", ") ?? "any"],
    ["Resource", patterns === null ? "any" : patterns.map((p) => `${p.kind} ${p.value}`).join(", ")],
    ["Score", String(rule.riskScore)],
    ["Sensitivity", rule.resourceSensitivity],
    ["Reason", rule.reason],
    ["Description", rule.description ?? "none"],
  ];
}

function changedFields(from: PolicyRuleView, to: PolicyRuleView): RuleFieldChange[] {
  const after = fieldValues(to);
  return fieldValues(from)
    .map(([field, value], index) => ({ field, from: value, to: after[index][1] }))
    .filter((change) => change.from !== change.to);
}

export interface RuleSet {
  rules: readonly PolicyRuleView[];
  defaultRule: PolicyRuleView;
}

/** What differs, rule by rule (matched by id). Positions are 1-based. Only rules that really changed order are "moved". */
export function diffRules(before: RuleSet, after: RuleSet): RuleChange[] {
  const oldById = new Map(before.rules.map((rule, index) => [rule.id, { rule, position: index + 1 }]));
  const newById = new Map(after.rules.map((rule, index) => [rule.id, { rule, position: index + 1 }]));
  const changes: RuleChange[] = [];

  before.rules.forEach((rule, index) => {
    if (!newById.has(rule.id)) changes.push({ kind: "removed", rule, position: index + 1 });
  });
  after.rules.forEach((rule, index) => {
    const old = oldById.get(rule.id);
    if (!old) {
      changes.push({ kind: "added", rule, position: index + 1 });
      return;
    }
    const fields = changedFields(old.rule, rule);
    if (fields.length > 0) changes.push({ kind: "changed", id: rule.id, fields });
  });

  const oldIds = before.rules.map((rule) => rule.id).filter((id) => newById.has(id));
  const newIds = after.rules.map((rule) => rule.id).filter((id) => oldById.has(id));
  const table = lcsTable(oldIds, newIds);
  const width = newIds.length + 1;
  const stayed = new Set<string>();
  for (let i = 0, j = 0; i < oldIds.length && j < newIds.length; ) {
    if (oldIds[i] === newIds[j]) {
      stayed.add(oldIds[i]);
      i++;
      j++;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++;
    else j++;
  }
  for (const id of newIds) {
    if (!stayed.has(id)) changes.push({ kind: "moved", id, from: oldById.get(id)!.position, to: newById.get(id)!.position });
  }

  const defaults = changedFields(before.defaultRule, after.defaultRule);
  if (defaults.length > 0) changes.push({ kind: "changed", id: "default", fields: defaults });
  return changes;
}
