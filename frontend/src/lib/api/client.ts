import type { ErrorResponse } from "@/types/api";
import { CSRF_COOKIE, CSRF_HEADER, isUnsafeMethod, readCookie } from "@/lib/api/csrf";

/**
 * Thrown for any non-2xx response. Carries the parsed ErrorResponse body when the backend
 * returned one (it always does for 4xx/5xx — see com.agentshield.config.GlobalExceptionHandler).
 */
export class ApiError extends Error {
  readonly status: number;
  readonly body: ErrorResponse | null;

  constructor(status: number, body: ErrorResponse | null) {
    super(body?.message ?? `Request failed with status ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

/**
 * admin   : X-Admin-API-Key (break-glass key, and scripts).
 * session : the operator session cookie (sent by the browser, same origin) plus the CSRF header. A 401
 *           means the session ended, and is reported to the handler set with onSessionUnauthorized.
 * agent   : X-Agent-API-Key.
 * none    : no credential (sign-in, setup). Still sends the CSRF header on unsafe methods.
 */
export type AuthMode =
  | { kind: "admin"; key: string }
  | { kind: "session" }
  | { kind: "agent"; key: string }
  | { kind: "none" };

let sessionUnauthorizedHandler: (() => void) | null = null;

/** Registered by the console session provider; called when a session request gets 401. */
export function onSessionUnauthorized(handler: (() => void) | null): void {
  sessionUnauthorizedHandler = handler;
}

function currentCsrfToken(): string | null {
  return typeof document === "undefined" ? null : readCookie(document.cookie, CSRF_COOKIE);
}

/** Makes sure the XSRF-TOKEN cookie exists (GET /api/v1/auth/csrf sets it) and returns its value. */
export async function ensureCsrfToken(): Promise<string | null> {
  const existing = currentCsrfToken();
  if (existing) return existing;
  const response = await fetch("/api/v1/auth/csrf", { cache: "no-store", credentials: "same-origin" });
  if (response.ok) {
    const body = (await response.json().catch(() => null)) as { token?: string } | null;
    return currentCsrfToken() ?? body?.token ?? null;
  }
  return null;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  auth: AuthMode;
  searchParams?: Record<string, string | number | undefined>;
}

function buildUrl(path: string, searchParams?: RequestOptions["searchParams"]): string {
  const url = new URL(`/api/v1${path}`, typeof window === "undefined" ? "http://localhost" : window.location.origin);
  if (searchParams) {
    for (const [key, value] of Object.entries(searchParams)) {
      if (value !== undefined && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.pathname + (url.search ?? "");
}

export async function apiRequest<T>(path: string, options: RequestOptions): Promise<T> {
  const headers: Record<string, string> = {};

  if (options.auth.kind === "admin") {
    headers["X-Admin-API-Key"] = options.auth.key;
  } else if (options.auth.kind === "agent") {
    headers["X-Agent-API-Key"] = options.auth.key;
  }

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const method = options.method ?? "GET";
  const browserCredential = options.auth.kind === "session" || options.auth.kind === "none";
  if (browserCredential && isUnsafeMethod(method)) {
    const token = await ensureCsrfToken();
    if (token) headers[CSRF_HEADER] = token;
  }

  const response = await fetch(buildUrl(path, options.searchParams), {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
    credentials: "same-origin",
  });

  if (response.status === 401 && options.auth.kind === "session") {
    sessionUnauthorizedHandler?.();
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const isJson = response.headers.get("content-type")?.includes("application/json");
  const payload = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    throw new ApiError(response.status, payload as ErrorResponse | null);
  }

  return payload as T;
}
