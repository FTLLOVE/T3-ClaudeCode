import { useMessages } from "gt-react";
import { hasFeatureFlag } from "@t3tools/client-runtime/state/server";
import { AuthEnvironmentMaintainScope } from "@t3tools/contracts";

import { usePrimaryCloudLinkState } from "~/cloud/cloudLinkState";
import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { LOCAL_CUSTOM_DESKTOP } from "~/localCustom";
import { desktopText, useIsZhLocale } from "~/localCustomI18n";
import { useClientSettings } from "../../hooks/useSettings";
import { isElectron } from "~/env";
import { isLocalEnvironmentDisabled } from "~/localEnvironment";
import { desktopWslStateAtom } from "~/state/desktopWslState";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { usePeerLinkHosts } from "~/state/peerLinks";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { isWslSettingsRowVisible } from "./ConnectionsSettings.logic";
import { isProviderSettingsEnvironmentAvailable } from "./ProviderSettingsPanel.logic";
import {
  filterAvailableSettingsSearchItems,
  getThreadAutoSettlementSearchAvailability,
} from "./settingsSearch";

// 已启用的共享或设备服务必须保留关闭入口。
export function useLocalLabVisibility() {
  const { environments } = useEnvironments();
  return {
    guests:
      !LOCAL_CUSTOM_DESKTOP ||
      environments.some((env) => env.serverConfig?.settings.guestSharingEnabled),
    devices:
      !LOCAL_CUSTOM_DESKTOP ||
      environments.some((env) => env.serverConfig?.settings.simlockDeviceHostsEnabled),
  };
}

/** Any environment whose server enables secret providers; gates the Secrets page, nav and search. */
export function useHasSecretProvidersEnvironment() {
  const { environments } = useEnvironments();
  return environments.some((environment) =>
    hasFeatureFlag(environment.serverConfig, "secretProviders"),
  );
}

export function useAvailableSettingsSearchItems() {
  const { environments } = useEnvironments();
  // Explicit booleans keep flags out of the filter cache so environment updates do not rebuild the list.
  const hasEnvironment =
    environments.some((environment) => environment.serverConfig !== null) === true;
  const hasProviderSettingsEnvironment =
    environments.some((environment) =>
      isProviderSettingsEnvironmentAvailable({
        connectionPhase: environment.connection.phase,
        hasServerConfig: environment.serverConfig !== null,
      }),
    ) === true;
  // Any machine that offers it; the row then shows for a settings scope where all selected ones do.
  const hasFastWorktreeCheckoutEnvironment =
    environments.some(
      (environment) =>
        environment.connection.phase === "connected" &&
        environment.serverConfig?.environment.capabilities.fastWorktreeCheckout === true,
    ) === true;
  const hasTextGeneratorsEnvironment =
    environments.some(
      (environment) =>
        environment.serverConfig !== null &&
        environment.serverConfig.managedPolicy?.limits?.providers?.allowedDrivers === undefined,
    ) === true;
  const hasSecretProvidersEnvironment = useHasSecretProvidersEnvironment();
  const hasThreadAutoSettlement =
    getThreadAutoSettlementSearchAvailability(environments).eligibleEnvironmentIds.length > 0;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const canMaintain = useEnvironmentScope(primaryEnvironmentId, AuthEnvironmentMaintainScope);
  const hasPeerLinkHost = usePeerLinkHosts().length > 0;
  const cloudLinkState = usePrimaryCloudLinkState().data;
  // Same fallback as the Connections row: older servers imply a tunnel from `linked`.
  const managedTunnelActive =
    cloudLinkState?.linkRevoked !== true &&
    (cloudLinkState?.managedTunnelActive ?? cloudLinkState?.linked ?? false) === true;
  const localEnvironmentDisabled = isLocalEnvironmentDisabled() === true;
  const canManageLocalBackend = !localEnvironmentDisabled && canMaintain;
  const desktopWsl = useEnvironmentQuery(
    isElectron && canManageLocalBackend ? desktopWslStateAtom : null,
    useMessages(),
  );
  const cloudPublicConfig = hasCloudPublicConfig() === true;
  const wslSettingsRowVisible =
    isWslSettingsRowVisible({ state: desktopWsl.data, error: desktopWsl.error }) === true;

  const labs = useLocalLabVisibility();
  const isZh = useIsZhLocale();
  const grouped = useClientSettings((settings) => settings.boringSidebarEnabled);
  const items = filterAvailableSettingsSearchItems({
    localEnvironmentDisabled,
    hasCloudPublicConfig: cloudPublicConfig,
    hasEnvironment,
    hasProviderSettingsEnvironment,
    canManageLocalBackend,
    isWslSettingsRowVisible: wslSettingsRowVisible,
    hasThreadAutoSettlement,
    managedTunnelActive,
    hasPeerLinkHost,
    hasFastWorktreeCheckoutEnvironment,
    hasTextGeneratorsEnvironment,
    hasPrimaryEnvironment: primaryEnvironmentId !== null,
    hasSecretProvidersEnvironment,
  });
  if (!LOCAL_CUSTOM_DESKTOP) return items;
  return items
    .filter(
      (item) =>
        item.to !== "/settings/snap-shot" &&
        item.id !== "mobile-app" &&
        item.id !== "welcome-page" &&
        (labs.guests || item.id !== "guest-links") &&
        (labs.devices || item.id !== "simlock-hosts") &&
        !(grouped && item.id === "working-shelf"),
    )
    .map((item) => {
      if (item.to === "/settings/about") return { ...item, to: "/settings/general" as const };
      if (!isZh) return item;
      if (item.id === "local-reply-style")
        return { ...item, title: desktopText(isZh, "Reply style") };
      if (item.id === "local-progress-dock")
        return { ...item, title: desktopText(isZh, "Composer progress bar") };
      if (item.id === "local-progress-sidebar")
        return { ...item, title: desktopText(isZh, "Right sidebar steps") };
      if (item.id === "local-step-count")
        return { ...item, title: desktopText(isZh, "Show step count") };
      return item;
    });
}
