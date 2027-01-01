"use client";

import { useId, useState } from "react";
import { Check, Timer, UserRound, X } from "lucide-react";
import { RoleGate } from "@/components/auth/role-gate";
import { ReviewContentPreview } from "@/components/reviews/content-preview";
import { useNow } from "@/components/reviews/use-review-clock";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAdminKey } from "@/lib/auth/admin-key";
import { formatCountdown, secondsLeft, stepDecisionMode } from "@/lib/pipeline/live";
import type { RunReview, RunStep } from "@/lib/pipeline/runs";
import { useStepDecision } from "@/lib/queries/reviews";
import { loadReviewerName, saveReviewerName } from "@/lib/reviews/reviewer-name";
import { buildDecisionBody, NOTE_MAX, REVIEWER_MAX, type DecisionFieldErrors } from "@/lib/reviews/model";
import { cn } from "@/lib/utils";
import type { ReviewStatus } from "@/types/api";

/** Countdown to a review's expiry, re-rendered every second. The exact time is in the title and screen-reader text. */
export function ReviewCountdown({ review }: { review: Pick<RunReview, "expiresAt"> }) {
  const now = useNow(1000);
  const left = secondsLeft(review, now);
  if (left === null) return null;
  const urgent = left < 120;
  return (
    <span
      className={cn("inline-flex items-center gap-1 font-mono text-[0.6875rem] tabular-nums", urgent ? "font-medium text-warning-text" : "text-muted-foreground")}
      title={`Expires at ${new Date(review.expiresAt).toLocaleTimeString()}`}
    >
      <Timer aria-hidden="true" className="size-3.5 shrink-0" />
      <span aria-hidden="true">{formatCountdown(left)} left</span>
      <span className="sr-only">Review expires in {Math.ceil(left / 60)} minutes</span>
    </span>
  );
}

/**
 * Approve / Reject on a held step (REVIEWER and ADMIN; role-gated), or "Waiting for a reviewer" (VIEWER). Uses the
 * review endpoints: with a session the backend records the signed-in operator as the reviewer. Both ask to confirm.
 */
export function StepDecision({ step, now }: { step: RunStep; now: number }) {
  const { role, operator } = useAdminKey();
  const mode = stepDecisionMode(step, role, now);
  const mutation = useStepDecision();
  const fieldId = useId();
  const [confirming, setConfirming] = useState<"approve" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const [reviewer, setReviewer] = useState(() => (typeof window === "undefined" ? "" : loadReviewerName()));
  const [errors, setErrors] = useState<DecisionFieldErrors>({});
  const sessionName = operator?.displayName ?? null;
  const review = step.review;

  if (!review || mode === null) return null;

  if (mode === "waiting") {
    return (
      <div className="flex flex-col gap-1.5">
        <ReviewCountdown review={review} />
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <UserRound aria-hidden="true" className="size-3.5 shrink-0" />
          Waiting for a reviewer
        </p>
      </div>
    );
  }

  function open(action: "approve" | "reject") {
    setNote("");
    setErrors({});
    setConfirming(action);
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirming || !review) return;
    const result = buildDecisionBody(confirming, { reviewer: sessionName ?? reviewer, note });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    if (sessionName === null) saveReviewerName(result.body.reviewer);
    mutation.mutate({ id: review.id, from: review.status as ReviewStatus, action: confirming, decision: result.body });
    setConfirming(null);
  }

  const what = `${step.tool}.${step.action.toLowerCase()} on ${step.resource}`;

  return (
    <div className="flex flex-col gap-2">
      <ReviewCountdown review={review} />
      <div className="flex flex-wrap gap-1.5">
        <RoleGate need="review">
          {(allowed) => (
            <Button size="sm" disabled={!allowed || mutation.isPending} onClick={() => open("approve")}>
              <Check aria-hidden="true" />
              Approve<span className="sr-only"> step {step.index}</span>
            </Button>
          )}
        </RoleGate>
        <RoleGate need="review">
          {(allowed) => (
            <Button size="sm" variant="outline" disabled={!allowed || mutation.isPending} onClick={() => open("reject")}>
              <X aria-hidden="true" />
              Reject<span className="sr-only"> step {step.index}</span>
            </Button>
          )}
        </RoleGate>
      </div>
      {mutation.isPending ? (
        <p role="status" className="text-xs text-muted-foreground">
          Saving the decision…
        </p>
      ) : null}

      <AlertDialog open={confirming !== null} onOpenChange={(isOpen) => !isOpen && setConfirming(null)}>
        <AlertDialogContent>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <AlertDialogHeader>
              <AlertDialogTitle>{confirming === "reject" ? `Reject step ${step.index}?` : `Approve step ${step.index}?`}</AlertDialogTitle>
              <AlertDialogDescription>
                <span className="font-mono text-xs break-all">{what}</span>
                <br />
                {confirming === "reject"
                  ? "The command will not run and the build stage fails. This is final."
                  : "The guard can then claim the approval once and run exactly this command. This is final."}
              </AlertDialogDescription>
            </AlertDialogHeader>

            {confirming !== null ? (
              <section aria-labelledby={`${fieldId}-content`} className="flex min-w-0 flex-col gap-2">
                <h3 id={`${fieldId}-content`} className="text-sm font-medium">
                  What will be sent
                </h3>
                <div className="max-h-[40vh] overflow-y-auto" tabIndex={0} role="region" aria-labelledby={`${fieldId}-content`}>
                  <ReviewContentPreview reviewId={review.id} />
                </div>
              </section>
            ) : null}

            {sessionName === null ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${fieldId}-reviewer`}>Your name</Label>
                <Input
                  id={`${fieldId}-reviewer`}
                  value={reviewer}
                  onChange={(e) => setReviewer(e.target.value)}
                  maxLength={REVIEWER_MAX}
                  aria-invalid={errors.reviewer ? true : undefined}
                />
                {errors.reviewer ? <p className="text-xs text-danger-text">{errors.reviewer}</p> : null}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Recorded as <span className="font-medium text-foreground">{sessionName}</span>, from your sign-in.
              </p>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${fieldId}-note`}>Note {confirming === "reject" ? "(required)" : "(optional)"}</Label>
              <Textarea
                id={`${fieldId}-note`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={NOTE_MAX}
                rows={2}
                aria-invalid={errors.note ? true : undefined}
              />
              {errors.note ? <p className="text-xs text-danger-text">{errors.note}</p> : null}
            </div>

            <AlertDialogFooter>
              <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
              <Button type="submit" variant={confirming === "reject" ? "destructive" : "default"} disabled={mutation.isPending}>
                {confirming === "reject" ? "Reject" : "Approve"}
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
