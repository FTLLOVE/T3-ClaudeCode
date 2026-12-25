// @effect-diagnostics-next-line nodeBuiltinImport:off -- ElectronShell bridges directly to Electron and macOS open(1) outside Effect platform services.
import * as NodeChildProcess from "node:child_process";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- ElectronShell checks local browser installation synchronously before launching.
import * as NodeFS from "node:fs";
import * as NodeURL from "node:url";
import { MAC_PERMISSION_SETTINGS_URLS } from "../permissions/MacPermission.ts";
import {
  isLocalEditorFileUrl,
  REMOTE_CAPABLE_EDITOR_IDS,
  remoteSchemeForEditor,
  type SystemSettingsPane,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as Electron from "electron";

// Remote editor deep links and local editor file links must reach the OS handler.
const SAFE_WEB_PROTOCOLS = new Set(["http:", "https:"]);
const REMOTE_EDITOR_PROTOCOLS = new Set(
  REMOTE_CAPABLE_EDITOR_IDS.flatMap((id) => {
    const scheme = remoteSchemeForEditor(id);
    return scheme === undefined ? [] : [`${scheme}:`];
  }),
);

// "Use T3 Code in another app" opens these apps (apps/web/src/components/mcp/mcpApps.ts). Match
// each exact link shape the wizard sends, never a whole scheme.
const isAppLaunchUrl = (url: URL) =>
  url.protocol === "grokbot:" &&
  url.host === "app" &&
  url.pathname === "/v1/prompt" &&
  url.username.length === 0 &&
  url.password.length === 0 &&
  url.hash.length === 0 &&
  [...url.searchParams.keys()].join() === "text";

// Zed embeds [user@]host in the path; reject passwords and ports there.
const ZED_SSH_PATHNAME = /^\/(?:[^/@:]+@)?[^/@:]+\/.*$/;

const isRemoteEditorUrl = (url: URL) =>
  REMOTE_EDITOR_PROTOCOLS.has(url.protocol) &&
  url.username.length === 0 &&
  url.password.length === 0 &&
  (url.protocol === "zed:"
    ? url.host === "ssh" && ZED_SSH_PATHNAME.test(url.pathname)
    : url.protocol === "jetbrains:"
      ? url.host === "gateway" &&
        url.pathname === "/ssh/environment" &&
        (url.searchParams.get("h") ?? "").length > 0
      : url.host === "vscode-remote" &&
        url.pathname.startsWith("/ssh-remote+") &&
        url.pathname.length > "/ssh-remote+".length);

const isLocalHtmlFileUrl = (url: URL) => {
  if (
    url.protocol !== "file:" ||
    (url.hostname !== "" && url.hostname !== "localhost") ||
    url.username.length > 0 ||
    url.password.length > 0
  ) {
    return false;
  }
  try {
    return /\.html?$/i.test(decodeURIComponent(url.pathname));
  } catch {
    return false;
  }
};

export function parseSafeExternalUrl(rawUrl: unknown): Option.Option<string> {
  if (typeof rawUrl !== "string") {
    return Option.none();
  }

  try {
    const url = new URL(rawUrl);
    return SAFE_WEB_PROTOCOLS.has(url.protocol) ||
      isLocalHtmlFileUrl(url) ||
      isAppLaunchUrl(url) ||
      isRemoteEditorUrl(url) ||
      isLocalEditorFileUrl(url)
      ? Option.some(url.href)
      : Option.none();
  } catch {
    return Option.none();
  }
}

export class ElectronShell extends Context.Service<
  ElectronShell,
  {
    readonly openExternal: (rawUrl: unknown) => Effect.Effect<boolean>;
    readonly openSystemSettings: (pane: SystemSettingsPane) => Effect.Effect<boolean>;
    readonly copyText: (text: string) => Effect.Effect<void>;
  }
>()("@t3tools/desktop/electron/ElectronShell") {}

const EGO_LITE_APP_PATH = "/Applications/ego lite.app";
const EGO_LITE_BUNDLE_ID = "com.citrolabs.ego.lite";

function openExternalUrl(externalUrl: string): Promise<boolean> {
  const isBrowserUrl = /^(?:https?|file):/i.test(externalUrl);
  if (
    isBrowserUrl &&
    // oxlint-disable-next-line t3code/no-global-process-runtime -- Electron main shell delegates to macOS open(1) directly.
    process.platform === "darwin" &&
    !process.env.VITEST &&
    NodeFS.existsSync(EGO_LITE_APP_PATH)
  ) {
    let openTarget = externalUrl;
    if (/^file:/i.test(externalUrl)) {
      try {
        const parsed = new URL(externalUrl);
        if (!parsed.search && !parsed.hash) {
          openTarget = NodeURL.fileURLToPath(parsed);
        }
      } catch {
        // Keep the original file URL when POSIX conversion is not applicable.
      }
    }
    return new Promise((resolve) => {
      NodeChildProcess.execFile(
        "/usr/bin/open",
        ["-b", EGO_LITE_BUNDLE_ID, openTarget],
        (error) => {
          if (!error) {
            resolve(true);
            return;
          }
          void Electron.shell.openExternal(externalUrl).then(
            () => resolve(true),
            () => resolve(false),
          );
        },
      );
    });
  }
  return Electron.shell.openExternal(externalUrl).then(
    () => true,
    () => false,
  );
}

/** @public */
export const make = ElectronShell.of({
  openExternal: Effect.fn("ElectronShell.openExternal")(function (rawUrl) {
    return Option.match(parseSafeExternalUrl(rawUrl), {
      onNone: () => Effect.succeed(false),
      onSome: (externalUrl) => Effect.promise(() => openExternalUrl(externalUrl)),
    });
  }),
  openSystemSettings: Effect.fn("ElectronShell.openSystemSettings")(function (pane) {
    return Effect.promise(() =>
      Electron.shell.openExternal(MAC_PERMISSION_SETTINGS_URLS[pane]).then(
        () => true,
        () => false,
      ),
    );
  }),
  copyText: Effect.fn("ElectronShell.copyText")(function (text) {
    return Effect.promise(() => Electron.clipboard.writeText(text).catch(() => undefined));
  }),
});

export const layer = Layer.succeed(ElectronShell, make);
