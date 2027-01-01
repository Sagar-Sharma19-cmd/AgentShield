import { describe, expect, it } from "vitest";
import { patternCovers, shadowedBy, unreachableRules, type Pattern } from "./coverage";
import { resource, rule } from "./fixtures";

const p = (text: string): Pattern => {
  const [kind, value] = text.split(":");
  return { kind: kind as Pattern["kind"], value };
};

describe("patternCovers", () => {
  it.each([
    ["contains:prod", "contains:production", true],
    ["contains:prod", "startsWith:prod/", true],
    ["contains:prod", "endsWith:.PROD", true],
    ["contains:prod", "glob:srv/prod/*.txt", true],
    ["contains:prod", "glob:srv/pr?od", false],
    ["contains:production", "contains:prod", false],
    ["startsWith:public", "startsWith:public/docs", true],
    ["startsWith:public", "contains:public", false],
    ["startsWith:public", "glob:public/*", true],
    ["startsWith:public", "glob:*public", false],
    ["endsWith:.env", "endsWith:prod.env", true],
    ["endsWith:.env", "glob:config/*.env", true],
    ["endsWith:.env", "glob:config/.env*", false],
    ["glob:**", "contains:x", true],
    ["glob:*", "contains:x", false],
    ["glob:**/secret/**", "contains:a/secret/b", true],
    ["glob:docs/**", "startsWith:docs/api", true],
    ["glob:docs/*", "startsWith:docs/api", false],
    ["glob:docs/*.md", "glob:docs/*.md", true],
    ["contains:x", "glob:**", false],
  ])("%s covers %s: %s", (outer, inner, expected) => {
    expect(patternCovers(p(outer), p(inner))).toBe(expected);
  });
});

describe("shadowedBy", () => {
  it("is null for the first rule and for a rule an earlier one only partly covers", () => {
    const rules = [rule("a", { actions: ["DELETE"] }), rule("b", { actions: ["DELETE", "WRITE"] })];
    expect(shadowedBy(rules, 0)).toBeNull();
    expect(shadowedBy(rules, 1)).toBeNull();
  });

  it("finds a rule whose actions, tools and resources an earlier rule includes", () => {
    const rules = [
      rule("all-deletes", { actions: ["DELETE"] }),
      rule("tmp-deletes", { actions: ["DELETE"], tools: ["filesystem"], resource: resource({ startsWith: ["tmp/"] }) }),
    ];
    expect(shadowedBy(rules, 1)).toEqual(["all-deletes"]);
  });

  it("combines several earlier rules, and needs every one of them", () => {
    const rules = [
      rule("reads", { actions: ["READ"] }),
      rule("rest", { actions: ["WRITE", "DELETE", "EXECUTE", "EXTERNAL_REQUEST"] }),
      rule("any"),
    ];
    expect(shadowedBy(rules, 2)).toEqual(["reads", "rest"]);
    expect(shadowedBy([rules[0], rules[2]], 1)).toBeNull();
  });

  it("does not treat one tool as any tool, and compares tool names exactly", () => {
    expect(shadowedBy([rule("fs", { tools: ["filesystem"] }), rule("any")], 1)).toBeNull();
    expect(shadowedBy([rule("fs", { tools: ["filesystem"] }), rule("b", { tools: ["Filesystem"] })], 1)).toBeNull();
    expect(shadowedBy([rule("any"), rule("fs", { tools: ["filesystem"] })], 1)).toEqual(["any"]);
  });

  it("treats a rule's patterns as alternatives: one reachable pattern keeps it reachable", () => {
    const first = rule("env", { resource: resource({ endsWith: [".env"] }) });
    expect(shadowedBy([first, rule("b", { resource: resource({ endsWith: ["x.env", ".pem"] }) })], 1)).toBeNull();
    expect(shadowedBy([first, rule("b", { resource: resource({ endsWith: ["x.env"] }) })], 1)).toEqual(["env"]);
  });

  it("lists every unreachable rule", () => {
    expect([...unreachableRules([rule("a"), rule("b"), rule("c")])]).toEqual([
      ["b", ["a"]],
      ["c", ["a"]],
    ]);
  });
});
