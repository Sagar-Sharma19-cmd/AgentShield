import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { stepDecisionMutationOptions, type StepDecisionVariables } from "./reviews";
import type { ReviewRequestResponse } from "@/types/api";

function setup() {
  const calls: string[] = [];
  const done = { id: "r1", status: "APPROVED" } as ReviewRequestResponse;
  const api = {
    start: vi.fn(async () => {
      calls.push("start");
      return { id: "r1", status: "IN_REVIEW" } as ReviewRequestResponse;
    }),
    approve: vi.fn(async () => {
      calls.push("approve");
      return done;
    }),
    reject: vi.fn(async () => {
      calls.push("reject");
      return { ...done, status: "REJECTED" } as ReviewRequestResponse;
    }),
  };
  const notify = { success: vi.fn(), error: vi.fn() };
  const options = stepDecisionMutationOptions({ adminKey: "operator-session", queryClient: new QueryClient(), api, notify });
  const run = (v: StepDecisionVariables) => (options.mutationFn as (v: StepDecisionVariables) => Promise<ReviewRequestResponse>)(v);
  return { calls, api, run };
}

describe("stepDecisionMutationOptions (Approve / Reject on a pipeline step)", () => {
  it("starts a PENDING review, then approves it", async () => {
    const { calls, run } = setup();
    await run({ id: "r1", from: "PENDING", action: "approve", decision: { reviewer: "Asha" } });
    expect(calls).toEqual(["start", "approve"]);
  });

  it("decides an IN_REVIEW review directly", async () => {
    const { calls, run } = setup();
    await run({ id: "r1", from: "IN_REVIEW", action: "reject", decision: { reviewer: "Asha", note: "not now" } });
    expect(calls).toEqual(["reject"]);
  });

  it("sends nothing without a reviewer", async () => {
    const { calls, run } = setup();
    await expect(run({ id: "r1", from: "PENDING", action: "approve", decision: { reviewer: " " } })).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});
