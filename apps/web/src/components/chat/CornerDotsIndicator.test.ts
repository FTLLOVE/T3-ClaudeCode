import { describe, expect, it } from "vite-plus/test";

import { evaluateHubTransition, evaluateState, HUB, normalizeState } from "../../lib/cornerDots";
import { resolveCornerDotState } from "./CornerDotsIndicator";

describe("resolveCornerDotState", () => {
  it("maps cross-model work entry icons to the six semantic corner-dots states", () => {
    expect(resolveCornerDotState("brain")).toBe("think");
    expect(resolveCornerDotState("eye")).toBe("read");
    expect(resolveCornerDotState("search")).toBe("search");
    expect(resolveCornerDotState("globe")).toBe("search");
    expect(resolveCornerDotState("square-pen")).toBe("write");
    expect(resolveCornerDotState("terminal")).toBe("code");
    expect(resolveCornerDotState("code")).toBe("code");
    expect(resolveCornerDotState("wrench")).toBe("default");
    expect(resolveCornerDotState("bot")).toBe("default");
    expect(resolveCornerDotState(undefined)).toBe("default");
  });
});

describe("cornerDots math", () => {
  it("evaluates all six states and collapses cleanly through the shared hub", () => {
    expect(normalizeState("idle")).toBe("default");
    expect(evaluateState("think", 0.25)).toHaveLength(3);
    expect(evaluateState("code", 0.5)).toHaveLength(4);
    const hubOut = evaluateHubTransition("think", "out", 1, 0.5);
    for (const sample of hubOut) {
      expect(sample.cx).toBeCloseTo(HUB.cx, 5);
      expect(sample.cy).toBeCloseTo(HUB.cy, 5);
    }
  });
});
