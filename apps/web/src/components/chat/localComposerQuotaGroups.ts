import type { ServerProvider, ServerProviderUsageWindow } from "@t3tools/contracts";
import { antigravityWindowLimitsModel } from "@t3tools/shared/usageLimits";

import { desktopText, isActiveLocaleZh } from "../../localCustomI18n";

export interface LocalComposerQuotaGroup {
  readonly id: string;
  readonly kind: "gpt" | "gemini" | "other";
  readonly label: string;
  readonly checkedAt?: string | undefined;
  readonly claudeWindows?: readonly ServerProviderUsageWindow[];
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
  const isZh = isActiveLocaleZh();
  const account =
    provider.displayName?.trim() ||
    (isLocalAgy(provider) ? desktopText(isZh, "Legacy CLI (agy)") : String(provider.instanceId));
  return {
    id: provider.instanceId,
    kind: "gemini",
    label: desktopText(isZh, "Gemini · {value}", account),
    checkedAt: provider.usageLimits?.checkedAt,
    windows: quotaWindows(provider, model, model === undefined),
  };
}

export function resolveLocalComposerQuotaGroups(
  providers: readonly ServerProvider[],
  selectedProvider: ServerProvider | null,
  model: string | null,
): LocalComposerQuotaGroup[] {
  const selectedCodex = selectedProvider?.driver === "codex" ? selectedProvider : null;
  const selectedWindows = selectedCodex ? quotaWindows(selectedCodex, model ?? undefined) : [];
  let gptProvider = selectedCodex;
  let gptWindows = selectedWindows;
  if (selectedWindows.length === 0) {
    for (const provider of providers) {
      if (provider.driver !== "codex") continue;
      const windows = quotaWindows(provider);
      if (!windows.length) continue;
      gptProvider = provider;
      gptWindows = provider === selectedCodex ? selectedWindows : windows;
      break;
    }
  }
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
      .map((provider) => {
        const limits = provider.usageLimits;
        // 新版 Claude 与 GPT 共用 3p 额度，旧版单独上报 Claude。
        const claudeWindows = limits?.unavailable
          ? []
          : (limits?.windows ?? [])
              .filter(({ id }) => id.startsWith("3p-") || id.startsWith("claude-"))
              .sort((a, b) => Number(a.kind === "weekly") - Number(b.kind === "weekly"));
        return { ...geminiGroup(provider), claudeWindows };
      }),
  ];
}
