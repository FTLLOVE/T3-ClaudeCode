import { useGT } from "gt-react";
import {
  ArchiveIcon,
  FolderPlusIcon,
  PlusIcon,
  SearchIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import {
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { cn } from "~/lib/utils";
import { useIsZhLocale } from "../../localCustomI18n";
import { LOCAL_CUSTOM_DESKTOP } from "../../localCustom";
import { Button } from "../ui/button";
import { SidebarInput, SidebarMenuButton } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export interface SidebarThreadHeaderProps {
  hasProjects: boolean;
  projectScope: ReactNode;
  onNewProject: () => void;
  onNewThread: (event: ReactMouseEvent) => void;
  newThreadDisabled: boolean;
  newThreadShortcutLabel: string | null | undefined;
  newThreadInProjectShortcutLabel: string | null | undefined;
  showNewThreadInProjectHint: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onSearchKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  searchResultCount: number;
  activeSearchResultIndex: number;
  onClearSearch: () => void;
  isProjectsOpen?: boolean | undefined;
  onOpenProjects?: (() => void) | undefined;
}

export function SidebarThreadHeader({
  hasProjects,
  projectScope,
  onNewProject,
  onNewThread,
  newThreadDisabled,
  newThreadShortcutLabel,
  newThreadInProjectShortcutLabel,
  showNewThreadInProjectHint,
  searchInputRef,
  searchQuery,
  onSearchQueryChange,
  onSearchKeyDown,
  isSearching,
  searchResultCount,
  activeSearchResultIndex,
  onClearSearch,
  isProjectsOpen = false,
  onOpenProjects,
}: SidebarThreadHeaderProps) {
  const gt = useGT();
  const isZh = useIsZhLocale();
  const resultsVisible = isSearching && searchResultCount > 0;
  // Shrinking results can remove the active option; never leave aria-activedescendant pointing at it.
  const activeResultExists = resultsVisible && activeSearchResultIndex < searchResultCount;
  const newThreadLabel = newThreadShortcutLabel
    ? gt("New thread ({shortcut})", { shortcut: newThreadShortcutLabel })
    : gt("New thread");

  const newThreadTooltip = showNewThreadInProjectHint ? (
    <span className="flex flex-col gap-0.5">
      <span>{newThreadLabel}</span>
      <span className="text-muted-foreground">
        {newThreadInProjectShortcutLabel
          ? gt("New thread in current project: Shift+click ({shortcut})", {
              shortcut: newThreadInProjectShortcutLabel,
            })
          : gt("New thread in current project: Shift+click")}
      </span>
    </span>
  ) : (
    newThreadLabel
  );

  return (
    <div className={LOCAL_CUSTOM_DESKTOP ? "local-sidebar-top-menu" : undefined}>
      {LOCAL_CUSTOM_DESKTOP ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                disabled={newThreadDisabled}
                onClick={onNewThread}
                data-local-new-thread
                className="local-sidebar-row local-sidebar-top-item cursor-pointer disabled:pointer-events-none disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            }
          >
            <span className="local-sidebar-slot">
              <PlusIcon aria-hidden className="size-4" strokeWidth={1.5} absoluteStrokeWidth />
            </span>
            <span className="local-sidebar-label">{gt("New thread")}</span>
          </TooltipTrigger>
          <TooltipPopup side="bottom">{newThreadTooltip}</TooltipPopup>
        </Tooltip>
      ) : null}
      <div className="flex items-center gap-1">
        <div
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-within:bg-sidebar-row-hover focus-within:text-sidebar-foreground focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70",
            LOCAL_CUSTOM_DESKTOP
              ? "local-sidebar-row local-sidebar-top-item local-sidebar-search"
              : "h-8 py-1.5 text-sm font-medium text-sidebar-muted-foreground",
          )}
        >
          {LOCAL_CUSTOM_DESKTOP ? (
            <span className="local-sidebar-slot">
              <SearchIcon aria-hidden className="size-4" strokeWidth={1.5} absoluteStrokeWidth />
            </span>
          ) : (
            <SearchIcon className="size-4 shrink-0 text-(--sidebar-icon-color)" />
          )}
          <SidebarInput
            ref={searchInputRef}
            nativeInput
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchQueryChange(event.currentTarget.value)}
            onKeyDown={onSearchKeyDown}
            placeholder={gt("Search", { $context: "search field placeholder" })}
            aria-label={gt("Search threads")}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={resultsVisible}
            aria-controls={resultsVisible ? "sidebar-thread-search-results" : undefined}
            aria-activedescendant={
              activeResultExists
                ? `sidebar-thread-search-result-${activeSearchResultIndex}`
                : undefined
            }
            className="min-w-0 flex-1"
          />
          {isSearching ? (
            <Button
              type="button"
              size="icon-micro"
              variant="ghost-muted"
              className="shrink-0"
              aria-label={gt("Clear thread search")}
              onClick={() => {
                onClearSearch();
                searchInputRef.current?.focus();
              }}
            >
              <XIcon className="size-3" />
            </Button>
          ) : null}
        </div>
        {!LOCAL_CUSTOM_DESKTOP ? (
          <div className="flex shrink-0 items-center">
            {hasProjects ? (
              <>
                {projectScope}
                <SidebarHeaderIconButton label={gt("Add project")} onClick={onNewProject}>
                  <FolderPlusIcon />
                </SidebarHeaderIconButton>
              </>
            ) : null}
            <SidebarHeaderIconButton
              label={gt("New thread")}
              tooltip={newThreadTooltip}
              disabled={newThreadDisabled}
              onClick={onNewThread}
            >
              <SquarePenIcon />
            </SidebarHeaderIconButton>
          </div>
        ) : null}
      </div>
      {LOCAL_CUSTOM_DESKTOP && onOpenProjects ? (
        <div className="group/local-projects-nav relative">
          <button
            type="button"
            onClick={onOpenProjects}
            data-local-projects-nav
            aria-current={isProjectsOpen ? "page" : undefined}
            className="local-sidebar-row local-sidebar-top-item cursor-pointer pr-9 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="local-sidebar-slot">
              <ArchiveIcon aria-hidden className="size-4" strokeWidth={1.5} absoluteStrokeWidth />
            </span>
            <span className="local-sidebar-label">{isZh ? "全部项目" : "All projects"}</span>
          </button>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={gt("Add project")}
                  onClick={(event) => {
                    event.stopPropagation();
                    onNewProject();
                  }}
                  className={cn(
                    "local-sidebar-project-action absolute end-[6px] top-1/2 -translate-y-1/2 opacity-0 transition-opacity duration-120 group-hover/local-projects-nav:opacity-100 focus-visible:opacity-100",
                    isProjectsOpen && "opacity-100",
                  )}
                />
              }
            >
              <PlusIcon aria-hidden className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth />
            </TooltipTrigger>
            <TooltipPopup side="right">{gt("New project")}</TooltipPopup>
          </Tooltip>
        </div>
      ) : null}
    </div>
  );
}

export function SidebarHeaderIconButton({
  label,
  tooltip = label,
  className,
  children,
  ...rest
}: {
  label: string;
  tooltip?: ReactNode;
  className?: string | undefined;
  children?: ReactNode;
} & Omit<
  ComponentProps<typeof SidebarMenuButton>,
  "children" | "className" | "tooltip" | "isActive" | "aria-label"
>) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <SidebarMenuButton
            size="icon"
            type="button"
            aria-label={label}
            {...rest}
            className={cn("relative size-7 shrink-0", className)}
          />
        }
      >
        {children}
        <span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
        />
      </TooltipTrigger>
      <TooltipPopup side="top">{tooltip}</TooltipPopup>
    </Tooltip>
  );
}
