import { describe, expect, it } from "vitest";
import { deliveryDescription, isFailing, setupCommand } from "./channels";

describe("isFailing", () => {
  const early = "2027-01-01T10:00:00Z";
  const late = "2027-01-01T10:00:01.5Z";

  it("is true only when the newest attempt failed", () => {
    expect(isFailing({ lastSentAt: null, lastFailureAt: null })).toBe(false);
    expect(isFailing({ lastSentAt: early, lastFailureAt: null })).toBe(false);
    expect(isFailing({ lastSentAt: null, lastFailureAt: early })).toBe(true);
    expect(isFailing({ lastSentAt: early, lastFailureAt: late })).toBe(true);
    expect(isFailing({ lastSentAt: late, lastFailureAt: early })).toBe(false);
  });
});

describe("channel wording", () => {
  it("names the setup command for the channel", () => {
    expect(setupCommand("email")).toBe("scripts/setup-alerts.sh email");
  });

  it("has no description for an unknown channel", () => {
    expect(deliveryDescription("telegram")).toBeTruthy();
    expect(deliveryDescription("other")).toBeUndefined();
  });
});
