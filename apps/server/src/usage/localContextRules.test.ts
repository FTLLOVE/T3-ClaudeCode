// @effect-diagnostics nodeBuiltinImport:off - Synchronous desktop filesystem access for local data and its test fixtures.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { readLocalContextRulesSnapshot } from "./localContextRules.ts";

describe("readLocalContextRulesSnapshot", () => {
  it("discovers workspace rule files and marks active provider rules accurately", () => {
    const tmpDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-ctx-rules-"));
    try {
      NodeFS.writeFileSync(
        NodePath.join(tmpDir, "AGENTS.md"),
        "# Project Rules\n- Keep things clean\n- Validate changes\n",
        "utf8",
      );
      NodeFS.writeFileSync(
        NodePath.join(tmpDir, "GEMINI.md"),
        "# Gemini Specific\nUse concise Chinese.\n",
        "utf8",
      );

      const codexSnap = readLocalContextRulesSnapshot({
        cwd: tmpDir,
        provider: "codex",
      });
      const wsAgents = codexSnap.items.find(
        (item) => item.fullPath.endsWith("/AGENTS.md") && item.scope === "workspace",
      );
      const wsGemini = codexSnap.items.find(
        (item) => item.fullPath.endsWith("/GEMINI.md") && item.scope === "workspace",
      );

      expect(wsAgents).toBeDefined();
      expect(wsAgents?.activeForSelectedProvider).toBe(true);
      expect(wsAgents?.lineCount).toBeGreaterThanOrEqual(3);

      expect(wsGemini).toBeDefined();
      expect(wsGemini?.activeForSelectedProvider).toBe(false);
    } finally {
      NodeFS.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
