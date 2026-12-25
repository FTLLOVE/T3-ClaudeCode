import type { VcsProjectChanges } from "@t3tools/contracts";
import { FileDiffIcon, RefreshCwIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { subscribeDocumentReturn } from "~/lib/documentActivity";
import { desktopText, useIsZhLocale } from "~/localCustomI18n";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useEnvironmentQuery } from "~/state/query";
import { vcsEnvironment } from "~/state/vcs";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";

const ProjectFileDiff = lazy(() => import("./ProjectFileDiff"));

export function ProjectChanges({ group }: { group: SidebarProjectSnapshot }) {
  const zh = useIsZhLocale();
  const anchor = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Observe the row even when the clean badge has no width.
  useEffect(() => {
    const row = anchor.current?.parentElement;
    if (!row) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting));
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  const query = useEnvironmentQuery(
    visible || open
      ? vcsEnvironment.projectChanges({
          environmentId: group.environmentId,
          input: { cwd: group.workspaceRoot, includeFiles: open },
        })
      : null,
  );
  const { refresh, isPending, dataUpdatedAt } = query;
  useLiveRefresh(
    () => {
      if (!isPending && Date.now() - dataUpdatedAt > 1_000) refresh();
    },
    {
      key: JSON.stringify(["project-changes", group.environmentId, group.workspaceRoot]),
      enabled: visible && !open,
      intervalMs: 15_000,
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the open diff stable except on focus or explicit refresh.
  useEffect(() => {
    if (!open || isPending) return;
    return subscribeDocumentReturn(() => {
      if (!document.hidden && Date.now() - dataUpdatedAt > 1_000) refresh();
    });
  }, [open, refresh, isPending, dataUpdatedAt]);
  const files = query.data?.files ?? [];
  const selected = files.find((file) => file.path === path) ?? files[0];
  const label = desktopText(zh, "Changed files");
  return (
    <span ref={anchor} className="flex shrink-0">
      {query.error || query.data?.count || open ? (
        <Tooltip>
          <TooltipTrigger
            aria-label={group.displayName + " · " + label + " " + (query.data?.count ?? "")}
            render={
              <button
                type="button"
                className="me-2 inline-flex h-6 items-center gap-1 rounded-md px-1 text-xs tabular-nums text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
              />
            }
            onClick={() => {
              setPath(null);
              setOpen(true);
            }}
          >
            <FileDiffIcon className="size-3.5" />
            {query.error ? "!" : (query.data?.count ?? "…")}
          </TooltipTrigger>
          <TooltipPopup>{query.error ?? label}</TooltipPopup>
        </Tooltip>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="h-[75dvh] max-w-6xl overflow-hidden">
          <div className="flex items-center gap-2 border-b py-3 ps-4 pe-12">
            <DialogTitle>
              {group.displayName} · {label} {query.data?.count}
            </DialogTitle>
            <button
              type="button"
              aria-label={desktopText(zh, "Refresh")}
              disabled={isPending}
              onClick={refresh}
              className="rounded p-1 hover:bg-muted"
            >
              <RefreshCwIcon className="size-4" />
            </button>
          </div>
          {query.error ? (
            <p role="alert" className="p-4 text-sm">
              {query.error}
            </p>
          ) : !selected ? (
            <p className="p-4 text-sm">
              {desktopText(zh, isPending ? "Loading..." : "No changed files")}
            </p>
          ) : (
            <div className="flex min-h-0 flex-1">
              <div className="w-1/3 max-w-sm overflow-auto border-e p-1">
                {files.map((file) => (
                  <ChangeRow
                    key={file.path}
                    file={file}
                    selected={file === selected}
                    onSelect={setPath}
                  />
                ))}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <Suspense fallback={<p className="p-4">{desktopText(zh, "Loading...")}</p>}>
                  <ProjectFileDiff group={group} file={selected} revision={dataUpdatedAt} />
                </Suspense>
              </div>
            </div>
          )}
        </DialogPopup>
      </Dialog>
    </span>
  );
}

function ChangeRow({
  file,
  selected,
  onSelect,
}: {
  file: VcsProjectChanges["files"][number];
  selected: boolean;
  onSelect: (path: string) => void;
}) {
  const name = file.previousPath ? file.previousPath + " → " + file.path : file.path;
  const status = file.status === "??" ? "U" : file.status.trim();
  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={status + " " + name}
        aria-pressed={selected}
        onClick={() => onSelect(file.path)}
        render={
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-muted aria-pressed:bg-accent"
          />
        }
      >
        <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground">{status}</span>
        <span className="truncate [direction:rtl]">
          <bdi dir="ltr">{name}</bdi>
        </span>
      </TooltipTrigger>
      <TooltipPopup>{name}</TooltipPopup>
    </Tooltip>
  );
}
