import { desktopText } from "~/localCustomI18n";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts";
import { CompassIcon, PlayIcon, ShieldAlertIcon, ZapIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { isActiveLocaleZh, useIsZhLocale } from "../../localCustomI18n";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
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
  return [
    {
      id: "plan",
      shortLabel: desktopText(isZh, "Plan"),
      title: desktopText(isZh, "Plan (Read-only)"),
      description: desktopText(
        isZh,
        "Inspects and analyzes code, outputs an actionable plan, and pauses before editing files.",
      ),
    },
    {
      id: "ask",
      shortLabel: desktopText(isZh, "Ask"),
      title: desktopText(isZh, "Ask before edits"),
      description: desktopText(
        isZh,
        "Requests confirmation before modifying files or running commands.",
      ),
    },
    {
      id: "auto",
      shortLabel: desktopText(isZh, "Auto"),
      title: desktopText(isZh, "Auto execute"),
      description: desktopText(
        isZh,
        "Automatically allows file edits and routine commands to carry out the task.",
      ),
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

function resolveAutoRuntimeMode(
  options: ReadonlyArray<RuntimeModeOption>,
  fallback: RuntimeMode,
): RuntimeMode {
  const allowed = options.filter((opt) => opt.disabledReason === undefined).map((opt) => opt.mode);
  for (const preferred of ["full-access", "auto", "auto-accept-edits"] as const) {
    if (allowed.includes(preferred)) return preferred;
  }
  return allowed[0] ?? fallback;
}

function resolveAskRuntimeMode(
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

const quickCommands = [
  ["swarm", "Parallel agents"],
  ["teamwork", "Teamwork"],
  ["subagents", "Subagents"],
  ["agents", "Subagents"],
  ["review", "Review code"],
  ["code-review-and-quality", "Review code"],
  ["goal", "Set goal"],
] as const;

export interface LocalCommandActions {
  readonly commands: readonly { readonly name: string }[];
  readonly insert: (name: string) => void;
  readonly compact: (() => void) | undefined;
  readonly canInsert: boolean;
}

export function LocalExecutionModeChip({
  actions,
  interactionMode,
  runtimeMode,
  runtimeModeOptions,
  size = "sm",
  disabled = false,
  onInteractionModeChange,
  onRuntimeModeChange,
}: {
  readonly actions?: LocalCommandActions | undefined;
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
                  aria-label={desktopText(isZh, "Execution mode: ") + activeSpec.title}
                  className={cn(
                    "gap-1 px-1.5 transition-colors",
                    activeId === "plan"
                      ? "bg-desktop-accent-ink/12 text-desktop-accent-ink hover:bg-desktop-accent-ink/18 dark:bg-desktop-accent/16 dark:text-desktop-accent-ink"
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
          {activeSpec.title + desktopText(isZh, " · Press Shift+Tab to cycle")}
        </TooltipPopup>
      </Tooltip>

      <MenuPopup align="end" side="top" {...composerFloatingLayerProps} className="w-72">
        <div className="mb-1 flex items-center justify-between px-2 py-0.5 text-2xs text-muted-foreground">
          <span>{desktopText(isZh, "Execution mode")}</span>
          <span className="rounded border border-border/80 px-1 py-0.5 font-mono text-3xs">
            {desktopText(isZh, "⇧Tab")}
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
                      ? "bg-desktop-accent-ink/12 text-foreground dark:bg-desktop-accent/16"
                      : "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <Icon
                  aria-hidden
                  className={cn(
                    "mt-0.5 size-3.5 shrink-0",
                    spec.id === "plan" && selected
                      ? "text-desktop-accent-ink"
                      : selected
                        ? "text-foreground"
                        : "text-muted-foreground",
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
                    <span>{spec.title}</span>
                    {selected ? (
                      <span className="text-3xs text-muted-foreground">
                        {desktopText(isZh, "Active")}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
                    {spec.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {actions && (actions.canInsert || actions.compact) ? (
          <>
            <MenuSeparator />
            {actions.canInsert &&
              quickCommands.map(([name, label]) =>
                actions.commands.some((command) => command.name === name) ? (
                  <MenuItem key={name} onClick={() => actions.insert(name)}>
                    <span className="shrink-0">{desktopText(isZh, label)}</span>
                    <span className="ms-auto truncate text-xs text-muted-foreground">/{name}</span>
                  </MenuItem>
                ) : null,
              )}
            {actions.compact ? (
              <MenuItem onClick={actions.compact}>
                {desktopText(isZh, "Compact context")}
                <span className="ms-auto text-xs text-muted-foreground">/compact</span>
              </MenuItem>
            ) : null}
            {actions.canInsert ? (
              <MenuItem onClick={() => actions.insert("")}>
                {desktopText(isZh, "All commands")}
                <span className="ms-auto text-xs text-muted-foreground">/</span>
              </MenuItem>
            ) : null}
          </>
        ) : null}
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

  return (
    <>
      <div
        data-local-plan-ready-bar="true"
        className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-desktop-accent-ink/25 bg-desktop-accent-ink/6 px-3 py-1.5 text-xs dark:border-desktop-accent/30 dark:bg-desktop-accent/10"
      >
        <div className="flex min-w-0 items-center gap-2 text-foreground/90">
          <span
            aria-hidden
            className="size-1.5 shrink-0 rounded-full bg-desktop-accent-ink dark:bg-desktop-accent"
          />
          <span className="truncate">
            {desktopText(isZh, "Read-only plan mode (file edits locked)")}
            {latestAssistantPlanText
              ? desktopText(isZh, " · Edit and approve plan to execute")
              : desktopText(isZh, " · Align on the plan before executing")}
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
              className="cursor-pointer rounded-md bg-desktop-accent-ink px-2 py-0.5 text-xs font-medium text-white transition-colors hover:bg-desktop-accent-ink disabled:opacity-50 dark:bg-desktop-accent dark:hover:bg-desktop-accent-ink"
            >
              {desktopText(isZh, "Edit plan & run")}
            </button>
          ) : null}
          <button
            type="button"
            disabled={disabled}
            onClick={onSwitchToAuto}
            className="cursor-pointer rounded-md px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-black/[0.05] hover:text-foreground disabled:opacity-50 dark:hover:bg-white/[0.08]"
          >
            {desktopText(isZh, "Switch to Auto")}
          </button>
        </div>
      </div>

      {dialogOpen ? (
        <Dialog open onOpenChange={setDialogOpen}>
          <DialogPopup
            {...composerFloatingLayerProps}
            className="flex h-[min(80vh,44rem)] max-w-3xl flex-col overflow-hidden"
            showCloseButton={false}
          >
            <div className="border-b border-border px-4 py-3">
              <DialogTitle>{desktopText(isZh, "Review & edit execution plan")}</DialogTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {desktopText(
                  isZh,
                  "Adjust the plan details below. Confirming switches to Auto execute and proceeds with the revised plan.",
                )}
              </p>
            </div>
            <div className="min-h-0 flex-1 bg-background p-3">
              <textarea
                value={draftPlan}
                onChange={(event) => setDraftPlan(event.target.value)}
                spellCheck={false}
                className="size-full resize-none rounded-lg border border-border/70 bg-muted/20 p-3 font-mono text-sm leading-relaxed text-foreground focus:border-ring focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-4 py-2.5">
              <Button size="xs" variant="ghost" onClick={() => setDialogOpen(false)}>
                {desktopText(isZh, "Cancel")}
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
                {desktopText(isZh, "Confirm & execute")}
              </Button>
            </div>
          </DialogPopup>
        </Dialog>
      ) : null}
    </>
  );
}
