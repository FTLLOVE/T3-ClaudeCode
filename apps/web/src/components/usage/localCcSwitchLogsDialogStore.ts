import { create } from "zustand";

interface LocalCcSwitchLogsDialogState {
  readonly open: boolean;
  readonly initialAppType: string;
  readonly openDialog: (appType?: string) => void;
  readonly closeDialog: () => void;
}

export const useLocalCcSwitchLogsDialogStore = create<LocalCcSwitchLogsDialogState>((set) => ({
  open: false,
  initialAppType: "all",
  openDialog: (appType = "all") => set({ open: true, initialAppType: appType || "all" }),
  closeDialog: () => set({ open: false }),
}));
