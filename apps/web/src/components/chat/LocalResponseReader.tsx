import * as Schema from "effect/Schema";
import { shouldPreserveAssistantLineBreaks } from "@t3tools/shared/markdownPipeline";
import { use, useLayoutEffect, useRef, useState } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useStableCallback } from "../../hooks/useStableCallback";
import { desktopText, useIsZhLocale } from "../../localCustomI18n";
import type { ChatMessage } from "../../types";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { DialogHeader, DialogPopup, DialogTitle } from "../ui/dialog";
import { TimelineRowCtx, type TimelineRow } from "./timelineRowContext";

const Saved = Schema.Array(Schema.Struct({ id: Schema.String, block: Schema.Number }));
const positions = new Map<string, number>();

export default function LocalResponseReader({
  message,
  onClose,
}: {
  message: ChatMessage;
  onClose: () => void;
}) {
  const ctx = use(TimelineRowCtx);
  const zh = useIsZhLocale();
  const [wide, setWide] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [filter, setFilter] = useState("all");

  const [saved, setSaved] = useLocalStorage("t3:reader:v1:" + ctx.routeThreadKey, [], Saved);
  const [target, setTarget] = useState({ id: String(message.id), block: -1 });
  const rows = (ctx.listRef.current?.getState().data ?? []) as readonly TimelineRow[];
  const replies = rows.flatMap((row) =>
    row.kind === "message" &&
    row.message.role === "assistant" &&
    !row.message.streaming &&
    row.message.text
      ? [row.message]
      : [],
  );
  if (!replies.some((item) => item.id === message.id)) replies.push(message);
  const byId = new Map(replies.map((reply) => [String(reply.id), reply]));
  const active = byId.get(target.id) ?? message;
  const filtered =
    filter === "all"
      ? replies
      : replies.filter((item) =>
          filter === "code"
            ? /^ {0,3}(`{3}|~{3})/m.test(item.text)
            : /\[[^\]\n]*\]\((?:file:|\.{0,2}\/|[A-Za-z]:[\\/])/.test(item.text),
        );
  const latestQuestion = rows.findLast(
    (row) => row.kind === "message" && row.message.role === "user",
  );
  const latestFailure = rows.findLast(
    (row) =>
      ((row.kind === "work" || row.kind === "work-live") &&
        row.groupedEntries.some(
          (entry) => entry.toolLifecycleStatus === "failed" || entry.tone === "error",
        )) ||
      (row.kind === "message" && row.projectedItem?.item.status === "failed"),
  );
  const marks = saved.flatMap((mark) => {
    const reply = byId.get(mark.id);
    return reply ? [{ ...mark, title: reply.text.slice(0, 42) }] : [];
  });
  return (
    <DialogPopup
      className={wide ? "max-w-[94vw]" : "max-w-[min(54rem,94vw)]"}
      bottomStickOnMobile={false}
    >
      <DialogHeader>
        <DialogTitle>{desktopText(zh, "Read response")}</DialogTitle>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {replies.length > 1 && (
            <select
              className="max-w-32 bg-popover"
              value={filter}
              aria-label={desktopText(zh, "Filter replies")}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">{desktopText(zh, "All replies")}</option>
              <option value="code">{desktopText(zh, "With code")}</option>
              <option value="file">{desktopText(zh, "With file links")}</option>
            </select>
          )}
          {replies.length > 1 && (
            <select
              className="min-w-0 max-w-60 bg-popover"
              aria-label={desktopText(zh, "Replies")}
              value={filtered.includes(active) ? active.id : ""}
              onChange={(e) => setTarget({ id: e.target.value, block: -1 })}
            >
              <option value="" disabled>
                {desktopText(zh, "Replies")} ({filtered.length})
              </option>
              {filtered.map((item, i) => (
                <option key={item.id} value={item.id}>
                  {i + 1} · {item.text.slice(0, 42)}
                </option>
              ))}
            </select>
          )}
          {ctx.jumpToRow && (latestQuestion || latestFailure || replies.length > 1) && (
            <select
              className="max-w-36 bg-popover"
              aria-label={desktopText(zh, "Jump to")}
              value=""
              onChange={(event) => {
                const dest = event.target.value;
                if (dest === "last") {
                  const last = replies.at(-1);
                  if (last) {
                    setFilter("all");
                    setTarget({ id: last.id, block: -1 });
                  }
                  return;
                }
                const row = dest === "error" ? latestFailure : latestQuestion;
                if (row) {
                  onClose();
                  ctx.jumpToRow?.(row.id);
                }
              }}
            >
              <option value="" disabled>
                {desktopText(zh, "Jump to")}
              </option>
              {replies.length > 1 && (
                <option value="last">{desktopText(zh, "Latest reply")}</option>
              )}
              {latestQuestion && <option value="user">{desktopText(zh, "Latest question")}</option>}
              {latestFailure && (
                <option value="error">{desktopText(zh, "Latest visible failure")}</option>
              )}
            </select>
          )}
          {marks.length > 0 && (
            <select
              aria-label={desktopText(zh, "Saved in this chat")}
              className="max-w-48 bg-popover"
              value=""
              onChange={(e) => {
                const mark = marks[Number(e.target.value)];
                if (mark) setTarget({ id: mark.id, block: mark.block });
              }}
            >
              <option value="" disabled>
                {desktopText(zh, "Saved")} ({marks.length})
              </option>
              {marks.map((mark, i) => (
                <option key={mark.id + "-" + mark.block} value={i}>
                  {mark.block >= 0 ? "§" + (mark.block + 1) + " · " : ""}
                  {mark.title}
                </option>
              ))}
            </select>
          )}
          {ctx.onSideDraft && (
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={reviewing}
              title={desktopText(zh, "Choose a model in the side draft and send manually")}
              onClick={async () => {
                if (!ctx.onSideDraft) return;
                setReviewing(true);
                const prompt = zh
                  ? "请独立评审以下回复，指出遗漏、风险和不同意见，给出简短建议。仅分析，不修改任何文件。"
                  : "Independently review this reply for omissions, risks and disagreements. Give brief advice without editing files.";
                let opened = false;
                try {
                  opened = await ctx.onSideDraft(
                    prompt + "\n\n> " + active.text.replaceAll("\n", "\n> "),
                  );
                } catch (error) {
                  setReviewing(false);
                  throw error;
                }
                if (opened) onClose();
                setReviewing(false);
              }}
            >
              {desktopText(zh, "Review with another model…")}
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost-muted"
            aria-pressed={wide}
            onClick={() => setWide(!wide)}
          >
            {wide ? desktopText(zh, "Standard") : desktopText(zh, "Widen")}
          </Button>
        </div>
      </DialogHeader>
      <ReaderBody
        key={active.id}
        message={active}
        target={target}
        saved={saved.filter((mark) => mark.id === active.id).map((mark) => mark.block)}
        toggle={(block) =>
          setSaved((all) => {
            const matches = (m: (typeof all)[number]) => m.id === active.id && m.block === block;
            return all.some(matches)
              ? all.filter((m) => !matches(m))
              : [...all, { id: active.id, block }];
          })
        }
      />
    </DialogPopup>
  );
}

function ReaderBody({
  message,
  target,
  saved,
  toggle,
}: {
  message: ChatMessage;
  target: { id: string; block: number };
  saved: readonly number[];
  toggle: (block: number) => void;
}) {
  const ctx = use(TimelineRowCtx);
  const zh = useIsZhLocale();
  const key = JSON.stringify([ctx.routeThreadKey, message.id]);
  const body = useRef<HTMLDivElement>(null);
  const [outline, setOutline] = useState<{ label: string; heading: boolean; key: string }[]>([]);
  const [block, setBlock] = useState(-1);
  const [folded, setFolded] = useState(false);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState("");
  const blocks = useStableCallback(() => [
    ...(body.current?.querySelectorAll<HTMLElement>(
      ".chat-markdown > :is(h1,h2,h3,h4,h5,h6,.chat-markdown-codeblock,.chat-markdown-table-container)",
    ) ?? []),
  ]);
  const reveal = useStableCallback((index: number) => {
    const root = body.current;
    if (!root) return;
    for (const node of root.querySelectorAll("[data-reader-hidden]"))
      node.removeAttribute("data-reader-hidden");
    setFolded(false);
    setBlock(index);
    if (index < 0) root.scrollTop = 0;
    else blocks()[index]?.scrollIntoView({ block: "start" });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Build navigation from real rendered headings, excluding fenced Markdown examples.
  useLayoutEffect(() => {
    const root = body.current;
    if (!root) return;
    setOutline(
      blocks().map((el, i) => {
        const heading = el.matches("h1,h2,h3,h4,h5,h6");
        const label = heading
          ? el.innerText.slice(0, 60)
          : (el.dataset.language || desktopText(zh, "Table")) + " · " + (i + 1);
        return { label, heading, key: el.id || label + "-" + i };
      }),
    );
    root.scrollTop = positions.get(key) ?? 0;
    return () => {
      positions.delete(key);
      positions.set(key, root.scrollTop);
      if (positions.size > 100) positions.delete(positions.keys().next().value!);
    };
  }, [key, zh, blocks]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A saved section may refer to another reply or to the currently mounted one.
  useLayoutEffect(() => {
    if (target.id === message.id && target.block >= 0)
      reveal(target.block < blocks().length ? target.block : -1);
  }, [target, message.id, reveal, blocks]);
  const search = (direction: number) => {
    const root = body.current;
    if (!root || !query.trim()) return;
    if (folded) reveal(-1);
    const term = query.trim().toLowerCase();
    const matches = [...root.querySelectorAll<HTMLElement>(".chat-markdown > *")].filter((node) =>
      node.textContent.toLowerCase().includes(term),
    );
    const current = matches.findIndex((node) => node.hasAttribute("data-reader-match"));
    root.querySelector("[data-reader-match]")?.removeAttribute("data-reader-match");
    if (!matches.length) {
      setResult(desktopText(zh, "No match"));
      return;
    }
    const index =
      current < 0
        ? direction > 0
          ? 0
          : matches.length - 1
        : (current + direction + matches.length) % matches.length;
    const node = matches[index]!;
    node.setAttribute("data-reader-match", "");
    node.scrollIntoView({ block: "center" });
    setResult(index + 1 + " / " + matches.length);
  };
  const isHeading = outline[block]?.heading;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-6 pb-3 text-xs">
        {outline.length > 0 && (
          <select
            className="max-w-48 bg-popover"
            aria-label={desktopText(zh, "Contents")}
            value={block}
            onChange={(e) => reveal(Number(e.target.value))}
          >
            <option value={-1}>{desktopText(zh, "Full reply")}</option>
            {outline.map(({ label, key }, i) => (
              <option key={key} value={i}>
                {label}
              </option>
            ))}
          </select>
        )}
        {isHeading && (
          <Button
            size="xs"
            variant="ghost-muted"
            aria-expanded={!folded}
            onClick={() => {
              const header = blocks()[block];
              if (!header) return;
              for (let node = header.nextElementSibling; node; node = node.nextElementSibling) {
                if (/^H[1-6]$/.test(node.tagName) && node.tagName <= header.tagName) break;
                node.toggleAttribute("data-reader-hidden", !folded);
              }
              setFolded(!folded);
            }}
          >
            {folded ? desktopText(zh, "Expand section") : desktopText(zh, "Fold section")}
          </Button>
        )}
        <Button
          size="xs"
          variant="ghost-muted"
          aria-pressed={saved.includes(block)}
          onClick={() => toggle(block)}
        >
          {saved.includes(block)
            ? desktopText(zh, "Unsave")
            : block < 0
              ? desktopText(zh, "Save reply")
              : desktopText(zh, "Save here")}
        </Button>
        <input
          type="search"
          className="w-32 rounded border bg-transparent px-2 py-1"
          aria-label={desktopText(zh, "Find paragraph")}
          placeholder={desktopText(zh, "Find paragraph")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setResult("");
            body.current
              ?.querySelector("[data-reader-match]")
              ?.removeAttribute("data-reader-match");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              search(e.shiftKey ? -1 : 1);
            }
          }}
        />
        <span role="status">{result}</span>
        <Button size="xs" variant="ghost-muted" disabled={!query.trim()} onClick={() => search(1)}>
          {desktopText(zh, "Next")}
        </Button>
      </div>
      <div
        data-response-reader=""
        ref={body}
        className="min-h-0 overflow-y-auto overscroll-contain px-6 pb-6"
      >
        <ChatMarkdown
          text={message.text}
          renderInsights
          cwd={ctx.markdownCwd}
          threadRef={ctx.threadRef ?? undefined}
          skills={ctx.skills}
          lineBreaks={shouldPreserveAssistantLineBreaks(message.text)}
        />
      </div>
    </>
  );
}
