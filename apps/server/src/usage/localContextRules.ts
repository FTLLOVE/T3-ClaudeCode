// @effect-diagnostics nodeBuiltinImport:off - Synchronous desktop filesystem access for local data and its test fixtures.
import * as DateTime from "effect/DateTime";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

export type LocalContextRuleProvider = "claude" | "codex" | "antigravity" | "gemini";

export interface LocalContextRuleItem {
  readonly id: string;
  readonly scope: "global" | "workspace";
  readonly label: string;
  readonly displayPath: string;
  readonly fullPath: string;
  readonly sizeBytes: number;
  readonly lineCount: number;
  readonly estimatedTokens: number;
  readonly updatedAtMs: number;
  readonly appliesTo: ReadonlyArray<LocalContextRuleProvider>;
  readonly activeForSelectedProvider: boolean;
  readonly previewText: string;
  readonly truncated: boolean;
}

export interface LocalContextRulesSnapshot {
  readonly updatedAtMs: number;
  readonly selectedProviderKind: LocalContextRuleProvider | null;
  readonly cwd: string | null;
  readonly items: ReadonlyArray<LocalContextRuleItem>;
  readonly activeTokenEstimate: number;
}

const MAX_RULE_READ_BYTES = 128 * 1024;
const MAX_PREVIEW_CHARS = 8_000;
const MAX_DIR_RULE_FILES = 12;

function estimateTextTokens(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3000 && code <= 0x30ff) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount += 1;
    }
  }
  const restChars = Math.max(0, text.length - cjkCount);
  return Math.max(1, Math.round(cjkCount * 0.72 + restChars / 3.8));
}

function normalizeProviderKind(raw: string | null | undefined): LocalContextRuleProvider | null {
  const value = (raw ?? "").trim().toLowerCase();
  if (!value) return null;
  if (value.includes("claude")) return "claude";
  if (value.includes("codex") || value.includes("openai") || value.includes("gpt")) return "codex";
  if (value.includes("antigravity") || value.includes("agy")) {
    return "antigravity";
  }
  if (value.includes("gemini")) return "gemini";
  return null;
}

function formatDisplayPath(fullPath: string, homeDir: string, cwd: string | null): string {
  if (cwd && (fullPath === cwd || fullPath.startsWith(`${cwd}${NodePath.sep}`))) {
    const rel = NodePath.relative(cwd, fullPath);
    return rel ? `./${rel.split(NodePath.sep).join("/")}` : ".";
  }
  if (homeDir && (fullPath === homeDir || fullPath.startsWith(`${homeDir}${NodePath.sep}`))) {
    const rel = NodePath.relative(homeDir, fullPath);
    return `~/${rel.split(NodePath.sep).join("/")}`;
  }
  return fullPath;
}

function readRuleCandidate(input: {
  readonly scope: "global" | "workspace";
  readonly label: string;
  readonly fullPath: string;
  readonly appliesTo: ReadonlyArray<LocalContextRuleProvider>;
  readonly selectedProviderKind: LocalContextRuleProvider | null;
  readonly homeDir: string;
  readonly cwd: string | null;
}): LocalContextRuleItem | null {
  try {
    const stat = NodeFS.statSync(input.fullPath);
    if (!stat.isFile() || stat.size <= 0) return null;
    const fd = NodeFS.openSync(input.fullPath, "r");
    let rawText = "";
    try {
      const readLen = Math.min(stat.size, MAX_RULE_READ_BYTES);
      const buffer = Buffer.alloc(readLen);
      const bytesRead = NodeFS.readSync(fd, buffer, 0, readLen, 0);
      rawText = buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      NodeFS.closeSync(fd);
    }
    const normalized = rawText.replace(/\r\n/g, "\n");
    if (!normalized.trim()) return null;
    const lineCount = normalized.split("\n").length;
    const scaleRatio = stat.size > MAX_RULE_READ_BYTES ? stat.size / MAX_RULE_READ_BYTES : 1;
    const estimatedTokens = Math.round(estimateTextTokens(normalized) * scaleRatio);
    const truncated = normalized.length > MAX_PREVIEW_CHARS || stat.size > MAX_RULE_READ_BYTES;
    const previewText = truncated ? normalized.slice(0, MAX_PREVIEW_CHARS) : normalized;
    const activeForSelectedProvider =
      input.selectedProviderKind === null
        ? true
        : input.appliesTo.includes(input.selectedProviderKind);
    return {
      id: `${input.scope}:${input.fullPath}`,
      scope: input.scope,
      label: input.label,
      displayPath: formatDisplayPath(input.fullPath, input.homeDir, input.cwd),
      fullPath: input.fullPath,
      sizeBytes: stat.size,
      lineCount: Math.round(lineCount * scaleRatio),
      estimatedTokens,
      updatedAtMs: Math.round(stat.mtimeMs),
      appliesTo: input.appliesTo,
      activeForSelectedProvider,
      previewText,
      truncated,
    };
  } catch {
    return null;
  }
}

function collectMarkdownRuleDir(dirPath: string): string[] {
  try {
    if (!NodeFS.existsSync(dirPath) || !NodeFS.statSync(dirPath).isDirectory()) return [];
    return NodeFS.readdirSync(dirPath)
      .filter((entry) => /\.(?:md|mdc|txt)$/i.test(entry) && !entry.startsWith("."))
      .sort()
      .slice(0, MAX_DIR_RULE_FILES)
      .map((entry) => NodePath.join(dirPath, entry));
  } catch {
    return [];
  }
}

export function readLocalContextRulesSnapshot(options: {
  readonly cwd?: string | null;
  readonly provider?: string | null;
}): LocalContextRulesSnapshot {
  const homeDir = NodeOS.homedir();
  const selectedProviderKind = normalizeProviderKind(options.provider);
  let resolvedCwd: string | null = null;
  if (options.cwd && options.cwd.trim()) {
    try {
      const candidate = NodePath.resolve(options.cwd.trim());
      if (NodeFS.existsSync(candidate) && NodeFS.statSync(candidate).isDirectory()) {
        resolvedCwd = candidate;
      }
    } catch {
      resolvedCwd = null;
    }
  }

  const seenRealPaths = new Map<string, number>();
  const items: LocalContextRuleItem[] = [];

  const pushCandidate = (
    scope: "global" | "workspace",
    label: string,
    fullPath: string,
    appliesTo: ReadonlyArray<LocalContextRuleProvider>,
  ) => {
    try {
      if (!NodeFS.existsSync(fullPath)) return;
      const realPath = NodeFS.realpathSync(fullPath);
      const index = seenRealPaths.get(realPath);
      if (index !== undefined) {
        // Shared rule files count once, but each provider keeps its own entry point.
        const previous = items[index]!;
        const shared = [...new Set([...previous.appliesTo, ...appliesTo])];
        const preferred =
          selectedProviderKind !== null &&
          !previous.activeForSelectedProvider &&
          appliesTo.includes(selectedProviderKind) &&
          previous.scope === scope;
        items[index] = {
          ...previous,
          ...(preferred
            ? {
                id: `${scope}:${fullPath}`,
                label,
                fullPath,
                displayPath: formatDisplayPath(fullPath, homeDir, resolvedCwd),
              }
            : {}),
          appliesTo: shared,
          activeForSelectedProvider:
            selectedProviderKind === null || shared.includes(selectedProviderKind),
        };
        return;
      }
      const item = readRuleCandidate({
        scope,
        label,
        fullPath,
        appliesTo,
        selectedProviderKind,
        homeDir,
        cwd: resolvedCwd,
      });
      if (item) {
        seenRealPaths.set(realPath, items.length);
        items.push(item);
      }
    } catch {
      // Ignore inaccessible rule paths cleanly.
    }
  };

  // 1. Global rule files across Claude Code, Codex, and Antigravity / Gemini
  pushCandidate("global", "Claude 全局规则", NodePath.join(homeDir, ".claude/CLAUDE.md"), [
    "claude",
  ]);
  for (const file of collectMarkdownRuleDir(NodePath.join(homeDir, ".claude/rules"))) {
    pushCandidate("global", `Claude 规则 · ${NodePath.basename(file)}`, file, ["claude"]);
  }
  pushCandidate("global", "Codex 全局规则", NodePath.join(homeDir, ".codex/AGENTS.md"), ["codex"]);
  pushCandidate("global", "Codex 全局指令", NodePath.join(homeDir, ".codex/instructions.md"), [
    "codex",
  ]);
  for (const file of collectMarkdownRuleDir(NodePath.join(homeDir, ".codex/rules"))) {
    pushCandidate("global", `Codex 规则 · ${NodePath.basename(file)}`, file, ["codex"]);
  }
  pushCandidate(
    "global",
    "Gemini / Antigravity 全局规则",
    NodePath.join(homeDir, ".gemini/GEMINI.md"),
    ["antigravity", "gemini"],
  );
  pushCandidate(
    "global",
    "Gemini 配置全局规则",
    NodePath.join(homeDir, ".gemini/config/GEMINI.md"),
    ["antigravity", "gemini"],
  );
  pushCandidate("global", "Gemini AGENTS 全局规则", NodePath.join(homeDir, ".gemini/AGENTS.md"), [
    "antigravity",
  ]);
  for (const file of collectMarkdownRuleDir(NodePath.join(homeDir, ".gemini/rules"))) {
    pushCandidate("global", `Gemini 规则 · ${NodePath.basename(file)}`, file, [
      "antigravity",
      "gemini",
    ]);
  }

  // 2. Workspace / project rule files
  if (resolvedCwd) {
    pushCandidate("workspace", "项目 AGENTS.md", NodePath.join(resolvedCwd, "AGENTS.md"), [
      "codex",
      "antigravity",
      "claude",
    ]);
    pushCandidate("workspace", "项目 CLAUDE.md", NodePath.join(resolvedCwd, "CLAUDE.md"), [
      "claude",
      "antigravity",
    ]);
    pushCandidate(
      "workspace",
      "项目 .claude/CLAUDE.md",
      NodePath.join(resolvedCwd, ".claude/CLAUDE.md"),
      ["claude"],
    );
    pushCandidate("workspace", "项目 GEMINI.md", NodePath.join(resolvedCwd, "GEMINI.md"), [
      "antigravity",
      "gemini",
    ]);
    pushCandidate(
      "workspace",
      "项目 .gemini/GEMINI.md",
      NodePath.join(resolvedCwd, ".gemini/GEMINI.md"),
      ["antigravity", "gemini"],
    );
    for (const file of collectMarkdownRuleDir(NodePath.join(resolvedCwd, ".claude/rules"))) {
      pushCandidate("workspace", `项目规则 · ${NodePath.basename(file)}`, file, ["claude"]);
    }
    for (const file of collectMarkdownRuleDir(NodePath.join(resolvedCwd, ".agents/rules"))) {
      pushCandidate("workspace", `项目规则 · ${NodePath.basename(file)}`, file, [
        "codex",
        "antigravity",
        "claude",
      ]);
    }
    pushCandidate("workspace", "项目 .cursorrules", NodePath.join(resolvedCwd, ".cursorrules"), [
      "claude",
      "codex",
      "antigravity",
    ]);
    pushCandidate(
      "workspace",
      "项目 Copilot 指令",
      NodePath.join(resolvedCwd, ".github/copilot-instructions.md"),
      ["claude", "codex", "antigravity"],
    );
  }

  const activeTokenEstimate = items
    .filter((item) => item.activeForSelectedProvider)
    .reduce((sum, item) => sum + item.estimatedTokens, 0);

  return {
    updatedAtMs: DateTime.toEpochMillis(DateTime.nowUnsafe()),
    selectedProviderKind,
    cwd: resolvedCwd,
    items,
    activeTokenEstimate,
  };
}
