import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts";
import { CompassIcon, PlayIcon, ShieldAlertIcon, ZapIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "../../lib/utils";
import { isActiveLocaleZh, useIsZhLocale } from "../../localCustomI18n";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { Menu, MenuPopup, MenuTrigger } from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerControl } from "./ComposerControl";
import { useComposerMenuProps } from "./composerEventScope";
import type { RuntimeModeOption } from "./ComposerFooterControls";

export type LocalExecutionModeId = "plan" | "ask" | "auto";

export interface LocalExecutionModeSpec {
  readonly id: LocalExecutionModeId;
  readonly shortLabel: string;
  readonly title: string;
  readonly description: string;
}

export function getLocalExecutionModes(isZh: boolean): ReadonlyArray<LocalExecutionModeSpec> {
  if (!isZh) {
    return [
      {
        id: "plan",
        shortLabel: "Plan",
        title: "Plan (Read-only)",
        description:
          "Inspects and analyzes code, outputs an actionable plan, and pauses before editing files.",
      },
      {
        id: "ask",
        shortLabel: "Ask",
        title: "Ask before edits",
        description: "Requests confirmation before modifying files or running commands.",
      },
      {
        id: "auto",
        shortLabel: "Auto",
        title: "Auto execute",
        description: "Automatically allows file edits and routine commands to carry out the task.",
      },
    ];
  }
  return [
    {
      id: "plan",
      shortLabel: "规划",
      title: "只读规划（Plan）",
      description: "仅检索与分析代码，输出可执行方案后暂停，不直接改文件。",
    },
    {
      id: "ask",
      shortLabel: "确认",
      title: "询问确认（Ask）",
      description: "修改文件或执行命令前请求确认，适合关键逻辑与生产代码。",
    },
    {
      id: "auto",
      shortLabel: "自动",
      title: "自动执行（Auto）",
      description: "自动放行文件修改与常规命令，适合方案敲定后一口气落地。",
    },
  ];
}

export function getLocalExecutionModeSpec(
  id: LocalExecutionModeId,
  isZh: boolean,
): LocalExecutionModeSpec {
  const modes = getLocalExecutionModes(isZh);
  return modes.find((item) => item.id === id) ?? modes[1]!;
}

export const LOCAL_EXECUTION_MODES: ReadonlyArray<LocalExecutionModeSpec> =
  getLocalExecutionModes(true);

export function resolveAutoRuntimeMode(
  options: ReadonlyArray<RuntimeModeOption>,
  fallback: RuntimeMode,
): RuntimeMode {
  const allowed = options.filter((opt) => opt.disabledReason === undefined).map((opt) => opt.mode);
  for (const preferred of ["full-access", "auto", "auto-accept-edits"] as const) {
    if (allowed.includes(preferred)) return preferred;
  }
  return allowed[0] ?? fallback;
}

export function resolveAskRuntimeMode(
  options: ReadonlyArray<RuntimeModeOption>,
  fallback: RuntimeMode,
): RuntimeMode {
  const allowed = options.filter((opt) => opt.disabledReason === undefined).map((opt) => opt.mode);
  if (allowed.includes("approval-required")) return "approval-required";
  return allowed[0] ?? fallback;
}

export function deriveLocalExecutionMode(
  interactionMode: ProviderInteractionMode,
  runtimeMode: RuntimeMode,
): LocalExecutionModeId {
  if (interactionMode === "plan") return "plan";
  if (runtimeMode === "approval-required") return "ask";
  return "auto";
}

export function nextCycledExecutionMode(current: LocalExecutionModeId): LocalExecutionModeId {
  if (current === "ask") return "plan";
  if (current === "plan") return "auto";
  return "ask";
}

export function applyLocalExecutionModeChoice(input: {
  readonly nextMode: LocalExecutionModeId;
  readonly currentInteractionMode: ProviderInteractionMode;
  readonly currentRuntimeMode: RuntimeMode;
  readonly runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  readonly onInteractionModeChange: (mode: ProviderInteractionMode) => void;
  readonly onRuntimeModeChange: (mode: RuntimeMode) => void;
  readonly isZh?: boolean | undefined;
}): LocalExecutionModeSpec {
  const spec = getLocalExecutionModeSpec(input.nextMode, input.isZh ?? isActiveLocaleZh());
  if (input.nextMode === "plan") {
    const safeAskMode = resolveAskRuntimeMode(input.runtimeModeOptions, input.currentRuntimeMode);
    if (input.currentInteractionMode !== "plan") {
      input.onInteractionModeChange("plan");
    }
    if (input.currentRuntimeMode !== safeAskMode) {
      input.onRuntimeModeChange(safeAskMode);
    }
    return spec;
  }

  if (input.currentInteractionMode !== "default") {
    input.onInteractionModeChange("default");
  }
  const targetRuntimeMode =
    input.nextMode === "ask"
      ? resolveAskRuntimeMode(input.runtimeModeOptions, input.currentRuntimeMode)
      : resolveAutoRuntimeMode(input.runtimeModeOptions, input.currentRuntimeMode);
  if (input.currentRuntimeMode !== targetRuntimeMode) {
    input.onRuntimeModeChange(targetRuntimeMode);
  }
  return spec;
}

export function LocalExecutionModeChip({
  interactionMode,
  runtimeMode,
  runtimeModeOptions,
  size = "sm",
  disabled = false,
  onInteractionModeChange,
  onRuntimeModeChange,
}: {
  readonly interactionMode: ProviderInteractionMode;
  readonly runtimeMode: RuntimeMode;
  readonly runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  readonly size?: "sm" | "xs";
  readonly disabled?: boolean;
  readonly onInteractionModeChange: (mode: ProviderInteractionMode) => void;
  readonly onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const isZh = useIsZhLocale();
  const composerFloatingLayerProps = useComposerMenuProps();
  const activeId = deriveLocalExecutionMode(interactionMode, runtimeMode);
  const modes = getLocalExecutionModes(isZh);
  const activeSpec = getLocalExecutionModeSpec(activeId, isZh);

  const ModeIcon =
    activeId === "plan" ? CompassIcon : activeId === "ask" ? ShieldAlertIcon : ZapIcon;

  const selectMode = (nextMode: LocalExecutionModeId) => {
    applyLocalExecutionModeChoice({
      nextMode,
      currentInteractionMode: interactionMode,
      currentRuntimeMode: runtimeMode,
      runtimeModeOptions,
      onInteractionModeChange,
      onRuntimeModeChange,
      isZh,
    });
    setOpen(false);
  };

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <MenuTrigger
              render={
                <ComposerControl
                  type="button"
                  size={size}
                  disabled={disabled}
                  data-local-execution-mode={activeId}
                  aria-label={isZh ? `执行档位：${activeSpec.title}` : `Execution mode: ${activeSpec.title}`}
                  className={cn(
                    "gap-1 px-1.5 transition-colors",
                    activeId === "plan"
                      ? "bg-[#C96442]/12 text-[#C96442] hover:bg-[#C96442]/18 dark:bg-[#D97757]/16 dark:text-[#E8937A]"
                      : activeId === "ask"
                        ? "text-foreground/85"
                        : "text-muted-foreground hover:text-foreground",
                  )}
                />
              }
            />
          }
        >
          <ModeIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="text-xs font-medium">{activeSpec.shortLabel}</span>
        </TooltipTrigger>
        <TooltipPopup side="top">
          {isZh
            ? `${activeSpec.title} · 按 Shift+Tab 循环切换`
            : `${activeSpec.title} · Press Shift+Tab to cycle`}
        </TooltipPopup>
      </Tooltip>

      <MenuPopup align="end" side="top" {...composerFloatingLayerProps} className="w-72 p-1.5">
        <div className="mb-1 flex items-center justify-between px-2 py-0.5 text-[11px] text-muted-foreground">
          <span>{isZh ? "执行边界档位" : "Execution mode"}</span>
          <span className="rounded border border-border/80 px-1 py-0.2 font-mono text-[10px]">
            ⇧Tab
          </span>
        </div>
        <div className="flex flex-col gap-0.5">
          {modes.map((spec) => {
            const Icon =
              spec.id === "plan" ? CompassIcon : spec.id === "ask" ? ShieldAlertIcon : ZapIcon;
            const selected = spec.id === activeId;
            return (
              <button
                key={spec.id}
                type="button"
                onClick={() => selectMode(spec.id)}
                className={cn(
                  "flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                  selected
                    ? spec.id === "plan"
                      ? "bg-[#C96442]/12 text-foreground dark:bg-[#D97757]/16"
                      : "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <Icon
                  aria-hidden
                  className={cn(
                    "mt-0.5 size-3.5 shrink-0",
                    spec.id === "plan" && selected
                      ? "text-[#C96442] dark:text-[#E8937A]"
                      : selected
                        ? "text-foreground"
                        : "text-muted-foreground",
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
                    <span>{spec.title}</span>
                    {selected ? (
                      <span className="text-[10px] text-muted-foreground">
                        {isZh ? "当前" : "Active"}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                    {spec.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </MenuPopup>
    </Menu>
  );
}

export function LocalPlanReadyBar({
  latestAssistantPlanText,
  disabled = false,
  onSwitchToAuto,
  onExecuteEditedPlan,
}: {
  readonly latestAssistantPlanText: string | null;
  readonly disabled?: boolean;
  readonly onSwitchToAuto: () => void;
  readonly onExecuteEditedPlan: (editedPlanText: string) => void;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const isZh = useIsZhLocale();
  const [draftPlan, setDraftPlan] = useState(latestAssistantPlanText ?? "");
  const composerFloatingLayerProps = useComposerMenuProps();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes plan draft text whenever a newer assistant plan reply arrives
  useEffect(() => {
    if (!dialogOpen && latestAssistantPlanText) {
      setDraftPlan(latestAssistantPlanText);
    }
  }, [dialogOpen, latestAssistantPlanText]);

  return (
    <>
      <div
        data-local-plan-ready-bar="true"
        className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-[#C96442]/25 bg-[#C96442]/[0.06] px-3 py-1.5 text-xs dark:border-[#D97757]/30 dark:bg-[#D97757]/[0.10]"
      >
        <div className="flex min-w-0 items-center gap-2 text-foreground/90">
          <span
            aria-hidden
            className="size-1.5 shrink-0 rounded-full bg-[#C96442] dark:bg-[#D97757]"
          />
          <span className="truncate">
            {isZh
              ? "只读规划态（锁死文件修改）"
              : "Read-only plan mode (file edits locked)"}
            {latestAssistantPlanText
              ? isZh
                ? " · 可直接微调方案后放行落地"
                : " · Edit and approve plan to execute"
              : isZh
                ? " · 先对齐方案再切换执行"
                : " · Align on the plan before executing"}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {latestAssistantPlanText ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setDraftPlan(latestAssistantPlanText);
                setDialogOpen(true);
              }}
              className="cursor-pointer rounded-md bg-[#C96442] px-2 py-0.5 text-[11.5px] font-medium text-white transition-colors hover:bg-[#B55333] disabled:opacity-50 dark:bg-[#D97757] dark:hover:bg-[#C96442]"
            >
              {isZh ? "微调方案并执行" : "Edit plan & run"}
            </button>
          ) : null}
          <button
            type="button"
            disabled={disabled}
            onClick={onSwitchToAuto}
            className="cursor-pointer rounded-md px-2 py-0.5 text-[11.5px] text-muted-foreground transition-colors hover:bg-black/[0.05] hover:text-foreground disabled:opacity-50 dark:hover:bg-white/[0.08]"
          >
            {isZh ? "切到自动档" : "Switch to Auto"}
          </button>
        </div>
      </div>

      {dialogOpen ? (
        <Dialog open onOpenChange={setDialogOpen}>
          <DialogPopup
            {...composerFloatingLayerProps}
            className="flex h-[min(80vh,44rem)] max-w-3xl flex-col overflow-hidden p-0"
            showCloseButton={false}
          >
            <div className="border-b border-border px-4 py-3">
              <DialogTitle className="text-sm font-semibold text-foreground">
                {isZh ? "审阅与微调执行方案" : "Review & edit execution plan"}
              </DialogTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {isZh
                  ? "可直接删改下方方案细节；确认后将自动切回「自动执行」档位并按修订后的方案推进落地。"
                  : "Adjust the plan details below. Confirming switches to Auto execute and proceeds with the revised plan."}
              </p>
            </div>
            <div className="min-h-0 flex-1 bg-background p-3">
              <textarea
                value={draftPlan}
                onChange={(event) => setDraftPlan(event.target.value)}
                spellCheck={false}
                className="size-full resize-none rounded-lg border border-border/70 bg-muted/20 p-3 font-mono text-[13px] leading-relaxed text-foreground focus:border-ring focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-4 py-2.5">
              <Button size="xs" variant="ghost" onClick={() => setDialogOpen(false)}>
                {isZh ? "取消" : "Cancel"}
              </Button>
              <Button
                size="xs"
                disabled={!draftPlan.trim()}
                onClick={() => {
                  const finalPlan = draftPlan.trim();
                  setDialogOpen(false);
                  if (finalPlan) onExecuteEditedPlan(finalPlan);
                }}
              >
                <PlayIcon className="size-3 fill-current" />
                {isZh ? "确认方案并开始执行" : "Confirm & execute"}
              </Button>
            </div>
          </DialogPopup>
        </Dialog>
      ) : null}
    </>
  );
}
