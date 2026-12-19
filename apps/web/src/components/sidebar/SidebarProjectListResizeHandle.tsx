import { useGT } from "gt-react";
import { type RefObject, useCallback } from "react";

import { useResizeDrag } from "../../hooks/useResizeDrag";
import { observeResize } from "../../lib/observeResize";

const MIN_HEIGHT = 70;
const ROW_STEP = 33;
const LIST_BOTTOM_PAD = 4;
const LIVE_HEIGHT = "--sidebar-project-live-height";
const LIVE_MAX_HEIGHT = "--sidebar-project-live-max-height";
export const PROJECT_LIST_MAX_HEIGHT = "max(70px, min(70dvh, calc(100dvh - 220px)))";

function snapHeight(height: number) {
  const rows = Math.max(2, Math.round((height - LIST_BOTTOM_PAD) / ROW_STEP));
  return Math.max(MIN_HEIGHT, Math.min(maxHeight(), rows * ROW_STEP + LIST_BOTTOM_PAD));
}

function maxHeight() {
  return Math.max(
    MIN_HEIGHT,
    Math.floor(Math.min(window.innerHeight * 0.7, window.innerHeight - 220)),
  );
}

export function SidebarProjectListResizeHandle({
  listRef,
  onResize,
}: {
  listRef: RefObject<HTMLDivElement | null>;
  onResize: (height: number) => void;
}) {
  const gt = useGT();
  const {
    ref: resizeRef,
    refresh: _refresh,
    cancel: _cancel,
    ...handlers
  } = useResizeDrag<HTMLDivElement>((event) => {
    const list = listRef.current;
    if (!list) return null;
    return {
      width: list.getBoundingClientRect().height,
      edge: "right",
      bounds: { min: MIN_HEIGHT, max: maxHeight() },
      resize(height) {
        list.style.setProperty(LIVE_HEIGHT, `${height}px`);
        list.style.setProperty(LIVE_MAX_HEIGHT, PROJECT_LIST_MAX_HEIGHT);
        return height;
      },
      finish(height, moved) {
        if (moved) onResize(snapHeight(height));
      },
      cleanup() {
        list.style.removeProperty(LIVE_HEIGHT);
        list.style.removeProperty(LIVE_MAX_HEIGHT);
      },
    };
  }, "y");

  const attach = useCallback(
    (handle: HTMLDivElement | null) => {
      const list = listRef.current;
      if (!handle || !list) return;
      const detach = resizeRef(handle);
      const stop = observeResize(list, ([entry]) => {
        if (!entry) return;
        handle.setAttribute("aria-valuenow", String(Math.round(entry.contentRect.height)));
        handle.setAttribute("aria-valuemax", String(maxHeight()));
      });
      return () => {
        stop();
        detach?.();
      };
    },
    [listRef, resizeRef],
  );

  return (
    <div
      {...handlers}
      ref={attach}
      role="separator"
      tabIndex={0}
      aria-label={gt("Resize Sidebar")}
      aria-orientation="horizontal"
      aria-controls="sidebar-project-list"
      aria-valuemin={MIN_HEIGHT}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        const list = listRef.current;
        if (!list) return;
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? ROW_STEP : -ROW_STEP;
        const height = Math.round(list.getBoundingClientRect().height) + delta;
        onResize(snapHeight(height));
      }}
      className="group mx-1 flex h-[12px] cursor-row-resize touch-none select-none items-center rounded-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:h-[9px]"
    >
      <span
        aria-hidden
        className="pointer-events-none block h-px w-full bg-transparent transition-colors group-hover:bg-[var(--sb-divider)]/60 dark:bg-[var(--sb-divider)]"
      />
    </div>
  );
}
