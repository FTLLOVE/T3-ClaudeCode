import { useState, type MouseEvent } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { InlineButton } from "../ui/button";
import * as DateTime from "effect/DateTime";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatWorkingDurationLabel } from "@t3tools/client-runtime/state/models";
import { useMessages } from "gt-react";
import { desktopText, useIsZhLocale } from "../../localCustomI18n";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { environmentThreadDetails } from "../../state/threads";
import type { SidebarThreadSummary } from "../../types";
import { localSidebarThreadKey } from "./localSidebarHierarchy";
import { agentStage, completionTime } from "./sidebarLocalCompletion";

const previewLimit = 6;

const labels = {
  attention: "Needs action",
  failed: "Failed",
  working: "Running",
  stopped: "Stopped",
  completed: "Completed",
  idle: "Idle",
} as const;

// Only consult an already cached parent projection. Hovering must not open or visit children.
export function AgentPreview({
  agents,
  parent,
  onSelect,
}: {
  agents: readonly SidebarThreadSummary[];
  parent: SidebarThreadSummary;
  onSelect: (event: MouseEvent, ref: ScopedThreadRef) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const zh = useIsZhLocale();
  const m = useMessages();
  const results = new Map<string, string>();
  const detail = environmentThreadDetails.quietThreadAtom(
    scopeThreadRef(parent.environmentId, parent.id),
  );
  const projection = appAtomRegistry.getNodes().has(detail)
    ? appAtomRegistry.get(detail)?.projection
    : null;
  for (const item of projection?.subagents ?? []) {
    if (item.childThreadId && item.result && item.status === "completed")
      results.set(item.childThreadId, item.result.slice(0, 180));
  }
  const pending = agents.filter((child) => agentStage(child) !== "completed");
  const priority = (child: SidebarThreadSummary) =>
    ["attention", "failed", "stopped"].includes(agentStage(child)) ? 0 : 1;
  pending.sort((a, b) => priority(a) - priority(b));
  const limit = expanded ? agents.length : previewLimit;
  const shown = pending.slice(0, limit);
  for (const child of agents) {
    if (shown.length === limit) break;
    if (agentStage(child) === "completed") shown.push(child);
  }
  return (
    <div className="grid min-w-0 gap-0.5 border-b border-border/60 pb-2">
      <span className="font-medium text-foreground">
        {desktopText(zh, "Agents completed")} · {agents.length - pending.length}/{agents.length}
      </span>
      {shown.map((child) => {
        const stage = agentStage(child);
        const root = child.source?.subagentRoot;
        const start =
          child.latestRun?.startedAt ??
          (root?.startedAt ? DateTime.formatIso(root.startedAt) : null);
        const end = completionTime(child);
        const duration = start && end ? Date.parse(end) - Date.parse(start) : null;
        const summary =
          stage === "completed" && child.environmentId === parent.environmentId
            ? (results.get(child.id) ??
              (child.source?.latestVisibleMessage?.role === "assistant"
                ? child.source.latestVisibleMessage.text.slice(0, 180)
                : null))
            : null;
        return (
          <button
            type="button"
            key={localSidebarThreadKey(child)}
            onClick={(event) => onSelect(event, scopeThreadRef(child.environmentId, child.id))}
            className="min-w-0 cursor-pointer rounded-md px-1.5 py-1 text-left hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-foreground">{child.title}</span>
              <span>{desktopText(zh, labels[stage])}</span>
              {duration !== null && duration >= 0 ? (
                <span className="tabular-nums">{formatWorkingDurationLabel(duration, m)}</span>
              ) : null}
            </span>
            {summary && <span className="line-clamp-2 wrap-anywhere">{summary}</span>}
          </button>
        );
      })}
      {agents.length > previewLimit && (
        <InlineButton aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded
            ? desktopText(zh, "Show fewer agents")
            : desktopText(zh, "More agents ({value})", agents.length - previewLimit)}
        </InlineButton>
      )}
    </div>
  );
}
