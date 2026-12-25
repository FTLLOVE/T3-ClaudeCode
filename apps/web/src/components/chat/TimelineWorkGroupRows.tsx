import { TimelinePendingApprovalRow } from "./TimelinePendingApprovalRow";
import { commandProgramName } from "@t3tools/client-runtime/work-log/command-label";
import { DiffStatLabel } from "./DiffStatLabel";
import { WorkLogButton, WorkLogList, WorkLogRow } from "./WorkLog";
import type { WorktreeSetupSnapshot } from "@t3tools/contracts";
import { type ToolActivityIcon } from "@t3tools/contracts";
import {
  liveThoughtLine,
  resolveViewedImageAsset,
  workEntriesViewedImagePaths,
} from "@t3tools/client-runtime/work-log/presentation";
import { resolveWorkGroupScrollAnchor } from "@t3tools/client-runtime/work-log/scroll-anchor";
import { useAssetUrls } from "~/assets/assetUrls";
import { observeResize } from "~/lib/observeResize";
import { tickTextContent } from "~/lib/tickTextContent";
import { observeVisibleAnimation } from "../../lib/visibleAnimation";
import { LOCAL_CUSTOM_DESKTOP } from "../../localCustom";
import { desktopText, useIsZhLocale } from "../../localCustomI18n";
import { T, useGT, useMessages } from "gt-react";
import { memo, use, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { workEntryDisplayIndicatesToolFailure } from "../../session-logic";
import ChatMarkdown from "../ChatMarkdown";
import { assetMediaActionsSource } from "./ChatMarkdownMedia";
import { ChevronDownIcon, ChevronRightIcon, Minimize2Icon, XIcon } from "lucide-react";
import { Button } from "../ui/button";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import { getVirtualizedScrollFadeClassName } from "../ui/scroll-area";
import {
  liveWorkEntryLabel,
  readDirectories,
  readGroupPaths,
  resolveWorkGroupScrollIndex,
  shouldFollowWorkGroupAppend,
  workEntryIsVisibleInGroup,
  type MessagesTimelineRow,
} from "./MessagesTimeline.logic";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Spinner } from "../ui/spinner";
import { WorktreeSetupCard } from "./WorktreeSetupCard";
import { cn } from "~/lib/utils";
import { type TimestampFormat } from "@t3tools/contracts/settings";
import {
  TimelineRowCtx,
  TimelineRowActivityCtx,
  WorkGroupViewCtx,
  type WorkGroupViewedImage,
  type TimelineWorkEntry,
  type TimelineRow,
} from "./timelineRowContext";
import { TimelineRowTimestamp, ActivityShimmerOverlay } from "./TimelineRowParts";
import { CornerDotsIndicator, resolveCornerDotState } from "./CornerDotsIndicator";
import type { DotState } from "../../lib/cornerDots";
import {
  failedToolIconClassName,
  toolIconAcceptsTint,
  type WorkEntryIconName,
  ToolActivityIconView,
} from "./TimelineToolActivityIcon";
import {
  useThreadReadTarget,
  threadReadLabel,
  ThreadReadLabel,
  ReasoningTraceContent,
  SimpleWorkEntryRow,
} from "./TimelineWorkEntryRow";
import {
  thoughtPreviewPlugins,
  THOUGHT_PREVIEW_SOURCE_MAX_LENGTH,
  toolGroupSummaryIconName,
  workEntryIconName,
} from "./TimelineWorkEntryRow.logic";
import { formatWorkingTimerNow } from "./TimelineWorkGroupRows.logic";

export const WorkGroupSection = memo(function WorkGroupSection({
  anchorKey,
  disclosureAnchorKey = anchorKey,
  groupedEntries,
  isExpandedToolGroup,
  displayLabel,
}: {
  anchorKey: string;
  disclosureAnchorKey?: string;
  groupedEntries: Extract<MessagesTimelineRow, { kind: "work" }>["groupedEntries"];
  isExpandedToolGroup: boolean;
  displayLabel?: string | undefined;
}) {
  const {
    workspaceRoot,
    routeThreadKey,
    onToggleWorkEntry,
    onWorkEntryContentReady,
    pendingApprovals,
  } = use(TimelineRowCtx);
  const gt = useGT();
  const nonEmptyEntries = groupedEntries.filter((entry) => {
    const item = entry.projectedItem?.item;
    return (
      (item?.type === "approval_request" && pendingApprovals.has(item.requestId)) ||
      workEntryIsVisibleInGroup(entry, isExpandedToolGroup)
    );
  });

  if (nonEmptyEntries.length === 0) return null;
  if (isExpandedToolGroup && nonEmptyEntries.every((entry) => entry.itemType === "reasoning")) {
    return <ReasoningTraceContent entries={nonEmptyEntries} />;
  }
  if (isExpandedToolGroup) {
    return (
      <>
        {displayLabel && <div className="mb-1.5 text-sm text-secondary-label">{displayLabel}</div>}
        <ExpandedWorkGroupEntries
          key={`${routeThreadKey}:${anchorKey}`}
          anchorKey={anchorKey}
          disclosureAnchorKey={disclosureAnchorKey}
          entries={nonEmptyEntries}
          groupedEntries={groupedEntries}
          workspaceRoot={workspaceRoot}
        />
      </>
    );
  }

  return (
    <section aria-label={gt("Activity")}>
      {nonEmptyEntries.map((workEntry) => (
        <SimpleWorkEntryRow
          key={workEntry.id}
          workEntry={workEntry}
          workspaceRoot={workspaceRoot}
          displayLabel={displayLabel}
          onToggleEntry={(collapsed) =>
            onToggleWorkEntry(disclosureAnchorKey, collapsed, workEntry.id)
          }
          onContentReady={() => onWorkEntryContentReady?.(disclosureAnchorKey, workEntry.id)}
        />
      ))}
    </section>
  );
});

function WorkingTimer({ createdAt }: { createdAt: string }) {
  const { activeThreadEnvironmentId } = use(TimelineRowCtx);
  return (
    <span
      ref={tickTextContent(() => formatWorkingTimerNow(createdAt, activeThreadEnvironmentId), true)}
      className="tabular-nums"
    />
  );
}

const compactWorkEntryHeight = LOCAL_CUSTOM_DESKTOP ? 36 : 24;

// The thumbnail strip below the group is its own virtualized row, so the gallery an expanded
// entry opens is built from the same entries rather than from the strip's mounted images.
function useWorkGroupViewedImages(
  groupedEntries: ReadonlyArray<TimelineWorkEntry>,
): ReadonlyArray<WorkGroupViewedImage> {
  const { threadRef, workspaceRoot, activeThreadEnvironmentId } = use(TimelineRowCtx);
  const gt = useGT();
  const fallbackName = gt("image", { $context: "fallback name of an image without alt text" });
  const viewed = threadRef
    ? workEntriesViewedImagePaths(groupedEntries).flatMap((path) => {
        const asset = resolveViewedImageAsset(path, {
          threadId: threadRef.threadId,
          workspaceRoot,
        });
        return asset ? [{ path, asset }] : [];
      })
    : [];
  const environmentId = threadRef?.environmentId ?? activeThreadEnvironmentId;
  const urls = useAssetUrls(
    environmentId,
    viewed.map(({ asset }) => asset.resource),
  );
  return viewed.map(({ path, asset }, index) => {
    const url = urls[index];
    if (!url) return { path, item: null };
    const src = url + asset.srcFragment;
    const name = asset.alt.trim() || fallbackName;
    return {
      path,
      item: {
        src,
        name,
        actionsSource: assetMediaActionsSource({
          environmentId,
          resource: asset.resource,
          kind: "image",
          name: asset.alt || fallbackName,
          src,
          workspaceRoot,
        }),
      },
    };
  });
}

function ExpandedWorkGroupEntries({
  anchorKey,
  disclosureAnchorKey,
  entries,
  groupedEntries,
  workspaceRoot,
}: {
  anchorKey: string;
  disclosureAnchorKey: string;
  entries: TimelineWorkEntry[];
  groupedEntries: ReadonlyArray<TimelineWorkEntry>;
  workspaceRoot: string | undefined;
}) {
  const {
    workGroupViewState: viewState,
    onToggleWorkEntry,
    onWorkEntryContentReady,
  } = use(TimelineRowCtx);
  const { isWorking } = use(TimelineRowActivityCtx);
  const gt = useGT();
  const [initialScrollIndex] = useState(() =>
    resolveWorkGroupScrollIndex(entries, viewState.scrollPositions.get(anchorKey)),
  );
  const [restoringPosition, setRestoringPosition] = useState(initialScrollIndex !== undefined);
  const listRef = useRef<LegendListRef>(null);
  const [expandedContentHeight, setExpandedContentHeight] = useState(0);
  const [fades, setFades] = useState({
    top: false,
    bottom: false,
    nearBottom: true,
    viewportHeight: 0,
  });
  const [appendState, setAppendState] = useState({ entries, follow: false });
  // Capture the pre-change edge once per incoming array, before new layout
  // metrics arrive. Edge/viewport changes never turn a status update into a follow.
  if (appendState.entries !== entries) {
    setAppendState({
      entries,
      follow:
        fades.viewportHeight > 0 &&
        shouldFollowWorkGroupAppend(appendState.entries, entries, fades.nearBottom ? 0 : Infinity),
    });
  }

  const viewedImages = useWorkGroupViewedImages(groupedEntries);
  const paths = LOCAL_CUSTOM_DESKTOP ? readGroupPaths(entries, workspaceRoot, true) : undefined;
  const groupView = {
    // 虚拟列表会复用节点，末项按过滤后的记录判断。
    lastEntryId: entries.at(-1)?.id,
    readDirectories: paths ? readDirectories(paths, workspaceRoot) : undefined,
    state: viewState,
    viewedImages,
    onToggleEntry: (collapsed: boolean, entryId: string) =>
      onToggleWorkEntry(disclosureAnchorKey, collapsed, entryId),
    onContentReady: (entryId: string) => onWorkEntryContentReady?.(disclosureAnchorKey, entryId),
  };
  const updateScrollFades = () => {
    const element = listRef.current?.getScrollableNode();
    if (!element) return;
    const distanceFromEnd = element.scrollHeight - element.clientHeight - element.scrollTop;
    const viewportHeight = element.clientHeight;
    const top = element.scrollTop > 1;
    const bottom = distanceFromEnd > 1;
    const nearBottom = distanceFromEnd <= 24;
    setFades((previous) =>
      previous.top === top &&
      previous.bottom === bottom &&
      previous.nearBottom === nearBottom &&
      previous.viewportHeight === viewportHeight
        ? previous
        : { top, bottom, nearBottom, viewportHeight },
    );
  };

  const handleScroll = () => {
    const state = listRef.current?.getState();
    const position = state && resolveWorkGroupScrollAnchor(state);
    if (position) {
      viewState.scrollPositions.set(anchorKey, {
        entryId: position.rowId,
        offset: position.offsetWithinRow,
      });
    }
    updateScrollFades();
  };

  const handleLoad = () => {
    const list = listRef.current;
    const element = list?.getScrollableNode();
    if (initialScrollIndex && list && element) {
      // Bootstrap can report the restored target before the DOM has applied it.
      // Reconcile once at load, before releasing the measured anchor row.
      const offset = Math.max(
        0,
        Math.min(list.getState().scroll, element.scrollHeight - element.clientHeight),
      );
      if (Math.abs(element.scrollTop - offset) > 1) {
        void list.scrollToOffset({ offset, animated: false });
      }
    }
    setRestoringPosition(false);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes the list scroller and its content with ResizeObserver to update scroll fades
  useLayoutEffect(() => {
    const element = listRef.current?.getScrollableNode();
    if (!element) return;
    updateScrollFades();
    const content = element.firstElementChild;
    return observeResize(content ? [element, content] : element, updateScrollFades);
  }, [updateScrollFades]);

  const renderEntry = ({ item }: { item: TimelineWorkEntry }) => (
    <SimpleWorkEntryRow key={item.id} workEntry={item} workspaceRoot={workspaceRoot} />
  );

  const updateExpandedContentHeight = () => {
    const state = listRef.current?.getState();
    let height = 0;
    for (const entryId of viewState.expandedEntries) {
      if (state?.indexByKey(entryId) === undefined) continue;
      height += Math.max(
        0,
        (state.sizes.get(entryId) ?? compactWorkEntryHeight) - compactWorkEntryHeight,
      );
    }
    setExpandedContentHeight(height);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads expanded row sizes from LegendList's measured state after layout
  useLayoutEffect(updateExpandedContentHeight, [entries, updateExpandedContentHeight]);

  return (
    <WorkGroupViewCtx value={groupView}>
      <WorkLogList>
        <LegendList
          ref={listRef}
          data={entries}
          extraData={workspaceRoot}
          keyExtractor={workEntryKey}
          renderItem={renderEntry}
          estimatedItemSize={compactWorkEntryHeight}
          drawDistance={240}
          recycleItems
          {...(initialScrollIndex
            ? { initialScrollIndex }
            : LOCAL_CUSTOM_DESKTOP && isWorking && entries.length > 32
              ? { initialScrollAtEnd: true }
              : {})}
          maintainScrollAtEnd={
            appendState.follow ? { animated: false, on: { dataChange: true } } : false
          }
          maintainScrollAtEndThreshold={1 / Math.max(1, fades.viewportHeight)}
          // Measure the restored row even when an intra-row offset puts its
          // estimated bounds outside the list's small bootstrap render window.
          {...(restoringPosition && initialScrollIndex
            ? { alwaysRender: { indices: [initialScrollIndex.index] } }
            : {})}
          maintainVisibleContentPosition
          onLoad={handleLoad}
          onScroll={handleScroll}
          onLayout={updateScrollFades}
          onItemSizeChanged={updateExpandedContentHeight}
          tabIndex={0}
          role="region"
          aria-label={gt("Tool calls")}
          data-tool-group-scroll
          style={{
            maxHeight:
              LOCAL_CUSTOM_DESKTOP && entries.length <= 32
                ? "none"
                : `calc(min(18rem, 50dvh) + ${expandedContentHeight}px)`,
          }}
          className={cn(
            "scrollbar-gutter-stable scroll-py-6 overflow-x-hidden rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
            getVirtualizedScrollFadeClassName(fades),
          )}
        />
      </WorkLogList>
    </WorkGroupViewCtx>
  );
}

const workEntryKey = (entry: TimelineWorkEntry) => entry.id;

// 命令行模型也会用终端完成读取和搜索，按实际动作选择原有的圆点动效。
function activityDots(entry: TimelineWorkEntry, icon: WorkEntryIconName): DotState {
  if (entry.itemType === "reasoning") return "think";
  if (entry.command && entry.itemType === "command_execution") {
    const program = commandProgramName(entry.command);
    if (program === "rg" || program === "grep" || program === "find" || program === "fd")
      return "search";
    if (program === "cat" || program === "head" || program === "tail" || program === "ls")
      return "read";
    if (program === "apply_patch" || program === "patch") return "write";
  }
  return resolveCornerDotState(icon);
}

export function WorkingTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "working" }> }) {
  const {
    isCompacting,
    isPreparingWorktree,
    backgroundWorktreeSetup,
    liveSummaryId,
    liveSummaryEntry,
    liveSummaryProgress,
    summaryExpanded,
    liveAnswerPreview,
    providerStartingLabel,
    awaitingUser,
  } = use(TimelineRowActivityCtx);
  const ctx = use(TimelineRowCtx);
  const resolve = useMessages();
  const isZh = useIsZhLocale();
  const [microDrawerKey, setMicroDrawerKey] = useState<string | null>(null);
  const compacting = row.compacting === true || isCompacting;
  if (liveSummaryId && !isPreparingWorktree && !compacting) {
    const waiting = awaitingUser || ctx.pendingApprovals.size > 0;
    const progress = row.progress ?? liveSummaryProgress;
    const active = progress?.active ?? liveSummaryEntry;
    const rawFallbackStatus = waiting
      ? isZh
        ? "等待确认"
        : "Waiting for input"
      : providerStartingLabel !== null
        ? resolve(providerStartingLabel)
        : liveAnswerPreview || (isZh ? "正在处理" : "Working");
    const status =
      progress?.label ??
      (isZh && !/\p{Script=Han}/u.test(rawFallbackStatus) ? "正在处理" : rawFallbackStatus);
    const recentSteps = LOCAL_CUSTOM_DESKTOP ? progress?.recentSteps : undefined;
    const canExpandFullDetails = progress?.canExpandFullDetails !== false;
    const canOpenMicroDrawer =
      LOCAL_CUSTOM_DESKTOP && progress?.expandable !== false && Boolean(recentSteps?.length);
    const microDrawerOpen =
      !summaryExpanded && canOpenMicroDrawer && microDrawerKey === liveSummaryId;
    const isRowExpanded = Boolean(summaryExpanded) || microDrawerOpen;
    const Chevron = isRowExpanded ? ChevronDownIcon : ChevronRightIcon;
    const isAnimated = !waiting && (!progress || Boolean(active));
    const stageLabel = LOCAL_CUSTOM_DESKTOP ? (progress?.stageLabel ?? null) : null;
    const milestoneLabel = LOCAL_CUSTOM_DESKTOP ? (progress?.milestoneLabel ?? null) : null;
    const metaLabel = progress?.metaLabel ?? null;
    const transitionKey = progress?.transitionKey ?? `${liveSummaryEntry?.id ?? "idle"}:${status}`;
    const handleToggleSummary = () => {
      if (summaryExpanded) {
        setMicroDrawerKey(null);
        ctx.onToggleWorkGroup(liveSummaryId, row.id);
        return;
      }
      if (canOpenMicroDrawer) {
        setMicroDrawerKey((prev) => (prev === liveSummaryId ? null : liveSummaryId));
        return;
      }
      ctx.onToggleWorkGroup(liveSummaryId, row.id);
    };
    const handleExpandAllDetails = () => {
      setMicroDrawerKey(null);
      ctx.onToggleWorkGroup(liveSummaryId, row.id);
    };
    const content = (
      <>
        {isAnimated ? (
          <CornerDotsIndicator
            state={
              active && active !== "thinking"
                ? activityDots(active, workEntryIconName(active))
                : "think"
            }
            poolKey={`summary:${ctx.routeThreadKey}`}
            size={18}
          />
        ) : null}
        {stageLabel ? (
          <span className="shrink-0 rounded bg-muted/70 px-1.5 py-0.5 text-2xs font-medium leading-none text-foreground/75">
            {stageLabel}
          </span>
        ) : null}
        <Tooltip>
          <TooltipTrigger render={<span className="min-w-0 truncate text-left" dir="auto" />}>
            <span key={transitionKey} className="t3-live-status-enter block truncate">
              {isAnimated ? (
                <span ref={observeVisibleAnimation} className="live-tool-shine">
                  {status}
                </span>
              ) : (
                status
              )}
            </span>
          </TooltipTrigger>
          <TooltipPopup>{status}</TooltipPopup>
        </Tooltip>
        {milestoneLabel ? (
          <span
            className={cn(
              "shrink-0 whitespace-nowrap text-xs tabular-nums",
              progress?.milestoneTone === "error"
                ? "text-destructive/80"
                : "text-muted-foreground/75",
            )}
          >
            · {milestoneLabel}
          </span>
        ) : null}
        {metaLabel ? (
          <span
            className={cn(
              "shrink-0 whitespace-nowrap text-xs tabular-nums",
              progress?.metaTone === "error" ? "text-destructive/80" : "text-muted-foreground/75",
            )}
          >
            · {metaLabel}
          </span>
        ) : null}
        {row.createdAt ? (
          <span className="shrink-0 whitespace-nowrap tabular-nums">
            · <WorkingTimer createdAt={row.createdAt} />
          </span>
        ) : null}
      </>
    );
    const rowClass =
      "flex min-h-6 min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap px-1 text-sm leading-relaxed text-muted-foreground";
    return (
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          {progress?.expandable === false ? (
            <div className={rowClass}>{content}</div>
          ) : (
            <button
              type="button"
              aria-expanded={isRowExpanded}
              data-scroll-anchor-ignore
              onClick={handleToggleSummary}
              className={cn(
                rowClass,
                "cursor-pointer rounded-md hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
              )}
            >
              {content}
              <Chevron aria-hidden className="size-3.5 shrink-0" />
            </button>
          )}
          {backgroundWorktreeSetup && row.id === "working-indicator-row" ? (
            <BackgroundWorktreeSetupChip snapshot={backgroundWorktreeSetup} />
          ) : null}
        </div>
        {microDrawerOpen && recentSteps ? (
          <div className="mt-1 ml-2.5 max-w-full border-l border-border/70 py-1 pl-3">
            <ul className="space-y-1">
              {recentSteps.map((step) => (
                <li key={step.id} className="flex min-w-0 items-center gap-2 text-xs leading-5">
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      step.status === "failed"
                        ? "bg-destructive"
                        : step.status === "running"
                          ? "bg-desktop-accent"
                          : "bg-muted-foreground/45",
                    )}
                  />
                  <span className="w-8 shrink-0 text-2xs text-muted-foreground/75">
                    {step.stageLabel}
                  </span>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate",
                            step.status === "failed" ? "text-destructive/90" : "text-foreground/85",
                          )}
                        />
                      }
                    >
                      {step.label}
                    </TooltipTrigger>
                    <TooltipPopup>{step.label}</TooltipPopup>
                  </Tooltip>
                </li>
              ))}
            </ul>
            {canExpandFullDetails ? (
              <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border/40 pt-1">
                <button
                  type="button"
                  data-scroll-anchor-ignore
                  onClick={handleExpandAllDetails}
                  className="cursor-pointer rounded px-0.5 text-2xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                >
                  {progress?.totalSteps && progress.totalSteps > 0
                    ? desktopText(isZh, "Expand all details ({value} steps)", progress.totalSteps)
                    : desktopText(isZh, "View raw activity")}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }
  const shimmer = isPreparingWorktree || compacting;
  const label = isPreparingWorktree ? (
    <T>Setting up worktree…</T>
  ) : compacting ? (
    <CompactingLabel createdAt={row.createdAt} />
  ) : row.createdAt ? (
    <T>
      Working for <WorkingTimer createdAt={row.createdAt} />
    </T>
  ) : (
    <T>Working...</T>
  );
  return (
    <div className="border-b border-border/60 pb-2 pt-1">
      <div className="flex h-6 min-w-0 items-baseline gap-2 px-1 text-sm leading-relaxed text-muted-foreground tabular-nums">
        <span
          ref={shimmer ? observeVisibleAnimation : undefined}
          className="relative shrink-0 overflow-hidden whitespace-nowrap"
        >
          {label}
          {shimmer ? <ActivityShimmerOverlay>{label}</ActivityShimmerOverlay> : null}
        </span>
        {backgroundWorktreeSetup ? (
          <BackgroundWorktreeSetupChip snapshot={backgroundWorktreeSetup} />
        ) : null}
      </div>
    </div>
  );
}

function BackgroundWorktreeSetupChip({ snapshot }: { snapshot: WorktreeSetupSnapshot }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const terminalId = snapshot.setupScript?.terminalId ?? null;
  const openTerminal = ctx.onOpenWorktreeSetupTerminal;
  const onOpenTerminal = openTerminal && terminalId ? () => openTerminal(terminalId) : null;
  const scriptName = snapshot.setupScript?.name ?? gt("Setup script");
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost-muted"
            size="micro"
            className="ml-auto min-w-0 shrink-0"
            aria-label={gt(
              "Background setup is still running: {scriptName}. Show setup progress.",
              { scriptName },
            )}
          />
        }
      >
        <Spinner className="size-3 shrink-0" />
        <span className="truncate">
          <T>Background setup</T>
        </span>
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="end" width="lg" padding="compact">
        <WorktreeSetupCard
          snapshot={snapshot}
          embedded
          onCancel={null}
          onWorkLocally={null}
          onOpenTerminal={onOpenTerminal}
        />
      </PopoverPopup>
    </Popover>
  );
}

function CompactingLabel({ createdAt }: { createdAt: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Minimize2Icon aria-hidden="true" className="size-3" />
      {createdAt ? (
        <span>
          <T>
            Compacting for <WorkingTimer createdAt={createdAt} />
          </T>
        </span>
      ) : (
        <T>Compacting…</T>
      )}
    </span>
  );
}

export function ThinkingTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "thinking" }> }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const m = useMessages();
  const {
    isCompacting,
    isPreparingWorktree,
    liveAnswerPreview,
    providerStartingLabel,
    awaitingUser,
  } = use(TimelineRowActivityCtx);
  if (isPreparingWorktree || isCompacting) return <WorkLogRow label="" />;
  // A failed group keeps this disclosure while an approval waits, but nothing is thinking then.
  const live = !awaitingUser && ctx.pendingApprovals.size === 0;
  const activity = (
    <LiveActivityRow
      label={
        (providerStartingLabel === null ? null : m(providerStartingLabel)) ??
        row.label ??
        liveAnswerPreview ??
        gt("Thinking")
      }
      iconName="brain"
      dotState={providerStartingLabel !== null ? "default" : "think"}
      active={live}
      shimmer={live}
    />
  );
  const { groupId } = row;
  if (groupId === undefined)
    return LOCAL_CUSTOM_DESKTOP && row.createdAt && live ? (
      <div className="flex items-center gap-2">
        <div className="min-w-0">{activity}</div>
        <span className="shrink-0 text-xs text-muted-foreground">
          <WorkingTimer createdAt={row.createdAt} />
        </span>
      </div>
    ) : (
      activity
    );
  return (
    <button
      type="button"
      className="group/live-work flex min-h-6 w-full max-w-full cursor-pointer items-center rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      aria-expanded={row.expanded === true}
      onClick={() => ctx.onToggleWorkGroup(groupId, row.id)}
    >
      {activity}
    </button>
  );
}

function LiveActivityRow({
  label,
  iconName,
  dotState,
  toolIcon,
  failed = false,
  active = false,
  shimmer = false,
}: {
  label: ReactNode;
  iconName?: WorkEntryIconName;
  dotState?: DotState | undefined;
  toolIcon?: ToolActivityIcon | undefined;
  failed?: boolean;
  active?: boolean;
  shimmer?: boolean;
}) {
  const animated = active && !failed;
  const showReplyDots = LOCAL_CUSTOM_DESKTOP && animated && iconName !== undefined;
  const showShimmer = animated && shimmer && !showReplyDots;
  return (
    <div
      ref={animated ? observeVisibleAnimation : undefined}
      className="relative min-h-6 w-fit max-w-full min-w-0 overflow-hidden rounded-md text-sm leading-relaxed"
    >
      <LiveActivityContent
        label={label}
        iconName={iconName}
        dotState={dotState}
        toolIcon={toolIcon}
        failed={failed}
        announceFailure={failed}
        active={animated && !shimmer && !showReplyDots}
        showReplyDots={showReplyDots}
      />
      {showShimmer ? (
        <ActivityShimmerOverlay>
          <LiveActivityContent label={label} iconName={iconName} toolIcon={toolIcon} highlighted />
        </ActivityShimmerOverlay>
      ) : null}
    </div>
  );
}

function LiveActivityContent({
  label,
  iconName,
  dotState,
  toolIcon,
  failed = false,
  announceFailure = false,
  active = false,
  highlighted = false,
  showReplyDots = false,
}: {
  label: ReactNode;
  iconName: WorkEntryIconName | undefined;
  dotState?: DotState | undefined;
  toolIcon?: ToolActivityIcon | undefined;
  failed?: boolean;
  announceFailure?: boolean;
  active?: boolean;
  highlighted?: boolean;
  showReplyDots?: boolean;
}) {
  const { routeThreadKey } = use(TimelineRowCtx);
  const gt = useGT();
  const showTrailingFailureMark =
    failed && iconName !== undefined && !toolIconAcceptsTint(toolIcon);
  const resolvedDotState = dotState ?? resolveCornerDotState(iconName);

  return (
    <WorkLogRow
      icon={
        iconName ? (
          <span
            className={cn(
              "flex size-4 items-center justify-center",
              failed
                ? failedToolIconClassName
                : highlighted
                  ? "text-foreground"
                  : "text-icon-muted",
            )}
            role={announceFailure ? "img" : undefined}
            aria-label={announceFailure ? gt("Tool call failed") : undefined}
          >
            {showReplyDots ? (
              <CornerDotsIndicator state={resolvedDotState} poolKey={routeThreadKey} size={18} />
            ) : (
              <ToolActivityIconView
                icon={toolIcon}
                fallbackName={iconName}
                className="block size-4 shrink-0 stroke-2"
                muted={!highlighted}
              />
            )}
          </span>
        ) : null
      }
      label={
        <span
          className={cn(
            "block truncate",
            (highlighted || showReplyDots) && "text-foreground",
            active && "live-tool-shine",
          )}
        >
          {label}
        </span>
      }
      trailing={
        showTrailingFailureMark ? (
          <XIcon aria-hidden className={cn("size-3 shrink-0", failedToolIconClassName)} />
        ) : null
      }
    />
  );
}

export function LiveWorkEntryTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "work-live" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const m = useMessages();
  const threadTarget = useThreadReadTarget(row.entry, ctx.activeThreadEnvironmentId);
  const { activeTurnStartedAt, awaitingUser } = use(TimelineRowActivityCtx);
  const active =
    row.active && (!LOCAL_CUSTOM_DESKTOP || (!awaitingUser && !ctx.pendingApprovals.size));
  const iconName = workEntryIconName(row.entry);
  const zh = useIsZhLocale();
  const files =
    LOCAL_CUSTOM_DESKTOP && active
      ? readGroupPaths(row.groupedEntries, ctx.workspaceRoot)
      : undefined;
  const label = files?.size
    ? zh
      ? `正在读取 ${files.size} 个文件`
      : `Reading ${files.size} ${files.size === 1 ? "file" : "files"}`
    : liveWorkEntryLabel(row.entry, ctx.workspaceRoot, active, m);
  const threadLabel = threadReadLabel(label, row.entry, threadTarget, m);

  const item = row.entry.projectedItem?.item;
  const pendingApproval =
    item?.type === "approval_request" ? ctx.pendingApprovals.get(item.requestId) : undefined;
  if (pendingApproval) return <TimelinePendingApprovalRow approval={pendingApproval} />;

  const failed = workEntryDisplayIndicatesToolFailure(row.entry);
  const thoughtLine =
    row.thought && !row.expanded
      ? liveThoughtLine((row.thought.detail ?? "").slice(0, THOUGHT_PREVIEW_SOURCE_MAX_LENGTH))
      : "";
  const thoughtIsStatus = thoughtLine !== "" && row.entry === row.thought;

  return (
    <button
      type="button"
      className={cn(
        "group/live-work flex w-full max-w-full cursor-pointer rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
        thoughtLine ? "flex-col items-start" : "min-h-6 items-center",
      )}
      aria-label={
        failed
          ? gt("{label}, tool call failed", {
              label: `${thoughtLine ? `${thoughtLine} ` : ""}${threadLabel?.text ?? label}`,
            })
          : undefined
      }
      aria-expanded={row.expanded}
      onClick={() => ctx.onToggleWorkGroup(row.groupId, row.id)}
    >
      {thoughtLine ? (
        <WorkLogRow
          icon={
            <span className="flex size-4 items-center justify-center text-icon-muted">
              <ToolActivityIconView
                icon={undefined}
                fallbackName="brain"
                className="block size-4 shrink-0 stroke-2"
                muted
              />
            </span>
          }
          label={
            <span className="line-clamp-4">
              <ChatMarkdown
                inline
                text={thoughtLine}
                cwd={ctx.markdownCwd}
                parseRawHtml={false}
                extraRemarkPlugins={thoughtPreviewPlugins(gt("Thought"))}
              />
            </span>
          }
          wrapLabel
        />
      ) : null}
      <LiveActivityRow
        label={
          thoughtIsStatus ? (
            row.active ? (
              gt("Thinking")
            ) : (
              gt("Thought")
            )
          ) : row.entry.itemType === "reasoning" ? (
            <ChatMarkdown
              inline
              text={(row.entry.detail ?? label).slice(0, THOUGHT_PREVIEW_SOURCE_MAX_LENGTH)}
              cwd={ctx.markdownCwd}
              parseRawHtml={false}
              extraRemarkPlugins={
                row.active
                  ? thoughtPreviewPlugins(gt("Thinking"))
                  : thoughtPreviewPlugins(gt("Thought"))
              }
            />
          ) : threadLabel ? (
            <ThreadReadLabel
              label={threadLabel}
              environmentId={ctx.activeThreadEnvironmentId}
              linked={false}
            />
          ) : (
            label
          )
        }
        iconName={iconName}
        dotState={LOCAL_CUSTOM_DESKTOP && active ? activityDots(row.entry, iconName) : undefined}
        toolIcon={row.entry.toolIcon ?? row.entry.toolSource?.icon}
        failed={failed}
        active={active}
      />
      {LOCAL_CUSTOM_DESKTOP && !thoughtLine ? (
        <span className="inline-flex shrink-0 items-center gap-1.5 pl-1.5 text-xs text-muted-foreground">
          {!files && row.groupedEntries.length > 1 ? (
            <span>×{row.groupedEntries.length}</span>
          ) : null}
          {active && activeTurnStartedAt ? <WorkingTimer createdAt={activeTurnStartedAt} /> : null}
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 motion-safe:transition-transform", row.expanded && "rotate-90")}
          />
        </span>
      ) : null}
    </button>
  );
}

export function WorkGroupToggleTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "work-toggle" }>;
}) {
  const ctx = use(TimelineRowCtx);
  return (
    <WorkGroupHeader
      stat={row.stat}
      label={row.summary}
      iconName={row.toolSurface ?? toolGroupSummaryIconName(row.summaryKind)}
      toolIcon={row.toolIcon}
      failed={row.hasFailure}
      expanded={row.expanded}
      createdAt={row.createdAt}
      timestampFormat={ctx.timestampFormat}
      onToggle={() => ctx.onToggleWorkGroup(row.groupId, row.id)}
    />
  );
}

function WorkGroupHeader(props: {
  stat?: { additions: number; deletions: number } | undefined;
  label: string;
  iconName: WorkEntryIconName;
  toolIcon?: ToolActivityIcon | undefined;
  failed?: boolean | undefined;
  expanded: boolean;
  createdAt: string;
  timestampFormat: TimestampFormat;
  onToggle: () => void;
}) {
  const gt = useGT();
  return (
    <WorkLogButton
      aria-label={
        props.failed ? gt("{label}, tool call failed", { label: props.label }) : props.label
      }
      aria-expanded={props.expanded}
      onClick={props.onToggle}
      icon={
        <ToolActivityIconView
          icon={props.toolIcon}
          fallbackName={props.iconName}
          className="size-4 shrink-0 stroke-2 text-icon-muted"
          muted
        />
      }
      label={
        LOCAL_CUSTOM_DESKTOP ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate">{props.label}</span>
            {props.stat ? (
              <DiffStatLabel {...props.stat} layout="inline" className="shrink-0 text-xs" />
            ) : null}
            {props.failed ? <XIcon className="size-3.5 shrink-0 text-destructive" /> : null}
            <ChevronRightIcon
              aria-hidden
              className={cn(
                "size-3.5 shrink-0 motion-safe:transition-transform",
                props.expanded && "rotate-90",
              )}
            />
          </span>
        ) : (
          <span className="block truncate">{props.label}</span>
        )
      }
      trailing={
        <TimelineRowTimestamp createdAt={props.createdAt} timestampFormat={props.timestampFormat} />
      }
    />
  );
}
