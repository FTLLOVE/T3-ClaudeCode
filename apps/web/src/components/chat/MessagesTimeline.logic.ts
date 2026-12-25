import { desktopText, isActiveLocaleZh } from "~/localCustomI18n";
import * as DateTime from "effect/DateTime";
import { msg } from "gt-react";
import { worktreeSetupAgentStarted } from "@t3tools/client-runtime/worktree-setup";
import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import {
  isLiveSubagentTurnItem,
  waitingOnSubagentsLabel,
} from "@t3tools/client-runtime/state/subagentRuntime";
import * as Equal from "effect/Equal";
import { shallow } from "zustand/vanilla/shallow";
import { claudeResumeCompactionAge } from "@t3tools/shared/claudeCompaction";
import {
  IDLE_COMPACTING_LABELS,
  IDLE_COMPACTION_TITLES,
} from "@t3tools/client-runtime/user-message";
import type { HandoffTimelineRun } from "@t3tools/client-runtime/handoff";
import { renderCodexDirectivesForCopy } from "@t3tools/shared/codexMarkdownDirectives";
import {
  commandDisplayText,
  commandProgramName,
} from "@t3tools/client-runtime/work-log/command-label";
import {
  commandlessCommandLabel,
  genericCommandStatusLabel,
  liveActivityToolStatus,
  normalizeCompactToolLabel,
  resolveWorkEntryToolPresentation,
  summarizeToolGroup,
  toolGroupAction,
  toolGroupSummaryKind,
  contextCompactionTokenCounts,
  workEntriesViewedImagePaths,
  type ToolGroupSummaryKind,
  liveThoughtLine,
  workEntryHiddenByToolCallVisibility,
} from "@t3tools/client-runtime/work-log/presentation";
import {
  deriveRevertTurnCountByUserMessageId,
  isStreamingMessageTextUpdate,
  isStreamingTurnItemTextUpdate,
  timelineEntryIsPersistentResourceCard,
  workEntryDisplayIndicatesToolFailure,
  workEntryIndicatesToolSuccess,
  workEntryIndicatesToolNeutralStatus,
  workLogEntryIsToolLike,
  type TimelineEntry,
  type WorkLogEntry,
} from "../../session-logic";
import {
  type ChatMessage,
  type ProposedPlan,
  type ThreadShell,
  type TurnDiffSummary,
} from "../../types";
import {
  idleCompactionOf,
  isCompactionCommandMessage,
  isOrchestrationV2WorkActive,
  type MessageId,
  type OrchestrationV2IdleCompaction,
  type WorktreeSetupSnapshot,
  type OrchestrationV2ProjectedTurnItem,
  type RunAttemptId,
  type RuntimeRequestId,
  RunId,
  type ThreadId,
  type TurnItemId,
} from "@t3tools/contracts";
import type { ThreadRunSummary } from "@t3tools/client-runtime/state/shell";
import type { ToolCallVisibility } from "@t3tools/contracts/settings";
import { resolveT3McpToolDefinition } from "@t3tools/shared/t3McpToolPresentation";
import { compactDynamicToolOutput } from "@t3tools/shared/toolOutput";
import { htmlRenderReferencesEqual, type HtmlRenderReference } from "@t3tools/shared/htmlRender";
import { mcpAppReferencesEqual, type McpAppReference } from "@t3tools/shared/mcpApp";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { formatWorkspaceRelativePath } from "../../filePathDisplay";
import { m, type MessageResolver } from "../../i18n/messages";
import { collectToolFilePaths } from "@t3tools/shared/toolActivity";
import {
  dynamicToolTitle,
  formatReadToolLabel,
  formatSearchToolLabel,
} from "@t3tools/shared/toolActivityCopy";
import { fileDisplayName, isHostPath } from "@t3tools/shared/path";
import { LOCAL_CUSTOM_DESKTOP, type TranscriptView } from "../../localCustom";

export function timelineEntryRunId(entry: TimelineEntry): RunId | null {
  if (entry.kind === "message") {
    return entry.message.role === "assistant" ? (entry.message.runId ?? null) : null;
  }
  if (entry.kind === "proposed-plan") {
    return entry.proposedPlan.runId;
  }
  if (entry.kind === "html-render" || entry.kind === "mcp-app" || entry.kind === "sent-message") {
    return entry.runId;
  }
  return entry.kind === "work" ? (entry.entry.runId ?? null) : null;
}

function workEntryIsActiveTurnActivity(entry: WorkLogEntry): boolean {
  return (
    entry.toolLifecycleStatus === "inProgress" ||
    (entry.toolLifecycleStatus === undefined &&
      (entry.sourceActivityKind === "task.progress" || workLogEntryIsToolLike(entry)))
  );
}

function singleToolCallLabel(entry: WorkLogEntry, resolve: MessageResolver): string {
  if (entry.itemType === "reasoning") {
    return entry.detail?.trim().replace(/\s+/g, " ") || resolve(msg("Thought"));
  }
  const toolPresentation = resolveWorkEntryToolPresentation(entry, "completed", resolve);
  if (toolPresentation) return toolPresentation.displayName;
  const item = entry.structuredPayload;
  const title =
    item?.type === "dynamic_tool"
      ? dynamicToolTitle(item.toolName, item.input, item.title, resolve)
      : null;
  if (title) return title;
  if (entry.itemType === "web_search") return entry.toolTitle ?? resolve(msg("Web search"));
  return workEntryDisplayLabel(entry, undefined, resolve);
}

function workEntryToolDataRecord(entry: WorkLogEntry): Record<string, unknown> | undefined {
  return entry.toolData !== null &&
    typeof entry.toolData === "object" &&
    !Array.isArray(entry.toolData)
    ? (entry.toolData as Record<string, unknown>)
    : undefined;
}

function workEntryReadRawPaths(entry: WorkLogEntry): readonly string[] {
  const fromChanged = entry.changedFiles ?? [];
  if (fromChanged.length > 0) return fromChanged;
  const structured = entry.structuredPayload;
  if (structured?.type === "dynamic_tool") {
    const structuredPaths = collectToolFilePaths({ input: structured.input });
    if (structuredPaths.length > 0) return structuredPaths;
  }
  return collectToolFilePaths(workEntryToolDataRecord(entry));
}

function workEntryReadPaths(entry: WorkLogEntry, workspaceRoot: string | undefined): string[] {
  return workEntryReadRawPaths(entry).map((filePath) =>
    formatWorkspaceRelativePath(filePath, workspaceRoot),
  );
}

/** Components pass `useMessages()` so the label follows a language switch. */
export function workEntryDisplayLabel(
  entry: WorkLogEntry,
  workspaceRoot: string | undefined,
  resolve: MessageResolver = m,
) {
  if (entry.itemType === "system_notice") return entry.label;
  if (entry.itemType === "reasoning" || entry.tone === "thinking") {
    const thought = entry.detail?.trim().replace(/\s+/g, " ");
    return thought || entry.label;
  }
  const toolPresentation = resolveWorkEntryToolPresentation(entry, undefined, resolve);
  if (toolPresentation) return toolPresentation.displayName;
  if (entry.command?.trim()) return commandDisplayText(entry.command);
  const commandless = commandlessCommandLabel(
    entry,
    liveActivityToolStatus(entry.toolLifecycleStatus, false),
    resolve,
  );
  if (commandless) return commandless;
  const action = toolGroupAction(entry);
  if (action === "code-search" || action === "search") {
    const searchLabel =
      entry.itemType === "file_search"
        ? entry.label
        : formatSearchToolLabel(workEntryToolDataRecord(entry), resolve);
    if (searchLabel) return searchLabel;
  }
  const readPaths = action === "read" ? workEntryReadPaths(entry, workspaceRoot) : [];
  if (action === "read" && readPaths[0]) {
    return formatReadToolLabel(readPaths[0], readPaths.length - 1, resolve);
  }
  const providerRetry =
    entry.projectedItem?.item.type === "error" && entry.projectedItem.item.retry !== undefined;
  const item = entry.structuredPayload;
  const title =
    item?.type === "dynamic_tool"
      ? dynamicToolTitle(item.toolName, item.input, item.title, resolve)
      : null;
  if (title) return title;
  const compactDetail = entry.detail?.trim();
  const detailIsSearchOutput =
    (action === "code-search" || action === "search") && /[\r\n]/.test(compactDetail ?? "");
  if (compactDetail && !providerRetry && action !== "read" && !detailIsSearchOutput) {
    return compactDetail;
  }
  const [firstPath] = entry.changedFiles ?? [];
  if (firstPath) {
    const path = formatWorkspaceRelativePath(firstPath, workspaceRoot);
    return entry.changedFiles!.length === 1
      ? path
      : resolve(
          msg("{count, plural, one {{path} +{count} more} other {{path} +{count} more}}", {
            path,
            count: entry.changedFiles!.length - 1,
          }),
        );
  }
  if (action === "read" && !entry.viewedImagePath) {
    return resolve(msg("Read file"));
  }
  const heading = normalizeCompactToolLabel(entry.toolTitle || entry.label);
  return `${heading.charAt(0).toUpperCase()}${heading.slice(1)}`;
}

export function threadReadTargetId(entry: Pick<WorkLogEntry, "structuredPayload">) {
  const item = entry.structuredPayload;
  if (item?.type !== "dynamic_tool") return null;
  if (resolveT3McpToolDefinition(item.toolName)?.summaryAction !== "thread-read") return null;
  const input = item.input;
  const threadId =
    input !== null && typeof input === "object" && "threadId" in input ? input.threadId : null;
  return typeof threadId === "string" && threadId.trim().length > 0 ? threadId.trim() : null;
}

export function threadReadTargetTitle(
  shell: Pick<ThreadShell, "title" | "archivedAt" | "deletedAt"> | null,
) {
  if (!shell || shell.archivedAt !== null || shell.deletedAt !== null) return null;
  return shell.title.trim() || null;
}

export function workEntryReadOutput(
  entry: Pick<
    WorkLogEntry,
    "changedFiles" | "detail" | "viewedImagePath" | "structuredPayload" | "toolData"
  >,
  workspaceRoot: string | undefined,
): string | null {
  const paths = [
    ...new Set(
      workEntryReadRawPaths(entry as WorkLogEntry)
        .map((path) => {
          const trimmed = path.trim().replaceAll("\\", "/");
          if (!workspaceRoot || isHostPath(trimmed)) {
            return trimmed;
          }
          const root = workspaceRoot.replaceAll("\\", "/").replace(/\/+$/, "");
          const relative = trimmed.replace(/^\.\//, "").replace(/^\/+/, "");
          return `${root}/${relative}`;
        })
        .filter((path) => path.length > 0),
    ),
  ];
  if (paths.length > 0) {
    return paths.join("\n");
  }
  return null;
}

/** Components pass `useMessages()` so the label follows a language switch. */
export function liveWorkEntryLabel(
  entry: WorkLogEntry,
  workspaceRoot: string | undefined,
  active: boolean,
  resolve: MessageResolver = m,
) {
  const status = liveActivityToolStatus(entry.toolLifecycleStatus, active);
  if (entry.itemType === "reasoning") {
    return (
      entry.detail?.trim().replace(/\s+/g, " ") ||
      (status === "inProgress" ? resolve(msg("Thinking")) : resolve(msg("Thought")))
    );
  }
  const toolPresentation = resolveWorkEntryToolPresentation(
    { ...entry, toolLifecycleStatus: status },
    undefined,
    resolve,
  );
  if (toolPresentation) return toolPresentation.displayName;
  const command = entry.command?.trim();
  if (command) {
    const program = commandProgramName(command);
    if (program == null) {
      return genericCommandStatusLabel(status, resolve);
    }
    // 只提取明确的测试目标，环境变量、脚本正文和任意命令参数不进入摘要。
    if (LOCAL_CUSTOM_DESKTOP && status === "inProgress") {
      const description = commandDisplayText(command).match(
        /^(?:(?:pnpm|npm|yarn|bun|vp|go) (?:run )?(?:test|typecheck|lint|build)|(?:vitest|pytest|jest))(?: run)?(?: [\w./@-]+\.(?:[cm]?[jt]sx?|py|go))?(?=\s|$)/u,
      )?.[0];
      if (description) return resolve(msg("Running {program}", { program: description }));
    }
    return resolve(
      status === "inProgress"
        ? msg("Running {program}", { program })
        : status === "failed"
          ? msg("Failed {program}", { program })
          : status === "declined"
            ? msg("Declined {program}", { program })
            : status === "stopped"
              ? msg("Stopped {program}", { program })
              : msg("Ran {program}", { program }),
    );
  }
  return (
    commandlessCommandLabel(entry, status, resolve) ??
    workEntryDisplayLabel(entry, workspaceRoot, resolve)
  );
}

export function workEntryIsVisibleInGroup(
  entry: WorkLogEntry,
  expandedToolGroupEntry = false,
): boolean {
  if (entry.itemType === "reasoning") return Boolean(entry.detail?.trim());
  return (
    (expandedToolGroupEntry &&
      (entry.toolLifecycleStatus === "inProgress" ||
        entry.sourceActivityKind === "task.progress")) ||
    entry.toolLifecycleStatus === "stopped" ||
    !workEntryIndicatesToolNeutralStatus(entry)
  );
}
const TIMELINE_MINIMAP_ITEM_SPACING = 8;
export const TIMELINE_MINIMAP_MIN_ITEMS = 2;
export const TIMELINE_MINIMAP_TARGET_OFFSET = 24;
// Relative to the timeline, not the viewport, so an open terminal shrinks the rail and
// endpoint previews (centered on their strip) still fit above and below it.
const TIMELINE_MINIMAP_MAX_HEIGHT_CSS = "max(4rem, calc(100% - 14.75rem))";
const TIMELINE_MINIMAP_PERSISTENT_GUTTER = 48;

export interface WorkGroupScrollAnchor {
  readonly entryId: string;
  readonly offset: number;
}

export function resolveWorkGroupScrollIndex(
  entries: ReadonlyArray<{ readonly id: string }>,
  anchor: WorkGroupScrollAnchor | undefined,
): { index: number; viewOffset: number } | undefined {
  if (!anchor) return undefined;
  const index = entries.findIndex((entry) => entry.id === anchor.entryId);
  return index < 0 ? undefined : { index, viewOffset: -anchor.offset };
}

export function shouldFollowWorkGroupAppend(
  previous: ReadonlyArray<{ readonly id: string }>,
  entries: ReadonlyArray<{ readonly id: string }>,
  distanceFromEnd: number,
): boolean {
  return (
    previous.length > 0 &&
    entries.length > previous.length &&
    distanceFromEnd <= 1 &&
    previous.every((entry, index) => entry.id === entries[index]?.id)
  );
}

interface TimelineEndState {
  readonly isAtEnd?: boolean;
  readonly isNearEnd?: boolean;
  readonly contentLength?: number;
  readonly scroll?: number;
  readonly scrollLength?: number;
}

// Streaming can briefly unset isAtEnd; re-arm near the content bottom.
const TIMELINE_FOLLOW_REARM_THRESHOLD_PX = 40;

export function resolveTimelineIsAtEnd(state: TimelineEndState | undefined): boolean | undefined {
  if (!state) {
    return undefined;
  }
  const { contentLength, scroll, scrollLength } = state;
  if (contentLength === undefined || scroll === undefined || scrollLength === undefined) {
    return state.isAtEnd;
  }
  // LegendList double-subtracts the composer inset, so its isAtEnd is only a fallback.
  return contentLength - scroll - scrollLength <= TIMELINE_FOLLOW_REARM_THRESHOLD_PX;
}

export function resolveTimelineFollowEndScrollOffset(input: {
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}): number | null {
  const endOffset = Math.max(0, input.scrollHeight - input.clientHeight);
  return endOffset - input.scrollTop > 1 ? endOffset : null;
}

export function shouldReleaseAnchoredEndForOverflow(input: {
  readonly lastRowBottom: number;
  readonly viewportBottom: number;
  readonly composerInset?: number;
}): boolean {
  return input.lastRowBottom > input.viewportBottom - (input.composerInset ?? 0) - 1;
}

export function resolveTimelineMinimapHeightStyle(itemCount: number): string {
  const naturalHeight = Math.max(1, (itemCount - 1) * TIMELINE_MINIMAP_ITEM_SPACING);
  return `min(${naturalHeight}px, ${TIMELINE_MINIMAP_MAX_HEIGHT_CSS})`;
}

export function resolveTimelineMinimapTopPercent(index: number, itemCount: number): number {
  if (itemCount <= 1) {
    return 0;
  }
  return (Math.max(0, Math.min(index, itemCount - 1)) / (itemCount - 1)) * 100;
}

export function resolveTimelineMinimapIndexFromPointer(input: {
  readonly itemCount: number;
  readonly railTop: number;
  readonly railHeight: number;
  readonly pointerY: number;
}): number | null {
  if (input.itemCount <= 0 || input.railHeight <= 0) {
    return null;
  }
  if (input.itemCount === 1) {
    return 0;
  }

  const progress = Math.max(0, Math.min(1, (input.pointerY - input.railTop) / input.railHeight));
  return Math.max(0, Math.min(input.itemCount - 1, Math.round(progress * (input.itemCount - 1))));
}

/** Recheck the rendered buffer: LegendList's unbuffered range can lag during scrolling. */
export function resolveTimelineMinimapVisibleRange(state: {
  readonly startBuffered: number | null | undefined;
  readonly endBuffered: number | null | undefined;
  readonly scroll: number;
  readonly scrollLength: number;
  readonly positionAtIndex: (index: number) => number | undefined;
  readonly sizeAtIndex: (index: number) => number | undefined;
}) {
  let start: number | null = null;
  let end: number | null = null;
  if (state.startBuffered == null || state.endBuffered == null || state.startBuffered < 0) {
    return { start, end };
  }
  const bottom = state.scroll + state.scrollLength;
  for (let index = state.startBuffered; index <= state.endBuffered; index += 1) {
    const top = state.positionAtIndex(index);
    const height = state.sizeAtIndex(index);
    if (
      top != null &&
      Number.isFinite(top) &&
      top < bottom &&
      top + Math.max(1, height != null && Number.isFinite(height) ? height : 1) > state.scroll
    ) {
      start ??= index;
      end = index;
    }
  }
  return { start, end };
}

/** A turn spans its user message up to the next one, so a long reply keeps its strip lit. */
export function isTimelineMinimapTurnVisible(
  turnStartRowIndex: number,
  nextTurnStartRowIndex: number | undefined,
  visibleStart: number | null | undefined,
  visibleEnd: number | null | undefined,
): boolean {
  return (
    visibleStart != null &&
    visibleEnd != null &&
    turnStartRowIndex <= visibleEnd &&
    (nextTurnStartRowIndex === undefined || nextTurnStartRowIndex > visibleStart)
  );
}

export function resolveTimelineMinimapCurrentIndex(input: {
  readonly visibleStart: number | null | undefined;
  readonly visibleEnd: number | null | undefined;
  readonly rowIndices: ReadonlyArray<number>;
}): number | null {
  if (input.visibleStart == null || input.visibleEnd == null) {
    return null;
  }
  // User rows are ordered. Prefer the first visible prompt, then the preceding turn.
  const { rowIndices, visibleStart, visibleEnd } = input;
  let low = 0;
  let high = rowIndices.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (rowIndices[mid]! < visibleStart) low = mid + 1;
    else high = mid;
  }
  if (low < rowIndices.length && rowIndices[low]! <= visibleEnd) return low;
  return low === 0 ? null : low - 1;
}

function resolveTimelineSideGutter(viewportWidth: number, contentWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0 || !Number.isFinite(contentWidth)) {
    return 0;
  }
  return Math.max(0, (viewportWidth - Math.min(viewportWidth, contentWidth)) / 2);
}

export function resolveTimelineMinimapHasPersistentGutter(
  viewportWidth: number,
  contentWidth: number,
): boolean {
  return (
    resolveTimelineSideGutter(viewportWidth, contentWidth) >= TIMELINE_MINIMAP_PERSISTENT_GUTTER
  );
}

const TIMELINE_MINIMAP_HIT_STRIP_LEFT = 12;
const TIMELINE_MINIMAP_HIT_STRIP_MAX_WIDTH = 40;

export function resolveTimelineMinimapHitStripWidth(
  viewportWidth: number,
  contentWidth: number,
): number {
  const sideGutter = resolveTimelineSideGutter(viewportWidth, contentWidth);
  return Math.max(
    0,
    Math.min(
      TIMELINE_MINIMAP_HIT_STRIP_MAX_WIDTH,
      Math.floor(sideGutter) - TIMELINE_MINIMAP_HIT_STRIP_LEFT,
    ),
  );
}

const TIMELINE_MINIMAP_NAVIGATION_REACH = 14;

export function resolveTimelineMinimapNavigationInteractive(collapsedWidth: number): boolean {
  return collapsedWidth >= TIMELINE_MINIMAP_NAVIGATION_REACH;
}

function computeElapsedMs(startIso: string, endIso: string): number | null {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, end - start);
}

function maxIsoTimestamp(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  if (!Number.isFinite(aMs)) return b;
  if (!Number.isFinite(bMs)) return a;
  return bMs > aMs ? b : a;
}

export type TimelineLatestRun = Pick<
  ThreadRunSummary,
  "runId" | "status" | "startedAt" | "completedAt" | "turnEnded"
>;

const LIVE_ACTIVITY_ROW_ID = "live-activity-row";

interface StandardProgressRecentStep {
  readonly id: string;
  readonly stageLabel: string;
  readonly label: string;
  readonly status: "running" | "completed" | "failed";
}

interface StandardProgressRow {
  readonly label: string;
  readonly expandable: boolean;
  readonly canExpandFullDetails?: boolean;
  readonly active?: WorkLogEntry | "thinking";
  readonly showTimer?: boolean;
  readonly metaLabel?: string;
  readonly metaTone?: "muted" | "error";
  readonly stepCount?: number;
  readonly stageLabel?: string;
  readonly transitionKey?: string;
  readonly milestoneLabel?: string;
  readonly milestoneTone?: "muted" | "error";
  readonly recentSteps?: ReadonlyArray<StandardProgressRecentStep>;
  readonly totalSteps?: number;
}

export type MessagesTimelineRow = MessagesTimelineRowContent & {
  readonly continuesWorkLog?: boolean;
};

type MessagesTimelineRowContent =
  | {
      kind: "worktree-setup";
      id: string;
      createdAt: string | null;
      snapshot: WorktreeSetupSnapshot;
      embedded: boolean;
    }
  | {
      kind: "work";
      id: string;
      createdAt: string;
      groupedEntries: WorkLogEntry[];
      isExpandedToolGroup: boolean;
      displayLabel?: string;
    }
  | {
      kind: "work-live";
      id: string;
      createdAt: string;
      entry: WorkLogEntry;
      groupedEntries: WorkLogEntry[];
      groupId: string;
      expanded: boolean;
      active: boolean;
      thought?: WorkLogEntry;
    }
  | {
      kind: "working";
      id: string;
      createdAt: string | null;
      /** A running compaction owns the working row, so its divider appears only once it ends. */
      compacting?: true;
      progress?: StandardProgressRow;
    }
  | {
      kind: "thinking";
      id: string;
      createdAt: string | null;
      /** Replaces "Thinking" while the run has done nothing since launching children that still run. */
      label?: string;
      groupId?: string;
      expanded?: boolean;
    }
  | {
      kind: "work-toggle";
      id: string;
      createdAt: string;
      runId?: RunId | null;
      groupId: string;
      hiddenCount: number;
      expanded: boolean;
      summary: string;
      summaryKind: ToolGroupSummaryKind;
      stat?: ReturnType<typeof editStat>;
      toolSurface?: WorkLogEntry["toolSurface"];
      toolIcon?: WorkLogEntry["toolIcon"];
      hasFailure: boolean;
    }
  | {
      /** Images the agent opened in the tool group above, kept visible while the group is collapsed. */
      kind: "viewed-images";
      id: string;
      createdAt: string;
      paths: ReadonlyArray<string>;
    }
  | {
      kind: "turn-fold";
      deferredWorkItemIds?: ReadonlyArray<string>;
      id: string;
      createdAt: string;
      runId: RunId;
      label: string;
      expanded: boolean;
    }
  | {
      kind: "attempt-fold";
      deferredWorkItemIds?: ReadonlyArray<string>;
      id: string;
      createdAt: string;
      runId: RunId;
      attemptId: RunAttemptId;
      label: string;
      expanded: boolean;
    }
  | {
      kind: "context-compaction";
      id: string;
      createdAt: string;
      label: string;
      tokenCounts: ReturnType<typeof contextCompactionTokenCounts>;
      active: boolean;
      /** Replaces "Context compacted" when T3 Code compacted without being asked. */
      title?: string;
      /** The compaction finished, so `title` names it. */
      compacted?: true;
      failed?: true;
      /** The provider's reason, when a failed compaction gave one. */
      failure?: string;
    }
  | {
      kind: "message";
      id: string;
      createdAt: string;
      message: ChatMessage;
      projectedItem?: OrchestrationV2ProjectedTurnItem;
      showAssistantMeta: boolean;
      suppressEmptyResponse?: boolean;
      showAssistantCopyButton: boolean;
      assistantCopyStreaming: boolean;
      assistantTurnDiffSummary?: TurnDiffSummary | undefined;
      revertTurnCount?: number | undefined;
      /** Another of your messages follows directly, so the two sit closer together. */
      groupedWithNext?: boolean;
      /** Another of your messages sits directly above, so the joined corners tighten. */
      groupedWithPrevious?: boolean;
      /** Set when the message above is a steer too, so the label shows once. */
      continuesSteer?: boolean;
    }
  | {
      kind: "assistant-meta";
      projectedItem?: OrchestrationV2ProjectedTurnItem;
      id: string;
      createdAt: string;
      message: ChatMessage;
      showAssistantCopyButton: boolean;
      assistantCopyStreaming: boolean;
    }
  | {
      kind: "event";
      id: string;
      createdAt: string;
      projectedItem: OrchestrationV2ProjectedTurnItem;
      subagents?: ReadonlyArray<OrchestrationV2ProjectedTurnItem>;
      resourceSummary?: boolean;
    }
  | {
      kind: "proposed-plan";
      id: string;
      createdAt: string;
      proposedPlan: ProposedPlan;
    }
  | {
      kind: "html-render";
      id: string;
      createdAt: string;
      htmlRender: HtmlRenderReference;
    }
  | {
      kind: "sent-message";
      id: string;
      createdAt: string;
      text: string;
    }
  | {
      kind: "mcp-app";
      id: string;
      createdAt: string;
      sourceThreadId: ThreadId;
      itemId: TurnItemId;
      revision: string;
      mcpApp: McpAppReference;
    };

function workGroupId(timelineEntryId: string): string {
  return `work-group:${timelineEntryId}`;
}

function expandedWorkGroupRow(
  groupId: string,
  createdAt: string,
  groupedEntries: WorkLogEntry[],
): Extract<MessagesTimelineRow, { kind: "work" }> {
  return {
    kind: "work",
    id: `${groupId}:details`,
    createdAt,
    groupedEntries,
    isExpandedToolGroup: true,
  };
}

function viewedImagesRows(
  groupId: string,
  createdAt: string,
  groupedEntries: ReadonlyArray<WorkLogEntry>,
): Array<Extract<MessagesTimelineRow, { kind: "viewed-images" }>> {
  const paths = workEntriesViewedImagePaths(groupedEntries);
  return paths.length === 0
    ? []
    : [{ kind: "viewed-images", id: `${groupId}:viewed-images`, createdAt, paths }];
}

export function resolveAssistantMessageCopyState({
  text,
  showCopyButton,
  streaming,
}: {
  text: string | null;
  showCopyButton: boolean;
  streaming: boolean;
}) {
  const hasText = text !== null && text.trim().length > 0;
  const visible = showCopyButton && hasText && !streaming;
  return {
    text: hasText ? (visible ? renderCodexDirectivesForCopy(text) : text) : null,
    visible,
  };
}

function deriveTerminalAssistantMessageIds(timelineEntries: ReadonlyArray<TimelineEntry>) {
  const lastAssistantMessageIdByResponseKey = new Map<string, string>();
  let nullTurnResponseIndex = 0;

  for (const timelineEntry of timelineEntries) {
    if (timelineEntry.kind !== "message") {
      continue;
    }
    const { message } = timelineEntry;
    if (message.role === "user") {
      nullTurnResponseIndex += 1;
      continue;
    }
    if (message.role !== "assistant") {
      continue;
    }

    const responseKey = message.runId
      ? `turn:${message.runId}`
      : `unkeyed:${nullTurnResponseIndex}`;
    lastAssistantMessageIdByResponseKey.set(responseKey, message.id);
  }

  return new Set(lastAssistantMessageIdByResponseKey.values());
}

interface TurnFold {
  runId: RunId;
  anchorEntryId: string;
  createdAt: string;
  hiddenEntryIds: ReadonlySet<string>;
  /** Every entry in the segment, including the cards a fold never hides. */
  entryIds: ReadonlySet<string>;
  label: string;
}

interface SupersededAttemptFold {
  readonly deferredWorkItemIds: ReadonlyArray<string>;
  readonly runId: RunId;
  readonly attemptId: RunAttemptId;
  readonly anchorEntryId: string;
  readonly createdAt: string;
  readonly hiddenEntryIds: ReadonlySet<string>;
}

// Only an explicit final phase proves a reply cut short by steering was an answer.
function retainedAssistantReplyEntryIds(
  timelineEntries: ReadonlyArray<TimelineEntry>,
  standard = false,
): ReadonlySet<string> {
  const replyEntryIds = new Set<string>();
  const lastOutputByAttemptId = new Map<RunAttemptId, TimelineEntry>();
  for (const entry of timelineEntries) {
    if (entry.kind === "message" && entry.message.role === "assistant") {
      const item = entry.projectedItem?.item;
      const phase = item?.type === "assistant_message" ? item.phase : undefined;
      if (
        phase === "final_answer" ||
        (standard &&
          entry.attempt?.status !== "superseded" &&
          (phase === "partial_answer" || entry.message.attachments?.length))
      )
        replyEntryIds.add(entry.id);
    }

    if (
      entry.attempt?.status !== "superseded" ||
      (entry.kind === "message" && entry.message.role === "user") ||
      (entry.kind === "work" &&
        (entry.entry.itemType === "system_notice" || entry.entry.itemType === "notification")) ||
      (entry.kind !== "message" && entry.kind !== "work")
    ) {
      continue;
    }
    const previous = lastOutputByAttemptId.get(entry.attempt.id);
    const deferredEnd =
      previous?.kind === "work"
        ? previous.entry.projectedItem?.item.deferredWork?.lastOrdinal
        : undefined;
    const ordinal =
      entry.kind === "work"
        ? entry.entry.projectedItem?.item.ordinal
        : entry.kind === "message"
          ? entry.projectedItem?.item.ordinal
          : undefined;
    if (deferredEnd !== undefined && ordinal !== undefined && deferredEnd > ordinal) continue;
    lastOutputByAttemptId.set(entry.attempt.id, entry);
  }
  for (const entry of lastOutputByAttemptId.values()) {
    const item = entry.kind === "message" ? entry.projectedItem?.item : undefined;
    const supersededAt = entry.attempt?.completedAt ?? null;
    if (
      entry.kind === "message" &&
      !entry.message.streaming &&
      item?.type === "assistant_message" &&
      item.phase === undefined &&
      item.status === "completed" &&
      item.completedAt !== null &&
      supersededAt !== null &&
      DateTime.isLessThan(item.completedAt, supersededAt)
    ) {
      replyEntryIds.add(entry.id);
    }
  }
  return replyEntryIds;
}

function deriveSupersededAttemptFolds(
  timelineEntries: ReadonlyArray<TimelineEntry>,
  unfoldedRunIds: ReadonlySet<RunId>,
  liveSubagentEntryIds: ReadonlySet<string>,
  retainedReplyEntryIds: ReadonlySet<string>,
): ReadonlyMap<string, SupersededAttemptFold> {
  const retainedAttemptIds = new Set(
    timelineEntries.flatMap((entry) =>
      entry.attempt !== undefined && retainedReplyEntryIds.has(entry.id) ? [entry.attempt.id] : [],
    ),
  );
  const entriesByAttemptId = new Map<RunAttemptId, TimelineEntry[]>();
  for (const entry of timelineEntries) {
    if (
      entry.attempt?.status !== "superseded" ||
      retainedAttemptIds.has(entry.attempt.id) ||
      unfoldedRunIds.has(entry.attempt.runId) ||
      (entry.kind === "message" && entry.message.role === "user") ||
      (entry.kind === "event" && entry.projectedItem.item.type === "handoff") ||
      entry.kind === "html-render" ||
      entry.kind === "mcp-app" ||
      entry.kind === "sent-message" ||
      timelineEntryIsPersistentResourceCard(entry) ||
      liveSubagentEntryIds.has(entry.id) ||
      (entry.kind === "work" && entry.entry.itemType === "system_notice")
    ) {
      continue;
    }
    const entries = entriesByAttemptId.get(entry.attempt.id) ?? [];
    entries.push(entry);
    entriesByAttemptId.set(entry.attempt.id, entries);
  }

  const foldsByAnchorEntryId = new Map<string, SupersededAttemptFold>();
  for (const entries of entriesByAttemptId.values()) {
    const firstEntry = entries[0];
    const attempt = firstEntry?.attempt;
    if (firstEntry === undefined || attempt === undefined) continue;
    foldsByAnchorEntryId.set(firstEntry.id, {
      deferredWorkItemIds: entries.flatMap((entry) =>
        entry.kind === "work" && entry.entry.projectedItem?.item.deferredWork
          ? [String(entry.entry.projectedItem.sourceItemId)]
          : [],
      ),
      runId: attempt.runId,
      attemptId: attempt.id,
      anchorEntryId: firstEntry.id,
      createdAt: firstEntry.createdAt,
      hiddenEntryIds: new Set(entries.map((entry) => entry.id)),
    });
  }
  return foldsByAnchorEntryId;
}

// After send, the previous turn stays active until the server creates its replacement.
function deriveUnsettledRunId(
  latestRun: TimelineLatestRun | null,
  runningRunId: RunId | null = null,
): RunId | null {
  if (runningRunId !== null) return runningRunId;
  if (!latestRun) {
    return null;
  }
  const isSettled =
    latestRun.completedAt !== null &&
    latestRun.status !== "running" &&
    latestRun.status !== "starting" &&
    latestRun.status !== "waiting";
  return isSettled ? null : latestRun.runId;
}

// Children can outlive their launching turn; keep cards visible while the footer counts them.
function liveSubagentCardEntryIds(entries: ReadonlyArray<TimelineEntry>): ReadonlySet<string> {
  const visible = new Set<string>();
  let batch: Array<Extract<TimelineEntry, { kind: "event" }>> = [];
  const flush = () => {
    if (batch.length === 0) return;
    if (batch.some((entry) => isLiveSubagentTurnItem(entry.projectedItem.item))) {
      for (const entry of batch) visible.add(entry.id);
    }
    batch = [];
  };
  for (const entry of entries) {
    if (entry.kind !== "event" || entry.projectedItem.item.type !== "subagent") {
      flush();
      continue;
    }
    const item = entry.projectedItem.item;
    const previous = batch.at(-1)?.projectedItem.item;
    if (
      previous !== undefined &&
      (previous.runId !== item.runId || previous.providerTurnId !== item.providerTurnId)
    ) {
      flush();
    }
    batch.push(entry);
  }
  flush();
  return visible;
}

function timelineEntryFoldRunId(entry: TimelineEntry, runlessKey: RunId | null): RunId | null {
  if (entry.kind === "work" && entry.entry.itemType === "system_notice") return null;
  if (entry.kind === "message" && entry.message.role === "assistant") {
    return entry.message.runId ?? runlessKey;
  }
  if (entry.kind === "work") {
    return entry.entry.runId ?? runlessKey;
  }
  if (
    entry.kind === "event" &&
    (timelineEntryIsPersistentResourceCard(entry) || entry.projectedItem.item.type === "subagent")
  ) {
    return entry.projectedItem.item.runId ?? runlessKey;
  }
  return null;
}

function timelineEntryIsSteer(entry: TimelineEntry): boolean {
  return (
    entry.kind === "message" &&
    entry.message.role === "user" &&
    (entry.message.inputIntent === "steer" ||
      entry.message.inputIntent === "promoted_queued_to_steer")
  );
}

export function timelineEntryStartsResponse(entry: TimelineEntry): boolean {
  return (
    (entry.kind === "message" && entry.message.role === "user" && !timelineEntryIsSteer(entry)) ||
    (entry.kind === "work" && entry.entry.itemType === "notification")
  );
}

function timelineEntryEnd(entry: TimelineEntry): string {
  return entry.kind === "message" ? entry.message.updatedAt : entry.createdAt;
}

function timelineEntryIsCompaction(entry: TimelineEntry): boolean {
  return entry.kind === "work" && entry.entry.sourceActivityKind === "context-compaction";
}

function responseBoundaryRunId(entry: TimelineEntry): RunId | null {
  if (entry.kind === "message") return entry.message.runId ?? null;
  if (entry.kind === "work") return entry.entry.runId ?? null;
  return null;
}

// Group promptless restarts under the initiating prompt until settled.
function lastResponseBoundaryIndex(timelineEntries: ReadonlyArray<TimelineEntry>): number {
  return timelineEntries.findLastIndex(timelineEntryStartsResponse);
}

function deriveActiveVisualResponseRunIds(input: {
  timelineEntries: ReadonlyArray<TimelineEntry>;
  unsettledRunId: RunId | null;
  isWorking: boolean;
}): ReadonlySet<RunId> {
  const runIds = new Set<RunId>();
  if (input.unsettledRunId === null) {
    return runIds;
  }

  runIds.add(input.unsettledRunId);
  if (!input.isWorking) {
    return runIds;
  }

  const latestResponseBoundaryIndex = lastResponseBoundaryIndex(input.timelineEntries);
  for (
    let index = latestResponseBoundaryIndex + 1;
    index < input.timelineEntries.length;
    index += 1
  ) {
    const runId = timelineEntryRunId(input.timelineEntries[index]!);
    if (runId !== null) {
      runIds.add(runId);
    }
  }
  return runIds;
}

function timelineEntryFailedItem(entry: TimelineEntry) {
  const item =
    entry.kind === "event"
      ? entry.projectedItem.item
      : entry.kind === "work"
        ? entry.entry.projectedItem?.item
        : null;
  return item?.type === "error" && item.status === "failed" && item.parentItemId === null
    ? item
    : null;
}

function failedTimelineRunIds(
  entries: ReadonlyArray<TimelineEntry>,
  latestRun: TimelineLatestRun | null,
) {
  const failed = new Set<RunId>();
  if (latestRun?.status === "failed") failed.add(latestRun.runId);
  for (const entry of entries) {
    const runId = timelineEntryFailedItem(entry)?.runId;
    if (runId) failed.add(runId);
  }
  return failed;
}

/** Usage-limit pauses keep their tool groups; any other failure itemizes the run's work. */
function itemizedFailedRunIds(
  entries: ReadonlyArray<TimelineEntry>,
  failedRunIds: ReadonlySet<RunId>,
) {
  const usageLimited = new Set<RunId>();
  const otherFailures = new Set<RunId>();
  for (const entry of entries) {
    const item = timelineEntryFailedItem(entry);
    if (item?.runId) {
      (item.failure.class === "usage_limit" ? usageLimited : otherFailures).add(item.runId);
    }
  }
  return new Set(
    [...failedRunIds].filter((runId) => !usageLimited.has(runId) || otherFailures.has(runId)),
  );
}

function deriveTurnFolds(input: {
  timelineEntries: ReadonlyArray<TimelineEntry>;
  terminalAssistantMessageIds: ReadonlySet<string>;
  latestRun: TimelineLatestRun | null;
  unfoldedRunIds: ReadonlySet<RunId>;
  runlessWorkActive: boolean;
  liveSubagentEntryIds: ReadonlySet<string>;
  retainedAssistantReplyEntryIds: ReadonlySet<string>;
  standard?: boolean;
  resolve: MessageResolver;
}): ReadonlyMap<string, TurnFold> {
  const interruptedRunIds = new Set<RunId>();
  const promptIndexByRunId = new Map<RunId, number>();
  for (const [index, entry] of input.timelineEntries.entries()) {
    if (timelineEntryStartsResponse(entry)) {
      const runId = responseBoundaryRunId(entry);
      if (runId !== null && !promptIndexByRunId.has(runId)) promptIndexByRunId.set(runId, index);
    }
    if (
      entry.kind === "event" &&
      entry.projectedItem.item.runId !== null &&
      (entry.projectedItem.item.type === "run_interrupt_request" ||
        entry.projectedItem.item.type === "run_interrupt_result")
    ) {
      interruptedRunIds.add(entry.projectedItem.item.runId);
    }
  }

  interface TurnGroup {
    entries: Array<TimelineEntry>;
    terminalEntry: Extract<TimelineEntry, { kind: "message" }> | null;
    hasStreamingMessage: boolean;
    // Entry timestamps omit startup and can collapse steered turns to an instant.
    startBoundary: string | null;
    anchorEntryId: string;
    /**
     * Each steer after the turn has produced output starts a new segment at
     * this index into `entries`, so the steer sits between the work it split.
     */
    steerSegments: Array<{ startIndex: number; steer: TimelineEntry }>;
  }
  const groupsByRunId = new Map<RunId, TurnGroup>();
  const runlessFailedKeys = new Set<RunId>();

  // Key runless responses per prompt to prevent V2 runs unfolding imported turns.
  let runlessKey: RunId | null = null;
  let responseKey: RunId | null = null;
  let pendingBoundary: { createdAt: string; anchorEntryId: string } | null = null;
  for (const [index, entry] of input.timelineEntries.entries()) {
    if (timelineEntryStartsResponse(entry)) {
      const nextEntry = input.timelineEntries[index + 1];
      pendingBoundary = nextEntry
        ? { createdAt: entry.createdAt, anchorEntryId: nextEntry.id }
        : null;
      const boundaryRunId = responseBoundaryRunId(entry);
      runlessKey = boundaryRunId == null ? RunId.make(`runless:${entry.id}`) : null;
      responseKey = boundaryRunId ?? runlessKey;
      continue;
    }
    if (entry.kind === "message" && timelineEntryIsSteer(entry)) {
      const steerRunId = entry.message.runId ?? responseKey;
      const group = steerRunId === null ? undefined : groupsByRunId.get(steerRunId);
      if (group !== undefined && group.entries.length > 0) {
        // Back-to-back steers split once, after the last of them.
        if (group.steerSegments.at(-1)?.startIndex === group.entries.length) {
          group.steerSegments.pop();
        }
        group.steerSegments.push({ startIndex: group.entries.length, steer: entry });
      }
      continue;
    }
    const ownRunId = timelineEntryFoldRunId(entry, runlessKey);
    if (!ownRunId) {
      continue;
    }
    // Resumed subagents keep their position and fold with their original turn.
    const runId =
      responseKey !== null && (promptIndexByRunId.get(ownRunId) ?? -1) > index
        ? responseKey
        : ownRunId;
    if (runId === runlessKey && timelineEntryFailedItem(entry) !== null) {
      runlessFailedKeys.add(runId);
    }
    let group = groupsByRunId.get(runId);
    if (!group) {
      group = {
        entries: [],
        terminalEntry: null,
        hasStreamingMessage: false,
        startBoundary: pendingBoundary?.createdAt ?? null,
        anchorEntryId: pendingBoundary?.anchorEntryId ?? entry.id,
        steerSegments: [],
      };
      pendingBoundary = null;
      groupsByRunId.set(runId, group);
    }
    group.entries.push(entry);
    if (entry.kind === "message") {
      if (input.terminalAssistantMessageIds.has(entry.message.id)) {
        group.terminalEntry = entry;
      }
      if (entry.message.streaming) {
        group.hasStreamingMessage = true;
      }
    }
  }

  const foldsByAnchorEntryId = new Map<string, TurnFold>();
  for (const [runId, group] of groupsByRunId) {
    if (
      input.unfoldedRunIds.has(runId) ||
      interruptedRunIds.has(runId) ||
      runlessFailedKeys.has(runId) ||
      (input.runlessWorkActive && runId === runlessKey)
    ) {
      continue;
    }
    if (group.hasStreamingMessage) {
      continue;
    }
    const hiddenEntryIds = new Set<string>();
    const terminalEntryIndex = group.terminalEntry
      ? group.entries.findIndex((entry) => entry.id === group.terminalEntry?.id)
      : group.entries.length;
    // Folded dividers lose their place in the turn, so only the latest stays visible.
    const visibleCompactionId = group.entries.findLast(timelineEntryIsCompaction)?.id;
    for (const [index, entry] of group.entries.entries()) {
      if (entry.id === group.terminalEntry?.id) {
        continue;
      }
      const isCompaction = timelineEntryIsCompaction(entry);
      const isFoldableTrailingActivity =
        entry.kind === "work" &&
        entry.entry.toolLifecycleStatus !== "inProgress" &&
        (LOCAL_CUSTOM_DESKTOP || input.standard
          ? !keepActivityVisible(entry.entry, input.standard)
          : !workEntryDisplayIndicatesToolFailure(entry.entry));
      if (!isCompaction && index > terminalEntryIndex && !isFoldableTrailingActivity) {
        continue;
      }
      if (
        entry.id === visibleCompactionId ||
        timelineEntryIsPersistentResourceCard(entry) ||
        input.liveSubagentEntryIds.has(entry.id) ||
        input.retainedAssistantReplyEntryIds.has(entry.id)
      ) {
        continue;
      }
      if (
        (LOCAL_CUSTOM_DESKTOP || input.standard) &&
        entry.kind === "work" &&
        keepActivityVisible(entry.entry, input.standard)
      )
        continue;
      if (entry.kind === "work" && entry.entry.itemType === "notification") continue;
      if (entry.kind === "work" && entry.entry.questionAnswer !== undefined) continue;
      hiddenEntryIds.add(entry.id);
    }
    if (hiddenEntryIds.size === 0) {
      continue;
    }
    const hidesNonCompactionWork = (entries: ReadonlyArray<TimelineEntry>) =>
      entries.some((entry) => hiddenEntryIds.has(entry.id) && !timelineEntryIsCompaction(entry));
    if (!hidesNonCompactionWork(group.entries)) {
      continue;
    }

    const firstEntry = group.entries[0];
    const lastEntry = group.entries.at(-1);
    if (!firstEntry || !lastEntry) {
      continue;
    }

    const isLatestInterruptedTurn =
      input.latestRun?.runId === runId && input.latestRun.status === "interrupted";
    // A turn cut short by a steer leaves trailing work entries behind its
    // terminal message — take whichever ended last. A subagent card after it was
    // spawned by background work once the turn settled, so it adds no turn time.
    const lateSubagentIds = new Set(
      group.entries.flatMap((entry, index) =>
        index > terminalEntryIndex &&
        entry.kind === "event" &&
        entry.projectedItem.item.type === "subagent"
          ? [entry.id]
          : [],
      ),
    );
    const lastTurnEntry =
      group.entries.findLast((entry) => !lateSubagentIds.has(entry.id)) ?? lastEntry;
    const lastEntryEnd = timelineEntryEnd(lastTurnEntry);
    const elapsedMs =
      input.latestRun?.runId === runId && input.latestRun.startedAt && input.latestRun.completedAt
        ? computeElapsedMs(input.latestRun.startedAt, input.latestRun.completedAt)
        : computeElapsedMs(
            group.startBoundary ?? firstEntry.createdAt,
            maxIsoTimestamp(group.terminalEntry?.message.updatedAt ?? null, lastEntryEnd) ??
              lastEntryEnd,
          );
    const { resolve } = input;
    const duration = elapsedMs !== null ? formatDuration(elapsedMs, resolve) : null;
    const label = isLatestInterruptedTurn
      ? duration
        ? resolve(msg("You stopped after {duration}", { duration }))
        : resolve(msg("You stopped this response"))
      : duration
        ? resolve(msg("Worked for {duration}", { duration }))
        : resolve(msg("Worked"));

    // The top row keeps the whole turn's time, steers included. Work after a
    // steer folds under its own row below that steer, keyed apart from the run
    // so each segment opens on its own.
    const segmentHiddenIds = (entries: ReadonlyArray<TimelineEntry>) =>
      new Set(entries.flatMap((entry) => (hiddenEntryIds.has(entry.id) ? [entry.id] : [])));
    const firstSegment = group.entries.slice(0, group.steerSegments[0]?.startIndex);
    const firstHiddenIds = segmentHiddenIds(firstSegment);
    const result =
      input.standard && !isLatestInterruptedTurn && group.steerSegments.length === 0
        ? completedTurnSummary(
            firstSegment,
            input.timelineEntries[promptIndexByRunId.get(runId) ?? -1],
            duration,
          )
        : undefined;
    foldsByAnchorEntryId.set(group.anchorEntryId, {
      runId,
      anchorEntryId: group.anchorEntryId,
      createdAt: group.startBoundary ?? firstEntry.createdAt,
      hiddenEntryIds: firstHiddenIds,
      entryIds: new Set(firstSegment.map((entry) => entry.id)),
      label: result ?? label,
    });
    for (const [index, { startIndex, steer }] of group.steerSegments.entries()) {
      const entries = group.entries.slice(startIndex, group.steerSegments[index + 1]?.startIndex);
      const anchorEntry = entries[0];
      if (anchorEntry === undefined || !hidesNonCompactionWork(entries)) continue;
      const segmentMs = computeElapsedMs(
        steer.createdAt,
        entries
          .filter((entry) => !lateSubagentIds.has(entry.id))
          .map(timelineEntryEnd)
          .reduce<string | null>(maxIsoTimestamp, null) ?? steer.createdAt,
      );
      foldsByAnchorEntryId.set(anchorEntry.id, {
        runId: RunId.make(`${runId}:steer:${steer.id}`),
        anchorEntryId: anchorEntry.id,
        createdAt: steer.createdAt,
        hiddenEntryIds: segmentHiddenIds(entries),
        entryIds: new Set(entries.map((entry) => entry.id)),
        label:
          segmentMs !== null
            ? resolve(
                msg("Continued for {duration}", { duration: formatDuration(segmentMs, resolve) }),
              )
            : resolve(msg("Continued")),
      });
    }
  }
  return foldsByAnchorEntryId;
}

function attachTrailingToolGroupsToAssistant(
  rows: ReadonlyArray<MessagesTimelineRow>,
): MessagesTimelineRow[] {
  const messageRowsWithoutMeta = new Set<string>();
  const metaRowsAfterIndex = new Map<
    number,
    Extract<MessagesTimelineRow, { kind: "assistant-meta" }>
  >();

  for (const [messageIndex, row] of rows.entries()) {
    const runId = row.kind === "message" ? (row.message.runId ?? null) : null;
    if (
      row.kind !== "message" ||
      row.message.role !== "assistant" ||
      !row.showAssistantMeta ||
      runId === null
    ) {
      continue;
    }

    let lastTrailingWorkIndex = -1;
    let hasTrailingToolGroup = false;
    for (let index = messageIndex + 1; index < rows.length; index += 1) {
      const candidate = rows[index];
      if (!candidate || candidate.kind === "message") {
        break;
      }
      if (candidate.kind === "work-toggle" && candidate.runId === runId) {
        hasTrailingToolGroup = true;
        lastTrailingWorkIndex = index;
        continue;
      }
      if (
        candidate.kind === "event" &&
        candidate.resourceSummary &&
        candidate.projectedItem.item.runId === runId
      ) {
        hasTrailingToolGroup = true;
        lastTrailingWorkIndex = index;
        continue;
      }
      if (
        candidate.kind === "work" &&
        candidate.groupedEntries.some((entry) => entry.runId === runId)
      ) {
        if (
          !candidate.isExpandedToolGroup &&
          candidate.groupedEntries.some(
            (entry) =>
              workLogEntryIsToolLike(entry) ||
              (entry.projectedItem?.item.type === "error" &&
                entry.projectedItem.item.status === "failed"),
          )
        ) {
          hasTrailingToolGroup = true;
        }
        if (hasTrailingToolGroup) {
          lastTrailingWorkIndex = index;
        }
      }
    }

    if (lastTrailingWorkIndex < 0) {
      continue;
    }

    messageRowsWithoutMeta.add(row.id);
    metaRowsAfterIndex.set(lastTrailingWorkIndex, {
      kind: "assistant-meta",
      id: `assistant-meta:${row.message.id}`,
      ...(row.projectedItem === undefined ? {} : { projectedItem: row.projectedItem }),
      createdAt: rows[lastTrailingWorkIndex]?.createdAt ?? row.message.updatedAt,
      message: row.message,
      showAssistantCopyButton: row.showAssistantCopyButton,
      assistantCopyStreaming: row.assistantCopyStreaming,
    });
  }

  const result: MessagesTimelineRow[] = [];
  for (const [index, row] of rows.entries()) {
    if (row.kind === "message" && messageRowsWithoutMeta.has(row.id)) {
      result.push({ ...row, showAssistantMeta: false, showAssistantCopyButton: false });
    } else {
      result.push(row);
    }
    const metaRow = metaRowsAfterIndex.get(index);
    if (metaRow) {
      result.push(metaRow);
    }
  }
  return result;
}

// Hide delegation rows only when task ids identify durable child cards; prompts can repeat.
function withoutSubagentDelegationRows(entries: ReadonlyArray<TimelineEntry>) {
  const childrenByRun = new Map<RunId, Set<string>>();
  for (const entry of entries) {
    if (entry.kind !== "event" || entry.projectedItem.item.type !== "subagent") continue;
    const item = entry.projectedItem.item;
    if (item.origin !== "app_owned" || item.runId === null) continue;
    const children = childrenByRun.get(item.runId) ?? new Set<string>();
    children.add(item.subagentId);
    childrenByRun.set(item.runId, children);
  }
  return entries.filter((entry) => {
    if (entry.kind !== "work" || workEntryDisplayIndicatesToolFailure(entry.entry)) return true;
    const item = entry.entry.projectedItem?.item ?? entry.entry.structuredPayload;
    if (
      item?.type !== "dynamic_tool" ||
      item.runId === null ||
      (item.status !== "running" && item.status !== "completed") ||
      resolveT3McpToolDefinition(item.toolName)?.summaryAction !== "delegate"
    )
      return true;
    const output = compactDynamicToolOutput(item.output);
    if (output?.isError) return true;
    if (output?.taskId !== undefined) {
      return !childrenByRun.get(item.runId)?.has(output.taskId);
    }
    return true;
  });
}

const supersededReasoningEntries = new WeakMap<TimelineEntry, TimelineEntry>();

function settleSupersededReasoning(entries: ReadonlyArray<TimelineEntry>) {
  return entries.map((entry, index) => {
    if (
      index === entries.length - 1 ||
      entry.kind !== "work" ||
      entry.entry.itemType !== "reasoning" ||
      entry.entry.toolLifecycleStatus !== "inProgress"
    ) {
      return entry;
    }
    let settled = supersededReasoningEntries.get(entry);
    if (!settled) {
      settled = { ...entry, entry: { ...entry.entry, toolLifecycleStatus: "completed" } };
      supersededReasoningEntries.set(entry, settled);
    }
    return settled;
  });
}

// An individual tool exit is diagnostic. Run-level errors and requests still need attention.
function isBlockingActivity(work: WorkLogEntry): boolean {
  if (work.sourceActivityKind === "runtime.error" || work.itemType === "error") return true;
  if (work.itemType === "approval_request" || work.itemType === "user_input_request") {
    return work.toolLifecycleStatus === "inProgress";
  }
  return work.tone === "error" && !isToolAttempt(work);
}

function recoveredRetry(work: WorkLogEntry) {
  const item = work.structuredPayload;
  return item?.type === "error" && item.retry !== undefined && item.status === "completed";
}

function keepActivityVisible(work: WorkLogEntry, standard = false) {
  if (standard && work.sourceActivityKind === "runtime.warning") return true;
  return isBlockingActivity(work) && !(standard && recoveredRetry(work));
}

function isToolAttempt(work: WorkLogEntry): boolean {
  return (
    work.itemType === "command_execution" ||
    work.itemType === "dynamic_tool" ||
    work.itemType === "file_change" ||
    work.itemType === "file_search" ||
    work.itemType === "web_search"
  );
}

function workShownAsFinalAnswerOnly(
  entry: TimelineEntry,
  pendingApprovalRequestIds: ReadonlySet<RuntimeRequestId> | undefined,
): boolean {
  if (entry.kind === "event") return entry.projectedItem.item.type !== "subagent";
  if (entry.kind !== "work") return true;
  const work = entry.entry;
  const item = work.projectedItem?.item;
  return (
    (item?.type === "approval_request" &&
      pendingApprovalRequestIds?.has(item.requestId) === true) ||
    work.questionAnswer !== undefined ||
    timelineEntryIsCompaction(entry) ||
    timelineEntryStartsResponse(entry) ||
    work.tone === "error" ||
    work.sourceActivityKind === "runtime.error" ||
    (work.itemType === "error" && work.toolLifecycleStatus !== "completed")
  );
}

function deriveInFlightSteerAnswerIds(entries: ReadonlyArray<TimelineEntry>): ReadonlySet<string> {
  const ids = new Set<string>();
  let awaitingReply = false;
  let candidate: string | null = null;
  for (const entry of entries) {
    if (entry.kind === "work" && entry.entry.itemType === "reasoning") continue;
    const reply = entry.kind === "message" && entry.message.role === "assistant" ? entry : null;
    if (candidate !== null && reply !== null) ids.add(candidate);
    candidate = null;
    if (timelineEntryIsSteer(entry)) {
      awaitingReply = true;
    } else if (entry.kind === "message" && entry.message.role === "user") {
      awaitingReply = false;
    } else if (reply !== null && awaitingReply) {
      candidate = reply.message.id;
      awaitingReply = false;
    }
  }
  return ids;
}

// 阶段说明可能晚于工具启动到达，标题与动效优先跟随本段尚未结束的操作。
export function localActivityEntry(entries: readonly TimelineEntry[], runId: RunId | null) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!;
    if (timelineEntryStartsResponse(entry) || timelineEntryIsSteer(entry)) break;
    if (
      entry.kind === "work" &&
      entry.entry.toolLifecycleStatus === "inProgress" &&
      isToolAttempt(entry.entry) &&
      (!runId || !entry.entry.runId || entry.entry.runId === runId)
    )
      return entry;
  }
  return entries.at(-1);
}

export function localActivityLabel(
  entries: ReadonlyArray<TimelineEntry>,
  chineseUi: boolean,
  current = entries.at(-1),
  showStepCount = true,
): string {
  const boundary = lastResponseBoundaryIndex(entries);
  const zh = chineseUi || promptIsChinese(entries[boundary]);
  let actions = 0;
  for (let i = boundary + 1; i < entries.length; i++) {
    const item = entries[i]!;
    if (item.kind !== "work" || !isToolAttempt(item.entry)) continue;
    actions++;
  }
  const label = activityDescription(current, zh);
  return showStepCount && actions > 1
    ? zh
      ? `${label} · ${actions} 项操作`
      : `${label} · ${actions} actions`
    : label;
}

function hasChineseText(text: string): boolean {
  return /\p{Script=Han}/u.test(text);
}

function hasEnoughChineseForHeadline(text: string): boolean {
  let count = 0;
  for (const ch of text) {
    if (/\p{Script=Han}/u.test(ch)) {
      count += 1;
      if (count >= 2) return true;
    }
  }
  return false;
}

function promptIsChinese(prompt: TimelineEntry | undefined) {
  return prompt?.kind === "message" && hasChineseText(prompt.message.text.slice(0, 256));
}

function cleanThoughtHeadline(raw: string, zh: boolean): string | null {
  const cleaned = raw
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*(?:#{1,6}|[-*+]|\d+\.)[ \t]+/gm, "")
    .replace(/`+|\*\*|~~/g, "")
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?![\w*])/g, "$1$2")
    .replace(/\s+/g, " ")
    .replace(/^(?:thinking|thought|思考|分析)\s*[:：]\s*/iu, "")
    .replace(/[。！？.!?，；：,:;]+$/u, "")
    .trim();
  if (cleaned.length < 4) return null;
  if (zh && !hasEnoughChineseForHeadline(cleaned)) return null;
  return cleaned.length > 68 ? `${cleaned.slice(0, 67).trimEnd()}…` : cleaned;
}

// 仅扫描末尾已闭合的标题或完整语义句，避免流式逐字输出频繁分配与抖动。
export function latestThoughtHeadline(markdown: string | undefined, zh = false): string | null {
  if (!markdown) return null;
  const source = markdown.length > 1200 ? markdown.slice(-1200) : markdown;
  const lines = source.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!.trim();
    if (!line) continue;
    const bold = /^(?:#{1,6}\s+)?\*\*([^*\r\n]{2,100})\*\*[ \t]*$/.exec(line)?.[1];
    if (bold) {
      const text = cleanThoughtHeadline(bold, zh);
      if (text) return text;
    }
    if (i < lines.length - 1) {
      const heading = /^#{1,4}\s+([^\r\n]{2,100})$/.exec(line)?.[1];
      if (heading) {
        const text = cleanThoughtHeadline(heading, zh);
        if (text) return text;
      }
    }
  }
  const tail = source.length > 400 ? source.slice(-400) : source;
  let lastSentence: string | null = null;
  for (const match of tail.matchAll(/[^\r\n。！？.!?]+(?:[。！？]|[.!?](?=\s|$)|\r?\n)/gu)) {
    const text = cleanThoughtHeadline(match[0], zh);
    if (text) lastSentence = text;
  }
  if (lastSentence) return lastSentence;
  let lastClause: string | null = null;
  for (const match of tail.matchAll(/[^，；：,;:\r\n]{6,}[，；：]/gu)) {
    const text = cleanThoughtHeadline(match[0], zh);
    if (text) lastClause = text;
  }
  return lastClause;
}

function activityDescription(current: TimelineEntry | undefined, zh: boolean) {
  if (current?.kind === "message" && current.message.role === "assistant") {
    return desktopText(zh, "Preparing response");
  }
  if (current?.kind === "work" && current.entry.itemType === "reasoning") {
    return latestThoughtHeadline(current.entry.detail, zh) ?? desktopText(zh, "Thinking");
  }
  if (current?.kind === "work" && isToolAttempt(current.entry)) {
    return toolActivityDescription(current.entry, zh);
  }
  return desktopText(zh, "Working");
}

type ProgressStageKind =
  | "think"
  | "read"
  | "search"
  | "edit"
  | "verify"
  | "build"
  | "run"
  | "reply"
  | "wait";

function stageLabelText(stage: ProgressStageKind, zh: boolean): string {
  switch (stage) {
    case "think":
      return desktopText(zh, "Think");
    case "read":
      return desktopText(zh, "Read");
    case "search":
      return desktopText(zh, "Search");
    case "edit":
      return desktopText(zh, "Edit");
    case "verify":
      return desktopText(zh, "Verify");
    case "build":
      return desktopText(zh, "Build");
    case "run":
      return desktopText(zh, "Run");
    case "reply":
      return desktopText(zh, "Reply");
    case "wait":
      return desktopText(zh, "Wait");
  }
}

const GENERIC_SHELL_BUILTINS = new Set([
  "echo",
  "printf",
  "true",
  "false",
  "test",
  "[",
  "cd",
  "pwd",
  "export",
  "set",
  "unset",
  "sh",
  "bash",
  "zsh",
  "env",
  "source",
  ".",
]);

const SUBCOMMAND_PROGRAMS = new Set(["git", "pnpm", "npm", "yarn", "bun", "vp", "docker", "cargo"]);

// 剥离前置目录切换、环境变量与包管理工作区包装，便于识别真实执行动作。
function unwrapShellCommand(rawCommand: string): {
  readonly core: string;
  readonly normalized: string;
} {
  const base = commandDisplayText(rawCommand).trim();
  const stripEnv = (segment: string) =>
    segment
      .replace(/^(?:env\s+)?(?:[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|\S+)\s+)+/, "")
      .trim();
  const isSetupSegment = (segment: string) =>
    /^(?:cd|pushd|popd|export|unset|set|source|\.|true)\b/.test(segment);

  let core = stripEnv(base);
  if (!base.includes("<<") && /(?:&&|;)/.test(base)) {
    const candidates = base
      .split(/\s*(?:&&|;)\s*/)
      .map((part) => stripEnv(part.trim()))
      .filter((part) => part.length > 0 && !isSetupSegment(part));
    if (candidates.length > 0) {
      core = candidates[0]!;
      const last = candidates.at(-1)!;
      if (
        candidates.length > 1 &&
        /\b(?:typecheck|tsc|tsgo|lint|oxlint|eslint|knip|fmt|prettier|vitest|pytest|jest|test|build)\b/i.test(
          last,
        )
      ) {
        core = last;
      }
    }
  }
  const normalized = core
    .replace(
      /^((?:pnpm|npm|yarn|bun|vp)\s+)(?:(?:--filter|-F|--dir|-C|--cwd|--prefix)\s+\S+\s+|(?:-w|--workspace-root)\s+)+/i,
      "$1",
    )
    .trim();
  return { core, normalized };
}

function extractTestFileName(cmd: string): string | null {
  const match =
    /(?:^|\s)(["']?)([\w./@-]+(?:\.(?:test|spec)|_test)\.[cm]?[jt]sx?|[\w./@-]+_test\.(?:go|py)|test_[\w./@-]+\.py)\1(?=\s|$)/i.exec(
      cmd,
    );
  const raw = match?.[2];
  if (!raw || /[\r\n]/.test(raw)) return null;
  return fileDisplayName(raw);
}

function formatFileTarget(files: readonly string[], zh: boolean): string | null {
  const clean = files.filter((file) => file && !/[\r\n]/.test(file));
  const first = clean[0];
  if (!first) return null;
  const firstName = fileDisplayName(first);
  if (clean.length === 1) return firstName;
  return zh ? `${firstName} 等 ${clean.length} 个文件` : `${firstName} +${clean.length - 1} files`;
}

function safeCommandProgramLabel(coreCmd: string): string | null {
  const program = commandProgramName(coreCmd);
  if (!program || GENERIC_SHELL_BUILTINS.has(program.toLowerCase())) return null;
  if (!/^[\w.-]{1,28}$/.test(program)) return null;
  if (SUBCOMMAND_PROGRAMS.has(program.toLowerCase())) {
    const tokens = coreCmd.split(/\s+/);
    const sub = tokens[1];
    if (sub && /^[a-z][a-z0-9:-]{0,20}$/i.test(sub) && !sub.startsWith("-")) {
      return `${program} ${sub}`;
    }
  }
  return program;
}

function describeShellCommand(
  rawCommand: string,
  zh: boolean,
  done: boolean,
  allowProgramFallback: boolean,
): { readonly label: string; readonly stage: ProgressStageKind } | null {
  const { core, normalized } = unwrapShellCommand(rawCommand);
  if (!normalized) return null;

  if (/^(?:npx\s+)?(?:ego-browser|playwright|agent-browser)\b/i.test(normalized)) {
    return { label: desktopText(zh, done ? "Checked page" : "Checking page"), stage: "run" };
  }
  if (/^(?:rg|grep|find|fd|git\s+grep)\b/i.test(normalized)) {
    return { label: desktopText(zh, done ? "Searched code" : "Searching code"), stage: "search" };
  }
  if (/^git\s+(?:diff|status|show|log)\b/i.test(normalized)) {
    return {
      label: desktopText(zh, done ? "Reviewed changes" : "Reviewing changes"),
      stage: "read",
    };
  }
  if (
    /^(?:(?:npx|bunx|pnpm|npm|yarn|bun|vp)\s+(?:run\s+|exec\s+)?)?(?:[\w:-]*typecheck|tsc|tsgo|effect-tsgo)\b/i.test(
      normalized,
    )
  ) {
    return {
      label: desktopText(zh, done ? "Ran typecheck" : "Running typecheck"),
      stage: "verify",
    };
  }
  if (
    /^(?:(?:npx|bunx|pnpm|npm|yarn|bun|vp)\s+(?:run\s+|exec\s+)?)?(?:[\w:-]*lint|oxlint|eslint|biome|ruff|golangci-lint|check:changed)\b/i.test(
      normalized,
    )
  ) {
    return { label: desktopText(zh, done ? "Ran lint" : "Running lint"), stage: "verify" };
  }
  if (/^(?:(?:npx|bunx|pnpm|npm|yarn|bun|vp)\s+(?:run\s+|exec\s+)?)?knip\b/i.test(normalized)) {
    return {
      label: desktopText(zh, done ? "Checked unused exports" : "Checking unused exports"),
      stage: "verify",
    };
  }
  if (
    /^(?:(?:npx|bunx|pnpm|npm|yarn|bun|vp)\s+(?:run\s+|exec\s+)?)?(?:fmt(?::\w+)?|format|prettier|oxfmt)\b/i.test(
      normalized,
    )
  ) {
    return {
      label: desktopText(zh, done ? "Checked format" : "Checking format"),
      stage: "verify",
    };
  }
  if (
    /^(?:(?:npx|bunx)\s+)?(?:vitest|pytest|jest|go\s+test|(?:npm|pnpm|yarn|bun|vp)\s+(?:run\s+)?test(?::\w+)?)\b/i.test(
      normalized,
    )
  ) {
    const testFile = extractTestFileName(core);
    if (testFile) {
      return {
        label: desktopText(zh, done ? "Ran test {value}" : "Running test {value}", testFile),
        stage: "verify",
      };
    }
    return { label: desktopText(zh, done ? "Ran tests" : "Running tests"), stage: "verify" };
  }
  if (/^(?:(?:go|cargo|npm|pnpm|yarn|bun|vp)\s+(?:run\s+)?)?build(?::\w+)?\b/i.test(normalized)) {
    return {
      label: desktopText(zh, done ? "Completed build" : "Building project"),
      stage: "build",
    };
  }
  if (/^(?:(?:npm|pnpm|yarn|bun|vp)\s+(?:run\s+)?)?check\b/i.test(normalized)) {
    return {
      label: desktopText(zh, done ? "Checked results" : "Checking results"),
      stage: "verify",
    };
  }
  if (/^(?:cat|head|tail|sed|ls)\b/i.test(normalized)) {
    const target = shellReadTarget(core);
    if (target && !/[\r\n]/.test(target)) {
      return {
        label: desktopText(zh, done ? "Read {value}" : "Reading {value}", fileDisplayName(target)),
        stage: "read",
      };
    }
    return { label: desktopText(zh, done ? "Read files" : "Reading files"), stage: "read" };
  }
  if (allowProgramFallback) {
    const programLabel = safeCommandProgramLabel(core);
    if (programLabel) {
      return {
        label: desktopText(zh, done ? "Ran {value}" : "Running {value}", programLabel),
        stage: "run",
      };
    }
  }
  return null;
}

function readInputStrings(input: unknown, keys: readonly string[]): string[] {
  if (!input || typeof input !== "object" || Array.isArray(input)) return [];
  const record = input as Record<string, unknown>;
  const results: string[] = [];
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) {
      results.push(value.trim());
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string" && item.trim()) results.push(item.trim());
      }
    }
  }
  return results;
}

function stripToolNamePrefix(rawName: string): string {
  return rawName
    .trim()
    .replace(/^(?:default_api:|functions\.|tools\.)/i, "")
    .replace(/^mcp__[^_]+(?:_[^_]+)*__/, "");
}

function describeDynamicTool(
  work: WorkLogEntry,
  zh: boolean,
  done: boolean,
): { readonly label: string; readonly stage: ProgressStageKind } | null {
  const item = work.structuredPayload?.type === "dynamic_tool" ? work.structuredPayload : undefined;
  const rawName = item?.toolName || work.toolTitle || "";
  const shortName = stripToolNamePrefix(rawName);
  const lower = shortName.toLowerCase();
  const input = item?.input ?? workEntryToolDataRecord(work);
  const filePaths = readInputStrings(input, [
    "Path",
    "file_path",
    "filePath",
    "path",
    "target_file",
    "TargetFile",
    "AbsolutePath",
    "paths",
    "files",
    "file_paths",
  ]);
  const commands = readInputStrings(input, ["CommandLine", "command", "cmd"]);

  if (
    /^(?:run_command|exec_command|bash|shell|terminal|execute_command)$/.test(lower) ||
    commands.length > 0
  ) {
    if (commands[0]) {
      const cmdDesc = describeShellCommand(commands[0], zh, done, true);
      if (cmdDesc) return cmdDesc;
    }
    if (/^(?:run_command|exec_command|bash|shell|terminal|execute_command)$/.test(lower)) {
      return { label: desktopText(zh, done ? "Ran command" : "Running command"), stage: "run" };
    }
  }
  if (/^(?:read_file|view_file|view_file_outline|view_code_item|open_file|read)$/.test(lower)) {
    const target = formatFileTarget(filePaths, zh);
    return {
      label: target
        ? desktopText(zh, done ? "Read {value}" : "Reading {value}", target)
        : desktopText(zh, done ? "Read files" : "Reading files"),
      stage: "read",
    };
  }
  if (
    /^(?:edit_file|write_file|write_to_file|replace_file_content|multi_replace_file_content|patch_file|apply_patch|str_replace|edit|write|create_file|delete_file)$/.test(
      lower,
    )
  ) {
    const target = formatFileTarget(filePaths, zh);
    if (!target) {
      return { label: desktopText(zh, done ? "Edited files" : "Editing files"), stage: "edit" };
    }
    if (lower.includes("create")) {
      return {
        label: desktopText(zh, done ? "Created {value}" : "Creating {value}", target),
        stage: "edit",
      };
    }
    if (lower.includes("delete")) {
      return {
        label: desktopText(zh, done ? "Deleted {value}" : "Deleting {value}", target),
        stage: "edit",
      };
    }
    return {
      label: desktopText(zh, done ? "Edited {value}" : "Editing {value}", target),
      stage: "edit",
    };
  }
  if (
    /^(?:grep|grep_search|ripgrep|find_by_name|glob|list_dir|find_files|search_code|code_search)$/.test(
      lower,
    )
  ) {
    return { label: desktopText(zh, done ? "Searched code" : "Searching code"), stage: "search" };
  }
  if (/^(?:search_web|web_search|web_fetch|fetch_url)$/.test(lower)) {
    return { label: desktopText(zh, done ? "Searched the web" : "Searching"), stage: "search" };
  }
  if (/^(?:invoke_subagent|spawn_agent|subagent|agent|task|manage_subagents)$/.test(lower)) {
    return {
      label: desktopText(zh, done ? "Invoked subagent" : "Invoking subagent"),
      stage: "run",
    };
  }
  if (/^(?:browser_|preview_)/.test(lower)) {
    return { label: desktopText(zh, done ? "Checked page" : "Checking page"), stage: "run" };
  }

  const presentation = resolveWorkEntryToolPresentation(work, undefined, m);
  if (presentation && (!zh || hasChineseText(presentation.displayName))) {
    return { label: presentation.displayName, stage: "run" };
  }
  if (!done && item) {
    const title = dynamicToolTitle(item.toolName, item.input, item.title, m);
    if (title && (!zh || hasChineseText(title))) {
      return { label: title, stage: "run" };
    }
  }
  if (shortName && /^[\w.-]{1,36}$/.test(shortName)) {
    return {
      label: desktopText(zh, done ? "Ran {value}" : "Running {value}", shortName),
      stage: "run",
    };
  }
  return null;
}

function classifyWorkActivity(
  work: WorkLogEntry,
  zh: boolean,
  standard = false,
): { readonly label: string; readonly stage: ProgressStageKind } {
  const done = standard && work.toolLifecycleStatus === "completed";
  const command = work.command?.trim().slice(0, 256) ?? "";
  const action = toolGroupAction(work);
  if (work.itemType === "dynamic_tool") {
    const dynamicDesc = describeDynamicTool(work, zh, done);
    if (dynamicDesc) return dynamicDesc;
  }
  if (action === "browser") {
    return { label: desktopText(zh, done ? "Checked page" : "Checking page"), stage: "run" };
  }
  if (action === "edit") {
    const item = work.structuredPayload;
    const change = item?.type === "file_change" ? item.changes?.[0] : undefined;
    const target = formatFileTarget(work.changedFiles ?? [], zh);
    if (!target) {
      return { label: desktopText(zh, done ? "Edited files" : "Editing files"), stage: "edit" };
    }
    if (
      work.changedFiles?.length === 1 &&
      (change?.operation === "add" || change?.operation === "create")
    ) {
      return {
        label: desktopText(zh, done ? "Created {value}" : "Creating {value}", target),
        stage: "edit",
      };
    }
    if (work.changedFiles?.length === 1 && change?.operation === "delete") {
      return {
        label: desktopText(zh, done ? "Deleted {value}" : "Deleting {value}", target),
        stage: "edit",
      };
    }
    return {
      label: desktopText(zh, done ? "Edited {value}" : "Editing {value}", target),
      stage: "edit",
    };
  }
  if (action === "search") {
    return { label: desktopText(zh, done ? "Searched the web" : "Searching"), stage: "search" };
  }
  if (action === "code-search") {
    return { label: desktopText(zh, done ? "Searched code" : "Searching code"), stage: "search" };
  }
  if (command) {
    const cmdDesc = describeShellCommand(
      command,
      zh,
      done,
      standard || work.toolLifecycleStatus === "inProgress",
    );
    if (cmdDesc) return cmdDesc;
  }
  if (action === "read") {
    const paths = !work.command ? workEntryReadRawPaths(work) : [];
    const target = formatFileTarget(paths, zh);
    if (target) {
      return {
        label: desktopText(zh, done ? "Read {value}" : "Reading {value}", target),
        stage: "read",
      };
    }
    return { label: desktopText(zh, done ? "Read files" : "Reading files"), stage: "read" };
  }
  if (standard && work.itemType === "command_execution") {
    return { label: desktopText(zh, done ? "Ran command" : "Running command"), stage: "run" };
  }
  if (command && work.toolLifecycleStatus === "inProgress") {
    return { label: desktopText(zh, "Running command"), stage: "run" };
  }
  return {
    label: desktopText(zh, standard ? (done ? "Used tool" : "Running tool") : "Working"),
    stage: "run",
  };
}

function toolActivityDescription(work: WorkLogEntry, zh: boolean, standard = false) {
  return classifyWorkActivity(work, zh, standard).label;
}

function completedTurnSummary(
  entries: readonly TimelineEntry[],
  prompt: TimelineEntry | undefined,
  duration: string | null,
) {
  let edit: WorkLogEntry | undefined;
  let multiple = false;
  for (const entry of entries) {
    if (
      entry.kind !== "work" ||
      entry.entry.itemType !== "file_change" ||
      entry.entry.toolLifecycleStatus !== "completed" ||
      workEntryDisplayIndicatesToolFailure(entry.entry) ||
      entry.attempt?.status === "superseded"
    )
      continue;
    if (edit) {
      multiple = true;
      break;
    }
    edit = entry.entry;
  }
  const zh = isActiveLocaleZh() || promptIsChinese(prompt);
  if (!edit) return zh && duration ? desktopText(zh, "{value} total", duration) : undefined;
  const result = multiple
    ? desktopText(zh, "Edited files")
    : toolActivityDescription(edit, zh, true);
  return duration ? `${result} · ${desktopText(zh, "{value} total", duration)}` : result;
}

export function liveAnswerPreview(entries: ReadonlyArray<TimelineEntry>): string | null {
  const boundary = lastResponseBoundaryIndex(entries);
  for (let index = entries.length - 1; index > boundary; index -= 1) {
    const entry = entries[index]!;
    const text =
      entry.kind === "message" && entry.message.role === "assistant"
        ? entry.message.text
        : entry.kind === "work" && entry.entry.itemType === "reasoning"
          ? (entry.entry.detail ?? "")
          : "";
    const line = liveThoughtLine(text);
    if (line !== "") return line;
  }
  return null;
}

/** Reads entries before tool visibility filters them, so hidden newer parent work still counts. */
function runningSubagentsAtRunTail(entries: ReadonlyArray<TimelineEntry>, runId: RunId): number {
  let running = 0;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]!;
    if (entry.kind !== "event") break;
    const { item } = entry.projectedItem;
    if (item.type !== "subagent" || item.runId !== runId) break;
    if (isLiveSubagentTurnItem(item)) running += 1;
  }
  return running;
}

// 只识别明确的单文件读取，复合命令仍作为一次执行保留，避免误报读取数量。
export function shellReadTarget(command: string, root?: string) {
  const text = commandDisplayText(command).trim();
  const target =
    /^(?:cat|(?:head|tail)(?: -n \d+)?|sed -n ['"]?\d+(?:,\d+)?p['"]?)\s+((?!-)[\p{L}\p{N}_./-]+)$/u.exec(
      text,
    )?.[1];
  return target ? workEntryReadOutput({ changedFiles: [target] }, root) : null;
}

export function compactCommandLabel(command: string, zh: boolean) {
  const text = commandDisplayText(command).trim();
  const program = commandProgramName(command);
  if (/^(?:ego-browser|agent-browser|playwright)\b/.test(text))
    return desktopText(zh, "Browser action");
  if (/^(?:rg|grep|find|fd|git grep)\s/.test(text) && !/[;&|\n<>]/.test(text))
    return desktopText(zh, "Search ") + (program ?? text.split(" ")[0]);
  if (!text.includes("<<") && /[;&|\n]/.test(text)) {
    const programs = text
      .split(/(?:&&|\|\||[;|\n])/, 8)
      .map((part) => commandProgramName(part.trim()))
      .filter((name) => name && name !== "cd");
    const names = [...new Set(programs)].join(" · ");
    if (names) return desktopText(zh, "Commands ") + names;
  }
  const action = text.match(/^(?:git|pnpm|npm|go|vp|bun|yarn)\s+[\w-]+/)?.[0];
  return desktopText(zh, "Run ") + (action ?? program ?? desktopText(zh, "command"));
}

export function readGroupPaths(
  entries: readonly WorkLogEntry[],
  root: string | undefined,
  mixed = false,
) {
  const paths = new Set<string>();
  for (const entry of entries) {
    const output = entry.command
      ? shellReadTarget(entry.command, root)
      : toolGroupAction(entry) === "read" && !entry.viewedImagePath
        ? workEntryReadOutput(entry, root)
        : null;
    if (!output) {
      if (mixed) continue;
      return;
    }
    for (const path of output.split("\n")) paths.add(path);
  }
  return paths;
}

// 同名文件只补足能区分它们的父目录，重复读取仍保留每次操作。
export function readDirectories(paths: ReadonlySet<string>, root: string | undefined) {
  const suffixes = new Map<string, number>();
  const result = new Map<string, string>();
  for (const path of paths) {
    const parts = path.split("/");
    let suffix = parts.pop()!;
    while (true) {
      suffixes.set(suffix, (suffixes.get(suffix) ?? 0) + 1);
      if (!parts.length) break;
      suffix = parts.pop() + "/" + suffix;
    }
  }
  const prefix = root && root.replaceAll("\\", "/").replace(/\/+$/, "") + "/";
  for (const path of paths) {
    const parts = path.split("/");
    const file = parts.pop()!;
    let suffix = file;
    if (prefix && !path.startsWith(prefix) && parts.length) suffix = parts.pop() + "/" + file;
    while (parts.length && (suffixes.get(suffix) ?? 0) > 1) {
      suffix = parts.pop() + "/" + suffix;
    }
    result.set(path, suffix.slice(0, -file.length).replace(/\/$/, ""));
  }
  return result;
}

function isFileRead(entry: WorkLogEntry) {
  return (
    isToolAttempt(entry) &&
    (entry.command ? Boolean(shellReadTarget(entry.command)) : toolGroupAction(entry) === "read") &&
    !entry.viewedImagePath &&
    !entry.questionAnswer &&
    (entry.toolLifecycleStatus === "inProgress" || workEntryIndicatesToolSuccess(entry))
  );
}

function transcriptStage(entry: WorkLogEntry) {
  if (entry.itemType === "reasoning") return "reasoning";
  if (isFileRead(entry)) return "read";
  const action = toolGroupAction(entry);
  return action === "code-search" ? "search" : action;
}

function editStat(entries: readonly WorkLogEntry[]) {
  let additions = 0;
  let deletions = 0;
  for (const entry of entries) {
    const item = entry.projectedItem?.item ?? entry.structuredPayload;
    if (item?.type !== "file_change" || item.additions == null || item.deletions == null) return;
    additions += item.additions;
    deletions += item.deletions;
  }
  return { additions, deletions };
}

// 标准视图只从本轮公开消息、计划和工具事件取信息。最新说明可晚于工具启动。
function standardProgress(input: MessagesTimelineRowsInput, resolve: MessageResolver) {
  const entries = input.timelineEntries;
  const boundary = entries.findLastIndex(
    (entry) => timelineEntryStartsResponse(entry) || timelineEntryIsSteer(entry),
  );
  const zh = isActiveLocaleZh() || promptIsChinese(entries[boundary]);
  const runId = input.runningRunId ?? input.latestRun?.runId;
  let messageId: string | undefined;
  let active: WorkLogEntry | undefined;
  let latest: WorkLogEntry | undefined;
  let latestThought: string | null = null;
  let stage: string | undefined;
  let blocked = false;
  let tailStreamingReply = false;
  let stepCount = 0;
  let readDoneCount = 0;
  let editDoneCount = 0;
  let verifyDoneCount = 0;
  let latestVerifyOutcome: "passed" | "failed" | null = null;
  const runningTools: WorkLogEntry[] = [];
  const rawStepsReversed: StandardProgressRecentStep[] = [];
  const succeeded = new Set<string>();
  const recovered = new Set<string>();
  for (let i = entries.length - 1; i > boundary; i--) {
    const entry = entries[i]!;
    if (entry.attempt?.status === "superseded") continue;
    const id = timelineEntryRunId(entry);
    if (runId && id && runId !== id) continue;
    if (entry.kind === "message" && entry.message.role === "assistant" && !messageId) {
      messageId = entry.id;
      // 仅在末尾回复正实时流式输出且之后无新操作时暂隐加载行；运行中的工具在循环后仍具有最高优先级。
      tailStreamingReply = !latest && !active && entry.message.streaming;
      continue;
    }
    if (entry.kind !== "work") continue;
    const work = entry.entry;
    const item = work.structuredPayload;
    if (item?.type === "todo_list") {
      stage ??= item.steps.find((step) => step.status === "running")?.text ?? "";
      continue;
    }
    if (recoveredRetry(work)) continue;
    if (isBlockingActivity(work)) {
      if (!latest) blocked = true;
      continue;
    }
    const running =
      work.toolLifecycleStatus === "inProgress" && (!item || item.status === "running");
    if (work.itemType === "reasoning") {
      if (!latest && !messageId) {
        latestThought ??= latestThoughtHeadline(work.detail, zh);
        if (running) active ??= work;
      }
      continue;
    }
    if (!isToolAttempt(work) || work.questionAnswer) continue;
    latest ??= work;
    const classified = classifyWorkActivity(work, zh, true);
    if (workEntryDisplayIndicatesToolFailure(work)) {
      if (work.toolLifecycleStatus !== "declined" && work.command && succeeded.has(work.command)) {
        recovered.add(entry.id);
        continue;
      }
      stepCount++;
      if ((classified.stage === "verify" || classified.stage === "build") && !latestVerifyOutcome) {
        latestVerifyOutcome = "failed";
      }
      rawStepsReversed.push({
        id: work.id,
        stageLabel: stageLabelText(classified.stage, zh),
        label: classified.label,
        status: "failed",
      });
      continue;
    }
    stepCount++;
    if (work.command && work.toolLifecycleStatus === "completed") succeeded.add(work.command);
    if (work.toolLifecycleStatus === "completed") {
      if (classified.stage === "read" || classified.stage === "search") {
        readDoneCount++;
      } else if (classified.stage === "edit") {
        editDoneCount++;
      } else if (classified.stage === "verify" || classified.stage === "build") {
        verifyDoneCount++;
        latestVerifyOutcome ??= "passed";
      }
    }
    rawStepsReversed.push({
      id: work.id,
      stageLabel: stageLabelText(classified.stage, zh),
      label: classified.label,
      status: running ? "running" : "completed",
    });
    if (running) {
      runningTools.push(work);
      if (!active || active.itemType === "reasoning") active = work;
    }
  }

  const { timelineEntries, hasDetails } = timelineRowEntries(input, { messageId, recovered });
  const inlineApproval = Boolean(input.pendingApprovalRequestIds?.size);
  const waiting = input.awaitingUser || inlineApproval;
  // 切换会话时缓存里的工具可能早已结束，同步状态由现有页脚负责。
  if (input.syncing && !waiting) return { timelineEntries };
  const children = runId ? runningSubagentsAtRunTail(entries, runId) : 0;
  const paused =
    input.latestRun?.status === "waiting" || latest?.structuredPayload?.status === "waiting";
  const answering = tailStreamingReply && runningTools.length === 0 && !active;
  if (waiting || paused || blocked || input.startingLabel) active = undefined;
  const expandable = hasDetails || input.localSummary === "expanded";
  const latestAction = latest ? toolGroupAction(latest) : undefined;
  const latestPhase: "initial" | "analyzing" | "verifying" = !latest
    ? "initial"
    : isFileRead(latest) ||
        latestAction === "read" ||
        latestAction === "search" ||
        latestAction === "code-search"
      ? "analyzing"
      : "verifying";
  const rawHeader = input.startingLabel ? undefined : stage?.trim();
  const header = rawHeader && (!zh || hasChineseText(rawHeader)) ? rawHeader : undefined;
  let status: string | undefined;
  let currentStage: ProgressStageKind = "think";
  if (waiting) {
    currentStage = "wait";
    if (input.awaitingUser === "input") status = desktopText(zh, "Waiting for your input");
    else if (!inlineApproval) status = desktopText(zh, "Waiting for approval");
  } else if (input.startingLabel) {
    currentStage = "run";
    status =
      zh && !hasChineseText(input.startingLabel) ? desktopText(zh, "Working") : input.startingLabel;
  } else if (children && !active) {
    currentStage = "wait";
    const subagentLabel = waitingOnSubagentsLabel(children, resolve);
    status =
      zh && !hasChineseText(subagentLabel)
        ? desktopText(zh, "Waiting on {value} subagents", children)
        : subagentLabel;
  } else if (paused) {
    currentStage = "wait";
    status = desktopText(zh, "Waiting");
  } else if (active) {
    if (active.itemType === "reasoning") {
      currentStage = "think";
      status =
        latestThought ??
        desktopText(
          zh,
          latestPhase === "analyzing"
            ? "Analyzing context"
            : latestPhase === "verifying"
              ? "Reviewing results"
              : "Thinking",
        );
    } else if (runningTools.length > 1) {
      if (runningTools.every(isFileRead)) {
        currentStage = "read";
        status = desktopText(zh, "Reading {value} files", runningTools.length);
      } else if (runningTools.every((tool) => toolGroupAction(tool) === "edit")) {
        currentStage = "edit";
        status = desktopText(zh, "Editing {value} files", runningTools.length);
      } else {
        currentStage = "run";
        status = desktopText(zh, "Running {value} actions", runningTools.length);
      }
    } else {
      const classifiedActive = classifyWorkActivity(active, zh, true);
      currentStage = classifiedActive.stage;
      status = classifiedActive.label;
    }
  } else if (answering) {
    currentStage = "reply";
    status = desktopText(zh, "Streaming reply");
  } else if (!blocked) {
    currentStage = "think";
    if (latestThought) {
      status = latestThought;
    } else if (latest) {
      status = desktopText(
        zh,
        latestPhase === "analyzing" ? "Analyzing context" : "Reviewing results",
      );
    } else if (messageId || header) {
      status = desktopText(zh, "Thinking");
    } else {
      currentStage = "wait";
      status = desktopText(zh, "Waiting for a response");
    }
  }

  const heading = header || (!status && expandable ? desktopText(zh, "View activity") : undefined);
  const payload = active?.structuredPayload;
  const activeStartedAt = payload
    ? payload.startedAt && DateTime.formatIso(payload.startedAt)
    : (active?.createdAt ?? null);
  const startedAt = input.activeTurnStartedAt ?? activeStartedAt ?? null;
  const action =
    active?.itemType === "reasoning"
      ? ("thinking" as const)
      : (active ?? (!waiting && !paused && !blocked ? ("thinking" as const) : undefined));
  const showStepCount = input.showStepCount !== false;
  const metaLabel =
    showStepCount && stepCount > 1 ? desktopText(zh, "{value} steps", stepCount) : undefined;
  const metaProps: Pick<StandardProgressRow, "metaLabel" | "metaTone" | "stepCount"> = metaLabel
    ? {
        metaLabel,
        metaTone: "muted",
        stepCount,
      }
    : {};

  const milestoneParts: string[] = [];
  if (readDoneCount > 0) {
    milestoneParts.push(zh ? `已读 ${readDoneCount}` : `Read ${readDoneCount}`);
  }
  if (editDoneCount > 0) {
    milestoneParts.push(zh ? `已改 ${editDoneCount}` : `Edited ${editDoneCount}`);
  }
  let milestoneTone: "muted" | "error" | undefined;
  if (latestVerifyOutcome === "failed") {
    milestoneParts.push(
      zh
        ? verifyDoneCount > 0
          ? `验证 ${verifyDoneCount} · 失败`
          : "验证失败"
        : verifyDoneCount > 0
          ? `Verified ${verifyDoneCount} · failed`
          : "Verify failed",
    );
    milestoneTone = "error";
  } else if (verifyDoneCount > 0) {
    milestoneParts.push(zh ? `验证 ${verifyDoneCount} ✓` : `Verified ${verifyDoneCount} ✓`);
  }
  const milestoneLabel = milestoneParts.length > 0 ? milestoneParts.join(" · ") : undefined;

  const dedupedSteps: StandardProgressRecentStep[] = [];
  for (let i = rawStepsReversed.length - 1; i >= 0; i--) {
    const step = rawStepsReversed[i]!;
    const prev = dedupedSteps.at(-1);
    if (
      prev &&
      prev.status !== "running" &&
      step.status !== "running" &&
      prev.stageLabel === step.stageLabel &&
      prev.label === step.label &&
      prev.status === step.status
    ) {
      dedupedSteps[dedupedSteps.length - 1] = step;
      continue;
    }
    dedupedSteps.push(step);
  }
  const recentSteps = dedupedSteps.length > 0 ? dedupedSteps.slice(-5) : undefined;
  const summaryMetaProps: Pick<
    StandardProgressRow,
    "milestoneLabel" | "milestoneTone" | "recentSteps" | "totalSteps"
  > = {
    ...(milestoneLabel ? { milestoneLabel, milestoneTone: milestoneTone ?? "muted" } : {}),
    ...(recentSteps ? { recentSteps, totalSteps: stepCount } : {}),
  };

  const stepAnchor = active ?? latest;
  const transitionKey = status
    ? `${stepAnchor ? `${stepAnchor.id}:${stepAnchor.toolLifecycleStatus ?? "none"}` : answering ? "reply" : "idle"}:${status}`
    : undefined;
  const stageLabel = status ? stageLabelText(currentStage, zh) : undefined;
  const showTurnTimer = Boolean(action);
  return {
    timelineEntries,
    startedAt,
    heading: heading
      ? {
          label: heading,
          expandable,
          ...(showTurnTimer ? { showTimer: true } : {}),
          ...metaProps,
          ...summaryMetaProps,
        }
      : undefined,
    status: status
      ? {
          label: status,
          expandable: !heading && expandable,
          ...(stageLabel ? { stageLabel } : {}),
          ...(transitionKey ? { transitionKey } : {}),
          ...(action ? { active: action } : {}),
          ...(!heading && showTurnTimer ? { showTimer: true } : {}),
          ...(!heading ? metaProps : {}),
          ...(!heading ? summaryMetaProps : {}),
        }
      : undefined,
  };
}

export interface TimelineLiveFollowBadge {
  readonly label: string;
  readonly metaLabel?: string;
  readonly metaTone?: "muted" | "error";
  readonly active: boolean;
}

const EMPTY_LIVE_FOLLOW_DIFFS: ReadonlyArray<TurnDiffSummary> = [];

/**
 * 脱离底部时为悬浮回底胶囊生成与实时状态行一致的简明进度摘要。
 */
export function deriveTimelineLiveFollowBadge(
  input: {
    readonly timelineEntries: ReadonlyArray<TimelineEntry>;
    readonly latestRun: TimelineLatestRun | null;
    readonly runningRunId?: RunId | null;
    readonly isWorking: boolean;
    readonly awaitingUser?: "approval" | "input" | null;
    readonly startingLabel?: string | null;
    readonly hasUnreadBelow?: boolean;
    readonly showStepCount?: boolean;
    readonly zh?: boolean;
  },
  resolve: MessageResolver = m,
): TimelineLiveFollowBadge | null {
  const boundary = input.timelineEntries.findLastIndex(
    (entry) => timelineEntryStartsResponse(entry) || timelineEntryIsSteer(entry),
  );
  const zh = input.zh ?? (isActiveLocaleZh() || promptIsChinese(input.timelineEntries[boundary]));
  if (input.awaitingUser === "input") {
    return { label: desktopText(zh, "Waiting for your input"), active: false };
  }
  if (input.awaitingUser === "approval") {
    return { label: desktopText(zh, "Waiting for approval"), active: false };
  }
  if (!input.isWorking) {
    return input.hasUnreadBelow ? { label: desktopText(zh, "New reply"), active: false } : null;
  }
  const progress = standardProgress(
    {
      timelineEntries: input.timelineEntries,
      latestRun: input.latestRun,
      runningRunId: input.runningRunId ?? null,
      isWorking: true,
      awaitingUser: input.awaitingUser ?? null,
      startingLabel: input.startingLabel ?? null,
      transcriptView: "standard",
      toolCallVisibility: "showAll",
      turnDiffSummaries: EMPTY_LIVE_FOLLOW_DIFFS,
      supportsConversationRollback: false,
      ...(input.showStepCount === undefined ? {} : { showStepCount: input.showStepCount }),
    },
    resolve,
  );
  const rawLabel = progress.status?.label ?? desktopText(zh, "Streaming reply");
  const label = zh && !hasChineseText(rawLabel) ? desktopText(true, "Working") : rawLabel;
  const metaLabel = progress.status?.metaLabel ?? progress.heading?.metaLabel;
  const metaTone = progress.status?.metaTone ?? progress.heading?.metaTone;
  return {
    label,
    ...(metaLabel ? { metaLabel } : {}),
    ...(metaTone ? { metaTone } : {}),
    active: true,
  };
}

export function deriveLocalSummaryProgress(input: {
  readonly timelineEntries: ReadonlyArray<TimelineEntry>;
  readonly latestRun: TimelineLatestRun | null;
  readonly runningRunId?: RunId | null;
  readonly activeTurnStartedAt?: string | null;
  readonly awaitingUser?: "approval" | "input" | null;
  readonly startingLabel?: string | null;
  readonly showStepCount?: boolean;
  readonly canExpandFullDetails?: boolean;
}): StandardProgressRow | undefined {
  const result = standardProgress(
    {
      timelineEntries: input.timelineEntries,
      latestRun: input.latestRun,
      runningRunId: input.runningRunId ?? null,
      activeTurnStartedAt: input.activeTurnStartedAt ?? null,
      isWorking: true,
      awaitingUser: input.awaitingUser ?? null,
      startingLabel: input.startingLabel ?? null,
      transcriptView: "standard",
      localSummary: "collapsed",
      toolCallVisibility: "showAll",
      turnDiffSummaries: EMPTY_LIVE_FOLLOW_DIFFS,
      supportsConversationRollback: false,
      ...(input.showStepCount === undefined ? {} : { showStepCount: input.showStepCount }),
    },
    m,
  );
  const detail = result.status ?? result.heading;
  if (!detail) return undefined;
  const canExpandFullDetails = input.canExpandFullDetails !== false;
  return {
    ...detail,
    expandable: canExpandFullDetails || Boolean(detail.recentSteps?.length),
    canExpandFullDetails,
  };
}

/**
 * 自适应平滑吐字推进：小块按字符稳步显现，突发大块在数帧内自然追齐且不拆断代理对。
 */
export function advanceSmoothStreamLength(
  currentLength: number,
  targetLength: number,
  text: string,
): number {
  if (currentLength >= targetLength) return targetLength;
  const remaining = targetLength - currentLength;
  const step = Math.max(3, Math.ceil(remaining / 5));
  let next = Math.min(targetLength, currentLength + step);
  if (next < targetLength) {
    const code = text.charCodeAt(next - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      next += 1;
    }
  }
  return next;
}

function timelineRowEntries(
  input: Pick<
    MessagesTimelineRowsInput,
    | "timelineEntries"
    | "toolCallVisibility"
    | "revealedMessageId"
    | "isWorking"
    | "latestRun"
    | "runningRunId"
    | "pendingApprovalRequestIds"
    | "localSummary"
    | "transcriptView"
  >,
  progress?: { messageId: string | undefined; recovered: ReadonlySet<string> },
) {
  const visibility = input.toolCallVisibility ?? "showAll";
  const hideReasoning =
    input.transcriptView === "standard" ||
    (!input.transcriptView && input.localSummary === "expanded");
  const entries =
    LOCAL_CUSTOM_DESKTOP || input.transcriptView
      ? input.timelineEntries.filter(
          (entry) =>
            entry.kind !== "work" ||
            Boolean(entry.entry.projectedItem?.item.deferredWork) ||
            (entry.entry.itemType !== "todo_list" &&
              (!hideReasoning || entry.entry.itemType !== "reasoning")),
        )
      : input.timelineEntries;
  let shown = entries;
  if (visibility === "zen" || input.localSummary === "collapsed") {
    const answering = input.isWorking && input.latestRun?.turnEnded !== true;
    const answeringRunId = answering
      ? deriveUnsettledRunId(input.latestRun ?? null, input.runningRunId ?? null)
      : null;
    const answeringFrom = answering ? lastResponseBoundaryIndex(entries) + 1 : entries.length;
    const terminalIds = deriveTerminalAssistantMessageIds(entries);
    const steerAnswerIds = deriveInFlightSteerAnswerIds(entries);
    const retainedReplyIds = retainedAssistantReplyEntryIds(
      entries,
      input.transcriptView === "standard",
    );
    shown = entries.filter((entry, index) => {
      // Leave historical turns under their own disclosures while the live turn is folded.
      if (visibility !== "zen" && index < answeringFrom) return true;
      if (input.localSummary === "expanded" && index >= answeringFrom) return true;
      if ((LOCAL_CUSTOM_DESKTOP || input.localSummary) && entry.kind === "work") {
        const work = entry.entry;
        if (progress && (progress.recovered.has(entry.id) || recoveredRetry(work))) return false;
        if (keepActivityVisible(work, input.transcriptView === "standard")) return true;
        if (isToolAttempt(work) && !work.questionAnswer) return false;
      }
      if (entry.kind !== "message") {
        return workShownAsFinalAnswerOnly(entry, input.pendingApprovalRequestIds);
      }
      const { message } = entry;
      return (
        message.role !== "assistant" ||
        message.id === input.revealedMessageId ||
        (input.transcriptView === "standard" &&
          (message.streaming || entry.id === progress?.messageId)) ||
        steerAnswerIds.has(message.id) ||
        retainedReplyIds.has(entry.id) ||
        (terminalIds.has(message.id) &&
          index < answeringFrom &&
          (answeringRunId === null || message.runId !== answeringRunId))
      );
    });
  } else if (visibility !== "showAll") {
    shown = entries.filter(
      (entry) =>
        entry.kind !== "work" || !workEntryHiddenByToolCallVisibility(entry.entry, visibility),
    );
  }
  return {
    timelineEntries: withoutSubagentDelegationRows(settleSupersededReasoning(shown)),
    hasDetails: shown.length < entries.length,
  };
}

function deriveTimelineTurnFolds(
  input: Pick<
    MessagesTimelineRowsInput,
    | "timelineEntries"
    | "latestRun"
    | "isWorking"
    | "runlessWorkActive"
    | "runningRunId"
    | "toolCallVisibility"
    | "revealedMessageId"
  >,
) {
  if (input.toolCallVisibility === "zen") return new Map<string, TurnFold>();
  const { timelineEntries } = timelineRowEntries(input);
  const unsettledRunId = deriveUnsettledRunId(input.latestRun ?? null, input.runningRunId ?? null);
  const failedRunIds = failedTimelineRunIds(timelineEntries, input.latestRun ?? null);
  const activeVisualResponseRunIds = deriveActiveVisualResponseRunIds({
    timelineEntries,
    unsettledRunId,
    isWorking: input.isWorking,
  });
  return deriveTurnFolds({
    timelineEntries,
    terminalAssistantMessageIds: deriveTerminalAssistantMessageIds(timelineEntries),
    latestRun: input.latestRun ?? null,
    unfoldedRunIds: new Set([...activeVisualResponseRunIds, ...failedRunIds]),
    runlessWorkActive: input.isWorking && input.runlessWorkActive === true,
    liveSubagentEntryIds: liveSubagentCardEntryIds(timelineEntries),
    retainedAssistantReplyEntryIds: retainedAssistantReplyEntryIds(timelineEntries),
    resolve: m,
  });
}

export function deriveMessagesTimelineRows(
  input: {
    timelineEntries: ReadonlyArray<TimelineEntry>;
    pendingApprovalRequestIds?: ReadonlySet<RuntimeRequestId>;
    latestRun?: TimelineLatestRun | null;
    runningRunId?: RunId | null;
    expandedRunIds?: ReadonlySet<RunId>;
    expandedAttemptIds?: ReadonlySet<RunAttemptId>;
    expandedWorkGroupIds?: ReadonlySet<string>;
    isWorking: boolean;
    /** Native subagent work has no app run; runless entries form the live response. */
    runlessWorkActive?: boolean;
    activeTurnStartedAt?: string | null;
    turnDiffSummaries: ReadonlyArray<TurnDiffSummary>;
    supportsConversationRollback: boolean;
    threadStartCheckpointAvailable?: boolean;
    availableRevertTurnCounts?: ReadonlySet<number> | undefined;
    worktreeSetup?: WorktreeSetupSnapshot | null;
    toolCallVisibility?: ToolCallVisibility;
    localSummary?: "collapsed" | "expanded" | undefined;
    workspaceRoot?: string | undefined;
    transcriptView?: Exclude<TranscriptView, "summary"> | undefined;
    awaitingUser?: "approval" | "input" | null;
    syncing?: boolean;
    startingLabel?: string | null;
    hideThinkingOnly?: boolean;
    showStepCount?: boolean;
    revealedMessageId?: MessageId | null;
  },
  resolve: MessageResolver = m,
): MessagesTimelineRow[] {
  const standard = input.transcriptView === "standard";
  const progress =
    standard && input.isWorking && input.localSummary && !input.latestRun?.turnEnded
      ? standardProgress(input, resolve)
      : undefined;
  const timelineEntries = progress?.timelineEntries ?? timelineRowEntries(input).timelineEntries;
  const embeddedResultRunIds = new Set<RunId>();
  for (const entry of timelineEntries) {
    if ((entry.kind === "html-render" || entry.kind === "mcp-app") && entry.runId !== null) {
      embeddedResultRunIds.add(entry.runId);
    }
  }
  const isPendingApproval = (entry: WorkLogEntry) => {
    const item = entry.projectedItem?.item;
    return (
      item?.type === "approval_request" &&
      input.pendingApprovalRequestIds?.has(item.requestId) === true
    );
  };
  const turnDiffSummaryByAssistantMessageId = new Map<MessageId, TurnDiffSummary>();
  for (const summary of input.turnDiffSummaries) {
    if (summary.assistantMessageId) {
      turnDiffSummaryByAssistantMessageId.set(summary.assistantMessageId, summary);
    }
  }
  const unsettledRunId = deriveUnsettledRunId(input.latestRun ?? null, input.runningRunId ?? null);
  const revertTurnCountByUserMessageId = input.supportsConversationRollback
    ? deriveRevertTurnCountByUserMessageId({
        timelineEntries: input.timelineEntries,
        checkpoints: input.turnDiffSummaries,
        threadStartCheckpointAvailable: input.threadStartCheckpointAvailable === true,
        unsettledRunId,
        availableRevertTurnCounts: input.availableRevertTurnCounts,
      })
    : new Map<MessageId, number>();
  const nextRows: MessagesTimelineRow[] = [];
  const terminalAssistantMessageIds = deriveTerminalAssistantMessageIds(timelineEntries);
  const failedRunIds = failedTimelineRunIds(timelineEntries, input.latestRun ?? null);
  const itemizedRunIds = itemizedFailedRunIds(timelineEntries, failedRunIds);
  const liveSubagentEntryIds = liveSubagentCardEntryIds(timelineEntries);
  const retainedAssistantReplyIds = retainedAssistantReplyEntryIds(timelineEntries, standard);
  const supersededFoldsByAnchorEntryId = deriveSupersededAttemptFolds(
    timelineEntries,
    failedRunIds,
    liveSubagentEntryIds,
    retainedAssistantReplyIds,
  );
  const supersededWorkItemIds = new Set(
    [...supersededFoldsByAnchorEntryId.values()].flatMap((fold) => fold.deferredWorkItemIds),
  );
  const activeVisualResponseRunIds = deriveActiveVisualResponseRunIds({
    timelineEntries: timelineEntries,
    unsettledRunId:
      standard && input.latestRun?.turnEnded && input.latestRun.runId === unsettledRunId
        ? null
        : unsettledRunId,
    isWorking: input.isWorking,
  });
  const runlessWorkActive = input.isWorking && input.runlessWorkActive === true;
  const foldsByAnchorEntryId =
    input.toolCallVisibility === "zen"
      ? new Map<string, TurnFold>()
      : deriveTurnFolds({
          timelineEntries: timelineEntries,
          terminalAssistantMessageIds,
          latestRun: input.latestRun ?? null,
          unfoldedRunIds: new Set([...activeVisualResponseRunIds, ...failedRunIds]),
          runlessWorkActive,
          liveSubagentEntryIds,
          retainedAssistantReplyEntryIds: retainedAssistantReplyIds,
          standard,
          resolve,
        });
  const timelineEntryById = new Map(timelineEntries.map((entry) => [entry.id, entry]));
  const collapsedEntryIds = new Set<string>();
  const collapsedFoldMemberIds = new Set<string>();
  for (const fold of foldsByAnchorEntryId.values()) {
    if (!input.expandedRunIds?.has(fold.runId)) {
      for (const entryId of fold.hiddenEntryIds) {
        collapsedEntryIds.add(entryId);
      }
      for (const entryId of fold.entryIds) {
        collapsedFoldMemberIds.add(entryId);
      }
    }
  }
  const collapsedSupersededEntryIds = new Set<string>();
  for (const fold of supersededFoldsByAnchorEntryId.values()) {
    if (!input.expandedAttemptIds?.has(fold.attemptId)) {
      for (const entryId of fold.hiddenEntryIds) {
        collapsedSupersededEntryIds.add(entryId);
      }
    }
  }
  if (input.pendingApprovalRequestIds?.size) {
    for (const entry of timelineEntries) {
      if (entry.kind === "work" && isPendingApproval(entry.entry)) {
        collapsedEntryIds.delete(entry.id);
        collapsedSupersededEntryIds.delete(entry.id);
      }
    }
  }
  const runIdIsActiveResponse = (runId: RunId | null | undefined) =>
    runId == null ? runlessWorkActive : activeVisualResponseRunIds.has(runId);
  const workEntryIsInActiveRun = (entry: WorkLogEntry) =>
    input.isWorking &&
    entry.toolLifecycleStatus === "inProgress" &&
    (entry.runId == null ? runlessWorkActive : entry.runId === unsettledRunId);

  const activeTurnHeaderIndex = input.isWorking
    ? lastResponseBoundaryIndex(timelineEntries) + 1
    : timelineEntries.length;

  const activeToolEntries: Array<Extract<TimelineEntry, { kind: "work" }>> = [];
  if (
    input.isWorking &&
    !input.localSummary &&
    !input.transcriptView &&
    (unsettledRunId !== null || runlessWorkActive)
  ) {
    let tailAttemptId: string | null | undefined;
    for (let index = timelineEntries.length - 1; index >= activeTurnHeaderIndex; index -= 1) {
      const entry = timelineEntries[index]!;
      if (
        entry.kind !== "work" ||
        entry.entry.tone === "error" ||
        entry.entry.sourceActivityKind === "runtime.error" ||
        entry.entry.itemType === "system_notice" ||
        entry.entry.itemType === "notification" ||
        entry.entry.itemType === "todo_list" ||
        entry.entry.questionAnswer !== undefined ||
        isPendingApproval(entry.entry) ||
        !runIdIsActiveResponse(entry.entry.runId) ||
        entry.entry.sourceActivityKind === "context-compaction" ||
        collapsedEntryIds.has(entry.id) ||
        collapsedSupersededEntryIds.has(entry.id) ||
        foldsByAnchorEntryId.has(entry.id) ||
        supersededFoldsByAnchorEntryId.has(entry.id)
      ) {
        break;
      }
      if (tailAttemptId === undefined) {
        tailAttemptId = entry.attempt?.id ?? null;
      } else if ((entry.attempt?.id ?? null) !== tailAttemptId) {
        break;
      }
      activeToolEntries.push(entry);
    }
  }
  activeToolEntries.reverse();
  const visibleActiveToolEntries = activeToolEntries.filter((entry) =>
    workEntryIsVisibleInGroup(entry.entry, true),
  );
  const activeWorkAnchor = activeToolEntries[0];
  const latestVisibleToolEntry = visibleActiveToolEntries.at(-1);
  const latestRunningToolEntry = visibleActiveToolEntries.findLast((entry) =>
    workEntryIsActiveTurnActivity(entry.entry),
  );
  const latestToolKeepsActivityLive =
    latestRunningToolEntry !== undefined ||
    (latestVisibleToolEntry !== undefined &&
      workEntryIndicatesToolSuccess(latestVisibleToolEntry.entry) &&
      !input.pendingApprovalRequestIds?.size);
  const latestToolFailed =
    latestRunningToolEntry === undefined &&
    latestVisibleToolEntry !== undefined &&
    latestVisibleToolEntry.entry.toolLifecycleStatus !== "declined" &&
    workEntryDisplayIndicatesToolFailure(latestVisibleToolEntry.entry);

  const latestThoughtEntry = visibleActiveToolEntries.findLast(
    (entry) => entry.entry.itemType === "reasoning" && (entry.entry.detail?.trim() ?? "") !== "",
  );
  const activeWorkPlacementEntryId = latestVisibleToolEntry?.id;
  const activeWorkRow =
    activeWorkAnchor && latestVisibleToolEntry && !latestToolFailed
      ? (() => {
          const groupId = workGroupId(activeWorkAnchor.id);
          return {
            kind: "work-live" as const,
            id: latestToolKeepsActivityLive
              ? LIVE_ACTIVITY_ROW_ID
              : `work-live:${activeWorkAnchor.id}`,
            createdAt: activeWorkAnchor.createdAt,
            entry: (latestRunningToolEntry ?? latestVisibleToolEntry).entry,
            groupedEntries: visibleActiveToolEntries.map((entry) => entry.entry),
            groupId,
            expanded: input.expandedWorkGroupIds?.has(groupId) ?? false,
            active: latestToolKeepsActivityLive,
            ...(latestThoughtEntry ? { thought: latestThoughtEntry.entry } : {}),
          };
        })()
      : null;
  const activeWorkEntryIds = new Set(
    activeWorkRow !== null || latestToolFailed ? activeToolEntries.map((entry) => entry.id) : [],
  );
  // A bare `/compact` turn is the compaction itself: one compaction row stands in for its prompt
  // and working indicator, from the moment the turn starts. Likewise an answered "compact before
  // continuing?" question folds into the compaction it asked for.
  const compactionRuns = new Map<RunId, OrchestrationV2IdleCompaction | undefined>();
  const compactedRunIds = new Set<RunId>();
  const pendingResumeCompactionAgeByRunId = new Map<RunId, string>();
  const resumeCompactionAgeByEntryId = new Map<string, string>();
  for (const entry of timelineEntries) {
    if (
      entry.kind === "message" &&
      entry.message.runId !== null &&
      isCompactionCommandMessage(entry.message)
    ) {
      compactionRuns.set(entry.message.runId, idleCompactionOf(entry.message));
    } else if (entry.kind === "work" && entry.entry.runId) {
      if (timelineEntryIsCompaction(entry)) {
        compactedRunIds.add(entry.entry.runId);
        const age = pendingResumeCompactionAgeByRunId.get(entry.entry.runId);
        if (age !== undefined) {
          resumeCompactionAgeByEntryId.set(entry.id, age);
          pendingResumeCompactionAgeByRunId.delete(entry.entry.runId);
        }
      }
      const age = entry.entry.questionAnswer
        ? claudeResumeCompactionAge(entry.entry.questionAnswer)
        : null;
      if (age !== null) pendingResumeCompactionAgeByRunId.set(entry.entry.runId, age);
    }
  }
  const compactionTitle = (runId: RunId | null | undefined, entryId: string) => {
    if (runId == null) return undefined;
    const reason = compactionRuns.get(runId);
    if (reason !== undefined) return resolve(IDLE_COMPACTION_TITLES[reason]);
    const age = resumeCompactionAgeByEntryId.get(entryId);
    return age ? resolve(msg("Context compacted after {age} idle", { age })) : undefined;
  };
  const activeCompactionEntry = timelineEntries.find(
    (entry): entry is Extract<TimelineEntry, { kind: "work" }> =>
      timelineEntryIsCompaction(entry) &&
      entry.kind === "work" &&
      workEntryIsInActiveRun(entry.entry),
  );
  const activeRunIsCompaction =
    input.isWorking && unsettledRunId !== null && compactionRuns.has(unsettledRunId);
  // The item can finish before its run settles; only other work should keep activity visible.
  const compactionRunFinished =
    activeRunIsCompaction &&
    compactedRunIds.has(unsettledRunId) &&
    activeCompactionEntry === undefined;
  const compactionOnlyRunFinished =
    compactionRunFinished &&
    !timelineEntries.some(
      (entry) =>
        timelineEntryRunId(entry) === unsettledRunId &&
        !timelineEntryIsCompaction(entry) &&
        !(entry.kind === "message" && isCompactionCommandMessage(entry.message)),
    );
  const runningCompactionRunId =
    activeRunIsCompaction && !compactionRunFinished ? unsettledRunId : null;
  // Compacting on return holds back the message the user just sent, so the working row says why
  // it is waiting. Any other compaction shows only its live divider, never both.
  const compactsOnReturn =
    runningCompactionRunId !== null && compactionRuns.get(runningCompactionRunId) === "onReturn";
  // The question is answered mid-turn, so the row times this compaction, not the turn.
  const resumeCompactionEntry =
    activeCompactionEntry?.entry.runId != null &&
    resumeCompactionAgeByEntryId.has(activeCompactionEntry.id)
      ? activeCompactionEntry
      : undefined;
  const activeCompactionRunId = compactsOnReturn
    ? runningCompactionRunId
    : (resumeCompactionEntry?.entry.runId ?? null);
  const endedRunId = input.latestRun?.turnEnded === true ? input.latestRun.runId : null;
  const zenAnswerLanded =
    input.toolCallVisibility === "zen" &&
    endedRunId !== null &&
    timelineEntries.findLastIndex((entry) => timelineEntryRunId(entry) === endedRunId) >=
      activeTurnHeaderIndex;
  const appendProgress = (detail: StandardProgressRow, id: string) => {
    nextRows.push({
      kind: "working",
      id,
      createdAt: detail.showTimer ? (progress?.startedAt ?? null) : null,
      progress: detail,
    });
  };
  const appendWorkingRow = () => {
    if (
      (input.transcriptView && !input.localSummary && !hasActiveCompaction) ||
      compactionOnlyRunFinished ||
      zenAnswerLanded ||
      (input.localSummary && input.latestRun?.turnEnded)
    )
      return;
    if (runningCompactionRunId !== null && activeCompactionRunId === null) return;
    if (progress && activeCompactionRunId === null) {
      if (hasActiveCompaction) return;
      if (progress.heading) {
        appendProgress(progress.heading, "working-heading-row");
      } else if (input.localSummary === "expanded" && progress.status) {
        appendProgress(progress.status, "working-indicator-row");
      }
      return;
    }
    nextRows.push({
      kind: "working",
      id: "working-indicator-row",
      createdAt:
        (compactsOnReturn ? undefined : resumeCompactionEntry?.entry.createdAt) ??
        input.activeTurnStartedAt ??
        null,
      ...(activeCompactionRunId !== null ? { compacting: true as const } : {}),
    });
  };
  let hasActivityRow = false;
  const hasActiveCompaction =
    activeCompactionEntry !== undefined || (activeRunIsCompaction && !compactionRunFinished);
  const appendActiveWorkRows = () => {
    if (activeWorkRow === null) return;
    nextRows.push(activeWorkRow);
    hasActivityRow ||= activeWorkRow.active;
    if (activeWorkRow.expanded) {
      nextRows.push(
        expandedWorkGroupRow(
          activeWorkRow.groupId,
          activeWorkRow.createdAt,
          activeWorkRow.groupedEntries,
        ),
      );
    }
    nextRows.push(
      ...viewedImagesRows(
        activeWorkRow.groupId,
        activeWorkRow.createdAt,
        activeWorkRow.groupedEntries,
      ),
    );
  };

  for (let index = 0; index < timelineEntries.length; index += 1) {
    const timelineEntry = timelineEntries[index];
    if (!timelineEntry) {
      continue;
    }

    if (input.isWorking && index === activeTurnHeaderIndex) {
      appendWorkingRow();
    }

    if (timelineEntry.id === activeWorkPlacementEntryId) {
      appendActiveWorkRows();
    }

    // A stopped compaction's own divider already says it stopped.
    if (
      timelineEntry.kind === "event" &&
      (timelineEntry.projectedItem.item.type === "run_interrupt_request" ||
        (timelineEntry.projectedItem.item.type === "run_interrupt_result" &&
          timelineEntry.projectedItem.item.runId !== null &&
          compactionRuns.has(timelineEntry.projectedItem.item.runId) &&
          compactedRunIds.has(timelineEntry.projectedItem.item.runId)))
    ) {
      continue;
    }

    const turnFold = foldsByAnchorEntryId.get(timelineEntry.id);
    const thinkingOnly =
      input.hideThinkingOnly &&
      turnFold &&
      !input.expandedRunIds?.has(turnFold.runId) &&
      turnFold.hiddenEntryIds.size > 0 &&
      [...turnFold.hiddenEntryIds].every((id) => {
        const entry = timelineEntryById.get(id);
        return entry?.kind === "work" && entry.entry.itemType === "reasoning";
      });
    if (turnFold && !thinkingOnly) {
      const deferredWorkItemIds = [...turnFold.entryIds].flatMap((entryId) => {
        const entry = timelineEntryById.get(entryId);
        return entry?.kind === "work" &&
          entry.entry.projectedItem?.item.deferredWork &&
          !supersededWorkItemIds.has(String(entry.entry.projectedItem.sourceItemId))
          ? [String(entry.entry.projectedItem.sourceItemId)]
          : [];
      });
      nextRows.push({
        kind: "turn-fold",
        id: `turn-fold:${turnFold.runId}`,
        ...(deferredWorkItemIds.length > 0 ? { deferredWorkItemIds } : {}),
        createdAt: turnFold.createdAt,
        runId: turnFold.runId,
        label: turnFold.label,
        expanded: input.expandedRunIds?.has(turnFold.runId) ?? false,
      });
    }

    if (collapsedEntryIds.has(timelineEntry.id)) {
      continue;
    }

    const supersededFold = supersededFoldsByAnchorEntryId.get(timelineEntry.id);
    if (supersededFold) {
      nextRows.push({
        kind: "attempt-fold",
        deferredWorkItemIds: supersededFold.deferredWorkItemIds,
        id: `attempt-fold:${supersededFold.attemptId}`,
        createdAt: supersededFold.createdAt,
        runId: supersededFold.runId,
        attemptId: supersededFold.attemptId,
        label: resolve(msg("Superseded attempt")),
        expanded: input.expandedAttemptIds?.has(supersededFold.attemptId) ?? false,
      });
    }

    if (collapsedSupersededEntryIds.has(timelineEntry.id)) {
      continue;
    }

    if (activeWorkEntryIds.has(timelineEntry.id)) {
      continue;
    }

    if (
      timelineEntry.kind === "work" &&
      timelineEntry.entry.sourceActivityKind === "context-compaction"
    ) {
      const active = workEntryIsInActiveRun(timelineEntry.entry);
      if (
        active &&
        activeCompactionRunId !== null &&
        timelineEntry.entry.runId === activeCompactionRunId
      )
        continue;
      const compaction = timelineEntry.entry.structuredPayload;
      const compactionRunId = timelineEntry.entry.runId;
      const title = compactionTitle(compactionRunId, timelineEntry.id);
      const reason = compactionRunId == null ? undefined : compactionRuns.get(compactionRunId);
      const failed = compaction?.type === "compaction" && compaction.status === "failed";
      const failure = failed ? compaction.summary?.trim() || undefined : undefined;
      const compacted =
        !(active && reason) &&
        compaction?.type === "compaction" &&
        compaction.status !== "failed" &&
        compaction.status !== "cancelled" &&
        compaction.status !== "interrupted" &&
        !isOrchestrationV2WorkActive(compaction.status);
      nextRows.push({
        kind: "context-compaction",
        id: timelineEntry.id,
        ...(title ? { title } : {}),
        ...(compacted ? { compacted: true } : {}),
        ...(failed ? { failed: true } : {}),
        ...(failure ? { failure } : {}),
        createdAt: timelineEntry.createdAt,
        label:
          active && reason ? resolve(IDLE_COMPACTING_LABELS[reason]) : timelineEntry.entry.label,
        tokenCounts:
          compaction?.type === "compaction" ? contextCompactionTokenCounts(compaction) : null,
        active,
      });
      continue;
    }

    if (
      timelineEntry.kind === "work" &&
      timelineEntry.entry.runId != null &&
      compactedRunIds.has(timelineEntry.entry.runId) &&
      timelineEntry.entry.questionAnswer !== undefined &&
      claudeResumeCompactionAge(timelineEntry.entry.questionAnswer) !== null
    ) {
      continue;
    }

    if (timelineEntry.kind === "work") {
      const isCustomTranscript = LOCAL_CUSTOM_DESKTOP || Boolean(input.transcriptView);
      const openSummary =
        (input.localSummary === "expanded" &&
          index >= activeTurnHeaderIndex &&
          (!input.transcriptView || input.transcriptView === "standard")) ||
        (LOCAL_CUSTOM_DESKTOP &&
          input.hideThinkingOnly &&
          index < activeTurnHeaderIndex &&
          !input.transcriptView);
      const openTools = openSummary && isToolAttempt(timelineEntry.entry);
      const itemized =
        (input.transcriptView === "verbose" || (openSummary && !openTools)) &&
        !workEntryIsInActiveRun(timelineEntry.entry);
      if (
        (input.transcriptView && isBlockingActivity(timelineEntry.entry)) ||
        isPendingApproval(timelineEntry.entry) ||
        (timelineEntry.entry.runId != null &&
          itemizedRunIds.has(timelineEntry.entry.runId) &&
          (!isCustomTranscript || !isToolAttempt(timelineEntry.entry))) ||
        (timelineEntry.entry.itemType === "error" &&
          timelineEntry.entry.toolLifecycleStatus === "failed") ||
        (timelineEntry.entry.tone === "error" &&
          (!isCustomTranscript || !isToolAttempt(timelineEntry.entry))) ||
        timelineEntry.entry.sourceActivityKind === "runtime.error" ||
        timelineEntry.entry.itemType === "system_notice" ||
        timelineEntry.entry.itemType === "notification" ||
        timelineEntry.entry.itemType === "todo_list" ||
        timelineEntry.entry.questionAnswer !== undefined
      ) {
        nextRows.push({
          kind: "work",
          id: timelineEntry.id,
          createdAt: timelineEntry.createdAt,
          groupedEntries: [timelineEntry.entry],
          isExpandedToolGroup: false,
        });
        continue;
      }
      const groupedEntries = [timelineEntry.entry];
      let cursor = index + 1;
      while (cursor < timelineEntries.length) {
        if (itemized) break;
        const nextEntry = timelineEntries[cursor];
        if (
          !nextEntry ||
          nextEntry.kind !== "work" ||
          (openSummary && !isToolAttempt(nextEntry.entry)) ||
          (input.transcriptView &&
            (isBlockingActivity(nextEntry.entry) ||
              (input.transcriptView !== "verbose" && isFileRead(timelineEntry.entry)
                ? !isFileRead(nextEntry.entry)
                : workEntryIsInActiveRun(nextEntry.entry) !==
                    workEntryIsInActiveRun(timelineEntry.entry) ||
                  (!workEntryIsInActiveRun(nextEntry.entry) &&
                    transcriptStage(nextEntry.entry) !== transcriptStage(timelineEntry.entry))))) ||
          nextEntry.entry.sourceActivityKind === "context-compaction" ||
          (nextEntry.entry.itemType === "error" &&
            nextEntry.entry.toolLifecycleStatus === "failed") ||
          (nextEntry.entry.tone === "error" &&
            (!isCustomTranscript || !isToolAttempt(nextEntry.entry))) ||
          nextEntry.entry.sourceActivityKind === "runtime.error" ||
          nextEntry.entry.itemType === "system_notice" ||
          nextEntry.entry.itemType === "notification" ||
          nextEntry.entry.itemType === "todo_list" ||
          nextEntry.entry.questionAnswer !== undefined ||
          isPendingApproval(nextEntry.entry) ||
          activeWorkEntryIds.has(nextEntry.id) ||
          collapsedEntryIds.has(nextEntry.id) ||
          collapsedSupersededEntryIds.has(nextEntry.id) ||
          foldsByAnchorEntryId.has(nextEntry.id) ||
          supersededFoldsByAnchorEntryId.has(nextEntry.id) ||
          (nextEntry.entry.runId ?? null) !== (timelineEntry.entry.runId ?? null) ||
          nextEntry.attempt?.id !== timelineEntry.attempt?.id
        ) {
          break;
        }
        groupedEntries.push(nextEntry.entry);
        cursor += 1;
      }
      const visibleGroupedEntries = groupedEntries.filter((entry) =>
        workEntryIsVisibleInGroup(entry, workEntryIsInActiveRun(entry)),
      );
      if (visibleGroupedEntries.length > 0) {
        const activeInProgressToolEntries = visibleGroupedEntries.filter(workEntryIsInActiveRun);
        const files =
          (openTools || input.transcriptView) &&
          visibleGroupedEntries.length > 1 &&
          visibleGroupedEntries.every(workEntryIndicatesToolSuccess)
            ? readGroupPaths(visibleGroupedEntries, input.workspaceRoot)
            : undefined;
        const readSummary = files?.size
          ? resolve(
              msg("{count, plural, one {Read {count} file} other {Read {count} files}}", {
                count: files.size,
              }),
            )
          : undefined;
        if (
          openTools ||
          (isCustomTranscript &&
            visibleGroupedEntries.length === 1 &&
            !activeInProgressToolEntries.length &&
            isToolAttempt(timelineEntry.entry))
        ) {
          const details = expandedWorkGroupRow(
            workGroupId(timelineEntry.id),
            timelineEntry.createdAt,
            visibleGroupedEntries,
          );
          if (readSummary) details.displayLabel = readSummary;
          nextRows.push(details);
        } else if (activeInProgressToolEntries.length > 0) {
          const groupId = workGroupId(timelineEntry.id);
          const expanded = input.expandedWorkGroupIds?.has(groupId) ?? false;
          const latestActiveToolEntry = activeInProgressToolEntries.at(-1)!;
          nextRows.push({
            kind: "work-live",
            id: `work-live:${timelineEntry.id}`,
            createdAt: timelineEntry.createdAt,
            entry: latestActiveToolEntry,
            groupedEntries: visibleGroupedEntries,
            groupId,
            expanded,
            active: true,
          });
          hasActivityRow = true;
          if (expanded) {
            nextRows.push(
              expandedWorkGroupRow(groupId, timelineEntry.createdAt, visibleGroupedEntries),
            );
          }
        } else if (
          visibleGroupedEntries.length === 1 &&
          (workLogEntryIsToolLike(visibleGroupedEntries[0]!) ||
            (input.transcriptView && visibleGroupedEntries[0]!.itemType === "reasoning"))
        ) {
          const singleEntry = visibleGroupedEntries[0]!;
          nextRows.push({
            kind: "work",
            id: timelineEntry.id,
            createdAt: timelineEntry.createdAt,
            groupedEntries: visibleGroupedEntries,
            isExpandedToolGroup: false,
            displayLabel:
              !input.transcriptView && toolGroupAction(singleEntry) === "edit"
                ? summarizeToolGroup(visibleGroupedEntries, resolve).summary
                : singleToolCallLabel(singleEntry, resolve),
          });
        } else {
          const groupId = workGroupId(timelineEntry.id);
          const expanded = input.expandedWorkGroupIds?.has(groupId) ?? false;
          const summaryKind = toolGroupSummaryKind(visibleGroupedEntries);
          const primarySourceEntry = visibleGroupedEntries.find(
            (entry) => entry.toolSource !== undefined,
          );
          const primarySourceKey = primarySourceEntry?.toolSource?.key;
          const primarySourceIcon = primarySourceKey
            ? (visibleGroupedEntries.find(
                (entry) =>
                  entry.toolSource?.key === primarySourceKey && entry.toolIcon !== undefined,
              )?.toolIcon ?? primarySourceEntry?.toolSource?.icon)
            : undefined;
          const groupToolSurface =
            primarySourceEntry?.toolSurface ??
            visibleGroupedEntries.findLast((entry) => entry.toolSurface !== undefined)?.toolSurface;
          const groupToolIcon =
            primarySourceIcon ??
            visibleGroupedEntries.findLast((entry) => entry.toolIcon !== undefined)?.toolIcon;
          const latestToolEntry = visibleGroupedEntries.findLast(workLogEntryIsToolLike);
          const singleEntry =
            visibleGroupedEntries.length === 1 ? (visibleGroupedEntries[0] ?? null) : null;
          nextRows.push({
            kind: "work-toggle",
            id: `work-toggle:${timelineEntry.id}`,
            createdAt: timelineEntry.createdAt,
            runId: timelineEntry.entry.runId ?? null,
            groupId,
            hiddenCount: visibleGroupedEntries.length,
            expanded,
            summary:
              singleEntry !== null && !workLogEntryIsToolLike(singleEntry)
                ? singleEntry.label
                : (readSummary ?? summarizeToolGroup(visibleGroupedEntries, resolve).summary),
            summaryKind,
            ...(input.transcriptView && summaryKind === "edit"
              ? { stat: editStat(visibleGroupedEntries) }
              : {}),
            ...(groupToolSurface ? { toolSurface: groupToolSurface } : {}),
            ...(groupToolIcon ? { toolIcon: groupToolIcon } : {}),
            hasFailure:
              latestToolEntry !== undefined &&
              workEntryDisplayIndicatesToolFailure(latestToolEntry),
          });
          if (expanded) {
            nextRows.push(
              expandedWorkGroupRow(groupId, timelineEntry.createdAt, visibleGroupedEntries),
            );
          }
        }
        nextRows.push(
          ...viewedImagesRows(
            workGroupId(timelineEntry.id),
            timelineEntry.createdAt,
            visibleGroupedEntries,
          ),
        );
      }
      index = cursor - 1;
      continue;
    }

    if (timelineEntry.kind === "proposed-plan") {
      nextRows.push({
        kind: "proposed-plan",
        id: timelineEntry.id,
        createdAt: timelineEntry.createdAt,
        proposedPlan: timelineEntry.proposedPlan,
      });
      continue;
    }

    if (timelineEntry.kind === "html-render") {
      nextRows.push({
        kind: "html-render",
        id: timelineEntry.id,
        createdAt: timelineEntry.createdAt,
        htmlRender: timelineEntry.htmlRender,
      });
      continue;
    }

    if (timelineEntry.kind === "sent-message") {
      nextRows.push({
        kind: "sent-message",
        id: timelineEntry.id,
        createdAt: timelineEntry.createdAt,
        text: timelineEntry.text,
      });
      continue;
    }

    if (timelineEntry.kind === "mcp-app") {
      nextRows.push({
        kind: "mcp-app",
        id: timelineEntry.id,
        createdAt: timelineEntry.createdAt,
        sourceThreadId: timelineEntry.sourceThreadId,
        itemId: timelineEntry.itemId,
        revision: timelineEntry.revision,
        mcpApp: timelineEntry.mcpApp,
      });
      continue;
    }

    if (timelineEntry.kind === "event") {
      const previous = nextRows.at(-1);
      if (
        timelineEntry.projectedItem.item.type === "subagent" &&
        previous?.kind === "event" &&
        previous.projectedItem.item.type === "subagent" &&
        previous.projectedItem.item.runId === timelineEntry.projectedItem.item.runId &&
        previous.projectedItem.item.providerTurnId ===
          timelineEntry.projectedItem.item.providerTurnId
      ) {
        nextRows[nextRows.length - 1] = {
          ...previous,
          subagents: [
            ...(previous.subagents ?? [previous.projectedItem]),
            timelineEntry.projectedItem,
          ],
        };
        continue;
      }
      nextRows.push({
        kind: "event",
        id: timelineEntry.id,
        createdAt: timelineEntry.createdAt,
        projectedItem: timelineEntry.projectedItem,
      });
      continue;
    }

    const compactionRunId = timelineEntry.message.runId;
    const compactionRun =
      compactionRunId !== null && isCompactionCommandMessage(timelineEntry.message);
    if (compactionRun) {
      if (!compactedRunIds.has(compactionRunId) && compactionRunId !== activeCompactionRunId) {
        const pending = compactionRunId === runningCompactionRunId;
        const reason = compactionRuns.get(compactionRunId);
        nextRows.push({
          kind: "context-compaction",
          id: `compaction:${compactionRunId}`,
          createdAt: timelineEntry.createdAt,
          label: pending
            ? reason
              ? resolve(IDLE_COMPACTING_LABELS[reason])
              : resolve(msg("Compacting context"))
            : resolve(msg("Context compaction")),
          tokenCounts: null,
          active: pending,
        });
      }
      continue;
    }

    const assistantResponseStillInProgress =
      timelineEntry.message.role === "assistant" &&
      runIdIsActiveResponse(timelineEntry.message.runId);

    const showAssistantMeta =
      timelineEntry.message.role === "assistant" &&
      terminalAssistantMessageIds.has(timelineEntry.message.id) &&
      !assistantResponseStillInProgress;

    nextRows.push({
      kind: "message",
      id: timelineEntry.id,
      createdAt: timelineEntry.createdAt,
      message: timelineEntry.message,
      ...(timelineEntry.projectedItem === undefined
        ? {}
        : { projectedItem: timelineEntry.projectedItem }),
      showAssistantMeta,
      suppressEmptyResponse:
        timelineEntry.message.role === "assistant" &&
        timelineEntry.message.runId != null &&
        embeddedResultRunIds.has(timelineEntry.message.runId),
      showAssistantCopyButton: showAssistantMeta,
      assistantCopyStreaming: timelineEntry.message.streaming || assistantResponseStillInProgress,
      assistantTurnDiffSummary:
        timelineEntry.message.role === "assistant"
          ? turnDiffSummaryByAssistantMessageId.get(timelineEntry.message.id)
          : undefined,
      revertTurnCount:
        timelineEntry.message.role === "user"
          ? revertTurnCountByUserMessageId.get(timelineEntry.message.id)
          : undefined,
    });
  }

  const setupHandedOff =
    input.worktreeSetup !== null &&
    input.worktreeSetup !== undefined &&
    worktreeSetupAgentStarted(input.worktreeSetup) &&
    input.latestRun?.startedAt != null;
  const setupOwnsWorkingSlot =
    !setupHandedOff &&
    (input.worktreeSetup?.phase === "running" || input.worktreeSetup?.phase === "done");
  if (input.worktreeSetup && (!setupHandedOff || input.worktreeSetup.phase !== "running")) {
    const setupRow = {
      kind: "worktree-setup",
      id: WORKTREE_SETUP_ROW_ID,
      createdAt: input.worktreeSetup.startedAt,
      snapshot: input.worktreeSetup,
      embedded: setupHandedOff,
    } as const;
    const firstUserRowIndex = nextRows.findIndex(
      (row) => row.kind === "message" && row.message.role === "user",
    );
    const workingRowIndex = setupOwnsWorkingSlot
      ? nextRows.findIndex((row) => row.kind === "working")
      : -1;
    if (workingRowIndex >= 0) {
      nextRows.splice(workingRowIndex + 1, 0, setupRow);
    } else {
      const insertAt = firstUserRowIndex >= 0 ? firstUserRowIndex + 1 : nextRows.length;
      nextRows.splice(
        insertAt,
        0,
        ...(setupOwnsWorkingSlot
          ? [
              {
                kind: "working",
                id: "working-indicator-row",
                createdAt: input.worktreeSetup.startedAt,
              } as const,
              setupRow,
            ]
          : [setupRow]),
      );
    }
  }

  const hasWorkingRow = nextRows.some((row) => row.kind === "working");
  if (input.isWorking && !hasWorkingRow && activeTurnHeaderIndex === timelineEntries.length) {
    appendWorkingRow();
  }
  if (
    progress?.status &&
    !hasActiveCompaction &&
    !compactionOnlyRunFinished &&
    !setupOwnsWorkingSlot &&
    (progress.heading || input.localSummary !== "expanded")
  ) {
    appendProgress(progress.status, "working-indicator-row");
  }
  if (
    input.isWorking &&
    input.latestRun?.turnEnded !== true &&
    !setupOwnsWorkingSlot &&
    !input.awaitingUser &&
    !(
      input.transcriptView &&
      timelineEntries.some(
        (entry) =>
          entry.kind === "message" && entry.message.role === "assistant" && entry.message.streaming,
      )
    ) &&
    !input.localSummary &&
    !hasActiveCompaction &&
    !compactionOnlyRunFinished &&
    (latestToolFailed || (!hasActivityRow && !input.pendingApprovalRequestIds?.size))
  ) {
    const failedGroupAnchor = latestToolFailed ? activeWorkAnchor : undefined;
    if (failedGroupAnchor) {
      const groupId = workGroupId(failedGroupAnchor.id);
      const expanded = input.expandedWorkGroupIds?.has(groupId) ?? false;
      const groupedEntries = visibleActiveToolEntries.map((entry) => entry.entry);
      nextRows.push({
        kind: "thinking",
        id: LIVE_ACTIVITY_ROW_ID,
        createdAt: input.activeTurnStartedAt ?? null,
        groupId,
        expanded,
      });
      if (expanded) {
        nextRows.push(expandedWorkGroupRow(groupId, failedGroupAnchor.createdAt, groupedEntries));
      }
      nextRows.push(...viewedImagesRows(groupId, failedGroupAnchor.createdAt, groupedEntries));
    } else {
      const waitingOn =
        unsettledRunId === null
          ? 0
          : runningSubagentsAtRunTail(input.timelineEntries, unsettledRunId);
      nextRows.push({
        kind: "thinking",
        id: LIVE_ACTIVITY_ROW_ID,
        createdAt: input.activeTurnStartedAt ?? null,
        ...(waitingOn > 0 ? { label: waitingOnSubagentsLabel(waitingOn, resolve) } : {}),
      });
    }
  }

  const result = attachTrailingToolGroupsToAssistant(
    attachCreatedThreadSummaries(nextRows, timelineEntries, collapsedFoldMemberIds),
  );
  // 同一会话共享一个动画实例，并行任务被正文隔开时只让最新一组驱动它。
  const lastLive = input.transcriptView
    ? result.findLast((row) => row.kind === "work-live")
    : undefined;
  return result.map((row, index) => {
    if (row.kind === "work-live" && lastLive && row !== lastLive) {
      return { ...row, active: false, continuesWorkLog: timelineRowIsWorkLog(result[index + 1]) };
    }
    if (timelineRowIsWorkLog(row) && timelineRowIsWorkLog(result[index + 1])) {
      return { ...row, continuesWorkLog: true };
    }
    if (!timelineRowIsOwnUserMessage(row)) return row;
    const previous = result[index - 1];
    const groupedWithNext = timelineRowIsOwnUserMessage(result[index + 1]);
    const groupedWithPrevious = timelineRowIsOwnUserMessage(previous);
    const continuesSteer =
      groupedWithPrevious &&
      messageIsSteer(row.message) &&
      messageIsSteer(previous.message) &&
      (row.projectedItem?.item.status === "pending") ===
        (previous.projectedItem?.item.status === "pending");
    if (!groupedWithNext && !groupedWithPrevious) return row;
    return { ...row, groupedWithNext, groupedWithPrevious, continuesSteer };
  });
}

function timelineRowIsOwnUserMessage(
  row: MessagesTimelineRow | undefined,
): row is Extract<MessagesTimelineRow, { kind: "message" }> {
  return (
    row?.kind === "message" &&
    row.message.role === "user" &&
    resolveUserMessagePresentation(row.message).attribution === null
  );
}

function messageIsSteer(message: ChatMessage): boolean {
  return message.inputIntent === "steer" || message.inputIntent === "promoted_queued_to_steer";
}

function timelineRowIsWorkLog(row: MessagesTimelineRow | undefined): boolean {
  return (
    row !== undefined &&
    (row.kind === "work" ||
      row.kind === "work-toggle" ||
      row.kind === "work-live" ||
      row.kind === "thinking")
  );
}

function attachCreatedThreadSummaries(
  rows: MessagesTimelineRow[],
  timelineEntries: ReadonlyArray<TimelineEntry>,
  collapsedFoldMemberIds: ReadonlySet<string>,
): MessagesTimelineRow[] {
  const terminalIndexes = new Map<RunId, number>();
  const createdByRun = new Map<RunId, Array<Extract<MessagesTimelineRow, { kind: "event" }>>>();
  for (const [index, row] of rows.entries()) {
    if (row.kind === "message" && row.showAssistantMeta && row.message.runId) {
      terminalIndexes.set(row.message.runId, index);
    }
  }
  for (const entry of timelineEntries) {
    const projectedItem =
      entry.kind === "work"
        ? entry.entry.projectedItem
        : entry.kind === "event"
          ? entry.projectedItem
          : undefined;
    if (projectedItem?.item.type === "thread_created" && projectedItem.item.runId) {
      const runId = projectedItem.item.runId;
      const entries = createdByRun.get(runId) ?? [];
      entries.push({ kind: "event", id: entry.id, createdAt: entry.createdAt, projectedItem });
      createdByRun.set(runId, entries);
    }
  }
  return rows.flatMap((row, index): MessagesTimelineRow[] => {
    if (row.kind === "event" && row.projectedItem.item.type === "thread_created") {
      const runId = row.projectedItem.item.runId;
      const terminalIndex = runId === null ? undefined : terminalIndexes.get(runId);
      if (
        terminalIndex !== undefined &&
        (collapsedFoldMemberIds.has(row.id) || index > terminalIndex)
      )
        return [];
    }
    if (row.kind === "message" && row.showAssistantMeta && row.message.runId) {
      return [
        row,
        ...(createdByRun.get(row.message.runId) ?? []).map((entry) => ({
          ...entry,
          id: `summary:${entry.id}`,
          resourceSummary: true,
        })),
      ];
    }
    return [row];
  });
}

const WORKTREE_SETUP_ROW_ID = "worktree-setup-row";

export type MessagesTimelineRowsInput = Parameters<typeof deriveMessagesTimelineRows>[0];

interface MessagesTimelineRowsProjection {
  readonly input: MessagesTimelineRowsInput;
  readonly rows: MessagesTimelineRow[];
}

/**
 * Runless (imported V1) turns and work after a steer fold under synthetic
 * keys, so the entry's own run id is not enough to open them.
 */
export function timelineTurnFoldRunIdsByEntryId(
  input: Pick<
    MessagesTimelineRowsInput,
    | "timelineEntries"
    | "latestRun"
    | "isWorking"
    | "runlessWorkActive"
    | "runningRunId"
    | "toolCallVisibility"
    | "revealedMessageId"
  >,
): ReadonlyMap<string, RunId> {
  const byEntryId = new Map<string, RunId>();
  for (const fold of deriveTimelineTurnFolds(input).values()) {
    for (const entryId of fold.hiddenEntryIds) byEntryId.set(entryId, fold.runId);
  }
  return byEntryId;
}

function sameCheckpointSummaries(
  previous: MessagesTimelineRowsInput["turnDiffSummaries"],
  next: MessagesTimelineRowsInput["turnDiffSummaries"],
): boolean {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  for (const [index, summary] of previous.entries()) {
    if (!shallow(summary, next[index])) return false;
  }
  return true;
}

function replaceStreamingMessageRows(
  input: MessagesTimelineRowsInput,
  previous: MessagesTimelineRowsProjection,
): MessagesTimelineRow[] | null {
  const {
    timelineEntries: previousEntries,
    latestRun: previousRun,
    turnDiffSummaries: previousCheckpoints,
    expandedRunIds: previousExpandedRuns,
    expandedAttemptIds: previousExpandedAttempts,
    expandedWorkGroupIds: previousExpandedGroups,
    pendingApprovalRequestIds: previousPendingApprovalRequestIds,
    availableRevertTurnCounts: previousAvailableRevertTurnCounts,
    ...previousContext
  } = previous.input;
  const {
    timelineEntries,
    latestRun,
    turnDiffSummaries,
    expandedRunIds,
    expandedAttemptIds,
    expandedWorkGroupIds,
    pendingApprovalRequestIds,
    availableRevertTurnCounts,
    ...context
  } = input;
  // Shell/checkpoint selectors rebuild summaries per event; compare contents.
  if (
    timelineEntries.length !== previousEntries.length ||
    !shallow(previousContext, context) ||
    !shallow(previousRun, latestRun) ||
    !shallow(previousExpandedRuns, expandedRunIds) ||
    !shallow(previousExpandedAttempts, expandedAttemptIds) ||
    !shallow(previousExpandedGroups, expandedWorkGroupIds) ||
    !shallow(previousPendingApprovalRequestIds, pendingApprovalRequestIds) ||
    !shallow(previousAvailableRevertTurnCounts, availableRevertTurnCounts) ||
    !sameCheckpointSummaries(previousCheckpoints, turnDiffSummaries)
  ) {
    return null;
  }
  const replacements = new Map<ChatMessage, Extract<TimelineEntry, { kind: "message" }>>();
  const thoughts = new Map<string, WorkLogEntry>();
  const plans = new Map<string, ProposedPlan>();
  const standardZh =
    input.transcriptView === "standard"
      ? isActiveLocaleZh() ||
        promptIsChinese(
          timelineEntries[
            timelineEntries.findLastIndex(
              (item) => timelineEntryStartsResponse(item) || timelineEntryIsSteer(item),
            )
          ],
        )
      : false;
  for (let index = 0; index < timelineEntries.length; index += 1) {
    const entry = timelineEntries[index]!;
    const previousEntry = previousEntries[index]!;
    if (entry === previousEntry) continue;
    if (
      entry.kind !== previousEntry.kind ||
      entry.id !== previousEntry.id ||
      entry.createdAt !== previousEntry.createdAt ||
      entry.attempt !== previousEntry.attempt
    ) {
      return null;
    }
    if (entry.kind === "work" && previousEntry.kind === "work") {
      if (!isStreamingThoughtUpdate(previousEntry.entry, entry.entry)) return null;
      // 标准视图仅在思考摘要标题发生变化时重建进度行，其余流式增量不触发重排。
      if (input.transcriptView === "standard" && !entry.entry.projectedItem?.item.deferredWork) {
        if (
          latestThoughtHeadline(previousEntry.entry.detail, standardZh) !==
          latestThoughtHeadline(entry.entry.detail, standardZh)
        ) {
          return null;
        }
        continue;
      }
      thoughts.set(entry.id, entry.entry);
      continue;
    }
    if (entry.kind === "proposed-plan" && previousEntry.kind === "proposed-plan") {
      const { planMarkdown: _before, updatedAt: _beforeAt, ...before } = previousEntry.proposedPlan;
      const { planMarkdown: _after, updatedAt: _afterAt, ...after } = entry.proposedPlan;
      if (!shallow(before, after)) return null;
      plans.set(entry.id, entry.proposedPlan);
      continue;
    }
    if (entry.kind !== "message" || previousEntry.kind !== "message") return null;
    if (
      entry.projectedItem !== previousEntry.projectedItem &&
      (entry.projectedItem === undefined ||
        previousEntry.projectedItem === undefined ||
        !isStreamingTurnItemTextUpdate(previousEntry.projectedItem, entry.projectedItem))
    ) {
      return null;
    }
    if (
      entry.message === previousEntry.message &&
      entry.projectedItem === previousEntry.projectedItem
    )
      continue;
    if (!isStreamingMessageTextUpdate(previousEntry.message, entry.message)) return null;
    replacements.set(previousEntry.message, entry);
  }
  if (replacements.size === 0 && thoughts.size === 0 && plans.size === 0) return previous.rows;
  // Rows settle superseded thinking after tool visibility filtering, which these entries
  // have not seen; the fast path keeps item status, so the row's settled status still holds.
  const patchedThoughts = new Map<WorkLogEntry, WorkLogEntry>();
  const patchThought = (entry: WorkLogEntry) => {
    const thought = thoughts.get(entry.id);
    if (!thought) return entry;
    let patched = patchedThoughts.get(entry);
    if (!patched) {
      patched =
        entry.toolLifecycleStatus === thought.toolLifecycleStatus ||
        entry.toolLifecycleStatus === undefined
          ? thought
          : { ...thought, toolLifecycleStatus: entry.toolLifecycleStatus };
      patchedThoughts.set(entry, patched);
    }
    return patched;
  };
  const patchedGroups = new Map<WorkLogEntry[], WorkLogEntry[]>();
  const patchGroup = (group: WorkLogEntry[]) => {
    if (!group.some((entry) => thoughts.has(entry.id))) return group;
    const patched = patchedGroups.get(group) ?? group.map(patchThought);
    patchedGroups.set(group, patched);
    return patched;
  };
  const patchedLiveThoughtIds = new Set<string>();
  const rows = previous.rows.map((row): MessagesTimelineRow => {
    if (row.kind === "proposed-plan") {
      const proposedPlan = plans.get(row.id);
      return proposedPlan ? { ...row, proposedPlan } : row;
    }
    if (row.kind === "work-live") {
      const groupedEntries = patchGroup(row.groupedEntries);
      if (groupedEntries === row.groupedEntries) return row;
      for (const entry of groupedEntries) {
        if (thoughts.has(entry.id)) patchedLiveThoughtIds.add(entry.id);
      }
      return {
        ...row,
        entry: patchThought(row.entry),
        groupedEntries,
        ...(row.thought ? { thought: patchThought(row.thought) } : {}),
      };
    }
    if (row.kind === "work") {
      const groupedEntries = patchGroup(row.groupedEntries);
      return groupedEntries === row.groupedEntries ? row : { ...row, groupedEntries };
    }
    if (row.kind !== "message" && row.kind !== "assistant-meta") return row;
    const entry = replacements.get(row.message);
    return entry
      ? {
          ...row,
          message: entry.message,
          ...(entry.projectedItem === undefined ? {} : { projectedItem: entry.projectedItem }),
        }
      : row;
  });
  // Only a live row holds thinking without deriving a label from its text. Settled
  // groups, folded turns, and work toggles summarize it, so they need the full rebuild.
  for (const id of thoughts.keys()) if (!patchedLiveThoughtIds.has(id)) return null;
  return rows;
}

/**
 * Rows read a thought's text only through its blankness (visibility, the live
 * thought line) and through labels that live rows do not store.
 */
function isStreamingThoughtUpdate(previous: WorkLogEntry, next: WorkLogEntry): boolean {
  if (
    previous.itemType !== "reasoning" ||
    previous.projectedItem === undefined ||
    next.projectedItem === undefined ||
    !isStreamingTurnItemTextUpdate(previous.projectedItem, next.projectedItem) ||
    Boolean(previous.detail?.trim()) !== Boolean(next.detail?.trim())
  ) {
    return false;
  }
  const {
    detail: _before,
    structuredPayload: _beforeItem,
    projectedItem: _beforeRow,
    ...rest
  } = previous;
  const {
    detail: _after,
    structuredPayload: _afterItem,
    projectedItem: _afterRow,
    ...nextRest
  } = next;
  return shallow(rest, nextRest);
}

export function deriveMessagesTimelineRowsWithState(
  input: MessagesTimelineRowsInput,
  previous: MessagesTimelineRowsProjection | null = null,
  resolve: MessageResolver = m,
): MessagesTimelineRowsProjection {
  return {
    input,
    rows:
      (previous === null ? null : replaceStreamingMessageRows(input, previous)) ??
      deriveMessagesTimelineRows(input, resolve),
  };
}

export function computeStableMessagesTimelineRows(
  rows: MessagesTimelineRow[],
  previous: MessagesTimelineRow[],
): MessagesTimelineRow[] {
  if (previous.length === 0 || rows === previous) return rows;
  // Streaming preserves row order. Only index the old rows when an insertion or move shifts IDs.
  let byId: Map<string, MessagesTimelineRow> | undefined;
  let result: MessagesTimelineRow[] | undefined;
  let changed = rows.length !== previous.length;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]!;
    const samePosition = previous[index];
    if (samePosition === row) continue;
    if (samePosition && samePosition.id !== row.id && !byId) {
      byId = new Map();
      for (const item of previous) byId.set(item.id, item);
    }
    const candidate = byId ? byId.get(row.id) : samePosition;
    const stable =
      candidate && candidate !== row && isRowUnchanged(candidate, row) ? candidate : row;
    if (stable !== samePosition) changed = true;
    if (stable !== row) {
      result ??= rows.slice();
      result[index] = stable;
    }
  }
  return changed ? (result ?? rows) : previous;
}

function isRowUnchanged(a: MessagesTimelineRow, b: MessagesTimelineRow): boolean {
  if (a.kind !== b.kind || a.id !== b.id) return false;

  switch (a.kind) {
    case "working":
      return (
        a.createdAt === (b as typeof a).createdAt &&
        a.compacting === (b as typeof a).compacting &&
        shallow(a.progress, (b as typeof a).progress)
      );
    case "thinking": {
      const bt = b as typeof a;
      return (
        a.createdAt === bt.createdAt &&
        a.groupId === bt.groupId &&
        a.expanded === bt.expanded &&
        a.label === bt.label
      );
    }
    case "worktree-setup":
      return a.snapshot === (b as typeof a).snapshot;

    case "assistant-meta": {
      const bm = b as typeof a;
      return (
        a.createdAt === bm.createdAt &&
        a.projectedItem === bm.projectedItem &&
        a.message === bm.message &&
        a.showAssistantCopyButton === bm.showAssistantCopyButton &&
        a.assistantCopyStreaming === bm.assistantCopyStreaming
      );
    }

    case "attempt-fold":
    case "turn-fold": {
      const bf = b as typeof a;
      const anchors = a.deferredWorkItemIds ?? [];
      const nextAnchors = bf.deferredWorkItemIds ?? [];
      return (
        a.createdAt === bf.createdAt &&
        a.label === bf.label &&
        a.expanded === bf.expanded &&
        anchors.length === nextAnchors.length &&
        anchors.every((id, index) => id === nextAnchors[index])
      );
    }

    case "context-compaction": {
      const bc = b as typeof a;
      return (
        a.createdAt === bc.createdAt &&
        a.label === bc.label &&
        a.active === bc.active &&
        a.title === bc.title &&
        a.failed === bc.failed &&
        a.failure === bc.failure
      );
    }

    case "proposed-plan":
      return a.proposedPlan === (b as typeof a).proposedPlan;

    case "viewed-images": {
      const bv = b as typeof a;
      return (
        a.createdAt === bv.createdAt &&
        a.paths.length === bv.paths.length &&
        a.paths.every((path, index) => path === bv.paths[index])
      );
    }

    case "html-render": {
      // Tool updates rebuild entries; preserve frames for unchanged pages.
      const bh = b as typeof a;
      return a.createdAt === bh.createdAt && htmlRenderReferencesEqual(a.htmlRender, bh.htmlRender);
    }

    case "sent-message": {
      const bs = b as typeof a;
      return a.createdAt === bs.createdAt && a.text === bs.text;
    }

    case "mcp-app": {
      const bm = b as typeof a;
      return (
        a.createdAt === bm.createdAt &&
        a.revision === bm.revision &&
        mcpAppReferencesEqual(a.mcpApp, bm.mcpApp)
      );
    }

    case "event":
      return (
        a.projectedItem === (b as typeof a).projectedItem &&
        a.resourceSummary === (b as typeof a).resourceSummary &&
        Equal.equals(a.subagents, (b as typeof a).subagents)
      );

    case "work": {
      const bw = b as typeof a;
      return (
        a.isExpandedToolGroup === bw.isExpandedToolGroup &&
        a.displayLabel === bw.displayLabel &&
        Equal.equals(a.groupedEntries, bw.groupedEntries)
      );
    }

    case "work-live": {
      const bw = b as typeof a;
      return (
        a.createdAt === bw.createdAt &&
        a.groupId === bw.groupId &&
        a.expanded === bw.expanded &&
        a.active === bw.active &&
        Equal.equals(a.entry, bw.entry) &&
        Equal.equals(a.groupedEntries, bw.groupedEntries)
      );
    }

    case "work-toggle": {
      const bw = b as typeof a;
      return (
        a.createdAt === bw.createdAt &&
        a.runId === bw.runId &&
        a.groupId === bw.groupId &&
        a.hiddenCount === bw.hiddenCount &&
        a.expanded === bw.expanded &&
        a.summary === bw.summary &&
        a.summaryKind === bw.summaryKind &&
        a.stat?.additions === bw.stat?.additions &&
        a.stat?.deletions === bw.stat?.deletions &&
        a.toolSurface === bw.toolSurface &&
        Equal.equals(a.toolIcon, bw.toolIcon) &&
        a.hasFailure === bw.hasFailure
      );
    }

    case "message": {
      const bm = b as typeof a;
      return (
        a.message === bm.message &&
        a.projectedItem === bm.projectedItem &&
        a.showAssistantMeta === bm.showAssistantMeta &&
        a.suppressEmptyResponse === bm.suppressEmptyResponse &&
        a.showAssistantCopyButton === bm.showAssistantCopyButton &&
        a.assistantCopyStreaming === bm.assistantCopyStreaming &&
        a.assistantTurnDiffSummary === bm.assistantTurnDiffSummary &&
        a.revertTurnCount === bm.revertTurnCount &&
        a.groupedWithNext === bm.groupedWithNext &&
        a.groupedWithPrevious === bm.groupedWithPrevious &&
        a.continuesSteer === bm.continuesSteer
      );
    }
  }
}

export function handoffRunsSignature(runs: ReadonlyArray<HandoffTimelineRun>): string {
  return runs
    .map(
      (run) =>
        `${run.id}\0${run.providerInstanceId}\0${run.ordinal}\0${run.modelSelection.instanceId}\0${run.modelSelection.model}`,
    )
    .join("\n");
}

// Expanded-id sets can be rebuilt during render; comparing them by content keeps
// the render-time state update in useIncrementalTimelineRows from repeating forever.
export function sameRowsInput(
  left: MessagesTimelineRowsInput,
  right: MessagesTimelineRowsInput,
): boolean {
  for (const key of Object.keys(right) as Array<keyof MessagesTimelineRowsInput>) {
    const previous = left[key];
    const next = right[key];
    if (Object.is(previous, next)) continue;
    if (previous instanceof Set && next instanceof Set && shallow(previous, next)) continue;
    return false;
  }
  return Object.keys(left).length === Object.keys(right).length;
}
