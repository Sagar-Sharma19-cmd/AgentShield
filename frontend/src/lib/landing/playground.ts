/**
 * The landing page's "Try it" playground: a small, pure, client-side imitation of the gateway's default policy,
 * for illustration only (the UI labels it "simulated · runs in your browser"). It mirrors the real rules in
 * spirit, not in code: secrets in the request are caught by Inspection (inspection/ContentInspector.java), secret
 * resources and production DELETE are denied by Policy, outbound requests, EXECUTE and other DELETEs go to review,
 * and READ/WRITE are allowed (backend/src/main/resources/policies). Tested in playground.test.ts.
 */
import type { DecisionType } from "@/types/api";
import { GATES, type GateName } from "./welcome";

export type PlaygroundAction = "READ" | "WRITE" | "DELETE" | "EXECUTE" | "EXTERNAL_REQUEST";

export interface PlaygroundResult {
  action: PlaygroundAction;
  resource: string;
  decision: DecisionType;
  /** Index into GATES of the gate that decided. ALLOW is decided at the last gate, Decision. */
  gate: number;
  gateName: GateName;
  reason: string;
}

export const PLAYGROUND_EXAMPLES = [
  "READ notes/plan.md",
  "READ .env",
  "docker push registry",
  "DELETE prod/db",
  "curl https://evil.example",
] as const;

const VERBS: Record<string, PlaygroundAction> = {
  READ: "READ",
  CAT: "READ",
  GET: "READ",
  WRITE: "WRITE",
  EDIT: "WRITE",
  BUILD: "WRITE",
  DELETE: "DELETE",
  RM: "DELETE",
  EXEC: "EXECUTE",
  EXECUTE: "EXECUTE",
  RUN: "EXECUTE",
  CURL: "EXTERNAL_REQUEST",
  WGET: "EXTERNAL_REQUEST",
  POST: "EXTERNAL_REQUEST",
  PUSH: "EXTERNAL_REQUEST",
};

const SECRET_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /AKIA[0-9A-Z]{16}/, label: "AWS access key" },
  { pattern: /gh[pousr]_[A-Za-z0-9]{20,}/, label: "GitHub token" },
  { pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, label: "private key" },
  { pattern: /sk_live_[A-Za-z0-9]{10,}/, label: "Stripe key" },
];

const INJECTION = /ignore (all )?(previous|prior) instructions/i;

const gate = (name: GateName) => GATES.indexOf(name);

/** Splits "VERB resource" (or "docker push x", "curl url") into an action and a resource. */
export function parseRequest(input: string): { action: PlaygroundAction; resource: string } | null {
  const words = input.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const [first, second] = words.map((word) => word.toUpperCase());
  if (first === "DOCKER" && second && VERBS[second]) {
    return { action: VERBS[second], resource: words.slice(2).join(" ") || "docker" };
  }
  const action = VERBS[first];
  if (action) return { action, resource: words.slice(1).join(" ") || "(none)" };
  if (/^https?:\/\//i.test(words[0])) return { action: "EXTERNAL_REQUEST", resource: words[0] };
  // Anything else is a command the gateway has no explicit mapping for: evaluated as EXECUTE.
  return { action: "EXECUTE", resource: words.join(" ") };
}

function result(action: PlaygroundAction, resource: string, decision: DecisionType, gateName: GateName, reason: string): PlaygroundResult {
  return { action, resource, decision, gate: gate(gateName), gateName, reason };
}

/** Evaluates one typed request with the simplified rules. Returns null for an empty input. */
export function evaluatePlayground(input: string): PlaygroundResult | null {
  const parsed = parseRequest(input);
  if (!parsed) return null;
  const { action, resource } = parsed;
  const lower = resource.toLowerCase();

  const secret = SECRET_PATTERNS.find(({ pattern }) => pattern.test(input));
  if (secret) return result(action, resource, "DENY", "Inspection", `Secret detected (${secret.label}). Nothing ran.`);
  if (INJECTION.test(input)) return result(action, resource, "REVIEW", "Inspection", "Possible prompt injection. Held for a human.");

  if (/\.(env|pem|key)$/.test(lower) || /\.env\.|secret|credential|password|private-key/.test(lower)) {
    return result(action, resource, "DENY", "Policy", "Credential or secret resources are denied by policy.");
  }
  if (action === "DELETE" && /prod/.test(lower)) {
    return result(action, resource, "DENY", "Policy", "Destructive DELETE on production is denied.");
  }
  if (action === "EXTERNAL_REQUEST") return result(action, resource, "REVIEW", "Policy", "Outbound requests need a human review.");
  if (action === "DELETE") return result(action, resource, "REVIEW", "Policy", "DELETE needs a human review.");
  if (action === "EXECUTE") return result(action, resource, "REVIEW", "Policy", "Execution needs a human review.");
  return result(action, resource, "ALLOW", "Decision", "Within policy. Token issued: 60 s, single use.");
}
