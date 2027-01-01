import { describe, expect, it } from "vitest";
import { findingsText, headlineText, reviewRisk, sessionReasons } from "./scores";

const SESSION_REASON =
  "HIGH trajectory risk: An outbound request follows an earlier read of a sensitive or critical resource in this session. EXTERNAL_REQUEST follows only READ or WRITE actions earlier in this session.";

function review(over: Partial<Parameters<typeof reviewRisk>[0]> = {}) {
  return {
    riskScore: 25,
    riskTier: "LOW" as const,
    trajectoryScore: 0,
    trajectoryReason: "No trajectory risk factors triggered across 0 prior events.",
    policyScore: 60,
    riskEngineScore: 25,
    riskEngineAvailable: true,
    inspectionFindings: [],
    ...over,
  };
}

describe("reviewRisk", () => {
  it("never shows Low when the policy score is higher, and names the policy as the source", () => {
    const risk = reviewRisk(review());
    expect(risk).toMatchObject({ score: 60, tier: "HIGH", sources: ["POLICY"], sessionReasons: [] });
    expect(risk.rows.map((row) => [row.source, row.score, row.headline])).toEqual([
      ["POLICY", 60, true],
      ["RISK_ENGINE", 25, false],
      ["SESSION_HISTORY", 0, false],
    ]);
  });

  it("names both sources when session history reaches the policy score, and explains it in plain words", () => {
    const risk = reviewRisk(review({ riskScore: 60, riskTier: "HIGH", trajectoryScore: 60, trajectoryReason: SESSION_REASON }));
    expect(risk.sources).toEqual(["POLICY", "SESSION_HISTORY"]);
    expect(headlineText(risk.sources)).toBe("From policy and session history");
    expect(risk.sessionReasons).toHaveLength(2);
    expect(risk.sessionReasons[0]).toContain("injected instructions");
    expect(risk.sessionReasons[1]).toBe("Until now the agent only read and wrote in this session. This is its first outbound request.");
  });

  it("counts findings, which have no score, next to a low tier", () => {
    const finding = { category: "PII" as const, type: "EMAIL", location: "arguments.body", preview: "[EMAIL] (9 chars)" };
    const risk = reviewRisk(review({ policyScore: 20, riskScore: 10, riskEngineScore: 10, inspectionFindings: [finding] }));
    expect(risk).toMatchObject({ score: 20, tier: "LOW", findings: 1 });
    expect(findingsText(1)).toBe("1 content finding");
    expect(findingsText(2)).toBe("2 content findings");
  });

  it("marks the fail-safe value when the risk engine did not answer", () => {
    const risk = reviewRisk(review({ riskScore: 65, riskTier: "HIGH", riskEngineScore: 65, riskEngineAvailable: false }));
    expect(risk.sources).toEqual(["RISK_ENGINE"]);
    expect(risk.rows[1].note).toContain("fail-safe");
  });

  it("shows unknown scores as not recorded, never as 0", () => {
    const old = { policyScore: undefined, riskEngineScore: null, riskEngineAvailable: null };
    const engine = reviewRisk(review({ ...old, trajectoryScore: null, trajectoryReason: null }));
    expect(engine.rows.map((row) => [row.score, row.note])).toEqual([
      [null, "Not recorded"],
      [25, null],
      [null, "Not evaluated"],
    ]);
    expect(engine).toMatchObject({ score: 25, tier: "LOW", sources: ["RISK_ENGINE"] });
    const session = reviewRisk(review({ ...old, riskScore: 60, riskTier: "HIGH", trajectoryScore: 60 }));
    expect(session.sources).toEqual(["SESSION_HISTORY"]);
    expect(session.rows[1]).toMatchObject({ score: null, note: "Not recorded" });
  });
});

describe("sessionReasons", () => {
  it("translates every factor the backend writes", () => {
    expect(
      sessionReasons(
        "CRITICAL trajectory risk: 3 of the last 10 requests in this session were denied. DELETE follows only READ or WRITE actions earlier in this session. 4 distinct tools were used in this session's recent requests, including this one. 6 requests in this session arrived within the last 60 seconds.",
      ),
    ).toEqual([
      "Until now the agent only read and wrote in this session. This is its first delete.",
      "3 of the agent's last 10 requests in this session were denied.",
      "The agent used 4 different tools in a short part of this session.",
      "The agent sent 6 requests in the 60 seconds before this one.",
    ]);
  });

  it("keeps text it does not know, and is empty without a reason", () => {
    expect(sessionReasons("HIGH trajectory risk: Something new happened.")).toEqual(["Something new happened."]);
    expect(sessionReasons(null)).toEqual([]);
  });
});
