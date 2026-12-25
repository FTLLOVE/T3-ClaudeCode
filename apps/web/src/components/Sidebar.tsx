import { desktopText, useIsZhLocale } from "../localCustomI18n";
import { getDocumentActivity, subscribeDocumentActivity } from "../lib/documentActivity";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { msg, T, useGT, useMessages } from "gt-react";
import { m } from "../i18n/messages";
import { attachSidebarTree } from "../lib/sidebarTree";
import { keepSidebarFocusOnThreadNavigation } from "../lib/terminalFocus";
import { isEditableFocused } from "../lib/editableFocus";
import { type EnvironmentId, type ScopedProjectRef } from "@t3tools/contracts";
import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import {
  dropThreadContext,
  endThreadContextDrag,
  moveThreadContextDrag as moveThreadContextDragGhost,
} from "./chat/threadContextDrag";
import { discardComposerDraft } from "../lib/discardComposerDraft";
import { requestCustomSnooze } from "./CustomSnoozeDialog";
import { useAtomValue } from "@effect/atom-react";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import * as Schema from "effect/Schema";
import {
  DndContext,
  useSensor,
  useSensors,
  type AutoScrollOptions,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Modifier,
} from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { restrictToFirstScrollableAncestor, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  canSnooze,
  effectiveSnoozed,
  threadWokeAt,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  asLaunchingThread,
  createInboxReturnTracker,
  isThreadWorking,
} from "@t3tools/client-runtime/state/thread-inbox";
import { sortSettledThreads } from "@t3tools/client-runtime/state/thread-sort";
import {
  nextShownOrder,
  threadSearchMatchKey,
  threadSearchSubject,
  type ShownOrder,
} from "@t3tools/client-runtime/state/thread-search";
import { foldSearchQuery, rankMessageMatches } from "@t3tools/shared/paletteSearch";
import { findForMessageMatch, openThreadFindOnQuery } from "./chat/threadFindStore";
import {
  threadRuntimeCanArchive,
  threadRuntimeIsActive,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  parseScopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  type ContextMenuSource,
  ProjectId,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import {
  isShownUnderParent,
  resolveListedAncestorThreadRef,
  type OlderSettledScope,
} from "@t3tools/client-runtime/state/threads";

import {
  CheckIcon,
  ChevronDownIcon,
  EllipsisIcon,
  FolderIcon,
  ListFilterIcon,
  PlusIcon,
  SettingsIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { contextMenuSourceOf } from "../contextMenuSource";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { type AnyRouter, useRouter } from "@tanstack/react-router";

import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { isElectron } from "../env";
import { LOCAL_CUSTOM_DESKTOP } from "../localCustom";
import {
  resolveShortcutCommand,
  shortcutLabelForCommand,
  threadJumpCommandForIndex,
  threadJumpIndexFromCommand,
  threadTraversalDirectionFromCommand,
} from "../keybindings";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { isMacPlatform } from "~/lib/utils";
import { readLocalApi } from "../localApi";
import { configuredHostedAppUrl } from "../hostedPairing";
import { useSidebarPendingFileDropStore } from "../sidebarPendingFileDropStore";
import { SidebarFolderDrop } from "./sidebar/SidebarFolderDrop";
import { useLocalProjectsWorkspaceStore } from "./sidebar/localProjectsWorkspaceStore";
import { useSidebarQuickDelete } from "./sidebar/useSidebarQuickDelete";
import {
  pickableProjectGroups,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import {
  projectGroupsSpanEnvironments,
  resolveSidebarProjectScopeKeys,
  getSidebarProjectSettingsKey,
  type SidebarProjectSnapshot,
} from "../sidebarProjectGrouping";
import { resolveProjectExpanded, useUiStateStore } from "../uiStateStore";
import {
  getThreadKeysToDeselectAfterDelete,
  useThreadSelectionStore,
} from "../threadSelectionStore";
import {
  canTurnThreadIntoProject,
  useAcknowledgeThreadWoke,
  useThreadActions,
} from "../hooks/useThreadActions";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useOrderWhileOpen } from "../hooks/useOrderWhileOpen";
import { useProjectPin } from "../hooks/useProjectGroupUpdate";
import { useSidebarProjectGroups } from "../hooks/useSidebarProjectGroups";
import { isCommandPaletteOpen, openCommandPalette } from "../commandPaletteBus";
import { registerSettleAndAdvance } from "../settleAndAdvance";
import { startNewThreadFromContext } from "../lib/chatThreadActions";
import { updateClientSettings, useClientSettings } from "../hooks/useSettings";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useNowMinute } from "../hooks/useNowMinute";
import {
  useEnvironmentIdentities,
  useConnectedEnvironmentIds,
  useEnvironmentMachines,
  usePrimaryEnvironmentId,
} from "../state/environments";
import {
  readThreadShell,
  useAllEnvironmentProjectSnapshotsReady,
  useDelegatedUnderParent,
  useProjects,
  useServerConfigs,
  useQuietThreadShells,
} from "../state/entities";
import { environmentPresentations } from "../state/presentation";
import { primaryServerKeybindingsAtom } from "../state/server";
import { environmentProjects } from "../state/projects";
import { threadEnvironment } from "../state/threads";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../state/olderSettledShelf";
import { useThreadSearch } from "../state/queries";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { readEnvironmentScope, useEnvironmentScope } from "../state/session";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { canShareWithGuestAtom } from "./chat/guestShareAvailability";
import { openGuestShareDialog } from "./chat/guestShareDialogState";
import {
  buildThreadRouteParams,
  resolveActiveThreadRouteRef,
  resolveThreadRouteTarget,
} from "../threadRoutes";
import type { SidebarThreadSummary } from "../types";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { cn } from "~/lib/utils";
import { ProjectEnvironmentBadge } from "./ProjectEnvironmentBadge";
import { ProjectRowActions } from "./ProjectComboboxRow";
import {
  buildDraftActionMenuItems,
  buildThreadActionMenuItems,
  threadActionRequiresOperate,
} from "./threadActionMenu.logic";
import {
  applySidebarThreadDrop,
  filterSidebarV2VisibleThreads,
  groupSidebarThreadsByProject,
  sidebarFolderExpansionKeys,
  sidebarGroupThreadPage,
  sidebarProjectPreview,
  buildBulkTitleRegenerationContextMenuItem,
  buildBulkUnpinContextMenuItem,
  deleteSelectedThreadEntries,
  filterSidebarProjectScopeItems,
  firstValidTimestampMs,
  isSidebarNestedLinkClick,
  isTrailingDoubleClick,
  orderItemsByPreferredIds,
  planSidebarThreadDrop,
  reduceSidebarProjectScopeMenuState,
  resolveAdjacentThreadId,
  resolveSidebarSweepKeys,
  resolveSidebarDropTarget,
  resolveSidebarDropVerb,
  resolveSidebarFolderDot,
  resolveSidebarThreadSection,
  resolveSidebarThreadStatus,
  resolveSidebarReorderableThreadKeys,
  searchSidebarThreads,
  shouldCreateNewThreadInCurrentProject,
  resolveScopedNewThreadProjectRef,
  shouldNavigateAfterThreadPark,
  sidebarListItemId,
  sidebarThreadKeyAtY,
  sortInboxThreadsByReturn,
  sortPinnedThreadsForSidebar,
  sortThreadsForSidebar,
  sortWorkingThreadsBySend,
  useSnoozeWakeClock,
  threadShortcutContext,
  useThreadJumpHintsVisible,
  type SidebarListItem,
  type SidebarSection,
} from "./Sidebar.logic";
import {
  createSidebarCollisionDetection,
  createSidebarSortingStrategy,
  restrictBelowSidebarLabel,
} from "./Sidebar.drag";
import { SidebarPointerSensor } from "./Sidebar.pointer";
import {
  localProjectSessions,
  orderLocalSessions,
  placeLocalSessions,
  useLocalSessionLayout,
  type LocalSessionLayout,
} from "./sidebar/localSessionLayout";
import { useLocalSessionDrag } from "./sidebar/useLocalSessionDrag";
import { createSidebarListMotion } from "./Sidebar.motion";
import { createSidebarShiftGuard } from "./Sidebar.shiftGuard";
import {
  pickSnoozePreset,
  resolveSnoozePresets,
  snoozeWakeLabel,
  type SnoozePreset,
} from "./Sidebar.snooze";
import { ProjectFavicon } from "./ProjectFavicon";
import { deriveProviderEntriesByEnvironment } from "../providerInstances";
import { useStableCallback } from "../hooks/useStableCallback";
import {
  completeSidebarRouteReveal,
  resolveSidebarRouteReveal,
  type SidebarRouteReveal,
  useActiveRowReveal,
} from "./sidebar/routeReveal";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { titleRegenerationToast } from "./threadTitleRegenerationToast";
import { copyThreadReference } from "../lib/copyThreadReference";
import { threadChipCopyTarget } from "@t3tools/client-runtime/thread-reference";
import { Button } from "./ui/button";
import { isProjectPinShortcut, ProjectPinButton } from "./ProjectPinButton";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxSearchInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxTrigger,
  useComboboxFilter,
} from "./ui/combobox";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "./ui/menu";
import { ScrollArea } from "./ui/scroll-area";
import { SidebarContent, SidebarGroup, useSidebar } from "./ui/sidebar";
import { SidebarChromeFooter, SidebarChromeHeader } from "./sidebar/SidebarChrome";
import { SidebarHeaderIconButton, SidebarThreadHeader } from "./sidebar/SidebarThreadHeader";
import { Tooltip, TooltipPopup, TooltipProvider, TooltipTrigger } from "./ui/tooltip";
import {
  composerDraftHasUserContent,
  DraftId,
  useComposerDraftStore,
  usePromotingDraftThreadKeys,
} from "../composerDraftStore";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import {
  SidebarSearchResultRow,
  SortableThreadRow,
  type SidebarProviderEntry,
  type SidebarSweepAction,
} from "./sidebar/SidebarThreadRow";
import {
  isSidebarAgent,
  buildLocalSidebarHierarchy,
  flattenLocalSidebarHierarchy,
} from "./sidebar/localSidebarHierarchy";
import { LocalSidebarSection, LocalSidebarStatusGlyph } from "./sidebar/LocalSidebarSection";
import {
  acknowledgeSidebarCompletion,
  acknowledgeAgents,
  agentStage,
  completionTime,
  threadCompletionKey,
} from "./sidebar/sidebarLocalCompletion";
import { SidebarDraftBlock, useSidebarDrafts } from "./sidebar/SidebarDraftBlock";
import {
  SidebarProjectFolderHeader,
  sidebarFolderRowId,
} from "./sidebar/SidebarProjectFolderHeader";
import {
  PROJECT_LIST_MAX_HEIGHT,
  SidebarProjectListResizeHandle,
} from "./sidebar/SidebarProjectListResizeHandle";
import {
  SidebarDragBoundary,
  SidebarSectionHeader,
  SidebarSectionPlaceholder,
} from "./sidebar/SidebarListMarkers";

function sameSidebarProviderEntries(
  left: ReadonlyMap<string, SidebarProviderEntry>,
  right: ReadonlyMap<string, SidebarProviderEntry>,
): boolean {
  if (left.size !== right.size) return false;
  for (const [instanceId, entry] of right) {
    const other = left.get(instanceId);
    if (
      other === undefined ||
      other.driverKind !== entry.driverKind ||
      other.enabled !== entry.enabled ||
      other.displayName !== entry.displayName ||
      other.accentColor !== entry.accentColor ||
      other.acpRegistryAgentId !== entry.acpRegistryAgentId ||
      other.acpRegistryIconUrl !== entry.acpRegistryIconUrl ||
      other.models !== entry.models
    ) {
      return false;
    }
  }
  return true;
}

// Resolve providers per environment because default instance ids collide across environments.
const sidebarProviderEntriesAtom = Atom.make((get) => {
  const providersByEnvironment = get(environmentPresentations.providersByEnvironmentAtom);
  const derived = deriveProviderEntriesByEnvironment(
    [...get(environmentPresentations.serverConfigsAtom)].map(
      ([environmentId, config]) =>
        [environmentId, providersByEnvironment.get(environmentId) ?? [], config.settings] as const,
    ),
  );
  const previous = Option.getOrNull(
    get.self<ReadonlyMap<string, ReadonlyMap<string, SidebarProviderEntry>>>(),
  );
  const next = new Map<string, ReadonlyMap<string, SidebarProviderEntry>>();
  let changed = previous === null || previous.size !== derived.size;
  for (const [environmentId, entries] of derived) {
    const prior = previous?.get(environmentId);
    if (prior !== undefined && sameSidebarProviderEntries(prior, entries)) {
      next.set(environmentId, prior);
    } else {
      next.set(environmentId, entries);
      changed = true;
    }
  }
  return !changed && previous !== null ? previous : next;
}).pipe(Atom.withLabel("sidebar-provider-entries"));

const EMPTY_PROVIDER_ENTRIES: ReadonlyMap<string, SidebarProviderEntry> = new Map();
const EMPTY_THREADS: readonly EnvironmentThreadShell[] = [];
const EMPTY_DRAFT_IDS: readonly DraftId[] = [];

const RECENT_THREAD_LIMIT = 10;
const LOCAL_SIDEBAR_GROUP_INITIAL_COUNT = 8;
const EXPANDED_SIDEBAR_THREAD_KEYS = Schema.Array(Schema.String);
const SIDEBAR_GROUP_PAGE_SIZE = 5;
const SETTLED_TAIL_INITIAL_COUNT = 10;
const SETTLED_TAIL_PAGE_COUNT = 25;
const SETTLED_SHELF_EXPANDED_KEY = "t3code:sidebar:settled-expanded";
const SNOOZED_SHELF_EXPANDED_KEY = "t3code:sidebar:snoozed-expanded";
const WORKING_SHELF_EXPANDED_KEY = "t3code:sidebar:working-expanded";
const PROJECT_SECTION_EXPANDED_KEY = "t3code:sidebar:project-section-expanded";
const RECENT_SECTION_EXPANDED_KEY = "t3code:sidebar:recent-section-expanded";
const PROJECT_LIST_HEIGHT_KEY = "t3code:sidebar:project-list-height";
const SIDEBAR_GROUP_VIEW_SCHEMA = Schema.Literals(["project", "status", "time"]);
const SIDEBAR_STRING_ARRAY_SCHEMA = Schema.Array(Schema.String);
const SIDEBAR_NULLABLE_FINITE_SCHEMA = Schema.NullOr(Schema.Finite);

const inboxReturns = createInboxReturnTracker();

type SidebarOptimisticDrop = {
  readonly key: string;
  readonly sourceSection: SidebarSection;
  readonly section: "pinned" | "active" | "settled";
  readonly occurredAt: string;
  readonly clearsSnooze: boolean;
  readonly order: readonly string[] | null;
  readonly keysAtDrop: ReadonlyMap<string, string | null>;
  readonly assignedKeys: ReadonlyMap<string, string>;
};

interface SidebarThreadPartitionInput {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  /** Tasks linked environments run for a listed thread; they show under it. */
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, EnvironmentServerConfig>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
  readonly optimisticDrop: SidebarOptimisticDrop | null;
  readonly workingShelfEnabled: boolean;
  /** Boring mode: folders list active threads by the user's latest message. */
  readonly sortActiveBySend: boolean;
  readonly includeChildren: boolean;
  // Snooze wakes, the queued-turn grace and the Working shelf's exit grace depend
  // on the clock, so the minute tick, the precise snooze-wake tick and the inbox
  // tracker's expiry version are inputs: a new key repartitions.
  readonly clockKey: string;
}

function scrollSidebarToTop(content: HTMLElement | null) {
  content?.closest("[data-slot=scroll-area-viewport]")?.scrollTo({ top: 0 });
}

function threadShellKey(thread: Pick<SidebarThreadSummary, "environmentId" | "id">): string {
  return scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
}

const NO_DRAGGED_ORDER: readonly string[] = [];
const NO_DRAGGED_ORDERS: {
  readonly settledOrder: readonly string[];
  readonly activeOrder: readonly string[] | undefined;
} = { settledOrder: NO_DRAGGED_ORDER, activeOrder: undefined };

function resolveDraggedOrders(input: {
  readonly drag: { readonly activeKey: string; readonly occurredAt: string };
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly settledThreads: readonly EnvironmentThreadShell[];
  readonly activeThreads: readonly EnvironmentThreadShell[];
  readonly workingShelfEnabled: boolean;
}): typeof NO_DRAGGED_ORDERS {
  const { drag, threadByKey, settledThreads, activeThreads, workingShelfEnabled } = input;
  const thread = threadByKey.get(drag.activeKey);
  if (thread === undefined) return NO_DRAGGED_ORDERS;
  const others = (list: readonly EnvironmentThreadShell[]) =>
    list.filter((candidate) => threadShellKey(candidate) !== drag.activeKey);
  return {
    settledOrder: sortSettledThreads([
      ...others(settledThreads),
      applySidebarThreadDrop(thread, "settled", drag.occurredAt),
    ]).map(threadShellKey),
    activeOrder: workingShelfEnabled
      ? sortInboxThreadsByReturn(
          [...others(activeThreads), applySidebarThreadDrop(thread, "active", drag.occurredAt)],
          inboxReturns.returnedAt,
        ).map(threadShellKey)
      : undefined,
  };
}

function routeThreadOnly(
  threads: readonly EnvironmentThreadShell[],
  routeThreadKey: string | null,
): readonly EnvironmentThreadShell[] {
  if (routeThreadKey === null) return EMPTY_THREADS;
  const routeThread = threads.find((thread) => threadShellKey(thread) === routeThreadKey);
  return routeThread === undefined ? EMPTY_THREADS : [routeThread];
}

// Separate hooks cache maps independently of later Sidebar hooks and preserve dnd-kit inputs.
function useSidebarThreads(input: {
  readonly projectScopeKey: string | null;
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, EnvironmentServerConfig>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
  readonly optimisticDrop: SidebarOptimisticDrop | null;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly routeRowThreadKey: string | null;
  // Set in boring mode: the project groups to fold active threads into, in order.
  readonly folderGroups: readonly SidebarProjectSnapshot[] | null;
  // Keeps folders with no active threads, so a project the user filtered to or pinned can start one.
  readonly keepEmptyFolders: (group: SidebarProjectSnapshot) => boolean;
  readonly recentExpanded: boolean;
  readonly splitSessionList: boolean;
  readonly localLayout: LocalSessionLayout | null;
  readonly filed: ReadonlySet<string>;
  readonly revealThreadKey: string | null;
}) {
  const {
    projectScopeKey,
    scopedProjectKeys,
    serverConfigs,
    connectedEnvironmentIds,
    optimisticDrop,
    threads,
    delegatedUnderParent,
    routeRowThreadKey,
    folderGroups,
    keepEmptyFolders: keepEmpty,
    recentExpanded,
    splitSessionList,
    revealThreadKey,
  } = input;
  // Folders already separate the work, so boring mode has no Working shelf.
  const workingShelfEnabled =
    useClientSettings((s) => s.sidebarWorkingShelfEnabled) &&
    folderGroups === null &&
    !splitSessionList;
  const inboxReturnsVersion = useSyncExternalStore(
    inboxReturns.subscribe,
    inboxReturns.getSnapshot,
  );
  const nowMinute = useNowMinute();
  // Minute-quantized clocks would delay second-precise snooze wakes by up to a minute.
  const snoozeWakeClock = useSnoozeWakeClock(threads);
  const [settledShelfExpanded, setSettledShelfExpanded] = useLocalStorage(
    SETTLED_SHELF_EXPANDED_KEY,
    false,
    Schema.Boolean,
  );
  const [showLocalSettled, setShowLocalSettled] = useLocalStorage(
    "t3code:sidebar:local-show-settled",
    false,
    Schema.Boolean,
  );
  const [snoozedShelfExpanded, setSnoozedShelfExpanded] = useLocalStorage(
    SNOOZED_SHELF_EXPANDED_KEY,
    false,
    Schema.Boolean,
  );
  const [workingShelfExpanded, setWorkingShelfExpanded] = useLocalStorage(
    WORKING_SHELF_EXPANDED_KEY,
    false,
    Schema.Boolean,
  );
  // Shared with the old per-project sidebar, so folders keep their open state.
  const projectExpandedById = useUiStateStore((store) => store.projectExpandedById);
  const setProjectExpanded = useUiStateStore((store) => store.setProjectExpanded);
  const [settledTail, setSettledTail] = useState({
    scopeKey: projectScopeKey,
    count: SETTLED_TAIL_INITIAL_COUNT,
  });
  if (settledTail.scopeKey !== projectScopeKey) {
    setSettledTail({ scopeKey: projectScopeKey, count: SETTLED_TAIL_INITIAL_COUNT });
  }
  const settledVisibleCount =
    settledTail.scopeKey === projectScopeKey ? settledTail.count : SETTLED_TAIL_INITIAL_COUNT;

  const partition = partitionSidebarThreads({
    threads,
    scopedProjectKeys,
    delegatedUnderParent,
    serverConfigs,
    connectedEnvironmentIds,
    optimisticDrop,
    workingShelfEnabled,
    sortActiveBySend: folderGroups !== null || splitSessionList,
    includeChildren: splitSessionList,
    clockKey: `${nowMinute}:${snoozeWakeClock}:${inboxReturnsVersion}`,
  });

  const { workingThreads, snoozedThreads, settledThreads } = partition;
  const recentRows = (rows: readonly EnvironmentThreadShell[]) =>
    input.localLayout
      ? orderLocalSessions(
          input.filed.size && scopedProjectKeys === null
            ? rows.filter((thread) => !input.filed.has(threadShellKey(thread)))
            : rows,
          input.localLayout.order.recent,
        )
      : rows;
  const pinnedThreads = recentRows(partition.pinnedThreads);
  const activeThreads = recentRows(partition.activeThreads);
  // Older settled threads load in pages; the shelf lists them only as far as they are loaded.
  const settledVisibleInLocalList = splitSessionList ? showLocalSettled : settledShelfExpanded;
  const olderSettledShelf = useOlderSettledShelf({
    scopes: olderSettledScopes([...serverConfigs.keys()], scopedProjectKeys),
    expanded: settledVisibleInLocalList,
    visibleCount: settledVisibleCount,
  });
  const listedSettledThreads = settledThreads.filter(olderSettledShelf.isListed);
  useOlderSettledShelfGrowth(olderSettledShelf, listedSettledThreads);
  const settledCount =
    settledThreads.length + olderSettledShelf.unloadedCount(partition.visibleThreads);
  const visibleSettledThreads = (() => {
    const visible = listedSettledThreads.slice(0, settledVisibleCount);
    if (
      routeRowThreadKey !== null &&
      !visible.some((thread) => threadShellKey(thread) === routeRowThreadKey)
    ) {
      const routeThread = settledThreads.find(
        (thread) => threadShellKey(thread) === routeRowThreadKey,
      );
      if (routeThread !== undefined) visible.push(routeThread);
    }
    return visible.length === settledThreads.length ? settledThreads : visible;
  })();
  const renderedSettledThreads = splitSessionList
    ? showLocalSettled
      ? visibleSettledThreads
      : EMPTY_THREADS
    : settledShelfExpanded
      ? visibleSettledThreads
      : routeThreadOnly(visibleSettledThreads, routeRowThreadKey);
  const visibleSnoozedThreads = snoozedShelfExpanded
    ? snoozedThreads
    : routeThreadOnly(snoozedThreads, routeRowThreadKey);
  const availableWorkingThreads = workingShelfExpanded
    ? workingThreads
    : routeThreadOnly(workingThreads, routeRowThreadKey);
  const hierarchy = splitSessionList
    ? buildLocalSidebarHierarchy([...pinnedThreads, ...activeThreads])
    : null;
  const pinnedRoots =
    hierarchy?.roots.filter((thread) => thread.pinnedAt !== null) ?? pinnedThreads;
  const activeRoots = hierarchy
    ? hierarchy.roots.filter((thread) => thread.pinnedAt === null)
    : activeThreads;
  const routeRootKey = hierarchy?.ancestorsOf(routeRowThreadKey).at(-1) ?? routeRowThreadKey;
  const [childrenExpanded, setChildrenExpanded] = useLocalStorage(
    "t3code:sidebar:local-expanded-threads",
    [] as readonly string[],
    EXPANDED_SIDEBAR_THREAD_KEYS,
  );
  const [revealedPath, setRevealedPath] = useState<{
    key: string;
    ancestorKeys: readonly string[];
  } | null>(null);
  const revealingAncestors = hierarchy?.ancestorsOf(revealThreadKey) ?? [];
  if (
    revealThreadKey !== null &&
    (revealedPath?.key !== revealThreadKey ||
      (revealedPath.ancestorKeys.length === 0 && revealingAncestors.length > 0))
  ) {
    setRevealedPath({ key: revealThreadKey, ancestorKeys: revealingAncestors });
  }
  const activeAgents =
    hierarchy && routeRowThreadKey ? hierarchy.agentsOf(routeRowThreadKey) : EMPTY_THREADS;
  const currentParent = routeRowThreadKey ? hierarchy?.byKey.get(routeRowThreadKey) : undefined;
  const autoKey =
    currentParent && JSON.stringify([routeRowThreadKey, currentParent.latestRun?.runId]);
  const [dismissed, setDismissed] = useState<string>();
  const activePath = new Set(hierarchy?.ancestorsOf(routeRowThreadKey) ?? []);
  const [compactGroups, setCompactGroups] = useState<ReadonlySet<string>>(new Set());
  const expandedChildKeys = new Set([...childrenExpanded, ...revealingAncestors]);
  for (const key of revealedPath?.ancestorKeys ?? []) {
    const parent = hierarchy?.byKey.get(key);
    if (
      parent &&
      (revealingAncestors.includes(key) ||
        activePath.has(key) ||
        agentStage(parent) !== "completed" ||
        hierarchy
          ?.descendantsOf(key)
          .some((child) => !isSidebarAgent(child) || agentStage(child) !== "completed"))
    )
      expandedChildKeys.add(key);
  }
  if (
    currentParent &&
    routeRowThreadKey &&
    autoKey !== dismissed &&
    activeAgents.length &&
    (["working", "attention", "failed", "stopped"].includes(agentStage(currentParent)) ||
      activeAgents.some((agent) =>
        ["attention", "working", "failed", "stopped"].includes(agentStage(agent)),
      ))
  ) {
    expandedChildKeys.add(routeRowThreadKey);
  }
  const toggleChildren = (key: string) => {
    if (expandedChildKeys.has(key)) {
      if (key === routeRowThreadKey) setDismissed(autoKey);
      setChildrenExpanded(childrenExpanded.filter((entry) => entry !== key));
      setRevealedPath((path) => {
        if (!path) return null;
        const ancestorKeys = path.ancestorKeys.filter((entry) => entry !== key);
        return ancestorKeys.length > 0 ? { ...path, ancestorKeys } : null;
      });
    } else {
      setChildrenExpanded([...childrenExpanded, key]);
    }
  };
  const visibleChildren = (() => {
    if (!hierarchy || !compactGroups.size) return hierarchy?.childrenByKey;
    const visible = new Map(hierarchy.childrenByKey);
    const protectedKeys = new Set([
      ...activePath,
      routeRowThreadKey,
      ...revealingAncestors,
      revealThreadKey,
      ...childrenExpanded,
    ]);
    for (const key of compactGroups) {
      const children = hierarchy.childrenByKey.get(key);
      if (!children || children.length <= 5) continue;
      const filtered = children.filter((child) => {
        const id = threadShellKey(child);
        return (
          protectedKeys.has(id) ||
          !isSidebarAgent(child) ||
          agentStage(child) !== "completed" ||
          hierarchy
            .descendantsOf(id)
            .some((node) => !isSidebarAgent(node) || agentStage(node) !== "completed")
        );
      });
      visible.set(key, filtered);
    }
    return visible;
  })();
  const toggleCompact = (key: string) =>
    setCompactGroups((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const recentLimit = recentExpanded || folderGroups !== null ? Infinity : RECENT_THREAD_LIMIT;
  const visibleWorkingThreads = availableWorkingThreads.slice(0, recentLimit);
  const visibleActiveThreads = splitSessionList
    ? EMPTY_THREADS
    : activeRoots.slice(
        0,
        recentLimit -
          visibleWorkingThreads.length -
          Math.min(pinnedRoots.length, recentLimit - visibleWorkingThreads.length),
      );
  const [folderLimits, setFolderLimits] = useState<Record<string, number>>({});
  const [groupView, setGroupView] = useLocalStorage(
    "t3code:sidebar:group-view",
    "project" as "project" | "status" | "time",
    SIDEBAR_GROUP_VIEW_SCHEMA,
  );
  const [closedSections, setClosedSections] = useLocalStorage(
    "t3code:sidebar:closed-sections",
    [] as readonly string[],
    SIDEBAR_STRING_ARRAY_SCHEMA,
  );
  const initialGroupCount = splitSessionList
    ? LOCAL_SIDEBAR_GROUP_INITIAL_COUNT
    : SIDEBAR_GROUP_PAGE_SIZE;
  const localPinnedInitialCount = Math.max(initialGroupCount, 20);
  const localUnifiedInitialCount = 30;
  const visiblePinnedThreads = splitSessionList
    ? sidebarGroupThreadPage(
        pinnedRoots,
        folderLimits["local-pinned"] ?? localPinnedInitialCount,
        routeRootKey,
      )
    : pinnedRoots.slice(0, recentLimit - visibleWorkingThreads.length);
  const hiddenRecentCount =
    availableWorkingThreads.length +
    pinnedThreads.length +
    activeThreads.length -
    visibleWorkingThreads.length -
    visiblePinnedThreads.length -
    visibleActiveThreads.length;

  const needsInput = (thread: EnvironmentThreadShell) =>
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.hasActionableProposedPlan ||
    thread.pendingSubagentRequest != null ||
    (thread.pendingGuestMessageCount ?? 0) > 0;
  const dayStart = new Date(`${nowMinute}:00Z`);
  dayStart.setHours(0, 0, 0, 0);
  const yesterday = new Date(dayStart);
  yesterday.setDate(yesterday.getDate() - 1);
  const groups = new Map<string, EnvironmentThreadShell[]>();
  if (
    folderGroups !== null &&
    groupView !== "project" &&
    !(splitSessionList && groupView === "status")
  ) {
    for (const thread of activeRoots) {
      let key: string;
      if (groupView === "time") {
        const date = Date.parse(
          splitSessionList
            ? (thread.latestUserAuthoredMessageAt ?? thread.createdAt)
            : thread.updatedAt,
        );
        key =
          date >= dayStart.getTime()
            ? "today"
            : date >= yesterday.getTime()
              ? "yesterday"
              : "older";
      } else {
        key = needsInput(thread)
          ? "attention"
          : isThreadWorking(thread)
            ? "working"
            : resolveSidebarFolderDot([thread]) === "unread"
              ? "unread"
              : "idle";
      }
      const rows = groups.get(key);
      if (rows) rows.push(thread);
      else groups.set(key, [thread]);
    }
  }
  if (splitSessionList && folderGroups !== null && groupView === "project") {
    const projectKeys = new Set(
      folderGroups.flatMap((group) =>
        group.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
      ),
    );
    const independent = activeRoots.filter(
      (thread) =>
        input.localLayout?.assigned[threadShellKey(thread)] === null ||
        !projectKeys.has(`${thread.environmentId}:${thread.projectId}`),
    );
    if (independent.length > 0) groups.set("no-project", independent);
  }
  const sections =
    splitSessionList && groupView === "status"
      ? (() => {
          const unifiedRows = activeRoots;
          if (unifiedRows.length === 0) return [];
          const revealsCurrent =
            revealThreadKey !== null &&
            unifiedRows.some((thread) => threadShellKey(thread) === routeRootKey);
          const visible = sidebarGroupThreadPage(
            unifiedRows,
            folderLimits["local-unified"] ?? localUnifiedInitialCount,
            routeRootKey,
          );
          return [
            {
              key: "local-unified",
              collapsed: false,
              revealsCurrent,
              visible,
              remaining: unifiedRows.length - visible.length,
              allThreads: hierarchy
                ? unifiedRows.flatMap((thread) => [
                    thread,
                    ...hierarchy.descendantsOf(threadShellKey(thread)),
                  ])
                : unifiedRows,
            },
          ];
        })()
      : (groupView === "project"
          ? ["no-project"]
          : groupView === "time"
            ? ["today", "yesterday", "older"]
            : ["attention", "working", "unread", "idle"]
        ).flatMap((key) => {
          const rows = groups.get(key);
          if (!rows) return [];
          const revealsCurrent =
            splitSessionList &&
            revealThreadKey !== null &&
            rows.some((thread) => threadShellKey(thread) === routeRootKey);
          const collapsed = closedSections.includes(key) && !revealsCurrent;
          const visible = collapsed
            ? routeThreadOnly(rows, splitSessionList ? null : routeRowThreadKey)
            : sidebarGroupThreadPage(rows, folderLimits[key] ?? initialGroupCount, routeRootKey);
          return [
            {
              key,
              collapsed,
              revealsCurrent,
              visible,
              remaining: collapsed ? 0 : rows.length - visible.length,
              allThreads: hierarchy
                ? rows.flatMap((thread) => [
                    thread,
                    ...hierarchy.descendantsOf(threadShellKey(thread)),
                  ])
                : rows,
            },
          ];
        });
  const flattenSingleScopedProject =
    splitSessionList &&
    projectScopeKey !== null &&
    folderGroups !== null &&
    folderGroups.length === 1 &&
    groupView === "project";
  const projectFolders =
    folderGroups === null
      ? null
      : groupView !== "project"
        ? []
        : groupSidebarThreadsByProject(
            folderGroups,
            input.localLayout
              ? activeRoots.filter(
                  (thread) => input.localLayout?.assigned[threadShellKey(thread)] !== null,
                )
              : activeRoots,
            keepEmpty,
          ).map((folder) => {
            const expansionKeys = sidebarFolderExpansionKeys(folder.group);
            const revealsCurrent =
              revealThreadKey !== null &&
              folder.threads.some((thread) => threadShellKey(thread) === routeRootKey);
            const collapsed =
              !flattenSingleScopedProject &&
              !(splitSessionList && revealsCurrent) &&
              !resolveProjectExpanded(
                projectExpandedById,
                expansionKeys,
                splitSessionList ||
                  folder.threads.some((thread) => threadShellKey(thread) === routeRowThreadKey) ||
                  folder.group.pinned,
              );
            const manuallyCollapsed =
              collapsed && expansionKeys.some((key) => projectExpandedById[key] === false);
            const visible = collapsed
              ? splitSessionList || manuallyCollapsed
                ? EMPTY_THREADS
                : sidebarProjectPreview(folder.threads, SIDEBAR_GROUP_PAGE_SIZE, routeRowThreadKey)
              : sidebarGroupThreadPage(
                  folder.threads,
                  folderLimits[folder.group.projectKey] ?? initialGroupCount,
                  routeRootKey,
                );
            return {
              group: folder.group,
              collapsed,
              threads: visible,
              remaining: collapsed ? 0 : folder.threads.length - visible.length,
              count: hierarchy
                ? folder.threads.reduce(
                    (count, thread) =>
                      count + 1 + hierarchy.descendantsOf(threadShellKey(thread)).length,
                    0,
                  )
                : folder.threads.length,
              revealsCurrent,
              hiddenThreads: collapsed
                ? folder.threads
                    .filter((thread) => !visible.includes(thread))
                    .flatMap((thread) =>
                      hierarchy
                        ? [thread, ...hierarchy.descendantsOf(threadShellKey(thread))]
                        : [thread],
                    )
                : EMPTY_THREADS,
            };
          });
  const sectionToOpen = sections.find((section) => section.revealsCurrent)?.key;
  const projectToOpen = splitSessionList
    ? projectFolders?.find((folder) => folder.revealsCurrent)?.group
    : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a navigation reveal reopens the saved group before the active row spends the reveal
  useEffect(() => {
    if (sectionToOpen !== undefined && closedSections.includes(sectionToOpen)) {
      setClosedSections((closed) => closed.filter((key) => key !== sectionToOpen));
    }
    if (projectToOpen !== undefined) {
      const keys = sidebarFolderExpansionKeys(projectToOpen);
      if (!resolveProjectExpanded(projectExpandedById, keys, true)) setProjectExpanded(keys, true);
    }
  }, [
    closedSections,
    projectExpandedById,
    projectToOpen,
    sectionToOpen,
    setClosedSections,
    setProjectExpanded,
  ]);
  const groupedRoots = [
    ...visiblePinnedThreads,
    ...(projectFolders === null
      ? visibleActiveThreads
      : projectFolders.flatMap((folder) => folder.threads)),
    ...sections.flatMap((section) => section.visible),
  ];
  const orderedThreads = [
    ...(visibleChildren
      ? flattenLocalSidebarHierarchy(groupedRoots, visibleChildren, (key) =>
          expandedChildKeys.has(key),
        ).map(({ thread }) => thread)
      : groupedRoots),
    ...visibleWorkingThreads,
    ...visibleSnoozedThreads,
    ...renderedSettledThreads,
  ];
  const sectionByThreadKey = new Map<string, SidebarSection>();
  for (const [list, section] of [
    [pinnedThreads, "pinned"],
    [activeThreads, "active"],
    [workingThreads, "working"],
    [snoozedThreads, "snoozed"],
    [settledThreads, "settled"],
  ] as const) {
    for (const thread of list) sectionByThreadKey.set(threadShellKey(thread), section);
  }
  return {
    ...partition,
    pinnedThreads,
    activeThreads,
    threads,
    workingShelfEnabled,
    searchableThreads: [
      ...partition.pinnedThreads,
      ...partition.activeThreads,
      ...workingThreads,
      ...snoozedThreads,
      ...settledThreads,
    ],
    settledVisibleCount,
    settledCount,
    olderSettledShelf,
    hiddenSettledCount: Math.max(0, settledCount - visibleSettledThreads.length),
    showMoreSettled: () =>
      setSettledTail((current) => ({
        scopeKey: current.scopeKey,
        count: current.count + SETTLED_TAIL_PAGE_COUNT,
      })),
    settledShelfExpanded,
    toggleSettledShelf: () => setSettledShelfExpanded((value) => !value),
    showLocalSettled,
    toggleShowLocalSettled: () => {
      setShowLocalSettled((prev) => {
        const next = !prev;
        if (next) setSettledShelfExpanded(true);
        return next;
      });
    },
    snoozedShelfExpanded,
    toggleSnoozedShelf: () => setSnoozedShelfExpanded((value) => !value),
    workingShelfExpanded,
    toggleWorkingShelf: () => setWorkingShelfExpanded((value) => !value),
    projectFolders,
    sections,
    hierarchy,
    visibleChildren,
    compactGroups,
    toggleCompact,
    activeAgents,
    expandedChildKeys,
    toggleChildren,
    pinnedRoots,
    groupView,
    setGroupView,
    toggleSection: (key: string) =>
      setClosedSections((closed) =>
        closed.includes(key) ? closed.filter((item) => item !== key) : [...closed, key],
      ),
    showMoreFolder: (key: string) =>
      setFolderLimits((current) => {
        const base =
          key === "local-unified"
            ? localUnifiedInitialCount
            : key === "local-pinned"
              ? localPinnedInitialCount
              : initialGroupCount;
        return {
          ...current,
          [key]: (current[key] ?? base) + SIDEBAR_GROUP_PAGE_SIZE,
        };
      }),
    toggleProjectFolder: (group: SidebarProjectSnapshot) => {
      const keys = sidebarFolderExpansionKeys(group);
      const folder = projectFolders?.find((entry) => entry.group.projectKey === group.projectKey);
      if (folder) setProjectExpanded(keys, folder.collapsed);
    },
    renderedSettledThreads,
    visibleSnoozedThreads,
    visibleWorkingThreads,
    visiblePinnedThreads,
    visibleActiveThreads,
    hiddenRecentCount,
    canExpandRecent:
      availableWorkingThreads.length + pinnedThreads.length + activeThreads.length >
      RECENT_THREAD_LIMIT,
    orderedThreadKeys: orderedThreads.map(threadShellKey),
    threadByKey: new Map(orderedThreads.map((thread) => [threadShellKey(thread), thread] as const)),
    settledThreadKeys: new Set(settledThreads.map(threadShellKey)),
    snoozedThreadKeys: new Set(snoozedThreads.map(threadShellKey)),
    sectionByThreadKey,
    pinnedKeys: pinnedThreads.map(threadShellKey),
    activeKeys: activeThreads.map(threadShellKey),
    pinnedKeysById: new Map(
      threads.map((thread) => [threadShellKey(thread), thread.pinOrderKey ?? null] as const),
    ),
    activeKeysById: new Map(
      threads.map((thread) => [threadShellKey(thread), thread.activeOrderKey ?? null] as const),
    ),
  };
}

function partitionSidebarThreads(input: SidebarThreadPartitionInput) {
  const {
    threads,
    scopedProjectKeys,
    delegatedUnderParent,
    serverConfigs,
    optimisticDrop,
    workingShelfEnabled,
    sortActiveBySend,
  } = input;
  const preciseNow = new Date().toISOString();
  const visible = filterSidebarV2VisibleThreads(
    threads,
    scopedProjectKeys,
    delegatedUnderParent,
    input.includeChildren,
  );
  const inboxObservation = inboxReturns.observe(workingShelfEnabled ? threads : null);
  const pinned: EnvironmentThreadShell[] = [];
  const active: EnvironmentThreadShell[] = [];
  const working: EnvironmentThreadShell[] = [];
  const inbox = (thread: EnvironmentThreadShell, manuallyMoved = false) =>
    workingShelfEnabled &&
    (manuallyMoved ? isThreadWorking(thread) : inboxObservation.isWorking(thread))
      ? working
      : active;
  const snoozed: EnvironmentThreadShell[] = [];
  const settled: EnvironmentThreadShell[] = [];
  const { draggableThreadKeys, activeReorderableThreadKeys } = resolveSidebarReorderableThreadKeys({
    threads: visible,
    serverConfigs,
    connectedEnvironmentIds: input.connectedEnvironmentIds,
  });
  for (const thread of visible) {
    const configLoaded = serverConfigs.has(thread.environmentId);
    const threadKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    if (optimisticDrop?.key === threadKey) {
      const projected = applySidebarThreadDrop(
        thread,
        optimisticDrop.section,
        optimisticDrop.occurredAt,
        optimisticDrop.assignedKeys.get(threadKey),
      );
      (optimisticDrop.section === "pinned"
        ? pinned
        : optimisticDrop.section === "settled"
          ? settled
          : inbox(projected, true)
      ).push(
        optimisticDrop.clearsSnooze
          ? projected
          : { ...projected, snoozedAt: thread.snoozedAt, snoozedUntil: thread.snoozedUntil },
      );
    } else {
      const section = resolveSidebarThreadSection({
        snoozed: configLoaded && effectiveSnoozed(thread, { now: preciseNow }),
        settled: configLoaded && thread.settledOverride === "settled",
        pinned: thread.pinnedAt != null,
      });
      (section === "snoozed"
        ? snoozed
        : section === "settled"
          ? settled
          : section === "pinned"
            ? pinned
            : inbox(thread)
      ).push(thread);
    }
  }
  // Availability gates dragging only; sorting must stay consistent across clients.
  const sortedPinned = sortPinnedThreadsForSidebar(pinned);
  const sortedActive = sortActiveBySend
    ? sortWorkingThreadsBySend(active)
    : workingShelfEnabled
      ? sortInboxThreadsByReturn(active, inboxObservation.returnedAt)
      : sortThreadsForSidebar(active);
  return {
    pinnedThreads:
      optimisticDrop?.section !== "pinned" || optimisticDrop.order === null
        ? sortedPinned
        : orderItemsByPreferredIds({
            items: sortedPinned,
            preferredIds: optimisticDrop.order,
            getId: (thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
          }),
    draggableThreadKeys,
    activeReorderableThreadKeys,
    activeThreads:
      optimisticDrop?.section !== "active" || optimisticDrop.order === null
        ? sortedActive
        : orderItemsByPreferredIds({
            items: sortedActive,
            preferredIds: optimisticDrop.order,
            getId: (thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
          }),
    workingThreads: sortWorkingThreadsBySend(working),
    snoozedThreads: snoozed.toSorted(
      (left, right) =>
        firstValidTimestampMs(left.snoozedUntil ?? null) -
        firstValidTimestampMs(right.snoozedUntil ?? null),
    ),
    settledThreads: sortSettledThreads(settled),
    visibleThreads: visible,
    snoozeNow: preciseNow,
  };
}

/** The sidebar's scope per environment: the scoped projects there, or every project. */
function olderSettledScopes(
  environmentIds: ReadonlyArray<EnvironmentId>,
  scopedProjectKeys: ReadonlySet<string> | null,
): ReadonlyArray<OlderSettledScope> {
  if (scopedProjectKeys === null) {
    return environmentIds.map((environmentId) => ({ environmentId, projectIds: null }));
  }
  return environmentIds.flatMap((environmentId) => {
    const prefix = `${environmentId}:`;
    const projectIds = [...scopedProjectKeys].flatMap((key) =>
      key.startsWith(prefix) ? [ProjectId.make(key.slice(prefix.length))] : [],
    );
    return projectIds.length === 0 ? [] : [{ environmentId, projectIds }];
  });
}

function isOptimisticDropReleased(input: {
  readonly optimisticDrop: SidebarOptimisticDrop;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly pinnedKeys: readonly string[];
  readonly activeKeys: readonly string[];
  readonly now: string;
}): boolean {
  const { optimisticDrop, threads, pinnedKeys, activeKeys, now } = input;
  const canonicalByKey = new Map(
    threads.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      thread,
    ]),
  );
  const thread = canonicalByKey.get(optimisticDrop.key);
  if (thread === undefined || thread.archivedAt !== null) {
    return true;
  }
  const canonicalSection = effectiveSnoozed(thread, { now })
    ? "snoozed"
    : thread.settledOverride === "settled"
      ? "settled"
      : thread.pinnedAt != null
        ? "pinned"
        : "active";
  if (
    canonicalSection !== optimisticDrop.sourceSection &&
    canonicalSection !== optimisticDrop.section
  ) {
    return true;
  }
  if (optimisticDrop.order === null) {
    // Settle emits unpin/unsnooze too; hold projected fields and sort times until the whole move completes.
    if (
      canonicalSection === optimisticDrop.section &&
      thread.pinnedAt == null &&
      (!optimisticDrop.clearsSnooze || thread.snoozedUntil == null)
    ) {
      return true;
    }
    return false;
  }
  if (canonicalSection !== optimisticDrop.section) return false;
  if (optimisticDrop.clearsSnooze && thread.snoozedUntil != null) return false;
  const destinationKeys = optimisticDrop.section === "pinned" ? pinnedKeys : activeKeys;
  const canonicalDestination = destinationKeys.flatMap((key) => {
    const canonical = canonicalByKey.get(key);
    return canonical === undefined ? [] : [canonical];
  });
  const keyByThread = new Map(
    canonicalDestination.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      (optimisticDrop.section === "pinned" ? thread.pinOrderKey : thread.activeOrderKey) ?? null,
    ]),
  );
  const heldOrder = optimisticDrop.order;
  const heldKeys = new Set(heldOrder);
  const membershipChanged =
    destinationKeys.length !== heldOrder.length ||
    destinationKeys.some((key) => !heldKeys.has(key));
  const foreignKeyLanded = destinationKeys.some((threadKey) => {
    const currentKey = keyByThread.get(threadKey) ?? null;
    if (currentKey === (optimisticDrop.keysAtDrop.get(threadKey) ?? null)) return false;
    return currentKey !== optimisticDrop.assignedKeys.get(threadKey);
  });
  const allAssignmentsLanded = [...optimisticDrop.assignedKeys].every(
    ([threadKey, orderKey]) => keyByThread.get(threadKey) === orderKey,
  );
  return membershipChanged || foreignKeyLanded || allAssignmentsLanded;
}

// Build maps in a hook so the compiler can prove they are frozen and cache them.
function useSidebarLookups() {
  const gt = useGT();
  const projects = useProjects();
  const environments = useEnvironmentIdentities();
  const serverConfigs = useServerConfigs();
  const providerEntriesByEnvironment = useAtomValue(sidebarProviderEntriesAtom);
  const projectGroups = useSidebarProjectGroups();
  const environmentLabelById = new Map(
    environments.map((environment) => [environment.environmentId, environment.label] as const),
  );
  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const projectDisplayNameByKey = new Map(
    projectGroups.flatMap((group) =>
      group.memberProjects.map(
        (project) => [`${project.environmentId}:${project.id}`, group.displayName] as const,
      ),
    ),
  );
  const projectGroupByScopeKey = new Map(
    projectGroups.map((project) => [project.projectKey, project] as const),
  );
  const projectScopeItems = [
    { value: "all", label: gt("All projects") },
    ...pickableProjectGroups(projectGroups).map((project) => ({
      value: project.projectKey,
      label: project.displayName,
    })),
  ];
  return {
    projects,
    serverConfigs,
    projectGroups,
    environmentLabelById,
    providerEntriesByEnvironment,
    projectByKey,
    projectDisplayNameByKey,
    projectGroupByScopeKey,
    projectScopeItems,
  };
}

function projectSortKey(target: EventTarget) {
  return target instanceof Element
    ? target
        .closest("[data-sidebar-project-sort-key]")
        ?.getAttribute("data-sidebar-project-sort-key")
    : undefined;
}

function projectDropLocation(content: HTMLElement, clientY: number, source: string) {
  const headers = Array.from(
    content.querySelectorAll<HTMLElement>("[data-sidebar-project-sort-key]"),
  );
  const sourceIndex = headers.findIndex(
    (header) => header.dataset.sidebarProjectSortKey === source,
  );
  if (sourceIndex === -1) return null;

  let trailing: { key: string; before: boolean } | null = null;
  for (const [index, header] of headers.entries()) {
    const key = header.dataset.sidebarProjectSortKey!;
    const { top, bottom } = header.getBoundingClientRect();
    if (clientY < top) return trailing ?? { key, before: true };
    if (clientY < bottom) return { key, before: index < sourceIndex };
    trailing = { key, before: false };
  }
  return trailing;
}

function ProjectScopeRowIcon(props: { isSelected: boolean; children: ReactNode }) {
  return (
    <span className="relative flex shrink-0">
      {props.children}
      {props.isSelected ? (
        <span className="pointer-events-none absolute -right-1 -bottom-1 grid size-3 place-items-center rounded-full bg-primary ring-2 ring-popover">
          <CheckIcon className="size-2 text-primary-foreground" strokeWidth={4} aria-hidden />
        </span>
      ) : null}
    </span>
  );
}

function canOperateThreads(
  threads: ReadonlyArray<Pick<SidebarThreadSummary, "environmentId">>,
): boolean {
  return threads.every((thread) =>
    readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope),
  );
}

function checkThreadOperations(
  threads: ReadonlyArray<Pick<SidebarThreadSummary, "environmentId">>,
): boolean {
  if (canOperateThreads(threads)) return true;
  toastManager.add({
    type: "error",
    title: m(msg("Thread action unavailable")),
    description: m(msg("This connection cannot change one or more selected threads.")),
  });
  return false;
}

const SIDEBAR_DRAG_DISTANCE = 6;

// dnd-kit's 20% edge zone at full speed runs the list away while the pointer rests near the bottom.
const SIDEBAR_AUTO_SCROLL: AutoScrollOptions = { threshold: { x: 0, y: 0.05 }, acceleration: 3 };

const SIDEBAR_DRAG_LABEL_HEIGHT = 24;

const threadSearchResultId = (index: number) => `sidebar-thread-search-result-${index}`;

// Continuations that outlive a render read the open thread from the router.
function readRouteThreadKey(router: AnyRouter): string | null {
  const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  const draft =
    target?.kind === "draft"
      ? useComposerDraftStore.getState().getDraftSession(target.draftId)
      : null;
  const ref = resolveActiveThreadRouteRef(target, draft);
  return ref === null ? null : scopedThreadKey(ref);
}

export default function Sidebar({ routeReveal }: { routeReveal: SidebarRouteReveal }) {
  const gt = useGT();
  const messages = useMessages();
  const {
    projects,
    serverConfigs,
    projectGroups,
    environmentLabelById,
    providerEntriesByEnvironment,
    projectByKey,
    projectDisplayNameByKey,
    projectGroupByScopeKey,
    projectScopeItems: lookupProjectScopeItems,
  } = useSidebarLookups();
  const delegatedUnderParent = useDelegatedUnderParent();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebar();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const confirmThreadDelete = useClientSettings((s) => s.confirmThreadDelete);
  const confirmThreadArchive = useClientSettings((s) => s.confirmThreadArchive);
  const timestampFormat = useClientSettings((s) => s.timestampFormat);
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const {
    settleThread,
    unsettleThread,
    snoozeThread,
    unsnoozeThread,
    pinThread,
    unpinThread,
    confirmAndUnpinThread,
    setThreadAutoSettle,
    turnThreadIntoProject,
    reorderPinnedThread,
    reorderActiveThread,
    markThreadUnread,
    archiveThread,
    deleteThread,
  } = useThreadActions();
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const regenerateThreadTitle = useOrchestrationCommand(threadEnvironment.regenerateTitle, {
    reportFailure: false,
  });
  const { copyToClipboard: copyPathToClipboard } = useCopyToClipboard<{ path: string }>({
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Failed to copy path"),
          description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
        }),
      );
    },
  });
  const { copyToClipboard: copyBranchToClipboard } = useCopyToClipboard<{ branch: string }>({
    target: {
      target: "branch name",
      unavailableMessage: msg("Clipboard API is unavailable while copying branch name."),
      failureMessage: msg("Failed to copy branch name to the clipboard."),
    },
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Failed to copy branch"),
          description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
        }),
      );
    },
  });
  const { copyToClipboard: copyThreadIdToClipboard } = useCopyToClipboard<{ threadId: ThreadId }>({
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Failed to copy thread ID"),
          description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
        }),
      );
    },
  });
  const boringSidebarEnabled = useClientSettings((settings) => settings.boringSidebarEnabled);
  const splitProjectSidebar = LOCAL_CUSTOM_DESKTOP;
  const projectSortOrder = useClientSettings((settings) => settings.sidebarProjectSortOrder);
  const hasSavedProjectOrder = useUiStateStore((state) => state.projectOrder.length > 0);
  const draggedProjectRef = useRef<string | null>(null);
  const [projectDrop, setProjectDrop] = useState<{ key: string; before: boolean } | null>(null);
  const folderRowsMultiline = useClientSettings((settings) => settings.boringSidebarMultilineRows);
  const newThreadContext = useHandleNewThread();
  // Row callbacks capture only the handler; the rest of the context changes with the route.
  const { handleNewThread } = newThreadContext;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const clearSelection = useThreadSelectionStore((s) => s.clearSelection);
  const setSelectionAnchor = useThreadSelectionStore((s) => s.setAnchor);
  const toggleThreadSelection = useThreadSelectionStore((s) => s.toggleThread);
  const rangeSelectTo = useThreadSelectionStore((s) => s.rangeSelectTo);
  const acknowledgeWoke = useAcknowledgeThreadWoke();
  // A Settings or Usage modal keeps the thread behind it current.
  const { shownTarget: routeTarget, modalOpen } = useShownThreadRouteTarget();
  const routeDraftThread = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft" ? store.getDraftSession(routeTarget.draftId) : null,
  );
  const routeDraftRedirect = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft" ? store.getPromotedDraftRedirect(routeTarget.draftId) : null,
  );
  const environmentMachineById = useEnvironmentMachines();
  const projectGroupsRef = useRef(projectGroups);
  const persistedProjectScopeKeys = useUiStateStore((store) => store.sidebarProjectScopeKeys);
  const setPersistedProjectScopeKeys = useUiStateStore((store) => store.setSidebarProjectScopeKeys);
  const [projectScopeMenuState, dispatchProjectScopeMenu] = useReducer(
    reduceSidebarProjectScopeMenuState,
    { open: false, query: "" },
  );
  const projectScopeFilter = useComboboxFilter();
  const allProjectSnapshotsReady = useAllEnvironmentProjectSnapshotsReady();
  const allProjectConfigsReady = useAtomValue(environmentProjects.projectConfigsReadyAtom);
  // Safari may click after Ctrl+click opens settings; suppress that selection until the picker reopens.
  const suppressNextScopeChangeRef = useRef(false);
  const highlightedProjectScopeKeyRef = useRef<string | null>(null);
  // Hold dropped rows until server placement is confirmed; block another pickup from replacing the hold.
  const [optimisticDrop, setOptimisticDrop] = useState<SidebarOptimisticDrop | null>(null);
  const threadSearchInputRef = useRef<HTMLInputElement>(null);
  const [threadSearchQuery, setThreadSearchQuery] = useState("");
  const [searchHighlightKey, setSearchHighlightKey] = useState<string | null>(null);
  const connectedEnvironmentIds = useConnectedEnvironmentIds();
  const queuePendingFileDrop = useSidebarPendingFileDropStore((s) => s.queuePendingFileDrop);
  const clearPendingFileDrop = useSidebarPendingFileDropStore((s) => s.clearPendingFileDrop);
  const [renamingThreadRef, setRenamingThreadRef] = useState<ScopedThreadRef | null>(null);
  const canOperateRenamingThread = useEnvironmentScope(
    renamingThreadRef?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  // Losing operate access cancels the rename without committing the title, so
  // the editor does not return and take focus when access comes back.
  if (renamingThreadRef !== null && !canOperateRenamingThread) setRenamingThreadRef(null);
  const renamingThreadKey =
    renamingThreadRef !== null && canOperateRenamingThread
      ? scopedThreadKey(renamingThreadRef)
      : null;
  const [renamingTitle, setRenamingTitle] = useState("");
  const renamingOriginalTitleRef = useRef("");
  const settlingThreadKeysRef = useRef(new Set<string>());
  const threadListRef = useRef<HTMLUListElement | null>(null);
  const searchResultsListRef = useRef<HTMLUListElement | null>(null);
  const sidebarContentRef = useRef<HTMLDivElement | null>(null);
  const dragLabelOffsetRef = useRef(0);
  const listMotionRef = useRef<ReturnType<typeof createSidebarListMotion> | null>(null);
  const shiftGuardRef = useRef<ReturnType<typeof createSidebarShiftGuard> | null>(null);
  const [dragState, setDragState] = useState<{
    readonly activeKey: string;
    readonly activeSection: SidebarSection;
    readonly occurredAt: string;
    readonly activationY: number | null;
    readonly targetSection: SidebarSection | null;
    readonly contextDrag: boolean;
  } | null>(null);
  const dragSensorRef = useRef<SidebarPointerSensor | null>(null);
  const contextDragKeyRef = useRef<string | null>(null);
  const dragScrollRef = useRef<{ readonly viewport: Element; readonly top: number } | null>(null);
  const [actionSweep, setActionSweep] = useState<{
    action: SidebarSweepAction;
    keys: ReadonlySet<string>;
  } | null>(null);
  const snoozingThreadKeysRef = useRef(new Set<string>());
  const removeFromSelection = useThreadSelectionStore((s) => s.removeFromSelection);
  const localProjectsOpen = useLocalProjectsWorkspaceStore((s) => s.open);
  const toggleLocalProjectsWorkspace = useLocalProjectsWorkspaceStore((s) => s.toggleWorkspace);
  const closeLocalProjectsWorkspace = useLocalProjectsWorkspaceStore((s) => s.closeWorkspace);
  const openLocalCreateProjectDialog = useLocalProjectsWorkspaceStore((s) => s.openCreateDialog);
  const openAddProjectCommandPalette = () => {
    if (LOCAL_CUSTOM_DESKTOP) {
      openLocalCreateProjectDialog(null);
      return;
    }
    openCommandPalette({ open: "add-project" });
  };
  const routeThreadRef = resolveActiveThreadRouteRef(
    routeTarget,
    routeDraftThread,
    routeDraftRedirect,
  );
  const routeThreadKey = routeThreadRef ? scopedThreadKey(routeThreadRef) : null;

  const [recentExpanded, setRecentExpanded] = useState(false);
  const [projectsExpanded, setProjectsExpanded] = useLocalStorage(
    PROJECT_SECTION_EXPANDED_KEY,
    true,
    Schema.Boolean,
  );
  const [recentSessionsExpanded, setRecentSessionsExpanded] = useLocalStorage(
    RECENT_SECTION_EXPANDED_KEY,
    true,
    Schema.Boolean,
  );
  const [projectListHeight, setProjectListHeight] = useLocalStorage(
    PROJECT_LIST_HEIGHT_KEY,
    null,
    SIDEBAR_NULLABLE_FINITE_SCHEMA,
  );
  const projectListRef = useRef<HTMLDivElement>(null);
  const [openProjectFolders, setOpenProjectFolders] = useLocalStorage(
    "t3code:sidebar:open-project-folders",
    [] as readonly string[],
    SIDEBAR_STRING_ARRAY_SCHEMA,
  );
  const [projectSelectorExpandedCounts, setProjectSelectorExpandedCounts] = useState<
    Readonly<Record<string, number>>
  >({});
  // A selection made under one scope can hold threads the next scope hides.
  // The viewport outlives the scope and does not anchor, so a new list starts at the top.
  const setProjectScopeKeys = (keys: readonly string[]) => {
    if (splitProjectSidebar) {
      completeSidebarRouteReveal(routeReveal);
      if (keys.length === 1) {
        const project = projectGroupsRef.current.find((group) => group.projectKey === keys[0]);
        if (project)
          useUiStateStore.getState().setProjectExpanded(sidebarFolderExpansionKeys(project), true);
        setRecentSessionsExpanded(true);
      }
    }
    clearSelection();
    setPersistedProjectScopeKeys(keys);
    setRecentExpanded(false);
    scrollSidebarToTop(sidebarContentRef.current);
  };
  // A scope whose project is gone reads as all projects once every snapshot has
  // loaded. The stored keys are left alone, so the scope returns with its project.
  // An archived project's scope reads as all projects, matching the menu.
  const scopeGroups = pickableProjectGroups(projectGroups);
  const folderOrderGroups =
    LOCAL_CUSTOM_DESKTOP && projectSortOrder === "manual" && hasSavedProjectOrder
      ? projectGroups.filter((group) => !group.archived)
      : scopeGroups;
  const archivedProjectKeys = new Set(
    projectGroups.filter((project) => project.archived).map((project) => project.projectKey),
  );
  const chosenProjectScopeKeys = resolveSidebarProjectScopeKeys({
    groups: projectGroups,
    keys: persistedProjectScopeKeys,
    settings: projectGroupingSettings,
    canClearMissingScope: allProjectSnapshotsReady && allProjectConfigsReady,
  }).filter((key) => !archivedProjectKeys.has(key));
  const chosenProjectGroups = folderOrderGroups.filter((project) =>
    chosenProjectScopeKeys.includes(project.projectKey),
  );
  const chosenScopeProjectKeys =
    chosenProjectGroups.length === 0
      ? null
      : new Set(
          chosenProjectGroups.flatMap((project) =>
            project.memberProjectRefs.map(
              (projectRef) => `${projectRef.environmentId}:${projectRef.projectId}`,
            ),
          ),
        );
  const { hiddenKeys: quickDeletedKeys, queue: queueQuickDelete } = useSidebarQuickDelete(
    splitProjectSidebar,
    async (entries) => {
      const { deletedThreadKeys, firstFailure } = await deleteSelectedThreadEntries({
        entries,
        delete: ({ threadRef, confirmedRunning }, deletedThreadKeys) => {
          const current = readThreadShell(threadRef);
          if (!current || (!confirmedRunning && threadRuntimeIsActive(current.runtime))) {
            return Promise.resolve(null);
          }
          return deleteThread(threadRef, { deletedThreadKeys, keepWorktreeUnlessAutomatic: true });
        },
      });
      if (firstFailure) {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt("Failed to delete threads"),
            description:
              thrownErrorMessage(squashAtomCommandFailure(firstFailure), m) ??
              gt("An error occurred."),
          }),
        );
      }
      return deletedThreadKeys;
    },
  );
  const hoveredQuickDelete = useRef<HTMLElement | null>(null);
  const nextKeyboardDeleteAt = useRef(0);
  const shellThreads = useQuietThreadShells();
  const threads =
    quickDeletedKeys.size === 0
      ? shellThreads
      : shellThreads.filter((thread) => {
          const parentId = thread.lineage.parentThreadId;
          return (
            !quickDeletedKeys.has(threadShellKey(thread)) &&
            !(
              thread.lineage.sideChat &&
              parentId &&
              quickDeletedKeys.has(scopedThreadKey(scopeThreadRef(thread.environmentId, parentId)))
            )
          );
        });
  const promotingDraftThreadKeys = usePromotingDraftThreadKeys();
  const listedThreads =
    promotingDraftThreadKeys.length === 0
      ? threads
      : threads.map((thread) =>
          promotingDraftThreadKeys.includes(threadShellKey(thread))
            ? asLaunchingThread(thread)
            : thread,
        );
  const [sessionLayout, setSessionLayout] = useLocalSessionLayout();
  const projectSelectorVisibleThreads = splitProjectSidebar
    ? sortWorkingThreadsBySend(
        listedThreads.filter(
          (thread) =>
            thread.archivedAt === null &&
            (sessionLayout.assigned[threadShellKey(thread)] != null ||
              !isShownUnderParent(
                scopeThreadRef(thread.environmentId, thread.id),
                thread.lineage,
                delegatedUnderParent,
              )),
        ),
      )
    : EMPTY_THREADS;
  const { folders: projectSelectorFolders, filed } = localProjectSessions(
    splitProjectSidebar ? folderOrderGroups : [],
    projectSelectorVisibleThreads,
    sessionLayout,
  );
  const routeRowThreadKey =
    routeThreadRef === null
      ? null
      : splitProjectSidebar
        ? scopedThreadKey(routeThreadRef)
        : scopedThreadKey(resolveListedAncestorThreadRef(routeThreadRef, threads));
  const isSearchingThreads = threadSearchQuery.trim().length > 0;
  // The open draft's first send names its thread in place; a finalized draft reached by
  // navigation resolves through its redirect instead, and still reveals.
  const routeKeyInPlace = routeDraftThread?.promotedTo != null;

  // History, the palette and links can open a thread the scope hides or the list
  // scrolled away; a remount starts at the top, so each mount scrolls to the open
  // thread once. Render decides the widening, so the first frame of the new route
  // already lists the row; the active row's ref callback scrolls to it.
  const { widensScope: revealWidensScope, pendingKey } = resolveSidebarRouteReveal({
    reveal: routeReveal,
    routeKey: routeRowThreadKey,
    routeKeyInPlace,
    isSearching: isSearchingThreads,
    scopedProjectKeys: chosenScopeProjectKeys,
    delegatedUnderParent,
    findThread: (key) => threads.find((candidate) => threadShellKey(candidate) === key),
    includeChildren: splitProjectSidebar,
  });
  const projectScopeKeys = revealWidensScope ? [] : chosenProjectScopeKeys;
  const projectScopeKey = projectScopeKeys.length === 0 ? null : projectScopeKeys.join("\n");
  const toggleProjectScopeKey = (key: string) =>
    setProjectScopeKeys(
      projectScopeKeys.includes(key)
        ? projectScopeKeys.filter((candidate) => candidate !== key)
        : [...projectScopeKeys, key],
    );
  // The widened scope outlives the reveal, so it is written back to the persisted
  // scope. Route changes arrive from history, links and the palette, and only this
  // component holds the project groups that decide a widening, so no single
  // navigation handler can make the write.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes a route reveal's widened project scope back to the persisted sidebar scope and clears selection
  useEffect(() => {
    if (!revealWidensScope) return;
    clearSelection();
    setPersistedProjectScopeKeys([]);
  }, [clearSelection, revealWidensScope, setPersistedProjectScopeKeys]);
  const revealActiveRow = useActiveRowReveal(routeReveal, routeRowThreadKey, routeKeyInPlace);
  const showProjectEnvironments = projectGroupsSpanEnvironments(projectGroups);
  const scratchMachineLabelFor = (
    thread: Pick<SidebarThreadSummary, "environmentId" | "projectId">,
  ) => {
    if (!showProjectEnvironments) return null;
    const project = projectByKey.get(`${thread.environmentId}:${thread.projectId}`);
    if (
      !project ||
      !isScratchProject(project, serverConfigs.get(thread.environmentId)?.scratchWorkspaceRoot)
    ) {
      return null;
    }
    return environmentLabelById.get(thread.environmentId) ?? null;
  };
  // Pinning from a row keeps rows in place while the menu is open.
  const projectScopeItems = useOrderWhileOpen(
    lookupProjectScopeItems,
    (item) => item.value,
    projectScopeMenuState.open,
  );
  const selectedProjectScopeItem =
    projectScopeKeys.length > 1
      ? null
      : (projectScopeItems.find((item) => item.value === (projectScopeKeys[0] ?? "all")) ??
        projectScopeItems[0]!);
  const filteredProjectScopeItems = filterSidebarProjectScopeItems({
    items: projectScopeItems,
    query: projectScopeMenuState.query,
    matches: (item, query) =>
      projectScopeFilter.contains(item, query, (candidate) => candidate.label),
  });
  const scopedProjectGroups = revealWidensScope ? [] : chosenProjectGroups;
  const scopedProjectRefs = scopedProjectGroups.flatMap((project) => project.memberProjectRefs);
  const scopedProjectKeys = revealWidensScope ? null : chosenScopeProjectKeys;
  const threadSearch = useThreadSearch(
    connectedEnvironmentIds,
    threadSearchQuery,
    scopedProjectGroups.length === 0
      ? {}
      : { projectIds: scopedProjectRefs.map((projectRef) => projectRef.projectId) },
  );
  const routeDraftIdForRows = routeTarget?.kind === "draft" ? routeTarget.draftId : null;
  const visibleDraftSessionCount = useComposerDraftStore((store) => {
    let count = 0;
    for (const [draftKey, session] of Object.entries(store.draftThreadsByThreadKey)) {
      if (session.promotedTo != null) {
        continue;
      }
      if (!composerDraftHasUserContent(store.draftsByThreadKey[draftKey])) {
        continue;
      }
      if (
        scopedProjectKeys !== null &&
        !scopedProjectKeys.has(`${session.environmentId}:${session.projectId}`)
      ) {
        continue;
      }
      count += 1;
    }
    return count;
  });

  const openProjectSettings = useStableCallback(
    (projectGroup: SidebarProjectSnapshot, projectRef?: ScopedProjectRef) => {
      if (isMobile) {
        setOpenMobile(false);
      }
      void router.navigate({
        to: "/projects/$projectKey",
        params: {
          projectKey: getSidebarProjectSettingsKey(
            projectGroup,
            projectGroupingSettings,
            projects,
            projectRef,
          ),
        },
      });
    },
  );
  const {
    canPinProjectGroup: canPinProject,
    setProjectGroupPinned,
    toggleProjectGroupPin,
  } = useProjectPin();
  const handleProjectSettings = useStableCallback(
    (
      event: ReactMouseEvent<HTMLElement> | ReactKeyboardEvent<HTMLInputElement>,
      projectGroup: SidebarProjectSnapshot,
    ) => {
      event.preventDefault();
      event.stopPropagation();
      suppressNextScopeChangeRef.current = true;
      dispatchProjectScopeMenu({ type: "project-settings-opened" });
      openProjectSettings(projectGroup);
    },
  );
  const startThreadInProjectFolder = useStableCallback((group: SidebarProjectSnapshot) => {
    if (isMobile) setOpenMobile(false);
    void handleNewThread(scopeProjectRef(group.environmentId, group.id));
  });
  const resetProjectDrag = () => {
    draggedProjectRef.current = null;
    setProjectDrop(null);
  };
  const handleProjectDragStart = (event: ReactDragEvent<HTMLDivElement>) => {
    const key = projectSortKey(event.target);
    if (!key) return;
    draggedProjectRef.current = key;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-t3-project", key);
  };
  const handleProjectDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    const source = draggedProjectRef.current;
    if (source === null) return;
    const target = projectDropLocation(event.currentTarget, event.clientY, source);
    if (!target || source === target.key) {
      setProjectDrop(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setProjectDrop((current) =>
      current?.key === target.key && current.before === target.before ? current : target,
    );
  };
  const handleProjectDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    const source = draggedProjectRef.current;
    if (source === null) return;
    const target = projectDropLocation(event.currentTarget, event.clientY, source);
    resetProjectDrag();
    if (!target || source === target.key) return;
    event.preventDefault();
    const dragged = projectGroups.find((group) => group.projectKey === source);
    const destination = projectGroups.find((group) => group.projectKey === target.key);
    if (!dragged || !destination) return;
    useUiStateStore.getState().reorderProjects(
      [...folderOrderGroups, ...projectGroups.filter((group) => group.archived)].flatMap((group) =>
        group.memberProjects.map((member) => member.physicalProjectKey),
      ),
      dragged.memberProjects.map((member) => member.physicalProjectKey),
      destination.memberProjects.map((member) => member.physicalProjectKey),
      target.before ? "before" : "after",
    );
    if (projectSortOrder !== "manual")
      void updateClientSettings({ sidebarProjectSortOrder: "manual" });
  };
  const handleProjectFolderContextMenu = useStableCallback(
    (
      group: SidebarProjectSnapshot,
      position: { x: number; y: number },
      source: ContextMenuSource,
    ) => {
      const api = readLocalApi();
      if (!api) return;
      void (async () => {
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            [
              { id: "new-thread", label: gt("New thread") },
              ...(splitProjectSidebar
                ? [
                    projectScopeKeys.includes(group.projectKey)
                      ? { id: "clear-filter", label: gt("Show all projects") }
                      : { id: "filter-project", label: gt("Filter threads by project") },
                  ]
                : []),
              { id: "copy-path", label: gt("Copy path") },
              ...(canPinProject(group)
                ? [
                    group.pinned
                      ? { id: "unpin", label: gt("Unpin project"), icon: "pin-off" }
                      : { id: "pin", label: gt("Pin project"), icon: "pin" },
                  ]
                : []),
              { id: "project-settings", label: gt("Project settings"), icon: "settings" },
            ],
            position,
            source,
          ),
        );
        if (clicked._tag === "Failure") return;
        switch (clicked.value) {
          case "new-thread":
            startThreadInProjectFolder(group);
            return;
          case "filter-project":
            setProjectScopeKeys([group.projectKey]);
            return;
          case "clear-filter":
            setProjectScopeKeys([]);
            return;
          case "copy-path":
            copyPathToClipboard(group.workspaceRoot, { path: group.workspaceRoot });
            return;
          case "pin":
          case "unpin":
            setProjectGroupPinned(group, clicked.value === "pin");
            return;
          case "project-settings":
            openProjectSettings(group);
            return;
        }
      })();
    },
  );

  const {
    workingShelfEnabled,
    pinnedThreads,
    draggableThreadKeys,
    activeReorderableThreadKeys,
    activeThreads,
    workingThreads,
    snoozedThreads,
    settledThreads,
    snoozeNow,
    searchableThreads,
    settledVisibleCount,
    settledCount,
    olderSettledShelf,
    hiddenSettledCount,
    showMoreSettled,
    settledShelfExpanded,
    toggleSettledShelf,
    showLocalSettled,
    toggleShowLocalSettled,
    snoozedShelfExpanded,
    toggleSnoozedShelf,
    workingShelfExpanded,
    toggleWorkingShelf,
    projectFolders,
    toggleProjectFolder,
    showMoreFolder,
    sections,
    groupView,
    setGroupView,
    toggleSection,
    hierarchy,
    visibleChildren,
    compactGroups,
    toggleCompact,
    activeAgents,
    expandedChildKeys,
    toggleChildren,
    pinnedRoots,
    renderedSettledThreads,
    visibleSnoozedThreads,
    visibleWorkingThreads,
    visiblePinnedThreads,
    visibleActiveThreads,
    hiddenRecentCount,
    canExpandRecent,
    orderedThreadKeys,
    threadByKey,
    settledThreadKeys,
    snoozedThreadKeys,
    sectionByThreadKey,
    pinnedKeys,
    activeKeys,
    pinnedKeysById,
    activeKeysById,
  } = useSidebarThreads({
    projectScopeKey,
    scopedProjectKeys,
    serverConfigs,
    connectedEnvironmentIds,
    optimisticDrop,
    threads: listedThreads,
    delegatedUnderParent,
    routeRowThreadKey,
    recentExpanded,
    splitSessionList: splitProjectSidebar,
    localLayout: splitProjectSidebar ? sessionLayout : null,
    filed,
    revealThreadKey: isSearchingThreads || routeKeyInPlace ? null : pendingKey,
    folderGroups:
      boringSidebarEnabled || splitProjectSidebar
        ? scopedProjectGroups.length === 0
          ? // An archived project keeps a folder for its active threads, below the rest.
            [...folderOrderGroups, ...projectGroups.filter((project) => project.archived)]
          : scopedProjectGroups
        : null,
    keepEmptyFolders: (group) =>
      scopedProjectGroups.length > 0 || (group.pinned && !group.archived),
  });

  // Ranked across environments as the palette ranks them, so one
  // environment's list does not sit above another's better matches; rows
  // already shown keep their places while slower environments answer.
  const threadByMatchKey =
    threadSearch.matches.length === 0
      ? null
      : new Map(
          searchableThreads.map((thread) => [
            threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
            thread,
          ]),
        );
  const rankedServerMatches =
    threadByMatchKey === null
      ? []
      : rankMessageMatches(
          threadSearch.matches,
          (match) => {
            const thread = threadByMatchKey.get(threadSearchMatchKey(match));
            return thread ? threadSearchSubject(thread, null) : undefined;
          },
          foldSearchQuery(threadSearchQuery),
          // oxlint-disable-next-line react/purity -- Recency ranking samples the clock when the search matches change; the compiler recomputes it only then.
          Date.now(),
          // A list filter, as on mobile: a pick would move rows unexplained.
          { picks: false },
        );
  const serverMatchByKey = new Map(
    rankedServerMatches.map((match) => [threadSearchMatchKey(match), match] as const),
  );
  const [shownMessageOrder, setShownMessageOrder] = useState<ShownOrder | null>(null);
  const messageOrder = nextShownOrder(
    shownMessageOrder,
    threadSearch.query,
    [...serverMatchByKey.keys()],
    Number.POSITIVE_INFINITY,
  );
  if (messageOrder !== shownMessageOrder) setShownMessageOrder(messageOrder);
  const { titleMatches: threadTitleResults, contentMatches: threadContentResults } =
    searchSidebarThreads(searchableThreads, threadSearchQuery, new Set(messageOrder.keys));
  const matchingThreads = [...threadTitleResults, ...threadContentResults];
  const threadSearchResults = hierarchy
    ? [
        ...new Map(
          matchingThreads.flatMap((thread) => {
            const context = hierarchy
              .ancestorsOf(threadShellKey(thread))
              .reverse()
              .map((key) => hierarchy.byKey.get(key)!);
            return [...context, thread].map((entry) => [threadShellKey(entry), entry] as const);
          }),
        ).values(),
      ]
    : matchingThreads;
  // Only rows listed for their messages show one, and open find on it.
  const threadSearchMatchByKey = new Map(
    threadContentResults.flatMap((thread) => {
      const key = threadSearchMatchKey({
        environmentId: thread.environmentId,
        threadId: thread.id,
      });
      const match = serverMatchByKey.get(key);
      return match ? [[key, match] as const] : [];
    }),
  );
  const threadSearchResultKeys = threadSearchResults.map((thread) =>
    scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
  );

  // The highlight follows its thread, so rows that arrive late do not move
  // it under Enter; a new query starts at the top.
  const activeSearchResultIndex = Math.max(
    0,
    searchHighlightKey === null ? 0 : threadSearchResultKeys.indexOf(searchHighlightKey),
  );
  const setActiveSearchResultIndex = (index: number | ((index: number) => number)) =>
    setSearchHighlightKey(
      threadSearchResultKeys[
        typeof index === "function" ? index(activeSearchResultIndex) : index
      ] ?? null,
    );
  const moveSearchHighlight = (step: 1 | -1) => {
    const count = threadSearchResults.length;
    setActiveSearchResultIndex((activeSearchResultIndex + step + count) % count);
  };

  const orderedThreadKeysRef = useRef(orderedThreadKeys);
  // Read changing maps/sets through refs so streamed events preserve row callbacks.
  const threadByKeyRef = useRef(threadByKey);
  const settledThreadKeysRef = useRef(settledThreadKeys);
  const snoozedThreadKeysRef = useRef(snoozedThreadKeys);

  const { draftIds, routeDraftComposer } = useSidebarDrafts(scopedProjectKeys, routeDraftIdForRows);
  // Draft rows sit above the threads, so jumps and traversal reach them first.
  // Search hides them, so they drop out while it is open.
  const listedDraftIds = isSearchingThreads ? EMPTY_DRAFT_IDS : draftIds;
  const draftIdByRowKey = new Map<string, DraftId>(listedDraftIds.map((id) => [`draft:${id}`, id]));
  const orderedRowKeys = [...draftIdByRowKey.keys(), ...orderedThreadKeys];
  const routeDraftRowKey = `draft:${routeDraftIdForRows}`;
  const routeRowKey = draftIdByRowKey.has(routeDraftRowKey) ? routeDraftRowKey : routeRowThreadKey;

  const jumpLabelByKey = (() => {
    const mapping = new Map<string, string>();
    for (const [index, rowKey] of orderedRowKeys.entries()) {
      const jumpCommand = threadJumpCommandForIndex(index);
      if (!jumpCommand) break;
      const label = shortcutLabelForCommand(keybindings, jumpCommand);
      if (label) mapping.set(rowKey, label);
    }
    return mapping;
  })();

  const navigateToThread = (
    threadRef: ScopedThreadRef,
    options?: { keepSidebarOpen?: boolean },
  ) => {
    if (LOCAL_CUSTOM_DESKTOP && useLocalProjectsWorkspaceStore.getState().open) {
      closeLocalProjectsWorkspace();
    }
    if (useThreadSelectionStore.getState().selectedThreadKeys.size > 0) {
      clearSelection();
    }
    if (hierarchy) acknowledgeAgents(hierarchy.agentsOf(scopedThreadKey(threadRef)));
    setSelectionAnchor(scopedThreadKey(threadRef));
    if (isMobile && !options?.keepSidebarOpen) {
      setOpenMobile(false);
    }
    return router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  };

  const quickDeleteNeighbor = (threadRef: ScopedThreadRef, skipSideChats: boolean) => {
    const key = scopedThreadKey(threadRef);
    const rows = Array.from(
      sidebarContentRef.current?.querySelectorAll<HTMLElement>("[data-sidebar-quick-delete]") ?? [],
    ).filter((row) => !row.closest("[hidden], [inert]"));
    const index = rows.findIndex((row) => row.dataset.sidebarQuickDelete === key);
    if (index === -1) return null;
    return (
      [...rows.slice(index + 1), ...rows.slice(0, index).reverse()].find((row) => {
        const ref = parseScopedThreadKey(row.dataset.sidebarQuickDelete ?? "");
        if (!ref || quickDeletedKeys.has(scopedThreadKey(ref))) return false;
        if (!skipSideChats || ref.environmentId !== threadRef.environmentId) return true;
        const shell = readThreadShell(ref);
        return !(shell?.lineage.sideChat && shell.lineage.parentThreadId === threadRef.threadId);
      }) ?? null
    );
  };

  const requestQuickDelete = useStableCallback(
    async (threadRef: ScopedThreadRef, source: "pointer" | "keyboard") => {
      if (!readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)) return;
      const shell = readThreadShell(threadRef);
      if (!shell) return;
      const running = threadRuntimeIsActive(shell.runtime);
      if (running && source === "pointer") {
        const api = readLocalApi();
        if (!api) return;
        const confirmation = await settlePromise(() =>
          api.dialogs.confirm(
            [
              gt('Delete thread "{title}"?', { title: shell.title }),
              gt("This permanently clears conversation history for this thread."),
            ].join("\n"),
            { variant: "destructive" },
          ),
        );
        if (confirmation._tag === "Failure" || !confirmation.value) return;
      }
      const skipped = running && source === "keyboard";
      const neighbor = quickDeleteNeighbor(threadRef, !skipped);
      if (!skipped && !queueQuickDelete(threadRef, running)) return;
      hoveredQuickDelete.current = neighbor;
      neighbor?.focus();
      if (skipped || readRouteThreadKey(router) !== scopedThreadKey(threadRef)) return;
      const adjacent = parseScopedThreadKey(neighbor?.dataset.sidebarQuickDelete ?? "");
      if (adjacent) {
        keepSidebarFocusOnThreadNavigation(adjacent);
        void navigateToThread(adjacent, { keepSidebarOpen: true });
      } else void router.navigate({ to: "/", replace: true });
    },
  );

  const onQuickDeleteKeyDown = useStableCallback((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey ||
      (event.key !== "Backspace" && event.key !== "Delete") ||
      isEditableFocused(event.target) ||
      isCommandPaletteOpen() ||
      isModelPickerOpen()
    )
      return;
    const active = document.activeElement;
    if (active?.closest("[data-terminal-owner], [role=menu]")) return;
    const focused =
      active?.closest<HTMLElement>("[data-sidebar-quick-delete]") ??
      active
        ?.closest("[data-thread-item]")
        ?.querySelector<HTMLElement>("[data-sidebar-quick-delete]");
    const row = focused ?? hoveredQuickDelete.current;
    if (!row?.isConnected || row.closest("[hidden], [inert]")) return;
    const dialog = active?.closest("[role=dialog]");
    if (dialog && !dialog.contains(row)) return;
    const threadRef = parseScopedThreadKey(row.dataset.sidebarQuickDelete ?? "");
    if (!threadRef) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.timeStamp < nextKeyboardDeleteAt.current) return;
    nextKeyboardDeleteAt.current = event.timeStamp + 200;
    void requestQuickDelete(threadRef, "keyboard");
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Listens for Delete when the pointer is over a row and focus is elsewhere.
  useEffect(() => {
    if (!splitProjectSidebar) return;
    window.addEventListener("keydown", onQuickDeleteKeyDown);
    return () => window.removeEventListener("keydown", onQuickDeleteKeyDown);
  }, [onQuickDeleteKeyDown]);

  const handleThreadFileDrop = async (threadRef: ScopedThreadRef, files: File[]) => {
    const dropId = queuePendingFileDrop({ threadRef, files });
    const landedBefore =
      router.buildLocation({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(threadRef),
      }).pathname === router.state.location.pathname;
    if (landedBefore) return;

    try {
      await navigateToThread(threadRef);
      const landed =
        router.buildLocation({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(threadRef),
        }).pathname === router.state.location.pathname;
      if (!landed) clearPendingFileDrop(dropId);
    } catch {
      clearPendingFileDrop(dropId);
    }
  };

  const navigateToDraft = (draftId: DraftId) => {
    if (LOCAL_CUSTOM_DESKTOP && useLocalProjectsWorkspaceStore.getState().open) {
      closeLocalProjectsWorkspace();
    }
    clearSelection();
    if (isMobile) {
      setOpenMobile(false);
    }
    void router.navigate({ to: "/draft/$draftId", params: { draftId } });
  };

  const clearThreadSearch = () => {
    setThreadSearchQuery("");
    setSearchHighlightKey(null);
  };
  const selectThreadSearchResult = (thread: EnvironmentThreadShell) => {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    // A row listed for a message match opens find on it, as the palette does.
    const match = threadSearchMatchByKey.get(
      threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
    );
    const query = threadSearch.query;
    clearThreadSearch();
    navigateToThread(ref);
    if (match) openThreadFindOnQuery(scopedThreadKey(ref), findForMessageMatch(match, query));
  };
  const handleThreadSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && isSearchingThreads) {
      event.preventDefault();
      event.stopPropagation();
      clearThreadSearch();
      return;
    }
    if (threadSearchResults.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveSearchHighlight(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveSearchHighlight(-1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const result = threadSearchResults[activeSearchResultIndex];
      if (result) selectThreadSearchResult(result);
    }
  };

  // The ref write stops the compiler memoizing this, and every row receives it.
  const startThreadRename = useStableCallback((threadRef: ScopedThreadRef, title: string) => {
    if (!readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)) return;
    setRenamingThreadRef(threadRef);
    setRenamingTitle(title);
    renamingOriginalTitleRef.current = title;
  });
  const cancelThreadRename = () => setRenamingThreadRef(null);
  const commitThreadRename = (threadRef: ScopedThreadRef, title: string) => {
    const originalTitle = renamingOriginalTitleRef.current;
    void (async () => {
      if (!readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)) return;
      const trimmed = title.trim();
      setRenamingThreadRef(null);
      if (trimmed.length === 0) {
        toastManager.add({ type: "warning", title: gt("Thread title cannot be empty") });
        return;
      }
      if (trimmed === originalTitle) return;
      const result = await updateThreadMetadata({
        environmentId: threadRef.environmentId,
        input: { threadId: threadRef.threadId, title: trimmed },
      });
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt("Failed to rename thread"),
            description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
          }),
        );
      }
    })();
  };

  const zhSidebar = useIsZhLocale();
  const visibleParent =
    splitProjectSidebar && !localProjectsOpen && !isSearchingThreads && !modalOpen
      ? routeThreadKey
      : null;
  const completionBatch = visibleParent
    ? JSON.stringify(
        activeAgents.flatMap((agent) =>
          agentStage(agent) === "completed"
            ? [[threadShellKey(agent), threadCompletionKey(agent)]]
            : [],
        ),
      )
    : "[]";
  const confirmVisible = useStableCallback(() => {
    const activity = getDocumentActivity();
    if (visibleParent && activity.visible && activity.focused) acknowledgeAgents(activeAgents);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A background window must not consume child notifications, and rapid navigation skips transient parents.
  useEffect(() => {
    if (!visibleParent || completionBatch === "[]") return;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(confirmVisible, 400);
    };
    schedule();
    const unsubscribe = subscribeDocumentActivity(schedule);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [visibleParent, completionBatch, confirmVisible]);

  const readOpensPullRequestsInRightPanel = useStableCallback(() => routeThreadRef !== null);
  const handleThreadClick = (event: ReactMouseEvent, threadRef: ScopedThreadRef) => {
    if (isSidebarNestedLinkClick(event.target)) return;
    const isMac = isMacPlatform(navigator.platform);
    const isModClick = isMac ? event.metaKey : event.ctrlKey;
    const threadKey = scopedThreadKey(threadRef);
    if (isModClick) {
      event.preventDefault();
      toggleThreadSelection(threadKey);
      return;
    }
    if (event.shiftKey) {
      event.preventDefault();
      rangeSelectTo(threadKey, orderedThreadKeysRef.current);
      return;
    }
    if (isTrailingDoubleClick(event.detail)) {
      return;
    }
    if (LOCAL_CUSTOM_DESKTOP) {
      const shell = readThreadShell(threadRef);
      if (shell?.source?.subagentRoot && !shell.latestRun) acknowledgeAgents([shell], true);
      else if (shell) acknowledgeSidebarCompletion(threadKey, shell.latestRun);
    }
    navigateToThread(threadRef);
  };

  // Snapshot navigation before partition mutation; background parks use a null plan.
  const planForwardNavigation = (
    threadKey: string,
    coParkingKeys?: ReadonlySet<string>,
  ): (() => void) | null => {
    if (readRouteThreadKey(router) !== threadKey) return null;
    const shell = threadByKeyRef.current.get(threadKey);
    const orderedKeys = orderedThreadKeysRef.current;
    const settledKeys = settledThreadKeysRef.current;
    const snoozedKeys = snoozedThreadKeysRef.current;
    const currentIndex = orderedKeys.indexOf(threadKey);
    const nextCardKey =
      currentIndex === -1
        ? null
        : ([...orderedKeys.slice(currentIndex + 1), ...orderedKeys.slice(0, currentIndex)].find(
            (key) => !settledKeys.has(key) && !snoozedKeys.has(key) && !coParkingKeys?.has(key),
          ) ?? null);
    const nextThread = nextCardKey ? threadByKeyRef.current.get(nextCardKey) : null;
    return nextThread
      ? () => navigateToThread(scopeThreadRef(nextThread.environmentId, nextThread.id))
      : shell
        ? () => void handleNewThread(scopeProjectRef(shell.environmentId, shell.projectId))
        : () => void router.navigate({ to: "/" });
  };

  const attemptSettle = (
    threadRef: ScopedThreadRef,
    opts: { coSettlingKeys?: ReadonlySet<string> } = {},
  ) => {
    void (async () => {
      const threadKey = scopedThreadKey(threadRef);
      if (settlingThreadKeysRef.current.has(threadKey)) return;
      settlingThreadKeysRef.current.add(threadKey);
      const navigateAfterSettle = planForwardNavigation(threadKey, opts.coSettlingKeys);
      const result = await settleThread(threadRef);
      settlingThreadKeysRef.current.delete(threadKey);
      if (result._tag === "Failure") {
        if (!isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt("Failed to settle thread"),
              description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
            }),
          );
        }
        return;
      }
      if (
        shouldNavigateAfterThreadPark({
          threadKey,
          currentThreadKey: readRouteThreadKey(router),
          action: "settle",
          now: new Date().toISOString(),
          thread: readThreadShell(threadRef),
        })
      ) {
        navigateAfterSettle?.();
      }
    })();
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this sidebar's settle handler in the module-level settleAndAdvance registry
  useEffect(() => registerSettleAndAdvance(attemptSettle), [attemptSettle]);
  const settleThreads = (threadKeys: readonly string[]) => {
    const coSettlingKeys = new Set(threadKeys);
    for (const threadKey of threadKeys) {
      const thread = threadByKeyRef.current.get(threadKey);
      if (!thread || thread.settledOverride === "settled") continue;
      attemptSettle(scopeThreadRef(thread.environmentId, thread.id), { coSettlingKeys });
    }
  };
  const attemptUnsettle = (threadRef: ScopedThreadRef) => {
    void (async () => {
      const result = await unsettleThread(threadRef);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt("Failed to un-settle thread"),
            description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
          }),
        );
      }
    })();
  };
  const attemptUnsnooze = (threadRef: ScopedThreadRef) => {
    void (async () => {
      const result = await unsnoozeThread(threadRef);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt("Failed to wake thread"),
            description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
          }),
        );
      }
    })();
  };
  const restrictBelowPins: Modifier = (args) =>
    restrictBelowSidebarLabel(args, dragLabelOffsetRef.current);
  const dndModifiers = [
    restrictToVerticalAxis,
    restrictBelowPins,
    restrictToFirstScrollableAncestor,
  ];
  const attachListMotionRef = (node: HTMLUListElement) => {
    threadListRef.current = node;
    const motion = createSidebarListMotion(node);
    listMotionRef.current = motion;
    motion.update(false);
    const shiftGuard = createSidebarShiftGuard(node);
    shiftGuardRef.current = shiftGuard;
    return () => {
      // Search replaces this list while the Sidebar stays mounted, and a drag
      // whose rows are gone can never drop. The compiler memoizes this callback
      // with no deps (it reads only refs), so the cleanup runs only on unmount.
      dragSensorRef.current?.cancel();
      motion.dispose();
      shiftGuard.dispose();
      if (listMotionRef.current === motion) listMotionRef.current = null;
      if (shiftGuardRef.current === shiftGuard) shiftGuardRef.current = null;
      if (threadListRef.current === node) threadListRef.current = null;
    };
  };

  const attachTreeRef = useStableCallback((node: HTMLUListElement) => {
    const detachMotion = attachListMotionRef(node);
    const detachTree = attachSidebarTree(node);
    return () => {
      detachTree?.();
      detachMotion();
    };
  });

  // Folder rows use a floating preview. The custom desktop handles their local order on release.
  const isContextDrag =
    projectFolders !== null ||
    dragState?.contextDrag === true ||
    dragState?.activeSection === "working";
  const dragTargetSection = isContextDrag ? null : (dragState?.targetSection ?? null);
  const sourceFolder = useRef<string | null>(null);
  const sessionDrag = useLocalSessionDrag({
    expand(section, project) {
      if (section === "recent") {
        if (!recentSessionsExpanded) setRecentSessionsExpanded(true);
        return;
      }
      if (!projectsExpanded) setProjectsExpanded(true);
      if (project !== null && !openProjectFolders.includes(project)) {
        setOpenProjectFolders((keys) => [...new Set([...keys, project])]);
      }
    },
    accept(target) {
      const key = contextDragKeyRef.current;
      const { anchor, project } = target;
      if (!key || (anchor === key && sourceFolder.current === project)) return false;
      if (project !== null || sourceFolder.current !== null) return true;
      // A local reorder cannot pin, reparent or change the date of a thread.
      const section = sectionByThreadKey.get(key);
      if (!anchor || section !== sectionByThreadKey.get(anchor)) return false;
      const parent = hierarchy?.parentByKey.get(key);
      if (parent !== hierarchy?.parentByKey.get(anchor)) return false;
      if (section === "pinned") return true;
      if (section !== "active") return false;
      if (parent || groupView === "status") return true;
      const sameGroup = (rows: readonly EnvironmentThreadShell[]) =>
        rows.some((row) => threadShellKey(row) === key) &&
        rows.some((row) => threadShellKey(row) === anchor);
      return (
        sections.some(({ allThreads }) => sameGroup(allThreads)) ||
        projectFolders?.some(({ threads }) => sameGroup(threads)) === true
      );
    },
    place(target) {
      const key = contextDragKeyRef.current;
      if (!key) return;
      const source = sourceFolder.current;
      const folder = projectSelectorFolders.find(
        ({ group }) => group.projectKey === target.project,
      );
      if (target.project !== null && !folder) return;
      const rows = folder ? folder.threads.map(threadShellKey) : orderedThreadKeys;
      const keys =
        source === null && target.project !== null
          ? contextDragThreads().map(scopedThreadKey)
          : [key];
      const destination =
        target.anchor === key ? { ...target, anchor: null, after: false } : target;
      setSessionLayout((current) => placeLocalSessions(current, keys, source, destination, rows));
      if (folder) {
        const folderKey = folder.group.projectKey;
        setProjectsExpanded(true);
        setOpenProjectFolders((open) => [...new Set([...open, folderKey])]);
      } else {
        setRecentSessionsExpanded(true);
        if (source !== null && projectScopeKeys.length) setProjectScopeKeys([]);
      }
    },
  });
  const finishThreadDrag = (started: boolean) => {
    sessionDrag.clear();
    sourceFolder.current = null;
    dragSensorRef.current = null;
    contextDragKeyRef.current = null;
    dragScrollRef.current = null;
    endThreadContextDrag();
    if (started) {
      listMotionRef.current?.release();
      setDragState(null);
    }
  };
  const attachDragSensor = (sensor: SidebarPointerSensor) => {
    dragSensorRef.current = sensor;
  };
  const cancelThreadDrag = () => {
    dragSensorRef.current?.cancel();
  };
  const contextDragThreads = (): ReadonlyArray<ScopedThreadRef> => {
    const key = contextDragKeyRef.current;
    if (key === null) return [];
    const selected = useThreadSelectionStore.getState().selectedThreadKeys;
    const keys = selected.has(key) ? [...selected] : [key];
    return keys.flatMap((candidate) => {
      const ref = parseScopedThreadKey(candidate);
      return ref ? [ref] : [];
    });
  };
  const pointerOutsideThreadList = (point: { x: number; y: number }) => {
    // Search results replace the thread list, so only one of them is mounted.
    const bounds = (threadListRef.current ?? searchResultsListRef.current)?.getBoundingClientRect();
    return bounds !== undefined && (point.x < bounds.left || point.x > bounds.right);
  };
  // The path out of the list often crosses dnd-kit's edge zone, which autoscrolls the sidebar.
  const restoreDragScroll = () => {
    const scroll = dragScrollRef.current;
    if (scroll && scroll.viewport.scrollTop !== scroll.top) scroll.viewport.scrollTop = scroll.top;
  };
  const moveThreadContextDrag = (point: { x: number; y: number }) => {
    if (splitProjectSidebar && !searchResultsListRef.current) {
      sessionDrag.move(point);
      const ref = parseScopedThreadKey(contextDragKeyRef.current ?? "");
      moveThreadContextDragGhost(point, {
        title: (ref && readThreadShell(ref)?.title.trim()) || gt("Thread"),
        count:
          sourceFolder.current || !pointerOutsideThreadList(point)
            ? 1
            : contextDragThreads().length,
      });
      return true;
    }
    // Search results cannot reorder, so their context preview starts inside the list.
    const contextDrag = searchResultsListRef.current !== null || pointerOutsideThreadList(point);
    setDragState((current) =>
      current === null || current.contextDrag === contextDrag
        ? current
        : { ...current, contextDrag },
    );
    if (!contextDrag) {
      endThreadContextDrag();
      return false;
    }
    restoreDragScroll();
    const threads = contextDragThreads();
    const threadRef = parseScopedThreadKey(contextDragKeyRef.current ?? "");
    const title = (threadRef && readThreadShell(threadRef)?.title.trim()) || gt("Thread");
    moveThreadContextDragGhost(point, { title, count: threads.length });
    return true;
  };
  const dropThreadContextDrag = (point: { x: number; y: number }) => {
    if (splitProjectSidebar && !searchResultsListRef.current && sessionDrag.drop(point)) {
      return true;
    }
    if (!pointerOutsideThreadList(point)) return false;
    restoreDragScroll();
    dropThreadContext(point, contextDragThreads());
    return true;
  };
  // useSensor memoizes options identity; fresh options rebuild DndContext and every sortable row.
  const pointerSensorOptions = {
    distance: SIDEBAR_DRAG_DISTANCE,
    onAttach: attachDragSensor,
    onFinish: finishThreadDrag,
    onMove: moveThreadContextDrag,
    onDrop: dropThreadContextDrag,
  };
  const dndSensors = useSensors(useSensor(SidebarPointerSensor, pointerSensorOptions));
  const startProjectSessionDrag = (event: PointerEvent, key: string, project: string) => {
    if (!event.isPrimary || event.button !== 0 || dragSensorRef.current || isSearchingThreads)
      return;
    dragSensorRef.current = new SidebarPointerSensor({
      active: key,
      event,
      options: pointerSensorOptions,
      onPending: () => {},
      onStart: () => {
        contextDragKeyRef.current = key;
        sourceFolder.current = project;
        listMotionRef.current?.suspend();
      },
      onMove: () => {},
      onEnd: () => {},
      onAbort: () => {},
      onCancel: () => {},
    });
  };
  const sectionByThreadKeyRef = useRef(sectionByThreadKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes committed list data to refs read by stable drag and sweep callbacks
  useLayoutEffect(() => {
    projectGroupsRef.current = projectGroups;
    orderedThreadKeysRef.current = orderedThreadKeys;
    threadByKeyRef.current = threadByKey;
    settledThreadKeysRef.current = settledThreadKeys;
    snoozedThreadKeysRef.current = snoozedThreadKeys;
    sectionByThreadKeyRef.current = sectionByThreadKey;
  });
  const startActionSweep = useStableCallback(
    (threadRef: ScopedThreadRef, action: SidebarSweepAction, event: PointerEvent) => {
      const originKey = scopedThreadKey(threadRef);
      const originSection = sectionByThreadKeyRef.current.get(originKey);
      const canApply = (key: string) => {
        const thread = threadByKeyRef.current.get(key);
        return (
          thread !== undefined &&
          sectionByThreadKeyRef.current.get(key) === originSection &&
          serverConfigs.has(thread.environmentId)
        );
      };
      let targetKey: string | null = null;
      let sweptKeys: string[] = [];
      const sweepTo = (key: string | null) => {
        if (key === null || key === targetKey) return;
        targetKey = key;
        sweptKeys = resolveSidebarSweepKeys(orderedThreadKeysRef.current, originKey, key, canApply);
        setActionSweep({ action, keys: new Set(sweptKeys) });
      };
      dragSensorRef.current = new SidebarPointerSensor({
        active: originKey,
        event,
        options: {
          distance: SIDEBAR_DRAG_DISTANCE,
          onAttach: () => {},
          onFinish: () => {
            dragSensorRef.current = null;
            setActionSweep(null);
          },
        },
        onPending: () => {},
        onStart: () => sweepTo(originKey),
        onMove: ({ y }) =>
          sweepTo(threadListRef.current && sidebarThreadKeyAtY(threadListRef.current, y)),
        onEnd: () => {
          const keys = sweptKeys.filter(canApply);
          if (action === "settle") {
            settleThreads(keys);
            return;
          }
          for (const key of keys) {
            const ref = parseScopedThreadKey(key);
            if (ref === null) continue;
            if (action === "unsettle") attemptUnsettle(ref);
            else attemptUnsnooze(ref);
          }
        },
        onCancel: () => {},
        onAbort: () => {},
      });
    },
  );
  // Release during render when server state catches up so canonical order appears in the same frame.
  if (
    optimisticDrop !== null &&
    isOptimisticDropReleased({
      optimisticDrop,
      threads,
      pinnedKeys,
      activeKeys,
      now: snoozeNow,
    })
  ) {
    setOptimisticDrop(null);
  }
  const attemptPin = (threadRef: ScopedThreadRef) => {
    void (async () => {
      const result = await pinThread(threadRef);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt("Failed to pin thread"),
            description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
          }),
        );
      }
    })();
  };
  const attemptUnpin = (threadRef: ScopedThreadRef) => {
    void (async () => {
      const result = await confirmAndUnpinThread(threadRef);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt("Failed to unpin thread"),
            description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
          }),
        );
      }
    })();
  };

  const handleThreadDragStart = (event: DragStartEvent) => {
    const activeKey = String(event.active.id);
    contextDragKeyRef.current = activeKey;
    const activeSection = sectionByThreadKey.get(activeKey);
    if (activeSection === undefined) return;
    listMotionRef.current?.suspend();
    const list = threadListRef.current;
    const viewport = list?.closest('[data-slot="scroll-area-viewport"]');
    dragScrollRef.current = viewport ? { viewport, top: viewport.scrollTop } : null;
    const header = list?.querySelector<HTMLElement>('[data-testid="sidebar-pinned-header"]');
    if (list && header) {
      const listRect = list.getBoundingClientRect();
      const scale = list.offsetWidth > 0 ? listRect.width / list.offsetWidth : 1;
      dragLabelOffsetRef.current =
        header.getBoundingClientRect().top - listRect.top + SIDEBAR_DRAG_LABEL_HEIGHT * scale;
    } else {
      dragLabelOffsetRef.current = 0;
    }
    setDragState({
      activeKey,
      activeSection,
      targetSection: activeSection,
      contextDrag: false,
      occurredAt: new Date().toISOString(),
      activationY:
        event.activatorEvent instanceof PointerEvent ? event.activatorEvent.clientY : null,
    });
  };
  const hasProjectFolders = projectFolders !== null && projectFolders.length > 0;
  const sidebarListItemsFresh = ((): readonly SidebarListItem[] => {
    const rowsOf = (
      list: readonly EnvironmentThreadShell[],
      section: SidebarSection,
    ): SidebarListItem[] =>
      list.map((thread) => {
        const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
        return { kind: "thread", key, section };
      });
    // Boring mode keeps a pinned open project or one the user filtered to, so it can start a thread.
    if (
      !hasProjectFolders &&
      pinnedThreads.length +
        activeThreads.length +
        workingThreads.length +
        snoozedThreads.length +
        settledCount ===
        0
    ) {
      return [];
    }
    const items: SidebarListItem[] = [{ kind: "marker", marker: "pinned-header" }];
    const pinnedRows = rowsOf(visiblePinnedThreads, "pinned");
    items.push(...pinnedRows);
    items.push({ kind: "marker", marker: "pinned-divider" });
    const activeRows = rowsOf(visibleActiveThreads, "active");
    items.push({ kind: "marker", marker: "active-placeholder" });
    items.push(...activeRows);
    if (workingThreads.length > 0) {
      items.push({ kind: "marker", marker: "working-header" });
      items.push(...rowsOf(visibleWorkingThreads, "working"));
    }
    if (snoozedThreads.length > 0) {
      items.push({ kind: "marker", marker: "snoozed-header" });
      items.push(...rowsOf(visibleSnoozedThreads, "snoozed"));
    }
    items.push({ kind: "marker", marker: "settled-header" });
    const settledRows = rowsOf(renderedSettledThreads, "settled");
    items.push({ kind: "marker", marker: "settled-placeholder" });
    items.push(...settledRows);
    return items;
  })();
  // Preserve the list while streamed updates leave order unchanged to retain row memoization.
  const sidebarListItemsKey = sidebarListItemsFresh
    .map((item) => (item.kind === "thread" ? item.section + ":" + item.key : item.marker))
    .join("\n");
  const [sidebarListItemsState, setSidebarListItems] = useState(sidebarListItemsFresh);
  const [sidebarListItemsKeyState, setSidebarListItemsKeyState] = useState(sidebarListItemsKey);
  let sidebarListItems = sidebarListItemsState;
  if (sidebarListItemsKeyState !== sidebarListItemsKey) {
    setSidebarListItemsKeyState(sidebarListItemsKey);
    setSidebarListItems(sidebarListItemsFresh);
    // Update the local list too; threadByKey already omits rows moved into collapsed shelves.
    sidebarListItems = sidebarListItemsFresh;
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels the dnd-kit drag sensor when the dragged row leaves the list
  useEffect(() => {
    if (
      dragState !== null &&
      !(splitProjectSidebar
        ? threadByKey.has(dragState.activeKey)
        : sidebarListItems.some(
            (item) => item.kind === "thread" && item.key === dragState.activeKey,
          ))
    ) {
      cancelThreadDrag();
    }
  }, [cancelThreadDrag, dragState, sidebarListItems, threadByKey]);
  // Only order, section, or draft changes need layout reads and motion.
  const listMotionLayoutKey = [
    sidebarListItemsKey,
    projectFolders
      ?.map((folder) => `${folder.group.projectKey}:${folder.threads.length}`)
      .join("\n") ?? "",
    splitProjectSidebar ? orderedThreadKeys.join("\n") : "",
    visibleDraftSessionCount,
    routeDraftIdForRows ?? "",
  ].join("\0");
  const listMotionAnimate =
    dragState === null && sidebarListItems.length + visibleDraftSessionCount > 0;
  // Cache on both fields so layout-key changes trigger the effect even when animate is unchanged.
  const listMotionPass = { layoutKey: listMotionLayoutKey, animate: listMotionAnimate };
  const shelfExpansionKey = [workingShelfExpanded, snoozedShelfExpanded, settledShelfExpanded].join(
    ":",
  );
  const previousShelfExpansionKeyRef = useRef(shelfExpansionKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records moved rows and updates list motion after each layout-affecting commit
  useLayoutEffect(() => {
    shiftGuardRef.current?.update();
    // Shelf rows would travel over stationary headers below the bottom-anchored shelf.
    const shelvesUnchanged = previousShelfExpansionKeyRef.current === shelfExpansionKey;
    previousShelfExpansionKeyRef.current = shelfExpansionKey;
    listMotionRef.current?.update(listMotionPass.animate && shelvesUnchanged);
  }, [listMotionPass, shelfExpansionKey]);
  const handleThreadDragOver = (event: DragOverEvent) => {
    const target = event.over
      ? resolveSidebarDropTarget(sidebarListItems, String(event.active.id), String(event.over.id))
      : null;
    setDragState((current) =>
      current === null || current.activeKey !== String(event.active.id)
        ? current
        : { ...current, targetSection: target?.section ?? null },
    );
  };
  const sortableIds = splitProjectSidebar
    ? orderedThreadKeys
    : sidebarListItems.map(sidebarListItemId);
  // Keep non-drag orders constant to preserve sorting strategy and row identity during streaming.
  const { settledOrder: draggedSettledOrder, activeOrder: draggedActiveOrder } =
    dragState === null
      ? NO_DRAGGED_ORDERS
      : resolveDraggedOrders({
          drag: dragState,
          threadByKey,
          settledThreads,
          activeThreads,
          workingShelfEnabled,
        });
  const sidebarSortingStrategy = createSidebarSortingStrategy({
    items: sidebarListItems,
    enabled: !isContextDrag,
    boundaryLabelHeight: SIDEBAR_DRAG_LABEL_HEIGHT,
    settledOrder: draggedSettledOrder,
    ...(draggedActiveOrder === undefined ? {} : { activeOrder: draggedActiveOrder }),
    settledExpanded: settledShelfExpanded,
    settledVisibleCount,
    routeThreadKey: routeRowThreadKey,
    snoozedThreadCount: snoozedThreads.length,
  });
  const draggedThreadKey = dragState?.activeKey;
  const draggedFromSection = dragState?.activeSection;
  const dragActivationY = dragState?.activationY;
  const dndCollisionDetection = (() => {
    if (draggedThreadKey === undefined || draggedFromSection === undefined)
      return createSidebarCollisionDetection(() => true);
    const source = threadByKey.get(draggedThreadKey);
    if (source === undefined) return createSidebarCollisionDetection(() => false);
    return createSidebarCollisionDetection(
      (id) => {
        const target = resolveSidebarDropTarget(sidebarListItems, draggedThreadKey, id);
        if (target === null) return false;
        return (
          planSidebarThreadDrop({
            activeKey: draggedThreadKey,
            activeSection: draggedFromSection,
            activePinned: source.pinnedAt != null,
            activeSettled: source.settledOverride === "settled",
            supportsSettlement: serverConfigs.has(source.environmentId),
            target,
            pinnedOrder: pinnedKeys,
            pinnedKeysById,
            reorderableKeys: draggableThreadKeys,
            activeOrder: activeKeys,
            activeKeysById,
            activeReorderableKeys: activeReorderableThreadKeys,
            activeTimeOrdered: workingShelfEnabled,
          }).kind !== "none"
        );
      },
      {
        items: sidebarListItems,
        activationY: dragActivationY ?? null,
      },
    );
  })();
  const handleThreadDragEnd = (event: DragEndEvent) => {
    if (projectFolders !== null) return;
    const activeKey = String(event.active.id);
    const activeSection = sectionByThreadKey.get(activeKey);
    const target =
      event.over === null
        ? null
        : resolveSidebarDropTarget(sidebarListItems, activeKey, String(event.over.id));
    const activeThread = threadByKey.get(activeKey);
    if (activeSection === undefined || target === null || activeThread === undefined) return;
    const threadRef = scopeThreadRef(activeThread.environmentId, activeThread.id);
    const plan = planSidebarThreadDrop({
      activeKey,
      activeSection,
      activePinned: activeThread.pinnedAt != null,
      activeSettled: activeThread.settledOverride === "settled",
      supportsSettlement: serverConfigs.has(activeThread.environmentId),
      target,
      pinnedOrder: pinnedKeys,
      pinnedKeysById,
      reorderableKeys: draggableThreadKeys,
      activeOrder: activeKeys,
      activeKeysById,
      activeReorderableKeys: activeReorderableThreadKeys,
      activeTimeOrdered: workingShelfEnabled,
    });
    if (plan.kind === "none") return;
    if (plan.kind === "settle" && settlingThreadKeysRef.current.has(activeKey)) return;
    const assignments =
      plan.kind === "pin"
        ? [
            ...(plan.orderKey === undefined ? [] : [{ id: activeKey, orderKey: plan.orderKey }]),
            ...plan.extraAssignments,
          ]
        : plan.kind === "reorder-pinned" || plan.kind === "move-active"
          ? plan.assignments
          : [];
    if (
      !checkThreadOperations(
        [activeKey, ...assignments.map(({ id }) => id)].flatMap((key) => {
          const thread = threadByKey.get(key);
          return thread ? [thread] : [];
        }),
      )
    )
      return;
    const drop = {
      key: activeKey,
      sourceSection: activeSection,
      section: target.section,
      occurredAt: new Date().toISOString(),
      clearsSnooze:
        plan.kind === "pin" ||
        plan.kind === "settle" ||
        (plan.kind === "move-active" && plan.unsnooze),
      order: plan.kind === "settle" ? null : plan.order,
      keysAtDrop: target.section === "active" ? activeKeysById : pinnedKeysById,
      assignedKeys: new Map(assignments.map(({ id, orderKey }) => [id, orderKey])),
    };
    setOptimisticDrop(drop);
    void (async () => {
      const run = async (
        operation: Promise<AtomCommandResult<unknown, unknown>>,
        title: string,
      ) => {
        const result = await operation;
        if (result._tag === "Success") return true;
        setOptimisticDrop((current) => (current === drop ? null : current));
        if (!isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title,
              description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
            }),
          );
        }
        return false;
      };
      switch (plan.kind) {
        case "settle": {
          settlingThreadKeysRef.current.add(activeKey);
          const navigateAfterSettle = planForwardNavigation(activeKey);
          const settled = await run(settleThread(threadRef), gt("Failed to settle thread")).finally(
            () => settlingThreadKeysRef.current.delete(activeKey),
          );
          if (
            settled &&
            shouldNavigateAfterThreadPark({
              threadKey: activeKey,
              currentThreadKey: readRouteThreadKey(router),
              action: "settle",
              now: new Date().toISOString(),
              thread: readThreadShell(threadRef),
            })
          )
            navigateAfterSettle?.();
          return;
        }
        case "move-active":
          if (plan.unpin && !(await run(unpinThread(threadRef), gt("Failed to unpin thread"))))
            return;
          if (
            plan.unsettle &&
            !(await run(unsettleThread(threadRef), gt("Failed to un-settle thread")))
          )
            return;
          if (plan.unsnooze && !(await run(unsnoozeThread(threadRef), gt("Failed to wake thread"))))
            return;
          break;
        case "pin":
          if (
            !(await run(
              pinThread(threadRef, plan.orderKey === undefined ? {} : { orderKey: plan.orderKey }),
              gt("Failed to pin thread"),
            ))
          )
            return;
          break;
        case "reorder-pinned":
          break;
      }
      const keyWrites = plan.kind === "pin" ? plan.extraAssignments : plan.assignments;
      for (const assignment of keyWrites) {
        const thread = threadByKey.get(assignment.id);
        if (thread === undefined) continue;
        if (
          !(await run(
            (plan.kind === "move-active" ? reorderActiveThread : reorderPinnedThread)(
              scopeThreadRef(thread.environmentId, thread.id),
              assignment.orderKey,
            ),
            plan.kind === "move-active"
              ? gt("Failed to reorder active threads")
              : gt("Failed to reorder pinned threads"),
          ))
        )
          return;
      }
    })();
  };
  const performSnooze = async (
    threadRef: ScopedThreadRef,
    preset: Pick<SnoozePreset, "snoozedUntil">,
    opts: { coSnoozingKeys?: ReadonlySet<string> } = {},
  ) => {
    const threadKey = scopedThreadKey(threadRef);
    if (snoozingThreadKeysRef.current.has(threadKey)) {
      return { status: "skipped" } as const;
    }
    snoozingThreadKeysRef.current.add(threadKey);
    const navigateAfterSnooze = planForwardNavigation(threadKey, opts.coSnoozingKeys);
    const result = await snoozeThread(threadRef, preset.snoozedUntil);
    snoozingThreadKeysRef.current.delete(threadKey);
    if (result._tag === "Failure") {
      return isAtomCommandInterrupted(result)
        ? ({ status: "interrupted" } as const)
        : ({ status: "failure", error: squashAtomCommandFailure(result) } as const);
    }
    if (
      shouldNavigateAfterThreadPark({
        threadKey,
        currentThreadKey: readRouteThreadKey(router),
        action: "snooze",
        now: new Date().toISOString(),
        thread: readThreadShell(threadRef),
      })
    ) {
      navigateAfterSnooze?.();
    }
    return { status: "success" } as const;
  };
  const attemptSnooze = useStableCallback(
    (
      threadRef: ScopedThreadRef,
      preset: Pick<SnoozePreset, "snoozedUntil">,
      opts: { coSnoozingKeys?: ReadonlySet<string> } = {},
    ) => {
      void (async () => {
        const outcome = await performSnooze(threadRef, preset, opts);
        if (outcome.status === "failure") {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt("Failed to snooze thread"),
              description: thrownErrorMessage(outcome.error, m) ?? gt("An error occurred."),
            }),
          );
          return;
        }
      })();
    },
  );

  const handleMultiSelectContextMenu = useStableCallback(
    async (position: { x: number; y: number }, source: ContextMenuSource) => {
      const api = readLocalApi();
      if (!api) return;
      const selectedThreadKeys = [...useThreadSelectionStore.getState().selectedThreadKeys];
      const threadKeys = selectedThreadKeys.filter((threadKey) =>
        threadByKeyRef.current.has(threadKey),
      );
      if (threadKeys.length === 0) return;
      const count = threadKeys.length;
      const selectionNow = new Date();
      const selectedThreads = threadKeys.flatMap((threadKey) => {
        const thread = threadByKeyRef.current.get(threadKey);
        return thread ? [thread] : [];
      });
      const settlingThreads = selectedThreads.filter(
        (thread) => thread.settledOverride !== "settled",
      );
      const canSnoozeSelection = selectedThreads.every(
        (thread) =>
          serverConfigs.has(thread.environmentId) &&
          canSnooze(thread, { now: selectionNow.toISOString() }),
      );
      const titleRegenerationThreads = selectedThreads.filter((thread) =>
        serverConfigs.has(thread.environmentId),
      );
      const regeneratableTitleThreads = titleRegenerationThreads.filter(
        (thread) => thread.titleRegeneration == null,
      );
      const titleRegenerationMenuItem = buildBulkTitleRegenerationContextMenuItem({
        supportedCount: titleRegenerationThreads.length,
        actionableCount: regeneratableTitleThreads.length,
      });
      const pinnedSelectedThreads = selectedThreads.filter(
        (thread) => serverConfigs.has(thread.environmentId) && thread.pinnedAt != null,
      );
      const unpinMenuItem = buildBulkUnpinContextMenuItem({
        pinnedCount: pinnedSelectedThreads.length,
      });
      // Presets sync across environments, so the first selected thread's stand for all.
      const menuOpenedAt = new Date();
      const snoozePresets = resolveSnoozePresets(
        menuOpenedAt,
        timestampFormat,
        selectedThreads[0]!.environmentId,
      );
      const clicked = await settlePromise(() =>
        api.contextMenu.show(
          [
            ...(unpinMenuItem
              ? [{ ...unpinMenuItem, disabled: !canOperateThreads(pinnedSelectedThreads) }]
              : []),
            {
              id: "settle",
              label: gt("Settle ({count})", { count }),
              disabled: settlingThreads.length === 0 || !canOperateThreads(settlingThreads),
            },
            ...(canSnoozeSelection
              ? [
                  {
                    id: "snooze",
                    label: gt("Snooze ({count})", { count }),
                    disabled: !canOperateThreads(selectedThreads),
                    children: [
                      ...snoozePresets.map((preset) => ({
                        id: `snooze:${preset.id}`,
                        label: preset.label,
                        detail: preset.whenLabel,
                        disabled: !canOperateThreads(selectedThreads),
                      })),
                      {
                        id: "snooze:custom",
                        label: gt("Custom…"),
                        separatorBefore: snoozePresets.length > 0,
                        disabled: !canOperateThreads(selectedThreads),
                      },
                    ],
                  },
                ]
              : []),
            ...(titleRegenerationMenuItem
              ? [
                  {
                    ...titleRegenerationMenuItem,
                    disabled:
                      titleRegenerationMenuItem.disabled ||
                      !canOperateThreads(regeneratableTitleThreads),
                  },
                ]
              : []),
            { id: "mark-unread", label: gt("Mark unread ({count})", { count }) },
            {
              id: "delete",
              label: gt("Delete ({count})", { count }),
              destructive: true,
              disabled: !canOperateThreads(selectedThreads),
            },
          ],
          position,
          source,
        ),
      );
      if (clicked._tag === "Failure" || clicked.value === null) return;
      const actionTargets =
        clicked.value === "unpin"
          ? pinnedSelectedThreads
          : clicked.value === "regenerate-title"
            ? regeneratableTitleThreads
            : clicked.value === "settle"
              ? settlingThreads.flatMap((thread) => {
                  const current = threadByKeyRef.current.get(
                    scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
                  );
                  return current && current.settledOverride !== "settled" ? [current] : [];
                })
              : selectedThreads;
      if (clicked.value === "settle" && actionTargets.length === 0) return;
      if (clicked.value !== "mark-unread" && !checkThreadOperations(actionTargets)) return;
      if (clicked.value?.startsWith("snooze:")) {
        const preset =
          clicked.value === "snooze:custom"
            ? await requestCustomSnooze()
            : pickSnoozePreset(
                snoozePresets,
                clicked.value.slice("snooze:".length),
                timestampFormat,
                selectedThreads[0]!.environmentId,
              );
        if (preset) {
          const coSnoozingKeys = new Set(threadKeys);
          clearSelection();
          const outcomes = await Promise.all(
            selectedThreads.map(async (thread) => {
              const threadRef = scopeThreadRef(thread.environmentId, thread.id);
              const outcome = await performSnooze(threadRef, preset, { coSnoozingKeys });
              return { outcome, threadRef };
            }),
          );
          const snoozedThreadRefs = outcomes.flatMap(({ outcome, threadRef }) =>
            outcome.status === "success" ? [threadRef] : [],
          );
          const failures = outcomes.flatMap(({ outcome }) =>
            outcome.status === "failure" ? [outcome.error] : [],
          );

          if (failures.length > 0) {
            const firstError = failures[0];
            toastManager.add(
              stackedThreadToast({
                type: "error",
                title:
                  snoozedThreadRefs.length > 0
                    ? gt(
                        "{count, plural, one {Failed to snooze {count} thread} other {Failed to snooze {count} threads}}",
                        { count: failures.length },
                      )
                    : gt("Failed to snooze threads"),
                description: thrownErrorMessage(firstError, m) ?? gt("An error occurred."),
              }),
            );
          }
        }
        return;
      }
      if (clicked.value === "unpin") {
        for (const thread of pinnedSelectedThreads) {
          attemptUnpin(scopeThreadRef(thread.environmentId, thread.id));
        }
        clearSelection();
        return;
      }
      if (clicked.value === "regenerate-title") {
        clearSelection();
        const toast = titleRegenerationToast(
          await Promise.all(
            regeneratableTitleThreads.map((thread) =>
              regenerateThreadTitle({
                environmentId: thread.environmentId,
                input: { threadId: thread.id },
              }),
            ),
          ),
        );
        if (toast) toastManager.add(toast);
        return;
      }
      if (clicked.value === "settle") {
        settleThreads(
          actionTargets.map((thread) =>
            scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
          ),
        );
        clearSelection();
        return;
      }
      if (clicked.value === "mark-unread") {
        for (const threadKey of threadKeys) {
          const thread = threadByKeyRef.current.get(threadKey);
          if (thread) markThreadUnread(scopeThreadRef(thread.environmentId, thread.id));
        }
        clearSelection();
        return;
      }
      if (clicked.value !== "delete") return;
      if (confirmThreadDelete) {
        const confirmed = await settlePromise(() =>
          api.dialogs.confirm(
            [
              gt("{count, plural, one {Delete {count} thread?} other {Delete {count} threads?}}", {
                count,
              }),
              gt("This permanently clears conversation history for these threads."),
            ].join("\n"),
            { variant: "destructive" },
          ),
        );
        if (confirmed._tag === "Failure" || !confirmed.value) return;
      }
      if (
        !checkThreadOperations(
          threadKeys.flatMap((threadKey) => {
            const thread = threadByKeyRef.current.get(threadKey);
            return thread ? [thread] : [];
          }),
        )
      )
        return;
      const { deletedThreadKeys, firstFailure } = await deleteSelectedThreadEntries({
        entries: threadKeys.map((threadKey) => ({ threadKey })),
        delete: async ({ threadKey }, deletedThreadKeys) => {
          const thread = threadByKeyRef.current.get(threadKey);
          if (!thread) return null;
          return deleteThread(scopeThreadRef(thread.environmentId, thread.id), {
            deletedThreadKeys,
          });
        },
      });
      if (firstFailure !== null) {
        const firstError = squashAtomCommandFailure(firstFailure);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt("Failed to delete threads"),
            description: thrownErrorMessage(firstError, m) ?? gt("An error occurred."),
          }),
        );
      }
      removeFromSelection(
        getThreadKeysToDeselectAfterDelete(selectedThreadKeys, deletedThreadKeys, (threadKey) => {
          const threadRef = parseScopedThreadKey(threadKey);
          return threadRef !== null && readThreadShell(threadRef) !== null;
        }),
      );
    },
  );

  const handleDraftContextMenu = useStableCallback(
    (draftId: DraftId, position: { x: number; y: number }, source: ContextMenuSource) => {
      void (async () => {
        const api = readLocalApi();
        const session = useComposerDraftStore.getState().getDraftSession(draftId);
        if (!api || !session || session.promotedTo) return;
        const projectGroup = projectGroupsRef.current.find((group) =>
          group.memberProjectRefs.some(
            (ref) =>
              ref.environmentId === session.environmentId && ref.projectId === session.projectId,
          ),
        );
        const workspacePath =
          session.worktreePath ??
          projectByKey.get(`${session.environmentId}:${session.projectId}`)?.workspaceRoot;
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            buildDraftActionMenuItems({
              hasPath: Boolean(workspacePath),
              hasBranch: Boolean(session.branch),
              hasProject: projectGroup != null,
            }),
            position,
            source,
          ),
        );
        if (clicked._tag === "Failure") return;
        switch (clicked.value) {
          case "project-settings":
            if (projectGroup)
              openProjectSettings(projectGroup, {
                environmentId: session.environmentId,
                projectId: session.projectId,
              });
            return;
          case "copy-path":
            if (workspacePath) copyPathToClipboard(workspacePath, { path: workspacePath });
            return;
          case "copy-branch":
            if (session.branch) copyBranchToClipboard(session.branch, { branch: session.branch });
            return;
          case "discard": {
            // The menu may outlive draft promotion; discarding then would strand the send.
            const current = useComposerDraftStore.getState().getDraftSession(draftId);
            if (current && !current.promotedTo) discardComposerDraft(draftId);
            return;
          }
        }
      })();
    },
  );

  const handleThreadContextMenu = useStableCallback(
    (
      threadRef: ScopedThreadRef,
      position: { x: number; y: number },
      source: ContextMenuSource,
      fromSearch = false,
    ) => {
      void (async () => {
        const api = readLocalApi();
        if (!api) return;
        const threadKey = scopedThreadKey(threadRef);
        const selectionState = useThreadSelectionStore.getState();
        // Search results are not selectable rows, so they always act on their own thread.
        if (
          !fromSearch &&
          selectionState.hasSelection() &&
          selectionState.selectedThreadKeys.has(threadKey)
        ) {
          await handleMultiSelectContextMenu(position, source);
          return;
        }
        // Search results also reach threads in collapsed shelves, which are not rendered rows.
        const thread =
          threadByKeyRef.current.get(threadKey) ??
          searchableThreads.find((candidate) => threadShellKey(candidate) === threadKey);
        if (!thread) return;
        const threadWorkspacePath =
          thread.worktreePath ??
          projectByKey.get(`${thread.environmentId}:${thread.projectId}`)?.workspaceRoot ??
          null;
        const configLoaded = serverConfigs.has(thread.environmentId);
        const supportsAutoSettleOptOut =
          serverConfigs.get(thread.environmentId)?.environment.capabilities
            .threadAutoSettleOptOut === true;
        const isRegeneratingTitle = thread.titleRegeneration != null;
        const isSettled = settledThreadKeysRef.current.has(threadKey);
        const isSnoozed = snoozedThreadKeysRef.current.has(threadKey);
        const isPinned = thread.pinnedAt != null;
        const snoozePresets = resolveSnoozePresets(
          new Date(),
          timestampFormat,
          thread.environmentId,
        );
        const threadProjectGroup =
          projectGroupsRef.current.find((project) =>
            project.memberProjectRefs.some(
              (projectRef) =>
                projectRef.environmentId === thread.environmentId &&
                projectRef.projectId === thread.projectId,
            ),
          ) ?? null;
        const agents = hierarchy?.agentsOf(threadKey) ?? [];
        const finished = agents.filter((agent) => agentStage(agent) === "completed");
        const canCompact =
          agents.length > 5 && (hierarchy?.childrenByKey.get(threadKey)?.length ?? 0) > 5;
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            buildThreadActionMenuItems({
              agentReadLabel: finished.length
                ? desktopText(zhSidebar, "Mark completed agents as read ({value})", finished.length)
                : null,
              agentFilterLabel: canCompact
                ? compactGroups.has(threadKey)
                  ? desktopText(zhSidebar, "Show completed agents")
                  : desktopText(zhSidebar, "Hide completed agents")
                : null,
              canOperate: readEnvironmentScope(
                threadRef.environmentId,
                AuthOrchestrationOperateScope,
              ),
              branch: thread.branch ?? null,
              // An archived project is not a filter choice.
              projectFilter:
                !splitProjectSidebar && threadProjectGroup && !threadProjectGroup.archived
                  ? {
                      label: threadProjectGroup.displayName,
                      isActive: projectScopeKeys.includes(threadProjectGroup.projectKey),
                    }
                  : null,
              isPinned,
              isSettled,
              autoSettleEnabled: thread.autoSettleDisabledAt == null,
              isSnoozed,
              canSnoozeNow: canSnooze(thread, { now: new Date().toISOString() }),
              isRegeneratingTitle,
              isRunning: !threadRuntimeCanArchive(thread.runtime),
              canShareWithGuest: appAtomRegistry.get(
                canShareWithGuestAtom(threadRef.environmentId),
              ),
              canTurnIntoProject: canTurnThreadIntoProject(threadRef),
              canRename: !fromSearch,
              supports: {
                settlement: configLoaded,
                autoSettleOptOut: supportsAutoSettleOptOut,
                snooze: configLoaded,
                pinning: configLoaded,
                titleRegeneration: configLoaded,
              },
              snoozePresets,
            }),
            position,
            source,
          ),
        );
        if (clicked._tag === "Failure" || clicked.value === null) return;
        if (clicked.value === "toggle-completed-agents") {
          toggleCompact(threadKey);
          if (!expandedChildKeys.has(threadKey)) toggleChildren(threadKey);
          return;
        }
        if (clicked.value === "read-agents") {
          const safe = finished.filter((agent) => {
            const latest = readThreadShell(scopeThreadRef(agent.environmentId, agent.id));
            return (
              latest &&
              agentStage(latest) === "completed" &&
              threadCompletionKey(latest) === threadCompletionKey(agent)
            );
          });
          acknowledgeAgents(safe, true);
          for (const agent of safe) {
            const at = completionTime(agent);
            if (at && (!agent.lastVisitedAt || Date.parse(agent.lastVisitedAt) < Date.parse(at)))
              acknowledgeWoke(scopeThreadRef(agent.environmentId, agent.id), at);
          }
          return;
        }
        if (threadActionRequiresOperate(clicked.value) && !checkThreadOperations([thread])) return;
        if (clicked.value?.startsWith("snooze:")) {
          const preset =
            clicked.value === "snooze:custom"
              ? await requestCustomSnooze()
              : pickSnoozePreset(
                  snoozePresets,
                  clicked.value.slice("snooze:".length),
                  timestampFormat,
                  thread.environmentId,
                );
          if (preset) attemptSnooze(threadRef, preset);
          return;
        }
        switch (clicked.value) {
          case "filter-by-project":
            if (threadProjectGroup) {
              setProjectScopeKeys(
                projectScopeKeys.includes(threadProjectGroup.projectKey)
                  ? []
                  : [threadProjectGroup.projectKey],
              );
            }
            return;
          case "project-settings":
            if (threadProjectGroup)
              openProjectSettings(threadProjectGroup, {
                environmentId: threadRef.environmentId,
                projectId: thread.projectId,
              });
            return;
          case "new-thread-on-branch": {
            const result = await settlePromise(() =>
              handleNewThread(scopeProjectRef(thread.environmentId, thread.projectId), {
                branch: thread.branch,
                worktreePath: thread.worktreePath,
                envMode: thread.worktreePath ? "worktree" : "local",
                startFromOrigin: false,
              }),
            );
            if (result._tag === "Failure") {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt("Could not create thread"),
                  description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
                }),
              );
            }
            return;
          }
          case "settle":
            attemptSettle(threadRef);
            return;
          case "unsettle":
            attemptUnsettle(threadRef);
            return;
          case "unsnooze":
            attemptUnsnooze(threadRef);
            return;
          case "pin":
            attemptPin(threadRef);
            return;
          case "unpin":
            attemptUnpin(threadRef);
            return;
          case "turn-into-project": {
            const result = await turnThreadIntoProject(threadRef);
            if (result._tag === "Success") {
              toastManager.add({
                type: "success",
                title: gt("Project created"),
                description: thread.title,
              });
            } else if (!isAtomCommandInterrupted(result)) {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt("Could not turn thread into a project"),
                  description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
                }),
              );
            }
            return;
          }
          case "auto-settle:enabled":
          case "auto-settle:disabled": {
            const result = await setThreadAutoSettle(
              threadRef,
              clicked.value === "auto-settle:enabled",
            );
            if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt("Failed to update auto-settle"),
                  description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
                }),
              );
            }
            return;
          }
          case "rename":
            startThreadRename(threadRef, thread.title);
            return;
          case "share-guest":
            openGuestShareDialog(threadRef);
            return;
          case "regenerate-title": {
            if (isRegeneratingTitle) return;
            const toast = titleRegenerationToast([
              await regenerateThreadTitle({
                environmentId: threadRef.environmentId,
                input: { threadId: threadRef.threadId },
              }),
            ]);
            if (toast) toastManager.add(toast);
            return;
          }
          case "mark-unread":
            markThreadUnread(threadRef);
            return;
          case "copy-path":
            if (!threadWorkspacePath) {
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt("Path unavailable"),
                  description: gt("This thread does not have a workspace path to copy."),
                }),
              );
              return;
            }
            copyPathToClipboard(threadWorkspacePath, { path: threadWorkspacePath });
            return;
          case "copy-branch":
            if (thread.branch) {
              copyBranchToClipboard(thread.branch, { branch: thread.branch });
            }
            return;
          case "copy-thread":
            void copyThreadReference(
              threadChipCopyTarget(threadRef, thread.title, configuredHostedAppUrl(), m),
            );
            return;
          case "copy-thread-id":
            copyThreadIdToClipboard(thread.id, { threadId: thread.id });
            return;
          case "archive": {
            if (confirmThreadArchive) {
              const confirmed = await settlePromise(() =>
                api.dialogs.confirm(gt('Archive thread "{title}"?', { title: thread.title })),
              );
              if (confirmed._tag === "Failure" || !confirmed.value) return;
            }
            let didArchive = false;
            const result = await archiveThread(threadRef, {
              onArchived: () => {
                didArchive = true;
              },
            });
            if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: didArchive
                    ? gt("Thread archived, but navigation failed")
                    : gt("Failed to archive thread"),
                  description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
                }),
              );
              return;
            }
            return;
          }
          case "delete": {
            if (confirmThreadDelete) {
              const confirmed = await settlePromise(() =>
                api.dialogs.confirm(
                  [
                    gt('Delete thread "{title}"?', { title: thread.title }),
                    gt("This permanently clears conversation history for this thread."),
                  ].join("\n"),
                  { variant: "destructive" },
                ),
              );
              if (confirmed._tag === "Failure" || !confirmed.value) return;
            }
            const result = await deleteThread(threadRef);
            if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt("Failed to delete thread"),
                  description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
                }),
              );
              return;
            }
            return;
          }
          default:
            return;
        }
      })();
    },
  );
  const handleSearchResultContextMenu = useStableCallback(
    (threadRef: ScopedThreadRef, position: { x: number; y: number }, source: ContextMenuSource) =>
      handleThreadContextMenu(threadRef, position, source, true),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown for thread navigation shortcuts using the current thread list
  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || isCommandPaletteOpen() || isModelPickerOpen()) {
        return;
      }
      const command = resolveShortcutCommand(event, keybindings, {
        platform: navigator.platform,
        context: threadShortcutContext(routeThreadRef),
      });
      const navigateToRowKey = (targetRowKey: string | null) => {
        if (!targetRowKey) return false;
        const targetDraftId = draftIdByRowKey.get(targetRowKey);
        const targetThread = threadByKey.get(targetRowKey);
        if (targetDraftId === undefined && !targetThread) return false;
        event.preventDefault();
        event.stopPropagation();
        if (targetDraftId !== undefined) navigateToDraft(targetDraftId);
        else if (targetThread)
          navigateToThread(scopeThreadRef(targetThread.environmentId, targetThread.id));
        return true;
      };
      const traversalDirection = threadTraversalDirectionFromCommand(command);
      if (traversalDirection !== null) {
        navigateToRowKey(
          resolveAdjacentThreadId({
            threadIds: orderedRowKeys,
            currentThreadId: routeRowKey,
            direction: traversalDirection,
          }),
        );
        return;
      }
      const jumpIndex = threadJumpIndexFromCommand(command ?? "");
      if (jumpIndex === null) return;
      navigateToRowKey(orderedRowKeys[jumpIndex] ?? null);
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  }, [
    draftIdByRowKey,
    keybindings,
    navigateToDraft,
    navigateToThread,
    orderedRowKeys,
    routeRowKey,
    routeThreadRef,
    threadByKey,
  ]);

  const showJumpHints = useThreadJumpHintsVisible(keybindings, routeThreadRef);
  const draftJumpLabelById = showJumpHints
    ? new Map(
        listedDraftIds.flatMap((id) => {
          const label = jumpLabelByKey.get(`draft:${id}`);
          return label ? [[id, label] as const] : [];
        }),
      )
    : null;

  const handleNewThreadClick = (event?: ReactMouseEvent) => {
    if (LOCAL_CUSTOM_DESKTOP && localProjectsOpen) {
      closeLocalProjectsWorkspace();
    }
    const scopedProjectRef = resolveScopedNewThreadProjectRef({
      shiftKey: event?.shiftKey ?? false,
      // The tree variant does not treat a folder as the new-thread scope.
      scopedProjectGroups: boringSidebarEnabled && !splitProjectSidebar ? [] : scopedProjectGroups,
      viewed: newThreadContext.activeThread ?? newThreadContext.activeDraftThread,
    });
    if (scopedProjectRef) {
      if (isMobile) setOpenMobile(false);
      void handleNewThread(scopedProjectRef);
      return;
    }
    if (
      shouldCreateNewThreadInCurrentProject(
        event?.shiftKey ?? false,
        scopeGroups.length,
        projectGroups.length,
      )
    ) {
      if (isMobile) setOpenMobile(false);
      // With no current or open project, such as when every project is archived, pick one.
      void startNewThreadFromContext({
        activeDraftThread: newThreadContext.activeDraftThread,
        activeThread: newThreadContext.activeThread ?? undefined,
        defaultProjectRef: newThreadContext.defaultProjectRef,
        handleNewThread,
      }).then((started) => {
        if (!started) openCommandPalette({ open: "new-thread-in" });
      });
      return;
    }
    if (isMobile) setOpenMobile(false);
    openCommandPalette({ open: "new-thread-in" });
  };

  const newThreadShortcutLabel =
    shortcutLabelForCommand(keybindings, "chat.new") ??
    (shouldCreateNewThreadInCurrentProject(false, scopeGroups.length, projectGroups.length)
      ? shortcutLabelForCommand(keybindings, "chat.newLocal")
      : undefined);
  const newThreadInProjectShortcutLabel = shortcutLabelForCommand(keybindings, "chat.newLocal");
  const GroupViewControl = splitProjectSidebar ? "nav" : "div";
  const recentSessionsDocked =
    splitProjectSidebar && !isSearchingThreads && !recentSessionsExpanded;
  return (
    <SidebarFolderDrop>
      <SidebarChromeHeader isElectron={isElectron} />
      <SidebarContent
        ref={sidebarContentRef}
        onPointerMove={
          splitProjectSidebar
            ? (event) => {
                hoveredQuickDelete.current =
                  event.target instanceof Element
                    ? (event.target
                        .closest("[data-thread-item]")
                        ?.querySelector("[data-sidebar-quick-delete]") ?? null)
                    : null;
              }
            : undefined
        }
        onPointerLeave={
          splitProjectSidebar
            ? () => {
                hoveredQuickDelete.current = null;
              }
            : undefined
        }
        className={splitProjectSidebar ? undefined : "min-h-full"}
        data-local-sidebar-scroll={splitProjectSidebar || undefined}
        revealScrollbars={splitProjectSidebar}
        fixedHeader={
          <SidebarGroup
            className="z-[1]"
            data-local-sidebar-header={splitProjectSidebar || undefined}
            data-local-recent-sessions-docked={recentSessionsDocked || undefined}
          >
            <SidebarThreadHeader
              hasProjects={projectGroups.length > 0}
              projectScope={
                <Combobox
                  items={projectScopeItems}
                  filteredItems={filteredProjectScopeItems}
                  autoHighlight
                  itemToStringLabel={(item) => item.label}
                  isItemEqualToValue={(a, b) => a.value === b.value}
                  open={projectScopeMenuState.open}
                  onOpenChange={(open, eventDetails) => {
                    if (eventDetails.isCanceled) return;
                    if (open) suppressNextScopeChangeRef.current = false;
                    dispatchProjectScopeMenu({ type: "open-changed", open });
                  }}
                  onItemHighlighted={(item) => {
                    highlightedProjectScopeKeyRef.current = item?.value ?? null;
                  }}
                  value={selectedProjectScopeItem}
                  onValueChange={(item, eventDetails) => {
                    if (suppressNextScopeChangeRef.current) {
                      suppressNextScopeChangeRef.current = false;
                      return;
                    }
                    if (!item) return;
                    if (item.value === "all") {
                      setProjectScopeKeys([]);
                    } else if (
                      eventDetails.event instanceof MouseEvent &&
                      eventDetails.event.shiftKey
                    ) {
                      // Canceling skips Base UI's commit, which would freeze the search query, and its close.
                      eventDetails.cancel();
                      toggleProjectScopeKey(item.value);
                    } else {
                      setProjectScopeKeys([item.value]);
                    }
                  }}
                >
                  <ComboboxTrigger
                    render={
                      <SidebarHeaderIconButton
                        label={
                          scopedProjectGroups.length > 0
                            ? gt("Filter threads by project: {projects}", {
                                projects: scopedProjectGroups
                                  .map((project) => project.displayName)
                                  .join(", "),
                              })
                            : gt("Filter threads by project")
                        }
                      />
                    }
                  >
                    {splitProjectSidebar ? (
                      <span className="flex shrink-0">
                        <ListFilterIcon aria-hidden className="size-3.5" />
                      </span>
                    ) : scopedProjectGroups.length > 1 ? (
                      <span className="flex shrink-0">
                        {scopedProjectGroups.slice(0, 2).map((project, index) => (
                          <span
                            key={project.projectKey}
                            className={
                              index === 0
                                ? "flex"
                                : "-ml-1 flex rounded-[25%] bg-sidebar ring-2 ring-sidebar"
                            }
                          >
                            <ProjectFavicon project={project} className="size-3.5" />
                          </span>
                        ))}
                      </span>
                    ) : scopedProjectGroups[0] ? (
                      <span className="flex shrink-0">
                        <ProjectFavicon project={scopedProjectGroups[0]} className="size-4" />
                      </span>
                    ) : (
                      <ListFilterIcon aria-hidden className="size-4" />
                    )}
                  </ComboboxTrigger>
                  {/* Refocusing the trigger after a pointer close shows its focus ring and opens its tooltip. */}
                  <ComboboxPopup
                    align="start"
                    collisionAvoidance={{ side: "flip", align: "shift" }}
                    className="w-[min(18rem,var(--available-width))] overflow-hidden"
                    finalFocus={(closeType) => closeType === "keyboard"}
                  >
                    <ComboboxSearchInput
                      aria-label={gt("Search projects")}
                      placeholder={gt("Search projects...")}
                      value={projectScopeMenuState.query}
                      onKeyDown={(event) => {
                        if (
                          event.defaultPrevented ||
                          event.nativeEvent.isComposing ||
                          event.keyCode === 229
                        ) {
                          return;
                        }
                        const scopeKey = highlightedProjectScopeKeyRef.current;
                        const project = scopeKey ? projectGroupByScopeKey.get(scopeKey) : null;
                        // The thread pin shortcut pins the highlighted project here.
                        if (
                          project &&
                          canPinProject(project) &&
                          isProjectPinShortcut(event, keybindings)
                        ) {
                          event.preventDefault();
                          event.stopPropagation();
                          toggleProjectGroupPin(project);
                          return;
                        }
                        if (event.ctrlKey || event.altKey || event.metaKey) return;
                        if (event.shiftKey && event.key === "Enter") {
                          if (!project) return;
                          event.preventDefault();
                          toggleProjectScopeKey(project.projectKey);
                          return;
                        }
                        if (
                          event.key !== "ContextMenu" &&
                          !(event.shiftKey && event.key === "F10")
                        ) {
                          return;
                        }
                        if (project) handleProjectSettings(event, project);
                      }}
                      onChange={(event) =>
                        dispatchProjectScopeMenu({
                          type: "query-changed",
                          query: event.target.value,
                        })
                      }
                    />
                    <ComboboxEmpty>
                      <T>No matching projects.</T>
                    </ComboboxEmpty>
                    <ComboboxList aria-multiselectable>
                      {(item: (typeof projectScopeItems)[number]) => {
                        const project = projectGroupByScopeKey.get(item.value) ?? null;
                        const isSelected = project
                          ? projectScopeKeys.includes(item.value)
                          : projectScopeKeys.length === 0;
                        return (
                          <ComboboxItem
                            key={item.value}
                            hideIndicator
                            value={item}
                            aria-selected={isSelected}
                            // The icon badge marks selection; Base UI's single value would shade one row.
                            data-selected={undefined}
                            onContextMenu={(event) => {
                              if (project) handleProjectSettings(event, project);
                            }}
                          >
                            <ProjectScopeRowIcon isSelected={isSelected}>
                              {project ? (
                                <ProjectFavicon project={project} className="size-4 shrink-0" />
                              ) : (
                                <FolderIcon className="size-4 shrink-0" />
                              )}
                            </ProjectScopeRowIcon>
                            <span className="min-w-0 truncate text-sm">{item.label}</span>
                            {project && showProjectEnvironments ? (
                              <ProjectEnvironmentBadge
                                group={project}
                                primaryEnvironmentId={primaryEnvironmentId}
                                machineByEnvironmentId={environmentMachineById}
                              />
                            ) : null}
                            {project ? (
                              <ProjectRowActions
                                pin={
                                  canPinProject(project) ? (
                                    <ProjectPinButton
                                      name={project.displayName}
                                      pinned={project.pinned}
                                      shortcutLabel={shortcutLabelForCommand(
                                        keybindings,
                                        "thread.pin",
                                      )}
                                      onToggle={() => toggleProjectGroupPin(project)}
                                    />
                                  ) : null
                                }
                                settings={
                                  <Button
                                    size="icon-xs"
                                    variant="ghost-muted"
                                    tabIndex={-1}
                                    aria-hidden="true"
                                    title={gt("Project settings for {project}", {
                                      project: project.displayName,
                                    })}
                                    onPointerDown={(event) => event.stopPropagation()}
                                    onClick={(event) => {
                                      void handleProjectSettings(event, project);
                                    }}
                                  >
                                    <SettingsIcon className="size-3.5" />
                                  </Button>
                                }
                              />
                            ) : (
                              // Keeps "All projects" as tall as the project rows.
                              <span className="ml-auto size-7 shrink-0 sm:size-6" />
                            )}
                          </ComboboxItem>
                        );
                      }}
                    </ComboboxList>
                  </ComboboxPopup>
                </Combobox>
              }
              onNewProject={openAddProjectCommandPalette}
              onNewThread={handleNewThreadClick}
              newThreadDisabled={projects.length === 0}
              newThreadShortcutLabel={newThreadShortcutLabel}
              newThreadInProjectShortcutLabel={newThreadInProjectShortcutLabel}
              showNewThreadInProjectHint={
                !shouldCreateNewThreadInCurrentProject(
                  false,
                  scopeGroups.length,
                  projectGroups.length,
                )
              }
              searchInputRef={threadSearchInputRef}
              searchQuery={threadSearchQuery}
              onSearchQueryChange={(value) => {
                setThreadSearchQuery(value);
                setSearchHighlightKey(null);
              }}
              onSearchKeyDown={handleThreadSearchKeyDown}
              isSearching={isSearchingThreads}
              searchResultCount={threadSearchResults.length}
              activeSearchResultIndex={activeSearchResultIndex}
              onClearSearch={clearThreadSearch}
              isProjectsOpen={LOCAL_CUSTOM_DESKTOP && localProjectsOpen}
              onOpenProjects={LOCAL_CUSTOM_DESKTOP ? toggleLocalProjectsWorkspace : undefined}
            />
            {splitProjectSidebar && !isSearchingThreads ? (
              <>
                {projectGroups.length > 0 ? (
                  <section aria-labelledby="sidebar-project-list-title">
                    <h2
                      id="sidebar-project-list-title"
                      className="local-sidebar-section-header relative"
                    >
                      <button
                        type="button"
                        aria-expanded={projectsExpanded}
                        aria-controls="sidebar-project-list"
                        onClick={() => setProjectsExpanded(!projectsExpanded)}
                        className="local-sidebar-row local-sidebar-heading local-sidebar-section-heading cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <span className="local-sidebar-label">{gt("Projects")}</span>
                        <ChevronDownIcon
                          aria-hidden
                          className={cn("local-sidebar-chevron", !projectsExpanded && "-rotate-90")}
                          strokeWidth={1.5}
                          absoluteStrokeWidth
                        />
                      </button>
                    </h2>
                    <TooltipProvider delay={150}>
                      <div
                        id="sidebar-project-list"
                        ref={projectListRef}
                        hidden={!projectsExpanded}
                        style={
                          recentSessionsDocked
                            ? undefined
                            : {
                                height: `var(--sidebar-project-live-height, ${projectListHeight === null ? "auto" : `${projectListHeight}px`})`,
                                maxHeight: `var(--sidebar-project-live-max-height, ${
                                  projectListHeight === null
                                    ? openProjectFolders.length > 0
                                      ? "min(40dvh, 300px)"
                                      : "min(26dvh, 196px)"
                                    : PROJECT_LIST_MAX_HEIGHT
                                })`,
                              }
                        }
                        className="flex flex-col overflow-hidden"
                        onDragStart={handleProjectDragStart}
                        onDragOver={handleProjectDragOver}
                        onDragLeave={(event) => {
                          if (
                            draggedProjectRef.current !== null &&
                            !(
                              event.relatedTarget instanceof Node &&
                              event.currentTarget.contains(event.relatedTarget)
                            )
                          ) {
                            setProjectDrop(null);
                          }
                        }}
                        onDrop={handleProjectDrop}
                        onDragEnd={resetProjectDrag}
                      >
                        <ScrollArea
                          scrollFadePadding={false}
                          viewportTabIndex={-1}
                          className="h-auto max-h-[inherit] min-h-0 flex-1"
                        >
                          <ul id="sidebar-project-selector" className="flex flex-col gap-px pb-1">
                            {projectSelectorFolders.map(({ group, threads: folderThreads }) => {
                              const selected = projectScopeKeys.includes(group.projectKey);
                              const open = openProjectFolders.includes(group.projectKey);
                              const visibleLimit =
                                projectSelectorExpandedCounts[group.projectKey] ??
                                SIDEBAR_GROUP_PAGE_SIZE;
                              const visibleFolderThreads = open
                                ? folderThreads.slice(0, visibleLimit)
                                : EMPTY_THREADS;
                              const remainingFolderCount = open
                                ? Math.max(0, folderThreads.length - visibleFolderThreads.length)
                                : 0;
                              const dropIndicator =
                                projectDrop?.key === group.projectKey ? (
                                  <li
                                    aria-hidden
                                    data-sidebar-project-drop={
                                      projectDrop.before ? "before" : "after"
                                    }
                                    className="pointer-events-none relative h-0 after:absolute after:inset-x-2 after:h-0.5 after:rounded-full after:bg-primary after:content-['']"
                                  />
                                ) : null;
                              return (
                                <Fragment key={group.projectKey}>
                                  {projectDrop?.before ? dropIndicator : null}
                                  <SidebarProjectFolderHeader
                                    group={group}
                                    collapsed={!open}
                                    selected={selected}
                                    compact
                                    reorderable={projectSelectorFolders.length > 0}
                                    hiddenThreads={open ? EMPTY_THREADS : folderThreads}
                                    groupedCount={folderThreads.length}
                                    onToggle={(project, event) => {
                                      if (
                                        event &&
                                        (event.altKey ||
                                          event.metaKey ||
                                          event.ctrlKey ||
                                          event.shiftKey)
                                      ) {
                                        setProjectScopeKeys(
                                          projectScopeKeys.length === 1 &&
                                            projectScopeKeys[0] === project.projectKey
                                            ? []
                                            : [project.projectKey],
                                        );
                                        return;
                                      }
                                      setOpenProjectFolders(
                                        open
                                          ? openProjectFolders.filter(
                                              (key) => key !== project.projectKey,
                                            )
                                          : [...openProjectFolders, project.projectKey],
                                      );
                                    }}
                                    onNewThread={startThreadInProjectFolder}
                                    onContextMenu={handleProjectFolderContextMenu}
                                  />
                                  {open && folderThreads.length === 0 ? (
                                    <li
                                      className="list-none"
                                      data-local-empty-project={group.projectKey}
                                    >
                                      <div className="local-sidebar-row local-sidebar-helper local-sidebar-project-session">
                                        <span className="local-sidebar-slot" aria-hidden />
                                        <span className="local-sidebar-label">
                                          {gt("No threads yet")}
                                        </span>
                                      </div>
                                    </li>
                                  ) : null}
                                  {open &&
                                    visibleFolderThreads.map((thread) => {
                                      const ref = scopeThreadRef(thread.environmentId, thread.id);
                                      const key = scopedThreadKey(ref);
                                      const threadStatus = resolveSidebarThreadStatus(thread);
                                      const isWorking =
                                        threadStatus === "working" ||
                                        threadStatus === "preparing" ||
                                        thread.runtime?.status === "running";
                                      const isActive =
                                        !(LOCAL_CUSTOM_DESKTOP && localProjectsOpen) &&
                                        routeRowThreadKey === key;
                                      return (
                                        <li
                                          key={`${group.projectKey}:${key}`}
                                          data-local-project={group.projectKey}
                                          data-local-project-thread={key}
                                          className="local-sidebar-project-session-item"
                                        >
                                          <button
                                            type="button"
                                            aria-current={isActive ? "page" : undefined}
                                            onPointerDown={(event) =>
                                              startProjectSessionDrag(
                                                event.nativeEvent,
                                                key,
                                                group.projectKey,
                                              )
                                            }
                                            onClick={(event) => handleThreadClick(event, ref)}
                                            onContextMenu={(event) => {
                                              event.preventDefault();
                                              handleThreadContextMenu(
                                                ref,
                                                { x: event.clientX, y: event.clientY },
                                                contextMenuSourceOf(event),
                                              );
                                            }}
                                            className="local-sidebar-row local-sidebar-session local-sidebar-project-session cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                          >
                                            <span className="local-sidebar-slot" aria-hidden>
                                              {isWorking ? (
                                                <LocalSidebarStatusGlyph
                                                  status="working"
                                                  label={gt("Working", {
                                                    $context: "thread status",
                                                  })}
                                                />
                                              ) : (
                                                <span aria-hidden data-local-sidebar-lead-dot />
                                              )}
                                            </span>
                                            <span className="local-sidebar-label">
                                              {thread.title}
                                            </span>
                                          </button>
                                          <span className="local-sidebar-actions">
                                            <button
                                              type="button"
                                              data-local-sidebar-delete
                                              aria-label={gt("Delete thread", {
                                                $context: "sidebar action",
                                              })}
                                              onClick={(event) => {
                                                event.stopPropagation();
                                                void requestQuickDelete(ref, "pointer");
                                              }}
                                            >
                                              <Trash2Icon
                                                aria-hidden
                                                className="size-3.5"
                                                strokeWidth={1.5}
                                                absoluteStrokeWidth
                                              />
                                            </button>
                                            <button
                                              type="button"
                                              data-local-sidebar-more
                                              aria-label={gt("More")}
                                              aria-haspopup="menu"
                                              onClick={(event) => {
                                                event.stopPropagation();
                                                const rect =
                                                  event.currentTarget.getBoundingClientRect();
                                                handleThreadContextMenu(
                                                  ref,
                                                  { x: rect.left, y: rect.bottom },
                                                  contextMenuSourceOf(event),
                                                );
                                              }}
                                            >
                                              <EllipsisIcon
                                                aria-hidden
                                                className="size-3.5"
                                                strokeWidth={1.5}
                                                absoluteStrokeWidth
                                              />
                                            </button>
                                          </span>
                                        </li>
                                      );
                                    })}
                                  {open && remainingFolderCount > 0 ? (
                                    <li className="list-none">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setProjectSelectorExpandedCounts((current) => ({
                                            ...current,
                                            [group.projectKey]:
                                              (current[group.projectKey] ??
                                                SIDEBAR_GROUP_PAGE_SIZE) + SIDEBAR_GROUP_PAGE_SIZE,
                                          }))
                                        }
                                        className="local-sidebar-row local-sidebar-helper local-sidebar-project-session cursor-pointer"
                                      >
                                        <span className="local-sidebar-slot" aria-hidden />
                                        <span className="local-sidebar-label">
                                          {gt("Show more", {
                                            $context: "more threads in a sidebar group",
                                          })}
                                        </span>
                                      </button>
                                    </li>
                                  ) : null}
                                  {!projectDrop?.before ? dropIndicator : null}
                                </Fragment>
                              );
                            })}
                          </ul>
                        </ScrollArea>
                      </div>
                    </TooltipProvider>
                  </section>
                ) : null}
                {!recentSessionsDocked &&
                  (projectSelectorFolders.length > 0 && projectsExpanded ? (
                    <SidebarProjectListResizeHandle
                      listRef={projectListRef}
                      onResize={setProjectListHeight}
                    />
                  ) : (
                    <div
                      aria-hidden
                      className="mx-1 mt-2 h-px bg-transparent dark:mt-1 dark:bg-sidebar-border"
                    />
                  ))}
                <div
                  data-local-recent-heading=""
                  className="local-sidebar-section-header relative flex items-center gap-1"
                >
                  <h2 className="min-w-0 flex-1">
                    <button
                      type="button"
                      aria-expanded={recentSessionsExpanded}
                      aria-controls="sidebar-session-list"
                      onClick={() => setRecentSessionsExpanded(!recentSessionsExpanded)}
                      className="local-sidebar-row local-sidebar-heading local-sidebar-section-heading cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <span className="local-sidebar-label">{gt("Recent sessions")}</span>
                      <ChevronDownIcon
                        aria-hidden
                        className={cn(
                          "local-sidebar-chevron",
                          !recentSessionsExpanded && "-rotate-90",
                        )}
                        strokeWidth={1.5}
                        absoluteStrokeWidth
                      />
                    </button>
                  </h2>
                  <Menu>
                    <MenuTrigger
                      render={
                        <button
                          type="button"
                          data-local-group-menu-trigger
                          aria-label={gt("Group by")}
                          data-filtered={
                            scopedProjectGroups.length > 0 || showLocalSettled || undefined
                          }
                          className="local-sidebar-group-menu focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        />
                      }
                    >
                      <ListFilterIcon
                        aria-hidden
                        className="size-3.5"
                        strokeWidth={1.5}
                        absoluteStrokeWidth
                      />
                    </MenuTrigger>
                    <MenuPopup align="end" width="content">
                      {(["project", "status", "time"] as const).map((view) => (
                        <MenuItem
                          key={view}
                          onClick={() => {
                            setGroupView(view);
                            scrollSidebarToTop(sidebarContentRef.current);
                          }}
                        >
                          <CheckIcon
                            aria-hidden
                            className={cn(
                              "size-3.5 shrink-0",
                              groupView === view ? "opacity-100" : "opacity-0",
                            )}
                          />
                          <span>
                            {view === "project" ? (
                              gt("Project")
                            ) : view === "status" ? (
                              gt("Status")
                            ) : (
                              <T>Time</T>
                            )}
                          </span>
                        </MenuItem>
                      ))}
                      <MenuSeparator />
                      <MenuItem
                        onClick={() => {
                          toggleShowLocalSettled();
                        }}
                      >
                        <CheckIcon
                          aria-hidden
                          className={cn(
                            "size-3.5 shrink-0",
                            showLocalSettled ? "opacity-100" : "opacity-0",
                          )}
                        />
                        <span className="flex flex-1 items-center justify-between gap-3">
                          <span>{gt("Settled", { $context: "sidebar section" })}</span>
                          {settledCount > 0 ? (
                            <span className="text-2xs text-muted-foreground tabular-nums">
                              {settledCount > 99 ? "99+" : settledCount}
                            </span>
                          ) : null}
                        </span>
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem onClick={() => void router.navigate({ to: "/settings/archived" })}>
                        {gt("Archive")}
                      </MenuItem>
                    </MenuPopup>
                  </Menu>
                </div>
                {scopedProjectGroups.length > 0 ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          data-local-project-scope-chip
                          aria-label={gt("Show all projects")}
                          onClick={() => setProjectScopeKeys([])}
                          className="local-sidebar-scope focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        />
                      }
                    >
                      <span className="local-sidebar-slot">
                        <FolderIcon
                          aria-hidden
                          data-sidebar-project-folder-icon=""
                          className="size-[15px]"
                          strokeWidth={1.5}
                          absoluteStrokeWidth
                        />
                      </span>
                      <span className="local-sidebar-label">
                        {scopedProjectGroups.map((project) => project.displayName).join(", ")}
                      </span>
                      <span className="local-sidebar-scope-clear" aria-hidden>
                        <XIcon
                          aria-hidden
                          className="size-3.5 shrink-0"
                          strokeWidth={1.5}
                          absoluteStrokeWidth
                        />
                      </span>
                    </TooltipTrigger>
                    <TooltipPopup side="bottom">
                      {scopedProjectGroups.map((project) => project.displayName).join(", ")}
                    </TooltipPopup>
                  </Tooltip>
                ) : null}
              </>
            ) : null}
            {boringSidebarEnabled && !splitProjectSidebar && !isSearchingThreads ? (
              <GroupViewControl
                className="flex items-center gap-1 px-2 py-0.5"
                aria-label={gt("Group by")}
              >
                {(["project", "status", "time"] as const).map((view) => (
                  <button
                    key={view}
                    type="button"
                    aria-pressed={groupView === view}
                    onClick={() => {
                      setGroupView(view);
                    }}
                    className="rounded-md px-2 py-1 text-xs text-sidebar-muted-foreground hover:bg-sidebar-row-hover aria-pressed:bg-sidebar-row-hover aria-pressed:text-sidebar-foreground"
                  >
                    {view === "project"
                      ? gt("Project")
                      : view === "status"
                        ? gt("Status")
                        : gt("Time")}
                  </button>
                ))}
              </GroupViewControl>
            ) : null}
            {!boringSidebarEnabled && !splitProjectSidebar && !isSearchingThreads ? (
              <div
                data-sidebar-native-inbox
                data-recent-expanded={recentExpanded ? "true" : "false"}
                className="mt-1 flex min-h-7 items-center justify-between gap-2 px-2 text-xs text-sidebar-muted-foreground"
              >
                <h2 className="font-medium">{gt("Recent sessions")}</h2>
                {canExpandRecent ? (
                  <button
                    type="button"
                    aria-expanded={recentExpanded}
                    aria-controls="sidebar-recent-threads"
                    onClick={() => {
                      if (recentExpanded) scrollSidebarToTop(sidebarContentRef.current);
                      setRecentExpanded(!recentExpanded);
                    }}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <ChevronDownIcon
                      aria-hidden
                      className={cn("size-3", recentExpanded && "rotate-180")}
                    />
                    {recentExpanded
                      ? gt("Show less")
                      : gt("Show {count} more", { count: hiddenRecentCount })}
                  </button>
                ) : null}
              </div>
            ) : null}
          </SidebarGroup>
        }
      >
        <SidebarGroup
          id={splitProjectSidebar ? "sidebar-session-list" : undefined}
          className="flex-1"
          role="presentation"
        >
          {isSearchingThreads ? (
            threadSearchResults.length > 0 ? (
              <TooltipProvider
                key="sidebar-thread-search-tooltips-150"
                delay={150}
                closeDelay={0}
                timeout={400}
              >
                <DndContext
                  sensors={dndSensors}
                  autoScroll={false}
                  onDragStart={(event) => {
                    contextDragKeyRef.current = String(event.active.id);
                  }}
                >
                  <ul
                    ref={searchResultsListRef}
                    id="sidebar-thread-search-results"
                    role="listbox"
                    aria-label={gt("Thread search results")}
                    className="flex flex-col gap-px"
                  >
                    {threadSearchResults.map((thread, index) => {
                      const threadKey = scopedThreadKey(
                        scopeThreadRef(thread.environmentId, thread.id),
                      );
                      return (
                        <SidebarSearchResultRow
                          isSettled={settledThreadKeys.has(threadKey)}
                          depth={hierarchy?.ancestorsOf(threadKey).length}
                          key={threadKey}
                          thread={thread}
                          project={
                            projectByKey.get(`${thread.environmentId}:${thread.projectId}`) ?? null
                          }
                          projectDisplayName={
                            projectDisplayNameByKey.get(
                              `${thread.environmentId}:${thread.projectId}`,
                            ) ?? null
                          }
                          environmentLabel={environmentLabelById.get(thread.environmentId) ?? null}
                          environmentMachine={
                            environmentMachineById.get(thread.environmentId) ?? "server"
                          }
                          providerEntryByInstanceId={
                            providerEntriesByEnvironment.get(thread.environmentId) ??
                            EMPTY_PROVIDER_ENTRIES
                          }
                          isHighlighted={activeSearchResultIndex === index}
                          isRouteActive={routeRowThreadKey === threadKey}
                          resultId={threadSearchResultId(index)}
                          searchMatch={
                            threadSearchMatchByKey.get(
                              threadSearchMatchKey({
                                environmentId: thread.environmentId,
                                threadId: thread.id,
                              }),
                            ) ?? null
                          }
                          searchQuery={threadSearchQuery}
                          searchMatchQuery={threadSearch.query}
                          onHighlight={() => setActiveSearchResultIndex(index)}
                          onSelect={() => selectThreadSearchResult(thread)}
                          onContextMenu={handleSearchResultContextMenu}
                          onQuickDelete={splitProjectSidebar ? requestQuickDelete : undefined}
                          onFileDropThreads={handleThreadFileDrop}
                        />
                      );
                    })}
                  </ul>
                </DndContext>
              </TooltipProvider>
            ) : (
              <p
                role="status"
                className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground"
              >
                {threadSearch.isPending
                  ? gt("Searching thread messages…")
                  : threadSearch.failed
                    ? gt("Couldn't search thread messages")
                    : gt("No threads found")}
              </p>
            )
          ) : null}
          {/* A scope can hide every active thread; say so even when its project still has settled ones. */}
          {!isSearchingThreads &&
          !recentSessionsDocked &&
          !hasProjectFolders &&
          visibleDraftSessionCount === 0 &&
          pinnedThreads.length +
            activeThreads.length +
            workingThreads.length +
            snoozedThreads.length ===
            0 &&
          (settledCount === 0 || scopedProjectGroups.length > 0) ? (
            <div className="flex flex-col items-center gap-2 px-2 py-6 text-center text-xs text-muted-foreground/60">
              {projects.length === 0 ? (
                <>
                  <span>
                    <T>No projects yet</T>
                  </span>
                  <button
                    type="button"
                    onClick={openAddProjectCommandPalette}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                  >
                    <PlusIcon className="-mx-0.5 size-3" />
                    <T>Add project</T>
                  </button>
                </>
              ) : scopedProjectGroups.length > 0 ? (
                <>
                  <span>
                    {settledCount > 0
                      ? scopedProjectGroups.length > 1
                        ? gt("No active threads in these projects")
                        : gt("No active threads in {project}", {
                            project: scopedProjectGroups[0]!.displayName,
                          })
                      : scopedProjectGroups.length > 1
                        ? gt("No threads in these projects yet")
                        : gt("No threads in {project} yet", {
                            project: scopedProjectGroups[0]!.displayName,
                          })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setProjectScopeKeys([])}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                  >
                    <T>Show all projects</T>
                  </button>
                </>
              ) : (
                <T>No threads yet</T>
              )}
            </div>
          ) : null}
          {!isSearchingThreads ? (
            <TooltipProvider
              key="sidebar-thread-tooltips-150"
              delay={150}
              closeDelay={0}
              timeout={400}
            >
              <DndContext
                sensors={dndSensors}
                autoScroll={isContextDrag ? false : SIDEBAR_AUTO_SCROLL}
                collisionDetection={dndCollisionDetection}
                modifiers={dndModifiers}
                onDragStart={handleThreadDragStart}
                onDragOver={handleThreadDragOver}
                onDragEnd={handleThreadDragEnd}
              >
                <SortableContext items={sortableIds} strategy={sidebarSortingStrategy}>
                  <ul
                    ref={attachTreeRef}
                    id="sidebar-recent-threads"
                    data-local-split-sessions={splitProjectSidebar || undefined}
                    data-local-recent-sessions-collapsed={recentSessionsDocked || undefined}
                    // Presentation flattens VoiceOver's list interaction boundary while preserving descendant
                    // controls.
                    role="presentation"
                    className={cn(
                      "relative flex flex-col gap-px",
                      sidebarListItems.length > 0 && "flex-1",
                      actionSweep !== null && "**:pointer-events-none",
                      // Projected rows (two boundary labels, two hints) extend the scroll range; a range that
                      // shrinks as the target changes clamps scrollTop and flips the target under a still pointer.
                      dragState !== null &&
                        "after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-30 after:h-px after:content-['']",
                    )}
                  >
                    {(() => {
                      const renderThreadRow = (
                        thread: EnvironmentThreadShell,
                        section: SidebarSection,
                        // The tree row of the project folder this row sits in.
                        folderRow?: string,
                        depth = 0,
                      ) => {
                        const threadKey = scopedThreadKey(
                          scopeThreadRef(thread.environmentId, thread.id),
                        );
                        const isCard =
                          section === "active" || section === "pinned" || section === "working";
                        const rowVariant = splitProjectSidebar
                          ? "folder"
                          : folderRow
                            ? folderRowsMultiline
                              ? "folder-multiline"
                              : "folder"
                            : isCard
                              ? "card"
                              : "slim";
                        return (
                          <SortableThreadRow
                            key={threadKey}
                            sortableId={threadKey}
                            contextDrag={isContextDrag}
                            sortableDisabled={
                              renamingThreadKey === threadKey ||
                              !draggableThreadKeys.has(threadKey) ||
                              optimisticDrop !== null
                            }
                            thread={thread}
                            variant={rowVariant}
                            localLayout={
                              splitProjectSidebar
                                ? {
                                    depth,
                                    disclosure: hierarchy?.childrenByKey.has(threadKey)
                                      ? {
                                          expanded: expandedChildKeys.has(threadKey),
                                          onToggle: () => toggleChildren(threadKey),
                                          agents: hierarchy.agentsOf(threadKey),
                                          hiddenCount:
                                            (hierarchy.childrenByKey.get(threadKey)?.length ?? 0) -
                                            (visibleChildren?.get(threadKey)?.length ?? 0),
                                          hiddenThreads: expandedChildKeys.has(threadKey)
                                            ? EMPTY_THREADS
                                            : hierarchy.descendantsOf(threadKey),
                                        }
                                      : null,
                                  }
                                : undefined
                            }
                            navigationParent={
                              hierarchy?.parentByKey.get(threadKey) ??
                              folderRow ??
                              (section === "working" ||
                              section === "snoozed" ||
                              section === "settled"
                                ? `shelf:${section}`
                                : undefined)
                            }
                            variantAction={
                              section === "snoozed"
                                ? "unsnooze"
                                : section === "settled"
                                  ? "unsettle"
                                  : "settle"
                            }
                            settlementSupported={serverConfigs.has(thread.environmentId)}
                            snoozeSupported={serverConfigs.has(thread.environmentId)}
                            pinningSupported={serverConfigs.has(thread.environmentId)}
                            isPinned={thread.pinnedAt != null}
                            dropVerb={
                              dragState?.activeKey === threadKey
                                ? resolveSidebarDropVerb(dragState.activeSection, dragTargetSection)
                                : null
                            }
                            dragOverPinned={
                              dragState?.activeKey === threadKey && dragTargetSection === "pinned"
                            }
                            sweepAction={
                              actionSweep?.keys.has(threadKey) ? actionSweep.action : null
                            }
                            snoozeWakeLabelText={
                              section === "snoozed" && thread.snoozedUntil != null
                                ? snoozeWakeLabel(
                                    thread.snoozedUntil,
                                    { now: new Date().toISOString() },
                                    messages,
                                  )
                                : null
                            }
                            wokeAt={threadWokeAt(thread, { now: snoozeNow })}
                            isActive={
                              !(LOCAL_CUSTOM_DESKTOP && localProjectsOpen) &&
                              routeRowThreadKey === threadKey
                            }
                            revealRef={
                              routeRowThreadKey === threadKey ? revealActiveRow : undefined
                            }
                            isRouteThread={routeThreadKey === threadKey}
                            readOpensPullRequestsInRightPanel={readOpensPullRequestsInRightPanel}
                            jumpLabel={
                              showJumpHints ? (jumpLabelByKey.get(threadKey) ?? null) : null
                            }
                            currentEnvironmentId={primaryEnvironmentId}
                            environmentLabel={
                              environmentLabelById.get(thread.environmentId) ?? null
                            }
                            environmentMachine={
                              environmentMachineById.get(thread.environmentId) ?? "server"
                            }
                            scratchMachineLabel={scratchMachineLabelFor(thread)}
                            project={
                              projectByKey.get(`${thread.environmentId}:${thread.projectId}`) ??
                              null
                            }
                            projectDisplayName={
                              projectDisplayNameByKey.get(
                                `${thread.environmentId}:${thread.projectId}`,
                              ) ?? null
                            }
                            providerEntryByInstanceId={
                              providerEntriesByEnvironment.get(thread.environmentId) ??
                              EMPTY_PROVIDER_ENTRIES
                            }
                            timestampFormat={timestampFormat}
                            onThreadClick={handleThreadClick}
                            onThreadActivate={navigateToThread}
                            onStartRename={startThreadRename}
                            onRenameTitleChange={setRenamingTitle}
                            onCommitRename={commitThreadRename}
                            onCancelRename={cancelThreadRename}
                            isRenaming={renamingThreadKey === threadKey}
                            renamingTitle={renamingThreadKey === threadKey ? renamingTitle : ""}
                            onContextMenu={handleThreadContextMenu}
                            onQuickDelete={splitProjectSidebar ? requestQuickDelete : undefined}
                            onSettle={attemptSettle}
                            onActionSweepStart={startActionSweep}
                            onUnsettle={attemptUnsettle}
                            onSnooze={attemptSnooze}
                            onUnsnooze={attemptUnsnooze}
                            onUnpin={attemptUnpin}
                            onAcknowledgeWoke={acknowledgeWoke}
                            onFileDropThreads={handleThreadFileDrop}
                          />
                        );
                      };
                      const renderGroupedThreads = (
                        roots: readonly EnvironmentThreadShell[],
                        section: SidebarSection,
                        folderRow?: string,
                      ) => {
                        const rows = visibleChildren
                          ? flattenLocalSidebarHierarchy(roots, visibleChildren, (key) =>
                              expandedChildKeys.has(key),
                            )
                          : roots.map((thread) => ({ thread, depth: 0 }));
                        return rows.map(({ thread, depth }) =>
                          renderThreadRow(thread, section, folderRow, depth),
                        );
                      };
                      const renderMore = (key: string) => (
                        <li key={`${key}:more`}>
                          <button
                            type="button"
                            onClick={() => showMoreFolder(key)}
                            data-sidebar-group-more={splitProjectSidebar ? key : undefined}
                            className={cn(
                              "w-full cursor-pointer rounded-md text-left text-sidebar-muted-foreground hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                              splitProjectSidebar
                                ? "local-sidebar-row local-sidebar-helper"
                                : "h-7 ps-8 text-xs",
                            )}
                          >
                            {splitProjectSidebar ? (
                              <span className="local-sidebar-slot" aria-hidden />
                            ) : null}
                            <span
                              className={splitProjectSidebar ? "local-sidebar-label" : undefined}
                            >
                              {gt("Show more", { $context: "more threads in a sidebar group" })}
                            </span>
                          </button>
                        </li>
                      );
                      const from = isContextDrag ? null : (dragState?.activeSection ?? null);
                      const settledItems: ReactNode[] = [];
                      const items: ReactNode[] = [
                        <SidebarDraftBlock
                          key="draft-sessions"
                          draftIds={draftIds}
                          routeDraftComposer={routeDraftComposer}
                          jumpLabelByDraftId={draftJumpLabelById}
                          projectByKey={projectByKey}
                          projectDisplayNameByKey={projectDisplayNameByKey}
                          routeDraftId={routeDraftIdForRows}
                          onNavigateToDraft={navigateToDraft}
                          onDraftContextMenu={handleDraftContextMenu}
                        />,
                      ];
                      for (const item of sidebarListItems) {
                        if (item.kind === "thread") {
                          // Folders draw active rows in their own place below.
                          if (projectFolders !== null && item.section === "active") continue;
                          if (splitProjectSidebar && item.section === "pinned") continue;
                          const destination =
                            splitProjectSidebar && item.section === "settled"
                              ? settledItems
                              : items;
                          destination.push(
                            renderThreadRow(threadByKey.get(item.key)!, item.section),
                          );
                          continue;
                        }
                        if (splitProjectSidebar && item.marker === "pinned-header") {
                          if (visiblePinnedThreads.length > 0) {
                            items.push(
                              ...renderGroupedThreads(visiblePinnedThreads, "pinned", undefined),
                            );
                            if (pinnedRoots.length > visiblePinnedThreads.length) {
                              items.push(renderMore("local-pinned"));
                            }
                            if (
                              sections.length > 0 ||
                              (projectFolders !== null && projectFolders.length > 0)
                            ) {
                              items.push(
                                <li
                                  key="local-pinned-divider"
                                  role="separator"
                                  aria-hidden="true"
                                  className="local-sidebar-pinned-divider list-none"
                                />,
                              );
                            }
                          }
                          continue;
                        }
                        if (projectFolders !== null && item.marker === "active-placeholder") {
                          for (const section of sections) {
                            if (section.key === "local-unified") {
                              items.push(
                                ...renderGroupedThreads(section.visible, "active", undefined),
                              );
                              if (section.remaining > 0) items.push(renderMore(section.key));
                              continue;
                            }
                            const labels: Record<string, string> = {
                              "no-project": gt("No project"),
                              today: gt("Today"),
                              yesterday: gt("Yesterday"),
                              older: gt("Older"),
                              attention: gt("Needs attention"),
                              working: gt("Working"),
                              failed: gt("Failed", { $context: "thread status" }),
                              unread: gt("Unread"),
                              idle: gt("Idle"),
                            };
                            items.push(
                              <LocalSidebarSection
                                key={section.key}
                                id={section.key}
                                label={labels[section.key] ?? section.key}
                                count={splitProjectSidebar ? section.allThreads.length : undefined}
                                collapsed={section.collapsed}
                                onToggle={() => toggleSection(section.key)}
                                hiddenThreads={
                                  splitProjectSidebar && section.collapsed
                                    ? section.allThreads
                                    : EMPTY_THREADS
                                }
                              />,
                              ...renderGroupedThreads(
                                section.visible,
                                "active",
                                splitProjectSidebar ? `group:${section.key}` : undefined,
                              ),
                            );
                            if (section.remaining > 0) items.push(renderMore(section.key));
                          }
                          const hideSingleProjectHeader =
                            splitProjectSidebar &&
                            scopedProjectGroups.length === 1 &&
                            groupView === "project" &&
                            projectFolders.length === 1;
                          for (const folder of projectFolders) {
                            if (!hideSingleProjectHeader) {
                              items.push(
                                <SidebarProjectFolderHeader
                                  key={`project-folder:${folder.group.projectKey}`}
                                  group={folder.group}
                                  collapsed={folder.collapsed}
                                  hiddenThreads={folder.hiddenThreads}
                                  groupedCount={splitProjectSidebar ? folder.count : undefined}
                                  onToggle={toggleProjectFolder}
                                  onNewThread={startThreadInProjectFolder}
                                  onContextMenu={handleProjectFolderContextMenu}
                                />,
                              );
                            }
                            items.push(
                              ...renderGroupedThreads(
                                folder.threads,
                                "active",
                                hideSingleProjectHeader
                                  ? undefined
                                  : sidebarFolderRowId(folder.group.projectKey),
                              ),
                            );
                            if (folder.remaining > 0)
                              items.push(renderMore(folder.group.projectKey));
                          }
                          continue;
                        }
                        switch (item.marker) {
                          case "pinned-header":
                            items.push(
                              <SidebarDragBoundary
                                key="pinned-header"
                                marker="pinned-header"
                                label={gt("Pinned", { $context: "sidebar section" })}
                                visible={from !== null}
                                isDropTarget={dragTargetSection === "pinned"}
                              />,
                            );
                            break;
                          case "pinned-divider":
                            items.push(
                              <SidebarDragBoundary
                                key="pinned-divider"
                                marker="pinned-divider"
                                label={gt("Active", { $context: "sidebar section" })}
                                visible={from !== null}
                                isDropTarget={dragTargetSection === "active"}
                              />,
                            );
                            break;
                          case "active-placeholder":
                            items.push(
                              <SidebarSectionPlaceholder
                                key="active-placeholder"
                                marker="active-placeholder"
                                label={gt("Active", { $context: "sidebar section" })}
                                showHint={
                                  from !== null &&
                                  (activeThreads.length === 0 ||
                                    (from === "active" &&
                                      activeThreads.length === 1 &&
                                      dragTargetSection !== null &&
                                      dragTargetSection !== "active"))
                                }
                                isDropTarget={dragTargetSection === "active"}
                              />,
                            );
                            break;
                          case "working-header":
                            items.push(
                              <SidebarSectionHeader
                                key="working-shelf-header"
                                marker="working-header"
                                className="mt-auto"
                                label={gt("Working", { $context: "sidebar section" })}
                                count={workingThreads.length}
                                toggle={{
                                  expanded: workingShelfExpanded,
                                  onToggle: toggleWorkingShelf,
                                }}
                              />,
                            );
                            break;
                          case "snoozed-header":
                            items.push(
                              <SidebarSectionHeader
                                key="snoozed-shelf-header"
                                marker="snoozed-header"
                                className={cn(workingThreads.length === 0 && "mt-auto")}
                                label={gt("Snoozed", { $context: "sidebar section" })}
                                count={snoozedThreads.length}
                                toggle={{
                                  expanded: snoozedShelfExpanded,
                                  onToggle: toggleSnoozedShelf,
                                }}
                              />,
                            );
                            break;
                          case "settled-header":
                            (splitProjectSidebar ? settledItems : items).push(
                              <SidebarSectionHeader
                                key="settled-shelf-header"
                                marker="settled-header"
                                className={cn(
                                  workingThreads.length + snoozedThreads.length === 0 && "mt-auto",
                                )}
                                label={gt("Settled", { $context: "sidebar section" })}
                                count={settledCount}
                                dragging={from !== null}
                                isDropTarget={dragTargetSection === "settled"}
                                toggle={{
                                  expanded: settledShelfExpanded,
                                  onToggle: toggleSettledShelf,
                                }}
                              />,
                            );
                            break;
                          case "settled-placeholder":
                            (splitProjectSidebar ? settledItems : items).push(
                              <SidebarSectionPlaceholder
                                key="settled-placeholder"
                                marker="settled-placeholder"
                                label={gt("Settled", { $context: "sidebar section" })}
                                showHint={
                                  from !== null &&
                                  (renderedSettledThreads.length === 0 ||
                                    (from === "settled" &&
                                      renderedSettledThreads.length === 1 &&
                                      dragTargetSection !== null &&
                                      dragTargetSection !== "settled"))
                                }
                                isDropTarget={dragTargetSection === "settled"}
                              />,
                            );
                            break;
                        }
                      }
                      const settledMore =
                        (splitProjectSidebar ? showLocalSettled : settledShelfExpanded) &&
                        hiddenSettledCount > 0 ? (
                          <li key="settled-more" className="list-none">
                            <button
                              type="button"
                              data-sidebar-row="settled:more"
                              data-sidebar-parent="shelf:settled"
                              aria-disabled={olderSettledShelf.loading}
                              onClick={() => {
                                if (olderSettledShelf.loading) return;
                                olderSettledShelf.retry();
                                showMoreSettled();
                              }}
                              className={cn(
                                "cursor-pointer aria-disabled:cursor-default",
                                splitProjectSidebar
                                  ? "local-sidebar-row local-sidebar-helper"
                                  : "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                              )}
                            >
                              <span
                                className={splitProjectSidebar ? "local-sidebar-slot" : "contents"}
                              >
                                <ChevronDownIcon
                                  aria-hidden
                                  className={
                                    splitProjectSidebar
                                      ? "local-sidebar-chevron"
                                      : "size-4 shrink-0"
                                  }
                                  strokeWidth={1.75}
                                  absoluteStrokeWidth
                                />
                              </span>
                              <span
                                className={splitProjectSidebar ? "local-sidebar-label" : undefined}
                              >
                                {olderSettledShelf.loading
                                  ? gt("Loading")
                                  : olderSettledShelf.failed
                                    ? gt("Could not load older threads. Retry")
                                    : gt(
                                        "{count, plural, one {Show {count} more} other {Show {count} more}}",
                                        {
                                          count: Math.min(
                                            hiddenSettledCount,
                                            SETTLED_TAIL_PAGE_COUNT,
                                          ),
                                        },
                                      )}
                              </span>
                            </button>
                          </li>
                        ) : null;
                      if (splitProjectSidebar) {
                        if (showLocalSettled && settledItems.length > 0) {
                          const [heading, ...rows] = settledItems;
                          items.push(
                            <li
                              key="local-settled-divider"
                              role="separator"
                              aria-hidden="true"
                              className="local-sidebar-pinned-divider list-none"
                            />,
                            heading,
                            ...rows,
                          );
                          if (settledMore !== null) {
                            items.push(settledMore);
                          }
                        }
                      } else if (settledMore !== null) {
                        items.push(settledMore);
                      }
                      return items;
                    })()}
                  </ul>
                </SortableContext>
              </DndContext>
            </TooltipProvider>
          ) : null}
        </SidebarGroup>
      </SidebarContent>
      {!boringSidebarEnabled && !splitProjectSidebar && scopeGroups.length > 0 ? (
        <nav
          data-slot="sidebar-project-shortcuts"
          aria-label={gt("Projects")}
          className="shrink-0 border-t border-sidebar-border px-(--sidebar-content-inset) py-1"
        >
          <h2>
            <button
              type="button"
              aria-expanded={projectsExpanded}
              aria-controls="sidebar-project-folders"
              onClick={() => setProjectsExpanded(!projectsExpanded)}
              className="flex w-full cursor-pointer items-center justify-between rounded-(--control-radius) px-2 py-1.5 text-left text-xs font-medium text-sidebar-muted-foreground hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {gt("Projects")}
              <ChevronDownIcon
                aria-hidden
                className={cn("size-3", !projectsExpanded && "-rotate-90")}
              />
            </button>
          </h2>
          <ul
            id="sidebar-project-folders"
            hidden={!projectsExpanded}
            className="max-h-[34dvh] overflow-y-auto [scrollbar-width:thin]"
          >
            {projectsExpanded &&
              groupSidebarThreadsByProject(
                scopeGroups,
                sortWorkingThreadsBySend(
                  filterSidebarV2VisibleThreads(listedThreads, null, delegatedUnderParent),
                ),
                () => true,
              ).map(({ group, threads }) => {
                const open = openProjectFolders.includes(group.projectKey);
                return (
                  <Fragment key={group.projectKey}>
                    <SidebarProjectFolderHeader
                      compact
                      group={group}
                      collapsed={!open}
                      hiddenThreads={open ? EMPTY_THREADS : threads}
                      onToggle={() =>
                        setOpenProjectFolders(
                          open
                            ? openProjectFolders.filter((key) => key !== group.projectKey)
                            : [...openProjectFolders, group.projectKey],
                        )
                      }
                      onNewThread={startThreadInProjectFolder}
                      onContextMenu={handleProjectFolderContextMenu}
                    />
                    {open && threads.length === 0 ? (
                      <li className="py-1 ps-8 text-xs text-sidebar-muted-foreground">
                        {gt("No threads yet")}
                      </li>
                    ) : null}
                    {open &&
                      threads.map((thread) => {
                        const ref = scopeThreadRef(thread.environmentId, thread.id);
                        const key = scopedThreadKey(ref);
                        return (
                          <li key={key}>
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <button
                                    type="button"
                                    aria-current={routeThreadKey === key ? "page" : undefined}
                                    onClick={() => void navigateToThread(ref)}
                                    className="block h-7 w-full cursor-pointer truncate rounded-(--control-radius) pe-2 ps-8 text-left text-sm text-sidebar-muted-foreground hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:bg-sidebar-row-selected aria-[current=page]:text-sidebar-foreground"
                                  />
                                }
                              >
                                {thread.title}
                              </TooltipTrigger>
                              <TooltipPopup side="right">{thread.title}</TooltipPopup>
                            </Tooltip>
                          </li>
                        );
                      })}
                  </Fragment>
                );
              })}
          </ul>
        </nav>
      ) : null}
      <SidebarChromeFooter />
    </SidebarFolderDrop>
  );
}
