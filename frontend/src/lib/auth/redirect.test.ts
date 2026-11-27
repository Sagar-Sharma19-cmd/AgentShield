import { describe, expect, it } from "vitest";
import { loginHref, safeNextPath } from "./redirect";

describe("safeNextPath", () => {
  it("keeps console paths with their query and hash", () => {
    expect(safeNextPath("/reviews")).toBe("/reviews");
    expect(safeNextPath("/activity?decision=DENY#top")).toBe("/activity?decision=DENY#top");
  });

  it.each([
    null,
    undefined,
    "",
    "reviews",
    "https://evil.example/",
    "//evil.example/path",
    "/\\evil.example",
    "javascript:alert(1)",
    "/login",
    "/login?next=/x",
    "/setup",
    "/ok\u0000",
  ])("falls back to / for %j", (raw) => {
    expect(safeNextPath(raw as string | null | undefined)).toBe("/");
  });
});

describe("loginHref", () => {
  it("carries the page to return to and the expired reason", () => {
    expect(loginHref("/agents?x=1", "expired")).toBe("/login?next=%2Fagents%3Fx%3D1&reason=expired");
  });

  it("is plain /login for the overview or an explicit sign-out", () => {
    expect(loginHref("/", null)).toBe("/login");
    expect(loginHref(null, "signed-out")).toBe("/login");
  });

  it("never carries an unsafe next", () => {
    expect(loginHref("https://evil.example", "expired")).toBe("/login?reason=expired");
  });
});
