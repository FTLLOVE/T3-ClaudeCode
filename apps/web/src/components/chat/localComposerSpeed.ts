import type { ThreadStructureTurnItem } from "@t3tools/client-runtime/state/models";
import type {
  OrchestrationV2ConversationMessage,
  OrchestrationV2ProviderTurn,
  ProviderThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

export interface LocalComposerTurnSpeed {
  readonly turnId: string;
  readonly ttftMs: number | null;
  readonly generationDurationMs: number | null;
  readonly tokensPerSecond: number | null;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly isPartial: boolean;
  readonly isEstimated: boolean;
  readonly isRunning: boolean;
  readonly excludedToolMs: number;
  readonly averagedTurnCount: number;
}

const MAX_REASONABLE_TTFT_MS = 30 * 60_000;
const MIN_DECODE_WINDOW_MS = 100;

const IGNORED_FOR_TTFT_TYPES = new Set<string>([
  "user_message",
  "system",
  "compaction",
  "todo_list",
]);

const NON_GENERATION_EXECUTION_TYPES = new Set<string>([
  "command_execution",
  "dynamic_tool",
  "mcp_tool_call",
  "tool_call",
  "file_change",
  "web_search",
  "subagent",
  "user_input_request",
  "approval_request",
  "hook",
]);

function toEpochMs(value: DateTime.Utc | string | null | undefined): number | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  const ms = DateTime.toEpochMillis(value);
  return Number.isFinite(ms) ? ms : null;
}

function mergeIntervalsDurationMs(
  intervals: ReadonlyArray<readonly [number, number]>,
  windowStart: number,
  windowEnd: number,
): number {
  if (intervals.length === 0 || windowEnd <= windowStart) return 0;
  const clamped: Array<readonly [number, number]> = [];
  for (const [start, end] of intervals) {
    const s = Math.max(windowStart, start);
    const e = Math.min(windowEnd, end);
    if (e > s) clamped.push([s, e]);
  }
  if (clamped.length === 0) return 0;
  clamped.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curStart = clamped[0]![0];
  let curEnd = clamped[0]![1];
  for (let i = 1; i < clamped.length; i++) {
    const [nextStart, nextEnd] = clamped[i]!;
    if (nextStart <= curEnd) {
      if (nextEnd > curEnd) curEnd = nextEnd;
    } else {
      total += curEnd - curStart;
      curStart = nextStart;
      curEnd = nextEnd;
    }
  }
  total += curEnd - curStart;
  return total;
}

/** Rough BPE estimate when a provider adapter omits outputTokens (e.g. ACP without usage). */
function estimateOutputTokensFromText(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  let otherCount = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount++;
    } else {
      otherCount++;
    }
  }
  return Math.max(1, Math.round(cjkCount / 1.5 + otherCount / 3.8));
}

type SpeedTurnInput = Pick<
  OrchestrationV2ProviderTurn,
  | "id"
  | "providerThreadId"
  | "ordinal"
  | "status"
  | "startedAt"
  | "completedAt"
  | "tokenUsage"
  | "turnTokenUsage"
>;

type SpeedTurnItemInput = Pick<
  ThreadStructureTurnItem,
  "providerTurnId" | "type" | "startedAt" | "completedAt"
> & {
  readonly messageId?: string | null;
  readonly text?: string | null;
};

type SpeedMessageInput = Pick<OrchestrationV2ConversationMessage, "id" | "role" | "text">;

interface PerTurnTiming {
  readonly turnId: string;
  readonly ttftMs: number | null;
  readonly activeGenMs: number | null;
  readonly excludedToolMs: number;
  readonly outputTokens: number | null;
  readonly estimatedOutputTokens: number | null;
  readonly inputTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly isPartial: boolean;
  readonly isRunning: boolean;
}

function hasOutputCount(turn: SpeedTurnInput) {
  return (turn.turnTokenUsage?.outputTokens ?? turn.tokenUsage?.outputTokens ?? 0) > 0;
}

function analyzeTurn(
  turn: SpeedTurnInput,
  items: ReadonlyArray<SpeedTurnItemInput>,
  messageTextById: ReadonlyMap<string, string>,
  nowMs?: number,
): PerTurnTiming {
  const turnStartMs = toEpochMs(turn.startedAt);
  const turnCompletedMs = toEpochMs(turn.completedAt);
  const usageUpdatedMs = toEpochMs(turn.tokenUsage?.updatedAt);

  const rawOutputTokens =
    turn.turnTokenUsage?.outputTokens ?? turn.tokenUsage?.outputTokens ?? null;
  const inputTokens = turn.turnTokenUsage?.inputTokens ?? turn.tokenUsage?.inputTokens ?? null;
  const reasoningTokens =
    turn.turnTokenUsage?.reasoningTokens ?? turn.tokenUsage?.reasoningOutputTokens ?? null;
  const outputTokens = hasOutputCount(turn) ? rawOutputTokens : null;
  const isRunning = turn.status === "running" || turn.status === "pending";
  const isPartial =
    isRunning ||
    turn.turnTokenUsage?.usageStatus === "partial" ||
    (turn.status !== "completed" && rawOutputTokens !== null);

  let earliestModelStartMs: number | null = null;
  let latestItemEndMs: number | null = null;
  const toolIntervals: Array<readonly [number, number]> = [];
  let estimatedTokensSum = 0;

  for (const item of items) {
    const itemStartMs = toEpochMs(item.startedAt);
    const itemEndMs = toEpochMs(item.completedAt);

    if (outputTokens === null && (item.type === "assistant_message" || item.type === "reasoning")) {
      const text = (item.messageId ? messageTextById.get(item.messageId) : undefined) ?? item.text;
      if (text) estimatedTokensSum += estimateOutputTokensFromText(text);
    }

    if (!IGNORED_FOR_TTFT_TYPES.has(item.type) && itemStartMs !== null) {
      if (turnStartMs === null || itemStartMs >= turnStartMs - 1000) {
        if (earliestModelStartMs === null || itemStartMs < earliestModelStartMs) {
          earliestModelStartMs = itemStartMs;
        }
      }
      const effectiveEnd = itemEndMs ?? (isRunning && nowMs !== undefined ? nowMs : itemStartMs);
      if (latestItemEndMs === null || effectiveEnd > latestItemEndMs) {
        latestItemEndMs = effectiveEnd;
      }
    }

    if (NON_GENERATION_EXECUTION_TYPES.has(item.type) && itemStartMs !== null) {
      const toolEndMs = itemEndMs ?? (isRunning && nowMs !== undefined ? nowMs : null);
      if (toolEndMs !== null && toolEndMs > itemStartMs) {
        toolIntervals.push([itemStartMs, toolEndMs]);
      }
    }
  }

  let ttftMs: number | null = null;
  if (turnStartMs !== null && earliestModelStartMs !== null) {
    const rawTtft = Math.max(0, earliestModelStartMs - turnStartMs);
    if (rawTtft <= MAX_REASONABLE_TTFT_MS) {
      ttftMs = rawTtft;
    }
  }

  const endMs = Math.max(
    turnCompletedMs ?? -1,
    latestItemEndMs ?? -1,
    usageUpdatedMs ?? -1,
    isRunning && nowMs !== undefined ? nowMs : -1,
  );
  const decodeStartMs = earliestModelStartMs ?? turnStartMs;

  let excludedToolMs = 0;
  let activeGenMs: number | null = null;

  if (decodeStartMs !== null && endMs > decodeStartMs) {
    const rawDecodeWindowMs = endMs - decodeStartMs;
    excludedToolMs = mergeIntervalsDurationMs(toolIntervals, decodeStartMs, endMs);
    const activeMs = rawDecodeWindowMs - excludedToolMs;
    const effectiveMs =
      activeMs >= MIN_DECODE_WINDOW_MS
        ? activeMs
        : rawDecodeWindowMs >= MIN_DECODE_WINDOW_MS
          ? rawDecodeWindowMs
          : null;
    activeGenMs = effectiveMs;
  }

  return {
    turnId: turn.id,
    ttftMs,
    activeGenMs,
    excludedToolMs,
    outputTokens,
    estimatedOutputTokens: estimatedTokensSum > 0 ? estimatedTokensSum : null,
    inputTokens,
    reasoningTokens,
    isPartial,
    isRunning,
  };
}

/**
 * Derives session-average output throughput (tok/s, weighted across turns and excluding TTFT +
 * non-generation tool execution intervals) alongside the latest turn's TTFT. When a provider
 * omits per-turn outputTokens (e.g. ACP without usage), falls back to estimating from assistant
 * message text and marks `isEstimated: true`.
 */
export function deriveLocalComposerTurnSpeed(
  providerTurns: ReadonlyArray<SpeedTurnInput>,
  turnItems: ReadonlyArray<SpeedTurnItemInput>,
  activeProviderThreadId?: ProviderThreadId | null,
  messages: ReadonlyArray<SpeedMessageInput> = [],
  nowMs?: number,
): LocalComposerTurnSpeed | null {
  const candidates = providerTurns
    .filter(
      (turn) => activeProviderThreadId == null || turn.providerThreadId === activeProviderThreadId,
    )
    .toSorted((a, b) => a.ordinal - b.ordinal);

  if (candidates.length === 0) return null;

  // Live statistics run repeatedly. Index each item once, and skip text estimates for metered turns.
  const itemsByTurn = new Map<SpeedTurnItemInput["providerTurnId"], SpeedTurnItemInput[]>();
  for (const item of turnItems) {
    const bucket = itemsByTurn.get(item.providerTurnId);
    if (bucket) bucket.push(item);
    else itemsByTurn.set(item.providerTurnId, [item]);
  }
  const messageTextById = new Map<string, string>();
  if (candidates.some((turn) => !hasOutputCount(turn))) {
    for (const msg of messages) {
      if (msg.role === "assistant" && msg.text) messageTextById.set(msg.id, msg.text);
    }
  }
  const analyzed = candidates.map((turn) =>
    analyzeTurn(turn, itemsByTurn.get(turn.id) ?? [], messageTextById, nowMs),
  );

  // Latest turn that has any timing/usage signal (holds previous turn while a new run hasn't emitted yet)
  let latest: PerTurnTiming | null = null;
  for (let i = analyzed.length - 1; i >= 0; i--) {
    const entry = analyzed[i]!;
    if (
      entry.ttftMs !== null ||
      (entry.outputTokens !== null && entry.activeGenMs !== null) ||
      (entry.estimatedOutputTokens !== null && entry.activeGenMs !== null)
    ) {
      latest = entry;
      break;
    }
  }
  if (latest === null) return null;

  // Aggregate weighted average across turns with real provider outputTokens first
  let exactTokensSum = 0;
  let exactGenMsSum = 0;
  let exactTurnCount = 0;
  let exactExcludedToolMs = 0;

  let estTokensSum = 0;
  let estGenMsSum = 0;
  let estTurnCount = 0;
  let estExcludedToolMs = 0;

  for (const entry of analyzed) {
    if (entry.activeGenMs === null) continue;
    if (entry.outputTokens !== null) {
      exactTokensSum += entry.outputTokens;
      exactGenMsSum += entry.activeGenMs;
      exactExcludedToolMs += entry.excludedToolMs;
      exactTurnCount++;
    } else if (entry.estimatedOutputTokens !== null) {
      estTokensSum += entry.estimatedOutputTokens;
      estGenMsSum += entry.activeGenMs;
      estExcludedToolMs += entry.excludedToolMs;
      estTurnCount++;
    }
  }

  const useExact = exactTurnCount > 0 && exactGenMsSum > 0;
  const useEstimated = !useExact && estTurnCount > 0 && estGenMsSum > 0;

  const tokensPerSecond = useExact
    ? exactTokensSum / (exactGenMsSum / 1000)
    : useEstimated
      ? estTokensSum / (estGenMsSum / 1000)
      : null;

  return {
    turnId: latest.turnId,
    ttftMs: latest.ttftMs,
    generationDurationMs: useExact
      ? exactGenMsSum
      : useEstimated
        ? estGenMsSum
        : latest.activeGenMs,
    tokensPerSecond,
    inputTokens: latest.inputTokens,
    outputTokens: useExact ? exactTokensSum : useEstimated ? estTokensSum : latest.outputTokens,
    reasoningTokens: latest.reasoningTokens,
    isPartial: latest.isPartial,
    isEstimated: useEstimated,
    isRunning: latest.isRunning,
    excludedToolMs: useExact
      ? exactExcludedToolMs
      : useEstimated
        ? estExcludedToolMs
        : latest.excludedToolMs,
    averagedTurnCount: useExact ? exactTurnCount : useEstimated ? estTurnCount : 0,
  };
}

export function formatSpeedDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return rem === 0 ? `${mins}m` : `${mins}m${rem}s`;
}

export function formatTokensPerSecond(tps: number): string {
  if (!Number.isFinite(tps) || tps <= 0) return "0 tok/s";
  return tps >= 100 ? `${Math.round(tps)} tok/s` : `${tps.toFixed(1)} tok/s`;
}
