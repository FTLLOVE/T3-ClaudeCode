import { useGT } from "gt-react";
import { PinIcon, PinOffIcon } from "lucide-react";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import {
  useLayoutEffect,
  useState,
  type MouseEventHandler,
  type ReactNode,
  type RefObject,
} from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { createPortal } from "react-dom";
import { LOCAL_CUSTOM_DESKTOP, readLocalDesktopZoomFactor } from "../../localCustom";
import { ScrollArea } from "../ui/scroll-area";
import { Button } from "../ui/button";
import { cn } from "../../lib/utils";
import { Popover, PopoverPopup, PopoverCreateHandle } from "../ui/popover";
import {
  selectThreadPanelOpen,
  selectThreadPanelPinned,
  useRightPanelStore,
} from "../../rightPanelStore";
import { useChatCanvas } from "./ChatCanvasContext";
import {
  THREAD_DETAILS_CARD_GAP,
  resolveThreadDetailsCardDensity,
} from "./threadDetailsCardLayout";
import { observeResize } from "../../lib/observeResize";
import { requestWorkspaceFocus } from "../../lib/workspaceFocus";

export function ThreadDetailsCard({
  threadRef,
  anchor,
  handle,
  contentKey,
  dockTarget,
  headerActions,
  customizeAction,
  onContextMenu,
  children,
}: {
  threadRef: ScopedThreadRef;
  anchor: RefObject<Element | null>;
  handle: ReturnType<typeof PopoverCreateHandle>;
  /** Changes when the set of rendered items changes, so cached heights are measured again. */
  contentKey: string;
  dockTarget?: HTMLDivElement | null | undefined;
  headerActions?: ReactNode;
  customizeAction?: ReactNode;
  onContextMenu?: MouseEventHandler<HTMLDivElement>;
  children: (density: "full" | "compact" | "essential") => ReactNode;
}) {
  const gt = useGT();
  const detailsArea = workspaceAreaProps("details", 3, gt("Thread details"));
  const canvas = useChatCanvas();
  const docked = dockTarget !== undefined;
  const preferredPlacement = LOCAL_CUSTOM_DESKTOP ? null : (canvas?.preferredDetailsCard ?? null);
  const placement = LOCAL_CUSTOM_DESKTOP ? null : (canvas?.detailsCardPlacement ?? null);
  const mode = placement ? "inline" : "popover";
  const topInset = canvas?.detailsCardTopInset ?? 0;
  const inlineOpen = useRightPanelStore((state) =>
    selectThreadPanelOpen(state, threadRef, "inline"),
  );
  const popoverOpen = useRightPanelStore((state) =>
    selectThreadPanelOpen(state, threadRef, "popover"),
  );
  const pinned = useRightPanelStore((state) => selectThreadPanelPinned(state, threadRef));
  const measurementKey = `${threadRef.environmentId}:${threadRef.threadId}:${preferredPlacement?.width ?? "popup"}:${contentKey}`;
  const [measurements, setMeasurements] = useState({
    key: measurementKey,
    heights: { full: 0, compact: 0 },
  });
  const contentHeights =
    measurements.key === measurementKey ? measurements.heights : { full: 0, compact: 0 };
  const height = placement?.height ?? Math.max(0, (canvas?.container.height ?? 0) - 52);
  // 浮层内容已抵消页面缩放，密度判断也要使用同一尺度。
  const density = docked
    ? "full"
    : resolveThreadDetailsCardDensity(height * readLocalDesktopZoomFactor(), contentHeights);
  const measureDetailsCard = canvas?.measureDetailsCard;
  const cardWidth = preferredPlacement?.width;
  // The mode derives from canvas measurements, the preview frame and the
  // inline flag, which live in three stores, so no single write site sees the
  // card leave popover mode. A flag left set would reopen the popover unasked
  // when the card returns to popover mode.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the popover flag in the right panel store when the derived mode turns inline
  useLayoutEffect(() => {
    if (mode === "inline" && popoverOpen && !pinned)
      useRightPanelStore.getState().setThreadPanelOpen(threadRef, "popover", false);
  }, [mode, popoverOpen, pinned, threadRef]);
  const [contentElement, setContentElement] = useState<HTMLDivElement | null>(null);
  const { environmentId, threadId } = threadRef;
  // Re-measures when the density or measurement key changes, so each density's
  // height is measured once it renders.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the card's DOM height via ResizeObserver and reports it to the canvas
  useLayoutEffect(() => {
    const element = contentElement;
    if (!element || docked || density === "essential") return;
    const measure = () => {
      const frame = element.closest<HTMLElement>("[data-thread-details-card]");
      const controls = frame?.querySelector<HTMLElement>("[data-thread-details-pin-row]");
      const next =
        element.offsetHeight +
        (controls?.offsetHeight ?? 0) +
        (frame ? frame.offsetHeight - frame.clientHeight : 0);
      // PR lists, servers, lineage, side chats and automations scroll as they grow. Counting them
      // toward density would hide the section and workspace controls when the user asks to see more.
      const lists = element.querySelectorAll<HTMLElement>(
        "[data-thread-relationships-panel], [data-thread-side-chats-panel], [data-thread-details-pr-list], [data-thread-automations-panel], [data-thread-details-server-overflow], [data-thread-details-quota-list]",
      );
      const fittingHeight =
        next - Array.from(lists).reduce((sum, list) => sum + list.offsetHeight, 0);
      setMeasurements((current) => {
        const heights = current.key === measurementKey ? current.heights : { full: 0, compact: 0 };
        return current.key === measurementKey && heights[density] === fittingHeight
          ? current
          : { key: measurementKey, heights: { ...heights, [density]: fittingHeight } };
      });
      // Only the laid-out DOM knows the full card height, and the canvas keeps preview
      // frames clear of it, so it is reported from this measure effect.
      if (density === "full" && cardWidth !== undefined) {
        measureDetailsCard?.({
          threadRef: { environmentId, threadId },
          width: cardWidth,
          fullContentHeight: next,
        });
      }
    };
    measure();
    return observeResize(element, measure);
  }, [
    contentElement,
    docked,
    density,
    measurementKey,
    cardWidth,
    measureDetailsCard,
    environmentId,
    threadId,
  ]);
  const card = (
    <div
      className={cn(
        "isolate contain-paint grid max-h-full grid-rows-[auto_minmax(0,1fr)] overflow-hidden",
        docked ? "h-full" : "dropdown-glass rounded-lg",
        !docked &&
          mode === "popover" &&
          "max-h-[min(calc(100dvh-6.5rem),calc(var(--available-height,100dvh)-1rem))]",
      )}
      style={placement ? { maxHeight: height } : undefined}
      onContextMenu={onContextMenu}
      data-thread-details-card
    >
      <div
        data-thread-details-pin-row
        className={cn(
          "flex items-center justify-end px-1.5 pt-0.5",
          docked && "justify-between border-b border-border/65 py-1.5 ps-3",
        )}
      >
        {docked ? <h2 className="text-xs font-medium">{gt("Thread details")}</h2> : null}
        <div className="flex items-center gap-1">
          {docked ? headerActions : null}
          {customizeAction}
          <span className={cn("flex rounded-md", pinned && "bg-accent text-accent-foreground")}>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              className="size-6"
              aria-label={pinned ? gt("Unpin") : gt("Pin")}
              aria-pressed={pinned}
              title={pinned ? gt("Unpin") : gt("Pin")}
              onClick={() => {
                useRightPanelStore.getState().setThreadPanelPinned(threadRef, mode, !pinned);
                if (LOCAL_CUSTOM_DESKTOP) requestWorkspaceFocus({ area: "details" });
              }}
            >
              {pinned ? (
                <PinOffIcon aria-hidden className="size-3" />
              ) : (
                <PinIcon aria-hidden className="size-3" />
              )}
            </Button>
          </span>
        </div>
      </div>
      <ScrollArea scrollFade className="min-h-0">
        <div ref={setContentElement}>{children(density)}</div>
      </ScrollArea>
    </div>
  );
  if (docked) {
    return dockTarget
      ? createPortal(
          <aside
            {...detailsArea}
            data-workspace-focus-key={`details:${environmentId}:${threadId}`}
            data-thread-details-panel="docked"
            className="h-full min-h-0 border-s border-border bg-popover text-popover-foreground"
          >
            {card}
          </aside>,
          dockTarget,
        )
      : null;
  }
  return (
    <Popover
      handle={handle}
      open={mode === "popover" && popoverOpen}
      onOpenChange={(open, details) => {
        if (!open && pinned) {
          if (details.reason === "trigger-press") {
            useRightPanelStore.getState().toggleThreadPanel(threadRef, "popover");
          } else {
            details.cancel();
          }
          return;
        }
        const target =
          details.reason === "focus-out"
            ? (details.event as FocusEvent).relatedTarget
            : details.reason === "outside-press"
              ? details.event.target
              : null;
        if (!open && target instanceof Element && target.closest("[data-thread-find-bar]")) {
          details.cancel();
          return;
        }
        useRightPanelStore.getState().setThreadPanelOpen(threadRef, "popover", open);
      }}
    >
      {placement && inlineOpen ? (
        <aside
          {...detailsArea}
          data-workspace-focus-key={`details:${threadRef.environmentId}:${threadRef.threadId}`}
          // Skip the return transition to avoid overlapping the rising preview.
          className={cn(
            "absolute z-20",
            topInset > 0 && "transition-[top] duration-150 ease-out motion-reduce:transition-none",
          )}
          style={{
            right: placement.right,
            top: placement.y,
            width: placement.width,
            maxHeight: height,
          }}
          data-density={density}
          data-thread-details-panel="inline"
        >
          {card}
        </aside>
      ) : null}
      {/* Rendered in both modes: base-ui keeps a popup that unmounts mid-open
          mounted, because its exit animation never finishes. Staying in the tree
          lets it close cleanly when the card switches inline. */}
      <PopoverPopup
        {...(mode === "popover" ? detailsArea : {})}
        role="dialog"
        data-workspace-focus-key={`details:${threadRef.environmentId}:${threadRef.threadId}`}
        initialFocus={() => {
          requestWorkspaceFocus({ area: "details" });
          return false;
        }}
        anchor={anchor}
        align="end"
        // Account for the find panel's 8px card padding.
        alignOffset={THREAD_DETAILS_CARD_GAP - 8}
        collisionAvoidance={{ side: "shift", align: "shift", fallbackAxisSide: "none" }}
        side="bottom"
        sideOffset={topInset}
        variant="panel"
        padding="none"
      >
        {mode === "popover" ? (
          <div data-density={density} data-thread-details-panel="popover">
            {card}
          </div>
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}
