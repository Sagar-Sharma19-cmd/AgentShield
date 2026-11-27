"use client";

import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";

const FINE_QUERY = "(hover: hover) and (pointer: fine)";
const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function useMedia(query: string, server = false): boolean {
  return useSyncExternalStore(
    (callback) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", callback);
      return () => list.removeEventListener("change", callback);
    },
    () => window.matchMedia(query).matches,
    () => server,
  );
}

/** Desktop pointer and motion allowed: the only case for magnetic buttons, tilt and the cursor glow. */
export function useRichPointer(): boolean {
  const fine = useMedia(FINE_QUERY);
  const reduced = useMedia(REDUCED_QUERY, true);
  return fine && !reduced;
}

/**
 * Hero headline: letters rise from a blur, staggered (CSS animation, so it plays from the first paint, and the
 * global reduced-motion guard makes it instant). The accent word slides through violet, fuchsia and orange.
 * The h1 carries the plain sentence for assistive technology; the split letters are hidden from it.
 */
export function KineticHeadline({ id, before, accent, after, className }: { id: string; before: string; accent: string; after: string; className?: string }) {
  let index = 0;
  const letters = (text: string) =>
    text.split(" ").map((word, wordIndex, words) => (
      // The space sits between the inline-block words; inside one it would collapse.
      <Fragment key={`${word}-${wordIndex}`}>
        <span className="inline-block whitespace-nowrap">
          {Array.from(word).map((letter) => (
            <span key={index} className="kinetic-letter" style={{ "--i": index++ } as React.CSSProperties}>
              {letter}
            </span>
          ))}
        </span>
        {wordIndex < words.length - 1 ? " " : null}
      </Fragment>
    ));
  const beforeLetters = letters(before);
  const accentIndex = index;
  index += 3;
  const afterLetters = letters(after);
  return (
    <h1 id={id} aria-label={`${before} ${accent} ${after}`} className={className}>
      <span aria-hidden="true">
        {beforeLetters}{" "}
        <span className="kinetic-letter whitespace-nowrap" style={{ "--i": accentIndex } as React.CSSProperties}>
          <span className="text-gradient-accent pb-[0.08em]">{accent}</span>
        </span>{" "}
        {afterLetters}
      </span>
    </h1>
  );
}

/** Pulls its child a few pixels toward the pointer, springing back on leave. Desktop pointer only. */
export function Magnetic({ children, strength = 0.28, className }: { children: React.ReactNode; strength?: number; className?: string }) {
  const rich = useRichPointer();
  const x = useSpring(0, { stiffness: 220, damping: 16, mass: 0.4 });
  const y = useSpring(0, { stiffness: 220, damping: 16, mass: 0.4 });
  return (
    <motion.span
      className={cn("inline-flex", className)}
      style={{ x, y }}
      onPointerMove={(event) => {
        if (!rich) return;
        const box = event.currentTarget.getBoundingClientRect();
        x.set((event.clientX - box.left - box.width / 2) * strength);
        y.set((event.clientY - box.top - box.height / 2) * strength);
      }}
      onPointerLeave={() => {
        x.set(0);
        y.set(0);
      }}
    >
      {children}
    </motion.span>
  );
}

/** A soft violet light that follows the cursor on desktop. Transform-only, one rAF per pointer move. */
export function CursorGlow() {
  const rich = useRichPointer();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!rich) return;
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (ref.current) ref.current.style.transform = `translate3d(${event.clientX - 200}px, ${event.clientY - 200}px, 0)`;
        if (ref.current) ref.current.style.opacity = "1";
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, [rich]);
  if (!rich) return null;
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-50 size-[400px] rounded-full opacity-0 mix-blend-screen transition-opacity duration-500"
      style={{ background: "radial-gradient(closest-side, rgba(123,44,255,0.16), rgba(240,33,139,0.06) 55%, transparent)" }}
    />
  );
}

/**
 * Card that tilts toward the cursor in 3D with a glare that follows it. Flat on touch screens and with reduced
 * motion (the pattern of the 21st.dev "Tilt Card" components, written here so no paid code is copied).
 */
export function TiltCard({ children, className }: { children: React.ReactNode; className?: string }) {
  const rich = useRichPointer();
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const rotateX = useSpring(useTransform(py, [0, 1], [9, -9]), { stiffness: 180, damping: 18 });
  const rotateY = useSpring(useTransform(px, [0, 1], [-11, 11]), { stiffness: 180, damping: 18 });
  const glare = useTransform([px, py], ([x, y]) => `radial-gradient(28rem circle at ${(x as number) * 100}% ${(y as number) * 100}%, rgba(255,255,255,0.16), transparent 45%)`);
  const [hover, setHover] = useState(false);
  return (
    <motion.div
      className={cn("relative [transform-style:preserve-3d]", className)}
      style={rich ? { rotateX, rotateY, transformPerspective: 900 } : undefined}
      onPointerMove={(event) => {
        if (!rich) return;
        const box = event.currentTarget.getBoundingClientRect();
        px.set((event.clientX - box.left) / box.width);
        py.set((event.clientY - box.top) / box.height);
      }}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => {
        setHover(false);
        px.set(0.5);
        py.set(0.5);
      }}
    >
      {children}
      {rich ? (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
          style={{ background: glare, opacity: hover ? 1 : 0 }}
        />
      ) : null}
    </motion.div>
  );
}

export function useIsWide(query = "(min-width: 1024px)"): boolean {
  return useMedia(query);
}

export function useMotionOff(): boolean {
  return useReducedMotion() ?? false;
}
