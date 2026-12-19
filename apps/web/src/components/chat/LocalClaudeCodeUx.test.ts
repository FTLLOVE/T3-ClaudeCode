import { LockIcon, ShieldOffIcon } from "lucide-react";
import { describe, expect, it, vi } from "vite-plus/test";

import { SUPPORTED_LOCALES } from "../../i18n/locales";
import { localizeQuotaWindowLabel } from "../../localCustomI18n";
import {
  applyLocalExecutionModeChoice,
  deriveLocalExecutionMode,
  getLocalExecutionModes,
  nextCycledExecutionMode,
} from "./LocalExecutionModeControl";
import {
  derivePastedCardFileName,
  shouldFoldLocalPastedText,
  summarizePastedText,
} from "./LocalPastedTextCard";

describe("LocalPastedTextCard logic", () => {
  it("keeps short inline pastes and single-line URLs inline", () => {
    expect(
      shouldFoldLocalPastedText({
        text: "const a = 1;\nconst b = 2;",
        bypassAutoAttachment: false,
        wouldExceedInputLimit: false,
      }),
    ).toBe(false);

    expect(
      shouldFoldLocalPastedText({
        text: `https://example.com/${"a".repeat(900)}`,
        bypassAutoAttachment: false,
        wouldExceedInputLimit: false,
      }),
    ).toBe(false);
  });

  it("folds 10+ line pastes unless bypassed with plain-paste shortcut", () => {
    const twelveLines = Array.from({ length: 12 }, (_, idx) => `Line ${idx + 1}`).join("\n");
    expect(
      shouldFoldLocalPastedText({
        text: twelveLines,
        bypassAutoAttachment: false,
        wouldExceedInputLimit: false,
      }),
    ).toBe(true);

    expect(
      shouldFoldLocalPastedText({
        text: twelveLines,
        bypassAutoAttachment: true,
        wouldExceedInputLimit: false,
      }),
    ).toBe(false);
  });

  it("extracts first meaningful line, line count, secret flag, and readable filename", () => {
    const raw = "\n# Antigravity 全局规则 - **客观判断**\n第二行\nsk-ant-1234567890abcdefghijklmnop\n";
    const summary = summarizePastedText(raw);
    expect(summary.firstLine).toBe("# Antigravity 全局规则 - **客观判断**");
    expect(summary.lineCount).toBe(5);
    expect(summary.hasSuspectedSecret).toBe(true);

    const fileName = derivePastedCardFileName(raw, "pasted-text.txt");
    expect(fileName).toContain("Antigravity 全局规则");
    expect(fileName).toMatch(/\(5 lines\)\.txt$/);
  });
});

describe("LocalExecutionModeControl logic", () => {
  const options = [
    {
      mode: "approval-required" as const,
      label: "Supervised",
      description: "Ask first",
      icon: LockIcon,
    },
    {
      mode: "full-access" as const,
      label: "Full access",
      description: "Run automatically",
      icon: ShieldOffIcon,
    },
  ];

  it("maps interactionMode and runtimeMode into plan / ask / auto and cycles cleanly", () => {
    expect(deriveLocalExecutionMode("plan", "full-access")).toBe("plan");
    expect(deriveLocalExecutionMode("default", "approval-required")).toBe("ask");
    expect(deriveLocalExecutionMode("default", "full-access")).toBe("auto");

    expect(nextCycledExecutionMode("ask")).toBe("plan");
    expect(nextCycledExecutionMode("plan")).toBe("auto");
    expect(nextCycledExecutionMode("auto")).toBe("ask");
  });

  it("applies plan and auto choices onto interactionMode and runtimeMode handlers", () => {
    const onInteraction = vi.fn();
    const onRuntime = vi.fn();

    applyLocalExecutionModeChoice({
      nextMode: "plan",
      currentInteractionMode: "default",
      currentRuntimeMode: "full-access",
      runtimeModeOptions: options,
      onInteractionModeChange: onInteraction,
      onRuntimeModeChange: onRuntime,
    });
    expect(onInteraction).toHaveBeenCalledWith("plan");
    expect(onRuntime).toHaveBeenCalledWith("approval-required");

    onInteraction.mockClear();
    onRuntime.mockClear();

    applyLocalExecutionModeChoice({
      nextMode: "auto",
      currentInteractionMode: "plan",
      currentRuntimeMode: "approval-required",
      runtimeModeOptions: options,
      onInteractionModeChange: onInteraction,
      onRuntimeModeChange: onRuntime,
    });
    expect(onInteraction).toHaveBeenCalledWith("default");
    expect(onRuntime).toHaveBeenCalledWith("full-access");
  });

  it("restricts locales to en/zh and translates execution modes and quota labels", () => {
    expect(SUPPORTED_LOCALES).toEqual(["en", "zh"]);
    expect(getLocalExecutionModes(true).map((m) => m.shortLabel)).toEqual(["规划", "确认", "自动"]);
    expect(getLocalExecutionModes(false).map((m) => m.shortLabel)).toEqual(["Plan", "Ask", "Auto"]);
    expect(localizeQuotaWindowLabel("Gemini · 5-hour", true)).toBe("Gemini · 5 小时");
    expect(localizeQuotaWindowLabel("Weekly", true)).toBe("每周");
    expect(localizeQuotaWindowLabel("Gemini · 5-hour", false)).toBe("Gemini · 5-hour");
    expect(localizeQuotaWindowLabel("Weekly", false)).toBe("Weekly");
  });
});
