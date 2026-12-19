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

export function useLocalLiveWorkFold() {
  return useLocalStorage("t3:local-custom:fold-live-work:v1", true, Schema.Boolean);
}

const replyStyles = Schema.Literals(["concise", "standard", "detailed"]);
export function useLocalReplyStyle() {
  return useLocalStorage("t3:local-custom:reply-style", "concise", replyStyles);
}

export function useLocalGreetingName() {
  return useLocalStorage("t3:local-custom:greeting-name", "", Schema.String);
}
