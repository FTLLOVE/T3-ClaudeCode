import { useRef } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import type { LocalSessionDrop } from "./localSessionLayout";

type Point = { x: number; y: number };
type Hit = {
  element: HTMLElement;
  indicator: "inside" | "before" | "after";
  destination: LocalSessionDrop | null;
  expand?: "projects" | "folder" | "recent";
};

function sessionHit(element: Element, y: number): Hit | null {
  const header = element.closest<HTMLElement>("#sidebar-project-list-title");
  if (header)
    return { element: header, indicator: "inside", destination: null, expand: "projects" };
  const folder = element.closest<HTMLElement>(
    "#sidebar-project-selector [data-sidebar-project-sort-key], [data-local-empty-project]",
  );
  if (folder) {
    return {
      element: folder,
      indicator: "inside",
      destination: {
        project: folder.dataset.sidebarProjectSortKey ?? folder.dataset.localEmptyProject!,
        anchor: null,
        after: false,
      },
      expand: "folder",
    };
  }
  const row = element.closest<HTMLElement>(
    "[data-local-project-thread], #sidebar-recent-threads [data-thread-item]",
  );
  if (row) {
    const bounds = row.getBoundingClientRect();
    const after = y > bounds.top + bounds.height / 2;
    return {
      element: row,
      indicator: after ? "after" : "before",
      destination: {
        project: row.dataset.localProject ?? null,
        anchor: row.dataset.localProjectThread ?? row.dataset.threadItem!,
        after,
      },
    };
  }
  const recent = element.closest<HTMLElement>("[data-local-recent-heading], #sidebar-session-list");
  if (!recent) return null;
  return {
    element: recent,
    indicator: "inside",
    destination: { project: null, anchor: null, after: false },
    expand: "recent",
  };
}

export function useLocalSessionDrag(options: {
  expand: (section: NonNullable<Hit["expand"]>, project: string | null) => void;
  accept: (target: LocalSessionDrop) => boolean;
  place: (target: LocalSessionDrop) => void;
}) {
  const hover = useRef<Hit | null>(null);
  const timer = useRef<number | null>(null);
  const frame = useRef<number | null>(null);

  const clear = useStableCallback(() => {
    hover.current?.element.removeAttribute("data-local-session-drop");
    hover.current = null;
    if (timer.current !== null) window.clearTimeout(timer.current);
    if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    timer.current = null;
    frame.current = null;
  });

  const locate = useStableCallback((point: Point) => {
    const element = document.elementFromPoint(point.x, point.y);
    if (!element?.closest("[data-local-sidebar-scroll], [data-local-sidebar-header]")) return null;
    const hit = sessionHit(element, point.y);
    return {
      element,
      hit: hit?.destination && !options.accept(hit.destination) ? null : hit,
    };
  });

  const move = useStableCallback(function track(point: Point): void {
    if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    frame.current = null;
    const location = locate(point);
    if (!location) return clear();
    const { hit, element } = location;
    const viewport = element.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (viewport) {
      const bounds = viewport.getBoundingClientRect();
      const step = point.y < bounds.top + 24 ? -8 : point.y > bounds.bottom - 24 ? 8 : 0;
      if (
        step &&
        (step < 0
          ? viewport.scrollTop > 0
          : viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 1)
      ) {
        frame.current = window.requestAnimationFrame(() => {
          viewport.scrollTop += step;
          track(point);
        });
      }
    }
    if (hover.current?.element === hit?.element && hover.current?.indicator === hit?.indicator)
      return;
    hover.current?.element.removeAttribute("data-local-session-drop");
    if (timer.current !== null) window.clearTimeout(timer.current);
    hover.current = hit;
    if (!hit) return;
    hit.element.setAttribute("data-local-session-drop", hit.indicator);
    const section = hit.expand;
    if (section) {
      timer.current = window.setTimeout(
        () => options.expand(section, hit.destination?.project ?? null),
        450,
      );
    }
  });

  const drop = useStableCallback((point: Point) => {
    const location = locate(point);
    clear();
    if (location?.hit?.destination) options.place(location.hit.destination);
    return location !== null;
  });
  return { move, drop, clear };
}
