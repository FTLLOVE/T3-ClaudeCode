import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as Schema from "effect/Schema";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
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
