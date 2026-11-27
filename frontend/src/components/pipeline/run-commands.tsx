"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ShieldCheck, Terminal, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  JENKINS_JOB_NAME,
  JENKINS_SETUP_COMMANDS,
  JENKINS_URL,
  PIPELINE_SCENARIOS,
  SIMULATOR_SETUP_COMMANDS,
  simulatorRunCommand,
  type PipelineScenario,
} from "@/lib/pipeline/catalog";
import { GUARD_RUN_COMMANDS } from "@/lib/pipeline/live";
import { cn } from "@/lib/utils";

const RESET_MS = 2000;

/**
 * "Copy run command" with a visible label. The result is announced politely and the icon changes, so it is
 * not shown by colour alone. The command holds no secret: keys come from the shell environment.
 */
export function CopyRunCommand({ scenario, className }: { scenario: Pick<PipelineScenario, "id">; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const command = simulatorRunCommand(scenario);

  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), RESET_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  const Icon = state === "copied" ? Check : Copy;
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <Button type="button" variant="outline" size="sm" onClick={() => void copy()} title={command}>
        <Icon aria-hidden="true" />
        Copy run command
        <span className="sr-only">: {command}</span>
      </Button>
      <span aria-live="polite" className="text-xs text-muted-foreground">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </span>
  );
}

/** The short "How to run" tip: setup once, load the agent's environment, then run a scenario. */
export function HowToRun({ scenario }: { scenario?: Pick<PipelineScenario, "id"> }) {
  const lines = [...SIMULATOR_SETUP_COMMANDS, simulatorRunCommand(scenario ?? PIPELINE_SCENARIOS[2])];
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <Terminal aria-hidden="true" className="size-4 text-muted-foreground" />
        How to run
      </p>
      <p className="text-muted-foreground">
        From the repository root, with the admin key in your shell. Setup registers the demo agent and its grants and
        stores its key in <span className="font-mono">~/.agentshield-demo/env</span>; it is never printed or shown here.
      </p>
      <pre className="overflow-x-auto rounded-md border bg-muted/50 p-3 font-mono text-xs leading-relaxed">{lines.join("\n")}</pre>
    </div>
  );
}

/** How a real, guarded Jenkins run is started (ci/jenkins/README.md has the full setup). */
export function JenkinsHowTo() {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <Workflow aria-hidden="true" className="size-4 text-muted-foreground" />
        Run the real pipeline
      </p>
      <p className="text-muted-foreground">
        One-time setup from the repository root, with the admin key in your shell. The first script stores the CI
        agent&apos;s key in <span className="font-mono">~/.agentshield-ci/env</span> for the Jenkins credential; it is never
        printed. Full steps: <span className="font-mono">ci/jenkins/README.md</span>.
      </p>
      <pre className="overflow-x-auto rounded-md border bg-muted/50 p-3 font-mono text-xs leading-relaxed">{JENKINS_SETUP_COMMANDS.join("\n")}</pre>
      <p className="text-muted-foreground">
        Then start <span className="font-mono">{JENKINS_JOB_NAME}</span> with &ldquo;Build with Parameters&rdquo; in Jenkins (
        <span className="font-mono">{JENKINS_URL}</span>). Set <span className="font-mono">ATTACK</span> to see a denied stage.
      </p>
    </div>
  );
}

/** Every scenario's exact command, for the empty state. */
export function ScenarioCommands() {
  return (
    <ul className="flex flex-col gap-2">
      {PIPELINE_SCENARIOS.map((scenario) => (
        <li key={scenario.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2">
          <span className="flex min-w-0 flex-col">
            <span className="text-sm font-medium">{scenario.title}</span>
            <span className="font-mono text-[0.6875rem] break-all text-muted-foreground">{simulatorRunCommand(scenario)}</span>
          </span>
          <CopyRunCommand scenario={scenario} />
        </li>
      ))}
    </ul>
  );
}

/** A copy button for any command. Holds no secret; the result is announced and the icon changes. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), RESET_MS);
    return () => window.clearTimeout(timer);
  }, [state]);
  const Icon = state === "copied" ? Check : Copy;
  return (
    <span className="inline-flex shrink-0 items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          void navigator.clipboard.writeText(text).then(
            () => setState("copied"),
            () => setState("failed"),
          )
        }
      >
        <Icon aria-hidden="true" />
        {label}
      </Button>
      <span aria-live="polite" className="text-xs text-muted-foreground">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </span>
  );
}

function CommandBlock({ lines, copyLabel }: { lines: readonly string[]; copyLabel: string }) {
  const text = lines.join("\n");
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <pre className="min-w-0 flex-1 overflow-x-auto rounded-md border bg-muted/50 p-3 font-mono text-xs leading-relaxed">{text}</pre>
      <CopyButton text={text} label={copyLabel} />
    </div>
  );
}

/**
 * Empty state of the Pipelines page (L2): how to start a REAL run, either the Jenkins job with "Build with
 * Parameters" or one guarded command from a shell. Nothing secret is shown; keys stay in the env files.
 */
export function StartRealRun() {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="start-jenkins" className="flex flex-col gap-3 text-sm">
        <h3 id="start-jenkins" className="flex items-center gap-2 font-medium">
          <Workflow aria-hidden="true" className="size-4 text-muted-foreground" />
          Jenkins: Build with Parameters
        </h3>
        <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-muted-foreground marker:text-foreground/60">
          <li>One-time setup, from the repository root with the admin key in your shell:</li>
        </ol>
        <CommandBlock lines={JENKINS_SETUP_COMMANDS} copyLabel="Copy setup" />
        <ol start={2} className="flex list-decimal flex-col gap-1.5 pl-5 text-muted-foreground marker:text-foreground/60">
          <li>
            Open Jenkins at <span className="font-mono text-foreground">{JENKINS_URL}</span> and the job{" "}
            <span className="font-mono text-foreground">{JENKINS_JOB_NAME}</span>.
          </li>
          <li>
            Click <span className="font-medium text-foreground">Build with Parameters</span> (the very first time it is{" "}
            <span className="font-medium text-foreground">Build Now</span>).
          </li>
          <li>
            Leave <span className="font-mono text-foreground">ATTACK</span> off for a run that pauses on review at Push; tick it to
            see a blocked stage.
          </li>
          <li>Click Build. The run appears here within a few seconds, marked Live.</li>
        </ol>
      </section>
      <section aria-labelledby="start-guard" className="flex flex-col gap-3 text-sm">
        <h3 id="start-guard" className="flex items-center gap-2 font-medium">
          <ShieldCheck aria-hidden="true" className="size-4 text-muted-foreground" />
          Or one guarded command
        </h3>
        <p className="text-muted-foreground">
          From the repository root after <span className="font-mono">scripts/demo.sh setup</span>. The command is held for review,
          so you can approve it right on its step here. It is listed under the agent whose key the env file holds, so choose that
          agent above.
        </p>
        <CommandBlock lines={GUARD_RUN_COMMANDS} copyLabel="Copy command" />
      </section>
    </div>
  );
}
