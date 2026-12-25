import { T, useGT } from "gt-react";
import { CheckIcon, CopyIcon, ChevronsUpDownIcon, ChevronsDownUpIcon } from "lucide-react";
import { useRef, use, useState, type ComponentProps } from "react";
import { LOCAL_CUSTOM_DESKTOP } from "../../localCustom";
import { desktopText, useIsZhLocale } from "../../localCustomI18n";
import { MarkdownFindContext } from "./markdownFindContext";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import {
  serializeTableElementToCsv,
  serializeTableForSpreadsheet,
  serializeTableElementToHtml,
  serializeTableElementToMarkdown,
} from "../../markdown-clipboard";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { reportMarkdownActionFailure, type TableCopyFormat } from "./markdownActionFailure";

const TABLE_COPY_SERIALIZERS: Record<TableCopyFormat, (table: Element) => string> = {
  markdown: serializeTableElementToMarkdown,
  csv: serializeTableElementToCsv,
  spreadsheet: serializeTableForSpreadsheet,
  html: serializeTableElementToHtml,
};

export function MarkdownTable({ children, ...props }: ComponentProps<"table">) {
  const gt = useGT();
  const isZh = useIsZhLocale();
  const [expanded, setExpanded] = useState(false);
  const finding = use(MarkdownFindContext);
  const expandLabel = expanded
    ? isZh
      ? "收起表格"
      : "Collapse table"
    : isZh
      ? "展开表格"
      : "Expand table";
  const SizeIcon = expanded ? ChevronsDownUpIcon : ChevronsUpDownIcon;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { copyToClipboard, isCopied: copied } = useCopyToClipboard<TableCopyFormat>({
    timeout: 1200,
    onError: (cause, format) =>
      reportMarkdownActionFailure({ operation: "copy-table", format }, cause),
  });
  const copyLabel = copied ? gt("Copied") : gt("Copy table");

  const handleCopy = (format: TableCopyFormat) => {
    const table = containerRef.current?.querySelector("table");
    if (!table) return;
    const text = TABLE_COPY_SERIALIZERS[format](table);
    // Plain-text targets get the markup; rich targets (mail, docs, wikis) paste a real table.
    copyToClipboard(
      text,
      format,
      format === "html" ? { "text/html": `<meta charset="utf-8">${text}` } : undefined,
      { requireHtml: format === "html" },
    );
  };

  const handleDownloadCsv = () => {
    const table = containerRef.current?.querySelector("table");
    if (!table) return;
    const csv = serializeTableElementToCsv(table);
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `table-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div ref={containerRef} className="chat-markdown-table-container">
      <ScrollArea
        radius="none"
        chainVerticalScroll
        scrollFade
        className="w-full max-w-full"
        data-local-table-fold={LOCAL_CUSTOM_DESKTOP && !expanded && !finding ? "" : undefined}
      >
        <table {...props}>{children}</table>
      </ScrollArea>
      {/* Stays within the row's px-1: the chat lane clips sideways overflow. */}
      <div className="mt-0.5 -mx-1 flex items-center justify-end select-none">
        {LOCAL_CUSTOM_DESKTOP && !finding ? (
          <span data-local-table-toggle data-thread-find-ignore="">
            <Button
              type="button"
              variant="ghost-muted"
              size="icon-xs"
              title={expandLabel}
              aria-label={expandLabel}
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              <SizeIcon className="size-3" />
            </Button>
          </span>
        ) : null}
        <Menu>
          <Tooltip>
            <TooltipTrigger
              render={
                <MenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost-muted"
                      size="icon-xs"
                      aria-label={copyLabel}
                    />
                  }
                />
              }
            >
              {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
            </TooltipTrigger>
            <TooltipPopup side="top">{copyLabel}</TooltipPopup>
          </Tooltip>
          <MenuPopup align="end">
            {LOCAL_CUSTOM_DESKTOP && (
              <>
                <MenuItem onClick={() => handleCopy("spreadsheet")}>
                  {desktopText(isZh, "Copy for spreadsheet")}
                </MenuItem>
                <MenuItem onClick={handleDownloadCsv}>{desktopText(isZh, "Download CSV")}</MenuItem>
              </>
            )}
            <MenuItem onClick={() => handleCopy("markdown")}>
              <T>Copy as Markdown</T>
            </MenuItem>
            <MenuItem onClick={() => handleCopy("csv")}>
              <T>Copy as CSV</T>
            </MenuItem>
            <MenuItem onClick={() => handleCopy("html")}>
              <T>Copy as HTML</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
    </div>
  );
}
