"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from "motion/react";
import { DecisionIcon } from "@/components/checkpoint/decision-mark";
import { GATES } from "@/lib/landing/welcome";
import { cn } from "@/lib/utils";
import { CornerLabel, Eyebrow, SectionTitle, SHELL } from "./landing-ui";

type Story = "deny" | "allow";

const STORIES: Record<Story, { chip: string; stopAt: number; lines: readonly string[]; outcome: string }> = {
  deny: {
    chip: "READ /app/.env",
    stopAt: 2,
    lines: [
      "API key verified. The agent is registered and active.",
      "READ is granted for this agent on the filesystem tool.",
      "AWS access key found in the request. Secrets are denied, and only a redacted preview is kept.",
    ],
    outcome: "Secret detected. Nothing ran.",
  },
  allow: {
    chip: "WRITE notes/plan.md",
    stopAt: 6,
    lines: [
      "API key verified. The agent is registered and active.",
      "WRITE is granted for this agent on the filesystem tool.",
      "16 detectors ran. No secret, no injection phrase.",
      "The active policy allows WRITE outside protected paths.",
      "Deterministic risk score: LOW.",
      "The last 10 requests of this session look ordinary.",
      "ALLOW · token issued, 60 s, single use.",
    ],
    outcome: "ALLOW · token issued, 60 s, single use.",
  },
};

/**
 * "Follow one request": a 400vh section with a sticky stage. A request chip moves down the seven gates with
 * scroll; each gate lights blue as it passes and the right side explains it. The .env read turns red at
 * Inspection with a DENY stamp; the toggle replays a WRITE that passes all seven to ALLOW. It is a simulated
 * walkthrough, labelled as such. Reduced motion shows the final state without pinning.
 */
export function FollowRequest() {
  const reduced = useReducedMotion() ?? false;
  const [story, setStory] = useState<Story>("deny");
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const still = useMotionValue(1);
  const progress = reduced ? still : scrollYProgress;

  const { stopAt } = STORIES[story];
  // The chip travels during the first 70% (deny: 50%) of the scroll, then the outcome holds.
  const travelEnd = story === "deny" ? 0.5 : 0.75;
  const position = useTransform(progress, [0.04, travelEnd], [0, stopAt], { clamp: true });
  const top = useTransform(position, (value) => `${(value / 6) * 100}%`);

  const [scrollReached, setReached] = useState(-1);
  const [scrollDone, setDone] = useState(false);
  const reached = reduced ? stopAt : scrollReached;
  const done = reduced || scrollDone;
  const sync = () => {
    const value = position.get();
    setReached(progress.get() < 0.04 ? -1 : Math.min(stopAt, Math.floor(value + 0.02)));
    setDone(progress.get() >= travelEnd + 0.04);
  };
  useMotionValueEvent(progress, "change", sync);

  const choose = (next: Story) => {
    setStory(next);
    // Recomputed on the next scroll event too; this keeps the stage right when the reader is not scrolling.
    requestAnimationFrame(sync);
  };

  const current = STORIES[story];
  const denied = story === "deny";
  const line = reached >= 0 ? current.lines[Math.min(reached, current.lines.length - 1)] : "The request arrives at the gateway before anything runs.";

  return (
    <section id="how-it-works" ref={ref} aria-labelledby="follow-heading" className={cn("relative scroll-mt-12 bg-[#F5F5F7]", reduced ? "py-[120px]" : "h-[400vh]")}>
      <div className={cn(reduced ? "" : "sticky top-0 flex h-svh flex-col justify-center overflow-hidden")}>
        <div className={cn(SHELL, "flex flex-col gap-6 py-6 md:gap-12 md:py-12")}>
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <Eyebrow>How it works</Eyebrow>
              <SectionTitle id="follow-heading" className="mt-2 text-[#1D1D1F]">
                Follow one request.
              </SectionTitle>
            </div>
            <div className="flex flex-col items-start gap-2 md:items-end">
              <div role="group" aria-label="Choose a request" className="inline-flex rounded-full bg-white p-1 shadow-[0_1px_3px_rgba(0,0,0,0.08)]">
                {(["deny", "allow"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={story === option}
                    onClick={() => choose(option)}
                    className={cn(
                      "min-h-9 cursor-pointer rounded-full px-4 font-mono text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071E3]",
                      story === option ? "bg-[#1D1D1F] text-white" : "text-[#424245] hover:text-[#1D1D1F]",
                    )}
                  >
                    {STORIES[option].chip}
                  </button>
                ))}
              </div>
              <CornerLabel>Simulated walkthrough</CornerLabel>
            </div>
          </div>

          <div className="grid items-center gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-16">
            {/* The track */}
            <div className="relative mx-auto h-[min(38svh,420px)] w-full max-w-[22rem] md:h-[min(56svh,520px)]">
              <div className="absolute inset-y-0 left-[1.0625rem] w-0.5 rounded-full bg-[#D2D2D7]" aria-hidden="true" />
              <motion.div
                aria-hidden="true"
                className="absolute left-[1.0625rem] w-0.5 rounded-full bg-[#0071E3]"
                style={{ top: 0, height: top }}
              />
              <ol className="absolute inset-0" aria-label="Gates">
                {GATES.map((gate, index) => {
                  const passed = index <= reached;
                  const stopped = denied && done && index === stopAt;
                  return (
                    <li
                      key={gate}
                      className="absolute left-0 flex -translate-y-1/2 items-center gap-4"
                      style={{ top: `${(index / 6) * 100}%` }}
                    >
                      <span
                        className={cn(
                          "flex size-9 items-center justify-center rounded-full font-mono text-[0.6875rem] font-medium transition-colors duration-300",
                          stopped ? "bg-danger text-white" : passed ? "bg-[#0071E3] text-white shadow-[0_0_0_6px_rgba(0,113,227,0.14)]" : "bg-white text-[#6E6E73] ring-1 ring-[#D2D2D7]",
                        )}
                      >
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className={cn("text-[0.9375rem] font-semibold tracking-[-0.01em] transition-colors duration-300", passed ? "text-[#1D1D1F]" : "text-[#86868B]")}>
                        {gate}
                        {stopped ? <span className="sr-only"> (denied here)</span> : null}
                      </span>
                    </li>
                  );
                })}
              </ol>
              {/* The request chip rides beside the track. */}
              <motion.div aria-hidden="true" className="absolute left-[9.5rem] -translate-y-1/2 sm:left-[10.5rem]" style={{ top }}>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[0.75rem] whitespace-nowrap shadow-[0_6px_20px_-6px_rgba(0,113,227,0.55)] transition-colors duration-300",
                    denied && done ? "bg-danger text-white shadow-[0_6px_20px_-6px_rgba(220,38,38,0.55)]" : !denied && done ? "bg-success text-white" : "bg-white text-[#1D1D1F] ring-1 ring-[#0071E3]/40",
                  )}
                >
                  {current.chip}
                </span>
              </motion.div>
            </div>

            {/* The explanation */}
            <div className="relative min-h-[10rem] md:min-h-[16rem]" aria-live="polite">
              <AnimatePresence mode="wait" initial={false}>
                {done ? (
                  <motion.div
                    key={`${story}-done`}
                    initial={reduced ? false : { opacity: 0, scale: 1.5, rotate: -10 }}
                    animate={reduced ? undefined : { opacity: 1, scale: 1, rotate: -4, x: denied ? [0, -8, 7, -5, 3, 0] : 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.5, ease: [0.2, 1.4, 0.4, 1] }}
                    className="flex flex-col items-start gap-4"
                  >
                    <span
                      className={cn(
                        "inline-flex items-center gap-3 rounded-[14px] border-[3px] px-5 py-2 font-heading text-[clamp(2.75rem,7vw,4.5rem)] leading-none font-bold tracking-[-0.03em]",
                        denied ? "border-danger text-danger-text" : "border-success text-success-text",
                      )}
                    >
                      <DecisionIcon decision={denied ? "DENY" : "ALLOW"} className="size-[0.7em]" />
                      {denied ? "DENY" : "ALLOW"}
                    </span>
                    <p className="text-[clamp(1.25rem,2.4vw,1.75rem)] leading-snug font-semibold tracking-[-0.02em] text-[#1D1D1F]">{current.outcome}</p>
                    <p className="text-sm text-[#6E6E73]">{denied ? "Decided at gate 03 · Inspection" : "Passed all seven gates"}</p>
                  </motion.div>
                ) : (
                  <motion.div
                    key={`${story}-${reached}`}
                    initial={reduced ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                    transition={{ duration: 0.35 }}
                    className="flex flex-col gap-3"
                  >
                    <p className="font-mono text-xs tracking-[0.12em] text-[#0071E3] uppercase">
                      {reached >= 0 ? `Gate ${String(reached + 1).padStart(2, "0")} · ${GATES[reached]}` : "Incoming"}
                    </p>
                    <p className="text-[clamp(1.5rem,3vw,2.25rem)] leading-[1.2] font-semibold tracking-[-0.025em] text-[#1D1D1F]">{line}</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
