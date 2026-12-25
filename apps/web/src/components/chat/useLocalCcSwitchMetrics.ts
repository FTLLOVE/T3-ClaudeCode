import type { ServerProvider } from "@t3tools/contracts";
import { useEffect, useRef, useState } from "react";

import { subscribeVisibleInterval } from "../../lib/documentActivity";
import { readDesktopPrimaryBearerToken } from "../../environments/primary/desktopAuth";
import { resolvePrimaryEnvironmentHttpUrl } from "../../environments/primary/target";

export type LocalCcSwitchTimeRange = "session" | "today" | "7d";

export interface LocalCcSwitchLatestRequest {
  readonly requestId: string;
  readonly appType: string;
  readonly model: string;
  readonly createdAtMs: number;
  readonly newInputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
  readonly cacheHitRate: number | null;
  readonly latencyMs: number | null;
  readonly firstTokenMs: number | null;
  readonly fallbackFirstTokenMs?: number | null;
  readonly tokensPerSecond: number | null;
  readonly fallbackSpeedTokPerSec: number | null;
  readonly statusCode: number | null;
}

export interface LocalCcSwitchTodaySummary {
  readonly range?: LocalCcSwitchTimeRange;
  readonly sessionMatched?: boolean;
  readonly scopeAppType: string;
  readonly totalRequests: number;
  readonly successRequests: number;
  readonly totalTokens: number;
  readonly cacheHitRate: number | null;
  readonly avgTokensPerSecond: number | null;
  readonly avgFirstTokenMs: number | null;
}

export interface LocalCcSwitchModelStat {
  readonly model: string;
  readonly requests: number;
  readonly successRate: number;
  readonly totalTokens: number;
  readonly tokensPerSecond: number | null;
  readonly firstTokenMs: number | null;
}

export interface LocalCcSwitchMetricsSnapshot {
  readonly available: boolean;
  readonly updatedAtMs: number;
  readonly latest: LocalCcSwitchLatestRequest | null;
  readonly today: LocalCcSwitchTodaySummary | null;
  readonly models: ReadonlyArray<LocalCcSwitchModelStat>;
}

const RUNNING_POLL_MS = 1_500;
const IDLE_POLL_MS = 10_000;

let latestCachedModelStats: ReadonlyArray<LocalCcSwitchModelStat> = [];

export function findCachedCcSwitchModelStat(modelSlug: string): LocalCcSwitchModelStat | null {
  if (!modelSlug || latestCachedModelStats.length === 0) return null;
  const normalized = modelSlug
    .slice(modelSlug.lastIndexOf("/") + 1)
    .trim()
    .toLowerCase();
  for (const item of latestCachedModelStats) {
    const candidate = item.model.toLowerCase();
    if (candidate === normalized || candidate.startsWith(`${normalized}-`)) {
      return item;
    }
  }
  return null;
}

function inferCcSwitchAppType(selectedProvider: ServerProvider | null, model: string): string {
  const providerId = selectedProvider?.instanceId?.toLowerCase() ?? "";
  const providerDriver = selectedProvider?.driver?.toLowerCase() ?? "";
  const providerName = selectedProvider?.displayName?.toLowerCase() ?? "";
  const lowerModel = model.toLowerCase();

  if (
    providerId.includes("agy") ||
    providerId.includes("antigravity") ||
    providerDriver.includes("antigravity") ||
    providerName.includes("antigravity") ||
    lowerModel.includes("gemini")
  ) {
    return "agy";
  }
  if (
    providerId.includes("codex") ||
    providerDriver.includes("codex") ||
    providerName.includes("codex") ||
    lowerModel.startsWith("gpt-") ||
    lowerModel.startsWith("o3") ||
    lowerModel.startsWith("o4")
  ) {
    return "codex";
  }
  if (
    providerId.includes("claude") ||
    providerDriver.includes("claude") ||
    providerName.includes("claude") ||
    lowerModel.includes("claude")
  ) {
    return "claude";
  }
  return "all";
}

function isSameOriginBrowserPrimary(): boolean {
  if (
    typeof window === "undefined" ||
    window.desktopBridge !== undefined ||
    !window.location.origin.startsWith("http")
  ) {
    return false;
  }
  try {
    return new URL(resolvePrimaryEnvironmentHttpUrl("/")).origin === window.location.origin;
  } catch {
    return false;
  }
}

// Coalesce only matching, concurrent requests. A new session or date range must read its own data.
const pendingMetrics = new Map<string, Promise<LocalCcSwitchMetricsSnapshot | null>>();

async function readMetrics(url: string) {
  const pending = pendingMetrics.get(url);
  if (pending) return pending;
  const read = async () => {
    const sameOriginBrowser = isSameOriginBrowserPrimary();
    const headers: Record<string, string> = {};
    if (!sameOriginBrowser) {
      const bearer = await readDesktopPrimaryBearerToken();
      if (bearer) headers.Authorization = `Bearer ${bearer}`;
    }
    const response = await fetch(url, {
      headers,
      credentials: sameOriginBrowser ? "include" : "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok ? ((await response.json()) as LocalCcSwitchMetricsSnapshot) : null;
  };
  const result = read().finally(() => pendingMetrics.delete(url));
  pendingMetrics.set(url, result);
  return result;
}

export function useLocalCcSwitchMetrics(options: {
  readonly selectedProvider: ServerProvider | null;
  readonly model: string;
  readonly isRunning: boolean;
  readonly range?: LocalCcSwitchTimeRange;
  readonly sessionId?: string | null;
}) {
  const appType = inferCcSwitchAppType(options.selectedProvider, options.model);
  const range = options.range ?? "today";
  const sessionId = options.sessionId?.trim() || "";
  const queryKey = JSON.stringify([appType, range, sessionId]);
  const [result, setResult] = useState<{
    key: string;
    snapshot: LocalCcSwitchMetricsSnapshot;
  } | null>(null);
  const wasRunningRef = useRef(options.isRunning);
  const refreshRef = useRef<(() => Promise<void>) | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- poll local usage while the document is visible and cancel timers on unmount
  useEffect(() => {
    if (range === "session" && !sessionId) return;
    let cancelled = false;
    let inFlight = false;
    const postTurnTimers: number[] = [];

    const fetchOnce = async () => {
      if (cancelled || inFlight) return;
      if (typeof document !== "undefined" && document.hidden) return;
      inFlight = true;
      const readSnapshot = async () => {
        const params: Record<string, string> = { appType, range };
        if (sessionId) params.sessionId = sessionId;
        const url = resolvePrimaryEnvironmentHttpUrl("/api/local-custom/cc-switch-metrics", params);
        const data = await readMetrics(url);
        if (!cancelled && typeof data?.available === "boolean") {
          if (Array.isArray(data.models) && data.models.length > 0) {
            latestCachedModelStats = data.models;
          }
          setResult((previous) =>
            previous?.key === queryKey &&
            previous.snapshot.updatedAtMs === data.updatedAtMs &&
            previous.snapshot.latest?.requestId === data.latest?.requestId &&
            previous.snapshot.today?.totalRequests === data.today?.totalRequests
              ? previous
              : { key: queryKey, snapshot: data },
          );
        }
      };
      // A transient network error keeps the last snapshot until the next poll.
      await readSnapshot().catch(() => undefined);
      inFlight = false;
    };

    const justFinishedTurn = wasRunningRef.current && !options.isRunning;
    wasRunningRef.current = options.isRunning;

    refreshRef.current = fetchOnce;
    void fetchOnce();
    if (justFinishedTurn) {
      // Catch CC Switch DB flush right after a turn completes without waiting for idle poll.
      postTurnTimers.push(window.setTimeout(() => void fetchOnce(), 300));
      postTurnTimers.push(window.setTimeout(() => void fetchOnce(), 1_500));
    }
    const intervalMs = options.isRunning ? RUNNING_POLL_MS : IDLE_POLL_MS;
    const stopPolling = subscribeVisibleInterval(() => void fetchOnce(), intervalMs);

    return () => {
      cancelled = true;
      refreshRef.current = null;
      stopPolling();
      for (const t of postTurnTimers) window.clearTimeout(t);
    };
  }, [appType, options.isRunning, queryKey, range, sessionId]);

  return {
    snapshot: result?.key === queryKey ? result.snapshot : null,
    refresh: () => refreshRef.current?.(),
  };
}
