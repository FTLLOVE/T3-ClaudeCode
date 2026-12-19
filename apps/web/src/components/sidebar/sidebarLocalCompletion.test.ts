import { MessageId, RunId } from "@t3tools/contracts";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import type { SidebarThreadSummary } from "../../types";
import {
  acknowledgeSidebarCompletion,
  canAcknowledgeSidebarCompletionFromContent,
  clearSidebarCompletionAcknowledgment,
  isContentAcknowledgePointerEvent,
  localSidebarCompletionKey,
  readSidebarCompletionAcknowledgment,
  sidebarCompletionStorageKey,
  subscribeSidebarCompletionAcknowledgments,
} from "./sidebarLocalCompletion";

const RECENT_COMPLETED_AT = "2026-11-26T01:00:00.000Z";
const OLD_COMPLETED_AT = "2026-11-20T01:00:00.000Z";

function createCompletedRun(
  overrides: Partial<NonNullable<SidebarThreadSummary["latestRun"]>> = {},
): NonNullable<SidebarThreadSummary["latestRun"]> {
  return {
    runId: RunId.make("run-recent"),
    status: "completed",
    requestedAt: "2026-11-26T00:59:00.000Z",
    startedAt: "2026-11-26T00:59:01.000Z",
    completedAt: RECENT_COMPLETED_AT,
    assistantMessageId: MessageId.make("msg-1"),
    ...overrides,
  };
}

function createRuntime(
  providerInstanceId: SidebarThreadSummary["providerInstanceId"],
  overrides: Partial<NonNullable<SidebarThreadSummary["runtime"]>> = {},
): NonNullable<SidebarThreadSummary["runtime"]> {
  return {
    status: "running",
    activeRunId: RunId.make("run-active"),
    providerInstanceId,
    providerName: "Codex",
    lastError: null,
    updatedAt: RECENT_COMPLETED_AT,
    ...overrides,
  };
}

function installWindowStorage() {
  const store = new Map<string, string>();
  const target = new EventTarget();
  const storage: Storage = {
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
  vi.stubGlobal("window", {
    localStorage: storage,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  });
  return storage;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("canAcknowledgeSidebarCompletionFromContent", () => {
  it("accepts completed threads when ready, waiting idle, or having partial todo progress", () => {
    const completed = makeThreadFixture({
      latestRun: createCompletedRun(),
      runtime: null,
    });
    expect(canAcknowledgeSidebarCompletionFromContent(completed)).toBe(true);

    const waitingIdle = makeThreadFixture({
      latestRun: createCompletedRun(),
      runtime: createRuntime(completed.providerInstanceId, {
        status: "idle",
        activeRunId: null,
      }),
      todoProgress: { completed: 1, total: 3, current: "Review" },
    });
    expect(canAcknowledgeSidebarCompletionFromContent(waitingIdle)).toBe(true);
  });

  it("rejects running, blocked-on-child, attention-needing, background-held, or legacy runs", () => {
    const base = makeThreadFixture({ latestRun: createCompletedRun(), runtime: null });

    expect(
      canAcknowledgeSidebarCompletionFromContent({
        ...base,
        runtime: createRuntime(base.providerInstanceId, { status: "running" }),
      }),
    ).toBe(false);

    expect(
      canAcknowledgeSidebarCompletionFromContent({
        ...base,
        blockedOnThreadWait: true,
        runtime: createRuntime(base.providerInstanceId, { status: "running" }),
      }),
    ).toBe(false);

    expect(
      canAcknowledgeSidebarCompletionFromContent({ ...base, hasPendingApprovals: true }),
    ).toBe(false);
    expect(
      canAcknowledgeSidebarCompletionFromContent({ ...base, hasPendingUserInput: true }),
    ).toBe(false);
    expect(
      canAcknowledgeSidebarCompletionFromContent({
        ...base,
        pendingSubagentRequest: "approval",
      }),
    ).toBe(false);
    expect(
      canAcknowledgeSidebarCompletionFromContent({ ...base, pendingGuestMessageCount: 1 }),
    ).toBe(false);
    expect(
      canAcknowledgeSidebarCompletionFromContent({
        ...base,
        runtime: createRuntime(base.providerInstanceId, {
          status: "failed",
          activeRunId: null,
          lastError: "limit",
          lastErrorClass: "usage_limit",
        }),
      }),
    ).toBe(false);
    expect(
      canAcknowledgeSidebarCompletionFromContent({ ...base, hasActionableProposedPlan: true }),
    ).toBe(false);
    expect(
      canAcknowledgeSidebarCompletionFromContent({
        ...base,
        pendingBackgroundTasks: [
          {
            taskId: "task-1",
            kind: "background_task",
            description: "Watching PR",
          },
        ],
      }),
    ).toBe(false);
    expect(
      canAcknowledgeSidebarCompletionFromContent({
        ...base,
        latestRun: createCompletedRun({ completedAt: OLD_COMPLETED_AT }),
      }),
    ).toBe(false);
    expect(
      canAcknowledgeSidebarCompletionFromContent({
        ...base,
        latestRun: createCompletedRun({ status: "cancelled" }),
      }),
    ).toBe(false);
  });
});

describe("acknowledgeSidebarCompletion and clearSidebarCompletionAcknowledgment", () => {
  it("acknowledges once per completion key, notifies subscribers, and supports mark-unread reset", () => {
    const storage = installWindowStorage();
    const threadKey = "local:thread-1";
    const run1 = createCompletedRun({ runId: RunId.make("run-1") });
    const run2 = createCompletedRun({
      runId: RunId.make("run-2"),
      completedAt: "2026-11-26T02:00:00.000Z",
    });
    const onChange = vi.fn();
    const unsubscribe = subscribeSidebarCompletionAcknowledgments(onChange);

    try {
      expect(readSidebarCompletionAcknowledgment(threadKey)).toBeNull();
      expect(acknowledgeSidebarCompletion(threadKey, run1)).toBe(true);
      expect(readSidebarCompletionAcknowledgment(threadKey)).toBe(
        localSidebarCompletionKey(run1),
      );
      expect(onChange).toHaveBeenCalledTimes(1);

      expect(acknowledgeSidebarCompletion(threadKey, run1)).toBe(false);
      expect(onChange).toHaveBeenCalledTimes(1);

      expect(acknowledgeSidebarCompletion(threadKey, run2)).toBe(true);
      expect(readSidebarCompletionAcknowledgment(threadKey)).toBe(
        localSidebarCompletionKey(run2),
      );
      expect(onChange).toHaveBeenCalledTimes(2);

      expect(clearSidebarCompletionAcknowledgment(threadKey)).toBe(true);
      expect(readSidebarCompletionAcknowledgment(threadKey)).toBeNull();
      expect(storage.getItem(sidebarCompletionStorageKey(threadKey))).toBeNull();
      expect(onChange).toHaveBeenCalledTimes(3);

      expect(clearSidebarCompletionAcknowledgment(threadKey)).toBe(false);
      expect(onChange).toHaveBeenCalledTimes(3);
    } finally {
      unsubscribe();
    }
  });
});

describe("isContentAcknowledgePointerEvent", () => {
  it("allows primary left/right mouse and touch pointers while ignoring middle/auxiliary buttons", () => {
    expect(isContentAcknowledgePointerEvent({ isPrimary: true, pointerType: "mouse", button: 0 })).toBe(
      true,
    );
    expect(isContentAcknowledgePointerEvent({ isPrimary: true, pointerType: "mouse", button: 2 })).toBe(
      true,
    );
    expect(isContentAcknowledgePointerEvent({ isPrimary: true, pointerType: "touch", button: 0 })).toBe(
      true,
    );
    expect(isContentAcknowledgePointerEvent({ isPrimary: true, pointerType: "mouse", button: 1 })).toBe(
      false,
    );
    expect(isContentAcknowledgePointerEvent({ isPrimary: true, pointerType: "mouse", button: 3 })).toBe(
      false,
    );
    expect(isContentAcknowledgePointerEvent({ isPrimary: false, pointerType: "touch", button: 0 })).toBe(
      false,
    );
  });
});
