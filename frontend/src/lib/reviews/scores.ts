/**
 * Explains a review's risk score: the three separate scores, which one the headline number comes from, and the session
 * history reasons in plain words. Display only; nothing here changes a decision. Pure; tested in scores.test.ts.
 *
 * The review's stored riskScore is the higher of the Risk Engine and session history scores. It leaves out the policy
 * score, so a request the policy holds at 60 could show as "25 Low". The headline is therefore the highest of all three,
 * the same effective score that Activity shows.
 */
import { riskTierForScore } from "@/lib/checkpoint/gates";
import { RISK_TIERS, parseTrajectoryReason, parseTrajectoryScore } from "@/lib/trajectory/model";
import type { ReviewRequestResponse, RiskTier } from "@/types/api";

export type ScoreSource = "POLICY" | "RISK_ENGINE" | "SESSION_HISTORY";

export const SCORE_SOURCE_LABELS: Record<ScoreSource, string> = {
  POLICY: "Policy",
  RISK_ENGINE: "Risk engine",
  SESSION_HISTORY: "Session history",
};

export interface ScoreRow {
  source: ScoreSource;
  /** Null when the score is not known; `note` then says why. Never shown as 0. */
  score: number | null;
  /** True when the headline number is this score. */
  headline: boolean;
  note: string | null;
}

export interface ReviewRisk {
  score: number;
  tier: RiskTier;
  /** The scores equal to the headline number, usually one. */
  sources: ScoreSource[];
  rows: ScoreRow[];
  /** Why the session history score is what it is, in plain words. Empty when nothing was found or it did not run. */
  sessionReasons: string[];
  /** Content findings. They have no score, so they are always named next to the tier. */
  findings: number;
}

type ScoredReview = Pick<
  ReviewRequestResponse,
  | "riskScore"
  | "riskTier"
  | "trajectoryScore"
  | "trajectoryReason"
  | "policyScore"
  | "riskEngineScore"
  | "riskEngineAvailable"
  | "inspectionFindings"
>;

export function reviewRisk(review: ScoredReview): ReviewRisk {
  const policy = review.policyScore ?? null;
  const session = parseTrajectoryScore(review.trajectoryScore);
  // Without a recorded engine score: the stored value is the higher of the two, so it is the engine's unless it equals
  // the session history score.
  const engine = review.riskEngineScore ?? (session === null || review.riskScore > session ? review.riskScore : null);

  const known = [policy, engine, session].filter((score): score is number => score !== null);
  const score = Math.max(review.riskScore, ...known);
  const row = (source: ScoreSource, value: number | null, note: string | null): ScoreRow => ({
    source,
    score: value,
    headline: value === score,
    note,
  });
  const rows = [
    row("POLICY", policy, policy === null ? "Not recorded" : null),
    row(
      "RISK_ENGINE",
      engine,
      engine === null ? "Not recorded" : review.riskEngineAvailable === false ? "Did not respond. This is the fail-safe value." : null,
    ),
    row("SESSION_HISTORY", session, session === null ? "Not evaluated" : null),
  ];

  return {
    score,
    tier: higherTier(review.riskTier, riskTierForScore(score)),
    sources: rows.filter((item) => item.headline).map((item) => item.source),
    rows,
    sessionReasons: session ? sessionReasons(review.trajectoryReason) : [],
    findings: review.inspectionFindings?.length ?? 0,
  };
}

function higherTier(a: RiskTier, b: RiskTier): RiskTier {
  return RISK_TIERS.indexOf(a) >= RISK_TIERS.indexOf(b) ? a : b;
}

/** "From policy", "From policy and session history". */
export function headlineText(sources: ScoreSource[]): string {
  return `From ${sources.map((source) => SCORE_SOURCE_LABELS[source].toLowerCase()).join(" and ")}`;
}

export function findingsText(count: number): string {
  return `${count} content finding${count === 1 ? "" : "s"}`;
}

/** The sentences TrajectoryEvaluator writes, and what each means to a person who does not know the system. */
const PLAIN: [RegExp, (match: RegExpMatchArray) => string][] = [
  [
    /An outbound request follows an earlier read of a sensitive or critical resource in this session\./,
    () =>
      "Earlier in this session the agent read something sensitive, or got tool output with suspicious content such as injected instructions. This request would now send data outside.",
  ],
  [
    /(DELETE|EXECUTE|EXTERNAL_REQUEST) follows only READ or WRITE actions earlier in this session\./,
    (match) =>
      `Until now the agent only read and wrote in this session. This is its first ${
        { DELETE: "delete", EXECUTE: "command", EXTERNAL_REQUEST: "outbound request" }[match[1]]
      }.`,
  ],
  [
    /(\d+) of the last (\d+) requests in this session were denied\./,
    (match) => `${match[1]} of the agent's last ${match[2]} requests in this session were denied.`,
  ],
  [
    /(\d+) distinct tools were used in this session's recent requests, including this one\./,
    (match) => `The agent used ${match[1]} different tools in a short part of this session.`,
  ],
  [
    /(\d+) requests in this session arrived within the last (\d+) seconds\./,
    (match) => `The agent sent ${match[1]} requests in the ${match[2]} seconds before this one.`,
  ],
];

/** Plain sentences for the recorded reason. Text that is not recognised is kept as recorded, never dropped. */
export function sessionReasons(recorded: unknown): string[] {
  const reason = parseTrajectoryReason(recorded);
  if (reason === null) return [];
  let rest = reason.replace(/^(LOW|MEDIUM|HIGH|CRITICAL) trajectory risk:\s*/, "");
  const reasons: string[] = [];
  for (const [pattern, plain] of PLAIN) {
    const match = rest.match(pattern);
    if (match) {
      reasons.push(plain(match));
      rest = rest.replace(match[0], " ");
    }
  }
  rest = rest.replace(/\s+/g, " ").trim();
  return rest ? [...reasons, rest] : reasons;
}
