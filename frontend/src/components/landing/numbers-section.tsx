"use client";

import { motion, useReducedMotion } from "motion/react";
import { PROOF_POINTS } from "@/lib/landing/welcome";
import { EASE_OUT, SHELL } from "./landing-ui";

/** True numbers on black, each scaling and fading in once. Reduced motion shows them in place. */
export function NumbersSection() {
  const reduced = useReducedMotion() ?? false;
  return (
    <section aria-labelledby="numbers-heading" className="bg-black py-[120px] text-white md:py-[160px]">
      <div className={SHELL}>
        <h2 id="numbers-heading" className="text-center font-heading text-[clamp(2.5rem,6vw,4rem)] leading-[1.04] font-bold tracking-[-0.035em]">
          The numbers.
        </h2>
        <dl className="mt-16 grid grid-cols-2 gap-x-6 gap-y-14 md:mt-24 lg:grid-cols-4">
          {PROOF_POINTS.map((point, index) => (
            <motion.div
              key={point.label}
              className="flex flex-col items-center text-center"
              initial={reduced ? false : { opacity: 0, scale: 0.85 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true, amount: 0.6 }}
              transition={{ duration: 0.9, delay: index * 0.12, ease: EASE_OUT }}
            >
              <dt className="order-last mt-3 text-[0.9375rem] text-white/60">{point.label}</dt>
              <dd className="font-heading text-[clamp(3.25rem,8vw,5.5rem)] leading-none font-bold tracking-[-0.04em] tabular-nums">{point.value}</dd>
            </motion.div>
          ))}
        </dl>
      </div>
    </section>
  );
}
