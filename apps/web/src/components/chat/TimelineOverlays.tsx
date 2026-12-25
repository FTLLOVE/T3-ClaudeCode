import { T } from "gt-react";
import { ChevronDownIcon, PaperclipIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { CornerDotsIndicator } from "./CornerDotsIndicator";
import type { TimelineLiveFollowBadge } from "./MessagesTimeline.logic";

export function WorkspaceFileDropOverlay() {
  return (
    <div
      className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/60 bg-primary/[0.035]"
      data-chat-workspace-drop-overlay="true"
    >
      <div
        role="status"
        className="flex items-center gap-2 rounded-full border border-primary/25 bg-background/95 px-4 py-2.5 text-sm font-medium text-foreground shadow-lg"
      >
        <PaperclipIcon className="size-4 text-primary" aria-hidden="true" />
        <T>Drop files to attach</T>
      </div>
    </div>
  );
}

/**
 * Sits `bottom` pixels up, clear of the composer and its attached banners. The summary names
 * what waits at the end of the timeline, which is out of view while it shows.
 */
export function ScrollToEndButton(props: {
  readonly bottom: number;
  readonly summary: string | null;
  readonly liveStatus?: TimelineLiveFollowBadge | null;
  readonly onScrollToEnd: () => void;
}) {
  const { liveStatus } = props;
  return (
    <div
      className="chat-scroll-to-bottom pointer-events-none absolute z-30 flex justify-center py-1.5"
      style={{ bottom: props.bottom }}
    >
      <Button
        data-scroll-to-end="true"
        onPointerDown={(event) => event.preventDefault()}
        onClick={props.onScrollToEnd}
        className="pointer-events-auto"
        size="xs"
        variant="glass"
      >
        {liveStatus ? (
          <>
            {liveStatus.active ? (
              <CornerDotsIndicator state="think" poolKey="scroll-to-end-pill" size={14} />
            ) : (
              <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            )}
            <span className="max-w-52 truncate">{liveStatus.label}</span>
            {liveStatus.metaLabel ? (
              <span
                className={cn(
                  "shrink-0 tabular-nums",
                  liveStatus.metaTone === "error" ? "text-destructive/90" : "text-muted-foreground",
                )}
              >
                <span aria-hidden>· </span>
                {liveStatus.metaLabel}
              </span>
            ) : null}
            {props.summary === null ? null : (
              <span className="shrink-0 text-muted-foreground">
                <span aria-hidden>· </span>
                {props.summary}
              </span>
            )}
            <ChevronDownIcon className="size-3.5 shrink-0" />
          </>
        ) : (
          <>
            <ChevronDownIcon className="size-3.5" />
            <T>Scroll to end</T>
            {props.summary === null ? null : (
              <span className="text-muted-foreground">
                <span aria-hidden>· </span>
                {props.summary}
              </span>
            )}
          </>
        )}
      </Button>
    </div>
  );
}
