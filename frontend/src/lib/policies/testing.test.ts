import { describe, expect, it } from "vitest";
import type { AuditLogResponse } from "@/types/api";
import { DEFAULT_RULE, resource, rule, testResult } from "./fixtures";
import { chunk, compareResult, countComparisons, dedupeSamples, generatedSamples, isCurrentRun, samplesFromActivity } from "./testing";

describe("compareResult", () => {
  it.each([
    [{ decision: "DENY" }, "stricter"],
    [{ decision: "ALLOW" }, "less-strict"],
    [{}, "same"],
    [{ comparison: "CHANGED" }, "changed"],
    [{ ruleId: "other" }, "changed"],
  ] as const)("%j is %s", (overrides, expected) => expect(compareResult(testResult(overrides))).toBe(expected));

  it("counts them", () => {
    expect(countComparisons([testResult(), testResult({ decision: "ALLOW" })])).toEqual({ "less-strict": 1, stricter: 0, changed: 0, same: 1 });
  });
});

describe("samplesFromActivity", () => {
  const row = (overrides: Partial<AuditLogResponse>) =>
    ({ action: "READ", tool: "fs", resource: "a", policyVersion: 1, authorizationReason: "ok", ...overrides }) as AuditLogResponse;

  it("keeps distinct requests that the policy decided", () => {
    expect(
      samplesFromActivity([
        row({}),
        row({}),
        row({ resource: "b" }),
        row({ resource: "no-policy", policyVersion: null }),
        row({ resource: "output:fs", authorizationReason: "Output inspection by agent" }),
        row({ resource: "mail/[REDACTED:EMAIL]" }),
      ]),
    ).toEqual([
      { action: "READ", tool: "fs", resource: "a" },
      { action: "READ", tool: "fs", resource: "b" },
    ]);
  });
});

describe("generatedSamples", () => {
  const before = { rules: [rule("keep", { actions: ["READ"] }), rule("old", { actions: ["DELETE"] })], defaultRule: DEFAULT_RULE };
  const after = {
    rules: [
      rule("keep", { actions: ["READ"] }),
      rule("new", { actions: ["WRITE"], tools: ["fs"], resource: resource({ endsWith: [".env"], glob: ["a/**/b?.txt"] }) }),
    ],
    defaultRule: DEFAULT_RULE,
  };

  it("covers every pattern of the rules that differ, first", () => {
    const { samples, complete } = generatedSamples(before, after);
    expect(samples.slice(0, 3)).toEqual([
      { action: "WRITE", tool: "fs", resource: "sample/file.env" },
      { action: "WRITE", tool: "fs", resource: "a/sample/bx.txt" },
      { action: "DELETE", tool: "any-tool", resource: "sample/file.txt" },
    ]);
    expect(complete).toBe(true);
    expect(dedupeSamples(samples)).toEqual(samples);
  });

  it("says when the limit cut it", () => {
    expect(generatedSamples(before, after, 2)).toMatchObject({ complete: false, samples: { length: 2 } });
  });
});

describe("isCurrentRun", () => {
  const run = { samples: [], response: { version: 2, activeVersion: 1, sha256: "x", results: [], invariants: [], invariantsPassed: true } };

  it("counts only for the same text and the same version in force", () => {
    expect(isCurrentRun(run, { version: 2, sha256: "x" }, 1)).toBe(true);
    expect(isCurrentRun(run, { version: 2, sha256: "edited" }, 1)).toBe(false);
    expect(isCurrentRun(run, { version: 2, sha256: "x" }, 3)).toBe(false);
    expect(isCurrentRun(undefined, { version: 2, sha256: "x" }, 1)).toBe(false);
  });
});

it("chunks", () => expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]));
