import {
  parseGoalCommand,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
  type OrchestrationMessageContext,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as JsonSchema from "effect/JsonSchema";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaRepresentation from "effect/SchemaRepresentation";

type OutputSchema = Readonly<Record<string, Schema.Json>>;

// A schema built from JSON Schema needs no services, which its `Schema.Top` type cannot say.
const compile = (schema: OutputSchema) =>
  Result.try(
    () =>
      SchemaRepresentation.fromJsonSchemaDocument(
        JsonSchema.fromSchemaDraft2020_12(schema),
      ) as Schema.Codec<unknown>,
  );

// The schema travels with the run to every client, and into the prompt of every turn that owes it.
const MAX_SCHEMA_CHARS = 32_000;

/** Why a declared output schema cannot be used, or null when it can. */
const outputSchemaProblem = (schema: OutputSchema): string | null =>
  JSON.stringify(schema).length > MAX_SCHEMA_CHARS
    ? `The output schema is larger than ${MAX_SCHEMA_CHARS} characters.`
    : Result.isFailure(compile(schema))
      ? "The output schema is not a usable JSON Schema."
      : null;

/** Whether a message is a command its provider runs itself, which takes no appended instructions. */
export const isProviderCommand = (message: {
  readonly text: string;
  readonly attachments?: ReadonlyArray<unknown> | undefined;
}): boolean =>
  (message.attachments?.length ?? 0) === 0 &&
  (["/compact", "/logout"].includes(message.text.trim().toLowerCase()) ||
    parseGoalCommand(message) !== null);

/** Only the provider receives the preference. Preserve command arguments and structured output. */
export function withReplyStyle(
  text: string,
  style: OrchestrationMessageContext["replyStyle"],
): string {
  if (!style || !text.trim() || /^\s*[/$]/u.test(text)) return text;
  const isZh = /\p{Script=Han}/u.test(text);
  const preference = isZh
    ? "\n\n<reply_preference>仅约束表达方式。始终使用与用户当前提问相同的语言回复，不受界面语言或本提示语言限制。严格遵循用户要求的深度、格式与交付物。" +
      (style === "concise"
        ? "先给结论。默认用 1–3 句或最多 3 条简短要点，结果、验证和关键限制各说一次即可。使用通俗业务语言；除非用户明确要求或排查报错、配置必需，省略文件名、路径、文件链接、命令、代码和标识符（覆盖默认文件链接要求）。省去过程播报、重复总结和未请求的后续建议。"
        : "先给结论，再展开相关依据、取舍和验证细节，避免重复。") +
      "</reply_preference>"
    : "\n\n<reply_preference>Presentation only. Always reply in the same language as the user's message, regardless of the app's UI language or the language of this note. Follow the user's requested depth, format and deliverables. " +
      (style === "concise"
        ? "Give only the conclusion first. Default to 1–3 sentences or up to 3 short bullets. State the result, checks and material limits once. Use plain business language; omit file names, paths, file links, commands, code, and identifiers unless the user asks or they are needed to diagnose an error or config (this overrides default file-linking instructions). Skip routine narration, repeated summaries and unsolicited next steps."
        : "Lead with the answer, then give relevant evidence, tradeoffs and verification in detail. Avoid repetition.") +
      "</reply_preference>";
  return text.length + preference.length <= PROVIDER_SEND_TURN_MAX_INPUT_CHARS
    ? text + preference
    : text;
}

/** Why a message cannot be asked for a result under this schema, or null when it can. */
export const outputRequestProblem = (
  schema: OutputSchema,
  message: { readonly text: string; readonly attachments?: ReadonlyArray<unknown> | undefined },
): string | null =>
  isProviderCommand(message)
    ? "A command cannot be asked for a result. Ask for it in a message."
    : outputSchemaProblem(schema);

/** Appended to the turn's prompt: the agent learns the shape and how to hand the result back. */
export const outputInstructions = (schema: OutputSchema): string =>
  [
    "A program reads the result of this turn, not a person.",
    "When the work is done, call the `t3_submit_output` tool once with `json` set to JSON text matching this JSON Schema:",
    JSON.stringify(schema),
    "If you could not finish, still submit, with the fields that say so. A rejected submission names what did not fit: correct it and submit again.",
  ].join("\n");

/** Why a submission was turned down. What did not fit is in `cause`, never in the problem. */
export interface OutputRejection {
  readonly problem: string;
  readonly cause?: unknown;
}

/**
 * Checks what an agent submitted against the schema its run declared. The value is kept as
 * submitted. A schema that closes its object turns down keys it does not name; an open one keeps
 * them.
 */
export const checkOutput = Effect.fn("runOutput.checkOutput")(function* (
  schema: OutputSchema,
  json: string,
) {
  const parsed = Result.try(() => JSON.parse(json) as Schema.Json);
  if (Result.isFailure(parsed)) {
    return Result.fail<OutputRejection>({ problem: "`json` is not valid JSON text." });
  }
  const compiled = compile(schema);
  if (Result.isFailure(compiled)) {
    return Result.fail<OutputRejection>({
      problem: "The output schema is not a usable JSON Schema.",
    });
  }
  const outputSchema = compiled.success;
  const decoded = yield* Schema.decodeEffect(outputSchema)(parsed.success, {
    errors: "all",
    onExcessProperty: "error",
  }).pipe(Effect.result);
  return Result.isFailure(decoded)
    ? Result.fail<OutputRejection>({
        problem: "The result does not match the schema.",
        cause: decoded.failure,
      })
    : Result.succeed(parsed.success);
});
