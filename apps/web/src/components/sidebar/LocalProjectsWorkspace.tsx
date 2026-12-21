import { desktopText } from "~/localCustomI18n";
import {
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import {
  findProjectByPath,
  inferProjectTitleFromPath,
} from "@t3tools/client-runtime/state/projects";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  ArrowLeftIcon,
  ArrowUpDownIcon,
  CheckIcon,
  CopyIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import { useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";

import { cn } from "~/lib/utils";
import { useIsZhLocale } from "../../localCustomI18n";
import { newProjectId } from "../../lib/utils";
import { readLocalApi } from "../../localApi";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useProjectGroupUpdate, useProjectPin } from "../../hooks/useProjectGroupUpdate";
import { useSidebarProjectGroups } from "../../hooks/useSidebarProjectGroups";
import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import {
  readProjects,
  useDelegatedUnderParent,
  useProjects,
  useQuietThreadShells,
  waitForProject,
} from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { projectEnvironment } from "../../state/projects";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { useUiStateStore } from "../../uiStateStore";
import { filterSidebarV2VisibleThreads, resolveSidebarThreadStatus } from "../Sidebar.logic";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SidebarInset } from "../ui/sidebar";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export type LocalProjectsSortMode = "activity" | "manual" | "name" | "sessions";
export type LocalProjectsFilterTab = "all" | "pinned" | "working" | "archived";

interface LocalProjectMeta {
  readonly description: string;
  readonly updatedAt: string;
}

const PROJECT_META_STORAGE_KEY = "t3:local-custom:project-metadata:v1";

function readStoredProjectMeta(): Record<string, LocalProjectMeta> {
  try {
    const raw = window.localStorage.getItem(PROJECT_META_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredProjectMeta(next: Record<string, LocalProjectMeta>) {
  try {
    window.localStorage.setItem(PROJECT_META_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

interface LocalProjectsWorkspaceState {
  readonly open: boolean;
  readonly selectedProjectKey: string | null;
  readonly createDialogOpen: boolean;
  readonly editingProjectKey: string | null;
  readonly metaByKey: Record<string, LocalProjectMeta>;
  readonly openWorkspace: (projectKey?: string | null) => void;
  readonly closeWorkspace: () => void;
  readonly toggleWorkspace: () => void;
  readonly selectProject: (projectKey: string | null) => void;
  readonly openCreateDialog: (editingProjectKey?: string | null) => void;
  readonly closeCreateDialog: () => void;
  readonly setProjectDescription: (keys: readonly string[], description: string) => void;
}

export const useLocalProjectsWorkspaceStore = create<LocalProjectsWorkspaceState>((set) => ({
  open: false,
  selectedProjectKey: null,
  createDialogOpen: false,
  editingProjectKey: null,
  metaByKey: typeof window !== "undefined" ? readStoredProjectMeta() : {},
  openWorkspace: (projectKey = null) => set({ open: true, selectedProjectKey: projectKey ?? null }),
  closeWorkspace: () => set({ open: false, selectedProjectKey: null }),
  toggleWorkspace: () =>
    set((state) =>
      state.open && state.selectedProjectKey === null
        ? { open: false, selectedProjectKey: null }
        : { open: true, selectedProjectKey: null },
    ),
  selectProject: (projectKey) => set({ open: true, selectedProjectKey: projectKey }),
  openCreateDialog: (editingProjectKey = null) =>
    set({ createDialogOpen: true, editingProjectKey }),
  closeCreateDialog: () => set({ createDialogOpen: false, editingProjectKey: null }),
  setProjectDescription: (keys, description) =>
    set((state) => {
      const trimmed = description.trim();
      const next = { ...state.metaByKey };
      const now = new Date().toISOString();
      for (const key of keys) {
        if (!key) continue;
        if (trimmed.length > 0) {
          next[key] = { description: trimmed, updatedAt: now };
        } else {
          delete next[key];
        }
      }
      writeStoredProjectMeta(next);
      return { metaByKey: next };
    }),
}));

function lookupProjectDescription(
  metaByKey: Record<string, LocalProjectMeta>,
  group: Pick<SidebarProjectSnapshot, "projectKey" | "workspaceRoot" | "id">,
): string {
  return (
    metaByKey[group.projectKey]?.description ??
    metaByKey[group.workspaceRoot]?.description ??
    metaByKey[group.id]?.description ??
    ""
  );
}

function formatCompactPath(workspaceRoot: string): string {
  return workspaceRoot.replace(/^\/Users\/[^/]+/, "~");
}

function formatRelativeActivity(isoTimestamp: string | null | undefined, isZh: boolean): string {
  if (!isoTimestamp) return "";
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return desktopText(isZh, "Just now");
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return isZh ? `${diffMin} 分钟前` : `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return isZh ? `${diffHours} 小时前` : `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return isZh ? `${diffDays} 天前` : `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return isZh ? `${diffMonths} 个月前` : `${diffMonths}mo ago`;
}

/** Claude Desktop Projects empty-state illustration (layout grid + hand placing tile). */
function ClaudeProjectsEmptyIllustration() {
  return (
    <svg
      aria-hidden
      width="58"
      height="58"
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-foreground"
    >
      {/* Top-left grid frame */}
      <rect x="10" y="10" width="14" height="14" rx="1.5" />
      <rect x="24" y="10" width="14" height="14" rx="1.5" />
      <rect x="10" y="24" width="14" height="14" rx="1.5" />
      {/* Offset tile being placed */}
      <rect x="28" y="26" width="13" height="12" rx="1.5" className="fill-background" />
      {/* Hand gesture placing the tile */}
      <path d="M35 34v11.5" />
      <path d="M35 34a2.5 2.5 0 0 1 5 0v7" />
      <path d="M40 36.5a2.5 2.5 0 0 1 5 0v5.5" />
      <path d="M45 38.5a2.5 2.5 0 0 1 5 0v7.5c0 5-3.5 8.5-8.5 8.5h-4.5c-3.5 0-6.5-2-8.2-5l-3.3-5.8a2.4 2.4 0 0 1 3.8-2.8l2.7 2.6" />
    </svg>
  );
}

export function LocalProjectsWorkspace({
  onOpenThread,
  onOpenProjectSettings,
}: {
  onOpenThread: (environmentId: SidebarProjectSnapshot["environmentId"], threadId: string) => void;
  onOpenProjectSettings: (group: SidebarProjectSnapshot) => void;
}) {
  const gt = useGT();
  const isZh = useIsZhLocale();
  const projectGroups = useSidebarProjectGroups();
  const threadShells = useQuietThreadShells();
  const { handleNewThread } = useHandleNewThread();
  const { canPinProjectGroup, toggleProjectGroupPin } = useProjectPin();
  const { updateProjectGroup } = useProjectGroupUpdate();
  const metaByKey = useLocalProjectsWorkspaceStore((state) => state.metaByKey);
  const selectedProjectKey = useLocalProjectsWorkspaceStore((state) => state.selectedProjectKey);
  const selectProject = useLocalProjectsWorkspaceStore((state) => state.selectProject);
  const closeWorkspace = useLocalProjectsWorkspaceStore((state) => state.closeWorkspace);
  const openCreateDialog = useLocalProjectsWorkspaceStore((state) => state.openCreateDialog);
  const setProjectDescription = useLocalProjectsWorkspaceStore(
    (state) => state.setProjectDescription,
  );
  const setSidebarProjectScopeKeys = useUiStateStore((state) => state.setSidebarProjectScopeKeys);
  const sidebarSortOrder = useClientSettings((settings) => settings.sidebarProjectSortOrder);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortMode, setSortMode] = useState<LocalProjectsSortMode>("manual");
  const [filterTab, setFilterTab] = useState<LocalProjectsFilterTab>("all");
  const [editingGoalInline, setEditingGoalInline] = useState(false);
  const [goalDraft, setGoalDraft] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const { copyToClipboard: copyPath } = useCopyToClipboard<{ path: string }>();

  const delegatedUnderParent = useDelegatedUnderParent();
  const visibleThreads = filterSidebarV2VisibleThreads(threadShells, null, delegatedUnderParent);

  const threadsByProjectKey = (() => {
    const map = new Map<string, typeof visibleThreads>();
    for (const group of projectGroups) {
      const memberSet = new Set(
        group.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
      );
      const matching = visibleThreads
        .filter((thread) => memberSet.has(`${thread.environmentId}:${thread.projectId}`))
        .sort((a, b) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt));
      map.set(group.projectKey, matching);
    }
    return map;
  })();

  const nonScratchGroups = projectGroups.filter((group) => !group.isScratch);

  const activeGroups = nonScratchGroups.filter((group) => !group.archived);
  const archivedGroups = nonScratchGroups.filter((group) => group.archived);

  const projectItems = (() => {
    const source = filterTab === "archived" ? archivedGroups : activeGroups;
    const enriched = source.map((group, manualIndex) => {
      const threads = threadsByProjectKey.get(group.projectKey) ?? [];
      const latestThread = threads[0] ?? null;
      const latestActivity = latestThread ? (latestThread.updatedAt ?? latestThread.createdAt) : "";
      const isWorking = threads.some((thread) => {
        const status = resolveSidebarThreadStatus(thread);
        return (
          status === "working" || status === "preparing" || thread.runtime?.status === "running"
        );
      });
      const description = lookupProjectDescription(metaByKey, group);
      return {
        group,
        threads,
        latestThread,
        latestActivity,
        isWorking,
        description,
        manualIndex,
      };
    });

    const filtered = enriched.filter((item) => {
      if (filterTab === "pinned" && !item.group.pinned) return false;
      if (filterTab === "working" && !item.isWorking) return false;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        item.group.displayName.toLowerCase().includes(q) ||
        item.group.workspaceRoot.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });

    return filtered.sort((a, b) => {
      if (sortMode === "name") {
        return a.group.displayName.localeCompare(b.group.displayName);
      }
      if (sortMode === "sessions") {
        if (b.threads.length !== a.threads.length) return b.threads.length - a.threads.length;
        return a.group.displayName.localeCompare(b.group.displayName);
      }
      if (sortMode === "activity") {
        if (a.latestActivity !== b.latestActivity) {
          return b.latestActivity.localeCompare(a.latestActivity);
        }
        return a.manualIndex - b.manualIndex;
      }
      // manual / pinned
      if (sidebarSortOrder !== "manual" && a.group.pinned !== b.group.pinned) {
        return a.group.pinned ? -1 : 1;
      }
      return a.manualIndex - b.manualIndex;
    });
  })();

  const selectedProjectItem = (() => {
    if (!selectedProjectKey) return null;
    const group = nonScratchGroups.find((g) => g.projectKey === selectedProjectKey);
    if (!group) return null;
    const threads = threadsByProjectKey.get(group.projectKey) ?? [];
    const description = lookupProjectDescription(metaByKey, group);
    const isWorking = threads.some((thread) => {
      const status = resolveSidebarThreadStatus(thread);
      return status === "working" || status === "preparing" || thread.runtime?.status === "running";
    });
    return { group, threads, description, isWorking };
  })();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribe to workspace escape shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !useLocalProjectsWorkspaceStore.getState().createDialogOpen) {
        if (searchOpen && searchQuery.length > 0) {
          setSearchQuery("");
          return;
        }
        if (selectedProjectKey !== null) {
          selectProject(null);
          return;
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchOpen, searchQuery, selectProject, selectedProjectKey]);

  const handleStartNewThreadInProject = (group: SidebarProjectSnapshot) => {
    closeWorkspace();
    void handleNewThread(scopeProjectRef(group.environmentId, group.id));
  };

  const handleFilterInSidebar = (group: SidebarProjectSnapshot) => {
    setSidebarProjectScopeKeys([group.projectKey]);
  };

  if (selectedProjectItem) {
    const { group, threads, description, isWorking } = selectedProjectItem;
    return (
      <SidebarInset className="flex h-dvh min-w-0 flex-1 flex-col overflow-hidden">
        <div className="drag-region h-[var(--workspace-topbar-height)] shrink-0" />
        <div className="mx-auto flex min-h-0 w-full max-w-[920px] flex-1 flex-col px-10 pt-2 pb-10">
          <div className="mb-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setEditingGoalInline(false);
                selectProject(null);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-sm text-desktop-text-secondary transition-colors hover:bg-desktop-hover-bg hover:text-desktop-text"
            >
              <ArrowLeftIcon className="size-3.5" strokeWidth={1.5} />
              <span>{gt("All projects")}</span>
            </button>
            <div className="flex items-center gap-2">
              {canPinProjectGroup(group) ? (
                <button
                  type="button"
                  onClick={() => toggleProjectGroupPin(group)}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-desktop-hover-bg px-3 text-sm text-desktop-text transition-colors hover:bg-desktop-active-bg"
                >
                  {group.pinned ? (
                    <>
                      <PinOffIcon className="size-3.5" strokeWidth={1.5} />
                      <span>{gt("Unpin")}</span>
                    </>
                  ) : (
                    <>
                      <PinIcon className="size-3.5" strokeWidth={1.5} />
                      <span>{gt("Pin")}</span>
                    </>
                  )}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => openCreateDialog(group.projectKey)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-desktop-hover-bg px-3 text-sm text-desktop-text transition-colors hover:bg-desktop-active-bg"
              >
                <SquarePenIcon className="size-3.5" strokeWidth={1.5} />
                <span>{desktopText(isZh, "Edit project")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  closeWorkspace();
                  onOpenProjectSettings(group);
                }}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-desktop-hover-bg px-3 text-sm text-desktop-text transition-colors hover:bg-desktop-active-bg"
              >
                <SettingsIcon className="size-3.5" strokeWidth={1.5} />
                <span>{gt("Project settings")}</span>
              </button>
              <button
                type="button"
                onClick={() => handleStartNewThreadInProject(group)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-sm font-medium text-white transition-colors hover:opacity-90 dark:bg-foreground dark:text-background dark:hover:bg-white"
              >
                <PlusIcon className="size-3.5" strokeWidth={1.75} />
                <span>{gt("New thread")}</span>
              </button>
            </div>
          </div>

          <div className="mb-5 flex flex-col gap-1.5">
            <div className="flex items-center gap-2.5">
              <h1 className="font-serif text-2xl font-normal tracking-tight text-desktop-text">
                {group.displayName}
              </h1>
              {isWorking ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-desktop-accent/15 px-2.5 py-0.5 text-xs font-medium text-desktop-accent">
                  <span className="size-1.5 rounded-full bg-desktop-accent" />
                  {gt("Working")}
                </span>
              ) : null}
              {group.pinned ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-desktop-hover-bg px-2 py-0.5 text-2xs text-desktop-text-secondary">
                  <PinIcon className="size-3" strokeWidth={1.5} />
                  {gt("Pinned")}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2 text-xs text-desktop-text-tertiary">
              <FolderOpenIcon className="size-3.5 shrink-0" strokeWidth={1.5} />
              <span className="truncate font-mono">{formatCompactPath(group.workspaceRoot)}</span>
              <button
                type="button"
                onClick={() => copyPath(group.workspaceRoot, { path: group.workspaceRoot })}
                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs text-desktop-text-secondary transition-colors hover:bg-desktop-hover-bg hover:text-desktop-text"
              >
                <CopyIcon className="size-3" strokeWidth={1.5} />
                <span>{gt("Copy path")}</span>
              </button>
            </div>
          </div>

          {/* Project goal / custom instructions section */}
          <div className="mb-6 rounded-xl border border-black/8 bg-white p-4 dark:border-white/7 dark:bg-muted">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-desktop-text-secondary">
                {desktopText(isZh, "What are you trying to achieve?")}
              </span>
              {!editingGoalInline ? (
                <button
                  type="button"
                  onClick={() => {
                    setGoalDraft(description);
                    setEditingGoalInline(true);
                  }}
                  className="cursor-pointer rounded px-2 py-0.5 text-xs text-desktop-text-secondary transition-colors hover:bg-desktop-hover-bg hover:text-desktop-text"
                >
                  {description ? gt("Edit") : desktopText(isZh, "Add goal")}
                </button>
              ) : null}
            </div>
            {editingGoalInline ? (
              <div className="flex flex-col gap-2.5">
                <textarea
                  value={goalDraft}
                  onChange={(event) => setGoalDraft(event.currentTarget.value)}
                  placeholder={desktopText(isZh, "Describe your project, goals, subject, etc...")}
                  rows={3}
                  className="w-full resize-y rounded-lg border border-black/12 bg-white px-3 py-2 text-sm leading-normal text-desktop-text placeholder:text-desktop-text-tertiary outline-none focus:border-ring dark:border-white/12 dark:bg-background"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingGoalInline(false)}
                    className="h-7 cursor-pointer rounded-md bg-desktop-hover-bg px-3 text-xs text-desktop-text hover:bg-desktop-active-bg"
                  >
                    {gt("Cancel")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectDescription(
                        [group.projectKey, group.workspaceRoot, group.id],
                        goalDraft,
                      );
                      setEditingGoalInline(false);
                    }}
                    className="h-7 cursor-pointer rounded-md bg-foreground px-3 text-xs font-medium text-white hover:opacity-90 dark:bg-foreground dark:text-background dark:hover:bg-white"
                  >
                    {gt("Save")}
                  </button>
                </div>
              </div>
            ) : description ? (
              <p className="whitespace-pre-wrap text-sm leading-normal text-desktop-text">
                {description}
              </p>
            ) : (
              <p className="text-sm text-desktop-text-tertiary">
                {desktopText(
                  isZh,
                  "Describe your project, goals, subject, or conventions to keep context organized.",
                )}
              </p>
            )}
          </div>

          {/* Threads list in this project */}
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm font-medium text-desktop-text-secondary">
              {gt("Recent sessions")} ({threads.length})
            </h2>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {threads.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-black/10 py-12 text-center dark:border-white/8">
                <p className="mb-3 text-sm text-desktop-text-tertiary">
                  {desktopText(isZh, "No sessions in {value} yet.", group.displayName)}
                </p>
                <button
                  type="button"
                  onClick={() => handleStartNewThreadInProject(group)}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-desktop-hover-bg px-3.5 text-sm font-medium text-desktop-text transition-colors hover:bg-desktop-active-bg"
                >
                  <PlusIcon className="size-3.5" strokeWidth={1.5} />
                  <span>{gt("New thread")}</span>
                </button>
              </div>
            ) : (
              <ul className="flex flex-col gap-1">
                {threads.map((thread) => {
                  const status = resolveSidebarThreadStatus(thread);
                  const working =
                    status === "working" ||
                    status === "preparing" ||
                    thread.runtime?.status === "running";
                  const threadKey = scopedThreadKey(
                    scopeThreadRef(thread.environmentId, thread.id),
                  );
                  return (
                    <li key={threadKey}>
                      <button
                        type="button"
                        onClick={() => {
                          closeWorkspace();
                          onOpenThread(thread.environmentId, thread.id);
                        }}
                        className="flex h-10 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left transition-colors duration-120 hover:bg-desktop-hover-bg"
                      >
                        <span
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            working
                              ? "bg-desktop-accent"
                              : "border border-desktop-lead-dot bg-transparent",
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate text-sm text-desktop-text">
                          {thread.title}
                        </span>
                        {thread.branch ? (
                          <span className="max-w-[180px] truncate rounded bg-desktop-hover-bg px-2 py-0.5 font-mono text-xs text-desktop-text-tertiary">
                            {thread.branch}
                          </span>
                        ) : null}
                        <span className="shrink-0 text-xs tabular-nums text-desktop-text-tertiary">
                          {formatRelativeActivity(thread.updatedAt ?? thread.createdAt, isZh)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </SidebarInset>
    );
  }

  const hasAnyProjects = activeGroups.length > 0 || archivedGroups.length > 0;

  return (
    <SidebarInset className="flex h-dvh min-w-0 flex-1 flex-col overflow-hidden">
      <div className="drag-region h-[var(--workspace-topbar-height)] shrink-0" />
      <div className="mx-auto flex min-h-0 w-full max-w-[960px] flex-1 flex-col px-10 pt-4 pb-10">
        {/* Claude Code Projects Header */}
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-serif text-3xl font-normal tracking-tight text-desktop-text">
            {gt("Projects")}
          </h1>
          <div className="flex items-center gap-2">
            {searchOpen || searchQuery.length > 0 ? (
              <div className="flex h-8 w-56 items-center gap-2 rounded-lg border border-black/12 bg-white px-2.5 text-sm text-desktop-text focus-within:border-ring dark:border-white/12 dark:bg-muted">
                <SearchIcon
                  className="size-3.5 shrink-0 text-desktop-text-tertiary"
                  strokeWidth={1.5}
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.currentTarget.value)}
                  placeholder={gt("Search projects...")}
                  className="min-w-0 flex-1 bg-transparent text-sm text-desktop-text placeholder:text-desktop-text-tertiary outline-none"
                />
                <button
                  type="button"
                  aria-label={gt("Clear search")}
                  onClick={() => {
                    setSearchQuery("");
                    setSearchOpen(false);
                  }}
                  className="cursor-pointer text-desktop-text-tertiary hover:text-desktop-text"
                >
                  <XIcon className="size-3.5" strokeWidth={1.5} />
                </button>
              </div>
            ) : (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={gt("Search projects")}
                      onClick={() => {
                        setSearchOpen(true);
                        requestAnimationFrame(() => searchInputRef.current?.focus());
                      }}
                      className="grid size-8 cursor-pointer place-items-center rounded-lg text-desktop-text-secondary transition-colors duration-120 hover:bg-desktop-hover-bg hover:text-desktop-text"
                    />
                  }
                >
                  <SearchIcon className="size-4" strokeWidth={1.5} />
                </TooltipTrigger>
                <TooltipPopup side="bottom">{gt("Search projects")}</TooltipPopup>
              </Tooltip>
            )}

            <Menu>
              <MenuTrigger
                render={
                  <button
                    type="button"
                    aria-label={desktopText(isZh, "Sort projects")}
                    className="grid size-8 cursor-pointer place-items-center rounded-lg text-desktop-text-secondary transition-colors duration-120 hover:bg-desktop-hover-bg hover:text-desktop-text"
                  />
                }
              >
                <ArrowUpDownIcon className="size-4" strokeWidth={1.5} />
              </MenuTrigger>
              <MenuPopup align="end" width="content">
                {(
                  [
                    { value: "manual", label: desktopText(isZh, "Pinned & manual") },
                    { value: "activity", label: desktopText(isZh, "Recent activity") },
                    { value: "name", label: desktopText(isZh, "Name (A–Z)") },
                    { value: "sessions", label: desktopText(isZh, "Session count") },
                  ] as const
                ).map((item) => (
                  <MenuItem
                    key={item.value}
                    onClick={() => {
                      setSortMode(item.value);
                      if (item.value === "activity") {
                        void updateClientSettings({ sidebarProjectSortOrder: "updated_at" });
                      } else if (item.value === "manual") {
                        void updateClientSettings({ sidebarProjectSortOrder: "manual" });
                      }
                    }}
                  >
                    <CheckIcon
                      className={cn(
                        "size-3.5 shrink-0",
                        sortMode === item.value ? "opacity-100" : "opacity-0",
                      )}
                      strokeWidth={1.5}
                    />
                    <span>{item.label}</span>
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>

            <button
              type="button"
              data-local-new-project-btn
              onClick={() => openCreateDialog(null)}
              className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg bg-foreground px-3.5 text-sm font-medium text-white transition-colors duration-120 hover:opacity-90 dark:bg-foreground dark:text-background dark:hover:bg-white"
            >
              {gt("New project")}
            </button>
          </div>
        </div>

        {!hasAnyProjects ? (
          /* Claude Code Empty State (exact match with Screenshot 2) */
          <div className="flex flex-1 flex-col items-center justify-center pb-12 text-center">
            <div className="mb-4">
              <ClaudeProjectsEmptyIllustration />
            </div>
            <h2 className="mb-1.5 text-base font-medium text-desktop-text">
              {desktopText(isZh, "Looking to start a project?")}
            </h2>
            <p className="mb-5 max-w-[310px] text-sm leading-normal text-desktop-text-tertiary">
              {desktopText(
                isZh,
                "Upload materials, set custom instructions, and organize conversations in one space.",
              )}
            </p>
            <button
              type="button"
              onClick={() => openCreateDialog(null)}
              className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg bg-desktop-hover-bg px-3.5 text-sm font-medium text-desktop-text transition-colors duration-120 hover:bg-desktop-active-bg"
            >
              {gt("New project")}
            </button>
          </div>
        ) : (
          <>
            {/* Filter pills */}
            <div className="mt-5 mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: "all", label: gt("All projects"), count: activeGroups.length },
                    {
                      id: "pinned",
                      label: gt("Pinned", { $context: "sidebar section" }),
                      count: activeGroups.filter((g) => g.pinned).length,
                    },
                    {
                      id: "working",
                      label: gt("Working"),
                      count: activeGroups.filter((g) =>
                        (threadsByProjectKey.get(g.projectKey) ?? []).some((t) => {
                          const s = resolveSidebarThreadStatus(t);
                          return (
                            s === "working" || s === "preparing" || t.runtime?.status === "running"
                          );
                        }),
                      ).length,
                    },
                    ...(archivedGroups.length > 0
                      ? [
                          {
                            id: "archived" as const,
                            label: desktopText(isZh, "Archived"),
                            count: archivedGroups.length,
                          },
                        ]
                      : []),
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={cn(
                      "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors duration-120",
                      filterTab === tab.id
                        ? "bg-desktop-active-bg text-desktop-text"
                        : "text-desktop-text-tertiary hover:bg-desktop-hover-bg hover:text-desktop-text",
                    )}
                  >
                    <span>{tab.label}</span>
                    <span className="rounded-full bg-desktop-count-bg px-1.5 py-px text-2xs tabular-nums text-desktop-count-text">
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {projectItems.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center pb-12 text-center">
                <div className="mb-4">
                  <ClaudeProjectsEmptyIllustration />
                </div>
                <h2 className="mb-1.5 text-base font-medium text-desktop-text">
                  {searchQuery.trim().length > 0
                    ? desktopText(isZh, "No matching projects")
                    : desktopText(isZh, "Looking to start a project?")}
                </h2>
                <p className="mb-5 max-w-[310px] text-sm leading-normal text-desktop-text-tertiary">
                  {searchQuery.trim().length > 0
                    ? desktopText(isZh, "Try a different search term or create a new project.")
                    : desktopText(
                        isZh,
                        "Upload materials, set custom instructions, and organize conversations in one space.",
                      )}
                </p>
                <button
                  type="button"
                  onClick={() => openCreateDialog(null)}
                  className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg bg-desktop-hover-bg px-3.5 text-sm font-medium text-desktop-text transition-colors duration-120 hover:bg-desktop-active-bg"
                >
                  {gt("New project")}
                </button>
              </div>
            ) : (
              <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-1 gap-3 overflow-y-auto pr-1 pb-8 md:grid-cols-2">
                {projectItems.map(
                  ({ group, threads, latestThread, latestActivity, isWorking, description }) => (
                    <div
                      key={group.projectKey}
                      role="button"
                      tabIndex={0}
                      onClick={() => selectProject(group.projectKey)}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          selectProject(group.projectKey);
                        }
                      }}
                      className="group/card relative flex cursor-pointer flex-col justify-between rounded-xl border border-black/8 bg-white p-4 text-left outline-none transition-colors duration-120 hover:border-black/16 hover:bg-muted focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring dark:border-white/7 dark:bg-muted dark:hover:border-white/14 dark:hover:bg-muted"
                    >
                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <FolderIcon
                              className="size-4 shrink-0 text-desktop-icon-muted"
                              strokeWidth={1.5}
                            />
                            <span className="truncate text-sm font-medium text-desktop-text">
                              {group.displayName}
                            </span>
                            {isWorking ? (
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <span className="size-1.5 shrink-0 rounded-full bg-desktop-accent" />
                                  }
                                />
                                <TooltipPopup>{gt("Working")}</TooltipPopup>
                              </Tooltip>
                            ) : null}
                            {group.pinned ? (
                              <PinIcon
                                className="size-3 shrink-0 text-desktop-text-tertiary"
                                strokeWidth={1.5}
                              />
                            ) : null}
                          </div>

                          {/* Card quick actions */}
                          <div
                            className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-120 group-hover/card:opacity-100 group-focus-within/card:opacity-100"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <button
                                    type="button"
                                    aria-label={gt("New thread in {project}", {
                                      project: group.displayName,
                                    })}
                                    onClick={() => handleStartNewThreadInProject(group)}
                                    className="grid size-6 cursor-pointer place-items-center rounded-md text-desktop-icon-muted transition-colors hover:bg-desktop-control-hover-bg hover:text-desktop-text"
                                  />
                                }
                              >
                                <PlusIcon className="size-3.5" strokeWidth={1.5} />
                              </TooltipTrigger>
                              <TooltipPopup side="top">
                                {gt("New thread in {project}", { project: group.displayName })}
                              </TooltipPopup>
                            </Tooltip>

                            {canPinProjectGroup(group) ? (
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <button
                                      type="button"
                                      aria-label={
                                        group.pinned ? gt("Unpin project") : gt("Pin project")
                                      }
                                      onClick={() => toggleProjectGroupPin(group)}
                                      className="grid size-6 cursor-pointer place-items-center rounded-md text-desktop-icon-muted transition-colors hover:bg-desktop-control-hover-bg hover:text-desktop-text"
                                    />
                                  }
                                >
                                  {group.pinned ? (
                                    <PinOffIcon className="size-3.5" strokeWidth={1.5} />
                                  ) : (
                                    <PinIcon className="size-3.5" strokeWidth={1.5} />
                                  )}
                                </TooltipTrigger>
                                <TooltipPopup side="top">
                                  {group.pinned ? gt("Unpin project") : gt("Pin project")}
                                </TooltipPopup>
                              </Tooltip>
                            ) : null}

                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <button
                                    type="button"
                                    aria-label={desktopText(isZh, "Edit project")}
                                    onClick={() => openCreateDialog(group.projectKey)}
                                    className="grid size-6 cursor-pointer place-items-center rounded-md text-desktop-icon-muted transition-colors hover:bg-desktop-control-hover-bg hover:text-desktop-text"
                                  />
                                }
                              >
                                <SquarePenIcon className="size-3.5" strokeWidth={1.5} />
                              </TooltipTrigger>
                              <TooltipPopup side="top">
                                {desktopText(isZh, "Edit project")}
                              </TooltipPopup>
                            </Tooltip>

                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <button
                                    type="button"
                                    aria-label={gt("Project settings")}
                                    onClick={() => {
                                      closeWorkspace();
                                      onOpenProjectSettings(group);
                                    }}
                                    className="grid size-6 cursor-pointer place-items-center rounded-md text-desktop-icon-muted transition-colors hover:bg-desktop-control-hover-bg hover:text-desktop-text"
                                  />
                                }
                              >
                                <SettingsIcon className="size-3.5" strokeWidth={1.5} />
                              </TooltipTrigger>
                              <TooltipPopup side="top">{gt("Project settings")}</TooltipPopup>
                            </Tooltip>

                            {group.archived ? (
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <button
                                      type="button"
                                      aria-label={desktopText(isZh, "Restore project")}
                                      onClick={() =>
                                        void updateProjectGroup(
                                          group.memberProjects,
                                          { archived: false },
                                          desktopText(isZh, "Failed to unarchive project"),
                                        )
                                      }
                                      className="rounded-md bg-desktop-hover-bg px-2 py-0.5 text-2xs text-desktop-text hover:bg-desktop-active-bg"
                                    />
                                  }
                                >
                                  {desktopText(isZh, "Restore")}
                                </TooltipTrigger>
                                <TooltipPopup side="top">
                                  {desktopText(isZh, "Unarchive project")}
                                </TooltipPopup>
                              </Tooltip>
                            ) : null}
                          </div>
                        </div>

                        {description ? (
                          <p className="mb-2 line-clamp-2 text-sm leading-normal text-desktop-text-secondary">
                            {description}
                          </p>
                        ) : null}

                        <div className="truncate font-mono text-xs text-desktop-text-tertiary">
                          {formatCompactPath(group.workspaceRoot)}
                        </div>
                      </div>

                      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-black/6 pt-2.5 text-xs text-desktop-text-tertiary dark:border-white/6">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 tabular-nums">
                            {threads.length +
                              (threads.length === 1
                                ? desktopText(isZh, " session")
                                : desktopText(isZh, " sessions"))}
                          </span>
                          {latestThread ? (
                            <>
                              <span>·</span>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  closeWorkspace();
                                  onOpenThread(latestThread.environmentId, latestThread.id);
                                }}
                                className="truncate text-desktop-text-secondary hover:text-desktop-text hover:underline"
                              >
                                {latestThread.title}
                              </button>
                            </>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {latestActivity ? (
                            <span className="tabular-nums">
                              {formatRelativeActivity(latestActivity, isZh)}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              handleFilterInSidebar(group);
                            }}
                            className="hidden cursor-pointer rounded bg-desktop-hover-bg px-1.5 py-0.5 text-2xs text-desktop-text-secondary hover:bg-desktop-active-bg hover:text-desktop-text group-hover/card:inline-block"
                          >
                            {desktopText(isZh, "Filter")}
                          </button>
                        </div>
                      </div>
                    </div>
                  ),
                )}
              </div>
            )}
          </>
        )}
      </div>
    </SidebarInset>
  );
}

/**
 * Claude Code Desktop "Create a project" modal dialog (exact match with Screenshot 3).
 */
export function LocalCreateProjectDialogHost() {
  const createDialogOpen = useLocalProjectsWorkspaceStore((state) => state.createDialogOpen);
  const editingProjectKey = useLocalProjectsWorkspaceStore((state) => state.editingProjectKey);
  if (!createDialogOpen) return null;
  return (
    <LocalCreateProjectDialog
      key={editingProjectKey ?? "new"}
      editingProjectKey={editingProjectKey}
    />
  );
}

function LocalCreateProjectDialog({ editingProjectKey }: { editingProjectKey: string | null }) {
  const gt = useGT();
  const isZh = useIsZhLocale();
  const projectGroups = useSidebarProjectGroups();
  const projects = useProjects();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const createNewProject = useAtomCommand(projectEnvironment.createNew, { reportFailure: false });
  const updateProject = useOrchestrationCommand(projectEnvironment.update, {
    reportFailure: false,
  });
  const { updateProjectGroup } = useProjectGroupUpdate();
  const metaByKey = useLocalProjectsWorkspaceStore((state) => state.metaByKey);
  const closeCreateDialog = useLocalProjectsWorkspaceStore((state) => state.closeCreateDialog);
  const selectProject = useLocalProjectsWorkspaceStore((state) => state.selectProject);
  const setProjectDescription = useLocalProjectsWorkspaceStore(
    (state) => state.setProjectDescription,
  );

  const editingGroup = editingProjectKey
    ? (projectGroups.find((group) => group.projectKey === editingProjectKey) ?? null)
    : null;

  const [name, setName] = useState(() => editingGroup?.displayName ?? "");
  const [description, setDescription] = useState(() =>
    editingGroup ? lookupProjectDescription(metaByKey, editingGroup) : "",
  );
  const [folderPath, setFolderPath] = useState<string | null>(
    () => editingGroup?.workspaceRoot ?? null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [pickingFolder, setPickingFolder] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focus the project input after the dialog mounts
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      nameInputRef.current?.focus();
      if (editingGroup) nameInputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [editingGroup]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- intercept Escape while the edit dialog is open
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        event.preventDefault();
        event.stopPropagation();
        closeCreateDialog();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [closeCreateDialog, submitting]);

  const handlePickFolder = async () => {
    if (pickingFolder || submitting) return;
    const api = readLocalApi();
    if (!api) return;
    setPickingFolder(true);
    try {
      const picked = await api.dialogs.pickFolder(
        folderPath ? { initialPath: folderPath } : undefined,
      );
      if (picked) {
        setFolderPath(picked);
        if (name.trim().length === 0) {
          setName(inferProjectTitleFromPath(picked));
        }
      }
    } catch {
      // User cancelled or picker failed
    }
    setPickingFolder(false);
  };

  const canSubmit =
    !submitting &&
    primaryEnvironmentId !== null &&
    (name.trim().length > 0 || (folderPath !== null && folderPath.trim().length > 0));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit || !primaryEnvironmentId) return;
    const trimmedName =
      name.trim() || (folderPath ? inferProjectTitleFromPath(folderPath) : "New project");
    setSubmitting(true);
    const submit = async () => {
      // Editing an existing project
      if (editingGroup) {
        if (trimmedName !== editingGroup.displayName) {
          const res = await updateProjectGroup(
            editingGroup.memberProjects,
            { title: trimmedName },
            gt("Failed to rename project"),
          );
          if (res._tag === "Failure") {
            setSubmitting(false);
            return;
          }
        }
        setProjectDescription(
          [editingGroup.projectKey, editingGroup.workspaceRoot, editingGroup.id],
          description,
        );
        closeCreateDialog();
        return;
      }

      // Creating a project with a chosen local folder
      if (folderPath && folderPath.trim().length > 0) {
        const cleanPath = folderPath.trim();
        const existing = findProjectByPath(
          readProjects().filter((p) => p.environmentId === primaryEnvironmentId),
          cleanPath,
        );
        if (existing) {
          await updateProject({
            environmentId: primaryEnvironmentId,
            input: {
              projectId: existing.id,
              title: trimmedName,
              ...(existing.archivedAt != null ? { archived: false } : {}),
            },
          });
          setProjectDescription(
            [`${primaryEnvironmentId}:${existing.id}`, cleanPath, existing.id],
            description,
          );
          toastManager.add(
            stackedThreadToast({
              type: "success",
              title: gt("Created {name}", { name: trimmedName }),
              description: cleanPath,
            }),
          );
          closeCreateDialog();
          return;
        }

        const projectId = newProjectId();
        const result = await createProject({
          environmentId: primaryEnvironmentId,
          input: {
            projectId,
            title: trimmedName,
            workspaceRoot: cleanPath,
            createWorkspaceRootIfMissing: true,
            defaultModelSelection: null,
          },
        });
        if (result._tag === "Failure") {
          if (!isAtomCommandInterrupted(result)) {
            const err = squashAtomCommandFailure(result);
            toastManager.add(
              stackedThreadToast({
                type: "error",
                title: gt("Could not create the project"),
                description: err instanceof Error ? err.message : gt("An error occurred."),
              }),
            );
          }
          setSubmitting(false);
          return;
        }
        await waitForProject(scopeProjectRef(primaryEnvironmentId, projectId)).catch(() => null);
        setProjectDescription(
          [`${primaryEnvironmentId}:${projectId}`, cleanPath, projectId],
          description,
        );
        toastManager.add(
          stackedThreadToast({
            type: "success",
            title: gt("Created {name}", { name: trimmedName }),
            description: cleanPath,
          }),
        );
        closeCreateDialog();
        return;
      }

      // Creating a new project by name without a pre-selected folder
      const result = await createNewProject({
        environmentId: primaryEnvironmentId,
        input: { name: trimmedName },
      });
      if (result._tag === "Failure") {
        if (!isAtomCommandInterrupted(result)) {
          const err = squashAtomCommandFailure(result);
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt("Could not create the project"),
              description: err instanceof Error ? err.message : gt("An error occurred."),
            }),
          );
        }
        setSubmitting(false);
        return;
      }

      const { projectId, workspaceRoot } = result.value;
      await waitForProject(scopeProjectRef(primaryEnvironmentId, projectId)).catch(() => null);
      const created = projects.find(
        (p) => p.environmentId === primaryEnvironmentId && p.id === projectId,
      );
      if (created && created.title !== trimmedName) {
        await updateProject({
          environmentId: primaryEnvironmentId,
          input: { projectId, title: trimmedName },
        });
      }
      setProjectDescription(
        [`${primaryEnvironmentId}:${projectId}`, workspaceRoot, projectId],
        description,
      );
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title: gt("Created {name}", { name: trimmedName }),
          description: workspaceRoot,
        }),
      );
      closeCreateDialog();
      selectProject(null);
    };
    await submit().finally(() => setSubmitting(false));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="local-create-project-title"
      data-local-create-project-dialog
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          closeCreateDialog();
        }
      }}
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="w-[480px] max-w-full rounded-2xl border border-black/10 bg-white p-6 text-foreground shadow-xl dark:border-white/10 dark:bg-popover dark:text-foreground dark:shadow-2xl"
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 id="local-create-project-title" className="text-base font-semibold text-desktop-text">
            {editingGroup
              ? desktopText(isZh, "Edit project")
              : desktopText(isZh, "Create a project")}
          </h2>
          <button
            type="button"
            aria-label={gt("Close")}
            onClick={closeCreateDialog}
            className="grid size-7 cursor-pointer place-items-center rounded-md text-desktop-text-secondary transition-colors hover:bg-desktop-hover-bg hover:text-desktop-text"
          >
            <XIcon className="size-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="mb-4">
          <label
            htmlFor="local-project-name-input"
            className="mb-2 block text-sm font-normal text-desktop-text-secondary"
          >
            {desktopText(isZh, "What are you working on?")}
          </label>
          <input
            ref={nameInputRef}
            id="local-project-name-input"
            type="text"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            placeholder={desktopText(isZh, "Name your project")}
            className="h-[38px] w-full rounded-lg border border-black/14 bg-white px-3 text-sm text-desktop-text placeholder:text-desktop-text-tertiary outline-none transition-colors focus:border-ring focus:ring-inset focus:ring-1 focus:ring-ring dark:border-white/12 dark:bg-muted"
          />
        </div>

        <div className="mb-3.5">
          <label
            htmlFor="local-project-goal-input"
            className="mb-2 block text-sm font-normal text-desktop-text-secondary"
          >
            {desktopText(isZh, "What are you trying to achieve?")}
          </label>
          <textarea
            id="local-project-goal-input"
            value={description}
            onChange={(event) => setDescription(event.currentTarget.value)}
            placeholder={desktopText(isZh, "Describe your project, goals, subject, etc...")}
            rows={3}
            className="min-h-[96px] w-full resize-y rounded-lg border border-black/12 bg-white px-3 py-2.5 text-sm leading-normal text-desktop-text placeholder:text-desktop-text-tertiary outline-none transition-colors focus:border-ring focus:ring-inset focus:ring-1 focus:ring-ring dark:border-white/8 dark:bg-accent"
          />
        </div>

        {!editingGroup ? (
          <div className="mb-6 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePickFolder()}
              disabled={pickingFolder || submitting}
              className="inline-flex cursor-pointer items-center gap-2 rounded-md py-1 pr-2 text-sm text-desktop-text-secondary transition-colors hover:text-desktop-text"
            >
              <FolderPlusIcon className="size-4 text-desktop-icon-muted" strokeWidth={1.5} />
              <span>
                {folderPath ? formatCompactPath(folderPath) : desktopText(isZh, "Use a folder")}
              </span>
            </button>
            {folderPath ? (
              <button
                type="button"
                aria-label={desktopText(isZh, "Clear folder")}
                onClick={() => setFolderPath(null)}
                className="grid size-5 cursor-pointer place-items-center rounded text-desktop-text-tertiary hover:bg-desktop-hover-bg hover:text-desktop-text"
              >
                <XIcon className="size-3.5" strokeWidth={1.5} />
              </button>
            ) : null}
          </div>
        ) : (
          <div className="mb-6 flex items-center gap-2 font-mono text-xs text-desktop-text-tertiary">
            <FolderIcon className="size-3.5 shrink-0" strokeWidth={1.5} />
            <span className="truncate">{formatCompactPath(editingGroup.workspaceRoot)}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={closeCreateDialog}
            disabled={submitting}
            className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md bg-desktop-hover-bg px-3.5 text-sm font-medium text-desktop-text transition-colors hover:bg-desktop-active-bg"
          >
            {desktopText(isZh, "Cancel")}
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md bg-foreground px-3.5 text-sm font-medium text-white transition-colors hover:opacity-90 disabled:cursor-default disabled:opacity-45 dark:bg-foreground dark:text-background dark:hover:bg-white"
          >
            {editingGroup ? gt("Save") : desktopText(isZh, "Create project")}
          </button>
        </div>
      </form>
    </div>
  );
}
