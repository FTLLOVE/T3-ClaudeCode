import * as DateTime from "effect/DateTime";
import { localSidebarThreadKey, buildLocalSidebarHierarchy } from "./localSidebarHierarchy";
import { MessageId, RunId, NodeId, ThreadId } from "@t3tools/contracts";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { makeThreadFixture } from "../../test-fixtures";
import type { SidebarThreadSummary } from "../../types";
import {
  acknowledgeSidebarCompletion,
  acknowledgeAgents,
  agentStage,
  markAgentUnread,
  threadCompletionKey,
  hasPendingCompletion,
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

    expect(canAcknowledgeSidebarCompletionFromContent({ ...base, hasPendingApprovals: true })).toBe(
      false,
    );
    expect(canAcknowledgeSidebarCompletionFromContent({ ...base, hasPendingUserInput: true })).toBe(
      false,
    );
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
      expect(readSidebarCompletionAcknowledgment(threadKey)).toBe(localSidebarCompletionKey(run1));
      expect(onChange).toHaveBeenCalledTimes(1);

      expect(acknowledgeSidebarCompletion(threadKey, run1)).toBe(false);
      expect(onChange).toHaveBeenCalledTimes(1);

      expect(acknowledgeSidebarCompletion(threadKey, run2)).toBe(true);
      expect(readSidebarCompletionAcknowledgment(threadKey)).toBe(localSidebarCompletionKey(run2));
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
    expect(
      isContentAcknowledgePointerEvent({ isPrimary: true, pointerType: "mouse", button: 0 }),
    ).toBe(true);
    expect(
      isContentAcknowledgePointerEvent({ isPrimary: true, pointerType: "mouse", button: 2 }),
    ).toBe(true);
    expect(
      isContentAcknowledgePointerEvent({ isPrimary: true, pointerType: "touch", button: 0 }),
    ).toBe(true);
    expect(
      isContentAcknowledgePointerEvent({ isPrimary: true, pointerType: "mouse", button: 1 }),
    ).toBe(false);
    expect(
      isContentAcknowledgePointerEvent({ isPrimary: true, pointerType: "mouse", button: 3 }),
    ).toBe(false);
    expect(
      isContentAcknowledgePointerEvent({ isPrimary: false, pointerType: "touch", button: 0 }),
    ).toBe(false);
  });
});

it("acknowledges nested completed agents once, isolating branches, manual unread and newer native rounds", () => {
  installWindowStorage();
  const parent = makeThreadFixture();
  const child = (name: string, owner = parent.id) =>
    makeThreadFixture({
      id: ThreadId.make(name),
      runtime: null,
      latestRun: createCompletedRun(),
      lineage: { rootThreadId: parent.id, parentThreadId: owner, relationshipToParent: "subagent" },
    });
  const agent = child("agent");
  const nested = child("nested", agent.id);
  const native = {
    ...child("native"),
    latestRun: null,
    source: {
      ...parent.source,
      subagentRoot: {
        id: NodeId.make("node-1"),
        status: "completed" as const,
        startedAt: null,
        completedAt: DateTime.makeUnsafe(RECENT_COMPLETED_AT),
      },
    },
  };
  const fork = {
    ...child("fork"),
    lineage: { ...agent.lineage, relationshipToParent: "fork" as const },
  };
  const blocked = { ...child("blocked"), hasPendingApprovals: true };
  const failure = { ...child("failed"), latestRun: createCompletedRun({ status: "failed" }) };
  const agents = buildLocalSidebarHierarchy([
    parent,
    agent,
    nested,
    native,
    fork,
    child("fork-child", fork.id),
    blocked,
    failure,
  ]).agentsOf(localSidebarThreadKey(parent));
  expect(agents).toEqual([agent, native, blocked, failure, nested]);
  const read = (item: SidebarThreadSummary) =>
    readSidebarCompletionAcknowledgment(localSidebarThreadKey(item));
  expect(agentStage(blocked)).toBe("attention");
  expect(agentStage(failure)).toBe("failed");
  const change = vi.fn();
  const unsubscribe = subscribeSidebarCompletionAcknowledgments(change);
  try {
    acknowledgeAgents(agents);
    expect(change).toHaveBeenCalledTimes(1);
    for (const item of [agent, native, nested]) expect(read(item)).toBe(threadCompletionKey(item));
    for (const item of [blocked, failure, fork]) expect(read(item)).toBeNull();
    acknowledgeAgents(agents);
    expect(change).toHaveBeenCalledTimes(1);
    markAgentUnread(native);
    acknowledgeAgents(agents);
    expect(hasPendingCompletion(native, read(native))).toBe(true);
    acknowledgeAgents(agents, true);
    expect(hasPendingCompletion(native, read(native))).toBe(false);
    const newer = {
      ...native,
      source: {
        ...native.source,
        subagentRoot: { ...native.source.subagentRoot, id: NodeId.make("node-2") },
      },
    };
    expect(hasPendingCompletion(newer, read(newer))).toBe(true);
    expect(hasPendingCompletion({ ...newer, lastVisitedAt: RECENT_COMPLETED_AT }, null)).toBe(
      false,
    );
    expect(
      agentStage({
        ...newer,
        source: {
          ...newer.source,
          subagentRoot: { ...newer.source.subagentRoot, status: "running", completedAt: null },
        },
      }),
    ).toBe("working");
  } finally {
    unsubscribe();
  }
});
