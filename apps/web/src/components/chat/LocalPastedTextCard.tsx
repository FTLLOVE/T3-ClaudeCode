import { desktopText } from "~/localCustomI18n";
import { useLocale } from "gt-react";
import { PencilIcon, SearchIcon, UnfoldVerticalIcon, WrapTextIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { ComposerFileAttachment } from "../../composerDraftStore";
import { cn } from "../../lib/utils";
import { isActiveLocaleZh, isZhLocale } from "../../localCustomI18n";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useComposerMenuProps } from "./composerEventScope";

const LOCAL_PASTED_TEXT_LINE_THRESHOLD = 10;
const LOCAL_PASTED_TEXT_CHAR_THRESHOLD = 600;
const SINGLE_LINE_RAW_KEEP_LIMIT = 2_000;

const SUSPECTED_SECRET_REGEX =
  /\b(?:sk-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{24,}|AIza[0-9A-Za-z_-]{32,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{20,})\b|-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/;

export interface PastedTextSummary {
  readonly text: string;
  readonly firstLine: string;
  readonly lineCount: number;
  readonly charCount: number;
  readonly hasSuspectedSecret: boolean;
}

export function shouldFoldLocalPastedText(input: {
  readonly text: string;
  readonly bypassAutoAttachment: boolean;
  readonly wouldExceedInputLimit: boolean;
}): boolean {
  if (input.bypassAutoAttachment) return false;
  const trimmed = input.text.trim();
  if (trimmed.length === 0) return false;
  if (input.wouldExceedInputLimit) return true;

  const normalized = input.text.replace(/\r\n/g, "\n");
  const hasNewline = normalized.includes("\n");
  if (!hasNewline && normalized.length < SINGLE_LINE_RAW_KEEP_LIMIT) {
    return false;
  }
  const lineCount = normalized.split("\n").length;
  return (
    lineCount >= LOCAL_PASTED_TEXT_LINE_THRESHOLD ||
    normalized.length >= LOCAL_PASTED_TEXT_CHAR_THRESHOLD
  );
}

export function summarizePastedText(
  rawText: string,
  fallbackTitle = desktopText(isActiveLocaleZh(), "Pasted text"),
): PastedTextSummary {
  const normalized = rawText.replace(/\r\n/g, "\n");
  const lines = normalized.length === 0 ? [] : normalized.split("\n");
  const rawFirstMeaningful =
    lines.map((line) => line.trim()).find((line) => line.length > 0) ?? fallbackTitle;
  const firstLine =
    rawFirstMeaningful.length > 64 ? `${rawFirstMeaningful.slice(0, 64)}…` : rawFirstMeaningful;
  return {
    text: normalized,
    firstLine,
    lineCount: Math.max(1, lines.length),
    charCount: normalized.length,
    hasSuspectedSecret: SUSPECTED_SECRET_REGEX.test(normalized),
  };
}

export function derivePastedCardFileName(rawText: string, fallbackFileName: string): string {
  const summary = summarizePastedText(rawText, "");
  const cleanTitle = summary.firstLine
    .replace(/^[#>*\-\d.\s`]+/, "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 36);
  if (!cleanTitle) return fallbackFileName;
  return `${cleanTitle} (${summary.lineCount} lines).txt`;
}

const textSummaryCache = new WeakMap<File, PastedTextSummary>();

function usePastedFileSummary(
  file: ComposerFileAttachment,
  fallbackTitle?: string,
): PastedTextSummary {
  const isZh = isZhLocale(useLocale());
  const defaultTitle = fallbackTitle ?? desktopText(isZh, "Pasted text");
  const [loaded, setLoaded] = useState<{ fileRef: File | null; summary: PastedTextSummary } | null>(
    () => {
      if (file.file && textSummaryCache.has(file.file)) {
        return { fileRef: file.file, summary: textSummaryCache.get(file.file)! };
      }
      return null;
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads Blob text asynchronously to display first-line preview and line count on pasted cards
  useEffect(() => {
    const blob = file.file;
    if (!blob) return;
    if (textSummaryCache.has(blob)) return;
    let cancelled = false;
    void blob
      .text()
      .then((text) => {
        if (cancelled) return;
        const summary = summarizePastedText(text, file.name);
        textSummaryCache.set(blob, summary);
        setLoaded({ fileRef: blob, summary });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [file.file, file.name]);

  const cached = file.file && textSummaryCache.get(file.file);
  if (cached) return cached;
  if (loaded && loaded.fileRef === file.file) {
    return loaded.summary;
  }
  const matchLines = /\((\d+)\s+lines\)\.txt$/i.exec(file.name);
  const titleFromName = file.name.replace(/\s*\(\d+\s+lines\)\.txt$/i, "").replace(/\.txt$/i, "");
  return {
    text: "",
    firstLine: titleFromName || defaultTitle,
    lineCount: matchLines ? Number(matchLines[1]) : Math.max(1, Math.round(file.sizeBytes / 48)),
    charCount: file.sizeBytes,
    hasSuspectedSecret: false,
  };
}

export function LocalPastedTextComposerCard({
  file,
  disabled = false,
  onEdit,
  onExpandInline,
  onRemove,
}: {
  readonly file: ComposerFileAttachment;
  readonly disabled?: boolean;
  readonly onEdit: (fileId: string) => void;
  readonly onExpandInline?: ((fileId: string, text: string) => void) | undefined;
  readonly onRemove: (fileId: string) => void;
}) {
  const isZh = isZhLocale(useLocale());
  const summary = usePastedFileSummary(file);

  const handleExpand = async () => {
    if (!onExpandInline || disabled) return;
    const text = summary.text || (file.file ? await file.file.text().catch(() => "") : "");
    if (text) {
      onExpandInline(file.id, text);
    }
  };

  return (
    <div
      data-local-pasted-card="true"
      className="group/paste relative flex w-60 max-w-full shrink-0 flex-col justify-between rounded-xl border border-black/6 bg-muted px-3 py-2.5 text-left transition-colors hover:border-black/[0.12] dark:border-white/[0.08] dark:bg-muted dark:hover:border-white/[0.16]"
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => onEdit(file.id)}
        className="min-w-0 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default"
        aria-label={desktopText(isZh, "Edit pasted text: ") + summary.firstLine}
      >
        <div className="truncate pr-12 text-sm font-medium leading-snug text-foreground">
          {summary.firstLine}
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-xs leading-none text-muted-foreground tabular-nums">
          <span>
            {desktopText(isZh, "Pasted · ") +
              summary.lineCount +
              (summary.lineCount === 1 ? desktopText(isZh, " line") : desktopText(isZh, " lines"))}
          </span>
          {summary.hasSuspectedSecret ? (
            <Tooltip>
              <TooltipTrigger render={<span className="truncate text-warning" />}>
                {desktopText(isZh, "· Possible secret")}
              </TooltipTrigger>
              <TooltipPopup>
                {desktopText(isZh, "Possible secret or token detected; review before sending")}
              </TooltipPopup>
            </Tooltip>
          ) : null}
        </div>
      </button>

      <div className="absolute -top-2 right-1.5 flex items-center gap-1 opacity-95 transition-opacity group-hover/paste:opacity-100">
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                disabled={disabled}
                onClick={() => onEdit(file.id)}
                aria-label={desktopText(isZh, "Edit pasted text")}
                className="flex size-6 cursor-pointer items-center justify-center rounded-full border border-black/[0.08] bg-background text-muted-foreground shadow-2xs transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring dark:border-white/[0.12]"
              />
            }
          >
            <PencilIcon className="size-3" />
          </TooltipTrigger>
          <TooltipPopup side="top">{desktopText(isZh, "Edit / preview pasted text")}</TooltipPopup>
        </Tooltip>

        {onExpandInline ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => void handleExpand()}
                  aria-label={desktopText(isZh, "Expand into message")}
                  className="hidden size-6 cursor-pointer items-center justify-center rounded-full border border-black/[0.08] bg-background text-muted-foreground shadow-2xs transition-colors hover:text-foreground focus-visible:flex focus-visible:outline-2 focus-visible:outline-ring group-hover/paste:flex dark:border-white/[0.12]"
                />
              }
            >
              <UnfoldVerticalIcon className="size-3" />
            </TooltipTrigger>
            <TooltipPopup side="top">{desktopText(isZh, "Expand into message")}</TooltipPopup>
          </Tooltip>
        ) : null}

        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                disabled={disabled}
                onClick={() => onRemove(file.id)}
                aria-label={desktopText(isZh, "Remove pasted card")}
                className="flex size-6 cursor-pointer items-center justify-center rounded-full border border-black/[0.08] bg-background text-muted-foreground shadow-2xs transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring dark:border-white/[0.12]"
              />
            }
          >
            <XIcon className="size-3" />
          </TooltipTrigger>
          <TooltipPopup side="top">{desktopText(isZh, "Remove")}</TooltipPopup>
        </Tooltip>
      </div>
    </div>
  );
}

export function LocalPastedTextEditDialog({
  file,
  onSave,
  onExpandInline,
  onRemove,
  onClose,
}: {
  readonly file: ComposerFileAttachment;
  readonly onSave: (fileId: string, nextText: string) => void;
  readonly onExpandInline?: ((fileId: string, text: string) => void) | undefined;
  readonly onRemove: (fileId: string) => void;
  readonly onClose: () => void;
}) {
  const locale = useLocale();
  const isZh = isZhLocale(locale);
  const composerFloatingLayerProps = useComposerMenuProps();
  const [draftText, setDraftText] = useState("");
  const [initialLoaded, setInitialLoaded] = useState(!file.file);
  const [useMono, setUseMono] = useState(true);
  const [wordWrap, setWordWrap] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the pasted Blob contents into local editor state when the dialog opens
  useEffect(() => {
    let cancelled = false;
    if (!file.file) return;
    void file.file
      .text()
      .then((text) => {
        if (cancelled) return;
        setDraftText(text.replace(/\r\n/g, "\n"));
        setInitialLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setInitialLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [file.file]);

  const liveSummary = summarizePastedText(draftText, desktopText(isZh, "Pasted text"));

  const searchMatches = (() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query || !draftText) return [];
    const hay = draftText.toLowerCase();
    const indices: number[] = [];
    let pos = 0;
    while (pos < hay.length && indices.length < 200) {
      const idx = hay.indexOf(query, pos);
      if (idx === -1) break;
      indices.push(idx);
      pos = idx + Math.max(1, query.length);
    }
    return indices;
  })();

  const jumpToNextMatch = () => {
    const el = textareaRef.current;
    const query = searchQuery.trim();
    if (!el || searchMatches.length === 0 || !query) return;
    const currentEnd = el.selectionEnd ?? 0;
    const nextIdx = searchMatches.find((idx) => idx >= currentEnd) ?? searchMatches[0]!;
    el.focus();
    el.setSelectionRange(nextIdx, nextIdx + query.length);
  };

  const handleCommitSave = () => {
    const trimmed = draftText.trim();
    if (!trimmed) {
      onRemove(file.id);
      onClose();
      return;
    }
    onSave(file.id, draftText);
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup
        {...composerFloatingLayerProps}
        className="flex h-[min(82vh,46rem)] max-w-3xl flex-col overflow-hidden"
        showCloseButton={false}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0 flex-1">
            <DialogTitle>{liveSummary.firstLine}</DialogTitle>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
              <span>
                {desktopText(isZh, "Pasted · ") +
                  liveSummary.lineCount +
                  (liveSummary.lineCount === 1
                    ? desktopText(isZh, " line")
                    : desktopText(isZh, " lines")) +
                  " · " +
                  liveSummary.charCount.toLocaleString(locale) +
                  desktopText(isZh, " chars")}
              </span>
              {liveSummary.hasSuspectedSecret ? (
                <span className="text-warning">
                  {desktopText(isZh, "Possible secret or token detected; redact before sending")}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <div className="relative flex items-center">
              <SearchIcon className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    jumpToNextMatch();
                  }
                }}
                placeholder={desktopText(isZh, "Find (Enter for next)...")}
                className="h-7 w-36 rounded-md border border-border bg-muted/40 pr-8 pl-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
              />
              {searchQuery.trim() ? (
                <span className="pointer-events-none absolute right-2 text-3xs text-muted-foreground tabular-nums">
                  {searchMatches.length}
                </span>
              ) : null}
            </div>

            <Button
              size="xs"
              variant={useMono ? "secondary" : "ghost"}
              onClick={() => setUseMono((value) => !value)}
              title={desktopText(isZh, "Toggle monospace / proportional font")}
            >
              {desktopText(isZh, "Mono")}
            </Button>
            <Button
              size="xs"
              variant={wordWrap ? "secondary" : "ghost"}
              onClick={() => setWordWrap((value) => !value)}
              title={desktopText(isZh, "Toggle word wrap")}
            >
              <WrapTextIcon className="size-3.5" />
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 bg-background p-3">
          <textarea
            ref={textareaRef}
            value={draftText}
            disabled={!initialLoaded}
            onChange={(event) => setDraftText(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                handleCommitSave();
              }
            }}
            spellCheck={false}
            placeholder={
              initialLoaded
                ? desktopText(isZh, "Edit pasted text here...")
                : desktopText(isZh, "Loading...")
            }
            className={cn(
              "size-full resize-none rounded-lg border border-border/70 bg-muted/20 p-3 text-sm leading-relaxed text-foreground focus:border-ring focus:outline-none",
              useMono ? "font-mono" : "font-sans",
              wordWrap ? "whitespace-pre-wrap break-words" : "overflow-x-auto whitespace-pre",
            )}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                onRemove(file.id);
                onClose();
              }}
            >
              {desktopText(isZh, "Remove card")}
            </Button>
            {onExpandInline ? (
              <Button
                size="xs"
                variant="ghost"
                disabled={!draftText.trim()}
                onClick={() => {
                  onExpandInline(file.id, draftText);
                  onClose();
                }}
              >
                <UnfoldVerticalIcon className="size-3.5" />
                {desktopText(isZh, "Expand into message")}
              </Button>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button size="xs" variant="ghost" onClick={onClose}>
              {desktopText(isZh, "Cancel")}
            </Button>
            <Button size="xs" onClick={handleCommitSave}>
              {desktopText(isZh, "Save")}
            </Button>
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
