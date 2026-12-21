// @effect-diagnostics nodeBuiltinImport:off - Synchronous desktop filesystem access for local data and its test fixtures.
import * as DateTime from "effect/DateTime";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { readCcSwitchLogsSnapshot, readCcSwitchMetricsSnapshot } from "./ccSwitchMetrics.ts";

const tempDirs: Array<string> = [];

afterEach(() => {
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

function createFixtureDb(): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "cc-switch-metrics-"));
  tempDirs.push(dir);
  const dbPath = NodePath.join(dir, "cc-switch.db");
  const db = new NodeSqlite.DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE proxy_request_logs (
      request_id TEXT PRIMARY KEY,
      app_type TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER,
      output_tokens INTEGER,
      cache_read_tokens INTEGER,
      cache_creation_tokens INTEGER,
      latency_ms INTEGER,
      first_token_ms INTEGER,
      status_code INTEGER,
      session_id TEXT,
      created_at INTEGER NOT NULL,
      input_token_semantics INTEGER
    );
  `);
  const insert = db.prepare(`
    INSERT INTO proxy_request_logs (
      request_id, app_type, model, input_tokens, output_tokens,
      cache_read_tokens, cache_creation_tokens, latency_ms, first_token_ms,
      status_code, session_id, created_at, input_token_semantics
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const nowSec = Math.floor(
    DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-23T15:37:00+08:00")) / 1000,
  );
  // Latest row is a short tool-call response (output < 200), previous row has valid speed
  insert.run(
    "r-3",
    "agy",
    "gemini-4-neon-medium",
    2277,
    57,
    20400,
    0,
    9500,
    9100,
    200,
    "sess-agy-1",
    nowSec,
    2,
  );
  insert.run(
    "r-2",
    "agy",
    "gemini-4-neon-medium",
    2540,
    1335,
    103051,
    0,
    19352,
    9956,
    200,
    "sess-agy-1",
    nowSec - 10,
    2,
  );
  insert.run(
    "r-1",
    "agy",
    "gemini-4-neon-high",
    4888,
    2028,
    98162,
    0,
    22697,
    8700,
    200,
    "sess-agy-0",
    nowSec - 60,
    2,
  );
  // Codex row with input_token_semantics = 1 (input_tokens includes cache_read_tokens)
  insert.run(
    "c-1",
    "codex",
    "gpt-6.2-sol",
    138917,
    623,
    132352,
    0,
    16611,
    3210,
    200,
    "sess-codex-1",
    nowSec - 5,
    1,
  );
  db.close();
  return dbPath;
}

describe("readCcSwitchMetricsSnapshot", () => {
  it("returns available=false when database file does not exist", () => {
    const result = readCcSwitchMetricsSnapshot({
      dbPath: "/nonexistent/path/cc-switch.db",
    });
    expect(result.available).toBe(false);
    expect(result.latest).toBeNull();
    expect(result.today).toBeNull();
  });

  it("computes latest row, fallback speed for short outputs, today summary, and per-model stats", () => {
    const dbPath = createFixtureDb();
    const nowMs = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-23T15:37:10+08:00"));
    const snap = readCcSwitchMetricsSnapshot({ dbPath, appType: "agy", nowMs });

    expect(snap.available).toBe(true);
    expect(snap.latest?.requestId).toBe("r-3");
    expect(snap.latest?.tokensPerSecond).toBeNull();
    expect(snap.latest?.fallbackSpeedTokPerSec).toBeCloseTo(68.99, 1);
    expect(snap.latest?.firstTokenMs).toBe(9100);
    expect(snap.latest?.cacheHitRate).toBeCloseTo(89.96, 1);

    expect(snap.today?.scopeAppType).toBe("agy");
    expect(snap.today?.totalRequests).toBe(3);
    expect(snap.today?.successRequests).toBe(3);
    expect(snap.today?.cacheHitRate).toBeGreaterThan(95);

    expect(snap.models).toHaveLength(2);
    expect(snap.models[0]?.model).toBe("gemini-4-neon-medium");
    expect(snap.models[0]?.requests).toBe(2);
    expect(snap.models[0]?.tokensPerSecond).toBeCloseTo(68.99, 1);
    expect(snap.models[0]?.firstTokenMs).toBeCloseTo(9528, 0);
  });

  it("respects input_token_semantics=1 for Codex cache hit rate and total tokens", () => {
    const dbPath = createFixtureDb();
    const nowMs = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-23T15:37:10+08:00"));
    const snap = readCcSwitchMetricsSnapshot({ dbPath, appType: "codex", nowMs });

    expect(snap.available).toBe(true);
    expect(snap.latest?.newInputTokens).toBe(138917 - 132352);
    expect(snap.latest?.cacheHitRate).toBeCloseTo((132352 / 138917) * 100, 1);
    expect(snap.today?.totalTokens).toBe(138917 + 623);
  });

  it("returns statistics only for the matching session", () => {
    const dbPath = createFixtureDb();
    const nowMs = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-23T15:37:10+08:00"));
    const snap = readCcSwitchMetricsSnapshot({
      dbPath,
      appType: "agy",
      range: "session",
      sessionId: "sess-agy-1",
      nowMs,
    });

    expect(snap.available).toBe(true);
    expect(snap.today?.range).toBe("session");
    expect(snap.today?.sessionMatched).toBe(true);
    expect(snap.today?.totalRequests).toBe(2);
    expect(snap.models).toHaveLength(1);
    expect(snap.models[0]?.model).toBe("gemini-4-neon-medium");

    for (const sessionId of [null, "unmatched-session"]) {
      const unmatched = readCcSwitchMetricsSnapshot({
        dbPath,
        appType: "agy",
        range: "session",
        sessionId,
        nowMs,
      });
      expect(unmatched.latest).toBeNull();
      expect(unmatched.today).toBeNull();
      expect(unmatched.models).toEqual([]);
    }
  });
});

describe("readCcSwitchLogsSnapshot", () => {
  it("returns paginated logs, summary, apps, and models without cost fields", () => {
    const dbPath = createFixtureDb();
    const nowMs = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-23T15:37:10+08:00"));
    const snap = readCcSwitchLogsSnapshot({
      dbPath,
      range: "24h",
      page: 1,
      pageSize: 10,
      nowMs,
    });

    expect(snap.available).toBe(true);
    expect(snap.totalCount).toBe(4);
    expect(snap.logs).toHaveLength(4);
    expect(snap.logs[0]?.requestId).toBe("r-3");
    expect(snap.summary.totalRequests).toBe(4);
    expect(snap.summary.successRequests).toBe(4);
    expect(snap.summary.errorRequests).toBe(0);
    expect(snap.apps).toHaveLength(2);
    expect(snap.models).toHaveLength(3);
    expect(snap.availableApps).toEqual(["agy", "codex"]);
    expect("totalCostUsd" in snap.summary).toBe(false);
    expect("totalCostUsd" in (snap.logs[0] ?? {})).toBe(false);
  });

  it("defaults to today range and excludes previous-day logs", () => {
    const dbPath = createFixtureDb();
    const nextDayMorningMs = DateTime.toEpochMillis(
      DateTime.makeUnsafe("2026-11-24T09:00:00+08:00"),
    );
    const todaySnap = readCcSwitchLogsSnapshot({
      dbPath,
      nowMs: nextDayMorningMs,
    });
    const last24hSnap = readCcSwitchLogsSnapshot({
      dbPath,
      range: "24h",
      nowMs: nextDayMorningMs,
    });

    expect(todaySnap.range).toBe("today");
    expect(todaySnap.totalCount).toBe(0);
    expect(last24hSnap.range).toBe("24h");
    expect(last24hSnap.totalCount).toBe(4);
  });

  it("filters logs by appType and model", () => {
    const dbPath = createFixtureDb();
    const nowMs = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-23T15:37:10+08:00"));
    const snap = readCcSwitchLogsSnapshot({
      dbPath,
      range: "24h",
      appType: "codex",
      model: "gpt-6.2-sol",
      nowMs,
    });

    expect(snap.totalCount).toBe(1);
    expect(snap.logs[0]?.requestId).toBe("c-1");
    expect(snap.logs[0]?.newInputTokens).toBe(138917 - 132352);
    expect(snap.summary.totalTokens).toBe(138917 + 623);
  });

  it("writes forced refreshes back to the logs and metrics caches and exposes latestLogAtMs", () => {
    vi.useFakeTimers();
    vi.setSystemTime(DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-28T13:00:00+08:00")));
    const dbPath = createFixtureDb();
    const initialLogs = readCcSwitchLogsSnapshot({ dbPath, range: "all" });
    const initialMetrics = readCcSwitchMetricsSnapshot({
      dbPath,
      appType: "agy",
      range: "session",
      sessionId: "sess-agy-1",
    });

    expect(initialLogs.latestLogAtMs).toBe(
      DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-23T15:37:00+08:00")),
    );

    vi.advanceTimersByTime(1_000);

    const forcedLogs = readCcSwitchLogsSnapshot({ dbPath, range: "all", force: true });
    const forcedMetrics = readCcSwitchMetricsSnapshot({
      dbPath,
      appType: "agy",
      range: "session",
      sessionId: "sess-agy-1",
      force: true,
    });

    expect(forcedLogs.updatedAtMs).toBeGreaterThan(initialLogs.updatedAtMs);
    expect(forcedMetrics.updatedAtMs).toBeGreaterThan(initialMetrics.updatedAtMs);

    const cachedLogsAfterForce = readCcSwitchLogsSnapshot({ dbPath, range: "all" });
    const cachedMetricsAfterForce = readCcSwitchMetricsSnapshot({
      dbPath,
      appType: "agy",
      range: "session",
      sessionId: "sess-agy-1",
    });

    expect(cachedLogsAfterForce.updatedAtMs).toBe(forcedLogs.updatedAtMs);
    expect(cachedMetricsAfterForce.updatedAtMs).toBe(forcedMetrics.updatedAtMs);
  });
});
