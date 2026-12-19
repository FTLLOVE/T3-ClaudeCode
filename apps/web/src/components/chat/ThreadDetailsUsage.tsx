import { useAtomValue } from "@effect/atom-react";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { ProviderDriverKind, type EnvironmentId, type ServerProvider } from "@t3tools/contracts";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  remainingPercent,
} from "@t3tools/shared/usageLimits";
import { cursorUsageWindowDetails } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useLocale, useMessages } from "gt-react";
import { RefreshCwIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatChatTimestampTooltip, formatUpcomingTimestamp } from "../../timestampFormat";
import { providerClients } from "../settings/providerDriverMeta";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { LOCAL_CUSTOM_DESKTOP } from "../../localCustom";
import { isZhLocale, localizeQuotaWindowLabel } from "../../localCustomI18n";
import { formatContextWindowCompactionMessage } from "./compaction.logic";
import type { LocalComposerQuotaGroup } from "./localComposerQuotaGroups";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

type UsageTone = "error" | "warning" | null;

const LOCAL_DETAILS_OPEN_REFRESH_COOLDOWN_MS = 60_000;
const MANUAL_QUOTA_MIN_SPIN_MS = 350;
const MANUAL_QUOTA_ASYNC_WAIT_MS = 8_000;
const localDetailsLastRefreshByEnv = new Map<EnvironmentId, number>();

function formatQuotaSyncTime(epochMs: number, includeSeconds: boolean): string {
  const date = new Date(epochMs);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  if (!includeSeconds) return `${hh}:${mm}`;
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function ThreadDetailsUsage({
  environmentId,
  driver,
  localQuotaGroups,
}: {
  readonly environmentId: EnvironmentId;
  readonly driver: ServerProvider["driver"] | null;
  readonly localQuotaGroups?: readonly LocalComposerQuotaGroup[] | undefined;
}) {
  const gt = useGT();
  const locale = useLocale();
  const isZh = isZhLocale(locale);
  const m = useMessages();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const presentation = useAtomValue(environmentPresentations.presentationsWithProvidersAtom).get(
    environmentId,
  );
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [syncSession, setSyncSession] = useState<{
    readonly id: number;
    readonly baseline: ReadonlyMap<string, string | undefined>;
  } | null>(null);
  const syncIdRef = useRef(0);
  const asyncWaitTimerRef = useRef<number | null>(null);
  const connected =
    presentation?.connection.phase === "connected" && presentation.serverConfig !== null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the async quota sync timeout on unmount
  useEffect(() => {
    return () => {
      if (asyncWaitTimerRef.current !== null) {
        window.clearTimeout(asyncWaitTimerRef.current);
      }
    };
  }, []);

  const pendingSyncGroupIds = new Set<string>();
  if (syncSession && localQuotaGroups) {
    for (const group of localQuotaGroups) {
      if (
        syncSession.baseline.has(group.id) &&
        group.checkedAt === syncSession.baseline.get(group.id)
      ) {
        pendingSyncGroupIds.add(group.id);
      }
    }
  }
  const effectiveIsRefreshing =
    isRefreshing || (syncSession !== null && pendingSyncGroupIds.size > 0);

  const refresh = useEffectEvent(() => {
    if (LOCAL_CUSTOM_DESKTOP) {
      const nowMs = Date.now();
      const last = localDetailsLastRefreshByEnv.get(environmentId) ?? 0;
      if (nowMs - last < LOCAL_DETAILS_OPEN_REFRESH_COOLDOWN_MS) return;
      localDetailsLastRefreshByEnv.set(environmentId, nowMs);
      void settlePromise(() =>
        refreshProviders({ environmentId, input: { refreshModels: false } }),
      );
      return;
    }
    void settlePromise(() =>
      refreshUsageLimits(environmentId, () => refreshProviders({ environmentId, input: {} }), true),
    );
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes quotas when the card opens or its environment changes
  useEffect(() => {
    if (connected) refresh();
  }, [connected, environmentId]);

  const handleManualRefresh = async () => {
    if (!connected || effectiveIsRefreshing) return;
    if (asyncWaitTimerRef.current !== null) {
      window.clearTimeout(asyncWaitTimerRef.current);
      asyncWaitTimerRef.current = null;
    }
    const baseline = new Map<string, string | undefined>();
    for (const group of localQuotaGroups ?? []) {
      baseline.set(group.id, group.checkedAt);
    }
    const nextSession = baseline.size > 0 ? { id: ++syncIdRef.current, baseline } : null;
    setSyncSession(nextSession);
    localDetailsLastRefreshByEnv.set(environmentId, Date.now());
    setIsRefreshing(true);
    const startedAt = Date.now();
    try {
      await refreshProviders({ environmentId, input: { refreshModels: false } });
      const elapsed = Date.now() - startedAt;
      if (elapsed < MANUAL_QUOTA_MIN_SPIN_MS) {
        await new Promise((resolve) =>
          window.setTimeout(resolve, MANUAL_QUOTA_MIN_SPIN_MS - elapsed),
        );
      }
      setIsRefreshing(false);
      if (nextSession) {
        asyncWaitTimerRef.current = window.setTimeout(() => {
          asyncWaitTimerRef.current = null;
          setSyncSession((current) => (current?.id === nextSession.id ? null : current));
        }, MANUAL_QUOTA_ASYNC_WAIT_MS);
      }
    } catch {
      setSyncSession(null);
      setIsRefreshing(false);
    }
  };

  if (localQuotaGroups) {
    if (localQuotaGroups.length === 0) return null;
    let latestCheckedAtMs: number | null = null;
    for (const group of localQuotaGroups) {
      if (!group.checkedAt) continue;
      const parsed = Date.parse(group.checkedAt);
      if (Number.isFinite(parsed) && (latestCheckedAtMs === null || parsed > latestCheckedAtMs)) {
        latestCheckedAtMs = parsed;
      }
    }
    return (
      <ThreadDetailsSection
        headingId="thread-details-usage-heading"
        title={gt("Usage limits")}
        actions={
          LOCAL_CUSTOM_DESKTOP && connected ? (
            <>
              {effectiveIsRefreshing ? (
                <span className="text-2xs text-muted-foreground tabular-nums">
                  {isZh ? "同步中" : "Syncing"}
                </span>
              ) : latestCheckedAtMs !== null ? (
                <span
                  className="text-2xs text-muted-foreground tabular-nums"
                  title={
                    isZh
                      ? `上次额度同步 ${formatQuotaSyncTime(latestCheckedAtMs, true)}`
                      : `Last synced at ${formatQuotaSyncTime(latestCheckedAtMs, true)}`
                  }
                >
                  {formatQuotaSyncTime(latestCheckedAtMs, false)}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  void handleManualRefresh();
                }}
                disabled={effectiveIsRefreshing}
                aria-label={isZh ? "刷新额度" : "Refresh quotas"}
                title={isZh ? "刷新额度" : "Refresh quotas"}
                className="inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
              >
                <RefreshCwIcon
                  aria-hidden
                  className={cn("size-3", effectiveIsRefreshing && "animate-spin")}
                />
              </button>
            </>
          ) : undefined
        }
      >
        <div data-thread-details-quota-list className="space-y-3 px-2.5 pb-0.5 text-[13px]">
          {localQuotaGroups.map(({ id, kind, label, checkedAt, windows }) => {
            const parsedGroupCheckedAt = checkedAt ? Date.parse(checkedAt) : Number.NaN;
            const groupCheckedAtMs = Number.isFinite(parsedGroupCheckedAt)
              ? parsedGroupCheckedAt
              : null;
            const isGroupSyncing = effectiveIsRefreshing && pendingSyncGroupIds.has(id);
            return (
              <div key={id} data-thread-details-quota-group={id} className="space-y-2">
                <h4
                  title={
                    groupCheckedAtMs !== null
                      ? isZh
                        ? `同步于 ${formatQuotaSyncTime(groupCheckedAtMs, true)}`
                        : `Synced at ${formatQuotaSyncTime(groupCheckedAtMs, true)}`
                      : undefined
                  }
                  className="flex items-center gap-1.5 font-medium text-foreground"
                >
                  {kind === "gpt" || kind === "gemini" ? (
                    <ProviderInstanceIcon
                      driverKind={ProviderDriverKind.make(kind === "gpt" ? "codex" : "antigravity")}
                      displayName={label}
                      indicatorBackground="var(--popover)"
                      className="size-4"
                      iconClassName="size-3.5"
                    />
                  ) : null}
                  <span>{kind === "gpt" ? "Codex · GPT" : label}</span>
                  {isGroupSyncing ? (
                    <span className="ms-auto text-3xs font-normal text-muted-foreground">
                      {isZh ? "同步中" : "Syncing"}
                    </span>
                  ) : null}
                </h4>
                {windows.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {gt("Usage limits are unavailable for this provider")}
                  </p>
                ) : null}
                {windows.map((window) => (
                  <QuotaRow
                    key={window.id}
                    label={window.label}
                    remaining={remainingPercent(window)}
                    resetsAt={window.resetsAt}
                    now={now}
                    timestampFormat={timestampFormat}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </ThreadDetailsSection>
    );
  }

  if (!presentation || driver === null) return null;
  const accounts = collectLimitAccounts(new Map([[environmentId, presentation]])).filter(
    (account) => account.driver === driver,
  );
  const [pool] = collectLimitPools(accounts, now);
  if (!pool || pool.windows.length === 0) return null;

  const providers = (presentation.serverConfig?.providers ?? []).filter(
    (provider) => provider.enabled && provider.driver === driver,
  );
  const modelNames = new Map(
    providers.flatMap((provider) =>
      provider.models.map((model) => [model.slug, model.shortName ?? model.name] as const),
    ),
  );
  const label =
    driver === "codex"
      ? "Codex · GPT"
      : driver === "antigravity"
        ? "Antigravity · Gemini"
        : (providerClients.get(driver)?.label ?? String(driver));
  return (
    <ThreadDetailsSection headingId="thread-details-usage-heading" title={gt("Usage limits")}>
      <div data-thread-details-quota-list className="space-y-2 px-2.5 pb-0.5 text-[13px]">
        <h4 className="flex items-center gap-1.5 font-medium text-foreground">
          <ProviderInstanceIcon
            driverKind={driver}
            displayName={label}
            indicatorBackground="var(--popover)"
            className="size-4"
            iconClassName="size-3.5"
          />
          {label}
        </h4>
        {displayLimitWindows(pool).map((window) => (
          <QuotaRow
            key={`${window.kind}:${window.id}`}
            remaining={window.remainingPercent}
            resetsAt={window.resets.find((reset) => reset.at > now)?.member.window.resetsAt}
            label={
              (driver === "cursor"
                ? cursorUsageWindowDetails(window.id, pool, m)?.label
                : undefined) ?? window.label
            }
            modelNames={[
              ...new Set(
                window.members.flatMap(
                  ({ window: member }) =>
                    member.modelIds?.map((id) => modelNames.get(id) ?? id) ?? [],
                ),
              ),
            ]}
            now={now}
            timestampFormat={timestampFormat}
          />
        ))}
      </div>
    </ThreadDetailsSection>
  );
}

function QuotaRow({
  remaining,
  resetsAt,
  label,
  modelNames = [],
  now,
  timestampFormat,
}: {
  readonly remaining: number;
  readonly resetsAt: string | undefined;
  readonly label: string;
  readonly modelNames?: readonly string[];
  readonly now: number;
  readonly timestampFormat: Parameters<typeof formatUpcomingTimestamp>[1];
}) {
  const gt = useGT();
  const isZh = isZhLocale(useLocale());
  const m = useMessages();
  const modelLabel = modelNames.join(" · ");
  const displayLabel = localizeQuotaWindowLabel(label, isZh);
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 break-words text-muted-foreground">{displayLabel}</span>
        <span className="shrink-0 font-medium tabular-nums">
          {gt("{remaining}% left", { remaining })}
        </span>
      </div>
      {modelLabel ? (
        <div className="truncate text-xs text-muted-foreground" title={modelLabel}>
          {modelLabel}
        </div>
      ) : null}
      <div
        className="h-[3px] overflow-hidden rounded-full bg-[var(--t3-details-track,color-mix(in_srgb,var(--foreground)_16%,transparent))]"
        aria-hidden
      >
        <div
          className={cn(
            "h-full rounded-full",
            remaining <= 10
              ? "bg-error"
              : remaining <= 20
                ? "bg-warning"
                : "bg-[var(--t3-details-accent,var(--app-theme-accent,var(--primary)))]",
          )}
          style={{ width: `${remaining}%` }}
        />
      </div>
      {resetsAt ? (
        <time
          dateTime={resetsAt}
          title={formatChatTimestampTooltip(resetsAt, timestampFormat, m)}
          className="block text-xs text-muted-foreground tabular-nums"
        >
          {gt("Resets {resetsAt}", {
            resetsAt: formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m),
          })}
        </time>
      ) : (
        <div className="text-xs text-muted-foreground">{gt("Next reset unavailable")}</div>
      )}
    </div>
  );
}

/** The thread's context window. The bar fills as context is used; the tick marks auto-compaction. */
export function ThreadDetailsContext({
  usage,
  detailed = false,
  onCompact = null,
}: {
  readonly usage: ContextWindowSnapshot;
  readonly detailed?: boolean;
  readonly onCompact?: (() => void) | null;
}) {
  const maxTokens = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const used =
    maxTokens !== null && usage.usedPercentage !== null
      ? Math.round(Math.max(0, Math.min(100, usage.usedPercentage)))
      : null;
  const threshold = usage.autoCompactThreshold ?? null;
  const tick =
    maxTokens !== null && threshold !== null && threshold > 0 && threshold < maxTokens
      ? (threshold / maxTokens) * 100
      : null;
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const isZh = isZhLocale(locale);
  const usedTokens = formatContextWindowTokens(usage.usedTokens);
  const input = usage.lastInputTokens ?? usage.inputTokens ?? null;
  const cached =
    (usage.lastInputTokens == null ? usage.cachedInputTokens : usage.lastCachedInputTokens) ?? null;
  const showCache = detailed && input !== null && cached !== null && cached <= input;
  return (
    <ThreadDetailsSection
      headingId="thread-details-context-heading"
      title={gt("Context window")}
      showHeading={detailed}
      actions={
        LOCAL_CUSTOM_DESKTOP && detailed && onCompact ? (
          <button
            type="button"
            data-local-details-compact-btn
            onClick={onCompact}
            title={isZh ? "压缩当前会话上下文 (/compact)" : "Compact thread context (/compact)"}
            className="inline-flex h-5 cursor-pointer items-center rounded border border-border/65 bg-muted/40 px-1.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            {isZh ? "压缩 /compact" : "Compact"}
          </button>
        ) : undefined
      }
    >
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-[13px]">
        <UsageRow
          label={
            detailed && used !== null
              ? gt("{used}% used", { used })
              : gt("Context", { $context: "context window row label" })
          }
          fill={used}
          tone={
            used === null
              ? null
              : used >= 90
                ? "error"
                : used >= (LOCAL_CUSTOM_DESKTOP ? 50 : 80)
                  ? "warning"
                  : null
          }
          tick={tick}
          value={
            maxTokens !== null
              ? `${usedTokens} / ${formatContextWindowTokens(maxTokens)}`
              : usedTokens
          }
          ariaValue={
            used !== null
              ? gt("{used}% used", { used })
              : gt("{usedTokens} tokens used", { usedTokens })
          }
          tooltip={
            <>
              <span className="text-foreground">
                {used !== null
                  ? gt("Context: {used}% used", { used })
                  : gt("Context: {usedTokens} tokens used", { usedTokens })}
              </span>
              {maxTokens !== null ? (
                <span className="text-muted-foreground">
                  {gt("{used} of {max} tokens", {
                    used: usage.usedTokens.toLocaleString(locale),
                    max: maxTokens.toLocaleString(locale),
                  })}
                </span>
              ) : null}
              {threshold !== null && threshold > 0 ? (
                <span className="text-muted-foreground">
                  {formatContextWindowCompactionMessage(threshold, m)}
                </span>
              ) : null}
            </>
          }
        />
        {detailed && (showCache || usage.remainingTokens !== null) ? (
          <dl className="col-span-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-2.5 pb-1 pt-1.5 text-xs tabular-nums">
            {showCache ? (
              <>
                <dt className="text-muted-foreground">{gt("Cached input")}</dt>
                <dd className="text-end">{formatContextWindowTokens(cached)}</dd>
                <dt className="text-muted-foreground">{gt("Uncached input")}</dt>
                <dd className="text-end">{formatContextWindowTokens(input - cached)}</dd>
                {input > 0 ? (
                  <>
                    <dt className="text-muted-foreground">{gt("Cache hit")}</dt>
                    <dd className="text-end">
                      {(cached / input).toLocaleString(locale, {
                        style: "percent",
                        maximumFractionDigits: 1,
                      })}
                    </dd>
                  </>
                ) : null}
              </>
            ) : null}
            {usage.remainingTokens !== null && usage.remainingPercentage !== null ? (
              <>
                <dt className="text-muted-foreground">
                  {gt("{remaining}% left", { remaining: Math.round(usage.remainingPercentage) })}
                </dt>
                <dd className="text-end">{formatContextWindowTokens(usage.remainingTokens)}</dd>
              </>
            ) : null}
          </dl>
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}

function UsageRow({
  label,
  fill,
  tone,
  tick = null,
  value,
  ariaValue = value,
  tooltip,
}: {
  readonly label: string;
  /** Bar fill from 0 to 100. Null hides the bar. */
  readonly fill: number | null;
  readonly tone: UsageTone;
  /** A marker on the bar, from 0 to 100. */
  readonly tick?: number | null;
  readonly value: string;
  readonly ariaValue?: string;
  readonly tooltip: ReactNode;
}) {
  const gt = useGT();
  const rowProps = {
    "aria-label": gt("{label}: {value}", { label, value: ariaValue }),
    className:
      "col-span-3 grid h-7 cursor-default grid-cols-subgrid items-center rounded-lg px-2.5 outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]",
  };
  return (
    <Tooltip>
      <TooltipTrigger render={<div tabIndex={0} {...rowProps} />}>
        <span className="max-w-28 truncate text-muted-foreground">{label}</span>
        {fill !== null ? (
          <span className="relative h-[3px] rounded-full bg-muted-foreground/30 dark:bg-muted-foreground/20">
            {fill > 0 ? (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  tone === "error"
                    ? "bg-error"
                    : tone === "warning"
                      ? "bg-warning"
                      : "bg-muted-foreground",
                )}
                style={{ width: `max(${fill}%, 6px)` }}
              />
            ) : null}
            {tick !== null ? (
              <span
                aria-hidden
                className="absolute -top-[3px] h-[9px] w-px -translate-x-1/2 bg-foreground/75"
                style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
              />
            ) : null}
          </span>
        ) : null}
        <span
          className={cn(
            // Text-only rows span the bar column so they never widen the shared value column.
            "text-end font-medium tabular-nums",
            fill === null && "col-span-2",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : fill === null
                  ? "text-muted-foreground"
                  : "text-foreground/80",
          )}
        >
          {value}
        </span>
      </TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup side="left" sideOffset={16}>
        <div className="flex flex-col gap-0.5">{tooltip}</div>
      </TooltipPopup>
    </Tooltip>
  );
}
