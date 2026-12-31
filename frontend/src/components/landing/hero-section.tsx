"use client";

import { useRef } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { DecisionIcon } from "@/components/checkpoint/decision-mark";
import { BrandMark } from "@/components/brand/brand-mark";
import { GATES } from "@/lib/landing/welcome";
import { cn } from "@/lib/utils";
import { EASE_OUT, SHELL } from "./landing-ui";

/**
 * Hero on #FBFBFD: eyebrow, two-line headline (gradient on line 2), one sentence, a blue pill and a text link.
 * Below it a console window mock tilted back (rotateX 25deg, scale .9) that lies flat as the page scrolls.
 * The figures inside the mock are static sample data and say so.
 */
export function HeroSection() {
  const reduced = useReducedMotion() ?? false;
  return (
    <section id="overview" aria-labelledby="hero-heading" className="relative scroll-mt-12 overflow-x-clip bg-[#FBFBFD] pt-[88px] md:pt-[120px]">
      <div className={cn(SHELL, "flex flex-col items-center text-center")}>
        <motion.div
          className="flex flex-col items-center"
          initial={reduced ? false : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: EASE_OUT }}
        >
          <p className="text-[1.0625rem] font-semibold tracking-[-0.01em] text-[#0071E3]">Runtime security for AI agents</p>
          <h1
            id="hero-heading"
            className="mt-4 font-heading text-[clamp(3rem,10vw,6rem)] leading-[1.02] font-bold tracking-[-0.035em] text-[#1D1D1F]"
          >
            Every agent action.
            <br />
            <span className="text-gradient-accent pb-[0.06em]">Checked first.</span>
          </h1>
          <p className="mt-6 max-w-[34rem] text-[clamp(1.1875rem,2.2vw,1.5rem)] leading-[1.4] tracking-[-0.01em] text-[#6E6E73]">
            Seven gates between your agents and their tools. Allow, review or deny, always with a reason.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-x-7 gap-y-4">
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center rounded-full bg-[#0071E3] px-6 text-[1.0625rem] font-medium text-white transition-colors hover:bg-[#0077ED] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071E3]"
            >
              Open console
            </Link>
            <a
              href="#how-it-works"
              className="inline-flex min-h-11 items-center gap-0.5 rounded-md text-[1.0625rem] text-[#0066CC] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071E3]"
            >
              Watch it work
              <ChevronRight aria-hidden="true" className="size-4" />
            </a>
          </div>
        </motion.div>
      </div>
      <ConsoleMock reduced={reduced} />
    </section>
  );
}

function ConsoleMock({ reduced }: { reduced: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "start 0.2"] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [25, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.9, 1]);

  return (
    <div className="mx-auto mt-16 w-full max-w-[1180px] px-4 pb-[120px] [perspective:1600px] sm:px-6 md:mt-20 md:pb-[160px]">
      <motion.figure
        ref={ref}
        style={reduced ? undefined : { rotateX, scale, transformOrigin: "50% 0%" }}
        className="overflow-hidden rounded-[18px] bg-white shadow-[0_2px_4px_rgba(0,0,0,0.04),0_40px_100px_-30px_rgba(0,0,0,0.28)] ring-1 ring-black/[0.06] will-change-transform"
      >
        <figcaption className="sr-only">
          A picture of the AgentShield console Overview with sample data: allowed, held for review and denied counts,
          and the seven gates in order.
        </figcaption>
        <div aria-hidden="true">
          <div className="flex h-9 items-center gap-2 border-b border-black/[0.06] bg-[#F5F5F7] px-4">
            <span className="size-3 rounded-full bg-[#D2D2D7]" />
            <span className="size-3 rounded-full bg-[#D2D2D7]" />
            <span className="size-3 rounded-full bg-[#D2D2D7]" />
            <span className="ml-auto font-mono text-[0.625rem] tracking-[0.12em] text-[#6E6E73] uppercase">Sample data</span>
          </div>
          <div className="flex text-left">
            <aside className="hidden w-48 shrink-0 flex-col gap-1 bg-[#F5F5F7] p-3 md:flex">
              <div className="mb-3 flex items-center gap-2 px-2 py-1 text-[#1D1D1F]">
                <BrandMark className="size-5" />
                <span className="text-sm font-semibold tracking-[-0.01em]">AgentShield</span>
              </div>
              {["Overview", "Activity", "Reviews", "Pipelines", "Agents", "Tools"].map((item, index) => (
                <span
                  key={item}
                  className={cn(
                    "rounded-[10px] px-3 py-1.5 text-[0.8125rem]",
                    index === 0 ? "bg-white font-medium text-[#0071E3] shadow-[0_1px_3px_rgba(0,0,0,0.08)]" : "text-[#424245]",
                  )}
                >
                  {item}
                </span>
              ))}
            </aside>
            <div className="min-w-0 flex-1 p-5 sm:p-8">
              <div className="flex items-center justify-between gap-4">
                <p className="text-xl font-bold tracking-[-0.02em] text-[#1D1D1F] sm:text-2xl">Overview</p>
                <span className="flex items-center gap-1.5 text-xs text-[#6E6E73]">
                  <span className="size-1.5 rounded-full bg-success" />
                  Gateway online
                </span>
              </div>
              <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-4">
                {(
                  [
                    ["ALLOW", "Allowed", "128"],
                    ["REVIEW", "Held for review", "21"],
                    ["DENY", "Denied", "9"],
                  ] as const
                ).map(([decision, label, value]) => (
                  <div key={decision} className="rounded-[14px] bg-[#F5F5F7] p-3 sm:p-5">
                    <p className="flex items-center gap-1.5 text-[0.6875rem] text-[#6E6E73] sm:text-xs">
                      <DecisionIcon decision={decision} className="size-3.5" />
                      <span className="truncate">{label}</span>
                    </p>
                    <p className="mt-2 text-2xl font-bold tracking-[-0.03em] text-[#1D1D1F] tabular-nums sm:text-[2.5rem] sm:leading-none">{value}</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 rounded-[14px] bg-[#F5F5F7] p-4 sm:p-6">
                <p className="text-xs font-medium text-[#6E6E73]">Live gateway</p>
                <ol className="relative mt-5 grid grid-cols-7 items-start">
                  <span className="absolute inset-x-[7%] top-[5px] h-px bg-[#D2D2D7]" />
                  {GATES.map((gate, index) => (
                    <li key={gate} className="relative flex flex-col items-center gap-2">
                      <span className={cn("size-[11px] rounded-full ring-4 ring-[#F5F5F7]", index === 2 ? "bg-danger" : "bg-[#0071E3]")} />
                      <span className="hidden text-[0.6875rem] text-[#424245] sm:block">{gate}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        </div>
      </motion.figure>
    </div>
  );
}
