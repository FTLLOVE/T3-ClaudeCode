import { T, useMessages } from "gt-react";
import {
  getClientSettings,
  updateClientSettings,
  useClientSettings,
} from "../../hooks/useSettings";
import { MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuItem, MenuSeparator } from "../ui/menu";
import {
  isDefaultThreadDetailsVisibility,
  resolveThreadDetailsVisibility,
  RESET_THREAD_DETAILS_ITEMS,
  setThreadDetailsItem,
  THREAD_DETAILS_ITEMS,
} from "./threadDetailsItems";
import { LOCAL_CUSTOM_DESKTOP } from "../../localCustom";
import { useIsZhLocale } from "../../localCustomI18n";
import {
  hasLocalTaskProgressOverride,
  resolveLocalTaskProgressVisibility,
  setLocalTaskProgressVisibility,
} from "./localTaskProgressPrefs";

/** Menu body that shows and hides thread details items. The card's context menu and Settings share it. */
export function ThreadDetailsItemsMenuItems() {
  const visibility = useClientSettings(resolveThreadDetailsVisibility);
  const taskProgressVisibility = useClientSettings(resolveLocalTaskProgressVisibility);
  const hasTaskProgressOverride = useClientSettings(hasLocalTaskProgressOverride);
  const isZh = useIsZhLocale();
  const m = useMessages();
  return (
    <>
      <MenuGroup>
        <MenuGroupLabel>
          <T>Show in thread details</T>
        </MenuGroupLabel>
        {THREAD_DETAILS_ITEMS.map((item) => (
          <MenuCheckboxItem
            key={item.id}
            checked={visibility[item.id]}
            onCheckedChange={(checked) =>
              updateClientSettings({
                threadDetailsItems: setThreadDetailsItem(getClientSettings(), item, checked),
              })
            }
          >
            {m(item.label)}
          </MenuCheckboxItem>
        ))}
      </MenuGroup>
      {LOCAL_CUSTOM_DESKTOP ? (
        <>
          <MenuSeparator />
          <MenuGroup>
            <MenuGroupLabel>{isZh ? "任务进度" : "Task progress"}</MenuGroupLabel>
            <MenuCheckboxItem
              checked={taskProgressVisibility.dock}
              onCheckedChange={(checked) =>
                updateClientSettings({
                  threadDetailsItems: setLocalTaskProgressVisibility(
                    getClientSettings(),
                    "dock",
                    checked,
                  ),
                })
              }
            >
              {isZh ? "对话框上方进度条" : "Composer progress bar"}
            </MenuCheckboxItem>
            <MenuCheckboxItem
              checked={taskProgressVisibility.sidebar}
              onCheckedChange={(checked) =>
                updateClientSettings({
                  threadDetailsItems: setLocalTaskProgressVisibility(
                    getClientSettings(),
                    "sidebar",
                    checked,
                  ),
                })
              }
            >
              {isZh ? "右侧栏步骤条" : "Right sidebar steps"}
            </MenuCheckboxItem>
          </MenuGroup>
        </>
      ) : null}
      <MenuSeparator />
      <MenuItem
        disabled={
          isDefaultThreadDetailsVisibility(visibility) &&
          !(LOCAL_CUSTOM_DESKTOP && hasTaskProgressOverride)
        }
        onClick={() => updateClientSettings(RESET_THREAD_DETAILS_ITEMS)}
      >
        <T>Reset to default</T>
      </MenuItem>
    </>
  );
}
