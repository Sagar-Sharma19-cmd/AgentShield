"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Braces, Workflow, Wrench, type LucideIcon } from "lucide-react";
import { useAnimate, useInView, useReducedMotion } from "motion/react";
import { DecisionIcon } from "@/components/checkpoint/decision-mark";
import {
  addToTally,
  AGENTS,
  EMPTY_TALLY,
  formatElapsed,
  GATES,
  GATEWAY_SCRIPT,
  gatePosition,
  gatesVisited,
  type AgentId,
  type GatewayEvent,
  type Tally,
} from "@/lib/landing/welcome";
import { cn } from "@/lib/utils";
import type { DecisionType } from "@/types/api";
import { CornerLabel } from "./landing-ui";

type GlowTone = "pass" | "allow" | "review" | "deny";
type PillPhase = "travel" | "flagged" | "review" | "approved" | "deny" | "allow";

const AGENT_ICONS: Record<AgentId, LucideIcon> = { mcp: Bot, ci: Workflow, sdk: Braces };
const LANE_OF: Record<AgentId, number> = { mcp: 0, ci: 1, sdk: 2 };
const LAST_GATE = GATES.length - 1;
const SPAWN_EVERY_MS = 1400;
const REVIEW_PARK_MS = 3400;

/** Gate-line glow per tone. Violet is the brand "checking" glow; green, amber and red mean only ALLOW, REVIEW, DENY. */
const GLOW_CLASS: Record<GlowTone, string> = {
  pass: "bg-[#0071E3] shadow-[0_0_14px_2px_rgba(123,44,255,0.75)]",
  allow: "bg-success shadow-[0_0_14px_2px_color-mix(in_oklch,var(--success)_70%,transparent)]",
  review: "bg-warning shadow-[0_0_14px_2px_color-mix(in_oklch,var(--warning)_70%,transparent)]",
  deny: "bg-danger shadow-[0_0_16px_3px_color-mix(in_oklch,var(--danger)_75%,transparent)]",
};

const PILL_TONE: Record<PillPhase, string> = {
  travel: "border-[#ECE8E1]/15 bg-[#11121B] text-[#ECE8E1]/85",
  flagged: "border-warning/50 bg-[#1A1509] text-warning-text",
  review: "border-warning/60 bg-[#1A1509] text-warning-text",
  approved: "border-success/60 bg-[#0B1A12] text-success-text",
  allow: "border-success/60 bg-[#0B1A12] text-success-text",
  deny: "border-danger/70 bg-[#1D0B0B] text-danger-text",
};

const HEAD_TONE: Record<PillPhase, string> = {
  travel: "bg-[#0071E3]",
  flagged: "bg-warning",
  review: "bg-warning",
  approved: "bg-success",
  allow: "bg-success",
  deny: "bg-danger",
};

interface ActivePill {
  id: number;
  event: GatewayEvent;
}

interface LogEntry {
  id: number;
  event: GatewayEvent;
  decision: DecisionType;
  note: string;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The hero's live gateway: agents on the left emit request pills that cross the seven gate lines. ALLOW exits
 * to Tools in green, DENY stops at its deciding gate in red with the reason, REVIEW parks in amber at Decision
 * with a reviewer timer and is then approved. A scripted, looping simulation (lib/landing/welcome.ts), labelled
 * as one, decorative for assistive technology (the caption says what it shows). It only spawns while on screen;
 * with reduced motion it renders one still frame with all three outcomes.
 */
export function GatewayAnimation() {
  const reduced = useReducedMotion() ?? false;
  const rootRef = useRef<HTMLElement>(null);
  const inView = useInView(rootRef, { amount: 0.2 });
  const [pills, setPills] = useState<ActivePill[]>([]);
  const [glows, setGlows] = useState<Record<number, { tone: GlowTone; key: number }>>({});
  const [toolsLit, setToolsLit] = useState(0);
  const [tally, setTally] = useState<Tally>(EMPTY_TALLY);
  const [log, setLog] = useState<LogEntry[]>([]);
  const cursor = useRef(0);
  const nextId = useRef(1);
  const glowKey = useRef(0);
  const glowTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  const lightGate = useCallback((gate: number, tone: GlowTone, holdMs: number) => {
    const key = ++glowKey.current;
    setGlows((current) => ({ ...current, [gate]: { tone, key } }));
    clearTimeout(glowTimers.current[gate]);
    glowTimers.current[gate] = setTimeout(() => {
      setGlows((current) => (current[gate]?.key === key ? omit(current, gate) : current));
    }, holdMs);
  }, []);

  useEffect(() => {
    const timers = glowTimers.current;
    return () => Object.values(timers).forEach(clearTimeout);
  }, []);

  const record = useCallback((id: number, event: GatewayEvent, decision: DecisionType, note: string) => {
    setTally((current) => addToTally(current, decision));
    setLog((current) => [{ id: id * 10 + current.length, event, decision, note }, ...current].slice(0, 3));
  }, []);

  const finish = useCallback((id: number) => setPills((current) => current.filter((pill) => pill.id !== id)), []);
  const lightTools = useCallback(() => setToolsLit((count) => count + 1), []);

  // Spawn the next scripted request while the figure is on screen, at most one pill per agent lane.
  useEffect(() => {
    if (reduced || !inView) return;
    const spawn = () => {
      setPills((current) => {
        const event = GATEWAY_SCRIPT[cursor.current % GATEWAY_SCRIPT.length];
        if (current.some((pill) => pill.event.agent === event.agent)) return current;
        cursor.current += 1;
        return [...current, { id: nextId.current++, event }];
      });
    };
    spawn();
    const timer = setInterval(spawn, SPAWN_EVERY_MS);
    return () => clearInterval(timer);
  }, [reduced, inView]);

  useEffect(() => {
    if (toolsLit === 0) return;
    const timer = setTimeout(() => setToolsLit(0), 600);
    return () => clearTimeout(timer);
  }, [toolsLit]);

  return (
    <figure
      ref={rootRef}
      className="relative overflow-hidden rounded-2xl border border-[#ECE8E1]/10 bg-[#0A0A0C] p-3 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)] backdrop-blur-sm sm:p-5"
    >
      <figcaption className="sr-only">
        A simulated animation of the AgentShield gateway. Requests from Claude via MCP, Jenkins CI and a custom SDK
        pass seven gates: Identity, Permission, Inspection, Policy, Risk, Trajectory and Decision. Allowed requests
        reach the tools, denied requests stop at the gate that decided with the reason, and requests held for review
        wait for a human approval.
      </figcaption>

      <div aria-hidden="true">
        <div className="mb-3 flex items-center justify-between gap-3">
          <CornerLabel tone="dark" className="flex items-center gap-2">
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full rounded-full bg-[#0071E3] opacity-70 motion-safe:animate-ping" />
              <span className="relative inline-flex size-1.5 rounded-full bg-[#0071E3]" />
            </span>
            Live · 7 gates
          </CornerLabel>
          <CornerLabel tone="dark">Simulated</CornerLabel>
        </div>

        <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.5rem] gap-x-2 sm:grid-cols-[8.25rem_minmax(0,1fr)_4.5rem] sm:gap-x-3">
          {/* Agents */}
          <ul className="grid grid-rows-3">
            {AGENTS.map((agent) => {
              const Icon = AGENT_ICONS[agent.id];
              return (
                <li key={agent.id} className="flex h-16 items-center">
                  <span className="flex w-full items-center gap-2 rounded-lg border border-[#ECE8E1]/10 bg-[#ECE8E1]/[0.03] px-2 py-2 max-sm:flex-col max-sm:gap-0.5 max-sm:px-1">
                    <Icon className="size-4 shrink-0 text-[#ECE8E1]/70" />
                    <span className="truncate text-xs font-medium text-[#ECE8E1]/85 max-sm:hidden">{agent.name}</span>
                    <span className="font-mono text-[0.5625rem] tracking-wider text-[#ECE8E1]/70 sm:hidden">{agent.short}</span>
                  </span>
                </li>
              );
            })}
          </ul>

          {/* Track */}
          <div className="relative h-48 overflow-hidden rounded-lg border border-[#ECE8E1]/[0.06] bg-[#07080D]/70">
            {[1, 2].map((divider) => (
              <div key={divider} className="absolute inset-x-0 h-px bg-[#ECE8E1]/[0.04]" style={{ top: `${(divider * 100) / 3}%` }} />
            ))}
            {GATES.map((name, index) => {
              const glow = glows[index];
              return (
                <div key={name} className="absolute inset-y-0 w-px -translate-x-1/2" style={{ left: `${gatePosition(index)}%` }}>
                  <div className="absolute inset-0 bg-[#ECE8E1]/[0.12]" />
                  <div
                    className={cn(
                      "absolute inset-0 transition-opacity duration-300",
                      glow ? cn("opacity-100", GLOW_CLASS[glow.tone]) : "opacity-0",
                    )}
                  />
                </div>
              );
            })}
            {reduced ? <StillFrame /> : null}
            {pills.map((pill) => (
              <Pill
                key={pill.id}
                pill={pill}
                lightGate={lightGate}
                lightTools={lightTools}
                record={record}
                finish={finish}
              />
            ))}
          </div>

          {/* Tools */}
          <div
            className={cn(
              "flex h-48 flex-col items-center justify-center gap-1.5 rounded-lg border bg-[#ECE8E1]/[0.03] transition-[border-color,box-shadow] duration-300",
              toolsLit ? "border-success/60 shadow-[0_0_24px_-4px_color-mix(in_oklch,var(--success)_60%,transparent)]" : "border-[#ECE8E1]/10",
            )}
          >
            <Wrench className={cn("size-4 transition-colors", toolsLit ? "text-success-text" : "text-[#ECE8E1]/70")} />
            <span className="text-xs font-medium text-[#ECE8E1]/85 max-sm:hidden">Tools</span>
          </div>

          {/* Gate labels, under the track */}
          <div className="relative col-start-2 mt-2 h-[4.75rem] sm:h-5">
            {GATES.map((name, index) => (
              <span
                key={name}
                className={cn(
                  "absolute top-0 -translate-x-1/2 font-mono text-[0.5625rem] tracking-[0.1em] whitespace-nowrap uppercase transition-colors sm:text-[0.625rem]",
                  "max-sm:[writing-mode:vertical-rl]",
                  glows[index] ? "text-[#ECE8E1]" : "text-[#ECE8E1]/55",
                )}
                style={{ left: `${gatePosition(index)}%` }}
              >
                {name}
              </span>
            ))}
          </div>
        </div>

        {/* Counter strip and latest decisions */}
        <div className="mt-3 flex flex-col gap-3 border-t border-[#ECE8E1]/[0.08] pt-3 sm:flex-row sm:items-start sm:justify-between">
          <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs">
            {(["ALLOW", "REVIEW", "DENY"] as const).map((decision) => (
              <div key={decision} className="flex items-center gap-1.5">
                <DecisionIcon decision={decision} />
                <dt className="text-[#ECE8E1]/60">{decision === "ALLOW" ? "allowed" : decision === "REVIEW" ? "review" : "denied"}</dt>
                <dd className="text-[#ECE8E1] tabular-nums">{reduced ? STILL_TALLY[decision] : tally[decision]}</dd>
              </div>
            ))}
            <CornerLabel tone="dark" className="text-[0.5625rem]">simulated</CornerLabel>
          </dl>
          <ol className="flex min-h-[3.75rem] min-w-0 flex-col gap-1 font-mono text-[0.6875rem] sm:max-w-[55%]">
            {(reduced ? STILL_LOG : log).map((entry) => (
              <li key={entry.id} className="flex min-w-0 items-center gap-2 text-[#ECE8E1]/70">
                <DecisionIcon decision={entry.decision} className="size-3" />
                <span className="truncate">
                  <span className="text-[#ECE8E1]/90">{entry.event.request}</span>
                  <span className="text-[#ECE8E1]/60"> · {entry.note}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </figure>
  );
}

function omit<T>(record: Record<number, T>, key: number): Record<number, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

/** One request crossing the track. The wrapper spans the track, so x in % is a position on the track. */
function Pill({
  pill,
  lightGate,
  lightTools,
  record,
  finish,
}: {
  pill: ActivePill;
  lightGate: (gate: number, tone: GlowTone, holdMs: number) => void;
  lightTools: () => void;
  record: (id: number, event: GatewayEvent, decision: DecisionType, note: string) => void;
  finish: (id: number) => void;
}) {
  const { event, id } = pill;
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const [phase, setPhase] = useState<PillPhase>("travel");
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let flagged = false;
    async function run() {
      for (const gate of gatesVisited(event)) {
        await animate(scope.current, { x: `${gatePosition(gate)}%` }, { duration: gate === 0 ? 0.75 : 0.42, ease: "easeInOut" });
        if (cancelled) return;
        if (event.decision === "DENY" && gate === event.gate) {
          lightGate(gate, "deny", 1700);
          setPhase("deny");
          record(id, event, "DENY", `${GATES[gate]} gate · ${event.reason}`);
          await animate(scope.current, { x: [`${gatePosition(gate) - 0.6}%`, `${gatePosition(gate) + 0.4}%`, `${gatePosition(gate)}%`] }, { duration: 0.3 });
          await wait(1700);
          if (cancelled) return;
          await animate(scope.current, { opacity: 0 }, { duration: 0.35 });
          finish(id);
          return;
        }
        if (event.decision === "REVIEW" && gate === event.gate) {
          flagged = true;
          setPhase("flagged");
        }
        lightGate(gate, flagged ? "review" : "pass", 420);
        if (event.decision === "REVIEW" && gate === LAST_GATE) {
          setPhase("review");
          lightGate(gate, "review", REVIEW_PARK_MS);
          record(id, event, "REVIEW", `${GATES[event.gate]} gate · ${event.reason}`);
          await wait(REVIEW_PARK_MS);
          if (cancelled) return;
          setPhase("approved");
          lightGate(gate, "allow", 600);
          await wait(650);
          if (cancelled) return;
        }
        await wait(90);
        if (cancelled) return;
      }
      if (event.decision === "ALLOW") {
        setPhase("allow");
        lightGate(LAST_GATE, "allow", 500);
        record(id, event, "ALLOW", "redeemed once");
      }
      lightTools();
      await animate(scope.current, { x: "112%" }, { duration: 0.7, ease: "easeIn" });
      if (!cancelled) finish(id);
    }
    run();
    return () => {
      cancelled = true;
    };
    // The script for one pill runs once, for its lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== "review") return;
    const started = Date.now();
    const timer = setInterval(() => setElapsed((Date.now() - started) / 1000), 250);
    return () => clearInterval(timer);
  }, [phase]);

  return (
    <div
      ref={scope}
      className="absolute left-0 h-0 w-full"
      style={{ top: `${((LANE_OF[event.agent] + 0.5) * 100) / 3}%`, transform: "translateX(0%)" }}
    >
      <PillBody event={event} phase={phase} elapsed={elapsed} />
    </div>
  );
}

function PillBody({ event, phase, elapsed }: { event: GatewayEvent; phase: PillPhase; elapsed: number }) {
  const tag =
    phase === "deny"
      ? event.reason
      : phase === "review"
        ? `awaiting reviewer ${formatElapsed(elapsed)}`
        : phase === "approved"
          ? "approved · claimed"
          : null;
  return (
    <div className="absolute right-full flex translate-x-[5px] -translate-y-1/2 items-center">
      {tag ? (
        <span
          className={cn(
            "absolute right-0 bottom-full mb-1.5 rounded px-1.5 py-0.5 font-mono text-[0.5625rem] whitespace-nowrap sm:text-[0.625rem]",
            phase === "deny" ? "bg-danger/15 text-danger-text" : phase === "review" ? "bg-warning/15 text-warning-text" : "bg-success/15 text-success-text",
          )}
        >
          {tag}
        </span>
      ) : null}
      <span
        className={cn(
          "flex items-center gap-1.5 rounded-full border py-1 pr-1 pl-2.5 font-mono text-[0.625rem] whitespace-nowrap transition-colors duration-200 max-sm:pl-1 sm:text-[0.6875rem]",
          PILL_TONE[phase],
        )}
      >
        <span className="max-sm:hidden">{event.request}</span>
        <span className={cn("size-2 rounded-full transition-colors duration-200", HEAD_TONE[phase])} />
      </span>
    </div>
  );
}

const STILL_TALLY: Tally = { ALLOW: 1, REVIEW: 1, DENY: 1 };
const STILL_EVENTS = {
  allow: GATEWAY_SCRIPT[0],
  deny: GATEWAY_SCRIPT[1],
  review: GATEWAY_SCRIPT[2],
};
const STILL_LOG: LogEntry[] = [
  { id: 1, event: STILL_EVENTS.review, decision: "REVIEW", note: "Policy gate · external request" },
  { id: 2, event: STILL_EVENTS.deny, decision: "DENY", note: "Policy gate · policy: .env blocked" },
  { id: 3, event: STILL_EVENTS.allow, decision: "ALLOW", note: "redeemed once" },
];

/** Reduced motion: one still frame with an ALLOW at Decision, a DENY at Policy and a REVIEW waiting. */
function StillFrame() {
  const frames: { event: GatewayEvent; phase: PillPhase; at: number }[] = [
    { event: STILL_EVENTS.allow, phase: "allow", at: gatePosition(LAST_GATE) },
    { event: STILL_EVENTS.deny, phase: "deny", at: gatePosition(STILL_EVENTS.deny.gate) },
    { event: STILL_EVENTS.review, phase: "review", at: gatePosition(LAST_GATE) },
  ];
  return (
    <>
      {frames.map(({ event, phase, at }) => (
        <div
          key={event.request}
          className="absolute left-0 h-0 w-full"
          style={{ top: `${((LANE_OF[event.agent] + 0.5) * 100) / 3}%`, transform: `translateX(${at}%)` }}
        >
          <PillBody event={event} phase={phase} elapsed={12} />
        </div>
      ))}
    </>
  );
}
