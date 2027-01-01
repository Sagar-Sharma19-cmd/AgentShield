import { describe, expect, it } from "vitest";
import { diffLines, diffRules, foldDiff } from "./diff";
import { DEFAULT_RULE, rule } from "./fixtures";

const text = (lines: ReturnType<typeof diffLines>) =>
  lines.map((line) => `${{ same: " ", added: "+", removed: "-" }[line.kind]}${line.oldLine ?? "."}:${line.newLine ?? "."} ${line.text}`);

describe("diffLines", () => {
  it("marks added, removed and unchanged lines with their numbers", () => {
    expect(text(diffLines("a\nb\nc\n", "a\nx\nc\nd\n"))).toEqual([" 1:1 a", "-2:. b", "+.:2 x", " 3:3 c", "+.:4 d"]);
  });

  it("keeps the longest common part", () => {
    expect(text(diffLines("1\n2\n3\n4", "0\n2\n4\n5"))).toEqual(["-1:. 1", "+.:1 0", " 2:2 2", "-3:. 3", " 4:3 4", "+.:4 5"]);
  });

  it("ignores line-ending style and finds no change in equal text", () => {
    expect(diffLines("a\r\nb\r\n", "a\nb\n").every((line) => line.kind === "same")).toBe(true);
  });

  it("rebuilds both texts, also above the size where lines are no longer matched", () => {
    const a = Array.from({ length: 2500 }, (_, i) => `a${i}`);
    const b = Array.from({ length: 2500 }, (_, i) => (i % 2 ? `a${i}` : `b${i}`));
    const lines = diffLines(a.join("\n"), b.join("\n"));
    expect(lines.filter((line) => line.kind !== "added").map((line) => line.text)).toEqual(a);
    expect(lines.filter((line) => line.kind !== "removed").map((line) => line.text)).toEqual(b);
  });
});

describe("foldDiff", () => {
  it("is empty without changes", () => expect(foldDiff(diffLines("a", "a"))).toEqual([]));

  it("folds unchanged stretches and says how many lines they have", () => {
    const old = Array.from({ length: 20 }, (_, i) => `l${i}`);
    const next = [...old];
    next[10] = "new";
    const blocks = foldDiff(diffLines(old.join("\n"), next.join("\n")), 2);
    expect(blocks.map((block) => (block.kind === "skipped" ? block.count : block.lines.length))).toEqual([8, 6, 7]);
  });
});

describe("diffRules", () => {
  const set = (...rules: ReturnType<typeof rule>[]) => ({ rules, defaultRule: DEFAULT_RULE });

  it("finds added, removed and changed rules", () => {
    const changes = diffRules(set(rule("a"), rule("b")), set(rule("b", { decision: "DENY", riskScore: 90 }), rule("c")));
    expect(changes).toMatchObject([
      { kind: "removed", rule: { id: "a" }, position: 1 },
      { kind: "changed", id: "b", fields: [{ field: "Decision", from: "REVIEW", to: "DENY" }, { field: "Score", from: "60", to: "90" }] },
      { kind: "added", rule: { id: "c" }, position: 2 },
    ]);
  });

  it("reports only the rule that moved, not the ones it passed", () => {
    expect(diffRules(set(rule("a"), rule("b"), rule("c")), set(rule("c"), rule("a"), rule("b")))).toEqual([
      { kind: "moved", id: "c", from: 3, to: 1 },
    ]);
    expect(diffRules(set(rule("a")), set(rule("new"), rule("a"))).map((change) => change.kind)).toEqual(["added"]);
  });

  it("includes the default decision", () => {
    expect(diffRules(set(), { rules: [], defaultRule: { ...DEFAULT_RULE, decision: "REVIEW" } })).toMatchObject([
      { kind: "changed", id: "default" },
    ]);
  });
});
