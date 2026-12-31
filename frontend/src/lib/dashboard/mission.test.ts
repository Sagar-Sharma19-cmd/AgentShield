import { describe, expect, it } from "vitest";
import { sparkPoints, sparkSeries, tallyDecisions } from "./mission";

const row = (decision: "ALLOW" | "REVIEW" | "DENY", timestamp: string) => ({ decision, timestamp });

describe("tallyDecisions", () => {
  it("counts each decision, zero when absent", () => {
    expect(tallyDecisions([row("ALLOW", "x"), row("DENY", "x"), row("ALLOW", "x")])).toEqual({ ALLOW: 2, REVIEW: 0, DENY: 1 });
    expect(tallyDecisions([])).toEqual({ ALLOW: 0, REVIEW: 0, DENY: 0 });
  });
});

describe("sparkSeries", () => {
  const rows = [
    row("ALLOW", "2026-11-27T10:00:00Z"),
    row("DENY", "2026-11-27T10:00:30Z"),
    row("ALLOW", "2026-11-27T10:01:00Z"),
    row("ALLOW", "2026-11-27T10:02:00Z"),
  ];

  it("buckets the sample over its own time span, oldest first", () => {
    expect(sparkSeries(rows, 4)).toEqual([1, 1, 1, 1]);
    expect(sparkSeries(rows, 4, "ALLOW")).toEqual([1, 0, 1, 1]);
  });

  it("returns null when there is no series to draw", () => {
    expect(sparkSeries([], 4)).toBeNull();
    expect(sparkSeries([rows[0]], 4)).toBeNull();
    expect(sparkSeries([rows[0], rows[0]], 4)).toBeNull();
  });

  it("maps a series into an SVG box with 0 at the bottom", () => {
    expect(sparkPoints([0, 2], 10, 4)).toBe("0.0,4.0 10.0,0.0");
  });
});
