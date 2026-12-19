import { describe, expect, it } from "vite-plus/test";
import {
  buildLocalTaskCompletionKey,
  resolveLocalTaskProgress,
  shouldAutoHideTaskInitially,
} from "./LocalTimelineTaskCard";

function makeTodoItem(runId: string, lastStatus: "running" | "pending" | "completed") {
  return {
    visibility: "local" as const,
    item: {
      id: "item-1",
      type: "todo_list" as const,
      planId: "plan-1",
      runId,
      steps: [
        { id: "s1", text: "第一步", status: "completed" as const },
        { id: "s2", text: "第二步", status: lastStatus },
      ],
    },
  };
}

describe("resolveLocalTaskProgress", () => {
  it("reconciles trailing unfinished steps when the run completed normally", () => {
    const progress = resolveLocalTaskProgress(
      [makeTodoItem("run-1", "running")] as never,
      { plans: [], runs: [{ id: "run-1", status: "completed" }] } as never,
      "run-1",
      false,
      "zh",
    );
    expect(progress).not.toBeNull();
    expect(progress?.completed).toBe(2);
    expect(progress?.complete).toBe(true);
    expect(progress?.label).toBe("任务进度 · 已完成");
    expect(progress?.steps.every((s) => s.status === "completed")).toBe(true);

    const progressEn = resolveLocalTaskProgress(
      [makeTodoItem("run-1", "running")] as never,
      { plans: [], runs: [{ id: "run-1", status: "completed" }] } as never,
      "run-1",
      false,
      "en",
    );
    expect(progressEn?.label).toBe("Task progress · Completed");
  });

  it("keeps incomplete progress when the run was interrupted or is still working", () => {
    const interrupted = resolveLocalTaskProgress(
      [makeTodoItem("run-1", "running")] as never,
      { plans: [], runs: [{ id: "run-1", status: "interrupted" }] } as never,
      "run-1",
      false,
      "zh",
    );
    expect(interrupted?.completed).toBe(1);
    expect(interrupted?.label).toBe("任务进度 · 已中断");

    const interruptedEn = resolveLocalTaskProgress(
      [makeTodoItem("run-1", "running")] as never,
      { plans: [], runs: [{ id: "run-1", status: "interrupted" }] } as never,
      "run-1",
      false,
      "en",
    );
    expect(interruptedEn?.label).toBe("Task progress · Interrupted");

    const active = resolveLocalTaskProgress(
      [makeTodoItem("run-1", "running")] as never,
      { plans: [], runs: [{ id: "run-1", status: "running" }] } as never,
      "run-1",
      true,
      "zh",
    );
    expect(active?.completed).toBe(1);
    expect(active?.running).toBe(true);
    expect(active?.label).toBe("任务进度 · 运行中");

    const activeEn = resolveLocalTaskProgress(
      [makeTodoItem("run-1", "running")] as never,
      { plans: [], runs: [{ id: "run-1", status: "running" }] } as never,
      "run-1",
      true,
      "en",
    );
    expect(activeEn?.label).toBe("Task progress · Running");
    expect(active?.complete).toBe(false);
  });

  it("identifies tasks that should start hidden and updates completion keys when steps grow", () => {
    const completed = resolveLocalTaskProgress(
      [makeTodoItem("run-1", "completed")] as never,
      { plans: [], runs: [{ id: "run-1", status: "completed" }] } as never,
      "run-1",
      false,
      "zh",
    )!;
    const historical = resolveLocalTaskProgress(
      [makeTodoItem("run-old", "running")] as never,
      { plans: [], runs: [{ id: "run-old", status: "interrupted" }] } as never,
      "run-new",
      false,
      "zh",
    )!;
    const active = resolveLocalTaskProgress(
      [makeTodoItem("run-1", "running")] as never,
      { plans: [], runs: [{ id: "run-1", status: "running" }] } as never,
      "run-1",
      true,
      "zh",
    )!;
    const interrupted = resolveLocalTaskProgress(
      [makeTodoItem("run-1", "running")] as never,
      { plans: [], runs: [{ id: "run-1", status: "interrupted" }] } as never,
      "run-1",
      false,
      "zh",
    )!;

    expect(shouldAutoHideTaskInitially(completed)).toBe(true);
    expect(shouldAutoHideTaskInitially(historical)).toBe(true);
    expect(shouldAutoHideTaskInitially(active)).toBe(false);
    expect(shouldAutoHideTaskInitially(interrupted)).toBe(false);

    expect(buildLocalTaskCompletionKey(completed)).toBe("plan-1:2:2");
    expect(buildLocalTaskCompletionKey(active)).toBe("plan-1:2:1");
  });
});
