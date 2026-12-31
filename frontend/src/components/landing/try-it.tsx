"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CornerUpLeft } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { DecisionIcon } from "@/components/checkpoint/decision-mark";
import { evaluatePlayground, PLAYGROUND_EXAMPLES, type PlaygroundResult } from "@/lib/landing/playground";
import { GATES } from "@/lib/landing/welcome";
import { cn } from "@/lib/utils";
import { CornerLabel, Eyebrow, SectionTitle, SHELL } from "./landing-ui";

const STEP_MS = 240;

const TONE = {
  ALLOW: { dot: "bg-success", text: "text-success-text" },
  REVIEW: { dot: "bg-warning", text: "text-warning-text" },
  DENY: { dot: "bg-danger", text: "text-danger-text" },
} as const;

/**
 * "Try it": type a request (or pick an example) and press Enter. The request steps through the seven gates and
 * stops at the one that decides. Everything runs in the browser with lib/landing/playground.ts, a simplified
 * imitation of the default policy; nothing is sent to the gateway, and the UI says so.
 */
export function TryIt() {
  const reduced = useReducedMotion() ?? false;
  const inputId = useId();
  const [value, setValue] = useState("");
  const [result, setResult] = useState<PlaygroundResult | null>(null);
  const [step, setStep] = useState(-1);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  useEffect(() => () => clearInterval(timer.current), []);

  const run = (input: string) => {
    const outcome = evaluatePlayground(input);
    clearInterval(timer.current);
    setResult(outcome);
    if (!outcome) return setStep(-1);
    if (reduced) return setStep(outcome.gate);
    setStep(0);
    let current = 0;
    timer.current = setInterval(() => {
      current += 1;
      setStep(current);
      if (current >= outcome.gate) clearInterval(timer.current);
    }, STEP_MS);
  };

  const finished = result !== null && step >= result.gate;

  return (
    <section id="try-it" aria-labelledby="try-heading" className="scroll-mt-12 bg-[#F5F5F7] py-[120px] md:py-[160px]">
      <div className={cn(SHELL, "max-w-[880px]")}>
        <div className="text-center">
          <Eyebrow>Try it</Eyebrow>
          <SectionTitle id="try-heading" className="mt-2 text-[#1D1D1F]">
            Ask the gateway.
          </SectionTitle>
          <p className="mx-auto mt-4 max-w-[30rem] text-[1.1875rem] leading-[1.45] text-[#6E6E73]">
            Type what an agent wants to do and press Enter.
          </p>
        </div>

        <div className="mt-12 rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_20px_50px_-28px_rgba(0,0,0,0.2)] sm:p-8">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              run(value);
            }}
          >
            <label htmlFor={inputId} className="sr-only">
              Request, for example READ notes/plan.md
            </label>
            <div className="flex items-center gap-2 rounded-[14px] bg-[#F5F5F7] px-4 focus-within:ring-2 focus-within:ring-[#0071E3]">
              <span aria-hidden="true" className="font-mono text-sm text-[#86868B]">
                $
              </span>
              <input
                id={inputId}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="READ notes/plan.md"
                autoComplete="off"
                spellCheck={false}
                maxLength={200}
                className="h-12 min-w-0 flex-1 bg-transparent font-mono text-[0.9375rem] text-[#1D1D1F] outline-none placeholder:text-[#86868B]"
              />
              <button
                type="submit"
                className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full bg-[#0071E3] px-4 text-sm font-medium text-white hover:bg-[#0077ED] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071E3]"
              >
                <CornerUpLeft aria-hidden="true" className="size-3.5 rotate-180 max-sm:hidden" />
                Check
              </button>
            </div>
          </form>
          <ul aria-label="Examples" className="mt-4 flex flex-wrap gap-2">
            {PLAYGROUND_EXAMPLES.map((example) => (
              <li key={example}>
                <button
                  type="button"
                  onClick={() => {
                    setValue(example);
                    run(example);
                  }}
                  className="min-h-9 cursor-pointer rounded-full bg-[#F5F5F7] px-3.5 font-mono text-xs text-[#424245] transition-colors hover:bg-[#E8E8ED] hover:text-[#1D1D1F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071E3]"
                >
                  {example}
                </button>
              </li>
            ))}
          </ul>

          <ol aria-label="Gates" className="relative mt-10 grid grid-cols-7">
            <span aria-hidden="true" className="absolute inset-x-[7%] top-[9px] h-0.5 rounded-full bg-[#E8E8ED]" />
            {GATES.map((gate, index) => {
              const passed = result !== null && index <= step;
              const decided = finished && index === result.gate;
              return (
                <li key={gate} className="relative flex flex-col items-center gap-2">
                  <motion.span
                    animate={decided && !reduced ? { scale: [1, 1.35, 1] } : { scale: 1 }}
                    transition={{ duration: 0.4 }}
                    className={cn(
                      "size-5 rounded-full ring-4 ring-white transition-colors duration-200",
                      decided ? TONE[result.decision].dot : passed ? "bg-[#0071E3]" : "bg-[#E8E8ED]",
                    )}
                  />
                  <span className={cn("text-center text-[0.6875rem] leading-tight tabular-nums sm:text-xs", passed ? "text-[#1D1D1F]" : "text-[#86868B]")}>
                    <span className="max-sm:sr-only">{gate}</span>
                    <span aria-hidden="true" className="sm:hidden">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>

          <div aria-live="polite" className="mt-8 min-h-[5.5rem] rounded-[14px] bg-[#F5F5F7] p-5">
            {finished ? (
              <div className="flex flex-col gap-1.5">
                <p className={cn("flex items-center gap-2 text-lg font-bold tracking-[-0.01em]", TONE[result.decision].text)}>
                  <DecisionIcon decision={result.decision} />
                  {result.decision}
                  <span className="text-sm font-medium text-[#6E6E73]">
                    at gate {String(result.gate + 1).padStart(2, "0")} · {result.gateName}
                  </span>
                </p>
                <p className="text-[0.9375rem] text-[#1D1D1F]">{result.reason}</p>
                <p className="font-mono text-xs break-all text-[#6E6E73]">
                  {result.action} {result.resource}
                </p>
              </div>
            ) : (
              <p className="text-[0.9375rem] text-[#6E6E73]">{result ? "Checking…" : "The decision, the gate that made it and the reason appear here."}</p>
            )}
          </div>
          <CornerLabel className="mt-4 text-center">Simulated · runs in your browser</CornerLabel>
        </div>
      </div>
    </section>
  );
}
