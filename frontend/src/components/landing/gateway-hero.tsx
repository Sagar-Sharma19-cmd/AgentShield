"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { DecisionIcon } from "@/components/checkpoint/decision-mark";
import { addToTally, EMPTY_TALLY, type Tally } from "@/lib/landing/welcome";
import type { DecisionType } from "@/types/api";
import { GatewayAnimation } from "./gateway-animation";
import { CornerLabel } from "./landing-ui";

/** three.js and the scene are downloaded only when WebGL will actually be used. */
const GatewayCore = dynamic(() => import("./gateway-core"), { ssr: false, loading: () => null });

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReduced(callback: () => void) {
  const query = window.matchMedia(REDUCED_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

type Mode = "pending" | "webgl" | "fallback";

/**
 * The hero visual. WebGL available and motion allowed: the Gateway Core scene with live (simulated) counters.
 * Reduced motion, no WebGL, or a scene that fails to start: the 2D gate-lines animation, which itself shows a
 * still frame under reduced motion. The box has a fixed height from the first paint, so nothing shifts.
 */
export function GatewayHero() {
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED_QUERY).matches, () => false);
  const webgl = useSyncExternalStore(
    () => () => undefined,
    () => hasWebGLCached(),
    () => null,
  );
  const [failed, setFailed] = useState(false);
  const mode: Mode = webgl === null ? "pending" : reduced || !webgl || failed ? "fallback" : "webgl";

  if (mode === "fallback") return <GatewayAnimation />;
  return <CoreFrame active={mode === "webgl"} onUnavailable={() => setFailed(true)} />;
}

let webglCache: boolean | undefined;
function hasWebGLCached(): boolean {
  if (webglCache === undefined) webglCache = hasWebGL();
  return webglCache;
}

function CoreFrame({ active, onUnavailable }: { active: boolean; onUnavailable: () => void }) {
  const [tally, setTally] = useState<Tally>(EMPTY_TALLY);
  // Outcomes arrive per frame; they are batched into React state a few times a second.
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
    <figure className="glass relative overflow-hidden rounded-3xl">
      <figcaption className="sr-only">
        A simulated 3D view of the AgentShield gateway: seven rings, one per gate, from Identity to Decision.
        Allowed requests pass through and exit, requests held for review circle a ring until approved, and denied
        requests stop at the ring that decided and burst.
      </figcaption>
      <div className="relative h-[24rem] sm:h-[30rem] lg:h-[34rem]">
        {active ? <GatewayCore onOutcome={onOutcome} onUnavailable={onUnavailable} /> : null}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-4 sm:p-5">
          <CornerLabel className="flex items-center gap-2">
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full rounded-full bg-[#7B2CFF] opacity-70 motion-safe:animate-ping" />
              <span className="relative inline-flex size-1.5 rounded-full bg-[#7B2CFF]" />
            </span>
            Live · 7 gates
          </CornerLabel>
          <CornerLabel>Simulated</CornerLabel>
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#07080D] to-transparent" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE8E1]/[0.08] px-4 py-3 sm:px-5">
        <dl className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-xs">
          {(["ALLOW", "REVIEW", "DENY"] as const).map((decision) => (
            <div key={decision} className="flex items-center gap-1.5">
              <DecisionIcon decision={decision} />
              <dt className="text-[#ECE8E1]/60">{decision === "ALLOW" ? "allowed" : decision === "REVIEW" ? "review" : "denied"}</dt>
              <dd className="min-w-[3ch] text-[#ECE8E1] tabular-nums">{tally[decision]}</dd>
            </div>
          ))}
        </dl>
        <CornerLabel>Simulated requests · not live traffic</CornerLabel>
        {/* On phones the floating ring labels would overlap, so the gate order is listed here instead. */}
        <p className="w-full font-mono text-[0.625rem] leading-relaxed tracking-[0.12em] text-[#ECE8E1]/55 uppercase sm:hidden">
          Identity → Permission → Inspection → Policy → Risk → Trajectory → Decision
        </p>
      </div>
    </figure>
  );
}
