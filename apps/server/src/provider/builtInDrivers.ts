import * as NodeModule from "node:module";
import {
  AcpRegistryDriver,
  AcpRegistryUsageProbe,
  type AcpRegistryDriverEnv,
} from "@t3tools/provider-acp-registry/server";
import { AntigravityDriver, type AntigravityDriverEnv } from "./Drivers/AntigravityDriver.ts";
import { ClaudeDriver, type ClaudeDriverEnv } from "./Drivers/ClaudeDriver.ts";
import { CodexDriver, type CodexDriverEnv } from "./Drivers/CodexDriver.ts";
import { CursorDriver, type CursorDriverEnv } from "@t3tools/provider-cursor/server";
import { FxDriver, type FxDriverEnv } from "@t3tools/provider-fx/server";
import { GrokDriver, type GrokDriverEnv } from "@t3tools/provider-grok/server";
import { OpenCodeDriver, type OpenCodeDriverEnv } from "@t3tools/provider-opencode/server";
import { MuseDriver, type MuseDriverEnv } from "@t3tools/provider-muse/server";
import { PiDriver, type PiDriverEnv } from "@t3tools/provider-pi/server";
import type {
  AnyProviderDriver,
  ProviderUsageReaderEnv,
} from "@t3tools/provider-core/server/driver";
import { KiroDriver, type KiroDriverEnv } from "@t3tools/provider-kiro/server";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { FetchHttpClient } from "effect/http";
import type * as Undici from "undici";
import { makeAntigravityUsageProbe } from "./antigravityUsageLimits.ts";

const requireExternal = NodeModule.createRequire(import.meta.url);
declare const __T3CODE_LOCAL_CUSTOM__: boolean;

const localCustom = typeof __T3CODE_LOCAL_CUSTOM__ !== "undefined" && __T3CODE_LOCAL_CUSTOM__;

const localOpenCodeDriver = {
  ...OpenCodeDriver,
  create: Effect.fn("createLocalOpenCodeDriver")(function* (
    input: Parameters<typeof OpenCodeDriver.create>[0],
  ) {
    // DeepSeek 单独使用 v2，保留普通 OpenCode 和用户手动指定的运行环境。
    if (
      input.instanceId === "opencode_deepseek" &&
      input.config.binaryPath === "opencode" &&
      !input.config.serverUrl &&
      (yield* HostProcess.Platform) === "darwin"
    ) {
      const binaryPath = `${yield* HostProcess.HomeDirectory}/.t3/tools/opencode-v2/bin/opencode`;
      const fs = yield* FileSystem.FileSystem;
      if (yield* fs.exists(binaryPath).pipe(Effect.orDie)) {
        return yield* OpenCodeDriver.create({ ...input, config: { ...input.config, binaryPath } });
      }
    }
    return yield* OpenCodeDriver.create(input);
  }),
};

const localAgyDriver = {
  ...AcpRegistryDriver,
  create: Effect.fn("createLocalAgyDriver")(function* (
    input: Parameters<typeof AcpRegistryDriver.create>[0],
  ) {
    const { config } = input;
    const home = yield* HostProcess.HomeDirectory;
    if (
      input.instanceId !== "acpRegistry_agy" ||
      (yield* HostProcess.Platform) !== "darwin" ||
      config.source !== "local" ||
      config.commandPath !== `${home}/.local/bin/agy` ||
      config.commandArgs.length !== 1 ||
      config.commandArgs[0] !== "acp" ||
      input.environment.some(({ name }) => !/^(https?_proxy|no_proxy)$/i.test(name))
    ) {
      return yield* AcpRegistryDriver.create(input);
    }
    const proxy = input.environment.find(({ name }) => name.toLowerCase() === "https_proxy")?.value;
    const proxyTransport = proxy
      ? yield* Effect.acquireRelease(
          Effect.sync(() => {
            const { ProxyAgent, fetch } = requireExternal("undici") as typeof Undici;
            return { dispatcher: new ProxyAgent(proxy), fetch: fetch as typeof globalThis.fetch };
          }).pipe(Effect.catchDefect(() => Effect.undefined)),
          (transport) =>
            transport ? Effect.promise(() => transport.dispatcher.destroy()) : Effect.void,
        )
      : undefined;
    if (proxy && !proxyTransport) return yield* AcpRegistryDriver.create(input);
    const { probe } = yield* makeAntigravityUsageProbe({
      profileDirectory: null,
      authMethod: "oauth-personal",
      ...(proxyTransport ? { dispatcher: proxyTransport.dispatcher } : {}),
    });
    // Electron's bundled fetch and the npm Undici dispatcher have different versions.
    const usageProbe = proxyTransport
      ? probe.pipe(Effect.provideService(FetchHttpClient.Fetch, proxyTransport.fetch))
      : probe;
    return yield* AcpRegistryDriver.create(input).pipe(
      Effect.provideService(AcpRegistryUsageProbe, usageProbe),
    );
  }),
};

export type BuiltInDriversEnv =
  | AcpRegistryDriverEnv
  | AntigravityDriverEnv
  | ClaudeDriverEnv
  | CodexDriverEnv
  | CursorDriverEnv
  | FxDriverEnv
  | GrokDriverEnv
  | KiroDriverEnv
  | OpenCodeDriverEnv
  | PiDriverEnv
  | MuseDriverEnv;

export const BUILT_IN_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [
  CodexDriver,
  ClaudeDriver,
  CursorDriver,
  GrokDriver,
  FxDriver,
  localCustom ? localOpenCodeDriver : OpenCodeDriver,
  AntigravityDriver,
  KiroDriver,
  PiDriver,
  MuseDriver,
  localCustom ? localAgyDriver : AcpRegistryDriver,
];

export type BuiltInUsageReadersEnv =
  | ProviderUsageReaderEnv<typeof ClaudeDriver>
  | ProviderUsageReaderEnv<typeof CodexDriver>
  | ProviderUsageReaderEnv<typeof GrokDriver>
  | ProviderUsageReaderEnv<typeof OpenCodeDriver>
  | ProviderUsageReaderEnv<typeof AntigravityDriver>
  | ProviderUsageReaderEnv<typeof CursorDriver>
  | ProviderUsageReaderEnv<typeof PiDriver>
  | ProviderUsageReaderEnv<typeof MuseDriver>;

/** Order matters: aggregation keeps the first duplicate record. */
export const BUILT_IN_USAGE_DRIVERS: ReadonlyArray<
  AnyProviderDriver<BuiltInDriversEnv, BuiltInUsageReadersEnv>
> = [
  ClaudeDriver,
  CodexDriver,
  GrokDriver,
  PiDriver,
  OpenCodeDriver,
  MuseDriver,
  AntigravityDriver,
  CursorDriver,
];
