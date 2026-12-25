import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ScopedThreadRef, ServerProvider } from "@t3tools/contracts";
import { useLocale } from "gt-react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  FileTextIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { readDesktopPrimaryBearerToken } from "../../environments/primary/desktopAuth";
import { resolvePrimaryEnvironmentHttpUrl } from "../../environments/primary/target";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { desktopText, isZhLocale } from "../../localCustomI18n";
import { useRightPanelStore } from "../../rightPanelStore";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

interface LocalContextRuleItem {
  readonly id: string;
  readonly scope: "global" | "workspace";
  readonly label: string;
  readonly displayPath: string;
  readonly fullPath: string;
  readonly sizeBytes: number;
  readonly lineCount: number;
  readonly estimatedTokens: number;
  readonly updatedAtMs: number;
  readonly appliesTo: ReadonlyArray<"claude" | "codex" | "antigravity" | "gemini">;
  readonly activeForSelectedProvider: boolean;
  readonly previewText: string;
  readonly truncated: boolean;
}

function RuleNotes({ items, zh }: { items: readonly LocalContextRuleItem[]; zh: boolean }) {
  const scopes = { global: 0, workspace: 0 };
  const seen = new Map<string, string>();
  const notes = new Set<string>();
  for (const item of items) {
    scopes[item.scope] += item.estimatedTokens;
    for (const raw of item.previewText.split("\n")) {
      const line = raw
        .trim()
        .replace(/^[-*]\s+/, "")
        .replace(/\s+/g, " ");
      if (line.length < 8 || line.startsWith("#") || line.length > 240) continue;
      const other = seen.get(line);
      if (other && other !== item.label)
        notes.add(
          desktopText(zh, "Duplicate") +
            " · " +
            other +
            " / " +
            item.label +
            " · " +
            line.slice(0, 44),
        );
      seen.set(line, item.label);
      const match = /^(必须|禁止|不得|总是|始终|不要|always |never |must not |must )(.{5,})$/i.exec(
        line,
      );
      if (!match) continue;
      const polarity = /^(禁止|不得|不要|never|must not)/i.test(match[1]!) ? "-" : "+";
      const subject = match[2]!.trim().replace(/[.。]$/, "");
      const opposite = seen.get((polarity === "+" ? "-" : "+") + "\0" + subject);
      if (opposite)
        notes.add(
          desktopText(zh, "Possible conflict") +
            " · " +
            opposite +
            " / " +
            item.label +
            " · " +
            subject.slice(0, 44),
        );
      seen.set(polarity + "\0" + subject, item.label);
    }
  }
  return (
    <div className="mb-2 space-y-1 text-xs text-muted-foreground">
      <p>
        {desktopText(zh, "Global")}{" "}
        {desktopText(zh, "~{value} tok", scopes.global.toLocaleString())}
        {" · "}
        {desktopText(zh, "Project")}{" "}
        {desktopText(zh, "~{value} tok", scopes.workspace.toLocaleString())}
      </p>
      {notes.size > 0 && (
        <details>
          <summary className="cursor-pointer">
            {desktopText(zh, "Check previewed rules")} ({notes.size})
          </summary>
          {[...notes].map((note) => (
            <p className="mt-1 wrap-anywhere" key={note}>
              {note}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}

interface LocalContextRulesSnapshot {
  readonly updatedAtMs: number;
  readonly selectedProviderKind: "claude" | "codex" | "antigravity" | "gemini" | null;
  readonly cwd: string | null;
  readonly items: ReadonlyArray<LocalContextRuleItem>;
  readonly activeTokenEstimate: number;
}

function isSameOriginBrowserPrimary(): boolean {
  if (
    typeof window === "undefined" ||
    window.desktopBridge !== undefined ||
    !window.location.origin.startsWith("http")
  ) {
    return false;
  }
  try {
    return new URL(resolvePrimaryEnvironmentHttpUrl("/")).origin === window.location.origin;
  } catch {
    return false;
  }
}

export function LocalActiveContextPopover({
  contextLabel,
  contextValue,
  contextPercent,
  contextWindow,
  cwd = null,
  threadRef = null,
  selectedProvider,
  executionModeLabel,
  draftAttachmentCount = 0,
  draftChars = 0,
  onCompact = null,
}: {
  readonly contextLabel: string;
  readonly contextValue: string | null;
  readonly contextPercent: number | null;
  readonly contextWindow: ContextWindowSnapshot;
  readonly cwd?: string | null;
  readonly threadRef?: ScopedThreadRef | null;
  readonly selectedProvider: ServerProvider | null;
  readonly executionModeLabel?: string | undefined;
  readonly draftAttachmentCount?: number | undefined;
  readonly draftChars?: number | undefined;
  readonly onCompact?: (() => void) | null;
}) {
  const locale = useLocale();
  const isZh = isZhLocale(locale);
  const [open, setOpen] = useState(false);
  const [scan, setScan] = useState<{
    key: string;
    snapshot: LocalContextRulesSnapshot | null;
  } | null>(null);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const providerHint =
    selectedProvider?.instanceId === "acpRegistry_agy"
      ? "antigravity"
      : (selectedProvider?.driver ?? "");

  const scanKey = JSON.stringify([cwd, providerHint, refreshNonce]);
  const loading = open && scan?.key !== scanKey;
  const snapshot = scan?.key === scanKey ? scan.snapshot : null;
  const failed = open && !loading && !snapshot;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Scan only while open, scoped to the displayed workspace and provider.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const run = async () => {
      try {
        const params: Record<string, string> = {};
        if (cwd) params.cwd = cwd;
        if (providerHint) params.provider = providerHint;
        const url = resolvePrimaryEnvironmentHttpUrl("/api/local-custom/context-rules", params);
        const sameOriginBrowser = isSameOriginBrowserPrimary();
        const headers: Record<string, string> = {};
        if (!sameOriginBrowser) {
          const bearer = await readDesktopPrimaryBearerToken();
          if (bearer) headers.Authorization = `Bearer ${bearer}`;
        }
        const response = await fetch(url, {
          method: "GET",
          headers,
          credentials: sameOriginBrowser ? "include" : "omit",
          cache: "no-store",
          signal: controller.signal,
        });
        const data = response.ok ? ((await response.json()) as LocalContextRulesSnapshot) : null;
        if (!controller.signal.aborted) {
          setScan({ key: scanKey, snapshot: Array.isArray(data?.items) ? data : null });
        }
      } catch {
        if (!controller.signal.aborted) setScan({ key: scanKey, snapshot: null });
      }
    };
    void run();
    return () => controller.abort();
  }, [cwd, open, providerHint, scanKey]);

  const activeItems = snapshot?.items.filter((item) => item.activeForSelectedProvider) ?? [];
  const inactiveItems = snapshot?.items.filter((item) => !item.activeForSelectedProvider) ?? [];
  const hasWorkspaceRuleForActive = activeItems.some((item) => item.scope === "workspace");
  const draftEstimatedTokens = draftChars > 0 ? Math.max(1, Math.round(draftChars / 3.2)) : 0;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setRefreshNonce((value) => value + 1);
        setOpen(next);
      }}
    >
      <PopoverTrigger
        render={
          <button
            type="button"
            data-local-composer-context
            aria-label={`${contextLabel} ${contextValue ?? ""}${contextPercent === null ? "" : ` · ${contextPercent}%`}`}
            className="flex min-h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          />
        }
      >
        <span>{contextLabel}</span>
        {contextPercent !== null ? (
          <span
            aria-hidden
            className="hidden h-0.5 w-7 overflow-hidden rounded-full bg-muted-foreground/25 @min-[44rem]/composer-usage:block"
          >
            <span
              className={cn(
                "block h-full rounded-full",
                contextPercent >= 80
                  ? "bg-error"
                  : contextPercent >= 60
                    ? "bg-desktop-accent"
                    : "bg-foreground/55",
              )}
              style={{ width: `${Math.min(100, contextPercent)}%` }}
            />
          </span>
        ) : null}
        <span className="text-foreground/80">{contextValue}</span>
        {contextPercent !== null ? (
          <span
            className={cn(
              "hidden @min-[30rem]/composer-usage:inline",
              contextPercent >= 60 && "text-desktop-accent",
            )}
          >
            {contextPercent}%
          </span>
        ) : null}
      </PopoverTrigger>

      <PopoverPopup
        side="top"
        align="start"
        width="lg"
        padding="none"
        className="max-w-[calc(100vw-2rem)]"
      >
        <div className="border-b border-border px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              {desktopText(isZh, "Context & local rules")}
            </span>
            <div className="flex items-center gap-1.5">
              {onCompact ? (
                <button
                  type="button"
                  data-local-composer-compact-btn
                  onClick={() => {
                    onCompact();
                    setOpen(false);
                  }}
                  className="cursor-pointer rounded bg-foreground/[0.07] px-2 py-0.5 text-2xs font-medium text-foreground transition-colors hover:bg-foreground/[0.13]"
                >
                  {desktopText(isZh, "Compact /compact")}
                </button>
              ) : null}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={() => setRefreshNonce((value) => value + 1)}
                      aria-label={desktopText(isZh, "Rescan rule files")}
                      className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    />
                  }
                >
                  <RefreshCwIcon className={cn("size-3", loading && "animate-spin")} />
                </TooltipTrigger>
                <TooltipPopup>{desktopText(isZh, "Rescan rule files")}</TooltipPopup>
              </Tooltip>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between text-2xs text-muted-foreground tabular-nums">
            <span>
              {desktopText(
                isZh,
                "Used {value}",
                `${formatContextWindowTokens(contextWindow.usedTokens)}${contextWindow.maxTokens ? ` / ${formatContextWindowTokens(contextWindow.maxTokens)}` : ""}${contextPercent !== null ? (isZh ? `（${contextPercent}%）` : ` (${contextPercent}%)`) : ""}`,
              )}
            </span>
            {executionModeLabel ? (
              <span>{desktopText(isZh, "Mode: {value}", executionModeLabel)}</span>
            ) : null}
          </div>

          {contextPercent !== null ? (
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  "h-full rounded-full transition-all",
                  contextPercent >= 80
                    ? "bg-error"
                    : contextPercent >= 60
                      ? "bg-desktop-accent"
                      : "bg-foreground/65",
                )}
                style={{ width: `${Math.min(100, Math.max(2, contextPercent))}%` }}
              />
            </div>
          ) : null}

          {contextPercent !== null && contextPercent >= 80 && (
            <p role="status" className="mt-1 text-xs font-medium">
              {desktopText(
                isZh,
                "Context is at least 80% full. Remove unused references or compact manually.",
              )}
            </p>
          )}
          {draftChars > 0 || draftAttachmentCount > 0 ? (
            <div className="mt-1.5 text-2xs text-muted-foreground tabular-nums">
              {desktopText(isZh, "Draft: ")}
              {draftChars > 0
                ? desktopText(isZh, "~{value} tok", draftEstimatedTokens.toLocaleString(locale))
                : desktopText(isZh, "no text")}
              {draftAttachmentCount > 0
                ? desktopText(
                    isZh,
                    draftAttachmentCount === 1 ? " · {value} attachment" : " · {value} attachments",
                    draftAttachmentCount,
                  )
                : ""}
            </div>
          ) : null}
        </div>

        <div className="max-h-80 overflow-y-auto px-3.5 py-2.5 text-xs">
          {open && activeItems.length > 0 && <RuleNotes items={activeItems} zh={isZh} />}
          <div className="mb-1.5 flex items-center justify-between text-2xs text-muted-foreground">
            <span>
              {desktopText(
                isZh,
                snapshot?.selectedProviderKind
                  ? "Matching rules ({value})"
                  : "Detected rules ({value})",
                activeItems.length,
              )}
            </span>
            {snapshot ? (
              <span className="tabular-nums">
                {desktopText(
                  isZh,
                  "~{value} tok total",
                  snapshot.activeTokenEstimate.toLocaleString(locale),
                )}
              </span>
            ) : null}
          </div>

          <p className="mb-2 text-xs text-muted-foreground">
            {desktopText(isZh, "Estimated from local files. Actual model loading is unconfirmed.")}
          </p>
          {snapshot?.cwd ? (
            <p className="mb-2 break-all text-xs text-muted-foreground" dir="auto">
              {snapshot.cwd}
            </p>
          ) : null}
          {failed ? (
            <p role="alert">{desktopText(isZh, "Rule scan failed. Try again.")}</p>
          ) : activeItems.length === 0 ? (
            <div className="rounded-lg bg-muted/40 px-2.5 py-2 text-2xs text-muted-foreground">
              {loading
                ? desktopText(isZh, "Scanning global and workspace rule files...")
                : desktopText(
                    isZh,
                    "No global or workspace rule files detected for this provider.",
                  )}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {activeItems.map((rule) => {
                const expanded = expandedRuleId === rule.id;
                return (
                  <div
                    key={rule.id}
                    className="rounded-lg border border-border/70 bg-muted/25 px-2.5 py-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedRuleId(expanded ? null : rule.id)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                      >
                        {expanded ? (
                          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                        )}
                        <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate font-medium text-foreground">{rule.label}</span>
                        <span className="shrink-0 rounded bg-foreground/[0.07] px-1 py-0.5 text-3xs text-muted-foreground">
                          {desktopText(isZh, rule.scope === "workspace" ? "Workspace" : "Global")}
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground tabular-nums">
                        <span>
                          {rule.lineCount}
                          {desktopText(isZh, rule.lineCount === 1 ? " line" : " lines")}
                          {" · "}
                          {desktopText(
                            isZh,
                            "~{value} tok",
                            rule.estimatedTokens.toLocaleString(locale),
                          )}
                        </span>
                        {threadRef && rule.scope === "workspace" ? (
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  aria-label={desktopText(isZh, "Open in right panel")}
                                  onClick={() => {
                                    useRightPanelStore
                                      .getState()
                                      .openFile(threadRef, rule.fullPath);
                                    setOpen(false);
                                  }}
                                  className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                                />
                              }
                            >
                              <ExternalLinkIcon className="size-3" />
                            </TooltipTrigger>
                            <TooltipPopup>{desktopText(isZh, "Open in right panel")}</TooltipPopup>
                          </Tooltip>
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-0.5 truncate pl-5 font-mono text-3xs text-muted-foreground">
                      {rule.displayPath} · {new Date(rule.updatedAtMs).toLocaleString(locale)}
                    </div>
                    {expanded ? (
                      <pre className="mt-2 max-h-40 overflow-auto rounded-md border border-border/60 bg-background p-2 font-mono text-2xs leading-relaxed whitespace-pre-wrap break-words text-foreground/90">
                        {rule.previewText}
                        {rule.truncated ? desktopText(isZh, "\n\n… (preview truncated)") : ""}
                      </pre>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          {cwd && snapshot && !hasWorkspaceRuleForActive && !loading ? (
            <div className="mt-2 text-2xs text-muted-foreground">
              {desktopText(isZh, "No matching project rules found in this directory.")}
            </div>
          ) : null}

          {inactiveItems.length > 0 ? (
            <details className="mt-2.5 border-t border-border/60 pt-2">
              <summary className="cursor-pointer text-2xs text-muted-foreground select-none hover:text-foreground">
                {desktopText(isZh, "Other provider rule files ({value})", inactiveItems.length)}
              </summary>
              <div className="mt-1.5 flex flex-col gap-1">
                {inactiveItems.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 rounded px-1.5 py-1 text-2xs text-muted-foreground"
                  >
                    <span className="truncate">{rule.displayPath}</span>
                    <span className="shrink-0 tabular-nums">
                      {`${rule.lineCount}${desktopText(isZh, rule.lineCount === 1 ? " line" : " lines")}`}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
