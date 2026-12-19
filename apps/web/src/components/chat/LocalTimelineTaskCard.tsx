import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type { OrchestrationV2PlanStep } from "@t3tools/contracts";
import {
  ChevronDownIcon,
  CircleCheckIcon,
  CircleIcon,
  CirclePauseIcon,
  LoaderCircleIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "~/lib/utils";
import { getActiveLocale } from "../../i18n/messages";
import { isZhLocale, useIsZhLocale } from "../../localCustomI18n";

export interface LocalTaskProgress {
  readonly id: string;
  readonly steps: ReadonlyArray<OrchestrationV2PlanStep>;
  readonly completed: number;
  readonly complete: boolean;
  readonly running: boolean;
  readonly historical: boolean;
  readonly label: string;
}

export function buildLocalTaskCompletionKey(progress: LocalTaskProgress): string {
  return `${progress.id}:${progress.steps.length}:${progress.completed}`;
}

export function shouldAutoHideTaskInitially(progress: LocalTaskProgress): boolean {
  return progress.complete || progress.historical;
}

export function useAutoHideLocalTaskProgress(
  threadKey: string,
  progress: LocalTaskProgress | null,
  autoHideDelayMs = 2000,
): boolean {
  const seenActiveKeysRef = useRef<Set<string>>(new Set());
  const [hiddenKey, setHiddenKey] = useState<string | null>(null);
  const progressId = progress?.id ?? null;
  const progressHistorical = progress?.historical ?? false;
  const progressComplete = progress?.complete ?? false;
  const completionKey = progress ? buildLocalTaskCompletionKey(progress) : null;
  const activeKey = progressId ? `${threadKey}::${progressId}` : null;
  const fullHiddenKey = activeKey && completionKey ? `${activeKey}::${completionKey}` : null;

  useEffect(() => {
    if (!activeKey || !fullHiddenKey || progressHistorical) return;
    if (!progressComplete) {
      seenActiveKeysRef.current.add(activeKey);
      if (hiddenKey === fullHiddenKey) {
        setHiddenKey(null);
      }
      return;
    }
    if (!seenActiveKeysRef.current.has(activeKey)) return;
    if (hiddenKey === fullHiddenKey) return;
    const timer = window.setTimeout(() => {
      setHiddenKey(fullHiddenKey);
    }, autoHideDelayMs);
    return () => window.clearTimeout(timer);
  }, [activeKey, autoHideDelayMs, fullHiddenKey, hiddenKey, progressComplete, progressHistorical]);

  if (!progress || !activeKey || !fullHiddenKey) return false;
  if (progress.historical) return false;
  if (!progress.complete) return true;
  if (!seenActiveKeysRef.current.has(activeKey)) return false;
  return hiddenKey !== fullHiddenKey;
}

function extractFallbackStepsFromUpdateStepsTool(
  item: ThreadStructure["visibleTurnItems"][number]["item"],
): ReadonlyArray<OrchestrationV2PlanStep> | null {
  if (item.type !== "dynamic_tool") return null;
  const toolName = (item.toolName ?? item.title ?? "").trim();
  if (!/^(?:run\s+)?(?:update_steps|update_plan)$/i.test(toolName)) return null;
  if (typeof item.input !== "object" || item.input === null) return null;
  const rawSteps = (item.input as { readonly steps?: unknown }).steps;
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) return null;
  const steps: Array<OrchestrationV2PlanStep> = [];
  for (let i = 0; i < rawSteps.length; i += 1) {
    const entry = rawSteps[i];
    if (typeof entry !== "object" || entry === null) continue;
    const rec = entry as {
      readonly title?: unknown;
      readonly step?: unknown;
      readonly status?: unknown;
    };
    const text = (
      typeof rec.title === "string" ? rec.title : typeof rec.step === "string" ? rec.step : ""
    ).trim();
    if (!text) continue;
    const rawStatus = typeof rec.status === "string" ? rec.status.trim().toLowerCase() : "";
    if (rawStatus === "skipped" || rawStatus === "cancelled" || rawStatus === "canceled") continue;
    steps.push({
      id: `acp-step-${i + 1}`,
      text,
      status:
        rawStatus === "done" || rawStatus === "completed"
          ? "completed"
          : rawStatus === "in_progress" || rawStatus === "inprogress" || rawStatus === "running"
            ? "running"
            : "pending",
    });
  }
  return steps.length > 0 ? steps : null;
}

export function resolveLocalTaskProgress(
  items: ThreadStructure["visibleTurnItems"],
  projection: Pick<ThreadStructure, "plans" | "runs">,
  latestRunId: string | null,
  working: boolean,
  locale: string = getActiveLocale(),
): LocalTaskProgress | null {
  const isZh = isZhLocale(locale);
  const plan = items.findLast(
    ({ visibility, item }) =>
      visibility === "local" &&
      item.type === "todo_list" &&
      item.steps.length > 0 &&
      !projection.plans.some((plan) => plan.id === item.planId && plan.status === "superseded"),
  )?.item;

  let resolvedId: string;
  let resolvedRunId: string | null;
  let resolvedSteps: ReadonlyArray<OrchestrationV2PlanStep>;

  if (plan?.type === "todo_list") {
    resolvedId = plan.planId;
    resolvedRunId = plan.runId;
    resolvedSteps = plan.steps;
  } else {
    const fallbackEntry = items.findLast(
      ({ visibility, item }) =>
        visibility === "local" && extractFallbackStepsFromUpdateStepsTool(item) !== null,
    );
    const fallbackSteps = fallbackEntry
      ? extractFallbackStepsFromUpdateStepsTool(fallbackEntry.item)
      : null;
    if (!fallbackEntry || !fallbackSteps) return null;
    resolvedId = `update-steps:${fallbackEntry.item.runId}`;
    resolvedRunId = fallbackEntry.item.runId;
    resolvedSteps = fallbackSteps;
  }

  const historical = latestRunId !== null && resolvedRunId !== latestRunId;
  const run = projection.runs.find((run) => run.id === resolvedRunId);
  const runCompleted = run?.status === "completed" && !(working && !historical);
  const effectiveSteps = runCompleted
    ? resolvedSteps.map((step) =>
        step.status === "completed" ? step : { ...step, status: "completed" as const },
      )
    : resolvedSteps;
  const completed = effectiveSteps.filter((step) => step.status === "completed").length;
  const complete = completed === effectiveSteps.length;
  const running = working && !historical && !complete;
  const status =
    run?.status === "interrupted" || run?.status === "cancelled"
      ? isZh
        ? "已中断"
        : "Interrupted"
      : run?.status === "failed"
        ? isZh
          ? "失败"
          : "Failed"
        : complete
          ? isZh
            ? "已完成"
            : "Completed"
          : running
            ? isZh
              ? "运行中"
              : "Running"
            : isZh
              ? "未完成"
              : "Incomplete";
  return {
    id: resolvedId,
    steps: effectiveSteps,
    completed,
    complete,
    running,
    historical,
    label: `${historical ? (isZh ? "上次任务" : "Previous tasks") : isZh ? "任务进度" : "Task progress"} · ${status}`,
  };
}

export function LocalTimelineTaskCard({
  progress,
  docked = false,
  onDismiss,
}: {
  progress: LocalTaskProgress;
  docked?: boolean;
  onDismiss: () => void;
}) {
  const isZh = useIsZhLocale();
  const { steps, completed, running, label } = progress;
  const complete = completed === steps.length;
  const id = useId();
  const [override, setOverride] = useState<{ running: boolean; open: boolean }>();
  const open = !docked || (override?.running === running ? override.open : running);
  const headerClass =
    "grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(1rem,14%)_auto] items-center gap-2 py-2 ps-3 pe-1 text-left text-[12.5px] font-medium leading-5 text-muted-foreground";
  const header = (
    <>
      <span className={cn("min-w-0", docked ? "truncate" : "break-words")} data-local-task-label>
        {label}
      </span>
      <span aria-hidden className="flex h-[3px] gap-0.5" data-local-task-segments>
        {steps.map((step) => (
          <span
            key={step.id}
            className={cn(
              "min-w-0 flex-1",
              step.status === "completed"
                ? "bg-[var(--t3-details-accent,var(--primary))]"
                : "bg-[var(--t3-details-track,var(--muted-foreground))]",
            )}
          />
        ))}
      </span>
      <span className="flex items-center gap-2 text-[12.5px] font-medium tabular-nums">
        <span
          data-local-task-count
          className={
            complete ? "text-[var(--t3-details-accent,var(--primary))]" : "text-foreground"
          }
        >
          {complete ? "✓ " : ""}
          {completed}/{steps.length}
        </span>
        {docked ? (
          <ChevronDownIcon aria-hidden className={cn("size-3.5", open && "rotate-180")} />
        ) : null}
      </span>
    </>
  );

  return (
    <section
      aria-label={isZh ? "任务进度" : "Task progress"}
      data-local-task-progress={docked ? "dock" : "details"}
      className={
        docked
          ? "mb-2 shrink-0 overflow-hidden rounded-[8px] border border-border bg-popover shadow-sm"
          : "border-t border-border"
      }
    >
      <div className="flex items-center pe-1">
        {docked ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOverride({ running, open: !open })}
            className={cn(
              headerClass,
              "hover:bg-muted/40 focus-visible:outline focus-visible:outline-ring focus-visible:-outline-offset-2",
            )}
          >
            {header}
          </button>
        ) : (
          <div className={headerClass}>{header}</div>
        )}
        <button
          type="button"
          aria-label={isZh ? "关闭任务进度" : "Dismiss task progress"}
          title={isZh ? "关闭任务进度" : "Dismiss task progress"}
          onClick={onDismiss}
          className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-ring"
        >
          <XIcon aria-hidden className="size-3.5" />
        </button>
      </div>
      <ol
        id={id}
        hidden={!open}
        className={cn(
          "border-t border-border px-3 py-2",
          docked
            ? "max-h-[min(26dvh,12rem)] space-y-1.5 overflow-y-auto overscroll-contain text-[13px] leading-[20px]"
            : "space-y-1 text-[12.5px] leading-[19px]",
        )}
      >
        {steps.map((step) => {
          const active = running && step.status === "running";
          const done = step.status === "completed";
          const Icon = done
            ? CircleCheckIcon
            : active
              ? LoaderCircleIcon
              : step.status === "running"
                ? CirclePauseIcon
                : CircleIcon;
          return (
            <li key={step.id} className="flex items-start gap-2">
              <Icon
                aria-label={
                  done
                    ? isZh
                      ? "已完成"
                      : "Completed"
                    : active
                      ? isZh
                        ? "运行中"
                        : "Running"
                      : step.status === "running"
                        ? isZh
                          ? "已停止"
                          : "Stopped"
                        : isZh
                          ? "待办"
                          : "Pending"
                }
                className={cn(
                  "mt-[3px] size-3.5 shrink-0 text-muted-foreground",
                  (done || active) && "text-[var(--t3-details-accent,var(--primary))]",
                  active && "motion-safe:animate-spin",
                )}
              />
              <span className="min-w-0 flex-1 break-words">{step.text}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
