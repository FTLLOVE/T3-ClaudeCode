import { desktopText } from "~/localCustomI18n";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { ServerProvider } from "@t3tools/contracts";
import { useLocale } from "gt-react";
import { AlertTriangleIcon, GaugeIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { isZhLocale } from "../../localCustomI18n";
import {
  formatSpeedDuration,
  formatTokensPerSecond,
  type LocalComposerTurnSpeed,
} from "./localComposerSpeed";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  useLocalCcSwitchMetrics,
  type LocalCcSwitchLatestRequest,
  type LocalCcSwitchMetricsSnapshot,
  type LocalCcSwitchTimeRange,
} from "./useLocalCcSwitchMetrics";

const RANGE_STORAGE_KEY = "t3code:local-ccswitch-range";

function readStoredRange(): LocalCcSwitchTimeRange {
  if (typeof window === "undefined") return "today";
  try {
    const raw = window.localStorage.getItem(RANGE_STORAGE_KEY);
    if (raw === "session" || raw === "today" || raw === "7d") return raw;
  } catch {}
  return "today";
}

function writeStoredRange(range: LocalCcSwitchTimeRange): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RANGE_STORAGE_KEY, range);
  } catch {}
}

export function formatCompactTokensCount(tokens: number): string {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(tokens >= 10_000_000 ? 1 : 2)}M`;
  }
  if (tokens >= 1_000) {
    return `${(tokens / 1_000).toFixed(tokens >= 100_000 ? 0 : 1)}K`;
  }
  return tokens.toLocaleString();
}

export function formatCcSwitchRate(tokensPerSecond: number): string {
  return `≈${Math.round(tokensPerSecond)} tok/s`;
}

export function formatCcSwitchTtft(firstTokenMs: number): string {
  if (firstTokenMs < 1_000) return `${Math.round(firstTokenMs)}ms`;
  return `≈${(firstTokenMs / 1_000).toFixed(1)}s`;
}

function formatClockTime(epochMs: number): string {
  const date = new Date(epochMs);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function ccSwitchAppScopeLabel(scopeAppType: string, isZh = true): string {
  if (scopeAppType === "agy") return "Antigravity";
  if (scopeAppType === "codex") return "Codex";
  if (scopeAppType === "claude") return "Claude";
  return desktopText(isZh, "All");
}

export function evaluateLatestRequestHealth(latest: LocalCcSwitchLatestRequest | null): {
  readonly isSlowTtft: boolean;
  readonly isCacheMiss: boolean;
  readonly hasWarning: boolean;
} {
  if (!latest) return { isSlowTtft: false, isCacheMiss: false, hasWarning: false };
  const totalInput = latest.newInputTokens + latest.cacheReadTokens + latest.cacheCreationTokens;
  const isCacheMiss =
    totalInput >= 40_000 && latest.cacheHitRate !== null && latest.cacheHitRate < 50;
  const isSlowTtft = latest.firstTokenMs !== null && latest.firstTokenMs >= 30_000;
  return {
    isSlowTtft,
    isCacheMiss,
    hasWarning: isSlowTtft || isCacheMiss,
  };
}

function rangeShortLabel(range: LocalCcSwitchTimeRange | undefined, isZh: boolean): string {
  if (range === "session") return desktopText(isZh, "Session");
  if (range === "7d") return desktopText(isZh, "7d");
  return desktopText(isZh, "Today");
}

export function LocalCcSwitchStatsCard({
  snapshot,
  locale,
  variant,
  onCompact,
  onOpenDetails,
}: {
  readonly snapshot: LocalCcSwitchMetricsSnapshot;
  readonly locale: string;
  readonly variant: "tooltip" | "docked" | "popover";
  readonly onCompact?: (() => void) | null;
  readonly onOpenDetails?: (() => void) | null;
}) {
  const latest = snapshot.latest;
  if (!latest) return null;
  const isZh = isZhLocale(locale);

  const effectiveSpeed = latest.tokensPerSecond ?? latest.fallbackSpeedTokPerSec;
  const speedText = effectiveSpeed !== null ? formatCcSwitchRate(effectiveSpeed) : null;
  const effectiveTtft = latest.firstTokenMs ?? latest.fallbackFirstTokenMs ?? null;
  const ttftText = effectiveTtft !== null ? formatCcSwitchTtft(effectiveTtft) : null;
  const ttftIsFallback = latest.firstTokenMs === null && effectiveTtft !== null;
  const health = evaluateLatestRequestHealth(latest);
  const activeRange = snapshot.today?.range ?? "today";
  const rangeLabel = rangeShortLabel(activeRange, isZh);

  if (variant === "popover") {
    return (
      <div
        data-thread-details-speed-summary="popover"
        className="flex flex-col gap-1.5 px-2.5 pb-0.5 text-xs leading-snug tabular-nums"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-foreground">
          <span className="inline-flex items-center gap-1">
            <GaugeIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="font-medium">{speedText ?? "–"}</span>
          </span>
          <span className="text-muted-foreground">
            {desktopText(isZh, "TTFT ")}
            <span
              className={cn(
                "font-medium",
                health.isSlowTtft ? "text-warning-foreground" : "text-foreground",
              )}
            >
              {ttftText ?? "–"}
            </span>
          </span>
          {latest.cacheHitRate !== null ? (
            <span className="text-muted-foreground">
              {desktopText(isZh, "Cache ")}
              <span
                className={cn(
                  "font-medium",
                  health.isCacheMiss ? "text-warning-foreground" : "text-foreground",
                )}
              >
                {latest.cacheHitRate.toFixed(1)}%
              </span>
            </span>
          ) : null}
        </div>
        {snapshot.today ? (
          <div className="text-xs text-muted-foreground">
            {isZh
              ? `${rangeLabel} ${snapshot.today.totalRequests.toLocaleString(locale)} 次 · ${formatCompactTokensCount(snapshot.today.totalTokens)}${snapshot.today.cacheHitRate !== null ? ` · 命中 ${snapshot.today.cacheHitRate.toFixed(1)}%` : ""}`
              : `${rangeLabel}: ${snapshot.today.totalRequests.toLocaleString(locale)} ${snapshot.today.totalRequests === 1 ? "req" : "reqs"} · ${formatCompactTokensCount(snapshot.today.totalTokens)}${snapshot.today.cacheHitRate !== null ? ` · cache ${snapshot.today.cacheHitRate.toFixed(1)}%` : ""}`}
          </div>
        ) : null}
      </div>
    );
  }

  const isDocked = variant === "docked";

  if (isDocked) {
    return (
      <div
        data-local-ccswitch-stats-card="docked"
        className="@container/details-stats flex min-w-0 flex-col gap-2.5 px-2.5 pb-1 text-2xs leading-snug text-foreground tabular-nums"
      >
        {/* Section 1: Latest request card */}
        <div className="flex flex-col gap-1.5 rounded-md border border-border/65 bg-muted/35 p-2.5">
          <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
            <span className="shrink-0">
              {desktopText(isZh, "Latest")} · {formatClockTime(latest.createdAtMs)}
            </span>
            <Tooltip>
              <TooltipTrigger
                render={<span className="min-w-0 truncate font-mono text-foreground/80" />}
              >
                {latest.model}
              </TooltipTrigger>
              <TooltipPopup>{latest.model}</TooltipPopup>
            </Tooltip>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="flex min-w-0 flex-col">
              <span className="text-3xs text-muted-foreground">{desktopText(isZh, "Speed")}</span>
              <span className="truncate text-xs font-semibold text-foreground">
                {latest.tokensPerSecond !== null
                  ? formatCcSwitchRate(latest.tokensPerSecond)
                  : speedText
                    ? `${speedText}`
                    : "–"}
              </span>
            </div>
            <div className="flex min-w-0 flex-col">
              <span className="text-3xs text-muted-foreground">{desktopText(isZh, "TTFT")}</span>
              <span
                className={cn(
                  "truncate text-xs font-semibold",
                  health.isSlowTtft ? "text-warning-foreground" : "text-foreground",
                )}
              >
                {ttftText ?? "–"}
              </span>
            </div>
            <div className="flex min-w-0 flex-col">
              <span className="text-3xs text-muted-foreground">
                {desktopText(isZh, "Cache hit")}
              </span>
              <span
                className={cn(
                  "truncate text-xs font-semibold",
                  health.isCacheMiss ? "text-warning-foreground" : "text-foreground",
                )}
              >
                {latest.cacheHitRate !== null ? `${latest.cacheHitRate.toFixed(1)}%` : "–"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border/50 pt-1.5 text-3xs text-muted-foreground">
            <span>
              {desktopText(isZh, "In")} {latest.newInputTokens.toLocaleString(locale)}
            </span>
            <span>·</span>
            <span>
              {desktopText(isZh, "Out")} {latest.outputTokens.toLocaleString(locale)}
            </span>
            {latest.cacheReadTokens > 0 ? (
              <>
                <span>·</span>
                <span>
                  {desktopText(isZh, "Cached")} {formatCompactTokensCount(latest.cacheReadTokens)}
                </span>
              </>
            ) : null}
          </div>
          {health.hasWarning ? (
            <div
              data-local-ccswitch-health-warning
              className="mt-0.5 flex items-center justify-between gap-2 rounded border border-warning/40 bg-warning-surface/60 px-2 py-1 text-3xs text-warning-foreground"
            >
              <span className="inline-flex min-w-0 items-center gap-1">
                <AlertTriangleIcon aria-hidden className="size-3 shrink-0" />
                <span className="truncate">
                  {health.isCacheMiss
                    ? desktopText(isZh, "Low cache hit rate")
                    : desktopText(isZh, "High TTFT latency")}
                </span>
              </span>
              {onCompact ? (
                <button
                  type="button"
                  onClick={onCompact}
                  className="shrink-0 cursor-pointer rounded bg-warning/20 px-1.5 py-0.5 font-medium transition-colors hover:bg-warning/30"
                >
                  {desktopText(isZh, "Compact /compact")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Section 2: Range summary (3 uniform mini cards) */}
        {snapshot.today ? (
          <div className="grid grid-cols-3 gap-1.5">
            <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-border/60 bg-background/60 px-2 py-1.5">
              <span className="truncate text-3xs text-muted-foreground">
                {rangeLabel + desktopText(isZh, " reqs")}
              </span>
              <span className="truncate text-xs font-semibold text-foreground">
                {snapshot.today.totalRequests.toLocaleString(locale)}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-border/60 bg-background/60 px-2 py-1.5">
              <span className="truncate text-3xs text-muted-foreground">
                {desktopText(isZh, "Total tokens")}
              </span>
              <span className="truncate text-xs font-semibold text-foreground">
                {formatCompactTokensCount(snapshot.today.totalTokens)}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-border/60 bg-background/60 px-2 py-1.5">
              <span className="truncate text-3xs text-muted-foreground">
                {desktopText(isZh, "Cache hit")}
              </span>
              <span className="truncate text-xs font-semibold text-foreground">
                {snapshot.today.cacheHitRate !== null
                  ? `${snapshot.today.cacheHitRate.toFixed(1)}%`
                  : "–"}
              </span>
            </div>
          </div>
        ) : null}

        {/* Section 3: Models breakdown – adaptive: stacked 2-line cards when narrow (<380px), 5-col table when wide (>=380px) */}
        {snapshot.models.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
              <span>{desktopText(isZh, "Models ({value})", rangeLabel)}</span>
              {snapshot.today ? (
                <span>{ccSwitchAppScopeLabel(snapshot.today.scopeAppType, isZh)}</span>
              ) : null}
            </div>

            {/* Compact responsive cards for narrow dock widths (< 380px): zero horizontal clipping */}
            <div
              data-local-ccswitch-model-cards
              className="flex flex-col gap-1.5 @min-[380px]/details-stats:hidden"
            >
              {snapshot.models.slice(0, 4).map((entry) => (
                <div
                  key={entry.model}
                  className="flex flex-col gap-1 rounded-md border border-border/55 bg-background/55 px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span className="min-w-0 truncate font-mono text-2xs font-medium text-foreground" />
                        }
                      >
                        {entry.model}
                      </TooltipTrigger>
                      <TooltipPopup>{entry.model}</TooltipPopup>
                    </Tooltip>
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      {isZh
                        ? `${entry.requests} 次 · ${formatCompactTokensCount(entry.totalTokens)}`
                        : `${entry.requests} ${entry.requests === 1 ? "req" : "reqs"} · ${formatCompactTokensCount(entry.totalTokens)}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
                    <span>
                      {desktopText(isZh, "Speed ")}
                      <span className="font-medium text-foreground/90">
                        {entry.tokensPerSecond !== null
                          ? formatCcSwitchRate(entry.tokensPerSecond)
                          : "–"}
                      </span>
                    </span>
                    <span>
                      {desktopText(isZh, "TTFT ")}
                      <span className="font-medium text-foreground/90">
                        {entry.firstTokenMs !== null ? formatCcSwitchTtft(entry.firstTokenMs) : "–"}
                      </span>
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Full 5-column aligned table when user drags the dock wider (>= 380px) */}
            <div className="hidden overflow-x-auto rounded-md border border-border/55 bg-background/55 px-2.5 py-1.5 @min-[380px]/details-stats:block">
              <table
                data-local-ccswitch-model-table
                className="w-full border-collapse tabular-nums"
              >
                <thead>
                  <tr className="text-3xs text-muted-foreground">
                    <th className="pb-1 pr-2 text-left font-normal">
                      {desktopText(isZh, "Model")}
                    </th>
                    <th className="pb-1 pl-2 text-right font-normal whitespace-nowrap">
                      {desktopText(isZh, "Reqs")}
                    </th>
                    <th className="pb-1 pl-2 text-right font-normal whitespace-nowrap">
                      {desktopText(isZh, "Tokens")}
                    </th>
                    <th className="pb-1 pl-2 text-right font-normal whitespace-nowrap">
                      {desktopText(isZh, "Speed")}
                    </th>
                    <th className="pb-1 pl-2 text-right font-normal whitespace-nowrap">
                      {desktopText(isZh, "TTFT")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.models.slice(0, 4).map((entry) => (
                    <tr key={entry.model} className="text-2xs leading-normal">
                      <td className="py-0.5 pr-2">
                        <Tooltip>
                          <TooltipTrigger
                            render={<span className="block max-w-[11rem] truncate font-mono" />}
                          >
                            {entry.model}
                          </TooltipTrigger>
                          <TooltipPopup>{entry.model}</TooltipPopup>
                        </Tooltip>
                      </td>
                      <td className="py-0.5 pl-2 text-right whitespace-nowrap">{entry.requests}</td>
                      <td className="py-0.5 pl-2 text-right whitespace-nowrap">
                        {formatCompactTokensCount(entry.totalTokens)}
                      </td>
                      <td className="py-0.5 pl-2 text-right whitespace-nowrap">
                        {entry.tokensPerSecond !== null
                          ? formatCcSwitchRate(entry.tokensPerSecond)
                          : "–"}
                      </td>
                      <td className="py-0.5 pl-2 text-right whitespace-nowrap">
                        {entry.firstTokenMs !== null ? formatCcSwitchTtft(entry.firstTokenMs) : "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const dividerClass = "border-current/15";
  const mutedClass = "opacity-70";
  const subtleClass = "opacity-75";

  return (
    <div
      data-local-ccswitch-stats-card={variant}
      className="flex min-w-[20.5rem] flex-col gap-2 py-0.5 text-2xs leading-snug tabular-nums"
    >
      {/* Section 1: Latest request */}
      <div className="flex flex-col gap-0.5">
        <div className={cn("flex items-center justify-between gap-2 text-3xs", mutedClass)}>
          <span className="shrink-0">
            {desktopText(isZh, "Latest")} · {formatClockTime(latest.createdAtMs)}
          </span>
          <div className="flex min-w-0 items-center gap-1.5">
            <Tooltip>
              <TooltipTrigger render={<span className="max-w-36 truncate font-mono" />}>
                {latest.model}
              </TooltipTrigger>
              <TooltipPopup>{latest.model}</TooltipPopup>
            </Tooltip>
            {onOpenDetails ? (
              <button
                type="button"
                data-local-ccswitch-open-details
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenDetails();
                }}
                className="shrink-0 cursor-pointer rounded bg-foreground/10 px-1.5 py-0.5 text-3xs font-medium text-foreground opacity-100 transition-colors hover:bg-foreground/18"
              >
                {desktopText(isZh, "Logs")}
              </button>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span>
            {desktopText(isZh, "Speed ")}
            <strong className="font-medium">
              {latest.tokensPerSecond !== null
                ? formatCcSwitchRate(latest.tokensPerSecond)
                : speedText
                  ? `${speedText} ${desktopText(isZh, "(prev)")}`
                  : "–"}
            </strong>
          </span>
          <span>
            {desktopText(isZh, "TTFT ")}
            <strong className={cn("font-medium", health.isSlowTtft && "text-warning")}>
              {ttftText
                ? ttftIsFallback
                  ? `${ttftText} ${desktopText(isZh, "(prev)")}`
                  : ttftText
                : "–"}
            </strong>
          </span>
          {latest.cacheHitRate !== null ? (
            <span>
              {desktopText(isZh, "Cache hit ")}
              <strong className={cn("font-medium", health.isCacheMiss && "text-warning")}>
                {latest.cacheHitRate.toFixed(1)}%
              </strong>
            </span>
          ) : null}
        </div>
        <div className={cn("text-3xs", subtleClass)}>
          {desktopText(isZh, "New input ") +
            latest.newInputTokens.toLocaleString(locale) +
            desktopText(isZh, " · Output ") +
            latest.outputTokens.toLocaleString(locale) +
            (latest.cacheReadTokens > 0
              ? desktopText(isZh, " · Cached ") + formatCompactTokensCount(latest.cacheReadTokens)
              : "")}
        </div>
        {health.hasWarning ? (
          <div className="mt-0.5 text-3xs text-warning">
            {health.isCacheMiss
              ? desktopText(isZh, "⚠️ Low cache hit rate; consider running /compact")
              : desktopText(isZh, "⚠️ High TTFT latency; consider running /compact")}
          </div>
        ) : null}
      </div>

      {/* Section 2: Today summary (3-column KPI) */}
      {snapshot.today ? (
        <div className={cn("grid grid-cols-3 gap-x-4 border-t pt-1.5", dividerClass)}>
          <div className="flex min-w-0 flex-col">
            <span className={cn("truncate text-3xs", mutedClass)}>
              {desktopText(
                isZh,
                "Requests ({value})",
                ccSwitchAppScopeLabel(snapshot.today.scopeAppType, isZh),
              )}
            </span>
            <span className="text-xs font-semibold">
              {snapshot.today.totalRequests.toLocaleString(locale)}
            </span>
          </div>
          <div className="flex min-w-0 flex-col">
            <span className={cn("truncate text-3xs", mutedClass)}>
              {desktopText(isZh, "Total tokens")}
            </span>
            <span className="text-xs font-semibold">
              {formatCompactTokensCount(snapshot.today.totalTokens)}
            </span>
          </div>
          <div className="flex min-w-0 flex-col">
            <span className={cn("truncate text-3xs", mutedClass)}>
              {desktopText(isZh, "Cache hit rate")}
            </span>
            <span className="text-xs font-semibold">
              {snapshot.today.cacheHitRate !== null
                ? `${snapshot.today.cacheHitRate.toFixed(1)}%`
                : "–"}
            </span>
          </div>
        </div>
      ) : null}

      {/* Section 3: Per-model breakdown (semantic <table> for exact column alignment) */}
      {snapshot.models.length > 0 ? (
        <div className={cn("border-t pt-1.5", dividerClass)}>
          <table data-local-ccswitch-model-table className="w-full border-collapse tabular-nums">
            <thead>
              <tr className="text-3xs opacity-65">
                <th className="pb-1 pr-2 text-left font-normal">
                  {desktopText(isZh, "Models ({value})", rangeLabel)}
                </th>
                <th className="pb-1 pl-2 text-right font-normal whitespace-nowrap">
                  {desktopText(isZh, "Reqs")}
                </th>
                <th className="pb-1 pl-2 text-right font-normal whitespace-nowrap">
                  {desktopText(isZh, "Tokens")}
                </th>
                <th className="pb-1 pl-2 text-right font-normal whitespace-nowrap">
                  {desktopText(isZh, "Speed")}
                </th>
                <th className="pb-1 pl-2 text-right font-normal whitespace-nowrap">
                  {desktopText(isZh, "TTFT")}
                </th>
              </tr>
            </thead>
            <tbody>
              {snapshot.models.slice(0, 4).map((entry) => (
                <tr key={entry.model} className="text-2xs leading-normal">
                  <td className="py-0.5 pr-2">
                    <Tooltip>
                      <TooltipTrigger
                        render={<span className="block max-w-[9.5rem] truncate font-mono" />}
                      >
                        {entry.model}
                      </TooltipTrigger>
                      <TooltipPopup>{entry.model}</TooltipPopup>
                    </Tooltip>
                  </td>
                  <td className="py-0.5 pl-2 text-right whitespace-nowrap">{entry.requests}</td>
                  <td className="py-0.5 pl-2 text-right whitespace-nowrap">
                    {formatCompactTokensCount(entry.totalTokens)}
                  </td>
                  <td className="py-0.5 pl-2 text-right whitespace-nowrap">
                    {entry.tokensPerSecond !== null
                      ? formatCcSwitchRate(entry.tokensPerSecond)
                      : "–"}
                  </td>
                  <td className="py-0.5 pl-2 text-right whitespace-nowrap">
                    {entry.firstTokenMs !== null ? formatCcSwitchTtft(entry.firstTokenMs) : "–"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

const RANGE_OPTIONS: ReadonlyArray<LocalCcSwitchTimeRange> = ["session", "today", "7d"];

export function ThreadDetailsSpeed({
  selectedProvider,
  model,
  isRunning,
  turnSpeed,
  sessionId = null,
  onCompact = null,
  detailed,
}: {
  readonly selectedProvider: ServerProvider | null;
  readonly model: string;
  readonly isRunning: boolean;
  readonly turnSpeed: LocalComposerTurnSpeed | null;
  readonly sessionId?: string | null;
  readonly onCompact?: (() => void) | null;
  readonly detailed: boolean;
}) {
  const locale = useLocale();
  const isZh = isZhLocale(locale);
  const [range, setRange] = useState<LocalCcSwitchTimeRange>(() => readStoredRange());
  const { snapshot: ccSwitchMetrics } = useLocalCcSwitchMetrics({
    selectedProvider,
    model,
    isRunning,
    range,
    sessionId,
  });

  const handleSelectRange = (nextRange: LocalCcSwitchTimeRange) => {
    setRange(nextRange);
    writeStoredRange(nextRange);
  };

  const rangeActions = detailed ? (
    <div
      data-local-ccswitch-range-tabs
      role="group"
      aria-label={desktopText(isZh, "Stats time range")}
      className="inline-flex items-center rounded-md border border-border/60 bg-muted/40 p-0.5 text-3xs"
    >
      {RANGE_OPTIONS.map((value) => {
        const active = range === value;
        return (
          <button
            key={value}
            type="button"
            data-local-ccswitch-range-tab={value}
            aria-pressed={active}
            onClick={() => handleSelectRange(value)}
            className={cn(
              "cursor-pointer rounded-sm px-1.5 py-0.5 transition-colors",
              active
                ? "bg-background font-medium text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {rangeShortLabel(value, isZh)}
          </button>
        );
      })}
    </div>
  ) : undefined;

  const sectionTitle = desktopText(isZh, "Speed & stats");

  if (ccSwitchMetrics?.available && ccSwitchMetrics.latest) {
    return (
      <ThreadDetailsSection
        headingId="thread-details-speed-heading"
        title={sectionTitle}
        showHeading={detailed}
        actions={rangeActions}
      >
        <LocalCcSwitchStatsCard
          snapshot={ccSwitchMetrics}
          locale={locale}
          variant={detailed ? "docked" : "popover"}
          onCompact={onCompact}
        />
      </ThreadDetailsSection>
    );
  }

  if (!turnSpeed || (turnSpeed.tokensPerSecond === null && turnSpeed.ttftMs === null)) {
    return detailed ? (
      <ThreadDetailsSection
        headingId="thread-details-speed-heading"
        title={sectionTitle}
        actions={rangeActions}
      >
        <p className="px-2.5 text-xs text-muted-foreground">
          {range === "session"
            ? desktopText(isZh, "No stats for this session yet")
            : desktopText(isZh, "No stats for selected period")}
        </p>
      </ThreadDetailsSection>
    ) : null;
  }

  const speedText =
    turnSpeed.tokensPerSecond !== null
      ? `${turnSpeed.isEstimated ? "~" : ""}${formatTokensPerSecond(turnSpeed.tokensPerSecond)}`
      : null;
  const ttftText = turnSpeed.ttftMs !== null ? formatSpeedDuration(turnSpeed.ttftMs) : null;

  return (
    <ThreadDetailsSection
      headingId="thread-details-speed-heading"
      title={sectionTitle}
      showHeading={detailed}
      actions={rangeActions}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-2.5 pb-0.5 text-xs tabular-nums">
        <span className="inline-flex items-center gap-1 text-foreground">
          <GaugeIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="font-medium">{speedText ?? "–"}</span>
        </span>
        {ttftText ? (
          <span className="text-muted-foreground">
            {desktopText(isZh, "TTFT ")}
            <span className="font-medium text-foreground">{ttftText}</span>
          </span>
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}
