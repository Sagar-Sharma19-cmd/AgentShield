/**
 * Content and the scripted gateway sequence for the public /welcome page. Everything is grounded in the code:
 * gate order follows lib/checkpoint/gates.ts and docs/architecture.md, reasons follow the default policy
 * (backend/src/main/resources/policies), the detector count follows inspection/ContentInspector.java, the token
 * TTL follows agentshield.decision-token.ttl-seconds (default 60), and the terminal lines are the messages
 * guard/agentshield_guard/cli.py prints. The animation is a scripted simulation and is labelled as one.
 * Pure data and helpers; tested in welcome.test.ts.
 */
import type { DecisionType } from "@/types/api";

export const SOURCE_URL = "https://github.com/Sagar-Sharma19-cmd/AgentShield";

export const GATES = ["Identity", "Permission", "Inspection", "Policy", "Risk", "Trajectory", "Decision"] as const;
export type GateName = (typeof GATES)[number];

export const AGENTS = [
  { id: "mcp", name: "Claude via MCP", short: "MCP" },
  { id: "ci", name: "Jenkins CI", short: "CI" },
  { id: "sdk", name: "Custom SDK", short: "SDK" },
] as const;
export type AgentId = (typeof AGENTS)[number]["id"];

export interface GatewayEvent {
  agent: AgentId;
  /** What the pill shows, e.g. "READ /app/.env". */
  request: string;
  decision: DecisionType;
  /** Index into GATES of the gate that decided (DENY stops here; REVIEW is raised here). ALLOW: the last gate. */
  gate: number;
  reason: string;
}

const gate = (name: GateName) => GATES.indexOf(name);

/** The scripted, looping sequence. Varied on purpose: every gate that can decide appears at least once. */
export const GATEWAY_SCRIPT: readonly GatewayEvent[] = [
  { agent: "mcp", request: "WRITE notes/plan.md", decision: "ALLOW", gate: gate("Decision"), reason: "within policy" },
  { agent: "ci", request: "READ /app/.env", decision: "DENY", gate: gate("Policy"), reason: "policy: .env blocked" },
  { agent: "sdk", request: "curl api.payments", decision: "REVIEW", gate: gate("Policy"), reason: "external request" },
  { agent: "mcp", request: "READ docs/README.md", decision: "ALLOW", gate: gate("Decision"), reason: "within policy" },
  { agent: "sdk", request: "EXEC deploy AKIA…", decision: "DENY", gate: gate("Inspection"), reason: "secret detected" },
  { agent: "ci", request: "docker push registry", decision: "REVIEW", gate: gate("Policy"), reason: "external request" },
  { agent: "mcp", request: "DELETE /tmp/cache", decision: "DENY", gate: gate("Permission"), reason: "no grant" },
  { agent: "ci", request: "docker build image", decision: "ALLOW", gate: gate("Decision"), reason: "within policy" },
  { agent: "sdk", request: "READ billing/export", decision: "REVIEW", gate: gate("Trajectory"), reason: "burst after denials" },
  { agent: "mcp", request: "READ src/app.ts", decision: "ALLOW", gate: gate("Decision"), reason: "within policy" },
  { agent: "ci", request: "EXEC old-key build", decision: "DENY", gate: gate("Identity"), reason: "agent revoked" },
];

/** Horizontal position (percent of the track) of each gate line. */
export function gatePosition(index: number): number {
  return 12 + (index * 78) / (GATES.length - 1);
}

/** Gates a pill visits: up to and including the deciding gate for DENY, all of them otherwise. */
export function gatesVisited(event: GatewayEvent): number[] {
  const last = event.decision === "DENY" ? event.gate : GATES.length - 1;
  return Array.from({ length: last + 1 }, (_, index) => index);
}

export type Tally = Record<DecisionType, number>;
export const EMPTY_TALLY: Tally = { ALLOW: 0, REVIEW: 0, DENY: 0 };

export function addToTally(tally: Tally, decision: DecisionType): Tally {
  return { ...tally, [decision]: tally[decision] + 1 };
}

/** Elapsed review time as m:ss. */
export function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

/**
 * True facts shown in the closing panel. Tests: backend 803 + frontend 766 + Python 215 (sdk 18, guard 26, simulator
 * 71, risk-engine 43, mcp-proxy 57), as run on this branch. Update this when the suites change.
 */
export const PROOF_POINTS: readonly { value: string; label: string }[] = [
  { value: "7", label: "gates, in a fixed order" },
  { value: "16", label: "content detectors" },
  { value: "60 s", label: "single-use decision tokens" },
  { value: "1,784", label: "automated tests" },
];

/** "What's inside": the seven layers of the exploded gateway, top to bottom, one short line each. */
export const LAYERS: readonly { name: string; line: string }[] = [
  { name: "Identity", line: "Per-agent API key, HMAC-SHA256 with a pepper; suspended and revoked agents denied" },
  { name: "Permission", line: "Explicit grant per agent, tool and action, or nothing runs" },
  { name: "Inspection", line: "16 detectors, secrets denied, only redacted previews kept" },
  { name: "Policy", line: "Versioned YAML, dry-run before activate, one-step rollback" },
  { name: "Risk engine", line: "Deterministic factor score; HIGH holds for review, CRITICAL denies" },
  { name: "Trajectory", line: "Last 10 requests of the session; can raise ALLOW to REVIEW, never blocks alone" },
  { name: "Decision", line: "Signed token, 60 s, one redeem; REVIEW waits for a human; every row audited" },
];

/** Two-digit layer or gate number, e.g. 3 -> "03". */
export function layerNumber(index: number): string {
  return String(index + 1).padStart(2, "0");
}
