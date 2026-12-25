import { msg } from "gt-react";
import * as Schema from "effect/Schema";
import { isElectron } from "./env";
import { useLocalStorage } from "./hooks/useLocalStorage";

export const LOCAL_CUSTOM_DESKTOP = isElectron && import.meta.env.VITE_T3_LOCAL_CUSTOM === "1";
export const LOCAL_DESKTOP_ZOOM_CHANGE = "t3:local-desktop-zoom-change";

export function readLocalDesktopZoomFactor(): number {
  const zoom = LOCAL_CUSTOM_DESKTOP ? window.desktopBridge?.getWindowZoomFactor?.() : undefined;
  return typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

export function subscribeToLocalDesktopZoom(onChange: () => void): () => void {
  window.addEventListener(LOCAL_DESKTOP_ZOOM_CHANGE, onChange);
  return () => window.removeEventListener(LOCAL_DESKTOP_ZOOM_CHANGE, onChange);
}

export const transcriptViews = ["standard", "thinking", "verbose", "summary"] as const;
export type TranscriptView = (typeof transcriptViews)[number];
const storedView = Schema.Union([Schema.Boolean, Schema.Literals(transcriptViews)]);

export const transcriptViewLabels = {
  standard: msg("Normal", { $context: "transcript view" }),
  thinking: msg("Thinking", { $context: "transcript view showing reasoning" }),
  verbose: msg("Verbose", { $context: "transcript view" }),
  summary: msg("One-line summary"),
};

export function useLocalTranscriptView() {
  // 旧版在同一个键中用布尔值记录用户是否主动选择了单行摘要。
  const [value, setValue] = useLocalStorage(
    "t3:local-custom:fold-live-work:v1",
    "standard",
    storedView,
  );
  const view = typeof value === "boolean" ? (value ? "summary" : "standard") : value;
  return [view, setValue] as const;
}

export const DEFAULT_LOCAL_REPLY_STYLE = "concise";
const replyStyles = Schema.Literals(["concise", "standard", "detailed"]);
export function useLocalReplyStyle() {
  return useLocalStorage("t3:local-custom:reply-style", DEFAULT_LOCAL_REPLY_STYLE, replyStyles);
}

export const DEFAULT_LOCAL_SHOW_STEP_COUNT = false;
export function useLocalShowStepCount() {
  return useLocalStorage(
    "t3:local-custom:show-step-count",
    DEFAULT_LOCAL_SHOW_STEP_COUNT,
    Schema.Boolean,
  );
}

export function useLocalGreetingName() {
  return useLocalStorage("t3:local-custom:greeting-name", "", Schema.String);
}
