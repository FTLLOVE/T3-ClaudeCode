import type { ServerProvider, ServerProviderUsageWindow } from "@t3tools/contracts";
import { antigravityWindowLimitsModel } from "@t3tools/shared/usageLimits";

import { isActiveLocaleZh } from "../../localCustomI18n";

export interface LocalComposerQuotaGroup {
  readonly id: string;
  readonly kind: "gpt" | "gemini" | "other";
  readonly label: string;
  readonly checkedAt?: string | undefined;
  readonly windows: readonly ServerProviderUsageWindow[];
}

function isLocalAgy(provider: ServerProvider) {
  return provider.driver === "acpRegistry" && provider.instanceId === "acpRegistry_agy";
}

function isAntigravity(provider: ServerProvider) {
  return provider.driver === "antigravity" || isLocalAgy(provider);
}

function modelSlug(model: string) {
  return model
    .slice(model.lastIndexOf("/") + 1)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");
}

function quotaWindows(provider: ServerProvider, model?: string, gemini = false) {
  const quotaModel = gemini && model === undefined ? "gemini" : modelSlug(model ?? "");
  return !provider.enabled || provider.usageLimits?.unavailable
    ? []
    : (provider.usageLimits?.windows ?? [])
        .filter((window) => {
          if (window.modelIds && (model === undefined || !window.modelIds.includes(model)))
            return false;
          if (
            window.providerIds &&
            (model === undefined || !window.providerIds.includes(model.split("/")[0] ?? ""))
          )
            return false;
          if (!isAntigravity(provider)) return true;
          if (!antigravityWindowLimitsModel(window, quotaModel)) return false;
          if (!/^(gemini|gpt|claude)(-|$)/.test(quotaModel)) return window.modelIds !== undefined;
          // Older reports meter Claude and GPT separately instead of reporting one shared bucket.
          const legacyFamily = window.id.match(/^(claude|gpt)-(quota|weekly)$/)?.[1];
          return legacyFamily === undefined || quotaModel.startsWith(`${legacyFamily}-`);
        })
        .sort(
          (left, right) =>
            Number(left.kind !== "session") - Number(right.kind !== "session") ||
            Number(left.kind !== "weekly") - Number(right.kind !== "weekly"),
        )
        .slice(0, 2);
}

function geminiGroup(provider: ServerProvider, model?: string): LocalComposerQuotaGroup {
  const account =
    provider.displayName?.trim() ||
    (isLocalAgy(provider)
      ? isActiveLocaleZh()
        ? "旧 CLI (agy)"
        : "Legacy CLI (agy)"
      : String(provider.instanceId));
  return {
    id: provider.instanceId,
    kind: "gemini",
    label: `Gemini · ${account}`,
    checkedAt: provider.usageLimits?.checkedAt,
    windows: quotaWindows(provider, model, model === undefined),
  };
}

export function resolveLocalComposerQuotaGroups(
  providers: readonly ServerProvider[],
  selectedProvider: ServerProvider | null,
  model: string | null,
): LocalComposerQuotaGroup[] {
  const codex = providers.filter((provider) => provider.driver === "codex");
  const gptProvider =
    (selectedProvider?.driver === "codex" &&
    quotaWindows(selectedProvider, model ?? undefined).length > 0
      ? selectedProvider
      : codex.find((provider) => quotaWindows(provider).length > 0)) ?? null;
  const gptWindows = gptProvider
    ? quotaWindows(
        gptProvider,
        gptProvider === selectedProvider ? (model ?? undefined) : undefined,
      )
    : [];
  const groups: LocalComposerQuotaGroup[] = [];
  if (gptWindows.length > 0) {
    groups.push({
      id: "codex",
      kind: "gpt",
      label: "GPT",
      checkedAt: gptProvider?.usageLimits?.checkedAt,
      windows: gptWindows,
    });
  }
  if (selectedProvider?.enabled && selectedProvider.driver !== "codex") {
    if (isAntigravity(selectedProvider)) {
      groups.push(geminiGroup(selectedProvider, model || undefined));
    } else {
      const windows = quotaWindows(selectedProvider, model ?? undefined);
      if (windows.length > 0) {
        groups.push({
          id: selectedProvider.instanceId,
          kind: "other",
          label: selectedProvider.displayName ?? selectedProvider.driver,
          checkedAt: selectedProvider.usageLimits?.checkedAt,
          windows,
        });
      }
    }
  }
  return groups;
}

export function resolveLocalThreadQuotaGroups(
  providers: readonly ServerProvider[],
  selectedProvider: ServerProvider | null,
  model: string | null,
): LocalComposerQuotaGroup[] {
  return [
    ...resolveLocalComposerQuotaGroups(
      providers,
      selectedProvider && !isAntigravity(selectedProvider) ? selectedProvider : null,
      model,
    ),
    ...providers
      .filter((provider) => provider.enabled && isAntigravity(provider))
      .toSorted((left, right) => Number(isLocalAgy(left)) - Number(isLocalAgy(right)))
      .map((provider) => geminiGroup(provider)),
  ];
}
