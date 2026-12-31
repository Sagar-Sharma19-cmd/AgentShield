/**
 * CSRF for the operator session (Phase L1): the backend sets a readable XSRF-TOKEN cookie, and every
 * POST/PUT/PATCH/DELETE echoes it in the X-XSRF-TOKEN header. A page on another site cannot read the
 * cookie, so it cannot forge the header.
 */
export const CSRF_COOKIE = "XSRF-TOKEN";
export const CSRF_HEADER = "X-XSRF-TOKEN";

/** The value of one cookie from a `document.cookie` string, or null. */
export function readCookie(cookieString: string, name: string): string | null {
  for (const part of cookieString.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      const value = part.slice(index + 1).trim();
      try {
        return value === "" ? null : decodeURIComponent(value);
      } catch {
        return value === "" ? null : value;
      }
    }
  }
  return null;
}

export function isUnsafeMethod(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS", "TRACE"].includes(method.toUpperCase());
}
