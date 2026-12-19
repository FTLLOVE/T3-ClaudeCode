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
import { isZhLocale } from "../../localCustomI18n";
import { useRightPanelStore } from "../../rightPanelStore";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";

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
  readonly appliesTo: ReadonlyArray<"claude" | "codex" | "antigravity">;
  readonly activeForSelectedProvider: boolean;
  readonly previewText: string;
  readonly truncated: boolean;
}

interface LocalContextRulesSnapshot {
  readonly updatedAtMs: number;
  readonly selectedProviderKind: "claude" | "codex" | "antigravity" | null;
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
  model,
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
  readonly model: string;
  readonly executionModeLabel?: string | undefined;
  readonly draftAttachmentCount?: number | undefined;
  readonly draftChars?: number | undefined;
  readonly onCompact?: (() => void) | null;
}) {
  const locale = useLocale();
  const isZh = isZhLocale(locale);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [snapshot, setSnapshot] = useState<LocalContextRulesSnapshot | null>(null);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const providerHint =
    selectedProvider?.driver ?? selectedProvider?.instanceId ?? model ?? "";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads active global and workspace rule files on demand when the context popover opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const run = async () => {
      try {
        const params: Record<string, string> = {};
        if (cwd) params.cwd = cwd;
        if (providerHint) params.provider = providerHint;
        const url = resolvePrimaryEnvironmentHttpUrl("/api/local-custom/context-rules", params);
        const sameOriginBrowser = isSameOriginBrowserPrimary();
        const headers: Record<string, string> = {};
        if (!sameOriginBrowser) {
          const bearer = await readDesktopPrimaryBearerToken().catch(() => null);
          if (bearer) headers.Authorization = `Bearer ${bearer}`;
        }
        const response = await fetch(url, {
          method: "GET",
          headers,
          credentials: sameOriginBrowser ? "include" : "omit",
          cache: "no-store",
        });
        if (!response.ok || cancelled) return;
        const data = (await response.json()) as LocalContextRulesSnapshot;
        if (!cancelled && Array.isArray(data?.items)) {
          setSnapshot(data);
        }
      } catch {
        // Keep previous snapshot or empty fallback cleanly.
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [cwd, open, providerHint, refreshNonce]);

  const activeItems = snapshot?.items.filter((item) => item.activeForSelectedProvider) ?? [];
  const inactiveItems = snapshot?.items.filter((item) => !item.activeForSelectedProvider) ?? [];
  const hasWorkspaceRuleForActive = activeItems.some((item) => item.scope === "workspace");
  const draftEstimatedTokens = draftChars > 0 ? Math.max(1, Math.round(draftChars / 3.2)) : 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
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
                    ? "bg-[#C96442]"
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
              contextPercent >= 60 && "text-[#C96442] dark:text-[#E8937A]",
            )}
          >
            {contextPercent}%
          </span>
        ) : null}
      </PopoverTrigger>

      <PopoverPopup side="top" align="start" className="w-[24rem] max-w-[calc(100vw-2rem)] p-0">
        <div className="border-b border-border px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              {isZh ? "生效上下文与规则清单" : "Active context & rules"}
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
                  className="cursor-pointer rounded bg-foreground/[0.07] px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-foreground/[0.13]"
                >
                  {isZh ? "压缩 /compact" : "Compact /compact"}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setRefreshNonce((value) => value + 1)}
                aria-label={isZh ? "重新检查规则文件" : "Rescan rule files"}
                title={isZh ? "重新检查规则文件" : "Rescan rule files"}
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <RefreshCwIcon className={cn("size-3", loading && "animate-spin")} />
              </button>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between text-[11.5px] text-muted-foreground tabular-nums">
            <span>
              {isZh
                ? `会话已用 ${formatContextWindowTokens(contextWindow.usedTokens)}${contextWindow.maxTokens ? ` / ${formatContextWindowTokens(contextWindow.maxTokens)}` : ""}${contextPercent !== null ? `（${contextPercent}%）` : ""}`
                : `Used ${formatContextWindowTokens(contextWindow.usedTokens)}${contextWindow.maxTokens ? ` / ${formatContextWindowTokens(contextWindow.maxTokens)}` : ""}${contextPercent !== null ? ` (${contextPercent}%)` : ""}`}
            </span>
            {executionModeLabel ? (
              <span>{isZh ? `档位：${executionModeLabel}` : `Mode: ${executionModeLabel}`}</span>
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
                      ? "bg-[#C96442]"
                      : "bg-foreground/65",
                )}
                style={{ width: `${Math.min(100, Math.max(2, contextPercent))}%` }}
              />
            </div>
          ) : null}

          {draftChars > 0 || draftAttachmentCount > 0 ? (
            <div className="mt-1.5 text-[11px] text-muted-foreground tabular-nums">
              {isZh ? "待发草稿：" : "Draft: "}
              {draftChars > 0
                ? isZh
                  ? `约 ${draftEstimatedTokens.toLocaleString(locale)} tok`
                  : `~${draftEstimatedTokens.toLocaleString(locale)} tok`
                : isZh
                  ? "无正文"
                  : "no text"}
              {draftAttachmentCount > 0
                ? isZh
                  ? ` · 含 ${draftAttachmentCount} 个卡片/附件`
                  : ` · ${draftAttachmentCount} ${draftAttachmentCount === 1 ? "attachment" : "attachments"}`
                : ""}
            </div>
          ) : null}
        </div>

        <div className="max-h-80 overflow-y-auto px-3.5 py-2.5 text-xs">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              {isZh
                ? `当前供应商命中的规则（${activeItems.length}）`
                : `Active rules for provider (${activeItems.length})`}
            </span>
            {snapshot ? (
              <span className="tabular-nums">
                {isZh
                  ? `合计约 ${snapshot.activeTokenEstimate.toLocaleString(locale)} tok`
                  : `~${snapshot.activeTokenEstimate.toLocaleString(locale)} tok total`}
              </span>
            ) : null}
          </div>

          {activeItems.length === 0 ? (
            <div className="rounded-lg bg-muted/40 px-2.5 py-2 text-[11.5px] text-muted-foreground">
              {loading
                ? isZh
                  ? "正在核查本机与项目规则文件..."
                  : "Scanning global and workspace rule files..."
                : isZh
                  ? "未检测到当前供应商对应的全局或项目规则文件。"
                  : "No global or workspace rule files detected for this provider."}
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
                        <span className="shrink-0 rounded bg-foreground/[0.07] px-1 py-0.2 text-[10px] text-muted-foreground">
                          {rule.scope === "workspace"
                            ? isZh
                              ? "项目"
                              : "Workspace"
                            : isZh
                              ? "全局"
                              : "Global"}
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                        <span>
                          {isZh
                            ? `${rule.lineCount} 行 · ~${rule.estimatedTokens.toLocaleString(locale)} tok`
                            : `${rule.lineCount} ${rule.lineCount === 1 ? "line" : "lines"} · ~${rule.estimatedTokens.toLocaleString(locale)} tok`}
                        </span>
                        {threadRef && rule.scope === "workspace" ? (
                          <button
                            type="button"
                            onClick={() => {
                              useRightPanelStore.getState().openFile(threadRef, rule.fullPath);
                              setOpen(false);
                            }}
                            title={isZh ? "在右侧面板打开" : "Open in right panel"}
                            className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                          >
                            <ExternalLinkIcon className="size-3" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-0.5 truncate pl-5 font-mono text-[10.5px] text-muted-foreground">
                      {rule.displayPath}
                    </div>
                    {expanded ? (
                      <pre className="mt-2 max-h-40 overflow-auto rounded-md border border-border/60 bg-background p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-foreground/90">
                        {rule.previewText}
                        {rule.truncated
                          ? isZh
                            ? "\n\n…（仅预览前段内容）"
                            : "\n\n… (preview truncated)"
                          : ""}
                      </pre>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          {cwd && !hasWorkspaceRuleForActive && !loading ? (
            <div className="mt-2 text-[11px] text-muted-foreground">
              {isZh
                ? "当前工作区未放置项目级规则文件（仅全局规则生效）。"
                : "No workspace-level rule files found (global rules only)."}
            </div>
          ) : null}

          {inactiveItems.length > 0 ? (
            <details className="mt-2.5 border-t border-border/60 pt-2">
              <summary className="cursor-pointer text-[11px] text-muted-foreground select-none hover:text-foreground">
                {isZh
                  ? `其他供应商规则文件（${inactiveItems.length} 份，当前模型不读取）`
                  : `Other provider rule files (${inactiveItems.length}, ignored by current model)`}
              </summary>
              <div className="mt-1.5 flex flex-col gap-1">
                {inactiveItems.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 rounded px-1.5 py-1 text-[11px] text-muted-foreground"
                  >
                    <span className="truncate">{rule.displayPath}</span>
                    <span className="shrink-0 tabular-nums">
                      {isZh
                        ? `${rule.lineCount} 行`
                        : `${rule.lineCount} ${rule.lineCount === 1 ? "line" : "lines"}`}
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
