/**
 * Where to go after signing in. Only same-origin paths inside the console are accepted, so a crafted
 * ?next= cannot send the operator to another site (open redirect) or loop back to the sign-in pages.
 */
const AUTH_PAGES = ["/login", "/setup"];

export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f]/.test(raw)) return "/";
  try {
    // Resolving against a dummy origin must not change the origin.
    const url = new URL(raw, "http://console.invalid");
    if (url.origin !== "http://console.invalid") return "/";
    if (AUTH_PAGES.some((page) => url.pathname === page || url.pathname.startsWith(`${page}/`))) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}

export type SignInReason = "expired" | "signed-out";

/** /login, carrying the page to return to and why the operator is there. */
export function loginHref(next: string | null | undefined, reason?: SignInReason | null): string {
  const params = new URLSearchParams();
  const target = safeNextPath(next);
  if (target !== "/") params.set("next", target);
  if (reason === "expired") params.set("reason", "expired");
  const query = params.toString();
  return query ? `/login?${query}` : "/login";
}
