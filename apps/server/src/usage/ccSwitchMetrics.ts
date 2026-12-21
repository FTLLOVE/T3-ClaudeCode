// @effect-diagnostics nodeBuiltinImport:off -- node:sqlite reads the local CC Switch database read-only.
import * as DateTime from "effect/DateTime";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

const MIN_SPEED_OUTPUT_TOKENS = 200;
const MAX_MODELS_IN_SUMMARY = 5;

export type CcSwitchTimeRange = "session" | "today" | "7d";
export type CcSwitchLogsRange = "today" | "24h" | "7d" | "30d" | "all";
export type CcSwitchLogsStatusFilter = "all" | "ok" | "error";

export interface CcSwitchLogEntry {
  readonly requestId: string;
  readonly appType: string;
  readonly model: string;
  readonly createdAtMs: number;
  readonly newInputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
  readonly totalTokens: number;
  readonly cacheHitRate: number | null;
  readonly latencyMs: number | null;
  readonly firstTokenMs: number | null;
  readonly tokensPerSecond: number | null;
  readonly statusCode: number | null;
}

export interface CcSwitchLogsSummary {
  readonly totalRequests: number;
  readonly successRequests: number;
  readonly errorRequests: number;
  readonly totalTokens: number;
  readonly newInputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
  readonly cacheHitRate: number | null;
  readonly avgTokensPerSecond: number | null;
  readonly medianFirstTokenMs: number | null;
}

export interface CcSwitchLogsAppStat {
  readonly appType: string;
  readonly requests: number;
  readonly successRate: number;
  readonly totalTokens: number;
  readonly newInputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheHitRate: number | null;
  readonly avgTokensPerSecond: number | null;
  readonly medianFirstTokenMs: number | null;
}

export interface CcSwitchLogsModelStat {
  readonly model: string;
  readonly appTypes: ReadonlyArray<string>;
  readonly requests: number;
  readonly successRate: number;
  readonly totalTokens: number;
  readonly newInputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheHitRate: number | null;
  readonly avgTokensPerSecond: number | null;
  readonly medianFirstTokenMs: number | null;
}

export interface CcSwitchLogsSnapshot {
  readonly available: boolean;
  readonly updatedAtMs: number;
  readonly latestLogAtMs: number | null;
  readonly range: CcSwitchLogsRange;
  readonly page: number;
  readonly pageSize: number;
  readonly totalCount: number;
  readonly totalPages: number;
  readonly summary: CcSwitchLogsSummary;
  readonly logs: ReadonlyArray<CcSwitchLogEntry>;
  readonly apps: ReadonlyArray<CcSwitchLogsAppStat>;
  readonly models: ReadonlyArray<CcSwitchLogsModelStat>;
  readonly availableApps: ReadonlyArray<string>;
  readonly availableModels: ReadonlyArray<string>;
}

export interface CcSwitchLatestRequest {
  readonly requestId: string;
  readonly appType: string;
  readonly model: string;
  readonly createdAtMs: number;
  readonly newInputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
  readonly cacheHitRate: number | null;
  readonly latencyMs: number | null;
  readonly firstTokenMs: number | null;
  readonly fallbackFirstTokenMs: number | null;
  readonly tokensPerSecond: number | null;
  readonly fallbackSpeedTokPerSec: number | null;
  readonly statusCode: number | null;
}

export interface CcSwitchTodaySummary {
  readonly range: CcSwitchTimeRange;
  readonly sessionMatched: boolean;
  readonly scopeAppType: string;
  readonly totalRequests: number;
  readonly successRequests: number;
  readonly totalTokens: number;
  readonly cacheHitRate: number | null;
  readonly avgTokensPerSecond: number | null;
  readonly avgFirstTokenMs: number | null;
}

export interface CcSwitchModelStat {
  readonly model: string;
  readonly requests: number;
  readonly successRate: number;
  readonly totalTokens: number;
  readonly tokensPerSecond: number | null;
  readonly firstTokenMs: number | null;
}

export interface CcSwitchMetricsSnapshot {
  readonly available: boolean;
  readonly updatedAtMs: number;
  readonly latest: CcSwitchLatestRequest | null;
  readonly today: CcSwitchTodaySummary | null;
  readonly models: ReadonlyArray<CcSwitchModelStat>;
}

interface RawRequestRow {
  readonly request_id: string;
  readonly app_type: string;
  readonly model: string;
  readonly input_tokens: number | null;
  readonly output_tokens: number | null;
  readonly cache_read_tokens: number | null;
  readonly cache_creation_tokens: number | null;
  readonly latency_ms: number | null;
  readonly first_token_ms: number | null;
  readonly status_code: number | null;
  readonly created_at: number;
  readonly input_token_semantics: number | null;
}

function defaultCcSwitchDbPath(): string {
  const envOverride = process.env.T3_CC_SWITCH_DB_PATH?.trim();
  if (envOverride) return envOverride;
  return NodePath.join(NodeOS.homedir(), ".cc-switch", "cc-switch.db");
}

function normalizeAppType(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const lowered = raw.trim().toLowerCase();
  if (lowered === "all" || lowered === "") return null;
  if (lowered === "agy" || lowered === "antigravity") return "agy";
  if (lowered === "codex" || lowered === "openai") return "codex";
  if (lowered === "claude" || lowered === "anthropic") return "claude";
  if (lowered === "gemini") return "gemini";
  return lowered;
}

function computeRowTokens(row: RawRequestRow) {
  const input = Math.max(0, Number(row.input_tokens ?? 0));
  const output = Math.max(0, Number(row.output_tokens ?? 0));
  const cacheRead = Math.max(0, Number(row.cache_read_tokens ?? 0));
  const cacheCreation = Math.max(0, Number(row.cache_creation_tokens ?? 0));
  const semantics = Number(row.input_token_semantics ?? 2);

  if (semantics === 1) {
    // input_tokens already includes cache_read_tokens (e.g. Codex)
    const totalInput = input;
    const newInput = Math.max(0, input - cacheRead);
    const totalTokens = input + output;
    const cacheHitRate = totalInput > 0 ? Math.min(100, (cacheRead / totalInput) * 100) : null;
    return { newInput, totalInput, output, cacheRead, cacheCreation, totalTokens, cacheHitRate };
  }

  // semantics === 2 (default): input_tokens is uncached/new input (e.g. Antigravity, Claude)
  const totalInput = input + cacheRead + cacheCreation;
  const newInput = input;
  const totalTokens = input + output + cacheRead + cacheCreation;
  const cacheHitRate = totalInput > 0 ? Math.min(100, (cacheRead / totalInput) * 100) : null;
  return { newInput, totalInput, output, cacheRead, cacheCreation, totalTokens, cacheHitRate };
}

function computeMedian(values: ReadonlyArray<number>): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid]!;
  }
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function localMidnightEpochSec(nowMs: number): number {
  const date = DateTime.toDateUtc(DateTime.makeUnsafe(nowMs));
  date.setHours(0, 0, 0, 0);
  return Math.floor(date.getTime() / 1000);
}

function singleRowSpeed(outputTokens: number, latencyMs: number | null): number | null {
  if (outputTokens < MIN_SPEED_OUTPUT_TOKENS || latencyMs === null || latencyMs <= 0) {
    return null;
  }
  return (outputTokens * 1000) / latencyMs;
}

function normalizeRange(raw: string | null | undefined): CcSwitchTimeRange {
  if (raw === "session" || raw === "7d" || raw === "today") return raw;
  return "today";
}

const MAX_SNAPSHOT_CACHE_ENTRIES = 32;
let cachedDbRevision = "";
const metricsSnapshotCache = new Map<string, CcSwitchMetricsSnapshot>();
const logsSnapshotCache = new Map<string, CcSwitchLogsSnapshot>();

function readDbFileRevision(dbPath: string): string | null {
  try {
    const main = NodeFS.statSync(dbPath);
    let walPart = "none";
    try {
      const wal = NodeFS.statSync(`${dbPath}-wal`);
      walPart = `${wal.size}:${wal.mtimeMs}`;
    } catch {}
    return `${dbPath}|${main.size}:${main.mtimeMs}|${walPart}`;
  } catch {
    return null;
  }
}

function setBoundedCache<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.size >= MAX_SNAPSHOT_CACHE_ENTRIES && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, value);
}

export function readCcSwitchMetricsSnapshot(options?: {
  readonly dbPath?: string;
  readonly appType?: string | null;
  readonly range?: string | null;
  readonly sessionId?: string | null;
  readonly nowMs?: number;
  readonly force?: boolean;
}): CcSwitchMetricsSnapshot {
  const nowMs = options?.nowMs ?? DateTime.toEpochMillis(DateTime.nowUnsafe());
  const dbPath = options?.dbPath ?? defaultCcSwitchDbPath();
  const requestedAppType = normalizeAppType(options?.appType);
  const range = normalizeRange(options?.range);
  const explicitSessionId = options?.sessionId?.trim() || null;

  const dbRevision = readDbFileRevision(dbPath);
  if (dbRevision === null) {
    return {
      available: false,
      updatedAtMs: nowMs,
      latest: null,
      today: null,
      models: [],
    };
  }

  const canWriteCache = options?.nowMs === undefined;
  const canReadCache = canWriteCache && options?.force !== true;
  const cacheKey = `${dbRevision}|${localMidnightEpochSec(nowMs)}|${requestedAppType ?? ""}|${range}|${explicitSessionId ?? ""}`;
  if (canWriteCache && cachedDbRevision !== dbRevision) {
    metricsSnapshotCache.clear();
    logsSnapshotCache.clear();
    cachedDbRevision = dbRevision;
  }
  if (canReadCache) {
    const cached = metricsSnapshotCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
  }

  let db: NodeSqlite.DatabaseSync | null = null;
  try {
    db = new NodeSqlite.DatabaseSync(dbPath, { readOnly: true });
    const todayStartSec = localMidnightEpochSec(nowMs);
    const rangeStartSec = range === "7d" ? todayStartSec - 6 * 86_400 : todayStartSec;

    const queryRangeRows = (
      appType: string | null,
      sinceSec: number,
    ): ReadonlyArray<RawRequestRow> => {
      if (appType) {
        return db!
          .prepare(
            `SELECT request_id, app_type, model, input_tokens, output_tokens,
                    cache_read_tokens, cache_creation_tokens, latency_ms, first_token_ms,
                    status_code, created_at, input_token_semantics
             FROM proxy_request_logs
             WHERE app_type = ? AND created_at >= ?
             ORDER BY created_at DESC`,
          )
          .all(appType, sinceSec) as unknown as ReadonlyArray<RawRequestRow>;
      }
      return db!
        .prepare(
          `SELECT request_id, app_type, model, input_tokens, output_tokens,
                  cache_read_tokens, cache_creation_tokens, latency_ms, first_token_ms,
                  status_code, created_at, input_token_semantics
           FROM proxy_request_logs
           WHERE created_at >= ?
           ORDER BY created_at DESC`,
        )
        .all(sinceSec) as unknown as ReadonlyArray<RawRequestRow>;
    };

    const querySessionRows = (sessionId: string): ReadonlyArray<RawRequestRow> =>
      db!
        .prepare(
          `SELECT request_id, app_type, model, input_tokens, output_tokens,
                  cache_read_tokens, cache_creation_tokens, latency_ms, first_token_ms,
                  status_code, created_at, input_token_semantics
           FROM proxy_request_logs
           WHERE session_id = ?
           ORDER BY created_at DESC`,
        )
        .all(sessionId) as unknown as ReadonlyArray<RawRequestRow>;

    const queryLatestRows = (appType: string | null): ReadonlyArray<RawRequestRow> => {
      if (appType) {
        return db!
          .prepare(
            `SELECT request_id, app_type, model, input_tokens, output_tokens,
                    cache_read_tokens, cache_creation_tokens, latency_ms, first_token_ms,
                    status_code, created_at, input_token_semantics
             FROM proxy_request_logs
             WHERE app_type = ?
             ORDER BY created_at DESC
             LIMIT 12`,
          )
          .all(appType) as unknown as ReadonlyArray<RawRequestRow>;
      }
      return db!
        .prepare(
          `SELECT request_id, app_type, model, input_tokens, output_tokens,
                  cache_read_tokens, cache_creation_tokens, latency_ms, first_token_ms,
                  status_code, created_at, input_token_semantics
           FROM proxy_request_logs
           ORDER BY created_at DESC
           LIMIT 12`,
        )
        .all() as unknown as ReadonlyArray<RawRequestRow>;
    };

    let scopeAppType = requestedAppType ?? "all";
    let sessionMatched = false;
    let todayRows: ReadonlyArray<RawRequestRow> = [];

    if (range === "session") {
      if (explicitSessionId) {
        todayRows = querySessionRows(explicitSessionId);
      }
      sessionMatched = todayRows.length > 0;
      if (todayRows.length > 0 && todayRows[0]?.app_type) {
        scopeAppType = todayRows[0].app_type;
      }
    } else {
      todayRows = queryRangeRows(requestedAppType, rangeStartSec);
      if (requestedAppType && todayRows.length === 0) {
        const allRange = queryRangeRows(null, rangeStartSec);
        if (allRange.length > 0) {
          todayRows = allRange;
          scopeAppType = "all";
        }
      }
    }

    let latestRows =
      range === "session"
        ? todayRows.slice(0, 12)
        : queryLatestRows(scopeAppType === "all" ? null : scopeAppType);
    if (range !== "session" && latestRows.length === 0 && scopeAppType !== "all") {
      latestRows = queryLatestRows(null);
      scopeAppType = "all";
    }

    let latest: CcSwitchLatestRequest | null = null;
    if (latestRows.length > 0) {
      const head = latestRows[0]!;
      const tokens = computeRowTokens(head);
      const latencyMs =
        head.latency_ms !== null && Number(head.latency_ms) > 0 ? Number(head.latency_ms) : null;
      const firstTokenMs =
        head.first_token_ms !== null && Number(head.first_token_ms) > 0
          ? Number(head.first_token_ms)
          : null;
      const directSpeed = singleRowSpeed(tokens.output, latencyMs);
      let fallbackSpeed: number | null = directSpeed;
      if (fallbackSpeed === null) {
        for (let i = 1; i < latestRows.length; i++) {
          const candidate = latestRows[i]!;
          const cOut = Math.max(0, Number(candidate.output_tokens ?? 0));
          const cLat =
            candidate.latency_ms !== null && Number(candidate.latency_ms) > 0
              ? Number(candidate.latency_ms)
              : null;
          const speed = singleRowSpeed(cOut, cLat);
          if (speed !== null) {
            fallbackSpeed = speed;
            break;
          }
        }
      }

      let fallbackFirstTokenMs: number | null = firstTokenMs;
      if (fallbackFirstTokenMs === null) {
        for (let i = 1; i < latestRows.length; i++) {
          const candidate = latestRows[i]!;
          if (candidate.first_token_ms !== null && Number(candidate.first_token_ms) > 0) {
            fallbackFirstTokenMs = Number(candidate.first_token_ms);
            break;
          }
        }
      }

      latest = {
        requestId: head.request_id,
        appType: head.app_type,
        model: head.model,
        createdAtMs: Number(head.created_at) * 1000,
        newInputTokens: tokens.newInput,
        outputTokens: tokens.output,
        cacheReadTokens: tokens.cacheRead,
        cacheCreationTokens: tokens.cacheCreation,
        cacheHitRate: tokens.cacheHitRate,
        latencyMs,
        firstTokenMs,
        fallbackFirstTokenMs,
        tokensPerSecond: directSpeed,
        fallbackSpeedTokPerSec: fallbackSpeed,
        statusCode: head.status_code !== null ? Number(head.status_code) : null,
      };
    }

    let totalRequests = 0;
    let successRequests = 0;
    let totalTokens = 0;
    let totalInputForCache = 0;
    let totalCacheRead = 0;
    let speedOutputSum = 0;
    let speedLatencySum = 0;
    const allTtfts: Array<number> = [];

    const modelBuckets = new Map<
      string,
      {
        requests: number;
        successRequests: number;
        totalTokens: number;
        speedOutputSum: number;
        speedLatencySum: number;
        ttfts: Array<number>;
      }
    >();

    for (const row of todayRows) {
      totalRequests += 1;
      const status = row.status_code !== null ? Number(row.status_code) : 200;
      const isOk = status >= 200 && status < 300;
      if (isOk) successRequests += 1;

      const tokens = computeRowTokens(row);
      totalTokens += tokens.totalTokens;
      totalInputForCache += tokens.totalInput;
      totalCacheRead += tokens.cacheRead;

      const latencyMs =
        row.latency_ms !== null && Number(row.latency_ms) > 0 ? Number(row.latency_ms) : null;
      const firstTokenMs =
        row.first_token_ms !== null && Number(row.first_token_ms) > 0
          ? Number(row.first_token_ms)
          : null;

      if (firstTokenMs !== null) {
        allTtfts.push(firstTokenMs);
      }

      const qualifiesForSpeed = tokens.output >= MIN_SPEED_OUTPUT_TOKENS && latencyMs !== null;
      if (qualifiesForSpeed) {
        speedOutputSum += tokens.output;
        speedLatencySum += latencyMs;
      }

      let bucket = modelBuckets.get(row.model);
      if (!bucket) {
        bucket = {
          requests: 0,
          successRequests: 0,
          totalTokens: 0,
          speedOutputSum: 0,
          speedLatencySum: 0,
          ttfts: [],
        };
        modelBuckets.set(row.model, bucket);
      }
      bucket.requests += 1;
      if (isOk) bucket.successRequests += 1;
      bucket.totalTokens += tokens.totalTokens;
      if (qualifiesForSpeed) {
        bucket.speedOutputSum += tokens.output;
        bucket.speedLatencySum += latencyMs;
      }
      if (firstTokenMs !== null) {
        bucket.ttfts.push(firstTokenMs);
      }
    }

    const today: CcSwitchTodaySummary | null =
      totalRequests > 0
        ? {
            range,
            sessionMatched,
            scopeAppType,
            totalRequests,
            successRequests,
            totalTokens,
            cacheHitRate:
              totalInputForCache > 0
                ? Math.min(100, (totalCacheRead / totalInputForCache) * 100)
                : null,
            avgTokensPerSecond:
              speedLatencySum > 0 ? (speedOutputSum * 1000) / speedLatencySum : null,
            avgFirstTokenMs: computeMedian(allTtfts),
          }
        : null;

    const models: Array<CcSwitchModelStat> = Array.from(modelBuckets.entries())
      .map(([model, bucket]) => ({
        model,
        requests: bucket.requests,
        successRate: bucket.requests > 0 ? (bucket.successRequests / bucket.requests) * 100 : 100,
        totalTokens: bucket.totalTokens,
        tokensPerSecond:
          bucket.speedLatencySum > 0
            ? (bucket.speedOutputSum * 1000) / bucket.speedLatencySum
            : null,
        firstTokenMs: computeMedian(bucket.ttfts),
      }))
      .toSorted((a, b) => b.requests - a.requests || b.totalTokens - a.totalTokens)
      .slice(0, MAX_MODELS_IN_SUMMARY);

    const snapshot: CcSwitchMetricsSnapshot = {
      available: true,
      updatedAtMs: nowMs,
      latest,
      today,
      models,
    };
    if (canWriteCache) {
      setBoundedCache(metricsSnapshotCache, cacheKey, snapshot);
    }
    return snapshot;
  } catch {
    return {
      available: false,
      updatedAtMs: nowMs,
      latest: null,
      today: null,
      models: [],
    };
  } finally {
    try {
      db?.close();
    } catch {}
  }
}

function normalizeLogsRange(raw: string | null | undefined): CcSwitchLogsRange {
  if (raw === "today" || raw === "24h" || raw === "7d" || raw === "30d" || raw === "all") {
    return raw;
  }
  return "today";
}

function normalizeLogsStatus(raw: string | null | undefined): CcSwitchLogsStatusFilter {
  if (raw === "ok" || raw === "error" || raw === "all") return raw;
  return "all";
}

function emptyLogsSummary(): CcSwitchLogsSummary {
  return {
    totalRequests: 0,
    successRequests: 0,
    errorRequests: 0,
    totalTokens: 0,
    newInputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    cacheHitRate: null,
    avgTokensPerSecond: null,
    medianFirstTokenMs: null,
  };
}

export function readCcSwitchLogsSnapshot(options?: {
  readonly dbPath?: string;
  readonly range?: string | null;
  readonly appType?: string | null;
  readonly model?: string | null;
  readonly status?: string | null;
  readonly page?: number | string | null;
  readonly pageSize?: number | string | null;
  readonly nowMs?: number;
  readonly force?: boolean;
}): CcSwitchLogsSnapshot {
  const nowMs = options?.nowMs ?? DateTime.toEpochMillis(DateTime.nowUnsafe());
  const dbPath = options?.dbPath ?? defaultCcSwitchDbPath();
  const range = normalizeLogsRange(options?.range);
  const appType = normalizeAppType(options?.appType);
  const modelFilter = options?.model?.trim() || null;
  const statusFilter = normalizeLogsStatus(options?.status);
  const parsedPage = Number(options?.page ?? 1);
  const requestedPage = Number.isFinite(parsedPage) && parsedPage >= 1 ? Math.floor(parsedPage) : 1;
  const parsedPageSize = Number(options?.pageSize ?? 50);
  const pageSize =
    Number.isFinite(parsedPageSize) && parsedPageSize >= 10
      ? Math.min(200, Math.floor(parsedPageSize))
      : 50;

  const dbRevision = readDbFileRevision(dbPath);
  if (dbRevision === null) {
    return {
      available: false,
      updatedAtMs: nowMs,
      latestLogAtMs: null,
      range,
      page: 1,
      pageSize,
      totalCount: 0,
      totalPages: 1,
      summary: emptyLogsSummary(),
      logs: [],
      apps: [],
      models: [],
      availableApps: [],
      availableModels: [],
    };
  }

  const canWriteCache = options?.nowMs === undefined;
  const canReadCache = canWriteCache && options?.force !== true;
  const timeBucket = range === "24h" ? Math.floor(nowMs / 60_000) : localMidnightEpochSec(nowMs);
  const cacheKey = `${dbRevision}|${timeBucket}|${range}|${appType ?? ""}|${modelFilter ?? ""}|${statusFilter}|${requestedPage}|${pageSize}`;
  if (canWriteCache && cachedDbRevision !== dbRevision) {
    metricsSnapshotCache.clear();
    logsSnapshotCache.clear();
    cachedDbRevision = dbRevision;
  }
  if (canReadCache) {
    const cached = logsSnapshotCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
  }

  let db: NodeSqlite.DatabaseSync | null = null;
  try {
    db = new NodeSqlite.DatabaseSync(dbPath, { readOnly: true });
    const nowSec = Math.floor(nowMs / 1000);
    const startOfTodaySec = localMidnightEpochSec(nowMs);
    const sinceSec =
      range === "today"
        ? startOfTodaySec
        : range === "24h"
          ? nowSec - 86_400
          : range === "7d"
            ? nowSec - 7 * 86_400
            : range === "30d"
              ? nowSec - 30 * 86_400
              : 0;

    const allInRange = (sinceSec > 0
      ? db
          .prepare(
            `SELECT request_id, app_type, model, input_tokens, output_tokens,
                      cache_read_tokens, cache_creation_tokens, latency_ms, first_token_ms,
                      status_code, created_at, input_token_semantics
               FROM proxy_request_logs
               WHERE created_at >= ?
               ORDER BY created_at DESC`,
          )
          .all(sinceSec)
      : db
          .prepare(
            `SELECT request_id, app_type, model, input_tokens, output_tokens,
                      cache_read_tokens, cache_creation_tokens, latency_ms, first_token_ms,
                      status_code, created_at, input_token_semantics
               FROM proxy_request_logs
               ORDER BY created_at DESC`,
          )
          .all()) as unknown as ReadonlyArray<RawRequestRow>;

    const availableAppSet = new Set<string>();
    const availableModelSet = new Set<string>();
    for (const row of allInRange) {
      if (row.app_type) availableAppSet.add(row.app_type);
      if (row.model && (!appType || row.app_type === appType)) {
        availableModelSet.add(row.model);
      }
    }

    const filteredRows: Array<RawRequestRow> = [];
    for (const row of allInRange) {
      if (appType && row.app_type !== appType) continue;
      if (modelFilter && row.model !== modelFilter) continue;
      const statusCode = row.status_code !== null ? Number(row.status_code) : 200;
      const isOk = statusCode >= 200 && statusCode < 300;
      if (statusFilter === "ok" && !isOk) continue;
      if (statusFilter === "error" && isOk) continue;
      filteredRows.push(row);
    }

    let totalRequests = 0;
    let successRequests = 0;
    let errorRequests = 0;
    let totalTokens = 0;
    let newInputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    let cacheCreationTokens = 0;
    let totalInputForCache = 0;
    let speedOutputSum = 0;
    let speedLatencySum = 0;
    const allTtfts: Array<number> = [];

    const appBuckets = new Map<
      string,
      {
        requests: number;
        successRequests: number;
        totalTokens: number;
        newInputTokens: number;
        outputTokens: number;
        cacheReadTokens: number;
        totalInputForCache: number;
        speedOutputSum: number;
        speedLatencySum: number;
        ttfts: Array<number>;
      }
    >();

    const modelBuckets = new Map<
      string,
      {
        appTypes: Set<string>;
        requests: number;
        successRequests: number;
        totalTokens: number;
        newInputTokens: number;
        outputTokens: number;
        cacheReadTokens: number;
        totalInputForCache: number;
        speedOutputSum: number;
        speedLatencySum: number;
        ttfts: Array<number>;
      }
    >();

    for (const row of filteredRows) {
      totalRequests += 1;
      const statusCode = row.status_code !== null ? Number(row.status_code) : 200;
      const isOk = statusCode >= 200 && statusCode < 300;
      if (isOk) successRequests += 1;
      else errorRequests += 1;

      const tokens = computeRowTokens(row);
      totalTokens += tokens.totalTokens;
      newInputTokens += tokens.newInput;
      outputTokens += tokens.output;
      cacheReadTokens += tokens.cacheRead;
      cacheCreationTokens += tokens.cacheCreation;
      totalInputForCache += tokens.totalInput;

      const latencyMs =
        row.latency_ms !== null && Number(row.latency_ms) > 0 ? Number(row.latency_ms) : null;
      const firstTokenMs =
        row.first_token_ms !== null && Number(row.first_token_ms) > 0
          ? Number(row.first_token_ms)
          : null;
      if (firstTokenMs !== null) allTtfts.push(firstTokenMs);

      const qualifiesForSpeed = tokens.output >= MIN_SPEED_OUTPUT_TOKENS && latencyMs !== null;
      if (qualifiesForSpeed) {
        speedOutputSum += tokens.output;
        speedLatencySum += latencyMs;
      }

      const appKey = row.app_type || "unknown";
      let appBucket = appBuckets.get(appKey);
      if (!appBucket) {
        appBucket = {
          requests: 0,
          successRequests: 0,
          totalTokens: 0,
          newInputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          totalInputForCache: 0,
          speedOutputSum: 0,
          speedLatencySum: 0,
          ttfts: [],
        };
        appBuckets.set(appKey, appBucket);
      }
      appBucket.requests += 1;
      if (isOk) appBucket.successRequests += 1;
      appBucket.totalTokens += tokens.totalTokens;
      appBucket.newInputTokens += tokens.newInput;
      appBucket.outputTokens += tokens.output;
      appBucket.cacheReadTokens += tokens.cacheRead;
      appBucket.totalInputForCache += tokens.totalInput;
      if (qualifiesForSpeed) {
        appBucket.speedOutputSum += tokens.output;
        appBucket.speedLatencySum += latencyMs;
      }
      if (firstTokenMs !== null) appBucket.ttfts.push(firstTokenMs);

      let modelBucket = modelBuckets.get(row.model);
      if (!modelBucket) {
        modelBucket = {
          appTypes: new Set<string>(),
          requests: 0,
          successRequests: 0,
          totalTokens: 0,
          newInputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          totalInputForCache: 0,
          speedOutputSum: 0,
          speedLatencySum: 0,
          ttfts: [],
        };
        modelBuckets.set(row.model, modelBucket);
      }
      modelBucket.appTypes.add(appKey);
      modelBucket.requests += 1;
      if (isOk) modelBucket.successRequests += 1;
      modelBucket.totalTokens += tokens.totalTokens;
      modelBucket.newInputTokens += tokens.newInput;
      modelBucket.outputTokens += tokens.output;
      modelBucket.cacheReadTokens += tokens.cacheRead;
      modelBucket.totalInputForCache += tokens.totalInput;
      if (qualifiesForSpeed) {
        modelBucket.speedOutputSum += tokens.output;
        modelBucket.speedLatencySum += latencyMs;
      }
      if (firstTokenMs !== null) modelBucket.ttfts.push(firstTokenMs);
    }

    const totalCount = filteredRows.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const startIndex = (page - 1) * pageSize;
    const pageRows = filteredRows.slice(startIndex, startIndex + pageSize);

    const logs: Array<CcSwitchLogEntry> = pageRows.map((row) => {
      const tokens = computeRowTokens(row);
      const latencyMs =
        row.latency_ms !== null && Number(row.latency_ms) > 0 ? Number(row.latency_ms) : null;
      const firstTokenMs =
        row.first_token_ms !== null && Number(row.first_token_ms) > 0
          ? Number(row.first_token_ms)
          : null;
      return {
        requestId: row.request_id,
        appType: row.app_type,
        model: row.model,
        createdAtMs: Number(row.created_at) * 1000,
        newInputTokens: tokens.newInput,
        outputTokens: tokens.output,
        cacheReadTokens: tokens.cacheRead,
        cacheCreationTokens: tokens.cacheCreation,
        totalTokens: tokens.totalTokens,
        cacheHitRate: tokens.cacheHitRate,
        latencyMs,
        firstTokenMs,
        tokensPerSecond: singleRowSpeed(tokens.output, latencyMs),
        statusCode: row.status_code !== null ? Number(row.status_code) : null,
      };
    });

    const apps: Array<CcSwitchLogsAppStat> = Array.from(appBuckets.entries())
      .map(([key, bucket]) => ({
        appType: key,
        requests: bucket.requests,
        successRate: bucket.requests > 0 ? (bucket.successRequests / bucket.requests) * 100 : 100,
        totalTokens: bucket.totalTokens,
        newInputTokens: bucket.newInputTokens,
        outputTokens: bucket.outputTokens,
        cacheReadTokens: bucket.cacheReadTokens,
        cacheHitRate:
          bucket.totalInputForCache > 0
            ? Math.min(100, (bucket.cacheReadTokens / bucket.totalInputForCache) * 100)
            : null,
        avgTokensPerSecond:
          bucket.speedLatencySum > 0
            ? (bucket.speedOutputSum * 1000) / bucket.speedLatencySum
            : null,
        medianFirstTokenMs: computeMedian(bucket.ttfts),
      }))
      .toSorted((a, b) => b.requests - a.requests || b.totalTokens - a.totalTokens);

    const models: Array<CcSwitchLogsModelStat> = Array.from(modelBuckets.entries())
      .map(([model, bucket]) => ({
        model,
        appTypes: Array.from(bucket.appTypes).toSorted(),
        requests: bucket.requests,
        successRate: bucket.requests > 0 ? (bucket.successRequests / bucket.requests) * 100 : 100,
        totalTokens: bucket.totalTokens,
        newInputTokens: bucket.newInputTokens,
        outputTokens: bucket.outputTokens,
        cacheReadTokens: bucket.cacheReadTokens,
        cacheHitRate:
          bucket.totalInputForCache > 0
            ? Math.min(100, (bucket.cacheReadTokens / bucket.totalInputForCache) * 100)
            : null,
        avgTokensPerSecond:
          bucket.speedLatencySum > 0
            ? (bucket.speedOutputSum * 1000) / bucket.speedLatencySum
            : null,
        medianFirstTokenMs: computeMedian(bucket.ttfts),
      }))
      .toSorted((a, b) => b.requests - a.requests || b.totalTokens - a.totalTokens);

    const snapshot: CcSwitchLogsSnapshot = {
      available: true,
      updatedAtMs: nowMs,
      latestLogAtMs: filteredRows.length > 0 ? Number(filteredRows[0]!.created_at) * 1000 : null,
      range,
      page,
      pageSize,
      totalCount,
      totalPages,
      summary: {
        totalRequests,
        successRequests,
        errorRequests,
        totalTokens,
        newInputTokens,
        outputTokens,
        cacheReadTokens,
        cacheCreationTokens,
        cacheHitRate:
          totalInputForCache > 0
            ? Math.min(100, (cacheReadTokens / totalInputForCache) * 100)
            : null,
        avgTokensPerSecond: speedLatencySum > 0 ? (speedOutputSum * 1000) / speedLatencySum : null,
        medianFirstTokenMs: computeMedian(allTtfts),
      },
      logs,
      apps,
      models,
      availableApps: Array.from(availableAppSet).toSorted(),
      availableModels: Array.from(availableModelSet).toSorted(),
    };
    if (canWriteCache) {
      setBoundedCache(logsSnapshotCache, cacheKey, snapshot);
    }
    return snapshot;
  } catch {
    return {
      available: false,
      updatedAtMs: nowMs,
      latestLogAtMs: null,
      range,
      page: 1,
      pageSize,
      totalCount: 0,
      totalPages: 1,
      summary: emptyLogsSummary(),
      logs: [],
      apps: [],
      models: [],
      availableApps: [],
      availableModels: [],
    };
  } finally {
    try {
      db?.close();
    } catch {}
  }
}
