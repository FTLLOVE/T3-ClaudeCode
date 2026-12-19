import { useEffect, useLayoutEffect, useRef } from "react";

import { CornerDots, type DotState } from "../../lib/cornerDots";
import type { WorkEntryIconName } from "./TimelineToolActivityIcon";

export function resolveCornerDotState(iconName: WorkEntryIconName | undefined): DotState {
  switch (iconName) {
    case "brain":
      return "think";
    case "eye":
      return "read";
    case "search":
    case "globe":
      return "search";
    case "square-pen":
      return "write";
    case "terminal":
    case "code":
      return "code";
    default:
      return "default";
  }
}

interface PooledCornerDots {
  dots: CornerDots;
  pendingDestroy: ReturnType<typeof setTimeout> | null;
}

const instancePool = new Map<string, PooledCornerDots>();
const RECLAIM_GRACE_MS = 80;

function acquireCornerDots(
  poolKey: string,
  container: HTMLElement,
  initialState: DotState,
  size: number,
): PooledCornerDots {
  const existing = instancePool.get(poolKey);
  if (existing) {
    if (existing.pendingDestroy !== null) {
      clearTimeout(existing.pendingDestroy);
      existing.pendingDestroy = null;
    }
    container.replaceChildren(existing.dots.svg);
    existing.dots.setSize(size);
    existing.dots.setState(initialState);
    return existing;
  }

  const dots = new CornerDots(container, {
    state: initialState,
    size,
    color: "currentColor",
  });
  const entry: PooledCornerDots = { dots, pendingDestroy: null };
  instancePool.set(poolKey, entry);
  return entry;
}

function releaseCornerDots(poolKey: string, entry: PooledCornerDots): void {
  entry.dots.stop();
  entry.dots.svg.remove();
  if (entry.pendingDestroy !== null) {
    clearTimeout(entry.pendingDestroy);
  }
  entry.pendingDestroy = setTimeout(() => {
    const current = instancePool.get(poolKey);
    if (current === entry) {
      instancePool.delete(poolKey);
      entry.dots.destroy();
    }
  }, RECLAIM_GRACE_MS);
}

export function CornerDotsIndicator({
  state,
  poolKey,
  size = 18,
}: {
  state: DotState;
  poolKey: string;
  size?: number;
}) {
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const entryRef = useRef<PooledCornerDots | null>(null);
  const visibleRef = useRef(true);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const entry = acquireCornerDots(poolKey, container, state, size);
    entryRef.current = entry;

    const syncRunning = () => {
      if (visibleRef.current && document.visibilityState === "visible") {
        entry.dots.start();
      } else {
        entry.dots.stop();
      }
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver((entries) => {
        const last = entries.at(-1);
        if (!last) return;
        visibleRef.current = last.isIntersecting;
        syncRunning();
      });
      observer.observe(container);
    }

    document.addEventListener("visibilitychange", syncRunning);
    syncRunning();

    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", syncRunning);
      if (entryRef.current === entry) {
        entryRef.current = null;
      }
      releaseCornerDots(poolKey, entry);
    };
    // State and size updates are applied imperatively below to keep the instance mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poolKey]);

  useEffect(() => {
    entryRef.current?.dots.setState(state);
  }, [state]);

  useEffect(() => {
    entryRef.current?.dots.setSize(size);
  }, [size]);

  return (
    <span
      ref={containerRef}
      data-local-live-reply-dots
      data-corner-dots-state={state}
      aria-hidden
    />
  );
}
