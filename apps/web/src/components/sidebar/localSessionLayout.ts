import * as Schema from "effect/Schema";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { localSidebarThreadKey as keyOf } from "./localSidebarHierarchy";

const layoutSchema = Schema.Struct({
  assigned: Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
  order: Schema.Record(Schema.String, Schema.Array(Schema.String)),
});
export type LocalSessionLayout = typeof layoutSchema.Type;
const empty: LocalSessionLayout = { assigned: {}, order: {} };

export function useLocalSessionLayout() {
  return useLocalStorage("t3code:sidebar:local-session-layout:v1", empty, layoutSchema);
}

export function orderLocalSessions(
  threads: readonly EnvironmentThreadShell[],
  preferredIds: readonly string[] | undefined,
) {
  if (!preferredIds?.length) return threads;
  // New conversations keep their natural position, including above the first page.
  const byKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  const ranked: EnvironmentThreadShell[] = [];
  for (const id of preferredIds) {
    const thread = byKey.get(id);
    if (thread) {
      ranked.push(thread);
      byKey.delete(id);
    }
  }
  let index = 0;
  return threads.map((thread) => (byKey.has(keyOf(thread)) ? thread : ranked[index++]!));
}

// Absence follows the workspace. An explicit null means the user dragged the row back out.
export function localProjectSessions(
  groups: readonly SidebarProjectSnapshot[],
  threads: readonly EnvironmentThreadShell[],
  layout: LocalSessionLayout,
) {
  const folders = groups.map((group) => ({ group, threads: [] as EnvironmentThreadShell[] }));
  const byKey = new Map(folders.map((folder) => [folder.group.projectKey, folder]));
  const byWorkspace = new Map<string, (typeof folders)[number]>();
  for (const folder of folders) {
    for (const ref of folder.group.memberProjectRefs) {
      byWorkspace.set(`${ref.environmentId}:${ref.projectId}`, folder);
    }
  }
  const filed = new Set<string>();
  for (const thread of threads) {
    const key = keyOf(thread);
    const destination = layout.assigned[key];
    if (destination === null) continue;
    const custom = destination === undefined ? undefined : byKey.get(destination);
    if (custom) filed.add(key);
    const folder = custom ?? byWorkspace.get(`${thread.environmentId}:${thread.projectId}`);
    folder?.threads.push(thread);
  }
  return {
    filed,
    folders: folders.map(({ group, threads: rows }) => ({
      group,
      threads: orderLocalSessions(rows, layout.order[`folder:${group.projectKey}`]),
    })),
  };
}

export interface LocalSessionDrop {
  project: string | null;
  anchor: string | null;
  after: boolean;
}

export function placeLocalSessions(
  current: LocalSessionLayout,
  keys: readonly string[],
  source: string | null,
  target: LocalSessionDrop,
  siblings: readonly string[],
): LocalSessionLayout {
  const moving = new Set(keys);
  if (!keys.length || (target.anchor !== null && moving.has(target.anchor))) return current;
  const assigned = { ...current.assigned };
  const order = { ...current.order };
  const from = source === null ? "recent" : `folder:${source}`;
  const to = target.project === null ? "recent" : `folder:${target.project}`;
  if (from !== to) {
    for (const key of keys) assigned[key] = target.project;
    if (order[from]) order[from] = order[from].filter((key) => !moving.has(key));
  }
  // Keep the relative positions of collapsed, filtered and currently disconnected rows.
  const prior = order[to] ?? [];
  const visible = new Set(siblings);
  let next = 0;
  const merged = prior.map((key) => (visible.has(key) ? siblings[next++]! : key));
  const rows = [...merged, ...siblings.slice(next)].filter((key) => !moving.has(key));
  const index = target.anchor === null ? 0 : rows.indexOf(target.anchor);
  if (index < 0) return current;
  rows.splice(index + (target.after ? 1 : 0), 0, ...keys);
  order[to] = rows;
  return { assigned, order };
}
