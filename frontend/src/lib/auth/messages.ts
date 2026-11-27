import { ApiError } from "@/lib/api/client";

/**
 * Sign-in and setup error text. The backend returns the same 401 for every bad credential, and this
 * keeps it that way: the page never says whether the email exists.
 */
export function describeSignInError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "Invalid email or password.";
    if (err.status === 429) return err.body?.message ?? "Too many failed attempts. Wait 30 seconds, then try again.";
    if (err.status === 403) return "The sign-in form expired. Try again.";
    if (err.status === 400 && err.body?.message) return err.body.message;
    return "Sign-in failed. Try again.";
  }
  return "Could not reach AgentShield. Check that the backend is running, then try again.";
}

export function describeSetupError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "That setup token is not valid. Copy it again from the backend log.";
    if (err.status === 404) return "Setup is already complete. Sign in instead.";
    if (err.status === 403) return "The form expired. Reload the page and try again.";
    if (err.status === 409) return "An account with this email already exists.";
    if (err.status === 400 && err.body?.message) return err.body.message;
    return "Setup failed. Try again.";
  }
  return "Could not reach AgentShield. Check that the backend is running, then try again.";
}

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 72;

/** Client-side check before sending (the backend checks again). Null when acceptable. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} bytes.`;
  return null;
}
