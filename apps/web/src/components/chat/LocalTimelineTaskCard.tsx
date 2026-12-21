import { desktopText } from "~/localCustomI18n";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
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
import { useEffect, useId, useState } from "react";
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
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const key = progress && !progress.historical ? `${threadKey}::${progress.id}` : null;
  const running = key !== null && !progress?.complete;
  const completing = key !== null && key === activeKey && progress?.complete === true;
  if (running && key !== activeKey) setActiveKey(key);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- schedule dismissal only for a task seen before completion
  useEffect(() => {
    if (!completing) return;
    const timer = window.setTimeout(() => setActiveKey(null), autoHideDelayMs);
    return () => window.clearTimeout(timer);
  }, [completing, autoHideDelayMs]);

  return running || completing;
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
      ? desktopText(isZh, "Interrupted")
      : run?.status === "failed"
        ? desktopText(isZh, "Failed")
        : complete
          ? desktopText(isZh, "Completed")
          : running
            ? desktopText(isZh, "Running")
            : desktopText(isZh, "Incomplete");
  return {
    id: resolvedId,
    steps: effectiveSteps,
    completed,
    complete,
    running,
    historical,
    label: `${historical ? desktopText(isZh, "Previous tasks") : desktopText(isZh, "Task progress")} · ${status}`,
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
    "grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(1rem,14%)_auto] items-center gap-2 py-2 ps-3 pe-1 text-left text-xs font-medium leading-5 text-muted-foreground";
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
                ? "bg-desktop-accent"
                : running && step.status === "running"
                  ? "bg-desktop-progress"
                  : "bg-desktop-track",
            )}
          />
        ))}
      </span>
      <span className="flex items-center gap-2 text-xs font-medium tabular-nums">
        <span
          data-local-task-count
          className={complete ? "text-desktop-accent" : "text-foreground"}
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
      aria-label={desktopText(isZh, "Task progress")}
      data-local-task-progress={docked ? "dock" : "details"}
      className={
        docked
          ? "mb-2 shrink-0 overflow-hidden rounded-lg border border-border bg-popover shadow-sm"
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
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={desktopText(isZh, "Dismiss task progress")}

                onClick={onDismiss}
                className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-ring"
              >
                <XIcon aria-hidden className="size-3.5" />
              </button>
            }
          />
          <TooltipPopup>{desktopText(isZh, "Dismiss task progress")}</TooltipPopup>
        </Tooltip>
      </div>
      <ol
        id={id}
        hidden={!open}
        className={cn(
          "border-t border-border px-3 py-2",
          docked
            ? "max-h-[min(26dvh,12rem)] space-y-1.5 overflow-y-auto overscroll-contain text-sm leading-5"
            : "space-y-1 text-xs leading-5",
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
                    ? desktopText(isZh, "Completed")
                    : active
                      ? desktopText(isZh, "Running")
                      : step.status === "running"
                        ? desktopText(isZh, "Stopped")
                        : desktopText(isZh, "Pending")
                }
                className={cn(
                  "mt-[3px] size-3.5 shrink-0 text-muted-foreground",
                  (done || active) && "text-desktop-accent",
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
