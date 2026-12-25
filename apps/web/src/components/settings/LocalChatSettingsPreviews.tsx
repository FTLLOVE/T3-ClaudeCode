import type { ToolCallVisibility } from "@t3tools/contracts/settings";
import { ChevronRightIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { desktopText } from "~/localCustomI18n";
import type { TranscriptView } from "../../localCustom";
import { DiffStatLabel } from "../chat/DiffStatLabel";

export type LocalToolCallPreviewMode = TranscriptView | Exclude<ToolCallVisibility, "showAll">;
export type LocalReplyStyle = "concise" | "standard" | "detailed";

export function localToolCallOptionHint(mode: LocalToolCallPreviewMode, isZh: boolean): string {
  switch (mode) {
    case "standard":
      return desktopText(isZh, "Tools grouped in frame; blockers stay visible");
    case "thinking":
      return desktopText(isZh, "Standard view plus reasoning trace");
    case "verbose":
      return desktopText(isZh, "Itemizes every command and tool step");
    case "summary":
      return desktopText(isZh, "Collapses live work into one summary line");
    case "hideSuccessful":
      return desktopText(isZh, "Shows only failed calls and errors");
    case "hideAll":
      return desktopText(isZh, "Hides tool steps while keeping replies");
    case "zen":
      return desktopText(isZh, "Shows only prompts and final answers");
  }
}

export function ToolCallVisibilityPreview({
  mode,
  isZh,
}: {
  mode: LocalToolCallPreviewMode;
  isZh: boolean;
}) {
  const showThinking = mode === "thinking" || mode === "verbose";
  const showCommentary =
    mode === "standard" || mode === "thinking" || mode === "verbose" || mode === "hideAll";
  const showSummaryLine = mode === "summary";
  const showGroupedBox = mode === "standard" || mode === "thinking";
  const showVerboseBoxes = mode === "verbose";
  const showFailedOnly = mode === "hideSuccessful";

  return (
    <div
      aria-hidden
      className="mt-2.5 rounded-lg border border-border/70 bg-muted/25 px-3 py-2.5 text-xs select-none"
    >
      <div className="space-y-2">
        <div className="flex justify-end">
          <span className="rounded-xl bg-foreground/8 px-2.5 py-1 text-foreground">
            {desktopText(isZh, "Fix the null crash on login")}
          </span>
        </div>

        {showThinking ? (
          <div className="truncate text-2xs text-muted-foreground">
            {desktopText(isZh, "Thought: check form validation, then guard empty input…")}
          </div>
        ) : null}

        {showCommentary ? (
          <p className="text-foreground/85">
            {desktopText(isZh, "Checking login validation and adding a guard.")}
          </p>
        ) : null}

        {showSummaryLine ? (
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <span className="inline-block size-1.5 rounded-full bg-primary/80" />
            <span>{desktopText(isZh, "Completed 3 steps")}</span>
            <ChevronRightIcon className="size-3 opacity-70" />
          </div>
        ) : null}

        {showGroupedBox ? (
          <div className="divide-y divide-border/50 rounded-lg border border-border/80 bg-background/70">
            <div className="flex items-center justify-between px-2.5 py-1.5 text-secondary-label">
              <span className="flex items-center gap-1">
                <span className="text-foreground">{desktopText(isZh, "Run tests")}</span>
                <ChevronRightIcon className="size-3 text-muted-foreground" />
              </span>
            </div>
            <div className="flex items-center justify-between px-2.5 py-1.5 text-secondary-label">
              <span className="flex items-center gap-1.5">
                <span className="text-foreground">{desktopText(isZh, "Edit login form")}</span>
                <DiffStatLabel additions={8} deletions={2} layout="inline" className="text-2xs" />
                <ChevronRightIcon className="size-3 text-muted-foreground" />
              </span>
            </div>
          </div>
        ) : null}

        {showVerboseBoxes ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-background/70 px-2.5 py-1.5">
              <span className="text-foreground">{desktopText(isZh, "Run tests")}</span>
              <span className="text-2xs text-destructive">{desktopText(isZh, "Failed")}</span>
              <ChevronRightIcon className="size-3 text-muted-foreground" />
            </div>
            <div className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-background/70 px-2.5 py-1.5">
              <span className="text-foreground">{desktopText(isZh, "Edit login form")}</span>
              <DiffStatLabel additions={8} deletions={2} layout="inline" className="text-2xs" />
              <ChevronRightIcon className="size-3 text-muted-foreground" />
            </div>
            <div className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-background/70 px-2.5 py-1.5">
              <span className="text-foreground">{desktopText(isZh, "Run tests")}</span>
              <ChevronRightIcon className="size-3 text-muted-foreground" />
            </div>
          </div>
        ) : null}

        {showFailedOnly ? (
          <div className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-background/70 px-2.5 py-1.5">
            <span className="text-foreground">{desktopText(isZh, "Run tests")}</span>
            <span className="text-2xs text-destructive">{desktopText(isZh, "Failed")}</span>
            <ChevronRightIcon className="size-3 text-muted-foreground" />
          </div>
        ) : null}

        <p className="text-foreground">
          {desktopText(isZh, "Fixed the empty-value guard; login checks pass.")}
        </p>
      </div>
    </div>
  );
}

export function ReplyStylePreview({ style, isZh }: { style: LocalReplyStyle; isZh: boolean }) {
  return (
    <div
      aria-hidden
      className="mt-2.5 rounded-lg border border-border/70 bg-muted/25 px-3 py-2.5 text-xs text-foreground select-none"
    >
      {style === "concise" ? (
        <p className="leading-relaxed">
          {desktopText(isZh, "Fixed the login null error. Validation and regression checks pass.")}
        </p>
      ) : style === "standard" ? (
        <div className="space-y-1.5 leading-relaxed">
          <p>{desktopText(isZh, "Fixed the login null error:")}</p>
          <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
            <li>{desktopText(isZh, "Added empty-input guard and inline hint")}</li>
            <li>{desktopText(isZh, "Verified with login form regression tests")}</li>
          </ul>
        </div>
      ) : (
        <div className="space-y-1.5 leading-relaxed">
          <p>{desktopText(isZh, "Fixed the login null error with details:")}</p>
          <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
            <li>{desktopText(isZh, "Cause: missing empty-field check before submit")}</li>
            <li>
              {desktopText(isZh, "Change: added entry guard while preserving error messaging")}
            </li>
            <li>{desktopText(isZh, "Checks: empty, malformed, and normal login cases passed")}</li>
          </ul>
        </div>
      )}
    </div>
  );
}

export function ProgressLayoutPreview({
  dock,
  sidebar,
  isZh,
}: {
  dock: boolean;
  sidebar: boolean;
  isZh: boolean;
}) {
  return (
    <div
      aria-hidden
      className="mx-3 mt-1 mb-2.5 rounded-lg border border-border/70 bg-muted/25 p-2.5 text-2xs select-none sm:mx-4"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
        <div className="flex flex-col justify-between gap-2 rounded-md border border-border/60 bg-background/60 p-2">
          <div className="space-y-1.5">
            <div className="ml-auto h-2 w-20 rounded-full bg-foreground/12" />
            <div className="h-2 w-32 rounded-full bg-foreground/10" />
          </div>
          <div className="space-y-1">
            <div
              className={cn(
                "flex items-center justify-between rounded px-2 py-1 transition-colors",
                dock
                  ? "border border-primary/40 bg-primary/12 text-foreground"
                  : "border border-dashed border-border/60 text-muted-foreground/60",
              )}
            >
              <span>{desktopText(isZh, "Composer progress")}</span>
              <span className="tabular-nums">{dock ? "2/3" : desktopText(isZh, "Off")}</span>
            </div>
            <div className="h-5 rounded border border-border/60 bg-muted/40" />
          </div>
        </div>

        <div
          className={cn(
            "flex flex-col justify-between rounded-md p-2 transition-colors",
            sidebar
              ? "border border-primary/40 bg-primary/12 text-foreground"
              : "border border-dashed border-border/60 bg-background/40 text-muted-foreground/60",
          )}
        >
          <span>{desktopText(isZh, "Sidebar steps")}</span>
          <div className="space-y-1">
            <div
              className={cn(
                "h-1.5 w-full rounded-full",
                sidebar ? "bg-primary/45" : "bg-foreground/10",
              )}
            />
            <div
              className={cn(
                "h-1.5 w-3/4 rounded-full",
                sidebar ? "bg-primary/35" : "bg-foreground/10",
              )}
            />
            <div
              className={cn(
                "h-1.5 w-2/3 rounded-full",
                sidebar ? "bg-primary/25" : "bg-foreground/10",
              )}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
