// Live data pushed from Rust. Components select slices; nothing here fetches on render.

import { create } from "zustand";
import type { ActivityNow } from "@/bindings/ActivityNow";
import type { MediaState } from "@/bindings/MediaState";
import type { Mood } from "@/bindings/Mood";
import type { ResourceSample } from "@/bindings/ResourceSample";
import type { SalahDay } from "@/bindings/SalahDay";
import type { Settings } from "@/bindings/Settings";
import type { Snapshot } from "@/bindings/Snapshot";
import type { SystemState } from "@/bindings/SystemState";

export interface DataState {
  ready: boolean;
  version: string;
  settings: Settings | null;
  mood: Mood;
  media: MediaState;
  activity: ActivityNow;
  system: SystemState;
  resources: ResourceSample | null;
  salah: SalahDay | null;
  /** False while a fullscreen app hides Ash. */
  visible: boolean;
  /** Bumped when clipboard / shelf contents change (lists refetch). */
  clipVersion: number;
  shelfVersion: number;
  applySnapshot: (s: Snapshot) => void;
}

export const emptyMedia: MediaState = {
  active: false,
  playing: false,
  source: "",
  title: "",
  artist: "",
  album: "",
  positionMs: 0,
  durationMs: 0,
  sampledAt: 0,
  rate: 1,
  art: null,
  accent: null,
  canPrev: false,
  canNext: false,
  canToggle: false,
};

export const emptyActivity: ActivityNow = {
  tracking: true,
  paused: false,
  idle: false,
  app: null,
  focusSecs: 0,
  continuousSecs: 0,
  todaySecs: 0,
  sampledAt: 0,
};

export const useData = create<DataState>((set) => ({
  ready: false,
  version: "",
  settings: null,
  mood: "calm",
  media: emptyMedia,
  activity: emptyActivity,
  system: { battery: null, network: { online: true, connected: true, wifi: false }, disk: null },
  resources: null,
  salah: null,
  visible: true,
  clipVersion: 0,
  shelfVersion: 0,
  applySnapshot: (s) =>
    set({
      ready: true,
      version: s.version,
      settings: s.settings,
      mood: s.mood,
      media: s.media,
      activity: s.activity,
      system: s.system,
      salah: s.salah,
      visible: s.visible,
    }),
}));
