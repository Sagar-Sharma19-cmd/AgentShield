import { describe, expect, it, vi } from "vitest";
import {
  createOperatorSessionStore,
  effectiveRole,
  isSessionKnown,
  OPERATOR_SESSION_CREDENTIAL,
  resolveCredential,
  type SignedInOperator,
} from "./session-store";

const OPERATOR: SignedInOperator = { id: "op-1", email: "asha@example.test", displayName: "Asha", role: "REVIEWER" };

describe("operator session store", () => {
  it("starts unknown, then records sign-in and sign-out, notifying subscribers", () => {
    const store = createOperatorSessionStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    expect(store.getSnapshot()).toEqual({ status: "unknown" });

    store.signedIn(OPERATOR);
    expect(store.getSnapshot()).toEqual({ status: "signed-in", operator: OPERATOR });
    store.signedOut("signed-out");
    expect(store.getSnapshot()).toEqual({ status: "signed-out", reason: "signed-out" });
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.signedIn(OPERATOR);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("expire() turns only a signed-in session into 'expired'", () => {
    const store = createOperatorSessionStore();
    expect(store.expire()).toBe(false); // unknown: the /auth/me probe's 401 is not an expiry
    expect(store.getSnapshot().status).toBe("unknown");

    store.signedIn(OPERATOR);
    expect(store.expire()).toBe(true);
    expect(store.getSnapshot()).toEqual({ status: "signed-out", reason: "expired" });
    expect(store.expire()).toBe(false); // a second 401 changes nothing
  });
});

describe("resolveCredential / effectiveRole / isSessionKnown", () => {
  const signedIn = { status: "signed-in", operator: OPERATOR } as const;
  const signedOut = { status: "signed-out", reason: null } as const;
  const unknown = { status: "unknown" } as const;

  it("uses the session marker for a signed-in operator, with the operator's role", () => {
    expect(resolveCredential(null, signedIn)).toBe(OPERATOR_SESSION_CREDENTIAL);
    expect(effectiveRole(null, signedIn)).toBe("REVIEWER");
  });

  it("prefers a stored admin key (break-glass), which counts as ADMIN", () => {
    expect(resolveCredential("k".repeat(40), signedIn)).toBe("k".repeat(40));
    expect(effectiveRole("k".repeat(40), signedOut)).toBe("ADMIN");
  });

  it("has no credential and no role when signed out or unknown", () => {
    expect(resolveCredential(null, signedOut)).toBeNull();
    expect(resolveCredential(null, unknown)).toBeNull();
    expect(effectiveRole(null, unknown)).toBeNull();
  });

  it("is known once a key is stored or the probe finished", () => {
    expect(isSessionKnown(null, unknown)).toBe(false);
    expect(isSessionKnown("key", unknown)).toBe(true);
    expect(isSessionKnown(null, signedOut)).toBe(true);
  });

  it("the session marker can never be a valid admin key (keys are >= 32 characters)", () => {
    expect(OPERATOR_SESSION_CREDENTIAL.length).toBeLessThan(32);
  });
});
