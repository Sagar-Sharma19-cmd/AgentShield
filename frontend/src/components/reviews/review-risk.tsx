import { TriangleAlert } from "lucide-react";
import { RiskTierBadge } from "@/components/security/risk-tier-badge";
import { SCORE_SOURCE_LABELS, findingsText, headlineText, reviewRisk } from "@/lib/reviews/scores";
import { cn } from "@/lib/utils";
import type { ReviewRequestResponse } from "@/types/api";

/** Tier, headline score and where it comes from. Content findings have no score, so they are named next to the tier. */
export function ReviewRiskSummary({
  review,
  showScore = true,
  compact = false,
}: {
  review: ReviewRequestResponse;
  showScore?: boolean;
  compact?: boolean;
}) {
  const risk = reviewRisk(review);
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-y-1", compact ? "gap-x-2 text-xs" : "gap-x-3 text-sm")}>
      <RiskTierBadge tier={risk.tier} className={compact ? "h-5 px-1.5 text-[0.6875rem]" : undefined} />
      {risk.findings > 0 ? (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-warning-text">
          <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          {findingsText(risk.findings)}
        </span>
      ) : null}
      {showScore ? (
        <>
          <span className="font-mono tabular-nums">
            <span className="sr-only">Risk score </span>
            {risk.score}
            <span className="text-muted-foreground">/100</span>
          </span>
          {compact ? null : <span className="text-xs text-muted-foreground">{headlineText(risk.sources)}</span>}
        </>
      ) : null}
    </span>
  );
}

/** The three separate scores, which one is the headline, and the session history reasons. Explains; decides nothing. */
export function ReviewRiskBreakdown({ review }: { review: ReviewRequestResponse }) {
  const risk = reviewRisk(review);
  return (
    <section aria-labelledby="review-risk-heading" className="flex flex-col gap-3">
      <h3 id="review-risk-heading" className="text-sm font-medium">
        Where the risk score comes from
      </h3>
      <dl className="flex flex-col divide-y divide-border rounded-md border border-border text-sm">
        {risk.rows.map((row) => (
          <div key={row.source} className="flex flex-col gap-1.5 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <dt className={row.headline ? "font-medium" : undefined}>
                {SCORE_SOURCE_LABELS[row.source]}
                {row.headline ? (
                  <span className="ml-2 rounded-md border px-1.5 py-0.5 text-xs font-medium">Headline score</span>
                ) : null}
              </dt>
              <dd className="font-mono tabular-nums">
                {row.score === null ? (
                  <span className="font-sans text-muted-foreground">{row.note}</span>
                ) : (
                  <>
                    {row.score}
                    <span className="text-muted-foreground">/100</span>
                  </>
                )}
              </dd>
            </div>
            {row.score !== null && row.note ? <dd className="text-xs text-muted-foreground">{row.note}</dd> : null}
            {row.source === "SESSION_HISTORY" && risk.sessionReasons.length > 0 ? (
              <dd>
                <ul className="flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-muted-foreground">
                  {risk.sessionReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </dd>
            ) : null}
          </div>
        ))}
      </dl>
      <p className="text-xs leading-relaxed text-muted-foreground">
        The headline is the highest of the three. Session history depends on what the agent did before, so the same action
        can score differently in another session.
        {risk.findings > 0 ? " Content findings have no score of their own; they are listed below." : null}
      </p>
    </section>
  );
}
