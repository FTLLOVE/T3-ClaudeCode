import { describe, expect, it } from "vite-plus/test";
import {
  hasLocalTaskProgressOverride,
  LOCAL_TASK_PROGRESS_DOCK_ITEM_ID,
  LOCAL_TASK_PROGRESS_SIDEBAR_ITEM_ID,
  resolveLocalTaskProgressVisibility,
  setLocalTaskProgressVisibility,
} from "./localTaskProgressPrefs";

describe("localTaskProgressPrefs", () => {
  it("defaults both composer dock and right sidebar task progress to visible", () => {
    const empty = { threadDetailsItems: {} };
    expect(resolveLocalTaskProgressVisibility(empty)).toEqual({ dock: true, sidebar: true });
    expect(hasLocalTaskProgressOverride(empty)).toBe(false);
  });

  it("toggles dock and sidebar independently and removes overrides when reset to visible", () => {
    const start = { threadDetailsItems: { servers: false } };
    const hideDock = setLocalTaskProgressVisibility(start, "dock", false);
    expect(hideDock).toEqual({
      servers: false,
      [LOCAL_TASK_PROGRESS_DOCK_ITEM_ID]: false,
    });
    expect(resolveLocalTaskProgressVisibility({ threadDetailsItems: hideDock })).toEqual({
      dock: false,
      sidebar: true,
    });
    expect(hasLocalTaskProgressOverride({ threadDetailsItems: hideDock })).toBe(true);

    const hideBoth = setLocalTaskProgressVisibility(
      { threadDetailsItems: hideDock },
      "sidebar",
      false,
    );
    expect(hideBoth).toEqual({
      servers: false,
      [LOCAL_TASK_PROGRESS_DOCK_ITEM_ID]: false,
      [LOCAL_TASK_PROGRESS_SIDEBAR_ITEM_ID]: false,
    });
    expect(resolveLocalTaskProgressVisibility({ threadDetailsItems: hideBoth })).toEqual({
      dock: false,
      sidebar: false,
    });

    const showDockAgain = setLocalTaskProgressVisibility(
      { threadDetailsItems: hideBoth },
      "dock",
      true,
    );
    expect(showDockAgain).toEqual({
      servers: false,
      [LOCAL_TASK_PROGRESS_SIDEBAR_ITEM_ID]: false,
    });
    expect(hasLocalTaskProgressOverride({ threadDetailsItems: showDockAgain })).toBe(true);

    const showBothAgain = setLocalTaskProgressVisibility(
      { threadDetailsItems: showDockAgain },
      "sidebar",
      true,
    );
    expect(showBothAgain).toEqual({ servers: false });
    expect(hasLocalTaskProgressOverride({ threadDetailsItems: showBothAgain })).toBe(false);
  });
});
