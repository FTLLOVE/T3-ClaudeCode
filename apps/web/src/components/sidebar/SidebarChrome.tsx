import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartNoAxesColumnIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GlobeIcon,
  ListTodoIcon,
  MoonIcon,
  PaletteIcon,
  SettingsIcon,
  SunIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { T, useGT, useLocale } from "gt-react";
import { memo } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { nativeLanguageName } from "@t3tools/client-runtime/locales";
import {
  getClientSettings,
  updateClientSettings,
  useClientSettings,
  useEnvironmentIdentificationMode,
} from "../../hooks/useSettings";
import {
  resolveLocalTaskProgressVisibility,
  setLocalTaskProgressVisibility,
} from "../chat/localTaskProgressPrefs";
import { getThemeSnapshot, useTheme, waitForDesktopThemeSync } from "../../hooks/useTheme";
import { getThemeDefinition } from "../../themePalette";
import { SUPPORTED_LOCALES } from "../../i18n/locales";
import { shortcutLabelForCommand } from "../../keybindings";
import { LOCAL_CUSTOM_DESKTOP, useLocalGreetingName } from "../../localCustom";
import { isZhLocale } from "../../localCustomI18n";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { cn } from "../../lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import { T3Wordmark } from "../T3Wordmark";
import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
  SidebarStageBackdrop,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "../ui/sidebar";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { observeResize } from "~/lib/observeResize";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
}: {
  isElectron: boolean;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const { isMobile } = useSidebar();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const gt = useGT();
  const backdropVariant = LOCAL_CUSTOM_DESKTOP
    ? null
    : resolveSidebarStageBackdropVariant(stageLabel, environmentIdentificationMode);
  const pillLabel =
    !LOCAL_CUSTOM_DESKTOP && environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  return (
    <div
      className={cn(
        "relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 pr-3",
        isElectron && "drag-region",
      )}
    >
      {backdropVariant ? <SidebarStageBackdrop variant={backdropVariant} /> : null}
      <div
        className={cn(
          "relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)+1px-env(safe-area-inset-left))] shrink-0 items-center",
          isMobile ? "flex" : "hidden",
        )}
      >
        <SidebarTrigger
          variant={backdropVariant ? "media-navigation" : "ghost"}
          className="relative top-auto translate-y-0"
          aria-label={gt("Toggle main sidebar")}
        />
      </div>
      <div
        className={cn(
          "relative z-10 flex h-8 min-w-0 flex-1 flex-wrap items-center gap-x-2 overflow-hidden py-0.5",
          LOCAL_CUSTOM_DESKTOP ? "content-center" : "content-start",
        )}
      >
        <div className="flex shrink-0 items-center gap-1">
          {!LOCAL_CUSTOM_DESKTOP ? <SidebarBrand onBackdrop={backdropVariant !== null} /> : null}
          {isElectron && !LOCAL_CUSTOM_DESKTOP ? (
            <div className="hidden items-center md:flex">
              <HistoryNavigationButton direction="back" onBackdrop={backdropVariant !== null} />
              <HistoryNavigationButton direction="forward" onBackdrop={backdropVariant !== null} />
            </div>
          ) : null}
        </div>
        {pillLabel ? (
          <div className="ml-1 flex h-7 items-center">
            <Badge data-environment-identification="pill" size="sm" variant="secondary">
              {pillLabel}
            </Badge>
          </div>
        ) : null}
      </div>
    </div>
  );
});

export function SidebarBrandWidthProbe({
  isElectron,
  onWidthChange,
}: {
  isElectron: boolean;
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex gap-1">
        <SidebarBrandMark onBackdrop={false} />
        {isElectron ? <div className="w-[calc(2*var(--workspace-titlebar-control-size))]" /> : null}
      </div>
    </div>
  );
}

function HistoryNavigationButton({
  direction,
  onBackdrop,
}: {
  direction: HistoryDirection;
  onBackdrop: boolean;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt("Go back") : gt("Go forward");
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = LOCAL_CUSTOM_DESKTOP
    ? direction === "back"
      ? ChevronLeftIcon
      : ChevronRightIcon
    : direction === "back"
      ? ArrowLeftIcon
      : ArrowRightIcon;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label={label}
            className={cn(
              "[-webkit-app-region:no-drag]",
              onBackdrop && "relative top-auto translate-y-0",
            )}
            disabled={!enabled}
            onClick={() => navigateHistory(direction)}
            size="icon-sm"
            variant={onBackdrop ? "media-navigation" : "ghost"}
          />
        }
      >
        <Icon className={LOCAL_CUSTOM_DESKTOP ? "size-[15px]" : "size-3.5"} />
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        {label}
        {shortcutLabel ? ` (${shortcutLabel})` : ""}
      </TooltipPopup>
    </Tooltip>
  );
}

function SidebarBrand({ onBackdrop }: { onBackdrop: boolean }) {
  const gt = useGT();
  return (
    <Link
      aria-label={gt("T3 Code home")}
      className={cn(
        "relative z-10 ml-[var(--workspace-titlebar-content-left)] hidden h-7 w-fit min-w-0 shrink-0 items-center overflow-hidden rounded-md outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset md:flex",
        onBackdrop ? "text-white" : "text-foreground",
      )}
      to="/"
    >
      <SidebarBrandMark onBackdrop={onBackdrop} />
    </Link>
  );
}

function SidebarBrandMark({ onBackdrop }: { onBackdrop: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-baseline gap-1 text-sm font-medium tracking-tight">
      <T3Wordmark aria-label="T3" className="h-[1cap] w-auto shrink-0" />
      <span
        className={cn(
          "truncate [text-box:trim-both_cap_alphabetic] supports-[text-box:trim-both_cap_alphabetic]:py-1",
          onBackdrop ? "text-white/70" : "text-muted-foreground",
        )}
      >
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
        {"Code"}
      </span>
    </span>
  );
}

function SidebarUtilityItem({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <SidebarMenuItem className="shrink-0">
      <Tooltip>
        <TooltipTrigger
          render={
            <SidebarMenuButton aria-label={label} onClick={onClick} size="icon">
              {icon}
            </SidebarMenuButton>
          }
        />
        <TooltipPopup side="top">{label}</TooltipPopup>
      </Tooltip>
    </SidebarMenuItem>
  );
}

function LocalSidebarSettingsMenu({
  onSettings,
  onAppearance,
  onUsage,
}: {
  onSettings: () => void;
  onAppearance: () => void;
  onUsage: () => void;
}) {
  const gt = useGT();
  const [greetingName] = useLocalGreetingName();
  const name = greetingName.trim() || gt("Settings");
  const language = useClientSettings((settings) => settings.language);
  const taskProgressVisibility = useClientSettings(resolveLocalTaskProgressVisibility);
  const activeLocale = useLocale();
  const isZh = isZhLocale(activeLocale);
  const selectedLanguage = SUPPORTED_LOCALES.includes(language) ? language : activeLocale;
  const { theme, resolvedTheme, switchThemeAppearance } = useTheme();
  const isDark = resolvedTheme === "dark";

  const handleToggleTheme = () => {
    const nextAppearance = isDark ? "light" : "dark";
    const preferredLightId = "claude-code-light";
    const preferredDarkId = "one-dark-pro";
    const preferredId = nextAppearance === "dark" ? preferredDarkId : preferredLightId;
    const applyNextTheme = () => {
      if (LOCAL_CUSTOM_DESKTOP && getThemeDefinition(preferredId)) {
        const halves: { light?: string; dark?: string } = {};
        if (getThemeDefinition(preferredLightId)) halves.light = preferredLightId;
        if (getThemeDefinition(preferredDarkId)) halves.dark = preferredDarkId;
        switchThemeAppearance({
          theme: preferredId,
          appearanceMode: nextAppearance,
          halves,
        });
        return;
      }
      const needsExplicitTheme = theme === "light" || theme === "dark";
      switchThemeAppearance({
        appearanceMode: nextAppearance,
        ...(needsExplicitTheme ? { theme: nextAppearance } : {}),
      });
      if (getThemeSnapshot().resolvedTheme !== nextAppearance) {
        switchThemeAppearance({
          theme: nextAppearance,
          appearanceMode: nextAppearance,
        });
      }
    };

    const doc = typeof document !== "undefined" ? document : null;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (
      doc &&
      typeof doc.startViewTransition === "function" &&
      !prefersReducedMotion &&
      doc.documentElement.dataset.themePageTurn !== "true"
    ) {
      const root = doc.documentElement;
      root.dataset.themePageTurn = "true";
      const transition = doc.startViewTransition(() => {
        applyNextTheme();
      });
      void transition.finished.finally(() => {
        void waitForDesktopThemeSync(150).finally(() => {
          delete root.dataset.themePageTurn;
        });
      });
      return;
    }

    applyNextTheme();
  };

  return (
    <>
      <SidebarMenuItem className="min-w-0 flex-1">
        <Menu>
          <MenuTrigger
            render={
              <button
                className="local-sidebar-settings"
                type="button"
                aria-label={gt("Settings")}
              />
            }
          >
            <span className="local-sidebar-avatar" aria-hidden>
              {Array.from(name)[0]}
            </span>
            <span className="local-sidebar-label">{name}</span>
            <ChevronDownIcon
              aria-hidden
              className="local-sidebar-chevron shrink-0"
              strokeWidth={1.5}
              absoluteStrokeWidth
            />
          </MenuTrigger>
          <MenuPopup side="top" align="start" sideOffset={8} data-local-sidebar-utility-menu>
            <MenuItem onClick={onSettings}>
              <SettingsIcon aria-hidden strokeWidth={1.75} absoluteStrokeWidth />
              <span>{gt("Settings")}</span>
            </MenuItem>
            <MenuSub>
              <MenuSubTrigger>
                <GlobeIcon aria-hidden strokeWidth={1.75} absoluteStrokeWidth />
                <span>{gt("Language")}</span>
              </MenuSubTrigger>
              <MenuSubPopup data-local-sidebar-utility-menu>
                <MenuRadioGroup
                  value={selectedLanguage}
                  onValueChange={(value) => void updateClientSettings({ language: value })}
                >
                  {SUPPORTED_LOCALES.map((locale) => (
                    <MenuRadioItem key={locale} value={locale}>
                      <span className="flex min-w-0 items-center justify-between gap-2">
                        <span className="truncate">{nativeLanguageName(locale)}</span>
                        {selectedLanguage === locale ? (
                          <CheckIcon aria-hidden strokeWidth={1.75} absoluteStrokeWidth />
                        ) : null}
                      </span>
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuSubPopup>
            </MenuSub>
            <MenuItem onClick={onAppearance}>
              <PaletteIcon aria-hidden strokeWidth={1.75} absoluteStrokeWidth />
              <span>{gt("Appearance")}</span>
            </MenuItem>
            {LOCAL_CUSTOM_DESKTOP ? (
              <MenuSub>
                <MenuSubTrigger>
                  <ListTodoIcon aria-hidden strokeWidth={1.75} absoluteStrokeWidth />
                  <span>{isZh ? "任务进度" : "Task progress"}</span>
                </MenuSubTrigger>
                <MenuSubPopup
                  data-local-sidebar-utility-menu
                  data-local-sidebar-task-progress-menu
                >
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
                </MenuSubPopup>
              </MenuSub>
            ) : null}
            <MenuSeparator />
            <MenuItem onClick={onUsage}>
              <ChartNoAxesColumnIcon aria-hidden strokeWidth={1.75} absoluteStrokeWidth />
              <span>{gt("Usage")}</span>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </SidebarMenuItem>
      <li className="local-sidebar-footer-actions list-none">
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                data-local-sidebar-theme-toggle
                aria-label={
                  isDark
                    ? isZh
                      ? "切换到浅色主题"
                      : "Switch to light theme"
                    : isZh
                      ? "切换到深色主题"
                      : "Switch to dark theme"
                }
                onClick={handleToggleTheme}
                className="local-sidebar-footer-icon-btn"
              />
            }
          >
            {isDark ? (
              <SunIcon aria-hidden strokeWidth={1.5} absoluteStrokeWidth />
            ) : (
              <MoonIcon aria-hidden strokeWidth={1.5} absoluteStrokeWidth />
            )}
          </TooltipTrigger>
          <TooltipPopup side="top">
            {isDark ? (isZh ? "浅色模式" : "Light mode") : isZh ? "深色模式" : "Dark mode"}
          </TooltipPopup>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                data-local-sidebar-usage-button
                aria-label={gt("Usage")}
                onClick={onUsage}
                className="local-sidebar-footer-icon-btn"
              />
            }
          >
            <ChartNoAxesColumnIcon aria-hidden strokeWidth={1.5} absoluteStrokeWidth />
          </TooltipTrigger>
          <TooltipPopup side="top">{gt("Usage")}</TooltipPopup>
        </Tooltip>
      </li>
    </>
  );
}

const SidebarUtilityMenu = memo(function SidebarUtilityMenu() {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebar();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleIssuesClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/issues", search: readIssueListPreferences() });
  };
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };

  const handleUsageClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  const handleBackClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };

  return (
    <SidebarMenu className="flex-row items-center">
      {isOnUtilityPage ? (
        <SidebarMenuItem className="min-w-0 flex-1">
          <SidebarMenuButton onClick={handleBackClick}>
            <ArrowLeftIcon />
            <span>
              <T>Back</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ) : (
        <>
          {LOCAL_CUSTOM_DESKTOP ? (
            <LocalSidebarSettingsMenu
              onSettings={handleSettingsClick}
              onAppearance={() => {
                closeMobileSidebar();
                void navigate({ to: "/settings/appearance" });
              }}
              onUsage={handleUsageClick}
            />
          ) : (
            <SidebarUtilityItem
              icon={<SettingsIcon />}
              label={gt("Settings")}
              onClick={handleSettingsClick}
            />
          )}
          {!LOCAL_CUSTOM_DESKTOP && pullRequestsSupported ? (
            <SidebarUtilityItem
              icon={<PullRequestGlyph.pullRequest />}
              label={gt("Pull requests")}
              onClick={handlePullRequestsClick}
            />
          ) : null}
          {!LOCAL_CUSTOM_DESKTOP && issuesSupported ? (
            <SidebarUtilityItem
              icon={<IssueGlyph.issue />}
              label={gt("Issues", { $context: "sidebar link to the list of issues" })}
              onClick={handleIssuesClick}
            />
          ) : null}
          {!LOCAL_CUSTOM_DESKTOP ? (
            <SidebarUtilityItem
              icon={<ChartNoAxesColumnIcon />}
              label={gt("Usage")}
              onClick={handleUsageClick}
            />
          ) : null}
        </>
      )}
      {!LOCAL_CUSTOM_DESKTOP && (
        <>
          <SidebarThreadUndoNotice />
          <SidebarUpdatePill />
        </>
      )}
    </SidebarMenu>
  );
});

export const SidebarChromeFooter = memo(function SidebarChromeFooter() {
  return LOCAL_CUSTOM_DESKTOP ? (
    <>
      <div className="shrink-0 px-2">
        <SidebarProviderUpdatePill />
        <SidebarUpdateArchitectureWarning />
      </div>
      <footer className="local-sidebar-footer">
        <SidebarUtilityMenu />
      </footer>
    </>
  ) : (
    <SidebarFooter>
      <SidebarProviderUpdatePill />
      <SidebarUpdateArchitectureWarning />
      <SidebarUtilityMenu />
    </SidebarFooter>
  );
});
