import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/client";
import { describeSignInError, passwordProblem } from "./messages";

const err = (status: number, message = "x") =>
  new ApiError(status, { timestamp: "", status, error: "", message, fieldErrors: {} });

describe("describeSignInError", () => {
  it("is the same generic text for any 401 (never says whether the email exists)", () => {
    expect(describeSignInError(err(401, "Invalid email or password"))).toBe("Invalid email or password.");
    expect(describeSignInError(err(401, "anything else"))).toBe("Invalid email or password.");
  });

  it("shows the throttle message and a network message", () => {
    expect(describeSignInError(err(429, "Too many failed sign-in attempts. Try again in 30 seconds."))).toContain("30 seconds");
    expect(describeSignInError(new TypeError("fetch failed"))).toContain("Could not reach AgentShield");
  });
});

describe("passwordProblem", () => {
  it("enforces 12 characters and BCrypt's 72-byte limit", () => {
    expect(passwordProblem("short")).not.toBeNull();
    expect(passwordProblem("twelve-chars")).toBeNull();
    expect(passwordProblem("x".repeat(73))).not.toBeNull();
    expect(passwordProblem("é".repeat(37))).not.toBeNull(); // 74 bytes
  });
});
