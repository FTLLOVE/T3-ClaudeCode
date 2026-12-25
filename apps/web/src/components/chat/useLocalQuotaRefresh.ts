import type { EnvironmentId, ServerProvider } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useRef } from "react";
import { minuteTick } from "@t3tools/client-runtime/clock";
import { subscribeDocumentReturn } from "../../lib/documentActivity";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

// Both surfaces read the server's published snapshot. Never store account data here.
const pending = new Map<string, Promise<void>>();
const lastAttempt = new Map<string, number>();
const failed = new Set<string>();

export function useLocalQuotaRefresh(
  environmentId: EnvironmentId | null,
  providers: readonly ServerProvider[],
  active?: ServerProvider | null,
  running = false,
) {
  const request = useAtomCommand(serverEnvironment.refreshProviders, { reportFailure: false });
  const manualRequest = useAtomCommand(serverEnvironment.refreshProviders);
  const previous = useRef({ environmentId, running });
  const refresh = async (reason: "manual" | "open" | "periodic" | "turn" | "reset") => {
    if (!environmentId || (reason !== "manual" && document.hidden)) return;
    const now = Date.now();
    const all = JSON.stringify([environmentId]);
    const ongoing = pending.get(all);
    if (ongoing) return ongoing;
    const run = (key: string, provider?: ServerProvider) => {
      const current = pending.get(key);
      if (current) return current;
      lastAttempt.set(key, now);
      const work = (provider ? request : manualRequest)({
        environmentId,
        input: {
          refreshModels: false,
          omitProviders: true,
          ...(provider ? { instanceId: provider.instanceId } : {}),
        },
      })
        .then((result) => {
          if (result._tag === "Failure") failed.add(key);
          else failed.delete(key);
        })
        .finally(() => pending.delete(key));
      pending.set(key, work);
      return work;
    };
    if (reason === "manual") return run(all);
    const age = reason === "periodic" ? 300_000 : 60_000;
    for (const [key, at] of lastAttempt)
      if (now - at > 300_000) {
        lastAttempt.delete(key);
        failed.delete(key);
      }
    const jobs: Promise<void>[] = [];
    for (const provider of providers) {
      const { instanceId, driver, usageLimits } = provider;
      if (!provider.enabled || !provider.installed) continue;
      if (reason === "turn" && active && instanceId !== active.instanceId) continue;
      if (
        driver !== "codex" &&
        driver !== "antigravity" &&
        instanceId !== "acpRegistry_agy" &&
        !usageLimits
      )
        continue;
      const key = JSON.stringify([environmentId, instanceId]);
      const last = Math.max(lastAttempt.get(key) ?? 0, lastAttempt.get(all) ?? 0);
      const checked = usageLimits ? Date.parse(usageLimits.checkedAt) : 0;
      const reset = usageLimits?.windows.some((window) => {
        const at = window.resetsAt && Date.parse(window.resetsAt);
        return at && at > checked && at + 3000 <= now && (reason !== "reset" || last < at + 3000);
      });
      if (reason === "reset" && !reset) continue;
      if (
        reason !== "turn" &&
        !reset &&
        now - Math.max(checked, last) < (failed.has(key) ? 60_000 : age)
      )
        continue;
      if (reason !== "reset" && now - last < (reset && reason !== "turn" ? 60_000 : 15_000))
        continue;
      jobs.push(run(key, provider));
    }
    await Promise.all(jobs);
  };
  const check = useEffectEvent(refresh);
  const accountKeys = JSON.stringify(
    providers.filter((p) => p.enabled && p.installed).map((p) => p.instanceId),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Refresh stale accounts on mount, reconnect, visibility and account changes.
  useEffect(() => {
    if (!environmentId || accountKeys === "[]") return;
    const open = () => void check("open");
    open();
    const unsubscribe = subscribeDocumentReturn(open);
    const stop = minuteTick.subscribe(() => void check("periodic"));
    return () => {
      unsubscribe();
      stop();
    };
  }, [environmentId, accountKeys]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Re-arm the nearest future quota boundary after each server snapshot.
  useEffect(() => {
    if (!environmentId) return;
    const now = Date.now();
    let next = Infinity;
    for (const provider of providers) {
      if (!provider.enabled || !provider.installed) continue;
      for (const window of provider.usageLimits?.windows ?? []) {
        const at = window.resetsAt && Date.parse(window.resetsAt) + 3000;
        if (at && at > now && at < next) next = at;
      }
    }
    if (next - now > 2_147_483_647) return;
    const timer = window.setTimeout(() => void check("reset"), next - now);
    return () => window.clearTimeout(timer);
  }, [environmentId, providers]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Allow provider counters to settle after generation.
  useEffect(() => {
    const before = previous.current;
    previous.current = { environmentId, running };
    if (!environmentId || before.environmentId !== environmentId || !before.running || running)
      return;
    const last = lastAttempt.get(JSON.stringify([environmentId, active?.instanceId])) ?? 0;
    let unsubscribe: (() => void) | undefined;
    const afterTurn = () => {
      if (document.hidden) return;
      unsubscribe?.();
      void check("turn");
    };
    const timer = window.setTimeout(
      () => {
        if (document.hidden) unsubscribe = subscribeDocumentReturn(afterTurn);
        else afterTurn();
      },
      Math.max(1_200, last + 15_100 - Date.now()),
    );
    return () => {
      window.clearTimeout(timer);
      unsubscribe?.();
    };
  }, [environmentId, running, active?.instanceId]);
  return refresh;
}
