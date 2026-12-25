import { create } from "zustand";

interface LocalProjectsWorkspaceState {
  readonly open: boolean;
  readonly selectedProjectKey: string | null;
  readonly createDialogOpen: boolean;
  readonly editingProjectKey: string | null;
  readonly openWorkspace: (projectKey?: string | null) => void;
  readonly closeWorkspace: () => void;
  readonly toggleWorkspace: () => void;
  readonly selectProject: (projectKey: string | null) => void;
  readonly openCreateDialog: (editingProjectKey?: string | null) => void;
  readonly closeCreateDialog: () => void;
}

export const useLocalProjectsWorkspaceStore = create<LocalProjectsWorkspaceState>((set) => ({
  open: false,
  selectedProjectKey: null,
  createDialogOpen: false,
  editingProjectKey: null,
  openWorkspace: (projectKey = null) => set({ open: true, selectedProjectKey: projectKey ?? null }),
  closeWorkspace: () => set({ open: false, selectedProjectKey: null }),
  toggleWorkspace: () =>
    set((state) =>
      state.open && state.selectedProjectKey === null
        ? { open: false, selectedProjectKey: null }
        : { open: true, selectedProjectKey: null },
    ),
  selectProject: (projectKey) => set({ open: true, selectedProjectKey: projectKey }),
  openCreateDialog: (editingProjectKey = null) =>
    set({ createDialogOpen: true, editingProjectKey }),
  closeCreateDialog: () => set({ createDialogOpen: false, editingProjectKey: null }),
}));
