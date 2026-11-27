"use client";

import { useRef } from "react";
import { motion, useScroll, useSpring, useTransform, type MotionValue } from "motion/react";
import { DecisionIcon } from "@/components/checkpoint/decision-mark";
import { cn } from "@/lib/utils";
import type { DecisionType } from "@/types/api";
import { useIsWide, useMotionOff, TiltCard } from "./landing-fx";
import { CornerLabel, SectionTitle, SHELL } from "./landing-ui";

interface DecisionCardData {
  decision: DecisionType;
  gate: string;
  line: string;
  detail: string;
  share: string;
}

/** One example run (simulated): the three outcomes and an illustrative share of requests for each. */
const CARDS: readonly DecisionCardData[] = [
  { decision: "ALLOW", gate: "Gate 07 · Decision", line: "Build and test", detail: "token redeemed", share: "72%" },
  { decision: "REVIEW", gate: "Gate 04 · Policy", line: "docker push", detail: "approved by priya · claimed", share: "18%" },
  { decision: "DENY", gate: "Gate 03 · Inspection", line: "READ .env", detail: "secret detected", share: "10%" },
];

const TINT: Record<DecisionType, string> = {
  ALLOW: "from-success/25 via-success/[0.06] border-success/30",
  REVIEW: "from-warning/25 via-warning/[0.06] border-warning/30",
  DENY: "from-danger/25 via-danger/[0.06] border-danger/30",
};

const TEXT: Record<DecisionType, string> = {
  ALLOW: "text-success-text",
  REVIEW: "text-warning-text",
  DENY: "text-danger-text",
};

/**
 * Three large glass cards, stacked and tilted like a palette, that fan out into a row on scroll with spring
 * physics (from lg up). Below lg, and with reduced motion, they sit in a plain column/row. Hover tilts a card
 * in 3D with a glare.
 */
export function DecisionCards() {
  const ref = useRef<HTMLDivElement>(null);
  const wide = useIsWide();
  const still = useMotionOff();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "center 0.55"] });
  const spread = useSpring(useTransform(scrollYProgress, [0, 1], [0, 1], { clamp: true }), { stiffness: 90, damping: 18, mass: 0.6 });
  const fan = wide && !still;

  return (
    <section aria-labelledby="decisions-heading" className="relative py-24 sm:py-32">
      <div className={SHELL}>
        <div className="mb-14 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <SectionTitle id="decisions-heading">
              Three answers. <span className="text-gradient-accent">Always</span> a reason.
            </SectionTitle>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#ECE8E1]/70">
              ALLOW, REVIEW or DENY, with the gate that decided and why. The percentages are one example run, not
              live data.
            </p>
          </div>
          <CornerLabel className="sm:text-right">Example run · simulated</CornerLabel>
        </div>

        <div ref={ref} className={cn("relative", fan ? "h-[22rem]" : "")}>
          <ol className={cn(fan ? "absolute inset-0" : "grid gap-5 md:grid-cols-3")}>
            {CARDS.map((card, index) => (
              <FannedCard key={card.decision} card={card} offset={index - 1} spread={spread} fan={fan} />
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function FannedCard({ card, offset, spread, fan }: { card: DecisionCardData; offset: number; spread: MotionValue<number>; fan: boolean }) {
  // Stacked: overlapping in the centre, rotated like a fanned palette. Spread: a row of three.
  const x = useTransform(spread, (value) => `calc(-50% + ${offset * (14 + value * 92)}%)`);
  const rotate = useTransform(spread, (value) => offset * 9 * (1 - value));
  const y = useTransform(spread, (value) => Math.abs(offset) * 26 * (1 - value));

  const body = (
    <TiltCard className="h-full rounded-3xl">
      <article
        className={cn(
          "glass relative flex h-full min-h-[13rem] flex-col gap-8 sm:min-h-[18rem] justify-between overflow-hidden rounded-3xl bg-gradient-to-br to-transparent p-6",
          TINT[card.decision],
        )}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-2">
            <p className={cn("flex items-center gap-2 font-mono text-xs font-semibold tracking-[0.16em]", TEXT[card.decision])}>
              <DecisionIcon decision={card.decision} className="size-4" />
              {card.decision}
            </p>
            <CornerLabel>{card.gate}</CornerLabel>
          </div>
          <div className="text-right">
            <p className="font-heading text-5xl leading-none font-semibold tracking-[-0.04em] text-[#ECE8E1] tabular-nums">{card.share}</p>
            <p className="mt-1 font-mono text-[0.625rem] tracking-[0.14em] text-[#ECE8E1]/50 uppercase">example run</p>
          </div>
        </div>
        <div>
          <h3 className="font-heading text-2xl font-semibold tracking-[-0.02em] text-[#ECE8E1]">{card.line}</h3>
          <p className="mt-1 font-mono text-sm text-[#ECE8E1]/70">{card.detail}</p>
        </div>
      </article>
    </TiltCard>
  );

  if (!fan) return <li className="min-w-0">{body}</li>;
  return (
    <motion.li
      className="absolute top-0 left-1/2 h-[19rem] w-[min(23rem,31%)]"
      style={{ x, y, rotate, zIndex: offset === 0 ? 4 : 2 - offset }}
    >
      {body}
    </motion.li>
  );
}
