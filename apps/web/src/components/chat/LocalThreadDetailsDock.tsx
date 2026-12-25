import { useRef, useState } from "react";

import { useResizeDrag } from "../../hooks/useResizeDrag";
import { cn } from "../../lib/utils";
import { readLocalDesktopZoomFactor } from "../../localCustom";
import { desktopText, useIsZhLocale } from "../../localCustomI18n";

const STORAGE_KEY = "t3code:local-details-dock-width";
const DEFAULT_WIDTH = 320;
const MIN_WIDTH = 260;
const MAX_WIDTH = 560;
const KEYBOARD_STEP = 16;

// 宽度按 100% 缩放保存，拖动事件和 DOM 测量使用页面坐标。
function dockWidth(width: number) {
  return `calc(${width}px / var(--local-window-zoom, 1))`;
}

function maxDockWidth(): number {
  if (typeof window === "undefined") return MAX_WIDTH;
  return Math.max(
    MIN_WIDTH,
    Math.min(MAX_WIDTH, Math.floor(window.innerWidth * readLocalDesktopZoomFactor() - 460)),
  );
}

function clampDockWidth(width: number): number {
  return Math.max(MIN_WIDTH, Math.min(maxDockWidth(), Math.round(width)));
}

function readStoredDockWidth(): number {
  if (typeof window === "undefined") return DEFAULT_WIDTH;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WIDTH;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_WIDTH;
    return clampDockWidth(parsed);
  } catch {
    return DEFAULT_WIDTH;
  }
}

function writeStoredDockWidth(width: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(width));
  } catch {}
}

export function LocalThreadDetailsDock({
  visible,
  dockTargetRef,
}: {
  readonly visible: boolean;
  readonly dockTargetRef: (node: HTMLDivElement | null) => void;
}) {
  const isZh = useIsZhLocale();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number>(() => readStoredDockWidth());

  const commitWidth = (nextWidth: number) => {
    const clamped = clampDockWidth(nextWidth);
    setWidth(clamped);
    writeStoredDockWidth(clamped);
  };

  const {
    ref: resizeRef,
    refresh: _refresh,
    cancel: _cancel,
    ...handlers
  } = useResizeDrag<HTMLDivElement>(() => {
    const el = containerRef.current;
    if (!el) return null;
    const zoom = readLocalDesktopZoomFactor();
    return {
      width: el.getBoundingClientRect().width,
      edge: "left",
      bounds: { min: MIN_WIDTH / zoom, max: maxDockWidth() / zoom },
      resize(nextWidth) {
        el.style.width = dockWidth(Math.round(nextWidth * zoom));
        return nextWidth;
      },
      finish(finalWidth, moved) {
        if (moved && zoom === readLocalDesktopZoomFactor()) {
          commitWidth(finalWidth * zoom);
        } else {
          el.style.width = dockWidth(width);
        }
      },
      cleanup(committed) {
        if (!committed) {
          el.style.width = dockWidth(width);
        }
      },
    };
  }, "x");

  return (
    <div
      ref={containerRef}
      data-local-details-dock
      style={visible ? { width: dockWidth(width) } : undefined}
      className={cn(visible ? "relative flex shrink-0 flex-col" : "hidden")}
    >
      {visible ? (
        <div
          {...handlers}
          ref={resizeRef}
          role="separator"
          tabIndex={0}
          aria-label={desktopText(isZh, "Resize thread details sidebar")}
          aria-orientation="vertical"
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={maxDockWidth()}
          aria-valuenow={width}
          onDoubleClick={() => commitWidth(DEFAULT_WIDTH)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const delta = event.key === "ArrowLeft" ? KEYBOARD_STEP : -KEYBOARD_STEP;
            commitWidth(width + delta);
          }}
          data-local-details-dock-resize-handle
          className="absolute inset-y-0 -left-1 z-30 w-2 cursor-col-resize touch-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        />
      ) : null}
      <div
        aria-hidden
        className="drag-region h-[var(--workspace-topbar-height)] shrink-0 border-b border-border bg-(--toolbar-background)"
      />
      <div ref={dockTargetRef} className="min-h-0 flex-1" />
    </div>
  );
}
