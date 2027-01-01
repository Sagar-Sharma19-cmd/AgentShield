"use client";

import { useMemo, useState } from "react";
import { LoaderCircle, Power, RotateCcw } from "lucide-react";
import { RuleChanges } from "@/components/policies/compare-view";
import { InvariantList, Notice } from "@/components/policies/parts";
import { comparisonSummary } from "@/components/policies/test-view";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAdminKey } from "@/lib/auth/admin-key";
import { ACTION_LABELS } from "@/lib/labels";
import { describePolicyError, isConflict, policyProblems, versionLabel } from "@/lib/policies/model";
import { useTestRun } from "@/lib/policies/test-runs";
import { compareResult, generatedSamples, isCurrentRun, type TestRun } from "@/lib/policies/testing";
import { useActivatePolicy, useGeneratedTest, usePolicyVersion, useRollbackPolicy } from "@/lib/queries/policies";
import { loadReviewerName, saveReviewerName } from "@/lib/reviews/reviewer-name";
import type { PolicyState, PolicyVersionDetail } from "@/types/api";

/** With the shared admin key the backend needs a typed name; a signed-in operator is recorded from the session. */
function useActorLabel() {
  const { mode } = useAdminKey();
  const needed = mode === "key";
  const [name, setName] = useState(() => loadReviewerName());
  return {
    ready: !needed || name.trim() !== "",
    value: needed ? name.trim() : undefined,
    remember: () => needed && saveReviewerName(name),
    field: needed ? (
      <div className="flex flex-col gap-2">
        <Label htmlFor="policy-actor">Your name</Label>
        <Input id="policy-actor" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} />
        <p className="text-xs text-muted-foreground">Recorded in the history. You are using the shared admin key, so it cannot be verified.</p>
      </div>
    ) : null,
  };
}

const CHANGE_LIMIT = 8;

function lessStrict(run: TestRun) {
  return run.response.results.filter((result) => compareResult(result) === "less-strict");
}

/**
 * The last look before a version goes into force. `version` and `state` are captured when the dialog opens: what is
 * sent to the backend is what was shown here, so a change by someone else is refused instead of activated unseen.
 */
export function ActivateDialog({ version, state, onClose }: { version: PolicyVersionDetail; state: PolicyState; onClose: () => void }) {
  const active = usePolicyVersion(state.inForceVersion);
  const activate = useActivatePolicy();
  const actor = useActorLabel();
  const lastRun = useTestRun(version.version);
  const tested = lastRun && isCurrentRun(lastRun, version, state.inForceVersion) ? lastRun : undefined;

  const generated = useMemo(() => {
    const before = active.data;
    if (!before?.rules || !before.defaultRule || !version.rules || !version.defaultRule) return null;
    return generatedSamples({ rules: before.rules, defaultRule: before.defaultRule }, { rules: version.rules, defaultRule: version.defaultRule });
  }, [active.data, version]);
  const check = useGeneratedTest(version, state.inForceVersion, generated?.samples ?? null);

  const refused = policyProblems(activate.error).invariants;
  const invariants = refused.length > 0 ? refused : (check.data?.response.invariants ?? tested?.response.invariants ?? []);
  const failed = invariants.filter((invariant) => !invariant.passed);
  const looser = [tested, check.data].flatMap((run) =>
    run ? lessStrict(run).map((result) => ({ result, sample: run.samples[result.index] })) : [],
  );
  const looserUnique = [...new Map(looser.map((item) => [JSON.stringify(item.sample), item])).values()];
  const blocked = version.activationBlockedReason;

  function submit() {
    actor.remember();
    activate.mutate(
      {
        version: version.version,
        body: { activatedBy: actor.value, expectedSha256: version.sha256, expectedActiveVersion: state.inForceVersion },
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !activate.isPending && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Activate version {version.version}?</DialogTitle>
          <DialogDescription>
            It replaces {state.failSafe ? "the fail-safe default" : `version ${state.inForceVersion}`} for every agent, starting with the next
            request. You can roll back afterwards.
          </DialogDescription>
        </DialogHeader>

        {blocked ? (
          <Notice tone="warning" title="Another admin must activate this version">
            <p>{blocked}</p>
          </Notice>
        ) : null}
        {failed.length > 0 ? (
          <div className="flex flex-col gap-2">
            <Notice tone="error" title="This version fails a guard rail and cannot be activated" />
            <InvariantList invariants={failed} />
          </div>
        ) : null}
        {looserUnique.length > 0 ? (
          <Notice tone="warning" title={`Less strict for ${looserUnique.length} of the checked requests`}>
            <ul className="flex flex-col gap-1 text-foreground">
              {looserUnique.slice(0, CHANGE_LIMIT).map(({ result, sample }) => (
                <li key={JSON.stringify(sample)} className="text-xs [overflow-wrap:anywhere]">
                  {ACTION_LABELS[sample.action]} <code className="font-mono">{sample.resource}</code>: {result.activeDecision} →{" "}
                  <strong>{result.decision}</strong> <span className="text-muted-foreground">({result.ruleId})</span>
                </li>
              ))}
              {looserUnique.length > CHANGE_LIMIT ? <li className="text-xs">and {looserUnique.length - CHANGE_LIMIT} more</li> : null}
            </ul>
          </Notice>
        ) : null}
        {!tested ? (
          <Notice tone="warning" title="Not tested">
            <p>
              {lastRun
                ? "The text or the version in force changed after the last test."
                : "Nobody ran the Test view for this text in this browser tab."}{" "}
              The automatic check below only covers requests made from the rules.
            </p>
          </Notice>
        ) : null}

        <section aria-labelledby="activate-changes" className="flex min-w-0 flex-col gap-2">
          <h3 id="activate-changes" className="text-sm font-medium">
            What changes
          </h3>
          {active.isPending ? (
            <Skeleton aria-busy="true" aria-label="Loading the version in force" className="h-16 w-full" />
          ) : active.isError ? (
            <p role="alert" className="text-sm text-danger-text">
              The version in force could not be loaded: {describePolicyError(active.error)}
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto">
              <RuleChanges from={active.data} to={version} />
            </div>
          )}
        </section>

        <section aria-labelledby="activate-tests" className="flex flex-col gap-2 text-sm">
          <h3 id="activate-tests" className="font-medium">
            Checks
          </h3>
          <dl className="flex flex-col gap-1.5">
            <CheckRow label="Your test">{tested ? comparisonSummary(tested) : "Not run"}</CheckRow>
            <CheckRow label="Automatic check">
              {check.data ? (
                <>
                  {comparisonSummary(check.data)} Requests made from the rules of both versions
                  {generated?.complete === false ? ", cut at the limit" : ""}. Policy step only, and not a proof.
                </>
              ) : check.isError ? (
                <span className="text-danger-text">Could not run. {check.error.message}</span>
              ) : active.isError ? (
                "Not run"
              ) : generated === null && active.data ? (
                "Not possible: a version could not be read."
              ) : (
                "Running"
              )}
            </CheckRow>
            <CheckRow label="Guard rails">
              {invariants.length === 0 ? "Not checked yet" : failed.length > 0 ? `${failed.length} failed` : `All ${invariants.length} passed`}
            </CheckRow>
          </dl>
        </section>

        {actor.field}
        {activate.isError && refused.length === 0 ? (
          <Notice tone="error" title="Not activated">
            <p>{describePolicyError(activate.error)}</p>
            {isConflict(activate.error) ? <p>Close this dialog to see the current state.</p> : null}
          </Notice>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={activate.isPending}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={activate.isPending || blocked !== null || failed.length > 0 || isConflict(activate.error) || !actor.ready || check.isLoading}
          >
            {activate.isPending ? (
              <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            ) : (
              <Power aria-hidden="true" />
            )}
            {looserUnique.length > 0 || !tested ? "Activate anyway" : "Activate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CheckRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-3 sm:grid-cols-[8rem_1fr]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Undo: one confirmation. Sends the version in force and the target that are named here, so neither can change unseen. */
export function RollbackDialog({ state, onClose }: { state: PolicyState & { rollbackVersion: number }; onClose: () => void }) {
  const rollback = useRollbackPolicy();
  const actor = useActorLabel();
  const active = usePolicyVersion(state.inForceVersion);
  const target = usePolicyVersion(state.rollbackVersion);
  const invariants = policyProblems(rollback.error).invariants.filter((invariant) => !invariant.passed);

  function submit() {
    actor.remember();
    rollback.mutate(
      { activatedBy: actor.value, expectedActiveVersion: state.inForceVersion, expectedTargetVersion: state.rollbackVersion },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !rollback.isPending && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Roll back to version {state.rollbackVersion}?</DialogTitle>
          <DialogDescription>
            {versionLabel(state.inForceVersion)} stops applying with the next request. One admin can do this, also when two are
            needed to activate.
          </DialogDescription>
        </DialogHeader>
        <section aria-labelledby="rollback-changes" className="flex min-w-0 flex-col gap-2">
          <h3 id="rollback-changes" className="text-sm font-medium">
            What changes back
          </h3>
          {active.data && target.data ? (
            <div className="max-h-64 overflow-y-auto">
              <RuleChanges from={active.data} to={target.data} />
            </div>
          ) : active.isError || target.isError ? (
            <p className="text-sm text-muted-foreground">The changes could not be loaded. You can still roll back.</p>
          ) : (
            <Skeleton aria-busy="true" aria-label="Loading the changes" className="h-16 w-full" />
          )}
        </section>
        {actor.field}
        {rollback.isError ? (
          <Notice tone="error" title="Not rolled back">
            <p>{describePolicyError(rollback.error)}</p>
          </Notice>
        ) : null}
        {invariants.length > 0 ? <InvariantList invariants={invariants} /> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={rollback.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={rollback.isPending || !actor.ready || isConflict(rollback.error)}>
            {rollback.isPending ? (
              <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            ) : (
              <RotateCcw aria-hidden="true" />
            )}
            Roll back
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
