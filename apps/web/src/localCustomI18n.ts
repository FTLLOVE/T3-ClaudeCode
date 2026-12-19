import { useLocale } from "gt-react";

import { getActiveLocale } from "./i18n/messages";

export function isZhLocale(locale: string | null | undefined): boolean {
  return Boolean(locale && locale.toLowerCase().startsWith("zh"));
}

export function useIsZhLocale(): boolean {
  return isZhLocale(useLocale());
}

export function isActiveLocaleZh(): boolean {
  return isZhLocale(getActiveLocale());
}

const QUOTA_LABEL_ZH_MAP: Readonly<Record<string, string>> = {
  "5-hour": "5 小时",
  Weekly: "每周",
  Monthly: "每月",
  Session: "会话",
  Quota: "额度",
  "Reported quota": "已报额度",
  "Claude & GPT (shared)": "Claude & GPT（共享）",
  "5-hour reset": "5 小时重置",
  "Weekly reset": "每周重置",
  "Full reset": "完整重置",
};

export function localizeQuotaWindowLabel(label: string, isZh: boolean): string {
  if (!isZh) return label;
  return label
    .split(" · ")
    .map((segment) => QUOTA_LABEL_ZH_MAP[segment] ?? segment)
    .join(" · ");
}
