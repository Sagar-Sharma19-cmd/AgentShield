import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/client";
import type { ErrorResponse } from "@/types/api";
import { describePolicyError, errorsByLine, isConflict, linesWithHiddenCharacters, parsePolicyView, parseVersion, policyProblems, ruleHref } from "./model";

const apiError = (status: number, body: object) => new ApiError(status, body as ErrorResponse);

describe("policy errors", () => {
  it("reads validation errors and invariants from a 422 only", () => {
    const errors = [{ line: 3, message: "bad" }];
    expect(policyProblems(apiError(422, { errors, invariants: [] }))).toEqual({ errors, invariants: [] });
    expect(policyProblems(apiError(409, { errors }))).toEqual({ errors: [], invariants: [] });
    expect(policyProblems(new Error("x"))).toEqual({ errors: [], invariants: [] });
  });

  it("uses the backend's message, a field message first", () => {
    expect(describePolicyError(apiError(409, { message: "Changed by Grace." }))).toBe("Changed by Grace.");
    expect(describePolicyError(apiError(400, { message: "Validation failed", fieldErrors: { note: "too long" } }))).toBe("too long");
    expect(describePolicyError(new TypeError("fetch"))).toContain("Could not reach");
    expect(isConflict(apiError(409, {}))).toBe(true);
  });

  it("groups errors by line and keeps those without one", () => {
    const map = errorsByLine([{ line: 2, message: "a" }, { line: 2, message: "b" }, { line: null, message: "c" }]);
    expect([...map]).toEqual([[2, ["a", "b"]], [null, ["c"]]]);
  });
});

describe("URLs", () => {
  it("parses the version and view", () => {
    expect(["3", "0", "-1", "1.5", "x", undefined, ["3"]].map(parseVersion)).toEqual([3, 0, null, null, null, null, null]);
    expect([parsePolicyView("test"), parsePolicyView("nope"), parsePolicyView(undefined)]).toEqual(["test", "rules", "rules"]);
  });

  it("encodes the rule id", () => expect(ruleHref(2, "a&b")).toBe("/policies/2?rule=a%26b"));
});

it("finds lines with characters an editor does not show, but not indentation", () => {
  expect(linesWithHiddenCharacters(`ok\n${" ".repeat(30)}deep\na\u200bb\nx\u202ey`)).toEqual([3, 4]);
});
