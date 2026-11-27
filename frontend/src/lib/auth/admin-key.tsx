"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { setCredentialMode } from "@/lib/auth/credential-copy";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { onSessionUnauthorized } from "@/lib/api/client";
import { authApi } from "@/lib/api/endpoints";
import type { OperatorRole } from "@/lib/auth/roles";
import {
  createOperatorSessionStore,
  effectiveRole,
  isSessionKnown,
  resolveCredential,
  type OperatorSessionState,
  type SignedInOperator,
} from "@/lib/auth/session-store";
import type { MeResponse } from "@/types/api";

/**
 * The console's credential (Phase L1). Normally an operator session: an HttpOnly cookie set by
 * POST /api/v1/auth/login, which this code never sees; only who is signed in is kept, in memory. For
 * emergencies the break-glass admin API key can be used instead ("Use admin key" on the sign-in page);
 * it is stored for this browser tab only. There is no bypass here: the backend authenticates and
 * authorizes every request.
 *
 * `adminKey` is kept as the name of the credential string the query layer passes around: the admin key
 * itself, or OPERATOR_SESSION_CREDENTIAL for a session (lib/api/endpoints.ts maps it).
 */
const STORAGE_KEY = "agentshield_dev_admin_api_key";

interface AdminKeyContextValue {
  /** The credential for API calls: the admin key, the session marker, or null when signed out. */
  adminKey: string | null;
  /** False until the credential is known on the client (avoids a signed-out flash on load). */
  isReady: boolean;
  isUnlocked: boolean;
  /** "key" for the break-glass admin key, "session" for a signed-in operator, null when signed out. */
  mode: "key" | "session" | null;
  /** The signed-in operator, or null (admin key, or signed out). */
  operator: SignedInOperator | null;
  /** ADMIN for the admin key; the operator's role for a session; null when signed out. */
  role: OperatorRole | null;
  /** Why the console is signed out: "expired" after a 401 mid-session, "signed-out" after Sign out. */
  signedOutReason: "expired" | "signed-out" | null;
  setAdminKey: (key: string) => void;
  /** Signs in with email and password. Throws ApiError on failure (401 / 429 / network). */
  signIn: (email: string, password: string) => Promise<SignedInOperator>;
  /** Sign out (session) or lock (admin key). */
  clearAdminKey: () => void;
}

const AdminKeyContext = createContext<AdminKeyContextValue | null>(null);

// Minimal external store: sessionStorage is the source of truth, and in-tab writes notify
// subscribers. useSyncExternalStore reads it without copying it into component state.
const storageListeners = new Set<() => void>();

function subscribeToStoredKey(onChange: () => void) {
  storageListeners.add(onChange);
  return () => {
    storageListeners.delete(onChange);
  };
}

/**
 * Drops everything the previous admin session produced: every cached query and every mutation record.
 * clear() empties both caches. The query cancel stops fetches still in flight under the old key early.
 * A response that arrives after clear() is not written back to the cache either, because clear()
 * detaches the old query objects. The cancel is therefore an early stop, not the only guard.
 */
export function resetAdminSessionCache(queryClient: QueryClient): void {
  advanceAdminSessionGeneration(queryClient);
  void queryClient.cancelQueries();
  queryClient.clear();
}

/**
 * Admin session generation: a non-secret counter, kept in memory only, that advances on every lock
 * and every key change. A mutation records it when it starts, and must not touch the cache when it
 * settles if the value has moved. Comparing keys is not enough: lock then unlock with the same key
 * must still reject the old mutation, so the counter, not the key, is what is compared.
 */
const sessionGenerations = new WeakMap<QueryClient, number>();

export function currentAdminSessionGeneration(queryClient: QueryClient): number {
  return sessionGenerations.get(queryClient) ?? 0;
}

function advanceAdminSessionGeneration(queryClient: QueryClient): void {
  sessionGenerations.set(queryClient, currentAdminSessionGeneration(queryClient) + 1);
}

/**
 * True only if no lock, sign-out or credential change has happened since `generation`, and a credential
 * (stored key or signed-in session) is still present.
 */
export function isAdminSessionCurrent(queryClient: QueryClient, generation: number): boolean {
  return generation === currentAdminSessionGeneration(queryClient) && hasCredential();
}

function hasCredential(): boolean {
  if (typeof window === "undefined") return false;
  return readStoredKey() !== null || operatorSession.getSnapshot().status === "signed-in";
}

/** The operator session, shared by the provider, the 401 handler and isAdminSessionCurrent. */
const operatorSession = createOperatorSessionStore();
const UNKNOWN_SESSION: OperatorSessionState = { status: "unknown" };

function toOperator(me: MeResponse): SignedInOperator | null {
  if (me.breakGlass || !me.id || !me.email) return null;
  return { id: me.id, email: me.email, displayName: me.displayName, role: me.role };
}

/** Lock: reset the cache, then remove the stored key. Used by the provider and by tests. */
export function lockAdminSession(queryClient: QueryClient): void {
  resetAdminSessionCache(queryClient);
  window.sessionStorage.removeItem(STORAGE_KEY);
  notifyStoredKeyChanged();
}

/** Key change: reset the cache, then store the new key. Used by the provider and by tests. */
export function changeAdminKey(queryClient: QueryClient, key: string): void {
  resetAdminSessionCache(queryClient);
  window.sessionStorage.setItem(STORAGE_KEY, key);
  notifyStoredKeyChanged();
}

/** An empty or missing stored value means "no key", so it can never unlock the console. */
export function normalizeStoredKey(raw: string | null): string | null {
  return raw || null;
}

function readStoredKey(): string | null {
  return normalizeStoredKey(window.sessionStorage.getItem(STORAGE_KEY));
}

function notifyStoredKeyChanged() {
  storageListeners.forEach((listener) => listener());
}

const subscribeNoop = () => () => {};
const getClientReady = () => true;
const getServerReady = () => false;

export function AdminKeyProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  // Server render and hydration report "not ready" and "no key", so the locked state is never
  // flashed before the stored key is read on the client.
  const adminKey = useSyncExternalStore(subscribeToStoredKey, readStoredKey, () => null);
  const hydrated = useSyncExternalStore(subscribeNoop, getClientReady, getServerReady);
  const session = useSyncExternalStore(operatorSession.subscribe, operatorSession.getSnapshot, () => UNKNOWN_SESSION);

  // One check on load: is there a session cookie? A 401 just means "not signed in".
  useEffect(() => {
    if (operatorSession.getSnapshot().status !== "unknown") return;
    authApi
      .me()
      .then((me) => {
        const operator = toOperator(me);
        if (operator) operatorSession.signedIn(operator);
        else operatorSession.signedOut(null);
      })
      .catch(() => operatorSession.signedOut(null));
  }, []);

  // Session ended mid-use (idle timeout, disabled account, server restart): drop everything it fetched.
  useEffect(() => {
    onSessionUnauthorized(() => {
      if (operatorSession.expire()) resetAdminSessionCache(queryClient);
    });
    return () => onSessionUnauthorized(null);
  }, [queryClient]);

  // Only these callbacks reset the cache, so it is never cleared on render or on mount. Each reset runs
  // before the credential changes, so nothing fetched under the old one survives.
  const setAdminKey = useCallback((key: string) => changeAdminKey(queryClient, key), [queryClient]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const me = await authApi.login(email, password);
      const operator = toOperator(me);
      if (!operator) throw new Error("Sign-in returned no operator.");
      resetAdminSessionCache(queryClient);
      window.sessionStorage.removeItem(STORAGE_KEY);
      notifyStoredKeyChanged();
      operatorSession.signedIn(operator);
      return operator;
    },
    [queryClient],
  );

  const clearAdminKey = useCallback(() => {
    const hadSession = operatorSession.getSnapshot().status === "signed-in";
    if (readStoredKey() !== null) lockAdminSession(queryClient);
    if (hadSession) {
      resetAdminSessionCache(queryClient);
      operatorSession.signedOut("signed-out");
      // Best effort: the UI is already signed out; the server session also times out on its own.
      void authApi.logout().catch(() => undefined);
    } else if (operatorSession.getSnapshot().status !== "unknown") {
      operatorSession.signedOut("signed-out");
    }
  }, [queryClient]);

  const value = useMemo<AdminKeyContextValue>(() => {
    const credential = hydrated ? resolveCredential(adminKey, session) : null;
    return {
      adminKey: credential,
      isReady: hydrated && isSessionKnown(adminKey, session),
      isUnlocked: credential !== null,
      mode: credential === null ? null : adminKey ? "key" : "session",
      operator: !adminKey && session.status === "signed-in" ? session.operator : null,
      role: hydrated ? effectiveRole(adminKey, session) : null,
      signedOutReason: session.status === "signed-out" ? session.reason : null,
      setAdminKey,
      signIn,
      clearAdminKey,
    };
  }, [adminKey, hydrated, session, setAdminKey, signIn, clearAdminKey]);

  // Error copy outside React (lib/auth/credential-copy.ts) words a 401/403 by the credential in use.
  useEffect(() => setCredentialMode(value.mode), [value.mode]);

  return <AdminKeyContext.Provider value={value}>{children}</AdminKeyContext.Provider>;
}

export function useAdminKey() {
  const ctx = useContext(AdminKeyContext);
  if (!ctx) throw new Error("useAdminKey must be used within AdminKeyProvider");
  return ctx;
}
