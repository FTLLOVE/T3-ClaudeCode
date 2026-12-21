import { desktopText } from "~/localCustomI18n";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type {
  EnvironmentId,
  ScopedThreadRef,
  ServerProvider,
  ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { remainingPercent } from "@t3tools/shared/usageLimits";
import { useGT, useLocale, useMessages } from "gt-react";
import { GaugeIcon, RefreshCwIcon, ScrollTextIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";

import { usePrimarySettings } from "../../hooks/useSettings";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { isZhLocale, localizeQuotaWindowLabel, useIsZhLocale } from "../../localCustomI18n";
import { useThreadProjection } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatChatTimestampTooltip } from "../../timestampFormat";
import { MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuItem, MenuSeparator } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useLocalCcSwitchLogsDialogStore } from "../usage/LocalCcSwitchLogsDialog";
import { LocalActiveContextPopover } from "./LocalActiveContextPopover";
import { resolveLocalComposerQuotaGroups } from "./localComposerQuotaGroups";
import {
  deriveLocalComposerTurnSpeed,
  formatSpeedDuration,
  formatTokensPerSecond,
  type LocalComposerTurnSpeed,
} from "./localComposerSpeed";
import {
  evaluateLatestRequestHealth,
  formatCcSwitchRate,
  formatCcSwitchTtft,
  LocalCcSwitchStatsCard,
} from "./LocalCcSwitchStatsView";
import { useLocalCcSwitchMetrics } from "./useLocalCcSwitchMetrics";

const QUOTA_RESET_REFRESH_COOLDOWN_MS = 60_000;
const POST_TURN_QUOTA_REFRESH_COOLDOWN_MS = 45_000;
const LIVE_SPEED_TICK_MS = 500;
const COMPOSER_FOOTER_VISIBILITY_STORAGE_KEY = "t3:local-custom:composer-footer-items:v1";
const COMPOSER_FOOTER_COMPACT_STORAGE_KEY = "t3:local-custom:composer-footer-compact:v1";

export type LocalComposerFooterItemId = "context" | "speed" | "gpt" | "gemini" | "logs";

export type LocalComposerFooterVisibility = Record<LocalComposerFooterItemId, boolean>;

function getLocalComposerFooterItems(isZh: boolean): ReadonlyArray<{
  readonly id: LocalComposerFooterItemId;
  readonly label: string;
}> {
  return [
    { id: "context", label: desktopText(isZh, "Context") },
    { id: "speed", label: desktopText(isZh, "Speed & TTFT") },
    { id: "gpt", label: desktopText(isZh, "GPT quota") },
    { id: "gemini", label: desktopText(isZh, "Gemini quota") },
    { id: "logs", label: desktopText(isZh, "Usage logs icon") },
  ];
}

const DEFAULT_FOOTER_VISIBILITY: LocalComposerFooterVisibility = {
  context: true,
  speed: true,
  gpt: true,
  gemini: true,
  logs: true,
};

function readStoredFooterVisibility(): LocalComposerFooterVisibility {
  if (typeof window === "undefined") return { ...DEFAULT_FOOTER_VISIBILITY };
  try {
    const raw = window.localStorage.getItem(COMPOSER_FOOTER_VISIBILITY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FOOTER_VISIBILITY };
    const parsed = JSON.parse(raw) as Partial<Record<LocalComposerFooterItemId, unknown>>;
    return {
      context: typeof parsed.context === "boolean" ? parsed.context : true,
      speed: typeof parsed.speed === "boolean" ? parsed.speed : true,
      gpt: typeof parsed.gpt === "boolean" ? parsed.gpt : true,
      gemini: typeof parsed.gemini === "boolean" ? parsed.gemini : true,
      logs: typeof parsed.logs === "boolean" ? parsed.logs : true,
    };
  } catch {
    return { ...DEFAULT_FOOTER_VISIBILITY };
  }
}

function writeStoredFooterVisibility(visibility: LocalComposerFooterVisibility): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(COMPOSER_FOOTER_VISIBILITY_STORAGE_KEY, JSON.stringify(visibility));
  } catch {}
}

function readStoredFooterCompact(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(COMPOSER_FOOTER_COMPACT_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== "false";
  } catch {
    return true;
  }
}

interface LocalComposerFooterVisibilityState {
  readonly compactMode: boolean;
  readonly visibility: LocalComposerFooterVisibility;
  readonly setCompactMode: (compact: boolean) => void;
  readonly setItemVisible: (id: LocalComposerFooterItemId, visible: boolean) => void;
  readonly resetDefault: () => void;
}

const useLocalComposerFooterVisibilityStore = create<LocalComposerFooterVisibilityState>((set) => ({
  compactMode: readStoredFooterCompact(),
  visibility: readStoredFooterVisibility(),
  setCompactMode: (compact) =>
    set(() => {
      try {
        window.localStorage.setItem(COMPOSER_FOOTER_COMPACT_STORAGE_KEY, String(compact));
      } catch {}
      return { compactMode: compact };
    }),
  setItemVisible: (id, visible) =>
    set((state) => {
      const next: LocalComposerFooterVisibility = { ...state.visibility, [id]: visible };
      writeStoredFooterVisibility(next);
      return { visibility: next };
    }),
  resetDefault: () =>
    set(() => {
      const next = { ...DEFAULT_FOOTER_VISIBILITY };
      writeStoredFooterVisibility(next);
      try {
        window.localStorage.setItem(COMPOSER_FOOTER_COMPACT_STORAGE_KEY, "true");
      } catch {}
      return { compactMode: true, visibility: next };
    }),
}));

export function LocalComposerFooterMenuItems({
  onOpenCcSwitchLogs,
}: {
  readonly onOpenCcSwitchLogs?: () => void;
}) {
  const isZh = useIsZhLocale();
  const footerItems = getLocalComposerFooterItems(isZh);
  const compactMode = useLocalComposerFooterVisibilityStore((state) => state.compactMode);
  const setCompactMode = useLocalComposerFooterVisibilityStore((state) => state.setCompactMode);
  const visibility = useLocalComposerFooterVisibilityStore((state) => state.visibility);
  const setItemVisible = useLocalComposerFooterVisibilityStore((state) => state.setItemVisible);
  const resetDefault = useLocalComposerFooterVisibilityStore((state) => state.resetDefault);
  const isDefault = compactMode && footerItems.every((item) => visibility[item.id]);

  return (
    <>
      <MenuGroup>
        <MenuGroupLabel>{desktopText(isZh, "Status bar mode")}</MenuGroupLabel>
        <MenuCheckboxItem
          checked={compactMode}
          onCheckedChange={(checked) => setCompactMode(Boolean(checked))}
        >
          {desktopText(isZh, "Compact mode (group speed & quotas in popover)")}
        </MenuCheckboxItem>
      </MenuGroup>
      <MenuSeparator />
      <MenuGroup>
        <MenuGroupLabel>{desktopText(isZh, "Status bar items")}</MenuGroupLabel>
        {footerItems.map((item) => (
          <MenuCheckboxItem
            key={item.id}
            checked={visibility[item.id]}
            onCheckedChange={(checked) => setItemVisible(item.id, Boolean(checked))}
          >
            {item.label}
          </MenuCheckboxItem>
        ))}
      </MenuGroup>
      {onOpenCcSwitchLogs ? (
        <>
          <MenuSeparator />
          <MenuItem onClick={onOpenCcSwitchLogs}>
            <ScrollTextIcon aria-hidden className="size-3.5" />
            <span>{desktopText(isZh, "View CC Switch usage logs")}</span>
          </MenuItem>
        </>
      ) : null}
      <MenuSeparator />
      <MenuItem disabled={isDefault} onClick={resetDefault}>
        {desktopText(isZh, "Reset to default")}
      </MenuItem>
    </>
  );
}

function compactWindowLabel(window: ServerProviderUsageWindow, locale: string) {
  const duration = window.windowDurationMins ?? (window.kind === "weekly" ? 7 * 24 * 60 : 0);
  if (duration === 0) return window.label;
  const [unit, count] =
    duration % 1440 === 0
      ? (["day", duration / 1440] as const)
      : duration % 60 === 0
        ? (["hour", duration / 60] as const)
        : (["minute", duration] as const);
  return count.toLocaleString(locale, { style: "unit", unit, unitDisplay: "narrow" });
}

function deduplicatedQuotaTitle(groupLabel: string, windowLabel: string): string {
  const prefix = `${groupLabel} · `;
  return windowLabel.startsWith(prefix) ? windowLabel : `${groupLabel} · ${windowLabel}`;
}

function useLiveComposerTurnSpeed(
  threadRef: ScopedThreadRef | null,
  isRunning: boolean,
  fallbackSpeed: LocalComposerTurnSpeed | null,
): LocalComposerTurnSpeed | null {
  const envThread = useThreadProjection(isRunning && threadRef ? threadRef : null);
  const projection = envThread?.projection ?? null;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tick elapsed time only while the current turn is running
  useEffect(() => {
    if (!isRunning || !threadRef) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, LIVE_SPEED_TICK_MS);
    return () => window.clearInterval(timer);
  }, [isRunning, threadRef]);

  if (!isRunning || !projection) return fallbackSpeed;

  return (
    deriveLocalComposerTurnSpeed(
      projection.providerTurns,
      projection.turnItems,
      projection.thread.activeProviderThreadId ?? null,
      projection.messages,
      nowMs,
    ) ?? fallbackSpeed
  );
}

export function LocalComposerUsage({
  environmentId,
  threadRef = null,
  cwd = null,
  isRunning = false,
  contextWindow,
  turnSpeed = null,
  providers,
  selectedProvider,
  model,
  executionModeLabel,
  draftAttachmentCount = 0,
  draftChars = 0,
  onCompact = null,
}: {
  readonly environmentId?: EnvironmentId | null;
  readonly threadRef?: ScopedThreadRef | null;
  readonly cwd?: string | null;
  readonly isRunning?: boolean;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly turnSpeed?: LocalComposerTurnSpeed | null;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly selectedProvider: ServerProvider | null;
  readonly model: string;
  readonly executionModeLabel?: string | undefined;
  readonly draftAttachmentCount?: number | undefined;
  readonly draftChars?: number | undefined;
  readonly onCompact?: (() => void) | null;
}) {
  const gt = useGT();
  const locale = useLocale();
  const isZh = isZhLocale(locale);
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders);
  const lastAutoRefreshAtRef = useRef<number>(0);
  const wasRunningForQuotaRef = useRef<boolean>(isRunning);
  const compactMode = useLocalComposerFooterVisibilityStore((state) => state.compactMode);
  const footerVisibility = useLocalComposerFooterVisibilityStore((state) => state.visibility);
  const [isRefreshingQuota, setIsRefreshingQuota] = useState(false);
  const [openQuotaTooltipKey, setOpenQuotaTooltipKey] = useState<string | null>(null);
  const ccSwitchMetrics = useLocalCcSwitchMetrics({
    selectedProvider,
    model,
    isRunning,
  });
  const hasCcSwitchLatest = Boolean(ccSwitchMetrics?.available && ccSwitchMetrics.latest);
  // Skip the 500ms local turn-speed timer whenever CC Switch provides real per-request metrics.
  const effectiveSpeed = useLiveComposerTurnSpeed(
    threadRef,
    isRunning && !hasCcSwitchLatest,
    turnSpeed,
  );

  const visibleGroups = resolveLocalComposerQuotaGroups(providers, selectedProvider, model);
  const displayedGroups = visibleGroups.filter((group) => {
    if (group.kind === "gpt") return footerVisibility.gpt;
    if (group.kind === "gemini") return footerVisibility.gemini;
    return footerVisibility.gpt || footerVisibility.gemini;
  });

  // Auto-refresh providers when the earliest visible quota reset timestamp elapses (with 60s cooldown).
  const earliestResetAtMs = (() => {
    let earliest: number | null = null;
    for (const group of visibleGroups) {
      for (const window of group.windows) {
        if (!window.resetsAt) continue;
        const parsed = Date.parse(window.resetsAt);
        if (!Number.isFinite(parsed)) continue;
        if (earliest === null || parsed < earliest) earliest = parsed;
      }
    }
    return earliest;
  })();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- schedule provider refresh at the next quota reset
  useEffect(() => {
    if (!environmentId || earliestResetAtMs === null) return;
    const triggerRefresh = () => {
      const now = Date.now();
      if (now - lastAutoRefreshAtRef.current < QUOTA_RESET_REFRESH_COOLDOWN_MS) return;
      lastAutoRefreshAtRef.current = now;
      void refreshProviders({ environmentId, input: { refreshModels: false } });
    };
    const delayMs = earliestResetAtMs + 3_000 - Date.now();
    if (delayMs <= 0) {
      triggerRefresh();
      return;
    }
    if (delayMs > 24 * 60 * 60 * 1000) return;
    const timer = window.setTimeout(triggerRefresh, delayMs);
    return () => window.clearTimeout(timer);
  }, [earliestResetAtMs, environmentId, refreshProviders]);

  // Refresh provider quotas right after a turn completes (cooldown-throttled so idle & rapid turns stay cheap).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refresh provider quotas after a turn finishes
  useEffect(() => {
    const justFinished = wasRunningForQuotaRef.current && !isRunning;
    wasRunningForQuotaRef.current = isRunning;
    if (!justFinished || !environmentId) return;
    const now = Date.now();
    if (now - lastAutoRefreshAtRef.current < POST_TURN_QUOTA_REFRESH_COOLDOWN_MS) return;
    const timer = window.setTimeout(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      const fireAt = Date.now();
      if (fireAt - lastAutoRefreshAtRef.current < POST_TURN_QUOTA_REFRESH_COOLDOWN_MS) return;
      lastAutoRefreshAtRef.current = fireAt;
      void refreshProviders({ environmentId, input: { refreshModels: false } });
    }, 1_200);
    return () => window.clearTimeout(timer);
  }, [environmentId, isRunning, refreshProviders]);

  const handleManualQuotaRefresh = async () => {
    if (!environmentId || isRefreshingQuota) return;
    lastAutoRefreshAtRef.current = Date.now();
    setIsRefreshingQuota(true);
    try {
      await refreshProviders({ environmentId, input: { refreshModels: false } });
    } catch {
      // Ignore refresh errors in tooltip quick action; state stays intact.
    }
    setIsRefreshingQuota(false);
  };

  const showContext = Boolean(contextWindow && footerVisibility.context);
  const showSpeed = Boolean((hasCcSwitchLatest || effectiveSpeed) && footerVisibility.speed);
  const showLogs = footerVisibility.logs;
  if (!showContext && !showSpeed && displayedGroups.length === 0 && !showLogs) {
    return <div data-local-composer-usage className="min-h-6 flex-[1_1_4rem]" />;
  }
  const contextLabel = gt("Context", { $context: "context window row label" });
  const contextPercent =
    contextWindow?.usedPercentage == null ? null : Math.round(contextWindow.usedPercentage);
  const usedTokens = contextWindow ? formatContextWindowTokens(contextWindow.usedTokens) : null;
  const contextValue = contextWindow?.maxTokens
    ? `${usedTokens}/${formatContextWindowTokens(contextWindow.maxTokens)}`
    : usedTokens;

  const ccLatest = hasCcSwitchLatest ? ccSwitchMetrics!.latest! : null;
  const ccHealth = evaluateLatestRequestHealth(ccLatest);
  const ccLatestSpeedValue = ccLatest
    ? (ccLatest.tokensPerSecond ?? ccLatest.fallbackSpeedTokPerSec)
    : null;
  const ccLatestTtftValue = ccLatest
    ? (ccLatest.firstTokenMs ?? ccLatest.fallbackFirstTokenMs ?? null)
    : null;
  const ccSpeedText = ccLatestSpeedValue !== null ? formatCcSwitchRate(ccLatestSpeedValue) : null;
  const ccTtftText = ccLatestTtftValue !== null ? formatCcSwitchTtft(ccLatestTtftValue) : null;

  const speedText =
    effectiveSpeed?.tokensPerSecond !== null && effectiveSpeed?.tokensPerSecond !== undefined
      ? `${effectiveSpeed.isEstimated ? "~" : ""}${formatTokensPerSecond(effectiveSpeed.tokensPerSecond)}`
      : null;
  const ttftText =
    effectiveSpeed?.ttftMs !== null && effectiveSpeed?.ttftMs !== undefined
      ? formatSpeedDuration(effectiveSpeed.ttftMs)
      : null;

  const activeRateLabel = ccSpeedText ?? speedText;
  const activeTtftLabel = ccTtftText ?? ttftText;
  let lowestQuotaRemaining: { label: string; remaining: number } | null = null;
  for (const group of displayedGroups) {
    for (const window of group.windows) {
      const rem = remainingPercent(window);
      if (lowestQuotaRemaining === null || rem < lowestQuotaRemaining.remaining) {
        lowestQuotaRemaining = {
          label: `${group.label} ${compactWindowLabel(window, locale)}`,
          remaining: rem,
        };
      }
    }
  }
  const hasCompactSecondaryMetrics = showSpeed || displayedGroups.length > 0 || showLogs;

  return (
    <div
      data-local-composer-usage
      className="flex min-w-0 flex-1 flex-nowrap items-center gap-x-2.5 overflow-x-auto whitespace-nowrap text-2xs text-muted-foreground tabular-nums [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0"
    >
      {showContext && contextWindow ? (
        <LocalActiveContextPopover
          contextLabel={contextLabel}
          contextValue={contextValue}
          contextPercent={contextPercent}
          contextWindow={contextWindow}
          cwd={cwd}
          threadRef={threadRef}
          selectedProvider={selectedProvider}
          model={model}
          {...(executionModeLabel ? { executionModeLabel } : {})}
          draftAttachmentCount={draftAttachmentCount}
          draftChars={draftChars}
          onCompact={onCompact}
        />
      ) : null}
      {compactMode && hasCompactSecondaryMetrics ? (
        <Popover>
          <PopoverTrigger
            render={
              <button
                type="button"
                data-local-composer-compact-telemetry
                className={cn(
                  "flex min-h-6 cursor-pointer items-center gap-1.5 rounded-sm transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                  lowestQuotaRemaining !== null && lowestQuotaRemaining.remaining <= 15
                    ? "text-desktop-accent-ink"
                    : "text-muted-foreground/85",
                )}
              />
            }
          >
            <GaugeIcon aria-hidden className="size-3 shrink-0 opacity-65" />
            {isRunning && activeRateLabel ? (
              <span className="text-foreground/80">{activeRateLabel}</span>
            ) : lowestQuotaRemaining !== null && lowestQuotaRemaining.remaining <= 20 ? (
              <span>
                {lowestQuotaRemaining.label +
                  " " +
                  desktopText(isZh, "{value}% left", lowestQuotaRemaining.remaining)}
              </span>
            ) : (
              <span>{desktopText(isZh, "Speed & quota")}</span>
            )}
          </PopoverTrigger>
          <PopoverPopup side="top" align="start" className="w-80">
            <div className="flex items-center justify-between border-b border-border/70 pb-2">
              <span className="font-semibold text-foreground">
                {desktopText(isZh, "Speed & account quotas")}
              </span>
              <div className="flex items-center gap-1.5">
                {environmentId ? (
                  <button
                    type="button"
                    disabled={isRefreshingQuota}
                    onClick={() => void handleManualQuotaRefresh()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded bg-foreground/[0.07] px-1.5 py-0.5 text-2xs text-foreground hover:bg-foreground/[0.13] disabled:opacity-50"
                  >
                    <RefreshCwIcon
                      className={cn("size-3 shrink-0", isRefreshingQuota && "animate-spin")}
                    />
                    <span>{desktopText(isZh, "Refresh")}</span>
                  </button>
                ) : null}
                {showLogs ? (
                  <button
                    type="button"
                    onClick={() => useLocalCcSwitchLogsDialogStore.getState().openDialog("all")}
                    className="inline-flex cursor-pointer items-center gap-1 rounded bg-foreground/[0.07] px-1.5 py-0.5 text-2xs text-foreground hover:bg-foreground/[0.13]"
                  >
                    <ScrollTextIcon className="size-3 shrink-0" />
                    <span>{desktopText(isZh, "Logs")}</span>
                  </button>
                ) : null}
              </div>
            </div>

            {showSpeed && (activeRateLabel || activeTtftLabel) ? (
              <div className="mt-2 flex items-center justify-between text-xs tabular-nums">
                <span className="text-muted-foreground">{desktopText(isZh, "Recent speed")}</span>
                <span className="text-foreground">
                  {[
                    activeRateLabel,
                    activeTtftLabel
                      ? isZh
                        ? `首字 ${activeTtftLabel}`
                        : `TTFT ${activeTtftLabel}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            ) : null}

            {displayedGroups.length > 0 ? (
              <div className="mt-2.5 flex flex-col gap-2 border-t border-border/60 pt-2">
                {displayedGroups.map(({ id, label, windows }) => (
                  <div key={id} className="flex flex-col gap-1">
                    <span className="text-2xs font-medium text-foreground/90">{label}</span>
                    {windows.length === 0 ? (
                      <span className="text-2xs text-muted-foreground">{gt("Unavailable")}</span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                        {windows.map((window) => {
                          const rem = remainingPercent(window);
                          return (
                            <span
                              key={window.id}
                              className={cn(
                                rem <= 15
                                  ? "font-medium text-desktop-accent-ink"
                                  : "text-muted-foreground",
                              )}
                            >
                              {compactWindowLabel(window, locale)}{" "}
                              <strong className="font-medium text-foreground">{rem}%</strong>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : null}

            <div className="mt-2.5 border-t border-border/60 pt-1.5 text-2xs text-muted-foreground">
              {desktopText(isZh, "Right-click the status bar to switch to expanded view")}
            </div>
          </PopoverPopup>
        </Popover>
      ) : null}
      {!compactMode && showSpeed && ccLatest && (ccSpeedText || ccTtftText) ? (
        <Tooltip disableHoverablePopup={false}>
          <TooltipTrigger
            render={
              <button
                type="button"
                data-local-composer-speed
                data-local-composer-speed-source="cc-switch"
                onClick={() =>
                  useLocalCcSwitchLogsDialogStore
                    .getState()
                    .openDialog(ccSwitchMetrics?.today?.scopeAppType ?? "all")
                }
                aria-label={[
                  ccSpeedText
                    ? isZh
                      ? `最新速度 ${ccSpeedText}`
                      : `Latest speed ${ccSpeedText}`
                    : null,
                  ccTtftText ? (isZh ? `首字 ${ccTtftText}` : `TTFT ${ccTtftText}`) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                className="flex min-h-6 cursor-pointer items-center gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
              />
            }
          >
            <GaugeIcon aria-hidden className="size-3 shrink-0 opacity-70" />
            {ccSpeedText ? <span className="text-foreground/80">{ccSpeedText}</span> : null}
            {ccSpeedText && ccTtftText ? <span aria-hidden>·</span> : null}
            {ccTtftText ? (
              <span
                className={cn(
                  ccHealth.hasWarning
                    ? "text-warning-foreground"
                    : !ccSpeedText
                      ? "text-foreground/80"
                      : undefined,
                )}
              >
                <span className="hidden @min-[42rem]/composer-usage:inline">
                  {desktopText(isZh, "TTFT ")}
                </span>
                {ccTtftText}
              </span>
            ) : null}
          </TooltipTrigger>
          <TooltipPopup side="top" interactive className="max-w-none">
            <LocalCcSwitchStatsCard
              snapshot={ccSwitchMetrics!}
              locale={locale}
              variant="tooltip"
              onCompact={onCompact}
              onOpenDetails={() =>
                useLocalCcSwitchLogsDialogStore
                  .getState()
                  .openDialog(ccSwitchMetrics?.today?.scopeAppType ?? "all")
              }
            />
          </TooltipPopup>
        </Tooltip>
      ) : !compactMode && showSpeed && effectiveSpeed && (speedText || ttftText) ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                data-local-composer-speed
                aria-label={[
                  speedText ? desktopText(isZh, "Avg speed ") + speedText : null,
                  ttftText ? desktopText(isZh, "TTFT ") + ttftText : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                className="flex min-h-6 items-center gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
              />
            }
          >
            <GaugeIcon aria-hidden className="size-3 shrink-0 opacity-70" />
            {speedText ? <span className="text-foreground/80">{speedText}</span> : null}
            {speedText && ttftText ? <span aria-hidden>·</span> : null}
            {ttftText ? (
              <span className={speedText ? undefined : "text-foreground/80"}>
                {desktopText(isZh, "TTFT ") + ttftText}
              </span>
            ) : null}
          </TooltipTrigger>
          <TooltipPopup side="top">
            <div className="flex flex-col gap-0.5 tabular-nums">
              {speedText ? (
                <div>
                  {desktopText(isZh, "Output speed: ") + speedText}
                  {effectiveSpeed.averagedTurnCount > 1
                    ? desktopText(
                        isZh,
                        " (avg of last {value} turns)",
                        effectiveSpeed.averagedTurnCount,
                      )
                    : ""}
                  {effectiveSpeed.isRunning ? desktopText(isZh, " · live") : ""}
                  {effectiveSpeed.isEstimated
                    ? desktopText(isZh, " · estimated")
                    : effectiveSpeed.isPartial
                      ? desktopText(isZh, " · partial")
                      : ""}
                </div>
              ) : null}
              {ttftText ? (
                <div>{desktopText(isZh, "Time to first token (TTFT): ") + ttftText}</div>
              ) : null}
              {effectiveSpeed.generationDurationMs !== null ? (
                <div>
                  {desktopText(isZh, "Generation time: ") +
                    formatSpeedDuration(effectiveSpeed.generationDurationMs)}
                  {effectiveSpeed.excludedToolMs > 0
                    ? desktopText(
                        isZh,
                        " (excl. {value} tools)",
                        formatSpeedDuration(effectiveSpeed.excludedToolMs),
                      )
                    : ""}
                </div>
              ) : null}
              {effectiveSpeed.inputTokens !== null || effectiveSpeed.outputTokens !== null ? (
                <div>
                  {[
                    effectiveSpeed.inputTokens !== null
                      ? `${desktopText(isZh, "Input")} ${effectiveSpeed.inputTokens.toLocaleString(locale)}`
                      : null,
                    effectiveSpeed.outputTokens !== null
                      ? `${effectiveSpeed.isEstimated ? desktopText(isZh, "Est. output") : desktopText(isZh, "Output")} ${effectiveSpeed.outputTokens.toLocaleString(locale)}`
                      : null,
                    effectiveSpeed.reasoningTokens !== null && effectiveSpeed.reasoningTokens > 0
                      ? `${desktopText(isZh, "Reasoning")} ${effectiveSpeed.reasoningTokens.toLocaleString(locale)}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              ) : null}
            </div>
          </TooltipPopup>
        </Tooltip>
      ) : null}
      {!compactMode
        ? displayedGroups.map(({ id, label, windows }) => (
            <div
              key={id}
              data-local-composer-quota-group={label}
              className="flex shrink-0 flex-nowrap items-center gap-x-1.5"
            >
              <span className="max-w-36 truncate font-medium text-foreground/80">{label}</span>
              {windows.length === 0 ? (
                <span className="text-muted-foreground">{gt("Unavailable")}</span>
              ) : null}
              {windows.map((window) => {
                const remaining = remainingPercent(window);
                const percentLabel = gt("{remaining}% left", { remaining });
                const localizedWinLabel = localizeQuotaWindowLabel(window.label, isZh);
                const titleText = deduplicatedQuotaTitle(label, localizedWinLabel);
                const tooltipKey = `${id}:${window.id}`;
                return (
                  <Tooltip
                    key={tooltipKey}
                    disableHoverablePopup={false}
                    open={openQuotaTooltipKey === tooltipKey}
                    onOpenChange={(nextOpen, eventDetails) => {
                      if (!nextOpen && eventDetails?.reason === "trigger-press") {
                        return;
                      }
                      setOpenQuotaTooltipKey(nextOpen ? tooltipKey : null);
                    }}
                  >
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          onClick={() => {
                            void handleManualQuotaRefresh();
                          }}
                          aria-label={`${titleText} · ${percentLabel}`}
                          data-local-composer-quota={window.id}
                          className="flex min-h-6 cursor-pointer items-center gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
                        />
                      }
                    >
                      <svg
                        viewBox="0 0 12 12"
                        className={cn(
                          "size-3 shrink-0",
                          remaining <= 10
                            ? "text-error"
                            : remaining <= 20
                              ? "text-warning"
                              : "text-primary",
                        )}
                        aria-hidden
                      >
                        <circle
                          cx="6"
                          cy="6"
                          r="4.5"
                          fill="none"
                          stroke="currentColor"
                          opacity="0.25"
                        />
                        <circle
                          cx="6"
                          cy="6"
                          r="4.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          pathLength="100"
                          strokeDasharray={`${remaining} 100`}
                          transform="rotate(-90 6 6)"
                        />
                      </svg>
                      <span className="max-w-20 truncate">
                        {compactWindowLabel(window, locale)}
                      </span>
                      <span className="text-foreground/80">{remaining}%</span>
                    </TooltipTrigger>
                    <TooltipPopup side="top" interactive>
                      <div>
                        {titleText} · {percentLabel}
                      </div>
                      {window.resetsAt ? (
                        <div className="text-muted-foreground">
                          {gt("Resets {resetsAt}", {
                            resetsAt: formatChatTimestampTooltip(
                              window.resetsAt,
                              timestampFormat,
                              m,
                            ),
                          })}
                        </div>
                      ) : null}
                      {environmentId ? (
                        <button
                          type="button"
                          data-local-composer-quota-refresh-btn
                          disabled={isRefreshingQuota}
                          onClick={() => {
                            void handleManualQuotaRefresh();
                          }}
                          className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded bg-foreground/[0.08] px-1.5 py-0.5 text-2xs font-medium text-popover-foreground transition-colors hover:bg-foreground/[0.15] disabled:cursor-wait disabled:opacity-65"
                        >
                          <RefreshCwIcon
                            aria-hidden
                            className={cn("size-3 shrink-0", isRefreshingQuota && "animate-spin")}
                          />
                          <span>
                            {isRefreshingQuota
                              ? desktopText(isZh, "Refreshing...")
                              : desktopText(isZh, "Refresh quota")}
                          </span>
                        </button>
                      ) : null}
                    </TooltipPopup>
                  </Tooltip>
                );
              })}
            </div>
          ))
        : null}
      {!compactMode && showLogs ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                data-local-composer-ccswitch-logs-btn
                aria-label={desktopText(isZh, "View CC Switch usage logs")}
                onClick={() => useLocalCcSwitchLogsDialogStore.getState().openDialog("all")}
                className="flex min-h-6 shrink-0 cursor-pointer items-center justify-center rounded-sm px-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              />
            }
          >
            <ScrollTextIcon aria-hidden className="size-3.5 shrink-0" />
          </TooltipTrigger>
          <TooltipPopup side="top">{desktopText(isZh, "View CC Switch usage logs")}</TooltipPopup>
        </Tooltip>
      ) : null}
    </div>
  );
}
