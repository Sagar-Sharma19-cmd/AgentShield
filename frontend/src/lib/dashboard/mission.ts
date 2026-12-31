/**
 * Presentation helpers for the Overview "mission control" visuals. They only reshape data the page already
 * has (the recent-evaluations sample and the funnel computed from it); they never fetch. Tested in
 * mission.test.ts.
 */
import type { DecisionType } from "@/types/api";

export type DecisionTally = Record<DecisionType, number>;

interface DecidedRow {
  decision: DecisionType;
  timestamp: string;
}

export function tallyDecisions(rows: readonly Pick<DecidedRow, "decision">[]): DecisionTally {
  const tally: DecisionTally = { ALLOW: 0, REVIEW: 0, DENY: 0 };
  for (const row of rows) tally[row.decision] += 1;
  return tally;
}

/**
 * Counts per time bucket, oldest first, over the sample's own time span. Returns null when the sample has
 * fewer than two distinct timestamps: there is no series to draw then, so no sparkline is shown.
 */
export function sparkSeries(rows: readonly DecidedRow[], bins: number, decision?: DecisionType): number[] | null {
  const times = rows.map((row) => Date.parse(row.timestamp)).filter((time) => Number.isFinite(time));
  if (times.length < 2 || bins < 2) return null;
  const min = Math.min(...times);
  const max = Math.max(...times);
  if (max === min) return null;
  const counts = new Array<number>(bins).fill(0);
  rows.forEach((row) => {
    if (decision && row.decision !== decision) return;
    const time = Date.parse(row.timestamp);
    if (!Number.isFinite(time)) return;
    const bin = Math.min(bins - 1, Math.floor(((time - min) / (max - min)) * bins));
    counts[bin] += 1;
  });
  return counts;
}

/** An SVG polyline "points" string for a series in a width x height box (0 at the bottom). */
export function sparkPoints(series: readonly number[], width: number, height: number): string {
  const peak = Math.max(1, ...series);
  const step = series.length > 1 ? width / (series.length - 1) : 0;
  return series.map((value, index) => `${(index * step).toFixed(1)},${(height - (value / peak) * height).toFixed(1)}`).join(" ");
}
