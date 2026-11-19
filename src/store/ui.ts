// Presentation state of the overlay: which shape the pill is in, which module
// the card shows, the banner on screen, and drag/cursor info.

import { create } from "zustand";
import type { Banner } from "@/bindings/Banner";

export type Mode = "collapsed" | "hover" | "expanded" | "banner" | "catch";
export type ModuleId = "today" | "inbox" | "activity" | "media" | "shelf" | "salah" | "system";
export const MODULES: ModuleId[] = ["today", "inbox", "activity", "media", "shelf", "salah", "system"];

export interface ShownBanner extends Banner {
  id: number;
}

export interface UiState {
  mode: Mode;
  module: ModuleId;
  /** Direction of the last module change, for the pager slide. */
  direction: 1 | -1;
  /** Shelf card sub-tab. */
  shelfTab: "shelf" | "clipboard";
  /** Cursor is inside the pill's hit area (from Rust's cursor watch). */
  inside: boolean;
  /** Cursor near the pill, in window logical px (for the eyes' gaze). */
  cursor: { x: number; y: number } | null;
  banner: ShownBanner | null;
  /** Something is being dragged over the pill. */
  drag: { kinds: string[]; caught: number } | null;
  /** Minutes being chosen by scrolling on the pill (null = not choosing). */
  timerDraft: number | null;
  /** Cards that size themselves to their content (e.g. the inbox). */
  cardHeights: Partial<Record<ModuleId, number>>;
  set: (patch: Partial<UiState>) => void;
}

export const useUi = create<UiState>((set) => ({
  mode: "collapsed",
  module: "today",
  direction: 1,
  shelfTab: "shelf",
  inside: false,
  cursor: null,
  banner: null,
  drag: null,
  timerDraft: null,
  cardHeights: {},
  set: (patch) => set(patch),
}));
