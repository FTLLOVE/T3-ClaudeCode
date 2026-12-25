import type { VcsProjectChanges } from "@t3tools/contracts";
import { useRenderedAppearance } from "~/hooks/useTheme";
import {
  buildFileDiffEntries,
  getRenderablePatch,
  resolveDiffThemeName,
} from "~/lib/diffRendering";
import { desktopText, useIsZhLocale } from "~/localCustomI18n";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";
import { StyledDiffCodeView } from "../diffs/StyledDiffCodeView";

export default function ProjectFileDiff({
  group,
  file,
  revision,
}: {
  group: SidebarProjectSnapshot;
  file: VcsProjectChanges["files"][number];
  revision: number;
}) {
  const zh = useIsZhLocale();
  const theme = useRenderedAppearance();
  const query = useEnvironmentQuery(
    reviewEnvironment.diffFilePatch({
      environmentId: group.environmentId,
      input: {
        cacheKey: String(revision),
        request: {
          cwd: group.workspaceRoot,
          sourceKind: "working-tree",
          file: { path: file.path, previousPath: file.previousPath, sourceKind: "working-tree" },
        },
      },
    }),
  );
  const diff = query.data?.diff;
  const patch = getRenderablePatch(diff, "project:" + theme, { compactPartialHunkOffsets: true });
  if (query.error)
    return (
      <p role="alert" className="p-4 text-sm">
        {query.error}
      </p>
    );
  if (!patch)
    return (
      <p className="p-4 text-sm">
        {desktopText(zh, query.isPending ? "Loading..." : "No text diff available")}
      </p>
    );
  return (
    <>
      {query.data?.truncated ? (
        <p className="p-2 text-sm">{desktopText(zh, "Diff truncated")}</p>
      ) : null}
      {patch.kind === "raw" ? (
        <pre className="overflow-auto p-3 text-xs">{patch.text}</pre>
      ) : (
        <StyledDiffCodeView
          className="min-h-0 flex-1"
          options={{ theme: resolveDiffThemeName(theme), diffStyle: "unified" }}
          items={buildFileDiffEntries(patch.files).map(({ fileDiff, fileKey, fileVersion }) => ({
            type: "diff",
            id: fileKey,
            fileDiff,
            version: fileVersion,
          }))}
        />
      )}
    </>
  );
}
