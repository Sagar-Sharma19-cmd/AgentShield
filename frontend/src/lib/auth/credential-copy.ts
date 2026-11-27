/**
 * Wording for a 401/403 from the console API, by the credential in use. With a session the request was refused
 * because the session ended or the role does not allow it; only with the break-glass admin key is "rejected the
 * admin key" true. The auth provider (admin-key.tsx) keeps the mode current; pure copy functions read it.
 */
export type CredentialMode = "key" | "session" | null;

let currentMode: CredentialMode = null;

export function setCredentialMode(mode: CredentialMode): void {
  currentMode = mode;
}

export function credentialMode(): CredentialMode {
  return currentMode;
}

export const SESSION_REFUSED = "The backend refused this request (not signed in or not allowed)";
const SESSION_NEXT = "Sign in again, or ask an admin for a role that allows it.";

/** Heading: "AgentShield rejected the admin key" with the key, the refused text otherwise. */
export function rejectedTitle(): string {
  return currentMode === "session" ? SESSION_REFUSED : "AgentShield rejected the admin key";
}

/** One sentence. `keySentence` is the existing admin-key wording, kept unchanged for key mode. */
export function rejectedSentence(keySentence = "AgentShield rejected the admin key. Lock the console and unlock it again."): string {
  return currentMode === "session" ? `${SESSION_REFUSED}. ${SESSION_NEXT}` : keySentence;
}

/** The follow-up line under a title (session: what to do; key: the given key wording). */
export function rejectedNextStep(keyText: string): string {
  return currentMode === "session" ? SESSION_NEXT : keyText;
}
