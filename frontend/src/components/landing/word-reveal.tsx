"use client";

import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from "motion/react";
import { SHELL } from "./landing-ui";

const TEXT = "AI agents don't just talk anymore. They read files. Run commands. Push builds. Who checks them before they act?";
const WORDS = TEXT.split(" ");

/**
 * A pinned paragraph whose words darken from #D2D2D7 to #1D1D1F one after another as the page scrolls. The
 * paragraph is plain text for assistive technology; reduced motion shows it fully dark.
 */
export function WordReveal() {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });

  if (reduced) {
    return (
      <section aria-label="Why it matters" className="bg-white py-[120px] md:py-[160px]">
        <p className={`${SHELL} max-w-[980px] font-heading text-[clamp(2rem,5vw,3.5rem)] leading-[1.12] font-bold tracking-[-0.03em] text-[#1D1D1F]`}>{TEXT}</p>
      </section>
    );
  }

  return (
    <section aria-label="Why it matters" ref={ref} className="relative h-[220vh] bg-white">
      <div className="sticky top-0 flex h-svh items-center">
        <p className={`${SHELL} max-w-[980px] font-heading text-[clamp(2rem,5vw,3.5rem)] leading-[1.12] font-bold tracking-[-0.03em]`}>
          <span className="sr-only">{TEXT}</span>
          <span aria-hidden="true">
            {WORDS.map((word, index) => (
              <Word key={index} progress={scrollYProgress} start={(index / WORDS.length) * 0.8 + 0.05} end={((index + 1) / WORDS.length) * 0.8 + 0.05}>
                {word}
              </Word>
            ))}
          </span>
        </p>
      </div>
    </section>
  );
}

function Word({ children, progress, start, end }: { children: string; progress: MotionValue<number>; start: number; end: number }) {
  const color = useTransform(progress, [start, end], ["#D2D2D7", "#1D1D1F"]);
  return (
    <>
      <motion.span style={{ color }}>{children}</motion.span>{" "}
    </>
  );
}
