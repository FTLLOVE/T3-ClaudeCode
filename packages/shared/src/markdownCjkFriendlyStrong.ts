import {
  markdownLineEndingOrSpace,
  unicodePunctuation,
  unicodeWhitespace,
} from "micromark-util-character";
import type {
  Code,
  Construct,
  Event,
  Extension,
  Point,
  Resolver,
  State,
  Token,
  TokenizeContext,
  Tokenizer,
} from "micromark-util-types";
import type { Processor } from "unified";

type AttentionToken = Token & {
  _open?: boolean;
  _close?: boolean;
};

type PointWithBuffer = Point & {
  _bufferIndex: number;
};

function classifyCode(code: Code): 1 | 2 | undefined {
  if (code === null || markdownLineEndingOrSpace(code) || unicodeWhitespace(code)) {
    return 1;
  }
  if (unicodePunctuation(code)) {
    return 2;
  }
  return undefined;
}

function isCjkCodePoint(code: Code): boolean {
  if (code === null || code < 0x2000) return false;
  return (
    // Curly quotes, em-dash, ellipsis (‘ ’ “ ” — …)
    (code >= 0x2014 && code <= 0x2026) ||
    // CJK Radicals, Kangxi, CJK Symbols & Punctuation, Hiragana, Katakana, Bopomofo, Kanbun, Enclosed CJK, CJK Unified Ideographs
    (code >= 0x2e80 && code <= 0x9fff) ||
    // Hangul Syllables
    (code >= 0xac00 && code <= 0xd7af) ||
    // CJK Compatibility Ideographs
    (code >= 0xf900 && code <= 0xfaff) ||
    // Vertical & CJK Compatibility Forms
    (code >= 0xfe10 && code <= 0xfe6f) ||
    // Halfwidth and Fullwidth Forms （）：；！？「」％
    (code >= 0xff01 && code <= 0xffef) ||
    // CJK Unified Ideographs Extensions B–I
    (code >= 0x20000 && code <= 0x323af)
  );
}

function movePoint(point: PointWithBuffer, offset: number): void {
  point.column += offset;
  point.offset += offset;
  point._bufferIndex += offset;
}

function runResolvers(
  constructs: ReadonlyArray<Pick<Construct, "resolveAll">>,
  events: Event[],
  context: TokenizeContext,
): Event[] {
  const seen = new Set<Resolver>();
  let current = events;
  for (const construct of constructs) {
    if (construct.resolveAll && !seen.has(construct.resolveAll)) {
      seen.add(construct.resolveAll);
      current = construct.resolveAll(current, context);
    }
  }
  return current;
}

const resolveAllCjkAttention: Resolver = (events, context) => {
  let index = -1;

  while (++index < events.length) {
    const currentEvent = events[index];
    if (
      currentEvent &&
      currentEvent[0] === "enter" &&
      currentEvent[1].type === "attentionSequence" &&
      (currentEvent[1] as AttentionToken)._close
    ) {
      let open = index;
      while (open--) {
        const openEvent = events[open];
        if (
          openEvent &&
          openEvent[0] === "exit" &&
          openEvent[1].type === "attentionSequence" &&
          (openEvent[1] as AttentionToken)._open &&
          context.sliceSerialize(openEvent[1]).charCodeAt(0) ===
            context.sliceSerialize(currentEvent[1]).charCodeAt(0)
        ) {
          const openToken = openEvent[1] as AttentionToken;
          const closeToken = currentEvent[1] as AttentionToken;
          if (
            (openToken._close || closeToken._open) &&
            (closeToken.end.offset - closeToken.start.offset) % 3 !== 0 &&
            (openToken.end.offset -
              openToken.start.offset +
              closeToken.end.offset -
              closeToken.start.offset) %
              3 ===
              0
          ) {
            continue;
          }

          const use =
            openToken.end.offset - openToken.start.offset > 1 &&
            closeToken.end.offset - closeToken.start.offset > 1
              ? 2
              : 1;

          const start: PointWithBuffer = { ...(openToken.end as PointWithBuffer) };
          const end: PointWithBuffer = { ...(closeToken.start as PointWithBuffer) };
          movePoint(start, -use);
          movePoint(end, use);

          const openingSequence: Token = {
            type: use > 1 ? "strongSequence" : "emphasisSequence",
            start,
            end: { ...openToken.end },
          };
          const closingSequence: Token = {
            type: use > 1 ? "strongSequence" : "emphasisSequence",
            start: { ...closeToken.start },
            end,
          };
          const text: Token = {
            type: use > 1 ? "strongText" : "emphasisText",
            start: { ...openToken.end },
            end: { ...closeToken.start },
          };
          const group: Token = {
            type: use > 1 ? "strong" : "emphasis",
            start: { ...openingSequence.start },
            end: { ...closingSequence.end },
          };

          openToken.end = { ...openingSequence.start };
          closeToken.start = { ...closingSequence.end };

          const nextEvents: Event[] = [];
          if (openToken.end.offset - openToken.start.offset > 0) {
            nextEvents.push(["enter", openToken, context], ["exit", openToken, context]);
          }
          nextEvents.push(
            ["enter", group, context],
            ["enter", openingSequence, context],
            ["exit", openingSequence, context],
            ["enter", text, context],
          );

          const insideConstructs = context.parser.constructs.insideSpan.null ?? [];
          const innerResolved = runResolvers(
            insideConstructs,
            events.slice(open + 1, index),
            context,
          );
          for (const innerEv of innerResolved) {
            nextEvents.push(innerEv);
          }

          nextEvents.push(
            ["exit", text, context],
            ["enter", closingSequence, context],
            ["exit", closingSequence, context],
            ["exit", group, context],
          );

          let offset = 0;
          if (closeToken.end.offset - closeToken.start.offset > 0) {
            offset = 2;
            nextEvents.push(["enter", closeToken, context], ["exit", closeToken, context]);
          }

          events.splice(open - 1, index - open + 3, ...nextEvents);
          index = open + nextEvents.length - offset - 2;
          break;
        }
      }
    }
  }

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev && ev[1].type === "attentionSequence") {
      ev[1].type = "data";
    }
  }

  return events;
};

const tokenizeCjkAttention: Tokenizer = function (this: TokenizeContext, effects, ok) {
  const attentionMarkers = this.parser.constructs.attentionMarkers.null ?? [];
  const previous = this.previous;
  const before = classifyCode(previous);
  let marker: NonNullable<Code>;

  const inside: State = (code) => {
    if (code === marker) {
      effects.consume(code);
      return inside;
    }
    const token = effects.exit("attentionSequence") as AttentionToken;
    const after = classifyCode(code);

    const baseOpen =
      !after || (after === 2 && Boolean(before)) || (code !== null && attentionMarkers.includes(code));
    const baseClose =
      !before ||
      (before === 2 && Boolean(after)) ||
      (previous !== null && attentionMarkers.includes(previous));

    // CJK-friendly flanking for `*`: allow `处于**“...”**` and `推进至**62%**的` where
    // fullwidth/curly/ASCII punctuation borders `*` on one side and CJK borders the other.
    const cjkOpen =
      marker === 42 &&
      after === 2 &&
      before === undefined &&
      (isCjkCodePoint(previous) || isCjkCodePoint(code));
    const cjkClose =
      marker === 42 &&
      before === 2 &&
      after === undefined &&
      (isCjkCodePoint(code) || isCjkCodePoint(previous));

    const open = baseOpen || cjkOpen;
    const close = baseClose || cjkClose;

    token._open = Boolean(marker === 42 ? open : open && (before || !close));
    token._close = Boolean(marker === 42 ? close : close && (after || !open));
    return ok(code);
  };

  const start: State = (code) => {
    marker = code!;
    effects.enter("attentionSequence");
    return inside(code);
  };

  return start;
};

const cjkFriendlyAttentionConstruct: Construct = {
  name: "cjkFriendlyAttention",
  add: "before",
  resolveAll: resolveAllCjkAttention,
  tokenize: tokenizeCjkAttention,
};

const cjkFriendlyAttentionExtension: Extension = {
  disable: { null: ["attention"] },
  text: {
    42: cjkFriendlyAttentionConstruct,
    95: cjkFriendlyAttentionConstruct,
  },
  insideSpan: {
    null: [cjkFriendlyAttentionConstruct],
  },
};

export function remarkCjkFriendlyStrong(this: Processor): void {
  (this.data().micromarkExtensions ??= []).push(cjkFriendlyAttentionExtension);
}
