"use client";

import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from "motion/react";
import { LAYERS, layerNumber } from "@/lib/landing/welcome";
import { Accent, CornerLabel, SectionTitle, SHELL } from "./landing-ui";

/** Collapsed and fully separated spacing between layers, in px. The box is sized for the separated stack. */
const COLLAPSED = 14;
const EXPANDED = 92;
const SLAB_HEIGHT = 64;
const STACK_HEIGHT = (LAYERS.length - 1) * EXPANDED + SLAB_HEIGHT;

/**
 * "What's inside." on Bone: an exploded vertical view of the gateway. Seven isometric layers start pressed
 * together and separate as the section scrolls into view, each with a leader line to its numbered label. The
 * box always has the separated height, so nothing shifts. Reduced motion shows it separated.
 */
export function WhatsInside() {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.95", "center 0.5"] });
  const spread = useTransform(scrollYProgress, [0, 1], [0, 1], { clamp: true });

  return (
    <section id="inside" aria-labelledby="inside-heading" className="relative scroll-mt-20 bg-[#ECE8E1] py-24 text-[#07080D] sm:py-32">
      <div className={SHELL}>
        <div className="mb-14 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <SectionTitle id="inside-heading" className="text-[#07080D]">
              What&apos;s <Accent tone="bone">inside.</Accent>
            </SectionTitle>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#07080D]/70">
              One request, seven layers. Each is a separate, tested component in the gateway; together they are one
              synchronous call that returns ALLOW, REVIEW or DENY.
            </p>
          </div>
          <CornerLabel tone="bone" className="sm:text-right">
            Exploded view · 7 layers
          </CornerLabel>
        </div>

        <div ref={ref} className="relative mx-auto max-w-4xl" style={{ height: STACK_HEIGHT }}>
          <ol aria-label="Gateway layers, top to bottom">
            {LAYERS.map((layer, index) => (
              <Layer key={layer.name} index={index} name={layer.name} line={layer.line} spread={spread} reduced={reduced} />
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Layer({
  index,
  name,
  line,
  spread,
  reduced,
}: {
  index: number;
  name: string;
  line: string;
  spread: MotionValue<number>;
  reduced: boolean;
}) {
  const middle = (LAYERS.length - 1) / 2;
  const separated = (index - middle) * EXPANDED;
  const collapsed = (index - middle) * COLLAPSED;
  const center = (STACK_HEIGHT - SLAB_HEIGHT) / 2;
  const y = useTransform(spread, (value) => center + collapsed + (separated - collapsed) * value);
  const labelOpacity = useTransform(spread, [0.35, 0.9], [0, 1]);

  return (
    <motion.li
      className="absolute inset-x-0 top-0 flex items-center"
      style={{ y: reduced ? center + separated : y, zIndex: LAYERS.length - index, height: SLAB_HEIGHT }}
    >
      <Slab highlight={index === 2} />
      <motion.div className="flex min-w-0 flex-1 items-center" style={{ opacity: reduced ? 1 : labelOpacity }}>
        <span aria-hidden="true" className="h-px w-6 shrink-0 bg-[#07080D]/35 sm:w-16" />
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[#07080D]" />
        <p className="min-w-0 pl-3 text-[0.8125rem] leading-snug text-[#07080D]/70 sm:text-sm">
          <span className="mr-2 font-mono text-[0.6875rem] tracking-[0.1em] text-[#07080D]/55">{layerNumber(index)}</span>
          <span className="font-heading font-semibold text-[#07080D]">{name}:</span> {line}
        </p>
      </motion.div>
    </motion.li>
  );
}

/** An isometric slab: an Ink top face over a darker front edge. Inspection gets the violet gate-glow edge. */
function Slab({ highlight }: { highlight: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 200 64" className="h-14 w-32 shrink-0 sm:h-16 sm:w-[12.5rem]" fill="none">
      <path d="M100 4 L196 28 L100 52 L4 28 Z" fill="#07080D" />
      <path d="M4 28 L100 52 L196 28 L196 36 L100 60 L4 36 Z" fill="#1B1C24" />
      <path d="M100 4 L196 28 L100 52 L4 28 Z" stroke={highlight ? "#7B2CFF" : "#ECE8E1"} strokeOpacity={highlight ? 1 : 0.22} strokeWidth="1.25" />
      <path d="M60 18 L140 38" stroke="#ECE8E1" strokeOpacity=".12" />
      <path d="M60 38 L140 18" stroke="#ECE8E1" strokeOpacity=".12" />
    </svg>
  );
}
