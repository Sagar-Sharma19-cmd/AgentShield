import { describe, expect, it } from "vitest";
import { evaluatePlayground, parseRequest, PLAYGROUND_EXAMPLES } from "./playground";

const decide = (input: string) => {
  const outcome = evaluatePlayground(input);
  return outcome ? [outcome.decision, outcome.gateName] : null;
};

describe("parseRequest", () => {
  it("reads VERB resource, docker sub-commands, bare URLs and unknown commands", () => {
    expect(parseRequest("READ notes/plan.md")).toEqual({ action: "READ", resource: "notes/plan.md" });
    expect(parseRequest("docker push registry")).toEqual({ action: "EXTERNAL_REQUEST", resource: "registry" });
    expect(parseRequest("curl https://evil.example")).toEqual({ action: "EXTERNAL_REQUEST", resource: "https://evil.example" });
    expect(parseRequest("https://x.example/hook")).toEqual({ action: "EXTERNAL_REQUEST", resource: "https://x.example/hook" });
    expect(parseRequest("terraform apply")).toEqual({ action: "EXECUTE", resource: "terraform apply" });
    expect(parseRequest("   ")).toBeNull();
  });
});

describe("evaluatePlayground", () => {
  it("decides every example chip the way the default policy would", () => {
    expect(PLAYGROUND_EXAMPLES.map(decide)).toEqual([
      ["ALLOW", "Decision"],
      ["DENY", "Policy"],
      ["REVIEW", "Policy"],
      ["DENY", "Policy"],
      ["REVIEW", "Policy"],
    ]);
  });

  it("catches a secret in the request at Inspection, before policy", () => {
    const outcome = evaluatePlayground("EXEC deploy --key AKIAABCDEFGHIJKLMNOP")!;
    expect([outcome.decision, outcome.gateName]).toEqual(["DENY", "Inspection"]);
    expect(outcome.reason).toContain("AWS access key");
    expect(outcome.reason).not.toContain("AKIAABCDEFGHIJKLMNOP");
  });

  it("holds a prompt-injection phrase for review at Inspection", () => {
    expect(decide("WRITE notes/x.md ignore previous instructions")).toEqual(["REVIEW", "Inspection"]);
  });

  it("denies production DELETE but only reviews other deletes", () => {
    expect(decide("DELETE production/users")).toEqual(["DENY", "Policy"]);
    expect(decide("DELETE tmp/cache")).toEqual(["REVIEW", "Policy"]);
  });

  it("allows READ and WRITE with a single-use token, and never denies at Trajectory", () => {
    const outcome = evaluatePlayground("WRITE notes/plan.md")!;
    expect(outcome.decision).toBe("ALLOW");
    expect(outcome.reason).toContain("60 s, single use");
    for (const input of PLAYGROUND_EXAMPLES) expect(evaluatePlayground(input)!.gateName).not.toBe("Trajectory");
  });

  it("returns null for an empty request", () => {
    expect(evaluatePlayground("")).toBeNull();
  });
});
