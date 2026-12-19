import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { readThreadShell } from "../../state/entities";
import { toastManager } from "../ui/toast";

const UNDO_WINDOW_MS = 5_000;
const EMPTY_KEYS: ReadonlySet<string> = new Set();

export interface SidebarDeleteEntry {
  threadRef: ScopedThreadRef;
  threadKey: string;
  confirmedRunning: boolean;
}

declare global {
  interface Window {
    flushSidebarQuickDeletes?: () => Promise<void>;
  }
}

export function useSidebarQuickDelete(
  enabled: boolean,
  commit: (entries: SidebarDeleteEntry[]) => Promise<ReadonlySet<string>>,
) {
  const gt = useGT();
  const [hiddenKeys, setHiddenKeys] = useState(EMPTY_KEYS);
  const pending = useRef<SidebarDeleteEntry[]>([]);
  const committing = useRef<Promise<void> | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const toast = useRef<ReturnType<typeof toastManager.add> | undefined>(undefined);

  const endUndoWindow = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    if (toast.current !== undefined) toastManager.close(toast.current);
    toast.current = undefined;
    const entries = pending.current;
    pending.current = [];
    return entries;
  };

  const restore = (entries: SidebarDeleteEntry[], deletedKeys: ReadonlySet<string>) => {
    const restored = entries.filter((entry) => !deletedKeys.has(entry.threadKey));
    if (restored.length === 0) return;
    setHiddenKeys((keys) => {
      const next = new Set(keys);
      for (const entry of restored) next.delete(entry.threadKey);
      return next;
    });
  };

  const flush = useStableCallback((): Promise<void> => {
    const entries = endUndoWindow();
    if (entries.length === 0) return committing.current ?? Promise.resolve();
    const finish = async () => {
      let deletedKeys = EMPTY_KEYS;
      try {
        deletedKeys = await commit(entries);
      } finally {
        restore(entries, deletedKeys);
      }
    };
    const operation = (committing.current ?? Promise.resolve()).then(finish, finish);
    const tracked = operation.finally(() => {
      if (committing.current === tracked) committing.current = undefined;
    });
    committing.current = tracked;
    return tracked;
  });

  const flushOnUnload = useStableCallback(() => {
    void flush().catch((error: unknown) => console.error("Could not flush sidebar deletes", error));
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Registers the renderer flush for native close/reload and page teardown.
  useEffect(() => {
    if (!enabled) return;
    const flushWhileMounted = () => flush();
    window.flushSidebarQuickDeletes = flushWhileMounted;
    window.addEventListener("pagehide", flushOnUnload);
    return () => {
      window.removeEventListener("pagehide", flushOnUnload);
      void flush().then(
        () => {
          if (window.flushSidebarQuickDeletes === flushWhileMounted)
            delete window.flushSidebarQuickDeletes;
        },
        (error: unknown) => console.error("Could not flush sidebar deletes", error),
      );
    };
  }, [enabled, flush, flushOnUnload]);

  const queue = (threadRef: ScopedThreadRef, confirmedRunning: boolean) => {
    const threadKey = scopedThreadKey(threadRef);
    if (hiddenKeys.has(threadKey) || pending.current.some((entry) => entry.threadKey === threadKey))
      return false;
    const batch = pending.current;
    batch.push({ threadRef, threadKey, confirmedRunning });
    setHiddenKeys(
      (keys) =>
        new Set(
          [...keys]
            .filter((key) => {
              const ref = parseScopedThreadKey(key);
              return ref !== null && readThreadShell(ref) !== null;
            })
            .concat(threadKey),
        ),
    );
    const options = {
      type: "success",
      title: gt("{count, plural, one {Deleted # session} other {Deleted # sessions}}", {
        count: batch.length,
      }),
      timeout: 0,
      actionProps: {
        children: gt("Undo"),
        onClick: () => {
          if (pending.current === batch) restore(endUndoWindow(), EMPTY_KEYS);
        },
      },
    };
    if (toast.current === undefined) toast.current = toastManager.add(options);
    else toastManager.update(toast.current, options);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flushOnUnload, UNDO_WINDOW_MS);
    return true;
  };

  return { hiddenKeys, queue };
}
