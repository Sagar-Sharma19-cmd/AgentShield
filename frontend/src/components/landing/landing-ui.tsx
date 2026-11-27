"use client";

import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/** Content width shared by every landing section. */
export const SHELL = "mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8";

/** Small uppercase mono label for a section corner, e.g. "GATE 03 · INSPECTION". */
export function CornerLabel({ children, className, tone = "night" }: { children: React.ReactNode; className?: string; tone?: "night" | "bone" }) {
  return (
    <p
      className={cn(
        "font-mono text-[0.6875rem] font-medium tracking-[0.14em] uppercase",
        tone === "night" ? "text-[#ECE8E1]/55" : "text-[#07080D]/60",
        className,
      )}
    >
      {children}
    </p>
  );
}

/**
 * The single accent word of a headline. On Ink it slides through violet, fuchsia and orange (globals.css,
 * .text-gradient-accent; still under reduced motion). On Bone it is solid Electric Violet #7B2CFF (4.7:1), since
 * the orange end of the gradient would be too light there.
 */
export function Accent({ children, tone = "night" }: { children: React.ReactNode; tone?: "night" | "bone" }) {
  return <span className={tone === "bone" ? "text-[#7B2CFF]" : "text-gradient-accent"}>{children}</span>;
}

/** Big section headline: tight tracking, balanced lines. */
export function SectionTitle({
  id,
  children,
  className,
}: {
  id?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <h2
      id={id}
      className={cn(
        "font-heading text-[clamp(2.1rem,5.2vw,3.75rem)] leading-[1.02] font-semibold tracking-[-0.035em] text-balance",
        className,
      )}
    >
      {children}
    </h2>
  );
}

/** Scroll reveal: a short rise and fade, once. Reduced motion renders the content in place. */
export function Reveal({
  children,
  className,
  delay = 0,
  as = "div",
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  as?: "div" | "li";
}) {
  const reduced = useReducedMotion() ?? false;
  const Component = as === "li" ? motion.li : motion.div;
  if (reduced) {
    const Plain = as;
    return <Plain className={className}>{children}</Plain>;
  }
  return (
    <Component
      className={className}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.6, delay, ease: EASE_OUT }}
    >
      {children}
    </Component>
  );
}
