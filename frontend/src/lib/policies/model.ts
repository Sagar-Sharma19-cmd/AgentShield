/** Labels, error text and small view helpers for the Policies pages. Pure; tested in model.test.ts. */
import { ApiError } from "@/lib/api/client";
import { visibleSegments } from "@/lib/reviews/content-preview";
import type {
  PolicyActivationKind,
  PolicyInvariantResult,
  PolicyStatus,
  PolicyValidationError,
  PolicyVersionSummary,
} from "@/types/api";

export const POLICY_STATUS_LABELS: Record<PolicyStatus, string> = { DRAFT: "Draft", ACTIVE: "Active", ARCHIVED: "Archived" };

export const ACTIVATION_KIND_LABELS: Record<PolicyActivationKind, string> = {
  SEED: "Installed",
  ACTIVATE: "Activated",
  ROLLBACK: "Rolled back",
};

/** Parser limit: 64 * 1024 characters. */
export const MAX_YAML_LENGTH = 64 * 1024;
export const MAX_NOTE_LENGTH = 500;

export function versionLabel(version: number): string {
  return version === 0 ? "Fail-safe default (version 0)" : `Version ${version}`;
}

export function ruleHref(version: number, ruleId: string): string {
  return `/policies/${version}?rule=${encodeURIComponent(ruleId)}`;
}

export const POLICY_VIEWS = ["rules", "yaml", "test", "compare"] as const;
export type PolicyView = (typeof POLICY_VIEWS)[number];

export function parsePolicyView(value: unknown): PolicyView {
  return POLICY_VIEWS.find((view) => view === value) ?? "rules";
}

/** "3" -> 3. Anything that is not a plain non-negative whole number is null. */
export function parseVersion(value: unknown): number | null {
  return typeof value === "string" && /^\d{1,9}$/.test(value) ? Number(value) : null;
}

/** The 422 details of the policy API (PolicyErrorResponse). Empty for any other error. */
export function policyProblems(error: unknown): { errors: PolicyValidationError[]; invariants: PolicyInvariantResult[] } {
  const body = error instanceof ApiError && error.status === 422 ? (error.body as unknown as Record<string, unknown> | null) : null;
  return {
    errors: Array.isArray(body?.errors) ? (body.errors as PolicyValidationError[]) : [],
    invariants: Array.isArray(body?.invariants) ? (body.invariants as PolicyInvariantResult[]) : [],
  };
}

export function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

/** The backend's own message: it says what to do next and contains no policy text. */
export function describePolicyError(error: unknown): string {
  if (error instanceof ApiError) {
    const field = error.body?.fieldErrors && Object.values(error.body.fieldErrors)[0];
    return field ?? error.body?.message ?? `Request failed (${error.status}).`;
  }
  return "Could not reach AgentShield. Check that the backend is running.";
}

/** Validation errors by 1-based line. Errors without a line are under null. */
export function errorsByLine(errors: readonly PolicyValidationError[]): Map<number | null, string[]> {
  const byLine = new Map<number | null, string[]>();
  for (const error of errors) byLine.set(error.line, [...(byLine.get(error.line) ?? []), error.message]);
  return byLine;
}

/** 1-based lines with characters a reader cannot see (zero-width, direction marks, ...), which an editor does not show. */
export function linesWithHiddenCharacters(yaml: string): number[] {
  return yaml
    .split("\n")
    .flatMap((line, index) =>
      visibleSegments(line).some((segment) => segment.kind === "hidden" && segment.label.startsWith("U+")) ? [index + 1] : [],
    );
}

/** Who last changed the text of a version, and when. */
export function lastChange(version: PolicyVersionSummary): { by: string; at: string | null; edited: boolean } {
  return version.lastEditedBy !== null
    ? { by: version.lastEditedBy, at: version.lastEditedAt, edited: true }
    : { by: version.createdBy, at: version.createdAt, edited: false };
}
