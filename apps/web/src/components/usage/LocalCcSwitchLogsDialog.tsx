import { subscribeVisibleInterval } from "../../lib/documentActivity";
import {
  ActivityIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  CpuIcon,
  LayersIcon,
  RefreshCwIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocalCcSwitchLogsDialogStore } from "./localCcSwitchLogsDialogStore";

import { readDesktopPrimaryBearerToken } from "../../environments/primary/desktopAuth";
import { resolvePrimaryEnvironmentHttpUrl } from "../../environments/primary/target";
import { cn } from "../../lib/utils";
import { desktopText, isActiveLocaleZh, useIsZhLocale } from "../../localCustomI18n";
import {
  formatCcSwitchRate,
  formatCcSwitchTtft,
  formatCompactTokensCount,
} from "../chat/LocalCcSwitchStatsView";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

type CcSwitchLogsRange = "today" | "24h" | "7d" | "30d" | "all";
type CcSwitchLogsStatusFilter = "all" | "ok" | "error";
type CcSwitchLogsTab = "logs" | "apps" | "models";

interface CcSwitchLogEntry {
  readonly requestId: string;
  readonly appType: string;
  readonly model: string;
  readonly createdAtMs: number;
  readonly newInputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
  readonly totalTokens: number;
  readonly cacheHitRate: number | null;
  readonly latencyMs: number | null;
  readonly firstTokenMs: number | null;
  readonly tokensPerSecond: number | null;
  readonly statusCode: number | null;
}

interface CcSwitchLogsSummary {
  readonly totalRequests: number;
  readonly successRequests: number;
  readonly errorRequests: number;
  readonly totalTokens: number;
  readonly newInputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
  readonly cacheHitRate: number | null;
  readonly avgTokensPerSecond: number | null;
  readonly medianFirstTokenMs: number | null;
}

interface CcSwitchLogsAppStat {
  readonly appType: string;
  readonly requests: number;
  readonly successRate: number;
  readonly totalTokens: number;
  readonly newInputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheHitRate: number | null;
  readonly avgTokensPerSecond: number | null;
  readonly medianFirstTokenMs: number | null;
}

interface CcSwitchLogsModelStat {
  readonly model: string;
  readonly appTypes: ReadonlyArray<string>;
  readonly requests: number;
  readonly successRate: number;
  readonly totalTokens: number;
  readonly newInputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheHitRate: number | null;
  readonly avgTokensPerSecond: number | null;
  readonly medianFirstTokenMs: number | null;
}

interface CcSwitchLogsSnapshot {
  readonly available: boolean;
  readonly updatedAtMs: number;
  readonly latestLogAtMs?: number | null;
  readonly range: CcSwitchLogsRange;
  readonly page: number;
  readonly pageSize: number;
  readonly totalCount: number;
  readonly totalPages: number;
  readonly summary: CcSwitchLogsSummary;
  readonly logs: ReadonlyArray<CcSwitchLogEntry>;
  readonly apps: ReadonlyArray<CcSwitchLogsAppStat>;
  readonly models: ReadonlyArray<CcSwitchLogsModelStat>;
  readonly availableApps: ReadonlyArray<string>;
  readonly availableModels: ReadonlyArray<string>;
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

function appDisplayLabel(appType: string): string {
  const lower = appType.toLowerCase();
  if (lower === "agy" || lower === "antigravity") return "Antigravity";
  if (lower === "codex") return "Codex";
  if (lower === "claude") return "Claude";
  if (lower === "gemini") return desktopText(false, "Gemini");
  if (lower === "opencode") return "OpenCode";
  return appType;
}

function appBadgeColor(appType: string): string {
  const lower = appType.toLowerCase();
  if (lower === "agy" || lower === "antigravity") {
    return "bg-info/15 text-info-foreground";
  }
  if (lower === "codex") {
    return "bg-success/15 text-success-foreground";
  }
  if (lower === "claude") {
    return "bg-desktop-accent/15 text-desktop-accent";
  }
  return "bg-muted text-muted-foreground";
}

function formatLogTimestamp(epochMs: number): string {
  const d = new Date(epochMs);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${min}`;
}

function formatExactOrCompact(value: number): string {
  if (value >= 100_000) return formatCompactTokensCount(value);
  return value.toLocaleString();
}

const RANGE_OPTIONS = [
  { value: "today", textKey: "Today" },
  { value: "24h", textKey: "Last 24h" },
  { value: "7d", textKey: "Last 7d" },
  { value: "30d", textKey: "Last 30d" },
  { value: "all", textKey: "All time" },
] as const;

const STATUS_OPTIONS = [
  { value: "all", textKey: "All status" },
  { value: "ok", textKey: "Success (2xx)" },
  { value: "error", textKey: "Errors" },
] as const;

const DIALOG_LIVE_POLL_MS = 5_000;
const MIN_MANUAL_REFRESH_SPIN_MS = 350;

export default function LocalCcSwitchLogsDialog({
  initialAppType,
}: {
  readonly initialAppType: string;
}) {
  const isZh = useIsZhLocale();
  const closeDialog = useLocalCcSwitchLogsDialogStore((s) => s.closeDialog);
  const [range, setRange] = useState<CcSwitchLogsRange>("today");
  const [appType, setAppType] = useState<string>(initialAppType || "all");
  const [modelFilter, setModelFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<CcSwitchLogsStatusFilter>("all");
  const [activeTab, setActiveTab] = useState<CcSwitchLogsTab>("logs");
  const [page, setPage] = useState<number>(1);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);
  const [loadedKey, setLoadedKey] = useState<string>("");
  const [manualRefreshing, setManualRefreshing] = useState<boolean>(false);
  const [refreshNotice, setRefreshNotice] = useState<{
    readonly text: string;
    readonly tone: "muted" | "success" | "error";
  } | null>(null);
  const [snapshot, setSnapshot] = useState<CcSwitchLogsSnapshot | null>(null);
  const lastHandledRefreshNonceRef = useRef<number>(0);
  const snapshotRef = useRef<CcSwitchLogsSnapshot | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const queryKey = JSON.stringify([range, appType, modelFilter, statusFilter, page, refreshNonce]);
  const loading = loadedKey !== queryKey;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the toast timer on unmount
  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window Escape keydown while dialog is mounted
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeDialog();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [closeDialog]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches logs on filter/refresh changes and polls live page 1
  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    const isManualRefresh = refreshNonce !== lastHandledRefreshNonceRef.current;
    lastHandledRefreshNonceRef.current = refreshNonce;

    const showRefreshNotice = (text: string, tone: "muted" | "success" | "error") => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      setRefreshNotice({ text, tone });
      noticeTimerRef.current = window.setTimeout(() => {
        noticeTimerRef.current = null;
        setRefreshNotice(null);
      }, 2_500);
    };

    const load = async (options?: { readonly silent?: boolean; readonly force?: boolean }) => {
      if (cancelled || inFlight) return;
      if (options?.silent && typeof document !== "undefined" && document.hidden) return;
      inFlight = true;
      const isForce = options?.force === true;
      const startedAt = isForce ? Date.now() : 0;
      const prevSnap = snapshotRef.current;
      const prevTotal = prevSnap?.totalCount ?? null;
      const prevLatestLogAt = prevSnap?.latestLogAtMs ?? prevSnap?.logs[0]?.createdAtMs ?? null;
      const prevFirstId = prevSnap?.logs[0]?.requestId ?? null;
      const finish = () => {
        inFlight = false;
        if (!cancelled) {
          if (!options?.silent) setLoadedKey(queryKey);
          if (isForce) setManualRefreshing(false);
        }
      };
      if (isForce) {
        setManualRefreshing(true);
        setRefreshNotice(null);
      }
      try {
        const params: Record<string, string> = {
          range,
          appType,
          status: statusFilter,
          page: String(page),
          pageSize: "50",
        };
        if (modelFilter) params.model = modelFilter;
        if (isForce) params.force = "1";
        const url = resolvePrimaryEnvironmentHttpUrl("/api/local-custom/cc-switch-logs", params);
        const sameOriginBrowser = isSameOriginBrowserPrimary();
        const headers: Record<string, string> = {};
        if (!sameOriginBrowser) {
          const bearer = await readDesktopPrimaryBearerToken().catch(() => null);
          if (bearer) headers.Authorization = `Bearer ${bearer}`;
        }
        const response = await fetch(url, {
          method: "GET",
          headers,
          credentials: sameOriginBrowser ? "include" : "omit",
          cache: "no-store",
        });
        if (isForce) {
          const remainingSpin = MIN_MANUAL_REFRESH_SPIN_MS - (Date.now() - startedAt);
          if (remainingSpin > 0) {
            await new Promise((resolve) => window.setTimeout(resolve, remainingSpin));
          }
        }
        if (cancelled) {
          finish();
          return;
        }
        if (!response.ok) {
          if (isForce)
            showRefreshNotice(desktopText(isActiveLocaleZh(), "Refresh failed"), "error");
          finish();
          return;
        }
        const data = (await response.json()) as CcSwitchLogsSnapshot;
        if (cancelled) {
          finish();
          return;
        }
        setSnapshot((prev) => {
          const keepPrev =
            prev &&
            !isForce &&
            prev.totalCount === data.totalCount &&
            prev.page === data.page &&
            data.updatedAtMs <= prev.updatedAtMs;
          const next = keepPrev ? prev : data;
          snapshotRef.current = next;
          return next;
        });
        if (isForce) {
          const nextLatestLogAt = data.latestLogAtMs ?? data.logs[0]?.createdAtMs ?? null;
          const nextFirstId = data.logs[0]?.requestId ?? null;
          const hasNewData =
            prevTotal !== null &&
            (data.totalCount !== prevTotal ||
              nextLatestLogAt !== prevLatestLogAt ||
              nextFirstId !== prevFirstId);
          const zhNow = isActiveLocaleZh();
          showRefreshNotice(
            desktopText(zhNow, hasNewData ? "Updated" : "Up to date"),
            hasNewData ? "success" : "muted",
          );
        }
      } catch {
        if (isForce && !cancelled) {
          const remainingSpin = MIN_MANUAL_REFRESH_SPIN_MS - (Date.now() - startedAt);
          if (remainingSpin > 0) {
            await new Promise((resolve) => window.setTimeout(resolve, remainingSpin));
          }
          if (!cancelled) {
            showRefreshNotice(desktopText(isActiveLocaleZh(), "Refresh failed"), "error");
          }
        }
      }
      finish();
    };

    void load({ force: isManualRefresh });
    // Live-refresh only on page 1 while the dialog is open and visible; server mtime cache makes unchanged polls <0.1ms.
    const stop =
      page === 1
        ? subscribeVisibleInterval(() => void load({ silent: true }), DIALOG_LIVE_POLL_MS)
        : undefined;
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [appType, modelFilter, page, queryKey, range, refreshNonce, statusFilter]);

  const summary = snapshot?.summary;
  const successRate =
    summary && summary.totalRequests > 0
      ? ((summary.successRequests / summary.totalRequests) * 100).toFixed(1)
      : "–";

  const appFilterList = (() => {
    const base = new Set<string>(["codex", "agy"]);
    for (const candidate of snapshot?.availableApps ?? []) {
      base.add(candidate);
    }
    return ["all", ...Array.from(base)];
  })();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="local-ccswitch-logs-title"
      data-local-ccswitch-logs-dialog
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeDialog();
        }
      }}
    >
      <div
        style={{ height: "min(86vh, 780px)", width: "min(94vw, 1120px)" }}
        className="flex flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ActivityIcon className="size-4 text-desktop-accent" strokeWidth={1.75} aria-hidden />
            <h2 id="local-ccswitch-logs-title" className="text-sm font-semibold">
              {desktopText(isZh, "CC Switch usage logs")}
            </h2>
            {snapshot?.updatedAtMs ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                {desktopText(isZh, "Synced ")}
                {new Date(snapshot.updatedAtMs).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
            ) : null}
            {refreshNotice ? (
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 text-2xs",
                  refreshNotice.tone === "success"
                    ? "bg-success/15 text-success-foreground"
                    : refreshNotice.tone === "error"
                      ? "bg-error/15 text-error-foreground"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {refreshNotice.text}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRefreshNonce((n) => n + 1)}
              disabled={loading || manualRefreshing}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
            >
              <RefreshCwIcon
                className={cn("size-3.5", (loading || manualRefreshing) && "animate-spin")}
                strokeWidth={1.5}
              />
              <span>{desktopText(isZh, "Refresh")}</span>
            </button>
            <button
              type="button"
              aria-label={desktopText(isZh, "Close")}
              onClick={closeDialog}
              className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <XIcon className="size-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Filter bar */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/70 bg-muted/50 px-5 py-2.5">
          {/* Time range */}
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1 text-xs">
            <ClockIcon className="size-3.5 text-muted-foreground" strokeWidth={1.5} />
            <select
              aria-label={desktopText(isZh, "Time range")}
              value={range}
              onChange={(event) => {
                setRange(event.currentTarget.value as CcSwitchLogsRange);
                setPage(1);
              }}
              className="cursor-pointer bg-transparent pr-1 text-xs font-medium text-foreground outline-none"
            >
              {RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {desktopText(isZh, opt.textKey)}
                </option>
              ))}
            </select>
          </div>

          {/* App segmented filter */}
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5 text-xs">
            {appFilterList.map((candidate) => {
              const active = appType === candidate;
              return (
                <button
                  key={candidate}
                  type="button"
                  onClick={() => {
                    setAppType(candidate);
                    setModelFilter("");
                    setPage(1);
                  }}
                  className={cn(
                    "cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors",
                    active
                      ? "bg-foreground font-medium text-background"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {candidate === "all" ? desktopText(isZh, "All apps") : appDisplayLabel(candidate)}
                </button>
              );
            })}
          </div>

          {/* Model filter */}
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1 text-xs">
            <CpuIcon className="size-3.5 text-muted-foreground" strokeWidth={1.5} />
            <select
              aria-label={desktopText(isZh, "Model filter")}
              value={modelFilter}
              onChange={(event) => {
                setModelFilter(event.currentTarget.value);
                setPage(1);
              }}
              className="max-w-52 cursor-pointer truncate bg-transparent pr-1 text-xs text-foreground outline-none"
            >
              <option value="">{desktopText(isZh, "All models")}</option>
              {(snapshot?.availableModels ?? []).map((modelName) => (
                <option key={modelName} value={modelName}>
                  {modelName}
                </option>
              ))}
            </select>
          </div>

          {/* Status filter */}
          <div className="ms-auto inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1 text-xs">
            <LayersIcon className="size-3.5 text-muted-foreground" strokeWidth={1.5} />
            <select
              aria-label={desktopText(isZh, "Status filter")}
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.currentTarget.value as CcSwitchLogsStatusFilter);
                setPage(1);
              }}
              className="cursor-pointer bg-transparent pr-1 text-xs text-foreground outline-none"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {desktopText(isZh, opt.textKey)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Summary KPI Strip (no cost fields) */}
        <div className="grid shrink-0 grid-cols-2 gap-2.5 border-b border-border/70 px-5 py-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="flex flex-col gap-0.5 rounded-lg border border-border/80 bg-card px-3 py-2">
            <span className="text-2xs text-muted-foreground">{desktopText(isZh, "Requests")}</span>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-base font-semibold">
                {summary ? summary.totalRequests.toLocaleString() : "–"}
              </span>
              {summary && summary.totalRequests > 0 ? (
                <span className="text-2xs text-success-foreground">{successRate}%</span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-col gap-0.5 rounded-lg border border-border/80 bg-card px-3 py-2">
            <span className="text-2xs text-muted-foreground">
              {desktopText(isZh, "Total tokens")}
            </span>
            <span className="text-base font-semibold tabular-nums">
              {summary ? formatCompactTokensCount(summary.totalTokens) : "–"}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-lg border border-border/80 bg-card px-3 py-2">
            <span className="text-2xs text-muted-foreground">
              {desktopText(isZh, "Cache hit rate")}
            </span>
            <span className="text-base font-semibold tabular-nums">
              {summary?.cacheHitRate != null ? `${summary.cacheHitRate.toFixed(1)}%` : "–"}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-lg border border-border/80 bg-card px-3 py-2">
            <span className="text-2xs text-muted-foreground">
              {desktopText(isZh, "New in / Out")}
            </span>
            <span className="truncate text-sm font-semibold tabular-nums">
              {summary
                ? `${formatCompactTokensCount(summary.newInputTokens)} / ${formatCompactTokensCount(summary.outputTokens)}`
                : "–"}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-lg border border-border/80 bg-card px-3 py-2">
            <span className="text-2xs text-muted-foreground">{desktopText(isZh, "Avg speed")}</span>
            <span className="text-sm font-semibold tabular-nums">
              {summary?.avgTokensPerSecond != null
                ? formatCcSwitchRate(summary.avgTokensPerSecond)
                : "–"}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-lg border border-border/80 bg-card px-3 py-2">
            <span className="text-2xs text-muted-foreground">
              {desktopText(isZh, "Median TTFT")}
            </span>
            <span className="text-sm font-semibold tabular-nums">
              {summary?.medianFirstTokenMs != null
                ? formatCcSwitchTtft(summary.medianFirstTokenMs)
                : "–"}
            </span>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 pt-2">
          <div className="flex items-center gap-4">
            {(
              [
                {
                  id: "logs" as const,
                  label: desktopText(isZh, "Request logs"),
                  count: snapshot?.totalCount ?? 0,
                },
                {
                  id: "apps" as const,
                  label: desktopText(isZh, "Apps"),
                  count: snapshot?.apps.length ?? 0,
                },
                {
                  id: "models" as const,
                  label: desktopText(isZh, "Models"),
                  count: snapshot?.models.length ?? 0,
                },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "relative inline-flex cursor-pointer items-center gap-1.5 pb-2 text-xs transition-colors",
                    active
                      ? "border-b-2 border-desktop-accent font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  <span className="rounded-full bg-muted px-1.5 py-px text-2xs text-muted-foreground tabular-nums">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Table content */}
        <div className="min-h-0 flex-1 overflow-auto px-5 py-2">
          {snapshot && !snapshot.available ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
              <p>
                {desktopText(
                  isZh,
                  "Local CC Switch database (~/.cc-switch/cc-switch.db) not found.",
                )}
              </p>
            </div>
          ) : activeTab === "logs" ? (
            <table className="w-full border-collapse text-left text-xs tabular-nums">
              <thead className="sticky top-0 z-10 bg-popover text-2xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="py-2 pr-3 font-medium whitespace-nowrap">
                    {desktopText(isZh, "Time")}
                  </th>
                  <th className="py-2 pr-3 font-medium whitespace-nowrap">
                    {desktopText(isZh, "App")}
                  </th>
                  <th className="py-2 pr-3 font-medium">{desktopText(isZh, "Model")}</th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "New in")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Out")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Cached")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Hit rate")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Speed")}
                  </th>
                  <th className="py-2 pl-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "TTFT")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(snapshot?.logs ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-xs text-muted-foreground">
                      {loading
                        ? desktopText(isZh, "Loading...")
                        : desktopText(isZh, "No request logs match the current filters")}
                    </td>
                  </tr>
                ) : (
                  (snapshot?.logs ?? []).map((row) => {
                    const isError =
                      row.statusCode !== null && (row.statusCode < 200 || row.statusCode >= 300);
                    return (
                      <tr
                        key={row.requestId}
                        className="border-b border-border/50 transition-colors hover:bg-accent/50"
                      >
                        <td className="py-2 pr-3 text-muted-foreground whitespace-nowrap">
                          {formatLogTimestamp(row.createdAtMs)}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          <span
                            className={cn(
                              "inline-flex items-center rounded px-1.5 py-0.5 text-2xs font-medium",
                              appBadgeColor(row.appType),
                            )}
                          >
                            {appDisplayLabel(row.appType)}
                          </span>
                        </td>
                        <td className="max-w-64 py-2 pr-3">
                          <div className="flex items-center gap-1.5">
                            <Tooltip>
                              <TooltipTrigger
                                render={<span className="truncate font-mono text-xs" />}
                              >
                                {row.model}
                              </TooltipTrigger>
                              <TooltipPopup>{row.model}</TooltipPopup>
                            </Tooltip>
                            {isError ? (
                              <span className="shrink-0 rounded bg-error/15 px-1 py-px text-3xs font-medium text-error-foreground">
                                {row.statusCode}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 text-right whitespace-nowrap">
                          {formatExactOrCompact(row.newInputTokens)}
                        </td>
                        <td className="py-2 px-2.5 text-right whitespace-nowrap">
                          {formatExactOrCompact(row.outputTokens)}
                        </td>
                        <td className="py-2 px-2.5 text-right whitespace-nowrap">
                          {row.cacheReadTokens > 0
                            ? formatCompactTokensCount(row.cacheReadTokens)
                            : "–"}
                        </td>
                        <td className="py-2 px-2.5 text-right whitespace-nowrap">
                          {row.cacheHitRate !== null ? `${row.cacheHitRate.toFixed(1)}%` : "–"}
                        </td>
                        <td className="py-2 px-2.5 text-right whitespace-nowrap">
                          {row.tokensPerSecond !== null
                            ? formatCcSwitchRate(row.tokensPerSecond)
                            : "–"}
                        </td>
                        <td className="py-2 pl-2.5 text-right whitespace-nowrap">
                          {row.firstTokenMs !== null ? formatCcSwitchTtft(row.firstTokenMs) : "–"}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : activeTab === "apps" ? (
            <table className="w-full border-collapse text-left text-xs tabular-nums">
              <thead className="sticky top-0 z-10 bg-popover text-2xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="py-2 pr-3 font-medium">{desktopText(isZh, "App")}</th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Reqs")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Success")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Tokens")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "New in")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Out")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Cached")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Hit rate")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Avg speed")}
                  </th>
                  <th className="py-2 pl-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "TTFT")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(snapshot?.apps ?? []).map((entry) => (
                  <tr
                    key={entry.appType}
                    className="border-b border-border/50 transition-colors hover:bg-accent/50"
                  >
                    <td className="py-2.5 pr-3">
                      <span
                        className={cn(
                          "inline-flex items-center rounded px-2 py-0.5 text-2xs font-medium",
                          appBadgeColor(entry.appType),
                        )}
                      >
                        {appDisplayLabel(entry.appType)}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-medium">
                      {entry.requests.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">{entry.successRate.toFixed(1)}%</td>
                    <td className="py-2.5 px-2.5 text-right font-medium">
                      {formatCompactTokensCount(entry.totalTokens)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {formatCompactTokensCount(entry.newInputTokens)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {formatCompactTokensCount(entry.outputTokens)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {formatCompactTokensCount(entry.cacheReadTokens)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {entry.cacheHitRate !== null ? `${entry.cacheHitRate.toFixed(1)}%` : "–"}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {entry.avgTokensPerSecond !== null
                        ? formatCcSwitchRate(entry.avgTokensPerSecond)
                        : "–"}
                    </td>
                    <td className="py-2.5 pl-2.5 text-right">
                      {entry.medianFirstTokenMs !== null
                        ? formatCcSwitchTtft(entry.medianFirstTokenMs)
                        : "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full border-collapse text-left text-xs tabular-nums">
              <thead className="sticky top-0 z-10 bg-popover text-2xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="py-2 pr-3 font-medium">{desktopText(isZh, "Model")}</th>
                  <th className="py-2 pr-3 font-medium">{desktopText(isZh, "App")}</th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Reqs")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Success")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Tokens")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "New in")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Out")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Hit rate")}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "Avg speed")}
                  </th>
                  <th className="py-2 pl-2.5 text-right font-medium whitespace-nowrap">
                    {desktopText(isZh, "TTFT")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(snapshot?.models ?? []).map((entry) => (
                  <tr
                    key={entry.model}
                    className="border-b border-border/50 transition-colors hover:bg-accent/50"
                  >
                    <td className="max-w-64 py-2.5 pr-3">
                      <Tooltip>
                        <TooltipTrigger
                          render={<span className="block truncate font-mono text-xs" />}
                        >
                          {entry.model}
                        </TooltipTrigger>
                        <TooltipPopup>{entry.model}</TooltipPopup>
                      </Tooltip>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex flex-wrap gap-1">
                        {entry.appTypes.map((a) => (
                          <span
                            key={a}
                            className={cn(
                              "inline-flex items-center rounded px-1.5 py-0.5 text-3xs font-medium",
                              appBadgeColor(a),
                            )}
                          >
                            {appDisplayLabel(a)}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-medium">
                      {entry.requests.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">{entry.successRate.toFixed(1)}%</td>
                    <td className="py-2.5 px-2.5 text-right font-medium">
                      {formatCompactTokensCount(entry.totalTokens)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {formatCompactTokensCount(entry.newInputTokens)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {formatCompactTokensCount(entry.outputTokens)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {entry.cacheHitRate !== null ? `${entry.cacheHitRate.toFixed(1)}%` : "–"}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {entry.avgTokensPerSecond !== null
                        ? formatCcSwitchRate(entry.avgTokensPerSecond)
                        : "–"}
                    </td>
                    <td className="py-2.5 pl-2.5 text-right">
                      {entry.medianFirstTokenMs !== null
                        ? formatCcSwitchTtft(entry.medianFirstTokenMs)
                        : "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer / Pagination */}
        {activeTab === "logs" && snapshot && snapshot.totalCount > 0 ? (
          <div className="flex shrink-0 items-center justify-between border-t border-border px-5 py-2.5 text-xs text-muted-foreground tabular-nums">
            <span>
              {desktopText(
                isZh,
                "{value} request logs (excluding cost breakdown)",
                snapshot.totalCount.toLocaleString(),
              )}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={snapshot.page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-border bg-background px-2 text-xs transition-colors hover:bg-accent disabled:cursor-default disabled:opacity-40"
              >
                <ChevronLeftIcon className="size-3.5" strokeWidth={1.5} />
                <span>{desktopText(isZh, "Prev")}</span>
              </button>
              <span>
                {snapshot.page} / {snapshot.totalPages}
              </span>
              <button
                type="button"
                disabled={snapshot.page >= snapshot.totalPages || loading}
                onClick={() => setPage((p) => Math.min(snapshot.totalPages, p + 1))}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-border bg-background px-2 text-xs transition-colors hover:bg-accent disabled:cursor-default disabled:opacity-40"
              >
                <span>{desktopText(isZh, "Next")}</span>
                <ChevronRightIcon className="size-3.5" strokeWidth={1.5} />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
