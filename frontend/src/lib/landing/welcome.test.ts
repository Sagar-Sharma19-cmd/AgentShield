import { describe, expect, it } from "vitest";
import {
  addToTally,
  AGENTS,
  CODE_SAMPLES,
  EMPTY_TALLY,
  formatElapsed,
  GATE_LINES,
  GATES,
  GATEWAY_SCRIPT,
  gatePosition,
  gatesVisited,
  LAYERS,
  layerNumber,
  PROOF_POINTS,
  TERMINAL_SCRIPT,
} from "./welcome";

describe("gates and layers", () => {
  it("lists the seven gates in gateway order, each with one line", () => {
    expect(GATES).toEqual(["Identity", "Permission", "Inspection", "Policy", "Risk", "Trajectory", "Decision"]);
    for (const gate of GATES) expect(GATE_LINES[gate].length).toBeGreaterThan(0);
  });

  it("explodes the same seven layers, numbered 01 to 07", () => {
    expect(LAYERS.map((layer) => layer.name)).toEqual(["Identity", "Permission", "Inspection", "Policy", "Risk engine", "Trajectory", "Decision"]);
    expect(layerNumber(2)).toBe("03");
    expect(LAYERS[2].line).toContain("16 detectors");
  });

  it("places gate lines left to right inside the track", () => {
    const positions = GATES.map((_, index) => gatePosition(index));
    positions.forEach((position, index) => {
      expect(position).toBeGreaterThan(0);
      expect(position).toBeLessThan(100);
      if (index > 0) expect(position).toBeGreaterThan(positions[index - 1]);
    });
  });
});

describe("gateway script", () => {
  const last = GATES.length - 1;

  it("uses known agents and covers all three decisions", () => {
    const agents = new Set(AGENTS.map((agent) => agent.id));
    for (const event of GATEWAY_SCRIPT) expect(agents.has(event.agent)).toBe(true);
    expect(new Set(GATEWAY_SCRIPT.map((event) => event.decision))).toEqual(new Set(["ALLOW", "REVIEW", "DENY"]));
  });

  it("decides ALLOW at Decision, and DENY or REVIEW at an earlier gate", () => {
    for (const event of GATEWAY_SCRIPT) {
      if (event.decision === "ALLOW") expect(event.gate).toBe(last);
      else expect(event.gate).toBeLessThan(last);
      expect(event.gate).toBeGreaterThanOrEqual(0);
    }
  });

  it("never lets Trajectory deny (it only escalates ALLOW to REVIEW)", () => {
    const trajectory = GATES.indexOf("Trajectory");
    for (const event of GATEWAY_SCRIPT) {
      if (event.gate === trajectory) expect(event.decision).toBe("REVIEW");
    }
  });

  it("stops a DENY at its gate and sends everything else through all gates", () => {
    const deny = GATEWAY_SCRIPT.find((event) => event.decision === "DENY")!;
    expect(gatesVisited(deny)).toEqual(Array.from({ length: deny.gate + 1 }, (_, index) => index));
    const review = GATEWAY_SCRIPT.find((event) => event.decision === "REVIEW")!;
    expect(gatesVisited(review)).toHaveLength(GATES.length);
  });
});

describe("helpers", () => {
  it("counts outcomes without mutating the tally", () => {
    const next = addToTally(EMPTY_TALLY, "DENY");
    expect(next).toEqual({ ALLOW: 0, REVIEW: 0, DENY: 1 });
    expect(EMPTY_TALLY.DENY).toBe(0);
  });

  it("formats review time as m:ss", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(7.9)).toBe("0:07");
    expect(formatElapsed(75)).toBe("1:15");
    expect(formatElapsed(-3)).toBe("0:00");
  });
});

describe("copy grounded in the code", () => {
  it("replays the guard's own review messages and ends in success", () => {
    const text = TERMINAL_SCRIPT.map((line) => line.text);
    expect(text[0]).toMatch(/^agentshield-guard run .*--wait-for-review -- docker push/);
    expect(text).toContain("agentshield-guard: APPROVED by priya; approval claimed.");
    expect(text).toContain("agentshield-guard: decision redeemed; running docker.");
    expect(text.at(-1)).toBe("Finished: SUCCESS");
  });

  it("offers the three integration samples", () => {
    expect(CODE_SAMPLES.map((sample) => sample.label)).toEqual(["Python SDK", "guard CLI", "MCP config"]);
    expect(CODE_SAMPLES[0].code).toContain("client.redeem(");
  });

  it("states only the verified numbers", () => {
    expect(PROOF_POINTS.map((point) => point.value)).toEqual(["7", "16", "60 s", "1,811"]);
  });
});
