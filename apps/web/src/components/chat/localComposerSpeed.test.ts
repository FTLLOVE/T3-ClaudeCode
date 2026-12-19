import { ProviderThreadId, ProviderTurnId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  deriveLocalComposerTurnSpeed,
  formatSpeedDuration,
  formatTokensPerSecond,
} from "./localComposerSpeed";

const utc = (iso: string) => DateTime.makeUnsafe(iso);

describe("deriveLocalComposerTurnSpeed", () => {
  it("separates TTFT and output tok/s on a single-message turn", () => {
    const providerThreadId = ProviderThreadId.make("pt-1");
    const turnId = ProviderTurnId.make("turn-1");
    const speed = deriveLocalComposerTurnSpeed(
      [
        {
          id: turnId,
          providerThreadId,
          ordinal: 1,
          status: "completed",
          startedAt: utc("2026-11-23T05:48:22.000Z"),
          completedAt: utc("2026-11-23T05:48:36.800Z"),
          turnTokenUsage: {
            usageScope: "main_agent",
            usageStatus: "complete",
            inputTokens: 380208,
            outputTokens: 240,
            reasoningTokens: 0,
            cachedInputTokens: 0,
            cacheCreationTokens: 0,
            hasSubagents: false,
          },
        },
      ],
      [
        {
          providerTurnId: turnId,
          type: "assistant_message",
          startedAt: utc("2026-11-23T05:48:32.000Z"),
          completedAt: utc("2026-11-23T05:48:36.800Z"),
        },
      ],
      providerThreadId,
    );

    expect(speed).not.toBeNull();
    expect(speed!.ttftMs).toBe(10_000);
    expect(speed!.generationDurationMs).toBe(4_800);
    expect(speed!.tokensPerSecond).toBeCloseTo(50, 1);
    expect(speed!.excludedToolMs).toBe(0);
    expect(speed!.isPartial).toBe(false);
  });

  it("excludes tool execution intervals and ignores spanning todo_list items", () => {
    const providerThreadId = ProviderThreadId.make("pt-1");
    const turnId = ProviderTurnId.make("turn-2");
    const speed = deriveLocalComposerTurnSpeed(
      [
        {
          id: turnId,
          providerThreadId,
          ordinal: 2,
          status: "completed",
          startedAt: utc("2026-11-23T04:10:00.000Z"),
          completedAt: utc("2026-11-23T04:10:32.000Z"),
          turnTokenUsage: {
            usageScope: "main_agent",
            usageStatus: "complete",
            inputTokens: 10000,
            outputTokens: 500,
            reasoningTokens: 100,
            cachedInputTokens: 0,
            cacheCreationTokens: 0,
            hasSubagents: false,
          },
        },
      ],
      [
        {
          providerTurnId: turnId,
          type: "assistant_message",
          startedAt: utc("2026-11-23T04:10:02.000Z"),
          completedAt: utc("2026-11-23T04:10:04.000Z"),
        },
        {
          providerTurnId: turnId,
          type: "todo_list",
          startedAt: utc("2026-11-23T04:10:02.500Z"),
          completedAt: utc("2026-11-23T04:10:31.000Z"),
        },
        // Two overlapping tool calls covering 04:10:05 -> 04:10:25 (20s total)
        {
          providerTurnId: turnId,
          type: "command_execution",
          startedAt: utc("2026-11-23T04:10:05.000Z"),
          completedAt: utc("2026-11-23T04:10:20.000Z"),
        },
        {
          providerTurnId: turnId,
          type: "dynamic_tool",
          startedAt: utc("2026-11-23T04:10:15.000Z"),
          completedAt: utc("2026-11-23T04:10:25.000Z"),
        },
        {
          providerTurnId: turnId,
          type: "assistant_message",
          startedAt: utc("2026-11-23T04:10:25.000Z"),
          completedAt: utc("2026-11-23T04:10:32.000Z"),
        },
      ],
      providerThreadId,
    );

    expect(speed).not.toBeNull();
    expect(speed!.ttftMs).toBe(2_000);
    // Decode window: 30s (02s -> 32s), minus 20s merged tool execution = 10s
    expect(speed!.excludedToolMs).toBe(20_000);
    expect(speed!.generationDurationMs).toBe(10_000);
    expect(speed!.tokensPerSecond).toBeCloseTo(50, 1);
  });

  it("reports TTFT only when provider usage is unavailable", () => {
    const providerThreadId = ProviderThreadId.make("pt-1");
    const turnId = ProviderTurnId.make("turn-3");
    const speed = deriveLocalComposerTurnSpeed(
      [
        {
          id: turnId,
          providerThreadId,
          ordinal: 3,
          status: "completed",
          startedAt: utc("2026-11-23T06:00:00.000Z"),
          completedAt: utc("2026-11-23T06:00:05.000Z"),
          turnTokenUsage: {
            usageScope: "main_agent",
            usageStatus: "unavailable",
            hasSubagents: false,
          },
        },
      ],
      [
        {
          providerTurnId: turnId,
          type: "assistant_message",
          startedAt: utc("2026-11-23T06:00:01.400Z"),
          completedAt: utc("2026-11-23T06:00:05.000Z"),
        },
      ],
      providerThreadId,
    );

    expect(speed).not.toBeNull();
    expect(speed!.ttftMs).toBe(1_400);
    expect(speed!.tokensPerSecond).toBeNull();
  });

  it("estimates average tok/s from assistant message text when provider usage is unavailable", () => {
    const providerThreadId = ProviderThreadId.make("pt-1");
    const turnId = ProviderTurnId.make("turn-4");
    const speed = deriveLocalComposerTurnSpeed(
      [
        {
          id: turnId,
          providerThreadId,
          ordinal: 4,
          status: "completed",
          startedAt: utc("2026-11-23T06:00:00.000Z"),
          completedAt: utc("2026-11-23T06:00:05.000Z"),
          turnTokenUsage: {
            usageScope: "main_agent",
            usageStatus: "unavailable",
            hasSubagents: false,
          },
        },
      ],
      [
        {
          providerTurnId: turnId,
          type: "assistant_message",
          messageId: "msg-4",
          startedAt: utc("2026-11-23T06:00:01.000Z"),
          completedAt: utc("2026-11-23T06:00:05.000Z"),
        },
      ],
      providerThreadId,
      [
        {
          id: "msg-4" as never,
          role: "assistant",
          text: "这是一段用于测试估算输出速率的中文回复内容，长度足够产生稳定的估算结果。",
        },
      ],
    );

    expect(speed).not.toBeNull();
    expect(speed!.ttftMs).toBe(1_000);
    expect(speed!.isEstimated).toBe(true);
    expect(speed!.tokensPerSecond).toBeGreaterThan(0);
    expect(speed!.averagedTurnCount).toBe(1);
  });

  it("computes live streaming tok/s using nowMs while a turn is running", () => {
    const providerThreadId = ProviderThreadId.make("pt-1");
    const turnId = ProviderTurnId.make("turn-5");
    const nowMs = Date.parse("2026-11-23T06:00:05.000Z");
    const speed = deriveLocalComposerTurnSpeed(
      [
        {
          id: turnId,
          providerThreadId,
          ordinal: 5,
          status: "running",
          startedAt: utc("2026-11-23T06:00:00.000Z"),
          completedAt: null,
        },
      ],
      [
        {
          providerTurnId: turnId,
          type: "assistant_message",
          startedAt: utc("2026-11-23T06:00:01.000Z"),
          completedAt: null,
          text: "这是一段正在流式输出的回复内容，用来验证运行中每隔 500ms 更新的平均输出速率计算。",
        },
      ],
      providerThreadId,
      [],
      nowMs,
    );

    expect(speed).not.toBeNull();
    expect(speed!.isRunning).toBe(true);
    expect(speed!.isEstimated).toBe(true);
    expect(speed!.ttftMs).toBe(1_000);
    expect(speed!.generationDurationMs).toBe(4_000);
    expect(speed!.tokensPerSecond).toBeGreaterThan(0);
  });

  it("formats speed and duration concisely", () => {
    expect(formatSpeedDuration(420)).toBe("420ms");
    expect(formatSpeedDuration(1_420)).toBe("1.4s");
    expect(formatSpeedDuration(65_000)).toBe("1m5s");
    expect(formatTokensPerSecond(51.74)).toBe("51.7 tok/s");
    expect(formatTokensPerSecond(142.6)).toBe("143 tok/s");
  });
});
