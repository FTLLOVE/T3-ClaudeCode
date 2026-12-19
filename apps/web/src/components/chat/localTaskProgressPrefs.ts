import type { ClientSettings } from "@t3tools/contracts";

export const LOCAL_TASK_PROGRESS_DOCK_ITEM_ID = "localTaskProgressDock";
export const LOCAL_TASK_PROGRESS_SIDEBAR_ITEM_ID = "localTaskProgressSidebar";

export type LocalTaskProgressTarget = "dock" | "sidebar";

export interface LocalTaskProgressVisibility {
  readonly dock: boolean;
  readonly sidebar: boolean;
}

const TARGET_ITEM_IDS: Record<LocalTaskProgressTarget, string> = {
  dock: LOCAL_TASK_PROGRESS_DOCK_ITEM_ID,
  sidebar: LOCAL_TASK_PROGRESS_SIDEBAR_ITEM_ID,
};

export function resolveLocalTaskProgressVisibility(
  settings: Pick<ClientSettings, "threadDetailsItems">,
): LocalTaskProgressVisibility {
  return {
    dock: settings.threadDetailsItems[LOCAL_TASK_PROGRESS_DOCK_ITEM_ID] ?? true,
    sidebar: settings.threadDetailsItems[LOCAL_TASK_PROGRESS_SIDEBAR_ITEM_ID] ?? true,
  };
}

export function setLocalTaskProgressVisibility(
  settings: Pick<ClientSettings, "threadDetailsItems">,
  target: LocalTaskProgressTarget,
  visible: boolean,
): ClientSettings["threadDetailsItems"] {
  const itemId = TARGET_ITEM_IDS[target];
  const { [itemId]: _previous, ...rest } = settings.threadDetailsItems;
  return visible ? rest : { ...rest, [itemId]: false };
}

export function hasLocalTaskProgressOverride(
  settings: Pick<ClientSettings, "threadDetailsItems">,
): boolean {
  const visibility = resolveLocalTaskProgressVisibility(settings);
  return !visibility.dock || !visibility.sidebar;
}
