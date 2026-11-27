"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Link2 } from "lucide-react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { DecisionIcon } from "@/components/checkpoint/decision-mark";
import { cn } from "@/lib/utils";
import { Accent, CornerLabel, EASE_OUT, Reveal, SectionTitle, SHELL } from "./landing-ui";

/**
 * Six capability cards, each with a small looping illustration drawn from the real behaviour. The hover glow
 * follows the pointer (a CSS variable, no re-render). Illustrations animate only while on screen and render a
 * still state with reduced motion.
 */
export function FeatureBento() {
  return (
    <section id="product" aria-labelledby="product-heading" className="relative scroll-mt-20 py-24 sm:py-32">
      <div className={SHELL}>
        <div className="mb-12 flex flex-col gap-4 sm:mb-16 sm:flex-row sm:items-end sm:justify-between">
          <Reveal className="max-w-2xl">
            <SectionTitle id="product-heading">
              Built to say <Accent>no</Accent>, and to show why.
            </SectionTitle>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#ECE8E1]/70">
              Every decision carries its reason and the gate that made it. These are the parts that make that true.
            </p>
          </Reveal>
          <CornerLabel className="sm:text-right">Gate 03 · Inspection</CornerLabel>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card className="md:col-span-2" title="Content inspection" line="16 detectors scan resources, arguments and tool output. A secret is a DENY; personal data is held for review. Only a redacted preview is stored.">
            <InspectionArt />
          </Card>
          <Card title="Signed 60-second tokens" line="An ALLOW returns a signed token bound to the agent, tool, action and resource. It expires in 60 s and redeems once.">
            <TokenArt />
          </Card>
          <Card title="Human review, one-time claim" line="A REVIEW waits for an operator. The agent claims the approval once and gets back the exact approved operation.">
            <ReviewArt />
          </Card>
          <Card className="md:col-span-2" title="Policies as code" line="Versioned YAML. Dry-run a draft against sample requests, activate without a restart, roll back in one step.">
            <PolicyArt />
          </Card>
          <Card className="md:col-span-2" title="Trajectory analysis" line="Scores the session's last 10 requests: a sensitive read then an outbound call, escalating actions, tool fan-out, bursts. HIGH or CRITICAL raises an ALLOW to REVIEW.">
            <TrajectoryArt />
          </Card>
          <Card title="Tamper-evident admin log" line="Every operator action is SHA-256 hash-chained to the previous one. Verify recomputes the chain end to end.">
            <ChainArt />
          </Card>
        </div>
      </div>
    </section>
  );
}

function Card({ title, line, className, children }: { title: string; line: string; className?: string; children: React.ReactNode }) {
  return (
    <Reveal className={cn("min-w-0", className)}>
      <article
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          event.currentTarget.style.setProperty("--x", `${event.clientX - box.left}px`);
          event.currentTarget.style.setProperty("--y", `${event.clientY - box.top}px`);
        }}
        className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-[#ECE8E1]/10 bg-[#0B0C13] transition-colors duration-300 hover:border-[#7B2CFF]/40"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{ background: "radial-gradient(22rem circle at var(--x, 50%) var(--y, 0%), rgba(123,44,255,0.14), transparent 70%)" }}
        />
        <div aria-hidden="true" className="relative flex min-h-44 items-center justify-center overflow-hidden py-6 border-b border-[#ECE8E1]/[0.06] px-5">
          {children}
        </div>
        <div className="relative flex flex-col gap-2 p-5">
          <h3 className="font-heading text-lg font-semibold tracking-[-0.015em] text-[#ECE8E1]">{title}</h3>
          <p className="text-sm leading-relaxed text-[#ECE8E1]/65">{line}</p>
        </div>
      </article>
    </Reveal>
  );
}

/** A looping step counter that runs only while its element is on screen. Reduced motion holds `still`. */
function useLoop(steps: number, intervalMs: number, still: number) {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.4 });
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (reduced || !inView) return;
    const timer = setInterval(() => setStep((current) => (current + 1) % steps), intervalMs);
    return () => clearInterval(timer);
  }, [reduced, inView, steps, intervalMs]);
  return { ref, step: reduced ? still : step, reduced };
}

const MONO = "font-mono text-[0.75rem] leading-relaxed";

function InspectionArt() {
  const { ref, step } = useLoop(2, 2600, 1);
  const redacted = step === 1;
  return (
    <div ref={ref} className={cn(MONO, "w-full max-w-md rounded-lg border border-[#ECE8E1]/10 bg-[#07080D] p-3")}>
      <p className="text-[#ECE8E1]/50">$ deploy.sh --region eu-west-1 \</p>
      <p className="flex flex-wrap items-center gap-x-2 text-[#ECE8E1]/85">
        <span>--aws-key</span>
        <span className="relative inline-flex overflow-hidden rounded px-1">
          <motion.span
            key={String(redacted)}
            initial={{ opacity: 0, filter: "blur(4px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            transition={{ duration: 0.4, ease: EASE_OUT }}
            className={redacted ? "text-[#ECE8E1]" : "text-[#ECE8E1]/85"}
          >
            {redacted ? "AKIA… (20 chars)" : "AKIA████████████████"}
          </motion.span>
        </span>
      </p>
      <p className="mt-2 flex items-center gap-1.5 text-danger-text">
        <DecisionIcon decision="DENY" className="size-3" />
        DENY · secret: AWS access key
      </p>
    </div>
  );
}

function TokenArt() {
  const { ref, step, reduced } = useLoop(60, 1000, 41);
  const left = 60 - step;
  return (
    <div ref={ref} className={cn(MONO, "w-full max-w-[16rem]")}>
      <p className="truncate text-[#ECE8E1]/70">eyJhbGciOiJIUzI1NiJ9.eyJzcmMiOiJBTExPVyJ9…</p>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-[#ECE8E1]/10">
        <div
          className={cn("h-full origin-left rounded-full bg-[#7B2CFF]", !reduced && "transition-transform duration-1000 ease-linear")}
          style={{ transform: `scaleX(${left / 60})` }}
        />
      </div>
      <div className="mt-2 flex items-center justify-between text-[#ECE8E1]/60">
        <span className="tabular-nums">expires in {left} s</span>
        <span>redeems: 0 / 1</span>
      </div>
    </div>
  );
}

function ReviewArt() {
  const { ref, step } = useLoop(3, 1800, 1);
  return (
    <div ref={ref} className={cn(MONO, "flex w-full max-w-[16rem] flex-col gap-2")}>
      <div className="flex items-center justify-between rounded-lg border border-[#ECE8E1]/10 bg-[#07080D] px-3 py-2">
        <span className="truncate text-[#ECE8E1]/85">docker push registry</span>
        {step === 0 ? (
          <span className="flex items-center gap-1 text-warning-text">
            <DecisionIcon decision="REVIEW" className="size-3" /> held
          </span>
        ) : (
          <span className="flex items-center gap-1 text-success-text">
            <DecisionIcon decision="ALLOW" className="size-3" /> approved
          </span>
        )}
      </div>
      <p className={cn("transition-opacity duration-300", step >= 1 ? "text-[#ECE8E1]/75" : "opacity-0")}>POST …/claim → 200 claimed</p>
      <p className={cn("transition-opacity duration-300", step >= 2 ? "text-[#ECE8E1]/50" : "opacity-0")}>POST …/claim → 409 already claimed</p>
    </div>
  );
}

const POLICY_LINES = [
  "- id: deny-secret-resources",
  "  match:",
  '    resource: { endsWith: [".env", ".pem"] }',
  "  decision: DENY",
];

function PolicyArt() {
  const { ref, step } = useLoop(3, 2000, 1);
  const chips = ["dry-run: passed", "v4 active", "rolled back to v3"];
  return (
    <div ref={ref} className="flex w-full max-w-xl items-center gap-4 max-sm:flex-col max-sm:items-stretch">
      <pre className={cn(MONO, "min-w-0 flex-1 overflow-x-auto rounded-lg border border-[#ECE8E1]/10 bg-[#07080D] p-3 text-[#ECE8E1]/80")}>{POLICY_LINES.join("\n")}</pre>
      <ul className="flex flex-col gap-1.5 font-mono text-[0.6875rem] max-sm:flex-row max-sm:flex-wrap">
        {chips.map((chip, index) => (
          <li
            key={chip}
            className={cn(
              "rounded-md border px-2 py-1 whitespace-nowrap transition-colors duration-300",
              index === step ? "border-[#7B2CFF]/60 text-[#ECE8E1]" : "border-[#ECE8E1]/10 text-[#ECE8E1]/45",
            )}
          >
            {chip}
          </li>
        ))}
      </ul>
    </div>
  );
}

const TRAJECTORY_STEPS = ["READ customers.csv", "READ customers.csv", "EXTERNAL_REQUEST webhook"];

function TrajectoryArt() {
  const { ref, step } = useLoop(5, 1400, 4);
  return (
    <div ref={ref} className={cn(MONO, "flex w-full max-w-xl flex-col gap-3")}>
      <ol className="flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
        {TRAJECTORY_STEPS.map((label, index) => (
          <li
            key={index}
            className={cn(
              "flex-1 truncate rounded-md border px-2 py-1.5 transition-colors duration-300",
              index < step ? "border-[#ECE8E1]/20 text-[#ECE8E1]/85" : "border-[#ECE8E1]/[0.06] text-[#ECE8E1]/30",
            )}
          >
            {label}
          </li>
        ))}
      </ol>
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 transition-opacity duration-300", step >= 3 ? "opacity-100" : "opacity-0")}>
        <span className="text-[#ECE8E1]/70">SENSITIVE_READ_THEN_EGRESS +40</span>
        <span className="text-[#ECE8E1]/70">ACTION_ESCALATION +20</span>
        <span className={cn("flex items-center gap-1 text-warning-text transition-opacity duration-300", step >= 4 ? "opacity-100" : "opacity-0")}>
          <DecisionIcon decision="REVIEW" className="size-3" /> score 60 · HIGH
        </span>
      </div>
    </div>
  );
}

const CHAIN = ["a3f9…", "7c1e…", "e04b…", "91d2…"];

function ChainArt() {
  const { ref, step } = useLoop(CHAIN.length + 1, 900, CHAIN.length);
  return (
    <div ref={ref} className={cn(MONO, "flex flex-col items-center gap-3")}>
      <ol className="flex items-center">
        {CHAIN.map((hash, index) => (
          <li key={hash} className="flex items-center">
            {index > 0 ? <Link2 className={cn("mx-0.5 size-3 transition-colors", index < step ? "text-[#7B2CFF]" : "text-[#ECE8E1]/20")} /> : null}
            <span
              className={cn(
                "rounded border px-1.5 py-1 text-[0.625rem] transition-colors duration-300",
                index < step ? "border-[#ECE8E1]/25 text-[#ECE8E1]/85" : "border-[#ECE8E1]/10 text-[#ECE8E1]/35",
              )}
            >
              {hash}
            </span>
          </li>
        ))}
      </ol>
      <p className={cn("flex items-center gap-1.5 text-[#ECE8E1] transition-opacity duration-300", step >= CHAIN.length ? "opacity-100" : "opacity-0")}>
        <Check className="size-3.5 text-[#A78BFA]" /> Chain intact
      </p>
    </div>
  );
}
