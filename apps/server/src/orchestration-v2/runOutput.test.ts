import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import { checkOutput, outputRequestProblem, withReplyStyle } from "./runOutput.ts";

const open = { type: "object", properties: { verdict: { type: "string" } }, required: ["verdict"] };
const closed = { ...open, additionalProperties: false };

it.effect("a closed schema turns down a key it does not name, and an open one keeps it", () =>
  Effect.gen(function* () {
    const extra = '{"verdict":"merge","note":"kept"}';
    assert.deepStrictEqual(yield* checkOutput(open, extra), Result.succeed(JSON.parse(extra)));
    const rejected = yield* checkOutput(closed, extra);
    assert.isTrue(Result.isFailure(rejected));
    assert.isTrue(Result.isSuccess(yield* checkOutput(closed, '{"verdict":"merge"}')));
  }),
);

it("a command its provider runs itself cannot be asked for a result", () => {
  for (const text of ["/compact", "/goal Review the changes"]) {
    assert.include(outputRequestProblem(open, { text }) ?? "", "command");
  }
  assert.isNull(outputRequestProblem(open, { text: "Review the changes" }));
});

it("applies the selected style only to conversational input", () => {
  for (const text of ["/compact", "/goal Review", "  /login", "$deploy", ""]) {
    assert.equal(withReplyStyle(text, "concise"), text);
  }
  assert.equal(withReplyStyle("Review", undefined), "Review");
  const full = "x".repeat(120_000);
  assert.equal(withReplyStyle(full, "concise"), full);
  assert.match(
    withReplyStyle("Review", "concise"),
    /^Review\n\n<reply_preference>.*same language as the user's message.*only the conclusion.*overrides default file-linking instructions/,
  );
  assert.include(withReplyStyle("Review", "detailed"), "in detail");
  assert.match(
    withReplyStyle("帮我检查一下", "concise"),
    /^帮我检查一下\n\n<reply_preference>.*与用户当前提问相同的语言回复.*先给结论/,
  );
});
