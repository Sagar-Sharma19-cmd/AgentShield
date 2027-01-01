import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { insertRule, ruleFromForm, ruleYaml, suggestedPosition, validateRuleForm, type RuleForm } from "./add-rule";
import { rule } from "./fixtures";

const form = (overrides: Partial<RuleForm> = {}): RuleForm => ({
  id: "deny-backups",
  description: "Backups stay.",
  actions: ["DELETE"],
  tools: [],
  patterns: [{ kind: "startsWith", value: "backups/" }],
  decision: "DENY",
  riskScore: "90",
  resourceSensitivity: "CRITICAL",
  reason: "Backups are never deleted.",
  ...overrides,
});

const POLICY = `description: Test
rules:
  # First one.
  - id: one
    decision: DENY

  # About two,
  # on two lines.
  - id: two
    match:
      resource:
        contains:
          - a
          - b
    decision: ALLOW

default:
  decision: DENY
`;

function inserted(yaml: string, position: number, count: number, overrides: Partial<RuleForm> = {}) {
  const result = insertRule(yaml, form(overrides), position, count);
  if (!result.ok) throw new Error(result.message);
  return result;
}

const idsIn = (yaml: string) => [...yaml.matchAll(/^ *- id: "?([a-z0-9-]+)/gm)].map((match) => match[1]);

describe("ruleYaml", () => {
  it("writes every required key", () => {
    expect(ruleYaml(form({ tools: ["filesystem"] })).join("\n")).toBe(`  - id: "deny-backups"
    description: "Backups stay."
    match:
      actions: [DELETE]
      tools: ["filesystem"]
      resource:
        startsWith: ["backups/"]
    decision: DENY
    riskScore: 90
    resourceSensitivity: CRITICAL
    reason: "Backups are never deleted."`);
  });

  it("matches anything with an empty match", () => {
    expect(ruleYaml(form({ actions: [], patterns: [] }))).toContain("    match: {}");
  });

  it("keeps typed text inside its quotes, so it cannot add keys or rules", () => {
    const text = ruleYaml(form({ reason: 'x"\ndecision: ALLOW\n# y\u2028z\u0085' }));
    expect(text).toHaveLength(10);
    expect(text[9]).toBe('    reason: "x\\"\\ndecision: ALLOW\\n# y\\u2028z\\u0085"');
  });
});

describe("insertRule", () => {
  it("inserts first, above the comment that belongs to the next rule", () => {
    const result = inserted(POLICY, 0, 2);
    expect(idsIn(result.yaml)).toEqual(["deny-backups", "one", "two"]);
    expect(result.line).toBe(3);
    expect(result.yaml.split("\n")[2]).toBe('  - id: "deny-backups"');
    expect(result.yaml).toContain("\n\n  # First one.\n  - id: one");
  });

  it("inserts between rules and keeps the rest of the text", () => {
    const result = inserted(POLICY, 1, 2);
    expect(idsIn(result.yaml)).toEqual(["one", "deny-backups", "two"]);
    expect(result.yaml).toContain("  # About two,\n  # on two lines.\n  - id: two");
    const rest = result.yaml.split("\n");
    rest.splice(result.line - 1, ruleYaml(form()).length + 1);
    expect(rest.join("\n")).toBe(POLICY);
  });

  it("inserts last, before the default", () => {
    const result = inserted(POLICY, 2, 2);
    expect(idsIn(result.yaml)).toEqual(["one", "two", "deny-backups"]);
    expect(result.yaml.indexOf("deny-backups")).toBeLessThan(result.yaml.indexOf("default:"));
    expect(result.yaml.split("\n")[result.line - 1]).toBe('  - id: "deny-backups"');
  });

  it("supports lists that are not indented, and Windows line endings", () => {
    const result = inserted("rules:\r\n- id: one\r\n  decision: DENY\r\ndefault:\r\n  decision: DENY\r\n", 1, 1);
    expect(result.yaml).toContain("  decision: DENY\n- id: \"deny-backups\"\n  description:");
    expect(result.yaml).not.toContain("\r");
  });

  it("fills an empty list", () => {
    for (const empty of ["rules: []", "rules:", "rules: [] # none yet"]) {
      const result = inserted(`${empty}\ndefault:\n  decision: DENY\n`, 0, 0);
      expect(idsIn(result.yaml)).toEqual(["deny-backups"]);
      expect(result.line).toBe(2);
    }
  });

  it("refuses instead of guessing: flow style, no list, or a count that does not match the server's", () => {
    expect(insertRule("rules: [{id: one}]\n", form(), 0, 1).ok).toBe(false);
    expect(insertRule("default: {}\n", form(), 0, 0).ok).toBe(false);
    expect(insertRule(POLICY, form(), 0, 3).ok).toBe(false);
  });

  it("works at every position of the bundled default policy", () => {
    const bundled = readFileSync(new URL("../../../../backend/src/main/resources/policies/default-policy.yaml", import.meta.url), "utf8");
    const ids = idsIn(bundled);
    expect(ids).toHaveLength(11);
    for (let position = 0; position <= ids.length; position++) {
      const expected = [...ids];
      expected.splice(position, 0, "deny-backups");
      expect(idsIn(inserted(bundled, position, ids.length).yaml)).toEqual(expected);
    }
  });
});

describe("validateRuleForm", () => {
  it("accepts a complete form", () => expect(validateRuleForm(form(), ["other"])).toEqual({}));

  it.each([
    [{ id: "" }, "id"],
    [{ id: "Deny Backups" }, "id"],
    [{ id: "default" }, "id"],
    [{ id: "taken" }, "id"],
    [{ reason: " " }, "reason"],
    [{ description: "" }, "description"],
    [{ riskScore: "101" }, "riskScore"],
    [{ riskScore: "1.5" }, "riskScore"],
    [{ patterns: [{ kind: "contains", value: " " }] }, "patterns"],
    [{ patterns: [{ kind: "glob", value: "x".repeat(257) }] }, "patterns"],
  ] as [Partial<RuleForm>, string][])("reports %j", (overrides, field) => {
    expect(Object.keys(validateRuleForm(form(overrides), ["taken"]))).toEqual([field]);
  });
});

describe("ruleFromForm and suggestedPosition", () => {
  it("reads empty fields as any, and lower-cases patterns", () => {
    const parsed = ruleFromForm(form({ actions: [], tools: [], patterns: [{ kind: "contains", value: "PROD" }] }));
    expect(parsed).toMatchObject({ actions: null, tools: null, resource: { contains: ["prod"] } });
    expect(ruleFromForm(form({ patterns: [] })).resource).toBeNull();
  });

  it("puts DENY first and other rules below the leading DENY rules", () => {
    const rules = [rule("a", { decision: "DENY" }), rule("b", { decision: "DENY" }), rule("c"), rule("d", { decision: "DENY" })];
    expect(suggestedPosition("DENY", rules)).toBe(0);
    expect(suggestedPosition("ALLOW", rules)).toBe(2);
    expect(suggestedPosition("REVIEW", rules.slice(0, 2))).toBe(2);
  });
});
