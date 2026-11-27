import type { OperatorRole } from "@/lib/auth/roles";

/**
 * In-memory state of the operator session (Phase L1). The session itself is an HttpOnly cookie the
 * script cannot read; this only records what GET /api/v1/auth/me last said, so the UI knows who is
 * signed in. No credential is ever held here.
 */
export interface SignedInOperator {
  id: string;
  email: string;
  displayName: string;
  role: OperatorRole;
}

export type OperatorSessionState =
  | { status: "unknown" }
  | { status: "signed-in"; operator: SignedInOperator }
  | { status: "signed-out"; reason: "expired" | "signed-out" | null };

/**
 * Non-secret marker used in place of an admin key when the console is signed in with a session. The
 * query layer passes a credential string around (see lib/api/endpoints.ts); this value tells it to send
 * the session cookie and CSRF header instead of X-Admin-API-Key. Admin keys are at least 32 characters,
 * so it can never be mistaken for one.
 */
export const OPERATOR_SESSION_CREDENTIAL = "operator-session";

export interface OperatorSessionStore {
  getSnapshot: () => OperatorSessionState;
  subscribe: (listener: () => void) => () => void;
  signedIn: (operator: SignedInOperator) => void;
  signedOut: (reason: "expired" | "signed-out" | null) => void;
  /** Called when a session request gets 401. Only a signed-in session becomes "expired"; returns whether it did. */
  expire: () => boolean;
}

export function createOperatorSessionStore(initial: OperatorSessionState = { status: "unknown" }): OperatorSessionStore {
  let state = initial;
  const listeners = new Set<() => void>();
  const set = (next: OperatorSessionState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    signedIn: (operator) => set({ status: "signed-in", operator }),
    signedOut: (reason) => set({ status: "signed-out", reason }),
    expire: () => {
      if (state.status !== "signed-in") return false;
      set({ status: "signed-out", reason: "expired" });
      return true;
    },
  };
}

/**
 * What the console authenticates with. A stored admin key wins (break-glass), then a signed-in session;
 * otherwise nothing, and the console shows the sign-in page.
 */
export function resolveCredential(storedKey: string | null, state: OperatorSessionState): string | null {
  if (storedKey) return storedKey;
  return state.status === "signed-in" ? OPERATOR_SESSION_CREDENTIAL : null;
}

/** The role the UI gates on: ADMIN for the admin key, the session's role, or null while unknown. */
export function effectiveRole(storedKey: string | null, state: OperatorSessionState): OperatorRole | null {
  if (storedKey) return "ADMIN";
  return state.status === "signed-in" ? state.operator.role : null;
}

/** Ready once the credential is known: a stored key, or a finished /auth/me check. */
export function isSessionKnown(storedKey: string | null, state: OperatorSessionState): boolean {
  return storedKey !== null || state.status !== "unknown";
}
