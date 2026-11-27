/**
 * Operator roles and what each may do in the console (Phase L1). This only mirrors the backend's rules
 * (backend/src/main/java/com/agentshield/security/SecurityConfig.java) so the UI can disable what a role cannot
 * do. The backend enforces them on every request; nothing here grants access.
 *
 * VIEWER   reads everything.
 * REVIEWER reads everything, and starts, approves and rejects reviews.
 * ADMIN    does everything: agents, tools, grants, policies, users and the admin log.
 * The break-glass admin key counts as ADMIN.
 */
export type OperatorRole = "ADMIN" | "REVIEWER" | "VIEWER";

export const OPERATOR_ROLES: readonly OperatorRole[] = ["ADMIN", "REVIEWER", "VIEWER"];

export type Capability = "view" | "review" | "manage";

const ALLOWED: Record<Capability, readonly OperatorRole[]> = {
  view: ["VIEWER", "REVIEWER", "ADMIN"],
  review: ["REVIEWER", "ADMIN"],
  manage: ["ADMIN"],
};

export const ROLE_LABELS: Record<OperatorRole, string> = {
  ADMIN: "Admin",
  REVIEWER: "Reviewer",
  VIEWER: "Viewer",
};

export const ROLE_DESCRIPTIONS: Record<OperatorRole, string> = {
  ADMIN: "Everything, including agents, tools, grants, policies and users.",
  REVIEWER: "Read everything, and start, approve and reject reviews.",
  VIEWER: "Read everything. Cannot change anything.",
};

/** False for an unknown role (null), so nothing is enabled before the session is known. */
export function can(role: OperatorRole | null | undefined, capability: Capability): boolean {
  return role != null && ALLOWED[capability].includes(role);
}

/** Tooltip text for an action the current role cannot perform. */
export function requiredRoleMessage(capability: Capability): string {
  return capability === "manage"
    ? "Requires the Admin role."
    : capability === "review"
      ? "Requires the Reviewer or Admin role."
      : "Requires a signed-in operator.";
}

export function isOperatorRole(value: unknown): value is OperatorRole {
  return value === "ADMIN" || value === "REVIEWER" || value === "VIEWER";
}
