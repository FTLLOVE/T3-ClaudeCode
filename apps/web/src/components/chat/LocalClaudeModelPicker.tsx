import {
  ANTIGRAVITY_DEFAULT_MODEL,
  ProviderDriverKind,
  type EnvironmentId,
  type ProviderInstanceId,
  type ProviderOptionDescriptor,
  type RuntimeMode,
} from "@t3tools/contracts";
import { rankModelPickerSearch } from "@t3tools/client-runtime/model-search";
import {
  isReasoningControl,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import { useGT } from "gt-react";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  LayoutGridIcon,
  RotateCcwIcon,
  SearchIcon,
  StarIcon,
  XIcon,
} from "lucide-react";
import {
  memo,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  useEnvironmentModelPreferences,
  useToggleEnvironmentModelFavorite,
} from "~/hooks/useSettings";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn } from "~/lib/utils";
import { providerModelKey } from "../../modelOrdering";
import {
  isProviderInstancePickerReady,
  isProviderInstancePickerVisible,
  shouldShowInstanceBadge,
  type ProviderInstanceEntry,
} from "../../providerInstances";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { Menu, MenuPopup, MenuTrigger } from "../ui/menu";
import { renderClosingPositioner } from "../ui/closing-positioner";
import { Popover, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerControl, type ComposerControlSize } from "./ComposerControl";
import { ComposerPermissionsSection, type RuntimeModeOption } from "./ComposerFooterControls";
import {
  composerFloatingLayerProps,
  focusCheckedPermission,
  useComposerMenuProps,
} from "./composerEventScope";
import { FastBolt } from "./EffortGlyph";
import { formatCcSwitchRate } from "./LocalCcSwitchStatsView";
import { resolveModelPickerSelectedModel } from "./ModelPickerContent";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import {
  getDisplayModelName,
  getTriggerDisplayModelName,
  type ModelEsque,
} from "./providerIconUtils";
import { retainedModelWhileProviderLocked } from "./ProviderModelPicker.logic";
import { type TraitsSelectionInput, useTraitsSelection } from "./TraitsPicker";
import { findCachedCcSwitchModelStat } from "./useLocalCcSwitchMetrics";

type SelectDescriptor = Extract<ProviderOptionDescriptor, { type: "select" }>;
type BooleanDescriptor = Extract<ProviderOptionDescriptor, { type: "boolean" }>;

interface FlatModelItem {
  readonly key: string;
  readonly favKey: string;
  readonly slug: string;
  readonly name: string;
  readonly displayName: string;
  readonly shortName?: string;
  readonly subProvider?: string;
  readonly instanceId: ProviderInstanceId;
  readonly driverKind: ProviderDriverKind;
  readonly instanceDisplayName: string;
  readonly showInstanceBadge: boolean;
  readonly instanceAccentColor?: string;
  readonly acpRegistryAgentId?: string;
  readonly acpRegistryIconUrl?: string;
  readonly continuationGroupKey?: string;
  readonly isUnavailable?: boolean;
  readonly isLegacy?: boolean;
  readonly disabledReason: string | null;
}

const ROW_BASE_CLASS =
  "flex min-h-[35px] w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1 text-left text-[13.5px] text-foreground outline-none transition-colors duration-100 hover:bg-[#E4E4E5] focus-visible:bg-[#E4E4E5] dark:hover:bg-[#363637] dark:focus-visible:bg-[#363637] disabled:cursor-not-allowed disabled:opacity-45";

const ROW_ACTIVE_CLASS = "bg-[#D8D8D9]/70 dark:bg-[#464646]/70";

const POPOVER_SURFACE_CLASS =
  "rounded-[12px] border border-[#E4E4E4] bg-white text-foreground shadow-[0_8px_28px_rgba(0,0,0,0.1)] dark:border-[#3C3C3C] dark:bg-[#2A2A2A] dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)]";

const CHECK_ICON_CLASS = "size-4 shrink-0 text-[#2563EB] dark:text-[#60A5FA]";

const PROVIDER_FILTER_CLASS =
  "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-[#E4E4E5] hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring aria-pressed:bg-[#D8D8D9] aria-pressed:text-foreground dark:hover:bg-[#363637] dark:aria-pressed:bg-[#464646]";

const SUBMENU_POSITION_CLASS =
  "absolute right-full bottom-0 z-40 mr-1.5 max-w-[calc(100vw-316px)] after:pointer-events-auto after:absolute after:top-0 after:-right-2 after:h-full after:w-2.5 after:content-[''] max-md:inset-x-0 max-md:mr-0 max-md:w-full max-md:max-w-none max-md:after:hidden";

function splitLocalTraits(
  selects: ReadonlyArray<SelectDescriptor>,
  toggles: ReadonlyArray<BooleanDescriptor>,
) {
  const speedSelect = selects.find((d) => d.id === "serviceTier") ?? null;
  const fastToggle = toggles.find((d) => d.id === "fastMode") ?? null;
  const remainingSelects = selects.filter((d) => d !== speedSelect);
  const remainingToggles = toggles.filter((d) => d !== fastToggle);
  const effortSelect = remainingSelects.find((d) => isReasoningControl(d)) ?? null;
  const effortToggle =
    effortSelect === null ? (remainingToggles.find((d) => isReasoningControl(d)) ?? null) : null;
  const otherSelects = remainingSelects.filter((d) => d !== effortSelect);
  const otherToggles = remainingToggles.filter((d) => d !== effortToggle);
  return {
    effortSelect,
    effortToggle,
    speedSelect,
    fastToggle,
    otherSelects,
    otherToggles,
  };
}

function CompactPermissionsFooter(props: {
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const current = props.runtimeModeOptions.find((option) => option.mode === props.runtimeMode);
  if (!current) return null;
  const CurrentIcon = current?.icon;

  return (
    <div className="mt-1 flex items-center gap-1.5 border-t border-black/[0.07] px-1 pt-1.5 dark:border-white/[0.08]">
      {current && CurrentIcon ? (
        <Menu
          onOpenChangeComplete={(open) => {
            if (open) focusCheckedPermission(triggerRef.current);
          }}
        >
          <MenuTrigger
            render={
              <button
                ref={triggerRef}
                type="button"
                data-composer-permissions-trigger
                aria-label={gt("Permissions: {mode}", { mode: current.label })}
                className="ms-auto flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-2 text-xs text-muted-foreground outline-none transition-colors hover:bg-[#E4E4E5] hover:text-foreground data-popup-open:bg-[#D8D8D9] data-popup-open:text-foreground dark:hover:bg-[#363637] dark:data-popup-open:bg-[#464646]"
              />
            }
          >
            <CurrentIcon aria-hidden="true" className="size-3.5" />
            <span>{current.label}</span>
            <ChevronUpIcon aria-hidden="true" className="size-3" />
          </MenuTrigger>
          <MenuPopup side="top" align="end" {...composerFloatingLayerProps}>
            <ComposerPermissionsSection
              runtimeMode={props.runtimeMode}
              runtimeModeOptions={props.runtimeModeOptions}
              onRuntimeModeChange={props.onRuntimeModeChange}
            />
          </MenuPopup>
        </Menu>
      ) : null}
    </div>
  );
}

function EffortSubmenuContent(props: {
  traitsInput: TraitsSelectionInput;
}) {
  const gt = useGT();
  const traits = useTraitsSelection(props.traitsInput);
  const { effortSelect, effortToggle, speedSelect, fastToggle, otherSelects, otherToggles } =
    splitLocalTraits(traits.selectDescriptors, traits.booleanDescriptors);

  const effortChoices = effortSelect ? selectableProviderOptionChoices(effortSelect) : [];
  const currentEffortValue = effortSelect ? traits.selectValue(effortSelect) : "";
  const defaultEffort = effortChoices.find((option) => option.isDefault);
  const effortIndex = Math.max(
    0,
    effortChoices.findIndex((option) => option.id === currentEffortValue),
  );
  const effortMax = Math.max(0, effortChoices.length - 1);
  const effortRatio = effortMax > 0 ? effortIndex / effortMax : 0;
  const effortSliderStyle = {
    "--effort-slider-fill": `calc(${effortRatio * 100}% + ${0.625 - effortRatio * 1.25}rem)`,
  } as CSSProperties;
  const effortHelp = gt(
    "Higher effort means more thorough responses, but takes longer and uses your limits faster.",
  );

  return (
    <div className="flex flex-col gap-0.5 p-1.5">
      {effortSelect && effortChoices.length > 0 ? (
        <div className="flex flex-col gap-1 px-2.5 py-1">
          <div className="relative flex min-h-7 items-center justify-center px-7">
            <span className="truncate text-sm font-medium text-foreground">
              {traits.currentLabel(effortSelect) ?? effortChoices[effortIndex]?.label}
            </span>
            {defaultEffort ? (
              <button
                type="button"
                aria-label={gt("Reset to default")}
                title={gt("Reset to default")}
                disabled={traits.ultrathinkInBodyText || defaultEffort.id === currentEffortValue}
                onClick={() => traits.changeSelect(effortSelect, defaultEffort.id)}
                className="absolute end-0 grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-45"
              >
                <RotateCcwIcon aria-hidden="true" className="size-3.5" />
              </button>
            ) : null}
          </div>
          <div className="relative flex items-center" dir="ltr" style={effortSliderStyle}>
            <div
              aria-hidden="true"
              className="effort-slider-rail pointer-events-none absolute inset-x-0 h-4 rounded-full"
            >
              <div className="absolute inset-x-2.5 top-1/2">
                {effortChoices.map((option, index) => (
                  <span
                    key={option.id}
                    style={{ left: `${(index * 100) / Math.max(1, effortMax)}%` }}
                    className={cn(
                      "absolute size-1.5 -translate-1/2 rounded-full",
                      index <= effortIndex ? "bg-primary-foreground/65" : "bg-muted-foreground/65",
                    )}
                  />
                ))}
              </div>
            </div>
            <input
              aria-label={effortSelect.label}
              aria-description={effortHelp}
              aria-valuetext={traits.currentLabel(effortSelect) ?? effortChoices[effortIndex]?.label}
              className="settings-slider effort-slider relative w-full disabled:cursor-not-allowed"
              disabled={traits.ultrathinkInBodyText || effortMax === 0}
              min={0}
              max={effortMax}
              step={1}
              title={effortHelp}
              type="range"
              value={effortIndex}
              onChange={(event) => {
                const option = effortChoices[event.currentTarget.valueAsNumber];
                if (option) traits.changeSelect(effortSelect, option.id);
              }}
            />
          </div>
        </div>
      ) : effortToggle ? (
        <button
          type="button"
          role="switch"
          aria-checked={effortToggle.currentValue === true}
          title={effortHelp}
          onClick={() => traits.changeBoolean(effortToggle.id, effortToggle.currentValue !== true)}
          className={cn(ROW_BASE_CLASS, effortToggle.currentValue === true && ROW_ACTIVE_CLASS)}
        >
          <span className="min-w-0 flex-1 truncate">{effortToggle.label}</span>
          {effortToggle.currentValue === true ? (
            <CheckIcon className={CHECK_ICON_CLASS} aria-hidden="true" />
          ) : null}
        </button>
      ) : null}

      {speedSelect || fastToggle ? (
        <>
          <div className="my-1 h-px bg-black/[0.07] dark:bg-white/[0.08]" />
          {speedSelect ? (
            <div role="radiogroup" aria-label={speedSelect.label} className="flex flex-col gap-0.5">
              {selectableProviderOptionChoices(speedSelect).map((option) => {
                const selected = option.id === traits.selectValue(speedSelect);
                const isFast =
                  option.label.toLowerCase().includes("fast") ||
                  option.id.toLowerCase().includes("fast");
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => traits.changeSelect(speedSelect, option.id)}
                    className={cn(ROW_BASE_CLASS, selected && ROW_ACTIVE_CLASS)}
                  >
                    {isFast ? <FastBolt ultra={option.label === "Ultrafast"} /> : null}
                    <span className="truncate">{option.label}</span>
                    <span className="ms-auto flex shrink-0 items-center">
                      {selected ? (
                        <CheckIcon className={CHECK_ICON_CLASS} aria-hidden="true" />
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : fastToggle ? (
            <button
              type="button"
              role="switch"
              aria-checked={fastToggle.currentValue === true}
              onClick={() => traits.changeBoolean(fastToggle.id, fastToggle.currentValue !== true)}
              className={cn(ROW_BASE_CLASS, fastToggle.currentValue === true && ROW_ACTIVE_CLASS)}
            >
              <FastBolt ultra={false} />
              <span className="truncate">{gt("Fast")}</span>
              <span className="ms-auto flex shrink-0 items-center">
                {fastToggle.currentValue === true ? (
                  <CheckIcon className={CHECK_ICON_CLASS} aria-hidden="true" />
                ) : null}
              </span>
            </button>
          ) : null}
        </>
      ) : null}

      {otherSelects.length > 0 || otherToggles.length > 0 ? (
        <>
          <div className="my-1 h-px bg-black/[0.07] dark:bg-white/[0.08]" />
          {otherSelects.map((descriptor) => {
            const choices = selectableProviderOptionChoices(descriptor);
            const currentVal = traits.selectValue(descriptor);
            return (
              <div key={descriptor.id} className="flex flex-col gap-0.5">
                <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-medium text-muted-foreground">
                  {descriptor.label}
                </div>
                {choices.map((option) => {
                  const selected = option.id === currentVal;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => traits.changeSelect(descriptor, option.id)}
                      className={cn(ROW_BASE_CLASS, selected && ROW_ACTIVE_CLASS)}
                    >
                      <span className="min-w-0 flex-1 truncate">{option.label}</span>
                      {selected ? (
                        <CheckIcon className={CHECK_ICON_CLASS} aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {otherToggles.map((descriptor) => {
            const checked = descriptor.currentValue === true;
            return (
              <button
                key={descriptor.id}
                type="button"
                role="switch"
                aria-checked={checked}
                onClick={() => traits.changeBoolean(descriptor.id, !checked)}
                className={cn(ROW_BASE_CLASS, checked && ROW_ACTIVE_CLASS)}
              >
                <span className="min-w-0 flex-1 truncate">{descriptor.label}</span>
                {checked ? <CheckIcon className={CHECK_ICON_CLASS} aria-hidden="true" /> : null}
              </button>
            );
          })}
        </>
      ) : null}
    </div>
  );
}

function useEffortSummary(traitsInput: TraitsSelectionInput | null) {
  const dummyInput: TraitsSelectionInput = traitsInput ?? {
    provider: ProviderDriverKind.make("claudeAgent"),
    models: [],
    model: "",
    onModelOptionsChange: () => {},
  };
  const traits = useTraitsSelection(dummyInput);
  if (!traitsInput || !traits.hasAnyControls || traits.modelIsUnavailable) {
    return {
      hasEffortSection: false,
      effortLabel: null as string | null,
    };
  }
  const {
    effortSelect,
    effortToggle,
    speedSelect,
    fastToggle,
    otherSelects,
    otherToggles,
  } = splitLocalTraits(traits.selectDescriptors, traits.booleanDescriptors);

  const hasEffortSection = Boolean(
    effortSelect ||
    effortToggle ||
    speedSelect ||
    fastToggle ||
    otherSelects.length > 0 ||
    otherToggles.length > 0,
  );
  const effortLabel = effortSelect
    ? (traits.currentLabel(effortSelect) ?? traits.selectValue(effortSelect) ?? null)
    : effortToggle
      ? effortToggle.currentValue === true
        ? "On"
        : "Off"
      : speedSelect
        ? (traits.currentLabel(speedSelect) ?? null)
        : fastToggle
          ? fastToggle.currentValue === true
            ? "Fast"
            : "Standard"
          : null;

  return {
    hasEffortSection,
    effortLabel,
  };
}

export const LocalClaudeModelPicker = memo(function LocalClaudeModelPicker(props: {
  environmentId: EnvironmentId | null;
  activeInstanceId: ProviderInstanceId;
  model: string;
  lockedProvider: ProviderDriverKind | null;
  lockedContinuationGroupKey?: string | null;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>;
  traitsInput: TraitsSelectionInput | null;
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
  size?: ComposerControlSize;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onInstanceModelChange: (instanceId: ProviderInstanceId, model: string) => void;
  getModelDisabledReason?: (instanceId: ProviderInstanceId, model: string) => string | null;
  triggerSuffix?: ReactNode;
  triggerDetail?: string | null;
  triggerShortcuts?: string;
  activeProviderIconClassName?: string;
  instanceIndicatorBackground?: string;
}) {
  const gt = useGT();
  const composerMenuProps = useComposerMenuProps();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = props.open ?? uncontrolledOpen;
  const setIsOpen = (next: boolean) => {
    props.onOpenChange?.(next);
    if (props.open === undefined) {
      setUncontrolledOpen(next);
    }
  };

  const [searchQuery, setSearchQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [activeSubmenu, setActiveSubmenu] = useState<"effort" | "models" | "configure" | null>(null);
  const stackSubmenus = useMediaQuery("max-md");
  const effortTriggerRef = useRef<HTMLButtonElement>(null);
  const effortPanelRef = useRef<HTMLDivElement>(null);
  const moreModelsTriggerRef = useRef<HTMLButtonElement>(null);
  const [providerFilter, setProviderFilter] = useState<"all" | ProviderInstanceId>("all");
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Reset transient menu state when closed
  useEffect(() => {
    if (!isOpen) {
      setSearchQuery("");
      setActiveSubmenu(null);
      setHighlightedIndex(0);
    }
  }, [isOpen]);

  const { favorites } = useEnvironmentModelPreferences(props.environmentId);
  const toggleFavorite = useToggleEnvironmentModelFavorite(props.environmentId);
  const favoriteSet = useMemo(
    () => new Set(favorites.map((fav) => providerModelKey(fav.provider, fav.model))),
    [favorites],
  );

  const activeEntry =
    props.instanceEntries.find((entry) => entry.instanceId === props.activeInstanceId) ?? null;
  const selectedInstanceOptions = props.modelOptionsByInstance.get(props.activeInstanceId) ?? [];
  const selectedModel =
    resolveModelPickerSelectedModel({
      driverKind: activeEntry?.driverKind,
      model: props.model,
      options: selectedInstanceOptions,
    }) ??
    retainedModelWhileProviderLocked(activeEntry, props.model) ??
    (activeEntry?.driverKind === "opencode" || activeEntry?.driverKind === "antigravity"
      ? undefined
      : selectedInstanceOptions[0]);

  const activeModelSlug =
    selectedModel?.slug ?? (props.model === ANTIGRAVITY_DEFAULT_MODEL ? "" : props.model);
  const activeKey = `${props.activeInstanceId}::${activeModelSlug}`;

  const triggerTitle = selectedModel
    ? getTriggerDisplayModelName(selectedModel, activeEntry?.driverKind)
    : props.model === ANTIGRAVITY_DEFAULT_MODEL
      ? gt("Choose model")
      : props.model || gt("Choose model");

  const activeDisplayName = selectedModel
    ? getDisplayModelName(selectedModel)
    : triggerTitle;

  const showInstanceBadge =
    activeEntry !== null && shouldShowInstanceBadge(activeEntry, props.instanceEntries);

  const visibleEntries = useMemo(() => {
    return props.instanceEntries.filter((entry) => {
      if (!isProviderInstancePickerVisible(entry)) return false;
      if (props.lockedProvider && entry.driverKind !== props.lockedProvider) return false;
      if (
        props.lockedContinuationGroupKey &&
        entry.continuationGroupKey &&
        entry.continuationGroupKey !== props.lockedContinuationGroupKey
      ) {
        return false;
      }
      return true;
    });
  }, [props.instanceEntries, props.lockedProvider, props.lockedContinuationGroupKey]);

  const allModels = useMemo<ReadonlyArray<FlatModelItem>>(() => {
    const items: FlatModelItem[] = [];
    for (const entry of visibleEntries) {
      const options = props.modelOptionsByInstance.get(entry.instanceId) ?? [];
      const showInstanceBadge = shouldShowInstanceBadge(entry, props.instanceEntries);
      for (const option of options) {
        if (entry.driverKind === "antigravity" && option.slug === ANTIGRAVITY_DEFAULT_MODEL) {
          continue;
        }
        if (!isProviderInstancePickerReady(entry)) {
          const isCurrentUnavailable =
            entry.instanceId === props.activeInstanceId &&
            option.slug === props.model &&
            option.isUnavailable === true;
          if (!isCurrentUnavailable) continue;
        }
        const disabledReason =
          props.getModelDisabledReason?.(entry.instanceId, option.slug) ?? null;
        items.push({
          key: `${entry.instanceId}::${option.slug}`,
          favKey: providerModelKey(entry.instanceId, option.slug),
          slug: option.slug,
          name: option.name,
          displayName: getDisplayModelName(option),
          ...(option.shortName ? { shortName: option.shortName } : {}),
          ...(option.subProvider ? { subProvider: option.subProvider } : {}),
          instanceId: entry.instanceId,
          driverKind: entry.driverKind,
          instanceDisplayName: entry.displayName,
          showInstanceBadge,
          ...(entry.accentColor ? { instanceAccentColor: entry.accentColor } : {}),
          ...(entry.acpRegistryAgentId ? { acpRegistryAgentId: entry.acpRegistryAgentId } : {}),
          ...(entry.acpRegistryIconUrl ? { acpRegistryIconUrl: entry.acpRegistryIconUrl } : {}),
          ...(entry.continuationGroupKey
            ? { continuationGroupKey: entry.continuationGroupKey }
            : {}),
          ...(option.isUnavailable !== undefined ? { isUnavailable: option.isUnavailable } : {}),
          ...(option.isLegacy !== undefined ? { isLegacy: option.isLegacy } : {}),
          disabledReason,
        });
      }
    }
    return items;
  }, [
    visibleEntries,
    props.instanceEntries,
    props.modelOptionsByInstance,
    props.activeInstanceId,
    props.model,
    props.getModelDisabledReason,
  ]);

  const trimmedQuery = searchQuery.trim();
  const searchResults = useMemo(() => {
    if (!trimmedQuery) return [];
    return rankModelPickerSearch(allModels, trimmedQuery, (item) => ({
      slug: item.slug,
      name: item.name,
      ...(item.shortName ? { shortName: item.shortName } : {}),
      ...(item.subProvider ? { subProvider: item.subProvider } : {}),
      driverKind: item.driverKind,
      providerDisplayName: item.instanceDisplayName,
      isFavorite: favoriteSet.has(item.favKey),
    }));
  }, [allModels, trimmedQuery, favoriteSet]);

  const favoriteModels = useMemo(() => {
    return allModels
      .filter((item) => favoriteSet.has(item.favKey) && item.key !== activeKey)
      .slice(0, 6);
  }, [allModels, favoriteSet, activeKey]);

  const filteredMoreModels = useMemo(() => {
    if (providerFilter === "all") return allModels;
    return allModels.filter((item) => item.instanceId === providerFilter);
  }, [allModels, providerFilter]);

  const { hasEffortSection, effortLabel } = useEffortSummary(props.traitsInput);
  const configuringModel = activeSubmenu === "configure" && hasEffortSection;
  const showEffortSubmenu = activeSubmenu === "effort" || configuringModel;

  useEffect(() => {
    if (!isOpen || activeSubmenu !== "configure") return;
    if (!hasEffortSection) {
      searchInputRef.current?.focus();
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const panel = effortPanelRef.current;
      const slider = panel?.querySelector<HTMLInputElement>('input[type="range"]:not(:disabled)');
      (slider ?? panel)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeKey, activeSubmenu, hasEffortSection, isOpen]);

  const activeStat = activeModelSlug ? findCachedCcSwitchModelStat(activeModelSlug) : null;
  const activeSpeedText =
    activeStat?.tokensPerSecond != null ? formatCcSwitchRate(activeStat.tokensPerSecond) : null;
  const activeSubtitle = [activeEntry?.displayName, activeSpeedText].filter(Boolean).join(" · ");

  const handleSelectModel = (item: FlatModelItem) => {
    if (item.disabledReason) return;
    props.onInstanceModelChange(item.instanceId, item.slug);
    setSearchQuery("");
    setHighlightedIndex(0);
    setActiveSubmenu("configure");
  };

  const handleSubmenuHover = (submenu: "effort" | "models" | null) => {
    if (!configuringModel) setActiveSubmenu(submenu);
  };

  const closeStackedSubmenu = () => {
    const trigger = showEffortSubmenu ? effortTriggerRef : moreModelsTriggerRef;
    setActiveSubmenu(null);
    trigger.current?.focus();
  };

  const submenuBack = stackSubmenus ? (
    <button type="button" onClick={closeStackedSubmenu} className={ROW_BASE_CLASS}>
      <ChevronLeftIcon className="size-4 shrink-0" aria-hidden="true" />
      {gt("Back")}
    </button>
  ) : null;

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (searchQuery) {
        event.preventDefault();
        event.stopPropagation();
        setSearchQuery("");
        setHighlightedIndex(0);
      }
      return;
    }
    if (!trimmedQuery || searchResults.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % searchResults.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + searchResults.length) % searchResults.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = searchResults[highlightedIndex] ?? searchResults[0];
      if (target) handleSelectModel(target);
    }
  };

  const renderModelRow = (
    item: FlatModelItem,
    options: { showProviderIcon: boolean; highlighted?: boolean },
  ) => {
    const isActive = item.key === activeKey;
    const isFav = favoriteSet.has(item.favKey);
    return (
      <div
        key={item.key}
        className={cn(
          "group/model-row flex min-h-[35px] w-full items-center gap-1 rounded-[8px] px-1 transition-colors duration-100",
          isActive && ROW_ACTIVE_CLASS,
          options.highlighted
            ? "bg-[#E4E4E5] dark:bg-[#363637]"
            : "hover:bg-[#E4E4E5] dark:hover:bg-[#363637]",
          item.disabledReason && "opacity-45",
        )}
      >
        <button
          type="button"
          disabled={Boolean(item.disabledReason)}
          title={item.disabledReason ?? item.name}
          onClick={() => handleSelectModel(item)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-1.5 py-1 text-left text-[13.5px] text-foreground outline-none disabled:cursor-not-allowed"
        >
          {options.showProviderIcon ? (
            <ProviderInstanceIcon
              instanceId={item.instanceId}
              driverKind={item.driverKind}
              displayName={item.instanceDisplayName}
              accentColor={item.instanceAccentColor}
              acpRegistryAgentId={item.acpRegistryAgentId}
              acpRegistryIconUrl={item.acpRegistryIconUrl}
              showBadge={item.showInstanceBadge}
              size="compact"
              className="shrink-0"
            />
          ) : null}
          <span className="min-w-0 flex-1 truncate">{item.displayName}</span>
          {options.showProviderIcon ? (
            <span className="max-w-2/5 shrink-0 truncate text-xs text-muted-foreground">
              {item.instanceDisplayName}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          aria-label={isFav ? gt("Remove from favorites") : gt("Add to favorites")}
          aria-pressed={isFav}
          onClick={(event) => {
            event.stopPropagation();
            void toggleFavorite(item.instanceId, item.slug);
          }}
          className={cn(
            "flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] transition-opacity",
            isFav
              ? "text-amber-500 opacity-100"
              : "text-muted-foreground/60 opacity-0 hover:text-foreground group-hover/model-row:opacity-100",
          )}
        >
          <StarIcon className={cn("size-3.5", isFav && "fill-current")} aria-hidden="true" />
        </button>
        {isActive ? (
          <CheckIcon className={cn(CHECK_ICON_CLASS, "me-1")} aria-hidden="true" />
        ) : null}
      </div>
    );
  };

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <ComposerControl
                  size={props.size ?? "sm"}
                  disabled={props.disabled}
                  data-local-claude-model-trigger="true"
                  data-composer-shortcut={
                    props.triggerShortcuts
                      ? `composer.model ${props.triggerShortcuts}`
                      : "composer.model"
                  }
                  className={cn(
                    "group/model-trigger min-w-13 shrink rounded-[8px]! hover:bg-[#E4E4E5]! data-popup-open:bg-[#D8D8D9]! data-popup-open:text-foreground dark:hover:bg-[#363637]! dark:data-popup-open:bg-[#464646]!",
                  )}
                />
              }
            />
          }
        >
          {activeEntry ? (
            <ProviderInstanceIcon
              instanceId={activeEntry.instanceId}
              driverKind={activeEntry.driverKind}
              displayName={activeEntry.displayName}
              accentColor={activeEntry.accentColor}
              acpRegistryAgentId={activeEntry.acpRegistryAgentId}
              acpRegistryIconUrl={activeEntry.acpRegistryIconUrl}
              showBadge={showInstanceBadge}
              size="compact"
              className="shrink-0"
              {...(props.activeProviderIconClassName
                ? { iconClassName: props.activeProviderIconClassName }
                : {})}
              {...(props.instanceIndicatorBackground
                ? { badgeClassName: props.instanceIndicatorBackground }
                : {})}
            />
          ) : null}
          <span className="truncate font-medium text-foreground">{triggerTitle}</span>
          {props.triggerSuffix}
        </TooltipTrigger>
        <TooltipPopup side="top">
          {[activeDisplayName, activeEntry?.displayName, props.triggerDetail]
            .filter(Boolean)
            .join(" · ")}
        </TooltipPopup>
      </Tooltip>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner
          side="top"
          align="end"
          sideOffset={6}
          className="z-[130] overflow-visible transition-transform data-instant:transition-none"
          data-slot="local-claude-model-positioner"
          render={renderClosingPositioner}
        >
          <PopoverPrimitive.Popup
            initialFocus={searchInputRef}
            {...composerMenuProps}
            data-local-claude-model-picker="true"
            className="relative w-[292px] max-w-[calc(100vw-24px)] origin-(--transform-origin) overflow-visible outline-none transition-[scale,opacity] will-change-[scale] [-webkit-app-region:no-drag] data-ending-style:scale-98 data-starting-style:scale-98 data-ending-style:opacity-0 data-starting-style:opacity-0"
          >
            <div className={cn("relative overflow-visible p-1.5", POPOVER_SURFACE_CLASS)}>
              {/* Search input */}
              <div
                onMouseEnter={() => handleSubmenuHover(null)}
                className="relative mb-1 flex items-center px-1"
              >
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 size-3.5 text-muted-foreground/70"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.target.value);
                    setHighlightedIndex(0);
                    if (event.target.value.trim()) setActiveSubmenu(null);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={gt("Search models...")}
                  className="h-8 w-full rounded-[8px] bg-black/[0.04] ps-7.5 pe-7 text-[13px] text-foreground placeholder:text-muted-foreground/70 outline-none focus:bg-black/[0.06] dark:bg-white/[0.05] dark:focus:bg-white/[0.08]"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    aria-label={gt("Clear search")}
                    onClick={() => {
                      setSearchQuery("");
                      setHighlightedIndex(0);
                      searchInputRef.current?.focus();
                    }}
                    className="absolute end-2.5 flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground"
                  >
                    <XIcon className="size-3" />
                  </button>
                ) : null}
              </div>

              {trimmedQuery ? (
                /* Live search results */
                <div className="max-h-[290px] overflow-y-auto overscroll-contain">
                  {searchResults.length === 0 ? (
                    <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                      {gt("No matching models")}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-0.5">
                      {searchResults.map((item, idx) =>
                        renderModelRow(item, {
                          showProviderIcon: true,
                          highlighted: idx === highlightedIndex,
                        }),
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* Main Claude-style menu */
                <>
                  {/* Current model summary */}
                  <div
                    onMouseEnter={() => handleSubmenuHover(null)}
                    className="flex items-start gap-2 rounded-[8px] px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-medium text-foreground">
                          {activeDisplayName}
                        </span>
                      </div>
                      {activeSubtitle ? (
                        <div className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
                          {activeSubtitle}
                        </div>
                      ) : null}
                    </div>
                    <CheckIcon className={cn(CHECK_ICON_CLASS, "mt-0.5")} aria-hidden="true" />
                  </div>

                  {/* Favorited models quick list */}
                  {favoriteModels.length > 0 ? (
                    <div
                      onMouseEnter={() => handleSubmenuHover(null)}
                      className="mb-0.5 flex flex-col gap-0.5"
                    >
                      {favoriteModels.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          disabled={Boolean(item.disabledReason)}
                          onClick={() => handleSelectModel(item)}
                          className={ROW_BASE_CLASS}
                        >
                          <ProviderInstanceIcon
                            instanceId={item.instanceId}
                            driverKind={item.driverKind}
                            displayName={item.instanceDisplayName}
                            accentColor={item.instanceAccentColor}
                            acpRegistryAgentId={item.acpRegistryAgentId}
                            acpRegistryIconUrl={item.acpRegistryIconUrl}
                            showBadge={item.showInstanceBadge}
                            size="compact"
                            className="shrink-0"
                          />
                          <span className="min-w-0 flex-1 truncate">{item.displayName}</span>
                          <span className="max-w-2/5 shrink-0 truncate text-xs text-muted-foreground">
                            {item.instanceDisplayName}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <div className="my-1 h-px bg-black/[0.07] dark:bg-white/[0.08]" />

                  {/* Effort submenu trigger */}
                  {hasEffortSection && props.traitsInput ? (
                    <button
                      ref={effortTriggerRef}
                      type="button"
                      aria-expanded={showEffortSubmenu}
                      onMouseEnter={stackSubmenus ? undefined : () => handleSubmenuHover("effort")}
                      onClick={() => setActiveSubmenu("effort")}
                      className={cn(ROW_BASE_CLASS, showEffortSubmenu && ROW_ACTIVE_CLASS)}
                    >
                      <span className="min-w-0 flex-1 truncate">{gt("Effort")}</span>
                      {effortLabel ? (
                        <span className="shrink-0 text-[13px] text-muted-foreground">
                          {effortLabel}
                        </span>
                      ) : null}
                      <ChevronRightIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    </button>
                  ) : null}

                  {/* More models submenu trigger */}
                  <button
                    ref={moreModelsTriggerRef}
                    type="button"
                    aria-expanded={activeSubmenu === "models"}
                    onMouseEnter={stackSubmenus ? undefined : () => handleSubmenuHover("models")}
                    onClick={() => setActiveSubmenu("models")}
                    className={cn(ROW_BASE_CLASS, activeSubmenu === "models" && ROW_ACTIVE_CLASS)}
                  >
                    <span className="min-w-0 flex-1 truncate">{gt("More models")}</span>
                    <ChevronRightIcon
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                  </button>

                  {/* Compact permissions / ultracode footer */}
                  <div onMouseEnter={() => handleSubmenuHover(null)}>
                    <CompactPermissionsFooter
                      runtimeMode={props.runtimeMode}
                      runtimeModeOptions={props.runtimeModeOptions}
                      onRuntimeModeChange={props.onRuntimeModeChange}
                    />
                  </div>

                  {/* Left-side Effort floating submenu (direct child of main surface to avoid overflow clipping) */}
                  {showEffortSubmenu && hasEffortSection && props.traitsInput ? (
                    <div className={cn(SUBMENU_POSITION_CLASS, "w-[256px]")}>
                      <div
                        ref={effortPanelRef}
                        tabIndex={-1}
                        className={cn(
                          "max-h-[min(420px,calc(100vh-140px))] overflow-y-auto overscroll-contain outline-none",
                          POPOVER_SURFACE_CLASS,
                        )}
                      >
                        {submenuBack}
                        <EffortSubmenuContent traitsInput={props.traitsInput} />
                        {configuringModel ? (
                          <div className="border-t border-border/70 p-1.5">
                            <button
                              type="button"
                              onClick={() => setIsOpen(false)}
                              className={cn(ROW_BASE_CLASS, "justify-center")}
                            >
                              {gt("Done")}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {/* Left-side More models floating submenu */}
                  {activeSubmenu === "models" ? (
                    <div
                      className={cn(
                        SUBMENU_POSITION_CLASS,
                        "flex w-[312px] flex-col p-1.5",
                        POPOVER_SURFACE_CLASS,
                      )}
                    >
                      {submenuBack}
                      {/* Provider filter pills */}
                      {visibleEntries.length > 1 ? (
                        <div className="mb-1.5 flex flex-wrap items-center gap-1 pb-1">
                          <button
                            type="button"
                            aria-label={gt("All")}
                            aria-pressed={providerFilter === "all"}
                            title={gt("All")}
                            onClick={() => setProviderFilter("all")}
                            className={PROVIDER_FILTER_CLASS}
                          >
                            <LayoutGridIcon aria-hidden="true" className="size-4" />
                          </button>
                          {visibleEntries.map((entry) => {
                            const selected = providerFilter === entry.instanceId;
                            return (
                              <button
                                key={entry.instanceId}
                                type="button"
                                aria-label={entry.displayName}
                                aria-pressed={selected}
                                title={entry.displayName}
                                onClick={() => setProviderFilter(entry.instanceId)}
                                className={PROVIDER_FILTER_CLASS}
                              >
                                <ProviderInstanceIcon
                                  instanceId={entry.instanceId}
                                  driverKind={entry.driverKind}
                                  displayName={entry.displayName}
                                  accentColor={entry.accentColor}
                                  acpRegistryAgentId={entry.acpRegistryAgentId}
                                  acpRegistryIconUrl={entry.acpRegistryIconUrl}
                                  showBadge={shouldShowInstanceBadge(entry, props.instanceEntries)}
                                  size="compact"
                                  iconClassName="size-4"
                                />
                              </button>
                            );
                          })}
                        </div>
                      ) : null}

                      {/* Scrollable full model list */}
                      <div className="flex max-h-[min(340px,calc(100vh-200px))] flex-col gap-0.5 overflow-y-auto overscroll-contain">
                        {filteredMoreModels.length === 0 ? (
                          <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                            {gt("No models available")}
                          </div>
                        ) : (
                          filteredMoreModels.map((item) =>
                            renderModelRow(item, {
                              showProviderIcon: providerFilter === "all",
                            }),
                          )
                        )}
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </Popover>
  );
});
