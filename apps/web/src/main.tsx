import React from "react";
import ReactDOM from "react-dom/client";

import "@fontsource-variable/inter";
import "./index.css";

import { hasCloudPublicConfig } from "./cloud/publicConfig";
import { isElectron } from "./env";
import {
  LOCAL_CUSTOM_DESKTOP,
  LOCAL_DESKTOP_ZOOM_CHANGE,
  readLocalDesktopZoomFactor,
} from "./localCustom";
import { startAppServices } from "./appInit";
import { AppRoot } from "./AppRoot";
import { whenLocaleReady } from "./i18n/runtime";
import { reloadOnceForChunkLoadError } from "./lib/chunkReloadGuard";

document.documentElement.toggleAttribute("data-local-custom-desktop", LOCAL_CUSTOM_DESKTOP);

if (LOCAL_CUSTOM_DESKTOP) {
  let lastZoomValue = "";
  let zoomRafId: number | null = null;
  let stopDprWatch: (() => void) | null = null;

  const syncLocalWindowZoom = () => {
    const nextValue = String(readLocalDesktopZoomFactor());
    if (nextValue !== lastZoomValue) {
      lastZoomValue = nextValue;
      document.documentElement.style.setProperty("--local-window-zoom", nextValue);
      window.dispatchEvent(new Event(LOCAL_DESKTOP_ZOOM_CHANGE));
    }
  };

  const scheduleLocalWindowZoomSync = () => {
    syncLocalWindowZoom();
    if (zoomRafId !== null) {
      window.cancelAnimationFrame(zoomRafId);
    }
    zoomRafId = window.requestAnimationFrame(() => {
      zoomRafId = null;
      syncLocalWindowZoom();
    });
  };

  const watchDevicePixelRatio = () => {
    stopDprWatch?.();
    stopDprWatch = null;
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    const onChange = () => {
      scheduleLocalWindowZoomSync();
      watchDevicePixelRatio();
    };
    query.addEventListener("change", onChange, { once: true });
    stopDprWatch = () => query.removeEventListener("change", onChange);
  };

  scheduleLocalWindowZoomSync();
  watchDevicePixelRatio();
  window.addEventListener("resize", scheduleLocalWindowZoomSync);
  window.visualViewport?.addEventListener("resize", scheduleLocalWindowZoomSync);
}

const router = startAppServices();

const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;

let reloadScheduled = false;
window.addEventListener("vite:preloadError", (event) => {
  if (reloadOnceForChunkLoadError()) {
    reloadScheduled = true;
    event.preventDefault();
  }
});

const app = <AppRoot router={router} />;

// Split by runtime to keep Clerk out of local startup and clerk-js out of browser builds.
const managedAuthShellModule =
  clerkPublishableKey && hasCloudPublicConfig()
    ? isElectron
      ? import("./components/clerk/ElectronManagedAuthShell")
      : import("./components/clerk/BrowserManagedAuthShell")
    : null;

export const startup = Promise.all([
  managedAuthShellModule?.then((module) => module.default) ?? null,
  // Chained so settings have usually hydrated; English resolves without a chunk load.
  router.load().then(whenLocaleReady),
])
  .then(([ManagedAuthShell]) => {
    // Route chunk failures resolve router.load() and surface later through the error boundary.
    if (reloadScheduled) return;
    ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
      <React.StrictMode>
        {ManagedAuthShell && clerkPublishableKey ? (
          <ManagedAuthShell publishableKey={clerkPublishableKey}>{app}</ManagedAuthShell>
        ) : (
          app
        )}
      </React.StrictMode>,
    );
  })
  .catch((error: unknown) => {
    if (reloadScheduled) return;
    throw error;
  });
