import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

type Thread = Pick<
  EnvironmentThreadShell,
  "environmentId" | "id" | "lineage" | "forkedFrom" | "delegatedFrom" | "updatedAt"
>;

export const isSidebarAgent = (thread: Pick<Thread, "lineage" | "delegatedFrom">) =>
  !thread.lineage.sideChat &&
  (thread.lineage.relationshipToParent === "subagent" || thread.delegatedFrom != null);

export const localSidebarThreadKey = (thread: Pick<Thread, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export function buildLocalSidebarHierarchy<T extends Thread>(threads: readonly T[]) {
  const byKey = new Map<string, T>();
  for (const thread of threads) byKey.set(localSidebarThreadKey(thread), thread);
  const parentCandidates = new Map<string, string>();
  for (const [key, thread] of byKey) {
    const parentId =
      thread.lineage.parentThreadId ??
      (thread.forkedFrom?.type === "run" ? thread.forkedFrom.threadId : null);
    const parentKey = thread.delegatedFrom
      ? scopedThreadKey(thread.delegatedFrom)
      : parentId === null
        ? null
        : scopedThreadKey(scopeThreadRef(thread.environmentId, parentId));
    if (parentKey !== null && parentKey !== key && byKey.has(parentKey)) {
      parentCandidates.set(key, parentKey);
    }
  }

  const parentByKey = new Map<string, string>();
  const checked = new Set<string>();
  for (const key of parentCandidates.keys()) {
    if (checked.has(key)) continue;
    const path = new Set<string>();
    let ancestor: string | undefined = key;
    while (ancestor !== undefined && !checked.has(ancestor) && !path.has(ancestor)) {
      path.add(ancestor);
      ancestor = parentCandidates.get(ancestor);
    }
    for (const member of path) {
      checked.add(member);
      const parent = parentCandidates.get(member);
      if (parent !== undefined && (ancestor === undefined || !path.has(ancestor))) {
        parentByKey.set(member, parent);
      }
    }
  }

  const childrenByKey = new Map<string, T[]>();
  const roots: T[] = [];
  for (const [key, thread] of byKey) {
    const parent = parentByKey.get(key);
    if (parent === undefined) roots.push(thread);
    else {
      const children = childrenByKey.get(parent);
      if (children) children.push(thread);
      else childrenByKey.set(parent, [thread]);
    }
  }

  const ancestorsOf = (key: string | null) => {
    const ancestors: string[] = [];
    for (let cursor = key === null ? undefined : parentByKey.get(key); cursor !== undefined;) {
      ancestors.push(cursor);
      cursor = parentByKey.get(cursor);
    }
    return ancestors;
  };

  const descendantsOf = (key: string, agentsOnly = false) => {
    const descendants: T[] = [];
    const append = (parent: string) => {
      for (const child of childrenByKey.get(parent) ?? []) {
        if (!agentsOnly || isSidebarAgent(child)) descendants.push(child);
      }
    };
    append(key);
    for (const child of descendants) {
      append(localSidebarThreadKey(child));
    }
    return descendants;
  };

  return {
    roots,
    byKey,
    childrenByKey,
    parentByKey,
    ancestorsOf,
    descendantsOf,
    agentsOf: (key: string) => descendantsOf(key, true),
    activityFor(thread: T) {
      let latest = thread.updatedAt;
      for (const child of descendantsOf(localSidebarThreadKey(thread))) {
        if (child.updatedAt > latest) latest = child.updatedAt;
      }
      return latest;
    },
  };
}

export function flattenLocalSidebarHierarchy<T extends Thread>(
  roots: readonly T[],
  childrenByKey: ReadonlyMap<string, readonly T[]>,
  isExpanded: (key: string) => boolean,
) {
  const rows: Array<{ thread: T; depth: number }> = [];
  const pending = roots.map((thread) => ({ thread, depth: 0 })).reverse();
  for (let row = pending.pop(); row !== undefined; row = pending.pop()) {
    rows.push(row);
    const key = localSidebarThreadKey(row.thread);
    const children = childrenByKey.get(key);
    if (children && isExpanded(key)) {
      for (let index = children.length - 1; index >= 0; index--) {
        pending.push({ thread: children[index]!, depth: row.depth + 1 });
      }
    }
  }
  return rows;
}
