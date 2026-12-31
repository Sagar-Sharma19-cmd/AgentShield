"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { motion, useScroll, useTransform } from "motion/react";
import { DecisionIcon } from "@/components/checkpoint/decision-mark";
import { addToTally, EMPTY_TALLY, type Tally } from "@/lib/landing/welcome";
import type { DecisionType } from "@/types/api";
import { GatewayAnimation } from "./gateway-animation";
import { CornerLabel, SHELL } from "./landing-ui";

/** three.js and the scene are downloaded only when WebGL will actually be used. */
const GatewayCore = dynamic(() => import("./gateway-core"), { ssr: false, loading: () => null });

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReduced(callback: () => void) {
  const query = window.matchMedia(REDUCED_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

let webglCache: boolean | undefined;
function hasWebGLCached(): boolean {
  if (webglCache === undefined) {
    try {
      const canvas = document.createElement("canvas");
      webglCache = !!(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
    } catch {
      webglCache = false;
    }
  }
  return webglCache;
}

function Headline() {
  return (
    <div className="flex flex-col items-center text-center">
      <h2 id="cinematic-heading" className="font-heading text-[clamp(3rem,9vw,6rem)] leading-[1.02] font-bold tracking-[-0.035em] text-white">
        Fast. Strict. Explained.
      </h2>
      <p className="mt-5 max-w-[30rem] text-[clamp(1.1875rem,2.2vw,1.5rem)] leading-[1.4] tracking-[-0.01em] text-white/65">
        Every decision carries its reason, and fails safe.
      </p>
    </div>
  );
}

/**
 * The black cinematic section. WebGL with motion allowed: the Gateway Core scene full-width in a pinned stage;
 * scroll adds rotation and dollies the camera in, on top of its idle motion. Reduced motion, no WebGL, or a scene
 * that fails to start: the headline above the 2D gate-lines animation (itself a still frame under reduced motion).
 */
export function GatewayCinematic() {
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED_QUERY).matches, () => false);
  const webgl = useSyncExternalStore(() => () => undefined, hasWebGLCached, () => null);
  const [failed, setFailed] = useState(false);
  const fallback = webgl !== null && (reduced || !webgl || failed);

  if (fallback) {
    return (
      <section aria-labelledby="cinematic-heading" className="bg-black py-[120px] md:py-[160px]">
        <div className={SHELL}>
          <Headline />
          <div className="mt-14">
            <GatewayAnimation />
          </div>
        </div>
      </section>
    );
  }
  return <CinematicStage active={webgl === true} onUnavailable={() => setFailed(true)} />;
}

function CinematicStage({ active, onUnavailable }: { active: boolean; onUnavailable: () => void }) {
  const sectionRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ["start end", "end start"] });
  const textOpacity = useTransform(scrollYProgress, [0.25, 0.4, 0.7, 0.85], [0, 1, 1, 0]);
  const textY = useTransform(scrollYProgress, [0.25, 0.45], [40, 0]);

  const [tally, setTally] = useState<Tally>(EMPTY_TALLY);
  const pending = useRef<DecisionType[]>([]);
  const onOutcome = useCallback((decision: DecisionType) => {
    pending.current.push(decision);
  }, []);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      if (pending.current.length === 0) return;
      const batch = pending.current.splice(0);
      setTally((current) => batch.reduce(addToTally, current));
    }, 400);
    return () => clearInterval(timer);
  }, [active]);

  return (
    <section ref={sectionRef} aria-labelledby="cinematic-heading" className="relative h-[200vh] bg-black">
      <figure className="sticky top-0 h-svh overflow-hidden">
        <figcaption className="sr-only">
          A simulated 3D view of the gateway: seven rings, one per gate. Allowed requests pass through, requests held for
          review circle a ring, and denied requests stop at the ring that decided.
        </figcaption>
        {active ? <GatewayCore onOutcome={onOutcome} onUnavailable={onUnavailable} scroll={scrollYProgress} /> : null}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black to-transparent" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black to-transparent" />
        <motion.div style={{ opacity: textOpacity, y: textY }} className="pointer-events-none absolute inset-x-0 top-[12svh] px-4">
          <Headline />
        </motion.div>
        <div className={`${SHELL} absolute inset-x-0 bottom-6 flex flex-wrap items-center justify-between gap-3`}>
          <dl aria-hidden="true" className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-xs">
            {(["ALLOW", "REVIEW", "DENY"] as const).map((decision) => (
              <div key={decision} className="flex items-center gap-1.5">
                <DecisionIcon decision={decision} />
                <dt className="text-white/55">{decision === "ALLOW" ? "allowed" : decision === "REVIEW" ? "review" : "denied"}</dt>
                <dd className="min-w-[3ch] text-white tabular-nums">{tally[decision]}</dd>
              </div>
            ))}
          </dl>
          <CornerLabel tone="dark">Simulated requests · not live traffic</CornerLabel>
        </div>
      </figure>
    </section>
  );
}
