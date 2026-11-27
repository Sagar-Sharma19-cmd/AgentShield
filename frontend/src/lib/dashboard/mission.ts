/**
 * Presentation helpers for the Overview "mission control" visuals. They only reshape data the page already
 * has (the recent-evaluations sample and the funnel computed from it); they never fetch. Tested in
 * mission.test.ts.
 */
import type { FunnelStage } from "@/lib/checkpoint/gates";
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

export interface SankeyLayout {
  /** Closed path of the surviving band. */
  band: string;
  /** Centre line of the band, for flowing particles. */
  spine: string;
  /** Per stage: x of its column, and the band's height there. */
  columns: { x: number; height: number }[];
  /** Per stage after the first: the requests dropped there, and a path that peels down from the band. */
  drops: { index: number; count: number; path: string; width: number; x: number }[];
}

/**
 * A Sankey-style funnel: the band's top edge stays level and it narrows from below at each stage, in proportion
 * to the share still passing. Requests dropped at a stage peel off downward from the band's lower edge.
 */
export function sankeyLayout(stages: readonly FunnelStage[], width = 1000, bandMax = 120, top = 16, floor = 210): SankeyLayout {
  const margin = 24;
  const gap = stages.length > 1 ? (width - margin * 2) / (stages.length - 1) : 0;
  const columns = stages.map((stage, index) => ({ x: margin + index * gap, height: Math.max(2, stage.share * bandMax) }));
  const bottom = (index: number) => top + columns[index].height;

  let lower = `L ${columns.at(-1)!.x} ${bottom(columns.length - 1)}`;
  for (let index = columns.length - 1; index > 0; index -= 1) {
    const from = columns[index];
    const to = columns[index - 1];
    const mid = (from.x + to.x) / 2;
    lower += ` C ${mid} ${bottom(index)}, ${mid} ${bottom(index - 1)}, ${to.x} ${bottom(index - 1)}`;
  }
  const band = `M ${columns[0].x} ${top} L ${columns.at(-1)!.x} ${top} ${lower} Z`;

  let spine = `M ${columns[0].x} ${top + columns[0].height / 2}`;
  for (let index = 1; index < columns.length; index += 1) {
    const from = columns[index - 1];
    const to = columns[index];
    const mid = (from.x + to.x) / 2;
    spine += ` C ${mid} ${top + from.height / 2}, ${mid} ${top + to.height / 2}, ${to.x} ${top + to.height / 2}`;
  }

  const drops = stages.slice(1).flatMap((stage, offset) => {
    const index = offset + 1;
    const count = stages[index - 1].count - stage.count;
    if (count <= 0) return [];
    const thickness = Math.max(2, columns[index - 1].height - columns[index].height);
    const startX = columns[index - 1].x + gap * 0.18;
    const startY = top + columns[index].height + thickness / 2;
    const endX = startX + gap * 0.5;
    const path = `M ${startX} ${startY} C ${startX + gap * 0.3} ${startY}, ${endX} ${startY + 20}, ${endX} ${floor}`;
    return [{ index, count, path, width: thickness, x: endX }];
  });

  return { band, spine, columns, drops };
}
