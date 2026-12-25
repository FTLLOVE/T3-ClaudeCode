import { desktopText } from "~/localCustomI18n";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ChevronDownIcon, CircleAlertIcon, CircleCheckIcon, CircleDotIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useSyncExternalStore } from "react";

import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { cn } from "~/lib/utils";
import { useIsZhLocale } from "../../localCustomI18n";
import { isSidebarAgent } from "./localSidebarHierarchy";
import { resolveSidebarThreadStatus } from "../Sidebar.logic";
import {
  agentStage,
  hasPendingCompletion,
  readSidebarCompletionAcknowledgment,
  subscribeSidebarCompletionAcknowledgments,
} from "./sidebarLocalCompletion";

const subscribeToNoChanges = () => () => {};
const noStatus = () => null;

function resolveLocalSidebarGroupStatus(
  threads: readonly EnvironmentThreadShell[],
  isUnread: (thread: EnvironmentThreadShell) => boolean,
) {
  const statuses = new Set(threads.map(resolveSidebarThreadStatus));
  const agents = new Set(threads.filter(isSidebarAgent).map(agentStage));
  if (
    statuses.has("approval") ||
    statuses.has("input") ||
    statuses.has("request") ||
    statuses.has("limited") ||
    threads.some((thread) => thread.hasActionableProposedPlan)
  )
    return "attention";
  if (statuses.has("failed") || agents.has("failed") || agents.has("stopped")) return "failed";
  if (
    agents.has("working") ||
    statuses.has("working") ||
    statuses.has("preparing") ||
    threads.some((thread) => thread.runtime?.status === "running")
  )
    return "working";
  if (threads.some(isUnread)) return "unread";
  return null;
}

export function useLocalSidebarGroupStatus(threads: readonly EnvironmentThreadShell[]) {
  const getStatus = () => {
    return resolveLocalSidebarGroupStatus(threads, (thread) => {
      const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
      return hasPendingCompletion(thread, readSidebarCompletionAcknowledgment(key));
    });
  };

  return useSyncExternalStore(
    threads.length > 0 ? subscribeSidebarCompletionAcknowledgments : subscribeToNoChanges,
    threads.length > 0 ? getStatus : noStatus,
    noStatus,
  );
}

export function LocalSidebarStatusGlyph({
  status,
  label,
}: {
  status: "working" | "done" | "completed" | "attention" | "failed";
  label: string;
}) {
  return (
    <span
      ref={status === "working" ? observeVisibleAnimation : undefined}
      data-local-sidebar-glyph={status}
    >
      {status === "completed" ? <CircleCheckIcon aria-hidden className="size-3.5" /> : null}
      {status === "attention" ? <CircleDotIcon aria-hidden className="size-3" /> : null}
      {status === "failed" ? <CircleAlertIcon aria-hidden className="size-3" /> : null}
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function LocalSidebarSection({
  id,
  label,
  count,
  collapsed,
  onToggle,
  hiddenThreads,
}: {
  id: string;
  label: string;
  count: number | undefined;
  collapsed: boolean;
  onToggle: () => void;
  hiddenThreads: readonly EnvironmentThreadShell[];
}) {
  const gt = useGT();
  const isZh = useIsZhLocale();
  const status = useLocalSidebarGroupStatus(hiddenThreads);
  return (
    <li className={cn("list-none", count !== undefined && "sticky top-0 z-[1] bg-sidebar")}>
      <button
        type="button"
        data-sidebar-row={count !== undefined ? `group:${id}` : undefined}
        data-local-sidebar-group-toggle={count !== undefined || undefined}
        aria-expanded={!collapsed}
        onClick={onToggle}
        className={cn(
          count !== undefined
            ? "local-sidebar-row local-sidebar-secondary cursor-pointer focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            : "flex h-[26px] w-full items-center gap-1.5 px-2 text-2xs font-medium",
        )}
      >
        <span className={count !== undefined ? "local-sidebar-slot" : "contents"}>
          <ChevronDownIcon
            aria-hidden
            className={cn(
              count !== undefined ? "local-sidebar-chevron" : "size-3",
              collapsed && "-rotate-90",
            )}
            strokeWidth={1.5}
            absoluteStrokeWidth
          />
        </span>
        <span className={count !== undefined ? "local-sidebar-label" : "min-w-0 flex-1 truncate"}>
          {label}
        </span>
        {count !== undefined ? <SidebarGroupCount count={count} /> : null}
        {status ? (
          <LocalSidebarStatusGlyph
            status={status === "unread" ? "done" : status}
            label={
              status === "attention"
                ? gt("Needs attention")
                : status === "failed"
                  ? gt("Failed", { $context: "thread status" })
                  : status === "unread"
                    ? desktopText(isZh, "Unread")
                    : gt("Working", { $context: "thread status" })
            }
          />
        ) : null}
      </button>
    </li>
  );
}

export function SidebarGroupCount({ count }: { count: number }) {
  return (
    <span
      data-local-group-count
      data-single-digit={count < 10 || undefined}
      aria-label={String(count)}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
