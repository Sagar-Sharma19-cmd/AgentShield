"use client";

import { motion, useReducedMotion } from "motion/react";
import { GATE_ICONS } from "@/components/checkpoint/gate-mark";
import type { Gate } from "@/lib/checkpoint/gates";
import { GATE_LINES, GATES, layerNumber, type GateName } from "@/lib/landing/welcome";
import { Accent, CornerLabel, EASE_OUT, Reveal, SectionTitle, SHELL } from "./landing-ui";

const ICON_GATE: Record<GateName, Gate> = {
  Identity: "IDENTITY",
  Permission: "PERMISSION",
  Inspection: "INSPECTION",
  Policy: "POLICY",
  Risk: "RISK_ENGINE",
  Trajectory: "TRAJECTORY",
  Decision: "PASSED",
};

/** The seven gates as a stepper: horizontal from lg, vertical below. The connector fills in order on reveal. */
export function HowItWorks() {
  const reduced = useReducedMotion() ?? false;
  return (
    <section id="how-it-works" aria-labelledby="how-heading" className="relative scroll-mt-20 py-24 sm:py-32">
      <div className={SHELL}>
        <div className="mb-14 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <Reveal className="max-w-2xl">
            <SectionTitle id="how-heading">
              Seven gates, in a <Accent>fixed</Accent> order.
            </SectionTitle>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#ECE8E1]/70">
              The agent sends what it wants to do before it does it. Each gate can stop the request; none can wave
              through something an earlier gate refused.
            </p>
          </Reveal>
          <CornerLabel className="sm:text-right">Escalate-only</CornerLabel>
        </div>

        <ol className="relative grid gap-0 lg:grid-cols-7 lg:gap-4">
          {/* Connector: vertical on small screens, horizontal from lg. */}
          <span aria-hidden="true" className="absolute top-5 bottom-5 left-5 w-px bg-[#ECE8E1]/10 lg:top-5 lg:right-[7%] lg:bottom-auto lg:left-[7%] lg:h-px lg:w-auto" />
          <motion.span
            aria-hidden="true"
            className="absolute top-5 left-5 h-[calc(100%-2.5rem)] w-px origin-top bg-[#7B2CFF] lg:right-[7%] lg:left-[7%] lg:h-px lg:w-auto lg:origin-left"
            initial={reduced ? false : { scaleY: 0, scaleX: 0 }}
            whileInView={{ scaleY: 1, scaleX: 1 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 1.6, ease: EASE_OUT }}
          />
          {GATES.map((gate, index) => {
            const Icon = GATE_ICONS[ICON_GATE[gate]];
            return (
              <motion.li
                key={gate}
                className="relative flex gap-4 pb-8 last:pb-0 lg:flex-col lg:gap-3 lg:pb-0"
                initial={reduced ? false : { opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.4 }}
                transition={{ duration: 0.5, delay: reduced ? 0 : 0.12 + index * 0.16, ease: EASE_OUT }}
              >
                <span className="relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full border border-[#7B2CFF]/50 bg-[#0B0C13] shadow-[0_0_18px_-4px_rgba(123,44,255,0.7)] lg:mx-auto">
                  <Icon aria-hidden="true" className="size-4 text-[#ECE8E1]" />
                </span>
                <div className="flex flex-col gap-1.5 pt-1.5 lg:pt-0 lg:text-center">
                  <p className="font-mono text-[0.625rem] tracking-[0.14em] text-[#ECE8E1]/50 uppercase">Gate {layerNumber(index)}</p>
                  <h3 className="font-heading text-base font-semibold tracking-[-0.01em] text-[#ECE8E1]">{gate}</h3>
                  <p className="text-sm leading-relaxed text-[#ECE8E1]/65">{GATE_LINES[gate]}</p>
                </div>
              </motion.li>
            );
          })}
        </ol>

        <Reveal className="mt-14 rounded-xl border border-[#ECE8E1]/10 bg-[#ECE8E1]/[0.03] px-5 py-4">
          <p className="text-sm leading-relaxed text-[#ECE8E1]/80">
            <span className="font-mono text-xs tracking-[0.12em] text-[#ECE8E1] uppercase">Escalate-only:</span> later
            gates can only make a decision stricter. Risk and Trajectory can turn an ALLOW into a REVIEW, and a
            permission denial ends evaluation before policy runs.
          </p>
        </Reveal>
      </div>
    </section>
  );
}
