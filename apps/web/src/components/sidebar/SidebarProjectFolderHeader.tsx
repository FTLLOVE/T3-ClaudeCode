import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ContextMenuSource } from "@t3tools/contracts";
import { ChevronDownIcon, FolderIcon, FolderOpenIcon, SquarePenIcon } from "lucide-react";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { memo, useSyncExternalStore, type MouseEvent as ReactMouseEvent } from "react";

import { ProjectChanges } from "./ProjectChanges";
import { cn } from "~/lib/utils";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { LOCAL_CUSTOM_DESKTOP } from "../../localCustom";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  hasPendingCompletion,
  readSidebarCompletionAcknowledgment,
  subscribeSidebarCompletionAcknowledgments,
} from "./sidebarLocalCompletion";
import {
  LocalSidebarStatusGlyph,
  SidebarGroupCount,
  useLocalSidebarGroupStatus,
} from "./LocalSidebarSection";

const FOLDER_DOT_CLASS_NAME = {
  attention: "bg-warning",
  failed: "bg-error",
  unread: "bg-success",
  working: "bg-info",
} as const;

const FOLDER_DOT_LABEL = {
  attention: msg(", needs you", { $context: "project folder status, read after its name" }),
  failed: msg(", failed", { $context: "project folder status, read after its name" }),
  unread: msg(", done", { $context: "project folder status, read after its name" }),
  working: msg(", working", { $context: "project folder status, read after its name" }),
} as const;

const subscribeToNoChanges = () => () => {};
const EMPTY_GROUP_THREADS: readonly EnvironmentThreadShell[] = [];

/** The folder's sidebar tree row; its thread rows name it as their parent. */
export function sidebarFolderRowId(projectKey: string) {
  return `folder:${projectKey}`;
}

export const SidebarProjectFolderHeader = memo(function SidebarProjectFolderHeader(props: {
  group: SidebarProjectSnapshot;
  compact?: boolean;
  reorderable?: boolean;
  collapsed: boolean;
  selected?: boolean;
  hiddenThreads: readonly EnvironmentThreadShell[];
  groupedCount?: number | undefined;
  onToggle: (group: SidebarProjectSnapshot, event?: ReactMouseEvent<HTMLButtonElement>) => void;
  onNewThread: (group: SidebarProjectSnapshot) => void;
  onContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { group, collapsed, hiddenThreads, selected, groupedCount, compact = false } = props;
  const grouped = groupedCount !== undefined;
  const groupedStatus = useLocalSidebarGroupStatus(
    grouped && collapsed ? hiddenThreads : EMPTY_GROUP_THREADS,
  );
  const showActivity = collapsed || selected !== undefined;
  const rowId = sidebarFolderRowId(group.projectKey);
  const FolderStateIcon = collapsed ? FolderIcon : FolderOpenIcon;
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const hiddenStatuses = hiddenThreads.map((thread) => {
    const threadKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    return {
      ...thread,
      threadKey,
      lastVisitedAt: resolveThreadLastVisitedAt(
        thread.lastVisitedAt,
        localLastVisitedAtById[threadKey],
      ),
    };
  });
  const getDot = () =>
    showActivity
      ? resolveSidebarFolderDot(
          hiddenStatuses,
          LOCAL_CUSTOM_DESKTOP
            ? (thread) => {
                return hasPendingCompletion(
                  thread,
                  readSidebarCompletionAcknowledgment(thread.threadKey),
                );
              }
            : undefined,
        )
      : null;
  const dot = useSyncExternalStore(
    LOCAL_CUSTOM_DESKTOP && showActivity
      ? subscribeSidebarCompletionAcknowledgments
      : subscribeToNoChanges,
    getDot,
    () => null,
  );
  const localStatusDot = LOCAL_CUSTOM_DESKTOP && (dot === "working" || dot === "unread");
  const effectiveStatus = groupedStatus ?? (localStatusDot ? dot : null);
  return (
    <li
      data-testid="sidebar-project-folder"
      className={cn(
        "group/project-folder relative list-none",
        LOCAL_CUSTOM_DESKTOP && "flex items-center",
        !compact && !LOCAL_CUSTOM_DESKTOP && "mt-2 first:mt-0",
        grouped && !compact && "sticky top-0 z-[1] bg-sidebar",
      )}
    >
      <button
        type="button"
        data-sidebar-row={rowId}
        data-sidebar-project-sort-key={props.reorderable ? group.projectKey : undefined}
        draggable={props.reorderable}
        data-local-sidebar-group-toggle={grouped || undefined}
        data-has-status-dot={!grouped && dot ? "" : undefined}
        aria-expanded={selected === undefined ? !collapsed : !collapsed}
        aria-pressed={selected}
        onClick={(event) => props.onToggle(group, event)}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onContextMenu(
            group,
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          );
        }}
        className={cn(
          "group/project-row flex w-full items-center rounded-(--control-radius) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          LOCAL_CUSTOM_DESKTOP
            ? "local-sidebar-row local-sidebar-project min-w-0 flex-1"
            : "gap-1.5 px-(--sidebar-row-content-inset)",
          props.reorderable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
          !LOCAL_CUSTOM_DESKTOP && (compact ? "h-7 pe-8" : "h-8 pe-8"),
          selected && !LOCAL_CUSTOM_DESKTOP && "font-semibold",
        )}
      >
        {LOCAL_CUSTOM_DESKTOP || grouped ? (
          <span
            className={LOCAL_CUSTOM_DESKTOP ? "local-sidebar-chevron-slot" : "local-sidebar-slot"}
          >
            <ChevronDownIcon
              aria-hidden
              className={cn("local-sidebar-chevron", collapsed && "-rotate-90")}
              strokeWidth={1.5}
              absoluteStrokeWidth
            />
          </span>
        ) : null}
        {LOCAL_CUSTOM_DESKTOP || !grouped ? (
          <span
            className={cn(
              "relative shrink-0",
              LOCAL_CUSTOM_DESKTOP
                ? "local-sidebar-slot"
                : "size-3.5 text-sidebar-muted-foreground",
            )}
          >
            <FolderStateIcon
              aria-hidden
              data-sidebar-project-folder-icon=""
              className={LOCAL_CUSTOM_DESKTOP ? "size-[15px]" : "size-full"}
              strokeWidth={LOCAL_CUSTOM_DESKTOP ? 1.5 : 1.75}
              absoluteStrokeWidth
            />
          </span>
        ) : null}
        <span
          className={
            LOCAL_CUSTOM_DESKTOP
              ? "local-sidebar-label"
              : "min-w-0 flex-1 truncate text-sm font-medium text-sidebar-foreground/90"
          }
        >
          {group.displayName}
        </span>
        {LOCAL_CUSTOM_DESKTOP ? (
          <>
            {effectiveStatus ? (
              <LocalSidebarStatusGlyph
                status={effectiveStatus === "unread" ? "done" : effectiveStatus}
                label={m(FOLDER_DOT_LABEL[effectiveStatus])}
              />
            ) : null}
            {groupedCount !== undefined ? <SidebarGroupCount count={groupedCount} /> : null}
          </>
        ) : (
          <>
            {grouped ? <SidebarGroupCount count={groupedCount} /> : null}
            {groupedStatus ? (
              <LocalSidebarStatusGlyph
                status={groupedStatus === "unread" ? "done" : groupedStatus}
                label={m(FOLDER_DOT_LABEL[groupedStatus])}
              />
            ) : !grouped && dot ? (
              <span
                data-sidebar-project-status={localStatusDot ? dot : undefined}
                className={cn("size-1.5 shrink-0 rounded-full", FOLDER_DOT_CLASS_NAME[dot])}
              >
                <span className="sr-only">{m(FOLDER_DOT_LABEL[dot])}</span>
              </span>
            ) : null}
          </>
        )}
      </button>
      {LOCAL_CUSTOM_DESKTOP ? (
        <>
          <ProjectChanges key={group.workspaceRoot} group={group} />
          <span aria-hidden className="local-sidebar-project-action-spacer" />
        </>
      ) : null}
      <span
        className={cn(
          "absolute inset-y-0 end-1 flex items-center opacity-0 transition-opacity duration-120 focus-within:opacity-100 group-hover/project-folder:opacity-100 pointer-coarse:opacity-100",
          LOCAL_CUSTOM_DESKTOP && "end-[8px]",
        )}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                data-sidebar-action-for={rowId}
                size="icon-xs"
                variant="ghost-muted"
                data-local-sidebar-project-action={LOCAL_CUSTOM_DESKTOP ? "" : undefined}
                aria-label={gt("New thread in {project}", { project: group.displayName })}
                onClick={() => props.onNewThread(group)}
              />
            }
          >
            <SquarePenIcon
              aria-hidden
              strokeWidth={LOCAL_CUSTOM_DESKTOP ? 1.5 : undefined}
              absoluteStrokeWidth={LOCAL_CUSTOM_DESKTOP}
            />
          </TooltipTrigger>
          <TooltipPopup>
            <T>
              New thread in <Var>{group.displayName}</Var>
            </T>
          </TooltipPopup>
        </Tooltip>
      </span>
    </li>
  );
});
