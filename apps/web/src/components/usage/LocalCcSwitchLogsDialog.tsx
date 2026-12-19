import {
  ActivityIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  LayersIcon,
  RefreshCwIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";

import { readDesktopPrimaryBearerToken } from "../../environments/primary/desktopAuth";
import { resolvePrimaryEnvironmentHttpUrl } from "../../environments/primary/target";
import { cn } from "../../lib/utils";
import { isActiveLocaleZh, useIsZhLocale } from "../../localCustomI18n";
import {
  formatCcSwitchRate,
  formatCcSwitchTtft,
  formatCompactTokensCount,
} from "../chat/LocalCcSwitchStatsView";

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

interface LocalCcSwitchLogsDialogState {
  readonly open: boolean;
  readonly initialAppType: string;
  readonly openDialog: (appType?: string) => void;
  readonly closeDialog: () => void;
}

export const useLocalCcSwitchLogsDialogStore = create<LocalCcSwitchLogsDialogState>((set) => ({
  open: false,
  initialAppType: "all",
  openDialog: (appType = "all") => set({ open: true, initialAppType: appType || "all" }),
  closeDialog: () => set({ open: false }),
}));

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
  if (lower === "gemini") return "Gemini";
  if (lower === "opencode") return "OpenCode";
  return appType;
}

function appBadgeColor(appType: string): string {
  const lower = appType.toLowerCase();
  if (lower === "agy" || lower === "antigravity") {
    return "bg-blue-500/12 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300";
  }
  if (lower === "codex") {
    return "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300";
  }
  if (lower === "claude") {
    return "bg-orange-500/12 text-orange-700 dark:bg-orange-400/15 dark:text-orange-300";
  }
  return "bg-black/6 text-[#5C5B57] dark:bg-white/10 dark:text-[#A8A8A8]";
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

const RANGE_OPTIONS: ReadonlyArray<{
  readonly value: CcSwitchLogsRange;
  readonly zh: string;
  readonly en: string;
}> = [
  { value: "today", zh: "今日", en: "Today" },
  { value: "24h", zh: "近 24 小时", en: "Last 24h" },
  { value: "7d", zh: "近 7 天", en: "Last 7d" },
  { value: "30d", zh: "近 30 天", en: "Last 30d" },
  { value: "all", zh: "全部时间", en: "All time" },
];

const STATUS_OPTIONS: ReadonlyArray<{
  readonly value: CcSwitchLogsStatusFilter;
  readonly zh: string;
  readonly en: string;
}> = [
  { value: "all", zh: "全部状态", en: "All status" },
  { value: "ok", zh: "成功 (2xx)", en: "Success (2xx)" },
  { value: "error", zh: "异常状态", en: "Errors" },
];

export function LocalCcSwitchLogsDialogHost() {
  const open = useLocalCcSwitchLogsDialogStore((s) => s.open);
  const initialAppType = useLocalCcSwitchLogsDialogStore((s) => s.initialAppType);
  if (!open) return null;
  return <LocalCcSwitchLogsDialog key={initialAppType} initialAppType={initialAppType} />;
}

const DIALOG_LIVE_POLL_MS = 5_000;
const MIN_MANUAL_REFRESH_SPIN_MS = 350;

function LocalCcSwitchLogsDialog({ initialAppType }: { readonly initialAppType: string }) {
  const isZh = useIsZhLocale();
  const closeDialog = useLocalCcSwitchLogsDialogStore((s) => s.closeDialog);
  const [range, setRange] = useState<CcSwitchLogsRange>("today");
  const [appType, setAppType] = useState<string>(initialAppType || "all");
  const [modelFilter, setModelFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<CcSwitchLogsStatusFilter>("all");
  const [activeTab, setActiveTab] = useState<CcSwitchLogsTab>("logs");
  const [page, setPage] = useState<number>(1);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [manualRefreshing, setManualRefreshing] = useState<boolean>(false);
  const [refreshNotice, setRefreshNotice] = useState<{
    readonly text: string;
    readonly tone: "muted" | "success" | "error";
  } | null>(null);
  const [snapshot, setSnapshot] = useState<CcSwitchLogsSnapshot | null>(null);
  const lastHandledRefreshNonceRef = useRef<number>(0);
  const snapshotRef = useRef<CcSwitchLogsSnapshot | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the toast timer on unmount
  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches logs on filter/refresh changes and drives loading/notice state
  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    const isManualRefresh = refreshNonce !== lastHandledRefreshNonceRef.current;
    lastHandledRefreshNonceRef.current = refreshNonce;
    setLoading(true);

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
      if (!options?.silent) setLoading(true);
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
        if (cancelled) return;
        if (!response.ok) {
          if (isForce) showRefreshNotice(isActiveLocaleZh() ? "刷新失败" : "Refresh failed", "error");
          return;
        }
        const data = (await response.json()) as CcSwitchLogsSnapshot;
        if (cancelled) return;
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
            hasNewData ? (zhNow ? "已更新" : "Updated") : zhNow ? "已是最新" : "Up to date",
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
            showRefreshNotice(isActiveLocaleZh() ? "刷新失败" : "Refresh failed", "error");
          }
        }
        // Keep previous snapshot on transient errors
      } finally {
        inFlight = false;
        if (!cancelled) {
          if (!options?.silent) setLoading(false);
          if (isForce) setManualRefreshing(false);
        }
      }
    };

    void load({ force: isManualRefresh });
    // Live-refresh only on page 1 while the dialog is open and visible; server mtime cache makes unchanged polls <0.1ms.
    const timer =
      page === 1
        ? window.setInterval(() => {
            void load({ silent: true });
          }, DIALOG_LIVE_POLL_MS)
        : null;
    const handleVisibility = () => {
      if (!document.hidden && page === 1) {
        void load({ silent: true });
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      if (timer !== null) window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [appType, modelFilter, page, range, refreshNonce, statusFilter]);

  const summary = snapshot?.summary;
  const successRate =
    summary && summary.totalRequests > 0
      ? ((summary.successRequests / summary.totalRequests) * 100).toFixed(1)
      : "—";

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
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1.5px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeDialog();
        }
      }}
    >
      <div className="flex h-[min(86vh,780px)] w-[min(94vw,1120px)] flex-col overflow-hidden rounded-[14px] border border-black/10 bg-white text-[#1a1a1a] shadow-[0_24px_60px_rgba(0,0,0,0.28)] dark:border-white/10 dark:bg-[#1e1e1e] dark:text-[#F1F2F2] dark:shadow-[0_24px_60px_rgba(0,0,0,0.62)]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-black/8 px-5 py-3.5 dark:border-white/8">
          <div className="flex items-center gap-2.5">
            <ActivityIcon
              className="size-4 text-[#D97757]"
              strokeWidth={1.75}
              aria-hidden
            />
            <h2 id="local-ccswitch-logs-title" className="text-[15px] font-semibold">
              {isZh ? "CC Switch 用量明细" : "CC Switch usage logs"}
            </h2>
            {snapshot?.updatedAtMs ? (
              <span className="text-[11.5px] text-[var(--sb-text-tertiary)] tabular-nums">
                {isZh ? "同步于 " : "Synced "}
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
                  "rounded px-1.5 py-0.5 text-[11px]",
                  refreshNotice.tone === "success"
                    ? "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
                    : refreshNotice.tone === "error"
                      ? "bg-red-500/12 text-red-600 dark:bg-red-400/15 dark:text-red-300"
                      : "bg-black/5 text-[var(--sb-text-tertiary)] dark:bg-white/8",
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
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] border border-black/10 bg-white px-2.5 text-[12px] text-[var(--sb-text-secondary)] transition-colors hover:bg-[var(--sb-hover-bg)] hover:text-[var(--sb-text)] disabled:opacity-50 dark:border-white/10 dark:bg-[#2a2a2a]"
            >
              <RefreshCwIcon
                className={cn("size-3.5", (loading || manualRefreshing) && "animate-spin")}
                strokeWidth={1.5}
              />
              <span>{isZh ? "刷新" : "Refresh"}</span>
            </button>
            <button
              type="button"
              aria-label={isZh ? "关闭" : "Close"}
              onClick={closeDialog}
              className="grid size-7 cursor-pointer place-items-center rounded-[7px] text-[var(--sb-text-secondary)] transition-colors hover:bg-[var(--sb-hover-bg)] hover:text-[var(--sb-text)]"
            >
              <XIcon className="size-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Filter bar */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-black/6 bg-[#f4f4f5]/80 px-5 py-2.5 dark:border-white/6 dark:bg-[#252525]/70">
          {/* Time range */}
          <div className="inline-flex items-center gap-1.5 rounded-[8px] border border-black/10 bg-white px-2 py-1 text-[12px] dark:border-white/10 dark:bg-[#2a2a2a]">
            <ClockIcon className="size-3.5 text-[var(--sb-text-tertiary)]" strokeWidth={1.5} />
            <select
              aria-label={isZh ? "时间范围" : "Time range"}
              value={range}
              onChange={(event) => {
                setRange(event.currentTarget.value as CcSwitchLogsRange);
                setPage(1);
              }}
              className="cursor-pointer bg-transparent pr-1 text-[12px] font-medium text-[var(--sb-text)] outline-none"
            >
              {RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {isZh ? opt.zh : opt.en}
                </option>
              ))}
            </select>
          </div>

          {/* App segmented filter */}
          <div className="inline-flex items-center gap-0.5 rounded-[8px] border border-black/10 bg-white p-0.5 text-[12px] dark:border-white/10 dark:bg-[#2a2a2a]">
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
                    "cursor-pointer rounded-[6px] px-2.5 py-1 text-[12px] transition-colors",
                    active
                      ? "bg-[#1a1a1a] font-medium text-white dark:bg-[#F1F2F2] dark:text-[#141413]"
                      : "text-[var(--sb-text-secondary)] hover:bg-[var(--sb-hover-bg)] hover:text-[var(--sb-text)]",
                  )}
                >
                  {candidate === "all"
                    ? isZh
                      ? "全部应用"
                      : "All apps"
                    : appDisplayLabel(candidate)}
                </button>
              );
            })}
          </div>

          {/* Model filter */}
          <div className="inline-flex items-center gap-1.5 rounded-[8px] border border-black/10 bg-white px-2 py-1 text-[12px] dark:border-white/10 dark:bg-[#2a2a2a]">
            <SparklesIcon className="size-3.5 text-[var(--sb-text-tertiary)]" strokeWidth={1.5} />
            <select
              aria-label={isZh ? "模型筛选" : "Model filter"}
              value={modelFilter}
              onChange={(event) => {
                setModelFilter(event.currentTarget.value);
                setPage(1);
              }}
              className="max-w-[200px] cursor-pointer truncate bg-transparent pr-1 text-[12px] text-[var(--sb-text)] outline-none"
            >
              <option value="">{isZh ? "全部模型" : "All models"}</option>
              {(snapshot?.availableModels ?? []).map((modelName) => (
                <option key={modelName} value={modelName}>
                  {modelName}
                </option>
              ))}
            </select>
          </div>

          {/* Status filter */}
          <div className="ms-auto inline-flex items-center gap-1.5 rounded-[8px] border border-black/10 bg-white px-2 py-1 text-[12px] dark:border-white/10 dark:bg-[#2a2a2a]">
            <LayersIcon className="size-3.5 text-[var(--sb-text-tertiary)]" strokeWidth={1.5} />
            <select
              aria-label={isZh ? "状态码筛选" : "Status filter"}
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.currentTarget.value as CcSwitchLogsStatusFilter);
                setPage(1);
              }}
              className="cursor-pointer bg-transparent pr-1 text-[12px] text-[var(--sb-text)] outline-none"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {isZh ? opt.zh : opt.en}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Summary KPI Strip (no cost fields) */}
        <div className="grid shrink-0 grid-cols-2 gap-2.5 border-b border-black/6 px-5 py-3 sm:grid-cols-3 lg:grid-cols-6 dark:border-white/6">
          <div className="flex flex-col gap-0.5 rounded-[9px] border border-black/7 bg-white px-3 py-2 dark:border-white/7 dark:bg-[#252525]">
            <span className="text-[11px] text-[var(--sb-text-tertiary)]">
              {isZh ? "总请求数" : "Requests"}
            </span>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-[16px] font-semibold">
                {summary ? summary.totalRequests.toLocaleString() : "—"}
              </span>
              {summary && summary.totalRequests > 0 ? (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  {successRate}%
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-col gap-0.5 rounded-[9px] border border-black/7 bg-white px-3 py-2 dark:border-white/7 dark:bg-[#252525]">
            <span className="text-[11px] text-[var(--sb-text-tertiary)]">
              {isZh ? "真实消耗" : "Total tokens"}
            </span>
            <span className="text-[16px] font-semibold tabular-nums">
              {summary ? formatCompactTokensCount(summary.totalTokens) : "—"}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-[9px] border border-black/7 bg-white px-3 py-2 dark:border-white/7 dark:bg-[#252525]">
            <span className="text-[11px] text-[var(--sb-text-tertiary)]">
              {isZh ? "缓存命中率" : "Cache hit rate"}
            </span>
            <span className="text-[16px] font-semibold tabular-nums">
              {summary?.cacheHitRate != null ? `${summary.cacheHitRate.toFixed(1)}%` : "—"}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-[9px] border border-black/7 bg-white px-3 py-2 dark:border-white/7 dark:bg-[#252525]">
            <span className="text-[11px] text-[var(--sb-text-tertiary)]">
              {isZh ? "新增输入 / 输出" : "New in / Out"}
            </span>
            <span className="truncate text-[13.5px] font-semibold tabular-nums">
              {summary
                ? `${formatCompactTokensCount(summary.newInputTokens)} / ${formatCompactTokensCount(summary.outputTokens)}`
                : "—"}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-[9px] border border-black/7 bg-white px-3 py-2 dark:border-white/7 dark:bg-[#252525]">
            <span className="text-[11px] text-[var(--sb-text-tertiary)]">
              {isZh ? "平均速度" : "Avg speed"}
            </span>
            <span className="text-[15px] font-semibold tabular-nums">
              {summary?.avgTokensPerSecond != null
                ? formatCcSwitchRate(summary.avgTokensPerSecond)
                : "—"}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-[9px] border border-black/7 bg-white px-3 py-2 dark:border-white/7 dark:bg-[#252525]">
            <span className="text-[11px] text-[var(--sb-text-tertiary)]">
              {isZh ? "首字中位数" : "Median TTFT"}
            </span>
            <span className="text-[15px] font-semibold tabular-nums">
              {summary?.medianFirstTokenMs != null
                ? formatCcSwitchTtft(summary.medianFirstTokenMs)
                : "—"}
            </span>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex shrink-0 items-center justify-between border-b border-black/8 px-5 pt-2 dark:border-white/8">
          <div className="flex items-center gap-4">
            {(
              [
                {
                  id: "logs" as const,
                  label: isZh ? "请求日志" : "Logs",
                  count: snapshot?.totalCount ?? 0,
                },
                {
                  id: "apps" as const,
                  label: isZh ? "应用" : "Apps",
                  count: snapshot?.apps.length ?? 0,
                },
                {
                  id: "models" as const,
                  label: isZh ? "模型" : "Models",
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
                    "relative inline-flex cursor-pointer items-center gap-1.5 pb-2 text-[13px] transition-colors",
                    active
                      ? "font-medium text-[var(--sb-text)] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#D97757] after:content-['']"
                      : "text-[var(--sb-text-secondary)] hover:text-[var(--sb-text)]",
                  )}
                >
                  <span>{tab.label}</span>
                  <span className="rounded-full bg-[var(--sb-count-bg)] px-1.5 py-px text-[11px] tabular-nums text-[var(--sb-count-text)]">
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
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-[13px] text-[var(--sb-text-tertiary)]">
              <p>
                {isZh
                  ? "未检测到本机 CC Switch 数据库（~/.cc-switch/cc-switch.db）。"
                  : "Local CC Switch database (~/.cc-switch/cc-switch.db) not found."}
              </p>
            </div>
          ) : activeTab === "logs" ? (
            <table className="w-full border-collapse text-left text-[12.5px] tabular-nums">
              <thead className="sticky top-0 z-[1] bg-white text-[11.5px] text-[var(--sb-text-tertiary)] dark:bg-[#1e1e1e]">
                <tr className="border-b border-black/8 dark:border-white/8">
                  <th className="py-2 pr-3 font-medium whitespace-nowrap">
                    {isZh ? "时间" : "Time"}
                  </th>
                  <th className="py-2 pr-3 font-medium whitespace-nowrap">
                    {isZh ? "应用" : "App"}
                  </th>
                  <th className="py-2 pr-3 font-medium">{isZh ? "模型" : "Model"}</th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "新增输入" : "New in"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "输出" : "Out"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "缓存命中" : "Cached"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "命中率" : "Hit rate"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "速度" : "Speed"}
                  </th>
                  <th className="py-2 pl-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "首字" : "TTFT"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(snapshot?.logs ?? []).length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="py-12 text-center text-[13px] text-[var(--sb-text-tertiary)]"
                    >
                      {loading
                        ? isZh
                          ? "加载中..."
                          : "Loading..."
                        : isZh
                          ? "当前筛选条件下暂无请求记录"
                          : "No request logs match the current filters"}
                    </td>
                  </tr>
                ) : (
                  (snapshot?.logs ?? []).map((row) => {
                    const isError =
                      row.statusCode !== null && (row.statusCode < 200 || row.statusCode >= 300);
                    return (
                      <tr
                        key={row.requestId}
                        className="border-b border-black/5 transition-colors hover:bg-[var(--sb-hover-bg)] dark:border-white/5"
                      >
                        <td className="py-2 pr-3 text-[var(--sb-text-secondary)] whitespace-nowrap">
                          {formatLogTimestamp(row.createdAtMs)}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          <span
                            className={cn(
                              "inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium",
                              appBadgeColor(row.appType),
                            )}
                          >
                            {appDisplayLabel(row.appType)}
                          </span>
                        </td>
                        <td className="max-w-[260px] py-2 pr-3">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-mono text-[12px]" title={row.model}>
                              {row.model}
                            </span>
                            {isError ? (
                              <span className="shrink-0 rounded bg-red-500/15 px-1 py-px text-[10px] font-medium text-red-600 dark:text-red-400">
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
                            : "—"}
                        </td>
                        <td className="py-2 px-2.5 text-right whitespace-nowrap">
                          {row.cacheHitRate !== null ? `${row.cacheHitRate.toFixed(1)}%` : "—"}
                        </td>
                        <td className="py-2 px-2.5 text-right whitespace-nowrap">
                          {row.tokensPerSecond !== null
                            ? formatCcSwitchRate(row.tokensPerSecond)
                            : "—"}
                        </td>
                        <td className="py-2 pl-2.5 text-right whitespace-nowrap">
                          {row.firstTokenMs !== null ? formatCcSwitchTtft(row.firstTokenMs) : "—"}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : activeTab === "apps" ? (
            <table className="w-full border-collapse text-left text-[12.5px] tabular-nums">
              <thead className="sticky top-0 z-[1] bg-white text-[11.5px] text-[var(--sb-text-tertiary)] dark:bg-[#1e1e1e]">
                <tr className="border-b border-black/8 dark:border-white/8">
                  <th className="py-2 pr-3 font-medium">{isZh ? "应用" : "App"}</th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "请求数" : "Reqs"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "成功率" : "Success"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "真实消耗" : "Tokens"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "新增输入" : "New in"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "输出" : "Out"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "缓存命中" : "Cached"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "命中率" : "Hit rate"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "平均速度" : "Avg speed"}
                  </th>
                  <th className="py-2 pl-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "首字" : "TTFT"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(snapshot?.apps ?? []).map((entry) => (
                  <tr
                    key={entry.appType}
                    className="border-b border-black/5 transition-colors hover:bg-[var(--sb-hover-bg)] dark:border-white/5"
                  >
                    <td className="py-2.5 pr-3">
                      <span
                        className={cn(
                          "inline-flex items-center rounded px-2 py-0.5 text-[11.5px] font-medium",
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
                      {entry.cacheHitRate !== null ? `${entry.cacheHitRate.toFixed(1)}%` : "—"}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {entry.avgTokensPerSecond !== null
                        ? formatCcSwitchRate(entry.avgTokensPerSecond)
                        : "—"}
                    </td>
                    <td className="py-2.5 pl-2.5 text-right">
                      {entry.medianFirstTokenMs !== null
                        ? formatCcSwitchTtft(entry.medianFirstTokenMs)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full border-collapse text-left text-[12.5px] tabular-nums">
              <thead className="sticky top-0 z-[1] bg-white text-[11.5px] text-[var(--sb-text-tertiary)] dark:bg-[#1e1e1e]">
                <tr className="border-b border-black/8 dark:border-white/8">
                  <th className="py-2 pr-3 font-medium">{isZh ? "模型" : "Model"}</th>
                  <th className="py-2 pr-3 font-medium">{isZh ? "应用" : "App"}</th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "请求数" : "Reqs"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "成功率" : "Success"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "真实消耗" : "Tokens"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "新增输入" : "New in"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "输出" : "Out"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "命中率" : "Hit rate"}
                  </th>
                  <th className="py-2 px-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "平均速度" : "Avg speed"}
                  </th>
                  <th className="py-2 pl-2.5 text-right font-medium whitespace-nowrap">
                    {isZh ? "首字" : "TTFT"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(snapshot?.models ?? []).map((entry) => (
                  <tr
                    key={entry.model}
                    className="border-b border-black/5 transition-colors hover:bg-[var(--sb-hover-bg)] dark:border-white/5"
                  >
                    <td className="max-w-[260px] py-2.5 pr-3">
                      <span className="block truncate font-mono text-[12px]" title={entry.model}>
                        {entry.model}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex flex-wrap gap-1">
                        {entry.appTypes.map((a) => (
                          <span
                            key={a}
                            className={cn(
                              "inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-medium",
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
                      {entry.cacheHitRate !== null ? `${entry.cacheHitRate.toFixed(1)}%` : "—"}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {entry.avgTokensPerSecond !== null
                        ? formatCcSwitchRate(entry.avgTokensPerSecond)
                        : "—"}
                    </td>
                    <td className="py-2.5 pl-2.5 text-right">
                      {entry.medianFirstTokenMs !== null
                        ? formatCcSwitchTtft(entry.medianFirstTokenMs)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer / Pagination */}
        {activeTab === "logs" && snapshot && snapshot.totalCount > 0 ? (
          <div className="flex shrink-0 items-center justify-between border-t border-black/8 px-5 py-2.5 text-[12px] text-[var(--sb-text-secondary)] tabular-nums dark:border-white/8">
            <span>
              {isZh
                ? `共 ${snapshot.totalCount.toLocaleString()} 条请求记录（不含成本明细）`
                : `${snapshot.totalCount.toLocaleString()} request logs (excluding cost breakdown)`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={snapshot.page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] border border-black/10 bg-white px-2 text-[12px] transition-colors hover:bg-[var(--sb-hover-bg)] disabled:cursor-default disabled:opacity-40 dark:border-white/10 dark:bg-[#2a2a2a]"
              >
                <ChevronLeftIcon className="size-3.5" strokeWidth={1.5} />
                <span>{isZh ? "上一页" : "Prev"}</span>
              </button>
              <span>
                {snapshot.page} / {snapshot.totalPages}
              </span>
              <button
                type="button"
                disabled={snapshot.page >= snapshot.totalPages || loading}
                onClick={() => setPage((p) => Math.min(snapshot.totalPages, p + 1))}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] border border-black/10 bg-white px-2 text-[12px] transition-colors hover:bg-[var(--sb-hover-bg)] disabled:cursor-default disabled:opacity-40 dark:border-white/10 dark:bg-[#2a2a2a]"
              >
                <span>{isZh ? "下一页" : "Next"}</span>
                <ChevronRightIcon className="size-3.5" strokeWidth={1.5} />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
