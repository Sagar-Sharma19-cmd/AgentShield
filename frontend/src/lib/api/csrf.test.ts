import { describe, expect, it } from "vitest";
import { isUnsafeMethod, readCookie } from "./csrf";
import { consoleAuth } from "./endpoints";
import { OPERATOR_SESSION_CREDENTIAL } from "@/lib/auth/session-store";

describe("readCookie", () => {
  it("finds a cookie among others and decodes it", () => {
    expect(readCookie("a=1; XSRF-TOKEN=abc%2Ddef; b=2", "XSRF-TOKEN")).toBe("abc-def");
  });

  it("returns null when absent or empty, and does not match a name suffix", () => {
    expect(readCookie("", "XSRF-TOKEN")).toBeNull();
    expect(readCookie("XSRF-TOKEN=", "XSRF-TOKEN")).toBeNull();
    expect(readCookie("MY-XSRF-TOKEN=x", "XSRF-TOKEN")).toBeNull();
  });
});

describe("isUnsafeMethod", () => {
  it("is true for POST/PUT/PATCH/DELETE only", () => {
    expect(["POST", "PUT", "PATCH", "DELETE"].every(isUnsafeMethod)).toBe(true);
    expect(["GET", "HEAD", "OPTIONS", "get"].some(isUnsafeMethod)).toBe(false);
  });
});

describe("consoleAuth", () => {
  it("maps the session marker to cookie auth and anything else to the admin key header", () => {
    expect(consoleAuth(OPERATOR_SESSION_CREDENTIAL)).toEqual({ kind: "session" });
    expect(consoleAuth("a-real-admin-key-that-is-long-enough-123")).toEqual({
      kind: "admin",
      key: "a-real-admin-key-that-is-long-enough-123",
    });
  });
});
