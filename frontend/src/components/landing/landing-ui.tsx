"use client";

import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/** Content width shared by every landing section. */
export const SHELL = "mx-auto w-full max-w-[1080px] px-4 sm:px-6";

/** Vertical rhythm of a full section: 120 px on phones, 160 px from md up. */
export const SECTION_Y = "py-[120px] md:py-[160px]";

/** Small uppercase mono label, used on the black cinematic sections and the simulated widgets. */
export function CornerLabel({ children, className, tone = "light" }: { children: React.ReactNode; className?: string; tone?: "light" | "dark" }) {
  return (
    <p
      className={cn(
        "font-mono text-[0.6875rem] font-medium tracking-[0.12em] uppercase",
        tone === "dark" ? "text-white/55" : "text-[#6E6E73]",
        className,
      )}
    >
      {children}
    </p>
  );
}

/** Blue eyebrow above a headline. */
export function Eyebrow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("text-[1.0625rem] font-semibold tracking-[-0.01em] text-[#0071E3]", className)}>{children}</p>;
}

/** Section headline: 48-64 px, weight 700, -0.035em, balanced. The hero uses its own larger size. */
export function SectionTitle({ id, children, className }: { id?: string; children: React.ReactNode; className?: string }) {
  return (
    <h2 id={id} className={cn("font-heading text-[clamp(2.5rem,6vw,4rem)] leading-[1.04] font-bold tracking-[-0.035em] text-balance", className)}>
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
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.8, delay, ease: EASE_OUT }}
    >
      {children}
    </Component>
  );
}
