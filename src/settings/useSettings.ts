// Settings state for the settings window: a local copy that saves itself
// (debounced) and stays in sync with changes made elsewhere.

import { create } from "zustand";
import type { Settings } from "@/bindings/Settings";
import { api, EV, on } from "@/lib/backend";

interface SettingsStore {
  settings: Settings | null;
  saving: boolean;
  error: string | null;
  toast: string | null;
  load: () => void;
  update: (fn: (s: Settings) => void) => void;
  showToast: (msg: string) => void;
}

let saveTimer: number | undefined;
let toastTimer: number | undefined;

export const useSettings = create<SettingsStore>((set, get) => ({
  settings: null,
  saving: false,
  error: null,
  toast: null,
  load: () => {
    api.getSettings().then((s) => set({ settings: s })).catch(() => {});
    on<Settings>(EV.settings, (s) => {
      if (!get().saving) set({ settings: s });
    });
  },
  update: (fn) => {
    const cur = get().settings;
    if (!cur) return;
    const next = structuredClone(cur);
    fn(next);
    set({ settings: next, error: null });
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      set({ saving: true });
      try {
        const saved = await api.saveSettings(get().settings!);
        set({ settings: saved, saving: false });
      } catch (e) {
        set({ saving: false, error: String(e) });
        api.getSettings().then((s) => set({ settings: s })).catch(() => {});
      }
    }, 350);
  },
  showToast: (msg) => {
    set({ toast: msg });
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toast: null }), 3200);
  },
}));
