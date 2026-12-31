"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { formatTimestamp } from "@/lib/format";
import { MOCK_TOOLS, type PipelineScenario } from "@/lib/pipeline/catalog";
import { describeStep, diffSteps, runTitle, type PipelineRun, type RealRunSource, type RunStatus, type RunStep } from "@/lib/pipeline/runs";
import { LiveBadge } from "./live-badge";
import { StageTimeline } from "./stage-timeline";
import { RunStatusMark } from "./status-marks";

interface Seen {
  key: string;
  signature: string;
  steps: RunStep[];
  /** Per step index, a counter bumped on each status change; it keys the highlight so only that card replays it. */
  flashes: Record<number, number>;
  message: string;
}

/**
 * The selected run as a stage timeline (stage-timeline.tsx). When a refetch changes a step's status, only that
 * node transitions (a short highlight) and the connector after it fills; the change is announced in a polite live
 * region. Switching runs resets the comparison, so nothing is announced on selection.
 */
export function RunPipeline({
  run,
  steps,
  status,
  now,
  live,
}: {
  run: PipelineRun;
  steps: RunStep[];
  status: RunStatus;
  now: number;
  live: boolean;
}) {
  const reducedMotion = useReducedMotion() ?? false;
  const signature = steps.map((step) => step.status).join(",");
  const [seen, setSeen] = useState<Seen>({ key: run.sessionId, signature, steps, flashes: {}, message: "" });

  // Compare with the last rendered snapshot during render (no effect), as React recommends for derived state.
  if (seen.key !== run.sessionId) {
    setSeen({ key: run.sessionId, signature, steps, flashes: {}, message: "" });
  } else if (seen.signature !== signature) {
    const changes = diffSteps(seen.steps, steps);
    const flashes = { ...seen.flashes };
    for (const change of changes) flashes[change.index] = (flashes[change.index] ?? 0) + 1;
    const message = changes
      .map((change) => describeStep(steps[change.index - 1], run.kind))
      .filter((text): text is string => text !== null)
      .join(" ");
    setSeen({ key: run.sessionId, signature, steps, flashes, message: message || seen.message });
  }

  const flashes = seen.key === run.sessionId ? seen.flashes : {};

  return (
    <section aria-labelledby="run-heading" className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="run-heading" className="font-heading text-lg font-semibold tracking-tight">
            {runTitle(run)}
          </h2>
          <p className="font-mono text-xs break-all text-muted-foreground">{run.sessionId}</p>
          <p className="text-xs text-muted-foreground">
            Started <time dateTime={run.startedAt}>{formatTimestamp(run.startedAt)}</time>
            {run.lastActivityAt !== run.startedAt ? (
              <>
                {" · "}last request <time dateTime={run.lastActivityAt}>{formatTimestamp(run.lastActivityAt)}</time>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {live ? <LiveBadge /> : null}
          <RunStatusMark status={status} kind={run.kind} className="text-sm [&_svg]:size-4" />
        </div>
      </header>

      {run.possiblyTruncated ? (
        <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          This run is the oldest in the agent&apos;s latest 100 requests, so its first steps may be outside the sample and show
          as not recorded.
        </p>
      ) : null}

      <StageTimeline
        steps={steps}
        kind={run.kind}
        label={`${runTitle(run)} stages`}
        now={now}
        flashes={flashes}
        reducedMotion={reducedMotion}
      />

      <p role="status" aria-live="polite" className="sr-only">
        {seen.message}
      </p>

      {run.real ? (
        <RealRunNote source={run.real} />
      ) : run.scenario ? (
        <ScenarioDetails scenario={run.scenario} />
      ) : (
        <UnknownPipelineNote slug={run.slug} />
      )}
    </section>
  );
}

function ScenarioDetails({ scenario }: { scenario: PipelineScenario }) {
  const tools = MOCK_TOOLS.filter((tool) => scenario.steps.some((step) => step.tool === tool.name));
  return (
    <details className="group rounded-lg border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        What this scenario does
        <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="flex flex-col gap-3 border-t px-3 py-3 text-sm">
        <p>
          <span className="font-mono text-xs text-muted-foreground">{scenario.id}</span> · {scenario.description}
        </p>
        <p className="rounded-md bg-muted px-3 py-2 text-foreground/90">
          <span className="font-medium">Documented expectation: </span>
          {scenario.documentedExpectation} This is what the simulator&apos;s rules predict; the cards above are what was recorded.
        </p>
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          {tools.map((tool) => (
            <li key={tool.name}>
              <span className="font-mono text-foreground">{tool.name}</span>: {tool.summary}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function RealRunNote({ source }: { source: RealRunSource }) {
  return (
    <div className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
      <p>
        {source.source === "jenkins" ? (
          <>
            Recorded by <span className="font-mono">agentshield-guard</span> in Jenkins job{" "}
            <span className="font-mono">{source.job}</span>, build {source.build}. One build is one AgentShield session.
          </>
        ) : (
          <>
            Recorded by <span className="font-mono">agentshield-guard</span> outside CI (its own session id).
          </>
        )}{" "}
        Steps are the recorded requests, in order; there is no expected step list.
      </p>
      <p>
        These are real commands. AgentShield records each decision and its one-time redemption check; whether a
        command then succeeded, and any stages still to come, are shown in Jenkins.
      </p>
    </div>
  );
}

function UnknownPipelineNote({ slug }: { slug: string }) {
  return (
    <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
      The pipeline <span className="font-mono">{slug}</span> is not in this page&apos;s scenario catalog
      (lib/pipeline/catalog.ts), so its recorded requests are listed in order without expected steps.
    </p>
  );
}
