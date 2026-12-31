"use client";

import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from "motion/react";
import { LAYERS, layerNumber } from "@/lib/landing/welcome";
import { CornerLabel, Eyebrow, SectionTitle, SHELL } from "./landing-ui";

/** Collapsed and fully separated spacing between layers, in px. The box is sized for the separated stack. */
const COLLAPSED = 10;
const EXPANDED = 96;
const SLAB_HEIGHT = 80;
const STACK_HEIGHT = (LAYERS.length - 1) * EXPANDED + SLAB_HEIGHT;

/**
 * "What's inside.": an exploded view of the gateway. Seven white slabs (CSS 3D transforms, soft shadows) start
 * pressed together and separate further as the section scrolls, each with a thin leader line to its label. The
 * box always has the separated height, so nothing shifts. Reduced motion shows it separated.
 */
export function WhatsInside() {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.9", "end 0.6"] });
  const spread = useTransform(scrollYProgress, [0, 1], [0, 1], { clamp: true });

  return (
    <section id="inside" aria-labelledby="inside-heading" className="relative scroll-mt-12 overflow-x-clip bg-white py-[120px] text-[#1D1D1F] md:py-[160px]">
      <div className={SHELL}>
        <div className="mb-14 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <Eyebrow>Architecture</Eyebrow>
            <SectionTitle id="inside-heading" className="mt-2">
              What&apos;s inside.
            </SectionTitle>
            <p className="mt-5 max-w-xl text-[1.1875rem] leading-[1.45] text-[#6E6E73]">
              One request, seven layers. Each is a separate, tested component in the gateway; together they are one
              synchronous call that returns ALLOW, REVIEW or DENY.
            </p>
          </div>
          <CornerLabel className="sm:text-right">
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
      <Slab index={index} />
      <motion.div className="flex min-w-0 flex-1 items-center" style={{ opacity: reduced ? 1 : labelOpacity }}>
        <span aria-hidden="true" className="h-px w-5 shrink-0 bg-[#D2D2D7] sm:w-20" />
        <span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-[#86868B]" />
        <p className="min-w-0 pl-3 text-[0.8125rem] leading-snug text-[#6E6E73] sm:text-[0.9375rem]">
          <span className="mr-2 font-mono text-[0.6875rem] tracking-[0.1em] text-[#86868B]">{layerNumber(index)}</span>
          <span className="font-semibold text-[#1D1D1F]">{name}.</span> <span className="max-sm:sr-only">{line}</span>
        </p>
      </motion.div>
    </motion.li>
  );
}

/** A white slab drawn with CSS 3D transforms: a tilted rounded plate with a soft shadow and a thin edge. */
function Slab({ index }: { index: number }) {
  return (
    <div aria-hidden="true" className="flex h-full w-32 shrink-0 items-center justify-center [perspective:900px] sm:w-[15rem]">
      <div
        className="relative h-[4.5rem] w-[6.5rem] rounded-[18px] bg-white sm:h-[8.5rem] sm:w-[12rem]"
        style={{
          transform: "rotateX(62deg) rotateZ(-38deg)",
          boxShadow:
            "0 1px 0 #E8E8ED, 0 2px 0 #E1E1E6, 0 3px 0 #DADADF, 0 4px 0 #D2D2D7, 0 30px 40px -18px rgba(0,0,0,0.22)",
          outline: "1px solid rgba(0,0,0,0.05)",
        }}
      >
        <span className="absolute top-1/2 left-1/2 size-2.5 -translate-1/2 rounded-full" style={{ background: index === 2 ? "#0071E3" : "#E8E8ED" }} />
      </div>
    </div>
  );
}
