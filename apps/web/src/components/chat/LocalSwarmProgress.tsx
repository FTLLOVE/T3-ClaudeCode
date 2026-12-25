import { useAtomValue } from "@effect/atom-react";
import {
  formatSubagentDisplayTitle,
  summarizeSubagentStatuses,
} from "@t3tools/client-runtime/state/subagent-display";
import type { OrchestrationV2TurnItemStatus, RunId, ScopedThreadRef } from "@t3tools/contracts";
import { useMessages } from "gt-react";
import { ChevronDownIcon, NetworkIcon } from "lucide-react";
import { use, useState } from "react";

import { cn } from "~/lib/utils";
import { desktopText, useIsZhLocale } from "~/localCustomI18n";
import { environmentThreadDetails } from "~/state/threads";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { NativeChildWorkDialog } from "./NativeChildWorkDialog";
import { TimelineRowCtx } from "./timelineRowContext";

const statusLabels = {
  preparing: "Queued",
  queued: "Queued",
  starting: "Queued",
  pending: "Queued",
  waiting: "Waiting",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  idle: "Idle",
  interrupted: "Interrupted",
  cancelled: "Stopped",
  rolled_back: "Rolled back",
} as const;

const operations = [
  ["swarm_manage", "Dispatch tasks"],
  ["manage_swarm", "Dispatch tasks"],
  ["swarm_monitor", "Check progress"],
  ["swarm_wait", "Wait for updates"],
  ["swarm_read_board", "Read board"],
  ["swarm_post_message", "Post message"],
] as const;

export function LocalSwarmProgress(props: { runId: RunId; rowId: string }) {
  const { threadRef } = use(TimelineRowCtx);
  return threadRef ? <SwarmRun {...props} threadRef={threadRef} /> : null;
}

function SwarmRun({
  threadRef,
  runId,
  rowId,
}: {
  threadRef: ScopedThreadRef;
  runId: RunId;
  rowId: string;
}) {
  const ctx = use(TimelineRowCtx);
  const zh = useIsZhLocale();
  const m = useMessages();
  const key = "swarm:" + runId;
  const [open, setOpen] = useState(() => ctx.workGroupViewState.expandedEntries.has(key));
  const atom = environmentThreadDetails.threadAtom(threadRef);
  const run = useAtomValue(atom, (thread) => thread?.projection.runs.find((r) => r.id === runId));
  const agents = useAtomValue(atom, (thread) => thread?.projection.subagents);
  // 一次原生调度可能包含多个成员。只统计独立上报的子任务，协调操作单独展示。
  const members = agents?.filter((agent) => agent.runId === runId) ?? [];
  // 收起时，已有成员摘要的任务和历史任务不跟随每条工具事件重绘。
  const followSteps =
    open || (!members.length && (run?.status === "running" || run?.status === "waiting"));
  const items = useAtomValue(atom, (thread) =>
    followSteps ? thread?.projection.visibleTurnItems : undefined,
  );
  if (!run) return null;
  const actions: { id: string; label: string; status: OrchestrationV2TurnItemStatus }[] = [];
  const tools: typeof actions = [];
  let steps: typeof actions = [];
  for (const { item, visibility } of items ?? []) {
    if (visibility !== "local" || item.runId !== runId) continue;
    if (item.type === "todo_list") {
      steps = item.steps.map((step) => ({ id: step.id, label: step.text, status: step.status }));
    }
    if (
      item.type === "command_execution" ||
      item.type === "file_change" ||
      item.type === "file_search" ||
      item.type === "web_search"
    ) {
      const fallback =
        item.type === "command_execution"
          ? "Running command"
          : item.type === "file_change"
            ? "Editing files"
            : "Searching";
      tools.push({
        id: item.id,
        label: item.title || desktopText(zh, fallback),
        status: item.status,
      });
    }
    if (item.type !== "dynamic_tool") continue;
    const name = (item.toolName ?? item.title ?? "")
      .trim()
      .replace(/^run(?:ning)?\s+/i, "")
      .replace(/\?$/, "")
      .toLowerCase();
    const operation = operations.find(([tool]) => tool === name)?.[1];
    if (operation)
      actions.push({ id: item.id, label: desktopText(zh, operation), status: item.status });
    else if (item.title || item.toolName)
      tools.push({ id: item.id, label: item.title || item.toolName || name, status: item.status });
  }
  const activity = actions.length ? actions : tools;
  const summary = summarizeSubagentStatuses(
    members.map((member) => member.status),
    m,
  );
  const current = steps.find((step) => step.status === "running")?.label || activity.at(-1)?.label;
  const visibleActivity = activity.slice(-20).reverse();
  const status = (value: keyof typeof statusLabels) => (
    <span
      className={cn(
        "shrink-0 text-xs",
        value === "failed"
          ? "text-destructive"
          : value === "running"
            ? "text-desktop-accent"
            : "text-muted-foreground",
      )}
    >
      {desktopText(zh, statusLabels[value])}
    </span>
  );
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        ctx.onToggleWorkEntry(rowId, open);
        if (next) ctx.workGroupViewState.expandedEntries.add(key);
        else ctx.workGroupViewState.expandedEntries.delete(key);
        setOpen(next);
      }}
      className="mt-2"
    >
      <CollapsibleTrigger className="flex w-full min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-start text-sm hover:bg-muted/40">
        <NetworkIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="font-medium">{desktopText(zh, "Swarm activity")}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" role="status">
          {summary || (run.status === "running" || run.status === "waiting" ? current : null)}
        </span>
        <span className={members.length ? "shrink-0 text-xs text-muted-foreground" : "sr-only"}>
          {desktopText(zh, "Coordinator")}
        </span>
        {status(run.status)}
        <ChevronDownIcon
          className={cn("size-3.5 shrink-0 text-muted-foreground", open && "rotate-180")}
        />
      </CollapsibleTrigger>
      <CollapsiblePanel animate={false}>
        {open ? (
          <div className="max-h-72 divide-y divide-border overflow-y-auto border-t border-border px-3 text-sm">
            {members.map((agent) => {
              const detail =
                agent.progress && (agent.status === "running" || agent.status === "waiting")
                  ? agent.progress
                  : agent.result || agent.progress || agent.prompt;
              const name = formatSubagentDisplayTitle(
                agent.title || agent.prompt.split("\n", 1)[0] || desktopText(zh, "Subagents"),
              );
              return (
                <div key={agent.id} className="flex items-start gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    {agent.childThreadId ? (
                      <button
                        type="button"
                        className="block max-w-full truncate text-start hover:underline"
                        onClick={() => {
                          if (agent.childThreadId) ctx.onOpenThread(agent.childThreadId);
                        }}
                      >
                        {name}
                      </button>
                    ) : (
                      <span className="block truncate">{name}</span>
                    )}
                    {detail && detail !== name ? (
                      <details className="group text-xs text-muted-foreground">
                        <summary className="cursor-pointer truncate group-open:whitespace-pre-wrap group-open:wrap-anywhere">
                          {detail}
                        </summary>
                      </details>
                    ) : null}
                  </div>
                  {agent.origin === "provider_native" &&
                  agent.driver === "antigravity" &&
                  agent.childThreadId ? (
                    <NativeChildWorkDialog
                      environmentId={threadRef.environmentId}
                      threadId={agent.childThreadId}
                    />
                  ) : null}
                  {status(agent.status)}
                </div>
              );
            })}
            {activity.length > visibleActivity.length ? (
              <p className="py-2 text-xs text-muted-foreground">
                {desktopText(zh, "Latest 20 operations")}
              </p>
            ) : null}
            {steps.concat(visibleActivity).map((step) => (
              <div key={step.id} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1 wrap-anywhere">{step.label}</span>
                {status(step.status)}
              </div>
            ))}
            {!members.length && !steps.length && !activity.length ? (
              <p className="py-2 text-xs text-muted-foreground">
                {desktopText(zh, "No Swarm steps reported yet")}
              </p>
            ) : null}
          </div>
        ) : null}
      </CollapsiblePanel>
    </Collapsible>
  );
}
