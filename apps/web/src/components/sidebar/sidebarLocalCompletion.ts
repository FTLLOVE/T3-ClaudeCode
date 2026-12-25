import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as DateTime from "effect/DateTime";
import { isSidebarAgent, localSidebarThreadKey } from "./localSidebarHierarchy";
import * as Schema from "effect/Schema";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
  writeLocalStorageBatch,
} from "../../hooks/useLocalStorage";
import type { SidebarThreadSummary } from "../../types";
import { resolveSidebarThreadStatus } from "../Sidebar.logic";

const ACKNOWLEDGED_COMPLETION_PREFIX = "t3:local-custom:acknowledged-completion:";
export const ACKNOWLEDGED_COMPLETION_SCHEMA = Schema.NullOr(Schema.String);

// Start at the first release with the green completion indicator.
const LOCAL_COMPLETION_TRACKING_FROM = Date.parse("2026-11-24T07:54:19.252Z");

export function sidebarCompletionStorageKey(threadKey: string) {
  return ACKNOWLEDGED_COMPLETION_PREFIX + threadKey;
}

export function localSidebarCompletionKey(
  latestRun: SidebarThreadSummary["latestRun"],
): string | null {
  if (
    latestRun?.status !== "completed" ||
    !latestRun.completedAt ||
    !(Date.parse(latestRun.completedAt) >= LOCAL_COMPLETION_TRACKING_FROM)
  ) {
    return null;
  }
  return JSON.stringify([latestRun.runId, latestRun.completedAt]);
}

export function agentStage(thread: SidebarThreadSummary) {
  const status = resolveSidebarThreadStatus(thread);
  if (
    thread.hasActionableProposedPlan ||
    status === "approval" ||
    status === "input" ||
    status === "request" ||
    status === "limited"
  )
    return "attention";
  if (status === "failed") return "failed";
  if (
    status === "working" ||
    status === "preparing" ||
    thread.runtime?.status === "running" ||
    thread.blockedOnThreadWait ||
    backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks)
  )
    return "working";
  const execution = thread.latestRun ?? thread.source?.subagentRoot;
  switch (execution?.status) {
    case "completed":
      return execution.completedAt ? "completed" : "idle";
    case "failed":
      return "failed";
    case "cancelled":
    case "interrupted":
    case "rolled_back":
      return "stopped";
    case "idle":
    case undefined:
      return "idle";
    default:
      return "working";
  }
}

type CompletionSource = Pick<SidebarThreadSummary, "latestRun" | "source">;

export function threadCompletionKey(thread: CompletionSource) {
  if (thread.latestRun) return localSidebarCompletionKey(thread.latestRun);
  const root = thread.source?.subagentRoot;
  if (root?.status !== "completed" || !root.completedAt) return null;
  return JSON.stringify(["node", root.id, DateTime.formatIso(root.completedAt)]);
}

export function completionTime(thread: CompletionSource) {
  if (thread.latestRun) return thread.latestRun.completedAt;
  const at = thread.source?.subagentRoot?.completedAt;
  return at ? DateTime.formatIso(at) : null;
}

export function hasPendingCompletion(
  thread: CompletionSource & { readonly lastVisitedAt?: string | null | undefined },
  acknowledged: string | null,
) {
  const key = threadCompletionKey(thread);
  if (!key || acknowledged === key) return false;
  if (thread.latestRun || acknowledged === "unread:" + key) return true;
  const at = completionTime(thread);
  return (
    !thread.lastVisitedAt || (at !== null && Date.parse(thread.lastVisitedAt) < Date.parse(at))
  );
}

export function markAgentUnread(thread: SidebarThreadSummary) {
  const key = threadCompletionKey(thread);
  if (!key || !isSidebarAgent(thread)) return false;
  writeLocalStorageValue(
    sidebarCompletionStorageKey(localSidebarThreadKey(thread)),
    "unread:" + key,
    null,
    ACKNOWLEDGED_COMPLETION_SCHEMA,
  );
  return true;
}

export function acknowledgeAgents(agents: readonly SidebarThreadSummary[], explicit = false) {
  const writes = new Map<string, string>();
  for (const agent of agents) {
    if (!isSidebarAgent(agent) || agentStage(agent) !== "completed") continue;
    const key = threadCompletionKey(agent);
    if (!key) continue;
    const id = localSidebarThreadKey(agent);
    const previous = readSidebarCompletionAcknowledgment(id);
    if (previous === key || (!explicit && previous === "unread:" + key)) continue;
    writes.set(sidebarCompletionStorageKey(id), key);
  }
  if (writes.size) writeLocalStorageBatch(writes, ACKNOWLEDGED_COMPLETION_SCHEMA);
}

export function readSidebarCompletionAcknowledgment(threadKey: string) {
  return readLocalStorageValue(
    sidebarCompletionStorageKey(threadKey),
    null,
    ACKNOWLEDGED_COMPLETION_SCHEMA,
  );
}

export function subscribeSidebarCompletionAcknowledgments(onChange: () => void) {
  return subscribeLocalStorageKey(
    (key) => key.startsWith(ACKNOWLEDGED_COMPLETION_PREFIX),
    onChange,
  );
}

export function canAcknowledgeSidebarCompletionFromContent(
  thread: Pick<
    SidebarThreadSummary,
    | "latestRun"
    | "hasPendingApprovals"
    | "hasPendingUserInput"
    | "pendingSubagentRequest"
    | "pendingGuestMessageCount"
    | "runtime"
    | "blockedOnThreadWait"
    | "hasActionableProposedPlan"
    | "pendingBackgroundTasks"
  >,
): boolean {
  const status = resolveSidebarThreadStatus(thread);
  if (status !== "ready" && status !== "waiting") return false;
  if (status === "waiting" && thread.runtime?.status === "running") return false;
  if (thread.hasActionableProposedPlan) return false;
  if (backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks)) return false;
  return localSidebarCompletionKey(thread.latestRun) !== null;
}

export function acknowledgeSidebarCompletion(
  threadKey: string,
  latestRun: SidebarThreadSummary["latestRun"],
): boolean {
  const completionKey = localSidebarCompletionKey(latestRun);
  if (completionKey === null) return false;
  if (readSidebarCompletionAcknowledgment(threadKey) === completionKey) return false;
  writeLocalStorageValue(
    sidebarCompletionStorageKey(threadKey),
    completionKey,
    null,
    ACKNOWLEDGED_COMPLETION_SCHEMA,
  );
  return true;
}

export function clearSidebarCompletionAcknowledgment(threadKey: string): boolean {
  if (readSidebarCompletionAcknowledgment(threadKey) === null) return false;
  writeLocalStorageValue(
    sidebarCompletionStorageKey(threadKey),
    null,
    null,
    ACKNOWLEDGED_COMPLETION_SCHEMA,
  );
  return true;
}

export function isContentAcknowledgePointerEvent(event: {
  readonly isPrimary: boolean;
  readonly pointerType: string;
  readonly button: number;
}): boolean {
  if (!event.isPrimary) return false;
  if (event.pointerType === "mouse" && event.button !== 0 && event.button !== 2) return false;
  return true;
}
