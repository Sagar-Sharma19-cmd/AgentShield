import { describe, expect, it } from "vitest";
import { can, isOperatorRole, requiredRoleMessage, type Capability, type OperatorRole } from "./roles";

// Must mirror backend SecurityConfig: VIEWER = GETs; REVIEWER = + reviews; ADMIN = everything.
const MATRIX: Record<OperatorRole, Record<Capability, boolean>> = {
  VIEWER: { view: true, review: false, manage: false },
  REVIEWER: { view: true, review: true, manage: false },
  ADMIN: { view: true, review: true, manage: true },
};

describe("can", () => {
  for (const [role, caps] of Object.entries(MATRIX) as [OperatorRole, Record<Capability, boolean>][]) {
    for (const [capability, allowed] of Object.entries(caps) as [Capability, boolean][]) {
      it(`${role} ${allowed ? "may" : "may not"} ${capability}`, () => {
        expect(can(role, capability)).toBe(allowed);
      });
    }
  }

  it("allows nothing while the role is unknown", () => {
    for (const capability of ["view", "review", "manage"] as const) {
      expect(can(null, capability)).toBe(false);
      expect(can(undefined, capability)).toBe(false);
    }
  });
});

describe("requiredRoleMessage", () => {
  it("names the role needed", () => {
    expect(requiredRoleMessage("manage")).toBe("Requires the Admin role.");
    expect(requiredRoleMessage("review")).toBe("Requires the Reviewer or Admin role.");
  });
});

describe("isOperatorRole", () => {
  it("accepts only the three roles", () => {
    expect(isOperatorRole("ADMIN")).toBe(true);
    expect(isOperatorRole("admin")).toBe(false);
    expect(isOperatorRole("ROOT")).toBe(false);
    expect(isOperatorRole(null)).toBe(false);
  });
});
